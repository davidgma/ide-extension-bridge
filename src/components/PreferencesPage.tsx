/**
 * Full-Page Preferences Editor Tab (Edit -> Preferences / Ctrl+,).
 * Composes focused section modules for Appearance & Theme, Editor & Workspace Layout,
 * Cloud Startup & Drives, and Preferences Backup & Cloud JSON Sync.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Tailwind CSS Dark Mode: https://tailwindcss.com/docs/dark-mode
 * - Window.localStorage API: https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import {
  CloudProvider,
  EditorTheme,
  H2DriveStatus,
  IdeSettings,
  UiColorMode,
} from '../types/ide';
import { DriveEntriesResult } from './CloudFolderPickerModal';
import { PreferencesAppearanceSection } from './preferences/PreferencesAppearanceSection';
import { PreferencesEditorSection } from './preferences/PreferencesEditorSection';
import { PreferencesCloudSection } from './preferences/PreferencesCloudSection';
import { PreferencesBackupSection } from './preferences/PreferencesBackupSection';

interface PreferencesPageProps {
  settings: IdeSettings;
  isBridgeConnected: boolean;
  drives?: Record<string, H2DriveStatus>;
  availableDrives: CloudProvider[];
  listDriveEntries: (params: {
    provider: CloudProvider;
    basePath?: string;
    baseFolderId?: string;
    maxDepth?: number;
  }) => Promise<DriveEntriesResult>;
  onSetColorMode: (mode: UiColorMode) => void;
  onSetEditorTheme: (theme: EditorTheme) => void;
  onUpdateSettings: (patch: Partial<IdeSettings>) => void;
  onOpenExportPreferences: () => void;
  onOpenImportPreferences: () => void;
  onResetPreferences: () => void;
  onClose: () => void;
}

export const PreferencesPage: React.FC<PreferencesPageProps> = ({
  settings,
  isBridgeConnected,
  drives,
  availableDrives,
  listDriveEntries,
  onSetColorMode,
  onSetEditorTheme,
  onUpdateSettings,
  onOpenExportPreferences,
  onOpenImportPreferences,
  onResetPreferences,
  onClose,
}) => {
  return (
    <div className="h-full w-full flex flex-col bg-slate-50 dark:bg-[#18181b] text-slate-900 dark:text-zinc-200 select-auto overflow-hidden">
      {/* Top Page Title & Close Action */}
      <div className="px-6 py-3.5 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#1c1c20] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-500/30 flex items-center justify-center shrink-0">
            <SlidersHorizontal className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                Preferences
              </h1>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 shrink-0">
                Auto-Saved to localStorage
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400 truncate mt-0.5">
              Customize appearance, Monaco editor behavior, and cloud JSON preference profiles.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          title="Close tab (Esc)"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 border border-slate-300 dark:border-zinc-700 text-xs font-medium transition shrink-0"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Close</span>
          <kbd className="text-[10px] font-mono px-1 py-0.2 rounded bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-slate-500 dark:text-zinc-400">
            Esc
          </kbd>
        </button>
      </div>

      {/* Scrollable Settings Body */}
      <div className="flex-1 overflow-y-auto p-6">
        <div className="max-w-4xl mx-auto space-y-6">
          <PreferencesAppearanceSection
            settings={settings}
            onSetColorMode={onSetColorMode}
            onSetEditorTheme={onSetEditorTheme}
          />
          <PreferencesEditorSection
            settings={settings}
            onUpdateSettings={onUpdateSettings}
          />
          <PreferencesCloudSection
            settings={settings}
            isBridgeConnected={isBridgeConnected}
            drives={drives}
            availableDrives={availableDrives}
            listDriveEntries={listDriveEntries}
            onUpdateSettings={onUpdateSettings}
          />
          <PreferencesBackupSection
            settings={settings}
            isBridgeConnected={isBridgeConnected}
            onOpenExportPreferences={onOpenExportPreferences}
            onOpenImportPreferences={onOpenImportPreferences}
            onResetPreferences={onResetPreferences}
          />
        </div>
      </div>
    </div>
  );
};
