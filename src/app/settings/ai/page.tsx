import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { getAiUsageSummary } from "@/lib/ai-guard";
import { getUserAiKeysSummary } from "@/lib/ai-keys";
import { AppShell } from "@/components/app-shell";
import { AiKeysClient } from "@/components/ai-keys-client";

async function AiSettingsContent() {
  const user = await requireUser();

  const [keysSummary, sharedQuota] = await Promise.all([
    getUserAiKeysSummary(user.id),
    getAiUsageSummary(user.id, user.dailyAiLimit),
  ]);

  return (
    <AiKeysClient
      initialKeys={keysSummary.keys.map((k) => ({
        ...k,
        lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
      }))}
      hasSharedServerKey={keysSummary.hasSharedServerKey}
      initialSharedQuota={sharedQuota}
    />
  );
}

export default function AiSettingsPage() {
  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Gemini API Keys & Hot-Swap
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Use your own Gemini API key(s) so you don&apos;t exhaust the shared
            quota, and hot-swap between keys anytime with automatic 429
            failover.
          </p>
        </div>

        <Suspense
          fallback={
            <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          }
        >
          <AiSettingsContent />
        </Suspense>
      </div>
    </AppShell>
  );
}
