import { Suspense } from "react";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { exams, papers, questions } from "@/db/schema";
import { requireAdmin } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { PaperEditor, type EditableQuestion } from "@/components/paper-editor";

async function EditPaperContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id } = await params;

  const [paper] = await db
    .select()
    .from(papers)
    .where(eq(papers.id, id))
    .limit(1);

  if (!paper) notFound();

  const examList = await db
    .select({
      id: exams.id,
      name: exams.name,
      marksPerCorrect: exams.marksPerCorrect,
      negativeMarking: exams.negativeMarking,
      sections: exams.sections,
    })
    .from(exams)
    .orderBy(asc(exams.name));

  const paperQuestions = await db
    .select()
    .from(questions)
    .where(eq(questions.paperId, paper.id))
    .orderBy(asc(questions.questionNumber));

  const editable: EditableQuestion[] = paperQuestions.map((q) => ({
    id: q.id,
    questionNumber: q.questionNumber,
    section: q.section,
    topic: q.topic,
    subtopic: q.subtopic,
    passageText: q.passageText,
    orderInGroup: q.orderInGroup,
    text: q.text,
    imageUrl: q.imageUrl,
    hasDiagram: q.hasDiagram,
    options: q.options,
    correctAnswer:
      q.correctAnswer.type === "MCQ"
        ? q.correctAnswer
        : { type: "MCQ", value: "A" },
    marks: q.marks,
    negativeMarks: q.negativeMarks,
    expectedSeconds: q.expectedSeconds,
    type: q.type,
    uncertain: q.uncertain,
    uncertaintyReason: q.uncertaintyReason,
  }));

  return (
    <PaperEditor
      mode="edit"
      paperId={paper.id}
      exams={examList}
      initialExamId={paper.examId}
      initialTitle={paper.title}
      initialYear={paper.year}
      initialSource={paper.source}
      initialStatus={paper.status}
      initialQuestions={editable}
    />
  );
}

export default function EditPaperPage(props: {
  params: Promise<{ id: string }>;
}) {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white" />
        }
      >
        <EditPaperContent params={props.params} />
      </Suspense>
    </AppShell>
  );
}
