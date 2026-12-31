import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { Express } from "express";
import type { MongoMemoryReplSet } from "mongodb-memory-server";
import { buildCookieHeader, extractCookieValue, registerAndLogin, TEST_PASSWORD } from "../helpers/auth.js";
import { clearDatabase, setupTestApp, teardownTestApp } from "../helpers/setup.js";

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

describe("professional password policy", () => {
  it("rejects a blocklisted registration and accepts a Unicode passphrase", async () => {
    const email = "policy-register@example.com";
    const password = "  пъстра фраза 🦄  ";
    const rejected = await request(app)
      .post("/api/v1/professionals/register")
      .send({ email, password: "password1234" });

    expect(rejected.status).toBe(400);
    expect(rejected.body.errors.properties.body.properties.password.errors)
      .toContain("Password is common or compromised; choose a different password");

    const accepted = await request(app)
      .post("/api/v1/professionals/register")
      .send({ email, password });
    expect(accepted.status).toBe(201);
    const verification = await request(app)
      .post("/api/v1/professionals/verify-email")
      .send({ token: accepted.body.data.verificationToken });
    expect(verification.status).toBe(200);
    expect((await request(app).post("/api/v1/professionals/login")
      .send({ email, password })).status).toBe(200);
    expect((await request(app).post("/api/v1/professionals/login")
      .send({ email, password: password.trim() })).status).toBe(401);
  });

  it("rejects a blocklisted password change without changing the existing session", async () => {
    const pro = await registerAndLogin(app, "policy-change@example.com");
    const rejected = await pro.authed.post("/api/v1/professionals/change-password")
      .send({ currentPassword: TEST_PASSWORD, newPassword: "password1234" });

    expect(rejected.status).toBe(400);
    expect((await pro.authed.get("/api/v1/professionals/me")).status).toBe(200);
  });

  it("does not consume the reset token when the new password is rejected", async () => {
    const email = "policy-reset@example.com";
    await registerAndLogin(app, email);
    await request(app).post("/api/v1/professionals/forgot-password").send({ email });
    const { sendPasswordResetEmail } = await import("../../src/services/emailService.js");
    const token = vi.mocked(sendPasswordResetEmail).mock.calls[0][1];

    const rejected = await request(app)
      .post("/api/v1/professionals/reset-password")
      .send({ token, password: "password1234" });
    expect(rejected.status).toBe(400);

    const accepted = await request(app)
      .post("/api/v1/professionals/reset-password")
      .send({ token, password: "🦄".repeat(18) });
    expect(accepted.status).toBe(200);
    const login = await request(app)
      .post("/api/v1/professionals/login")
      .send({ email, password: "🦄".repeat(18) });
    expect(login.status).toBe(200);
  });

  it.each([
    ["short", "oldpass8"],
    ["over 72 bytes", "OldCredential-".repeat(6) + "suffix"],
  ])("preserves %s legacy login and permits an explicit password change", async (_label, password) => {
    const email = "policy-legacy@example.com";
    const { Professional } = await import("../../src/models/Professional.js");
    const professional = await Professional.create({ email, password, isEmailVerified: true });
    const originalHash = professional.password;

    const login = await request(app)
      .post("/api/v1/professionals/login")
      .send({ email, password });
    expect(login.status).toBe(200);
    expect((await Professional.findById(professional.id))?.password).toBe(originalHash);

    const cookies: string[] = login.headers["set-cookie"];
    const changed = await request(app)
      .post("/api/v1/professionals/change-password")
      .set("Cookie", buildCookieHeader(cookies))
      .set("x-csrf-token", extractCookieValue(cookies, "csrfToken")!)
      .send({ currentPassword: password, newPassword: "a fresh phrase 🦄" });
    expect(changed.status).toBe(200);

    const newLogin = await request(app)
      .post("/api/v1/professionals/login")
      .send({ email, password: "a fresh phrase 🦄" });
    expect(newLogin.status).toBe(200);
  });
});
