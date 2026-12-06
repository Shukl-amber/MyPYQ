import { Suspense } from "react";
import Link from "next/link";
import { asc, desc, eq } from "drizzle-orm";
import {
  ArrowRight,
  BookOpen,
  Clock,
  FileUp,
  Play,
  Shuffle,
  Trophy,
} from "lucide-react";
import { db } from "@/db";
import { attempts, exams, papers } from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import { requireUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { formatDuration } from "@/lib/scoring";

async function DashboardContent() {
  const user = await requireUser();
  await ensureSeeded();

  const examList = await db.select().from(exams).orderBy(asc(exams.name));

  const publishedPapers = await db
    .select({
      id: papers.id,
      title: papers.title,
      year: papers.year,
      totalQuestions: papers.totalQuestions,
      examName: exams.name,
      examDuration: exams.totalDurationMinutes,
    })
    .from(papers)
    .innerJoin(exams, eq(papers.examId, exams.id))
    .where(eq(papers.status, "published"))
    .orderBy(desc(papers.createdAt))
    .limit(6);

  const userAttempts = await db
    .select({
      id: attempts.id,
      paperId: attempts.paperId,
      paperTitle: papers.title,
      examName: exams.name,
      status: attempts.status,
      score: attempts.score,
      maxScore: attempts.maxScore,
      correctCount: attempts.correctCount,
      wrongCount: attempts.wrongCount,
      skippedCount: attempts.skippedCount,
      totalTimeSeconds: attempts.totalTimeSeconds,
      startedAt: attempts.startedAt,
    })
    .from(attempts)
    .innerJoin(papers, eq(attempts.paperId, papers.id))
    .innerJoin(exams, eq(papers.examId, exams.id))
    .where(eq(attempts.userId, user.id))
    .orderBy(desc(attempts.startedAt))
    .limit(10);

  const inProgress = userAttempts.filter((a) => a.status === "in_progress");
  const completed = userAttempts.filter((a) => a.status !== "in_progress");

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Welcome back, {user.name}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pick a previous year paper to start a timed mock or resume an active
            attempt.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/papers"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <BookOpen className="h-4 w-4" />
            Browse All Papers
          </Link>
          <Link
            href="/papers/assemble"
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <Shuffle className="h-4 w-4" />
            Assemble Mock
          </Link>
          {user.role === "admin" && (
            <Link
              href="/admin/import"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FileUp className="h-4 w-4" />
              Import PYQ
            </Link>
          )}
        </div>
      </div>

      {inProgress.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-amber-700">
            Resume Active Attempts
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {inProgress.map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between rounded-2xl border border-amber-300 bg-amber-50/70 p-4"
              >
                <div>
                  <span className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                    {a.examName} · In Progress
                  </span>
                  <div className="mt-1 font-semibold text-slate-900">
                    {a.paperTitle}
                  </div>
                </div>
                <Link
                  href={`/test/${a.id}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  <Play className="h-3.5 w-3.5" />
                  Resume
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">Exam Profiles</h2>
          {user.role === "admin" && (
            <Link
              href="/admin/exams"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Manage profiles →
            </Link>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {examList.map((exam) => (
            <Link
              key={exam.id}
              href={`/papers?examId=${exam.id}`}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-indigo-300"
            >
              <div className="flex items-center justify-between">
                <span className="text-base font-bold text-slate-900">
                  {exam.name}
                </span>
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </div>
              <div className="mt-2 flex items-center gap-3 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {exam.totalDurationMinutes}m
                </span>
                <span>
                  +{exam.marksPerCorrect} / -{exam.negativeMarking}
                </span>
                <span>{exam.sections.length} sec</span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              Latest Papers
            </h2>
            <Link
              href="/papers"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              View all →
            </Link>
          </div>

          {publishedPapers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
              No papers in the bank yet.{" "}
              {user.role === "admin" ? (
                <Link
                  href="/admin/import"
                  className="font-semibold text-indigo-600 hover:underline"
                >
                  Import your first PYQ →
                </Link>
              ) : (
                "Ask the admin to upload a paper."
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {publishedPapers.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between py-3 first:pt-0 last:pb-0"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        {p.examName}
                      </span>
                      {p.year && (
                        <span className="text-xs text-slate-400">
                          {p.year}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-sm font-semibold text-slate-900">
                      {p.title}
                    </div>
                    <div className="text-xs text-slate-500">
                      {p.totalQuestions} questions · {p.examDuration} mins
                    </div>
                  </div>
                  <Link
                    href={`/papers?start=${p.id}`}
                    className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    Take Test
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">
              Recent Completed Attempts
            </h2>
          </div>

          {completed.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
              You haven&apos;t completed any tests yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {completed.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between py-3 first:pt-0 last:pb-0"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        {a.examName}
                      </span>
                      <span className="text-xs text-slate-400">
                        {formatDuration(a.totalTimeSeconds)}
                      </span>
                    </div>
                    <div className="mt-1 text-sm font-semibold text-slate-900">
                      {a.paperTitle}
                    </div>
                    <div className="text-xs text-slate-500">
                      {a.correctCount}C · {a.wrongCount}W · {a.skippedCount}S
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold text-slate-900">
                      {a.score ?? 0} / {a.maxScore ?? 0}
                    </div>
                    <Link
                      href={`/attempts/${a.id}`}
                      className="text-xs font-semibold text-indigo-600 hover:underline"
                    >
                      View Score →
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="space-y-4">
            <div className="h-16 animate-pulse rounded-2xl bg-white border border-slate-200" />
            <div className="h-64 animate-pulse rounded-2xl bg-white border border-slate-200" />
          </div>
        }
      >
        <DashboardContent />
      </Suspense>
    </AppShell>
  );
}
