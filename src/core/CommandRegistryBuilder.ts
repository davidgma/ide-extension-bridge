/**
 * Encapsulated Command Palette & Shortcut Dispatch Builder for Monarch IDE.
 *
 * Centralizes:
 * - Command Palette (`IdeCommand[]`) catalog assembly with live shortcut badges and disabled states
 * - Keyboard shortcut dispatch mapping (`ShortcutCommandId -> () => void`)
 *
 * Extracting this registry out of App.tsx removes ~450 lines of repetitive wiring and keeps
 * shortcut execution and Command Palette entries permanently synchronized.
 *
 * Official Documentation:
 * - TypeScript Mapped & Record Types: https://www.typescriptlang.org/docs/handbook/2/mapped-types.html
 */

import { CloudFile, CloudProvider, ExtensionStatus, UiColorMode } from '../types/ide';
import { ShortcutCommandId } from '../data/shortcutCommands';
import { ShortcutEngine, shortcutEngine } from './ShortcutEngine';
import { IdeCommand } from '../components/CommandPaletteModal';
import { EditorMenuAction } from '../components/MenuBar';

export interface CommandRegistryContext {
  // Active workspace state flags
  activeTabId: string | null;
  activeFile: CloudFile | null;
  openTabsCount: number;
  closedTabsCount: number;
  dirtyFilesCount: number;
  hasActiveTextEditor: boolean;
  isSaving: boolean;
  isReadOnly: boolean;
  canSave: boolean;
  extensionStatus: ExtensionStatus;
  isSidebarOpen: boolean;
  wordWrap: boolean;
  minimap: boolean;
  colorMode: UiColorMode;
  customShortcuts: Record<string, string>;

  // Workspace action callbacks
  onNewTextFile: () => void;
  onNewMarkdownFile: () => void;
  onCloseTab: (tabId: string) => void;
  onCloseAllTabs: () => void;
  onUndoCloseTab: () => void;
  onOpenCloudFileModal: () => void;
  onOpenQuickOpen: () => void;
  onOpenCommandPalette: () => void;
  onOpenDrive: (drive: CloudProvider) => void;
  onSaveCurrent: () => void;
  onOpenSaveAs: () => void;
  onSaveAll: () => void;
  onEditAction: (action: EditorMenuAction) => void;
  onOpenPreferences: () => void;
  onViewRefresh: () => void;
  onToggleSidebar: () => void;
  onOpenSearch: () => void;
  onToggleWordWrap: () => void;
  onToggleMinimap: () => void;
  onOpenSystemShortcuts: () => void;
  onOpenCustomShortcuts: () => void;
  onSidebarFolderAction: (action: 'collapse' | 'expand-lazy' | 'expand-full') => void;
  onNextTab: () => void;
  onPreviousTab: () => void;
  onMoveLineDown: () => void;
  onMoveLineUp: () => void;
  onGoToLine: () => void;
  onOpenBridgeStatus: () => void;
  onOpenBridgeDebugger: () => void;
  onConnectBridge: () => void;
  onDisconnectBridge: () => void;
  onSetColorMode: (mode: UiColorMode) => void;
  onOpenExportPreferences: () => void;
  onOpenImportPreferences: () => void;
  onResetPreferences: () => void;
  onOpenBridgeDocs: () => void;
  onOpenAbout: () => void;
}

/**
 * Standalone builder class constructing both the keyboard shortcut executor and
 * the Command Palette command list from a unified context object.
 */
export class CommandRegistryBuilder {
  private readonly shortcuts: ShortcutEngine;

  constructor(shortcuts: ShortcutEngine = shortcutEngine) {
    this.shortcuts = shortcuts;
  }

