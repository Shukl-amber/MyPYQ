import { Suspense } from "react";
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import {
  attemptAnswers,
  attempts,
  bankQuestions,
  exams,
  questionGroups,
  questions,
} from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import { requireUser } from "@/lib/session";
import { backfillAllPapersToBank } from "@/lib/question-bank";
import { AppShell } from "@/components/app-shell";
import { BankClient } from "@/components/bank-client";

async function BankPageContent() {
  const user = await requireUser();
  await ensureSeeded();
  await backfillAllPapersToBank();

  const examList = await db
    .select({ id: exams.id, name: exams.name })
    .from(exams)
    .orderBy(asc(exams.name));

  const isAdmin = user.role === "admin";

  const allBank = await db
    .select({
      q: bankQuestions,
      examName: exams.name,
      passageText: questionGroups.passageText,
    })
    .from(bankQuestions)
    .innerJoin(exams, eq(bankQuestions.examId, exams.id))
    .leftJoin(questionGroups, eq(bankQuestions.groupId, questionGroups.id))
    .orderBy(desc(bankQuestions.createdAt), asc(bankQuestions.orderInGroup));

  const attemptedRows = await db
    .select({ bankQuestionId: questions.bankQuestionId })
    .from(attemptAnswers)
    .innerJoin(attempts, eq(attemptAnswers.attemptId, attempts.id))
    .innerJoin(questions, eq(attemptAnswers.questionId, questions.id))
    .where(
      and(eq(attempts.userId, user.id), isNotNull(questions.bankQuestionId))
    );

  const attemptedSet = new Set(
    attemptedRows
      .map((r) => r.bankQuestionId)
      .filter((id): id is string => Boolean(id))
  );

  const sectionMap = new Map<
    string,
    { section: string; total: number; unseen: number }
  >();
  const topicMap = new Map<
    string,
    { section: string; topic: string; total: number; unseen: number }
  >();

  let realCount = 0;
  let generatedCount = 0;
  let diagramCount = 0;
  const groupIds = new Set<string>();

  for (const row of allBank) {
    const q = row.q;
    const isUnseen = !attemptedSet.has(q.id);
    if (q.source === "real") realCount += 1;
    else generatedCount += 1;
    if (q.hasDiagram) diagramCount += 1;
    if (q.groupId) groupIds.add(q.groupId);

    const secEntry = sectionMap.get(q.section) ?? {
      section: q.section,
      total: 0,
      unseen: 0,
    };
    secEntry.total += 1;
    if (isUnseen) secEntry.unseen += 1;
    sectionMap.set(q.section, secEntry);

    const topKey = `${q.section}::${q.topic}`;
    const topEntry = topicMap.get(topKey) ?? {
      section: q.section,
      topic: q.topic,
      total: 0,
      unseen: 0,
    };
    topEntry.total += 1;
    if (isUnseen) topEntry.unseen += 1;
    topicMap.set(topKey, topEntry);
  }

  const visible = allBank
    .filter((r) => isAdmin || attemptedSet.has(r.q.id))
    .slice(0, 150)
    .map((r) => ({
      id: r.q.id,
      examId: r.q.examId,
      examName: r.examName,
      groupId: r.q.groupId,
      orderInGroup: r.q.orderInGroup,
      passageText: r.passageText,
      section: r.q.section,
      topic: r.q.topic,
      subtopic: r.q.subtopic,
      text: r.q.text,
      imageUrl: r.q.imageUrl,
      hasDiagram: r.q.hasDiagram,
      options: r.q.options,
      correctAnswer: r.q.correctAnswer,
      marks: r.q.marks,
      negativeMarks: r.q.negativeMarks,
      expectedSeconds: r.q.expectedSeconds,
      source: r.q.source,
      attemptedByMe: attemptedSet.has(r.q.id),
    }));

  return (
    <BankClient
      exams={examList}
      initialData={{
        isAdmin,
        stats: {
          totalDeduplicated: allBank.length,
          unseenCount: allBank.filter((r) => !attemptedSet.has(r.q.id)).length,
          realCount,
          generatedCount,
          diagramCount,
          groupCount: groupIds.size,
        },
        facets: {
          sections: [...sectionMap.values()],
          topics: [...topicMap.values()].sort((a, b) => b.total - a.total),
        },
        questions: visible,
      }}
    />
  );
}

export default function QuestionBankPage() {
  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Question Bank</h1>
          <p className="mt-1 text-sm text-slate-600">
            Deduplicated pool of all imported PYQs and generated questions, with
            grouped passages preserved.
          </p>
        </div>

        <Suspense
          fallback={
            <div className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          }
        >
          <BankPageContent />
        </Suspense>
      </div>
    </AppShell>
  );
}
