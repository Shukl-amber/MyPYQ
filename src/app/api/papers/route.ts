import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { attempts, exams, papers } from "@/db/schema";
import { getApiUser } from "@/lib/session";

export async function GET(request: Request) {
  const authResult = await getApiUser();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const url = new URL(request.url);
  const examId = url.searchParams.get("examId");
  const isAdmin = authResult.user.role === "admin";

  const conditions = [];
  if (!isAdmin) {
    conditions.push(eq(papers.status, "published"));
  }
  if (examId) {
    conditions.push(eq(papers.examId, examId));
  }

  const paperRows = await db
    .select({
      id: papers.id,
      examId: papers.examId,
      examName: exams.name,
      examSlug: exams.slug,
      examDurationMinutes: exams.totalDurationMinutes,
      marksPerCorrect: exams.marksPerCorrect,
      negativeMarking: exams.negativeMarking,
      title: papers.title,
      year: papers.year,
      source: papers.source,
      status: papers.status,
      totalQuestions: papers.totalQuestions,
      createdAt: papers.createdAt,
    })
    .from(papers)
    .innerJoin(exams, eq(papers.examId, exams.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(papers.createdAt));

  const userAttempts = await db
    .select({
      id: attempts.id,
      paperId: attempts.paperId,
      status: attempts.status,
      score: attempts.score,
      maxScore: attempts.maxScore,
      startedAt: attempts.startedAt,
    })
    .from(attempts)
    .where(eq(attempts.userId, authResult.user.id))
    .orderBy(desc(attempts.startedAt));

  const latestByPaper = new Map<string, (typeof userAttempts)[number]>();
  for (const a of userAttempts) {
    if (!latestByPaper.has(a.paperId)) {
      latestByPaper.set(a.paperId, a);
    }
  }

  return NextResponse.json({
    papers: paperRows.map((p) => ({
      ...p,
      latestAttempt: latestByPaper.get(p.id) ?? null,
    })),
  });
}
