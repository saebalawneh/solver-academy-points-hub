import { NextResponse } from "next/server";
import { z } from "zod";
import { canManagePointTransaction, databaseError, readJsonBody, requireUser } from "@/lib/api-auth";

const transactionSchema = z.object({
  member_id: z.string().uuid(),
  activity: z.string().trim().min(1).max(250),
  activity_type: z.string().trim().max(120).nullable().optional(),
  points: z.number().finite().min(-100000).max(100000),
  transaction_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }),
  approval_status: z.enum(["Approved", "Pending", "Rejected"]).default("Approved"),
  notes: z.string().trim().max(1000).nullable().optional(),
});
const bulkTransactionSchema = z.object({
  transactions: z.array(transactionSchema).min(1).max(100),
});

export async function GET(request: Request) {
  const context = await requireUser();
  if ("response" in context) return context.response;
  const params = new URL(request.url).searchParams;
  const query = params.get("q")?.trim().replace(/[,%()]/g, " ").slice(0, 100);
  const status = params.get("status");
  const review = params.get("review");
  const start = params.get("from");
  const end = params.get("to");
  const departmentId = params.get("department_id");
  const memberId = params.get("member_id");
  if (departmentId && !z.string().uuid().safeParse(departmentId).success) {
    return NextResponse.json({ error: "Invalid department id." }, { status: 400 });
  }
  if (memberId && !z.string().uuid().safeParse(memberId).success) {
    return NextResponse.json({ error: "Invalid member id." }, { status: 400 });
  }
  const limit = Math.max(1, Math.min(Number(params.get("limit")) || 100, 500));
  const offset = Math.max(0, Math.min(Number(params.get("offset")) || 0, 100000));
  let departmentMemberIds: string[] | null = null;
  if (departmentId) {
    const { data: departmentMembers, error: memberError } = await context.supabase
      .from("members")
      .select("id")
      .eq("department_id", departmentId);
    if (memberError) return databaseError("Could not filter transactions by department.", memberError);
    departmentMemberIds = (departmentMembers ?? []).map((member) => member.id);
  }
  if (departmentMemberIds && !departmentMemberIds.length) {
    return NextResponse.json({ transactions: [], total: 0, offset, limit });
  }
  let requestQuery = context.supabase
    .from("point_transactions")
    .select("id,member_id,member_name_as_entered,activity,activity_type,points,transaction_date,approval_status,approved_by,notes,review_status,review_reason,created_at", { count: "exact" })
    .order("transaction_date", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);
  if (memberId) requestQuery = requestQuery.eq("member_id", memberId);
  if (departmentMemberIds) requestQuery = requestQuery.in("member_id", departmentMemberIds);
  if (query) {
    const pattern = `*${query}*`;
    requestQuery = requestQuery.or(
      `member_name_as_entered.ilike.${pattern},activity.ilike.${pattern},notes.ilike.${pattern}`,
    );
  }
  if (status && ["Approved", "Pending", "Rejected"].includes(status)) requestQuery = requestQuery.ilike("approval_status", status);
  if (review && ["clear", "needs_review", "resolved"].includes(review)) requestQuery = requestQuery.eq("review_status", review);
  if (start && /^\d{4}-\d{2}-\d{2}$/.test(start)) requestQuery = requestQuery.gte("transaction_date", start);
  if (end && /^\d{4}-\d{2}-\d{2}$/.test(end)) requestQuery = requestQuery.lte("transaction_date", end);
  const { data, count, error } = await requestQuery;
  if (error) return databaseError("Could not load point transactions.", error);
  return NextResponse.json({ transactions: data ?? [], total: count ?? 0, offset, limit });
}

export async function POST(request: Request) {
  const context = await requireUser();
  if ("response" in context) return context.response;
  const requestBody = await readJsonBody(request);
  if ("response" in requestBody) return requestBody.response;
  const parsedBulk = bulkTransactionSchema.safeParse(requestBody.body);
  let inputTransactions: Array<z.infer<typeof transactionSchema>>;
  if (parsedBulk.success) {
    inputTransactions = parsedBulk.data.transactions;
  } else {
    const parsedSingle = transactionSchema.safeParse(requestBody.body);
    if (!parsedSingle.success) {
      return NextResponse.json({
        error: "Invalid point transaction or bulk transaction batch.",
        details: parsedSingle.error.flatten(),
      }, { status: 400 });
    }
    inputTransactions = [parsedSingle.data];
  }
  const memberIds = [...new Set(inputTransactions.map((transaction) => transaction.member_id))];
  const permissions = await Promise.all(memberIds.map((memberId) =>
    canManagePointTransaction(context, memberId),
  ));
  const permissionError = permissions.find((permission) => permission.error)?.error;
  if (permissionError) return databaseError("Could not verify point-entry permissions.", permissionError);
  if (permissions.some((permission) => !permission.allowed)) {
    return NextResponse.json({
      error: "You may award points only within your authorized scope.",
    }, { status: 403 });
  }
  const { data: member, error: memberError } = await context.supabase
    .from("members")
    .select("id,name,status")
    .in("id", memberIds);
  if (memberError) return databaseError("Could not verify the selected member.", memberError);
  const membersById = new Map((member ?? []).map((item) => [item.id, item]));
  if (memberIds.some((id) => !membersById.has(id) || membersById.get(id)?.status !== "active")) {
    return NextResponse.json({
      error: "Every transaction must target an active member in a department you are authorized to manage.",
    }, { status: 400 });
  }
  const records = inputTransactions.map((transaction) => ({
    ...transaction,
    member_name_as_entered: membersById.get(transaction.member_id)!.name,
    approved_by: transaction.approval_status === "Approved" ? context.profile.display_name : null,
    review_status: "clear" as const,
  }));
  const { data, error } = await context.supabase
    .from("point_transactions")
    .insert(records)
    .select("id,member_id,member_name_as_entered,activity,activity_type,points,transaction_date,approval_status,approved_by,notes,review_status,review_reason,created_at")
  if (error) return databaseError("Could not create point transaction batch.", error);
  return parsedBulk.success
    ? NextResponse.json({ transactions: data ?? [] }, { status: 201 })
    : NextResponse.json(data?.[0] ?? null, { status: 201 });
}
