import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  afterEach,
  vi,
} from "vitest";
import type { Express } from "express";
import type { MongoMemoryReplSet } from "mongodb-memory-server";
import { setupTestApp, teardownTestApp, clearDatabase } from "../helpers/setup.js";
import { registerAndLogin } from "../helpers/auth.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

type Authed = Awaited<ReturnType<typeof registerAndLogin>>["authed"];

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
});

afterAll(async () => {
  await teardownTestApp(mongod);
});

const createCustomer = async (authed: Authed, phone: string) => {
  const res = await authed
    .post("/api/v1/customers")
    .send({ firstName: "Maria", lastName: "Ivanova", phone });

  return res.body.data._id as string;
};

describe("customer deletion policy", () => {
  it("deletes a customer with no appointments", async () => {
    const pro = await registerAndLogin(app, "delcust1@example.com");
    const customerId = await createCustomer(pro.authed, "359888200001");

    const res = await pro.authed.delete(`/api/v1/customers/${customerId}`);
    expect(res.status).toBe(204);
  });

  it("blocks deleting a customer with a scheduled appointment", async () => {
    const pro = await registerAndLogin(app, "delcust2@example.com");
    const customerId = await createCustomer(pro.authed, "359888200002");

    const start = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const apptRes = await pro.authed
      .post("/api/v1/appointments")
      .send({ customer: customerId, start, duration: 30 });
    expect(apptRes.status).toBe(201);

    const deleteRes = await pro.authed.delete(`/api/v1/customers/${customerId}`);
    expect(deleteRes.status).toBe(409);

    // The customer and its appointment are both still there afterwards.
    const getRes = await pro.authed.get("/api/v1/customers");
    expect(
      getRes.body.data.items.some((c: { _id: string }) => c._id === customerId),
    ).toBe(true);
  });

  it("allows deleting a customer once their appointment is cancelled", async () => {
    const pro = await registerAndLogin(app, "delcust3@example.com");
    const customerId = await createCustomer(pro.authed, "359888200003");

    const start = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const apptRes = await pro.authed
      .post("/api/v1/appointments")
      .send({ customer: customerId, start, duration: 30 });
    const appointmentId = apptRes.body.data._id;

    const cancelRes = await pro.authed
      .patch(`/api/v1/appointments/${appointmentId}`)
      .send({ status: "cancelled" });
    expect(cancelRes.status).toBe(200);

    const deleteRes = await pro.authed.delete(`/api/v1/customers/${customerId}`);
    expect(deleteRes.status).toBe(204);
  });

  it("allows deleting a customer once their appointment is completed", async () => {
    const pro = await registerAndLogin(app, "delcust4@example.com");
    const customerId = await createCustomer(pro.authed, "359888200004");

    const start = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const apptRes = await pro.authed
      .post("/api/v1/appointments")
      .send({ customer: customerId, start, duration: 30 });
    const appointmentId = apptRes.body.data._id;

    const completeRes = await pro.authed
      .patch(`/api/v1/appointments/${appointmentId}`)
      .send({ status: "completed" });
    expect(completeRes.status).toBe(200);

    const deleteRes = await pro.authed.delete(`/api/v1/customers/${customerId}`);
    expect(deleteRes.status).toBe(204);
  });

  it("allows deleting a customer once their appointment is marked no-show", async () => {
    const pro = await registerAndLogin(app, "delcust5@example.com");
    const customerId = await createCustomer(pro.authed, "359888200005");

    const start = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const apptRes = await pro.authed
      .post("/api/v1/appointments")
      .send({ customer: customerId, start, duration: 30 });
    const appointmentId = apptRes.body.data._id;

    const noShowRes = await pro.authed
      .patch(`/api/v1/appointments/${appointmentId}`)
      .send({ status: "no-show" });
    expect(noShowRes.status).toBe(200);

    const deleteRes = await pro.authed.delete(`/api/v1/customers/${customerId}`);
    expect(deleteRes.status).toBe(204);
  });

  it("erases personal data and notes while preserving editable history and reusing the phone", async () => {
    const { Customer } = await import("../../src/models/Customer.js");
    const { Appointment } = await import("../../src/models/Appointment.js");
    await Customer.createIndexes();
    const pro = await registerAndLogin(app, "tombstone@example.com");
    const other = await registerAndLogin(app, "tombstone-other@example.com");
    const customerId = await createCustomer(pro.authed, "359888200006");
    await pro.authed.patch(`/api/v1/customers/${customerId}`).send({ email: "customer@example.com" });
    const start = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const created = await pro.authed.post("/api/v1/appointments").send({
      customer: customerId, start, duration: 30, notes: "private notes",
    });
    const id = created.body.data._id;

    expect((await other.authed.delete(`/api/v1/customers/${customerId}`)).status).toBe(404);
    expect((await other.authed.get(`/api/v1/customers/${customerId}`)).status).toBe(404);
    const blocked = await pro.authed.delete(`/api/v1/customers/${customerId}`);
    expect(blocked.status).toBe(409);
    expect((await Customer.findById(customerId).lean())?.firstName).toBe("Maria");
    expect((await Appointment.findById(id).lean())?.notes).toBe("private notes");

    expect((await pro.authed.patch(`/api/v1/appointments/${id}`).send({ status: "cancelled" })).status).toBe(200);
    await Appointment.updateOne({ _id: id }, { $set: { start: new Date(Date.now() - 24 * 60 * 60 * 1000) } });
    expect((await pro.authed.delete(`/api/v1/customers/${customerId}`)).status).toBe(204);
    const stored = await Customer.findById(customerId).lean();
    expect(stored?.deletedAt).toBeInstanceOf(Date);
    for (const field of ["firstName", "lastName", "phone", "email"]) {
      expect(stored).not.toHaveProperty(field);
    }
    expect(await Appointment.findById(id).lean()).not.toHaveProperty("notes");
    expect((await pro.authed.delete(`/api/v1/customers/${customerId}`)).status).toBe(404);
    expect((await pro.authed.get(`/api/v1/customers/${customerId}`)).status).toBe(404);
    expect((await pro.authed.patch(`/api/v1/customers/${customerId}`).send({ firstName: "New" })).status).toBe(404);
    for (const query of ["", "?name=Maria", "?phone=359888200006"]) {
      const list = await pro.authed.get(`/api/v1/customers${query}`);
      expect(list.body.data.items).toHaveLength(0);
      expect(list.body.data.pagination.total).toBe(0);
    }
    const list = await pro.authed.get(`/api/v1/appointments?customer=${customerId}`);
    expect(list.body.data.items).toHaveLength(1);
    expect(list.body.data.items[0].customer).toEqual({ _id: customerId, deleted: true });
    const detail = await pro.authed.get(`/api/v1/appointments/${id}`);
    expect(detail.body.data.customer).toEqual({ _id: customerId, deleted: true });
    expect((await pro.authed.patch(`/api/v1/appointments/${id}`).send({ status: "no-show" })).status).toBe(200);
    const scheduled = await pro.authed.patch(`/api/v1/appointments/${id}`).send({ status: "scheduled" });
    expect(scheduled.status).toBe(409);
    expect(scheduled.body.message).toBe("Cannot schedule an appointment for a deleted customer");
    const post = await pro.authed.post("/api/v1/appointments").send({ customer: customerId, start, duration: 30 });
    expect(post.status).toBe(404);
    expect(post.body.message).toBe("Customer not found");
    const reassign = await pro.authed.patch(`/api/v1/appointments/${id}`).send({ customer: customerId });
    expect(reassign.status).toBe(404);
    const replacement = await pro.authed.post("/api/v1/customers").send({
      firstName: "New", lastName: "Customer", phone: "359888200006",
    });
    expect(replacement.status).toBe(201);
    expect((await pro.authed.post("/api/v1/customers").send({
      firstName: "Duplicate", lastName: "Customer", phone: "359888200006",
    })).status).toBe(409);
    expect((await pro.authed.patch(`/api/v1/appointments/${id}`).send({
      customer: replacement.body.data._id, status: "scheduled",
    })).status).toBe(200);
  });

  it("rolls back erasure if appointment note removal fails", async () => {
    const { Customer } = await import("../../src/models/Customer.js");
    const { Appointment } = await import("../../src/models/Appointment.js");
    const pro = await registerAndLogin(app, "rollback-delete@example.com");
    const customerId = await createCustomer(pro.authed, "359888200007");
    const fail = vi.spyOn(Appointment, "updateMany").mockImplementationOnce(() => {
      throw new Error("write failed");
    });
    try {
      expect((await pro.authed.delete(`/api/v1/customers/${customerId}`)).status).toBe(500);
      const customer = await Customer.findById(customerId).lean();
      expect(customer?.firstName).toBe("Maria");
      expect(customer?.deletedAt).toBeUndefined();
    } finally {
      fail.mockRestore();
    }
  });

  it("serializes deletion with appointment creation and reactivation", async () => {
    const { Customer } = await import("../../src/models/Customer.js");
    const { Appointment } = await import("../../src/models/Appointment.js");
    const pro = await registerAndLogin(app, "race-delete@example.com");
    const start = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    for (const mode of ["create", "reactivate"]) {
      const customerId = await createCustomer(pro.authed, mode === "create" ? "359888200008" : "359888200009");
      let id = "";
      if (mode === "reactivate") {
        const created = await pro.authed.post("/api/v1/appointments").send({ customer: customerId, start, duration: 30 });
        id = created.body.data._id;
        await pro.authed.patch(`/api/v1/appointments/${id}`).send({ status: "cancelled" });
      }
      const [deleted, booked] = await Promise.all([
        pro.authed.delete(`/api/v1/customers/${customerId}`),
        mode === "create"
          ? pro.authed.post("/api/v1/appointments").send({ customer: customerId, start, duration: 30 })
          : pro.authed.patch(`/api/v1/appointments/${id}`).send({ status: "scheduled" }),
      ]);
      expect([204, 409]).toContain(deleted.status);
      expect(mode === "create" ? [201, 404] : [200, 409]).toContain(booked.status);
      const customer = await Customer.findById(customerId).lean();
      const scheduled = await Appointment.countDocuments({ customer: customerId, status: "scheduled" });
      expect(Boolean(customer?.deletedAt) && scheduled > 0).toBe(false);
      if (scheduled) {
        await Appointment.updateMany({ customer: customerId }, { $set: { status: "cancelled" } });
      }
    }
  });

  it("replaces the legacy phone index and is safe to rerun", async () => {
    const { Customer } = await import("../../src/models/Customer.js");
    const collection = Customer.collection;
    await collection.createIndex({ professional: 1, phone: 1 }, { unique: true });
    const run = promisify(execFile);
    for (let i = 0; i < 2; i++) {
      await run(process.execPath, [path.join("scripts", "migrate-customer-phone-index.mjs")], {
        cwd: process.cwd(), env: { ...process.env, MONGO_URI: mongod.getUri() },
      });
    }
    const indexes = await collection.indexes();
    expect(indexes.some((index) => index.name === "professional_1_phone_1")).toBe(false);
    expect(indexes.find((index) => index.name === "professional_phone_active")).toMatchObject({
      unique: true, partialFilterExpression: { phone: { $type: "string" } },
    });
  });

  it("does not expose deletedAt on active customers and preserves legacy nulls", async () => {
    const { Customer } = await import("../../src/models/Customer.js");
    const pro = await registerAndLogin(app, "legacy-orphan@example.com");
    const customerId = await createCustomer(pro.authed, "359888200010");
    await Customer.collection.updateOne({ _id: (await Customer.findById(customerId))!._id }, { $set: { deletedAt: null } });
    const start = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const created = await pro.authed.post("/api/v1/appointments").send({ customer: customerId, start, duration: 30 });
    const id = created.body.data._id;
    const active = await pro.authed.get(`/api/v1/appointments/${id}`);
    expect(active.body.data.customer).toMatchObject({ _id: customerId, firstName: "Maria" });
    expect(active.body.data.customer).not.toHaveProperty("deletedAt");
    await Customer.deleteOne({ _id: customerId });
    expect((await pro.authed.get(`/api/v1/appointments/${id}`)).body.data.customer).toBeNull();
  });

  it("requires personal fields for active customers but not tombstones", async () => {
    const { Customer } = await import("../../src/models/Customer.js");
    const mongoose = (await import("mongoose")).default;
    const professional = new mongoose.Types.ObjectId();
    const active = new Customer({ professional });
    await expect(active.validate()).rejects.toMatchObject({
      errors: {
        firstName: expect.anything(),
        lastName: expect.anything(),
        phone: expect.anything(),
      },
    });
    await expect(new Customer({ professional, deletedAt: new Date() }).validate()).resolves.toBeUndefined();
  });
});
