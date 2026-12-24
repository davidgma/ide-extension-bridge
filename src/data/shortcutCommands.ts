/**
 * Static Keyboard Shortcut Command Registry for Monarch IDE.
 * Single source of truth for all standardised cross-project menu shortcuts (File, Edit,
 * View, Go, Bridge, Help), IDE-specific workspace commands, and built-in Monaco Editor
 * reference shortcuts.
 *
 * Official Documentation:
 * - TypeScript Readonly Arrays & Records: https://www.typescriptlang.org/docs/handbook/2/objects.html
 * - Monaco Editor Keybindings: https://microsoft.github.io/monaco-editor/
 */

export type ShortcutCommandId =
  | 'file.newText'
  | 'file.newMarkdown'
  | 'file.newTab'
  | 'file.closeTab'
  | 'file.closeAllTabs'
  | 'file.undoCloseTab'
  | 'file.open'
  | 'file.quickOpen'
  | 'file.openDrive.pcloud'
  | 'file.openDrive.gdrive'
  | 'file.openDrive.dropbox'
  | 'file.openDrive.local'
  | 'file.save'
  | 'file.saveAs'
  | 'file.saveAll'
  | 'edit.undo'
  | 'edit.redo'
  | 'edit.cut'
  | 'edit.copy'
  | 'edit.paste'
  | 'edit.selectAll'
  | 'edit.invertSelection'
  | 'edit.preferences'
  | 'view.refresh'
  | 'view.toggleSidebar'
  | 'view.searchWorkspace'
  | 'view.toggleWordWrap'
  | 'view.toggleMinimap'
  | 'view.systemShortcuts'
  | 'view.customShortcuts'
  | 'view.commandPalette'
  | 'go.nextTab'
  | 'go.previousTab'
  | 'go.moveLineDown'
  | 'go.moveLineUp'
  | 'go.goToLine'
  | 'bridge.status'
  | 'bridge.interactionsLog'
  | 'help.bridgeDocs'
  | 'help.about';

export type ShortcutCategory = 'File' | 'Edit' | 'View' | 'Go' | 'Bridge' | 'Help';

export interface ShortcutCommandDefinition {
  id: ShortcutCommandId;
  category: ShortcutCategory;
  label: string;
  description: string;
  /** Primary default shortcut displayed in menus and System Shortcuts (empty string if unbound by default) */
  defaultShortcut: string;
  /** Additional visible standardised alternate shortcuts (e.g. Alt+T W alongside Alt+T C) */
  secondaryShortcuts?: string[];
  /** Silent muscle-memory aliases (e.g. Ctrl+S alongside Alt+S) that remain active unless overridden */
  silentAliases?: string[];
  /**
   * When true, the shortcut is handled natively by the browser/Monaco when typing on the keyboard
   * (Cut, Copy, Paste, Undo, Redo, Select All) rather than intercepted globally in capture phase.
   */
  nativeEditorHandled?: boolean;
}

export interface MonacoBuiltInShortcut {
  shortcut: string;
  description: string;
}

/**
 * Complete registry of all Monarch IDE menu and workspace commands.
 * MenuBar, CommandPaletteModal, System Shortcuts, Custom Shortcuts, and the global keydown handler
 * all derive their labels and bindings from this single list.
 */
