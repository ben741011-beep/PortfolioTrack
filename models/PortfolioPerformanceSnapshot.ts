import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { ObjectId, type IndexDescription } from "mongodb";
import clientPromise from "@/lib/mongodb";

export const performanceCollection = "portfolioPerformanceSnapshots";
export type PerformanceMarket = "tw" | "us";
export type PerformanceScope = { userId: string; familyMemberId: ObjectId };
export type PerformanceHolding = {
  stockCode: string;
  shares: number;
  principal: number;
  marketValue: number | null;
  unrealizedProfitLoss: number | null;
  quoteDate: string | null;
};
export type PerformanceSnapshot = PerformanceScope & {
  market: PerformanceMarket;
  currency: "TWD" | "USD";
  snapshotDate: string;
  sourceHash: string;
  holdings: PerformanceHolding[];
  totalPrincipal: number;
  totalMarketValue: number | null;
  complete: boolean;
  missingSymbols: string[];
  ledgerIssues: string[];
};
type SnapshotDocument = PerformanceSnapshot & { createdAt: Date; updatedAt: Date };

const number = { bsonType: ["double", "int", "long", "decimal"] };
const nullableNumber = { bsonType: [...number.bsonType, "null"] };
const datePattern = "^\\d{4}-\\d{2}-\\d{2}$";
const dateKey = { bsonType: "string", pattern: datePattern };
const symbol = { bsonType: "string", minLength: 1, maxLength: 20 };
const holdingFields = {
  stockCode: symbol,
  shares: { ...number, minimum: 0, exclusiveMinimum: true },
  principal: { ...number, minimum: 0 },
  marketValue: { ...nullableNumber, minimum: 0 },
  unrealizedProfitLoss: nullableNumber,
  quoteDate: { ...dateKey, bsonType: ["string", "null"] },
};
const fields = {
  userId: { bsonType: "string", minLength: 1, maxLength: 100 },
  familyMemberId: { bsonType: "objectId" },
  market: { enum: ["tw", "us"] },
  currency: { enum: ["TWD", "USD"] },
  snapshotDate: dateKey,
  sourceHash: { bsonType: "string", pattern: "^[a-f0-9]{64}$" },
  holdings: { bsonType: "array", items: {
    bsonType: "object", additionalProperties: false,
    required: Object.keys(holdingFields), properties: holdingFields,
  } },
  totalPrincipal: { ...number, minimum: 0 },
  totalMarketValue: { ...nullableNumber, minimum: 0 },
  complete: { bsonType: "bool" },
  missingSymbols: { bsonType: "array", items: symbol },
  ledgerIssues: { bsonType: "array", items: symbol },
  createdAt: { bsonType: "date" },
  updatedAt: { bsonType: "date" },
};
export const performanceValidator = { $jsonSchema: {
  bsonType: "object", additionalProperties: false, required: Object.keys(fields),
  properties: { _id: { bsonType: "objectId" }, ...fields },
} };
export const performanceIndexes: IndexDescription[] = [
  { name: "owner_market_date", key: { userId: 1, familyMemberId: 1, market: 1, snapshotDate: 1 }, unique: true },
  { name: "owner_date", key: { userId: 1, familyMemberId: 1, snapshotDate: 1 } },
];

export function performanceHash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function parsePerformanceYear(value: string | null, currentYear: number) {
  if (value === null) return currentYear;
  const year = Number(value);
  if (!/^\d{4}$/.test(value) || year < 2026 || year > currentYear) {
    throw new RangeError("請選擇有效的報表年度");
  }
  return year;
}

async function collection() {
  return (await clientPromise).db().collection<SnapshotDocument>(performanceCollection);
}

export async function listPerformanceSnapshots(scope: PerformanceScope, start: string, end: string) {
  return (await collection()).find({ ...scope, snapshotDate: { $gte: start, $lte: end } }).toArray();
}

// Keep derived values and their verification metadata out of the public API.
function snapshotValues(document: SnapshotDocument & { _id: ObjectId }): PerformanceSnapshot {
  const { _id, createdAt, updatedAt, ...values } = document;
  void _id; void createdAt; void updatedAt;
  return values;
}

