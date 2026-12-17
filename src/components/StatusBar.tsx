/**
 * Bottom IDE Status Bar for Monarch IDE.
 *
 * Delegates path formatting and viewer/load-state classification to `statusBarPresenter`,
 * displays a clickable Bridge status badge, selectable active file path with one-click copy,
 * live two-key chord indicators, accessible status notifications across all viewport widths,
 * and editor or media viewer metrics.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Clipboard API (MDN): https://developer.mozilla.org/en-US/docs/Web/API/Clipboard
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Plug,
  HardDrive,
  FileText,
  Bell,
  Lock,
  Keyboard,
  Copy,
  Check,
  RotateCw,
  AlertTriangle,
} from 'lucide-react';
import { CloudFile, ExtensionStatus, OpenTab } from '../types/ide';
import { statusBarPresenter } from '../core/StatusBarPresenter';

interface StatusBarProps {
  activeFile: CloudFile | null;
  activeTab?: OpenTab;
  cursorPos: { line: number; col: number };
  selectionLength: number;
  tabSize?: number;
  extensionStatus: ExtensionStatus;
  isReadOnly: boolean;
  statusNotification: string | null;
  pendingChord?: { prefix: string; nextKeys: string[] } | null;
  onOpenBridgeStatus: () => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  activeFile,
  activeTab,
  cursorPos,
  selectionLength,
  tabSize = 2,
  extensionStatus,
  isReadOnly,
  statusNotification,
  pendingChord = null,
  onOpenBridgeStatus,
}) => {
  const [copiedPath, setCopiedPath] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const pathInfo = statusBarPresenter.resolveActivePath(activeFile, activeTab);
  const metrics = statusBarPresenter.resolveMetricsModel(activeFile);

  const handleCopyPath = async () => {
    if (!pathInfo.copyValue) return;
    try {
      await navigator.clipboard.writeText(pathInfo.copyValue);
      setCopiedPath(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedPath(false);
        copyTimerRef.current = null;
      }, 1500);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <footer className="h-6 bg-slate-100 dark:bg-[#18181b] border-t border-slate-200 dark:border-zinc-800 flex items-center justify-between px-3 text-[11px] select-auto text-slate-600 dark:text-zinc-400 font-mono z-20 shrink-0">
      {/* Left: Compact Bridge Badge, Active Tab Full Path & Toast */}
      <div className="flex items-center gap-3 min-w-0 flex-1 mr-3">
        <button
          type="button"
          onClick={onOpenBridgeStatus}
          title="Open Extension Bridge Status"
          className={`flex items-center gap-1.5 px-2 py-0.5 rounded text-[10.5px] font-medium border transition cursor-pointer shrink-0 ${
            extensionStatus === 'connected'
              ? isReadOnly
                ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-300 dark:border-red-500/40 hover:bg-red-100 dark:hover:bg-red-900/60'
                : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
              : extensionStatus === 'connecting'
              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-500/40 hover:bg-blue-100 dark:hover:bg-blue-900/60'
              : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-300 dark:border-zinc-700 hover:border-blue-400 hover:text-slate-900 dark:hover:text-zinc-200'
          }`}
        >
          {extensionStatus === 'connected' ? (
            isReadOnly ? (
              <>
                <Lock className="w-2.5 h-2.5" />
                <span>Read-Only</span>
              </>
            ) : (
              <>
                <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400 inline-block" />
                <span>Connected</span>
              </>
            )
          ) : extensionStatus === 'connecting' ? (
            <>
              <span className="w-2 h-2 rounded-full bg-blue-500 dark:bg-blue-400 inline-block animate-pulse" />
              <span>Connecting</span>
            </>
          ) : (
            <>
              <Plug className="w-2.5 h-2.5" />
              <span>Offline</span>
            </>
          )}
        </button>

        {/* Full path and filename of the active tab (always selectable + one-click copy) */}
        {pathInfo.displayLabel && (
          <div
            className="flex items-center gap-1.5 min-w-0 text-slate-700 dark:text-zinc-300 group"
            title={pathInfo.displayLabel}
          >
            {pathInfo.isCloudFile ? (
              <HardDrive className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <FileText className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
            )}
            <span className="truncate select-auto">{pathInfo.displayLabel}</span>
            {pathInfo.copyValue && (
              <button
                type="button"
                onClick={() => void handleCopyPath()}
                title={copiedPath ? 'Path copied' : `Copy path: ${pathInfo.copyValue}`}
                aria-label="Copy active file path"
                className={`p-0.5 rounded transition shrink-0 ${
                  copiedPath
                    ? 'text-emerald-600 dark:text-emerald-400 opacity-100'
                    : 'text-slate-400 dark:text-zinc-500 opacity-60 group-hover:opacity-100 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-200/70 dark:hover:bg-zinc-800'
                }`}
              >
                {copiedPath ? (
                  <Check className="w-2.5 h-2.5" />
                ) : (
                  <Copy className="w-2.5 h-2.5" />
                )}
              </button>
            )}
          </div>
        )}

        {/* Live two-key chord indicator */}
        {pendingChord && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-1.5 text-white bg-blue-600 px-2 py-0.5 rounded shrink-0"
          >
            <Keyboard className="w-3 h-3 shrink-0" />
            <span>
              {pendingChord.prefix} pressed — waiting for next key ({pendingChord.nextKeys.join(', ')}) · Esc to cancel
            </span>
          </div>
        )}

        {/* Status notification toast (visible across all viewport widths) */}
        {!pendingChord && statusNotification && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-1 text-slate-800 dark:text-zinc-200 bg-white dark:bg-zinc-800/80 px-2 py-0.5 rounded border border-slate-300 dark:border-zinc-700/60 shrink-0"
          >
            <Bell className="w-2.5 h-2.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="truncate max-w-[160px] sm:max-w-[240px] lg:max-w-[320px]">
              {statusNotification}
            </span>
          </div>
        )}
      </div>

      {/* Right: Editor, Viewer, or Load-State metrics */}
      {metrics.kind !== 'none' && (
        <div className="flex items-center gap-4 shrink-0">
          {metrics.kind === 'loading' && (
            <div className="flex items-center gap-1.5 text-blue-700 dark:text-blue-400">
              <RotateCw className="w-3 h-3 animate-spin" />
              <span>{metrics.label}</span>
            </div>
          )}

          {metrics.kind === 'error' && (
            <div className="flex items-center gap-1 text-red-700 dark:text-red-400">
              <AlertTriangle className="w-3 h-3" />
              <span>{metrics.label}</span>
            </div>
          )}

          {metrics.kind === 'unloaded' && (
            <>
              {metrics.formattedSize && (
                <div className="text-slate-700 dark:text-zinc-300">{metrics.formattedSize}</div>
              )}
              <div className="text-blue-700 dark:text-blue-400 font-medium bg-white dark:bg-zinc-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-zinc-800">
                {metrics.label}
              </div>
            </>
          )}

          {metrics.kind === 'media' && (
            <>
              {metrics.formattedSize && (
                <div className="text-slate-700 dark:text-zinc-300">{metrics.formattedSize}</div>
              )}
              <div className="hidden sm:block text-slate-600 dark:text-zinc-400">
                {metrics.encodingLabel}
              </div>
              <div className="text-blue-700 dark:text-blue-400 font-medium bg-white dark:bg-zinc-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-zinc-800">
                {metrics.viewerLabel}
              </div>
            </>
          )}

          {metrics.kind === 'code' && (
            <>
              <div className="text-slate-700 dark:text-zinc-300">
                <span>
                  Ln {cursorPos.line}, Col {cursorPos.col}
                </span>
                {selectionLength > 0 && (
                  <span className="text-slate-400 dark:text-zinc-500 ml-1">
                    ({selectionLength} sel)
                  </span>
                )}
              </div>

              <div className="hidden sm:block text-slate-600 dark:text-zinc-400">
                Spaces: {tabSize}
              </div>
              <div className="hidden sm:block text-slate-600 dark:text-zinc-400">
                {metrics.encodingLabel}
              </div>

              <div className="capitalize text-emerald-700 dark:text-emerald-400 font-medium bg-white dark:bg-zinc-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-zinc-800">
                {metrics.language}
              </div>
            </>
          )}
        </div>
      )}
    </footer>
  );
};
