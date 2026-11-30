import { buildAnnualPerformance } from "@/lib/annual-performance";
import { performanceRequest } from "@/lib/annual-performance-request";

export const runtime = "nodejs";
export const maxDuration = 60;

export function GET(request: Request) {
  return performanceRequest(request, async (scope, year) =>
    (await buildAnnualPerformance(scope, year)).report);
}
