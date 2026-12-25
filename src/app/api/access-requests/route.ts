import { NextResponse } from "next/server";
import { z } from "zod";
import { databaseError, readJsonBody, requireUser } from "@/lib/api-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const requestSchema = z.object({
  full_name: z.string().trim().min(2).max(100),
  email: z.email().max(254),
  department: z.string().trim().max(100).nullable().optional(),
  requested_role: z.enum(["member", "manager"]).default("member"),
  message: z.string().trim().max(500).nullable().optional(),
});

export async function GET() {
  const context = await requireUser(["admin"]);
  if ("response" in context) return context.response;
  const { data, error } = await context.supabase
    .from("access_requests")
    .select("id,full_name,email,department,requested_role,message,status,created_at,reviewed_at,review_note")
    .order("created_at", { ascending: false });
  if (error) return databaseError("Could not load access requests.", error);
  return NextResponse.json(data ?? []);
}

export async function POST(request: Request) {
  const requestBody = await readJsonBody(request);
  if ("response" in requestBody) return requestBody.response;
  const body = requestSchema.safeParse(requestBody.body);
  if (!body.success) return NextResponse.json({ error: "Invalid access request.", details: body.error.flatten() }, { status: 400 });
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return NextResponse.json({ error: "The access request service is not configured." }, { status: 503 });
  }
  const supabase = await createSupabaseServerClient();
  // Anonymous visitors may insert but not read this table, so do not select the row back.
  const { error } = await supabase
    .from("access_requests")
    .insert({
      ...body.data,
      department: body.data.department || null,
      message: body.data.message || null,
    });
  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ error: "There is already a pending request for this email." }, { status: 409 });
    }
    return databaseError("Could not submit access request.", error);
  }
  return NextResponse.json({ status: "pending" }, { status: 201 });
}
