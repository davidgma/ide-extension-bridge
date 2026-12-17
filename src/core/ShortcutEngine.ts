/**
 * Encapsulated Keyboard Shortcut & Two-Key Chord Engine for Monarch IDE.
 *
 * Responsibilities:
 * - Canonical key and step normalization (preserving literal '+' as "Plus" and supporting
 *   extended punctuation, navigation, function, and numpad keys)
 * - Resilient KeyboardEvent formatting (ignoring lock, dead, IME, and AltGraph keys)
 * - Two-step chord matching supporting both releasing and holding single or multi-modifier prefixes
 * - Effective shortcut resolution, valid custom override counting, and search/category filtering
 * - Conflict detection across both IDE commands and built-in Monaco editor shortcuts
 * - Priority-aware dispatch table compilation (custom user overrides always beat defaults,
 *   and duplicate 2-step chords are deduplicated)
 *
 * Official Documentation:
 * - KeyboardEvent API (MDN): https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent
 * - KeyboardEvent.code (MDN): https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/code
 * - TypeScript Classes: https://www.typescriptlang.org/docs/handbook/2/classes.html
 */

import {
  IDE_SHORTCUT_COMMANDS,
  MONACO_BUILT_IN_SHORTCUTS,
  MonacoBuiltInShortcut,
  SHORTCUT_COMMANDS_BY_ID,
  ShortcutCategory,
  ShortcutCommandDefinition,
  ShortcutCommandId,
} from '../data/shortcutCommands';

export interface ActiveShortcutsResult {
  visible: string[];
  all: string[];
  isCustom: boolean;
}

export interface ShortcutConflict {
  commandId: ShortcutCommandId | null;
  commandLabel: string;
  existingShortcut: string;
  reason: 'exact' | 'prefix-overlap' | 'monaco-builtin';
}

export interface ResolvedBindingEntry {
  commandId: ShortcutCommandId;
  steps: string[];
  shortcutLabel: string;
  commandLabel: string;
}

export interface ActiveDispatchTable {
  singleBindings: Map<string, ResolvedBindingEntry>;
  chordPrefixes: Map<string, ResolvedBindingEntry[]>;
}

/**
 * Keys that should never be recorded as standalone shortcut triggers (modifiers, locks,
 * dead keys on international layouts, and IME composition markers).
 */
const NON_TRIGGER_KEYS: ReadonlySet<string> = new Set([
  'Control',
  'Alt',
  'Shift',
  'Meta',
  'AltGraph',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'OS',
  'Fn',
  'FnLock',
  'Dead',
  'Process',
  'Unidentified',
]);

/**
 * Encapsulated domain engine for parsing, resolving, validating, filtering, and dispatching
 * keyboard shortcuts and two-key chords.
 */
export class ShortcutEngine {
  private readonly commands: readonly ShortcutCommandDefinition[];
  private readonly commandsById: Readonly<Record<ShortcutCommandId, ShortcutCommandDefinition>>;
  private readonly monacoBuiltIns: ReadonlyArray<MonacoBuiltInShortcut>;

  constructor(
    commands: readonly ShortcutCommandDefinition[] = IDE_SHORTCUT_COMMANDS,
    monacoBuiltIns: ReadonlyArray<MonacoBuiltInShortcut> = MONACO_BUILT_IN_SHORTCUTS
  ) {
    this.commands = commands;
    this.monacoBuiltIns = monacoBuiltIns;
    this.commandsById =
      commands === IDE_SHORTCUT_COMMANDS
        ? SHORTCUT_COMMANDS_BY_ID
        : commands.reduce(
            (acc, cmd) => {
              acc[cmd.id] = cmd;
              return acc;
            },
            {} as Record<ShortcutCommandId, ShortcutCommandDefinition>
          );
  }

  /** Returns all registered IDE shortcut command definitions */
  public getCommands(): readonly ShortcutCommandDefinition[] {
    return this.commands;
  }

  /** Looks up a single command definition by ID in O(1) time */
  public getCommandById(commandId: ShortcutCommandId): ShortcutCommandDefinition | undefined {
    return this.commandsById[commandId];
  }

