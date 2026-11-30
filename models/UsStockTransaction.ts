import { ObjectId, type Collection, type IndexDescription, type WithId } from "mongodb";

import clientPromise from "@/lib/mongodb";
import {
  applyUsStockTrade,
  calculateUsStockTrade,
  getUsStockPositionCollection,
  US_STOCK_ASSET_TYPES,
  type UsStockPositionDocument,
  type UsStockTradeCalculation,
  type UsStockTradeInput,
  type UsStockTradeResult,
} from "@/models/UsStockPosition";
import { parseTradeDate } from "@/models/TradeDate";
import {
  applyTradeToPosition,
  deriveOpeningPosition,
} from "@/models/TransactionLedger";

export const US_STOCK_TRANSACTION_COLLECTION = "usStockTransactions";
export const usStockTransactionIndexes: IndexDescription[] = [
  {
    key: { userId: 1, familyMemberId: 1, occurredAt: -1 },
    name: "userId_1_familyMemberId_1_occurredAt_-1",
  },
  {
    key: { userId: 1, familyMemberId: 1, stockCode: 1, occurredAt: -1 },
    name: "userId_1_familyMemberId_1_stockCode_1_occurredAt_-1",
  },
];

export interface UsStockTransactionDocument {
  userId: string;
  familyMemberId: ObjectId;
  stockCode: string;
  stockName: string;
  assetType: UsStockPositionDocument["assetType"];
  side: UsStockTradeInput["side"];
  shares: number;
  price: number;
  grossAmount: number;
  transactionFee: number;
  secFee: number;
  tafFee: number;
  cashAmount: number;
  costBasisReduction: number;
  realizedProfitLoss: number;
  afterShares: number;
  afterPrincipal: number;
  occurredAt: Date;
  createdAt: Date;
}

type SuccessfulUsStockTradeResult = Extract<
  UsStockTradeResult,
  { status: "success" }
>;

export type RecordedUsStockTradeResult =
  | Exclude<UsStockTradeResult, { status: "success" }>
  | (SuccessfulUsStockTradeResult & {
      transaction: WithId<UsStockTransactionDocument>;
    });

export type UpdateUsStockTransactionInput = {
  shares: number;
  price: number;
  occurredAt: Date;
};

export type UsStockTransactionMutationResult =
  | { status: "notFound" }
  | {
      status: "success";
      transaction: WithId<UsStockTransactionDocument> | null;
      replayedCount: number;
      deletedCount: number;
    };

function parseObject(
  value: unknown,
  allowedFields: readonly string[],
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Request body 必須是 JSON object");
  }

  const input = value as Record<string, unknown>;
  const allowedFieldSet = new Set(allowedFields);
  const unexpectedField = Object.keys(input).find(
    (field) => !allowedFieldSet.has(field),
  );

  if (unexpectedField) {
    throw new TypeError(`不支援欄位：${unexpectedField}`);
  }

  return input;
}

function parsePositiveNumber(value: unknown, fieldName: string) {
  const numberValue =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : Number.NaN;

  if (
    !Number.isFinite(numberValue) ||
    numberValue <= 0 ||
    numberValue > Number.MAX_SAFE_INTEGER
  ) {
    throw new TypeError(`${fieldName}必須是大於 0 的有效數字`);
  }

  return numberValue;
}

export function parseUsStockTransactionId(value: string) {
  if (!ObjectId.isValid(value)) {
    throw new TypeError("美股交易 ID 格式不正確");
  }

  const objectId = new ObjectId(value);
  if (objectId.toHexString() !== value.toLowerCase()) {
    throw new TypeError("美股交易 ID 格式不正確");
  }

  return objectId;
}

export function parseUpdateUsStockTransactionInput(
  value: unknown,
): UpdateUsStockTransactionInput {
  const input = parseObject(value, ["shares", "price", "tradeDate"]);

  return {
    shares: parsePositiveNumber(input.shares, "交易股數"),
    price: parsePositiveNumber(input.price, "每股成交價"),
    occurredAt: parseTradeDate(input.tradeDate),
  };
}

