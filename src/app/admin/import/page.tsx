import { Suspense } from "react";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { exams } from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import { requireAdmin } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { AdminImportClient } from "@/components/admin-import-client";

async function AdminImportContent() {
  await requireAdmin();
  await ensureSeeded();

  const examList = await db
    .select({
      id: exams.id,
      name: exams.name,
      marksPerCorrect: exams.marksPerCorrect,
      negativeMarking: exams.negativeMarking,
      sections: exams.sections,
    })
    .from(exams)
    .orderBy(asc(exams.name));

  return <AdminImportClient exams={examList} />;
}

export default function AdminImportPage() {
  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Import PYQ Paper</h1>
          <p className="mt-1 text-sm text-slate-600">
            Upload a PYQ PDF or paste text with an answer key. Gemini extracts
            questions, sections, topics, and LaTeX into an editable review
            screen before saving.
          </p>
        </div>

        <Suspense
          fallback={
            <div className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          }
        >
          <AdminImportContent />
        </Suspense>
      </div>
    </AppShell>
  );
}
