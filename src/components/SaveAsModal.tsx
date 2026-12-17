/**
 * Save / Save As Cloud Destination Modal.
 *
 * Powered by `useCloudDriveBrowser` and `fileSystemService` to support:
 * - Saving untitled scratchpad files (`File -> New`) or existing workspace files (`File -> Save As...`)
 *   to any connected cloud drive and folder with stale-request-safe lazy browsing.
 * - Quick selection of folders already loaded in the Explorer side panel and inline subfolder creation.
 * - Path traversal normalization and overwrite confirmation when a destination file already exists.
 * - Local "Download to Computer" fallback when disconnected or read-only.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 * - Monaco Editor Languages: https://microsoft.github.io/monaco-editor/
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Save,
  HardDrive,
  Folder,
  FolderOpen,
  FolderPlus,
  ChevronRight,
  ArrowUp,
  RefreshCw,
  AlertTriangle,
  AlertCircle,
  Loader2,
  Laptop,
  Code2,
} from 'lucide-react';
import { CloudFile, CloudProvider, SelectedExplorerFolder } from '../types/ide';
import { fileSystemService } from '../services/FileSystemService';
import { H2BridgeError, H2CreateFolderRes, H2FolderMetadata } from '../services/H2BridgeClient';
import { DriveEntriesResult } from '../core/CloudDriveBrowserController';
import { useCloudDriveBrowser } from '../hooks/useCloudDriveBrowser';

export interface SaveAsConfirmParams {
  sourceFile: CloudFile;
  provider: CloudProvider;
  driveRoot: boolean;
  relativePath: string;
  existingFileId?: string;
  isOverwrite: boolean;
}

interface SaveAsModalProps {
  isOpen: boolean;
  targetFile: CloudFile | null;
  files: CloudFile[];
  selectedFolder?: SelectedExplorerFolder | null;
  isBridgeConnected: boolean;
  isReadOnly: boolean;
  canSave: boolean;
  canCreateFolders: boolean;
  availableDrives: CloudProvider[];
  defaultDrive: CloudProvider;
  listDriveEntries: (params: {
    provider: CloudProvider;
    basePath?: string;
    baseFolderId?: string;
    maxDepth?: number;
  }) => Promise<DriveEntriesResult>;
  createRawCloudFolder: (params: {
    provider: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    parentRelativePath?: string;
    parentFolderId?: string;
    folderName?: string;
  }) => Promise<H2CreateFolderRes>;
  onConfirmSaveToCloud: (params: SaveAsConfirmParams) => Promise<boolean>;
  onDownloadLocalFallback: (sourceFile: CloudFile, filename: string) => void;
  onClose: () => void;
}

export const SaveAsModal: React.FC<SaveAsModalProps> = ({
  isOpen,
  targetFile,
  files,
  selectedFolder = null,
  isBridgeConnected,
  isReadOnly,
  canSave,
  canCreateFolders,
  availableDrives,
  defaultDrive,
  listDriveEntries,
  createRawCloudFolder,
  onConfirmSaveToCloud,
  onDownloadLocalFallback,
  onClose,
}) => {
  const browser = useCloudDriveBrowser({
    availableDrives,
    defaultDrive,
    isBridgeConnected,
    workspaceFiles: files,
    listDriveEntries,
  });

  const [filename, setFilename] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [showNewFolderInput, setShowNewFolderInput] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [overwritePending, setOverwritePending] = useState<{
    relativePath: string;
    existingFileId?: string;
    isSameAsSource: boolean;
  } | null>(null);

  const initializedTargetKeyRef = useRef<string | null>(null);

  // Currently loaded folders from the Explorer side panel for the active drive
  const explorerFoldersForDrive = useMemo(() => {
    const unique = new Map<string, CloudFile>();
    files.forEach(item => {
      if (
        item.isDirectory &&
        !item.isUntitled &&
        (!item.cloudProvider || item.cloudProvider === browser.provider)
      ) {
        unique.set(item.path, item);
      }
    });
    return Array.from(unique.values()).sort((a, b) => a.path.localeCompare(b.path));
  }, [files, browser.provider]);

  // Initialize modal values whenever opened (or target file changes), without clobbering edits on background refreshes
  useEffect(() => {
    if (!isOpen || !targetFile) {
      initializedTargetKeyRef.current = null;
      browser.invalidate();
      return;
    }

    const openKey = `${targetFile.id}:${targetFile.path}`;
    if (initializedTargetKeyRef.current === openKey) {
      return;
    }
    initializedTargetKeyRef.current = openKey;

    let initialProvider: CloudProvider;
    let initialFolder = '';
    let initialFolderId: string | undefined = undefined;

    if (targetFile.isUntitled) {
      initialProvider =
        selectedFolder?.provider && browser.driveOptions.includes(selectedFolder.provider)
          ? selectedFolder.provider
          : browser.driveOptions.includes(defaultDrive)
          ? defaultDrive
          : browser.driveOptions[0];

      const matchesSelectedProvider =
        selectedFolder && (!selectedFolder.provider || selectedFolder.provider === initialProvider);
      initialFolder = matchesSelectedProvider
        ? fileSystemService.normalizeRelativePath(selectedFolder.path)
        : '';
      initialFolderId = matchesSelectedProvider ? selectedFolder.folderId : undefined;
    } else {
      initialProvider =
        targetFile.cloudProvider && browser.driveOptions.includes(targetFile.cloudProvider)
          ? targetFile.cloudProvider
          : browser.driveOptions.includes(defaultDrive)
          ? defaultDrive
          : browser.driveOptions[0];
      initialFolder = fileSystemService.normalizeRelativePath(targetFile.parentRelativePath || '');
      initialFolderId = targetFile.parentId;
    }

    setFilename(targetFile.name || 'Untitled-1');
    setShowNewFolderInput(false);
    setNewFolderName('');
    setOverwritePending(null);
    setIsSaving(false);

    void browser.loadFolder(initialProvider, initialFolder, initialFolderId, {
      allowRootFallback: true,
    });
  }, [
    isOpen,
    targetFile,
    selectedFolder,
    browser.driveOptions,
    browser.loadFolder,
    browser.invalidate,
    defaultDrive,
  ]);

  // Capture Escape so it closes nested prompts or this dialog cleanly without bubbling
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (overwritePending) {
          setOverwritePending(null);
        } else if (showNewFolderInput) {
          setShowNewFolderInput(false);
          setNewFolderName('');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, overwritePending, showNewFolderInput, onClose]);

  if (!isOpen || !targetFile) return null;

  const cleanFolder = fileSystemService.normalizeRelativePath(browser.folderPath);
  const cleanFilename = fileSystemService.normalizeRelativePath(filename);
  const targetRelativePath = cleanFolder ? `${cleanFolder}/${cleanFilename}` : cleanFilename;
  const detectedLanguage = cleanFilename
    ? fileSystemService.getMonacoLanguage(cleanFilename)
    : 'plaintext';

  const handleOpenSubfolder = (folder: H2FolderMetadata) => {
    setOverwritePending(null);
    void browser.openSubfolder(folder);
  };

  const handleCreateSubfolder = async () => {
    const trimmed = fileSystemService.normalizeRelativePath(newFolderName);
    if (!trimmed) {
      browser.setError('Please enter a valid folder name.');
      return;
    }
    if (!isBridgeConnected) {
      browser.setError('Connect Clockie H2 to create new folders on your cloud drive.');
      return;
    }

    const fullNewFolderPath = cleanFolder ? `${cleanFolder}/${trimmed}` : trimmed;
    setIsCreatingFolder(true);
    browser.setError(null);
    try {
      const res = await createRawCloudFolder({
        provider: browser.provider,
        driveRoot: true,
        relativePath: fullNewFolderPath,
        parentRelativePath: cleanFolder,
        parentFolderId: browser.currentFolderId,
        folderName: trimmed.split('/').pop() || trimmed,
      });
      setShowNewFolderInput(false);
      setNewFolderName('');
      const createdPath = fileSystemService.normalizeRelativePath(
        res.relativePath || fullNewFolderPath
      );
      await browser.loadFolder(browser.provider, createdPath, res.folderId, {
        allowRootFallback: false,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : undefined;
      browser.setError(message || `Failed to create folder "${trimmed}"`);
    } finally {
      setIsCreatingFolder(false);
    }
  };

  const performSave = async (existingFileId: string | undefined, isOverwrite: boolean) => {
    setIsSaving(true);
    browser.setError(null);
    try {
      const ok = await onConfirmSaveToCloud({
        sourceFile: targetFile,
        provider: browser.provider,
        driveRoot: true,
        relativePath: targetRelativePath,
        existingFileId,
        isOverwrite,
      });
      if (ok) {
        onClose();
      }
    } catch (err: unknown) {
      // v1.6 create-only clash protection (expectedRevision: "NONE") returns reasonCode: "CONFLICT"
      if (err instanceof H2BridgeError && err.reasonCode === 'CONFLICT' && !isOverwrite) {
        const isSameAsSource =
          !targetFile.isUntitled &&
          browser.provider === targetFile.cloudProvider &&
          targetRelativePath === targetFile.path;
        setOverwritePending({
          relativePath: targetRelativePath,
          existingFileId:
            err.fileId ?? existingFileId ?? (isSameAsSource ? targetFile.cloudFileId : undefined),
          isSameAsSource,
        });
      } else {
        const message = err instanceof Error ? err.message : undefined;
        browser.setError(message || 'Failed to save file.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleAttemptSave = async () => {
    if (isSaving || overwritePending) return;

    if (!cleanFilename) {
      browser.setError('Please enter a valid filename (e.g. notes.md or script.ts).');
      return;
    }

    if (!isBridgeConnected) {
      browser.setError(
        'Extension bridge is disconnected. Connect Clockie H2 or use "Download to Computer" below.'
      );
      return;
    }

    if (isReadOnly || !canSave) {
      browser.setError(
        'Cloud workspace is read-only. Use "Download to Computer" to save a local copy.'
      );
      return;
    }

    setIsSaving(true);
    browser.setError(null);

    try {
      const isSameAsSource =
        !targetFile.isUntitled &&
        browser.provider === targetFile.cloudProvider &&
        targetRelativePath === targetFile.path;

      // Check loaded workspace files and live drive listing for an existing file collision
      let matchedFileId: string | undefined;
      let alreadyExists = false;

      const localMatch = files.find(
        f =>
          !f.isDirectory &&
          !f.isUntitled &&
          f.cloudProvider === browser.provider &&
          fileSystemService.normalizeRelativePath(f.path).toLowerCase() ===
            targetRelativePath.toLowerCase()
      );
      if (localMatch) {
        alreadyExists = true;
        matchedFileId = localMatch.cloudFileId;
      }

      if (!alreadyExists && !cleanFilename.includes('/')) {
        try {
          const listing = await listDriveEntries({
            provider: browser.provider,
            basePath: cleanFolder,
            baseFolderId: browser.currentFolderId,
            maxDepth: 1,
          });
          const match = listing.files.find(
            f =>
              f.name.toLowerCase() === cleanFilename.toLowerCase() ||
              fileSystemService.normalizeRelativePath(f.relativePath).toLowerCase() ===
                targetRelativePath.toLowerCase()
          );
          if (match) {
            alreadyExists = true;
            matchedFileId = match.fileId;
          }
        } catch {
          // Folder might not exist yet; H2_SAVE_FILE_REQ creates nested subdirectories automatically
        }
      }

      if (alreadyExists) {
        setOverwritePending({
          relativePath: targetRelativePath,
          existingFileId: matchedFileId ?? (isSameAsSource ? targetFile.cloudFileId : undefined),
          isSameAsSource,
        });
        setIsSaving(false);
        return;
      }

      await performSave(undefined, false);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : undefined;
      browser.setError(message || 'Failed to save file.');
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 dark:bg-black/75 backdrop-blur-xs p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={targetFile.isUntitled ? 'Save New File' : 'Save File As'}
        className="w-full max-w-2xl bg-white dark:bg-[#18181b] border border-slate-200 dark:border-zinc-700 rounded-2xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden select-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/80 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-600 dark:text-blue-400 shrink-0">
              <Save className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {targetFile.isUntitled
                  ? `Save "${targetFile.name}"`
                  : `Save "${targetFile.name}" As...`}
              </h2>
              <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 truncate">
                Choose a destination drive, folder (from Explorer or any connected drive), and filename.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white transition"
            title="Cancel (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Main Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Cloud Drive Switcher */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="font-medium text-slate-700 dark:text-zinc-300 flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Destination Cloud Drive</span>
              </label>
              <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                Switch drives to save anywhere
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {browser.driveOptions.map(drive => (
                <button
                  key={drive}
                  type="button"
                  onClick={() => {
                    setOverwritePending(null);
                    setShowNewFolderInput(false);
                    void browser.switchDrive(drive);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono border transition flex items-center gap-1.5 ${
                    browser.provider === drive
                      ? 'bg-blue-600 text-white border-blue-600 font-semibold shadow-2xs'
                      : 'bg-slate-50 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:border-blue-400'
                  }`}
                >
                  <HardDrive className="w-3 h-3" />
                  <span>{drive}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Explorer Folders Quick-Pick (Loaded Side Panel Locations) */}
          {explorerFoldersForDrive.length > 0 && (
            <div className="space-y-1.5">
              <label className="font-medium text-slate-700 dark:text-zinc-300 flex items-center gap-1.5">
                <FolderOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Quick Jump to Loaded Explorer Folders ({browser.provider})</span>
              </label>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/40">
                <button
                  type="button"
                  onClick={() => {
                    setOverwritePending(null);
                    void browser.loadFolder(browser.provider, '', undefined, {
                      allowRootFallback: false,
                    });
                  }}
                  className={`px-2 py-1 rounded text-[11px] font-mono border transition ${
                    cleanFolder === ''
                      ? 'bg-emerald-600 text-white border-emerald-600 font-semibold'
                      : 'bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:border-emerald-400'
                  }`}
                >
                  / (Drive Root)
                </button>
                {explorerFoldersForDrive.map(dir => (
                  <button
                    key={dir.id}
                    type="button"
                    onClick={() => {
                      setOverwritePending(null);
                      void browser.loadFolder(browser.provider, dir.path, dir.folderId, {
                        allowRootFallback: false,
                      });
                    }}
                    className={`px-2 py-1 rounded text-[11px] font-mono border transition ${
                      cleanFolder === dir.path
                        ? 'bg-emerald-600 text-white border-emerald-600 font-semibold'
                        : 'bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:border-emerald-400'
                    }`}
                  >
                    {dir.path}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Folder Browser */}
          <div className="border border-slate-200 dark:border-zinc-700 rounded-xl overflow-hidden">
            {/* Browser Toolbar & Breadcrumbs */}
            <div className="px-3 py-2 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/70 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 flex-wrap min-w-0 font-mono">
                <button
                  type="button"
                  onClick={() => {
                    setOverwritePending(null);
                    void browser.loadFolder(browser.provider, '', undefined, {
                      allowRootFallback: false,
                    });
                  }}
                  className="px-1.5 py-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-blue-600 dark:text-blue-400 font-semibold"
                >
                  {browser.provider}:/
                </button>
                {browser.breadcrumbs.map(seg => (
                  <React.Fragment key={seg.path}>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <button
                      type="button"
                      onClick={() => {
                        setOverwritePending(null);
                        void browser.loadFolder(browser.provider, seg.path, seg.folderId, {
                          allowRootFallback: false,
                        });
                      }}
                      className="px-1.5 py-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-300 truncate max-w-[140px]"
                      title={seg.path}
                    >
                      {seg.label}
                    </button>
                  </React.Fragment>
                ))}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {isBridgeConnected && canCreateFolders && !isReadOnly && (
                  <button
                    type="button"
                    onClick={() => setShowNewFolderInput(prev => !prev)}
                    className="px-2 py-1 rounded border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:border-blue-400 text-slate-700 dark:text-zinc-200 flex items-center gap-1 text-[11px] transition"
                    title="Create new subfolder here"
                  >
                    <FolderPlus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>New Folder</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setOverwritePending(null);
                    void browser.navigateUp();
                  }}
                  disabled={!cleanFolder || browser.isLoading}
                  className="p-1.5 rounded border border-slate-200 dark:border-zinc-700 hover:bg-slate-200/70 dark:hover:bg-zinc-800 disabled:opacity-40 text-slate-600 dark:text-zinc-300 transition"
                  title="Up one folder"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void browser.loadFolder(browser.provider, cleanFolder, browser.currentFolderId, {
                      allowRootFallback: false,
                    })
                  }
                  disabled={browser.isLoading}
                  className="p-1.5 rounded border border-slate-200 dark:border-zinc-700 hover:bg-slate-200/70 dark:hover:bg-zinc-800 disabled:opacity-40 text-slate-600 dark:text-zinc-300 transition"
                  title="Refresh folder contents"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${browser.isLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Inline New Folder Bar */}
            {showNewFolderInput && (
              <div className="px-3 py-2 bg-blue-50/70 dark:bg-blue-950/30 border-b border-blue-200 dark:border-blue-500/30 flex items-center gap-2">
                <input
                  type="text"
                  autoFocus
                  value={newFolderName}
                  onChange={e => setNewFolderName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleCreateSubfolder();
                    }
                  }}
                  placeholder={`New folder inside ${cleanFolder || `${browser.provider}:/`}`}
                  className="flex-1 px-2.5 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                />
                <button
                  type="button"
                  disabled={!newFolderName.trim() || isCreatingFolder}
                  onClick={() => void handleCreateSubfolder()}
                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-medium text-xs flex items-center gap-1 transition"
                >
                  {isCreatingFolder && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>Create</span>
                </button>
              </div>
            )}

            {/* Subfolders List */}
            <div className="max-h-44 min-h-[120px] overflow-y-auto p-2 space-y-1 bg-white dark:bg-[#111114]">
              {browser.isLoading ? (
                <div className="h-28 flex items-center justify-center gap-2 text-slate-500 dark:text-zinc-400">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
                  <span>Loading folders from {browser.provider}...</span>
                </div>
              ) : browser.folders.length === 0 ? (
                <div className="h-24 flex flex-col items-center justify-center text-center text-slate-500 dark:text-zinc-500">
                  <Folder className="w-6 h-6 mb-1 opacity-40" />
                  <div>
                    No subfolders in{' '}
                    {cleanFolder ? `${browser.provider}/${cleanFolder}` : `${browser.provider}:/`}
                  </div>
                  {browser.files.length > 0 && (
                    <div className="text-[11px] text-slate-400 dark:text-zinc-500 mt-0.5">
                      {browser.files.length} file{browser.files.length === 1 ? '' : 's'} currently
                      in this folder
                    </div>
                  )}
                </div>
              ) : (
                browser.folders.map(folder => (
                  <button
                    key={`${folder.provider || browser.provider}:${folder.relativePath}`}
                    type="button"
                    onClick={() => handleOpenSubfolder(folder)}
                    className="w-full text-left flex items-center justify-between px-3 py-1.5 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 hover:border-blue-400 dark:hover:border-blue-500/60 hover:bg-blue-50/50 dark:hover:bg-blue-950/30 cursor-pointer transition"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Folder className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="truncate font-medium text-slate-800 dark:text-zinc-200">
                        {folder.name}
                      </span>
                    </span>
                    <span className="text-[11px] text-blue-600 dark:text-blue-400 font-medium shrink-0">
                      Open
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Manual Folder Path & Filename Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block font-medium text-slate-700 dark:text-zinc-300">
                Folder Path (empty = drive root)
              </label>
              <input
                type="text"
                value={browser.folderPath}
                onChange={e => {
                  browser.setManualFolderPath(e.target.value);
                  setOverwritePending(null);
                }}
                placeholder="e.g. projects/notes"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/50"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="font-medium text-slate-700 dark:text-zinc-300">
                  Filename (with extension)
                </label>
                <span className="inline-flex items-center gap-1 text-[10.5px] font-mono text-emerald-700 dark:text-emerald-400">
                  <Code2 className="w-3 h-3" />
                  <span>{detectedLanguage}</span>
                </span>
              </div>
              <input
                type="text"
                autoFocus
                value={filename}
                onChange={e => {
                  setFilename(e.target.value);
                  setOverwritePending(null);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !overwritePending) {
                    e.preventDefault();
                    void handleAttemptSave();
                  }
                }}
                placeholder="example.ts"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/50"
              />
            </div>
          </div>

          {/* Destination Path Preview */}
          <div className="px-3 py-2 rounded-lg bg-slate-100 dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 text-[11px] font-mono text-slate-600 dark:text-zinc-400 break-all">
            Destination:{' '}
            <strong className="text-slate-900 dark:text-zinc-200">
              {cleanFilename
                ? `${browser.provider}/${targetRelativePath}`
                : `${browser.provider}/(enter filename)`}
            </strong>
          </div>

          {/* Notices / Errors */}
          {browser.notice && (
            <div className="px-3 py-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-500/30 text-xs text-blue-800 dark:text-blue-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>{browser.notice}</span>
            </div>
          )}

          {(!isBridgeConnected || isReadOnly || !canSave) && (
            <div className="px-3 py-2 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-500/30 text-[11.5px] text-blue-800 dark:text-blue-200">
              {!isBridgeConnected
                ? 'Clockie H2 bridge is currently disconnected. Connect the extension or click "Download to Computer" to save locally.'
                : 'Session is in read-only mode. Use "Download to Computer" to save a local copy.'}
            </div>
          )}

          {overwritePending && (
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-500/40 space-y-2.5">
              <div className="flex items-start gap-2 text-red-900 dark:text-red-100">
                <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  <strong>File already exists:</strong>{' '}
                  <span className="font-mono">
                    {browser.provider}/{overwritePending.relativePath}
                  </span>{' '}
                  already exists on {browser.provider}. Do you want to overwrite it?
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setOverwritePending(null)}
                  className="px-3 py-1 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 text-xs transition"
                >
                  Change Name / Path
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void performSave(overwritePending.existingFileId, true)}
                  className="px-3 py-1 rounded-md bg-red-600 hover:bg-red-500 text-white font-semibold text-xs flex items-center gap-1.5 transition"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Overwrite File</span>
                </button>
              </div>
            </div>
          )}

          {browser.error && (
            <div className="px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-500/40 text-xs text-red-800 dark:text-red-200">
              {browser.error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/80 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <button
            type="button"
            onClick={() => {
              onDownloadLocalFallback(
                targetFile,
                cleanFilename || targetFile.name || 'untitled.txt'
              );
              onClose();
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 font-medium flex items-center gap-1.5 transition"
            title="Download file directly to your local computer"
          >
            <Laptop className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>Download to Computer</span>
          </button>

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
              disabled={
                !isBridgeConnected ||
                isReadOnly ||
                !canSave ||
                isSaving ||
                Boolean(overwritePending)
              }
              onClick={() => void handleAttemptSave()}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-semibold flex items-center gap-1.5 transition"
            >
              {isSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>{targetFile.isUntitled ? 'Save File' : 'Save As'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