export const usStockTransactionJsonSchema = {
  bsonType: "object",
  required: [
    "userId",
    "familyMemberId",
    "stockCode",
    "stockName",
    "assetType",
    "side",
    "shares",
    "price",
    "grossAmount",
    "transactionFee",
    "secFee",
    "tafFee",
    "cashAmount",
    "costBasisReduction",
    "realizedProfitLoss",
    "afterShares",
    "afterPrincipal",
    "occurredAt",
    "createdAt",
  ],
  additionalProperties: false,
  properties: {
    _id: { bsonType: "objectId" },
    userId: { bsonType: "string", minLength: 1, maxLength: 100 },
    familyMemberId: { bsonType: "objectId" },
    stockCode: { bsonType: "string", minLength: 1, maxLength: 10 },
    stockName: { bsonType: "string", minLength: 1, maxLength: 100 },
    assetType: { enum: US_STOCK_ASSET_TYPES },
    side: { enum: ["buy", "sell"] },
    shares: {
      bsonType: ["int", "long", "double", "decimal"],
      minimum: 0,
      exclusiveMinimum: true,
    },
    price: {
      bsonType: ["int", "long", "double", "decimal"],
      minimum: 0,
      exclusiveMinimum: true,
    },
    grossAmount: {
      bsonType: ["int", "long", "double", "decimal"],
      minimum: 0,
      exclusiveMinimum: true,
    },
    transactionFee: {
      bsonType: ["int", "long", "double", "decimal"],
      minimum: 0,
    },
    secFee: {
      bsonType: ["int", "long", "double", "decimal"],
      minimum: 0,
    },
    tafFee: {
      bsonType: ["int", "long", "double", "decimal"],
      minimum: 0,
      maximum: 9.79,
    },
    cashAmount: {
      bsonType: ["int", "long", "double", "decimal"],
      minimum: 0,
      exclusiveMinimum: true,
    },
    costBasisReduction: {
      bsonType: ["int", "long", "double", "decimal"],
      minimum: 0,
    },
    realizedProfitLoss: {
      bsonType: ["int", "long", "double", "decimal"],
    },
    afterShares: {
      bsonType: ["int", "long", "double", "decimal"],
      minimum: 0,
    },
    afterPrincipal: {
      bsonType: ["int", "long", "double", "decimal"],
      minimum: 0,
    },
    occurredAt: { bsonType: "date" },
    createdAt: { bsonType: "date" },
  },
} as const;

export async function listPerformanceUsTrades(userId: string, familyMemberId: ObjectId) {
  return (await getUsStockTransactionCollection()).find({ userId, familyMemberId }).toArray();
}

export async function getUsStockTransactionCollection(): Promise<
  Collection<UsStockTransactionDocument>
> {
  const client = await clientPromise;
  return client
    .db()
    .collection<UsStockTransactionDocument>(US_STOCK_TRANSACTION_COLLECTION);
}

export async function listUsStockTransactions(
  userId: string,
  familyMemberId: ObjectId,
) {
  const collection = await getUsStockTransactionCollection();
  return collection
    .find({ userId, familyMemberId })
    .sort({ occurredAt: -1 })
    .limit(200)
    .toArray();
}

export function serializeUsStockTransaction(
  document: WithId<UsStockTransactionDocument>,
) {
  return {
    id: document._id.toHexString(),
    stockCode: document.stockCode,
    stockName: document.stockName,
    assetType: document.assetType,
    side: document.side,
    shares: document.shares,
    price: document.price,
    grossAmount: document.grossAmount,
    transactionFee: document.transactionFee,
    secFee: document.secFee,
    tafFee: document.tafFee,
    cashAmount: document.cashAmount,
    costBasisReduction: document.costBasisReduction,
    realizedProfitLoss: document.realizedProfitLoss,
    afterShares: document.afterShares,
    afterPrincipal: document.afterPrincipal,
    occurredAt: document.occurredAt.toISOString(),
    createdAt: document.createdAt.toISOString(),
  };
}

