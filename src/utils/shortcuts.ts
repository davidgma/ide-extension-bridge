/**
 * Centralised Keyboard Shortcut Registry & Two-Key Chord Engine for Monarch IDE.
 * Provides a single source of truth for:
 * - Standardised cross-project menu shortcuts (File, Edit, View, Bridge, Help)
 * - IDE-specific shortcuts (Quick Open, Command Palette, Side Bar, Search Workspace)
 * - Two-key chord parsing & matching (e.g. "Alt+T C", accepting both releasing Alt and holding Alt)
 * - User custom shortcut overrides and conflict detection (persisted in IdeSettings.customShortcuts)
 *
 * Official Documentation:
 * - KeyboardEvent API (MDN): https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent
 * - KeyboardEvent.code (MDN): https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/code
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
    description: 'Show Monarch IDE version and bridge connection summary',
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

/** Built-in Monaco editor shortcuts shown as reference in System Shortcuts */
export const MONACO_BUILT_IN_SHORTCUTS: ReadonlyArray<{ shortcut: string; description: string }> = [
  { shortcut: 'Ctrl+F', description: 'Find within the active editor' },
  { shortcut: 'Ctrl+H', description: 'Find and replace within the active editor' },
  { shortcut: 'Shift+Alt+F', description: 'Format the active document' },
  { shortcut: 'Ctrl+/', description: 'Toggle line comment' },
  { shortcut: 'Shift+Alt+Down', description: 'Duplicate current line below' },
  { shortcut: 'Ctrl+D', description: 'Add next occurrence to multi-cursor selection' },
  { shortcut: 'Ctrl+Shift+K', description: 'Delete current line' },
];

const MODIFIER_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta']);

/**
 * Normalizes a single key token into a canonical display format (e.g. "keyn" -> "N", "comma" -> ",").
 */
function normalizeBaseKeyToken(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower === 'comma') return ',';
  if (lower === 'period') return '.';
  if (lower === 'slash') return '/';
  if (lower === 'backslash') return '\\';
  if (lower === 'space' || lower === ' ') return 'Space';
  if (lower === 'escape' || lower === 'esc') return 'Esc';
  if (lower === 'enter' || lower === 'return') return 'Enter';
  if (lower === 'tab') return 'Tab';
  if (lower === 'backspace') return 'Backspace';
  if (lower === 'delete' || lower === 'del') return 'Delete';
  if (lower === 'arrowup' || lower === 'up') return 'Up';
  if (lower === 'arrowdown' || lower === 'down') return 'Down';
  if (lower === 'arrowleft' || lower === 'left') return 'Left';
  if (lower === 'arrowright' || lower === 'right') return 'Right';
  if (/^f([1-9]|1[0-2])$/.test(lower)) return lower.toUpperCase();
  if (trimmed.length === 1) return trimmed.toUpperCase();
  return trimmed[0].toUpperCase() + trimmed.slice(1);
}

/**
 * Normalizes a single chord step (e.g. "alt+shift+s" -> "Alt+Shift+S", "t" -> "T").
 */
export function normalizeShortcutStep(rawStep: string): string {
  const parts = rawStep
    .split('+')
    .map(p => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';

  let hasCtrl = false;
  let hasAlt = false;
  let hasShift = false;
  let baseKey = '';

  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === 'ctrl' || lower === 'control' || lower === 'cmd' || lower === 'meta' || lower === 'cmdorctrl') {
      hasCtrl = true;
    } else if (lower === 'alt' || lower === 'option' || lower === 'opt') {
      hasAlt = true;
    } else if (lower === 'shift') {
      hasShift = true;
    } else {
      baseKey = normalizeBaseKeyToken(part);
    }
  }

  if (!baseKey) return '';
  const ordered: string[] = [];
  if (hasCtrl) ordered.push('Ctrl');
  if (hasAlt) ordered.push('Alt');
  if (hasShift) ordered.push('Shift');
  ordered.push(baseKey);
  return ordered.join('+');
}

/**
 * Normalizes a full shortcut string (1-step or 2-step chord separated by whitespace).
 * Example: "alt+t c" -> "Alt+T C", "ctrl+shift+s" -> "Ctrl+Shift+S".
 */
