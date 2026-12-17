/**
 * Preferences Backup & Cloud JSON Sync Section Component.
 * Displays default export/import cloud locations and triggers Export, Import, and inline Reset.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 */

import React, { useState } from 'react';
import { HardDrive, Download, Upload, RotateCcw } from 'lucide-react';
import { IdeSettings } from '../../types/ide';

interface PreferencesBackupSectionProps {
  settings: IdeSettings;
  isBridgeConnected: boolean;
  onOpenExportPreferences: () => void;
  onOpenImportPreferences: () => void;
  onResetPreferences: () => void;
}

export const PreferencesBackupSection: React.FC<PreferencesBackupSectionProps> = ({
  settings,
  isBridgeConnected,
  onOpenExportPreferences,
  onOpenImportPreferences,
  onResetPreferences,
}) => {
  const [confirmingReset, setConfirmingReset] = useState(false);

  return (
    <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#1e1e22] overflow-hidden shadow-2xs">
      <div className="px-5 py-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/60 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HardDrive className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <h2 className="text-xs font-semibold text-slate-900 dark:text-white">
            Preferences Backup &amp; Cloud JSON Sync
          </h2>
        </div>
        <span
          className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
            isBridgeConnected
              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30'
              : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400 border-slate-300 dark:border-zinc-700'
          }`}
        >
          {isBridgeConnected ? 'Cloud Drives Ready' : 'Local Download/Upload Fallback'}
        </span>
      </div>

      <div className="p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800">
            <div className="text-[11px] text-slate-500 dark:text-zinc-400 mb-1">
              Default Cloud Export Target
            </div>
            <div className="font-mono text-slate-800 dark:text-zinc-200 break-all">
              {settings.preferencesExportProvider}/
              {settings.preferencesExportFolder ? `${settings.preferencesExportFolder}/` : ''}
              {settings.preferencesExportFilename}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800">
            <div className="text-[11px] text-slate-500 dark:text-zinc-400 mb-1">
              Most Recent Import Location
            </div>
            <div className="font-mono text-slate-800 dark:text-zinc-200 break-all">
              {settings.preferencesLastImportProvider
                ? `${settings.preferencesLastImportProvider}/${
                    settings.preferencesLastImportFolder
                      ? `${settings.preferencesLastImportFolder}/`
                      : ''
                  }${settings.preferencesLastImportFile || '(folder only)'}`
                : 'None recorded yet (defaults to export folder)'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenExportPreferences}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition shadow-xs"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export to JSON...</span>
            </button>
            <button
              type="button"
              onClick={onOpenImportPreferences}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition shadow-xs"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Import from JSON...</span>
            </button>
          </div>

          {confirmingReset ? (
            <div className="flex items-center gap-2 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-500/40 px-3 py-1.5 rounded-lg">
              <span className="text-xs text-red-800 dark:text-red-200 font-medium">
                Reset all settings to defaults?
              </span>
              <button
                type="button"
                onClick={() => {
                  onResetPreferences();
                  setConfirmingReset(false);
                }}
                className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmingReset(false)}
                className="px-2.5 py-1 rounded bg-white dark:bg-zinc-800 border border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 text-xs transition"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingReset(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-500/40 text-xs font-medium transition"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset Preferences to Defaults</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
