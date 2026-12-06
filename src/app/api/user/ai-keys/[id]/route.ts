import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { userAiKeys } from "@/db/schema";
import { getApiUser } from "@/lib/session";
import { activateUserAiKey } from "@/lib/ai-keys";

const PatchKeySchema = z.object({
  action: z.enum(["activate", "toggle_enabled", "rename"]).optional(),
  isEnabled: z.boolean().optional(),
  label: z.string().trim().min(1).max(60).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authResult = await getApiUser();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = PatchKeySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const { action, isEnabled, label } = parsed.data;

  if (action === "activate") {
    const ok = await activateUserAiKey(authResult.user.id, id);
    if (!ok) {
      return NextResponse.json({ error: "Key not found" }, { status: 404 });
    }
    return NextResponse.json({ activated: true });
  }

  const updates: Record<string, unknown> = {};
  if (typeof isEnabled === "boolean") {
    updates.isEnabled = isEnabled;
    if (!isEnabled) updates.isActive = false;
  }
  if (label) {
    updates.label = label;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No updates provided" }, { status: 400 });
  }

  const [updated] = await db
    .update(userAiKeys)
    .set(updates)
    .where(and(eq(userAiKeys.id, id), eq(userAiKeys.userId, authResult.user.id)))
    .returning({ id: userAiKeys.id });

  if (!updated) {
    return NextResponse.json({ error: "Key not found" }, { status: 404 });
  }

  return NextResponse.json({ updated: true });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authResult = await getApiUser();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const { id } = await context.params;
  const [deleted] = await db
    .delete(userAiKeys)
    .where(and(eq(userAiKeys.id, id), eq(userAiKeys.userId, authResult.user.id)))
    .returning({ id: userAiKeys.id });

  if (!deleted) {
    return NextResponse.json({ error: "Key not found" }, { status: 404 });
  }

  return NextResponse.json({ deleted: true });
}
