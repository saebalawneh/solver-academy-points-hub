import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";

export async function GET() {
  const context = await requireUser();
  if ("response" in context) return context.response;
  return NextResponse.json({ profile: context.profile });
}
