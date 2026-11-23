/**
 * Clockie H2 Bridge Documentation Reference Modal (Help -> Bridge Documentation).
 * Keyboard shortcuts now live in View -> Shortcuts (System shortcuts / Custom shortcuts).
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React, { useEffect } from 'react';
import { X, BookOpen, Cloud, ShieldCheck, Keyboard } from 'lucide-react';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSystemShortcuts?: () => void;
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({
  isOpen,
  onClose,
  onOpenSystemShortcuts,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/70 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-[#1c1c1f] border border-slate-300 dark:border-zinc-700 rounded-2xl shadow-2xl overflow-hidden select-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-base">
            <BookOpen className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>Monarch IDE & H2_CLOUD_BRIDGE v1.6 Documentation</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-slate-200 dark:hover:bg-zinc-800 rounded text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white"
            title="Close (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto text-xs text-slate-700 dark:text-zinc-300">
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300">
            <h4 className="font-semibold text-slate-900 dark:text-white mb-1 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Production Domain: ide.freshfood.rocks (Bridge v1.6)</span>
            </h4>
            <p className="text-slate-700 dark:text-zinc-300 leading-relaxed text-[11.5px]">
              This Single Page Application runs at{' '}
              <a
                href="https://ide.freshfood.rocks"
                target="_blank"
                rel="noreferrer"
                className="text-blue-600 dark:text-blue-400 underline font-mono"
              >
                https://ide.freshfood.rocks
              </a>
              , connecting cleanly via unified <code className="font-mono text-emerald-700 dark:text-emerald-300">H2_CONNECT_REQ</code> with per-tab <code className="font-mono text-blue-700 dark:text-blue-300">sessionStorage</code> binding and clean URLs.
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/25 border border-blue-200 dark:border-blue-500/30 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-slate-700 dark:text-zinc-200">
              <Keyboard className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>
                Keyboard shortcuts have moved to <strong>View &rarr; Shortcuts</strong> (
                <kbd className="font-mono">Alt+V S</kbd> / <kbd className="font-mono">Alt+V C</kbd>).
              </span>
            </div>
            {onOpenSystemShortcuts && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSystemShortcuts();
                }}
                className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium transition"
              >
                Open System Shortcuts
              </button>
            )}
          </div>

          <div>
            <h4 className="font-semibold text-slate-900 dark:text-white text-sm mb-2 flex items-center gap-1.5">
              <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Clockie H2 Bridge Protocol v1.6 (H2_CLOUD_BRIDGE)</span>
            </h4>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-600 dark:text-zinc-400 text-[11.5px] leading-relaxed">
              <li>
                <strong className="text-slate-900 dark:text-zinc-200 font-mono">H2_BRIDGE_READY</strong>: Emitted at document_start &amp; DOMContentLoaded when extension listeners attach (deferred automatically while Chrome prerenders a tab).
              </li>
              <li>
                <strong className="text-slate-900 dark:text-zinc-200 font-mono">H2_CONNECT_REQ / H2_CONNECT_RES</strong>: Strict v1.6 startup with MV3 session persistence, tab-swap survival, structured <span className="font-mono">SESSION_EXPIRED</span> direct-mode auto-recovery, and full capabilities metadata.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-zinc-200 font-mono">H2_WORKSPACE_TREE_REQ / H2_LIST_FOLDER_REQ</strong>: Depth-limited, multi-drive &amp; driveRoot-switchable folder trees with normalized file revisions.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-zinc-200 font-mono">H2_STAT_FILE_REQ / H2_STAT_FILE_RES</strong>: Lightweight metadata and revision check without downloading file bytes.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-zinc-200 font-mono">H2_READ_FILE_REQ / H2_READ_FILE_RES</strong>: Lazy and concurrent (Promise.all) utf-8 text or base64 binary transfer (including SQLite databases up to 32 MB).
              </li>
              <li>
                <strong className="text-slate-900 dark:text-zinc-200 font-mono">H2_SAVE_FILE_REQ (expectedRevision)</strong>: Optimistic concurrency cloud saves (and &quot;NONE&quot; create-only guard) returning CONFLICT if edited externally.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-zinc-200 font-mono">H2_CREATE_FOLDER_REQ / H2_DELETE_FOLDER_REQ / H2_DELETE_FILE_REQ</strong>: Dedicated folder and file management.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-zinc-200 font-mono">H2_MOVE_FILE_REQ / H2_MOVE_FOLDER_REQ</strong>: Same-drive native pointer-based moves &amp; renames with overwrite/collision handling.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-zinc-200 font-mono">H2_OBSERVE_FILE / H2_OBSERVE_FOLDER / H2_UNOBSERVE</strong>: Real-time live watches emitting unsolicited <span className="font-mono">H2_FILE_CHANGED_EVENT</span> and <span className="font-mono">H2_FOLDER_CHANGED_EVENT</span> push notifications with echo suppression.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-zinc-200 font-mono">H2_DISCONNECT_REQ / H2_DISCONNECT_RES</strong>: Clean watcher &amp; session teardown and sessionStorage cleanup.
              </li>
            </ul>
          </div>
        </div>

        <div className="px-6 py-3 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/60 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
