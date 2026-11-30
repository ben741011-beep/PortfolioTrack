import type { Metadata } from "next";
import { PerformanceDashboard } from "@/app/components/PerformanceDashboard";

export const metadata: Metadata = {
  title: "年度成果｜家庭資產簿",
  description: "追蹤台股與美股的年度報酬、損益及股息",
};

export default function PerformancePage() {
  return <PerformanceDashboard />;
}
