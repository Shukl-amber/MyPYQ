import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { allowedEmails, users, type UserRole } from "@/db/schema";
import { ensureSeeded } from "@/db/seed";

function getBootstrapAdminEmails(): Set<string> {
  return new Set(
    (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
    }),
  ],
  session: {
    strategy: "jwt",
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  callbacks: {
    async signIn({ user }) {
      const email = user.email?.trim().toLowerCase();
      if (!email) return false;

      await ensureSeeded();

      const adminEmails = getBootstrapAdminEmails();
      let role: UserRole | null = null;

      if (adminEmails.has(email)) {
        role = "admin";
        await db
          .insert(allowedEmails)
          .values({
            email,
            role: "admin",
            dailyAiLimit: 100,
            notes: "Admin from ADMIN_EMAILS",
          })
          .onConflictDoUpdate({
            target: allowedEmails.email,
            set: { role: "admin" },
          });
      } else {
        const [allowed] = await db
          .select()
          .from(allowedEmails)
          .where(eq(allowedEmails.email, email))
          .limit(1);

        if (!allowed) {
          return "/login?error=AccessDenied";
        }
        role = allowed.role;
      }

      await db
        .insert(users)
        .values({
          email,
          name: user.name ?? email.split("@")[0],
          image: user.image ?? null,
          role,
        })
        .onConflictDoUpdate({
          target: users.email,
          set: {
            name: user.name ?? undefined,
            image: user.image ?? null,
            role,
            updatedAt: new Date(),
          },
        });

      return true;
    },

    async jwt({ token }) {
      if (token.email) {
        const email = token.email.trim().toLowerCase();
        const [dbUser] = await db
          .select({ id: users.id, role: users.role })
          .from(users)
          .where(eq(users.email, email))
          .limit(1);

        if (dbUser) {
          token.userId = dbUser.id;
          token.role = dbUser.role;
        }
      }
      return token;
    },

    async session({ session, token }) {
      if (session.user) {
        session.user.id = (token.userId as string) ?? "";
        session.user.role = (token.role as UserRole) ?? "member";
      }
      return session;
    },
  },
});
