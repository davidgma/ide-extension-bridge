/**
 * Encapsulated Workspace File & Tree State Controller for Monarch IDE.
 *
 * Pure, framework-agnostic object-oriented domain controller responsible for all deterministic
 * workspace file-list transitions without mutating outer variables inside React state updaters:
 * - Multi-drive tree reconciliation preserving open, dirty, and untitled tabs across drive switches
 * - Provider-aware content hydration, error handling, deletion, and folder expansion merging
 * - Deterministic Save and Save As reconciliation (avoiding React 19 state-updater side-effect bugs)
 * - Local move/rename tree updates with displaced open-tab repointing and collision suggestions
 * - Normalized file/folder/upload creation with automatic parent directory node synthesis
 * - Safe DOM local-file fallback download helper with deferred object URL revocation
 *
 * Official Documentation:
 * - TypeScript Classes: https://www.typescriptlang.org/docs/handbook/2/classes.html
 * - MDN Blob & URL.createObjectURL: https://developer.mozilla.org/en-US/docs/Web/API/URL/createObjectURL_static
 */

import { CloudFile, CloudProvider, OpenTab } from '../types/ide';
import {
  H2CreateFolderRes,
  H2DeleteFileRes,
  H2DeleteFolderRes,
  H2OpenTargetEvent,
  H2SaveFileRes,
} from '../services/H2BridgeClient';
import { FileSystemService, fileSystemService } from '../services/FileSystemService';
import { INITIAL_CLOUD_FILES } from '../data/sampleWorkspace';
import { OpenCloudFileSelection } from '../components/OpenCloudFileModal';

export interface FileReadMatchMeta {
  localId?: string;
  provider?: CloudProvider;
  fileId?: string;
}

export interface WorkspaceReconcileResult {
  nextFiles: CloudFile[];
  relinkedTabMeta: Map<string, { path: string; title: string }>;
  resolvedPrimaryFile?: CloudFile;
}

export interface LocalMoveParams {
  itemType: 'file' | 'folder';
  provider: CloudProvider;
  oldPath: string;
  newPath: string;
  updatedId?: string;
  updatedParentId?: string;
  updatedRevision?: string;
}

export interface LocalMoveResult {
  nextFiles: CloudFile[];
  updatedTabPathsById: Map<string, { path: string; title?: string; isDirty?: boolean }>;
  fileToReloadAfterRepoint: CloudFile | null;
  adoptedContentById: Record<string, string>;
}

export interface SaveConfirmedResult {
  nextFiles: CloudFile[];
  hasNewerLocalEdits: boolean;
}

export interface SaveAsStateParams {
  sourceFile: CloudFile;
  provider: CloudProvider;
  driveRoot: boolean;
  relativePath: string;
  freshContent: string;
  isBinary: boolean;
  res: H2SaveFileRes;
  selectedDrive?: CloudProvider;
}

export interface SaveAsStateResult {
  nextFiles: CloudFile[];
  activatedFileId: string;
  promotedInPlace: boolean;
  resolvedProvider: CloudProvider;
  resolvedPath: string;
  resolvedName: string;
  resolvedParent: string;
}

export interface CreateLocalFileResult {
  nextFiles: CloudFile[];
  createdFile: CloudFile | null;
  existingDuplicate: CloudFile | null;
}

export interface CreateUploadedFileParams {
  filename: string;
  content: string;
  mimeType: string;
  sizeBytes: number;
  isBinary: boolean;
  binaryUrl?: string;
  targetProvider: CloudProvider;
  driveRoot: boolean;
}

/**
 * Pure domain controller encapsulating all Monarch IDE workspace file-list mutations and queries.
 */
export class WorkspaceFileController {
  private readonly fs: FileSystemService;

  constructor(fs: FileSystemService = fileSystemService) {
    this.fs = fs;
  }

  /**
   * Generates a non-colliding path suggestion (e.g. `notes-copy.md`, `notes-copy-2.md`)
   * when a move or rename target already exists on the same provider.
   */
  public buildUniqueSuggestion(
    files: readonly CloudFile[],
    targetPath: string,
    itemType: 'file' | 'folder',
    provider: CloudProvider
  ): string {
    const cleanTarget = this.fs.normalizeRelativePath(targetPath);
    const parentDir = this.fs.getParentPath(cleanTarget);
    const baseName = this.fs.getBaseName(cleanTarget);

    let stem = baseName;
    let ext = '';
    if (itemType === 'file') {
      const dotIdx = baseName.lastIndexOf('.');
      if (dotIdx > 0) {
        stem = baseName.slice(0, dotIdx);
        ext = baseName.slice(dotIdx);
      }
    }

    const existingPaths = new Set(
      files.filter(f => !provider || f.cloudProvider === provider).map(f => f.path)
    );

    let suffix = '-copy';
    let attempt = 1;
    while (attempt < 50) {
      const candidateName = `${stem}${suffix}${ext}`;
      const candidatePath = parentDir ? `${parentDir}/${candidateName}` : candidateName;
      if (!existingPaths.has(candidatePath)) {
        return candidatePath;
      }
      attempt += 1;
      suffix = `-copy-${attempt}`;
    }
    return parentDir ? `${parentDir}/${stem}-${Date.now()}${ext}` : `${stem}-${Date.now()}${ext}`;
  }

  /**
   * Ensures every ancestor directory node along `parentFolderPath` exists in the workspace list
   * so nested creations, saves, and uploads render cleanly inside the Explorer tree.
   */
  public ensureFolderNodes(
    list: readonly CloudFile[],
    parentFolderPath: string,
    targetProvider: CloudProvider,
    driveRootFlag: boolean,
    defaultChildrenLoaded = true
  ): CloudFile[] {
    const cleanParent = this.fs.normalizeRelativePath(parentFolderPath);
    if (!cleanParent) return [...list];

    const parts = cleanParent.split('/').filter(Boolean);
    const next = [...list];
    let accum = '';

    for (const part of parts) {
      accum = accum ? `${accum}/${part}` : part;
      const exists = next.some(
        item =>
          item.isDirectory &&
          item.path === accum &&
          (!item.cloudProvider || item.cloudProvider === targetProvider)
      );
      if (!exists) {
        const parentOfFolder = this.fs.getParentPath(accum);
        next.push({
          id: `dir-${targetProvider}-${accum}`,
          name: part,
          path: accum,
          parentRelativePath: parentOfFolder,
          content: '',
          contentLoaded: true,
          childrenLoaded: defaultChildrenLoaded,
          driveRoot: driveRootFlag,
          isDirectory: true,
          cloudProvider: targetProvider,
          lastModified: new Date().toLocaleTimeString(),
        });
      }
    }

    return next;
  }

