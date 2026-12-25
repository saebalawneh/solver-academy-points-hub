import { NextResponse } from "next/server";
import { z } from "zod";
import { canManagePointTransaction, databaseError, isAdminRole, readJsonBody, requireUser } from "@/lib/api-auth";

const transactionUpdateSchema = z.object({
  member_id: z.string().uuid().nullable().optional(),
  points: z.number().finite().min(-100000).max(100000).nullable().optional(),
  transaction_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }).nullable().optional(),
  approval_status: z.enum(["Approved", "Pending", "Rejected"]).optional(),
  activity: z.string().trim().min(1).max(250).optional(),
  activity_type: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  review_status: z.enum(["clear", "needs_review", "resolved"]).optional(),
  review_reason: z.string().trim().max(1000).nullable().optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await requireUser();
  if ("response" in context) return context.response;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Invalid transaction id." }, { status: 400 });
  const requestBody = await readJsonBody(request);
  if ("response" in requestBody) return requestBody.response;
  const parsed = transactionUpdateSchema.safeParse(requestBody.body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid transaction update.", details: parsed.error.flatten() }, { status: 400 });
  const { data: currentTransaction, error: currentTransactionError } = await context.supabase
    .from("point_transactions")
    .select("member_id")
    .eq("id", id)
    .maybeSingle();
  if (currentTransactionError) return databaseError("Could not verify point update permissions.", currentTransactionError);
  if (!currentTransaction) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
  const canAdminister = isAdminRole(context.profile.role) &&
    context.profile.org_position !== "Founder";
  const targetMemberId = parsed.data.member_id === undefined
    ? currentTransaction.member_id
    : parsed.data.member_id;
  if (targetMemberId) {
    const permission = await canManagePointTransaction(context, targetMemberId);
    if (permission.error) return databaseError("Could not verify point update permissions.", permission.error);
    if (!permission.allowed) {
      return NextResponse.json({ error: "You may update points only within your authorized scope." }, { status: 403 });
    }
  } else if (!canAdminister) {
    return NextResponse.json({ error: "Only administrators can update unassigned transactions." }, { status: 403 });
  }
  if (
    !canAdminister &&
    ("review_status" in parsed.data || "review_reason" in parsed.data || "member_id" in parsed.data)
  ) {
    return NextResponse.json({ error: "Only administrators can resolve identity or import review flags." }, { status: 403 });
  }
  if (parsed.data.review_status === "resolved" || parsed.data.review_status === "clear") {
    const { data: current, error: currentError } = await context.supabase
      .from("point_transactions")
      .select("member_id,points,transaction_date,review_status,activity,approval_status")
      .eq("id", id)
      .maybeSingle();
    if (currentError) return databaseError("Could not verify the transaction before review.", currentError);
    if (!current) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
    const memberId = parsed.data.member_id === undefined ? current.member_id : parsed.data.member_id;
    const transactionDate = parsed.data.transaction_date === undefined ? current.transaction_date : parsed.data.transaction_date;
    const points = parsed.data.points === undefined ? current.points : parsed.data.points;
    const activity = parsed.data.activity === undefined ? current.activity : parsed.data.activity;
    const approvalStatus = parsed.data.approval_status === undefined ? current.approval_status : parsed.data.approval_status;
    if (parsed.data.review_status === "resolved" &&
      (!memberId || !transactionDate || points === null || !activity || !approvalStatus)) {
      return NextResponse.json({
        error: "A resolved transaction requires a confirmed member, activity, date, numeric point amount, and approval status.",
      }, { status: 400 });
    }
    if (parsed.data.review_status === "clear" && current.review_status === "needs_review") {
      return NextResponse.json({ error: "Reviewed import records must be marked resolved, not cleared." }, { status: 400 });
    }
  }
  const update = {
    ...parsed.data,
    ...(parsed.data.approval_status !== undefined
      ? { approved_by: parsed.data.approval_status === "Approved" ? context.profile.display_name : null }
      : {}),
  };
  const { data, error } = await context.supabase
    .from("point_transactions")
    .update(update)
    .eq("id", id)
    .select("id,member_id,member_name_as_entered,activity,activity_type,points,transaction_date,approval_status,approved_by,notes,review_status,review_reason,created_at")
    .maybeSingle();
  if (error) return databaseError("Could not update point transaction.", error);
  if (!data) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
  return NextResponse.json(data);
}
