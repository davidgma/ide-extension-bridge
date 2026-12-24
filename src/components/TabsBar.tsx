/**
 * Open Editor Tabs Bar for FreshFood Rocks IDE.
 *
 * Displays open cloud files, untitled scratchpads, and singleton utility tabs with:
 * - Shared `<FileTypeIcon>` and O(1) file metadata lookup
 * - Automatic scroll-into-view when switching active tabs
 * - Middle-click to close tabs
 * - Compact right-click context menu (Close, Close Others, Close All, Copy Path)
 * - Accessible `tablist` / `tab` ARIA attributes and drive disambiguation badges
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - WAI-ARIA Tabs Pattern: https://www.w3.org/WAI/ARIA/apg/patterns/tabs/
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { OpenTab, CloudFile } from '../types/ide';
import { X, Plus, Columns, Eye, Code, Copy, XCircle } from 'lucide-react';
import { fileSystemService } from '../services/FileSystemService';
import { FileTypeIcon } from './FileTypeIcon';

interface TabsBarProps {
  openTabs: OpenTab[];
  activeTabId: string | null;
  files: CloudFile[];
  closeTabShortcut?: string;
  newTabShortcut?: string;
  quickOpenShortcut?: string;
  onSelectTab: (fileId: string) => void;
  onNewTab?: () => void;
  onCloseTab: (fileId: string, e?: React.MouseEvent) => void;
  onCloseAllTabs: () => void;
  onCloseOtherTabs: (fileId: string) => void;
  onSetPreviewMode: (fileId: string, mode: 'code' | 'split' | 'preview') => void;
}

interface TabContextMenuState {
  fileId: string;
  x: number;
  y: number;
  copyPath: string | null;
}

export const TabsBar: React.FC<TabsBarProps> = ({
  openTabs,
  activeTabId,
  files,
  closeTabShortcut = 'Alt+T C',
  newTabShortcut = 'Alt+T N',
  quickOpenShortcut = 'Ctrl+P',
  onSelectTab,
  onNewTab,
  onCloseTab,
  onCloseAllTabs,
  onCloseOtherTabs,
  onSetPreviewMode,
}) => {
  const tabRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const [contextMenu, setContextMenu] = useState<TabContextMenuState | null>(null);

  // Build O(1) lookup map from fileId -> CloudFile
  const filesById = useMemo(() => {
    const map = new Map<string, CloudFile>();
    for (const file of files) {
      map.set(file.id, file);
    }
    return map;
  }, [files]);

  const activeTab = useMemo(
    () => openTabs.find(t => t.fileId === activeTabId),
    [openTabs, activeTabId]
  );

  const activeFile =
    activeTab?.kind && activeTab.kind !== 'file'
      ? undefined
      : activeTabId
      ? filesById.get(activeTabId)
      : undefined;

  const isMd = Boolean(activeFile && fileSystemService.isMarkdownFile(activeFile.name));

  // Count how many open file tabs share each filename (case-insensitive) for drive disambiguation
  const filenameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tab of openTabs) {
      if (tab.kind && tab.kind !== 'file') continue;
      const key = tab.title.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [openTabs]);

  // Keep the active tab visible when tabs are switched via Quick Open, Sidebar, or Go -> Next/Prev
  useEffect(() => {
    if (!activeTabId) return;
    const el = tabRefs.current[activeTabId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  }, [activeTabId]);

  // Dismiss tab context menu on outside click, Escape, or window resize
  useEffect(() => {
    if (!contextMenu) return;

    const handleOutsideClick = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setContextMenu(null);
      }
    };
    const handleDismiss = () => setContextMenu(null);

    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleDismiss);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleDismiss);
    };
  }, [contextMenu]);

  const handleCopyTabPath = async (pathToCopy: string) => {
    setContextMenu(null);
    try {
      await navigator.clipboard.writeText(pathToCopy);
    } catch {
      // Clipboard write unavailable in restricted context
    }
  };

  if (openTabs.length === 0) {
    return (
      <div className="h-9 bg-slate-100 dark:bg-[#1e1e20] border-b border-slate-200 dark:border-zinc-800 flex items-center gap-2 px-3 text-xs text-slate-500 dark:text-zinc-500 shrink-0">
        {onNewTab && (
          <button
            type="button"
            onClick={onNewTab}
            aria-label="New tab"
            title={newTabShortcut ? `New tab (${newTabShortcut})` : 'New tab'}
            className="h-7 w-7 flex items-center justify-center rounded-md text-slate-600 dark:text-zinc-300 hover:bg-blue-100 dark:hover:bg-blue-950/70 hover:text-blue-700 dark:hover:text-blue-300 transition shrink-0"
          >
            <Plus className="w-4 h-4" />
          </button>
        )}
        <span className="italic truncate">
          No tabs open. Click + or a file in the sidebar, or press {quickOpenShortcut} to open.
        </span>
      </div>
    );
  }

  return (
    <div className="h-9 bg-slate-100 dark:bg-[#1b1b1e] border-b border-slate-200 dark:border-zinc-800/90 flex items-center justify-between select-auto overflow-hidden shrink-0">
      {/* Scrollable Tabs Strip + sibling New Tab button (kept outside role="tablist" for WAI-ARIA compliance) */}
      <div className="flex items-center h-full overflow-x-auto no-scrollbar flex-1">
        <div
          role="tablist"
          aria-label="Open editor tabs"
          className="flex items-center h-full shrink-0"
        >
        {openTabs.map(tab => {
          const isVirtual = Boolean(tab.kind && tab.kind !== 'file');
          const file = isVirtual ? undefined : filesById.get(tab.fileId);
          const isActive = tab.fileId === activeTabId;
          const isDirty = Boolean(file?.isDirty);
          const hasCloudProvider = Boolean(
            file?.cloudProvider &&
              file.cloudProvider !== 'Standalone' &&
              file.cloudProvider !== 'Local Scratchpad'
          );
          const hasDuplicateName =
            !isVirtual && (filenameCounts.get(tab.title.toLowerCase()) ?? 0) > 1;
          const fullTooltipPath = hasCloudProvider
            ? `${file!.cloudProvider}/${tab.path}`
            : tab.path;

          return (
            <div
              key={tab.fileId}
              ref={el => {
                if (el) {
                  tabRefs.current[tab.fileId] = el;
                } else {
                  delete tabRefs.current[tab.fileId];
                }
              }}
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelectTab(tab.fileId)}
              onMouseDown={e => {
                // Prevent browser auto-scroll cursor on middle-click
                if (e.button === 1) {
                  e.preventDefault();
                }
              }}
              onAuxClick={e => {
                if (e.button === 1) {
                  e.preventDefault();
                  e.stopPropagation();
                  onCloseTab(tab.fileId, e);
                }
              }}
              onContextMenu={e => {
                e.preventDefault();
                // Clamp popup inside viewport bounds
                const menuWidth = 176;
                const menuHeight = 140;
                const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuWidth - 8));
                const y = Math.min(e.clientY, Math.max(8, window.innerHeight - menuHeight - 8));
                setContextMenu({
                  fileId: tab.fileId,
                  x,
                  y,
                  copyPath: isVirtual ? null : fullTooltipPath || tab.title,
                });
              }}
              title={
                isVirtual
                  ? tab.title
                  : file?.isUntitled
                  ? `${tab.title} (Unsaved scratchpad — use Save or Save As...)`
                  : `${fullTooltipPath}${isDirty ? ' (Unsaved Changes)' : ''}`
              }
              className={`group relative h-full flex items-center gap-2 px-3 border-r border-slate-200 dark:border-zinc-800/80 cursor-pointer text-xs transition-colors shrink-0 ${
                isActive
                  ? 'bg-white dark:bg-[#18181b] text-slate-900 dark:text-white font-medium shadow-inner'
                  : 'bg-slate-100 dark:bg-[#212124] text-slate-600 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-[#252529] hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              {/* Active top accent line */}
              {isActive && (
                <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-blue-600 to-emerald-500" />
              )}

              {/* Icon */}
              <FileTypeIcon
                filename={tab.title}
                mimeType={file?.mimeType}
                tabKind={tab.kind}
                defaultKind="file-code"
              />

              {/* Title + optional drive disambiguation badge when duplicate filenames are open */}
              <span
                className={`truncate max-w-[190px] text-[11.5px] ${
                  isVirtual ? 'font-sans' : 'font-mono'
                } ${file?.isUntitled ? 'italic text-blue-700 dark:text-blue-300' : ''}`}
              >
                {tab.title}
              </span>

              {hasDuplicateName && !file?.isUntitled && hasCloudProvider && (
                <span className="px-1.5 py-0.2 rounded text-[9.5px] font-mono bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30 shrink-0">
                  {file!.cloudProvider}
                </span>
              )}

              {/* Dirty indicator or close button */}
              <div className="flex items-center ml-1">
                {isDirty ? (
                  <span
                    className="w-2 h-2 rounded-full bg-red-500 dark:bg-red-400 group-hover:hidden animate-pulse"
                    title="Unsaved Changes"
                  />
                ) : null}

                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onCloseTab(tab.fileId, e);
                  }}
                  aria-label={`Close ${tab.title}`}
                  className={`p-0.5 rounded hover:bg-slate-200 dark:hover:bg-zinc-700/80 hover:text-slate-900 dark:hover:text-white text-slate-400 dark:text-zinc-400 transition ${
                    isDirty ? 'hidden group-hover:block' : 'opacity-60 group-hover:opacity-100'
                  }`}
                  title={closeTabShortcut ? `Close tab (${closeTabShortcut})` : 'Close tab'}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
        </div>

        {/* Persistent + New Tab button immediately after the last tab (sticky with left divider when overflowing) */}
        {onNewTab && (
          <div className="sticky right-0 h-full flex items-center shrink-0 bg-slate-100 dark:bg-[#1b1b1e] border-l border-slate-200/80 dark:border-zinc-800/80 px-1">
            <button
              type="button"
              onClick={onNewTab}
              aria-label="New tab"
              title={newTabShortcut ? `New tab (${newTabShortcut})` : 'New tab'}
              className="h-7 w-7 flex items-center justify-center rounded-md text-slate-500 dark:text-zinc-400 hover:bg-blue-100 dark:hover:bg-blue-950/70 hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Right controls: Markdown preview toggles & close actions */}
      <div className="flex items-center gap-1 px-2 border-l border-slate-200 dark:border-zinc-800/80 bg-slate-100 dark:bg-[#1b1b1e] shrink-0">
        {isMd && activeTab && (
          <div className="flex items-center bg-white dark:bg-zinc-900/90 rounded border border-slate-200 dark:border-zinc-700 p-0.5 mr-2">
            <button
              type="button"
              onClick={() => onSetPreviewMode(activeTab.fileId, 'code')}
              className={`p-1 rounded text-[11px] flex items-center gap-1 transition ${
                activeTab.previewMode === 'code'
                  ? 'bg-blue-600 text-white font-semibold'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Code Editor Only"
              aria-label="Code Editor Only"
            >
              <Code className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onSetPreviewMode(activeTab.fileId, 'split')}
              className={`p-1 rounded text-[11px] flex items-center gap-1 transition ${
                activeTab.previewMode === 'split'
                  ? 'bg-blue-600 text-white font-semibold'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Split Code & Preview"
              aria-label="Split Code and Preview"
            >
              <Columns className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onSetPreviewMode(activeTab.fileId, 'preview')}
              className={`p-1 rounded text-[11px] flex items-center gap-1 transition ${
                activeTab.previewMode === 'preview'
                  ? 'bg-blue-600 text-white font-semibold'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Rendered Markdown Preview"
              aria-label="Rendered Markdown Preview"
            >
              <Eye className="w-3 h-3" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onCloseAllTabs}
          className="text-[11px] text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-zinc-800 transition"
          title="Close All Tabs"
        >
          Close All
        </button>
      </div>

      {/* Right-click Tab Context Menu */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          role="menu"
          aria-label="Tab actions"
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          className="fixed z-50 w-44 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#1f1f23] shadow-xl py-1 text-xs text-slate-700 dark:text-zinc-200"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const targetId = contextMenu.fileId;
              setContextMenu(null);
              onCloseTab(targetId);
            }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300 transition"
          >
            <X className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
            <span>Close</span>
          </button>

          <button
            type="button"
            role="menuitem"
            disabled={openTabs.length <= 1}
            onClick={() => {
              const targetId = contextMenu.fileId;
              setContextMenu(null);
              onCloseOtherTabs(targetId);
            }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-blue-50 dark:hover:bg-blue-950/60 hover:text-blue-700 dark:hover:text-blue-300 transition disabled:opacity-40 disabled:pointer-events-none"
          >
            <XCircle className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Close Others</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              onCloseAllTabs();
            }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300 transition"
          >
            <XCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
            <span>Close All</span>
          </button>

          {contextMenu.copyPath && (
            <>
              <div
                role="separator"
                className="my-1 border-t border-slate-200 dark:border-zinc-700/80"
              />
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleCopyTabPath(contextMenu.copyPath!)}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 hover:text-emerald-700 dark:hover:text-emerald-300 transition"
              >
                <Copy className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Copy Path</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