export function normalizeShortcutString(raw: string): string {
  const steps = raw
    .trim()
    .split(/\s+/)
    .map(normalizeShortcutStep)
    .filter(Boolean)
    .slice(0, 2);
  return steps.join(' ');
}

/** Splits a normalized shortcut string into its 1 or 2 steps. */
export function parseShortcutSteps(shortcut: string): string[] {
  const normalized = normalizeShortcutString(shortcut);
  return normalized ? normalized.split(' ') : [];
}

/**
 * Converts a browser KeyboardEvent into a canonical step string (e.g. "Alt+T", "Ctrl+Shift+S", "C").
 * Uses `e.code` for letter and digit keys so Option/Alt combinations work reliably on macOS, Linux, and Windows.
 * Returns null if the user only pressed a modifier key (Ctrl, Alt, Shift, Meta).
 */
export function formatKeyEventStep(e: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(e.key)) {
    return null;
  }

  let baseKey = '';
  if (e.code && /^Key[A-Z]$/.test(e.code)) {
    baseKey = e.code.slice(3);
  } else if (e.code && /^Digit[0-9]$/.test(e.code)) {
    baseKey = e.code.slice(5);
  } else if (e.code === 'Comma') {
    baseKey = ',';
  } else if (e.code === 'Period') {
    baseKey = '.';
  } else if (e.code === 'Slash') {
    baseKey = '/';
  } else if (e.code === 'Backslash') {
    baseKey = '\\';
  } else if (e.code === 'Space') {
    baseKey = 'Space';
  } else if (e.code === 'ArrowUp') {
    baseKey = 'Up';
  } else if (e.code === 'ArrowDown') {
    baseKey = 'Down';
  } else if (e.code === 'ArrowLeft') {
    baseKey = 'Left';
  } else if (e.code === 'ArrowRight') {
    baseKey = 'Right';
  } else if (e.code && /^F([1-9]|1[0-2])$/.test(e.code)) {
    baseKey = e.code;
  } else {
    baseKey = normalizeBaseKeyToken(e.key);
  }

  if (!baseKey) return null;

  const ordered: string[] = [];
  if (e.ctrlKey || e.metaKey) ordered.push('Ctrl');
  if (e.altKey) ordered.push('Alt');
  if (e.shiftKey) ordered.push('Shift');
  ordered.push(baseKey);
  return ordered.join('+');
}

/**
 * Checks whether an incoming second keypress satisfies a two-step chord's second step.
 * Supports BOTH typing styles:
 * 1. Releasing Alt before the second key: Alt+T, then C
 * 2. Keeping Alt held down for the second key: Alt+T, then Alt+C
 */
export function matchesChordSecondStep(
  eventStep: string,
  expectedSecondStep: string,
  prefixStep: string
): boolean {
  if (eventStep === expectedSecondStep) {
    return true;
  }
  // If prefix uses Alt and expected second step is a plain key (e.g. "C"), also allow "Alt+C"
  if (
    prefixStep.startsWith('Alt+') &&
    !expectedSecondStep.includes('+') &&
    eventStep === `Alt+${expectedSecondStep}`
  ) {
    return true;
  }
  // If prefix uses Ctrl and expected second step is a plain key, also allow "Ctrl+<key>"
  if (
    prefixStep.startsWith('Ctrl+') &&
    !expectedSecondStep.includes('+') &&
    eventStep === `Ctrl+${expectedSecondStep}`
  ) {
    return true;
  }
  return false;
}

/**
 * Returns the primary display shortcut for a command, taking user custom overrides into account.
 * Note: An explicit empty string `""` in `customShortcuts[id]` means the user intentionally unbound it.
 */
export function getEffectivePrimaryShortcut(
  commandId: ShortcutCommandId,
  customShortcuts: Record<string, string>
): string {
  if (Object.prototype.hasOwnProperty.call(customShortcuts, commandId)) {
    return normalizeShortcutString(customShortcuts[commandId] || '');
  }
  return normalizeShortcutString(SHORTCUT_COMMANDS_BY_ID[commandId]?.defaultShortcut || '');
}

/**
 * Returns all active shortcut strings for a command (primary + alternates + silent aliases when not overridden).
 */
