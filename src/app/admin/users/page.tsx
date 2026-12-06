import { Suspense } from "react";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { allowedEmails, users } from "@/db/schema";
import { requireAdmin } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { AdminUsersClient } from "@/components/admin-users-client";

async function AdminUsersContent() {
  const admin = await requireAdmin();

  const rows = await db
    .select({
      id: allowedEmails.id,
      email: allowedEmails.email,
      role: allowedEmails.role,
      dailyAiLimit: allowedEmails.dailyAiLimit,
      notes: allowedEmails.notes,
      userName: users.name,
      hasSignedIn: users.id,
    })
    .from(allowedEmails)
    .leftJoin(users, eq(allowedEmails.email, users.email))
    .orderBy(asc(allowedEmails.email));

  return (
    <AdminUsersClient
      initialEntries={rows.map((r) => ({
        ...r,
        hasSignedIn: Boolean(r.hasSignedIn),
      }))}
      currentAdminEmail={admin.email}
    />
  );
}

export default function AdminUsersPage() {
  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Access Management
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage who can sign in with Google and control per-user daily AI
            quotas.
          </p>
        </div>

        <Suspense
          fallback={
            <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          }
        >
          <AdminUsersContent />
        </Suspense>
      </div>
    </AppShell>
  );
}
