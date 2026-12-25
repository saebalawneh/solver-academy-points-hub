import { NextResponse } from "next/server";
import { databaseError, requireUser } from "@/lib/api-auth";

export async function GET(request: Request) {
  const context = await requireUser(["admin", "manager"]);
  if ("response" in context) return context.response;
  const month = new URL(request.url).searchParams.get("month") ?? new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return NextResponse.json({ error: "Month must use YYYY-MM format." }, { status: 400 });
  }
  const start = `${month}-01`;
  const endDate = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
  const end = endDate.toISOString().slice(0, 10);
  const [transactions, memberRankings, managerRankings] = await Promise.all([
    context.supabase
      .from("point_transactions")
      .select("id,member_id,member_name_as_entered,activity,activity_type,points,transaction_date,approval_status,review_status,members(name,departments(name))")
      .gte("transaction_date", start)
      .lte("transaction_date", end)
      .order("transaction_date"),
    context.supabase
      .from("monthly_top_three")
      .select("month_start,member_id,member_name,department,competition_type,total_points,month_rank")
      .eq("month_start", start)
      .eq("competition_type", "members")
      .order("month_rank")
      .order("member_name")
      .order("member_id"),
    context.supabase
      .from("monthly_top_three")
      .select("month_start,member_id,member_name,department,competition_type,total_points,month_rank")
      .eq("month_start", start)
      .eq("competition_type", "managers")
      .order("month_rank")
      .order("member_name")
      .order("member_id"),
  ]);
  if (transactions.error) return databaseError("Could not load report transactions.", transactions.error);
  if (memberRankings.error) return databaseError("Could not load member report rankings.", memberRankings.error);
  if (managerRankings.error) return databaseError("Could not load managers report rankings.", managerRankings.error);
  const eligible = (transactions.data ?? []).filter(
    (row) => row.approval_status?.toLowerCase() === "approved" && ["clear", "resolved"].includes(row.review_status) && row.points !== null,
  );
  const departmentTotals = new Map<string, number>();
  const approvedByActivity = new Map<string, number>();
  for (const row of eligible) {
    const member = Array.isArray(row.members) ? row.members[0] : row.members;
    const departmentValue = Array.isArray(member?.departments) ? member.departments[0] : member?.departments;
    const department = departmentValue?.name ?? "Unassigned";
    departmentTotals.set(department, (departmentTotals.get(department) ?? 0) + Number(row.points));
    const activity = row.activity ?? "Activity missing";
    approvedByActivity.set(activity, (approvedByActivity.get(activity) ?? 0) + Number(row.points));
  }
  return NextResponse.json({
    month,
    totalTransactions: (transactions.data ?? []).length,
    scoredTransactions: eligible.length,
    heldForReview: (transactions.data ?? []).filter((row) => row.review_status === "needs_review").length,
    totalPoints: eligible.reduce((total, row) => total + Number(row.points), 0),
    departmentTotals: [...departmentTotals].map(([department, points]) => ({ department, points })).sort((a, b) => b.points - a.points),
    activityTotals: [...approvedByActivity].map(([activity, points]) => ({ activity, points })).sort((a, b) => b.points - a.points),
    monthlyTopThree: memberRankings.data ?? [],
    monthlyManagersTopThree: managerRankings.data ?? [],
    transactions: transactions.data ?? [],
  });
}
