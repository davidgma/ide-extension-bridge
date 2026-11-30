/**
 * Always-Visible Standardised Top Main Menu Bar for Monarch IDE.
 * Implements consistent cross-project File, Edit, View, Bridge, and Help menus with
 * hover/click nested flyout submenus (File -> New, File -> Open Drive, View -> Shortcuts)
 * and dynamic keyboard shortcut labels driven by the central shortcut registry.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  Check,
  ChevronRight,
  SlidersHorizontal,
  Radio,
  Bug,
  Search,
  Save,
  Cloud,
  PanelLeft,
  FileSearch,
  WrapText,
  Map as MapIcon,
  BookOpen,
  Info,
  FilePlus,
  FileText,
  FileCode,
  FolderOpen,
  HardDrive,
  SaveAll,
  X,
  XCircle,
  RotateCcw,
  Undo2,
  Redo2,
  Scissors,
  Copy,
  ClipboardPaste,
  TextSelect,
  Contrast,
  RefreshCw,
  Keyboard,
  Sliders,
  ArrowDown,
  ArrowUp,
  ArrowDownToLine,
  ArrowUpToLine,
  Hash,
} from 'lucide-react';
import { CloudProvider, H2DriveStatus } from '../types/ide';
import { getEffectivePrimaryShortcut, ShortcutCommandId } from '../utils/shortcuts';

export type TopMenuKey = 'file' | 'edit' | 'view' | 'go' | 'bridge' | 'help';
type SubMenuKey = 'file-new' | 'file-open-drive' | 'view-shortcuts' | null;

export type EditorMenuAction =
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'selectAll'
  | 'invertSelection';

interface MenuBarProps {
  workspaceName: string;
  hasActiveFile: boolean;
  hasActiveTextEditor: boolean;
  hasActiveTab: boolean;
  openTabsCount: number;
  closedTabsCount: number;
  isActiveFileUntitled: boolean;
  isActiveFileLoaded: boolean;
  dirtyFilesCount: number;
  isSaving: boolean;
  isReadOnly: boolean;
  canSave: boolean;
  isBridgeConnected: boolean;
  drives?: Record<string, H2DriveStatus>;
  sidebarOpen: boolean;
  wordWrap: boolean;
  minimap: boolean;
  customShortcuts: Record<string, string>;
  /** Optional controlled top-level menu state (used so Alt+G can activate the Go menu from App) */
  openMenu?: TopMenuKey | null;
  onOpenMenuChange?: (menu: TopMenuKey | null) => void;
  onOpenCommandPalette: () => void;
  onNewTextFile: () => void;
  onNewMarkdownFile: () => void;
  onNewTab: () => void;
  onCloseActiveTab: () => void;
  onCloseAllTabs: () => void;
  onUndoCloseTab: () => void;
  onOpenCloudFileModal: () => void;
  onOpenQuickOpen: () => void;
  onOpenDrive: (provider: CloudProvider) => void;
  onSaveCurrent: () => void;
  onSaveAs: () => void;
  onSaveAll: () => void;
  onEditAction: (action: EditorMenuAction) => void;
  onOpenPreferences: () => void;
  onRefreshView: () => void;
  onToggleSidebar: () => void;
  onOpenSearch: () => void;
  onToggleWordWrap: () => void;
  onToggleMinimap: () => void;
  onOpenSystemShortcuts: () => void;
  onOpenCustomShortcuts: () => void;
  onNextTab: () => void;
  onPreviousTab: () => void;
  onMoveLineDown: () => void;
  onMoveLineUp: () => void;
  onGoToLine: () => void;
  onOpenBridgeStatus: () => void;
  onOpenBridgeDebugger: () => void;
  onOpenBridgeDocs: () => void;
  onOpenAbout: () => void;
}

const STANDARD_DRIVES: ReadonlyArray<{
  key: CloudProvider;
  label: string;
  commandId: ShortcutCommandId;
}> = [
  { key: 'pcloud', label: 'pCloud', commandId: 'file.openDrive.pcloud' },
  { key: 'gdrive', label: 'Google Drive', commandId: 'file.openDrive.gdrive' },
  { key: 'dropbox', label: 'Dropbox', commandId: 'file.openDrive.dropbox' },
  { key: 'local', label: 'Local', commandId: 'file.openDrive.local' },
];