  /**
   * Reconciles a freshly loaded cloud workspace tree with existing open, dirty, and untitled tabs
   * so switching Explorer drives or refreshing never closes open editor tabs or remounts Monaco models.
   */
  public reconcileWorkspaceTree(
    prevFiles: readonly CloudFile[],
    openTabs: readonly OpenTab[],
    incomingItems: readonly CloudFile[],
    primaryRelativePath?: string
  ): WorkspaceReconcileResult {
    const normalizedPrimary = primaryRelativePath
      ? this.fs.normalizeRelativePath(primaryRelativePath)
      : '';
    const primaryFile = normalizedPrimary
      ? incomingItems.find(item => !item.isDirectory && item.path === normalizedPrimary)
      : undefined;

    const hydratedList = primaryFile
      ? incomingItems.map(item =>
          item.id === primaryFile.id
            ? { ...item, isLoadingContent: true, loadError: undefined }
            : item
        )
      : [...incomingItems];

    const openFileIds = new Set(
      openTabs.filter(t => !t.kind || t.kind === 'file').map(t => t.fileId)
    );
    const preservedCandidates = prevFiles.filter(
      f => !f.isDirectory && (openFileIds.has(f.id) || f.isUntitled || f.isDirty)
    );

    const matchedPrevIds = new Set<string>();
    const relinkedTabMeta = new Map<string, { path: string; title: string }>();
    let resolvedPrimaryFile: CloudFile | undefined = primaryFile;

    const matchesIncomingFile = (prevFile: CloudFile, incoming: CloudFile): boolean => {
      if (prevFile.isUntitled) return false;
      const sameProvider =
        !prevFile.cloudProvider ||
        !incoming.cloudProvider ||
        prevFile.cloudProvider === incoming.cloudProvider;
      if (!sameProvider) return false;
      if (prevFile.cloudFileId && incoming.cloudFileId) {
        return prevFile.cloudFileId === incoming.cloudFileId;
      }
      return (
        prevFile.path === incoming.path &&
        (Boolean(prevFile.driveRoot) === Boolean(incoming.driveRoot) ||
          (!prevFile.driveRoot && Boolean(incoming.driveRoot)))
      );
    };

    const mergedIncoming = hydratedList.map(item => {
      if (item.isDirectory) return item;
      const prevMatch = preservedCandidates.find(
        prevFile => !matchedPrevIds.has(prevFile.id) && matchesIncomingFile(prevFile, item)
      );
      if (!prevMatch) return item;

      matchedPrevIds.add(prevMatch.id);
      relinkedTabMeta.set(prevMatch.id, { path: item.path, title: item.name });

      const keepExistingContent = Boolean(prevMatch.contentLoaded || prevMatch.isDirty);
      const mergedRecord: CloudFile = {
        ...item,
        // Preserve the existing client-side ID so open tabs and Monaco models stay mounted
        id: prevMatch.id,
        hiddenFromExplorer: false,
        content: keepExistingContent ? prevMatch.content : item.content,
        contentLoaded: keepExistingContent ? true : item.contentLoaded,
        isLoadingContent: keepExistingContent
          ? false
          : Boolean(prevMatch.isLoadingContent || item.isLoadingContent),
        isDirty: Boolean(prevMatch.isDirty),
        externalVersion: prevMatch.externalVersion,
        externalChange: prevMatch.externalChange,
        binaryUrl: keepExistingContent ? prevMatch.binaryUrl : item.binaryUrl,
        contentType: keepExistingContent
          ? (prevMatch.contentType ?? item.contentType)
          : item.contentType,
        encoding: keepExistingContent ? (prevMatch.encoding ?? item.encoding) : item.encoding,
        isBinary: keepExistingContent ? (prevMatch.isBinary ?? item.isBinary) : item.isBinary,
      };

      if (primaryFile && item.id === primaryFile.id) {
        resolvedPrimaryFile = mergedRecord;
      }
      return mergedRecord;
    });

    const detachedPreserved = preservedCandidates
      .filter(prevFile => !matchedPrevIds.has(prevFile.id))
      .map(prevFile =>
        prevFile.isUntitled ? prevFile : { ...prevFile, hiddenFromExplorer: true }
      );

    return {
      nextFiles: [...mergedIncoming, ...detachedPreserved],
      relinkedTabMeta,
      resolvedPrimaryFile,
    };
  }

  /**
   * Merges lazily loaded folder children into the workspace file list while preserving
   * any already-loaded file buffers.
   */
  public mergeFolderChildren(
    prevFiles: readonly CloudFile[],
    basePath: string,
    provider: CloudProvider,
    childrenItems: readonly CloudFile[]
  ): CloudFile[] {
    const cleanBase = this.fs.normalizeRelativePath(basePath);
    const existingMap = new Map<string, CloudFile>();
    const existingFileKeyByCloudId = new Map<string, string>();

    for (const item of prevFiles) {
      const key = `${item.isDirectory ? 'dir' : 'file'}:${item.cloudProvider}:${item.path}`;
      if (
        item.isDirectory &&
        item.path === cleanBase &&
        (!provider || item.cloudProvider === provider)
      ) {
        existingMap.set(key, {
          ...item,
          childrenLoaded: true,
          isLoadingChildren: false,
        });
      } else {
        existingMap.set(key, item);
        if (!item.isDirectory && !item.isUntitled && item.cloudFileId) {
          existingFileKeyByCloudId.set(`${item.cloudProvider}:${item.cloudFileId}`, key);
        }
      }
    }

    for (const child of childrenItems) {
      const key = `${child.isDirectory ? 'dir' : 'file'}:${child.cloudProvider}:${child.path}`;
      let prevKey = existingMap.has(key) ? key : undefined;
      if (!prevKey && !child.isDirectory && child.cloudFileId) {
        prevKey = existingFileKeyByCloudId.get(`${child.cloudProvider}:${child.cloudFileId}`);
      }
      const prevItem = prevKey ? existingMap.get(prevKey) : undefined;

      if (prevItem && !child.isDirectory) {
        // Relink an open/detached or loading file in-place so tabs stay mounted and become visible
        if (prevKey && prevKey !== key) {
          existingMap.delete(prevKey);
        }
        const keepExistingContent = Boolean(prevItem.contentLoaded || prevItem.isDirty);
        existingMap.set(key, {
          ...child,
          id: prevItem.id,
          hiddenFromExplorer: false,
          content: keepExistingContent ? prevItem.content : child.content,
          contentLoaded: keepExistingContent ? true : child.contentLoaded,
          isLoadingContent: keepExistingContent
            ? false
            : Boolean(prevItem.isLoadingContent || child.isLoadingContent),
          isDirty: Boolean(prevItem.isDirty),
          externalVersion: prevItem.externalVersion,
          externalChange: prevItem.externalChange,
          binaryUrl: keepExistingContent ? prevItem.binaryUrl : child.binaryUrl,
          contentType: keepExistingContent
            ? (prevItem.contentType ?? child.contentType)
            : child.contentType,
          encoding: keepExistingContent ? (prevItem.encoding ?? child.encoding) : child.encoding,
          isBinary: keepExistingContent ? (prevItem.isBinary ?? child.isBinary) : child.isBinary,
          size: child.size ?? prevItem.size,
          modifiedMs: child.modifiedMs ?? prevItem.modifiedMs,
        });
        if (child.cloudFileId) {
          existingFileKeyByCloudId.set(`${child.cloudProvider}:${child.cloudFileId}`, key);
        }
      } else if (prevItem && child.isDirectory) {
        existingMap.set(key, {
          ...child,
          childrenLoaded: prevItem.childrenLoaded === true ? true : child.childrenLoaded,
          isLoadingChildren: prevItem.isLoadingChildren,
        });
      } else {
        existingMap.set(key, child);
      }
    }

    return Array.from(existingMap.values());
  }