export function getActiveShortcutsForCommand(
  commandId: ShortcutCommandId,
  customShortcuts: Record<string, string>
): { visible: string[]; all: string[]; isCustom: boolean } {
  const def = SHORTCUT_COMMANDS_BY_ID[commandId];
  if (!def) {
    return { visible: [], all: [], isCustom: false };
  }

  const hasCustom = Object.prototype.hasOwnProperty.call(customShortcuts, commandId);
  if (hasCustom) {
    const customNorm = normalizeShortcutString(customShortcuts[commandId] || '');
    return {
      visible: customNorm ? [customNorm] : [],
      all: customNorm ? [customNorm] : [],
      isCustom: true,
    };
  }

  const visible = [
    normalizeShortcutString(def.defaultShortcut),
    ...(def.secondaryShortcuts || []).map(normalizeShortcutString),
  ].filter(Boolean);

  const all = Array.from(
    new Set([...visible, ...(def.silentAliases || []).map(normalizeShortcutString).filter(Boolean)])
  );

  return { visible, all, isCustom: false };
}

export interface ShortcutConflict {
  commandId: ShortcutCommandId;
  commandLabel: string;
  existingShortcut: string;
  reason: 'exact' | 'prefix-overlap';
}

/**
 * Detects whether a candidate shortcut string conflicts with any other command's active bindings
 * (either an exact collision or a 1-step vs. 2-step chord prefix overlap).
 */
export function findShortcutConflicts(
  targetCommandId: ShortcutCommandId,
  candidateShortcut: string,
  customShortcuts: Record<string, string>
): ShortcutConflict[] {
  const candidateSteps = parseShortcutSteps(candidateShortcut);
  if (candidateSteps.length === 0) return [];

  const conflicts: ShortcutConflict[] = [];
  for (const def of IDE_SHORTCUT_COMMANDS) {
    if (def.id === targetCommandId) continue;
    const { all } = getActiveShortcutsForCommand(def.id, customShortcuts);
    for (const existing of all) {
      const existingSteps = parseShortcutSteps(existing);
      if (existingSteps.length === 0) continue;

      if (candidateSteps.join(' ') === existingSteps.join(' ')) {
        conflicts.push({
          commandId: def.id,
          commandLabel: `${def.category}: ${def.label}`,
          existingShortcut: existing,
          reason: 'exact',
        });
      } else if (
        (candidateSteps.length === 1 && existingSteps.length === 2 && candidateSteps[0] === existingSteps[0]) ||
        (candidateSteps.length === 2 && existingSteps.length === 1 && candidateSteps[0] === existingSteps[0])
      ) {
        conflicts.push({
          commandId: def.id,
          commandLabel: `${def.category}: ${def.label}`,
          existingShortcut: existing,
          reason: 'prefix-overlap',
        });
      }
    }
  }
  return conflicts;
}

export interface ResolvedBindingEntry {
  commandId: ShortcutCommandId;
  steps: string[];
  shortcutLabel: string;
  commandLabel: string;
}

/**
 * Builds the active dispatch table for the global capture-phase keydown handler.
 * Skips commands that are natively handled by Monaco/browser unless the user explicitly customized them.
 */
export function buildActiveDispatchTable(
  customShortcuts: Record<string, string>
): {
  singleBindings: Map<string, ResolvedBindingEntry>;
  chordPrefixes: Map<string, ResolvedBindingEntry[]>;
} {
  const singleBindings = new Map<string, ResolvedBindingEntry>();
  const chordPrefixes = new Map<string, ResolvedBindingEntry[]>();

  for (const def of IDE_SHORTCUT_COMMANDS) {
    const { all, isCustom } = getActiveShortcutsForCommand(def.id, customShortcuts);
    // Let Monaco/browser handle standard Cut/Copy/Paste/Undo/Redo/Select All natively unless customized
    if (def.nativeEditorHandled && !isCustom) {
      continue;
    }

    for (const binding of all) {
      const steps = parseShortcutSteps(binding);
      if (steps.length === 1) {
        if (!singleBindings.has(steps[0])) {
          singleBindings.set(steps[0], {
            commandId: def.id,
            steps,
            shortcutLabel: binding,
            commandLabel: def.label,
          });
        }
      } else if (steps.length === 2) {
        const list = chordPrefixes.get(steps[0]) || [];
        list.push({
          commandId: def.id,
          steps,
          shortcutLabel: binding,
          commandLabel: def.label,
        });
        chordPrefixes.set(steps[0], list);
      }
    }
  }

  return { singleBindings, chordPrefixes };
}