  /**
   * Dispatches a single ShortcutCommandId to the corresponding workspace callback.
   */
  public executeShortcutCommand(commandId: ShortcutCommandId, ctx: CommandRegistryContext): void {
    switch (commandId) {
      case 'file.newText':
      case 'file.newTab':
        ctx.onNewTextFile();
        break;
      case 'file.newMarkdown':
        ctx.onNewMarkdownFile();
        break;
      case 'file.closeTab':
        if (ctx.activeTabId) ctx.onCloseTab(ctx.activeTabId);
        break;
      case 'file.closeAllTabs':
        ctx.onCloseAllTabs();
        break;
      case 'file.undoCloseTab':
        ctx.onUndoCloseTab();
        break;
      case 'file.open':
        ctx.onOpenCloudFileModal();
        break;
      case 'file.quickOpen':
        ctx.onOpenQuickOpen();
        break;
      case 'file.openDrive.pcloud':
        ctx.onOpenDrive('pcloud');
        break;
      case 'file.openDrive.gdrive':
        ctx.onOpenDrive('gdrive');
        break;
      case 'file.openDrive.dropbox':
        ctx.onOpenDrive('dropbox');
        break;
      case 'file.openDrive.local':
        ctx.onOpenDrive('local');
        break;
      case 'file.save':
        ctx.onSaveCurrent();
        break;
      case 'file.saveAs':
        ctx.onOpenSaveAs();
        break;
      case 'file.saveAll':
        ctx.onSaveAll();
        break;
      case 'edit.undo':
        ctx.onEditAction('undo');
        break;
      case 'edit.redo':
        ctx.onEditAction('redo');
        break;
      case 'edit.cut':
        ctx.onEditAction('cut');
        break;
      case 'edit.copy':
        ctx.onEditAction('copy');
        break;
      case 'edit.paste':
        ctx.onEditAction('paste');
        break;
      case 'edit.selectAll':
        ctx.onEditAction('selectAll');
        break;
      case 'edit.invertSelection':
        ctx.onEditAction('invertSelection');
        break;
      case 'edit.preferences':
        ctx.onOpenPreferences();
        break;
      case 'view.refresh':
        ctx.onViewRefresh();
        break;
      case 'view.toggleSidebar':
        ctx.onToggleSidebar();
        break;
      case 'view.searchWorkspace':
        ctx.onOpenSearch();
        break;
      case 'view.toggleWordWrap':
        ctx.onToggleWordWrap();
        break;
      case 'view.toggleMinimap':
        ctx.onToggleMinimap();
        break;
      case 'view.systemShortcuts':
        ctx.onOpenSystemShortcuts();
        break;
      case 'view.customShortcuts':
        ctx.onOpenCustomShortcuts();
        break;
      case 'view.commandPalette':
        ctx.onOpenCommandPalette();
        break;
      case 'go.nextTab':
        ctx.onNextTab();
        break;
      case 'go.previousTab':
        ctx.onPreviousTab();
        break;
      case 'go.moveLineDown':
        ctx.onMoveLineDown();
        break;
      case 'go.moveLineUp':
        ctx.onMoveLineUp();
        break;
      case 'go.goToLine':
        ctx.onGoToLine();
        break;
      case 'bridge.status':
        ctx.onOpenBridgeStatus();
        break;
      case 'bridge.interactionsLog':
        ctx.onOpenBridgeDebugger();
        break;
      case 'help.bridgeDocs':
        ctx.onOpenBridgeDocs();
        break;
      case 'help.about':
        ctx.onOpenAbout();
        break;
    }
  }

