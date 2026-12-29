export const DEFAULT_REMINDER_TEMPLATE = "Напомняне: Имате час утре в {time}.";

const GSM_BASIC = new Set(
  Array.from("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"),
);
const GSM_EXTENSION = new Set(Array.from("\f^{}\\[~]|€"));
const timeFormatter = new Intl.DateTimeFormat("bg-BG", {
  timeZone: "Europe/Sofia",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export const validateReminderTemplate = (template: string): string | null => {
  if (!template.trim()) return "Reminder template cannot be empty";

  for (const character of template) {
    const code = character.charCodeAt(0);
    if (character.length === 1 && code >= 0xd800 && code <= 0xdfff) {
      return "Reminder template contains invalid Unicode";
    }
  }

  const parts = template.split("{time}");
  if (parts.length !== 2 || parts.some((part) => /[{}]/.test(part))) {
    return "Reminder template must contain exactly one {time} and no other placeholders";
  }

  return null;
};

export const measureSms = (message: string) => {
  const characters = Array.from(message);
  const gsm = characters.every((character) =>
    GSM_BASIC.has(character) || GSM_EXTENSION.has(character),
  );
  const widths = characters.map((character) =>
    gsm ? (GSM_EXTENSION.has(character) ? 2 : 1) : character.length,
  );
  const units = widths.reduce((total, width) => total + width, 0);
  const singleLimit = gsm ? 160 : 70;
  const segmentLimit = gsm ? 153 : 67;
  let segments = units <= singleLimit ? 1 : 0;

  if (units > singleLimit) {
    let remaining = 0;
    for (const width of widths) {
      if (width > remaining) {
        segments += 1;
        remaining = segmentLimit;
      }
      remaining -= width;
    }
  }

  return {
    encoding: gsm ? "GSM-7" as const : "UCS-2" as const,
    units,
    segments,
    withinLimit: units <= singleLimit,
  };
};

export const renderReminder = (template: string, start: Date) => {
  const error = validateReminderTemplate(template);
  if (error) throw new Error(error);

  const message = template.replace("{time}", timeFormatter.format(start));
  return { message, ...measureSms(message) };
};