export async function assertPerformanceCollectionReady() {
  const db = (await clientPromise).db();
  await db.command({ ping: 1 });
  const info = await db.listCollections({ name: performanceCollection }, { nameOnly: false }).next();
  const options = info?.options;
  if (!options || !isDeepStrictEqual(options.validator, performanceValidator) ||
      options.validationLevel !== "strict" || options.validationAction !== "error") {
    throw new PerformanceConflict("成果快照 collection 尚未建立，或驗證規則與程式不一致");
  }
  const indexes = (await (await collection()).indexes()).filter((index) => index.name !== "_id_");
  function normalize({ v, ns, key, ...options }: (typeof indexes)[number]) {
    void v; void ns;
    return { key: Object.entries(key), ...options };
  }
  if (indexes.length !== performanceIndexes.length || performanceIndexes.some(({ name, key, ...other }) =>
    !indexes.some((index) => isDeepStrictEqual(normalize(index), { name, key: Object.entries(key ?? {}), ...other })))) {
    throw new PerformanceConflict("成果快照索引與程式不一致");
  }
}

export class PerformanceConflict extends Error {}

export async function refreshPerformanceSnapshots(
  scope: PerformanceScope, start: string, end: string, snapshots: PerformanceSnapshot[],
  approval?: string,
) {
  const target = await collection();
  const filter = { ...scope, snapshotDate: { $gte: start, $lte: end } };
  const key = (item: PerformanceSnapshot) => `${item.market}/${item.snapshotDate}`;
  const existing = await target.find(filter).sort({ market: 1, snapshotDate: 1 }).toArray();
  const byKey = new Map(existing.map((item) => [key(item), item]));
  const changes = snapshots.flatMap((item) => {
    const previous = byKey.get(key(item));
    return previous && isDeepStrictEqual(snapshotValues(previous), item) ? [] : [{ item, previous }];
  });
  const preview = performanceHash({ scope, start, end, existing, snapshots });
  const inserted = changes.filter(({ previous }) => !previous).length;
  const result = {
    preview, insertedCount: inserted, modifiedCount: changes.length - inserted,
    skippedCount: snapshots.length - changes.length, failedCount: 0,
    targets: changes.map(({ item, previous }) => ({
      market: item.market, date: item.snapshotDate, action: previous ? "update" : "insert",
    })),
  };
  if (approval === undefined) return result;
  if (approval !== preview) throw new PerformanceConflict("資料或行情已變更，請重新預覽");
  if (!changes.length) return result;
  await assertPerformanceCollectionReady();
  const session = (await clientPromise).startSession();
  const now = new Date();
  const writes = changes.map((change) => ({
    ...change, id: change.previous?._id ?? new ObjectId(),
  }));
  async function verifyPersisted() {
    const persisted = await target.find({
      ...scope, _id: { $in: writes.map(({ id }) => id) },
    }).toArray();
    return writes.filter(({ id, item }) =>
      persisted.some((saved) => saved._id.equals(id) &&
        saved.updatedAt.getTime() === now.getTime() && isDeepStrictEqual(snapshotValues(saved), item)));
  }
  try {
    await session.withTransaction(async () => {
      const latest = await target.find(filter, { session }).sort({ market: 1, snapshotDate: 1 }).toArray();
      if (!isDeepStrictEqual(latest, existing)) throw new PerformanceConflict("快照已變更，請重新預覽");
      for (const { item, previous, id } of writes) {
        const exact = { _id: id, ...scope, market: item.market, snapshotDate: item.snapshotDate };
        if (previous) {
          const updated = await target.updateOne(exact, { $set: { ...item, updatedAt: now } }, { session });
          if (updated.matchedCount !== 1) throw new PerformanceConflict("快照已變更，請重新預覽");
        } else {
          await target.insertOne({ _id: id, ...item, createdAt: now, updatedAt: now }, { session });
        }
        const saved = await target.findOne(exact, { session });
        if (!saved || !isDeepStrictEqual(snapshotValues(saved), item)) throw new Error("快照寫入核對失敗");
      }
    });
  } catch (error) {
    if (error instanceof PerformanceConflict) throw error;
    const verified = await verifyPersisted().catch(() => null);
    if (verified?.length === writes.length) return result;
    const status = verified === null ? "持久化狀態未知" : `已核對 ${verified.length}/${writes.length} 筆寫入`;
    throw new PerformanceConflict(`儲存結果未完整確認（${status}），請重新預覽核對`);
  } finally {
    await session.endSession();
  }
  const verified = await verifyPersisted().catch(() => null);
  if (verified?.length !== writes.length) {
    throw new PerformanceConflict("快照交易已提交，寫入後核對未完成，請重新預覽確認目前資料");
  }
  return result;
}
