import { listPerformanceDividends, type DividendRecordDocument } from "@/models/DividendRecord";
import {
  listPerformanceSnapshots, performanceHash, type PerformanceHolding,
  type PerformanceMarket, type PerformanceScope, type PerformanceSnapshot,
} from "@/models/PortfolioPerformanceSnapshot";
import { listPerformanceTwPositions } from "@/models/StockPosition";
import { listPerformanceTwTrades } from "@/models/StockTransaction";
import { taipeiDateKey } from "@/models/TradeDate";
import { listPerformanceUsPositions } from "@/models/UsStockPosition";
import { listPerformanceUsTrades } from "@/models/UsStockTransaction";
import { calculateStockValuation } from "@/lib/stock-valuation";
import { fetchYahooDailyCloses } from "@/lib/yahoo-market-quote";
import { calculatePerformance, dateOffset, rebuildHolding } from "@/lib/performance-math";

type Activity = { start: string; end: string };
type History = Awaited<ReturnType<typeof fetchYahooDailyCloses>>;

async function history(market: PerformanceMarket, code: string, from: string): Promise<History> {
  try {
    if (market === "us") return await fetchYahooDailyCloses(code, { currency: "USD", timeZone: "America/New_York" }, from);
    const venue = { currency: "TWD", timeZone: "Asia/Taipei" } as const;
    return await fetchYahooDailyCloses(`${code}.TW`, venue, from) ??
      await fetchYahooDailyCloses(`${code}.TWO`, venue, from);
  } catch {
    return null;
  }
}

function paymentDate(item: DividendRecordDocument) {
  return item.paymentDate ? taipeiDateKey(item.paymentDate) : null;
}

