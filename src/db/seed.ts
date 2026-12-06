import { count } from "drizzle-orm";
import { db } from "./index";
import { allowedEmails, exams } from "./schema";
import { DEFAULT_EXAM_PROFILES } from "./seed-data";

export async function ensureSeeded(): Promise<void> {
  const [{ value: examCount }] = await db
    .select({ value: count() })
    .from(exams);

  if (examCount === 0) {
    for (const profile of DEFAULT_EXAM_PROFILES) {
      await db
        .insert(exams)
        .values({
          slug: profile.slug,
          name: profile.name,
          description: profile.description,
          totalDurationMinutes: profile.totalDurationMinutes,
          marksPerCorrect: profile.marksPerCorrect,
          negativeMarking: profile.negativeMarking,
          allowedQuestionTypes: profile.allowedQuestionTypes,
          sections: profile.sections,
        })
        .onConflictDoNothing({ target: exams.slug });
    }
  }

  const adminEmails = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  for (const email of adminEmails) {
    await db
      .insert(allowedEmails)
      .values({
        email,
        role: "admin",
        dailyAiLimit: 100,
        notes: "Bootstrapped from ADMIN_EMAILS",
      })
      .onConflictDoNothing({ target: allowedEmails.email });
  }
}

// Allow running directly via `npx tsx src/db/seed.ts`
if (
  typeof process !== "undefined" &&
  process.argv[1]?.endsWith("seed.ts")
) {
  ensureSeeded()
    .then(() => {
      console.log("Seeded default exam profiles and admin emails.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("Failed to seed database:", err);
      process.exit(1);
    });
}
