import { applyTradeToPosition, deriveOpeningPosition } from "@/models/TransactionLedger";
import { taipeiDateKey } from "@/models/TradeDate";

export const DAY = 86_400_000;
export const dateOffset = (date: string, days: number) =>
  new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);

type Holding = { shares: number; principal: number };
export type Trade = {
  id: string; date: string; createdAt: Date; side: "buy" | "sell";
  shares: number; cashAmount: number; costBasisReduction: number;
  afterShares: number; afterPrincipal: number;
};

export function calculatePerformance(input: {
  opening: number;
  closing: number;
  addedCapital: number;
  saleProceeds: number;
  dividends: number;
}) {
  const investedCapital = input.opening + input.addedCapital;
  const profitLoss = input.closing + input.saleProceeds + input.dividends - investedCapital;
  return {
    profitLoss,
    investedCapital,
    returnRate: investedCapital > 0 ? profitLoss / investedCapital : null,
  };
}

const empty: Holding = { shares: 0, principal: 0 };
const matches = (a: Holding, b: Holding) =>
  Math.abs(a.shares - b.shares) <= 1e-9 && Math.abs(a.principal - b.principal) <= 1e-6;

export function rebuildHolding(
  trades: Trade[], current: (Holding & { createdAt: Date }) | undefined,
) {
  const recorded = [...trades].sort((a, b) =>
    a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  const ordered = [...recorded].sort((a, b) => a.date.localeCompare(b.date));
  const first = recorded[0];
  const firstByDate = ordered[0];
  // A fully recorded chain can begin with a buy entered after the sale.
  // The replay below must still match every saved balance and current holdings.
  const startsFromZero = firstByDate?.side === "buy" && matches(
    { shares: firstByDate.afterShares, principal: firstByDate.afterPrincipal },
    { shares: firstByDate.shares, principal: firstByDate.cashAmount },
  );
  const opening = startsFromZero ? empty : first ? deriveOpeningPosition(first, 1e-9) : current ?? empty;
  // A sold-out initial position has no surviving creation date. A later
  // re-entry's creation date cannot be used as its original booking date.
  const openingDate = opening.shares > 0 && current &&
    (!first || current.createdAt <= first.createdAt &&
      !recorded.some((trade) => trade.afterShares === 0))
    ? taipeiDateKey(current.createdAt) : null;
  const states: { date: string; holding: Holding }[] = [];
  if (opening.shares > 0 && (!openingDate || (ordered[0] && openingDate > ordered[0].date))) {
    return { complete: false, states, initial: null };
  }
  if (openingDate) states.push({ date: openingDate, holding: opening });
  let holding = opening;
  for (const trade of ordered) {
    holding = applyTradeToPosition(holding, trade, 1e-9);
    if (!matches(holding, { shares: trade.afterShares, principal: trade.afterPrincipal })) {
      return { complete: false, states: [], initial: null };
    }
    states.push({ date: trade.date, holding });
  }
  return {
    complete: matches(holding, current ?? empty),
    states,
    initial: openingDate ? { date: openingDate, amount: opening.principal } : null,
  };
}
