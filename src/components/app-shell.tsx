import { Suspense } from "react";
import Link from "next/link";
import { BookOpen, Database, FileUp, KeyRound, LayoutDashboard, ShieldCheck, Shuffle, SlidersHorizontal, LogOut } from "lucide-react";
import { signOut } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";
import { getAiUsageSummary } from "@/lib/ai-guard";
import { getUserAiKeysSummary } from "@/lib/ai-keys";

async function NavUserBar() {
  const user = await getCurrentUser();
  if (!user) return null;

  const [aiQuota, aiKeys] = await Promise.all([
    getAiUsageSummary(user.id, user.dailyAiLimit),
    getUserAiKeysSummary(user.id),
  ]);

  return (
    <div className="flex flex-wrap items-center gap-2 sm:gap-4">
      <nav className="flex items-center gap-1 sm:gap-2 text-sm font-medium">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 hover:text-slate-900"
        >
          <LayoutDashboard className="h-4 w-4" />
          <span>Dashboard</span>
        </Link>
        <Link
          href="/papers"
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 hover:text-slate-900"
        >
          <BookOpen className="h-4 w-4" />
          <span>Papers</span>
        </Link>
        <Link
          href="/bank"
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 hover:text-slate-900"
        >
          <Database className="h-4 w-4" />
          <span>Bank</span>
        </Link>
        <Link
          href="/papers/assemble"
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-emerald-700 hover:bg-emerald-50"
        >
          <Shuffle className="h-4 w-4" />
          <span>Assemble</span>
        </Link>
        {user.role === "admin" && (
          <>
            <Link
              href="/admin/import"
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-indigo-700 hover:bg-indigo-50"
            >
              <FileUp className="h-4 w-4" />
              <span>Import PYQ</span>
            </Link>
            <Link
              href="/admin/exams"
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-slate-700 hover:bg-slate-100"
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span>Exams</span>
            </Link>
            <Link
              href="/admin/users"
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-slate-700 hover:bg-slate-100"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>Access</span>
            </Link>
          </>
        )}
      </nav>

      <div className="flex items-center gap-2 border-l border-slate-200 pl-3">
        <Link
          href="/settings/ai"
          title="Manage & hot-swap Gemini API keys"
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium transition ${
            aiKeys.activePersonalKey
              ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
              : "bg-slate-100 text-slate-700 hover:bg-slate-200"
          }`}
        >
          <KeyRound className="h-3 w-3" />
          <span className="hidden sm:inline">
            {aiKeys.activePersonalKey
              ? `Key: ${aiKeys.activePersonalKey.label}`
              : `Shared AI ${aiQuota.used}/${aiQuota.limit}`}
          </span>
        </Link>
        <div className="flex items-center gap-2">
          <div className="text-right leading-tight hidden md:block">
            <div className="text-xs font-semibold text-slate-900">
              {user.name}
            </div>
            <div className="text-[11px] text-slate-500 capitalize">
              {user.role}
            </div>
          </div>
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/login" });
            }}
          >
            <button
              type="submit"
              title="Sign out"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link
            href="/dashboard"
            className="flex items-center gap-2 font-bold tracking-tight text-slate-900"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
              M
            </span>
            <span className="text-lg">MyPYQ</span>
          </Link>

          <Suspense
            fallback={
              <div className="h-8 w-48 animate-pulse rounded-lg bg-slate-100" />
            }
          >
            <NavUserBar />
          </Suspense>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {children}
      </main>
    </div>
  );
}