async function buildMarket(
  scope: PerformanceScope, market: PerformanceMarket, year: number, end: string,
  dividends: DividendRecordDocument[], cached: PerformanceSnapshot[],
) {
  const [positions, rawTrades] = market === "tw"
    ? await Promise.all([listPerformanceTwPositions(scope.userId, scope.familyMemberId), listPerformanceTwTrades(scope.userId, scope.familyMemberId)])
    : await Promise.all([listPerformanceUsPositions(scope.userId, scope.familyMemberId), listPerformanceUsTrades(scope.userId, scope.familyMemberId)]);
  const trades = rawTrades.map((trade) => ({
    ...trade, id: trade._id.toHexString(), date: taipeiDateKey(trade.occurredAt),
    fees: trade.transactionFee + ("transactionTax" in trade ? trade.transactionTax : trade.secFee + trade.tafFee),
  })).sort((a, b) => a.id.localeCompare(b.id));
  const firstDay = `${year}-01-01`;
  const lastDay = `${year}-12-31`;
  const currency = market === "tw" ? "TWD" : "USD";
  const marketDividends = dividends.filter((item) => item.market === market);
  const annualDividends = marketDividends.filter((item) => {
    const date = paymentDate(item);
    return date ? date >= firstDay && date <= lastDay : item.dividendYear === year;
  });
  const positionByCode = new Map(positions.map((item) => [item.stockCode, item]));
  const codes = [...new Set([
    ...positionByCode.keys(), ...trades.filter(({ date }) => date >= firstDay && date <= end)
      .map((item) => item.stockCode),
    ...annualDividends.map((item) => item.stockCode),
  ])].sort();
  const ledgers = codes.map((code) => {
    const records = trades.filter((item) => item.stockCode === code);
    const current = positionByCode.get(code);
    let ledger;
    try {
      ledger = rebuildHolding(records, current);
    } catch {
      ledger = { complete: false, states: [], initial: null };
    }
    const stock = current ?? records.at(-1) ?? annualDividends.find((item) => item.stockCode === code)!;
    return { code, stock, records, ledger };
  });
  const firstActivity = [
    ...trades.filter(({ stockCode }) => codes.includes(stockCode)).map(({ date }) => date),
    ...ledgers.flatMap(({ ledger }) => ledger.initial ? [ledger.initial.date] : []),
  ].filter((date) => date <= end).sort()[0];
  const start = firstActivity && firstActivity > firstDay ? firstActivity : firstDay;
  const openingDate = dateOffset(start, -1);
  const months: Activity[] = [];
  for (let monthStart = firstDay; monthStart <= end;) {
    const next = new Date(Date.UTC(year, Number(monthStart.slice(5, 7)), 1)).toISOString().slice(0, 10);
    const monthEnd = dateOffset(next, -1);
    if (monthEnd >= start) months.push({
      start: monthStart < start ? start : monthStart,
      end: monthEnd > end ? end : monthEnd,
    });
    monthStart = next;
  }

  const dates = [...new Set([openingDate, ...months.map((month) => month.end), end])];
  const sourceHash = performanceHash({ version: 1, ledgers });
  const reused = new Map(cached.filter((item) =>
    item.market === market && item.complete && item.sourceHash === sourceHash && item.snapshotDate < taipeiDateKey(),
  ).map((item) => [item.snapshotDate, item]));
  const holdingAt = (item: typeof ledgers[number], date: string) =>
    item.ledger.states.findLast((state) => state.date <= date)?.holding;
  const needed = ledgers.filter((item) => item.ledger.complete && dates.some((date) =>
    !reused.has(date) && (holdingAt(item, date)?.shares ?? 0) > 0));
  const historyByCode = new Map<string, History>();
  for (let index = 0; index < needed.length; index += 6) {
    await Promise.all(needed.slice(index, index + 6).map(async ({ code }) =>
      historyByCode.set(code, await history(market, code, dateOffset(openingDate, -8)))));
  }
  const snapshots = dates.map((snapshotDate): PerformanceSnapshot => {
    const stored = reused.get(snapshotDate);
    if (stored) return stored;
    const holdings: PerformanceHolding[] = [];
    const missingSymbols: string[] = [];
    const ledgerIssues: string[] = [];
    for (const item of ledgers) {
      const { code, stock, ledger } = item;
      if (!ledger.complete) {
        ledgerIssues.push(code);
        continue;
      }
      const holding = holdingAt(item, snapshotDate);
      if (!holding || holding.shares === 0) continue;
      const prices = historyByCode.get(code);
      // NY close becomes available on the next Taipei calendar date.
      const cutoff = market === "us" ? dateOffset(snapshotDate, -1) : snapshotDate;
      const splitWhileHeld = prices?.splitDates.some((date) => date <= cutoff &&
        (holdingAt(item, dateOffset(date, -1))?.shares ?? 0) > 0);
      if (splitWhileHeld) ledgerIssues.push(code);
      const quote = splitWhileHeld ? undefined : prices?.quotes.findLast((price) =>
        price.quoteDate <= cutoff && price.quoteDate >= dateOffset(cutoff, -7));
      const marketValue = !quote ? null : market === "tw"
        ? calculateStockValuation(quote, stock.assetType, holding.shares, holding.principal).holdingMarketValue
        : quote.price * holding.shares;
      if (!quote && !splitWhileHeld) missingSymbols.push(code);
      holdings.push({
        stockCode: code, shares: holding.shares, principal: holding.principal, marketValue,
        unrealizedProfitLoss: marketValue === null ? null : marketValue - holding.principal,
        quoteDate: quote?.quoteDate ?? null,
      });
    }
    const complete = missingSymbols.length === 0 && ledgerIssues.length === 0;
    return {
      ...scope, market, currency, snapshotDate, sourceHash, holdings, missingSymbols, ledgerIssues, complete,
      totalPrincipal: holdings.reduce((sum, item) => sum + item.principal, 0),
      totalMarketValue: complete ? holdings.reduce((sum, item) => sum + (item.marketValue ?? 0), 0) : null,
    };
  });
  const snapshotsByDate = new Map(snapshots.map((item) => [item.snapshotDate, item]));
  function summarize(period: Activity, stockCode?: string) {
    const selected = (code: string) => !stockCode || code === stockCode;
    const inPeriod = (date: string) => date >= period.start && date <= period.end;
    const records = trades.filter((item) => selected(item.stockCode) && inPeriod(item.date));
    const paid = annualDividends.filter((item) => {
      const date = paymentDate(item);
      return selected(item.stockCode) && item.status === "paid" && date && inPeriod(date);
    });
    const netDividends = paid.reduce((sum, item) => sum + item.netAmount, 0);
    const buyAmount = records.reduce((sum, item) => sum + (item.side === "buy" ? item.cashAmount : 0), 0);
    const sellAmount = records.reduce((sum, item) => sum + (item.side === "sell" ? item.cashAmount : 0), 0);
    const initialCost = ledgers.reduce((sum, { code, ledger }) =>
      selected(code) && ledger.initial && inPeriod(ledger.initial.date) ? sum + ledger.initial.amount : sum, 0);
    const opening = snapshotsByDate.get(dateOffset(period.start, -1))!;
    const closing = snapshotsByDate.get(period.end)!;
    const complete = [opening, closing].every((snapshot) =>
      ![...snapshot.ledgerIssues, ...snapshot.missingSymbols].some(selected));
    const held = (snapshot: PerformanceSnapshot) => snapshot.holdings.filter(({ stockCode }) => selected(stockCode));
    const value = (snapshot: PerformanceSnapshot) => held(snapshot).reduce((sum, item) => sum + (item.marketValue ?? 0), 0);
    const unrealized = (snapshot: PerformanceSnapshot) => held(snapshot).reduce((sum, item) => sum + (item.unrealizedProfitLoss ?? 0), 0);
    const calculated = complete
      ? calculatePerformance({
        opening: value(opening), closing: value(closing), addedCapital: initialCost + buyAmount,
        saleProceeds: sellAmount, dividends: netDividends,
      })
      : { profitLoss: null, investedCapital: null, returnRate: null };
    return {
      ...calculated, complete, netDividends,
      realizedProfitLoss: records.reduce((sum, item) => sum + item.realizedProfitLoss, 0),
      unrealizedChange: complete ? unrealized(closing) - unrealized(opening) : null,
      fees: records.reduce((sum, item) => sum + item.fees, 0),
      tradeCount: records.length,
      buyAmount,
      sellAmount,
      marketValue: complete ? value(closing) : null,
    };
  }
  const period = { start, end };
  const closing = snapshotsByDate.get(end)!;
  const pendingDividends = annualDividends.filter((item) => item.status === "pending")
    .reduce((sum, item) => sum + item.netAmount, 0);
  const rows = ledgers.map(({ code, stock }) => ({
    code, name: stock.stockName, ...summarize(period, code),
    quoteDate: closing.holdings.find((item) => item.stockCode === code)?.quoteDate ?? null,
  })).filter((item) => item.tradeCount || item.netDividends || item.marketValue ||
    item.profitLoss || !item.complete);
  const hasActivity = Boolean(firstActivity || rows.length || pendingDividends);
  return {
    snapshots: hasActivity ? snapshots : [],
    report: {
      currency, period, ...summarize(period), pendingDividends,
      hasActivity,
      missingSymbols: [...new Set(snapshots.flatMap((item) => item.missingSymbols))],
      ledgerIssues: [...new Set(snapshots.flatMap((item) => item.ledgerIssues))],
      monthly: hasActivity ? months.map((month) => ({ ...month, ...summarize(month) })) : [],
      positions: rows,
      contributors: rows.filter((item) => item.profitLoss !== null)
        .sort((a, b) => Math.abs(b.profitLoss!) - Math.abs(a.profitLoss!)).slice(0, 5),
    },
  };
}

export async function buildAnnualPerformance(scope: PerformanceScope, year: number, useCache = true) {
  const today = taipeiDateKey();
  const end = today.startsWith(String(year)) ? today : `${year}-12-31`;
  const snapshotStart = `${year - 1}-12-31`;
  const [dividends, snapshots] = await Promise.all([
    listPerformanceDividends(scope.userId, scope.familyMemberId),
    useCache ? listPerformanceSnapshots(scope, snapshotStart, end) : [],
  ]);
  const [tw, us] = await Promise.all([
    buildMarket(scope, "tw", year, end, dividends, snapshots),
    buildMarket(scope, "us", year, end, dividends, snapshots),
  ]);
  return {
    report: {
      period: { year, end },
      dataQuality: { tw: tw.report.complete, us: us.report.complete },
      markets: { tw: tw.report, us: us.report },
    },
    snapshots: [...tw.snapshots, ...us.snapshots],
    snapshotStart,
  };
}

export type AnnualPerformanceReport = Awaited<ReturnType<typeof buildAnnualPerformance>>["report"];
