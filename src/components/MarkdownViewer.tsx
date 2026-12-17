/**
 * Safe Markdown Live Preview Viewer for Monarch IDE.
 *
 * Delegates all block and inline parsing to the encapsulated MarkdownParser AST
 * (`src/core/MarkdownParser.ts`) and renders strictly via React elements — eliminating
 * raw HTML injection while supporting headings, tables, grouped lists, task checklists,
 * blockquotes, inline formatting, protocol-validated links, and copyable code blocks
 * (including unclosed blocks during live split-screen editing).
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Clipboard API (MDN): https://developer.mozilla.org/en-US/docs/Web/API/Clipboard
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { Eye, CheckCircle2, Copy, Check } from 'lucide-react';
import {
  MarkdownBlock,
  MarkdownInlineNode,
  markdownParser,
} from '../core/MarkdownParser';

interface MarkdownViewerProps {
  content: string;
  filename: string;
}

/** Recursively renders safe inline Markdown AST nodes as pure React elements */
function renderInlineNodes(nodes: MarkdownInlineNode[], keyPrefix: string): React.ReactNode {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return <React.Fragment key={key}>{node.text}</React.Fragment>;
      case 'strong':
        return (
          <strong key={key} className="text-slate-950 dark:text-white font-semibold">
            {renderInlineNodes(node.children, key)}
          </strong>
        );
      case 'em':
        return (
          <em key={key} className="text-slate-700 dark:text-zinc-300 italic">
            {renderInlineNodes(node.children, key)}
          </em>
        );
      case 'strike':
        return (
          <del key={key} className="text-slate-500 dark:text-zinc-500 line-through">
            {renderInlineNodes(node.children, key)}
          </del>
        );
      case 'code':
        return (
          <code
            key={key}
            className="bg-slate-100 dark:bg-zinc-800 text-emerald-700 dark:text-emerald-400 px-1.5 py-0.5 rounded text-[11px] font-mono border border-slate-200 dark:border-zinc-700/50"
          >
            {node.text}
          </code>
        );
      case 'link':
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
          >
            {node.label}
          </a>
        );
    }
  });
}

