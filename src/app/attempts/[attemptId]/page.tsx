import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { ArrowLeft, CheckCircle2, Clock, MinusCircle, XCircle } from "lucide-react";
import { db } from "@/db";
import {
  attemptAnswers,
  attempts,
  exams,
  papers,
  questions,
} from "@/db/schema";
import { requireUser } from "@/lib/session";
import { syncAttemptTimeout } from "@/lib/attempt-grader";
import { AppShell } from "@/components/app-shell";
import { formatDuration } from "@/lib/scoring";
import {
  ScoreReviewClient,
  type ScoreQuestionItem,
} from "@/components/score-review-client";

async function AttemptScoreContent({
  params,
}: {
  params: Promise<{ attemptId: string }>;
}) {
  const user = await requireUser();
  const { attemptId } = await params;

  let [attempt] = await db
    .select()
    .from(attempts)
    .where(eq(attempts.id, attemptId))
    .limit(1);

  if (!attempt) notFound();
  if (attempt.userId !== user.id && user.role !== "admin") {
    redirect("/dashboard");
  }

  if (attempt.status === "in_progress") {
    const synced = await syncAttemptTimeout(attempt);
    attempt = synced.attempt;
    if (attempt.status === "in_progress") {
      redirect(`/test/${attempt.id}`);
    }
  }

  const [paper] = await db
    .select()
    .from(papers)
    .where(eq(papers.id, attempt.paperId))
    .limit(1);

  if (!paper) notFound();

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

  const answerMap = new Map(savedAnswers.map((a) => [a.questionId, a]));

  const items: ScoreQuestionItem[] = paperQuestions.map((q) => {
    const ans = answerMap.get(q.id);
    return {
      id: q.id,
      questionNumber: q.questionNumber,
      section: q.section,
      topic: q.topic,
      subtopic: q.subtopic,
      passageText: q.passageText,
      text: q.text,
      imageUrl: q.imageUrl,
      options: q.options,
      correctAnswer: q.correctAnswer,
      selectedOption: ans?.selectedOption ?? null,
      isCorrect: ans?.isCorrect ?? null,
      marksAwarded: ans?.marksAwarded ?? 0,
      secondsSpent: ans?.secondsSpent ?? 0,
      expectedSeconds: q.expectedSeconds,
      shortExplanation: q.cachedExplanation,
      detailedExplanation: q.cachedDetailedExplanation,
    };
  });

  // Section-wise summary
  const sectionStatsMap = new Map<
    string,
    {
      section: string;
      total: number;
      correct: number;
      wrong: number;
      skipped: number;
      score: number;
      seconds: number;
    }
  >();

  for (const item of items) {
    const cur = sectionStatsMap.get(item.section) ?? {
      section: item.section,
      total: 0,
      correct: 0,
      wrong: 0,
      skipped: 0,
      score: 0,
      seconds: 0,
    };
    cur.total += 1;
    if (item.isCorrect === true) cur.correct += 1;
    else if (item.isCorrect === false) cur.wrong += 1;
    else cur.skipped += 1;
    cur.score += item.marksAwarded;
    cur.seconds += item.secondsSpent;
    sectionStatsMap.set(item.section, cur);
  }

  const attemptedCount = attempt.correctCount + attempt.wrongCount;
  const accuracy =
    attemptedCount > 0
      ? Math.round((attempt.correctCount / attemptedCount) * 100)
      : 0;
  const scorePct =
    attempt.maxScore && attempt.maxScore > 0
      ? Math.round(((attempt.score ?? 0) / attempt.maxScore) * 1000) / 10
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/papers"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Paper Bank
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
              {exam?.name ?? "Exam"}
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 capitalize">
              {attempt.status.replace("_", " ")}
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">
            {paper.title}
          </h1>
        </div>

        <div className="rounded-2xl border border-indigo-200 bg-indigo-50 px-6 py-4 text-right">
          <div className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
            Final Score
          </div>
          <div className="text-3xl font-bold text-slate-900">
            {attempt.score ?? 0}{" "}
            <span className="text-lg font-medium text-slate-500">
              / {attempt.maxScore ?? 0}
            </span>
          </div>
          <div className="text-xs font-medium text-indigo-700">
            {scorePct}% of max marks
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Correct
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-700">
            {attempt.correctCount}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <XCircle className="h-4 w-4 text-rose-600" />
            Wrong
          </div>
          <div className="mt-1 text-2xl font-bold text-rose-700">
            {attempt.wrongCount}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <MinusCircle className="h-4 w-4 text-slate-400" />
            Skipped
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-700">
            {attempt.skippedCount}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Clock className="h-4 w-4 text-indigo-600" />
            Accuracy · Time
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900">
            {accuracy}%
            <span className="ml-2 text-sm font-medium text-slate-500">
              ({formatDuration(attempt.totalTimeSeconds)})
            </span>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 px-6 py-3.5">
          <h2 className="text-base font-bold text-slate-900">
            Section Breakdown
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-6 py-3">Section</th>
                <th className="px-6 py-3">Questions</th>
                <th className="px-6 py-3">Correct</th>
                <th className="px-6 py-3">Wrong</th>
                <th className="px-6 py-3">Skipped</th>
                <th className="px-6 py-3">Time</th>
                <th className="px-6 py-3 text-right">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[...sectionStatsMap.values()].map((sec) => (
                <tr key={sec.section}>
                  <td className="px-6 py-3 font-semibold text-slate-900">
                    {sec.section}
                  </td>
                  <td className="px-6 py-3">{sec.total}</td>
                  <td className="px-6 py-3 text-emerald-700 font-medium">
                    {sec.correct}
                  </td>
                  <td className="px-6 py-3 text-rose-700 font-medium">
                    {sec.wrong}
                  </td>
                  <td className="px-6 py-3 text-slate-500">{sec.skipped}</td>
                  <td className="px-6 py-3 text-slate-600">
                    {formatDuration(sec.seconds)}
                  </td>
                  <td className="px-6 py-3 text-right font-bold text-slate-900">
                    {Math.round(sec.score * 100) / 100}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ScoreReviewClient
        meta={{
          attemptId: attempt.id,
          examName: exam?.name ?? "Exam",
          paperTitle: paper.title,
          status: attempt.status,
          score: attempt.score ?? 0,
          maxScore: attempt.maxScore ?? 0,
          accuracyPct: accuracy,
          totalTimeSeconds: attempt.totalTimeSeconds,
          correctCount: attempt.correctCount,
          wrongCount: attempt.wrongCount,
          skippedCount: attempt.skippedCount,
        }}
        items={items}
      />
    </div>
  );
}

export default function AttemptScorePage(props: {
  params: Promise<{ attemptId: string }>;
}) {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white" />
        }
      >
        <AttemptScoreContent params={props.params} />
      </Suspense>
    </AppShell>
  );
}
