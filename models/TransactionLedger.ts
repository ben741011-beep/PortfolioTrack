export type TransactionSide = "buy" | "sell";

export type PositionState = {
  shares: number;
  principal: number;
};

type OpeningTransaction = {
  side: TransactionSide;
  shares: number;
  cashAmount: number;
  costBasisReduction: number;
  afterShares: number;
  afterPrincipal: number;
};

function clampNearZero(value: number, tolerance: number) {
  return Math.abs(value) <= tolerance ? 0 : value;
}

export function deriveOpeningPosition(
  first: OpeningTransaction,
  tolerance: number,
): PositionState {
  const shares =
    first.side === "buy"
      ? first.afterShares - first.shares
      : first.afterShares + first.shares;
  const principal =
    first.side === "buy"
      ? first.afterPrincipal - first.cashAmount
      : first.afterPrincipal + first.costBasisReduction;
  const normalizedShares = clampNearZero(shares, tolerance);
  const normalizedPrincipal = clampNearZero(principal, 1e-6);

  if (normalizedShares < 0 || normalizedPrincipal < 0) {
    throw new Error("既有交易紀錄無法還原初始庫存，已停止修改");
  }

  return {
    shares: normalizedShares,
    principal: normalizedPrincipal,
  };
}

export function applyTradeToPosition(
  current: PositionState,
  trade: { side: TransactionSide; shares: number; cashAmount: number },
  tolerance: number,
): PositionState & {
  costBasisReduction: number;
  realizedProfitLoss: number;
} {
  if (trade.side === "buy") {
    return {
      shares: current.shares + trade.shares,
      principal: current.principal + trade.cashAmount,
      costBasisReduction: 0,
      realizedProfitLoss: 0,
    };
  }

  if (trade.shares - current.shares > tolerance || current.shares <= tolerance) {
    throw new TypeError("此修改會造成後續賣出股數超過可用庫存");
  }

  const costBasisReduction =
    current.principal * (trade.shares / current.shares);
  const remainingShares = clampNearZero(
    current.shares - trade.shares,
    tolerance,
  );
  const remainingPrincipal =
    remainingShares === 0
      ? 0
      : clampNearZero(current.principal - costBasisReduction, 1e-6);

  return {
    shares: remainingShares,
    principal: remainingPrincipal,
    costBasisReduction,
    realizedProfitLoss: trade.cashAmount - costBasisReduction,
  };
}
