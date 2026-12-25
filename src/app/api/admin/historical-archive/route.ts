import { NextResponse } from "next/server";
import { z } from "zod";
import { databaseError, requireUser } from "@/lib/api-auth";

const identityClasses = ["active", "former", "unapproved", "unresolved"] as const;
const dispositions = [
  "scoreable",
  "duplicate_excluded",
  "former_member_excluded",
  "unapproved_identity_excluded",
  "incomplete_excluded",
  "placeholder_excluded",
  "administrator_review",
  "not_scoreable_roster_status",
  "not_scoreable_approval_status",
] as const;

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});

export async function GET(request: Request) {
  const context = await requireUser(["admin"]);
  if ("response" in context) return context.response;

  const params = new URL(request.url).searchParams;
  const rawQuery = params.get("q")?.trim() ?? "";
  const search = rawQuery.replace(/[%_*]/g, " ").replace(/\s+/g, " ").slice(0, 100);
  const identityClass = params.get("identity_class");
  const disposition = params.get("disposition");
  const from = params.get("from");
  const to = params.get("to");
  const parsedLimit = Number(params.get("limit") ?? 100);
  const parsedOffset = Number(params.get("offset") ?? 0);

  if (identityClass && !identityClasses.includes(identityClass as typeof identityClasses[number])) {
    return NextResponse.json({ error: "Invalid identity class filter." }, { status: 400 });
  }
  if (disposition && !dispositions.includes(disposition as typeof dispositions[number])) {
    return NextResponse.json({ error: "Invalid disposition filter." }, { status: 400 });
  }
  if (from && !dateSchema.safeParse(from).success) {
    return NextResponse.json({ error: "Invalid start date." }, { status: 400 });
  }
  if (to && !dateSchema.safeParse(to).success) {
    return NextResponse.json({ error: "Invalid end date." }, { status: 400 });
  }
  if (
    !Number.isInteger(parsedLimit) ||
    parsedLimit < 1 ||
    parsedLimit > 500 ||
    !Number.isInteger(parsedOffset) ||
    parsedOffset < 0 ||
    parsedOffset > 100000
  ) {
    return NextResponse.json({ error: "Invalid archive pagination." }, { status: 400 });
  }

  let query = context.supabase
    .from("historical_transaction_archive")
    .select(
      "id,source_file_hash,source_sheet,source_row,source_key,source_data,source_member_name,activity,source_date_as_entered,effective_transaction_date,points,original_disposition,current_disposition,identity_class,disposition_reason,canonical_member_id,canonical_member_name,transaction_id,duplicate_of_source_row,duplicate_of_source_key",
      { count: "exact" },
    )
    .order("source_row", { ascending: true })
    .range(parsedOffset, parsedOffset + parsedLimit - 1);
  if (search) query = query.ilike("search_text", `%${search}%`);
  if (identityClass) query = query.eq("identity_class", identityClass);
  if (disposition) query = query.eq("current_disposition", disposition);
  if (from) query = query.gte("effective_transaction_date", from);
  if (to) query = query.lte("effective_transaction_date", to);

  const { data, count, error } = await query;
  if (error) return databaseError("Could not load archived workbook history.", error);
  return NextResponse.json({
    rows: data ?? [],
    total: count ?? 0,
    offset: parsedOffset,
    limit: parsedLimit,
  });
}
