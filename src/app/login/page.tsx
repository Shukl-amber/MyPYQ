import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AlertCircle, Shield } from "lucide-react";
import { signIn } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";

async function LoginContent({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; callbackUrl?: string }>;
}) {
  const user = await getCurrentUser();
  if (user) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const error = params.error;
  const callbackUrl = params.callbackUrl || "/dashboard";

  const errorMessage =
    error === "AccessDenied"
      ? "Your Google account is not on the invite list. Ask the admin to add your email in Access Management."
      : error
        ? `Sign-in failed (${error}). Please check OAuth configuration and try again.`
        : null;

  return (
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-base font-bold text-white">
          M
        </span>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Sign in to MyPYQ</h1>
          <p className="text-xs text-slate-500">
            Invite-only mock exam platform
          </p>
        </div>
      </div>

      {errorMessage && (
        <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form
        className="mt-6"
        action={async () => {
          "use server";
          await signIn("google", { redirectTo: callbackUrl });
        }}
      >
        <button
          type="submit"
          className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-slate-800 cursor-pointer"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
            />
          </svg>
          <span>Sign in with Google</span>
        </button>
      </form>

      <div className="mt-6 flex items-center gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
        <Shield className="h-4 w-4 shrink-0 text-slate-400" />
        <span>
          Only emails added by the admin can enter. All AI requests are rate
          limited per user.
        </span>
      </div>
    </div>
  );
}

export default function LoginPage(props: {
  searchParams: Promise<{ error?: string; callbackUrl?: string }>;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <Suspense
        fallback={
          <div className="h-64 w-full max-w-md animate-pulse rounded-2xl bg-white border border-slate-200" />
        }
      >
        <LoginContent searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}
