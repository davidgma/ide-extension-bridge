/**
 * Encapsulated Clockie H2 Protocol-to-IDE Domain Mapper.
 * Centralizes all conversions between H2_CLOUD_BRIDGE v1.7 payloads (workspace trees,
 * folder listings, single-file launches, and file reads) and FreshFood Rocks IDE CloudFile records,
 * plus deduplication and payload byte-size estimation.
 *
 * Official Documentation:
 * - TypeScript Classes: https://www.typescriptlang.org/docs/handbook/2/classes.html
 * - MDN Blob API (UTF-8 byte length): https://developer.mozilla.org/en-US/docs/Web/API/Blob/size
 */

import { CloudFile, CloudProvider, H2DriveStatus, H2LaunchedScope } from '../types/ide';
import {
  H2DriveTreeBucket,
  H2FileMetadata,
  H2FolderMetadata,
  H2ReadFileRes,
  H2WorkspaceTree,
} from '../services/H2BridgeClient';
import { FileSystemService, fileSystemService } from '../services/FileSystemService';

export interface ExtractedDriveEntries {
  provider: CloudProvider;
  basePath: string;
  rootName: string;
  folders: H2FolderMetadata[];
  files: H2FileMetadata[];
  drives?: Record<string, H2DriveTreeBucket>;
}

/**
 * Stateless domain mapper translating H2 bridge metadata and file responses into
 * normalized Monarch IDE records.
 */
export class H2TreeMapper {
  private readonly fs: FileSystemService;

  constructor(fs: FileSystemService = fileSystemService) {
    this.fs = fs;
  }

  /**
   * Estimates raw payload byte size for UTF-8 text or Base64 binary strings so
   * Monarch IDE can guard against the v1.6 maxPayloadBytes limit before posting.
   */
  public estimatePayloadBytes(content: string, encoding: 'utf-8' | 'base64'): number {
    if (!content) return 0;
    if (encoding === 'base64') {
      const clean = content.replace(/\s+/g, '').replace(/=+$/, '');
      return Math.floor((clean.length * 3) / 4);
    }
    return new Blob([content]).size;
  }

  /**
   * Converts an H2_WORKSPACE_TREE or H2_LIST_FOLDER_RES payload into deduplicated
   * Monarch IDE CloudFile records (folders first, then files).
   */
  public mapTreePayloadToCloudFiles(
    treeMsg: H2WorkspaceTree,
    driveRootFlag = false
  ): CloudFile[] {
    const defaultProvider = treeMsg.provider || 'cloud';
    const effectiveDriveRoot = treeMsg.driveRoot ?? driveRootFlag;
    const folderItems: CloudFile[] = [];
    const fileItems: CloudFile[] = [];
    const seenKeys = new Set<string>();

    const pushFolder = (folder: H2FolderMetadata, fallbackProvider: CloudProvider) => {
      const provider = folder.provider || fallbackProvider;
      const key = `dir:${provider}:${folder.relativePath}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);

      folderItems.push({
        id: `dir-${provider}-${folder.relativePath}`,
        folderId: folder.folderId,
        parentId: folder.parentFolderId,
        parentRelativePath: folder.parentRelativePath,
        name: folder.name,
        path: folder.relativePath,
        content: '',
        contentLoaded: true,
        childrenLoaded: folder.childrenLoaded ?? true,
        isLoadingChildren: false,
        driveRoot: effectiveDriveRoot,
        isDirectory: true,
        cloudProvider: provider,
        modifiedMs: folder.modifiedMs,
        lastModified: folder.modifiedMs ? new Date(folder.modifiedMs).toLocaleTimeString() : undefined,
      });
    };

    const pushFile = (file: H2FileMetadata, fallbackProvider: CloudProvider) => {
      const provider = file.provider || fallbackProvider;
      const key = `file:${provider}:${file.relativePath}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);

      const resolvedMime = file.mimeType || this.fs.inferMimeType(file.name);
      const isKnownBinary = this.fs.isKnownBinaryExtension(file.name);
      const isKnownText = !isKnownBinary && this.fs.isKnownTextFile(file.name, resolvedMime);
      const isBin =
        isKnownBinary ||
        (!isKnownText && (file.contentType === 'binary' || file.encoding === 'base64'));

      fileItems.push({
        id: file.fileId ? `${provider}:${String(file.fileId)}` : `h2-${provider}-${file.relativePath}`,
        cloudFileId: file.fileId,
        parentId: file.parentFolderId,
        parentRelativePath: file.parentRelativePath,
        name: file.name,
        path: file.relativePath,
        content: '',
        contentLoaded: false, // Metadata only; fetched lazily via H2_READ_FILE_REQ
        isLoadingContent: false,
        driveRoot: effectiveDriveRoot,
        isDirectory: false,
        cloudProvider: provider,
        mimeType: resolvedMime,
        contentType: isKnownText ? 'text' : file.contentType,
        encoding: isKnownText ? 'utf-8' : file.encoding,
        revision: file.revision,
        size: file.sizeBytes,
        modifiedMs: file.modifiedMs,
        lastModified: file.modifiedMs ? new Date(file.modifiedMs).toLocaleTimeString() : undefined,
        isBinary: isBin,
        isDirty: false,
      });
    };