  /**
   * Clears the loading spinner on a folder when lazy expansion fails.
   */
  public clearFolderLoadingState(
    prevFiles: readonly CloudFile[],
    basePath: string,
    provider?: CloudProvider
  ): CloudFile[] {
    const cleanBase = this.fs.normalizeRelativePath(basePath);
    return prevFiles.map(item =>
      item.isDirectory &&
      item.path === cleanBase &&
      (!provider || !item.cloudProvider || item.cloudProvider === provider)
        ? { ...item, isLoadingChildren: false }
        : item
    );
  }

  /**
   * Matches a target file for read completion or read error using localId, provider, fileId,
   * and normalized relative path so identically named files on multiple drives never collide.
   */
  private matchesReadTarget(
    file: CloudFile,
    relativePath: string,
    meta?: FileReadMatchMeta
  ): boolean {
    if (file.isDirectory) return false;
    if (meta?.localId) {
      return file.id === meta.localId;
    }
    const cleanPath = this.fs.normalizeRelativePath(relativePath);
    const providerMatches =
      !meta?.provider || !file.cloudProvider || file.cloudProvider === meta.provider;
    if (!providerMatches) return false;
    if (meta?.fileId && file.cloudFileId) {
      return file.cloudFileId === meta.fileId;
    }
    return file.path === cleanPath;
  }

  /**
   * Applies a hydrated cloud file payload to matching workspace entries and returns the IDs
   * whose text buffers should be mirrored into `latestContentByIdRef`.
   */
  public applyFileContentLoaded(
    prevFiles: readonly CloudFile[],
    relativePath: string,
    updatedFields: Partial<CloudFile>,
    meta?: FileReadMatchMeta
  ): { nextFiles: CloudFile[]; updatedLocalIds: string[] } {
    const updatedLocalIds: string[] = [];
    const effectiveMeta: FileReadMatchMeta = {
      localId: meta?.localId,
      provider: meta?.provider ?? updatedFields.cloudProvider,
      fileId: meta?.fileId ?? updatedFields.cloudFileId,
    };

    const nextFiles = prevFiles.map(f => {
      if (this.matchesReadTarget(f, relativePath, effectiveMeta)) {
        updatedLocalIds.push(f.id);
        return {
          ...f,
          ...updatedFields,
          externalVersion: (f.externalVersion ?? 0) + 1,
        };
      }
      return f;
    });

    return { nextFiles, updatedLocalIds };
  }

  /**
   * Applies a file read failure banner to the exact matching file without cross-contaminating
   * identically named files on other drives.
   */
  public applyFileContentLoadError(
    prevFiles: readonly CloudFile[],
    relativePath: string,
    error: string,
    meta?: FileReadMatchMeta
  ): CloudFile[] {
    return prevFiles.map(f =>
      this.matchesReadTarget(f, relativePath, meta)
        ? { ...f, isLoadingContent: false, loadError: error }
        : f
    );
  }

  /**
   * Computes the post-save file list and `hasNewerLocalEdits` synchronously (purely),
   * avoiding React 19 batched state-updater side-effect bugs.
   */
  public applyFileSaveConfirmed(
    prevFiles: readonly CloudFile[],
    localId: string,
    res: H2SaveFileRes,
    savedContent: string,
    latestContentMap: Readonly<Record<string, string>>,
    selectedDrive?: CloudProvider
  ): SaveConfirmedResult {
    let hasNewerLocalEdits = false;

    const nextFiles = prevFiles.map(f => {
      if (f.id !== localId) return f;

      const latestContent = latestContentMap[f.id] ?? f.content;
      const stillModified = latestContent !== savedContent;
      hasNewerLocalEdits = stillModified;

      const resolvedProvider = res.provider || f.cloudProvider;
      const belongsToActiveExplorer =
        !selectedDrive || selectedDrive === 'all' || resolvedProvider === selectedDrive;

      return {
        ...f,
        isUntitled: false,
        hiddenFromExplorer: belongsToActiveExplorer ? false : f.hiddenFromExplorer,
        cloudProvider: resolvedProvider,
        cloudFileId: res.fileId ?? f.cloudFileId,
        parentId: res.parentFolderId ?? f.parentId,
        path: res.relativePath || f.path,
        name: res.filename || f.name,
        mimeType: res.filename ? this.fs.inferMimeType(res.filename) : f.mimeType,
        revision: res.revision ?? f.revision,
        externalChange: null,
        size: res.sizeBytes ?? f.size,
        modifiedMs: res.modifiedMs ?? f.modifiedMs,
        lastModified: res.modifiedMs
          ? new Date(res.modifiedMs).toLocaleTimeString()
          : new Date().toLocaleTimeString(),
        isDirty: stillModified,
      };
    });

    return { nextFiles, hasNewerLocalEdits };
  }

