/**
 * Encapsulated Top Main Menu Model & Keyboard Traversal Engine for Monarch IDE.
 *
 * Centralizes menu structure, enabled/disabled guards, shortcut label resolution (via
 * `shortcutEngine`), and circular keyboard navigation helpers for all six top-level menus
 * (`File`, `Edit`, `View`, `Go`, `Bridge`, `Help`) and their nested flyout submenus.
 *
 * Official Documentation:
 * - WAI-ARIA Menu & Menubar Pattern: https://www.w3.org/WAI/ARIA/apg/patterns/menubar/
 * - TypeScript Discriminated Unions: https://www.typescriptlang.org/docs/handbook/2/narrowing.html#discriminated-unions
 */

import { CloudProvider, H2DriveStatus } from '../types/ide';
import { ShortcutCommandId } from '../data/shortcutCommands';
import { shortcutEngine } from './ShortcutEngine';

export type TopMenuKey = 'file' | 'edit' | 'view' | 'go' | 'bridge' | 'help';
export type SubMenuKey = 'file-new' | 'file-open-drive' | 'view-shortcuts';

export type EditorMenuAction =
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'selectAll'
  | 'invertSelection';

export type MenuIconKey =
  | 'file-plus'
  | 'file-text'
  | 'file-code'
  | 'x'
  | 'x-circle'
  | 'rotate-ccw'
  | 'folder-open'
  | 'search'
  | 'hard-drive'
  | 'save'
  | 'save-all'
  | 'cloud'
  | 'undo'
  | 'redo'
  | 'scissors'
  | 'copy'
  | 'paste'
  | 'text-select'
  | 'contrast'
  | 'sliders-horizontal'
  | 'refresh-cw'
  | 'panel-left'
  | 'file-search'
  | 'wrap-text'
  | 'map'
  | 'keyboard'
  | 'sliders'
  | 'arrow-down'
  | 'arrow-up'
  | 'arrow-down-to-line'
  | 'arrow-up-to-line'
  | 'hash'
  | 'radio'
  | 'bug'
  | 'book-open'
  | 'info'
  | 'status-dot-connected'
  | 'status-dot-offline';

export interface MenuActionDescriptor {
  kind: 'action';
  id: string;
  label: string;
  icon: MenuIconKey;
  iconColorClass?: string;
  shortcutLabel?: string;
  disabled?: boolean;
  danger?: boolean;
  checked?: boolean;
  badgeText?: string;
  badgePill?: boolean;
  title?: string;
  action: () => void;
}

export interface MenuSubMenuDescriptor {
  kind: 'submenu';
  id: SubMenuKey;
  label: string;
  icon: MenuIconKey;
  iconColorClass?: string;
  items: MenuActionDescriptor[];
}

export interface MenuSeparatorDescriptor {
  kind: 'separator';
  id: string;
}

export type MenuEntryDescriptor =
  | MenuActionDescriptor
  | MenuSubMenuDescriptor
  | MenuSeparatorDescriptor;

export interface TopMenuDefinition {
  key: TopMenuKey;
  label: string;
  title?: string;
  widthClass: string;
  items: MenuEntryDescriptor[];
}

export interface MenuBarContext {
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

/**
 * Encapsulated menu model builder and keyboard navigation engine for the IDE top menu bar.
 */
export class MenuBarModel {
  public readonly topMenuOrder: readonly TopMenuKey[] = [
    'file',
    'edit',
    'view',
    'go',
    'bridge',
    'help',
  ];

  /** Returns the effective primary shortcut string for a command ID */
  public getShortcutLabel(
    commandId: ShortcutCommandId,
    customShortcuts: Record<string, string>
  ): string {
    return shortcutEngine.getEffectivePrimaryShortcut(commandId, customShortcuts);
  }

  /** Returns the next or previous top-level menu key in circular order */
  public getAdjacentTopMenu(current: TopMenuKey, direction: 1 | -1): TopMenuKey {
    const idx = this.topMenuOrder.indexOf(current);
    if (idx === -1) return this.topMenuOrder[0];
    const nextIdx = (idx + direction + this.topMenuOrder.length) % this.topMenuOrder.length;
    return this.topMenuOrder[nextIdx];
  }

  /** Checks whether a menu entry can receive keyboard highlight focus */
  public isEntryFocusable(entry: MenuEntryDescriptor): boolean {
    if (entry.kind === 'separator') return false;
    if (entry.kind === 'action' && entry.disabled) return false;
    return true;
  }

  /** Returns the index of the first enabled/focusable entry in a menu list, or -1 */
  public getFirstFocusableIndex(entries: ReadonlyArray<MenuEntryDescriptor>): number {
    return entries.findIndex(entry => this.isEntryFocusable(entry));
  }

