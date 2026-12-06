"use client";

import katex from "katex";
import type { QuestionOption, StoredAnswer, StoredUserResponse } from "@/db/schema";
import { formatDuration, formatStoredAnswer } from "@/lib/scoring";

export interface ExportableQuestionItem {
  id: string;
  questionNumber: number;
  section: string;
  topic: string;
  subtopic?: string | null;
  passageText?: string | null;
  text: string;
  imageUrl: string | null;
  options: QuestionOption[];
  correctAnswer: StoredAnswer;
  selectedOption: StoredUserResponse | null;
  isCorrect: boolean | null;
  marksAwarded: number;
  secondsSpent: number;
  expectedSeconds?: number;
  shortExplanation?: string | null;
  detailedExplanation?: string | null;
}

export interface AttemptExportMeta {
  attemptId: string;
  examName: string;
  paperTitle: string;
  status: string;
  score: number;
  maxScore: number;
  accuracyPct: number;
  totalTimeSeconds: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function normalizeDelimiters(input: string): string {
  return input
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) => `$$${inner}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner: string) => `$${inner}$`);
}

function renderInlineFormatting(escapedLine: string): string {
  return escapedLine
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

/**
 * Renders Markdown + LaTeX into self-contained HTML using KaTeX.
 */
export function renderMarkdownMathToHtml(markdown: string): string {
  const normalized = normalizeDelimiters(markdown || "");
  const mathTokens: string[] = [];

  const withPlaceholders = normalized
    .replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => {
      const idx = mathTokens.length;
      try {
        mathTokens.push(
          `<div class="math-block">${katex.renderToString(expr.trim(), {
            displayMode: true,
            throwOnError: false,
          })}</div>`
        );
      } catch {
        mathTokens.push(`<code>${escapeHtml(expr)}</code>`);
      }
      return `@@MATH_${idx}@@`;
    })
    .replace(/\$([^$\n]+?)\$/g, (_m, expr: string) => {
      const idx = mathTokens.length;
      try {
        mathTokens.push(
          katex.renderToString(expr.trim(), {
            displayMode: false,
            throwOnError: false,
          })
        );
      } catch {
        mathTokens.push(`<code>${escapeHtml(expr)}</code>`);
      }
      return `@@MATH_${idx}@@`;
    });

  const lines = withPlaceholders.split(/\r?\n/);
  const htmlParts: string[] = [];
  let inBlockquote = false;

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (line.startsWith("> ")) {
      if (!inBlockquote) {
        htmlParts.push("<blockquote>");
        inBlockquote = true;
      }
      const inner = renderInlineFormatting(escapeHtml(line.slice(2)));
      htmlParts.push(`<p>${inner}</p>`);
      continue;
    }

    if (inBlockquote) {
      htmlParts.push("</blockquote>");
      inBlockquote = false;
    }

    if (line.trim() === "---") {
      htmlParts.push("<hr />");
    } else if (line.trim() === "") {
      continue;
    } else if (/^###\s+/.test(line)) {
      htmlParts.push(
        `<h4>${renderInlineFormatting(escapeHtml(line.replace(/^###\s+/, "")))}</h4>`
      );
    } else if (/^##\s+/.test(line)) {
      htmlParts.push(
        `<h3>${renderInlineFormatting(escapeHtml(line.replace(/^##\s+/, "")))}</h3>`
      );
    } else {
      htmlParts.push(`<p>${renderInlineFormatting(escapeHtml(line))}</p>`);
    }
  }

  if (inBlockquote) htmlParts.push("</blockquote>");

  return htmlParts
    .join("\n")
    .replace(/@@MATH_(\d+)@@/g, (_m, idxStr: string) => {
      return mathTokens[Number(idxStr)] ?? "";
    });
}

export function buildMissedJsonExport(
  meta: AttemptExportMeta,
  items: ExportableQuestionItem[]
): string {
  const missed = items.filter((i) => i.isCorrect !== true);
  const payload = {
    exportedAt: new Date().toISOString(),
    filter: "wrong_and_unanswered",
    attempt: meta,
    missedCount: missed.length,
    questions: missed.map((q) => ({
      questionNumber: q.questionNumber,
      section: q.section,
      topic: q.topic,
      subtopic: q.subtopic ?? null,
      status: q.isCorrect === false ? "wrong" : "unanswered",
      passageText: q.passageText ?? null,
      questionText: q.text,
      imageUrl: q.imageUrl,
      options: q.options,
      selectedAnswer: q.selectedOption
        ? formatStoredAnswer(q.selectedOption)
        : null,
      correctAnswer: formatStoredAnswer(q.correctAnswer),
      marksAwarded: q.marksAwarded,
      secondsSpent: q.secondsSpent,
      expectedSeconds: q.expectedSeconds ?? null,
      shortExplanation: q.shortExplanation ?? null,
      detailedExplanation: q.detailedExplanation ?? null,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function buildMissedHtmlExport(
  meta: AttemptExportMeta,
  items: ExportableQuestionItem[]
): string {
  const missed = items.filter((i) => i.isCorrect !== true);

  const cardsHtml = missed
    .map((q) => {
      const isWrong = q.isCorrect === false;
      const statusLabel = isWrong ? "Wrong Answer" : "Unanswered / Skipped";
      const statusClass = isWrong ? "badge-wrong" : "badge-skip";
      const userAns = formatStoredAnswer(q.selectedOption);
      const correctAns = formatStoredAnswer(q.correctAnswer);

      const optionsHtml = q.options
        .map((opt) => {
          const isCorrectOpt =
            q.correctAnswer.type === "MCQ" &&
            q.correctAnswer.value.toUpperCase() === opt.key.toUpperCase();
          const isUserOpt =
            q.selectedOption?.type === "MCQ" &&
            q.selectedOption.value.toUpperCase() === opt.key.toUpperCase();
          const cls = isCorrectOpt
            ? "opt opt-correct"
            : isUserOpt
              ? "opt opt-wrong"
              : "opt";
          return `<div class="${cls}"><strong>${escapeHtml(opt.key)}.</strong> <div>${renderMarkdownMathToHtml(opt.text)}</div></div>`;
        })
        .join("");

      const imgHtml = q.imageUrl
        ? `<div class="diagram"><img src="${q.imageUrl}" alt="Diagram for Q${q.questionNumber}" /></div>`
        : "";

      const explanationHtml = q.detailedExplanation
        ? `<div class="solution">
            <div class="solution-title">Formulas &amp; Step-by-Step Solution</div>
            ${renderMarkdownMathToHtml(q.detailedExplanation)}
          </div>`
        : q.shortExplanation
          ? `<div class="solution"><div class="solution-title">Takeaway</div>${renderMarkdownMathToHtml(q.shortExplanation)}</div>`
          : "";

      const passageHtml = q.passageText
        ? `<blockquote class="passage"><strong>Passage / Directions:</strong><br/>${renderMarkdownMathToHtml(q.passageText)}</blockquote>`
        : "";

      return `<article class="card">
        <div class="card-head">
          <div>
            <span class="qnum">Q${q.questionNumber}</span>
            <span class="meta">${escapeHtml(q.section)} · ${escapeHtml(q.topic)}</span>
          </div>
          <div class="head-right">
            <span class="badge ${statusClass}">${statusLabel}</span>
            <span class="time">Time: ${formatDuration(q.secondsSpent)}${q.expectedSeconds ? ` / ${formatDuration(q.expectedSeconds)}` : ""}</span>
          </div>
        </div>
        ${passageHtml}
        <div class="stem">${renderMarkdownMathToHtml(q.text)}</div>
        ${imgHtml}
        <div class="options">${optionsHtml}</div>
        <div class="ans-bar">
          <span>Your answer: <strong>${escapeHtml(userAns)}</strong></span>
          <span>Correct answer: <strong class="ok">${escapeHtml(correctAns)}</strong></span>
          <span>Marks: <strong>${q.marksAwarded > 0 ? `+${q.marksAwarded}` : q.marksAwarded}</strong></span>
        </div>
        ${explanationHtml}
      </article>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(meta.paperTitle)} — Wrong & Unanswered Analysis</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css" />
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 24px; line-height: 1.55; }
    .container { max-width: 920px; margin: 0 auto; }
    .header { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 20px 24px; margin-bottom: 20px; }
    .header h1 { margin: 4px 0 8px; font-size: 22px; }
    .pill { display: inline-block; background: #eef2ff; color: #4338ca; font-size: 12px; font-weight: 700; padding: 2px 10px; border-radius: 999px; }
    .stats { display: flex; flex-wrap: wrap; gap: 16px; font-size: 13px; color: #475569; margin-top: 8px; }
    .card { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 20px; margin-bottom: 16px; break-inside: avoid; }
    .card-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; border-bottom: 1px solid #f1f5f9; padding-bottom: 10px; margin-bottom: 12px; }
    .qnum { background: #0f172a; color: #fff; font-weight: 700; font-size: 12px; padding: 3px 8px; border-radius: 6px; margin-right: 8px; }
    .meta { font-size: 13px; font-weight: 600; color: #334155; }
    .head-right { display: flex; align-items: center; gap: 10px; font-size: 12px; }
    .badge { padding: 2px 10px; border-radius: 999px; font-weight: 600; }
    .badge-wrong { background: #ffe4e6; color: #be123c; }
    .badge-skip { background: #f1f5f9; color: #475569; }
    .time { color: #64748b; }
    blockquote { margin: 8px 0; border-left: 4px solid #818cf8; background: #eef2ff; padding: 10px 14px; border-radius: 8px; }
    .diagram img { max-width: 100%; max-height: 360px; border: 1px solid #e2e8f0; border-radius: 10px; padding: 6px; background: #fff; margin: 10px 0; }
    .options { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 8px; margin: 12px 0; }
    .opt { display: flex; gap: 8px; border: 1px solid #e2e8f0; border-radius: 10px; padding: 8px 12px; font-size: 13px; background: #fff; }
    .opt p { margin: 0; }
    .opt-correct { border-color: #34d399; background: #ecfdf5; }
    .opt-wrong { border-color: #fda4af; background: #fff1f2; }
    .ans-bar { display: flex; flex-wrap: wrap; gap: 16px; font-size: 13px; background: #f8fafc; padding: 8px 12px; border-radius: 8px; margin-top: 8px; }
    .ans-bar .ok { color: #047857; }
    .solution { margin-top: 14px; border: 1px solid #c7d2fe; background: #f8faff; border-radius: 12px; padding: 14px; font-size: 13.5px; }
    .solution-title { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #4338ca; margin-bottom: 6px; }
    .math-block { overflow-x: auto; margin: 6px 0; }
    @media print { body { background: #fff; padding: 0; } .card { border-color: #cbd5e1; } }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <span class="pill">${escapeHtml(meta.examName)} · Wrong &amp; Unanswered Review</span>
      <h1>${escapeHtml(meta.paperTitle)}</h1>
      <div class="stats">
        <span><strong>Score:</strong> ${meta.score} / ${meta.maxScore}</span>
        <span><strong>Accuracy:</strong> ${meta.accuracyPct}%</span>
        <span><strong>Correct:</strong> ${meta.correctCount}</span>
        <span><strong>Wrong:</strong> ${meta.wrongCount}</span>
        <span><strong>Unanswered:</strong> ${meta.skippedCount}</span>
        <span><strong>Time:</strong> ${formatDuration(meta.totalTimeSeconds)}</span>
        <span><strong>Missed Included:</strong> ${missed.length}</span>
      </div>
    </div>
    ${cardsHtml || "<p>No wrong or unanswered questions in this attempt!</p>"}
  </div>
</body>
</html>`;
}

export function triggerFileDownload(
  filename: string,
  content: string,
  mimeType: string
) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
