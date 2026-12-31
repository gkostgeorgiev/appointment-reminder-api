import { z } from "../config/openapi.js";
import compromisedPasswords from "../data/compromised-passwords.json" with { type: "json" };
import { objectIdSchema } from "./commonSchemas.js";
import { renderReminder, validateReminderTemplate } from "../utils/reminderTemplate.js";

if (!Array.isArray(compromisedPasswords) || compromisedPasswords.length !== 46_285 ||
    compromisedPasswords.some((password) => typeof password !== "string" ||
      Array.from(password).length < 12 || Buffer.byteLength(password, "utf8") > 72)) {
  throw new Error("Offline password blocklist is missing or invalid");
}

const passwordBlocklist = new Set(compromisedPasswords);
if (passwordBlocklist.size !== compromisedPasswords.length) {
  throw new Error("Offline password blocklist contains duplicate entries");
}

const newPasswordSchema = z.string()
  .refine((password) => Array.from(password).length >= 12, {
    message: "Password must be at least 12 Unicode characters",
  })
  .refine((password) => Buffer.byteLength(password, "utf8") <= 72, {
    message: "Password must be at most 72 UTF-8 bytes",
  })
  .refine((password) => !passwordBlocklist.has(password), {
    message: "Password is common or compromised; choose a different password",
  });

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

      password: newPasswordSchema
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

      password: newPasswordSchema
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

      newPassword: newPasswordSchema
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