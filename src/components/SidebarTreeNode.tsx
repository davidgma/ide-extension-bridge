/**
 * Recursive File & Folder Tree Node Component for Workspace Explorer.
 *
 * Renders individual folder and file rows with:
 * - Shared `<FileTypeIcon>` for consistent iconography
 * - Capability-gated inline actions (`canCreateFiles`, `canCreateFolders`, `canMoveFiles`,
 *   `canMoveFolders`, `canDeleteFiles`, `canDeleteFolders`)
 * - Race-free inline rename (Escape cancels without firing blur commit; unchanged paths no-op)
 * - Same-drive drag-and-drop validated through `explorerTreeController`
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 * - HTML Drag and Drop API: https://developer.mozilla.org/en-US/docs/Web/API/HTML_Drag_and_Drop_API
 */

import React, { useRef } from 'react';
import {
  Folder,
  FolderOpen,
  Plus,
  FolderPlus,
  ChevronRight,
  ChevronDown,
  Trash2,
  Edit2,
  RotateCw,
} from 'lucide-react';
import {
  CloudFile,
  CloudProvider,
  FileTreeNode,
  SelectedExplorerFolder,
} from '../types/ide';
import {
  DropInvalidReason,
  ExplorerDraggingItem,
  explorerTreeController,
} from '../core/ExplorerTreeController';
import { FileTypeIcon } from './FileTypeIcon';

export interface RenamingFolderState {
  path: string;
  folderId?: string;
  provider?: CloudProvider;
}

interface SidebarTreeNodeProps {
  node: FileTreeNode;
  depth: number;
  allFiles: CloudFile[];
  activeFileId: string | null;
  selectedFolder: SelectedExplorerFolder | null;
  selectedDrive?: CloudProvider;
  cloudProvider: CloudProvider;
  searchTerm: string;
  isReadOnly: boolean;
  canCreateFiles: boolean;
  canCreateFolders: boolean;
  canDeleteFiles: boolean;
  canDeleteFolders: boolean;
  canMoveFiles: boolean;
  canMoveFolders: boolean;
  renamingId: string | null;
  renamingFolder: RenamingFolderState | null;
  renameInput: string;
  confirmDeleteKey: string | null;
  draggingItem: ExplorerDraggingItem | null;
  dropTargetPath: string | null;
  dropInvalidReason: DropInvalidReason | null;
  folderRowRefs: React.MutableRefObject<Record<string, HTMLDivElement | null>>;
  isFolderCurrentlyExpanded: (node: FileTreeNode) => boolean;
  onToggleFolder: (node: FileTreeNode, folderProvider: CloudProvider) => void;
  onSelectFile: (fileId: string) => void;
  onSelectFolder?: (folder: SelectedExplorerFolder) => void;
  onStartNewFileInFolder: (folderPath: string) => void;
  onStartNewSubfolder: (folderPath: string, folderId: string | undefined, provider: CloudProvider) => void;
  onStartRenameFile: (fileId: string, currentPath: string) => void;
  onStartRenameFolder: (state: RenamingFolderState, currentPath: string) => void;
  onRenameInputChange: (value: string) => void;
  onCancelRename: () => void;
  onCommitRenameFile: (fileId: string, originalPath: string) => void;
  onCommitRenameFolder: (folderPath: string, folderId?: string, folderProvider?: CloudProvider) => void;
  onSetConfirmDeleteKey: (key: string | null) => void;
  onDeleteFile: (fileId: string) => void;
  onDeleteFolder: (folderPath: string, folderId?: string, folderProvider?: CloudProvider) => void;
  onSetDraggingItem: (item: ExplorerDraggingItem | null) => void;
  onSetDropTarget: (path: string | null, reason: DropInvalidReason | null) => void;
  onClearDragState: () => void;
  onMoveItem: (params: {
    itemType: 'file' | 'folder';
    sourcePath: string;
    targetFolderPath: string;
    itemId?: string;
    sourceProvider: CloudProvider;
    targetProvider: CloudProvider;
  }) => void;
  onCrossDriveDropBlocked?: (sourceProvider: CloudProvider, targetProvider: CloudProvider) => void;
}

