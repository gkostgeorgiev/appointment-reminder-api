import { Request, Response } from "express";
import { ClientSession, QueryFilter } from "mongoose";
import z from "zod";
import { Appointment, IAppointment } from "../models/Appointment.js";
import { Customer } from "../models/Customer.js";
import { sendResponse } from "../utils/apiResponse.js";
import {
  getAppointmentEnd,
  getDateRange,
  getEndOfDay,
  getStartOfDay,
} from "../utils/dateUtils.js";
import { ErrorResponse } from "../utils/errorResponse.js";
import { withSchedulingLock } from "../utils/withSchedulingLock.js";
import {
  createAppointmentSchema,
  getAppointmentsSchema,
  updateAppointmentSchema,
} from "../validators/appointmentSchema.js";

type CreateAppointmentInput = z.infer<typeof createAppointmentSchema>["body"];
type GetAppointmentsQuery = z.infer<typeof getAppointmentsSchema>["query"];
type UpdateAppointmentInput = z.infer<typeof updateAppointmentSchema>["body"];

const populatedCustomer = {
  path: "customer",
  select: "firstName lastName phone email deletedAt",
  transform: (customer: InstanceType<typeof Customer> | null) => {
    if (!customer) return null;
    if (customer.deletedAt) return { _id: customer._id, deleted: true };
    const result = customer.toObject();
    delete result.deletedAt;
    return result;
  },
};

// @desc    Create appointment
// @route   POST /api/appointments
// @access  Private
export const createAppointment = async (req: Request, res: Response) => {
  const { customer, start, duration, service, notes } = req.validated!
    .body as CreateAppointmentInput;

  const appointment = await withSchedulingLock(
    req.user!.userId,
    async (session) => {
      const existing = await Customer.findOne({
        _id: customer,
        professional: req.user!.userId,
        deletedAt: null,
      }).session(session);
      if (!existing) throw new ErrorResponse("Customer not found", 404);

      const hasConflict = await hasAppointmentConflict(
        req.user!.userId,
        new Date(start),
        duration,
        undefined,
        session,
      );

      if (hasConflict) {
        throw new ErrorResponse(
          "Appointment overlaps with another booking",
          409,
        );
      }

      const doc = new Appointment({
        professional: req.user!.userId,
        customer,
        start: new Date(start),
        duration,
        service,
        notes,
      });

      await doc.save({ session });

      return doc;
    },
  );

  return sendResponse(res, 201, appointment);
};

// @desc    Get appointments
// @route   GET /api/appointments
// @access  Private
export const getAppointments = async (req: Request, res: Response) => {
  const { from, to, start, range, customer, page, limit } = req.validated!
    .query as GetAppointmentsQuery;

  const pageNum = page ?? 1;
  const limitNum = limit ?? 100;
  const skip = (pageNum - 1) * limitNum;

  const filter: QueryFilter<IAppointment> = {
    professional: req.user!.userId,
  };

  if (customer) {
    const existing = await Customer.findOne({
      _id: customer,
      professional: req.user!.userId,
    });

    if (!existing) {
      throw new ErrorResponse("Customer not found", 404);
    }

    filter.customer = customer;
  }

  if (range) {
    const { rangeStart, rangeEnd } = getDateRange(range);

    filter.start = { $gte: rangeStart, $lte: rangeEnd };
  } else if (start) {
    const startOfDay = getStartOfDay(new Date(start));
    const endOfDay = getEndOfDay(new Date(start));

    filter.start = {
      $gte: startOfDay,
      $lte: endOfDay,
    };
  } else if (from || to) {
    const startRange: { $gte?: Date; $lte?: Date } = {};

    if (from) {
      startRange.$gte = getStartOfDay(new Date(from));
    }

    if (to) {
      startRange.$lte = getEndOfDay(new Date(to));
    }

    filter.start = startRange as QueryFilter<IAppointment>["start"];
  } else if (!customer) {
    // No filter at all: default to a rolling window instead of full history.
    const now = new Date();
    const rollingStart = getStartOfDay(
      new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000),
    );
    const rollingEnd = getEndOfDay(
      new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
    );

    filter.start = { $gte: rollingStart, $lte: rollingEnd };
  }

  const [appointments, total] = await Promise.all([
    Appointment.find(filter)
      .sort({ start: 1, _id: 1 })
      .skip(skip)
      .limit(limitNum)
      .populate(populatedCustomer),
    Appointment.countDocuments(filter),
  ]);

  return sendResponse(res, 200, {
    items: appointments,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.ceil(total / limitNum),
    },
  });
};

// @desc    Get a single appointment
// @route   GET /api/appointments/:id
// @access  Private
export const getAppointmentById = async (req: Request, res: Response) => {
  const appointment = await Appointment.findOne({
    _id: req.params.id,
    professional: req.user!.userId,
  }).populate(populatedCustomer);

  if (!appointment) {
    throw new ErrorResponse("Appointment not found", 404);
  }

  return sendResponse(res, 200, appointment);
};

// @desc    Update single appointment
// @route   PATCH /api/appointments/:id
// @access  Private
export const updateAppointment = async (req: Request, res: Response) => {
  const updateData = req.validated!.body as UpdateAppointmentInput;

  const appointment = await withSchedulingLock(
    req.user!.userId,
    async (session) => {
      const existing = await Appointment.findOne({
        _id: req.params.id,
        professional: req.user!.userId,
      }).session(session);

      if (!existing) {
        throw new ErrorResponse("Appointment not found", 404);
      }

      const customer = await Customer.findOne({
        _id: updateData.customer ?? existing.customer,
        professional: req.user!.userId,
      }).session(session);
      if (updateData.customer && (!customer || customer.deletedAt)) {
        throw new ErrorResponse("Customer not found", 404);
      }
      if ((updateData.status ?? existing.status) === "scheduled" &&
          (!customer || customer.deletedAt)) {
        throw new ErrorResponse("Cannot schedule an appointment for a deleted customer", 409);
      }

      const start = updateData.start
        ? new Date(updateData.start)
        : existing.start;
      const duration = updateData.duration ?? existing.duration;

      const hasConflict = (updateData.status ?? existing.status) === "scheduled" && await hasAppointmentConflict(
        req.user!.userId,
        start,
        duration,
        existing._id.toString(),
        session,
      );

      if (hasConflict) {
        throw new ErrorResponse(
          "Appointment overlaps with another booking",
          409,
        );
      }

      Object.assign(existing, updateData);
      await existing.save({ session });

      return existing;
    },
  );

  return sendResponse(res, 200, appointment);
};

// @desc    Delete single appointment
// @route   DELETE /api/appointments/:id
// @access  Private
export const deleteAppointment = async (req: Request, res: Response) => {
  const appointment = await Appointment.findOneAndDelete({
    _id: req.params.id,
    professional: req.user!.userId,
  });

  if (!appointment) {
    throw new ErrorResponse("Appointment not found", 404);
  }

  return sendResponse(res, 204);
};

export const hasAppointmentConflict = async (
  professionalId: string,
  start: Date,
  duration: number,
  excludeAppointmentId?: string,
  session?: ClientSession,
) => {
  const end = getAppointmentEnd(start, duration);

  const query: QueryFilter<IAppointment> & { $expr?: any } = {
    professional: professionalId,
    status: "scheduled",
    start: { $lt: end },
    $expr: {
      $gt: [{ $add: ["$start", { $multiply: ["$duration", 60000] }] }, start],
    },
  };

  if (excludeAppointmentId) {
    query._id = { $ne: excludeAppointmentId };
  }

  const conflict = await Appointment.exists(query).session(session ?? null);

  return !!conflict;
};