  /** Returns built-in Monaco editor reference shortcuts */
  public getMonacoBuiltIns(): ReadonlyArray<MonacoBuiltInShortcut> {
    return this.monacoBuiltIns;
  }

  /**
   * Normalizes a single key token into a canonical display format
   * (e.g. "comma" -> ",", "+" -> "Plus", "arrowup" -> "Up").
   */
  public normalizeBaseKeyToken(rawKey: string): string {
    const trimmed = rawKey.trim();
    if (!trimmed) return '';
    const lower = trimmed.toLowerCase();
    if (lower === '+' || lower === 'plus' || lower === 'add') return 'Plus';
    if (lower === '-' || lower === 'minus' || lower === 'subtract') return '-';
    if (lower === '=' || lower === 'equal' || lower === 'equals') return '=';
    if (lower === 'comma') return ',';
    if (lower === 'period') return '.';
    if (lower === 'slash') return '/';
    if (lower === 'backslash') return '\\';
    if (lower === 'bracketleft') return '[';
    if (lower === 'bracketright') return ']';
    if (lower === 'semicolon') return ';';
    if (lower === 'quote') return "'";
    if (lower === 'backquote') return '`';
    if (lower === 'space' || lower === ' ') return 'Space';
    if (lower === 'escape' || lower === 'esc') return 'Esc';
    if (lower === 'enter' || lower === 'return') return 'Enter';
    if (lower === 'tab') return 'Tab';
    if (lower === 'backspace') return 'Backspace';
    if (lower === 'delete' || lower === 'del') return 'Delete';
    if (lower === 'insert' || lower === 'ins') return 'Insert';
    if (lower === 'home') return 'Home';
    if (lower === 'end') return 'End';
    if (lower === 'pageup') return 'PageUp';
    if (lower === 'pagedown') return 'PageDown';
    if (lower === 'arrowup' || lower === 'up') return 'Up';
    if (lower === 'arrowdown' || lower === 'down') return 'Down';
    if (lower === 'arrowleft' || lower === 'left') return 'Left';
    if (lower === 'arrowright' || lower === 'right') return 'Right';
    if (/^f([1-9]|1[0-2])$/.test(lower)) return lower.toUpperCase();
    if (/^numpad[0-9]$/.test(lower)) return `Numpad${lower.slice(6)}`;
    if (trimmed.length === 1) return trimmed.toUpperCase();
    return trimmed[0].toUpperCase() + trimmed.slice(1);
  }

