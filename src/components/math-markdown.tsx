"use client";

import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import remarkGfm from "remark-gfm";
import rehypeKatex from "rehype-katex";

function normalizeLatexDelimiters(input: string): string {
  // Convert \[...\] to $$...$$ and \(...\) to $...$
  return input
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) => `$$${inner}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner: string) => `$${inner}$`);
}

export function MathMarkdown({
  content,
  className = "",
}: {
  content: string;
  className?: string;
}) {
  const normalized = normalizeLatexDelimiters(content || "");

  return (
    <div
      className={`prose prose-slate max-w-none prose-p:my-1.5 prose-pre:bg-slate-900 prose-pre:text-slate-100 prose-code:text-indigo-700 prose-table:text-sm [&_blockquote]:not-italic [&_blockquote]:rounded-xl [&_blockquote]:border-l-4 [&_blockquote]:border-indigo-400 [&_blockquote]:bg-indigo-50/50 [&_blockquote]:px-4 [&_blockquote]:py-2.5 [&_blockquote]:text-slate-800 ${className}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
}
