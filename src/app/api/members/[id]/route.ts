import { NextResponse } from "next/server";
import { z } from "zod";
import { databaseError, readJsonBody, requireUser } from "@/lib/api-auth";

const updateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  department_id: z.string().uuid().nullable().optional(),
  org_position: z.string().trim().max(80).nullable().optional(),
  status: z.enum(["active", "inactive", "needs_review"]).optional(),
  auth_user_id: z.string().uuid().nullable().optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await requireUser(["admin"]);
  if ("response" in context) return context.response;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Invalid member id." }, { status: 400 });
  const requestBody = await readJsonBody(request);
  if ("response" in requestBody) return requestBody.response;
  const parsed = updateSchema.safeParse(requestBody.body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid member update.", details: parsed.error.flatten() }, { status: 400 });
  const update = { ...parsed.data };
  if (update.name) {
    Object.assign(update, {
      normalized_name: update.name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US"),
    });
  }
  const { data, error } = await context.supabase
    .from("members")
    .update(update)
    .eq("id", id)
    .select("id,name,normalized_name,department_id,org_position,status")
    .maybeSingle();
  if (error) return databaseError("Could not update member.", error);
  if (!data) return NextResponse.json({ error: "Member not found." }, { status: 404 });
  return NextResponse.json(data);
}