export async function applyAndRecordUsStockTrade(
  userId: string,
  familyMemberId: ObjectId,
  input: UsStockTradeInput,
  stock: Pick<UsStockPositionDocument, "stockCode" | "stockName" | "assetType">,
  calculation: UsStockTradeCalculation,
): Promise<RecordedUsStockTradeResult> {
  const client = await clientPromise;
  const session = client.startSession();
  let outcome: RecordedUsStockTradeResult | undefined;

  try {
    await session.withTransaction(async () => {
      const tradeResult = await applyUsStockTrade(
        userId,
        familyMemberId,
        input,
        stock,
        calculation,
        session,
      );

      if (tradeResult.status !== "success") {
        outcome = tradeResult;
        return;
      }

      const now = new Date();
      const document: UsStockTransactionDocument = {
        userId,
        familyMemberId,
        stockCode: stock.stockCode,
        stockName: stock.stockName,
        assetType: stock.assetType,
        side: input.side,
        shares: input.shares,
        price: input.price,
        ...calculation,
        costBasisReduction: tradeResult.costBasisReduction,
        realizedProfitLoss: tradeResult.realizedProfitLoss,
        afterShares: tradeResult.document?.shares ?? 0,
        afterPrincipal: tradeResult.document?.principal ?? 0,
        occurredAt: input.occurredAt,
        createdAt: now,
      };
      const collection = await getUsStockTransactionCollection();
      const insertResult = await collection.insertOne(document, { session });
      const transaction = await collection.findOne(
        { _id: insertResult.insertedId, userId, familyMemberId },
        { session },
      );

      if (!transaction) {
        throw new Error("新增後無法依交易 ID 查回驗證");
      }

      outcome = { ...tradeResult, transaction };
    });
  } finally {
    await session.endSession();
  }

  if (!outcome) {
    throw new Error("美股交易未產生結果");
  }

  return outcome;
}

