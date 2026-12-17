/**
 * Clockie H2 Bridge Documentation Reference Modal (Help -> Bridge Documentation).
 * Keyboard shortcuts now live in View -> Shortcuts (System shortcuts / Custom shortcuts).
 * Consumes the shared v1.6 protocol highlights from `src/data/bridgeProtocolSpec.ts` and
 * application host metadata from `src/data/appMetadata.ts`.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 * - WAI-ARIA Dialog Pattern: https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/
 */

import React, { useEffect } from 'react';
import { X, BookOpen, Cloud, ShieldCheck, Keyboard } from 'lucide-react';
import { APP_NAME, APP_TARGET_HOST, APP_TARGET_URL } from '../data/appMetadata';
import { BRIDGE_PROTOCOL_DOC_HIGHLIGHTS } from '../data/bridgeProtocolSpec';
import { H2_PROTOCOL_VERSION } from '../services/H2BridgeClient';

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
        role="dialog"
        aria-modal="true"
        aria-labelledby="bridge-docs-modal-title"
        className="w-full max-w-2xl bg-white dark:bg-[#1c1c1f] border border-slate-300 dark:border-zinc-700 rounded-2xl shadow-2xl overflow-hidden select-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900">
          <h2
            id="bridge-docs-modal-title"
            className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-base"
          >
            <BookOpen className="w-5 h-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>
              {APP_NAME} &amp; H2_CLOUD_BRIDGE v{H2_PROTOCOL_VERSION} Documentation
            </span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-slate-200 dark:hover:bg-zinc-800 rounded text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white"
            title="Close (Esc)"
            aria-label="Close Bridge Documentation"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto text-xs text-slate-700 dark:text-zinc-300">
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300">
            <h4 className="font-semibold text-slate-900 dark:text-white mb-1 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>
                Production Domain: {APP_TARGET_HOST} (Bridge v{H2_PROTOCOL_VERSION})
              </span>
            </h4>
            <p className="text-slate-700 dark:text-zinc-300 leading-relaxed text-[11.5px]">
              This Single Page Application runs at{' '}
              <a
                href={APP_TARGET_URL}
                target="_blank"
                rel="noreferrer"
                className="text-blue-600 dark:text-blue-400 underline font-mono"
              >
                {APP_TARGET_URL}
              </a>
              , connecting cleanly via unified{' '}
              <code className="font-mono text-emerald-700 dark:text-emerald-300">
                H2_CONNECT_REQ
              </code>{' '}
              with per-tab{' '}
              <code className="font-mono text-blue-700 dark:text-blue-300">sessionStorage</code>{' '}
              binding and clean URLs.
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/25 border border-blue-200 dark:border-blue-500/30 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-slate-700 dark:text-zinc-200">
              <Keyboard className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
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
              <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Clockie H2 Bridge Protocol v{H2_PROTOCOL_VERSION} (H2_CLOUD_BRIDGE)</span>
            </h4>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-600 dark:text-zinc-400 text-[11.5px] leading-relaxed">
              {BRIDGE_PROTOCOL_DOC_HIGHLIGHTS.map(item => (
                <li key={item.title}>
                  <strong className="text-slate-900 dark:text-zinc-200 font-mono">
                    {item.title}
                  </strong>
                  : {item.description}
                </li>
              ))}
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
