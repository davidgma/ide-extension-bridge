/**
 * Full-Text Search Workspace Modal for Monarch IDE.
 *
 * Delegates file filtering, CRLF-normalized line scanning, Case Sensitive / Whole Word
 * matching, result capping (500 matches), and safe snippet highlighting to `workspaceSearchEngine`.
 * Supports full keyboard navigation (ArrowUp / ArrowDown / Enter / Esc) across search results.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 * - WAI-ARIA Dialog Pattern: https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Search, X } from 'lucide-react';
import { CloudFile } from '../types/ide';
import { workspaceSearchEngine } from '../core/WorkspaceSearchEngine';
import { FileTypeIcon } from './FileTypeIcon';

interface SearchWorkspaceModalProps {
  isOpen: boolean;
  files: CloudFile[];
  onClose: () => void;
  onSelectFile: (fileId: string) => void;
}

export const SearchWorkspaceModal: React.FC<SearchWorkspaceModalProps> = ({
  isOpen,
  files,
  onClose,
  onSelectFile,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [isCaseSensitive, setIsCaseSensitive] = useState(false);
  const [isWholeWord, setIsWholeWord] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!isOpen) return;
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 50);

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEscape, true);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleEscape, true);
    };
  }, [isOpen, onClose]);

  const report = useMemo(
    () =>
      workspaceSearchEngine.search(files, searchTerm, {
        caseSensitive: isCaseSensitive,
        wholeWord: isWholeWord,
      }),
    [files, searchTerm, isCaseSensitive, isWholeWord]
  );

  // Reset selection when search results change
  useEffect(() => {
    setSelectedIndex(0);
  }, [searchTerm, isCaseSensitive, isWholeWord]);

  // Keep active result scrolled into view during keyboard navigation
  useEffect(() => {
    if (!isOpen || report.matches.length === 0) return;
    itemRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, selectedIndex, report.matches.length]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (report.matches.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev + 1 < report.matches.length ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev - 1 >= 0 ? prev - 1 : report.matches.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = report.matches[selectedIndex];
      if (chosen) {
        onSelectFile(chosen.file.id);
        onClose();
      }
    }
  };

  if (!isOpen) return null;

  itemRefs.current.length = report.matches.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 bg-black/45 dark:bg-black/70 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search Workspace"
        className="w-full max-w-2xl bg-white dark:bg-[#1c1c1f] border border-slate-300 dark:border-zinc-700/80 rounded-xl shadow-2xl overflow-hidden select-auto flex flex-col max-h-[80vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Search header */}
        <div className="p-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 flex items-center gap-2">
          <Search className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            aria-label="Search loaded files in workspace"
            placeholder="Search loaded files in workspace..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            onKeyDown={handleInputKeyDown}
            className="w-full bg-transparent text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-zinc-500 outline-none font-mono"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                inputRef.current?.focus();
              }}
              className="p-1 hover:bg-slate-200 dark:hover:bg-zinc-800 rounded text-slate-400 dark:text-zinc-500 hover:text-slate-900 dark:hover:text-white shrink-0"
              title="Clear search query"
              aria-label="Clear search query"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsCaseSensitive(prev => !prev)}
            aria-pressed={isCaseSensitive}
            className={`px-2 py-0.5 rounded text-[11px] font-mono border transition shrink-0 ${
              isCaseSensitive
                ? 'bg-emerald-600 text-white border-emerald-500 font-bold'
                : 'bg-white dark:bg-zinc-800 text-slate-600 dark:text-zinc-400 border-slate-300 dark:border-zinc-700 hover:border-emerald-400'
            }`}
            title="Match Case"
          >
            Aa
          </button>
          <button
            type="button"
            onClick={() => setIsWholeWord(prev => !prev)}
            aria-pressed={isWholeWord}
            className={`px-2 py-0.5 rounded text-[11px] font-mono border transition shrink-0 ${
              isWholeWord
                ? 'bg-blue-600 text-white border-blue-500 font-bold'
                : 'bg-white dark:bg-zinc-800 text-slate-600 dark:text-zinc-400 border-slate-300 dark:border-zinc-700 hover:border-blue-400'
            }`}
            title="Match Whole Word"
          >
            ab
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-slate-200 dark:hover:bg-zinc-800 rounded text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white shrink-0"
            title="Close (Esc)"
            aria-label="Close Search Workspace"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto p-2">
          {searchTerm.trim().length < 2 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-zinc-500">
              Type at least 2 characters to search across loaded workspace files...
            </div>
          ) : report.matches.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-zinc-500">
              No occurrences found for &ldquo;{searchTerm}&rdquo;
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400 px-3 py-1 font-mono gap-2">
                <span>
                  Found {report.matches.length} result{report.matches.length === 1 ? '' : 's'}
                  {report.truncated ? ' (capped at 500 — refine query to see more)' : ''}:
                </span>
                <span className="shrink-0">
                  {report.searchedFileCount} file{report.searchedFileCount === 1 ? '' : 's'} scanned
                </span>
              </div>
              <div role="listbox" aria-label="Search results" className="space-y-1">
                {report.matches.map((res, i) => {
                  const isSelected = i === selectedIndex;
                  return (
                    <button
                      key={`${res.file.id}-${res.lineNumber}-${i}`}
                      ref={el => {
                        itemRefs.current[i] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onSelectFile(res.file.id);
                        onClose();
                      }}
                      onMouseEnter={() => setSelectedIndex(i)}
                      className={`w-full text-left p-2.5 rounded-lg cursor-pointer text-xs border transition group ${
                        isSelected
                          ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-800/80'
                          : 'border-transparent hover:bg-slate-100 dark:hover:bg-zinc-800/80 hover:border-slate-200 dark:hover:border-zinc-700/60'
                      }`}
                    >
                      <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 mb-1 gap-2">
                        <span className="font-semibold text-slate-800 dark:text-zinc-200 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 flex items-center gap-1.5 min-w-0 truncate">
                          <FileTypeIcon
                            filename={res.file.name}
                            mimeType={res.file.mimeType}
                            sizeClass="w-3.5 h-3.5"
                          />
                          <span className="truncate">{res.file.path}</span>
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 dark:text-zinc-500 shrink-0">
                          Line {res.lineNumber}
                        </span>
                      </div>
                      <pre className="font-mono text-[11px] text-slate-700 dark:text-zinc-300 bg-slate-50 dark:bg-zinc-950 p-2 rounded border border-slate-200 dark:border-zinc-800 truncate">
                        <code>
                          {res.segments.map((segment, segIdx) =>
                            segment.highlighted ? (
                              <mark
                                key={segIdx}
                                className="bg-blue-200 dark:bg-blue-700/70 text-slate-950 dark:text-white rounded px-0.5 font-semibold"
                              >
                                {segment.text}
                              </mark>
                            ) : (
                              <React.Fragment key={segIdx}>{segment.text}</React.Fragment>
                            )
                          )}
                        </code>
                      </pre>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/60 text-[11px] text-slate-500 dark:text-zinc-500 flex items-center justify-between gap-2">
          <span>
            {report.unloadedCount > 0
              ? `${report.unloadedCount} unloaded file(s) excluded until opened`
              : 'Searching all loaded workspace files'}
          </span>
          <span>
            <kbd className="bg-slate-200 dark:bg-zinc-800 px-1 rounded text-slate-700 dark:text-zinc-400">
              ↑
            </kbd>{' '}
            <kbd className="bg-slate-200 dark:bg-zinc-800 px-1 rounded text-slate-700 dark:text-zinc-400">
              ↓
            </kbd>{' '}
            <kbd className="bg-slate-200 dark:bg-zinc-800 px-1 rounded text-slate-700 dark:text-zinc-400">
              Enter
            </kbd>{' '}
            |{' '}
            <kbd className="bg-slate-200 dark:bg-zinc-800 px-1 rounded text-slate-700 dark:text-zinc-400">
              Esc
            </kbd>{' '}
            to close
          </span>
        </div>
      </div>
    </div>
  );
};