async function mutateUsStockTransaction(
  userId: string,
  familyMemberId: ObjectId,
  id: ObjectId,
  input: UpdateUsStockTransactionInput | null,
): Promise<UsStockTransactionMutationResult> {
  const client = await clientPromise;
  const session = client.startSession();
  let outcome: UsStockTransactionMutationResult | undefined;

  try {
    await session.withTransaction(async () => {
      const transactionCollection = await getUsStockTransactionCollection();
      const positionCollection = await getUsStockPositionCollection();
      const target = await transactionCollection.findOne(
        { _id: id, userId, familyMemberId },
        { session },
      );

      if (!target) {
        outcome = { status: "notFound" };
        return;
      }

      const transactions = await transactionCollection
        .find(
          {
            userId,
            familyMemberId,
            stockCode: target.stockCode,
          },
          { session },
        )
        .sort({ createdAt: 1, _id: 1 })
        .toArray();

      if (transactions.length === 0) {
        throw new Error("找不到此美股的交易鏈，已停止修改");
      }

      const existingPosition = await positionCollection.findOne(
        { userId, familyMemberId, stockCode: target.stockCode },
        { session },
      );
      const latestTransaction = transactions[transactions.length - 1];
      if (
        (latestTransaction.afterShares <= 1e-9 && existingPosition) ||
        (latestTransaction.afterShares > 1e-9 &&
          (!existingPosition ||
            Math.abs(existingPosition.shares - latestTransaction.afterShares) >
              1e-9 ||
            Math.abs(
              existingPosition.principal - latestTransaction.afterPrincipal,
            ) > 1e-6))
      ) {
        throw new TypeError(
          "目前美股庫存與最新交易紀錄不一致，已停止修改以避免覆寫資料",
        );
      }

      let positionState = deriveOpeningPosition(transactions[0], 1e-9);
      const replayedTransactions: WithId<UsStockTransactionDocument>[] = [];
      const operations = [];

      for (const transaction of transactions) {
        if (!input && transaction._id.equals(id)) continue;

        const candidate =
          input && transaction._id.equals(id)
            ? {
                ...transaction,
                shares: input.shares,
                price: input.price,
                occurredAt: input.occurredAt,
              }
            : transaction;
        const calculation = calculateUsStockTrade({
          stockCode: candidate.stockCode,
          side: candidate.side,
          shares: candidate.shares,
          price: candidate.price,
          occurredAt: candidate.occurredAt,
        });
        const replayedPosition = applyTradeToPosition(
          positionState,
          {
            side: candidate.side,
            shares: candidate.shares,
            cashAmount: calculation.cashAmount,
          },
          1e-9,
        );
        positionState = {
          shares: replayedPosition.shares,
          principal: replayedPosition.principal,
        };
        const replayed = {
          ...candidate,
          ...calculation,
          costBasisReduction: replayedPosition.costBasisReduction,
          realizedProfitLoss: replayedPosition.realizedProfitLoss,
          afterShares: positionState.shares,
          afterPrincipal: positionState.principal,
        };

        replayedTransactions.push(replayed);
        operations.push({
          updateOne: {
            filter: { _id: transaction._id, userId, familyMemberId },
            update: {
              $set: {
                shares: replayed.shares,
                price: replayed.price,
                grossAmount: replayed.grossAmount,
                transactionFee: replayed.transactionFee,
                secFee: replayed.secFee,
                tafFee: replayed.tafFee,
                cashAmount: replayed.cashAmount,
                costBasisReduction: replayed.costBasisReduction,
                realizedProfitLoss: replayed.realizedProfitLoss,
                afterShares: replayed.afterShares,
                afterPrincipal: replayed.afterPrincipal,
                occurredAt: replayed.occurredAt,
              },
            },
          },
        });
      }

      if (operations.length > 0) {
        await transactionCollection.bulkWrite(operations, { session });
      }

      let deletedCount = 0;
      if (!input) {
        const deleteResult = await transactionCollection.deleteOne(
          { _id: id, userId, familyMemberId },
          { session },
        );
        if (deleteResult.deletedCount !== 1) {
          throw new Error("刪除美股交易時資料已變更，請重新整理後再試");
        }
        deletedCount = deleteResult.deletedCount;
      }

      const now = new Date();

      if (positionState.shares <= 1e-9) {
        if (existingPosition) {
          await positionCollection.deleteOne(
            { _id: existingPosition._id, userId, familyMemberId },
            { session },
          );
        }
      } else {
        await positionCollection.updateOne(
          { userId, familyMemberId, stockCode: target.stockCode },
          {
            $set: {
              stockName: target.stockName,
              assetType: target.assetType,
              shares: positionState.shares,
              principal: positionState.principal,
              updatedAt: now,
            },
            $setOnInsert: {
              userId,
              familyMemberId,
              stockCode: target.stockCode,
              createdAt: transactions[0].createdAt,
            },
          },
          { upsert: true, session },
        );
      }

      const verifiedPosition = await positionCollection.findOne(
        { userId, familyMemberId, stockCode: target.stockCode },
        { session },
      );
      if (
        (positionState.shares <= 1e-9 && verifiedPosition) ||
        (positionState.shares > 1e-9 &&
          (!verifiedPosition ||
            Math.abs(verifiedPosition.shares - positionState.shares) > 1e-9 ||
            Math.abs(verifiedPosition.principal - positionState.principal) >
              1e-6))
      ) {
        throw new Error("交易重算後的美股庫存查回驗證失敗");
      }

      const transaction = input
        ? await transactionCollection.findOne(
            { _id: id, userId, familyMemberId },
            { session },
          )
        : null;

      if (input && !transaction) {
        throw new Error("修改後無法依美股交易 ID 查回驗證");
      }
      if (!input) {
        const deleted = await transactionCollection.findOne(
          { _id: id, userId, familyMemberId },
          { session },
        );
        if (deleted) throw new Error("刪除後美股交易紀錄仍存在");
      }

      outcome = {
        status: "success",
        transaction,
        replayedCount: replayedTransactions.length,
        deletedCount,
      };
    });
  } finally {
    await session.endSession();
  }

  if (!outcome) throw new Error("美股交易修改未產生執行結果");
  return outcome;
}

export function updateUsStockTransaction(
  userId: string,
  familyMemberId: ObjectId,
  id: ObjectId,
  input: UpdateUsStockTransactionInput,
) {
  return mutateUsStockTransaction(userId, familyMemberId, id, input);
}

export function deleteUsStockTransaction(
  userId: string,
  familyMemberId: ObjectId,
  id: ObjectId,
) {
  return mutateUsStockTransaction(userId, familyMemberId, id, null);
}
