import { MongoServerError } from "mongodb";
import { NextResponse } from "next/server";

import {
  familyMemberRequiredResponse,
  getAuthenticatedPortfolioContext,
  unauthorizedResponse,
} from "@/lib/auth-session";
import {
  deleteStockTransaction,
  parseStockTransactionId,
  parseUpdateStockTransactionInput,
  serializeStockTransaction,
  updateStockTransaction,
} from "@/models/StockTransaction";

export const runtime = "nodejs";

type StockTransactionRouteContext = {
  params: Promise<{ id: string }>;
};

function conflictResponse() {
  return NextResponse.json(
    { error: "交易資料已被其他操作更新，請重新整理後再試" },
    { status: 409 },
  );
}

export async function PATCH(
  request: Request,
  context: StockTransactionRouteContext,
) {
  try {
    const portfolioContext = await getAuthenticatedPortfolioContext(
      request.headers,
    );
    if (!portfolioContext) return unauthorizedResponse();
    if (!portfolioContext.familyMemberId) return familyMemberRequiredResponse();

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Request body 必須是有效的 JSON" },
        { status: 400 },
      );
    }

    const { id } = await context.params;
    const result = await updateStockTransaction(
      portfolioContext.userId,
      portfolioContext.familyMemberId,
      parseStockTransactionId(id),
      parseUpdateStockTransactionInput(body),
    );

    if (result.status === "notFound") {
      return NextResponse.json({ error: "找不到此交易紀錄" }, { status: 404 });
    }
    if (!result.transaction) {
      throw new Error("修改完成但無法取得交易紀錄");
    }

    return NextResponse.json({
      item: serializeStockTransaction(result.transaction),
      replayedCount: result.replayedCount,
      deletedCount: 0,
    });
  } catch (error) {
    if (error instanceof TypeError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (
      error instanceof MongoServerError &&
      (error.code === 112 || error.hasErrorLabel("TransientTransactionError"))
    ) {
      return conflictResponse();
    }

    console.error("Failed to update stock transaction", error);
    return NextResponse.json({ error: "修改交易紀錄失敗" }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: StockTransactionRouteContext,
) {
  try {
    const portfolioContext = await getAuthenticatedPortfolioContext(
      request.headers,
    );
    if (!portfolioContext) return unauthorizedResponse();
    if (!portfolioContext.familyMemberId) return familyMemberRequiredResponse();

    const { id } = await context.params;
    const result = await deleteStockTransaction(
      portfolioContext.userId,
      portfolioContext.familyMemberId,
      parseStockTransactionId(id),
    );

    if (result.status === "notFound") {
      return NextResponse.json({ error: "找不到此交易紀錄" }, { status: 404 });
    }

    return NextResponse.json({
      id,
      replayedCount: result.replayedCount,
      deletedCount: result.deletedCount,
    });
  } catch (error) {
    if (error instanceof TypeError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (
      error instanceof MongoServerError &&
      (error.code === 112 || error.hasErrorLabel("TransientTransactionError"))
    ) {
      return conflictResponse();
    }

    console.error("Failed to delete stock transaction", error);
    return NextResponse.json({ error: "刪除交易紀錄失敗" }, { status: 500 });
  }
}
