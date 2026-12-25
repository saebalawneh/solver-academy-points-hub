import { NextResponse } from "next/server";
import { z } from "zod";
import { databaseError, readJsonBody, requireUser } from "@/lib/api-auth";

const ruleSchema = z.object({
  category: z.string().trim().min(1).max(60),
  activity: z.string().trim().min(1).max(250),
  points: z.number().finite().min(-100000).max(100000),
});

export async function GET(request: Request) {
  const includeInactive = new URL(request.url).searchParams.get("include_inactive") === "true";
  const context = await requireUser(includeInactive ? ["admin"] : undefined);
  if ("response" in context) return context.response;
  let rulesQuery = context.supabase
    .from("point_rules")
    .select("id,category,activity,points,active")
    .order("category")
    .order("activity");
  if (!includeInactive) rulesQuery = rulesQuery.eq("active", true);
  const { data, error } = await rulesQuery;
  if (error) return databaseError("Could not load point rules.", error);
  return NextResponse.json(data ?? []);
}

export async function POST(request: Request) {
  const context = await requireUser(["admin"]);
  if ("response" in context) return context.response;
  const requestBody = await readJsonBody(request);
  if ("response" in requestBody) return requestBody.response;
  const parsed = ruleSchema.safeParse(requestBody.body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid point rule.", details: parsed.error.flatten() }, { status: 400 });
  const { data, error } = await context.supabase
    .from("point_rules")
    .upsert(parsed.data, { onConflict: "category,activity" })
    .select("id,category,activity,points,active")
    .single();
  if (error) return databaseError("Could not save point rule.", error);
  return NextResponse.json(data);
}
