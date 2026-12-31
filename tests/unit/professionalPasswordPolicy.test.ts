import { describe, expect, it } from "vitest";
import {
  changePasswordSchema,
  registerProfessionalSchema,
  resetPasswordSchema,
} from "../../src/validators/professionalSchemas.js";

const validateNewPassword = (password: string) => [
  registerProfessionalSchema.safeParse({ body: { email: "doctor@example.com", password } }),
  resetPasswordSchema.safeParse({ body: { token: "reset-token", password } }),
  changePasswordSchema.safeParse({ body: { currentPassword: "old-password", newPassword: password } }),
];

describe("new professional password policy", () => {
  it.each([
    ["11 Unicode code points", "🦄".repeat(11), false],
    ["12 Unicode code points", "🦄".repeat(12), true],
    ["72 ASCII bytes", "A".repeat(71) + "!", true],
    ["73 ASCII bytes", "A".repeat(72) + "!", false],
    ["72 multibyte UTF-8 bytes", "🦄".repeat(18), true],
    ["73 multibyte UTF-8 bytes", "🦄".repeat(18) + "x", false],
    ["spaces and Unicode", "  пъстра фраза 🦄  ", true],
    ["common password", "123456789012", false],
    ["compromised password", "password1234", false],
  ])("%s is handled consistently across all three endpoints", (_label, password, expected) => {
    for (const result of validateNewPassword(password)) {
      expect(result.success).toBe(expected);
    }
  });

  it("explains why a blocklisted password is rejected", () => {
    const result = registerProfessionalSchema.safeParse({
      body: { email: "doctor@example.com", password: "password1234" },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toContain("common or compromised");
    }
  });
});
