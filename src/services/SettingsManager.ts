/**
 * Encapsulated IDE Settings Manager for Monarch IDE.
 * Owns factory defaults, schema validation/normalization (with prototype-pollution protection
 * and path sanitization), light/dark theme polarity synchronization, localStorage persistence,
 * cross-tab StorageEvent parsing, and HTML root `.dark` / `color-scheme` DOM synchronization.
 * Strictly separate from Clockie H2 v1.6 bridge sessionId (which stays in per-tab sessionStorage).
 *
 * Official Documentation:
 * - Window.localStorage API (MDN): https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage
 * - StorageEvent API (MDN): https://developer.mozilla.org/en-US/docs/Web/API/StorageEvent
 * - Tailwind CSS Dark Mode: https://tailwindcss.com/docs/dark-mode
 */

import { DirectStartupDriveMode, EditorTheme, IdeSettings, UiColorMode } from '../types/ide';
import { fileSystemService } from './FileSystemService';

export const IDE_SETTINGS_STORAGE_KEY = 'monarch_ide_preferences_v1' as const;

export interface ImportLocationMetadata {
  provider: string;
  folder: string;
  filename: string;
}

/**
 * Standalone service managing IDE preference lifecycle, invariants, and storage persistence.
 */
export class SettingsManager {
  private readonly storageKey: string;
  private readonly lightEditorThemes: ReadonlySet<EditorTheme> = new Set(['freshfood-light', 'vs']);
  private readonly validEditorThemes: ReadonlySet<EditorTheme> = new Set([
    'freshfood-dark',
    'freshfood-cyber',
    'freshfood-light',
    'vs-dark',
    'vs',
    'hc-black',
  ]);
  private readonly forbiddenObjectKeys: ReadonlySet<string> = new Set([
    '__proto__',
    'constructor',
    'prototype',
  ]);

  constructor(storageKey: string = IDE_SETTINGS_STORAGE_KEY) {
    this.storageKey = storageKey;
  }

  public getStorageKey(): string {
    return this.storageKey;
  }

  /** Returns today's local date formatted as yyyy-MM-dd (e.g. "2026-12-16"). */
  public getTodayIsoDate(date = new Date()): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /** Returns the current four-digit year string (e.g. "2026"). */
  public getCurrentYearString(date = new Date()): string {
    return String(date.getFullYear());
  }

  /** Builds the default preferences export filename for today's date. */
  public buildDatedPreferencesFilename(date = new Date()): string {
    return `ide-preferences-${this.getTodayIsoDate(date)}.json`;
  }

  /** Checks whether an editor theme belongs to the light polarity family. */
  public isLightEditorTheme(theme: EditorTheme): boolean {
    return this.lightEditorThemes.has(theme);
  }

  /** Builds default IDE settings anchored to the current year and date. */
  public createDefaults(date = new Date()): IdeSettings {
    return {
      colorMode: 'dark',
      editorTheme: 'freshfood-dark',
      lastDarkEditorTheme: 'freshfood-dark',
      lastLightEditorTheme: 'freshfood-light',
      fontSize: 13.5,
      tabSize: 2,
      wordWrap: true,
      minimap: true,
      sidebarWidth: 260,
      sidebarOpen: true,
      sidebarDefaultFoldersExpanded: false,
      preferencesExportProvider: 'pcloud',
      preferencesExportFolder: `${this.getCurrentYearString(date)}/downloads`,
      preferencesExportFilename: this.buildDatedPreferencesFilename(date),
      preferencesUseAutoDateFilename: true,
      preferencesLastImportProvider: '',
      preferencesLastImportFolder: '',
      preferencesLastImportFile: '',
      directStartupDriveMode: 'all',
      directStartupDrive: '',
      knownBridgeDrives: [],
      defaultStartupFolderDrive: 'pcloud',
      monarchShortcutFolder: 'tmp',
      customShortcuts: {},
    };
  }

  /**
   * Validates and normalizes an untrusted settings object (from localStorage, partial patches,
   * or imported JSON) against safe defaults. Ensures colorMode and editorTheme stay synchronized
   * and blocks prototype-pollution keys inside customShortcuts.
   */
  public normalize(raw: unknown): IdeSettings {
    const defaults = this.createDefaults();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return defaults;
    }

    const input = raw as Partial<IdeSettings>;
    const rawColorMode: UiColorMode = input.colorMode === 'light' ? 'light' : 'dark';

    let lastDarkEditorTheme: EditorTheme =
      input.lastDarkEditorTheme &&
      this.validEditorThemes.has(input.lastDarkEditorTheme) &&
      !this.isLightEditorTheme(input.lastDarkEditorTheme)
        ? input.lastDarkEditorTheme
        : defaults.lastDarkEditorTheme;

    let lastLightEditorTheme: EditorTheme =
      input.lastLightEditorTheme &&
      this.validEditorThemes.has(input.lastLightEditorTheme) &&
      this.isLightEditorTheme(input.lastLightEditorTheme)
        ? input.lastLightEditorTheme
        : defaults.lastLightEditorTheme;

