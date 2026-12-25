import { NextResponse } from "next/server";
import { databaseError, requireUser } from "@/lib/api-auth";

export async function GET(request: Request) {
  const context = await requireUser();
  if ("response" in context) return context.response;
  const month = new URL(request.url).searchParams.get("month");
  if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return NextResponse.json({ error: "Month must use YYYY-MM format." }, { status: 400 });
  }
  const monthStart = month ? `${month}-01` : new Date().toISOString().slice(0, 7) + "-01";
  const [monthlyMembers, monthlyManagers, allTimeMembers, allTimeManagers] = await Promise.all([
    context.supabase
      .from("monthly_top_three")
      .select("month_start,member_id,member_name,department,competition_type,total_points,month_rank")
      .eq("month_start", monthStart)
      .eq("competition_type", "members")
      .order("month_rank")
      .order("member_name")
      .order("member_id"),
    context.supabase
      .from("monthly_top_three")
      .select("month_start,member_id,member_name,department,competition_type,total_points,month_rank")
      .eq("month_start", monthStart)
      .eq("competition_type", "managers")
      .order("month_rank")
      .order("member_name")
      .order("member_id"),
    context.supabase
      .from("leaderboard_totals")
      .select("*")
      .eq("competition_type", "members")
      .order("overall_rank")
      .order("member_name")
      .order("member_id"),
    context.supabase
      .from("leaderboard_totals")
      .select("*")
      .eq("competition_type", "managers")
      .order("overall_rank")
      .order("member_name")
      .order("member_id"),
  ]);
  if (monthlyMembers.error) return databaseError("Could not load monthly member rankings.", monthlyMembers.error);
  if (monthlyManagers.error) return databaseError("Could not load monthly managers rankings.", monthlyManagers.error);
  if (allTimeMembers.error) return databaseError("Could not load member leaderboard.", allTimeMembers.error);
  if (allTimeManagers.error) return databaseError("Could not load managers leaderboard.", allTimeManagers.error);
  return NextResponse.json({
    month: monthStart,
    monthlyMembers: monthlyMembers.data ?? [],
    monthlyManagers: monthlyManagers.data ?? [],
    allTimeMembers: allTimeMembers.data ?? [],
    allTimeManagers: allTimeManagers.data ?? [],
  });
}
