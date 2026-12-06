import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  bankQuestions,
  papers,
  questionGroups,
  questions,
  type PaperSource,
  type QuestionOption,
  type QuestionType,
  type StoredAnswer,
} from "@/db/schema";
import {
  computeGroupHash,
  computeQuestionHash,
  splitPassageAndStem,
} from "@/lib/bank-hash";

export interface SyncQuestionParams {
  examId: string;
  section: string;
  topic: string;
  subtopic?: string | null;
  text: string;
  passageText?: string | null;
  groupId?: string | null;
  orderInGroup?: number | null;
  imageUrl?: string | null;
  hasDiagram?: boolean;
  options: QuestionOption[];
  correctAnswer: StoredAnswer;
  marks: number;
  negativeMarks?: number | null;
  expectedSeconds: number;
  type: QuestionType;
  source: PaperSource;
  cachedExplanation?: string | null;
  cachedDetailedExplanation?: string | null;
  createdBy?: string | null;
}

export async function upsertQuestionIntoBank(
  params: SyncQuestionParams
): Promise<{
  bankQuestionId: string;
  groupId: string | null;
  orderInGroup: number | null;
  passageText: string | null;
  stemText: string;
  isDuplicate: boolean;
}> {
  let passageText = params.passageText?.trim() || null;
  let stemText = params.text.trim();

  if (!passageText) {
    const split = splitPassageAndStem(stemText);
    if (split.passageText) {
      passageText = split.passageText;
      stemText = split.stemText;
    }
  }

  let groupId: string | null = params.groupId ?? null;
  if (!groupId && passageText) {
    const groupHash = computeGroupHash(params.examId, passageText);
    await db
      .insert(questionGroups)
      .values({
        examId: params.examId,
        section: params.section,
        topic: params.topic,
        title: `${params.section} · ${params.topic}`,
        passageText,
        source: params.source,
        contentHash: groupHash,
      })
      .onConflictDoNothing({
        target: [questionGroups.examId, questionGroups.contentHash],
      });

    const [groupRow] = await db
      .select({ id: questionGroups.id, passageText: questionGroups.passageText })
      .from(questionGroups)
      .where(
        and(
          eq(questionGroups.examId, params.examId),
          eq(questionGroups.contentHash, groupHash)
        )
      )
      .limit(1);

    if (groupRow) {
      groupId = groupRow.id;
      passageText = groupRow.passageText;
    }
  } else if (groupId && !passageText) {
    const [groupRow] = await db
      .select({ passageText: questionGroups.passageText })
      .from(questionGroups)
      .where(eq(questionGroups.id, groupId))
      .limit(1);
    passageText = groupRow?.passageText ?? null;
  }

  const orderInGroup = groupId ? (params.orderInGroup ?? 1) : null;
  const contentHash = computeQuestionHash({
    examId: params.examId,
    stemText,
    options: params.options,
    hasDiagram: params.hasDiagram,
    imageUrl: params.imageUrl,
  });

  const [existing] = await db
    .select()
    .from(bankQuestions)
    .where(
      and(
        eq(bankQuestions.examId, params.examId),
        eq(bankQuestions.contentHash, contentHash)
      )
    )
    .limit(1);

  if (existing) {
    const updates: Record<string, unknown> = {};
    if (existing.source === "generated" && params.source === "real") {
      updates.source = "real";
    }
    if (!existing.groupId && groupId) {
      updates.groupId = groupId;
      updates.orderInGroup = orderInGroup;
    }
    if (!existing.imageUrl && params.imageUrl) {
      updates.imageUrl = params.imageUrl;
      updates.hasDiagram = true;
    }
    if (!existing.cachedExplanation && params.cachedExplanation) {
      updates.cachedExplanation = params.cachedExplanation;
    }
    if (
      !existing.cachedDetailedExplanation &&
      params.cachedDetailedExplanation
    ) {
      updates.cachedDetailedExplanation = params.cachedDetailedExplanation;
    }

    if (Object.keys(updates).length > 0) {
      updates.updatedAt = new Date();
      await db
        .update(bankQuestions)
        .set(updates)
        .where(eq(bankQuestions.id, existing.id));
    }

    return {
      bankQuestionId: existing.id,
      groupId: existing.groupId ?? groupId,
      orderInGroup: existing.orderInGroup ?? orderInGroup,
      passageText,
      stemText,
      isDuplicate: true,
    };
  }

  await db
    .insert(bankQuestions)
    .values({
      examId: params.examId,
      groupId,
      orderInGroup,
      section: params.section,
      topic: params.topic,
      subtopic: params.subtopic ?? null,
      text: stemText,
      imageUrl: params.imageUrl ?? null,
      hasDiagram: Boolean(params.hasDiagram || params.imageUrl),
      options: params.options,
      correctAnswer: params.correctAnswer,
      marks: params.marks,
      negativeMarks: params.negativeMarks ?? null,
      expectedSeconds: params.expectedSeconds,
      type: params.type,
      source: params.source,
      contentHash,
      cachedExplanation: params.cachedExplanation ?? null,
      cachedDetailedExplanation: params.cachedDetailedExplanation ?? null,
      createdBy: params.createdBy ?? null,
    })
    .onConflictDoNothing({
      target: [bankQuestions.examId, bankQuestions.contentHash],
    });

  const [created] = await db
    .select({ id: bankQuestions.id })
    .from(bankQuestions)
    .where(
      and(
        eq(bankQuestions.examId, params.examId),
        eq(bankQuestions.contentHash, contentHash)
      )
    )
    .limit(1);

  return {
    bankQuestionId: created.id,
    groupId,
    orderInGroup,
    passageText,
    stemText,
    isDuplicate: false,
  };
}