    (treeMsg.folders || []).forEach(f => pushFolder(f, defaultProvider));
    (treeMsg.files || []).forEach(f => pushFile(f, defaultProvider));

    if (treeMsg.drives && typeof treeMsg.drives === 'object') {
      for (const [driveKey, drivePayload] of Object.entries(treeMsg.drives)) {
        if (drivePayload && typeof drivePayload === 'object') {
          if (Array.isArray(drivePayload.folders)) {
            drivePayload.folders.forEach(f => pushFolder(f, driveKey));
          }
          if (Array.isArray(drivePayload.files)) {
            drivePayload.files.forEach(f => pushFile(f, driveKey));
          }
        }
      }
    }

    return [...folderItems, ...fileItems];
  }

  /**
   * Synthesizes a CloudFile record when Clockie H2 launches on a single file that sits deeper
   * than the initial tree maxDepth or was not explicitly listed in the tree response.
   * Uses authoritative v1.7 launchedScope metadata (fileId, parentFolderId, parentRelativePath,
   * mimeType, sizeBytes, modifiedMs) when available so IDs match subsequent H2_LIST_FOLDER_RES merges.
   */
  public synthesizeLaunchedSingleFile(
    provider: CloudProvider,
    primaryRelativePath: string,
    driveRootFlag: boolean,
    scope?: Partial<H2LaunchedScope> | null
  ): CloudFile {
    const cleanRel = this.fs.normalizeRelativePath(primaryRelativePath);
    const filename = scope?.name?.trim() || this.fs.getBaseName(cleanRel) || cleanRel;
    const parentRelativePath =
      scope?.parentRelativePath !== undefined
        ? this.fs.normalizeRelativePath(scope.parentRelativePath)
        : this.fs.getParentPath(cleanRel);
    const cleanFileId =
      typeof scope?.fileId === 'string' && scope.fileId.trim() ? scope.fileId.trim() : undefined;
    const cleanParentId =
      typeof scope?.parentFolderId === 'string' && scope.parentFolderId.trim()
        ? scope.parentFolderId.trim()
        : undefined;
    const resolvedMime = scope?.mimeType || this.fs.inferMimeType(filename);
    const isBin = this.fs.shouldRequestBase64({ name: filename, mimeType: resolvedMime });

    return {
      id: cleanFileId ? `${provider}:${cleanFileId}` : `h2-${provider}-${cleanRel}`,
      cloudFileId: cleanFileId,
      parentId: cleanParentId,
      name: filename,
      path: cleanRel,
      parentRelativePath,
      content: '',
      contentLoaded: false,
      isLoadingContent: false,
      driveRoot: driveRootFlag,
      isDirectory: false,
      cloudProvider: provider,
      mimeType: resolvedMime,
      size: scope?.sizeBytes,
      modifiedMs: scope?.modifiedMs,
      lastModified: scope?.modifiedMs ? new Date(scope.modifiedMs).toLocaleTimeString() : undefined,
      isBinary: isBin,
      isDirty: false,
    };
  }

  /**
   * Extracts drive connection/visibility statuses from a tree or folder response's `drives` map.
   */
  public extractDriveStatuses(
    drives?: Record<string, H2DriveTreeBucket>
  ): Record<string, H2DriveStatus> | undefined {
    if (!drives || typeof drives !== 'object') return undefined;
    const candidate: Record<string, H2DriveStatus> = {};
    for (const [k, v] of Object.entries(drives)) {
      if (v && typeof v === 'object' && typeof v.connected === 'boolean') {
        candidate[k] = { connected: v.connected, visible: Boolean(v.visible) };
      }
    }
    return Object.keys(candidate).length > 0 ? candidate : undefined;
  }

  /**
   * Extracts and deduplicates folders and files for isolated modal folder pickers
   * (`listDriveEntries`), preventing duplicate entries when the extension populates both
   * top-level `folders`/`files` and `drives[provider].folders`/`files`.
   */
  public extractDriveEntries(
    res: H2WorkspaceTree,
    provider: CloudProvider,
    fallbackBasePath: string
  ): ExtractedDriveEntries {
    const folders: H2FolderMetadata[] = [];
    const files: H2FileMetadata[] = [];
    const seenFolderPaths = new Set<string>();
    const seenFilePaths = new Set<string>();

    const addFolder = (folder: H2FolderMetadata) => {
      const key = this.fs.normalizeRelativePath(folder.relativePath || folder.name || '');
      if (!key || seenFolderPaths.has(key)) return;
      seenFolderPaths.add(key);
      folders.push(folder);
    };

    const addFile = (file: H2FileMetadata) => {
      const key = this.fs.normalizeRelativePath(file.relativePath || file.name || '');
      if (!key || seenFilePaths.has(key)) return;
      seenFilePaths.add(key);
      files.push(file);
    };

    (res.folders || []).forEach(addFolder);
    (res.files || []).forEach(addFile);

    if (res.drives && typeof res.drives === 'object') {
      const driveBucket = res.drives[provider];
      if (driveBucket && typeof driveBucket === 'object') {
        if (Array.isArray(driveBucket.folders)) driveBucket.folders.forEach(addFolder);
        if (Array.isArray(driveBucket.files)) driveBucket.files.forEach(addFile);
      }
    }

    return {
      provider: res.provider || provider,
      basePath: res.basePath ?? fallbackBasePath,
      rootName: res.rootName,
      folders,
      files,
      drives: res.drives,
    };
  }

  /**
   * Maps an H2_READ_FILE_RES payload onto the Partial<CloudFile> patch expected by the IDE,
   * shared cleanly across single-file reads and concurrent batch reads.
   */
  public mapReadFileResponseToPatch(
    res: H2ReadFileRes,
    originalFile: CloudFile
  ): Partial<CloudFile> {
    const resolvedMime = res.mimeType || originalFile.mimeType || this.fs.inferMimeType(originalFile.name);
    const isBinary =
      res.contentType === 'binary' ||
      res.encoding === 'base64' ||
      this.fs.isKnownBinaryExtension(originalFile.name);

    let binaryUrl: string | undefined;
    if (res.content && (res.encoding === 'base64' || res.contentType === 'binary')) {
      binaryUrl = res.content.startsWith('data:')
        ? res.content
        : `data:${resolvedMime || 'application/octet-stream'};base64,${res.content}`;
    }

    return {
      cloudFileId: res.fileId || originalFile.cloudFileId,
      parentId: res.parentFolderId || originalFile.parentId,
      cloudProvider: res.provider || originalFile.cloudProvider,
      name: res.filename || originalFile.name,
      mimeType: resolvedMime,
      contentType: res.contentType,
      encoding: res.encoding,
      content: res.content ?? '',
      revision: res.revision ?? originalFile.revision,
      externalChange: null,
      size: res.sizeBytes,
      modifiedMs: res.modifiedMs,
      lastModified: res.modifiedMs
        ? new Date(res.modifiedMs).toLocaleTimeString()
        : new Date().toLocaleTimeString(),
      isBinary,
      binaryUrl,
      contentLoaded: true,
      isLoadingContent: false,
      loadError: undefined,
      isDirty: false,
    };
  }
}

/** Shared singleton instance used by H2SessionController */
export const h2TreeMapper = new H2TreeMapper();
