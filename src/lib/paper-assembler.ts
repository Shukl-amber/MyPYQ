import "server-only";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import {
  attemptAnswers,
  attempts,
  bankQuestions,
  exams,
  papers,
  questionGroups,
  questions,
} from "@/db/schema";
import { backfillAllPapersToBank } from "@/lib/question-bank";
import type { AssemblePaperInputSchema } from "@/lib/validators";
import type { z } from "zod";

export type AssemblePaperInput = z.infer<typeof AssemblePaperInputSchema>;

type BankRow = typeof bankQuestions.$inferSelect;

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function allocateProportionalCounts(
  weights: Array<{ key: string; weight: number }>,
  total: number
): Map<string, number> {
  const result = new Map<string, number>();
  if (weights.length === 0 || total <= 0) return result;

  const totalWeight = weights.reduce((s, w) => s + Math.max(0, w.weight), 0);
  if (totalWeight <= 0) {
    const base = Math.floor(total / weights.length);
    let rem = total - base * weights.length;
    for (const w of weights) {
      result.set(w.key, base + (rem-- > 0 ? 1 : 0));
    }
    return result;
  }

  const raw = weights.map((w) => {
    const exact = (Math.max(0, w.weight) / totalWeight) * total;
    return {
      key: w.key,
      floor: Math.floor(exact),
      frac: exact - Math.floor(exact),
    };
  });

  let allocated = raw.reduce((s, r) => s + r.floor, 0);
  for (const r of raw) result.set(r.key, r.floor);

  const byFrac = [...raw].sort((a, b) => b.frac - a.frac);
  let idx = 0;
  while (allocated < total && byFrac.length > 0) {
    const target = byFrac[idx % byFrac.length];
    result.set(target.key, (result.get(target.key) ?? 0) + 1);
    allocated += 1;
    idx += 1;
  }

  return result;
}