/**
 * Idempotently links any existing imported paper questions that predate the
 * Question Bank into canonical question_groups and bank_questions.
 */
export async function backfillAllPapersToBank(): Promise<{
  processed: number;
}> {
  const unlinkedCheck = await db
    .select({ id: questions.id })
    .from(questions)
    .where(isNull(questions.bankQuestionId))
    .limit(1);

  if (unlinkedCheck.length === 0) {
    return { processed: 0 };
  }

  const unlinkedRows = await db
    .select({
      question: questions,
      examId: papers.examId,
      paperSource: papers.source,
      createdBy: papers.createdBy,
    })
    .from(questions)
    .innerJoin(papers, eq(questions.paperId, papers.id))
    .where(isNull(questions.bankQuestionId))
    .orderBy(asc(questions.paperId), asc(questions.questionNumber));

  // Track orderInGroup per (paperId, groupHash) during backfill
  const groupOrderMap = new Map<string, number>();

  for (const row of unlinkedRows) {
    const q = row.question;
    let inferredPassage = q.passageText;
    if (!inferredPassage) {
      inferredPassage = splitPassageAndStem(q.text).passageText;
    }

    let orderInGroup = q.orderInGroup;
    if (!orderInGroup && inferredPassage) {
      const key = `${q.paperId}:${computeGroupHash(row.examId, inferredPassage)}`;
      orderInGroup = (groupOrderMap.get(key) ?? 0) + 1;
      groupOrderMap.set(key, orderInGroup);
    }

    const synced = await upsertQuestionIntoBank({
      examId: row.examId,
      section: q.section,
      topic: q.topic,
      subtopic: q.subtopic,
      text: q.text,
      passageText: inferredPassage,
      groupId: q.groupId,
      orderInGroup,
      imageUrl: q.imageUrl,
      hasDiagram: q.hasDiagram,
      options: q.options,
      correctAnswer: q.correctAnswer,
      marks: q.marks,
      negativeMarks: q.negativeMarks,
      expectedSeconds: q.expectedSeconds,
      type: q.type,
      source: q.sourceType ?? row.paperSource,
      cachedExplanation: q.cachedExplanation,
      cachedDetailedExplanation: q.cachedDetailedExplanation,
      createdBy: row.createdBy,
    });

    await db
      .update(questions)
      .set({
        bankQuestionId: synced.bankQuestionId,
        groupId: synced.groupId,
        orderInGroup: synced.orderInGroup,
        passageText: synced.passageText,
        text: synced.stemText,
      })
      .where(eq(questions.id, q.id));
  }

  return { processed: unlinkedRows.length };
}
