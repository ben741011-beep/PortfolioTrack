"use client";

import { useEffect, useState } from "react";
import type { AnnualPerformanceReport } from "@/lib/annual-performance";
import type { refreshPerformanceSnapshots } from "@/models/PortfolioPerformanceSnapshot";
import { readApiError } from "@/app/components/stock-ui";

type Preview = Awaited<ReturnType<typeof refreshPerformanceSnapshots>>;
type Market = AnnualPerformanceReport["markets"]["tw"];
type Position = Market["positions"][number];
const percent = new Intl.NumberFormat("zh-TW", { style: "percent", maximumFractionDigits: 2, minimumFractionDigits: 2 });
const panel = "min-w-0 rounded-2xl border border-white/10 bg-slate-900 p-4 sm:p-6";
const button = "rounded-lg border border-white/20 px-3 py-2 text-sm font-semibold hover:bg-white/10 disabled:opacity-50";
const tone = (value: number | null) => value === null ? "text-slate-400"
  : value < 0 ? "text-rose-300" : value > 0 ? "text-emerald-300" : "text-slate-100";
const fields = [
  ["profitLoss", "總損益"], ["realizedProfitLoss", "已實現損益"],
  ["unrealizedChange", "未實現損益變動"], ["netDividends", "淨股息"], ["fees", "交易成本"],
] as const;