export async function assemblePaperFromBank(params: {
  userId: string;
  input: AssemblePaperInput;
}) {
  await backfillAllPapersToBank();

  const { userId, input } = params;

  const [exam] = await db
    .select()
    .from(exams)
    .where(eq(exams.id, input.examId))
    .limit(1);

  if (!exam) {
    throw new Error("Exam profile not found.");
  }

  const allExamBank = await db
    .select()
    .from(bankQuestions)
    .where(eq(bankQuestions.examId, exam.id))
    .orderBy(asc(bankQuestions.createdAt));

  if (allExamBank.length === 0) {
    throw new Error(
      `No questions in the Question Bank for ${exam.name} yet. Import a paper first.`
    );
  }

  const groupRows = await db
    .select()
    .from(questionGroups)
    .where(eq(questionGroups.examId, exam.id));
  const groupPassageMap = new Map(
    groupRows.map((g) => [g.id, g.passageText])
  );

  // Determine user's already-attempted canonical bankQuestionIds
  const attemptedRows = await db
    .select({ bankQuestionId: questions.bankQuestionId })
    .from(attemptAnswers)
    .innerJoin(attempts, eq(attemptAnswers.attemptId, attempts.id))
    .innerJoin(questions, eq(attemptAnswers.questionId, questions.id))
    .where(
      and(
        eq(attempts.userId, userId),
        isNotNull(questions.bankQuestionId)
      )
    );
  const attemptedSet = new Set(
    attemptedRows
      .map((r) => r.bankQuestionId)
      .filter((id): id is string => Boolean(id))
  );

  // Filter pool by user parameters
  const sectionFilter =
    input.sections && input.sections.length > 0
      ? new Set(input.sections.map((s) => s.toLowerCase()))
      : null;
  const topicFilter =
    input.topics && input.topics.length > 0
      ? new Set(input.topics.map((t) => t.toLowerCase()))
      : null;

  const filteredPool = allExamBank.filter((q) => {
    if (input.source !== "both" && q.source !== input.source) return false;
    if (sectionFilter && !sectionFilter.has(q.section.toLowerCase()))
      return false;
    if (topicFilter && !topicFilter.has(q.topic.toLowerCase())) return false;
    if (!input.includeDiagrams && q.hasDiagram) return false;
    if (input.difficulty === "fast" && q.expectedSeconds > 60) return false;
    if (
      input.difficulty === "medium" &&
      (q.expectedSeconds <= 60 || q.expectedSeconds > 120)
    )
      return false;
    if (input.difficulty === "hard" && q.expectedSeconds <= 120) return false;
    return true;
  });

  if (filteredPool.length === 0) {
    throw new Error(
      "No questions match the selected filters in the Question Bank."
    );
  }

  const unseenPool = filteredPool.filter((q) => !attemptedSet.has(q.id));
  const eligiblePool =
    input.excludeAttempted && !input.allowFallbackRepeats
      ? unseenPool
      : filteredPool;

  if (eligiblePool.length === 0) {
    throw new Error(
      "You have already attempted all matching questions. Enable 'Allow repeats if needed' to include seen questions."
    );
  }

  // Group lookup within eligible pool so split groups stay consecutive
  const eligibleByGroup = new Map<string, BankRow[]>();
  for (const q of eligiblePool) {
    if (q.groupId) {
      const list = eligibleByGroup.get(q.groupId) ?? [];
      list.push(q);
      eligibleByGroup.set(q.groupId, list);
    }
  }
  for (const [, list] of eligibleByGroup) {
    list.sort((a, b) => (a.orderInGroup ?? 0) - (b.orderInGroup ?? 0));
  }

  const examTotalDefault = exam.sections.reduce(
    (sum, s) => sum + s.questionCount,
    0
  );
  const targetTotal = Math.min(
    input.totalQuestions ??
      (input.mode === "blueprint"
        ? examTotalDefault
        : Math.min(30, eligiblePool.length)),
    eligiblePool.length
  );

  // Determine ordered section list & targets
  const activeSections = exam.sections.filter((s) =>
    eligiblePool.some((q) => q.section.toLowerCase() === s.name.toLowerCase())
  );
  // Include any section present in eligiblePool not listed in exam.sections
  for (const q of eligiblePool) {
    if (
      !activeSections.some(
        (s) => s.name.toLowerCase() === q.section.toLowerCase()
      )
    ) {
      activeSections.push({
        name: q.section,
        questionCount: 10,
        timeLimitMinutes: null,
        lockedInOrder: false,
      });
    }
  }

  const sectionWeights = activeSections.map((s) => {
    const poolCount = eligiblePool.filter(
      (q) => q.section.toLowerCase() === s.name.toLowerCase()
    ).length;
    return {
      key: s.name,
      weight: input.mode === "blueprint" ? s.questionCount : poolCount,
    };
  });
  const sectionTargets = allocateProportionalCounts(
    sectionWeights,
    targetTotal
  );

  // Compute real-PYQ topic weightages per section for Blueprint mode
  const realTopicWeightsBySection = new Map<string, Map<string, number>>();
  for (const q of allExamBank) {
    if (q.source !== "real") continue;
    const secKey = q.section.toLowerCase();
    const map = realTopicWeightsBySection.get(secKey) ?? new Map();
    map.set(q.topic, (map.get(q.topic) ?? 0) + 1);
    realTopicWeightsBySection.set(secKey, map);
  }

  const usedIds = new Set<string>();
  const pickedOrdered: BankRow[] = [];

  function pickCandidateBlock(
    cand: BankRow,
    remainingBudget: number,
    preferUnseen: boolean
  ): BankRow[] {
    if (usedIds.has(cand.id) || remainingBudget <= 0) return [];
    if (!cand.groupId) {
      usedIds.add(cand.id);
      return [cand];
    }

    const allGroupMembers = (eligibleByGroup.get(cand.groupId) ?? []).filter(
      (m) => !usedIds.has(m.id)
    );
    const prioritized = preferUnseen
      ? [
          ...allGroupMembers.filter((m) => !attemptedSet.has(m.id)),
          ...(input.allowFallbackRepeats
            ? allGroupMembers.filter((m) => attemptedSet.has(m.id))
            : []),
        ]
      : allGroupMembers;

    const take = prioritized
      .slice(0, remainingBudget)
      .sort((a, b) => (a.orderInGroup ?? 0) - (b.orderInGroup ?? 0));

    for (const m of take) usedIds.add(m.id);
    return take;
  }

  // Pass 1: pick per section (respecting topic blueprint weightages in blueprint mode)
  for (const sec of activeSections) {
    let secRemaining = sectionTargets.get(sec.name) ?? 0;
    if (secRemaining <= 0) continue;

    const secPool = eligiblePool.filter(
      (q) => q.section.toLowerCase() === sec.name.toLowerCase()
    );

    if (input.mode === "blueprint") {
      const realWeights =
        realTopicWeightsBySection.get(sec.name.toLowerCase()) ?? new Map();
      const topicSet = [...new Set(secPool.map((q) => q.topic))];
      const topicWeightList = topicSet.map((topic) => ({
        key: topic,
        weight:
          (realWeights.get(topic) as number | undefined) ??
          secPool.filter((q) => q.topic === topic).length,
      }));
      const topicTargets = allocateProportionalCounts(
        topicWeightList,
        secRemaining
      );

      for (const topic of shuffleArray(topicSet)) {
        let tRem = Math.min(topicTargets.get(topic) ?? 0, secRemaining);
        if (tRem <= 0) continue;

        const topicUnseen = shuffleArray(
          secPool.filter(
            (q) => q.topic === topic && !attemptedSet.has(q.id) && !usedIds.has(q.id)
          )
        );
        for (const cand of topicUnseen) {
          if (tRem <= 0) break;
          const block = pickCandidateBlock(cand, tRem, true);
          pickedOrdered.push(...block);
          tRem -= block.length;
          secRemaining -= block.length;
        }
      }
    }

    // Top up remaining slots in this section: unseen first, then seen fallback
    if (secRemaining > 0) {
      const secUnseen = shuffleArray(
        secPool.filter((q) => !attemptedSet.has(q.id) && !usedIds.has(q.id))
      );
      for (const cand of secUnseen) {
        if (secRemaining <= 0) break;
        const block = pickCandidateBlock(cand, secRemaining, true);
        pickedOrdered.push(...block);
        secRemaining -= block.length;
      }
    }

    if (secRemaining > 0 && (!input.excludeAttempted || input.allowFallbackRepeats)) {
      const secSeen = shuffleArray(
        secPool.filter((q) => !usedIds.has(q.id))
      );
      for (const cand of secSeen) {
        if (secRemaining <= 0) break;
        const block = pickCandidateBlock(cand, secRemaining, false);
        pickedOrdered.push(...block);
        secRemaining -= block.length;
      }
    }
  }

  // Pass 2: if any section lacked enough questions, top up from remaining eligiblePool
  let globalRemaining = targetTotal - pickedOrdered.length;
  if (globalRemaining > 0) {
    const restUnseen = shuffleArray(
      eligiblePool.filter((q) => !attemptedSet.has(q.id) && !usedIds.has(q.id))
    );
    for (const cand of restUnseen) {
      if (globalRemaining <= 0) break;
      const block = pickCandidateBlock(cand, globalRemaining, true);
      pickedOrdered.push(...block);
      globalRemaining -= block.length;
    }
  }
  if (
    globalRemaining > 0 &&
    (!input.excludeAttempted || input.allowFallbackRepeats)
  ) {
    const restSeen = shuffleArray(
      eligiblePool.filter((q) => !usedIds.has(q.id))
    );
    for (const cand of restSeen) {
      if (globalRemaining <= 0) break;
      const block = pickCandidateBlock(cand, globalRemaining, false);
      pickedOrdered.push(...block);
      globalRemaining -= block.length;
    }
  }

  // Group assembled questions by section order, keeping group members consecutive
  const sectionOrderIndex = new Map(
    activeSections.map((s, idx) => [s.name.toLowerCase(), idx])
  );
  const finalOrdered: BankRow[] = [];
  const emittedGroupIds = new Set<string>();

  const sortedBySection = [...pickedOrdered].sort((a, b) => {
    const sa = sectionOrderIndex.get(a.section.toLowerCase()) ?? 999;
    const sb = sectionOrderIndex.get(b.section.toLowerCase()) ?? 999;
    return sa - sb;
  });

  for (const q of sortedBySection) {
    if (q.groupId) {
      if (emittedGroupIds.has(q.groupId)) continue;
      emittedGroupIds.add(q.groupId);
      const groupMembers = sortedBySection
        .filter((m) => m.groupId === q.groupId)
        .sort((a, b) => (a.orderInGroup ?? 0) - (b.orderInGroup ?? 0));
      finalOrdered.push(...groupMembers);
    } else {
      finalOrdered.push(q);
    }
  }

  const timestampLabel = new Date().toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
  });
  const paperTitle =
    input.title?.trim() ||
    `${exam.name} Bank Mock (${finalOrdered.length}Q · ${timestampLabel})`;

  const [createdPaper] = await db
    .insert(papers)
    .values({
      examId: exam.id,
      title: paperTitle,
      year: null,
      source: "generated",
      paperType: "bank_assembled",
      assemblyConfig: input,
      status: "published",
      totalQuestions: finalOrdered.length,
      createdBy: userId,
    })
    .returning();

  const questionRows = finalOrdered.map((bq, idx) => ({
    paperId: createdPaper.id,
    bankQuestionId: bq.id,
    groupId: bq.groupId,
    orderInGroup: bq.orderInGroup,
    passageText: bq.groupId ? (groupPassageMap.get(bq.groupId) ?? null) : null,
    questionNumber: idx + 1,
    section: bq.section,
    topic: bq.topic,
    subtopic: bq.subtopic,
    text: bq.text,
    imageUrl: bq.imageUrl,
    hasDiagram: bq.hasDiagram,
    options: bq.options,
    correctAnswer: bq.correctAnswer,
    marks: bq.marks,
    negativeMarks: bq.negativeMarks,
    expectedSeconds: bq.expectedSeconds,
    type: bq.type,
    cachedExplanation: bq.cachedExplanation,
    cachedDetailedExplanation: bq.cachedDetailedExplanation,
    uncertain: false,
    uncertaintyReason: null,
    sourceType: bq.source,
  }));

  if (questionRows.length > 0) {
    await db.insert(questions).values(questionRows);
  }

  const unseenUsed = finalOrdered.filter((q) => !attemptedSet.has(q.id)).length;
  const repeatsUsed = finalOrdered.length - unseenUsed;
  const groupsUsed = new Set(
    finalOrdered.map((q) => q.groupId).filter(Boolean)
  ).size;

  return {
    paper: createdPaper,
    stats: {
      requested: input.totalQuestions ?? targetTotal,
      assembled: finalOrdered.length,
      unseenUsed,
      repeatsUsed,
      groupsUsed,
    },
  };
}
