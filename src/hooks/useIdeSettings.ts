/**
 * Persisted IDE Settings & Light/Dark Theme React Adapter Hook.
 * Delegates all defaults, validation/normalization, theme-polarity synchronization, and
 * window.localStorage persistence (completely separate from the Clockie H2 v1.6 sessionId
 * in per-tab window.sessionStorage) to the encapsulated SettingsManager class.
 * Also subscribes to cross-tab `storage` events so preference edits stay synced across open IDE tabs.
 *
 * Official Documentation:
 * - React Hooks (useState, useEffect, useCallback, useRef): https://react.dev/reference/react
 * - Window.localStorage API: https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage
 * - StorageEvent API: https://developer.mozilla.org/en-US/docs/Web/API/StorageEvent
 * - Tailwind CSS Dark Mode: https://tailwindcss.com/docs/dark-mode
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { EditorTheme, IdeSettings, UiColorMode } from '../types/ide';
import {
  IDE_SETTINGS_STORAGE_KEY,
  ImportLocationMetadata,
  settingsManager,
} from '../services/SettingsManager';

export { IDE_SETTINGS_STORAGE_KEY, SettingsManager, settingsManager } from '../services/SettingsManager';
export type { ImportLocationMetadata } from '../services/SettingsManager';

export function getTodayIsoDate(date = new Date()): string {
  return settingsManager.getTodayIsoDate(date);
}

export function getCurrentYearString(date = new Date()): string {
  return settingsManager.getCurrentYearString(date);
}

export function buildDatedPreferencesFilename(date = new Date()): string {
  return settingsManager.buildDatedPreferencesFilename(date);
}

export function createDefaultIdeSettings(date = new Date()): IdeSettings {
  return settingsManager.createDefaults(date);
}

export function isLightEditorTheme(theme: EditorTheme): boolean {
  return settingsManager.isLightEditorTheme(theme);
}

export function normalizeIdeSettings(raw: unknown): IdeSettings {
  return settingsManager.normalize(raw);
}

export function useIdeSettings() {
  const [settings, setSettings] = useState<IdeSettings>(() => settingsManager.load());
  // Skip redundant initial-mount write and avoid echoing updates received from another browser tab
  const skipNextSaveRef = useRef(true);

  // Persist local settings mutations to localStorage
  useEffect(() => {
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    settingsManager.save(settings);
  }, [settings]);

  // Synchronize preferences when updated in another open Monarch IDE browser tab
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      const updated = settingsManager.parseStorageEvent(event);
      if (!updated) return;
      skipNextSaveRef.current = true;
      setSettings(updated);
    };

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // Synchronize HTML `.dark` class and native browser `color-scheme` with settings.colorMode
  useEffect(() => {
    settingsManager.applyDocumentColorMode(settings.colorMode);
  }, [settings.colorMode]);

  /** Switches the entire IDE between light and dark modes while restoring the matching Monaco theme. */
  const setColorMode = useCallback((mode: UiColorMode) => {
    setSettings(prev => settingsManager.applyColorMode(prev, mode));
  }, []);

  /** Toggles between light and dark IDE modes. */
  const toggleColorMode = useCallback(() => {
    setSettings(prev => settingsManager.toggleColorMode(prev));
  }, []);

  /** Selects a Monaco editor theme and automatically switches the IDE shell to matching light/dark mode. */
  const setEditorTheme = useCallback((theme: EditorTheme) => {
    setSettings(prev => settingsManager.applyEditorTheme(prev, theme));
  }, []);

  /** Applies a validated, normalized partial settings update and persists it to localStorage. */
  const updateSettings = useCallback((patch: Partial<IdeSettings>) => {
    setSettings(prev => settingsManager.applyPatch(prev, patch));
  }, []);

  /** Restores all settings to factory defaults. */
  const resetSettings = useCallback(() => {
    setSettings(settingsManager.createDefaults());
  }, []);

  /**
   * Imports a parsed JSON preferences object, overwriting localStorage settings,
   * while giving the import/export location just used precedence if provided.
   */
  const importSettingsFromJson = useCallback(
    (rawJson: unknown, importLocationUsed?: ImportLocationMetadata) => {
      const normalized = settingsManager.importFromJson(rawJson, importLocationUsed);
      setSettings(normalized);
      return normalized;
    },
    []
  );

  return {
    settings,
    setColorMode,
    toggleColorMode,
    setEditorTheme,
    updateSettings,
    resetSettings,
    importSettingsFromJson,
  };
}
