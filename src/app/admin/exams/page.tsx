import { Suspense } from "react";
import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { exams, papers } from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import { requireAdmin } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { AdminExamsClient } from "@/components/admin-exams-client";

async function AdminExamsContent() {
  await requireAdmin();
  await ensureSeeded();

  const rows = await db
    .select({
      id: exams.id,
      slug: exams.slug,
      name: exams.name,
      description: exams.description,
      totalDurationMinutes: exams.totalDurationMinutes,
      sections: exams.sections,
      marksPerCorrect: exams.marksPerCorrect,
      negativeMarking: exams.negativeMarking,
      allowedQuestionTypes: exams.allowedQuestionTypes,
      paperCount: sql<number>`cast(count(${papers.id}) as int)`,
    })
    .from(exams)
    .leftJoin(papers, eq(papers.examId, exams.id))
    .groupBy(exams.id)
    .orderBy(asc(exams.name));

  return <AdminExamsClient initialExams={rows} />;
}

export default function AdminExamsPage() {
  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Exam Profiles</h1>
          <p className="mt-1 text-sm text-slate-600">
            Configure section structure, section locks, durations, and marking
            schemes for each exam.
          </p>
        </div>

        <Suspense
          fallback={
            <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          }
        >
          <AdminExamsContent />
        </Suspense>
      </div>
    </AppShell>
  );
}