export const IDE_SHORTCUT_COMMANDS: readonly ShortcutCommandDefinition[] = [
  // File menu
  {
    id: 'file.newText',
    category: 'File',
    label: 'New Text file',
    description: 'Create a new untitled plain text file (.txt) and focus cursor at line 1',
    defaultShortcut: 'Alt+N T',
  },
  {
    id: 'file.newMarkdown',
    category: 'File',
    label: 'New Markdown file',
    description: 'Create a new untitled Markdown file (.md) with live preview support',
    defaultShortcut: 'Alt+N M',
  },
  {
    id: 'file.newTab',
    category: 'File',
    label: 'New tab',
    description: 'Open a new untitled text editor tab ready for typing',
    defaultShortcut: 'Alt+T N',
  },
  {
    id: 'file.closeTab',
    category: 'File',
    label: 'Close tab',
    description: 'Close the active editor or utility tab (prompts if unsaved)',
    defaultShortcut: 'Alt+T C',
    secondaryShortcuts: ['Alt+T W'],
  },
  {
    id: 'file.closeAllTabs',
    category: 'File',
    label: 'Close all tabs',
    description: 'Close all currently open tabs (prompts if any have unsaved edits)',
    defaultShortcut: 'Alt+T A',
    secondaryShortcuts: ['Alt+T Q'],
  },
  {
    id: 'file.undoCloseTab',
    category: 'File',
    label: 'Undo close tab',
    description: 'Reopen the most recently closed tab (or batch closed via Close all tabs)',
    defaultShortcut: 'Alt+T U',
  },
  {
    id: 'file.open',
    category: 'File',
    label: 'Open...',
    description: 'Browse connected cloud drives and folders to open a file',
    defaultShortcut: 'Alt+O O',
  },
  {
    id: 'file.quickOpen',
    category: 'File',
    label: 'Quick Open...',
    description: 'Fuzzy search and open files already loaded in the workspace',
    defaultShortcut: 'Ctrl+P',
  },
  {
    id: 'file.openDrive.pcloud',
    category: 'File',
    label: 'Open Drive: pCloud',
    description: 'Switch the Explorer to the pCloud drive root',
    defaultShortcut: 'Alt+O P',
  },
  {
    id: 'file.openDrive.gdrive',
    category: 'File',
    label: 'Open Drive: Google Drive',
    description: 'Switch the Explorer to the Google Drive root',
    defaultShortcut: 'Alt+O G',
  },
  {
    id: 'file.openDrive.dropbox',
    category: 'File',
    label: 'Open Drive: Dropbox',
    description: 'Switch the Explorer to the Dropbox drive root',
    defaultShortcut: 'Alt+O D',
  },
  {
    id: 'file.openDrive.local',
    category: 'File',
    label: 'Open Drive: Local',
    description: 'Switch the Explorer to the Local drive root',
    defaultShortcut: 'Alt+O L',
  },
  {
    id: 'file.save',
    category: 'File',
    label: 'Save',
    description: 'Save the active file to cloud (opens Save As... for untitled files)',
    defaultShortcut: 'Alt+S',
    silentAliases: ['Ctrl+S'],
  },
  {
    id: 'file.saveAs',
    category: 'File',
    label: 'Save As...',
    description: 'Choose destination drive, folder, and filename to save the active file',
    defaultShortcut: 'Alt+Shift+S',
    silentAliases: ['Ctrl+Shift+S'],
  },
  {
    id: 'file.saveAll',
    category: 'File',
    label: 'Save All',
    description: 'Save all modified files across open tabs',
    defaultShortcut: 'Alt+A',
  },

  // Edit menu
  {
    id: 'edit.undo',
    category: 'Edit',
    label: 'Undo',
    description: 'Undo the last edit in the active editor',
    defaultShortcut: 'Ctrl+Z',
    nativeEditorHandled: true,
  },
  {
    id: 'edit.redo',
    category: 'Edit',
    label: 'Redo',
    description: 'Redo the previously undone edit in the active editor',
    defaultShortcut: 'Ctrl+Y',
    nativeEditorHandled: true,
  },
  {
    id: 'edit.cut',
    category: 'Edit',
    label: 'Cut',
    description: 'Cut the selected text to the clipboard',
    defaultShortcut: 'Ctrl+X',
    nativeEditorHandled: true,
  },
  {
    id: 'edit.copy',
    category: 'Edit',
    label: 'Copy',
    description: 'Copy the selected text to the clipboard',
    defaultShortcut: 'Ctrl+C',
    nativeEditorHandled: true,
  },
  {
    id: 'edit.paste',
    category: 'Edit',
    label: 'Paste',
    description: 'Paste text from the clipboard at the current cursor position',
    defaultShortcut: 'Ctrl+V',
    nativeEditorHandled: true,
  },
  {
    id: 'edit.selectAll',
    category: 'Edit',
    label: 'Select All',
    description: 'Select all text in the active editor',
    defaultShortcut: 'Ctrl+A',
    nativeEditorHandled: true,
  },
  {
    id: 'edit.invertSelection',
    category: 'Edit',
    label: 'Invert Selection',
    description: 'Invert the current text selection in the editor using multi-selection',
    defaultShortcut: 'Alt+E I',
  },
  {
    id: 'edit.preferences',
    category: 'Edit',
    label: 'Preferences',
    description: 'Open the IDE Preferences tab',
    defaultShortcut: 'Alt+E P',
    silentAliases: ['Ctrl+,'],
  },

  // View menu
  {
    id: 'view.refresh',
    category: 'View',
    label: 'Refresh',
    description: 'Refresh the Explorer drive tree and reload the active clean cloud file',
    defaultShortcut: 'Alt+V R',
  },
  {
    id: 'view.toggleSidebar',
    category: 'View',
    label: 'Primary Side Bar',
    description: 'Show or hide the left Explorer side bar',
    defaultShortcut: 'Ctrl+B',
  },
  {
    id: 'view.searchWorkspace',
    category: 'View',
    label: 'Search Workspace...',
    description: 'Search text across loaded workspace files',
    defaultShortcut: 'Ctrl+Shift+F',
  },
  {
    id: 'view.toggleWordWrap',
    category: 'View',
    label: 'Toggle Word Wrap',
    description: 'Toggle soft line wrapping in the Monaco editor',
    defaultShortcut: '',
  },
  {
    id: 'view.toggleMinimap',
    category: 'View',
    label: 'Toggle Minimap',
    description: 'Show or hide the Monaco code minimap',
    defaultShortcut: '',
  },
  {
    id: 'view.systemShortcuts',
    category: 'View',
    label: 'Shortcuts: System shortcuts',
    description: 'View all built-in IDE and Monaco editor keyboard shortcuts',
    defaultShortcut: 'Alt+V S',
  },
  {
    id: 'view.customShortcuts',
    category: 'View',
    label: 'Shortcuts: Custom shortcuts',
    description: 'Customize and manage personal keyboard shortcut overrides',
    defaultShortcut: 'Alt+V C',
  },
  {
    id: 'view.commandPalette',
    category: 'View',
    label: 'Command Palette',
    description: 'Open the searchable IDE Command Palette',
    defaultShortcut: 'Ctrl+Shift+P',
    secondaryShortcuts: ['F1'],
  },

  // Go menu (activated by Alt+G)
  {
    id: 'go.nextTab',
    category: 'Go',
    label: 'Next tab',
    description: 'Switch to the next open tab (wraps around to the first tab)',
    defaultShortcut: 'Alt+Down',
  },
  {
    id: 'go.previousTab',
    category: 'Go',
    label: 'Previous tab',
    description: 'Switch to the previous open tab (wraps around to the last tab)',
    defaultShortcut: 'Alt+Up',
  },
  {
    id: 'go.moveLineDown',
    category: 'Go',
    label: 'Move line down',
    description: 'Move the current line or selected lines down by one line in the editor',
    defaultShortcut: 'Ctrl+Shift+Down',
  },
  {
    id: 'go.moveLineUp',
    category: 'Go',
    label: 'Move line up',
    description: 'Move the current line or selected lines up by one line in the editor',
    defaultShortcut: 'Ctrl+Shift+Up',
  },
  {
    id: 'go.goToLine',
    category: 'Go',
    label: 'Go to line',
    description: 'Jump to a specific line number in the active text editor',
    defaultShortcut: 'Alt+G G',
    silentAliases: ['Ctrl+G'],
  },

  // Bridge menu
  {
    id: 'bridge.status',
    category: 'Bridge',
    label: 'Bridge Status',
    description: 'Open the Clockie H2 Extension Bridge Status & Watchers tab',
    defaultShortcut: '',
  },
  {
    id: 'bridge.interactionsLog',
    category: 'Bridge',
    label: 'Show Interactions Log',
    description: 'Open the real-time Clockie H2 Bridge Interactions Log tab',
    defaultShortcut: 'Alt+B I',
  },

  // Help menu
  {
    id: 'help.bridgeDocs',
    category: 'Help',
    label: 'Bridge Documentation',
    description: 'Open Clockie H2 Bridge Protocol v1.6 documentation reference',
    defaultShortcut: '',
  },
  {
    id: 'help.about',
    category: 'Help',
    label: 'About',
    description: 'Show FreshFood Rocks IDE version and bridge connection summary',
    defaultShortcut: 'Alt+H A',
  },
] as const;

