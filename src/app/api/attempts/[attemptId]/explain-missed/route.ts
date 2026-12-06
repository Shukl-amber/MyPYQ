import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  attemptAnswers,
  attempts,
  bankQuestions,
  exams,
  papers,
  questions,
} from "@/db/schema";
import { getApiUser } from "@/lib/session";
import { AiQuotaError, runWithGeminiKey } from "@/lib/ai-keys";
import {
  generateMissedExplanationsBatch,
  type MissedQuestionExplainInput,
} from "@/lib/gemini";
import { formatStoredAnswer } from "@/lib/scoring";

export const maxDuration = 60;

export async function POST(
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
  const [attempt] = await db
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

  if (attempt.status === "in_progress") {
    return NextResponse.json(
      { error: "Submit the test before generating explanations." },
      { status: 400 }
    );
  }

  const [paper] = await db
    .select()
    .from(papers)
    .where(eq(papers.id, attempt.paperId))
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

  const savedAnswers = await db
    .select()
    .from(attemptAnswers)
    .where(eq(attemptAnswers.attemptId, attempt.id));

  const answerByQ = new Map(savedAnswers.map((a) => [a.questionId, a]));

  // Only wrong (isCorrect === false) or unanswered (isCorrect === null)
  const missedQuestions = paperQuestions.filter((q) => {
    const ans = answerByQ.get(q.id);
    return !ans || ans.isCorrect !== true;
  });

  const bankIdByQuestionId = new Map(
    missedQuestions.map((q) => [q.id, q.bankQuestionId])
  );

  const explanationsMap: Record<
    string,
    { shortExplanation: string | null; detailedExplanation: string }
  > = {};

  const uncachedInputs: MissedQuestionExplainInput[] = [];

  for (const q of missedQuestions) {
    if (q.cachedDetailedExplanation) {
      explanationsMap[q.id] = {
        shortExplanation: q.cachedExplanation,
        detailedExplanation: q.cachedDetailedExplanation,
      };
    } else {
      const ans = answerByQ.get(q.id);
      uncachedInputs.push({
        questionId: q.id,
        questionNumber: q.questionNumber,
        section: q.section,
        topic: q.topic,
        text: q.passageText
          ? `Passage:\n${q.passageText}\n\nQuestion:\n${q.text}`
          : q.text,
        imageUrl: q.imageUrl,
        options: q.options,
        correctAnswer: formatStoredAnswer(q.correctAnswer),
        userAnswer: ans?.selectedOption
          ? formatStoredAnswer(ans.selectedOption)
          : null,
      });
    }
  }

  let keyUsedLabel = "Cache";
  let newlyGeneratedCount = 0;

  if (uncachedInputs.length > 0) {
    const batchSize = 6;
    const batches: MissedQuestionExplainInput[][] = [];
    for (let i = 0; i < uncachedInputs.length; i += batchSize) {
      batches.push(uncachedInputs.slice(i, i + batchSize));
    }

    try {
      const run = await runWithGeminiKey({
        userId: authResult.user.id,
        dailyAiLimit: authResult.user.dailyAiLimit,
        action: "explain_missed",
        fn: async (apiKey) => {
          const allGenerated = [];
          for (let i = 0; i < batches.length; i += 2) {
            const pair = batches.slice(i, i + 2);
            const results = await Promise.all(
              pair.map((batch) =>
                generateMissedExplanationsBatch({
                  examName: exam?.name ?? "Exam",
                  items: batch,
                  apiKey,
                })
              )
            );
            for (const list of results) {
              for (const item of list) {
                allGenerated.push(item);
                await db
                  .update(questions)
                  .set({
                    cachedExplanation: item.shortExplanation,
                    cachedDetailedExplanation: item.detailedExplanation,
                  })
                  .where(eq(questions.id, item.questionId));
                const bankId = bankIdByQuestionId.get(item.questionId);
                if (bankId) {
                  await db
                    .update(bankQuestions)
                    .set({
                      cachedExplanation: item.shortExplanation,
                      cachedDetailedExplanation: item.detailedExplanation,
                      updatedAt: new Date(),
                    })
                    .where(eq(bankQuestions.id, bankId));
                }
              }
            }
          }
          return allGenerated;
        },
      });

      keyUsedLabel = run.keyUsed.label;
      for (const item of run.result) {
        newlyGeneratedCount += 1;
        explanationsMap[item.questionId] = {
          shortExplanation: item.shortExplanation,
          detailedExplanation: item.detailedExplanation,
        };
      }
    } catch (err) {
      if (err instanceof AiQuotaError) {
        return NextResponse.json(
          { error: err.message, explanations: explanationsMap },
          { status: err.status }
        );
      }
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to generate missed-question explanations.";
      return NextResponse.json(
        { error: msg, explanations: explanationsMap },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({
    totalMissed: missedQuestions.length,
    newlyGenerated: newlyGeneratedCount,
    fromCache: missedQuestions.length - newlyGeneratedCount,
    keyUsed: keyUsedLabel,
    explanations: explanationsMap,
  });
}