  /**
   * Computes deterministic Save As state updates synchronously so activating the target tab
   * never suffers from deferred React 19 updater closures.
   */
  public applySaveAsResult(
    prevFiles: readonly CloudFile[],
    params: SaveAsStateParams
  ): SaveAsStateResult {
    const {
      sourceFile,
      provider,
      driveRoot,
      relativePath,
      freshContent,
      isBinary,
      res,
      selectedDrive,
    } = params;

    const resolvedProvider = res.provider || provider;
    const resolvedPath = this.fs.normalizeRelativePath(res.relativePath || relativePath);
    const resolvedName = res.filename || this.fs.getBaseName(resolvedPath) || sourceFile.name;
    const resolvedParent = this.fs.getParentPath(resolvedPath);
    const resolvedMime = this.fs.inferMimeType(resolvedName);
    const timeLabel = res.modifiedMs
      ? new Date(res.modifiedMs).toLocaleTimeString()
      : new Date().toLocaleTimeString();

    const wasUntitled = Boolean(sourceFile.isUntitled);
    const isSameExistingFile =
      !wasUntitled &&
      resolvedProvider === sourceFile.cloudProvider &&
      resolvedPath === sourceFile.path;

    const belongsToActiveExplorer =
      !selectedDrive || selectedDrive === 'all' || resolvedProvider === selectedDrive;

    if (wasUntitled || isSameExistingFile) {
      const updated = prevFiles.map(f =>
        f.id === sourceFile.id
          ? {
              ...f,
              isUntitled: false,
              hiddenFromExplorer: !belongsToActiveExplorer,
              cloudProvider: resolvedProvider,
              driveRoot,
              cloudFileId: res.fileId ?? f.cloudFileId,
              parentId: res.parentFolderId ?? f.parentId,
              parentRelativePath: resolvedParent,
              name: resolvedName,
              path: resolvedPath,
              mimeType: resolvedMime,
              content: freshContent,
              revision: res.revision ?? f.revision,
              externalChange: null,
              size: res.sizeBytes ?? f.size,
              modifiedMs: res.modifiedMs ?? Date.now(),
              lastModified: timeLabel,
              isDirty: false,
            }
          : f
      );

      return {
        nextFiles: this.ensureFolderNodes(updated, resolvedParent, resolvedProvider, driveRoot),
        activatedFileId: sourceFile.id,
        promotedInPlace: true,
        resolvedProvider,
        resolvedPath,
        resolvedName,
        resolvedParent,
      };
    }

    // Saving an existing cloud file to a new destination creates or updates a second workspace record
    const existingMatch = prevFiles.find(
      f =>
        !f.isDirectory &&
        !f.isUntitled &&
        f.cloudProvider === resolvedProvider &&
        f.path === resolvedPath
    );

    const newFileId = res.fileId
      ? `${resolvedProvider}:${String(res.fileId)}`
      : `h2-${resolvedProvider}-${resolvedPath}-${Date.now()}`;
    const activatedFileId = existingMatch ? existingMatch.id : newFileId;

    const nextList: CloudFile[] = existingMatch
      ? prevFiles.map(f =>
          f.id === existingMatch.id
            ? {
                ...f,
                hiddenFromExplorer: !belongsToActiveExplorer,
                cloudFileId: res.fileId ?? f.cloudFileId,
                parentId: res.parentFolderId ?? f.parentId,
                parentRelativePath: resolvedParent,
                name: resolvedName,
                path: resolvedPath,
                mimeType: resolvedMime,
                content: freshContent,
                revision: res.revision ?? f.revision,
                externalChange: null,
                contentLoaded: true,
                externalVersion: (f.externalVersion ?? 0) + 1,
                size: res.sizeBytes ?? f.size,
                modifiedMs: res.modifiedMs ?? Date.now(),
                lastModified: timeLabel,
                isDirty: false,
              }
            : f
        )
      : [
          ...prevFiles,
          {
            id: newFileId,
            cloudFileId: res.fileId,
            parentId: res.parentFolderId,
            parentRelativePath: resolvedParent,
            name: resolvedName,
            path: resolvedPath,
            content: freshContent,
            revision: res.revision,
            externalChange: null,
            externalVersion: 1,
            contentLoaded: true,
            driveRoot,
            isDirectory: false,
            isUntitled: false,
            hiddenFromExplorer: !belongsToActiveExplorer,
            cloudProvider: resolvedProvider,
            mimeType: resolvedMime,
            contentType: isBinary ? 'binary' : 'text',
            encoding: isBinary ? 'base64' : 'utf-8',
            size: res.sizeBytes,
            modifiedMs: res.modifiedMs ?? Date.now(),
            lastModified: timeLabel,
            isDirty: false,
          },
        ];

    return {
      nextFiles: this.ensureFolderNodes(nextList, resolvedParent, resolvedProvider, driveRoot),
      activatedFileId,
      promotedInPlace: false,
      resolvedProvider,
      resolvedPath,
      resolvedName,
      resolvedParent,
    };
  }

