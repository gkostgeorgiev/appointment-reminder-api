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

describe("password reset", () => {
  it("signs a verified account in and invalidates its previous session", async () => {
    const email = "reset-session@example.com";
    const previous = await registerAndLogin(app, email);
    await request(app)
      .post("/api/v1/professionals/forgot-password")
      .send({ email });
    const { sendPasswordResetEmail } = await import("../../src/services/emailService.js");
    const resetToken = vi.mocked(sendPasswordResetEmail).mock.calls[0][1];

    const res = await request(app)
      .post("/api/v1/professionals/reset-password")
      .send({ token: resetToken, password: "NewPassword123!" });
    expect(res.status).toBe(200);
    expect(res.body.data.requiresEmailVerification).toBe(false);
    const cookies: string[] = res.headers["set-cookie"];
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
    expect(me.body.user.email).toBe(email);
    expect(res.body.data.userId).toBeTruthy();
    expect(res.body.data.userId).toBe(me.body.user.userId);
    const missingCsrf = await request(app)
      .post("/api/v1/professionals/logout")
      .set("Cookie", cookieHeader);
    expect(missingCsrf.status).toBe(403);
    const withCsrf = await request(app)
      .post("/api/v1/customers")
      .set("Cookie", cookieHeader)
      .set("x-csrf-token", csrfToken!)
      .send({ firstName: "Maria", lastName: "Ivanova", phone: "359888200001" });
    expect(withCsrf.status).toBe(201);
    const oldAccess = await request(app)
      .get("/api/v1/professionals/me")
      .set("Cookie", previous.cookieHeader);
    expect(oldAccess.status).toBe(401);
    const oldRefresh = await request(app)
      .post("/api/v1/professionals/refresh")
      .set("Cookie", `refreshToken=${previous.refreshToken}`);
    expect(oldRefresh.status).toBe(401);
    const refreshed = await request(app)
      .post("/api/v1/professionals/refresh")
      .set("Cookie", `refreshToken=${refreshToken}`);
    expect(refreshed.status).toBe(200);
  });

  it("resets an unverified account without signing it in or verifying its email", async () => {
    const email = "reset-unverified@example.com";
    const registerRes = await request(app)
      .post("/api/v1/professionals/register")
      .send({ email, password: TEST_PASSWORD });
    await request(app)
      .post("/api/v1/professionals/forgot-password")
      .send({ email });
    const { sendPasswordResetEmail } = await import("../../src/services/emailService.js");
    const resetToken = vi.mocked(sendPasswordResetEmail).mock.calls[0][1];

    const res = await request(app)
      .post("/api/v1/professionals/reset-password")
      .send({ token: resetToken, password: "NewPassword123!" });
    expect(res.status).toBe(200);
    expect(res.body.data.requiresEmailVerification).toBe(true);
    expect(res.body.data.userId).toBeUndefined();
    expect(res.headers["set-cookie"]).toBeUndefined();
    const login = await request(app)
      .post("/api/v1/professionals/login")
      .send({ email, password: "NewPassword123!" });
    expect(login.status).toBe(403);

    const verify = await request(app)
      .post("/api/v1/professionals/verify-email")
      .send({ token: registerRes.body.data.verificationToken });
    expect(verify.status).toBe(200);
    expect(verify.body.data.userId).toBe(registerRes.body.data.id);
    const me = await request(app)
      .get("/api/v1/professionals/me")
      .set("Cookie", buildCookieHeader(verify.headers["set-cookie"]));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);
    expect(me.body.user.userId).toBe(verify.body.data.userId);
  });

  it("does not issue cookies or change the password for an expired reset token", async () => {
    const email = "reset-expired@example.com";
    await registerAndLogin(app, email);
    await request(app)
      .post("/api/v1/professionals/forgot-password")
      .send({ email });
    const { sendPasswordResetEmail } = await import("../../src/services/emailService.js");
    const resetToken = vi.mocked(sendPasswordResetEmail).mock.calls[0][1];
    const { Professional } = await import("../../src/models/Professional.js");
    await Professional.updateOne(
      { email },
      { $set: { passwordResetTokenExpires: new Date(Date.now() - 1000) } },
    );

    const res = await request(app)
      .post("/api/v1/professionals/reset-password")
      .send({ token: resetToken, password: "NewPassword123!" });
    expect(res.status).toBe(400);
    expect(res.headers["set-cookie"]).toBeUndefined();
    const login = await request(app)
      .post("/api/v1/professionals/login")
      .send({ email, password: TEST_PASSWORD });
    expect(login.status).toBe(200);
  });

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

    const winner = first.status === 200 ? first : second;
    const loser = first.status === 400 ? first : second;
    expect(loser.headers["set-cookie"]).toBeUndefined();
    const winnerRefresh = extractCookieValue(winner.headers["set-cookie"], "refreshToken");
    expect(winnerRefresh).toBeTruthy();
    const refresh = await request(app)
      .post("/api/v1/professionals/refresh")
      .set("Cookie", `refreshToken=${winnerRefresh}`);
    expect(refresh.status).toBe(200);
    const replay = await request(app)
      .post("/api/v1/professionals/reset-password")
      .send({ token: rawResetToken, password: "ReplayPassword123!" });
    expect(replay.status).toBe(400);
    expect(replay.headers["set-cookie"]).toBeUndefined();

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
    const otherAccount = await registerAndLogin(app, "verify-other@example.com");
    const registerRes = await request(app)
      .post("/api/v1/professionals/register")
      .send({ email: "verify-session@example.com", password: TEST_PASSWORD });
    expect(registerRes.status).toBe(201);
    expect(registerRes.headers["set-cookie"]).toBeUndefined();

    const verifyRes = await request(app)
      .post("/api/v1/professionals/verify-email")
      .set("Cookie", otherAccount.cookieHeader)
      .send({ token: registerRes.body.data.verificationToken });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.message).toBe("Email verified successfully.");
    expect(verifyRes.body.data.userId).toBe(registerRes.body.data.id);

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
    expect(me.body.user.userId).toBe(verifyRes.body.data.userId);
    const previousMe = await request(app)
      .get("/api/v1/professionals/me")
      .set("Cookie", otherAccount.cookieHeader);
    expect(previousMe.status).toBe(200);
    expect(previousMe.body.user.userId).not.toBe(verifyRes.body.data.userId);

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
