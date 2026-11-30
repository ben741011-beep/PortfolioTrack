import assert from "node:assert/strict";
import { test } from "node:test";
import { calculatePerformance, rebuildHolding, type Trade } from "@/lib/performance-math";

test("sale proceeds and dividends increase profit without reducing invested capital", () => {
  const result = calculatePerformance({
    opening: 100, closing: 165, addedCapital: 50, saleProceeds: 20, dividends: 5,
  });
  assert.equal(result.profitLoss, 40);
  assert.equal(result.investedCapital, 150);
  assert.equal(result.returnRate, 40 / 150);
});

test("calculates 7.5 percent on 2000 invested and supports losses", () => {
  const example = { opening: 1000, closing: 2150, addedCapital: 1000, saleProceeds: 0, dividends: 0 };
  assert.deepEqual(calculatePerformance(example), {
    profitLoss: 150, investedCapital: 2000, returnRate: 0.075,
  });
  assert.equal(calculatePerformance({ ...example, closing: 1900 }).returnRate, -0.05);
});

test("omits the rate when there is no invested capital", () => {
  assert.deepEqual(calculatePerformance({
    opening: 0, closing: 0, addedCapital: 0, saleProceeds: 0, dividends: 0,
  }), { profitLoss: 0, investedCapital: 0, returnRate: null });
});

const buy: Trade = {
  id: "1", date: "2026-02-01", createdAt: new Date("2026-02-01T03:00:00Z"),
  side: "buy", shares: 10, cashAmount: 101, costBasisReduction: 0,
  afterShares: 10, afterPrincipal: 101,
};
const sale: Trade = {
  id: "2", date: "2026-03-01", createdAt: new Date("2026-03-01T03:00:00Z"),
  side: "sell", shares: 5, cashAmount: 60, costBasisReduction: 50.5,
  afterShares: 5, afterPrincipal: 50.5,
};

test("reconciles partial sale, full exit, and a mismatched current holding", () => {
  assert.equal(rebuildHolding([sale, buy], {
    createdAt: buy.createdAt, shares: 5, principal: 50.5,
  }).complete, true);
  assert.equal(rebuildHolding([buy, {
    ...sale, shares: 10, costBasisReduction: 101, afterShares: 0, afterPrincipal: 0,
  }], undefined).complete, true);
  assert.equal(rebuildHolding([buy, sale], undefined).complete, false);
});

test("reconciles a full sale when its recorded purchase is added later", () => {
  const backfilledBuy = { ...buy, createdAt: new Date("2026-03-02T03:00:00Z") };
  const fullSale = { ...sale, shares: 10, costBasisReduction: 101, afterShares: 0, afterPrincipal: 0 };
  const resolved = rebuildHolding([fullSale, backfilledBuy], undefined);
  assert.equal(resolved.complete, true);
  assert.equal(resolved.initial, null);
  assert.deepEqual(resolved.states.map(({ holding }) => holding.shares), [10, 0]);
});

test("initial holding uses local booking date and a missing original date remains incomplete", () => {
  const result = rebuildHolding([], {
    createdAt: new Date("2026-02-28T17:00:00Z"), shares: 10, principal: 100,
  });
  assert.deepEqual(result.initial, { date: "2026-03-01", amount: 100 });
  assert.equal(rebuildHolding([{
    ...sale, afterShares: 0, afterPrincipal: 0,
  }], undefined).complete, false);
});
