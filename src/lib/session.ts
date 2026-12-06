import "server-only";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { allowedEmails, users, type UserRole } from "@/db/schema";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  image: string | null;
  role: UserRole;
  dailyAiLimit: number;
}

function isBootstrapAdmin(email: string): boolean {
  const admins = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return admins.includes(email);
}

/**
 * Resolves the signed-in user AND verifies they are still on the allowlist.
 * Removing an email from allowed_emails revokes access immediately.
 */
export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
  await io();
  const session = await auth();
  const rawEmail = session?.user?.email;
  if (!rawEmail) return null;

  const email = rawEmail.trim().toLowerCase();

  const [dbUser] = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (!dbUser) return null;

  const [allowed] = await db
    .select()
    .from(allowedEmails)
    .where(eq(allowedEmails.email, email))
    .limit(1);

  const bootstrapAdmin = isBootstrapAdmin(email);
  if (!allowed && !bootstrapAdmin) {
    return null;
  }

  const effectiveRole: UserRole = bootstrapAdmin
    ? "admin"
    : (allowed?.role ?? dbUser.role);

  const defaultLimit = Number(process.env.DEFAULT_DAILY_AI_LIMIT ?? "20") || 20;

  return {
    id: dbUser.id,
    email: dbUser.email,
    name: dbUser.name ?? dbUser.email.split("@")[0],
    image: dbUser.image,
    role: effectiveRole,
    dailyAiLimit: allowed?.dailyAiLimit ?? defaultLimit,
  };
}

export async function requireUser(): Promise<AuthenticatedUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}

export async function requireAdmin(): Promise<AuthenticatedUser> {
  const user = await requireUser();
  if (user.role !== "admin") {
    redirect("/dashboard");
  }
  return user;
}

export async function getApiUser(): Promise<
  | { ok: true; user: AuthenticatedUser }
  | { ok: false; status: 401 | 403; error: string }
> {
  const session = await auth();
  if (!session?.user?.email) {
    return { ok: false, status: 401, error: "Authentication required." };
  }
  const user = await getCurrentUser();
  if (!user) {
    return {
      ok: false,
      status: 403,
      error: "Your email is not on the allowed list.",
    };
  }
  return { ok: true, user };
}

export async function getApiAdmin(): Promise<
  | { ok: true; user: AuthenticatedUser }
  | { ok: false; status: 401 | 403; error: string }
> {
  const result = await getApiUser();
  if (!result.ok) return result;
  if (result.user.role !== "admin") {
    return { ok: false, status: 403, error: "Admin access required." };
  }
  return result;
}
