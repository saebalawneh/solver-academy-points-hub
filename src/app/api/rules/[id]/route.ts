import { NextResponse } from "next/server";
import { z } from "zod";
import { databaseError, readJsonBody, requireUser } from "@/lib/api-auth";

const ruleUpdateSchema = z.object({
  category: z.string().trim().min(1).max(60).optional(),
  activity: z.string().trim().min(1).max(250).optional(),
  points: z.number().finite().min(-100000).max(100000).optional(),
  active: z.boolean().optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await requireUser(["admin"]);
  if ("response" in context) return context.response;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Invalid point rule id." }, { status: 400 });
  const requestBody = await readJsonBody(request);
  if ("response" in requestBody) return requestBody.response;
  const parsed = ruleUpdateSchema.safeParse(requestBody.body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid point rule update.", details: parsed.error.flatten() }, { status: 400 });
  const { data, error } = await context.supabase
    .from("point_rules")
    .update(parsed.data)
    .eq("id", id)
    .select("id,category,activity,points,active")
    .maybeSingle();
  if (error) return databaseError("Could not update point rule.", error);
  if (!data) return NextResponse.json({ error: "Point rule not found." }, { status: 404 });
  return NextResponse.json(data);
}
