import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { allowedEmails, users } from "@/db/schema";
import { getApiAdmin } from "@/lib/session";
import { AllowedEmailInputSchema } from "@/lib/validators";

export async function GET() {
  const authResult = await getApiAdmin();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const rows = await db
    .select({
      id: allowedEmails.id,
      email: allowedEmails.email,
      role: allowedEmails.role,
      dailyAiLimit: allowedEmails.dailyAiLimit,
      notes: allowedEmails.notes,
      createdAt: allowedEmails.createdAt,
      userName: users.name,
      userImage: users.image,
      hasSignedIn: users.id,
    })
    .from(allowedEmails)
    .leftJoin(users, eq(allowedEmails.email, users.email))
    .orderBy(asc(allowedEmails.email));

  return NextResponse.json({
    allowedEmails: rows.map((r) => ({
      ...r,
      hasSignedIn: Boolean(r.hasSignedIn),
    })),
  });
}

export async function POST(request: Request) {
  const authResult = await getApiAdmin();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = AllowedEmailInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 }
    );
  }

  const { email, role, dailyAiLimit, notes } = parsed.data;

  const [saved] = await db
    .insert(allowedEmails)
    .values({
      email,
      role,
      dailyAiLimit,
      notes: notes ?? null,
      addedBy: authResult.user.id,
    })
    .onConflictDoUpdate({
      target: allowedEmails.email,
      set: {
        role,
        dailyAiLimit,
        notes: notes ?? null,
      },
    })
    .returning();

  // Keep existing user role in sync if they already signed in
  await db
    .update(users)
    .set({ role, updatedAt: new Date() })
    .where(eq(users.email, email));

  return NextResponse.json({ entry: saved }, { status: 201 });
}