export const SidebarTreeNode: React.FC<SidebarTreeNodeProps> = props => {
  const {
    node,
    depth,
    allFiles,
    activeFileId,
    selectedFolder,
    selectedDrive,
    cloudProvider,
    searchTerm,
    isReadOnly,
    canCreateFiles,
    canCreateFolders,
    canDeleteFiles,
    canDeleteFolders,
    canMoveFiles,
    canMoveFolders,
    renamingId,
    renamingFolder,
    renameInput,
    confirmDeleteKey,
    draggingItem,
    dropTargetPath,
    dropInvalidReason,
    folderRowRefs,
    isFolderCurrentlyExpanded,
    onToggleFolder,
    onSelectFile,
    onSelectFolder,
    onStartNewFileInFolder,
    onStartNewSubfolder,
    onStartRenameFile,
    onStartRenameFolder,
    onRenameInputChange,
    onCancelRename,
    onCommitRenameFile,
    onCommitRenameFolder,
    onSetConfirmDeleteKey,
    onDeleteFile,
    onDeleteFolder,
    onSetDraggingItem,
    onSetDropTarget,
    onClearDragState,
    onMoveItem,
    onCrossDriveDropBlocked,
  } = props;

  // Guards against double-submit (Enter + unmount onBlur) or Escape racing with onBlur
  const renameSettledRef = useRef(false);

  const isFolder = node.isDirectory;
  const isLazyUnloaded = Boolean(isFolder && node.file?.childrenLoaded === false);
  const isCollapsed = isFolder
    ? searchTerm.trim()
      ? false
      : !isFolderCurrentlyExpanded(node)
    : false;
  const isLoadingChildren = Boolean(node.file?.isLoadingChildren);
  const isFileActive = !isFolder && Boolean(node.file && node.file.id === activeFileId);
  const isDirty = !isFolder && Boolean(node.file?.isDirty);
  const isUnloaded = !isFolder && node.file?.contentLoaded === false;
  const deleteKey = isFolder ? `dir:${node.path}` : `file:${node.file?.id}`;
  const isConfirmingDelete = confirmDeleteKey === deleteKey;

  if (isFolder) {
    const folderProvider = explorerTreeController.resolveNodeProvider(
      node,
      selectedDrive,
      cloudProvider
    );
    const isRenamingThisFolder = renamingFolder?.path === node.path && !isReadOnly;
    const isDropTarget = dropTargetPath === node.path;
    const isFolderSelected = Boolean(
      selectedFolder &&
        selectedFolder.path === node.path &&
        (!selectedFolder.provider || selectedFolder.provider === folderProvider)
    );
    const folderRowKey = `${folderProvider}:${node.path}`;

    const commitFolderRenameOnce = () => {
      if (renameSettledRef.current) return;
      renameSettledRef.current = true;
      onCommitRenameFolder(
        node.path,
        renamingFolder?.folderId ?? node.file?.folderId,
        renamingFolder?.provider ?? folderProvider
      );
    };

    return (
      <div className="select-auto">
        {isRenamingThisFolder ? (
          <form
            onSubmit={e => {
              e.preventDefault();
              commitFolderRenameOnce();
            }}
            style={{ paddingLeft: `${depth * 14 + 10}px` }}
            className="flex items-center gap-1 py-1 pr-2 bg-slate-200 dark:bg-zinc-800"
          >
            <Folder className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <input
              type="text"
              value={renameInput}
              onFocus={() => {
                renameSettledRef.current = false;
              }}
              onChange={e => onRenameInputChange(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  renameSettledRef.current = true;
                  onCancelRename();
                }
              }}
              autoFocus
              className="w-full bg-white dark:bg-zinc-900 border border-blue-500 text-slate-900 dark:text-white text-xs px-1.5 py-0.5 rounded outline-none font-mono"
              onBlur={commitFolderRenameOnce}
            />
          </form>
        ) : (
          <div
            ref={el => {
              if (el) {
                folderRowRefs.current[folderRowKey] = el;
              } else {
                delete folderRowRefs.current[folderRowKey];
              }
            }}
            draggable={!isReadOnly && canMoveFolders && !isConfirmingDelete}
            onDragStart={e => {
              if (isReadOnly || !canMoveFolders) return;
              e.stopPropagation();
              onSetDraggingItem({
                itemType: 'folder',
                id: node.file?.folderId,
                path: node.path,
                name: node.name,
                parentPath: explorerTreeController.getParentPath(node.path),
                provider: folderProvider,
              });
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', node.path);
            }}
            onDragEnd={onClearDragState}
            onDragOver={e => {
              if (!draggingItem || isReadOnly) return;
              e.preventDefault();
              e.stopPropagation();
              const evalResult = explorerTreeController.evaluateDropTarget(
                draggingItem,
                node.path,
                folderProvider
              );
              onSetDropTarget(node.path, evalResult.reason || null);
              e.dataTransfer.dropEffect =
                evalResult.valid || evalResult.reason === 'cross-drive' ? 'move' : 'none';
            }}
            onDragLeave={e => {
              e.stopPropagation();
              if (dropTargetPath === node.path) {
                onSetDropTarget(null, null);
              }
            }}
            onDrop={e => {
              e.preventDefault();
              e.stopPropagation();
              const currentDrag = draggingItem;
              onClearDragState();
              if (!currentDrag || isReadOnly) return;

              const evalResult = explorerTreeController.evaluateDropTarget(
                currentDrag,
                node.path,
                folderProvider
              );
              if (evalResult.reason === 'cross-drive') {
                onCrossDriveDropBlocked?.(currentDrag.provider, folderProvider);
                return;
              }
              if (!evalResult.valid) return;

              onMoveItem({
                itemType: currentDrag.itemType,
                sourcePath: currentDrag.path,
                targetFolderPath: node.path,
                itemId: currentDrag.id,
                sourceProvider: currentDrag.provider,
                targetProvider: folderProvider,
              });
            }}
            onClick={() => onToggleFolder(node, folderProvider)}
            style={{ paddingLeft: `${depth * 14 + 10}px` }}
            className={`flex items-center justify-between py-1 pr-2 cursor-pointer text-xs group transition-colors ${
              isDropTarget
                ? dropInvalidReason
                  ? 'bg-red-50 dark:bg-red-950/40 ring-1 ring-inset ring-red-500/70 text-red-700 dark:text-red-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/50 ring-1 ring-inset ring-emerald-500 text-emerald-900 dark:text-emerald-200'
                : isFolderSelected
                ? 'bg-blue-50 dark:bg-blue-950/45 text-blue-800 dark:text-blue-200 border-l-2 border-blue-600 dark:border-blue-400'
                : 'hover:bg-slate-200/70 dark:hover:bg-zinc-800/60 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
            title={
              isLazyUnloaded
                ? `${node.path} — Click to load folder contents (H2_LIST_FOLDER_REQ)`
                : node.path
            }
          >
            <div className="flex items-center gap-1.5 truncate">
              {isLoadingChildren ? (
                <RotateCw className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
              ) : isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 shrink-0" />
              )}
              {isCollapsed ? (
                <Folder className="w-3.5 h-3.5 text-blue-600/80 dark:text-blue-400/80 shrink-0" />
              ) : (
                <FolderOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              )}
              <span className="truncate font-medium text-slate-800 dark:text-zinc-300 text-[11.5px]">
                {node.name}
              </span>
              {isLazyUnloaded && (
                <span className="text-[9px] font-mono text-blue-600 dark:text-blue-400/80 shrink-0">
                  ...
                </span>
              )}
              {isDropTarget && dropInvalidReason === 'cross-drive' && (
                <span className="text-[9.5px] font-mono text-red-600 dark:text-red-400 shrink-0">
                  (cross-drive blocked)
                </span>
              )}
            </div>

            {!isReadOnly && (
              <div className="flex items-center gap-1 shrink-0">
                {isConfirmingDelete ? (
                  <div
                    className="flex items-center gap-1"
                    onClick={e => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSetConfirmDeleteKey(null);
                        onDeleteFolder(node.path, node.file?.folderId, folderProvider);
                      }}
                      className="px-1.5 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white text-[10px] font-semibold"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetConfirmDeleteKey(null)}
                      className="px-1 py-0.5 rounded bg-slate-200 dark:bg-zinc-700 text-slate-800 dark:text-zinc-200 text-[10px]"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity">
                    {canCreateFiles && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onStartNewFileInFolder(node.path);
                        }}
                        className="p-1 hover:text-emerald-600 dark:hover:text-emerald-400 rounded hover:bg-slate-200 dark:hover:bg-zinc-700/60"
                        title={`New file inside ${node.path}`}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    )}
                    {canCreateFolders && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onStartNewSubfolder(node.path, node.file?.folderId, folderProvider);
                        }}
                        className="p-1 hover:text-blue-600 dark:hover:text-blue-400 rounded hover:bg-slate-200 dark:hover:bg-zinc-700/60"
                        title={`New subfolder inside ${node.path}`}
                      >
                        <FolderPlus className="w-3 h-3" />
                      </button>
                    )}
                    {canMoveFolders && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onStartRenameFolder(
                            {
                              path: node.path,
                              folderId: node.file?.folderId,
                              provider: folderProvider,
                            },
                            node.path
                          );
                        }}
                        className="p-1 hover:text-slate-950 dark:hover:text-white rounded hover:bg-slate-200 dark:hover:bg-zinc-700/60"
                        title="Rename or move folder"
                      >
                        <Edit2 className="w-3 h-3" />
                      </button>
                    )}
                    {canDeleteFolders && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onSetConfirmDeleteKey(deleteKey);
                        }}
                        className="p-1 hover:text-red-600 dark:hover:text-red-400 rounded hover:bg-slate-200 dark:hover:bg-zinc-700/60"
                        title="Delete folder"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {!isCollapsed && node.children && node.children.length > 0 && (
          <div>
            {node.children.map(child => (
              <SidebarTreeNode
                key={
                  child.isDirectory
                    ? `dir-${child.path}`
                    : `${child.file?.cloudProvider || folderProvider}:${child.path}`
                }
                {...props}
                node={child}
                depth={depth + 1}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // File node
  const file = node.file;
  if (!file) return null;

  const commitFileRenameOnce = () => {
    if (renameSettledRef.current) return;
    renameSettledRef.current = true;
    onCommitRenameFile(file.id, file.path);
  };

  if (renamingId === file.id && !isReadOnly) {
    return (
      <form
        onSubmit={e => {
          e.preventDefault();
          commitFileRenameOnce();
        }}
        style={{ paddingLeft: `${depth * 14 + 16}px` }}
        className="flex items-center gap-1 py-1 pr-2 bg-slate-200 dark:bg-zinc-800"
      >
        <FileTypeIcon filename={file.name} mimeType={file.mimeType} defaultKind="file" />
        <input
          type="text"
          value={renameInput}
          onFocus={() => {
            renameSettledRef.current = false;
          }}
          onChange={e => onRenameInputChange(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              renameSettledRef.current = true;
              onCancelRename();
            }
          }}
          autoFocus
          className="w-full bg-white dark:bg-zinc-900 border border-emerald-500 text-slate-900 dark:text-white text-xs px-1.5 py-0.5 rounded outline-none font-mono"
          onBlur={commitFileRenameOnce}
        />
      </form>
    );
  }

  return (
    <div
      draggable={!isReadOnly && canMoveFiles && !isConfirmingDelete}
      onDragStart={e => {
        if (isReadOnly || !canMoveFiles) return;
        e.stopPropagation();
        onSetDraggingItem({
          itemType: 'file',
          id: file.cloudFileId,
          path: file.path,
          name: file.name,
          parentPath: explorerTreeController.getParentPath(file.path),
          provider: file.cloudProvider,
        });
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', file.path);
      }}
      onDragEnd={onClearDragState}
      onClick={() => {
        const parentPath = explorerTreeController.sanitizeUserPath(
          file.parentRelativePath ?? explorerTreeController.getParentPath(file.path)
        );
        const parentDir = parentPath
          ? allFiles.find(
              d =>
                d.isDirectory &&
                d.path === parentPath &&
                (!file.cloudProvider || d.cloudProvider === file.cloudProvider)
            )
          : undefined;
        onSelectFolder?.({
          provider: file.cloudProvider,
          path: parentPath,
          folderId: parentDir?.folderId ?? file.parentId,
        });
        onSelectFile(file.id);
      }}
      style={{ paddingLeft: `${depth * 14 + 16}px` }}
      className={`flex items-center justify-between py-1 pr-2 cursor-pointer text-xs group transition-colors ${
        isFileActive
          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 font-medium border-l-2 border-emerald-600 dark:border-emerald-400'
          : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-zinc-800/50 hover:text-slate-900 dark:hover:text-zinc-200'
      }`}
      title={`${file.path} (${file.cloudProvider})${
        isUnloaded ? ' — Click to fetch via H2_READ_FILE_REQ' : ''
      }`}
    >
      <div className="flex items-center gap-1.5 truncate">
        <FileTypeIcon filename={file.name} mimeType={file.mimeType} defaultKind="file" />
        <span className={`truncate font-mono text-[11.5px] ${isUnloaded ? 'opacity-80' : ''}`}>
          {node.name}
        </span>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {isDirty && (
          <span
            className="w-2 h-2 rounded-full bg-red-500 dark:bg-red-400"
            title="Unsaved changes"
          />
        )}

        {!isReadOnly && (
          <>
            {isConfirmingDelete ? (
              <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => {
                    onSetConfirmDeleteKey(null);
                    onDeleteFile(file.id);
                  }}
                  className="px-1.5 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white text-[10px] font-semibold"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => onSetConfirmDeleteKey(null)}
                  className="px-1 py-0.5 rounded bg-slate-200 dark:bg-zinc-700 text-slate-800 dark:text-zinc-200 text-[10px]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity">
                {canMoveFiles && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      onStartRenameFile(file.id, file.path);
                    }}
                    className="p-1 hover:text-slate-950 dark:hover:text-white rounded hover:bg-slate-200 dark:hover:bg-zinc-700/60"
                    title="Rename file"
                  >
                    <Edit2 className="w-3 h-3" />
                  </button>
                )}
                {canDeleteFiles && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      onSetConfirmDeleteKey(deleteKey);
                    }}
                    className="p-1 hover:text-red-600 dark:hover:text-red-400 rounded hover:bg-slate-200 dark:hover:bg-zinc-700/60"
                    title="Delete file"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
