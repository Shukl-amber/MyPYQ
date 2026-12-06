import { NextResponse } from "next/server";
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
import { getApiUser } from "@/lib/session";
import { backfillAllPapersToBank } from "@/lib/question-bank";

export async function GET(request: Request) {
  const authResult = await getApiUser();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  await backfillAllPapersToBank();

  const url = new URL(request.url);
  const examId = url.searchParams.get("examId") || "";
  const sectionFilter = url.searchParams.get("section") || "";
  const topicFilter = url.searchParams.get("topic") || "";
  const sourceFilter = url.searchParams.get("source") || "";
  const search = (url.searchParams.get("search") || "").trim().toLowerCase();

  const isAdmin = authResult.user.role === "admin";

  const allBank = await db
    .select({
      q: bankQuestions,
      examName: exams.name,
      passageText: questionGroups.passageText,
      groupTitle: questionGroups.title,
    })
    .from(bankQuestions)
    .innerJoin(exams, eq(bankQuestions.examId, exams.id))
    .leftJoin(questionGroups, eq(bankQuestions.groupId, questionGroups.id))
    .where(examId ? eq(bankQuestions.examId, examId) : undefined)
    .orderBy(desc(bankQuestions.createdAt), asc(bankQuestions.orderInGroup));

  // Determine user's attempted canonical questions
  const attemptedRows = await db
    .select({ bankQuestionId: questions.bankQuestionId })
    .from(attemptAnswers)
    .innerJoin(attempts, eq(attemptAnswers.attemptId, attempts.id))
    .innerJoin(questions, eq(attemptAnswers.questionId, questions.id))
    .where(
      and(
        eq(attempts.userId, authResult.user.id),
        isNotNull(questions.bankQuestionId)
      )
    );
  const attemptedSet = new Set(
    attemptedRows
      .map((r) => r.bankQuestionId)
      .filter((id): id is string => Boolean(id))
  );

  // Build facets for assembler & filters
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

  // Filter questions; members can ONLY view already-attempted questions
  const visibleRows = allBank
    .filter((row) => {
      const q = row.q;
      if (!isAdmin && !attemptedSet.has(q.id)) return false;
      if (sectionFilter && q.section !== sectionFilter) return false;
      if (topicFilter && q.topic !== topicFilter) return false;
      if (sourceFilter && q.source !== sourceFilter) return false;
      if (search) {
        const hay = `${q.text} ${row.passageText ?? ""} ${q.topic} ${q.section}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .slice(0, 150)
    .map((row) => ({
      id: row.q.id,
      examId: row.q.examId,
      examName: row.examName,
      groupId: row.q.groupId,
      orderInGroup: row.q.orderInGroup,
      passageText: row.passageText,
      section: row.q.section,
      topic: row.q.topic,
      subtopic: row.q.subtopic,
      text: row.q.text,
      imageUrl: row.q.imageUrl,
      hasDiagram: row.q.hasDiagram,
      options: row.q.options,
      correctAnswer: row.q.correctAnswer,
      marks: row.q.marks,
      negativeMarks: row.q.negativeMarks,
      expectedSeconds: row.q.expectedSeconds,
      type: row.q.type,
      source: row.q.source,
      attemptedByMe: attemptedSet.has(row.q.id),
    }));

  return NextResponse.json({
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
    questions: visibleRows,
  });
}