  /**
   * Builds the full list of Command Palette entries with live effective shortcut badges.
   */
  public buildPaletteCommands(ctx: CommandRegistryContext): IdeCommand[] {
    const sc = (id: ShortcutCommandId): string | undefined =>
      this.shortcuts.getEffectivePrimaryShortcut(id, ctx.customShortcuts) || undefined;

    return [
      {
        id: 'file.newText',
        category: 'File',
        label: 'New Text file',
        shortcut: sc('file.newText'),
        action: ctx.onNewTextFile,
      },
      {
        id: 'file.newMarkdown',
        category: 'File',
        label: 'New Markdown file',
        shortcut: sc('file.newMarkdown'),
        action: ctx.onNewMarkdownFile,
      },
      {
        id: 'file.newTab',
        category: 'File',
        label: 'New tab',
        shortcut: sc('file.newTab'),
        action: ctx.onNewTextFile,
      },
      {
        id: 'file.closeTab',
        category: 'File',
        label: 'Close tab',
        shortcut: sc('file.closeTab'),
        disabled: !ctx.activeTabId,
        action: () => {
          if (ctx.activeTabId) ctx.onCloseTab(ctx.activeTabId);
        },
      },
      {
        id: 'file.closeAllTabs',
        category: 'File',
        label: 'Close all tabs',
        shortcut: sc('file.closeAllTabs'),
        disabled: ctx.openTabsCount === 0,
        action: ctx.onCloseAllTabs,
      },
      {
        id: 'file.undoCloseTab',
        category: 'File',
        label: 'Undo close tab',
        shortcut: sc('file.undoCloseTab'),
        disabled: ctx.closedTabsCount === 0,
        action: ctx.onUndoCloseTab,
      },
      {
        id: 'file.open',
        category: 'File',
        label: 'Open...',
        shortcut: sc('file.open'),
        action: ctx.onOpenCloudFileModal,
      },
      {
        id: 'file.quickOpen',
        category: 'File',
        label: 'Quick Open...',
        shortcut: sc('file.quickOpen'),
        action: ctx.onOpenQuickOpen,
      },
      {
        id: 'file.openDrive.pcloud',
        category: 'File',
        label: 'Open Drive: pCloud',
        shortcut: sc('file.openDrive.pcloud'),
        action: () => ctx.onOpenDrive('pcloud'),
      },
      {
        id: 'file.openDrive.gdrive',
        category: 'File',
        label: 'Open Drive: Google Drive',
        shortcut: sc('file.openDrive.gdrive'),
        action: () => ctx.onOpenDrive('gdrive'),
      },
      {
        id: 'file.openDrive.dropbox',
        category: 'File',
        label: 'Open Drive: Dropbox',
        shortcut: sc('file.openDrive.dropbox'),
        action: () => ctx.onOpenDrive('dropbox'),
      },
      {
        id: 'file.openDrive.local',
        category: 'File',
        label: 'Open Drive: Local',
        shortcut: sc('file.openDrive.local'),
        action: () => ctx.onOpenDrive('local'),
      },
      {
        id: 'file.save',
        category: 'File',
        label: 'Save Active File',
        shortcut: sc('file.save'),
        disabled:
          !ctx.activeFile ||
          ctx.activeFile.isLoadingContent ||
          ctx.activeFile.contentLoaded === false ||
          ctx.isSaving ||
          (!ctx.activeFile.isUntitled && (ctx.isReadOnly || !ctx.canSave)),
        action: ctx.onSaveCurrent,
      },
      {
        id: 'file.saveAs',
        category: 'File',
        label: 'Save As...',
        shortcut: sc('file.saveAs'),
        disabled:
          !ctx.activeFile ||
          ctx.activeFile.isLoadingContent ||
          ctx.activeFile.contentLoaded === false ||
          ctx.isSaving,
        action: ctx.onOpenSaveAs,
      },
      {
        id: 'file.saveAll',
        category: 'File',
        label: `Save All Modified Files${ctx.dirtyFilesCount > 0 ? ` (${ctx.dirtyFilesCount})` : ''}`,
        shortcut: sc('file.saveAll'),
        disabled: ctx.dirtyFilesCount === 0 || ctx.isSaving || ctx.isReadOnly || !ctx.canSave,
        action: ctx.onSaveAll,
      },
      {
        id: 'edit.invertSelection',
        category: 'Edit',
        label: 'Invert Selection',
        shortcut: sc('edit.invertSelection'),
        disabled: !ctx.hasActiveTextEditor,
        action: () => ctx.onEditAction('invertSelection'),
      },
      {
        id: 'edit.preferences',
        category: 'Edit',
        label: 'Open Preferences',
        shortcut: sc('edit.preferences'),
        action: ctx.onOpenPreferences,
      },
      {
        id: 'view.refresh',
        category: 'View',
        label: 'Refresh Workspace & Active File',
        shortcut: sc('view.refresh'),
        disabled: ctx.extensionStatus !== 'connected',
        action: ctx.onViewRefresh,
      },
      {
        id: 'view.toggleSidebar',
        category: 'View',
        label: 'Toggle Primary Side Bar',
        shortcut: sc('view.toggleSidebar'),
        active: ctx.isSidebarOpen,
        action: ctx.onToggleSidebar,
      },
      {
        id: 'view.searchWorkspace',
        category: 'View',
        label: 'Search Workspace...',
        shortcut: sc('view.searchWorkspace'),
        action: ctx.onOpenSearch,
      },
      {
        id: 'view.toggleWordWrap',
        category: 'View',
        label: 'Toggle Word Wrap',
        shortcut: sc('view.toggleWordWrap'),
        active: ctx.wordWrap,
        action: ctx.onToggleWordWrap,
      },
      {
        id: 'view.toggleMinimap',
        category: 'View',
        label: 'Toggle Code Minimap',
        shortcut: sc('view.toggleMinimap'),
        active: ctx.minimap,
        action: ctx.onToggleMinimap,
      },
      {
        id: 'view.systemShortcuts',
        category: 'View',
        label: 'Shortcuts: System shortcuts',
        shortcut: sc('view.systemShortcuts'),
        action: ctx.onOpenSystemShortcuts,
      },
      {
        id: 'view.customShortcuts',
        category: 'View',
        label: 'Shortcuts: Custom shortcuts',
        shortcut: sc('view.customShortcuts'),
        action: ctx.onOpenCustomShortcuts,
      },
      {
        id: 'view.expandFoldersLazy',
        category: 'View',
        label: 'Expand All Folders - Lazy (Loaded Only)',
        action: () => ctx.onSidebarFolderAction('expand-lazy'),
      },
      {
        id: 'view.expandFoldersFull',
        category: 'View',
        label: 'Expand All Folders - Full (Load Nested)',
        action: () => ctx.onSidebarFolderAction('expand-full'),
      },
      {
        id: 'view.collapseFolders',
        category: 'View',
        label: 'Collapse All Folders',
        action: () => ctx.onSidebarFolderAction('collapse'),
      },
      {
        id: 'go.nextTab',
        category: 'Go',
        label: 'Next tab',
        shortcut: sc('go.nextTab'),
        disabled: ctx.openTabsCount <= 1,
        action: ctx.onNextTab,
      },
      {
        id: 'go.previousTab',
        category: 'Go',
        label: 'Previous tab',
        shortcut: sc('go.previousTab'),
        disabled: ctx.openTabsCount <= 1,
        action: ctx.onPreviousTab,
      },
      {
        id: 'go.moveLineDown',
        category: 'Go',
        label: 'Move line down',
        shortcut: sc('go.moveLineDown'),
        disabled: !ctx.hasActiveTextEditor || ctx.isReadOnly,
        action: ctx.onMoveLineDown,
      },
      {
        id: 'go.moveLineUp',
        category: 'Go',
        label: 'Move line up',
        shortcut: sc('go.moveLineUp'),
        disabled: !ctx.hasActiveTextEditor || ctx.isReadOnly,
        action: ctx.onMoveLineUp,
      },
      {
        id: 'go.goToLine',
        category: 'Go',
        label: 'Go to line',
        shortcut: sc('go.goToLine'),
        disabled: !ctx.hasActiveTextEditor,
        action: ctx.onGoToLine,
      },
      {
        id: 'bridge.status',
        category: 'Bridge',
        label: 'Open Extension Bridge Status',
        shortcut: sc('bridge.status'),
        action: ctx.onOpenBridgeStatus,
      },
      {
        id: 'bridge.interactionsLog',
        category: 'Bridge',
        label: 'Show Interactions Log',
        shortcut: sc('bridge.interactionsLog'),
        action: ctx.onOpenBridgeDebugger,
      },
      {
        id: 'bridge.connect',
        category: 'Bridge',
        label: 'Connect to Clockie H2 Bridge',
        disabled: ctx.extensionStatus === 'connected',
        action: ctx.onConnectBridge,
      },
      {
        id: 'bridge.disconnect',
        category: 'Bridge',
        label: 'Disconnect Bridge Session',
        disabled: ctx.extensionStatus === 'disconnected',
        action: ctx.onDisconnectBridge,
      },
      {
        id: 'preferences.lightMode',
        category: 'Preferences',
        label: 'Switch Color Theme to Light Mode',
        active: ctx.colorMode === 'light',
        action: () => ctx.onSetColorMode('light'),
      },
      {
        id: 'preferences.darkMode',
        category: 'Preferences',
        label: 'Switch Color Theme to Dark Mode',
        active: ctx.colorMode === 'dark',
        action: () => ctx.onSetColorMode('dark'),
      },
      {
        id: 'preferences.exportJson',
        category: 'Preferences',
        label: 'Export Preferences to JSON...',
        action: ctx.onOpenExportPreferences,
      },
      {
        id: 'preferences.importJson',
        category: 'Preferences',
        label: 'Import Preferences from JSON...',
        action: ctx.onOpenImportPreferences,
      },
      {
        id: 'preferences.reset',
        category: 'Preferences',
        label: 'Reset Preferences to Defaults',
        action: ctx.onResetPreferences,
      },
      {
        id: 'help.bridgeDocs',
        category: 'Help',
        label: 'Bridge Documentation',
        shortcut: sc('help.bridgeDocs'),
        action: ctx.onOpenBridgeDocs,
      },
      {
        id: 'help.about',
        category: 'Help',
        label: 'About FreshFood Rocks IDE',
        shortcut: sc('help.about'),
        action: ctx.onOpenAbout,
      },
    ];
  }
}

/** Shared singleton command registry builder used by App.tsx */
export const commandRegistryBuilder = new CommandRegistryBuilder();