  /** Steps forward (+1) or backward (-1) across focusable menu entries with wrap-around */
  public getStepFocusableIndex(
    entries: ReadonlyArray<MenuEntryDescriptor>,
    currentIndex: number,
    direction: 1 | -1
  ): number {
    const focusableIndices: number[] = [];
    for (let i = 0; i < entries.length; i++) {
      if (this.isEntryFocusable(entries[i])) {
        focusableIndices.push(i);
      }
    }
    if (focusableIndices.length === 0) return -1;

    const currentPos = focusableIndices.indexOf(currentIndex);
    if (currentPos === -1) {
      return direction === 1
        ? focusableIndices[0]
        : focusableIndices[focusableIndices.length - 1];
    }
    const nextPos = (currentPos + direction + focusableIndices.length) % focusableIndices.length;
    return focusableIndices[nextPos];
  }

  /** Builds all six top-level menu definitions from live IDE state and callbacks */
  public buildMenus(ctx: MenuBarContext): TopMenuDefinition[] {
    const shortcutFor = (id: ShortcutCommandId) =>
      this.getShortcutLabel(id, ctx.customShortcuts);

    const canSaveCurrentFile =
      ctx.hasActiveFile &&
      ctx.isActiveFileLoaded &&
      !ctx.isSaving &&
      (ctx.isActiveFileUntitled || (!ctx.isReadOnly && ctx.canSave));
    const canSaveAsCurrentFile = ctx.hasActiveFile && ctx.isActiveFileLoaded && !ctx.isSaving;
    const canSaveAllFiles =
      ctx.dirtyFilesCount > 0 && !ctx.isSaving && !ctx.isReadOnly && ctx.canSave;
    const canModifyText = ctx.hasActiveTextEditor && !ctx.isReadOnly;
    const canSwitchTabs = ctx.openTabsCount > 1;

    return [
      {
        key: 'file',
        label: 'File',
        widthClass: 'w-64',
        items: [
          {
            kind: 'submenu',
            id: 'file-new',
            label: 'New',
            icon: 'file-plus',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            items: [
              {
                kind: 'action',
                id: 'file.newText',
                label: 'Text file',
                icon: 'file-text',
                iconColorClass: 'text-blue-600 dark:text-blue-400',
                shortcutLabel: shortcutFor('file.newText'),
                action: ctx.onNewTextFile,
              },
              {
                kind: 'action',
                id: 'file.newMarkdown',
                label: 'Markdown file',
                icon: 'file-code',
                iconColorClass: 'text-emerald-600 dark:text-emerald-400',
                shortcutLabel: shortcutFor('file.newMarkdown'),
                action: ctx.onNewMarkdownFile,
              },
            ],
          },
          {
            kind: 'action',
            id: 'file.newTab',
            label: 'New tab',
            icon: 'file-plus',
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            shortcutLabel: shortcutFor('file.newTab'),
            action: ctx.onNewTab,
          },
          {
            kind: 'action',
            id: 'file.closeTab',
            label: 'Close tab',
            icon: 'x',
            iconColorClass: 'text-red-600 dark:text-red-400',
            shortcutLabel: shortcutFor('file.closeTab'),
            disabled: !ctx.hasActiveTab,
            danger: true,
            title: 'Close active tab (also Alt+T W)',
            action: ctx.onCloseActiveTab,
          },
          {
            kind: 'action',
            id: 'file.closeAllTabs',
            label: 'Close all tabs',
            icon: 'x-circle',
            iconColorClass: 'text-red-600 dark:text-red-400',
            shortcutLabel: shortcutFor('file.closeAllTabs'),
            badgeText: ctx.openTabsCount > 0 ? `(${ctx.openTabsCount})` : undefined,
            disabled: ctx.openTabsCount === 0,
            danger: true,
            title: 'Close all open tabs (also Alt+T Q)',
            action: ctx.onCloseAllTabs,
          },
          {
            kind: 'action',
            id: 'file.undoCloseTab',
            label: 'Undo close tab',
            icon: 'rotate-ccw',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('file.undoCloseTab'),
            disabled: ctx.closedTabsCount === 0,
            action: ctx.onUndoCloseTab,
          },
          { kind: 'separator', id: 'file-sep-1' },
          {
            kind: 'action',
            id: 'file.open',
            label: 'Open...',
            icon: 'folder-open',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('file.open'),
            action: ctx.onOpenCloudFileModal,
          },
          {
            kind: 'action',
            id: 'file.quickOpen',
            label: 'Quick Open...',
            icon: 'search',
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            shortcutLabel: shortcutFor('file.quickOpen'),
            action: ctx.onOpenQuickOpen,
          },
          {
            kind: 'submenu',
            id: 'file-open-drive',
            label: 'Open Drive',
            icon: 'hard-drive',
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            items: STANDARD_DRIVES.map(drive => {
              const driveInfo = ctx.drives?.[drive.key];
              const isConnected = ctx.isBridgeConnected && Boolean(driveInfo?.connected);
              return {
                kind: 'action' as const,
                id: drive.commandId,
                label: drive.label,
                icon: isConnected ? 'status-dot-connected' : 'status-dot-offline',
                shortcutLabel: shortcutFor(drive.commandId),
                title: isConnected
                  ? `Switch Explorer to ${drive.label}`
                  : `${drive.label} (${ctx.isBridgeConnected ? 'not connected' : 'bridge offline'})`,
                action: () => ctx.onOpenDrive(drive.key),
              };
            }),
          },
          { kind: 'separator', id: 'file-sep-2' },
          {
            kind: 'action',
            id: 'file.save',
            label: ctx.isSaving ? 'Saving...' : 'Save',
            icon: 'save',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('file.save'),
            disabled: !canSaveCurrentFile,
            action: ctx.onSaveCurrent,
          },
          {
            kind: 'action',
            id: 'file.saveAs',
            label: 'Save As...',
            icon: 'save-all',
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            shortcutLabel: shortcutFor('file.saveAs'),
            disabled: !canSaveAsCurrentFile,
            action: ctx.onSaveAs,
          },
          {
            kind: 'action',
            id: 'file.saveAll',
            label: 'Save All',
            icon: 'cloud',
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            shortcutLabel: shortcutFor('file.saveAll'),
            badgeText:
              ctx.dirtyFilesCount > 0 && !ctx.isReadOnly ? String(ctx.dirtyFilesCount) : undefined,
            badgePill: true,
            disabled: !canSaveAllFiles,
            action: ctx.onSaveAll,
          },
        ],
      },
      {
        key: 'edit',
        label: 'Edit',
        widthClass: 'w-60',
        items: [
          {
            kind: 'action',
            id: 'edit.undo',
            label: 'Undo',
            icon: 'undo',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('edit.undo'),
            disabled: !canModifyText,
            action: () => ctx.onEditAction('undo'),
          },
          {
            kind: 'action',
            id: 'edit.redo',
            label: 'Redo',
            icon: 'redo',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('edit.redo'),
            disabled: !canModifyText,
            action: () => ctx.onEditAction('redo'),
          },
          { kind: 'separator', id: 'edit-sep-1' },
          {
            kind: 'action',
            id: 'edit.cut',
            label: 'Cut',
            icon: 'scissors',
            iconColorClass: 'text-red-600 dark:text-red-400',
            shortcutLabel: shortcutFor('edit.cut'),
            disabled: !canModifyText,
            action: () => ctx.onEditAction('cut'),
          },
          {
            kind: 'action',
            id: 'edit.copy',
            label: 'Copy',
            icon: 'copy',
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            shortcutLabel: shortcutFor('edit.copy'),
            disabled: !ctx.hasActiveTextEditor,
            action: () => ctx.onEditAction('copy'),
          },
          {
            kind: 'action',
            id: 'edit.paste',
            label: 'Paste',
            icon: 'paste',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('edit.paste'),
            disabled: !canModifyText,
            action: () => ctx.onEditAction('paste'),
          },
          { kind: 'separator', id: 'edit-sep-2' },
          {
            kind: 'action',
            id: 'edit.selectAll',
            label: 'Select All',
            icon: 'text-select',
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            shortcutLabel: shortcutFor('edit.selectAll'),
            disabled: !ctx.hasActiveTextEditor,
            action: () => ctx.onEditAction('selectAll'),
          },
          {
            kind: 'action',
            id: 'edit.invertSelection',
            label: 'Invert Selection',
            icon: 'contrast',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('edit.invertSelection'),
            disabled: !ctx.hasActiveTextEditor,
            action: () => ctx.onEditAction('invertSelection'),
          },
          { kind: 'separator', id: 'edit-sep-3' },
          {
            kind: 'action',
            id: 'edit.preferences',
            label: 'Preferences',
            icon: 'sliders-horizontal',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('edit.preferences'),
            action: ctx.onOpenPreferences,
          },
        ],
      },
      {
        key: 'view',
        label: 'View',
        widthClass: 'w-64',
        items: [
          {
            kind: 'action',
            id: 'view.refresh',
            label: 'Refresh',
            icon: 'refresh-cw',
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            shortcutLabel: shortcutFor('view.refresh'),
            action: ctx.onRefreshView,
          },
          { kind: 'separator', id: 'view-sep-1' },
          {
            kind: 'action',
            id: 'view.toggleSidebar',
            label: 'Primary Side Bar',
            icon: 'panel-left',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('view.toggleSidebar'),
            checked: ctx.sidebarOpen,
            action: ctx.onToggleSidebar,
          },
          {
            kind: 'action',
            id: 'view.searchWorkspace',
            label: 'Search Workspace...',
            icon: 'file-search',
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            shortcutLabel: shortcutFor('view.searchWorkspace'),
            action: ctx.onOpenSearch,
          },
          { kind: 'separator', id: 'view-sep-2' },
          {
            kind: 'action',
            id: 'view.toggleWordWrap',
            label: 'Word Wrap',
            icon: 'wrap-text',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('view.toggleWordWrap'),
            checked: ctx.wordWrap,
            action: ctx.onToggleWordWrap,
          },
          {
            kind: 'action',
            id: 'view.toggleMinimap',
            label: 'Minimap',
            icon: 'map',
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            shortcutLabel: shortcutFor('view.toggleMinimap'),
            checked: ctx.minimap,
            action: ctx.onToggleMinimap,
          },
          { kind: 'separator', id: 'view-sep-3' },
          {
            kind: 'submenu',
            id: 'view-shortcuts',
            label: 'Shortcuts',
            icon: 'keyboard',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            items: [
              {
                kind: 'action',
                id: 'view.systemShortcuts',
                label: 'System shortcuts',
                icon: 'keyboard',
                iconColorClass: 'text-blue-600 dark:text-blue-400',
                shortcutLabel: shortcutFor('view.systemShortcuts'),
                action: ctx.onOpenSystemShortcuts,
              },
              {
                kind: 'action',
                id: 'view.customShortcuts',
                label: 'Custom shortcuts',
                icon: 'sliders',
                iconColorClass: 'text-emerald-600 dark:text-emerald-400',
                shortcutLabel: shortcutFor('view.customShortcuts'),
                action: ctx.onOpenCustomShortcuts,
              },
            ],
          },
        ],
      },
      {
        key: 'go',
        label: 'Go',
        title: 'Go menu (Alt+G)',
        widthClass: 'w-64',
        items: [
          {
            kind: 'action',
            id: 'go.nextTab',
            label: 'Next tab',
            icon: 'arrow-down',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('go.nextTab'),
            disabled: !canSwitchTabs,
            action: ctx.onNextTab,
          },
          {
            kind: 'action',
            id: 'go.previousTab',
            label: 'Previous tab',
            icon: 'arrow-up',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('go.previousTab'),
            disabled: !canSwitchTabs,
            action: ctx.onPreviousTab,
          },
          {
            kind: 'action',
            id: 'go.moveLineDown',
            label: 'Move line down',
            icon: 'arrow-down-to-line',
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            shortcutLabel: shortcutFor('go.moveLineDown'),
            disabled: !canModifyText,
            action: ctx.onMoveLineDown,
          },
          {
            kind: 'action',
            id: 'go.moveLineUp',
            label: 'Move line up',
            icon: 'arrow-up-to-line',
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            shortcutLabel: shortcutFor('go.moveLineUp'),
            disabled: !canModifyText,
            action: ctx.onMoveLineUp,
          },
          {
            kind: 'action',
            id: 'go.goToLine',
            label: 'Go to line',
            icon: 'hash',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('go.goToLine'),
            disabled: !ctx.hasActiveTextEditor,
            action: ctx.onGoToLine,
          },
        ],
      },
      {
        key: 'bridge',
        label: 'Bridge',
        widthClass: 'w-60',
        items: [
          {
            kind: 'action',
            id: 'bridge.status',
            label: 'Status',
            icon: 'radio',
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            shortcutLabel: shortcutFor('bridge.status'),
            action: ctx.onOpenBridgeStatus,
          },
          {
            kind: 'action',
            id: 'bridge.interactionsLog',
            label: 'Show Interactions Log',
            icon: 'bug',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('bridge.interactionsLog'),
            action: ctx.onOpenBridgeDebugger,
          },
        ],
      },
      {
        key: 'help',
        label: 'Help',
        widthClass: 'w-60',
        items: [
          {
            kind: 'action',
            id: 'help.bridgeDocs',
            label: 'Bridge Documentation',
            icon: 'book-open',
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            shortcutLabel: shortcutFor('help.bridgeDocs'),
            action: ctx.onOpenBridgeDocs,
          },
          { kind: 'separator', id: 'help-sep-1' },
          {
            kind: 'action',
            id: 'help.about',
            label: 'About',
            icon: 'info',
            iconColorClass: 'text-blue-600 dark:text-blue-400',
            shortcutLabel: shortcutFor('help.about'),
            action: ctx.onOpenAbout,
          },
        ],
      },
    ];
  }
}

/** Shared singleton MenuBar model instance */
export const menuBarModel = new MenuBarModel();
