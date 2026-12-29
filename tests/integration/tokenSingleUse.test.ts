import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  afterEach,
  vi,
} from "vitest";
import request from "supertest";
import type { Express } from "express";
import type { MongoMemoryReplSet } from "mongodb-memory-server";
import { setupTestApp, teardownTestApp, clearDatabase } from "../helpers/setup.js";
import {
  buildCookieHeader,
  extractCookieValue,
  registerAndLogin,
  TEST_PASSWORD,
} from "../helpers/auth.js";

vi.mock("../../src/services/smsService.js", () => ({
  sendSms: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../src/services/emailService.js", () => ({
  sendVerificationEmail: vi.fn().mockResolvedValue(undefined),
  sendPasswordResetEmail: vi.fn().mockResolvedValue(undefined),
}));

let app: Express;
let mongod: MongoMemoryReplSet;

beforeAll(async () => {
  ({ app, mongod } = await setupTestApp());
});

afterEach(async () => {
  await clearDatabase();
  vi.clearAllMocks();
});

afterAll(async () => {
  await teardownTestApp(mongod);
});

describe("password reset token single-use", () => {
  it("only lets one of two concurrent reset requests with the same token succeed", async () => {
    const email = "reset-race@example.com";
    await registerAndLogin(app, email);

    await request(app)
      .post("/api/v1/professionals/forgot-password")
      .send({ email });

    const { sendPasswordResetEmail } = await import(
      "../../src/services/emailService.js"
    );
    const rawResetToken = vi.mocked(sendPasswordResetEmail).mock
      .calls[0][1] as string;

    const [first, second] = await Promise.all([
      request(app)
        .post("/api/v1/professionals/reset-password")
        .send({ token: rawResetToken, password: "RaceWinner123!" }),
      request(app)
        .post("/api/v1/professionals/reset-password")
        .send({ token: rawResetToken, password: "RaceLoser123!" }),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 400]);

    // Only the winning password actually took effect.
    const winningPassword = first.status === 200 ? "RaceWinner123!" : "RaceLoser123!";
    const loginRes = await request(app)
      .post("/api/v1/professionals/login")
      .send({ email, password: winningPassword });
    expect(loginRes.status).toBe(200);
  });
});

describe("email verification", () => {
  it("authenticates the verified account with working CSRF and refresh cookies", async () => {
    const registerRes = await request(app)
      .post("/api/v1/professionals/register")
      .send({ email: "verify-session@example.com", password: TEST_PASSWORD });
    expect(registerRes.status).toBe(201);
    expect(registerRes.headers["set-cookie"]).toBeUndefined();

    const verifyRes = await request(app)
      .post("/api/v1/professionals/verify-email")
      .send({ token: registerRes.body.data.verificationToken });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.message).toBe("Email verified successfully.");

    const cookies: string[] = verifyRes.headers["set-cookie"];
    const cookieHeader = buildCookieHeader(cookies);
    const csrfToken = extractCookieValue(cookies, "csrfToken");
    const refreshToken = extractCookieValue(cookies, "refreshToken");
    expect(extractCookieValue(cookies, "token")).toBeTruthy();
    expect(csrfToken).toBeTruthy();
    expect(refreshToken).toBeTruthy();

    const me = await request(app)
      .get("/api/v1/professionals/me")
      .set("Cookie", cookieHeader);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("verify-session@example.com");

    const payload = {
      firstName: "Maria",
      lastName: "Ivanova",
      phone: "359888200001",
    };
    const missingCsrf = await request(app)
      .post("/api/v1/customers")
      .set("Cookie", cookieHeader)
      .send(payload);
    expect(missingCsrf.status).toBe(403);

    const withCsrf = await request(app)
      .post("/api/v1/customers")
      .set("Cookie", cookieHeader)
      .set("x-csrf-token", csrfToken!)
      .send(payload);
    expect(withCsrf.status).toBe(201);

    const refreshed = await request(app)
      .post("/api/v1/professionals/refresh")
      .set("Cookie", `refreshToken=${refreshToken}`);
    expect(refreshed.status).toBe(200);
    const newRefreshToken = extractCookieValue(refreshed.headers["set-cookie"], "refreshToken");
    expect(newRefreshToken).toBeTruthy();
    expect(newRefreshToken).not.toBe(refreshToken);
    const reusedRefresh = await request(app)
      .post("/api/v1/professionals/refresh")
      .set("Cookie", `refreshToken=${refreshToken}`);
    expect(reusedRefresh.status).toBe(401);
  });

  it("does not issue cookies for an expired verification token", async () => {
    const email = "verify-expired@example.com";
    const registerRes = await request(app)
      .post("/api/v1/professionals/register")
      .send({ email, password: TEST_PASSWORD });
    const { Professional } = await import("../../src/models/Professional.js");
    await Professional.updateOne(
      { email },
      { $set: { emailVerificationTokenExpires: new Date(Date.now() - 1000) } },
    );

    const res = await request(app)
      .post("/api/v1/professionals/verify-email")
      .send({ token: registerRes.body.data.verificationToken });
    expect(res.status).toBe(400);
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("only lets one of two concurrent verify requests with the same token succeed", async () => {
    const email = "verify-race@example.com";

    const registerRes = await request(app)
      .post("/api/v1/professionals/register")
      .send({ email, password: TEST_PASSWORD });
    const rawToken = registerRes.body.data.verificationToken as string;
    expect(rawToken).toBeTruthy();

    const [first, second] = await Promise.all([
      request(app)
        .post("/api/v1/professionals/verify-email")
        .send({ token: rawToken }),
      request(app)
        .post("/api/v1/professionals/verify-email")
        .send({ token: rawToken }),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 400]);

    const winner = first.status === 200 ? first : second;
    const loser = first.status === 400 ? first : second;
    expect(loser.headers["set-cookie"]).toBeUndefined();
    const refreshToken = extractCookieValue(winner.headers["set-cookie"], "refreshToken");
    expect(refreshToken).toBeTruthy();
    const refreshRes = await request(app)
      .post("/api/v1/professionals/refresh")
      .set("Cookie", `refreshToken=${refreshToken}`);
    expect(refreshRes.status).toBe(200);

    const replay = await request(app)
      .post("/api/v1/professionals/verify-email")
      .send({ token: rawToken });
    expect(replay.status).toBe(400);
    expect(replay.headers["set-cookie"]).toBeUndefined();
  });
});
