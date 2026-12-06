import { Suspense } from "react";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { exams } from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import { requireUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { AssemblePaperClient } from "@/components/assemble-paper-client";

async function AssembleContent() {
  await requireUser();
  await ensureSeeded();

  const examList = await db
    .select({
      id: exams.id,
      name: exams.name,
      totalDurationMinutes: exams.totalDurationMinutes,
      sections: exams.sections,
    })
    .from(exams)
    .orderBy(asc(exams.name));

  return <AssemblePaperClient exams={examList} />;
}

export default function AssemblePaperPage() {
  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Assemble Mock from Question Bank
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Generate a fresh mock paper from deduplicated bank questions—zero AI
            tokens, consecutive passage groups preserved, and unseen questions
            prioritized.
          </p>
        </div>

        <Suspense
          fallback={
            <div className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          }
        >
          <AssembleContent />
        </Suspense>
      </div>
    </AppShell>
  );
}