    const hasValidEditorTheme =
      Boolean(input.editorTheme) && this.validEditorThemes.has(input.editorTheme as EditorTheme);

    // Keep colorMode and editorTheme polarity synchronized on load/import
    const editorTheme: EditorTheme = hasValidEditorTheme
      ? (input.editorTheme as EditorTheme)
      : rawColorMode === 'light'
      ? lastLightEditorTheme
      : lastDarkEditorTheme;

    const colorMode: UiColorMode = this.isLightEditorTheme(editorTheme) ? 'light' : 'dark';
    if (colorMode === 'light') {
      lastLightEditorTheme = editorTheme;
    } else {
      lastDarkEditorTheme = editorTheme;
    }

    const useAutoDate =
      typeof input.preferencesUseAutoDateFilename === 'boolean'
        ? input.preferencesUseAutoDateFilename
        : defaults.preferencesUseAutoDateFilename;

    const rawExportFilename =
      typeof input.preferencesExportFilename === 'string' && input.preferencesExportFilename.trim()
        ? input.preferencesExportFilename.trim()
        : defaults.preferencesExportFilename;

    // Automatically refresh dated filenames to today's date when auto-date mode is active
    const exportFilename = useAutoDate ? this.buildDatedPreferencesFilename() : rawExportFilename;

    const fontSize =
      typeof input.fontSize === 'number' &&
      Number.isFinite(input.fontSize) &&
      input.fontSize >= 10 &&
      input.fontSize <= 28
        ? Math.round(input.fontSize * 2) / 2
        : defaults.fontSize;

    const sidebarWidth =
      typeof input.sidebarWidth === 'number' &&
      Number.isFinite(input.sidebarWidth) &&
      input.sidebarWidth >= 180 &&
      input.sidebarWidth <= 560
        ? Math.round(input.sidebarWidth)
        : defaults.sidebarWidth;

    const customShortcuts: Record<string, string> = {};
    if (
      input.customShortcuts &&
      typeof input.customShortcuts === 'object' &&
      !Array.isArray(input.customShortcuts)
    ) {
      for (const [key, value] of Object.entries(input.customShortcuts)) {
        const cleanKey = typeof key === 'string' ? key.trim() : '';
        if (!cleanKey || this.forbiddenObjectKeys.has(cleanKey) || typeof value !== 'string') {
          continue;
        }
        customShortcuts[cleanKey] = value.trim();
      }
    }

