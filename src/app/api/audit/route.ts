import { NextResponse } from "next/server";
import { databaseError, requireUser } from "@/lib/api-auth";

export async function GET(request: Request) {
  const context = await requireUser(["admin", "manager"]);
  if ("response" in context) return context.response;
  const params = new URL(request.url).searchParams;
  const action = params.get("action")?.slice(0, 40);
  const entity = params.get("entity")?.slice(0, 60);
  const { data, error } = await context.supabase
    .from("audit_logs")
    .select("id,actor_email,action,entity_type,entity_id,department_id,before_data,after_data,created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return databaseError("Could not load audit log.", error);
  return NextResponse.json(
    (data ?? []).filter(
      (row) =>
        (!action || row.action === action) &&
        (!entity || row.entity_type === entity),
    ),
  );
}
