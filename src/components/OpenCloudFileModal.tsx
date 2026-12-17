/**
 * File -> Open Cloud File Picker Modal (Alt+O O).
 *
 * Powered by `useCloudDriveBrowser` to browse any connected Clockie H2 drive lazily
 * (`H2_LIST_FOLDER_REQ`) with stale-response protection, root fallback, `<FileTypeIcon>`,
 * folder filter clear, and full `ArrowUp` / `ArrowDown` / `Enter` / `Escape` keyboard support.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  X,
  FolderOpen,
  Folder,
  HardDrive,
  ChevronRight,
  ArrowUp,
  RefreshCw,
  Loader2,
  AlertCircle,
  Search,
} from 'lucide-react';
import { CloudFile, CloudProvider, SelectedExplorerFolder } from '../types/ide';
import { H2FileMetadata, H2FolderMetadata } from '../services/H2BridgeClient';
import { fileSystemService } from '../services/FileSystemService';
import { DriveEntriesResult } from '../core/CloudDriveBrowserController';
import { useCloudDriveBrowser } from '../hooks/useCloudDriveBrowser';
import { FileTypeIcon } from './FileTypeIcon';

export interface OpenCloudFileSelection {
  provider: CloudProvider;
  driveRoot: boolean;
  relativePath: string;
  name: string;
  fileId?: string;
  parentFolderId?: string;
  mimeType?: string;
  contentType?: 'text' | 'binary';
  encoding?: 'utf-8' | 'base64';
  revision?: string;
  sizeBytes?: number;
  modifiedMs?: number;
}

interface OpenCloudFileModalProps {
  isOpen: boolean;
  files: CloudFile[];
  selectedFolder?: SelectedExplorerFolder | null;
  isBridgeConnected: boolean;
  availableDrives: CloudProvider[];
  defaultDrive: CloudProvider;
  listDriveEntries: (params: {
    provider: CloudProvider;
    basePath?: string;
    baseFolderId?: string;
    maxDepth?: number;
  }) => Promise<DriveEntriesResult>;
  onOpenFile: (selection: OpenCloudFileSelection) => void;
  onClose: () => void;
}

type CombinedEntry =
  | { kind: 'folder'; item: H2FolderMetadata; key: string }
  | { kind: 'file'; item: H2FileMetadata; key: string };

export const OpenCloudFileModal: React.FC<OpenCloudFileModalProps> = ({
  isOpen,
  files,
  selectedFolder = null,
  isBridgeConnected,
  availableDrives,
  defaultDrive,
  listDriveEntries,
  onOpenFile,
  onClose,
}) => {
  const browser = useCloudDriveBrowser({
    availableDrives,
    defaultDrive,
    isBridgeConnected,
    workspaceFiles: files,
    listDriveEntries,
  });

  const [selectedFile, setSelectedFile] = useState<H2FileMetadata | null>(null);
  const [filterText, setFilterText] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const wasOpenRef = useRef(false);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Initialize modal once per open transition to the Explorer's active drive & folder
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      browser.invalidate();
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const initialProvider =
      selectedFolder?.provider && browser.driveOptions.includes(selectedFolder.provider)
        ? selectedFolder.provider
        : browser.driveOptions[0];
    const initialPath =
      selectedFolder?.provider === initialProvider ? selectedFolder.path || '' : '';
    const initialFolderId =
      selectedFolder?.provider === initialProvider ? selectedFolder.folderId : undefined;

    setSelectedFile(null);
    setFilterText('');
    setHighlightedIndex(-1);
    void browser.loadFolder(initialProvider, initialPath, initialFolderId, {
      allowRootFallback: true,
    });
  }, [isOpen, selectedFolder, browser.driveOptions, browser.loadFolder, browser.invalidate]);

  const normalizedFilter = filterText.trim().toLowerCase();

  const visibleFolders = useMemo(
    () =>
      normalizedFilter
        ? browser.folders.filter(f => f.name.toLowerCase().includes(normalizedFilter))
        : browser.folders,
    [browser.folders, normalizedFilter]
  );

  const visibleFiles = useMemo(
    () =>
      normalizedFilter
        ? browser.files.filter(f => f.name.toLowerCase().includes(normalizedFilter))
        : browser.files,
    [browser.files, normalizedFilter]
  );

  const combinedEntries = useMemo<CombinedEntry[]>(
    () => [
      ...visibleFolders.map(item => ({
        kind: 'folder' as const,
        item,
        key: `dir:${item.relativePath}`,
      })),
      ...visibleFiles.map(item => ({
        kind: 'file' as const,
        item,
        key: `file:${item.relativePath}`,
      })),
    ],
    [visibleFolders, visibleFiles]
  );

  // Keep highlighted item scrolled into view
  useEffect(() => {
    if (highlightedIndex >= 0) {
      itemRefs.current[highlightedIndex]?.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex]);

  const handleOpenSelected = useCallback(
    (fileToOpen?: H2FileMetadata | null) => {
      const target = fileToOpen || selectedFile;
      if (!target) return;
      onOpenFile({
        provider: target.provider || browser.provider,
        driveRoot: true,
        relativePath: target.relativePath,
        name: target.name,
        fileId: target.fileId,
        parentFolderId: target.parentFolderId,
        mimeType: target.mimeType,
        contentType: target.contentType,
        encoding: target.encoding,
        revision: target.revision,
        sizeBytes: target.sizeBytes,
        modifiedMs: target.modifiedMs,
      });
      onClose();
    },
    [selectedFile, browser.provider, onOpenFile, onClose]
  );

  const handleEnterFolder = useCallback(
    (folder: H2FolderMetadata) => {
      setSelectedFile(null);
      setFilterText('');
      setHighlightedIndex(-1);
      void browser.openSubfolder(folder);
    },
    [browser]
  );

  // Full keyboard navigation (Escape clears filter first, ArrowUp/ArrowDown moves selection, Enter opens)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (filterText) {
          setFilterText('');
          setHighlightedIndex(-1);
        } else {
          onClose();
        }
        return;
      }

      if (e.ctrlKey || e.altKey || e.metaKey || browser.isLoading) return;

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (combinedEntries.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIndex(prev => {
          const next =
            e.key === 'ArrowDown'
              ? prev + 1 < combinedEntries.length
                ? prev + 1
                : 0
              : prev - 1 >= 0
              ? prev - 1
              : combinedEntries.length - 1;
          const entry = combinedEntries[next];
          if (entry.kind === 'file') {
            setSelectedFile(entry.item);
          } else {
            setSelectedFile(null);
          }
          return next;
        });
        return;
      }

      if (e.key === 'Enter') {
        if (highlightedIndex >= 0 && highlightedIndex < combinedEntries.length) {
          e.preventDefault();
          e.stopPropagation();
          const entry = combinedEntries[highlightedIndex];
          if (entry.kind === 'folder') {
            handleEnterFolder(entry.item);
          } else {
            handleOpenSelected(entry.item);
          }
        } else if (selectedFile) {
          e.preventDefault();
          e.stopPropagation();
          handleOpenSelected(selectedFile);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [
    isOpen,
    filterText,
    browser.isLoading,
    combinedEntries,
    highlightedIndex,
    selectedFile,
    handleEnterFolder,
    handleOpenSelected,
    onClose,
  ]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/70 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="open-cloud-file-title"
        className="w-full max-w-2xl bg-white dark:bg-[#1c1c1f] border border-slate-300 dark:border-zinc-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] select-auto"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 shrink-0">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-sm">
            <FolderOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span id="open-cloud-file-title">Open File from Cloud Drive</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white transition"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Drive Switcher & Filter */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#18181b] space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 mr-1">
                Drive:
              </span>
              {browser.driveOptions.map(driveKey => {
                const isActive = browser.provider === driveKey;
                return (
                  <button
                    key={driveKey}
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      setFilterText('');
                      setHighlightedIndex(-1);
                      void browser.switchDrive(driveKey);
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition ${
                      isActive
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-slate-50 dark:bg-zinc-900 border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:border-blue-400'
                    }`}
                  >
                    <HardDrive className="w-3 h-3" />
                    <span>{driveKey}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedFile(null);
                  setFilterText('');
                  setHighlightedIndex(-1);
                  void browser.navigateUp();
                }}
                disabled={!browser.folderPath || browser.isLoading}
                className="p-1.5 rounded border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition"
                title="Parent folder"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedFile(null);
                  setHighlightedIndex(-1);
                  void browser.loadFolder(
                    browser.provider,
                    browser.folderPath,
                    browser.currentFolderId,
                    { allowRootFallback: false }
                  );
                }}
                disabled={browser.isLoading}
                className="p-1.5 rounded border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition"
                title="Refresh folder"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${browser.isLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Breadcrumbs + Inline filter */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center flex-wrap gap-1 text-xs font-mono text-slate-600 dark:text-zinc-400 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedFile(null);
                  setFilterText('');
                  setHighlightedIndex(-1);
                  void browser.loadFolder(browser.provider, '', undefined, {
                    allowRootFallback: false,
                  });
                }}
                className="px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-zinc-800 text-blue-600 dark:text-blue-400 font-semibold"
              >
                {browser.provider}/
              </button>
              {browser.breadcrumbs.map(seg => (
                <React.Fragment key={seg.path}>
                  <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      setFilterText('');
                      setHighlightedIndex(-1);
                      void browser.loadFolder(browser.provider, seg.path, seg.folderId, {
                        allowRootFallback: false,
                      });
                    }}
                    className="px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-800 dark:text-zinc-200 truncate max-w-[160px]"
                    title={seg.path}
                  >
                    {seg.label}
                  </button>
                </React.Fragment>
              ))}
            </div>

            <div className="relative w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={filterText}
                onChange={e => {
                  setFilterText(e.target.value);
                  setHighlightedIndex(-1);
                }}
                placeholder="Filter current folder..."
                className="w-full pl-8 pr-6 py-1 text-xs rounded-md bg-slate-50 dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
              {filterText && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterText('');
                    setHighlightedIndex(-1);
                  }}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
                  title="Clear filter (Esc)"
                  aria-label="Clear folder filter"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Folder & File List */}
        <div
          role="listbox"
          aria-label="Cloud folder contents"
          className="flex-1 min-h-[240px] overflow-y-auto p-3 bg-slate-50/70 dark:bg-[#141417]"
        >
          {browser.notice && (
            <div className="mb-2.5 p-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-500/30 text-blue-800 dark:text-blue-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>{browser.notice}</span>
            </div>
          )}

          {browser.error && (
            <div className="mb-2.5 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-500/40 text-red-700 dark:text-red-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{browser.error}</span>
            </div>
          )}

          {browser.isLoading ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-500 dark:text-zinc-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
              <span>Listing folder contents...</span>
            </div>
          ) : combinedEntries.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-zinc-500 italic">
              {filterText ? 'No matching files or folders.' : 'This folder is empty.'}
            </div>
          ) : (
            <div className="space-y-0.5">
              {combinedEntries.map((entry, idx) => {
                const isHighlighted = idx === highlightedIndex;

                if (entry.kind === 'folder') {
                  return (
                    <button
                      key={entry.key}
                      ref={el => {
                        itemRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => handleEnterFolder(entry.item)}
                      className={`w-full px-3 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 text-xs transition ${
                        isHighlighted
                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-100'
                          : 'hover:bg-blue-50 dark:hover:bg-blue-950/40 text-slate-800 dark:text-zinc-200'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Folder className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="font-mono truncate">{entry.item.name}</span>
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  );
                }

                const file = entry.item;
                const isSelected = selectedFile?.relativePath === file.relativePath;

                return (
                  <button
                    key={entry.key}
                    ref={el => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected || isHighlighted}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => {
                      setSelectedFile(file);
                      setHighlightedIndex(idx);
                    }}
                    onDoubleClick={() => handleOpenSelected(file)}
                    className={`w-full px-3 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 text-xs transition ${
                      isSelected
                        ? 'bg-blue-600 text-white font-medium'
                        : isHighlighted
                        ? 'bg-slate-200/80 dark:bg-zinc-800 text-slate-900 dark:text-white'
                        : 'hover:bg-slate-200/70 dark:hover:bg-zinc-800/70 text-slate-800 dark:text-zinc-200'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className={isSelected ? 'brightness-150 saturate-0' : ''}>
                        <FileTypeIcon
                          filename={file.name}
                          mimeType={file.mimeType}
                          defaultKind="file-code"
                          sizeClass="w-4 h-4"
                        />
                      </span>
                      <span className="font-mono truncate">{file.name}</span>
                    </span>
                    <span
                      className={`text-[10.5px] font-mono shrink-0 ${
                        isSelected ? 'text-blue-100' : 'text-slate-500 dark:text-zinc-500'
                      }`}
                    >
                      {fileSystemService.formatFileSize(file.sizeBytes)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 flex items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] font-mono text-slate-600 dark:text-zinc-400 truncate">
            {selectedFile
              ? `${browser.provider}/${selectedFile.relativePath}`
              : 'Select a file (or press Enter / double-click) to open it in a new tab'}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 text-xs font-medium transition"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!selectedFile}
              onClick={() => handleOpenSelected(selectedFile)}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold transition"
            >
              Open File
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
