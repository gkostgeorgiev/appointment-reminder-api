import { sendSms } from "./smsService.js";
import { IAppointmentPopulated } from "../models/Appointment.js";
import { Professional } from "../models/Professional.js";
import { DEFAULT_REMINDER_TEMPLATE, renderReminder } from "../utils/reminderTemplate.js";

export const sendAppointmentReminder = async (appointment: IAppointmentPopulated) => {
  const professional = await Professional.findById(appointment.professional)
    .select("reminderTemplate")
    .lean();
  if (!professional) throw new Error("Reminder professional not found");

  const rendered = renderReminder(
    professional.reminderTemplate ?? DEFAULT_REMINDER_TEMPLATE,
    appointment.start,
  );
  if (!rendered.withinLimit) throw new Error("Reminder exceeds one SMS segment");

  await sendSms(appointment.customer.phone, rendered.message);
};
