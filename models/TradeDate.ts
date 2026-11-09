const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;
const TRADE_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function taipeiDateKey(date: Date = new Date()): string {
  return new Date(date.getTime() + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
}

export function parseTradeDate(value: unknown, now: Date = new Date()): Date {
  if (typeof value !== "string") {
    throw new TypeError("交易日期必須是 YYYY-MM-DD 格式");
  }

  const match = TRADE_DATE_PATTERN.exec(value);

  if (!match) {
    throw new TypeError("交易日期必須是 YYYY-MM-DD 格式");
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const occurredAt = new Date(Date.UTC(year, month - 1, day, 4));

  if (
    occurredAt.getUTCFullYear() !== year ||
    occurredAt.getUTCMonth() !== month - 1 ||
    occurredAt.getUTCDate() !== day
  ) {
    throw new TypeError("交易日期不是有效日期");
  }

  if (value > taipeiDateKey(now)) {
    throw new TypeError("交易日期不可晚於今天");
  }

  return occurredAt;
}
