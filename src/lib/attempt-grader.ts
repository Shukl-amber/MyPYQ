import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  attemptAnswers,
  attempts,
  exams,
  papers,
  questions,
} from "@/db/schema";
import { evaluateAnswer, resolveQuestionMarking } from "@/lib/scoring";

export async function finalizeAttempt(
  attemptId: string,
  finalStatus: "submitted" | "timed_out" = "submitted"
) {
  const [attempt] = await db
    .select()
    .from(attempts)
    .where(eq(attempts.id, attemptId))
    .limit(1);

  if (!attempt) {
    throw new Error("Attempt not found");
  }

  if (attempt.status !== "in_progress") {
    return attempt;
  }

  const [paper] = await db
    .select()
    .from(papers)
    .where(eq(papers.id, attempt.paperId))
    .limit(1);

  if (!paper) {
    throw new Error("Paper not found");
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

  const savedAnswers = await db
    .select()
    .from(attemptAnswers)
    .where(eq(attemptAnswers.attemptId, attempt.id));

  const answerByQuestionId = new Map(
    savedAnswers.map((a) => [a.questionId, a])
  );

  let score = 0;
  let maxScore = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let skippedCount = 0;
  let sumQuestionSeconds = 0;

  for (const q of paperQuestions) {
    const sectionCfg = exam?.sections.find(
      (s) => s.name.toLowerCase() === q.section.toLowerCase()
    );

    const { marks, negativeMarks } = resolveQuestionMarking({
      questionMarks: q.marks,
      questionNegativeMarks: q.negativeMarks,
      sectionConfig: sectionCfg,
      examMarksPerCorrect: exam?.marksPerCorrect ?? 1,
      examNegativeMarking: exam?.negativeMarking ?? 0,
    });

    maxScore += marks;
    const saved = answerByQuestionId.get(q.id);
    sumQuestionSeconds += saved?.secondsSpent ?? 0;

    const evalResult = evaluateAnswer({
      correctAnswer: q.correctAnswer,
      selectedOption: saved?.selectedOption,
      marks,
      negativeMarks,
    });

    score += evalResult.marksAwarded;

    if (!evalResult.attempted) {
      skippedCount += 1;
    } else if (evalResult.isCorrect) {
      correctCount += 1;
    } else {
      wrongCount += 1;
    }

    if (saved) {
      await db
        .update(attemptAnswers)
        .set({
          isCorrect: evalResult.isCorrect,
          marksAwarded: evalResult.marksAwarded,
          updatedAt: new Date(),
        })
        .where(eq(attemptAnswers.id, saved.id));
    } else {
      await db.insert(attemptAnswers).values({
        attemptId: attempt.id,
        questionId: q.id,
        selectedOption: null,
        secondsSpent: 0,
        visits: 0,
        markedForReview: false,
        guessedFlag: false,
        isCorrect: null,
        marksAwarded: 0,
      });
    }
  }

  const now = new Date();
  const wallElapsed = Math.min(
    attempt.configuredDurationSeconds,
    Math.max(
      sumQuestionSeconds,
      Math.floor((now.getTime() - attempt.startedAt.getTime()) / 1000)
    )
  );

  const [updatedAttempt] = await db
    .update(attempts)
    .set({
      status: finalStatus,
      endedAt: now,
      score: Math.round(score * 100) / 100,
      maxScore: Math.round(maxScore * 100) / 100,
      correctCount,
      wrongCount,
      skippedCount,
      totalTimeSeconds: wallElapsed,
    })
    .where(eq(attempts.id, attempt.id))
    .returning();

  return updatedAttempt;
}

export async function syncAttemptTimeout(
  attempt: typeof attempts.$inferSelect
): Promise<{
  attempt: typeof attempts.$inferSelect;
  remainingSeconds: number;
}> {
  if (attempt.status !== "in_progress") {
    return { attempt, remainingSeconds: 0 };
  }

  const elapsed = Math.floor(
    (Date.now() - attempt.startedAt.getTime()) / 1000
  );
  if (elapsed >= attempt.configuredDurationSeconds) {
    const finalized = await finalizeAttempt(attempt.id, "timed_out");
    return { attempt: finalized, remainingSeconds: 0 };
  }

  return {
    attempt,
    remainingSeconds: Math.max(1, attempt.configuredDurationSeconds - elapsed),
  };
}

