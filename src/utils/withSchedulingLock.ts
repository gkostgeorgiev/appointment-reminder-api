import mongoose, { ClientSession } from "mongoose";
import { AppointmentLock } from "../models/AppointmentLock.js";

// Serialize scheduling and customer erasure to prevent write skew; MongoDB
// retries transactions that lose the shared per-professional write race.
export const withSchedulingLock = async <T>(
  professionalId: string,
  fn: (session: ClientSession) => Promise<T>,
): Promise<T> => {
  const session = await mongoose.startSession();

  try {
    let result: T;
    await session.withTransaction(async () => {
      await AppointmentLock.findOneAndUpdate(
        { professional: professionalId },
        { $inc: { version: 1 } },
        { upsert: true, session },
      );
      result = await fn(session);
    });
    return result!;
  } finally {
    await session.endSession();
  }
};
