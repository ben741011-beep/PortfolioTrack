import { buildAnnualPerformance } from "@/lib/annual-performance";
import { performanceRequest } from "@/lib/annual-performance-request";
import { refreshPerformanceSnapshots } from "@/models/PortfolioPerformanceSnapshot";

export const runtime = "nodejs";
export const maxDuration = 60;

export function POST(request: Request) {
  return performanceRequest(request, async (scope, year, params) => {
    const mode = params.get("dryRun") ?? "1";
    if (mode !== "1" && mode !== "0") throw new RangeError("更新模式不正確");
    let approval: string | undefined;
    if (mode === "0") {
      if (!request.headers.get("content-type")?.startsWith("application/json")) {
        throw new RangeError("更新必須提供已核准的預覽");
      }
      const body = await request.json();
      if (typeof body?.preview !== "string" || !/^[a-f0-9]{64}$/.test(body.preview)) {
        throw new RangeError("請先預覽要更新的快照");
      }
      approval = body.preview;
    }
    const { report, snapshotStart, snapshots } = await buildAnnualPerformance(scope, year, false);
    const result = await refreshPerformanceSnapshots(scope, snapshotStart, report.period.end, snapshots, approval);
    return { ...result, dryRun: mode === "1", report };
  });
}
