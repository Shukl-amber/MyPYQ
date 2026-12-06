"use client";

import { useState } from "react";
import { Plus, Trash2, UserCheck, Clock, Shield } from "lucide-react";

export interface AllowedEmailRow {
  id: string;
  email: string;
  role: "admin" | "member";
  dailyAiLimit: number;
  notes: string | null;
  hasSignedIn: boolean;
  userName: string | null;
}

export function AdminUsersClient({
  initialEntries,
  currentAdminEmail,
}: {
  initialEntries: AllowedEmailRow[];
  currentAdminEmail: string;
}) {
  const [entries, setEntries] = useState<AllowedEmailRow[]>(initialEntries);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const [dailyAiLimit, setDailyAiLimit] = useState(20);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const res = await fetch("/api/admin/allowed-emails");
    if (res.ok) {
      const data = await res.json();
      setEntries(data.allowedEmails);
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/admin/allowed-emails", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          role,
          dailyAiLimit,
          notes: notes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to save email.");
      } else {
        setEmail("");
        setNotes("");
        setRole("member");
        setDailyAiLimit(20);
        await refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(id: string) {
    setError(null);
    const res = await fetch(`/api/admin/allowed-emails/${id}`, {
      method: "DELETE",
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Failed to remove email.");
    } else {
      setEntries((prev) => prev.filter((item) => item.id !== id));
    }
  }

  async function handleQuickRoleToggle(entry: AllowedEmailRow) {
    setError(null);
    const nextRole = entry.role === "admin" ? "member" : "admin";
    const res = await fetch("/api/admin/allowed-emails", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: entry.email,
        role: nextRole,
        dailyAiLimit: entry.dailyAiLimit,
        notes: entry.notes,
      }),
    });
    if (res.ok) {
      await refresh();
    } else {
      const data = await res.json();
      setError(data.error ?? "Failed to update role.");
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleAdd}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <h2 className="text-base font-semibold text-slate-900">
          Invite / Update Allowed Email
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Only Google accounts listed here can access MyPYQ. Daily AI limits
          protect the shared Gemini quota.
        </p>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
            {error}
          </div>
        )}

        <div className="mt-4 grid gap-4 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <label className="block text-xs font-medium text-slate-700">
              Google Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="friend@gmail.com"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700">
              Role
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as "member" | "admin")}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="member">Friend (Member)</option>
              <option value="admin">Admin</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700">
              Daily AI Limit
            </label>
            <input
              type="number"
              min={0}
              max={1000}
              value={dailyAiLimit}
              onChange={(e) => setDailyAiLimit(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-4">
            <label className="block text-xs font-medium text-slate-700">
              Name / Note (optional)
            </label>
            <div className="mt-1 flex gap-2">
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Rahul - GATE CS"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={saving}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>{saving ? "Saving..." : "Save"}</span>
              </button>
            </div>
          </div>
        </div>
      </form>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 px-6 py-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Allowed Users ({entries.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-6 py-3">Email</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">Role</th>
                <th className="px-6 py-3">Daily AI Limit</th>
                <th className="px-6 py-3">Note</th>
                <th className="px-6 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {entries.map((entry) => {
                const isSelf = entry.email === currentAdminEmail;
                return (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-3.5 font-medium text-slate-900">
                      <div>{entry.email}</div>
                      {entry.userName && (
                        <div className="text-xs text-slate-500">
                          {entry.userName}
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-3.5">
                      {entry.hasSignedIn ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                          <UserCheck className="h-3.5 w-3.5" />
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                          <Clock className="h-3.5 w-3.5" />
                          Invited
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-3.5">
                      <button
                        type="button"
                        disabled={isSelf}
                        onClick={() => handleQuickRoleToggle(entry)}
                        title={
                          isSelf
                            ? "Cannot change your own role here"
                            : "Click to toggle role"
                        }
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          entry.role === "admin"
                            ? "bg-indigo-50 text-indigo-700"
                            : "bg-slate-100 text-slate-700"
                        } ${isSelf ? "opacity-75 cursor-default" : "hover:ring-1 hover:ring-indigo-300 cursor-pointer"}`}
                      >
                        <Shield className="h-3 w-3" />
                        {entry.role}
                      </button>
                    </td>
                    <td className="px-6 py-3.5 text-slate-700">
                      {entry.dailyAiLimit} / day
                    </td>
                    <td className="px-6 py-3.5 text-slate-500">
                      {entry.notes || "—"}
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => handleRemove(entry.id)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
