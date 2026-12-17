/**
 * Import Preferences from JSON Modal.
 * Defaults to the most recent cloud folder used to import (or falls back to the
 * Export modal's configured folder), lets the user browse cloud drives and JSON files
 * via Clockie H2 Bridge v1.6, gives the import location just used precedence over any
 * path saved inside the imported JSON, and provides a local file picker fallback.
 *
 * Delegates cloud folder browsing and stale-response guarding to `useCloudDriveBrowser`,
 * and UTF-8 Base64 decoding + JSON validation to `preferencesTransferService`.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - FileReader API: https://developer.mozilla.org/en-US/docs/Web/API/FileReader
 * - TextDecoder API: https://developer.mozilla.org/en-US/docs/Web/API/TextDecoder
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  X,
  Upload,
  Folder,
  FileJson,
  HardDrive,
  ChevronRight,
  ArrowUp,
  RefreshCw,
  AlertCircle,
  Laptop,
  Loader2,
  Check,
} from 'lucide-react';
import { CloudProvider, IdeSettings } from '../types/ide';
import { settingsManager } from '../services/SettingsManager';
import { preferencesTransferService } from '../services/PreferencesTransferService';
import { DriveEntriesResult } from './CloudFolderPickerModal';
import { H2FileMetadata, H2ReadFileRes } from '../services/H2BridgeClient';
import { useCloudDriveBrowser } from '../hooks/useCloudDriveBrowser';

interface PreferencesImportModalProps {
  isOpen: boolean;
  settings: IdeSettings;
  isBridgeConnected: boolean;
  availableDrives: CloudProvider[];
  listDriveEntries: (params: {
    provider: CloudProvider;
    basePath?: string;
    baseFolderId?: string;
    maxDepth?: number;
  }) => Promise<DriveEntriesResult>;
  readRawCloudFile: (params: {
    provider: CloudProvider;
    relativePath: string;
    fileId?: string;
  }) => Promise<H2ReadFileRes>;
  onImportPreferences: (
    rawJson: unknown,
    importLocationUsed?: { provider: string; folder: string; filename: string }
  ) => IdeSettings;
  onImportSuccess: (message: string) => void;
  onClose: () => void;
}

export const PreferencesImportModal: React.FC<PreferencesImportModalProps> = ({
  isOpen,
  settings,
  isBridgeConnected,
  availableDrives,
  listDriveEntries,
  readRawCloudFile,
  onImportPreferences,
  onImportSuccess,
  onClose,
}) => {
  const [selectedFile, setSelectedFile] = useState<H2FileMetadata | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const localFileInputRef = useRef<HTMLInputElement>(null);
  const preferredFilenameRef = useRef<string | undefined>(undefined);
  const wasOpenRef = useRef(false);

  const browser = useCloudDriveBrowser({
    availableDrives,
    defaultDrive: settings.preferencesLastImportProvider || settings.preferencesExportProvider || 'pcloud',
    isBridgeConnected,
    listDriveEntries,
  });

  // Filter current folder's files down to `.json` preference candidates
  const jsonFiles = useMemo(
    () => browser.files.filter(f => f.name.toLowerCase().endsWith('.json')),
    [browser.files]
  );

  // Determine initial folder only on false -> true open edge; invalidate on close
  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;

    if (!isOpen) {
      browser.invalidate();
      return;
    }
    if (!justOpened) return;

    const hasLastImportFolder = Boolean(settings.preferencesLastImportFolder);
    const desiredProvider =
      (hasLastImportFolder
        ? settings.preferencesLastImportProvider
        : settings.preferencesExportProvider) ||
      settings.preferencesExportProvider ||
      'pcloud';
    const resolvedProvider = browser.driveOptions.includes(desiredProvider)
      ? desiredProvider
      : browser.driveOptions[0] || desiredProvider;

    const desiredFolder = hasLastImportFolder
      ? settings.preferencesLastImportFolder
      : settings.preferencesExportFolder || `${settingsManager.getCurrentYearString()}/downloads`;

    preferredFilenameRef.current = hasLastImportFolder
      ? settings.preferencesLastImportFile
      : settings.preferencesExportFilename;

    setSelectedFile(null);
    setImportError(null);

    if (isBridgeConnected) {
      browser.loadFolder(resolvedProvider, desiredFolder, undefined, {
        allowRootFallback: true,
        fallbackNoticePrefix: `Default folder "${preferencesTransferService.sanitizeFolderPath(desiredFolder)}" was not found on ${resolvedProvider}. Showing drive root instead.`,
      });
    }
  }, [isOpen, settings, isBridgeConnected, browser.driveOptions, browser.loadFolder, browser.invalidate]);

  // Auto-select preferred filename once the initial directory listing arrives
  useEffect(() => {
    if (!isOpen || browser.isLoading) return;
    const preferred = preferredFilenameRef.current;
    if (!preferred) return;
    preferredFilenameRef.current = undefined;
    const match = jsonFiles.find(f => f.name.toLowerCase() === preferred.toLowerCase());
    if (match) {
      setSelectedFile(match);
    }
  }, [isOpen, browser.isLoading, jsonFiles]);

  const applyJsonText = useCallback(
    (
      rawText: string,
      sourceLabel: string,
      importLocationUsed?: { provider: string; folder: string; filename: string }
    ) => {
      const parsed = preferencesTransferService.parseAndValidatePreferencesJson(
        rawText,
        sourceLabel
      );
      onImportPreferences(parsed, importLocationUsed);
      onImportSuccess(`Imported preferences from ${sourceLabel}`);
      onClose();
    },
    [onImportPreferences, onImportSuccess, onClose]
  );

  const handleCloudImport = useCallback(
    async (fileOverride?: H2FileMetadata) => {
      const targetFile = fileOverride || selectedFile;
      if (!targetFile || isImporting) return;

      setIsImporting(true);
      setImportError(null);
      try {
        const res = await readRawCloudFile({
          provider: targetFile.provider || browser.provider,
          relativePath: targetFile.relativePath,
          fileId: targetFile.fileId,
        });

        const textContent = preferencesTransferService.decodeCloudJsonPayload(
          res.content,
          res.encoding
        );

        const usedFolder = preferencesTransferService.sanitizeFolderPath(
          targetFile.parentRelativePath ?? browser.folderPath
        );
        applyJsonText(
          textContent,
          `${targetFile.provider || browser.provider}/${targetFile.relativePath}`,
          {
            provider: targetFile.provider || browser.provider,
            folder: usedFolder,
            filename: targetFile.name,
          }
        );
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : undefined;
        setImportError(message || `Failed to import "${targetFile.name}".`);
      } finally {
        setIsImporting(false);
      }
    },
    [selectedFile, isImporting, readRawCloudFile, browser.provider, browser.folderPath, applyJsonText]
  );

  const handleLocalFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = evt => {
      try {
        const text = (evt.target?.result as string) || '';
        applyJsonText(text, file.name);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : undefined;
        setImportError(message || `Failed to read "${file.name}".`);
      }
    };
    reader.onerror = () => {
      setImportError(`Unable to read local file "${file.name}".`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Capture-phase keyboard handler: Escape closes, ArrowUp/Down navigates JSON files, Enter imports
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && jsonFiles.length > 0) {
        e.preventDefault();
        const currentIdx = selectedFile
          ? jsonFiles.findIndex(f => f.relativePath === selectedFile.relativePath)
          : -1;
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx =
          currentIdx === -1
            ? delta === 1
              ? 0
              : jsonFiles.length - 1
            : (currentIdx + delta + jsonFiles.length) % jsonFiles.length;
        setSelectedFile(jsonFiles[nextIdx]);
      } else if (e.key === 'Enter' && selectedFile && !isImporting) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'BUTTON' || tag === 'INPUT') return;
        e.preventDefault();
        handleCloudImport();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, jsonFiles, selectedFile, isImporting, handleCloudImport, onClose]);

  if (!isOpen) return null;

  const activeError = importError || browser.error;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/75 backdrop-blur-xs p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-preferences-title"
        className="w-full max-w-2xl bg-white dark:bg-[#18181b] border border-slate-200 dark:border-zinc-700 rounded-2xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden select-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/80">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-600 dark:text-blue-400">
              <Upload className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="import-preferences-title"
                className="text-sm font-bold text-slate-900 dark:text-white"
              >
                Import Preferences from JSON
              </h2>
              <p className="text-[11.5px] text-slate-500 dark:text-zinc-400">
                Choose a saved preferences JSON file from your cloud drives or upload one from your computer.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white transition"
            title="Close (Esc)"
            aria-label="Close Import Preferences modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Cloud Drive Tabs */}
        {isBridgeConnected && (
          <>
            <div className="px-5 py-2.5 border-b border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/40 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 mr-1 flex items-center gap-1">
                <HardDrive className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <span>Cloud Drives:</span>
              </span>
              {browser.driveOptions.map(drive => (
                <button
                  key={drive}
                  type="button"
                  aria-pressed={browser.provider === drive}
                  onClick={() => {
                    setSelectedFile(null);
                    setImportError(null);
                    browser.switchDrive(drive);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-mono border transition ${
                    browser.provider === drive
                      ? 'bg-blue-600 text-white border-blue-600 font-semibold'
                      : 'bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:border-blue-400'
                  }`}
                >
                  {drive}
                </button>
              ))}
            </div>

            {/* Breadcrumbs + Actions */}
            <div className="px-5 py-2 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs bg-white dark:bg-[#141417]">
              <div className="flex items-center gap-1 flex-wrap min-w-0 font-mono">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFile(null);
                    setImportError(null);
                    browser.loadFolder(browser.provider, '', undefined, { allowRootFallback: false });
                  }}
                  className="px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-zinc-800 text-blue-600 dark:text-blue-400 font-semibold"
                >
                  {browser.provider}:/
                </button>
                {browser.breadcrumbs.map(seg => (
                  <React.Fragment key={seg.path}>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFile(null);
                        setImportError(null);
                        browser.loadFolder(browser.provider, seg.path, seg.folderId, {
                          allowRootFallback: false,
                        });
                      }}
                      className="px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-300 truncate max-w-[160px]"
                      title={seg.path}
                    >
                      {seg.label}
                    </button>
                  </React.Fragment>
                ))}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFile(null);
                    setImportError(null);
                    browser.navigateUp();
                  }}
                  disabled={!browser.folderPath || browser.isLoading}
                  className="p-1.5 rounded border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 text-slate-600 dark:text-zinc-300 transition"
                  title="Up one folder"
                  aria-label="Up one folder"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    preferredFilenameRef.current = selectedFile?.name;
                    setImportError(null);
                    browser.loadFolder(browser.provider, browser.folderPath, browser.currentFolderId, {
                      allowRootFallback: false,
                    });
                  }}
                  disabled={browser.isLoading}
                  className="p-1.5 rounded border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 text-slate-600 dark:text-zinc-300 transition"
                  title="Refresh directory"
                  aria-label="Refresh directory"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${browser.isLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
          </>
        )}

        {/* Notice & Error Messages */}
        {browser.notice && (
          <div className="mx-5 mt-3 px-3 py-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-500/30 text-xs text-blue-800 dark:text-blue-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <span>{browser.notice}</span>
          </div>
        )}
        {activeError && (
          <div className="mx-5 mt-3 px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-500/40 text-xs text-red-800 dark:text-red-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
            <span>{activeError}</span>
          </div>
        )}

        {/* Cloud Folder & File Listing */}
        <div className="flex-1 overflow-y-auto p-4 space-y-1.5 min-h-[240px] bg-white dark:bg-[#0f0f11]">
          {!isBridgeConnected ? (
            <div className="h-52 flex flex-col items-center justify-center text-center gap-2 text-xs text-slate-500 dark:text-zinc-400 px-6">
              <HardDrive className="w-8 h-8 opacity-40 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <div className="font-semibold text-slate-700 dark:text-zinc-200">
                Extension Bridge Not Connected
              </div>
              <p className="max-w-sm">
                Connect the Clockie H2 extension bridge to browse cloud folders, or use &quot;Import from Computer (.json)&quot; below.
              </p>
            </div>
          ) : browser.isLoading ? (
            <div className="h-52 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <Loader2 className="w-5 h-5 animate-spin text-blue-600 dark:text-blue-400" />
              <span>
                Listing {browser.provider}/{browser.folderPath || ''}...
              </span>
            </div>
          ) : browser.folders.length === 0 && jsonFiles.length === 0 ? (
            <div className="h-52 flex flex-col items-center justify-center text-center gap-1.5 text-xs text-slate-500 dark:text-zinc-500">
              <FileJson className="w-7 h-7 opacity-40" aria-hidden="true" />
              <div>No folders or .json files found in this directory.</div>
            </div>
          ) : (
            <>
              {browser.folders.map(folder => (
                <button
                  key={`dir:${folder.provider || browser.provider}:${folder.relativePath}`}
                  type="button"
                  onClick={() => {
                    setSelectedFile(null);
                    setImportError(null);
                    browser.openSubfolder(folder);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 hover:border-blue-400 dark:hover:border-blue-500/50 text-xs text-left text-slate-800 dark:text-zinc-200 cursor-pointer transition"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Folder className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                    <span className="truncate font-medium">{folder.name}</span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                </button>
              ))}

              {jsonFiles.map(file => {
                const isSelected = selectedFile?.relativePath === file.relativePath;
                return (
                  <button
                    key={`file:${file.provider || browser.provider}:${file.relativePath}`}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedFile(file)}
                    onDoubleClick={() => handleCloudImport(file)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-xs text-left cursor-pointer transition ${
                      isSelected
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 dark:border-emerald-500/70 text-emerald-950 dark:text-emerald-100'
                        : 'bg-white dark:bg-zinc-900/30 border-slate-200 dark:border-zinc-800 hover:border-emerald-400 dark:hover:border-emerald-500/40 text-slate-800 dark:text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileJson className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                      <span className="truncate font-mono">{file.name}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-[11px] text-slate-500 dark:text-zinc-400">
                      {typeof file.sizeBytes === 'number' && (
                        <span>{(file.sizeBytes / 1024).toFixed(1)} KB</span>
                      )}
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      )}
                    </div>
                  </button>
                );
              })}
            </>
          )}
        </div>

        {/* Selected File Summary */}
        {isBridgeConnected && (
          <div className="px-5 py-2 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/40 text-[11px] font-mono text-slate-600 dark:text-zinc-400 truncate">
            Selected:{' '}
            <strong className="text-slate-900 dark:text-zinc-200">
              {selectedFile
                ? `${browser.provider}/${selectedFile.relativePath}`
                : 'Click a .json file above to select'}
            </strong>
          </div>
        )}

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/80 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <input
              ref={localFileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleLocalFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => localFileInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 font-medium flex items-center gap-1.5 transition"
              title="Choose a preferences JSON file from your computer"
            >
              <Laptop className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>Import from Computer (.json)...</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 transition"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!isBridgeConnected || !selectedFile || isImporting}
              onClick={() => handleCloudImport()}
              className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white font-semibold flex items-center gap-1.5 transition"
            >
              {isImporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Import</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
