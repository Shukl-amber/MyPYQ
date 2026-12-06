import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { exams, papers, questions } from "@/db/schema";
import { getApiAdmin } from "@/lib/session";
import { SavePaperInputSchema } from "@/lib/validators";
import { upsertQuestionIntoBank } from "@/lib/question-bank";

export async function POST(request: Request) {
  const authResult = await getApiAdmin();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = SavePaperInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid paper payload" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const [exam] = await db
    .select({ id: exams.id })
    .from(exams)
    .where(eq(exams.id, data.examId))
    .limit(1);

  if (!exam) {
    return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  }

  const [createdPaper] = await db
    .insert(papers)
    .values({
      examId: data.examId,
      title: data.title,
      year: data.year ?? null,
      source: data.source,
      paperType: data.source === "real" ? "real_pyq" : "ai_generated",
      status: data.status,
      totalQuestions: data.questions.length,
      createdBy: authResult.user.id,
    })
    .returning();

  const questionRows = [];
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

    questionRows.push({
      paperId: createdPaper.id,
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

  await db.insert(questions).values(questionRows);

  return NextResponse.json({ paper: createdPaper }, { status: 201 });
}