  /**
   * Normalizes a single chord step (e.g. "alt+shift+s" -> "Alt+Shift+S", "ctrl++" -> "Ctrl+Plus").
   * Preserves literal '+' keys instead of discarding them when splitting on '+'.
   */
  public normalizeShortcutStep(rawStep: string): string {
    const trimmed = rawStep.trim();
    if (!trimmed) return '';

    // Preserve a standalone '+' or a trailing '++' (e.g. "Ctrl++") before splitting on '+'
    let prepared = trimmed;
    if (prepared === '+') {
      prepared = 'Plus';
    } else if (prepared.endsWith('++')) {
      prepared = `${prepared.slice(0, -1)}Plus`;
    }

    const parts = prepared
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
      if (
        lower === 'ctrl' ||
        lower === 'control' ||
        lower === 'cmd' ||
        lower === 'meta' ||
        lower === 'cmdorctrl'
      ) {
        hasCtrl = true;
      } else if (lower === 'alt' || lower === 'option' || lower === 'opt') {
        hasAlt = true;
      } else if (lower === 'shift') {
        hasShift = true;
      } else {
        baseKey = this.normalizeBaseKeyToken(part);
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
   * Example: "alt+t c" -> "Alt+T C", "shift+alt+f" -> "Alt+Shift+F".
   */
  public normalizeShortcutString(raw: string): string {
    if (!raw) return '';
    const steps = raw
      .trim()
      .split(/\s+/)
      .map(step => this.normalizeShortcutStep(step))
      .filter(Boolean)
      .slice(0, 2);
    return steps.join(' ');
  }

  /** Splits a normalized shortcut string into its 1 or 2 steps */
  public parseShortcutSteps(shortcut: string): string[] {
    const normalized = this.normalizeShortcutString(shortcut);
    return normalized ? normalized.split(' ') : [];
  }

  /**
   * Converts a browser KeyboardEvent into a canonical step string (e.g. "Alt+T", "Ctrl+Shift+S").
   * Uses `e.code` for physical letter, digit, punctuation, and navigation keys so Option/Alt
   * combinations work consistently across macOS, Linux, and Windows.
   * Returns null for non-trigger keys (modifiers, CapsLock, AltGraph, Dead, Process, etc.).
   */
  public formatKeyEventStep(e: KeyboardEvent): string | null {
    if (NON_TRIGGER_KEYS.has(e.key)) {
      return null;
    }

    let baseKey = '';
    if (e.code && /^Key[A-Z]$/.test(e.code)) {
      baseKey = e.code.slice(3);
    } else if (e.code && /^Digit[0-9]$/.test(e.code)) {
      baseKey = e.code.slice(5);
    } else if (e.code && /^Numpad[0-9]$/.test(e.code)) {
      baseKey = e.code;
    } else if (e.code === 'NumpadAdd') {
      baseKey = 'Plus';
    } else if (e.code === 'NumpadSubtract' || e.code === 'Minus') {
      baseKey = '-';
    } else if (e.code === 'NumpadMultiply') {
      baseKey = '*';
    } else if (e.code === 'NumpadDivide' || e.code === 'Slash') {
      baseKey = '/';
    } else if (e.code === 'NumpadDecimal' || e.code === 'Period') {
      baseKey = '.';
    } else if (e.code === 'NumpadEnter' || e.code === 'Enter') {
      baseKey = 'Enter';
    } else if (e.code === 'Equal') {
      // Avoid emitting "Ctrl+Shift++" when Shift+= produces '+'; unshifted '+' maps to "Plus"
      baseKey = e.key === '+' && !e.shiftKey ? 'Plus' : '=';
    } else if (e.code === 'Comma') {
      baseKey = ',';
    } else if (e.code === 'Backslash') {
      baseKey = '\\';
    } else if (e.code === 'BracketLeft') {
      baseKey = '[';
    } else if (e.code === 'BracketRight') {
      baseKey = ']';
    } else if (e.code === 'Semicolon') {
      baseKey = ';';
    } else if (e.code === 'Quote') {
      baseKey = "'";
    } else if (e.code === 'Backquote') {
      baseKey = '`';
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
    } else if (e.code === 'Home') {
      baseKey = 'Home';
    } else if (e.code === 'End') {
      baseKey = 'End';
    } else if (e.code === 'PageUp') {
      baseKey = 'PageUp';
    } else if (e.code === 'PageDown') {
      baseKey = 'PageDown';
    } else if (e.code === 'Insert') {
      baseKey = 'Insert';
    } else if (e.code === 'Delete') {
      baseKey = 'Delete';
    } else if (e.code === 'Backspace') {
      baseKey = 'Backspace';
    } else if (e.code === 'Tab') {
      baseKey = 'Tab';
    } else if (e.code === 'Escape') {
      baseKey = 'Esc';
    } else if (e.code && /^F([1-9]|1[0-2])$/.test(e.code)) {
      baseKey = e.code;
    } else {
      baseKey = this.normalizeBaseKeyToken(e.key);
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
   * Supports BOTH typing styles for single- and multi-modifier prefixes:
   * 1. Releasing modifiers before the second key: e.g. Alt+T then C, or Ctrl+Alt+T then C
   * 2. Keeping the prefix modifier(s) held for the second key: e.g. Alt+T then Alt+C,
   *    or Ctrl+Alt+T then Ctrl+Alt+C
   */
  public matchesChordSecondStep(
    eventStep: string,
    expectedSecondStep: string,
    prefixStep: string
  ): boolean {
    if (eventStep === expectedSecondStep) {
      return true;
    }

    // Only synthesize held-modifier variants when the expected second step is a plain key
    if (!expectedSecondStep.includes('+')) {
      const lastPlusIdx = prefixStep.lastIndexOf('+');
      if (lastPlusIdx > 0) {
        const prefixModifiers = prefixStep.slice(0, lastPlusIdx + 1);
        if (eventStep === `${prefixModifiers}${expectedSecondStep}`) {
          return true;
        }
      }
      if (prefixStep.includes('Alt+') && eventStep === `Alt+${expectedSecondStep}`) {
        return true;
      }
      if (prefixStep.includes('Ctrl+') && eventStep === `Ctrl+${expectedSecondStep}`) {
        return true;
      }
    }

    return false;
  }

  /**
   * Returns the primary display shortcut for a command, taking user custom overrides into account.
   * Note: An explicit empty string `""` in `customShortcuts[id]` means the user intentionally unbound it.
   */
  public getEffectivePrimaryShortcut(
    commandId: ShortcutCommandId,
    customShortcuts: Record<string, string>
  ): string {
    if (Object.prototype.hasOwnProperty.call(customShortcuts, commandId)) {
      return this.normalizeShortcutString(customShortcuts[commandId] || '');
    }
    return this.normalizeShortcutString(this.commandsById[commandId]?.defaultShortcut || '');
  }

  /**
   * Returns all active shortcut strings for a command (primary + alternates + silent aliases
   * when not overridden by a custom shortcut).
   */
  public getActiveShortcutsForCommand(
    commandId: ShortcutCommandId,
    customShortcuts: Record<string, string>
  ): ActiveShortcutsResult {
    const def = this.commandsById[commandId];
    if (!def) {
      return { visible: [], all: [], isCustom: false };
    }

    const hasCustom = Object.prototype.hasOwnProperty.call(customShortcuts, commandId);
    if (hasCustom) {
      const customNorm = this.normalizeShortcutString(customShortcuts[commandId] || '');
      return {
        visible: customNorm ? [customNorm] : [],
        all: customNorm ? [customNorm] : [],
        isCustom: true,
      };
    }

    const visible = [
      this.normalizeShortcutString(def.defaultShortcut),
      ...(def.secondaryShortcuts || []).map(s => this.normalizeShortcutString(s)),
    ].filter(Boolean);

    const all = Array.from(
      new Set([
        ...visible,
        ...(def.silentAliases || []).map(s => this.normalizeShortcutString(s)).filter(Boolean),
      ])
    );

    return { visible, all, isCustom: false };
  }

  /**
   * Counts only valid, recognised command IDs currently overridden in `customShortcuts`,
   * ignoring any stale or unknown keys from older imported preferences files.
   */
  public countActiveCustomOverrides(customShortcuts: Record<string, string>): number {
    let count = 0;
    for (const key of Object.keys(customShortcuts)) {
      if (Object.prototype.hasOwnProperty.call(this.commandsById, key)) {
        count++;
      }
    }
    return count;
  }

  /**
   * Detects whether a candidate shortcut conflicts with any other active IDE command
   * (exact collision or 1-step vs. 2-step prefix overlap) or with any built-in Monaco
   * editor shortcut (since global IDE bindings run in capture phase before Monaco).
   */
  public findShortcutConflicts(
    targetCommandId: ShortcutCommandId,
    candidateShortcut: string,
    customShortcuts: Record<string, string>
  ): ShortcutConflict[] {
    const candidateSteps = this.parseShortcutSteps(candidateShortcut);
    if (candidateSteps.length === 0) return [];
    const candidateJoined = candidateSteps.join(' ');

    const conflicts: ShortcutConflict[] = [];

    for (const def of this.commands) {
      if (def.id === targetCommandId) continue;
      const { all } = this.getActiveShortcutsForCommand(def.id, customShortcuts);
      for (const existing of all) {
        const existingSteps = this.parseShortcutSteps(existing);
        if (existingSteps.length === 0) continue;

        if (candidateJoined === existingSteps.join(' ')) {
          conflicts.push({
            commandId: def.id,
            commandLabel: `${def.category}: ${def.label}`,
            existingShortcut: existing,
            reason: 'exact',
          });
        } else if (
          (candidateSteps.length === 1 &&
            existingSteps.length === 2 &&
            candidateSteps[0] === existingSteps[0]) ||
          (candidateSteps.length === 2 &&
            existingSteps.length === 1 &&
            candidateSteps[0] === existingSteps[0])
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

    // Check against built-in Monaco editor shortcuts so users know if a custom override will intercept them
    for (const monacoItem of this.monacoBuiltIns) {
      const monacoSteps = this.parseShortcutSteps(monacoItem.shortcut);
      if (monacoSteps.length === 0) continue;

      const isExact = candidateJoined === monacoSteps.join(' ');
      const isPrefixOverlap =
        (candidateSteps.length === 1 &&
          monacoSteps.length === 2 &&
          candidateSteps[0] === monacoSteps[0]) ||
        (candidateSteps.length === 2 &&
          monacoSteps.length === 1 &&
          candidateSteps[0] === monacoSteps[0]);

      if (isExact || isPrefixOverlap) {
        conflicts.push({
          commandId: null,
          commandLabel: `Monaco Editor: ${monacoItem.description}`,
          existingShortcut: monacoSteps.join(' '),
          reason: 'monaco-builtin',
        });
      }
    }

    return conflicts;
  }

  /**
   * Builds the active dispatch table for the global capture-phase keydown handler.
   * Registers user-customized overrides before default bindings so custom overrides always
   * take priority, deduplicates identical 2-step chords, and skips native-editor commands
   * unless explicitly customized by the user.
   */
  public buildActiveDispatchTable(customShortcuts: Record<string, string>): ActiveDispatchTable {
    const singleBindings = new Map<string, ResolvedBindingEntry>();
    const chordPrefixes = new Map<string, ResolvedBindingEntry[]>();
    const seenExactChords = new Set<string>();

    const registerCommand = (def: ShortcutCommandDefinition, bindings: string[]) => {
      for (const binding of bindings) {
        const steps = this.parseShortcutSteps(binding);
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
          const chordKey = `${steps[0]} ${steps[1]}`;
          if (seenExactChords.has(chordKey)) continue;
          seenExactChords.add(chordKey);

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
    };

    // Pass 1: Custom user overrides always take priority over default bindings
    for (const def of this.commands) {
      const { all, isCustom } = this.getActiveShortcutsForCommand(def.id, customShortcuts);
      if (isCustom) {
        registerCommand(def, all);
      }
    }

    // Pass 2: Built-in default bindings (skipping native browser/Monaco commands)
    for (const def of this.commands) {
      const { all, isCustom } = this.getActiveShortcutsForCommand(def.id, customShortcuts);
      if (isCustom || def.nativeEditorHandled) continue;
      registerCommand(def, all);
    }

    return { singleBindings, chordPrefixes };
  }

  /**
   * Filters IDE commands by menu category and search query across label, category,
   * description, default shortcut, and all active shortcuts (including silent aliases).
   */
  public filterCommands(
    category: 'All' | ShortcutCategory,
    searchQuery: string,
    customShortcuts: Record<string, string>
  ): ShortcutCommandDefinition[] {
    const q = searchQuery.trim().toLowerCase();
    return this.commands.filter(cmd => {
      if (category !== 'All' && cmd.category !== category) return false;
      if (!q) return true;
      const active = this.getActiveShortcutsForCommand(cmd.id, customShortcuts);
      return (
        cmd.label.toLowerCase().includes(q) ||
        cmd.category.toLowerCase().includes(q) ||
        cmd.description.toLowerCase().includes(q) ||
        cmd.defaultShortcut.toLowerCase().includes(q) ||
        active.all.some(s => s.toLowerCase().includes(q))
      );
    });
  }

  /** Filters built-in Monaco editor shortcuts by search query */
  public filterMonacoBuiltInShortcuts(searchQuery: string): MonacoBuiltInShortcut[] {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [...this.monacoBuiltIns];
    return this.monacoBuiltIns.filter(
      item =>
        item.shortcut.toLowerCase().includes(q) || item.description.toLowerCase().includes(q)
    );
  }
}

/** Shared singleton engine instance used across Monarch IDE */
export const shortcutEngine = new ShortcutEngine();
