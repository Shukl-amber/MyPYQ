import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { exams, papers, questions } from "@/db/schema";
import { getApiAdmin } from "@/lib/session";
import { SavePaperInputSchema } from "@/lib/validators";
import { upsertQuestionIntoBank } from "@/lib/question-bank";

export async function GET(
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
  const [paper] = await db
    .select()
    .from(papers)
    .where(eq(papers.id, id))
    .limit(1);

  if (!paper) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  const [exam] = await db
    .select()
    .from(exams)
    .where(eq(exams.id, paper.examId))
    .limit(1);

  const paperQuestions = await db
    .select()
    .from(questions)
    .where(eq(questions.paperId, paper.id))
    .orderBy(asc(questions.questionNumber));

  return NextResponse.json({ paper, exam, questions: paperQuestions });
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
  const parsed = SavePaperInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid paper payload" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const [updatedPaper] = await db
    .update(papers)
    .set({
      examId: data.examId,
      title: data.title,
      year: data.year ?? null,
      source: data.source,
      status: data.status,
      totalQuestions: data.questions.length,
      updatedAt: new Date(),
    })
    .where(eq(papers.id, id))
    .returning();

  if (!updatedPaper) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  const existingQuestions = await db
    .select({ id: questions.id })
    .from(questions)
    .where(eq(questions.paperId, id));

  const incomingIds = new Set(
    data.questions.map((q) => q.id).filter((qId): qId is string => Boolean(qId))
  );

  for (const eqRow of existingQuestions) {
    if (!incomingIds.has(eqRow.id)) {
      await db.delete(questions).where(eq(questions.id, eqRow.id));
    }
  }

  for (const q of data.questions) {
    const synced = await upsertQuestionIntoBank({
      examId: data.examId,
      section: q.section,
      topic: q.topic,
      subtopic: q.subtopic ?? null,
      text: q.text,
      passageText: q.passageText ?? null,
      groupId: q.groupId ?? null,
      orderInGroup: q.orderInGroup ?? null,
      imageUrl: q.imageUrl ?? null,
      hasDiagram: q.hasDiagram ?? false,
      options: q.options,
      correctAnswer: q.correctAnswer,
      marks: q.marks,
      negativeMarks: q.negativeMarks ?? null,
      expectedSeconds: q.expectedSeconds,
      type: q.type,
      source: data.source,
      createdBy: authResult.user.id,
    });

    if (q.id) {
      await db
        .update(questions)
        .set({
          bankQuestionId: synced.bankQuestionId,
          groupId: synced.groupId,
          orderInGroup: synced.orderInGroup,
          passageText: synced.passageText,
          questionNumber: q.questionNumber,
          section: q.section,
          topic: q.topic,
          subtopic: q.subtopic ?? null,
          text: synced.stemText,
          imageUrl: q.imageUrl ?? null,
          hasDiagram: q.hasDiagram ?? false,
          options: q.options,
          correctAnswer: q.correctAnswer,
          marks: q.marks,
          negativeMarks: q.negativeMarks ?? null,
          expectedSeconds: q.expectedSeconds,
          type: q.type,
          uncertain: q.uncertain,
          uncertaintyReason: q.uncertaintyReason ?? null,
        })
        .where(eq(questions.id, q.id));
    } else {
      await db.insert(questions).values({
        paperId: id,
        bankQuestionId: synced.bankQuestionId,
        groupId: synced.groupId,
        orderInGroup: synced.orderInGroup,
        passageText: synced.passageText,
        questionNumber: q.questionNumber,
        section: q.section,
        topic: q.topic,
        subtopic: q.subtopic ?? null,
        text: synced.stemText,
        imageUrl: q.imageUrl ?? null,
        hasDiagram: q.hasDiagram ?? false,
        options: q.options,
        correctAnswer: q.correctAnswer,
        marks: q.marks,
        negativeMarks: q.negativeMarks ?? null,
        expectedSeconds: q.expectedSeconds,
        type: q.type,
        uncertain: q.uncertain,
        uncertaintyReason: q.uncertaintyReason ?? null,
        sourceType: data.source,
      });
    }
  }

  return NextResponse.json({ paper: updatedPaper });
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
    .delete(papers)
    .where(eq(papers.id, id))
    .returning({ id: papers.id });

  if (!deleted) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  return NextResponse.json({ deleted: true });
}
