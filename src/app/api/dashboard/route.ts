import { NextResponse } from "next/server";
import { databaseError, requireUser } from "@/lib/api-auth";

export async function GET() {
  const context = await requireUser();
  if ("response" in context) return context.response;
  const currentMonth = `${new Date().toISOString().slice(0, 7)}-01`;

  const [rankings, managers, monthly, monthlyManagers, transactionCount, reviewCount, memberReviewCount] = await Promise.all([
    context.supabase
      .from("leaderboard_totals")
      .select("*")
      .eq("competition_type", "members")
      .order("overall_rank")
      .order("member_name")
      .order("member_id")
      .lte("overall_rank", 5),
    context.supabase
      .from("leaderboard_totals")
      .select("*")
      .eq("competition_type", "managers")
      .order("overall_rank")
      .order("member_name")
      .order("member_id")
      .lte("overall_rank", 5),
    context.supabase
      .from("monthly_top_three")
      .select("*")
      .eq("month_start", currentMonth)
      .eq("competition_type", "members")
      .order("month_rank")
      .order("member_name")
      .order("member_id")
      .lte("month_rank", 3),
    context.supabase
      .from("monthly_top_three")
      .select("*")
      .eq("month_start", currentMonth)
      .eq("competition_type", "managers")
      .order("month_rank")
      .order("member_name")
      .order("member_id")
      .lte("month_rank", 3),
    context.supabase.from("point_transactions").select("id", { count: "exact", head: true }),
    context.supabase
      .from("point_transactions")
      .select("id", { count: "exact", head: true })
      .eq("review_status", "needs_review"),
    context.supabase
      .from("members")
      .select("id", { count: "exact", head: true })
      .eq("status", "needs_review"),
  ]);
  if (rankings.error) return databaseError("Could not load leaderboard.", rankings.error);
  if (managers.error) return databaseError("Could not load managers leaderboard.", managers.error);
  if (monthly.error) return databaseError("Could not load monthly rankings.", monthly.error);
  if (monthlyManagers.error) return databaseError("Could not load monthly managers rankings.", monthlyManagers.error);
  if (transactionCount.error) return databaseError("Could not count point transactions.", transactionCount.error);
  if (reviewCount.error) return databaseError("Could not count review items.", reviewCount.error);
  if (memberReviewCount.error) return databaseError("Could not count member review items.", memberReviewCount.error);

  return NextResponse.json({
    topMembers: rankings.data ?? [],
    topManagers: managers.data ?? [],
    monthlyTopThree: monthly.data ?? [],
    monthlyManagersTopThree: monthlyManagers.data ?? [],
    transactionCount: transactionCount.count ?? 0,
    reviewCount: reviewCount.count ?? 0,
    memberReviewCount: memberReviewCount.count ?? 0,
  });
}
