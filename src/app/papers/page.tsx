import { Suspense } from "react";
import Link from "next/link";
import { and, asc, desc, eq } from "drizzle-orm";
import { FileUp, Shuffle } from "lucide-react";
import { db } from "@/db";
import { attempts, exams, papers } from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import { requireUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { PapersClient, type PaperListItem } from "@/components/papers-client";

async function PapersContent({
  searchParams,
}: {
  searchParams: Promise<{ examId?: string; start?: string }>;
}) {
  const user = await requireUser();
  await ensureSeeded();
  const params = await searchParams;

  const examList = await db
    .select({ id: exams.id, name: exams.name })
    .from(exams)
    .orderBy(asc(exams.name));

  const isAdmin = user.role === "admin";
  const paperRows = await db
    .select({
      id: papers.id,
      examId: papers.examId,
      examName: exams.name,
      examDurationMinutes: exams.totalDurationMinutes,
      marksPerCorrect: exams.marksPerCorrect,
      negativeMarking: exams.negativeMarking,
      title: papers.title,
      year: papers.year,
      source: papers.source,
      status: papers.status,
      totalQuestions: papers.totalQuestions,
    })
    .from(papers)
    .innerJoin(exams, eq(papers.examId, exams.id))
    .where(isAdmin ? undefined : and(eq(papers.status, "published")))
    .orderBy(desc(papers.createdAt));

  const userAttempts = await db
    .select({
      id: attempts.id,
      paperId: attempts.paperId,
      status: attempts.status,
      score: attempts.score,
      maxScore: attempts.maxScore,
    })
    .from(attempts)
    .where(eq(attempts.userId, user.id))
    .orderBy(desc(attempts.startedAt));

  const latestMap = new Map<string, (typeof userAttempts)[number]>();
  for (const a of userAttempts) {
    if (!latestMap.has(a.paperId)) latestMap.set(a.paperId, a);
  }

  const items: PaperListItem[] = paperRows.map((p) => ({
    ...p,
    latestAttempt: latestMap.get(p.id) ?? null,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Paper Bank</h1>
          <p className="mt-1 text-sm text-slate-600">
            Select any paper to configure duration and start a timed mock exam.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/papers/assemble"
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <Shuffle className="h-4 w-4" />
            Assemble from Bank
          </Link>
          {isAdmin && (
            <Link
              href="/admin/import"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <FileUp className="h-4 w-4" />
              Import PYQ
            </Link>
          )}
        </div>
      </div>

      <PapersClient
        papers={items}
        exams={examList}
        isAdmin={isAdmin}
        initialExamFilter={params.examId ?? ""}
        initialStartPaperId={params.start ?? ""}
      />
    </div>
  );
}

export default function PapersPage(props: {
  searchParams: Promise<{ examId?: string; start?: string }>;
}) {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />
        }
      >
        <PapersContent searchParams={props.searchParams} />
      </Suspense>
    </AppShell>
  );
}
