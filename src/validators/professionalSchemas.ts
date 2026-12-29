import { z } from "../config/openapi.js";
import { objectIdSchema } from "./commonSchemas.js";
import { renderReminder, validateReminderTemplate } from "../utils/reminderTemplate.js";

const reminderTemplateSchema = z.string().superRefine((template, ctx) => {
  const error = validateReminderTemplate(template);
  if (error) ctx.addIssue({ code: "custom", message: error });
});

export const updateReminderSettingsSchema = z.object({
  body: z.object({
    reminderTemplate: reminderTemplateSchema.superRefine((template, ctx) => {
      if (!validateReminderTemplate(template) &&
          !renderReminder(template, new Date("2026-01-01T00:00:00Z")).withinLimit) {
        ctx.addIssue({ code: "custom", message: "Reminder must fit in one SMS segment" });
      }
    }).nullable(),
  }).strict(),
});

export const previewReminderSchema = z.object({
  body: z.object({
    appointmentId: objectIdSchema("appointment"),
    reminderTemplate: reminderTemplateSchema.nullable().optional(),
  }).strict(),
});

export const registerProfessionalSchema = z.object({
  body: z
    .object({
      email: z
        .string()
        .trim()
        .pipe(z.email())
        .openapi({ example: "doctor@example.com" }),

      password: z
        .string()
        .min(8)
        .openapi({ example: "securePassword123" }),

      profession: z
        .string()
        .min(1)
        .optional()
        .openapi({ example: "Dentist" }),
    })
    .strict(),
});

export const loginProfessionalSchema = z.object({
  body: z
    .object({
      email: z
        .string()
        .trim()
        .pipe(z.email())
        .openapi({ example: "doctor@example.com" }),

      password: z
        .string()
        .min(8)
        .openapi({ example: "securePassword123" }),
    })
    .strict(),
});

export const forgotPasswordSchema = z.object({
  body: z
    .object({
      email: z
        .string()
        .trim()
        .pipe(z.email())
        .openapi({ example: "doctor@example.com" }),
    })
    .strict(),
});

export const resetPasswordSchema = z.object({
  body: z
    .object({
      token: z
        .string()
        .min(1)
        .openapi({ example: "9f1c2e...64-hex-chars" }),

      password: z
        .string()
        .min(8)
        .openapi({ example: "newSecurePassword123" }),
    })
    .strict(),
});

export const changePasswordSchema = z.object({
  body: z
    .object({
      currentPassword: z
        .string()
        .min(1)
        .openapi({ example: "securePassword123" }),

      newPassword: z
        .string()
        .min(8)
        .openapi({ example: "newSecurePassword123" }),
    })
    .strict()
    .refine((data) => data.newPassword !== data.currentPassword, {
      message: "New password must be different from the current password",
      path: ["newPassword"],
    }),
});

export const verifyEmailSchema = z.object({
  body: z
    .object({
      token: z
        .string()
        .min(1)
        .openapi({ example: "9f1c2e...64-hex-chars" }),
    })
    .strict(),
});

export const resendVerificationSchema = z.object({
  body: z
    .object({
      email: z
        .string()
        .trim()
        .pipe(z.email())
        .openapi({ example: "doctor@example.com" }),
    })
    .strict(),
});