    return {
      colorMode,
      editorTheme,
      lastDarkEditorTheme,
      lastLightEditorTheme,
      fontSize,
      tabSize:
        typeof input.tabSize === 'number' && [2, 4, 8].includes(input.tabSize)
          ? input.tabSize
          : defaults.tabSize,
      wordWrap: typeof input.wordWrap === 'boolean' ? input.wordWrap : defaults.wordWrap,
      minimap: typeof input.minimap === 'boolean' ? input.minimap : defaults.minimap,
      sidebarWidth,
      sidebarOpen: typeof input.sidebarOpen === 'boolean' ? input.sidebarOpen : defaults.sidebarOpen,
      sidebarDefaultFoldersExpanded:
        typeof input.sidebarDefaultFoldersExpanded === 'boolean'
          ? input.sidebarDefaultFoldersExpanded
          : defaults.sidebarDefaultFoldersExpanded,
      preferencesExportProvider:
        typeof input.preferencesExportProvider === 'string' &&
        input.preferencesExportProvider.trim()
          ? input.preferencesExportProvider.trim()
          : defaults.preferencesExportProvider,
      preferencesExportFolder:
        typeof input.preferencesExportFolder === 'string'
          ? fileSystemService.normalizeRelativePath(input.preferencesExportFolder)
          : defaults.preferencesExportFolder,
      preferencesExportFilename: exportFilename,
      preferencesUseAutoDateFilename: useAutoDate,
      preferencesLastImportProvider:
        typeof input.preferencesLastImportProvider === 'string'
          ? input.preferencesLastImportProvider.trim()
          : '',
      preferencesLastImportFolder:
        typeof input.preferencesLastImportFolder === 'string'
          ? fileSystemService.normalizeRelativePath(input.preferencesLastImportFolder)
          : '',
      preferencesLastImportFile:
        typeof input.preferencesLastImportFile === 'string'
          ? input.preferencesLastImportFile.trim()
          : '',
      directStartupDriveMode:
        input.directStartupDriveMode === 'single' || input.directStartupDriveMode === 'none'
          ? (input.directStartupDriveMode as DirectStartupDriveMode)
          : 'all',
      directStartupDrive:
        typeof input.directStartupDrive === 'string' ? input.directStartupDrive.trim() : '',
      knownBridgeDrives: Array.isArray(input.knownBridgeDrives)
        ? Array.from(
            new Set(
              input.knownBridgeDrives
                .filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
                .map(d => d.trim())
            )
          )
        : [],
      defaultStartupFolderDrive:
        typeof input.defaultStartupFolderDrive === 'string' &&
        input.defaultStartupFolderDrive.trim() &&
        input.defaultStartupFolderDrive.trim() !== 'all'
          ? input.defaultStartupFolderDrive.trim()
          : typeof input.directStartupDrive === 'string' &&
              input.directStartupDrive.trim() &&
              input.directStartupDrive.trim() !== 'all'
            ? input.directStartupDrive.trim()
            : defaults.defaultStartupFolderDrive,
      monarchShortcutFolder:
        typeof input.monarchShortcutFolder === 'string'
          ? fileSystemService.normalizeRelativePath(input.monarchShortcutFolder)
          : defaults.monarchShortcutFolder,
      customShortcuts,
    };
  }

  /**
   * Switches the entire IDE between light and dark modes while restoring the matching Monaco theme.
   */
  public applyColorMode(current: IdeSettings, mode: UiColorMode): IdeSettings {
    const nextTheme: EditorTheme =
      mode === 'light'
        ? this.isLightEditorTheme(current.editorTheme)
          ? current.editorTheme
          : current.lastLightEditorTheme
        : !this.isLightEditorTheme(current.editorTheme)
        ? current.editorTheme
        : current.lastDarkEditorTheme;

    return {
      ...current,
      colorMode: mode,
      editorTheme: nextTheme,
    };
  }

  /** Toggles between light and dark IDE modes. */
  public toggleColorMode(current: IdeSettings): IdeSettings {
    const nextMode: UiColorMode = current.colorMode === 'dark' ? 'light' : 'dark';
    return this.applyColorMode(current, nextMode);
  }

  /** Selects a Monaco editor theme and synchronizes the IDE shell to matching light/dark polarity. */
  public applyEditorTheme(current: IdeSettings, theme: EditorTheme): IdeSettings {
    if (!this.validEditorThemes.has(theme)) {
      return current;
    }
    const light = this.isLightEditorTheme(theme);
    return {
      ...current,
      colorMode: light ? 'light' : 'dark',
      editorTheme: theme,
      lastLightEditorTheme: light ? theme : current.lastLightEditorTheme,
      lastDarkEditorTheme: !light ? theme : current.lastDarkEditorTheme,
    };
  }

  /**
   * Applies a partial settings patch through normalization so all invariants (clamped numbers,
   * sanitized relative folder paths, safe shortcut keys, synced theme polarity) always hold.
   */
  public applyPatch(current: IdeSettings, patch: Partial<IdeSettings>): IdeSettings {
    let base = current;
    if (patch.editorTheme && this.validEditorThemes.has(patch.editorTheme)) {
      base = this.applyEditorTheme(base, patch.editorTheme);
    } else if (patch.colorMode && patch.colorMode !== current.colorMode) {
      base = this.applyColorMode(base, patch.colorMode);
    }
    const { colorMode: _ignoredMode, editorTheme: _ignoredTheme, ...restPatch } = patch;
    return this.normalize({ ...base, ...restPatch });
  }

  /**
   * Normalizes an imported JSON preferences payload while preserving the import location metadata.
   */
  public importFromJson(
    rawJson: unknown,
    importLocationUsed?: ImportLocationMetadata
  ): IdeSettings {
    const normalized = this.normalize(rawJson);
    if (importLocationUsed) {
      normalized.preferencesLastImportProvider = importLocationUsed.provider.trim();
      normalized.preferencesLastImportFolder = fileSystemService.normalizeRelativePath(
        importLocationUsed.folder
      );
      normalized.preferencesLastImportFile = importLocationUsed.filename.trim();
    }
    return normalized;
  }

  /** Loads and normalizes IDE settings from window.localStorage. */
  public load(): IdeSettings {
    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (!raw) return this.createDefaults();
      return this.normalize(JSON.parse(raw));
    } catch {
      return this.createDefaults();
    }
  }

  /** Persists IDE settings to window.localStorage, ignoring quota/sandbox errors. */
  public save(settings: IdeSettings): void {
    try {
      window.localStorage.setItem(this.storageKey, JSON.stringify(settings, null, 2));
    } catch {
      // Ignore storage quota or sandbox errors
    }
  }

  /**
   * Parses a cross-tab window "storage" event for this settings key, returning normalized settings
   * when another browser tab updated preferences or cleared localStorage.
   */
  public parseStorageEvent(event: StorageEvent): IdeSettings | null {
    if (event.storageArea !== window.localStorage) return null;
    if (event.key !== null && event.key !== this.storageKey) return null;
    if (event.newValue === null) {
      return this.createDefaults();
    }
    try {
      return this.normalize(JSON.parse(event.newValue));
    } catch {
      return null;
    }
  }

  /** Synchronizes the HTML root `.dark` class and native browser `color-scheme` property. */
  public applyDocumentColorMode(mode: UiColorMode, root: HTMLElement = document.documentElement): void {
    if (mode === 'dark') {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
  }
}

/** Shared singleton instance used across Monarch IDE */
export const settingsManager = new SettingsManager();
