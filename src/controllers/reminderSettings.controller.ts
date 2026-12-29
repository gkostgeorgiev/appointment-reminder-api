import { Request, Response } from "express";
import { z } from "zod";
import { Appointment } from "../models/Appointment.js";
import { Professional } from "../models/Professional.js";
import { sendResponse } from "../utils/apiResponse.js";
import { ErrorResponse } from "../utils/errorResponse.js";
import { DEFAULT_REMINDER_TEMPLATE, renderReminder } from "../utils/reminderTemplate.js";
import {
  previewReminderSchema,
  updateReminderSettingsSchema,
} from "../validators/professionalSchemas.js";

type SettingsInput = z.infer<typeof updateReminderSettingsSchema>["body"];
type PreviewInput = z.infer<typeof previewReminderSchema>["body"];

const settingsResponse = (reminderTemplate: string | null | undefined) => ({
  reminderTemplate: reminderTemplate ?? null,
  effectiveTemplate: reminderTemplate ?? DEFAULT_REMINDER_TEMPLATE,
});

export const getReminderSettings = async (req: Request, res: Response) => {
  const professional = await Professional.findById(req.user!.userId)
    .select("reminderTemplate")
    .lean();
  if (!professional) throw new ErrorResponse("Professional not found", 404);

  return sendResponse(res, 200, settingsResponse(professional.reminderTemplate));
};

export const updateReminderSettings = async (req: Request, res: Response) => {
  const { reminderTemplate } = req.validated!.body as SettingsInput;
  const professional = await Professional.findByIdAndUpdate(
    req.user!.userId,
    { $set: { reminderTemplate } },
    { returnDocument: "after" },
  ).select("reminderTemplate").lean();
  if (!professional) throw new ErrorResponse("Professional not found", 404);

  return sendResponse(res, 200, settingsResponse(professional.reminderTemplate));
};

export const previewReminder = async (req: Request, res: Response) => {
  const { appointmentId, reminderTemplate } = req.validated!.body as PreviewInput;
  const appointment = await Appointment.findOne({
    _id: appointmentId,
    professional: req.user!.userId,
  }).select("start").lean();
  if (!appointment) throw new ErrorResponse("Appointment not found", 404);

  let template = reminderTemplate;
  if (template === undefined) {
    const professional = await Professional.findById(req.user!.userId)
      .select("reminderTemplate")
      .lean();
    if (!professional) throw new ErrorResponse("Professional not found", 404);
    template = professional.reminderTemplate;
  }

  return sendResponse(res, 200, renderReminder(template ?? DEFAULT_REMINDER_TEMPLATE, appointment.start));
};
