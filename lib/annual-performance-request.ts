import {
  familyMemberRequiredResponse, getAuthenticatedPortfolioContext, unauthorizedResponse,
} from "@/lib/auth-session";
import { parsePerformanceYear, PerformanceConflict, type PerformanceScope } from "@/models/PortfolioPerformanceSnapshot";
import { taipeiDateKey } from "@/models/TradeDate";

export async function performanceRequest(
  request: Request,
  run: (scope: PerformanceScope, year: number, params: URLSearchParams) => Promise<unknown>,
) {
  try {
    const context = await getAuthenticatedPortfolioContext(request.headers);
    if (!context) return unauthorizedResponse();
    if (!context.familyMemberId) return familyMemberRequiredResponse();
    const params = new URL(request.url).searchParams;
    const year = parsePerformanceYear(params.get("year"), Number(taipeiDateKey().slice(0, 4)));
    const result = await run({ userId: context.userId, familyMemberId: context.familyMemberId }, year, params);
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof RangeError || error instanceof SyntaxError || error instanceof PerformanceConflict) {
      return Response.json({ error: error.message }, { status: error instanceof PerformanceConflict ? 409 : 400 });
    }
    console.error("Failed to build annual performance", error instanceof Error ? error.name : "UnknownError");
    return Response.json({ error: "年度成果處理失敗，請稍後重新讀取或預覽核對" }, { status: 500 });
  }
}
