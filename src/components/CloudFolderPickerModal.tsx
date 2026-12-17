/**
 * Cloud Folder Picker Modal.
 *
 * Popup browser launched from Preferences modals to list connected cloud drives
 * and lazily browse folders via Clockie H2 Bridge Protocol (`H2_LIST_FOLDER_REQ`),
 * backed by `useCloudDriveBrowser` with stale-response protection, open-session guarding,
 * sibling accessible row buttons, backdrop dismissal, and Enter/Escape keyboard handling.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Folder,
  FolderOpen,
  HardDrive,
  ChevronRight,
  ArrowUp,
  RefreshCw,
  AlertCircle,
  Check,
  Loader2,
} from 'lucide-react';
import { CloudProvider } from '../types/ide';
import { H2FolderMetadata } from '../services/H2BridgeClient';
import { fileSystemService } from '../services/FileSystemService';
import { DriveEntriesResult } from '../core/CloudDriveBrowserController';
import { useCloudDriveBrowser } from '../hooks/useCloudDriveBrowser';

// Re-export DriveEntriesResult for backward compatibility with Preferences modals & App.tsx
export type { DriveEntriesResult };

interface CloudFolderPickerModalProps {
  isOpen: boolean;
  title?: string;
  availableDrives: CloudProvider[];
  initialProvider: CloudProvider;
  initialFolder: string;
  listDriveEntries: (params: {
    provider: CloudProvider;
    basePath?: string;
    baseFolderId?: string;
    maxDepth?: number;
  }) => Promise<DriveEntriesResult>;
  onSelectFolder: (provider: CloudProvider, folderPath: string) => void;
  onClose: () => void;
}

export const CloudFolderPickerModal: React.FC<CloudFolderPickerModalProps> = ({
  isOpen,
  title = 'Choose Cloud Folder',
  availableDrives,
  initialProvider,
  initialFolder,
  listDriveEntries,
  onSelectFolder,
  onClose,
}) => {
  const browser = useCloudDriveBrowser({
    availableDrives,
    defaultDrive: initialProvider,
    isBridgeConnected: true,
    listDriveEntries,
  });

  const [selectedSubfolder, setSelectedSubfolder] = useState<H2FolderMetadata | null>(null);
  const wasOpenRef = useRef(false);

  // Initialize once per modal open transition so parent re-renders never reset browsed path
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      browser.invalidate();
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const nextProvider = browser.driveOptions.includes(initialProvider)
      ? initialProvider
      : browser.driveOptions[0] || initialProvider || 'pcloud';
    const nextPath = fileSystemService.normalizeRelativePath(initialFolder);

    setSelectedSubfolder(null);
    void browser.loadFolder(nextProvider, nextPath, undefined, {
      allowRootFallback: true,
      fallbackNoticePrefix: `Folder "${nextPath}" was not found on ${nextProvider}. Showing drive root instead.`,
    });
  }, [
    isOpen,
    initialProvider,
    initialFolder,
    browser.driveOptions,
    browser.loadFolder,
    browser.invalidate,
  ]);

  const effectiveChosenPath = selectedSubfolder
    ? fileSystemService.normalizeRelativePath(selectedSubfolder.relativePath)
    : browser.folderPath;

  const handleConfirmSelection = useCallback(() => {
    onSelectFolder(browser.provider, effectiveChosenPath);
    onClose();
  }, [onSelectFolder, browser.provider, effectiveChosenPath, onClose]);

  // Handle Escape and Enter inside child picker without closing or submitting parent modal
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }

      if (e.key === 'Enter' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        // Allow focused navigation/Open buttons to handle their own Enter activation naturally
        const activeTag = document.activeElement?.tagName.toLowerCase();
        if (activeTag === 'button') return;
        e.preventDefault();
        e.stopPropagation();
        handleConfirmSelection();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose, handleConfirmSelection]);

  if (!isOpen) return null;

  const handleOpenSubfolder = (folder: H2FolderMetadata) => {
    setSelectedSubfolder(null);
    void browser.openSubfolder(folder);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/55 dark:bg-black/75 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-xl bg-white dark:bg-[#18181b] border border-slate-200 dark:border-zinc-700 rounded-xl shadow-2xl flex flex-col max-h-[82vh] overflow-hidden select-auto"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/80">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white transition"
            title="Cancel (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Connected Drives Selector */}
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/40 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 mr-1 flex items-center gap-1">
            <HardDrive className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>Drives:</span>
          </span>
          {browser.driveOptions.map(drive => (
            <button
              key={drive}
              type="button"
              onClick={() => {
                setSelectedSubfolder(null);
                void browser.switchDrive(drive);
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

        {/* Breadcrumb & Toolbar */}
        <div className="px-4 py-2 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs bg-white dark:bg-[#141417]">
          <div className="flex items-center gap-1 flex-wrap min-w-0 font-mono">
            <button
              type="button"
              onClick={() => {
                setSelectedSubfolder(null);
                void browser.loadFolder(browser.provider, '', undefined, {
                  allowRootFallback: false,
                });
              }}
              className="px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-zinc-800 text-blue-600 dark:text-blue-400 font-semibold"
            >
              {browser.provider}:/
            </button>
            {browser.breadcrumbs.map(seg => (
              <React.Fragment key={seg.path}>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSubfolder(null);
                    void browser.loadFolder(browser.provider, seg.path, seg.folderId, {
                      allowRootFallback: false,
                    });
                  }}
                  className="px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-300 truncate max-w-[140px]"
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
                setSelectedSubfolder(null);
                void browser.navigateUp();
              }}
              disabled={!browser.folderPath || browser.isLoading}
              className="p-1.5 rounded border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 text-slate-600 dark:text-zinc-300 transition"
              title="Up one folder"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedSubfolder(null);
                void browser.loadFolder(
                  browser.provider,
                  browser.folderPath,
                  browser.currentFolderId,
                  { allowRootFallback: false }
                );
              }}
              disabled={browser.isLoading}
              className="p-1.5 rounded border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 text-slate-600 dark:text-zinc-300 transition"
              title="Refresh folder contents"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${browser.isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Notice / Error */}
        {browser.notice && (
          <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-500/30 text-xs text-blue-800 dark:text-blue-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>{browser.notice}</span>
          </div>
        )}
        {browser.error && (
          <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/40 text-xs text-red-800 dark:text-red-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
            <span>{browser.error}</span>
          </div>
        )}

        {/* Folder List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1 min-h-[220px] bg-white dark:bg-[#0f0f11]">
          {browser.isLoading ? (
            <div className="h-44 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <Loader2 className="w-5 h-5 animate-spin text-blue-600 dark:text-blue-400" />
              <span>Loading folders from {browser.provider}...</span>
            </div>
          ) : browser.folders.length === 0 ? (
            <div className="h-44 flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-zinc-500 px-4">
              <Folder className="w-7 h-7 mb-2 opacity-40" />
              <div>No subfolders inside this directory.</div>
              <div className="text-[11px] mt-1">
                Click &quot;Select Folder&quot; below to choose {browser.provider}:/
                {browser.folderPath || ''}.
              </div>
            </div>
          ) : (
            browser.folders.map(folder => {
              const isSelected = selectedSubfolder?.relativePath === folder.relativePath;
              return (
                <div
                  key={`${folder.provider || browser.provider}:${folder.relativePath}`}
                  className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border text-xs transition ${
                    isSelected
                      ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-400 dark:border-blue-500/60 text-blue-900 dark:text-blue-100'
                      : 'bg-slate-50/60 dark:bg-zinc-900/50 border-slate-200/80 dark:border-zinc-800 hover:border-blue-300 dark:hover:border-zinc-700 text-slate-800 dark:text-zinc-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedSubfolder(isSelected ? null : folder)}
                    onDoubleClick={() => handleOpenSubfolder(folder)}
                    className="flex-1 flex items-center gap-2.5 min-w-0 text-left px-1 py-0.5 rounded cursor-pointer"
                  >
                    <Folder className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="truncate font-medium">{folder.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenSubfolder(folder)}
                    className="px-2 py-0.5 rounded text-[11px] bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 hover:border-blue-400 text-slate-600 dark:text-zinc-300 transition shrink-0"
                  >
                    Open
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/80 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-mono text-[11px] text-slate-600 dark:text-zinc-400 truncate max-w-[300px]">
            Target:{' '}
            <strong className="text-slate-900 dark:text-zinc-200">
              {browser.provider}/{effectiveChosenPath || ''}
            </strong>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 transition"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmSelection}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5 transition"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Select Folder</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
