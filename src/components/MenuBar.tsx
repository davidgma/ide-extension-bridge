/**
 * Always-Visible Standardised Top Main Menu Bar for Monarch IDE.
 *
 * Driven by `menuBarModel` to provide consistent File, Edit, View, Go, Bridge, and Help menus,
 * hover/click/keyboard-navigable nested submenus (`ArrowUp`, `ArrowDown`, `ArrowLeft`,
 * `ArrowRight`, `Enter`, `Escape`), dynamic shortcut labels via `shortcutEngine`, and an
 * active-only outside-click listener that never fires when all menus are closed.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - WAI-ARIA Menu & Menubar Pattern: https://www.w3.org/WAI/ARIA/apg/patterns/menubar/
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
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
import {
  EditorMenuAction,
  MenuActionDescriptor,
  MenuIconKey,
  SubMenuKey,
  TopMenuKey,
  menuBarModel,
} from '../core/MenuBarModel';

export type { TopMenuKey, EditorMenuAction };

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

/** Renders the icon associated with a menu descriptor */
const renderMenuIcon = (icon: MenuIconKey, colorClass = '') => {
  const cls = `w-3.5 h-3.5 shrink-0 ${colorClass}`;
  switch (icon) {
    case 'file-plus':
      return <FilePlus className={cls} />;
    case 'file-text':
      return <FileText className={cls} />;
    case 'file-code':
      return <FileCode className={cls} />;
    case 'x':
      return <X className={cls} />;
    case 'x-circle':
      return <XCircle className={cls} />;
    case 'rotate-ccw':
      return <RotateCcw className={cls} />;
    case 'folder-open':
      return <FolderOpen className={cls} />;
    case 'search':
      return <Search className={cls} />;
    case 'hard-drive':
      return <HardDrive className={cls} />;
    case 'save':
      return <Save className={cls} />;
    case 'save-all':
      return <SaveAll className={cls} />;
    case 'cloud':
      return <Cloud className={cls} />;
    case 'undo':
      return <Undo2 className={cls} />;
    case 'redo':
      return <Redo2 className={cls} />;
    case 'scissors':
      return <Scissors className={cls} />;
    case 'copy':
      return <Copy className={cls} />;
    case 'paste':
      return <ClipboardPaste className={cls} />;
    case 'text-select':
      return <TextSelect className={cls} />;
    case 'contrast':
      return <Contrast className={cls} />;
    case 'sliders-horizontal':
      return <SlidersHorizontal className={cls} />;
    case 'refresh-cw':
      return <RefreshCw className={cls} />;
    case 'panel-left':
      return <PanelLeft className={cls} />;
    case 'file-search':
      return <FileSearch className={cls} />;
    case 'wrap-text':
      return <WrapText className={cls} />;
    case 'map':
      return <MapIcon className={cls} />;
    case 'keyboard':
      return <Keyboard className={cls} />;
    case 'sliders':
      return <Sliders className={cls} />;
    case 'arrow-down':
      return <ArrowDown className={cls} />;
    case 'arrow-up':
      return <ArrowUp className={cls} />;
    case 'arrow-down-to-line':
      return <ArrowDownToLine className={cls} />;
    case 'arrow-up-to-line':
      return <ArrowUpToLine className={cls} />;
    case 'hash':
      return <Hash className={cls} />;
    case 'radio':
      return <Radio className={cls} />;
    case 'bug':
      return <Bug className={cls} />;
    case 'book-open':
      return <BookOpen className={cls} />;
    case 'info':
      return <Info className={cls} />;
    case 'status-dot-connected':
      return <span className="w-2 h-2 rounded-full shrink-0 bg-emerald-500 dark:bg-emerald-400" />;
    case 'status-dot-offline':
      return <span className="w-2 h-2 rounded-full shrink-0 bg-slate-300 dark:bg-zinc-600" />;
  }
};

