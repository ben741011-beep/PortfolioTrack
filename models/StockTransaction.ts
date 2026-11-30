import { ObjectId, type Collection, type IndexDescription, type WithId } from "mongodb";

import clientPromise from "@/lib/mongodb";
import {
  applyStockTrade,
  calculateStockTrade,
  getStockPositionCollection,
  STOCK_ASSET_TYPES,
  type StockPositionDocument,
  type StockTradeCalculation,
  type StockTradeInput,
  type StockTradeResult,
} from "@/models/StockPosition";
import { parseTradeDate } from "@/models/TradeDate";
import {
  applyTradeToPosition,
  deriveOpeningPosition,
} from "@/models/TransactionLedger";

export const STOCK_TRANSACTION_COLLECTION = "stockTransactions";
export const stockTransactionIndexes: IndexDescription[] = [
  {
    key: { userId: 1, familyMemberId: 1, occurredAt: -1 },
    name: "userId_1_familyMemberId_1_occurredAt_-1",
  },
  {
    key: { userId: 1, familyMemberId: 1, stockCode: 1, occurredAt: -1 },
    name: "userId_1_familyMemberId_1_stockCode_1_occurredAt_-1",
  },
];

export interface StockTransactionDocument {
  userId: string;
  familyMemberId: ObjectId;
  stockCode: string;
  stockName: string;
  assetType: StockPositionDocument["assetType"];
  side: StockTradeInput["side"];
  shares: number;
  price: number;
  grossAmount: number;
  transactionFee: number;
  transactionTax: number;
  cashAmount: number;
  costBasisReduction: number;
  realizedProfitLoss: number;
  afterShares: number;
  afterPrincipal: number;
  occurredAt: Date;
  createdAt: Date;
}

type SuccessfulStockTradeResult = Extract<StockTradeResult, { status: "success" }>;

export type RecordedStockTradeResult =
  | Exclude<StockTradeResult, { status: "success" }>
  | (SuccessfulStockTradeResult & {
      transaction: WithId<StockTransactionDocument>;
    });

export type UpdateStockTransactionInput = {
  shares: number;
  price: number;
  occurredAt: Date;
};

export type StockTransactionMutationResult =
  | { status: "notFound" }
  | {
      status: "success";
      transaction: WithId<StockTransactionDocument> | null;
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

  if (!Number.isFinite(numberValue) || numberValue <= 0) {
    throw new TypeError(`${fieldName}必須是大於 0 的數字`);
  }

  return numberValue;
}

export function parseStockTransactionId(value: string) {
  if (!ObjectId.isValid(value)) {
    throw new TypeError("交易 ID 格式不正確");
  }

  const objectId = new ObjectId(value);
  if (objectId.toHexString() !== value.toLowerCase()) {
    throw new TypeError("交易 ID 格式不正確");
  }

  return objectId;
}

export function parseUpdateStockTransactionInput(
  value: unknown,
): UpdateStockTransactionInput {
  const input = parseObject(value, ["shares", "price", "tradeDate"]);
  const shares = parsePositiveNumber(input.shares, "交易股數");

  if (!Number.isSafeInteger(shares)) {
    throw new TypeError("台股交易股數必須是正整數");
  }

  return {
    shares,
    price: parsePositiveNumber(input.price, "每股成交價"),
    occurredAt: parseTradeDate(input.tradeDate),
  };
}

export const stockTransactionJsonSchema = {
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
    "transactionTax",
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
    stockCode: { bsonType: "string", minLength: 1, maxLength: 20 },
    stockName: { bsonType: "string", minLength: 1, maxLength: 100 },
    assetType: { enum: STOCK_ASSET_TYPES },
    side: { enum: ["buy", "sell"] },
    shares: { bsonType: ["int", "long"], minimum: 1 },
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
    transactionTax: {
      bsonType: ["int", "long", "double", "decimal"],
      minimum: 0,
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
    afterShares: { bsonType: ["int", "long"], minimum: 0 },
    afterPrincipal: {
      bsonType: ["int", "long", "double", "decimal"],
      minimum: 0,
    },
    occurredAt: { bsonType: "date" },
    createdAt: { bsonType: "date" },
  },
} as const;

export async function listPerformanceTwTrades(userId: string, familyMemberId: ObjectId) {
  return (await getStockTransactionCollection()).find({ userId, familyMemberId }).toArray();
}

export async function getStockTransactionCollection(): Promise<
  Collection<StockTransactionDocument>
> {
  const client = await clientPromise;
  return client
    .db()
    .collection<StockTransactionDocument>(STOCK_TRANSACTION_COLLECTION);
}

