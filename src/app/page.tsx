import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, BookCheck, FileText, Lock, Timer } from "lucide-react";
import { getCurrentUser } from "@/lib/session";

async function AuthRedirectCheck() {
  const user = await getCurrentUser();
  if (user) {
    redirect("/dashboard");
  }
  return null;
}

export default function HomePage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-indigo-50/40">
      <Suspense fallback={null}>
        <AuthRedirectCheck />
      </Suspense>

      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2 font-bold text-slate-900">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
            M
          </span>
          <span className="text-lg">MyPYQ</span>
        </div>
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
        >
          <span>Sign in</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-16 sm:py-24">
        <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
          <Lock className="h-3.5 w-3.5" />
          <span>Invite-Only Study Group</span>
        </div>

        <h1 className="mt-6 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
          Previous Year Questions, turned into realistic mock exams.
        </h1>

        <p className="mt-4 max-w-2xl text-lg text-slate-600">
          Import PYQ PDFs with LaTeX math, enforce real exam section locks and
          negative marking, autosave every second, and track performance across
          GATE, CAT, CDS, and AFCAT.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/login"
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
          >
            <span>Continue with Google</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-16 grid gap-6 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <FileText className="h-6 w-6 text-indigo-600" />
            <h2 className="mt-3 font-semibold text-slate-900">
              AI-Assisted PYQ Import
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Extract questions, options, topics, and KaTeX formulas from PDFs
              with an editable review screen before publishing.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <Timer className="h-6 w-6 text-indigo-600" />
            <h2 className="mt-3 font-semibold text-slate-900">
              Exam-Accurate Test Runner
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Section timers, ordered section locks, question palette, silent
              per-question time tracking, and resilient autosave.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <BookCheck className="h-6 w-6 text-indigo-600" />
            <h2 className="mt-3 font-semibold text-slate-900">
              Data-Driven Exam Profiles
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Starter profiles for GATE, CAT, CDS, and AFCAT — customizable or
              extensible anytime from the admin panel.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