  /**
   * Synchronizes the local workspace tree and tab metadata after a file or folder move/rename.
   * Never silently closes open tabs when a move overwrites an open target.
   */
  public applyLocalMove(
    prevFiles: readonly CloudFile[],
    openTabs: readonly OpenTab[],
    params: LocalMoveParams
  ): LocalMoveResult {
    const { itemType, provider, oldPath, newPath, updatedId, updatedParentId, updatedRevision } =
      params;

    const cleanOld = this.fs.normalizeRelativePath(oldPath);
    const cleanNew = this.fs.normalizeRelativePath(newPath);
    const updatedTabPathsById = new Map<
      string,
      { path: string; title?: string; isDirty?: boolean }
    >();
    const adoptedContentById: Record<string, string> = {};

    if (!cleanOld || !cleanNew) {
      return {
        nextFiles: [...prevFiles],
        updatedTabPathsById,
        fileToReloadAfterRepoint: null,
        adoptedContentById,
      };
    }

    const newName = this.fs.getBaseName(cleanNew);
    const newParentPath = this.fs.getParentPath(cleanNew);
    const openFileIds = new Set(
      openTabs.filter(t => !t.kind || t.kind === 'file').map(t => t.fileId)
    );

    const matchesProvider = (item: CloudFile) =>
      !provider || !item.cloudProvider || item.cloudProvider === provider;

    const sourceFile =
      itemType === 'file'
        ? prevFiles.find(
            item =>
              !item.isDirectory &&
              !item.hiddenFromExplorer &&
              matchesProvider(item) &&
              item.path === cleanOld
          )
        : undefined;

    const displacedFile =
      itemType === 'file'
        ? prevFiles.find(
            item =>
              !item.isDirectory &&
              !item.hiddenFromExplorer &&
              matchesProvider(item) &&
              item.path === cleanNew
          )
        : undefined;

    const shouldRepointDisplacedTab = Boolean(
      itemType === 'file' &&
        displacedFile &&
        openFileIds.has(displacedFile.id) &&
        (!sourceFile || !openFileIds.has(sourceFile.id))
    );

    let fileToReloadAfterRepoint: CloudFile | null = null;
    const nextFiles: CloudFile[] = [];

    for (const item of prevFiles) {
      if (!matchesProvider(item) || item.hiddenFromExplorer) {
        nextFiles.push(item);
        continue;
      }

      if (itemType === 'file') {
        if (shouldRepointDisplacedTab && displacedFile) {
          if (sourceFile && item.id === sourceFile.id) {
            continue;
          }
          if (item.id === displacedFile.id) {
            const adoptedContent = sourceFile?.contentLoaded ? sourceFile.content : item.content;
            const needsRemoteReload = !sourceFile?.contentLoaded;
            const repointed: CloudFile = {
              ...item,
              path: cleanNew,
              name: newName,
              parentRelativePath: newParentPath,
              cloudFileId: updatedId ?? sourceFile?.cloudFileId ?? item.cloudFileId,
              parentId: updatedParentId ?? sourceFile?.parentId ?? item.parentId,
              revision: updatedRevision ?? sourceFile?.revision,
              content: needsRemoteReload ? '' : adoptedContent,
              contentLoaded: !needsRemoteReload,
              isLoadingContent: needsRemoteReload,
              loadError: undefined,
              externalChange: null,
              externalVersion: (item.externalVersion ?? 0) + 1,
              hiddenFromExplorer: false,
              isDirty: false,
              lastModified: new Date().toLocaleTimeString(),
            };
            if (!needsRemoteReload) {
              adoptedContentById[repointed.id] = adoptedContent;
            } else {
              fileToReloadAfterRepoint = repointed;
            }
            updatedTabPathsById.set(repointed.id, {
              path: cleanNew,
              title: newName,
              isDirty: false,
            });
            nextFiles.push(repointed);
            continue;
          }
        }

        if (!item.isDirectory && item.path === cleanOld) {
          updatedTabPathsById.set(item.id, { path: cleanNew, title: newName });
          nextFiles.push({
            ...item,
            path: cleanNew,
            name: newName,
            parentRelativePath: newParentPath,
            cloudFileId: updatedId ?? item.cloudFileId,
            parentId: updatedParentId ?? item.parentId,
            revision: updatedRevision ?? item.revision,
            lastModified: new Date().toLocaleTimeString(),
          });
        } else if (!item.isDirectory && item.path === cleanNew) {
          if (openFileIds.has(item.id)) {
            nextFiles.push({
              ...item,
              hiddenFromExplorer: true,
              externalChange: {
                eventType: 'deleted',
                message:
                  'This file was overwritten by a moved file. You can Save As a copy or close this tab.',
              },
            });
          }
        } else {
          nextFiles.push(item);
        }
      } else {
        if (item.isDirectory && item.path === cleanOld) {
          nextFiles.push({
            ...item,
            id: `dir-${item.cloudProvider}-${cleanNew}`,
            path: cleanNew,
            name: newName,
            parentRelativePath: newParentPath,
            folderId: updatedId ?? item.folderId,
            parentId: updatedParentId ?? item.parentId,
            lastModified: new Date().toLocaleTimeString(),
          });
        } else if (item.path.startsWith(`${cleanOld}/`)) {
          const suffix = item.path.slice(cleanOld.length + 1);
          const updatedPath = `${cleanNew}/${suffix}`;
          const updatedParent = this.fs.getParentPath(updatedPath);
          if (!item.isDirectory) {
            updatedTabPathsById.set(item.id, { path: updatedPath });
          }
          nextFiles.push({
            ...item,
            path: updatedPath,
            parentRelativePath: updatedParent,
          });
        } else if (item.path === cleanNew || item.path.startsWith(`${cleanNew}/`)) {
          if (!item.isDirectory && openFileIds.has(item.id)) {
            nextFiles.push({
              ...item,
              hiddenFromExplorer: true,
              externalChange: {
                eventType: 'deleted',
                message:
                  'This file was overwritten by a moved folder. You can Save As a copy or close this tab.',
              },
            });
          }
        } else {
          nextFiles.push(item);
        }
      }
    }

    return {
      nextFiles,
      updatedTabPathsById,
      fileToReloadAfterRepoint,
      adoptedContentById,
    };
  }

  /**
   * Applies a cloud deletion response with provider isolation so deleting a path on one drive
   * never marks an identically named file on another drive as deleted.
   */
  public applyItemDeletion(
    prevFiles: readonly CloudFile[],
    openTabs: readonly OpenTab[],
    itemType: 'file' | 'folder',
    relativePath: string,
    res: H2DeleteFileRes | H2DeleteFolderRes
  ): CloudFile[] {
    const cleanPath = this.fs.normalizeRelativePath(relativePath);
    const openFileIds = new Set(
      openTabs.filter(t => !t.kind || t.kind === 'file').map(t => t.fileId)
    );
    const fileId = 'fileId' in res ? res.fileId : undefined;
    const folderId = 'folderId' in res ? res.folderId : undefined;
    const deleteActionLabel = res.trashed ? 'moved to trash' : 'deleted';

    const next: CloudFile[] = [];
    for (const item of prevFiles) {
      const providerMatches =
        !res.provider || !item.cloudProvider || item.cloudProvider === res.provider;

      const isMatch =
        providerMatches &&
        (itemType === 'folder'
          ? item.path === cleanPath ||
            item.path.startsWith(`${cleanPath}/`) ||
            (Boolean(folderId) && item.folderId === folderId)
          : item.path === cleanPath || (Boolean(fileId) && item.cloudFileId === fileId));

      if (isMatch) {
        if (!item.isDirectory && openFileIds.has(item.id)) {
          next.push({
            ...item,
            hiddenFromExplorer: true,
            externalChange: {
              eventType: 'deleted',
              message: `This file was ${deleteActionLabel} from the Explorer. You can re-save it to cloud or Save As a copy.`,
            },
          });
        }
      } else {
        next.push(item);
      }
    }

    return next;
  }

