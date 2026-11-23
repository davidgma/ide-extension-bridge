/**
 * Open Editor Tabs Bar.
 * Displays open cloud files, untitled scratchpads, and singleton utility tabs (Bridge Status,
 * Debugger, Preferences). Always shows provider/path in hover tooltips and renders a compact
 * drive badge next to filenames when multiple open tabs share the same filename.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React, { useMemo } from 'react';
import { OpenTab, CloudFile } from '../types/ide';
import { 
  X, 
  FileCode, 
  FileText, 
  FileJson, 
  Code2, 
  Terminal, 
  Database, 
  Image as ImageIcon,
  Film,
  Music,
  FileArchive,
  Columns,
  Eye,
  Code,
  Radio,
  Bug,
  SlidersHorizontal,
  Keyboard,
  Sliders,
} from 'lucide-react';
import {
  getFileExtension,
  isMarkdownFile,
  isImageFile,
  isVideoFile,
  isAudioFile,
  isPdfFile,
  isKnownBinaryExtension,
} from '../utils/fileSystem';

interface TabsBarProps {
  openTabs: OpenTab[];
  activeTabId: string | null;
  files: CloudFile[];
  closeTabShortcut?: string;
  onSelectTab: (fileId: string) => void;
  onCloseTab: (fileId: string, e?: React.MouseEvent) => void;
  onCloseAllTabs: () => void;
  onCloseOtherTabs: (fileId: string) => void;
  onSetPreviewMode: (fileId: string, mode: 'code' | 'split' | 'preview') => void;
}

export const TabsBar: React.FC<TabsBarProps> = ({
  openTabs,
  activeTabId,
  files,
  closeTabShortcut = 'Alt+T C',
  onSelectTab,
  onCloseTab,
  onCloseAllTabs,
  onCloseOtherTabs,
  onSetPreviewMode,
}) => {
  const activeTab = openTabs.find(t => t.fileId === activeTabId);
  const activeFile =
    activeTab?.kind && activeTab.kind !== 'file'
      ? undefined
      : files.find(f => f.id === activeTabId);
  const isMd = activeFile && isMarkdownFile(activeFile.name);

  // Count how many open file tabs share each filename (case-insensitive) so we only
  // display a compact drive badge when disambiguating duplicate tab names.
  const filenameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tab of openTabs) {
      if (tab.kind && tab.kind !== 'file') continue;
      const key = tab.title.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [openTabs]);

  const getTabIcon = (tab: OpenTab) => {
    if (tab.kind === 'bridge-status') {
      return <Radio className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />;
    }
    if (tab.kind === 'bridge-debugger') {
      return <Bug className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />;
    }
    if (tab.kind === 'preferences') {
      return <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />;
    }
    if (tab.kind === 'system-shortcuts') {
      return <Keyboard className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />;
    }
    if (tab.kind === 'custom-shortcuts') {
      return <Sliders className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />;
    }

    const ext = getFileExtension(tab.title);
    if (isPdfFile(tab.title)) return <FileText className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />;
    if (isAudioFile(tab.title)) return <Music className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />;
    if (isImageFile(tab.title)) return <ImageIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />;
    if (isVideoFile(tab.title)) return <Film className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />;
    if (isKnownBinaryExtension(tab.title)) return <FileArchive className="w-3.5 h-3.5 text-slate-600 dark:text-zinc-300 shrink-0" />;
    if (['ts', 'tsx'].includes(ext)) return <Code2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />;
    if (['js', 'jsx'].includes(ext)) return <FileCode className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />;
    if (['json'].includes(ext)) return <FileJson className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />;
    if (['css', 'scss'].includes(ext)) return <FileCode className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />;
    if (['md', 'markdown'].includes(ext)) return <FileText className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />;
    if (['sql'].includes(ext)) return <Database className="w-3.5 h-3.5 text-blue-600 dark:text-blue-300" />;
    if (['py'].includes(ext)) return <FileCode className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />;
    if (['sh', 'bash'].includes(ext)) return <Terminal className="w-3.5 h-3.5 text-green-600 dark:text-green-400" />;
    return <FileCode className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />;
  };

  if (openTabs.length === 0) {
    return (
      <div className="h-9 bg-slate-100 dark:bg-[#1e1e20] border-b border-slate-200 dark:border-zinc-800 flex items-center px-4 text-xs text-slate-500 dark:text-zinc-500 italic shrink-0">
        No tabs open. Click a file in the sidebar or press Ctrl+P to open.
      </div>
    );
  }

  return (
    <div className="h-9 bg-slate-100 dark:bg-[#1b1b1e] border-b border-slate-200 dark:border-zinc-800/90 flex items-center justify-between select-auto overflow-hidden shrink-0">
      {/* Scrollable Tabs */}
      <div className="flex items-center h-full overflow-x-auto no-scrollbar flex-1">
        {openTabs.map(tab => {
          const isVirtual = Boolean(tab.kind && tab.kind !== 'file');
          const file = isVirtual ? undefined : files.find(f => f.id === tab.fileId);
          const isActive = tab.fileId === activeTabId;
          const isDirty = file?.isDirty;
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
              onClick={() => onSelectTab(tab.fileId)}
              onContextMenu={e => {
                e.preventDefault();
                onCloseOtherTabs(tab.fileId);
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
              {getTabIcon(tab)}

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
                  onClick={e => onCloseTab(tab.fileId, e)}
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

      {/* Right controls: Markdown preview toggles & close actions */}
      <div className="flex items-center gap-1 px-2 border-l border-slate-200 dark:border-zinc-800/80 bg-slate-100 dark:bg-[#1b1b1e] shrink-0">
        {isMd && activeTab && (
          <div className="flex items-center bg-white dark:bg-zinc-900/90 rounded border border-slate-200 dark:border-zinc-700 p-0.5 mr-2">
            <button
              onClick={() => onSetPreviewMode(activeTab.fileId, 'code')}
              className={`p-1 rounded text-[11px] flex items-center gap-1 transition ${
                activeTab.previewMode === 'code'
                  ? 'bg-blue-600 text-white font-semibold'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Code Editor Only"
            >
              <Code className="w-3 h-3" />
            </button>
            <button
              onClick={() => onSetPreviewMode(activeTab.fileId, 'split')}
              className={`p-1 rounded text-[11px] flex items-center gap-1 transition ${
                activeTab.previewMode === 'split'
                  ? 'bg-blue-600 text-white font-semibold'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Split Code & Preview"
            >
              <Columns className="w-3 h-3" />
            </button>
            <button
              onClick={() => onSetPreviewMode(activeTab.fileId, 'preview')}
              className={`p-1 rounded text-[11px] flex items-center gap-1 transition ${
                activeTab.previewMode === 'preview'
                  ? 'bg-blue-600 text-white font-semibold'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Rendered Markdown Preview"
            >
              <Eye className="w-3 h-3" />
            </button>
          </div>
        )}

        <button
          onClick={onCloseAllTabs}
          className="text-[11px] text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-zinc-800 transition"
          title="Close All Tabs"
        >
          Close All
        </button>
      </div>
    </div>
  );
};
