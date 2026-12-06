import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { allowedEmails } from "@/db/schema";
import { getApiAdmin } from "@/lib/session";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authResult = await getApiAdmin();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const { id } = await context.params;

  const [target] = await db
    .select()
    .from(allowedEmails)
    .where(eq(allowedEmails.id, id))
    .limit(1);

  if (!target) {
    return NextResponse.json({ error: "Entry not found" }, { status: 404 });
  }

  if (target.email === authResult.user.email) {
    return NextResponse.json(
      { error: "You cannot remove your own active admin email." },
      { status: 400 }
    );
  }

  await db.delete(allowedEmails).where(eq(allowedEmails.id, id));
  return NextResponse.json({ deleted: true });
}
