import { NextResponse } from "next/server";
import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { exams, papers } from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import { getApiAdmin, getApiUser } from "@/lib/session";
import { ExamProfileInputSchema, slugify } from "@/lib/validators";

export async function GET() {
  const authResult = await getApiUser();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  await ensureSeeded();

  const rows = await db
    .select({
      id: exams.id,
      slug: exams.slug,
      name: exams.name,
      description: exams.description,
      totalDurationMinutes: exams.totalDurationMinutes,
      sections: exams.sections,
      marksPerCorrect: exams.marksPerCorrect,
      negativeMarking: exams.negativeMarking,
      allowedQuestionTypes: exams.allowedQuestionTypes,
      createdAt: exams.createdAt,
      updatedAt: exams.updatedAt,
      paperCount: sql<number>`cast(count(${papers.id}) as int)`,
    })
    .from(exams)
    .leftJoin(papers, eq(papers.examId, exams.id))
    .groupBy(exams.id)
    .orderBy(asc(exams.name));

  return NextResponse.json({ exams: rows });
}

export async function POST(request: Request) {
  const authResult = await getApiAdmin();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = ExamProfileInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid exam profile" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  let slug = slugify(data.name) || `exam-${Date.now()}`;

  const [existingSlug] = await db
    .select({ id: exams.id })
    .from(exams)
    .where(eq(exams.slug, slug))
    .limit(1);

  if (existingSlug) {
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  }

  const [created] = await db
    .insert(exams)
    .values({
      slug,
      name: data.name,
      description: data.description ?? null,
      totalDurationMinutes: data.totalDurationMinutes,
      marksPerCorrect: data.marksPerCorrect,
      negativeMarking: data.negativeMarking,
      allowedQuestionTypes: data.allowedQuestionTypes,
      sections: data.sections,
    })
    .returning();

  return NextResponse.json({ exam: created }, { status: 201 });
}
