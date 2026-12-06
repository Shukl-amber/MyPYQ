import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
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
import {
  TestTakerClient,
  type TestAnswerState,
} from "@/components/test-taker-client";

async function TestPageContent({
  params,
}: {
  params: Promise<{ attemptId: string }>;
}) {
  const user = await requireUser();
  const { attemptId } = await params;

  const [attempt] = await db
    .select()
    .from(attempts)
    .where(eq(attempts.id, attemptId))
    .limit(1);

  if (!attempt) notFound();
  if (attempt.userId !== user.id && user.role !== "admin") {
    redirect("/dashboard");
  }

  if (attempt.status !== "in_progress") {
    redirect(`/attempts/${attempt.id}`);
  }

  const synced = await syncAttemptTimeout(attempt);
  if (synced.attempt.status !== "in_progress") {
    redirect(`/attempts/${attempt.id}`);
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

  if (!exam) notFound();

  const paperQuestions = await db
    .select({
      id: questions.id,
      questionNumber: questions.questionNumber,
      section: questions.section,
      topic: questions.topic,
      subtopic: questions.subtopic,
      passageText: questions.passageText,
      orderInGroup: questions.orderInGroup,
      groupId: questions.groupId,
      text: questions.text,
      imageUrl: questions.imageUrl,
      hasDiagram: questions.hasDiagram,
      options: questions.options,
      marks: questions.marks,
      negativeMarks: questions.negativeMarks,
      expectedSeconds: questions.expectedSeconds,
      type: questions.type,
    })
    .from(questions)
    .where(eq(questions.paperId, paper.id))
    .orderBy(asc(questions.questionNumber));

  const savedAnswers = await db
    .select()
    .from(attemptAnswers)
    .where(eq(attemptAnswers.attemptId, attempt.id));

  const initialAnswers: Record<string, TestAnswerState> = {};
  for (const a of savedAnswers) {
    initialAnswers[a.questionId] = {
      selectedOption: a.selectedOption,
      secondsSpent: a.secondsSpent,
      visits: a.visits,
      markedForReview: a.markedForReview,
      guessedFlag: a.guessedFlag,
      confidence: a.confidence,
    };
  }

  return (
    <TestTakerClient
      attemptId={attempt.id}
      paperTitle={paper.title}
      examName={exam.name}
      examSections={exam.sections}
      examMarksPerCorrect={exam.marksPerCorrect}
      examNegativeMarking={exam.negativeMarking}
      initialRemainingSeconds={synced.remainingSeconds}
      initialActiveSectionIndex={attempt.activeSectionIndex}
      initialSectionElapsed={attempt.sectionElapsedSeconds}
      questions={paperQuestions}
      initialAnswers={initialAnswers}
    />
  );
}

export default function TestAttemptPage(props: {
  params: Promise<{ attemptId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-100 text-sm text-slate-600">
          Loading exam environment...
        </div>
      }
    >
      <TestPageContent params={props.params} />
    </Suspense>
  );
}