export async function listStockTransactions(userId: string, familyMemberId: ObjectId) {
  const collection = await getStockTransactionCollection();
  return collection
    .find({ userId, familyMemberId })
    .sort({ occurredAt: -1 })
    .limit(200)
    .toArray();
}

export function serializeStockTransaction(
  document: WithId<StockTransactionDocument>,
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
    transactionTax: document.transactionTax,
    cashAmount: document.cashAmount,
    costBasisReduction: document.costBasisReduction,
    realizedProfitLoss: document.realizedProfitLoss,
    afterShares: document.afterShares,
    afterPrincipal: document.afterPrincipal,
    occurredAt: document.occurredAt.toISOString(),
    createdAt: document.createdAt.toISOString(),
  };
}

export async function applyAndRecordStockTrade(
  userId: string,
  familyMemberId: ObjectId,
  input: StockTradeInput,
  stock: Pick<StockPositionDocument, "stockCode" | "stockName" | "assetType">,
  calculation: StockTradeCalculation,
): Promise<RecordedStockTradeResult> {
  const client = await clientPromise;
  const session = client.startSession();
  let outcome: RecordedStockTradeResult | undefined;

  try {
    await session.withTransaction(async () => {
      const tradeResult = await applyStockTrade(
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
      const document: StockTransactionDocument = {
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
      const collection = await getStockTransactionCollection();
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
    throw new Error("交易未產生執行結果");
  }

  return outcome;
}

async function mutateStockTransaction(
  userId: string,
  familyMemberId: ObjectId,
  id: ObjectId,
  input: UpdateStockTransactionInput | null,
): Promise<StockTransactionMutationResult> {
  const client = await clientPromise;
  const session = client.startSession();
  let outcome: StockTransactionMutationResult | undefined;

  try {
    await session.withTransaction(async () => {
      const transactionCollection = await getStockTransactionCollection();
      const positionCollection = await getStockPositionCollection();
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
        throw new Error("找不到此股票的交易鏈，已停止修改");
      }

      const existingPosition = await positionCollection.findOne(
        { userId, familyMemberId, stockCode: target.stockCode },
        { session },
      );
      const latestTransaction = transactions[transactions.length - 1];
      if (
        (latestTransaction.afterShares === 0 && existingPosition) ||
        (latestTransaction.afterShares > 0 &&
          (!existingPosition ||
            existingPosition.shares !== latestTransaction.afterShares ||
            Math.abs(
              existingPosition.principal - latestTransaction.afterPrincipal,
            ) > 1e-6))
      ) {
        throw new TypeError(
          "目前庫存與最新交易紀錄不一致，已停止修改以避免覆寫資料",
        );
      }

      let positionState = deriveOpeningPosition(transactions[0], 0);
      const replayedTransactions: WithId<StockTransactionDocument>[] = [];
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
        const calculation = calculateStockTrade(
          {
            stockCode: candidate.stockCode,
            side: candidate.side,
            shares: candidate.shares,
            price: candidate.price,
            occurredAt: candidate.occurredAt,
          },
          candidate.assetType,
        );
        const replayedPosition = applyTradeToPosition(
          positionState,
          {
            side: candidate.side,
            shares: candidate.shares,
            cashAmount: calculation.cashAmount,
          },
          0,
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
                transactionTax: replayed.transactionTax,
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
          throw new Error("刪除交易時資料已變更，請重新整理後再試");
        }
        deletedCount = deleteResult.deletedCount;
      }

      const now = new Date();

      if (positionState.shares === 0) {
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
        (positionState.shares === 0 && verifiedPosition) ||
        (positionState.shares > 0 &&
          (!verifiedPosition ||
            verifiedPosition.shares !== positionState.shares ||
            Math.abs(verifiedPosition.principal - positionState.principal) >
              1e-6))
      ) {
        throw new Error("交易重算後的台股庫存查回驗證失敗");
      }

      const transaction = input
        ? await transactionCollection.findOne(
            { _id: id, userId, familyMemberId },
            { session },
          )
        : null;

      if (input && !transaction) {
        throw new Error("修改後無法依交易 ID 查回驗證");
      }
      if (!input) {
        const deleted = await transactionCollection.findOne(
          { _id: id, userId, familyMemberId },
          { session },
        );
        if (deleted) throw new Error("刪除後交易紀錄仍存在");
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

  if (!outcome) throw new Error("交易修改未產生執行結果");
  return outcome;
}

export function updateStockTransaction(
  userId: string,
  familyMemberId: ObjectId,
  id: ObjectId,
  input: UpdateStockTransactionInput,
) {
  return mutateStockTransaction(userId, familyMemberId, id, input);
}

export function deleteStockTransaction(
  userId: string,
  familyMemberId: ObjectId,
  id: ObjectId,
) {
  return mutateStockTransaction(userId, familyMemberId, id, null);
}