export const MarkdownViewer: React.FC<MarkdownViewerProps> = ({ content, filename }) => {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  // Clean up any active "Copied" indicator timer on unmount
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyCode = useCallback(async (code: string, index: number) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedIndex(index);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedIndex(null);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      // Clipboard access denied in sandboxed context; leave indicator unchanged
    }
  }, []);

  const blocks = useMemo<MarkdownBlock[]>(() => markdownParser.parse(content), [content]);

  let codeBlockCounter = 0;

  return (
    <div className="h-full w-full overflow-y-auto bg-white dark:bg-[#18181b] p-6 lg:p-8 select-text">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400">
          <div className="flex items-center gap-2 min-w-0">
            <Eye className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="font-semibold text-slate-800 dark:text-zinc-200">
              Markdown Live Preview
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 font-mono text-[10px] text-slate-600 dark:text-zinc-400 truncate">
              {filename}
            </span>
          </div>
          <span className="text-[11px] text-emerald-700 dark:text-emerald-400/90 font-mono shrink-0">
            ide.freshfood.rocks
          </span>
        </div>

        <div className="prose dark:prose-invert max-w-none">
          {blocks.map((block, idx) => {
            const key = `md-block-${idx}`;

            switch (block.type) {
              case 'heading': {
                const contentNodes = renderInlineNodes(block.inlines, key);
                if (block.level === 1) {
                  return (
                    <h1
                      key={key}
                      className="text-2xl font-bold text-slate-900 dark:text-white mt-6 mb-3 pb-2 border-b border-slate-200 dark:border-zinc-800"
                    >
                      {contentNodes}
                    </h1>
                  );
                }
                if (block.level === 2) {
                  return (
                    <h2
                      key={key}
                      className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-5 mb-2.5 pb-1 border-b border-slate-200 dark:border-zinc-800/60"
                    >
                      {contentNodes}
                    </h2>
                  );
                }
                if (block.level === 3) {
                  return (
                    <h3
                      key={key}
                      className="text-base font-semibold text-slate-800 dark:text-zinc-100 mt-4 mb-2"
                    >
                      {contentNodes}
                    </h3>
                  );
                }
                return (
                  <h4
                    key={key}
                    className="text-sm font-semibold text-slate-700 dark:text-zinc-300 mt-3 mb-1"
                  >
                    {contentNodes}
                  </h4>
                );
              }

              case 'hr':
                return <hr key={key} className="my-6 border-slate-200 dark:border-zinc-800" />;

              case 'blockquote':
                return (
                  <blockquote
                    key={key}
                    className="border-l-4 border-emerald-500 pl-3 py-1 my-2 text-slate-600 dark:text-zinc-400 italic bg-emerald-50 dark:bg-emerald-950/10 rounded-r space-y-1 text-xs"
                  >
                    {block.lines.map((lineNodes, lIdx) => (
                      <div key={`${key}-q-${lIdx}`}>
                        {renderInlineNodes(lineNodes, `${key}-q-${lIdx}`)}
                      </div>
                    ))}
                  </blockquote>
                );

              case 'code': {
                const blockIdx = codeBlockCounter++;
                return (
                  <div
                    key={key}
                    className="my-4 rounded-lg overflow-hidden border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-[#121214]"
                  >
                    <div className="flex items-center justify-between px-3 py-1.5 bg-slate-200/70 dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800/80 text-xs text-slate-600 dark:text-zinc-400">
                      <span className="font-mono text-[11px] tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
                        <span>{block.language || 'code'}</span>
                        {!block.isClosed && (
                          <span className="text-[10px] text-slate-500 dark:text-zinc-500 italic">
                            (unclosed)
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyCode(block.code, blockIdx)}
                        className="flex items-center gap-1 text-[11px] hover:text-slate-950 dark:hover:text-white px-2 py-0.5 rounded hover:bg-slate-200 dark:hover:bg-zinc-800 transition"
                      >
                        {copiedIndex === blockIdx ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            <span className="text-emerald-700 dark:text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="p-4 text-xs font-mono text-slate-800 dark:text-zinc-200 overflow-x-auto leading-relaxed">
                      <code>{block.code}</code>
                    </pre>
                  </div>
                );
              }

              case 'table':
                return (
                  <div
                    key={key}
                    className="my-4 overflow-x-auto border border-slate-200 dark:border-zinc-700/60 rounded-lg"
                  >
                    <table className="min-w-full divide-y divide-slate-200 dark:divide-zinc-700/60 text-left text-xs">
                      <thead className="bg-slate-100 dark:bg-zinc-800/80 text-slate-800 dark:text-zinc-200">
                        <tr>
                          {block.headers.map((colNodes, hIdx) => (
                            <th
                              key={`${key}-h-${hIdx}`}
                              className="px-3 py-2 font-semibold border-r border-slate-200 dark:border-zinc-700/40 last:border-r-0"
                            >
                              {renderInlineNodes(colNodes, `${key}-h-${hIdx}`)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-zinc-800 bg-white dark:bg-zinc-900/60">
                        {block.rows.map((row, rIdx) => (
                          <tr
                            key={`${key}-r-${rIdx}`}
                            className="hover:bg-slate-50 dark:hover:bg-zinc-800/40 transition-colors"
                          >
                            {row.map((cellNodes, cIdx) => (
                              <td
                                key={`${key}-r-${rIdx}-c-${cIdx}`}
                                className="px-3 py-2 text-slate-700 dark:text-zinc-300 font-mono border-r border-slate-200 dark:border-zinc-800/60 last:border-r-0"
                              >
                                {renderInlineNodes(cellNodes, `${key}-r-${rIdx}-c-${cIdx}`)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );

              case 'task-list':
                return (
                  <div key={key} className="my-2 space-y-1">
                    {block.items.map((item, tIdx) => (
                      <div
                        key={`${key}-t-${tIdx}`}
                        className="flex items-center gap-2 text-xs text-slate-700 dark:text-zinc-300"
                      >
                        {item.checked ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span className="line-through text-slate-400 dark:text-zinc-500">
                              {renderInlineNodes(item.inlines, `${key}-t-${tIdx}`)}
                            </span>
                          </>
                        ) : (
                          <>
                            <input
                              type="checkbox"
                              disabled
                              checked={false}
                              readOnly
                              className="rounded border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-emerald-500 shrink-0"
                            />
                            <span>{renderInlineNodes(item.inlines, `${key}-t-${tIdx}`)}</span>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                );

              case 'ul':
                return (
                  <ul key={key} className="my-2 ml-5 list-disc space-y-1">
                    {block.items.map((itemNodes, uIdx) => (
                      <li
                        key={`${key}-u-${uIdx}`}
                        className="text-xs text-slate-700 dark:text-zinc-300 leading-relaxed"
                      >
                        {renderInlineNodes(itemNodes, `${key}-u-${uIdx}`)}
                      </li>
                    ))}
                  </ul>
                );

              case 'ol':
                return (
                  <ol key={key} className="my-2 ml-5 list-decimal space-y-1">
                    {block.items.map((itemNodes, oIdx) => (
                      <li
                        key={`${key}-o-${oIdx}`}
                        className="text-xs text-slate-700 dark:text-zinc-300 leading-relaxed"
                      >
                        {renderInlineNodes(itemNodes, `${key}-o-${oIdx}`)}
                      </li>
                    ))}
                  </ol>
                );

              case 'spacer':
                return <div key={key} className="h-2" />;

              case 'paragraph':
                return (
                  <p
                    key={key}
                    className="text-xs text-slate-700 dark:text-zinc-300 leading-relaxed my-1"
                  >
                    {renderInlineNodes(block.inlines, key)}
                  </p>
                );
            }
          })}
        </div>
      </div>
    </div>
  );
};
