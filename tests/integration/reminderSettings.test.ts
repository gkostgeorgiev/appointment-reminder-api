import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { Express } from "express";
import type { MongoMemoryReplSet } from "mongodb-memory-server";
import { clearDatabase, setupTestApp, teardownTestApp } from "../helpers/setup.js";
import { registerAndLogin } from "../helpers/auth.js";

vi.mock("../../src/services/smsService.js", () => ({ sendSms: vi.fn() }));
vi.mock("../../src/services/emailService.js", () => ({
  sendVerificationEmail: vi.fn().mockResolvedValue(undefined),
  sendPasswordResetEmail: vi.fn().mockResolvedValue(undefined),
}));

let app: Express;
let mongod: MongoMemoryReplSet;
const path = "/api/v1/professionals/reminder-settings";
const defaultTemplate = "Напомняне: Имате час утре в {time}.";

beforeAll(async () => {
  ({ app, mongod } = await setupTestApp());
});
afterEach(async () => clearDatabase());
afterAll(async () => teardownTestApp(mongod));

describe("professional reminder settings", () => {
  it("requires authentication and CSRF for updates and previews", async () => {
    expect((await request(app).get(path)).status).toBe(401);
    const pro = await registerAndLogin(app, "settings-auth@example.com");
    expect((await request(app).patch(path).set("Cookie", pro.cookieHeader)
      .send({ reminderTemplate: "{time}" })).status).toBe(403);
    expect((await request(app).post(`${path}/preview`).set("Cookie", pro.cookieHeader)
      .send({ appointmentId: "65f1b9e9d02c9a0012c5c9a1" })).status).toBe(403);
  });

  it("isolates settings, validates rendered limits, and resets to the default", async () => {
    const a = await registerAndLogin(app, "settings-a@example.com");
    const b = await registerAndLogin(app, "settings-b@example.com");
    expect((await a.authed.get(path)).body.data).toEqual({
      reminderTemplate: null, effectiveTemplate: defaultTemplate,
    });
    const template = "A".repeat(155) + "{time}";
    expect((await a.authed.patch(path).send({ reminderTemplate: template })).status).toBe(200);
    expect((await b.authed.get(path)).body.data.reminderTemplate).toBeNull();
    expect((await a.authed.patch(path).send({ reminderTemplate: "A".repeat(156) + "{time}" })).status).toBe(400);
    expect((await a.authed.patch(path).send({ reminderTemplate: "{time} {date}" })).status).toBe(400);
    expect((await a.authed.patch(path).send({ reminderTemplate: "{time}", extra: true })).status).toBe(400);
    expect((await a.authed.get(path)).body.data.reminderTemplate).toBe(template);
    expect((await a.authed.patch(path).send({ reminderTemplate: "я".repeat(65) + "{time}" })).status).toBe(200);
    expect((await a.authed.patch(path).send({ reminderTemplate: "я".repeat(66) + "{time}" })).status).toBe(400);
    expect((await a.authed.patch(path).send({ reminderTemplate: null })).body.data).toEqual({
      reminderTemplate: null, effectiveTemplate: defaultTemplate,
    });
  });

  it("previews saved, unsaved and oversized templates only for owned appointments", async () => {
    const a = await registerAndLogin(app, "preview-a@example.com");
    const b = await registerAndLogin(app, "preview-b@example.com");
    const customer = await a.authed.post("/api/v1/customers").send({
      firstName: "Maria", lastName: "Ivanova", phone: "359888400001",
    });
    const appointment = await a.authed.post("/api/v1/appointments").send({
      customer: customer.body.data._id,
      start: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      duration: 30,
    });
    expect(appointment.status).toBe(201);
    const appointmentId = appointment.body.data._id;
    await a.authed.patch(path).send({ reminderTemplate: "Saved {time}" });
    const saved = await a.authed.post(`${path}/preview`).send({ appointmentId });
    expect(saved.body.data).toMatchObject({
      encoding: "GSM-7", units: 11, segments: 1, withinLimit: true,
    });
    expect(saved.body.data.message).toMatch(/^Saved \d{2}:\d{2}$/);
    const draft = await a.authed.post(`${path}/preview`).send({
      appointmentId, reminderTemplate: "я".repeat(66) + "{time}",
    });
    expect(draft.body.data).toMatchObject({ encoding: "UCS-2", units: 71, segments: 2, withinLimit: false });
    expect((await a.authed.get(path)).body.data.reminderTemplate).toBe("Saved {time}");
    const resetPreview = await a.authed.post(`${path}/preview`).send({ appointmentId, reminderTemplate: null });
    expect(resetPreview.body.data.message).toMatch(/^Напомняне:/);
    expect((await b.authed.post(`${path}/preview`).send({ appointmentId })).status).toBe(404);
    expect((await a.authed.post(`${path}/preview`).send({ appointmentId: "invalid" })).status).toBe(400);
  });
});
