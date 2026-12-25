import { NextResponse } from "next/server";
import { z } from "zod";
import { databaseError, readJsonBody, requireUser } from "@/lib/api-auth";

const departmentSchema = z.object({
  name: z.string().trim().min(2).max(100),
});

export async function GET() {
  const context = await requireUser();
  if ("response" in context) return context.response;
  const { data, error } = await context.supabase.from("departments").select("id,name").order("name");
  if (error) return databaseError("Could not load departments.", error);
  return NextResponse.json(data ?? []);
}

export async function POST(request: Request) {
  const context = await requireUser(["admin"]);
  if ("response" in context) return context.response;
  const requestBody = await readJsonBody(request);
  if ("response" in requestBody) return requestBody.response;
  const parsed = departmentSchema.safeParse(requestBody.body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid department name.", details: parsed.error.flatten() }, { status: 400 });
  const { data, error } = await context.supabase
    .from("departments")
    .insert(parsed.data)
    .select("id,name")
    .single();
  if (error) return databaseError("Could not create department.", error);
  return NextResponse.json(data, { status: 201 });
}
