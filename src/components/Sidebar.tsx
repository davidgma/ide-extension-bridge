/**
 * Workspace File Explorer Sidebar (H2_CLOUD_BRIDGE v1.6).
 *
 * Orchestrates drive switching, workspace search filtering, inline file/folder creation,
 * move/rename collision prompts, progressive folder loading, and root drag-and-drop,
 * delegating pure tree logic to `explorerTreeController` and row rendering to `SidebarTreeNode`.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 * - HTML Drag and Drop API: https://developer.mozilla.org/en-US/docs/Web/API/HTML_Drag_and_Drop_API
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Plus,
  FolderPlus,
  Upload,
  Search,
  ChevronsUpDown,
  ChevronsDownUp,
  FolderTree,
  HardDrive,
  RotateCw,
  EyeOff,
  Lock,
  X,
} from 'lucide-react';
import {
  CloudFile,
  FileTreeNode,
  CloudProvider,
  H2DriveStatus,
  H2LaunchedScope,
  SelectedExplorerFolder,
} from '../types/ide';
import {
  DropInvalidReason,
  ExplorerDraggingItem,
  explorerTreeController,
} from '../core/ExplorerTreeController';
import {
  SidebarMoveConflict,
  SidebarMoveConflictBanner,
} from './SidebarMoveConflictBanner';
import { RenamingFolderState, SidebarTreeNode } from './SidebarTreeNode';

export type { SidebarMoveConflict };

export interface SidebarFolderActionSignal {
  action: 'collapse' | 'expand-lazy' | 'expand-full';
  nonce: number;
}

export interface SidebarNavigateFolderSignal {
  provider: CloudProvider;
  path: string;
  expand?: boolean;
  nonce: number;
}

interface SidebarProps {
  files: CloudFile[];
  activeFileId: string | null;
  selectedFolder?: SelectedExplorerFolder | null;
  cloudProvider: CloudProvider;
  workspaceName: string;
  isConnected: boolean;
  isReadOnly: boolean;
  canCreateFiles: boolean;
  canCreateFolders: boolean;
  canDeleteFiles: boolean;
  canDeleteFolders: boolean;
  canMoveFiles: boolean;
  canMoveFolders: boolean;
  defaultFoldersExpanded?: boolean;
  folderActionSignal?: SidebarFolderActionSignal | null;
  navigateToFolderSignal?: SidebarNavigateFolderSignal | null;
  moveConflict?: SidebarMoveConflict | null;
  drives?: Record<string, H2DriveStatus>;
  selectedDrive?: CloudProvider;
  launchedScope?: H2LaunchedScope | null;
  driveRootActive?: boolean;
  onSelectDrive?: (drive: CloudProvider) => void;
  onReturnToLaunchedScope?: () => void;
  onRefreshTree?: () => void;
  onExpandFolder: (folder: CloudFile) => void;
  onSelectFile: (fileId: string) => void;
  onSelectFolder?: (folder: SelectedExplorerFolder) => void;
  onCreateFile: (path: string, content?: string) => void;
  onCreateFolder: (folderPath: string, parentFolderId?: string, parentProvider?: CloudProvider) => void;
  onDeleteFile: (fileId: string) => void;
  onDeleteFolder: (folderPath: string, folderId?: string, folderProvider?: CloudProvider) => void;
  onRenameFile: (fileId: string, newPath: string) => void;
  onRenameFolder: (
    folderPath: string,
    newFolderPath: string,
    folderId?: string,
    folderProvider?: CloudProvider
  ) => void;
  onMoveItem: (params: {
    itemType: 'file' | 'folder';
    sourcePath: string;
    targetFolderPath: string;
    itemId?: string;
    sourceProvider: CloudProvider;
    targetProvider: CloudProvider;
  }) => void;
  onResolveMoveConflictOverwrite: () => void;
  onResolveMoveConflictRename: (newRelativePath: string) => void;
  onDismissMoveConflict: () => void;
  onCrossDriveDropBlocked?: (sourceProvider: CloudProvider, targetProvider: CloudProvider) => void;
  onUploadFiles: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  files,
  activeFileId,
  selectedFolder = null,
  cloudProvider,
  workspaceName,
  isConnected,
  isReadOnly,
  canCreateFiles,
  canCreateFolders,
  canDeleteFiles,
  canDeleteFolders,
  canMoveFiles,
  canMoveFolders,
  defaultFoldersExpanded = false,
  folderActionSignal = null,
  navigateToFolderSignal = null,
  moveConflict = null,
  drives,
  selectedDrive,
  launchedScope,
  driveRootActive,
  onSelectDrive,
  onReturnToLaunchedScope,
  onRefreshTree,
  onExpandFolder,
  onSelectFile,
  onSelectFolder,
  onCreateFile,
  onCreateFolder,
  onDeleteFile,
  onDeleteFolder,
  onRenameFile,
  onRenameFolder,
  onMoveItem,
  onResolveMoveConflictOverwrite,
  onResolveMoveConflictRename,
  onDismissMoveConflict,
  onCrossDriveDropBlocked,
  onUploadFiles,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [folderOpenOverrides, setFolderOpenOverrides] = useState<Record<string, boolean>>({});
  const [isFullExpanding, setIsFullExpanding] = useState(false);
  const fullExpandCountRef = useRef(0);
  const folderRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const [showNewFileInput, setShowNewFileInput] = useState(false);
  const [showNewFolderInput, setShowNewFolderInput] = useState(false);
  const [newPathInput, setNewPathInput] = useState('');
  const [newFolderContext, setNewFolderContext] = useState<{
    parentFolderId?: string;
    parentProvider?: CloudProvider;
  } | null>(null);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingFolder, setRenamingFolder] = useState<RenamingFolderState | null>(null);
  const [renameInput, setRenameInput] = useState('');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  const [draggingItem, setDraggingItem] = useState<ExplorerDraggingItem | null>(null);
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null);
  const [dropInvalidReason, setDropInvalidReason] = useState<DropInvalidReason | null>(null);

  // Scope Explorer items strictly to the active drive (excluding untitled & detached tabs)
  const driveVisibleItems = useMemo(
    () => explorerTreeController.getDriveVisibleItems(files, selectedDrive),
    [files, selectedDrive]
  );

  const fileCount = useMemo(
    () => explorerTreeController.countVisibleFiles(driveVisibleItems),
    [driveVisibleItems]
  );

  const connectedDrives = useMemo(
    () => explorerTreeController.getConnectedDrives(drives),
    [drives]
  );

  const fileTree = useMemo(
    () => explorerTreeController.buildFilteredTree(driveVisibleItems, searchTerm),
    [driveVisibleItems, searchTerm]
  );

  // Reset folder overrides when default folder preference, provider, or workspace changes
  useEffect(() => {
    setFolderOpenOverrides({});
    setIsFullExpanding(false);
    fullExpandCountRef.current = 0;
  }, [defaultFoldersExpanded, cloudProvider, workspaceName]);

  // Programmatically expand ancestors & scroll to a target folder (placed AFTER reset effect).
  // Never calls .focus() on DOM elements so keyboard cursor stays inside Monaco editor.
  useEffect(() => {
    if (!navigateToFolderSignal) return;
    const cleanPath = explorerTreeController.sanitizeUserPath(navigateToFolderSignal.path);
    if (!cleanPath) return;

    const ancestors = explorerTreeController.getAncestorPaths(cleanPath);
    const expandUpdates: Record<string, boolean> = {};
    for (const ancestorPath of ancestors) {
      if (navigateToFolderSignal.expand !== false || ancestorPath !== cleanPath) {
        expandUpdates[ancestorPath] = true;
      }
    }

    setFolderOpenOverrides(prev => ({ ...prev, ...expandUpdates }));

    for (const ancestorPath of ancestors) {
      const dirItem = files.find(
        f =>
          f.isDirectory &&
          f.path === ancestorPath &&
          (!navigateToFolderSignal.provider || f.cloudProvider === navigateToFolderSignal.provider)
      );
      if (dirItem && dirItem.childrenLoaded === false && !dirItem.isLoadingChildren) {
        onExpandFolder(dirItem);
      }
    }

    const rowKey = `${navigateToFolderSignal.provider}:${cleanPath}`;
    window.requestAnimationFrame(() => {
      const el = folderRowRefs.current[rowKey];
      if (el) {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigateToFolderSignal?.nonce]);

  const isFolderCurrentlyExpanded = useCallback(
    (node: FileTreeNode): boolean =>
      explorerTreeController.isFolderExpanded(node, folderOpenOverrides, defaultFoldersExpanded),
    [folderOpenOverrides, defaultFoldersExpanded]
  );

  // Progressively expand & fetch nested unloaded folders strictly within the active drive
  useEffect(() => {
    if (!isFullExpanding) return;

    const nextStep = explorerTreeController.computeNextFullExpandBatch(
      driveVisibleItems,
      fullExpandCountRef.current
    );

    if (nextStep.batch.length > 0) {
      fullExpandCountRef.current += nextStep.batch.length;
      setFolderOpenOverrides(prev => ({ ...prev, ...nextStep.overrides }));
      nextStep.batch.forEach(folder => onExpandFolder(folder));
    } else if (nextStep.shouldStop) {
      setIsFullExpanding(false);
    }
  }, [isFullExpanding, driveVisibleItems, onExpandFolder]);

  const handleCollapseAll = useCallback(() => {
    setIsFullExpanding(false);
    fullExpandCountRef.current = 0;
    setFolderOpenOverrides(explorerTreeController.buildCollapseAllOverrides(driveVisibleItems));
  }, [driveVisibleItems]);

  const handleExpandAllLazy = useCallback(() => {
    setIsFullExpanding(false);
    fullExpandCountRef.current = 0;
    setFolderOpenOverrides(explorerTreeController.buildExpandAllLazyOverrides(driveVisibleItems));
  }, [driveVisibleItems]);

  const handleExpandAllFull = useCallback(() => {
    setFolderOpenOverrides(explorerTreeController.buildExpandAllFullOverrides(driveVisibleItems));
    fullExpandCountRef.current = 0;
    setIsFullExpanding(true);
  }, [driveVisibleItems]);

  // Allow Command Palette actions to trigger Sidebar expand/collapse directly
  useEffect(() => {
    if (!folderActionSignal) return;
    if (folderActionSignal.action === 'collapse') {
      handleCollapseAll();
    } else if (folderActionSignal.action === 'expand-lazy') {
      handleExpandAllLazy();
    } else if (folderActionSignal.action === 'expand-full') {
      handleExpandAllFull();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderActionSignal?.nonce]);

  const handleToggleFolder = (node: FileTreeNode, folderProvider: CloudProvider) => {
    const folderFile = node.file;
    onSelectFolder?.({
      provider: folderProvider,
      path: node.path,
      folderId: folderFile?.folderId,
    });

    const currentlyExpanded = isFolderCurrentlyExpanded(node);

    // If deeper folder contents were not loaded yet, trigger H2_LIST_FOLDER_REQ
    if (!currentlyExpanded && folderFile && folderFile.childrenLoaded === false) {
      setFolderOpenOverrides(prev => ({ ...prev, [node.path]: true }));
      if (!folderFile.isLoadingChildren) {
        onExpandFolder(folderFile);
      }
      return;
    }

    setFolderOpenOverrides(prev => ({
      ...prev,
      [node.path]: !currentlyExpanded,
    }));
  };

  const closeInlineCreateForms = () => {
    setShowNewFileInput(false);
    setShowNewFolderInput(false);
    setNewPathInput('');
    setNewFolderContext(null);
  };

  const handleCreateFileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = explorerTreeController.sanitizeUserPath(newPathInput);
    if (!cleaned) return;
    onCreateFile(cleaned, '');
    closeInlineCreateForms();
  };

  const handleCreateFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = explorerTreeController.sanitizeUserPath(newPathInput);
    if (!cleaned) return;
    onCreateFolder(cleaned, newFolderContext?.parentFolderId, newFolderContext?.parentProvider);
    closeInlineCreateForms();
  };

  const cancelInlineRename = () => {
    setRenamingId(null);
    setRenamingFolder(null);
    setRenameInput('');
  };

  const handleCommitRenameFile = (fileId: string, originalPath: string) => {
    const cleaned = explorerTreeController.sanitizeUserPath(renameInput);
    cancelInlineRename();
    if (!cleaned || cleaned === originalPath) return;
    onRenameFile(fileId, cleaned);
  };

  const handleCommitRenameFolder = (
    folderPath: string,
    folderId?: string,
    folderProvider?: CloudProvider
  ) => {
    const cleaned = explorerTreeController.sanitizeUserPath(renameInput);
    cancelInlineRename();
    if (!cleaned || cleaned === folderPath) return;
    onRenameFolder(folderPath, cleaned, folderId, folderProvider);
  };

  const clearDragState = () => {
    setDraggingItem(null);
    setDropTargetPath(null);
    setDropInvalidReason(null);
  };

  return (
    <aside className="w-full h-full bg-slate-100 dark:bg-[#1b1b1e] flex flex-col select-auto">
      {/* Workspace Cloud Header */}
      <div className="p-3 border-b border-slate-200 dark:border-zinc-800/80 bg-slate-50/70 dark:bg-zinc-900/40 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 truncate">
            <HardDrive className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="font-semibold text-slate-800 dark:text-zinc-200 text-xs truncate">
              {workspaceName}
            </span>
          </div>
          <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30 shrink-0">
            {cloudProvider}
          </span>
        </div>

        {/* Read-only notice */}
        {isReadOnly && (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 text-[10.5px]">
            <Lock className="w-3 h-3 shrink-0" />
            <span>Read-Only Session</span>
          </div>
        )}

        {/* Connected Multi-Drive Switcher */}
        {isConnected && connectedDrives.length > 0 && onSelectDrive && (
          <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-zinc-800/60">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => onSelectDrive('all')}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono border transition ${
                  (selectedDrive || cloudProvider) === 'all'
                    ? 'bg-blue-600 text-white border-blue-500 font-semibold'
                    : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-300 dark:border-zinc-800 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="Query all connected drives (H2_WORKSPACE_TREE_REQ driveRoot: true)"
              >
                all
              </button>
              {connectedDrives.map(([driveKey, status]) => {
                const isSelected = (selectedDrive || cloudProvider) === driveKey;
                return (
                  <button
                    key={driveKey}
                    type="button"
                    onClick={() => onSelectDrive(driveKey)}
                    className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border transition ${
                      isSelected
                        ? 'bg-emerald-600 text-white border-emerald-500 font-semibold'
                        : 'bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-300 dark:border-zinc-800 hover:border-emerald-500/40'
                    }`}
                    title={
                      status.visible
                        ? `Browse ${driveKey} drive root`
                        : `Browse ${driveKey} drive root (authenticated, hidden in extension sidebar)`
                    }
                  >
                    <span>{driveKey}</span>
                    {!status.visible && (
                      <EyeOff className="w-2.5 h-2.5 text-blue-500 dark:text-blue-300" />
                    )}
                  </button>
                );
              })}
            </div>

            {launchedScope && driveRootActive && onReturnToLaunchedScope && (
              <button
                type="button"
                onClick={onReturnToLaunchedScope}
                className="w-full px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30 text-[10px] font-mono transition text-left truncate"
                title={`Return to launched scope: ${launchedScope.rootName}`}
              >
                Return to launched: {launchedScope.rootName}
              </button>
            )}
          </div>
        )}

        {/* Explorer Toolbar */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-zinc-800/60 text-slate-500 dark:text-zinc-400">
          <span className="text-[10px] font-bold tracking-wider">Files ({fileCount})</span>
          <div className="flex items-center gap-1">
            {isConnected && onRefreshTree && (
              <button
                type="button"
                onClick={onRefreshTree}
                className="p-1 hover:bg-slate-200 dark:hover:bg-zinc-800 hover:text-blue-600 dark:hover:text-blue-300 rounded text-slate-500 dark:text-zinc-400 transition"
                title="Refresh workspace tree (H2_WORKSPACE_TREE_REQ)"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
            )}
            {!isReadOnly && canCreateFiles && (
              <button
                type="button"
                onClick={() => {
                  setShowNewFileInput(true);
                  setShowNewFolderInput(false);
                  setNewFolderContext(null);
                  setNewPathInput(selectedFolder?.path ? `${selectedFolder.path}/` : '');
                }}
                className="p-1 hover:bg-slate-200 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white rounded text-slate-500 dark:text-zinc-400 transition"
                title="New File (supports nested paths e.g. src/utils/new.ts)"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
            {!isReadOnly && canCreateFolders && (
              <button
                type="button"
                onClick={() => {
                  setShowNewFolderInput(true);
                  setShowNewFileInput(false);
                  setNewFolderContext(
                    selectedFolder?.path
                      ? {
                          parentFolderId: selectedFolder.folderId,
                          parentProvider: selectedFolder.provider,
                        }
                      : null
                  );
                  setNewPathInput(selectedFolder?.path ? `${selectedFolder.path}/` : '');
                }}
                className="p-1 hover:bg-slate-200 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white rounded text-slate-500 dark:text-zinc-400 transition"
                title="New Folder"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
            )}
            {!isReadOnly && canCreateFiles && (
              <label
                className="p-1 hover:bg-slate-200 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white rounded text-slate-500 dark:text-zinc-400 transition cursor-pointer"
                title="Upload file into workspace"
              >
                <Upload className="w-3.5 h-3.5" />
                <input type="file" multiple onChange={onUploadFiles} className="hidden" />
              </label>
            )}
            <button
              type="button"
              onClick={handleExpandAllLazy}
              className="p-1 hover:bg-slate-200 dark:hover:bg-zinc-800 hover:text-emerald-600 dark:hover:text-emerald-400 rounded text-slate-500 dark:text-zinc-400 transition"
              title="Expand All - Lazy (loaded folders only)"
            >
              <ChevronsUpDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleExpandAllFull}
              className={`p-1 hover:bg-slate-200 dark:hover:bg-zinc-800 rounded transition ${
                isFullExpanding
                  ? 'text-blue-600 dark:text-blue-400 animate-pulse bg-blue-50 dark:bg-blue-950/50'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-blue-600 dark:hover:text-blue-400'
              }`}
              title="Expand All - Full (expands and loads nested cloud folders)"
            >
              <FolderTree className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleCollapseAll}
              className="p-1 hover:bg-slate-200 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white rounded text-slate-500 dark:text-zinc-400 transition"
              title="Collapse All Folders"
            >
              <ChevronsDownUp className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* File Filter Input with Escape & Clear button */}
      <div className="px-2.5 py-2 border-b border-slate-200 dark:border-zinc-800/60 bg-slate-50 dark:bg-[#171719]">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 absolute left-2 pointer-events-none" />
          <input
            type="text"
            placeholder="Filter files..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape' && searchTerm) {
                e.stopPropagation();
                setSearchTerm('');
              }
            }}
            className="w-full bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-800 rounded pl-7 pr-6 py-1 text-xs text-slate-800 dark:text-zinc-200 placeholder-slate-400 dark:placeholder-zinc-500 outline-none focus:border-emerald-500 transition"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-1.5 p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
              title="Clear filter (Esc)"
              aria-label="Clear file filter"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Inline New File input */}
      {showNewFileInput && !isReadOnly && (
        <form
          onSubmit={handleCreateFileSubmit}
          className="p-2 border-b border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900"
        >
          <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-mono mb-1">
            Create new file (nested paths allowed):
          </div>
          <div className="flex items-center gap-1">
            <input
              type="text"
              placeholder="e.g. src/utils/new.ts"
              value={newPathInput}
              onChange={e => setNewPathInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  closeInlineCreateForms();
                }
              }}
              autoFocus
              className="flex-1 bg-white dark:bg-zinc-950 border border-emerald-500/60 rounded px-2 py-1 text-xs text-slate-900 dark:text-white outline-none font-mono"
            />
            <button
              type="submit"
              className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded transition"
            >
              Add
            </button>
            <button
              type="button"
              onClick={closeInlineCreateForms}
              className="px-2 py-1 bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-400 text-xs rounded transition"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Inline New Folder input */}
      {showNewFolderInput && !isReadOnly && (
        <form
          onSubmit={handleCreateFolderSubmit}
          className="p-2 border-b border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900"
        >
          <div className="text-[10px] text-blue-700 dark:text-blue-400 font-mono mb-1">
            Create new directory:
          </div>
          <div className="flex items-center gap-1">
            <input
              type="text"
              placeholder="e.g. assets/icons"
              value={newPathInput}
              onChange={e => setNewPathInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  closeInlineCreateForms();
                }
              }}
              autoFocus
              className="flex-1 bg-white dark:bg-zinc-950 border border-blue-500/60 rounded px-2 py-1 text-xs text-slate-900 dark:text-white outline-none font-mono"
            />
            <button
              type="submit"
              className="px-2 py-1 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded transition"
            >
              Add
            </button>
            <button
              type="button"
              onClick={closeInlineCreateForms}
              className="px-2 py-1 bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-400 text-xs rounded transition"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Inline Move / Rename Collision Resolution Prompt */}
      {moveConflict && (
        <SidebarMoveConflictBanner
          conflict={moveConflict}
          onResolveRename={onResolveMoveConflictRename}
          onResolveOverwrite={onResolveMoveConflictOverwrite}
          onDismiss={onDismissMoveConflict}
        />
      )}

      {/* Root Drop Indicator when dragging a nested item */}
      {draggingItem && draggingItem.parentPath !== '' && !isReadOnly && (
        <div
          onDragOver={e => {
            e.preventDefault();
            setDropTargetPath('__root__');
            setDropInvalidReason(null);
            e.dataTransfer.dropEffect = 'move';
          }}
          onDragLeave={() => {
            if (dropTargetPath === '__root__') {
              setDropTargetPath(null);
            }
          }}
          onDrop={e => {
            e.preventDefault();
            const currentDrag = draggingItem;
            clearDragState();
            if (!currentDrag) return;
            onMoveItem({
              itemType: currentDrag.itemType,
              sourcePath: currentDrag.path,
              targetFolderPath: '',
              itemId: currentDrag.id,
              sourceProvider: currentDrag.provider,
              targetProvider: currentDrag.provider,
            });
          }}
          className={`mx-2 mt-1.5 px-2.5 py-1.5 rounded border border-dashed text-[10.5px] font-mono text-center transition ${
            dropTargetPath === '__root__'
              ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-200 font-semibold'
              : 'border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900/50 text-slate-500 dark:text-zinc-400'
          }`}
        >
          Drop here to move &quot;{draggingItem.name}&quot; to {draggingItem.provider} root
        </div>
      )}

      {/* File Tree List (also acts as drive root drop zone on empty space) */}
      <div
        className={`flex-1 overflow-y-auto py-1 transition-colors ${
          dropTargetPath === '__root__' ? 'bg-blue-50/40 dark:bg-blue-950/15' : ''
        }`}
        onClick={e => {
          if (e.target === e.currentTarget) {
            const activeProv =
              selectedDrive && selectedDrive !== 'all'
                ? selectedDrive
                : cloudProvider !== 'all' && cloudProvider !== 'Standalone'
                ? cloudProvider
                : '';
            if (activeProv) {
              onSelectFolder?.({ provider: activeProv, path: '', folderId: undefined });
            }
          }
        }}
        onDragOver={e => {
          if (!draggingItem || draggingItem.parentPath === '' || isReadOnly) return;
          e.preventDefault();
          setDropTargetPath('__root__');
          setDropInvalidReason(null);
          e.dataTransfer.dropEffect = 'move';
        }}
        onDragLeave={e => {
          if (e.currentTarget === e.target && dropTargetPath === '__root__') {
            setDropTargetPath(null);
          }
        }}
        onDrop={e => {
          if (!draggingItem || draggingItem.parentPath === '' || isReadOnly) return;
          e.preventDefault();
          const currentDrag = draggingItem;
          clearDragState();
          onMoveItem({
            itemType: currentDrag.itemType,
            sourcePath: currentDrag.path,
            targetFolderPath: '',
            itemId: currentDrag.id,
            sourceProvider: currentDrag.provider,
            targetProvider: currentDrag.provider,
          });
        }}
      >
        {fileTree.length === 0 ? (
          <div className="p-4 text-center text-slate-500 dark:text-zinc-500 text-xs italic">
            {searchTerm ? 'No files match search filter.' : 'Workspace is empty.'}
          </div>
        ) : (
          fileTree.map(node => (
            <SidebarTreeNode
              key={
                node.isDirectory
                  ? `dir-${node.path}`
                  : `${node.file?.cloudProvider || cloudProvider}:${node.path}`
              }
              node={node}
              depth={0}
              allFiles={files}
              activeFileId={activeFileId}
              selectedFolder={selectedFolder}
              selectedDrive={selectedDrive}
              cloudProvider={cloudProvider}
              searchTerm={searchTerm}
              isReadOnly={isReadOnly}
              canCreateFiles={canCreateFiles}
              canCreateFolders={canCreateFolders}
              canDeleteFiles={canDeleteFiles}
              canDeleteFolders={canDeleteFolders}
              canMoveFiles={canMoveFiles}
              canMoveFolders={canMoveFolders}
              renamingId={renamingId}
              renamingFolder={renamingFolder}
              renameInput={renameInput}
              confirmDeleteKey={confirmDeleteKey}
              draggingItem={draggingItem}
              dropTargetPath={dropTargetPath}
              dropInvalidReason={dropInvalidReason}
              folderRowRefs={folderRowRefs}
              isFolderCurrentlyExpanded={isFolderCurrentlyExpanded}
              onToggleFolder={handleToggleFolder}
              onSelectFile={onSelectFile}
              onSelectFolder={onSelectFolder}
              onStartNewFileInFolder={folderPath => {
                setShowNewFileInput(true);
                setShowNewFolderInput(false);
                setNewFolderContext(null);
                setNewPathInput(`${folderPath}/`);
              }}
              onStartNewSubfolder={(folderPath, folderId, provider) => {
                setShowNewFolderInput(true);
                setShowNewFileInput(false);
                setNewFolderContext({ parentFolderId: folderId, parentProvider: provider });
                setNewPathInput(`${folderPath}/`);
              }}
              onStartRenameFile={(fileId, currentPath) => {
                setRenamingFolder(null);
                setRenamingId(fileId);
                setRenameInput(currentPath);
              }}
              onStartRenameFolder={(state, currentPath) => {
                setRenamingId(null);
                setRenamingFolder(state);
                setRenameInput(currentPath);
              }}
              onRenameInputChange={setRenameInput}
              onCancelRename={cancelInlineRename}
              onCommitRenameFile={handleCommitRenameFile}
              onCommitRenameFolder={handleCommitRenameFolder}
              onSetConfirmDeleteKey={setConfirmDeleteKey}
              onDeleteFile={onDeleteFile}
              onDeleteFolder={onDeleteFolder}
              onSetDraggingItem={setDraggingItem}
              onSetDropTarget={(path, reason) => {
                setDropTargetPath(path);
                setDropInvalidReason(reason);
              }}
              onClearDragState={clearDragState}
              onMoveItem={onMoveItem}
              onCrossDriveDropBlocked={onCrossDriveDropBlocked}
            />
          ))
        )}
      </div>

      {/* Sidebar Footer */}
      <div className="px-2.5 py-1.5 border-t border-slate-200 dark:border-zinc-800/80 bg-slate-50 dark:bg-zinc-900/30 flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-500">
        <span className="font-mono">ide.freshfood.rocks</span>
      </div>
    </aside>
  );
};
