import { NextResponse } from "next/server";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { attemptAnswers, attempts, exams, papers, questions } from "@/db/schema";
import { getApiUser } from "@/lib/session";
import { finalizeAttempt, syncAttemptTimeout } from "@/lib/attempt-grader";
import { StoredUserResponseSchema } from "@/lib/validators";

const AutosaveSchema = z.object({
  activeSectionIndex: z.number().int().min(0).optional(),
  sectionElapsedSeconds: z.record(z.string(), z.number().min(0)).optional(),
  answerUpdates: z
    .array(
      z.object({
        questionId: z.string().min(1),
        selectedOption: StoredUserResponseSchema.nullable().optional(),
        deltaSeconds: z.number().int().min(0).max(3600).optional(),
        incrementVisits: z.number().int().min(0).max(20).optional(),
        markedForReview: z.boolean().optional(),
        guessedFlag: z.boolean().optional(),
        confidence: z.enum(["low", "medium", "high"]).nullable().optional(),
      })
    )
    .optional(),
});

export async function GET(
  _request: Request,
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
  let [attempt] = await db
    .select()
    .from(attempts)
    .where(eq(attempts.id, attemptId))
    .limit(1);

  if (!attempt) {
    return NextResponse.json({ error: "Attempt not found" }, { status: 404 });
  }

  if (
    attempt.userId !== authResult.user.id &&
    authResult.user.role !== "admin"
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const synced = await syncAttemptTimeout(attempt);
  attempt = synced.attempt;

  const [paper] = await db
    .select()
    .from(papers)
    .where(eq(papers.id, attempt.paperId))
    .limit(1);

  const [exam] = paper
    ? await db.select().from(exams).where(eq(exams.id, paper.examId)).limit(1)
    : [];

  const paperQuestions = await db
    .select()
    .from(questions)
    .where(eq(questions.paperId, attempt.paperId))
    .orderBy(asc(questions.questionNumber));

  const savedAnswers = await db
    .select()
    .from(attemptAnswers)
    .where(eq(attemptAnswers.attemptId, attempt.id));

  const revealSolutions = attempt.status !== "in_progress";

  return NextResponse.json({
    attempt,
    paper,
    exam,
    questions: paperQuestions.map((q) => ({
      id: q.id,
      questionNumber: q.questionNumber,
      section: q.section,
      topic: q.topic,
      subtopic: q.subtopic,
      passageText: q.passageText,
      orderInGroup: q.orderInGroup,
      groupId: q.groupId,
      text: q.text,
      imageUrl: q.imageUrl,
      hasDiagram: q.hasDiagram,
      options: q.options,
      marks: q.marks,
      negativeMarks: q.negativeMarks,
      expectedSeconds: q.expectedSeconds,
      type: q.type,
      ...(revealSolutions
        ? {
            correctAnswer: q.correctAnswer,
            cachedExplanation: q.cachedExplanation,
          }
        : {}),
    })),
    answers: savedAnswers,
    serverRemainingSeconds:
      attempt.status === "in_progress"
        ? Math.max(
            0,
            attempt.configuredDurationSeconds -
              Math.floor((Date.now() - attempt.startedAt.getTime()) / 1000)
          )
        : 0,
  });
}

async function handleAutosave(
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

  if (attempt.status !== "in_progress") {
    return NextResponse.json(
      { error: "Attempt already submitted", status: attempt.status },
      { status: 409 }
    );
  }

  // Enforce server deadline
  const elapsed = Math.floor(
    (Date.now() - attempt.startedAt.getTime()) / 1000
  );
  if (elapsed >= attempt.configuredDurationSeconds) {
    const finalized = await finalizeAttempt(attempt.id, "timed_out");
    return NextResponse.json(
      { timedOut: true, attempt: finalized },
      { status: 409 }
    );
  }

  const rawText = await request.text();
  let body: unknown = null;
  try {
    body = JSON.parse(rawText);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = AutosaveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid autosave payload" },
      { status: 400 }
    );
  }

  const data = parsed.data;

  if (data.answerUpdates && data.answerUpdates.length > 0) {
    for (const upd of data.answerUpdates) {
      const deltaSeconds = upd.deltaSeconds ?? 0;
      const incrementVisits = upd.incrementVisits ?? 0;

      const updateFields: Record<string, unknown> = {
        updatedAt: new Date(),
      };
      if (upd.selectedOption !== undefined) {
        updateFields.selectedOption = upd.selectedOption;
      }
      if (upd.markedForReview !== undefined) {
        updateFields.markedForReview = upd.markedForReview;
      }
      if (upd.guessedFlag !== undefined) {
        updateFields.guessedFlag = upd.guessedFlag;
      }
      if (upd.confidence !== undefined) {
        updateFields.confidence = upd.confidence;
      }
      if (deltaSeconds > 0) {
        updateFields.secondsSpent = sql`${attemptAnswers.secondsSpent} + ${deltaSeconds}`;
      }
      if (incrementVisits > 0) {
        updateFields.visits = sql`${attemptAnswers.visits} + ${incrementVisits}`;
      }

      await db
        .insert(attemptAnswers)
        .values({
          attemptId: attempt.id,
          questionId: upd.questionId,
          selectedOption: upd.selectedOption ?? null,
          secondsSpent: deltaSeconds,
          visits: incrementVisits,
          markedForReview: upd.markedForReview ?? false,
          guessedFlag: upd.guessedFlag ?? false,
          confidence: upd.confidence ?? null,
        })
        .onConflictDoUpdate({
          target: [attemptAnswers.attemptId, attemptAnswers.questionId],
          set: updateFields,
        });
    }
  }

  const attemptPatch: Record<string, unknown> = {
    totalTimeSeconds: elapsed,
  };
  if (data.activeSectionIndex !== undefined) {
    attemptPatch.activeSectionIndex = data.activeSectionIndex;
  }
  if (data.sectionElapsedSeconds !== undefined) {
    attemptPatch.sectionElapsedSeconds = data.sectionElapsedSeconds;
  }

  await db
    .update(attempts)
    .set(attemptPatch)
    .where(eq(attempts.id, attempt.id));

  return NextResponse.json({
    saved: true,
    serverRemainingSeconds: Math.max(
      0,
      attempt.configuredDurationSeconds - elapsed
    ),
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  return handleAutosave(request, context);
}

// Also support POST for navigator.sendBeacon on unload
export async function POST(
  request: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  return handleAutosave(request, context);
}
