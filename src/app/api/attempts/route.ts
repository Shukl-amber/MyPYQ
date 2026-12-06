import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { attempts, exams, papers, questions } from "@/db/schema";
import { getApiUser } from "@/lib/session";
import { finalizeAttempt } from "@/lib/attempt-grader";
import { resolveQuestionMarking } from "@/lib/scoring";

const StartAttemptSchema = z.object({
  paperId: z.string().min(1),
  durationMinutes: z.number().int().min(1).max(720).optional(),
  forceNew: z.boolean().optional().default(false),
});

export async function POST(request: Request) {
  const authResult = await getApiUser();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = StartAttemptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 }
    );
  }

  const { paperId, durationMinutes, forceNew } = parsed.data;

  const [paper] = await db
    .select()
    .from(papers)
    .where(eq(papers.id, paperId))
    .limit(1);

  if (!paper || (paper.status !== "published" && authResult.user.role !== "admin")) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  const [exam] = await db
    .select()
    .from(exams)
    .where(eq(exams.id, paper.examId))
    .limit(1);

  if (!exam) {
    return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  }

  // Check for existing in-progress attempt
  const [existing] = await db
    .select()
    .from(attempts)
    .where(
      and(
        eq(attempts.userId, authResult.user.id),
        eq(attempts.paperId, paper.id),
        eq(attempts.status, "in_progress")
      )
    )
    .orderBy(desc(attempts.startedAt))
    .limit(1);

  if (existing) {
    const elapsed = Math.floor(
      (Date.now() - existing.startedAt.getTime()) / 1000
    );
    if (elapsed >= existing.configuredDurationSeconds) {
      await finalizeAttempt(existing.id, "timed_out");
    } else if (!forceNew) {
      return NextResponse.json({ attempt: existing, resumed: true });
    } else {
      await finalizeAttempt(existing.id, "submitted");
    }
  }

  const paperQuestions = await db
    .select()
    .from(questions)
    .where(eq(questions.paperId, paper.id));

  let maxScore = 0;
  for (const q of paperQuestions) {
    const sectionCfg = exam.sections.find(
      (s) => s.name.toLowerCase() === q.section.toLowerCase()
    );
    const { marks } = resolveQuestionMarking({
      questionMarks: q.marks,
      questionNegativeMarks: q.negativeMarks,
      sectionConfig: sectionCfg,
      examMarksPerCorrect: exam.marksPerCorrect,
      examNegativeMarking: exam.negativeMarking,
    });
    maxScore += marks;
  }

  const configuredDurationSeconds =
    (durationMinutes ?? exam.totalDurationMinutes) * 60;

  const [created] = await db
    .insert(attempts)
    .values({
      userId: authResult.user.id,
      paperId: paper.id,
      configuredDurationSeconds,
      maxScore: Math.round(maxScore * 100) / 100,
      skippedCount: paperQuestions.length,
      status: "in_progress",
    })
    .returning();

  return NextResponse.json({ attempt: created, resumed: false }, { status: 201 });
}