export const MenuBar: React.FC<MenuBarProps> = ({
  workspaceName,
  hasActiveFile,
  hasActiveTextEditor,
  hasActiveTab,
  openTabsCount,
  closedTabsCount,
  isActiveFileUntitled,
  isActiveFileLoaded,
  dirtyFilesCount,
  isSaving,
  isReadOnly,
  canSave,
  isBridgeConnected,
  drives,
  sidebarOpen,
  wordWrap,
  minimap,
  customShortcuts,
  openMenu: controlledOpenMenu,
  onOpenMenuChange,
  onOpenCommandPalette,
  onNewTextFile,
  onNewMarkdownFile,
  onNewTab,
  onCloseActiveTab,
  onCloseAllTabs,
  onUndoCloseTab,
  onOpenCloudFileModal,
  onOpenQuickOpen,
  onOpenDrive,
  onSaveCurrent,
  onSaveAs,
  onSaveAll,
  onEditAction,
  onOpenPreferences,
  onRefreshView,
  onToggleSidebar,
  onOpenSearch,
  onToggleWordWrap,
  onToggleMinimap,
  onOpenSystemShortcuts,
  onOpenCustomShortcuts,
  onNextTab,
  onPreviousTab,
  onMoveLineDown,
  onMoveLineUp,
  onGoToLine,
  onOpenBridgeStatus,
  onOpenBridgeDebugger,
  onOpenBridgeDocs,
  onOpenAbout,
}) => {
  const [internalOpenMenu, setInternalOpenMenu] = useState<TopMenuKey | null>(null);
  const openMenu = controlledOpenMenu !== undefined ? controlledOpenMenu : internalOpenMenu;
  const setOpenMenu = (next: TopMenuKey | null | ((prev: TopMenuKey | null) => TopMenuKey | null)) => {
    const resolved = typeof next === 'function' ? next(openMenu) : next;
    if (controlledOpenMenu === undefined) {
      setInternalOpenMenu(resolved);
    }
    onOpenMenuChange?.(resolved);
  };

  const [openSubMenu, setOpenSubMenu] = useState<SubMenuKey>(null);
  const [goHighlightIndex, setGoHighlightIndex] = useState<number>(-1);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  const shortcutFor = (id: ShortcutCommandId) => getEffectivePrimaryShortcut(id, customShortcuts);

  const closeAllMenus = () => {
    setOpenMenu(null);
    setOpenSubMenu(null);
  };

  // Close menus when clicking outside or pressing Escape (capture phase avoids closing virtual tabs)
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setOpenSubMenu(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openMenu !== null) {
        e.stopPropagation();
        setOpenMenu(null);
        setOpenSubMenu(null);
      }
    };

    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEscape, true);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEscape, true);
    };
  }, [openMenu]);

  const toggleMenu = (key: TopMenuKey) => {
    setOpenSubMenu(null);
    setOpenMenu(prev => (prev === key ? null : key));
  };

  const handleHoverSwitch = (key: TopMenuKey) => {
    if (openMenu && openMenu !== key) {
      setOpenSubMenu(null);
      setOpenMenu(key);
    }
  };

  const canSaveCurrentFile =
    hasActiveFile &&
    isActiveFileLoaded &&
    !isSaving &&
    (isActiveFileUntitled || (!isReadOnly && canSave));
  const canSaveAsCurrentFile = hasActiveFile && isActiveFileLoaded && !isSaving;
  const canSaveAllFiles = dirtyFilesCount > 0 && !isSaving && !isReadOnly && canSave;
  const canModifyText = hasActiveTextEditor && !isReadOnly;
  const canSwitchTabs = openTabsCount > 1;

  // Ordered Go menu entries used for both rendering and Alt+G keyboard arrow/Enter navigation
  const goMenuItems = [
    {
      id: 'go.nextTab' as ShortcutCommandId,
      label: 'Next tab',
      disabled: !canSwitchTabs,
      icon: <ArrowDown className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />,
      action: onNextTab,
    },
    {
      id: 'go.previousTab' as ShortcutCommandId,
      label: 'Previous tab',
      disabled: !canSwitchTabs,
      icon: <ArrowUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />,
      action: onPreviousTab,
    },
    {
      id: 'go.moveLineDown' as ShortcutCommandId,
      label: 'Move line down',
      disabled: !canModifyText,
      icon: <ArrowDownToLine className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />,
      action: onMoveLineDown,
    },
    {
      id: 'go.moveLineUp' as ShortcutCommandId,
      label: 'Move line up',
      disabled: !canModifyText,
      icon: <ArrowUpToLine className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />,
      action: onMoveLineUp,
    },
    {
      id: 'go.goToLine' as ShortcutCommandId,
      label: 'Go to line',
      disabled: !hasActiveTextEditor,
      icon: <Hash className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />,
      action: onGoToLine,
    },
  ];

  // Reset Go menu keyboard highlight to the first enabled item whenever the Go menu opens
  useEffect(() => {
    if (openMenu !== 'go') {
      setGoHighlightIndex(-1);
      return;
    }
    const firstEnabled = goMenuItems.findIndex(item => !item.disabled);
    setGoHighlightIndex(firstEnabled);
  }, [openMenu, canSwitchTabs, canModifyText, hasActiveTextEditor]);

  // Allow keyboard ArrowUp / ArrowDown / Enter navigation while the Go menu is open (activated via Alt+G)
  useEffect(() => {
    if (openMenu !== 'go') return;

    const handleGoMenuKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        const enabledIndices = goMenuItems
          .map((item, idx) => (item.disabled ? -1 : idx))
          .filter(idx => idx !== -1);
        if (enabledIndices.length === 0) return;

        setGoHighlightIndex(prev => {
          const currentPos = enabledIndices.indexOf(prev);
          if (currentPos === -1) {
            return e.key === 'ArrowDown'
              ? enabledIndices[0]
              : enabledIndices[enabledIndices.length - 1];
          }
          const delta = e.key === 'ArrowDown' ? 1 : -1;
          const nextPos = (currentPos + delta + enabledIndices.length) % enabledIndices.length;
          return enabledIndices[nextPos];
        });
        return;
      }

      if (e.key === 'Enter' && goHighlightIndex >= 0) {
        const selected = goMenuItems[goHighlightIndex];
        if (selected && !selected.disabled) {
          e.preventDefault();
          e.stopPropagation();
          closeAllMenus();
          selected.action();
        }
      }
    };

    window.addEventListener('keydown', handleGoMenuKeyDown, true);
    return () => window.removeEventListener('keydown', handleGoMenuKeyDown, true);
  }, [openMenu, goHighlightIndex, canSwitchTabs, canModifyText, hasActiveTextEditor, onNextTab, onPreviousTab, onMoveLineDown, onMoveLineUp, onGoToLine]);

  const menuButtonClass = (key: TopMenuKey) =>
    `px-2.5 py-1 rounded text-xs font-medium transition ${
      openMenu === key
        ? 'bg-blue-600 text-white'
        : 'hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-800 dark:text-zinc-200'
    }`;

  const itemClass =
    'w-full px-3 py-1.5 text-left flex items-center justify-between gap-3 hover:bg-blue-50 dark:hover:bg-blue-950/60 hover:text-blue-700 dark:hover:text-blue-300 text-xs transition disabled:opacity-40 disabled:pointer-events-none';

  const dangerItemClass =
    'w-full px-3 py-1.5 text-left flex items-center justify-between gap-3 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300 text-xs transition disabled:opacity-40 disabled:pointer-events-none';

  const kbdBadge = (label: string) =>
    label ? (
      <kbd className="text-[10px] font-mono text-slate-400 dark:text-zinc-500 shrink-0">{label}</kbd>
    ) : null;

  return (
    <nav
      ref={menuContainerRef}
      aria-label="Main menu"
      className="h-9 bg-slate-100 dark:bg-[#141417] border-b border-slate-200 dark:border-zinc-800 px-2 grid grid-cols-[auto_1fr_auto] items-center gap-3 text-xs text-slate-700 dark:text-zinc-300 select-auto z-40 shrink-0"
    >
      <div className="flex items-center gap-0.5 shrink-0">
        {/* File Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleMenu('file')}
            onMouseEnter={() => handleHoverSwitch('file')}
            className={menuButtonClass('file')}
          >
            File
          </button>

          {openMenu === 'file' && (
            <div className="absolute left-0 top-full mt-0.5 w-64 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#1f1f23] shadow-xl py-1 z-50">
              {/* File -> New > submenu */}
              <div
                className="relative"
                onMouseEnter={() => setOpenSubMenu('file-new')}
              >
                <button
                  type="button"
                  onClick={() =>
                    setOpenSubMenu(prev => (prev === 'file-new' ? null : 'file-new'))
                  }
                  className={`${itemClass} ${
                    openSubMenu === 'file-new'
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : ''
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <FilePlus className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>New</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500" />
                </button>

                {openSubMenu === 'file-new' && (
                  <div className="absolute left-full top-0 ml-0.5 w-60 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#1f1f23] shadow-xl py-1 z-50">
                    <button
                      type="button"
                      onClick={() => {
                        closeAllMenus();
                        onNewTextFile();
                      }}
                      className={itemClass}
                    >
                      <span className="flex items-center gap-2">
                        <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span>Text file</span>
                      </span>
                      {kbdBadge(shortcutFor('file.newText'))}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        closeAllMenus();
                        onNewMarkdownFile();
                      }}
                      className={itemClass}
                    >
                      <span className="flex items-center gap-2">
                        <FileCode className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Markdown file</span>
                      </span>
                      {kbdBadge(shortcutFor('file.newMarkdown'))}
                    </button>
                  </div>
                )}
              </div>

              {/* Tab management */}
              <button
                type="button"
                onMouseEnter={() => setOpenSubMenu(null)}
                onClick={() => {
                  closeAllMenus();
                  onNewTab();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <FilePlus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>New tab</span>
                </span>
                {kbdBadge(shortcutFor('file.newTab'))}
              </button>

              <button
                type="button"
                disabled={!hasActiveTab}
                onMouseEnter={() => setOpenSubMenu(null)}
                onClick={() => {
                  closeAllMenus();
                  onCloseActiveTab();
                }}
                title="Close active tab (also Alt+T W)"
                className={dangerItemClass}
              >
                <span className="flex items-center gap-2">
                  <X className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                  <span>Close tab</span>
                </span>
                {kbdBadge(shortcutFor('file.closeTab'))}
              </button>

              <button
                type="button"
                disabled={openTabsCount === 0}
                onMouseEnter={() => setOpenSubMenu(null)}
                onClick={() => {
                  closeAllMenus();
                  onCloseAllTabs();
                }}
                title="Close all open tabs (also Alt+T Q)"
                className={dangerItemClass}
              >
                <span className="flex items-center gap-2">
                  <XCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                  <span>Close all tabs</span>
                </span>
                <span className="flex items-center gap-1.5">
                  {openTabsCount > 0 && (
                    <span className="text-[10px] font-mono text-slate-400 dark:text-zinc-500">
                      ({openTabsCount})
                    </span>
                  )}
                  {kbdBadge(shortcutFor('file.closeAllTabs'))}
                </span>
              </button>

              <button
                type="button"
                disabled={closedTabsCount === 0}
                onMouseEnter={() => setOpenSubMenu(null)}
                onClick={() => {
                  closeAllMenus();
                  onUndoCloseTab();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <RotateCcw className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Undo close tab</span>
                </span>
                {kbdBadge(shortcutFor('file.undoCloseTab'))}
              </button>

              <div className="my-1 border-t border-slate-200 dark:border-zinc-700/80" />

              {/* Open & Open Drive */}
              <button
                type="button"
                onMouseEnter={() => setOpenSubMenu(null)}
                onClick={() => {
                  closeAllMenus();
                  onOpenCloudFileModal();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <FolderOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Open...</span>
                </span>
                {kbdBadge(shortcutFor('file.open'))}
              </button>

              <button
                type="button"
                onMouseEnter={() => setOpenSubMenu(null)}
                onClick={() => {
                  closeAllMenus();
                  onOpenQuickOpen();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <Search className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Quick Open...</span>
                </span>
                {kbdBadge(shortcutFor('file.quickOpen'))}
              </button>

              {/* File -> Open Drive > submenu */}
              <div
                className="relative"
                onMouseEnter={() => setOpenSubMenu('file-open-drive')}
              >
                <button
                  type="button"
                  onClick={() =>
                    setOpenSubMenu(prev =>
                      prev === 'file-open-drive' ? null : 'file-open-drive'
                    )
                  }
                  className={`${itemClass} ${
                    openSubMenu === 'file-open-drive'
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : ''
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <HardDrive className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Open Drive</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500" />
                </button>

                {openSubMenu === 'file-open-drive' && (
                  <div className="absolute left-full top-0 ml-0.5 w-60 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#1f1f23] shadow-xl py-1 z-50">
                    {STANDARD_DRIVES.map(drive => {
                      const driveInfo = drives?.[drive.key];
                      const isConnected = isBridgeConnected && Boolean(driveInfo?.connected);
                      return (
                        <button
                          key={drive.key}
                          type="button"
                          onClick={() => {
                            closeAllMenus();
                            onOpenDrive(drive.key);
                          }}
                          className={itemClass}
                          title={
                            isConnected
                              ? `Switch Explorer to ${drive.label}`
                              : `${drive.label} (${isBridgeConnected ? 'not connected' : 'bridge offline'})`
                          }
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                isConnected
                                  ? 'bg-emerald-500 dark:bg-emerald-400'
                                  : 'bg-slate-300 dark:bg-zinc-600'
                              }`}
                            />
                            <span>{drive.label}</span>
                          </span>
                          {kbdBadge(shortcutFor(drive.commandId))}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="my-1 border-t border-slate-200 dark:border-zinc-700/80" />

              {/* Save operations */}
              <button
                type="button"
                disabled={!canSaveCurrentFile}
                onMouseEnter={() => setOpenSubMenu(null)}
                onClick={() => {
                  closeAllMenus();
                  onSaveCurrent();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <Save className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>{isSaving ? 'Saving...' : 'Save'}</span>
                </span>
                {kbdBadge(shortcutFor('file.save'))}
              </button>

              <button
                type="button"
                disabled={!canSaveAsCurrentFile}
                onMouseEnter={() => setOpenSubMenu(null)}
                onClick={() => {
                  closeAllMenus();
                  onSaveAs();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <SaveAll className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Save As...</span>
                </span>
                {kbdBadge(shortcutFor('file.saveAs'))}
              </button>

              <button
                type="button"
                disabled={!canSaveAllFiles}
                onMouseEnter={() => setOpenSubMenu(null)}
                onClick={() => {
                  closeAllMenus();
                  onSaveAll();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Save All</span>
                </span>
                <span className="flex items-center gap-1.5">
                  {dirtyFilesCount > 0 && !isReadOnly && (
                    <span className="px-1.5 py-0.2 rounded-full bg-blue-600 text-white font-semibold text-[10px]">
                      {dirtyFilesCount}
                    </span>
                  )}
                  {kbdBadge(shortcutFor('file.saveAll'))}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Edit Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleMenu('edit')}
            onMouseEnter={() => handleHoverSwitch('edit')}
            className={menuButtonClass('edit')}
          >
            Edit
          </button>

          {openMenu === 'edit' && (
            <div className="absolute left-0 top-full mt-0.5 w-60 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#1f1f23] shadow-xl py-1 z-50">
              <button
                type="button"
                disabled={!canModifyText}
                onClick={() => {
                  closeAllMenus();
                  onEditAction('undo');
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <Undo2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Undo</span>
                </span>
                {kbdBadge(shortcutFor('edit.undo'))}
              </button>

              <button
                type="button"
                disabled={!canModifyText}
                onClick={() => {
                  closeAllMenus();
                  onEditAction('redo');
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <Redo2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Redo</span>
                </span>
                {kbdBadge(shortcutFor('edit.redo'))}
              </button>

              <div className="my-1 border-t border-slate-200 dark:border-zinc-700/80" />

              <button
                type="button"
                disabled={!canModifyText}
                onClick={() => {
                  closeAllMenus();
                  onEditAction('cut');
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <Scissors className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                  <span>Cut</span>
                </span>
                {kbdBadge(shortcutFor('edit.cut'))}
              </button>

              <button
                type="button"
                disabled={!hasActiveTextEditor}
                onClick={() => {
                  closeAllMenus();
                  onEditAction('copy');
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <Copy className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Copy</span>
                </span>
                {kbdBadge(shortcutFor('edit.copy'))}
              </button>

              <button
                type="button"
                disabled={!canModifyText}
                onClick={() => {
                  closeAllMenus();
                  onEditAction('paste');
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <ClipboardPaste className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Paste</span>
                </span>
                {kbdBadge(shortcutFor('edit.paste'))}
              </button>

              <div className="my-1 border-t border-slate-200 dark:border-zinc-700/80" />

              <button
                type="button"
                disabled={!hasActiveTextEditor}
                onClick={() => {
                  closeAllMenus();
                  onEditAction('selectAll');
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <TextSelect className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Select All</span>
                </span>
                {kbdBadge(shortcutFor('edit.selectAll'))}
              </button>

              <button
                type="button"
                disabled={!hasActiveTextEditor}
                onClick={() => {
                  closeAllMenus();
                  onEditAction('invertSelection');
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <Contrast className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Invert Selection</span>
                </span>
                {kbdBadge(shortcutFor('edit.invertSelection'))}
              </button>

              <div className="my-1 border-t border-slate-200 dark:border-zinc-700/80" />

              <button
                type="button"
                onClick={() => {
                  closeAllMenus();
                  onOpenPreferences();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Preferences</span>
                </span>
                {kbdBadge(shortcutFor('edit.preferences'))}
              </button>
            </div>
          )}
        </div>

        {/* View Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleMenu('view')}
            onMouseEnter={() => handleHoverSwitch('view')}
            className={menuButtonClass('view')}
          >
            View
          </button>

          {openMenu === 'view' && (
            <div className="absolute left-0 top-full mt-0.5 w-64 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#1f1f23] shadow-xl py-1 z-50">
              <button
                type="button"
                onMouseEnter={() => setOpenSubMenu(null)}
                onClick={() => {
                  closeAllMenus();
                  onRefreshView();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Refresh</span>
                </span>
                {kbdBadge(shortcutFor('view.refresh'))}
              </button>

              <div className="my-1 border-t border-slate-200 dark:border-zinc-700/80" />

              <button
                type="button"
                onMouseEnter={() => setOpenSubMenu(null)}
                onClick={() => {
                  closeAllMenus();
                  onToggleSidebar();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <PanelLeft className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Primary Side Bar</span>
                </span>
                <span className="flex items-center gap-2">
                  {kbdBadge(shortcutFor('view.toggleSidebar'))}
                  {sidebarOpen && <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
                </span>
              </button>

              <button
                type="button"
                onMouseEnter={() => setOpenSubMenu(null)}
                onClick={() => {
                  closeAllMenus();
                  onOpenSearch();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <FileSearch className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Search Workspace...</span>
                </span>
                {kbdBadge(shortcutFor('view.searchWorkspace'))}
              </button>

              <div className="my-1 border-t border-slate-200 dark:border-zinc-700/80" />

              <button
                type="button"
                onMouseEnter={() => setOpenSubMenu(null)}
                onClick={() => {
                  closeAllMenus();
                  onToggleWordWrap();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <WrapText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Word Wrap</span>
                </span>
                <span className="flex items-center gap-2">
                  {kbdBadge(shortcutFor('view.toggleWordWrap'))}
                  {wordWrap && <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
                </span>
              </button>

              <button
                type="button"
                onMouseEnter={() => setOpenSubMenu(null)}
                onClick={() => {
                  closeAllMenus();
                  onToggleMinimap();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <MapIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Minimap</span>
                </span>
                <span className="flex items-center gap-2">
                  {kbdBadge(shortcutFor('view.toggleMinimap'))}
                  {minimap && <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
                </span>
              </button>

              <div className="my-1 border-t border-slate-200 dark:border-zinc-700/80" />

              {/* View -> Shortcuts > submenu */}
              <div
                className="relative"
                onMouseEnter={() => setOpenSubMenu('view-shortcuts')}
              >
                <button
                  type="button"
                  onClick={() =>
                    setOpenSubMenu(prev =>
                      prev === 'view-shortcuts' ? null : 'view-shortcuts'
                    )
                  }
                  className={`${itemClass} ${
                    openSubMenu === 'view-shortcuts'
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : ''
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Keyboard className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Shortcuts</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500" />
                </button>

                {openSubMenu === 'view-shortcuts' && (
                  <div className="absolute left-full top-0 ml-0.5 w-60 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#1f1f23] shadow-xl py-1 z-50">
                    <button
                      type="button"
                      onClick={() => {
                        closeAllMenus();
                        onOpenSystemShortcuts();
                      }}
                      className={itemClass}
                    >
                      <span className="flex items-center gap-2">
                        <Keyboard className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span>System shortcuts</span>
                      </span>
                      {kbdBadge(shortcutFor('view.systemShortcuts'))}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        closeAllMenus();
                        onOpenCustomShortcuts();
                      }}
                      className={itemClass}
                    >
                      <span className="flex items-center gap-2">
                        <Sliders className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Custom shortcuts</span>
                      </span>
                      {kbdBadge(shortcutFor('view.customShortcuts'))}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Go Menu (activated by Alt+G) */}
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleMenu('go')}
            onMouseEnter={() => handleHoverSwitch('go')}
            className={menuButtonClass('go')}
            title="Go menu (Alt+G)"
          >
            Go
          </button>

          {openMenu === 'go' && (
            <div
              role="menu"
              aria-label="Go menu"
              className="absolute left-0 top-full mt-0.5 w-64 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#1f1f23] shadow-xl py-1 z-50"
            >
              {goMenuItems.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onMouseEnter={() => {
                    if (!item.disabled) setGoHighlightIndex(idx);
                  }}
                  onClick={() => {
                    closeAllMenus();
                    item.action();
                  }}
                  className={`${itemClass} ${
                    !item.disabled && goHighlightIndex === idx
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : ''
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {kbdBadge(shortcutFor(item.id))}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Bridge Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleMenu('bridge')}
            onMouseEnter={() => handleHoverSwitch('bridge')}
            className={menuButtonClass('bridge')}
          >
            Bridge
          </button>

          {openMenu === 'bridge' && (
            <div className="absolute left-0 top-full mt-0.5 w-60 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#1f1f23] shadow-xl py-1 z-50">
              <button
                type="button"
                onClick={() => {
                  closeAllMenus();
                  onOpenBridgeStatus();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <Radio className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Status</span>
                </span>
                {kbdBadge(shortcutFor('bridge.status'))}
              </button>
              <button
                type="button"
                onClick={() => {
                  closeAllMenus();
                  onOpenBridgeDebugger();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <Bug className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Show Interactions Log</span>
                </span>
                {kbdBadge(shortcutFor('bridge.interactionsLog'))}
              </button>
            </div>
          )}
        </div>

        {/* Help Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleMenu('help')}
            onMouseEnter={() => handleHoverSwitch('help')}
            className={menuButtonClass('help')}
          >
            Help
          </button>

          {openMenu === 'help' && (
            <div className="absolute left-0 top-full mt-0.5 w-60 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#1f1f23] shadow-xl py-1 z-50">
              <button
                type="button"
                onClick={() => {
                  closeAllMenus();
                  onOpenBridgeDocs();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Bridge Documentation</span>
                </span>
                {kbdBadge(shortcutFor('help.bridgeDocs'))}
              </button>

              <div className="my-1 border-t border-slate-200 dark:border-zinc-700/80" />

              <button
                type="button"
                onClick={() => {
                  closeAllMenus();
                  onOpenAbout();
                }}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <Info className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>About</span>
                </span>
                {kbdBadge(shortcutFor('help.about'))}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Centered VS Code-Style Command Palette Bar */}
      <div className="flex items-center justify-center min-w-0 px-2">
        <button
          type="button"
          onClick={() => {
            closeAllMenus();
            onOpenCommandPalette();
          }}
          title={`Open Command Palette (${shortcutFor('view.commandPalette') || 'F1'})`}
          className="w-full max-w-md h-6 px-3 rounded-md bg-white dark:bg-[#1e1e23] hover:bg-slate-50 dark:hover:bg-[#25252b] border border-slate-300 dark:border-zinc-700/80 hover:border-blue-500/70 text-slate-600 dark:text-zinc-400 flex items-center justify-between gap-2 text-[11.5px] transition shadow-2xs"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="truncate font-medium text-slate-700 dark:text-zinc-300">
              {workspaceName}
            </span>
            <span className="hidden sm:inline text-slate-400 dark:text-zinc-500 truncate">
              — Command Palette
            </span>
          </span>
          <kbd className="hidden md:inline-block text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-500 dark:text-zinc-400 shrink-0">
            {shortcutFor('view.commandPalette') || 'F1'}
          </kbd>
        </button>
      </div>

      {/* Right spacer to keep Command Palette balanced */}
      <div className="hidden lg:block w-36 shrink-0" aria-hidden="true" />
    </nav>
  );
};
