import { describe, expect, it } from "vitest";
import {
  DEFAULT_REMINDER_TEMPLATE,
  measureSms,
  renderReminder,
  validateReminderTemplate,
} from "../../src/utils/reminderTemplate.js";

describe("reminder template", () => {
  it("uses Sofia time in winter, summer and across daylight-saving transitions", () => {
    expect(renderReminder("{time}", new Date("2026-01-15T12:05:00Z")).message).toBe("14:05");
    expect(renderReminder("{time}", new Date("2026-07-15T12:05:00Z")).message).toBe("15:05");
    expect(renderReminder("{time}", new Date("2026-03-29T00:59:00Z")).message).toBe("02:59");
    expect(renderReminder("{time}", new Date("2026-03-29T01:00:00Z")).message).toBe("04:00");
    expect(renderReminder(DEFAULT_REMINDER_TEMPLATE, new Date("2026-01-15T12:05:00Z")).message)
      .toBe("Напомняне: Имате час утре в 14:05.");
  });

  it("requires exactly one time placeholder and valid Unicode", () => {
    for (const template of ["", "Hello", "{time} {time}", "{date} {time}", "{time} {", "\ud800{time}"]) {
      expect(validateReminderTemplate(template)).not.toBeNull();
    }
    expect(validateReminderTemplate("Вашият час: {time}")).toBeNull();
  });

  it("counts GSM septets including extension characters at the segment boundary", () => {
    expect(measureSms("a".repeat(158) + "^")).toMatchObject({
      encoding: "GSM-7", units: 160, segments: 1, withinLimit: true,
    });
    expect(measureSms("a".repeat(159) + "^")).toMatchObject({
      units: 161, segments: 2, withinLimit: false,
    });
    expect(measureSms("a".repeat(152) + "^" + "a".repeat(152)).segments).toBe(3);
  });

  it("counts Unicode UTF-16 units without splitting surrogate pairs", () => {
    expect(measureSms("я".repeat(68) + "😀")).toMatchObject({
      encoding: "UCS-2", units: 70, segments: 1, withinLimit: true,
    });
    expect(measureSms("я".repeat(69) + "😀")).toMatchObject({
      units: 71, segments: 2, withinLimit: false,
    });
    expect(measureSms("я".repeat(66) + "😀" + "я".repeat(66)).segments).toBe(3);
  });
});
