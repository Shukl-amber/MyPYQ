import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { exams } from "@/db/schema";
import { getApiAdmin, getApiUser } from "@/lib/session";
import { ExamProfileInputSchema } from "@/lib/validators";

export async function GET(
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
  const [exam] = await db
    .select()
    .from(exams)
    .where(eq(exams.id, id))
    .limit(1);

  if (!exam) {
    return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  }

  return NextResponse.json({ exam });
}

export async function PATCH(
  request: Request,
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
  const body = await request.json().catch(() => null);
  const parsed = ExamProfileInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid exam profile" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const [updated] = await db
    .update(exams)
    .set({
      name: data.name,
      description: data.description ?? null,
      totalDurationMinutes: data.totalDurationMinutes,
      marksPerCorrect: data.marksPerCorrect,
      negativeMarking: data.negativeMarking,
      allowedQuestionTypes: data.allowedQuestionTypes,
      sections: data.sections,
      updatedAt: new Date(),
    })
    .where(eq(exams.id, id))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  }

  return NextResponse.json({ exam: updated });
}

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
  const [deleted] = await db
    .delete(exams)
    .where(eq(exams.id, id))
    .returning({ id: exams.id });

  if (!deleted) {
    return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  }

  return NextResponse.json({ deleted: true });
}