function MonthlyTrend({ market, money }: { market: Market; money: (value: number | null) => string }) {
  const max = Math.max(1, ...market.monthly.map((item) => Math.abs(item.profitLoss ?? 0)));
  return (
    <section className={panel} aria-labelledby="performance-months">
      <h2 id="performance-months" className="text-lg font-bold">月度趨勢</h2>
      <p className="mt-1 text-xs text-slate-400">各月分別顯示總損益與投入報酬率。資料不足時仍列出已實現損益與股息。</p>
      <div className="mt-4 space-y-3">
        {market.monthly.map((month) => {
          const amount = month.profitLoss;
          return (
            <div key={month.end}>
              <div className="grid grid-cols-[3rem_minmax(0,1fr)_auto_auto] items-center gap-2 text-sm sm:gap-4">
                <span>{Number(month.end.slice(5, 7))} 月</span>
                <div className="grid h-4 grid-cols-2 rounded bg-slate-800" aria-hidden="true">
                  {amount !== null && <div className={amount < 0 ? "flex justify-end" : "col-start-2"}>
                    <div className={amount < 0 ? "rounded-l bg-rose-400" : "rounded-r bg-emerald-400"}
                      style={{ width: `${100 * Math.abs(amount) / max}%` }} />
                  </div>}
                </div>
                <span className={`tabular-nums ${tone(amount)}`}>{money(amount)}</span>
                <span className="min-w-[4.5rem] text-right text-xs tabular-nums text-slate-300">
                  {month.returnRate === null ? "—" : percent.format(month.returnRate)}
                </span>
              </div>
              {!month.complete && <p className="mt-1 text-xs text-slate-400">
                已實現 {money(month.realizedProfitLoss)} · 淨股息 {money(month.netDividends)} · 交易成本 {money(month.fees)}
              </p>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function PerformanceDashboard() {
  const [report, setReport] = useState<AnnualPerformanceReport | null>(null);
  const [marketKey, setMarket] = useState<"tw" | "us">("tw");
  const [year, setYear] = useState<number>();
  const [currentYear, setCurrentYear] = useState<number>();
  const [sort, setSort] = useState<typeof fields[number][0]>("profitLoss");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const query = year ? `year=${year}` : "";

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/annual-performance?${query}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error(await readApiError(response));
        const data: AnnualPerformanceReport = await response.json();
        if (controller.signal.aborted) return;
        setReport(data);
        if (!year) setCurrentYear(data.period.year);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "讀取成果失敗");
      }
    }
    void load();
    return () => controller.abort();
  }, [query, retry, year]);

  async function refresh(confirm: boolean) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/annual-performance/refresh?${query}&dryRun=${confirm ? 0 : 1}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(confirm ? { preview: preview?.preview } : {}),
      });
      if (!response.ok) throw new Error(await readApiError(response));
      const data: Preview & { report: AnnualPerformanceReport } = await response.json();
      setReport(data.report);
      setPreview(confirm ? null : data);
      if (confirm) setNotice(`已驗證新增 ${data.insertedCount} 筆、更新 ${data.modifiedCount} 筆、略過 ${data.skippedCount} 筆。`);
    } catch (cause) {
      setPreview(null);
      setError(cause instanceof Error ? cause.message : "更新成果失敗");
    } finally {
      setBusy(false);
    }
  }

  const market = report?.markets[marketKey];
  const formatter = new Intl.NumberFormat("zh-TW", {
    maximumFractionDigits: market?.currency === "TWD" ? 0 : 2,
  });
  const money = (value: number | null) => value === null ? "—" : formatter.format(value);
  const rows: Position[] = [...(market?.positions ?? [])].sort((a, b) => {
    const left = a[sort];
    const right = b[sort];
    return left === right ? a.code.localeCompare(b.code)
      : left === null ? 1 : right === null ? -1 : right - left;
  });

  return (
    <main className="flex-1 bg-slate-950 px-4 py-8 text-slate-100 sm:px-6">
      <div className="mx-auto grid max-w-6xl gap-5">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">{report ? `${report.period.year} 年度成果` : "年度成果"}</h1>
            {market?.hasActivity && <p className="mt-2 text-sm text-slate-400">
              {market.period.start} 至 {market.period.end} · {market.currency}
            </p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {currentYear && <select aria-label="報表年度" className={`${button} bg-slate-900`} disabled={busy}
              value={year ?? currentYear} onChange={(event) => {
                setReport(null); setPreview(null); setNotice(""); setError(""); setYear(Number(event.target.value));
              }}>
              {Array.from({ length: currentYear - 2026 + 1 }, (_, index) => currentYear - index)
                .map((option) => <option key={option}>{option}</option>)}
            </select>}
            <button className={button} disabled={busy || !report} onClick={() => void refresh(false)}>
              {busy ? "處理中…" : "更新年度成果"}
            </button>
          </div>
        </header>
        {error && <div role="alert" className="rounded-xl border border-rose-400/40 p-4 text-rose-200">
          {error} <button className="ml-2 underline" onClick={() => { setError(""); setRetry((value) => value + 1); }}>重新讀取</button>
        </div>}
        {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
        {preview && <section className={panel}>
          <h2 className="font-bold">快照更新預覽</h2>
          <p className="mt-2 text-sm text-slate-300">
            預計新增 {preview.insertedCount} 筆、更新 {preview.modifiedCount} 筆、略過 {preview.skippedCount} 筆。
          </p>
          {preview.targets.length > 0 && <details className="mt-2 text-sm">
            <summary className="cursor-pointer">查看日期與市場</summary>
            <ul className="mt-2 grid gap-1 sm:grid-cols-3">
              {preview.targets.map((item) => <li key={`${item.date}-${item.market}`}>
                {item.date} · {item.market === "tw" ? "台股" : "美股"} · {item.action === "insert" ? "新增" : "更新"}
              </li>)}
            </ul>
          </details>}
          <div className="mt-3 flex gap-2">
            <button className={button} disabled={busy || !preview.targets.length} onClick={() => void refresh(true)}>確認儲存快照</button>
            <button className={button} disabled={busy} onClick={() => setPreview(null)}>關閉預覽</button>
          </div>
        </section>}
        {!market && !error && <p role="status" className="text-slate-300">正在讀取年度成果與歷史行情…</p>}
        {market && <>
          <div className="flex gap-2" role="group" aria-label="選擇市場">
            {(["tw", "us"] as const).map((item) => <button key={item} className={`${button} ${marketKey === item ? "border-emerald-400/50 bg-emerald-400/15 text-emerald-200" : ""}`}
              aria-pressed={marketKey === item} onClick={() => setMarket(item)}>
              {item === "tw" ? "台股 · TWD" : "美股 · USD"}
            </button>)}
          </div>
          {!market.hasActivity ? <p className={panel}>這個市場在所選年度沒有建檔資料。</p> : <>
            {(market.missingSymbols.length > 0 || market.ledgerIssues.length > 0) && <div className="rounded-xl border border-amber-300/30 p-4 text-sm text-amber-200">
              <p>受影響期間的總損益與報酬率以「—」顯示。</p>
              {!!market.missingSymbols.length && <p>缺少有效收盤價：{market.missingSymbols.join("、")}</p>}
              {!!market.ledgerIssues.length && <p>庫存歷史無法核對：{market.ledgerIssues.join("、")}</p>}
            </div>}
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <div className={`${panel} relative`}>
                <dt className="flex items-center gap-1 text-sm text-slate-400">
                  <span>投入報酬率</span>
                  <details className="group">
                    <summary
                      aria-label="投入報酬率的計算說明"
                      className="grid size-7 cursor-pointer list-none place-items-center rounded-full text-slate-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300 group-open:bg-white/10 [&::-webkit-details-marker]:hidden"
                    >
                      <span aria-hidden="true" className="grid size-4 place-items-center rounded-full border border-current text-[10px] font-bold leading-none">!</span>
                    </summary>
                    <div className="absolute left-0 top-12 z-20 w-[min(19rem,calc(100vw-2rem))] space-y-2 rounded-xl border border-slate-600 bg-slate-800 p-4 text-sm leading-6 text-slate-200 shadow-xl sm:top-16">
                      <p className="font-semibold text-white">投入的錢賺了幾％？</p>
                      <p>用總損益除以投入金額。投入金額包含期初持股市值、這段期間的建檔成本和每次買進的支出。</p>
                      <div className="space-y-1 rounded-lg bg-slate-950/50 p-3">
                        <p>先投 1,000 元，後來再投 1,000 元，合計投入 2,000 元。若股價上漲讓持股值 2,150 元，就賺了 150 元。</p>
                        <p>150 ÷ 2,000 ＝ <strong>7.5%</strong>，也就是每投入 100 元賺了 7.5 元。</p>
                      </div>
                      <p className="text-slate-300">賣出後再買進，新的一筆買進也會累計。已發放淨股息計入總損益。</p>
                    </div>
                  </details>
                </dt>
                <dd className={`mt-2 text-xl font-bold tabular-nums sm:text-3xl ${tone(market.returnRate)}`}>
                  {market.returnRate === null ? "—" : percent.format(market.returnRate)}
                </dd>
                {market.investedCapital !== null && market.investedCapital > 0 && (
                  <p className="mt-1 text-xs text-slate-400">投入基準 {money(market.investedCapital)}</p>
                )}
                {market.complete && market.returnRate === null && <p className="mt-1 text-xs text-slate-400">本期沒有投入金額</p>}
              </div>
              {fields.map(([key, label]) => <div key={key} className={panel}>
                <dt className="text-sm text-slate-400">{label}</dt>
                <dd className={`mt-2 break-words text-xl font-bold tabular-nums sm:text-3xl ${key === "fees" ? "" : tone(market[key])}`}>{money(market[key])}</dd>
              </div>)}
            </dl>
            <p className="text-xs leading-6 text-slate-400">
              投入報酬率不按天數加權。股息依發放日計入收益。市值採各市場最近可用的完整收盤價。
            </p>
            <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              {[
                ["期末市值", money(market.marketValue)], ["待發放股息", money(market.pendingDividends)],
                ["買進金額", money(market.buyAmount)], ["賣出金額", money(market.sellAmount)],
                ["交易筆數", String(market.tradeCount)],
              ].map(([label, value]) => <div key={label} className="flex gap-2">
                <dt className="text-slate-400">{label}</dt><dd className="tabular-nums">{value}</dd>
              </div>)}
            </dl>
            <MonthlyTrend market={market} money={money} />
            <section className={panel}>
              <h2 className="text-lg font-bold">個股貢獻排行</h2>
              <p className="mt-1 text-xs text-slate-400">依總損益絕對值排序，最多五檔。</p>
              {market.contributors.length ? <ol className="mt-3 divide-y divide-white/10">
                {market.contributors.map((item) => <li key={item.code} className="flex justify-between gap-3 py-2 text-sm">
                  <span>{item.code} {item.name}</span>
                  <span className={`tabular-nums ${tone(item.profitLoss)}`}>{money(item.profitLoss)}</span>
                </li>)}
              </ol> : <p className="mt-3 text-sm text-slate-400">目前沒有可排名的個股損益。</p>}
            </section>
            <section className={panel}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold">個股成果明細</h2>
                <select aria-label="明細排序" className={`${button} bg-slate-900`}
                  value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}>
                  {fields.map(([key, label]) => <option key={key} value={key}>{label}由高至低</option>)}
                </select>
              </div>
              <table className="hidden w-full text-left text-sm md:table">
                <thead className="text-slate-400"><tr>
                  <th scope="col">股票</th>
                  {fields.map(([key, label]) => <th key={key} scope="col" className="px-1">{label}</th>)}
                  <th scope="col">收盤日期</th>
                </tr></thead>
                <tbody className="divide-y divide-white/10">
                  {rows.map((row) => <tr key={row.code}>
                    <th scope="row" className="py-3 pr-2">{row.code} {row.name}</th>
                    {fields.map(([key]) => <td key={key} className="px-1 tabular-nums">{money(row[key])}</td>)}
                    <td>{row.quoteDate ?? "—"}</td>
                  </tr>)}
                </tbody>
              </table>
              <div className="grid gap-2 md:hidden">
                {rows.map((row) => <article key={row.code} className="rounded-xl border border-white/10 p-3">
                  <h3 className="font-semibold">{row.code} {row.name}</h3>
                  <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
                    {fields.map(([key, label]) => <div key={key}>
                      <dt className="text-xs text-slate-400">{label}</dt><dd className="tabular-nums">{money(row[key])}</dd>
                    </div>)}
                    <div><dt className="text-xs text-slate-400">收盤日期</dt><dd>{row.quoteDate ?? "—"}</dd></div>
                  </dl>
                </article>)}
              </div>
              {!rows.length && <p className="text-sm text-slate-400">目前沒有個股成果。</p>}
            </section>
          </>}
        </>}
      </div>
    </main>
  );
}
