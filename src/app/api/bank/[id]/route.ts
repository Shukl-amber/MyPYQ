import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { bankQuestions, questionGroups } from "@/db/schema";
import { getApiAdmin } from "@/lib/session";
import { StoredAnswerSchema } from "@/lib/validators";
import { computeQuestionHash } from "@/lib/bank-hash";

const UpdateBankQuestionSchema = z.object({
  section: z.string().trim().min(1),
  topic: z.string().trim().min(1),
  subtopic: z.string().trim().nullable().optional(),
  text: z.string().trim().min(1),
  passageText: z.string().nullable().optional(),
  options: z.array(z.object({ key: z.string().min(1), text: z.string() })),
  correctAnswer: StoredAnswerSchema,
  marks: z.number().min(0).max(100),
  negativeMarks: z.number().min(0).max(100).nullable().optional(),
  expectedSeconds: z.number().int().min(5).max(3600),
});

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
  const [existing] = await db
    .select()
    .from(bankQuestions)
    .where(eq(bankQuestions.id, id))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ error: "Bank question not found" }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = UpdateBankQuestionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid question data" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const newHash = computeQuestionHash({
    examId: existing.examId,
    stemText: data.text,
    options: data.options,
    hasDiagram: existing.hasDiagram,
    imageUrl: existing.imageUrl,
  });

  if (existing.groupId && data.passageText !== undefined && data.passageText !== null) {
    await db
      .update(questionGroups)
      .set({
        passageText: data.passageText,
        updatedAt: new Date(),
      })
      .where(eq(questionGroups.id, existing.groupId));
  }

  const [updated] = await db
    .update(bankQuestions)
    .set({
      section: data.section,
      topic: data.topic,
      subtopic: data.subtopic ?? null,
      text: data.text,
      options: data.options,
      correctAnswer: data.correctAnswer,
      marks: data.marks,
      negativeMarks: data.negativeMarks ?? null,
      expectedSeconds: data.expectedSeconds,
      contentHash: newHash,
      updatedAt: new Date(),
    })
    .where(eq(bankQuestions.id, id))
    .returning();

  return NextResponse.json({ question: updated });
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
    .delete(bankQuestions)
    .where(eq(bankQuestions.id, id))
    .returning({ id: bankQuestions.id });

  if (!deleted) {
    return NextResponse.json({ error: "Bank question not found" }, { status: 404 });
  }

  return NextResponse.json({ deleted: true });
}
