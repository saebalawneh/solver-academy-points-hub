import { NextResponse } from "next/server";
import { databaseError, requireUser } from "@/lib/api-auth";

const excludedDispositions = [
  "former_member_excluded",
  "unapproved_identity_excluded",
] as const;

export async function GET() {
  const context = await requireUser(["admin"]);
  if ("response" in context) return context.response;

  const { data: archivedRows, error } = await context.supabase
    .from("historical_transaction_archive")
    .select("transaction_id,current_disposition")
    .in("current_disposition", [...excludedDispositions])
    .not("transaction_id", "is", null);
  if (error) return databaseError("Could not load excluded archived transactions.", error);

  const dispositions = new Map<string, (typeof excludedDispositions)[number]>();
  for (const row of archivedRows ?? []) {
    if (
      row.transaction_id &&
      excludedDispositions.includes(row.current_disposition as typeof excludedDispositions[number])
    ) {
      dispositions.set(
        row.transaction_id,
        row.current_disposition as typeof excludedDispositions[number],
      );
    }
  }

  return NextResponse.json({
    transactions: [...dispositions].map(([id, disposition]) => ({ id, disposition })),
  });
}
