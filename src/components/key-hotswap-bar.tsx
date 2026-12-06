"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { KeyRound, RefreshCw } from "lucide-react";

interface KeyEntry {
  id: string;
  label: string;
  maskedKey: string;
  isActive: boolean;
  isEnabled: boolean;
}

export function KeyHotswapBar() {
  const [keys, setKeys] = useState<KeyEntry[]>([]);
  const [hasShared, setHasShared] = useState(true);
  const [quota, setQuota] = useState<{ used: number; limit: number } | null>(
    null
  );
  const [switching, setSwitching] = useState(false);

  async function reloadKeys() {
    const res = await fetch("/api/user/ai-keys");
    if (res.ok) {
      const data = await res.json();
      setKeys(data.keys ?? []);
      setHasShared(Boolean(data.hasSharedServerKey));
      setQuota(data.sharedQuota ?? null);
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/user/ai-keys")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setKeys(data.keys ?? []);
          setHasShared(Boolean(data.hasSharedServerKey));
          setQuota(data.sharedQuota ?? null);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const activeKey = keys.find((k) => k.isActive && k.isEnabled);

  async function handleSwap(value: string) {
    setSwitching(true);
    try {
      if (value === "__shared__") {
        await fetch("/api/user/ai-keys", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "use_shared" }),
        });
      } else {
        await fetch(`/api/user/ai-keys/${value}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "activate" }),
        });
      }
      await reloadKeys();
    } finally {
      setSwitching(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
      <div className="flex items-center gap-2 text-slate-700">
        <KeyRound className="h-4 w-4 text-indigo-600" />
        <span className="font-semibold">Active Gemini Key:</span>
        <select
          disabled={switching}
          value={activeKey ? activeKey.id : "__shared__"}
          onChange={(e) => void handleSwap(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
        >
          {keys
            .filter((k) => k.isEnabled)
            .map((k) => (
              <option key={k.id} value={k.id}>
                Personal: {k.label} ({k.maskedKey})
              </option>
            ))}
          {hasShared && (
            <option value="__shared__">
              Shared Server Key{" "}
              {quota ? `(${quota.used}/${quota.limit} today)` : ""}
            </option>
          )}
        </select>
        {switching && (
          <RefreshCw className="h-3.5 w-3.5 animate-spin text-indigo-600" />
        )}
      </div>

      <Link
        href="/settings/ai"
        className="font-semibold text-indigo-600 hover:underline"
      >
        Manage / Add Keys →
      </Link>
    </div>
  );
}
