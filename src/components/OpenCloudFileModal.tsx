/**
 * File -> Open Cloud File Picker Modal (Alt+O O).
 * Allows browsing any connected Clockie H2 drive and folder lazily (via H2_LIST_FOLDER_REQ)
 * and opening any file directly into an editor tab without disturbing existing open tabs
 * or switching the Explorer drive.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  X,
  FolderOpen,
  Folder,
  FileCode,
  FileText,
  HardDrive,
  ChevronRight,
  ArrowUp,
  RefreshCw,
  Loader2,
  AlertCircle,
  Search,
} from 'lucide-react';
import { CloudFile, CloudProvider, SelectedExplorerFolder } from '../types/ide';
import { DriveEntriesResult } from './CloudFolderPickerModal';
import { H2FileMetadata, H2FolderMetadata } from '../utils/h2BridgeClient';
import { formatFileSize } from '../utils/fileSystem';

interface BreadcrumbSegment {
  label: string;
  path: string;
  folderId?: string;
}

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
  const driveOptions = useMemo(() => {
    const merged = Array.from(
      new Set([
        ...availableDrives.filter(d => d && d !== 'all'),
        ...(defaultDrive && defaultDrive !== 'all' ? [defaultDrive] : []),
      ])
    );
    return merged.length > 0 ? merged : ['pcloud'];
  }, [availableDrives, defaultDrive]);

  const [provider, setProvider] = useState<CloudProvider>(driveOptions[0]);
  const [folderPath, setFolderPath] = useState<string>('');
  const [currentFolderId, setCurrentFolderId] = useState<string | undefined>(undefined);
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbSegment[]>([]);
  const [browserFolders, setBrowserFolders] = useState<H2FolderMetadata[]>([]);
  const [browserFiles, setBrowserFiles] = useState<H2FileMetadata[]>([]);
  const [selectedFile, setSelectedFile] = useState<H2FileMetadata | null>(null);
  const [filterText, setFilterText] = useState('');
  const [isLoadingFolder, setIsLoadingFolder] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buildBreadcrumbsFromPath = useCallback((pathStr: string): BreadcrumbSegment[] => {
    const clean = pathStr.replace(/^\/+|\/+$/g, '');
    if (!clean) return [];
    const parts = clean.split('/').filter(Boolean);
    return parts.map((segment, index) => ({
      label: segment,
      path: parts.slice(0, index + 1).join('/'),
    }));
  }, []);

  const loadFolder = useCallback(
    async (targetProvider: CloudProvider, targetPath: string, targetFolderId?: string) => {
      const cleanPath = targetPath.replace(/^\/+|\/+$/g, '');
      setFolderPath(cleanPath);
      setCurrentFolderId(targetFolderId);
      setSelectedFile(null);
      setFilterText('');
      setError(null);
      setBreadcrumbs(prev => {
        const derived = buildBreadcrumbsFromPath(cleanPath);
        return derived.map(seg => {
          const match = prev.find(p => p.path === seg.path);
          return match?.folderId ? { ...seg, folderId: match.folderId } : seg;
        });
      });

      if (!isBridgeConnected) {
        // Offline / sample workspace fallback: list loaded workspace items
        const localDirs: H2FolderMetadata[] = files
          .filter(
            f =>
              f.isDirectory &&
              (!f.cloudProvider || f.cloudProvider === targetProvider) &&
              (f.parentRelativePath || '') === cleanPath
          )
          .map(f => ({
            itemType: 'folder',
            provider: f.cloudProvider,
            folderId: f.folderId,
            name: f.name,
            relativePath: f.path,
            parentRelativePath: f.parentRelativePath || '',
          }));

        const localFiles: H2FileMetadata[] = files
          .filter(
            f =>
              !f.isDirectory &&
              !f.isUntitled &&
              !f.hiddenFromExplorer &&
              (!f.cloudProvider || f.cloudProvider === targetProvider) &&
              (f.parentRelativePath || '') === cleanPath
          )
          .map(f => ({
            itemType: 'file',
            provider: f.cloudProvider,
            fileId: f.cloudFileId,
            parentFolderId: f.parentId,
            name: f.name,
            relativePath: f.path,
            parentRelativePath: f.parentRelativePath || '',
            mimeType: f.mimeType,
            contentType: f.contentType,
            encoding: f.encoding,
            revision: f.revision,
            sizeBytes: f.size,
            modifiedMs: f.modifiedMs,
          }));

        setBrowserFolders(localDirs.sort((a, b) => a.name.localeCompare(b.name)));
        setBrowserFiles(localFiles.sort((a, b) => a.name.localeCompare(b.name)));
        return;
      }

      setIsLoadingFolder(true);
      try {
        const res = await listDriveEntries({
          provider: targetProvider,
          basePath: cleanPath,
          baseFolderId: targetFolderId,
          maxDepth: 1,
        });
        setBrowserFolders(res.folders.sort((a, b) => a.name.localeCompare(b.name)));
        setBrowserFiles(res.files.sort((a, b) => a.name.localeCompare(b.name)));
      } catch (err: any) {
        setError(err?.message || `Failed to list ${cleanPath || '/'} on ${targetProvider}`);
        setBrowserFolders([]);
        setBrowserFiles([]);
      } finally {
        setIsLoadingFolder(false);
      }
    },
    [buildBreadcrumbsFromPath, isBridgeConnected, files, listDriveEntries]
  );

  // Initialize modal to the Explorer's currently selected drive & folder when opened
  useEffect(() => {
    if (!isOpen) return;
    const initialProvider =
      selectedFolder?.provider && driveOptions.includes(selectedFolder.provider)
        ? selectedFolder.provider
        : driveOptions[0];
    const initialPath =
      selectedFolder?.provider === initialProvider ? selectedFolder.path || '' : '';
    const initialFolderId =
      selectedFolder?.provider === initialProvider ? selectedFolder.folderId : undefined;

    setProvider(initialProvider);
    void loadFolder(initialProvider, initialPath, initialFolderId);
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close with Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  const handleOpenSelected = useCallback(
    (fileToOpen?: H2FileMetadata | null) => {
      const target = fileToOpen || selectedFile;
      if (!target) return;
      onOpenFile({
        provider: target.provider || provider,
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
    [selectedFile, provider, onOpenFile, onClose]
  );

  const handleDriveChange = (nextDrive: CloudProvider) => {
    setProvider(nextDrive);
    setBreadcrumbs([]);
    void loadFolder(nextDrive, '', undefined);
  };

  const handleEnterFolder = (folder: H2FolderMetadata) => {
    const cleanRel = folder.relativePath.replace(/^\/+|\/+$/g, '');
    setBreadcrumbs(prev => {
      const derived = buildBreadcrumbsFromPath(cleanRel);
      return derived.map(seg => {
        if (seg.path === cleanRel) return { ...seg, folderId: folder.folderId };
        const match = prev.find(p => p.path === seg.path);
        return match?.folderId ? { ...seg, folderId: match.folderId } : seg;
      });
    });
    void loadFolder(provider, cleanRel, folder.folderId);
  };

  const handleNavigateUp = () => {
    if (!folderPath) return;
    const parts = folderPath.split('/').filter(Boolean);
    parts.pop();
    const parentPath = parts.join('/');
    const parentSeg = breadcrumbs.find(b => b.path === parentPath);
    void loadFolder(provider, parentPath, parentSeg?.folderId);
  };

  const normalizedFilter = filterText.trim().toLowerCase();
  const visibleFolders = useMemo(
    () =>
      normalizedFilter
        ? browserFolders.filter(f => f.name.toLowerCase().includes(normalizedFilter))
        : browserFolders,
    [browserFolders, normalizedFilter]
  );
  const visibleFiles = useMemo(
    () =>
      normalizedFilter
        ? browserFiles.filter(f => f.name.toLowerCase().includes(normalizedFilter))
        : browserFiles,
    [browserFiles, normalizedFilter]
  );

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
              {driveOptions.map(driveKey => {
                const isActive = provider === driveKey;
                return (
                  <button
                    key={driveKey}
                    type="button"
                    onClick={() => handleDriveChange(driveKey)}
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
                onClick={handleNavigateUp}
                disabled={!folderPath || isLoadingFolder}
                className="p-1.5 rounded border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition"
                title="Parent folder"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void loadFolder(provider, folderPath, currentFolderId)}
                disabled={isLoadingFolder}
                className="p-1.5 rounded border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition"
                title="Refresh folder"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingFolder ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Breadcrumbs + Inline filter */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center flex-wrap gap-1 text-xs font-mono text-slate-600 dark:text-zinc-400 min-w-0">
              <button
                type="button"
                onClick={() => void loadFolder(provider, '', undefined)}
                className="px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-zinc-800 text-blue-600 dark:text-blue-400 font-semibold"
              >
                {provider}/
              </button>
              {breadcrumbs.map(seg => (
                <React.Fragment key={seg.path}>
                  <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
                  <button
                    type="button"
                    onClick={() => void loadFolder(provider, seg.path, seg.folderId)}
                    className="px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-800 dark:text-zinc-200 truncate max-w-[160px]"
                    title={seg.path}
                  >
                    {seg.label}
                  </button>
                </React.Fragment>
              ))}
            </div>

            <div className="relative w-48">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={filterText}
                onChange={e => setFilterText(e.target.value)}
                placeholder="Filter current folder..."
                className="w-full pl-8 pr-2.5 py-1 text-xs rounded-md bg-slate-50 dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        {/* Folder & File List */}
        <div className="flex-1 min-h-[240px] overflow-y-auto p-3 bg-slate-50/70 dark:bg-[#141417]">
          {error && (
            <div className="mb-2.5 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-500/40 text-red-700 dark:text-red-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {isLoadingFolder ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-500 dark:text-zinc-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
              <span>Listing folder contents...</span>
            </div>
          ) : visibleFolders.length === 0 && visibleFiles.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-zinc-500 italic">
              {filterText ? 'No matching files or folders.' : 'This folder is empty.'}
            </div>
          ) : (
            <div className="space-y-0.5">
              {visibleFolders.map(folder => (
                <button
                  key={`dir:${folder.relativePath}`}
                  type="button"
                  onClick={() => handleEnterFolder(folder)}
                  className="w-full px-3 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 text-xs hover:bg-blue-50 dark:hover:bg-blue-950/40 text-slate-800 dark:text-zinc-200 transition"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Folder className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="font-mono truncate">{folder.name}</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              ))}

              {visibleFiles.map(file => {
                const isSelected = selectedFile?.relativePath === file.relativePath;
                return (
                  <button
                    key={`file:${file.relativePath}`}
                    type="button"
                    onClick={() => setSelectedFile(file)}
                    onDoubleClick={() => handleOpenSelected(file)}
                    className={`w-full px-3 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 text-xs transition ${
                      isSelected
                        ? 'bg-blue-600 text-white font-medium'
                        : 'hover:bg-slate-200/70 dark:hover:bg-zinc-800/70 text-slate-800 dark:text-zinc-200'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {file.name.endsWith('.md') || file.name.endsWith('.txt') ? (
                        <FileText
                          className={`w-4 h-4 shrink-0 ${
                            isSelected ? 'text-white' : 'text-blue-600 dark:text-blue-400'
                          }`}
                        />
                      ) : (
                        <FileCode
                          className={`w-4 h-4 shrink-0 ${
                            isSelected ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        />
                      )}
                      <span className="font-mono truncate">{file.name}</span>
                    </span>
                    <span
                      className={`text-[10.5px] font-mono shrink-0 ${
                        isSelected ? 'text-blue-100' : 'text-slate-500 dark:text-zinc-500'
                      }`}
                    >
                      {formatFileSize(file.sizeBytes)}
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
              ? `${provider}/${selectedFile.relativePath}`
              : 'Select a file (or double-click) to open it in a new tab'}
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
