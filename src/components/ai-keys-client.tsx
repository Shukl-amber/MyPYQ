"use client";

import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";

export interface ClientAiKey {
  id: string;
  label: string;
  maskedKey: string;
  isActive: boolean;
  isEnabled: boolean;
  lastError: string | null;
  lastUsedAt: string | null;
}

export function AiKeysClient({
  initialKeys,
  hasSharedServerKey,
  initialSharedQuota,
}: {
  initialKeys: ClientAiKey[];
  hasSharedServerKey: boolean;
  initialSharedQuota: { used: number; limit: number; remaining: number };
}) {
  const [keys, setKeys] = useState<ClientAiKey[]>(initialKeys);
  const [sharedQuota, setSharedQuota] = useState(initialSharedQuota);
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showInputKey, setShowInputKey] = useState(false);
  const [verifyFirst, setVerifyFirst] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const activeKey = keys.find((k) => k.isActive && k.isEnabled) ?? null;

  async function refresh() {
    const res = await fetch("/api/user/ai-keys");
    if (res.ok) {
      const data = await res.json();
      setKeys(data.keys);
      setSharedQuota(data.sharedQuota);
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg(null);
    setSaving(true);
    try {
      const res = await fetch("/api/user/ai-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label,
          apiKey,
          makeActive: true,
          verifyFirst,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg({
          type: "err",
          text: data.error ?? "Failed to save key.",
        });
      } else {
        setLabel("");
        setApiKey("");
        setStatusMsg({
          type: "ok",
          text: "Personal Gemini API key saved and activated.",
        });
        await refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleActivate(id: string) {
    setStatusMsg(null);
    const res = await fetch(`/api/user/ai-keys/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "activate" }),
    });
    if (res.ok) {
      setStatusMsg({ type: "ok", text: "Hot-swapped active Gemini key." });
      await refresh();
    }
  }

  async function handleUseShared() {
    setStatusMsg(null);
    const res = await fetch("/api/user/ai-keys", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "use_shared" }),
    });
    if (res.ok) {
      setStatusMsg({
        type: "ok",
        text: "Switched to Shared Server Key (subject to daily limit).",
      });
      await refresh();
    }
  }

  async function handleToggleEnabled(key: ClientAiKey) {
    setStatusMsg(null);
    const res = await fetch(`/api/user/ai-keys/${key.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "toggle_enabled",
        isEnabled: !key.isEnabled,
      }),
    });
    if (res.ok) await refresh();
  }

  async function handleTest(id: string) {
    setStatusMsg(null);
    setTestingId(id);
    try {
      const res = await fetch("/api/user/ai-keys/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keyId: id }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setStatusMsg({
          type: "ok",
          text: `Key verified successfully against ${data.model}.`,
        });
      } else {
        setStatusMsg({
          type: "err",
          text: data.error ?? "Key test failed.",
        });
      }
      await refresh();
    } finally {
      setTestingId(null);
    }
  }

  async function handleDelete(id: string) {
    setStatusMsg(null);
    const res = await fetch(`/api/user/ai-keys/${id}`, { method: "DELETE" });
    if (res.ok) {
      setKeys((prev) => prev.filter((k) => k.id !== id));
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
            Currently Active AI Key
          </div>
          <div className="text-lg font-bold text-slate-900">
            {activeKey ? (
              <span>
                Personal: {activeKey.label}{" "}
                <span className="font-mono text-sm font-normal text-slate-600">
                  ({activeKey.maskedKey})
                </span>
              </span>
            ) : (
              <span>
                Shared Server Quota ({sharedQuota.used}/{sharedQuota.limit} used
                today)
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600">
            Keys are AES-256-GCM encrypted on the server and never sent back to
            the browser. If your active personal key hits a 429 quota error,
            MyPYQ automatically hot-swaps to your next enabled backup key.
          </p>
        </div>

        {activeKey && hasSharedServerKey && (
          <button
            type="button"
            onClick={handleUseShared}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Switch to Shared Key
          </button>
        )}
      </div>

      {statusMsg && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${
            statusMsg.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {statusMsg.type === "ok" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      <form
        onSubmit={handleAdd}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">
            Add Personal Gemini API Key
          </h2>
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noreferrer"
            className="text-xs font-semibold text-indigo-600 hover:underline"
          >
            Get a free key from Google AI Studio →
          </a>
        </div>

        <div className="grid gap-4 sm:grid-cols-12 items-end">
          <div className="sm:col-span-4">
            <label className="block text-xs font-medium text-slate-700">
              Key Label
            </label>
            <input
              type="text"
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Primary Gmail, Backup Key 2"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-5">
            <label className="block text-xs font-medium text-slate-700">
              Gemini API Key
            </label>
            <div className="relative mt-1">
              <input
                type={showInputKey ? "text" : "password"}
                required
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="AIza..."
                className="w-full rounded-xl border border-slate-300 pl-3 pr-9 py-2 text-sm font-mono"
              />
              <button
                type="button"
                onClick={() => setShowInputKey((v) => !v)}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showInputKey ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div className="sm:col-span-3 flex items-center justify-end gap-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{saving ? "Saving..." : "Save & Activate"}</span>
            </button>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={verifyFirst}
            onChange={(e) => setVerifyFirst(e.target.checked)}
            className="rounded border-slate-300 text-indigo-600"
          />
          <span>Verify key with Gemini before saving</span>
        </label>
      </form>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 px-6 py-4 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">
            Saved Personal Keys ({keys.length})
          </h2>
          <span className="inline-flex items-center gap-1 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Encrypted at rest
          </span>
        </div>

        {keys.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No personal keys saved yet. Add one above so your AI calls don&apos;t
            use the shared quota.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {keys.map((k) => (
              <div
                key={k.id}
                className="flex flex-wrap items-center justify-between gap-4 px-6 py-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <KeyRound className="h-4 w-4 text-slate-500" />
                    <span className="font-semibold text-slate-900">
                      {k.label}
                    </span>
                    <span className="font-mono text-xs text-slate-500">
                      {k.maskedKey}
                    </span>
                    {k.isActive && k.isEnabled && (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                        Active
                      </span>
                    )}
                    {!k.isEnabled && (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-500">
                        Paused
                      </span>
                    )}
                  </div>

                  {k.lastError && (
                    <div className="text-xs text-rose-600">
                      Last error: {k.lastError}
                    </div>
                  )}
                  {k.lastUsedAt && (
                    <div className="text-[11px] text-slate-400">
                      Last used: {new Date(k.lastUsedAt).toLocaleString()}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!k.isActive && (
                    <button
                      type="button"
                      onClick={() => handleActivate(k.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Hot-Swap Active
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={testingId === k.id}
                    onClick={() => handleTest(k.id)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                  >
                    {testingId === k.id ? "Testing..." : "Test"}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleToggleEnabled(k)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    {k.isEnabled ? "Pause" : "Enable"}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(k.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                    title="Delete key"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