export const MenuBar: React.FC<MenuBarProps> = props => {
  const {
    workspaceName,
    customShortcuts,
    openMenu: controlledOpenMenu,
    onOpenMenuChange,
    onOpenCommandPalette,
  } = props;

  const [internalOpenMenu, setInternalOpenMenu] = useState<TopMenuKey | null>(null);
  const openMenu = controlledOpenMenu !== undefined ? controlledOpenMenu : internalOpenMenu;

  const setOpenMenu = useCallback(
    (next: TopMenuKey | null) => {
      if (controlledOpenMenu === undefined) {
        setInternalOpenMenu(next);
      }
      onOpenMenuChange?.(next);
    },
    [controlledOpenMenu, onOpenMenuChange]
  );

  const [openSubMenu, setOpenSubMenu] = useState<SubMenuKey | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [subHighlightedIndex, setSubHighlightedIndex] = useState<number>(-1);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  const menus = useMemo(() => menuBarModel.buildMenus(props), [props]);
  const activeMenuDef = useMemo(
    () => (openMenu ? menus.find(m => m.key === openMenu) ?? null : null),
    [menus, openMenu]
  );

  const closeAllMenus = useCallback(() => {
    setOpenSubMenu(null);
    setHighlightedIndex(-1);
    setSubHighlightedIndex(-1);
    setOpenMenu(null);
  }, [setOpenMenu]);

  // Clear submenu state and initialize keyboard highlight whenever openMenu transitions
  useEffect(() => {
    setOpenSubMenu(null);
    setSubHighlightedIndex(-1);
    if (!openMenu) {
      setHighlightedIndex(-1);
      return;
    }
    const def = menus.find(m => m.key === openMenu);
    setHighlightedIndex(def ? menuBarModel.getFirstFocusableIndex(def.items) : -1);
    // Reset only when switching top-level menus, not when item disabled flags refresh
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openMenu]);

  // Attach global outside-click and keyboard navigation listeners ONLY while a menu is open
  useEffect(() => {
    if (!openMenu || !activeMenuDef) return;

    const handleOutsideClick = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        closeAllMenus();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (openSubMenu) {
          setOpenSubMenu(null);
          setSubHighlightedIndex(-1);
        } else {
          closeAllMenus();
        }
        return;
      }

      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;

      // Active nested submenu keyboard navigation
      if (openSubMenu) {
        const subEntry = activeMenuDef.items.find(
          item => item.kind === 'submenu' && item.id === openSubMenu
        );
        if (subEntry && subEntry.kind === 'submenu') {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            e.stopPropagation();
            const dir = e.key === 'ArrowDown' ? 1 : -1;
            setSubHighlightedIndex(prev =>
              menuBarModel.getStepFocusableIndex(subEntry.items, prev, dir)
            );
            return;
          }
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            e.stopPropagation();
            setOpenSubMenu(null);
            setSubHighlightedIndex(-1);
            return;
          }
          if (e.key === 'Enter' && subHighlightedIndex >= 0) {
            const target = subEntry.items[subHighlightedIndex];
            if (target && !target.disabled) {
              e.preventDefault();
              e.stopPropagation();
              closeAllMenus();
              target.action();
            }
            return;
          }
        }
      }

      // Top-level dropdown menu keyboard navigation
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        setHighlightedIndex(prev =>
          menuBarModel.getStepFocusableIndex(activeMenuDef.items, prev, dir)
        );
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        const currentEntry = highlightedIndex >= 0 ? activeMenuDef.items[highlightedIndex] : null;
        if (currentEntry && currentEntry.kind === 'submenu') {
          setOpenSubMenu(currentEntry.id);
          setSubHighlightedIndex(menuBarModel.getFirstFocusableIndex(currentEntry.items));
        } else {
          setOpenMenu(menuBarModel.getAdjacentTopMenu(openMenu, 1));
        }
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        setOpenMenu(menuBarModel.getAdjacentTopMenu(openMenu, -1));
        return;
      }

      if (e.key === 'Enter' && highlightedIndex >= 0) {
        const entry = activeMenuDef.items[highlightedIndex];
        if (!entry || entry.kind === 'separator') return;
        e.preventDefault();
        e.stopPropagation();

        if (entry.kind === 'submenu') {
          setOpenSubMenu(entry.id);
          setSubHighlightedIndex(menuBarModel.getFirstFocusableIndex(entry.items));
        } else if (!entry.disabled) {
          closeAllMenus();
          entry.action();
        }
      }
    };

    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [
    openMenu,
    activeMenuDef,
    openSubMenu,
    highlightedIndex,
    subHighlightedIndex,
    closeAllMenus,
    setOpenMenu,
  ]);

  const toggleMenu = (key: TopMenuKey) => {
    setOpenSubMenu(null);
    setOpenMenu(openMenu === key ? null : key);
  };

  const handleHoverSwitch = (key: TopMenuKey) => {
    if (openMenu && openMenu !== key) {
      setOpenSubMenu(null);
      setOpenMenu(key);
    }
  };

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

  const renderActionRow = (
    item: MenuActionDescriptor,
    isHighlighted: boolean,
    onHover: () => void
  ) => {
    const highlightClass =
      !item.disabled && isHighlighted
        ? item.danger
          ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
          : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
        : '';

    return (
      <button
        key={item.id}
        type="button"
        role="menuitem"
        disabled={item.disabled}
        title={item.title}
        onMouseEnter={onHover}
        onClick={() => {
          closeAllMenus();
          item.action();
        }}
        className={`${item.danger ? dangerItemClass : itemClass} ${highlightClass}`}
      >
        <span className="flex items-center gap-2">
          {renderMenuIcon(item.icon, item.iconColorClass)}
          <span>{item.label}</span>
        </span>
        {(item.badgeText || item.shortcutLabel || item.checked) && (
          <span className="flex items-center gap-1.5 shrink-0">
            {item.badgeText &&
              (item.badgePill ? (
                <span className="px-1.5 py-0.2 rounded-full bg-blue-600 text-white font-semibold text-[10px]">
                  {item.badgeText}
                </span>
              ) : (
                <span className="text-[10px] font-mono text-slate-400 dark:text-zinc-500">
                  {item.badgeText}
                </span>
              ))}
            {item.shortcutLabel && (
              <kbd className="text-[10px] font-mono text-slate-400 dark:text-zinc-500 shrink-0">
                {item.shortcutLabel}
              </kbd>
            )}
            {item.checked && (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
          </span>
        )}
      </button>
    );
  };

  const commandPaletteShortcut =
    menuBarModel.getShortcutLabel('view.commandPalette', customShortcuts) || 'F1';

  return (
    <nav
      ref={menuContainerRef}
      aria-label="Main menu"
      className="h-9 bg-slate-100 dark:bg-[#141417] border-b border-slate-200 dark:border-zinc-800 px-2 grid grid-cols-[auto_1fr_auto] items-center gap-3 text-xs text-slate-700 dark:text-zinc-300 select-auto z-40 shrink-0"
    >
      <div role="menubar" aria-label="Application menus" className="flex items-center gap-0.5 shrink-0">
        {menus.map(menuDef => {
          const isOpen = openMenu === menuDef.key;
          return (
            <div key={menuDef.key} className="relative">
              <button
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={isOpen}
                title={menuDef.title}
                onClick={() => toggleMenu(menuDef.key)}
                onMouseEnter={() => handleHoverSwitch(menuDef.key)}
                className={menuButtonClass(menuDef.key)}
              >
                {menuDef.label}
              </button>

              {isOpen && (
                <div
                  role="menu"
                  aria-label={`${menuDef.label} menu`}
                  className={`absolute left-0 top-full mt-0.5 ${menuDef.widthClass} rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#1f1f23] shadow-xl py-1 z-50`}
                >
                  {menuDef.items.map((entry, idx) => {
                    if (entry.kind === 'separator') {
                      return (
                        <div
                          key={entry.id}
                          role="separator"
                          className="my-1 border-t border-slate-200 dark:border-zinc-700/80"
                        />
                      );
                    }

                    if (entry.kind === 'submenu') {
                      const isSubOpen = openSubMenu === entry.id;
                      const isRowHighlighted = highlightedIndex === idx || isSubOpen;

                      return (
                        <div
                          key={entry.id}
                          className="relative"
                          onMouseEnter={() => {
                            setHighlightedIndex(idx);
                            setOpenSubMenu(entry.id);
                            setSubHighlightedIndex(-1);
                          }}
                        >
                          <button
                            type="button"
                            role="menuitem"
                            aria-haspopup="menu"
                            aria-expanded={isSubOpen}
                            onClick={() => {
                              setHighlightedIndex(idx);
                              setOpenSubMenu(prev => (prev === entry.id ? null : entry.id));
                              setSubHighlightedIndex(-1);
                            }}
                            className={`${itemClass} ${
                              isRowHighlighted
                                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                                : ''
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              {renderMenuIcon(entry.icon, entry.iconColorClass)}
                              <span>{entry.label}</span>
                            </span>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 shrink-0" />
                          </button>

                          {isSubOpen && (
                            <div
                              role="menu"
                              aria-label={`${entry.label} submenu`}
                              className="absolute left-full top-0 ml-0.5 w-60 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#1f1f23] shadow-xl py-1 z-50"
                            >
                              {entry.items.map((subItem, subIdx) =>
                                renderActionRow(subItem, subHighlightedIndex === subIdx, () => {
                                  if (!subItem.disabled) {
                                    setSubHighlightedIndex(subIdx);
                                  }
                                })
                              )}
                            </div>
                          )}
                        </div>
                      );
                    }

                    return renderActionRow(entry, highlightedIndex === idx, () => {
                      setOpenSubMenu(null);
                      setSubHighlightedIndex(-1);
                      if (!entry.disabled) {
                        setHighlightedIndex(idx);
                      }
                    });
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Centered VS Code-Style Command Palette Bar */}
      <div className="flex items-center justify-center min-w-0 px-2">
        <button
          type="button"
          onClick={() => {
            closeAllMenus();
            onOpenCommandPalette();
          }}
          title={`Open Command Palette (${commandPaletteShortcut})`}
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
            {commandPaletteShortcut}
          </kbd>
        </button>
      </div>

      {/* Right spacer to keep Command Palette balanced */}
      <div className="hidden lg:block w-36 shrink-0" aria-hidden="true" />
    </nav>
  );
};