  /** Applies an offline file deletion while keeping open tabs intact with a recovery banner */
  public applyOfflineFileDeletion(
    prevFiles: readonly CloudFile[],
    openTabs: readonly OpenTab[],
    fileId: string
  ): CloudFile[] {
    const isOpenInTab = openTabs.some(t => t.fileId === fileId);
    if (isOpenInTab) {
      return prevFiles.map(f =>
        f.id === fileId
          ? {
              ...f,
              hiddenFromExplorer: true,
              externalChange: {
                eventType: 'deleted',
                message:
                  'This file was deleted from the Explorer. You can Save As a copy or close this tab.',
              },
            }
          : f
      );
    }
    return prevFiles.filter(f => f.id !== fileId);
  }

  /** Applies an offline folder deletion while preserving any open descendant file tabs */
  public applyOfflineFolderDeletion(
    prevFiles: readonly CloudFile[],
    openTabs: readonly OpenTab[],
    folderPath: string,
    provider?: CloudProvider
  ): CloudFile[] {
    const cleanPath = this.fs.normalizeRelativePath(folderPath);
    const openFileIds = new Set(
      openTabs.filter(t => !t.kind || t.kind === 'file').map(t => t.fileId)
    );
    return prevFiles.flatMap(f => {
      const providerMatches = !provider || !f.cloudProvider || f.cloudProvider === provider;
      const isMatch =
        providerMatches && (f.path === cleanPath || f.path.startsWith(`${cleanPath}/`));
      if (!isMatch) return [f];
      if (!f.isDirectory && openFileIds.has(f.id)) {
        return [
          {
            ...f,
            hiddenFromExplorer: true,
            externalChange: {
              eventType: 'deleted',
              message:
                'This file was deleted from the Explorer. You can Save As a copy or close this tab.',
            },
          },
        ];
      }
      return [];
    });
  }

  /** Applies a confirmed H2_CREATE_FOLDER_RES response including intermediate parent nodes */
  public applyFolderCreation(
    prevFiles: readonly CloudFile[],
    res: H2CreateFolderRes,
    fallback: { provider: CloudProvider; driveRoot: boolean; relativePath: string }
  ): CloudFile[] {
    const resolvedPath = this.fs.normalizeRelativePath(res.relativePath || fallback.relativePath);
    if (!resolvedPath) return [...prevFiles];
    const resolvedProvider = res.provider || fallback.provider;
    const parts = resolvedPath.split('/').filter(Boolean);
    const leafName = res.folderName || parts[parts.length - 1] || resolvedPath;

    const next = [...prevFiles];
    let accum = '';
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      accum = accum ? `${accum}/${part}` : part;
      const isLeaf = i === parts.length - 1;
      const parentPath = this.fs.getParentPath(accum);
      const existingIdx = next.findIndex(
        item => item.isDirectory && item.path === accum && item.cloudProvider === resolvedProvider
      );

      if (existingIdx >= 0) {
        if (isLeaf) {
          next[existingIdx] = {
            ...next[existingIdx],
            folderId: res.folderId ?? next[existingIdx].folderId,
            name: leafName,
            parentRelativePath: res.parentRelativePath ?? parentPath,
            childrenLoaded: true,
            driveRoot: fallback.driveRoot,
            lastModified: new Date().toLocaleTimeString(),
          };
        }
      } else {
        next.push({
          id: `dir-${resolvedProvider}-${accum}`,
          folderId: isLeaf ? res.folderId : undefined,
          name: isLeaf ? leafName : part,
          path: accum,
          parentRelativePath: isLeaf ? (res.parentRelativePath ?? parentPath) : parentPath,
          content: '',
          contentLoaded: true,
          childrenLoaded: true,
          driveRoot: fallback.driveRoot,
          isDirectory: true,
          cloudProvider: resolvedProvider,
          lastModified: new Date().toLocaleTimeString(),
        });
      }
    }

