import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { attempts } from "@/db/schema";
import { getApiUser } from "@/lib/session";
import { finalizeAttempt } from "@/lib/attempt-grader";

export async function POST(
  request: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  const authResult = await getApiUser();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const { attemptId } = await context.params;
  const [attempt] = await db
    .select()
    .from(attempts)
    .where(eq(attempts.id, attemptId))
    .limit(1);

  if (!attempt) {
    return NextResponse.json({ error: "Attempt not found" }, { status: 404 });
  }

  if (attempt.userId !== authResult.user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const timedOut = Boolean((body as { timedOut?: boolean })?.timedOut);

  const finalized = await finalizeAttempt(
    attemptId,
    timedOut ? "timed_out" : "submitted"
  );

  return NextResponse.json({ attempt: finalized });
}