export const SHORTCUT_COMMANDS_BY_ID: Readonly<Record<ShortcutCommandId, ShortcutCommandDefinition>> =
  IDE_SHORTCUT_COMMANDS.reduce(
    (acc, cmd) => {
      acc[cmd.id] = cmd;
      return acc;
    },
    {} as Record<ShortcutCommandId, ShortcutCommandDefinition>
  );

/**
 * Built-in Monaco editor shortcuts shown as reference in System Shortcuts and checked
 * for collisions when the user records custom shortcuts.
 * Uses canonical Ctrl+Alt+Shift modifier ordering.
 */
export const MONACO_BUILT_IN_SHORTCUTS: ReadonlyArray<MonacoBuiltInShortcut> = [
  { shortcut: 'Ctrl+F', description: 'Find within the active editor' },
  { shortcut: 'Ctrl+H', description: 'Find and replace within the active editor' },
  { shortcut: 'Alt+Shift+F', description: 'Format the active document' },
  { shortcut: 'Ctrl+/', description: 'Toggle line comment' },
  { shortcut: 'Alt+Shift+Down', description: 'Duplicate current line below' },
  { shortcut: 'Ctrl+D', description: 'Add next occurrence to multi-cursor selection' },
  { shortcut: 'Ctrl+Shift+K', description: 'Delete current line' },
];