    return next;
  }

  /** Creates a local/offline folder (plus any missing intermediate parent folders) */
  public applyOfflineFolderCreation(
    prevFiles: readonly CloudFile[],
    rawPath: string,
    targetProvider: CloudProvider,
    driveRoot: boolean
  ): CloudFile[] {
    const cleanPath = this.fs.normalizeRelativePath(rawPath);
    if (!cleanPath) return [...prevFiles];
    return this.ensureFolderNodes(prevFiles, cleanPath, targetProvider, driveRoot);
  }

  /** Merges the bundled sample workspace while keeping existing open/dirty/untitled tabs intact */
  public applySampleWorkspaceMerge(
    prevFiles: readonly CloudFile[],
    openTabs: readonly OpenTab[]
  ): CloudFile[] {
    const sampleIds = new Set(INITIAL_CLOUD_FILES.map(f => f.id));
    const openFileIds = new Set(
      openTabs.filter(t => !t.kind || t.kind === 'file').map(t => t.fileId)
    );
    const preservedOpenFiles = prevFiles
      .filter(
        f =>
          !f.isDirectory &&
          !sampleIds.has(f.id) &&
          (openFileIds.has(f.id) || f.isUntitled || f.isDirty)
      )
      .map(f => (f.isUntitled ? f : { ...f, hiddenFromExplorer: true }));

    return [...INITIAL_CLOUD_FILES, ...preservedOpenFiles];
  }

  /** Builds a standalone untitled scratchpad file record */
  public createUntitledFile(kind: 'txt' | 'md', sequenceNumber: number): CloudFile {
    const ext = kind === 'md' ? 'md' : 'txt';
    const title = `Untitled-${sequenceNumber}.${ext}`;
    return {
      id: `untitled-${Date.now()}-${sequenceNumber}`,
      name: title,
      path: title,
      parentRelativePath: '',
      content: '',
      externalVersion: 1,
      contentLoaded: true,
      driveRoot: false,
      isDirectory: false,
      isUntitled: true,
      cloudProvider: 'Local Scratchpad',
      mimeType: kind === 'md' ? 'text/markdown' : 'text/plain',
      contentType: 'text',
      encoding: 'utf-8',
      lastModified: new Date().toLocaleTimeString(),
      isDirty: false,
    };
  }

  /**
   * Normalizes a user-entered relative file path, checks for duplicates on the target provider,
   * synthesizes any missing parent folder nodes, and builds the new CloudFile entry.
   */
  public createLocalFile(
    prevFiles: readonly CloudFile[],
    rawPath: string,
    content: string,
    targetProvider: CloudProvider,
    driveRoot: boolean,
    isConnected: boolean
  ): CreateLocalFileResult {
    const cleanPath = this.fs.normalizeRelativePath(rawPath);
    if (!cleanPath) {
      return { nextFiles: [...prevFiles], createdFile: null, existingDuplicate: null };
    }

    const existingDuplicate =
      prevFiles.find(
        f =>
          !f.isDirectory &&
          !f.hiddenFromExplorer &&
          f.path === cleanPath &&
          (!targetProvider || !f.cloudProvider || f.cloudProvider === targetProvider)
      ) || null;

    if (existingDuplicate) {
      return { nextFiles: [...prevFiles], createdFile: null, existingDuplicate };
    }

    const name = this.fs.getBaseName(cleanPath);
    const parentRelativePath = this.fs.getParentPath(cleanPath);

    const createdFile: CloudFile = {
      id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      path: cleanPath,
      parentRelativePath,
      content,
      contentLoaded: true,
      driveRoot,
      mimeType: this.fs.inferMimeType(name),
      contentType: 'text',
      encoding: 'utf-8',
      cloudProvider: targetProvider,
      lastModified: new Date().toLocaleTimeString(),
      isDirty: !isConnected,
    };

    const withFolders = this.ensureFolderNodes(
      prevFiles,
      parentRelativePath,
      targetProvider,
      driveRoot
    );

    return {
      nextFiles: [...withFolders, createdFile],
      createdFile,
      existingDuplicate: null,
    };
  }

  /**
   * Builds a workspace CloudFile from a local disk upload under `uploads/<filename>`,
   * guaranteeing the `uploads` directory node exists in the Explorer tree.
   */
  public createUploadedFile(
    prevFiles: readonly CloudFile[],
    params: CreateUploadedFileParams
  ): { nextFiles: CloudFile[]; createdFile: CloudFile } {
    const cleanName = this.fs.getBaseName(params.filename) || 'uploaded-file';
    const targetPath = this.fs.normalizeRelativePath(`uploads/${cleanName}`);

    const createdFile: CloudFile = {
      id: `upload-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      path: targetPath,
      parentRelativePath: 'uploads',
      content: params.content,
      contentLoaded: true,
      driveRoot: params.driveRoot,
      isBinary: params.isBinary,
      contentType: params.isBinary ? 'binary' : 'text',
      encoding: params.isBinary ? 'base64' : 'utf-8',
      binaryUrl: params.binaryUrl,
      mimeType: params.mimeType || this.fs.inferMimeType(cleanName),
      size: params.sizeBytes,
      cloudProvider: params.targetProvider,
      lastModified: new Date().toLocaleTimeString(),
      isDirty: true,
    };

    const withUploadsDir = this.ensureFolderNodes(
      prevFiles,
      'uploads',
      params.targetProvider,
      params.driveRoot
    );

    return {
      nextFiles: [...withUploadsDir, createdFile],
      createdFile,
    };
  }

  /**
   * Resolves or creates a CloudFile entry for a selection returned by OpenCloudFileModal.
   */
  public resolveCloudFileSelection(
    prevFiles: readonly CloudFile[],
    selection: OpenCloudFileSelection,
    selectedDrive?: CloudProvider
  ): { nextFiles: CloudFile[]; targetFile: CloudFile; isNew: boolean } {
    const cleanPath = this.fs.normalizeRelativePath(selection.relativePath);
    const existing = prevFiles.find(
      f =>
        !f.isDirectory &&
        !f.isUntitled &&
        f.cloudProvider === selection.provider &&
        ((selection.fileId && f.cloudFileId === selection.fileId) || f.path === cleanPath)
    );

    if (existing) {
      return { nextFiles: [...prevFiles], targetFile: existing, isNew: false };
    }

    const belongsToCurrentExplorer =
      !selectedDrive || selectedDrive === 'all' || selection.provider === selectedDrive;
    const parentPath = this.fs.getParentPath(cleanPath);
    const isBin =
      selection.contentType === 'binary' ||
      selection.encoding === 'base64' ||
      this.fs.isKnownBinaryExtension(selection.name);

    const newFile: CloudFile = {
      id: selection.fileId
        ? `${selection.provider}:${String(selection.fileId)}`
        : `h2-${selection.provider}-${cleanPath}`,
      cloudFileId: selection.fileId,
      parentId: selection.parentFolderId,
      parentRelativePath: parentPath,
      name: selection.name,
      path: cleanPath,
      content: '',
      contentLoaded: false,
      isLoadingContent: true,
      driveRoot: selection.driveRoot,
      isDirectory: false,
      hiddenFromExplorer: !belongsToCurrentExplorer,
      cloudProvider: selection.provider,
      mimeType: selection.mimeType || this.fs.inferMimeType(selection.name),
      contentType: selection.contentType,
      encoding: selection.encoding,
      revision: selection.revision,
      size: selection.sizeBytes,
      modifiedMs: selection.modifiedMs,
      lastModified: selection.modifiedMs
        ? new Date(selection.modifiedMs).toLocaleTimeString()
        : undefined,
      isBinary: isBin,
      isDirty: false,
    };

    return {
      nextFiles: [...prevFiles, newFile],
      targetFile: newFile,
      isNew: true,
    };
  }

  /**
   * Resolves or synthesizes a CloudFile entry for an unsolicited H2_OPEN_TARGET_EVENT (itemType: "file").
   * Deduplicates by provider + non-empty fileId first (catching files already open under a narrower
   * launchedScope), then falls back to provider + normalized drive-root-relative path.
   */
  public resolveOpenTargetFile(
    prevFiles: readonly CloudFile[],
    event: H2OpenTargetEvent,
    selectedDrive?: CloudProvider
  ): { nextFiles: CloudFile[]; targetFile: CloudFile; isNew: boolean } | null {
    const cleanPath = this.fs.normalizeRelativePath(event.relativePath || '');
    const cleanFileId =
      typeof event.fileId === 'string' && event.fileId.trim() ? event.fileId.trim() : undefined;

    if (!cleanPath && !cleanFileId) {
      return null;
    }

    const existingById = cleanFileId
      ? prevFiles.find(
          f =>
            !f.isDirectory &&
            !f.isUntitled &&
            f.cloudProvider === event.provider &&
            f.cloudFileId === cleanFileId
        )
      : undefined;

    const existing =
      existingById ||
      prevFiles.find(
        f =>
          !f.isDirectory &&
          !f.isUntitled &&
          f.cloudProvider === event.provider &&
          f.path === cleanPath
      );

    const resolvedParentPath =
      event.parentRelativePath !== undefined
        ? this.fs.normalizeRelativePath(event.parentRelativePath)
        : this.fs.getParentPath(cleanPath);

    if (existing) {
      const shouldUpgradeToDrivePath =
        Boolean(cleanPath) &&
        event.driveRoot !== false &&
        (!existing.driveRoot || existing.path !== cleanPath);
      const needsMetadataEnrich =
        shouldUpgradeToDrivePath ||
        (Boolean(cleanFileId) && !existing.cloudFileId) ||
        (Boolean(event.parentFolderId) && !existing.parentId) ||
        (Boolean(resolvedParentPath) && existing.parentRelativePath !== resolvedParentPath);

      if (!needsMetadataEnrich) {
        return { nextFiles: [...prevFiles], targetFile: existing, isNew: false };
      }

      const enriched: CloudFile = {
        ...existing,
        path: shouldUpgradeToDrivePath ? cleanPath : existing.path,
        driveRoot: shouldUpgradeToDrivePath ? true : existing.driveRoot,
        parentRelativePath: resolvedParentPath || existing.parentRelativePath,
        cloudFileId: existing.cloudFileId || cleanFileId,
        parentId: existing.parentId || event.parentFolderId || undefined,
      };
      return {
        nextFiles: prevFiles.map(f => (f.id === existing.id ? enriched : f)),
        targetFile: enriched,
        isNew: false,
      };
    }

    const belongsToCurrentExplorer =
      !selectedDrive || selectedDrive === 'all' || event.provider === selectedDrive;
    const resolvedName = event.name?.trim() || this.fs.getBaseName(cleanPath) || cleanPath;
    const resolvedMime = event.mimeType || this.fs.inferMimeType(resolvedName);
    const isBin = this.fs.shouldRequestBase64({
      name: resolvedName,
      mimeType: resolvedMime,
    });

    const newFile: CloudFile = {
      id: cleanFileId
        ? `${event.provider}:${cleanFileId}`
        : `h2-${event.provider}-${cleanPath}`,
      cloudFileId: cleanFileId,
      parentId: event.parentFolderId || undefined,
      parentRelativePath: resolvedParentPath,
      name: resolvedName,
      path: cleanPath,
      content: '',
      contentLoaded: false,
      isLoadingContent: true,
      driveRoot: event.driveRoot !== false,
      isDirectory: false,
      hiddenFromExplorer: !belongsToCurrentExplorer,
      cloudProvider: event.provider,
      mimeType: resolvedMime,
      size: event.sizeBytes,
      modifiedMs: event.modifiedMs,
      lastModified: event.modifiedMs
        ? new Date(event.modifiedMs).toLocaleTimeString()
        : undefined,
      isBinary: isBin,
      isDirty: false,
    };

    return {
      nextFiles: [...prevFiles, newFile],
      targetFile: newFile,
      isNew: true,
    };
  }

  /**
   * Ensures ancestor directory nodes exist for an unsolicited H2_OPEN_TARGET_EVENT (itemType: "folder")
   * and marks the target folder node as loading children with its latest folderId.
   */
  public prepareOpenTargetFolder(
    prevFiles: readonly CloudFile[],
    event: H2OpenTargetEvent
  ): CloudFile[] {
    const cleanPath = this.fs.normalizeRelativePath(event.relativePath || '');
    if (!cleanPath) {
      return [...prevFiles];
    }

    const useDriveRoot = event.driveRoot !== false;
    const cleanFolderId =
      typeof event.folderId === 'string' && event.folderId.trim()
        ? event.folderId.trim()
        : undefined;
    const withAncestors = this.ensureFolderNodes(
      prevFiles,
      cleanPath,
      event.provider,
      useDriveRoot
    );

    return withAncestors.map(item => {
      if (
        item.isDirectory &&
        item.path === cleanPath &&
        (!item.cloudProvider || item.cloudProvider === event.provider)
      ) {
        return {
          ...item,
          folderId: cleanFolderId ?? item.folderId,
          parentId: event.parentFolderId || item.parentId,
          name: event.name?.trim() || item.name,
          driveRoot: useDriveRoot,
          isLoadingChildren: true,
        };
      }
      return item;
    });
  }

  /**
   * Returns true when the active tab hosts a loaded text/code buffer inside Monaco Editor.
   */
  public hasActiveTextEditor(activeFile: CloudFile | null, activeTab?: OpenTab): boolean {
    if (!activeFile) return false;
    if (activeTab?.kind && activeTab.kind !== 'file') return false;
    if (activeFile.isLoadingContent || activeFile.contentLoaded === false) return false;
    if (this.fs.isMarkdownFile(activeFile.name) && activeTab?.previewMode === 'preview') {
      return false;
    }
    if (
      activeFile.isBinary ||
      activeFile.contentType === 'binary' ||
      activeFile.encoding === 'base64' ||
      this.fs.isImageFile(activeFile.name) ||
      this.fs.isVideoFile(activeFile.name) ||
      this.fs.isAudioFile(activeFile.name, activeFile.mimeType) ||
      this.fs.isPdfFile(activeFile.name, activeFile.mimeType) ||
      this.fs.isKnownBinaryExtension(activeFile.name)
    ) {
      return false;
    }
    return true;
  }

  /**
   * Triggers a clean browser file download using a temporarily attached anchor element
   * and deferred object URL revocation so browsers never cancel downloads prematurely.
   */
  public downloadFileToDisk(
    sourceFile: CloudFile,
    freshContent: string,
    downloadFilename: string
  ): void {
    const mime = this.fs.inferMimeType(downloadFilename);
    const isBinaryPayload =
      Boolean(sourceFile.isBinary) ||
      sourceFile.encoding === 'base64' ||
      this.fs.isKnownBinaryExtension(downloadFilename);

    const blob = isBinaryPayload
      ? this.fs.base64ToBlob(sourceFile.binaryUrl || freshContent, mime) ||
        new Blob([freshContent], { type: mime })
      : new Blob([freshContent], { type: mime });

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = downloadFilename;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
}

/** Shared singleton workspace file controller used across Monarch IDE */
export const workspaceFileController = new WorkspaceFileController();
