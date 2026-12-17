/**
 * Encapsulated Cloud Drive Browser Domain Controller for Monarch IDE.
 *
 * Centralizes shared drive-browsing logic used across `SaveAsModal`, `OpenCloudFileModal`,
 * and `CloudFolderPickerModal`:
 * - Drive option normalization and initial provider resolution
 * - Safe path sanitization via `fileSystemService.normalizeRelativePath`
 * - Breadcrumb segment construction preserving previously discovered `folderId`s
 * - Offline / sample-workspace directory and file listing
 * - Pure non-mutating alphabetical sorting of folders and files
 * - Monotonic request sequence tokens preventing stale async listings from overwriting newer state
 *
 * Official Documentation:
 * - TypeScript Classes: https://www.typescriptlang.org/docs/handbook/2/classes.html
 * - MDN Array.prototype.toSorted / Shallow Copy: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/sort
 */

import { CloudFile, CloudProvider } from '../types/ide';
import { H2FileMetadata, H2FolderMetadata } from '../services/H2BridgeClient';
import { fileSystemService } from '../services/FileSystemService';

export interface DriveEntriesResult {
  provider: CloudProvider;
  basePath: string;
  rootName?: string;
  folders: H2FolderMetadata[];
  files: H2FileMetadata[];
}

export interface BreadcrumbSegment {
  label: string;
  path: string;
  folderId?: string;
}

export type ListDriveEntriesFn = (params: {
  provider: CloudProvider;
  basePath?: string;
  baseFolderId?: string;
  maxDepth?: number;
}) => Promise<DriveEntriesResult>;

/**
 * Stateful request-sequence helper & pure cloud-browser domain logic class.
 */
export class CloudDriveBrowserController {
  private requestSeq = 0;

  /** Issues a new monotonic request token to invalidate any earlier in-flight folder listings */
  public nextRequestToken(): number {
    this.requestSeq += 1;
    return this.requestSeq;
  }

  /** Returns true only if `token` still matches the latest issued request */
  public isCurrentRequest(token: number): boolean {
    return token === this.requestSeq;
  }

  /** Invalidates all currently in-flight folder listings (e.g. when closing a modal) */
  public invalidatePendingRequests(): void {
    this.requestSeq += 1;
  }

  /**
   * Normalizes available drive options, stripping `"all"` and empty values while ensuring
   * at least one fallback drive is available.
   */
  public resolveDriveOptions(
    availableDrives: CloudProvider[],
    defaultDrive?: CloudProvider
  ): CloudProvider[] {
    const merged = Array.from(
      new Set([
        ...availableDrives.filter(d => Boolean(d) && d !== 'all'),
        ...(defaultDrive && defaultDrive !== 'all' ? [defaultDrive] : []),
      ])
    );
    return merged.length > 0 ? merged : ['pcloud'];
  }

  /**
   * Normalizes any relative cloud folder or file path (collapsing duplicate slashes
   * and stripping `.` / `..` traversal segments).
   */
  public normalizePath(rawPath: string): string {
    return fileSystemService.normalizeRelativePath(rawPath);
  }

  /** Returns the parent directory path for a normalized relative path, or `""` for root */
  public getParentPath(currentPath: string): string {
    return fileSystemService.getParentPath(currentPath);
  }

  /**
   * Derives breadcrumb segments for a relative path, preserving known `folderId`s
   * from previous breadcrumbs or an explicitly entered leaf `folderId`.
   */
  public deriveBreadcrumbs(
    pathStr: string,
    previous: BreadcrumbSegment[],
    leafFolderId?: string
  ): BreadcrumbSegment[] {
    const clean = this.normalizePath(pathStr);
    if (!clean) return [];
    const parts = clean.split('/');
    return parts.map((segment, idx) => {
      const segPath = parts.slice(0, idx + 1).join('/');
      if (idx === parts.length - 1 && leafFolderId) {
        return { label: segment, path: segPath, folderId: leafFolderId };
      }
      const existing = previous.find(p => p.path === segPath);
      return existing?.folderId
        ? { label: segment, path: segPath, folderId: existing.folderId }
        : { label: segment, path: segPath };
    });
  }

  /**
   * Produces a sorted, non-mutating list of direct subfolders excluding `cleanPath` itself.
   */
  public sortDirectFolders(
    folders: ReadonlyArray<H2FolderMetadata>,
    cleanPath: string
  ): H2FolderMetadata[] {
    return folders
      .filter(f => this.normalizePath(f.relativePath) !== cleanPath)
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  }

  /**
   * Produces a sorted, non-mutating copy of file metadata records.
   */
  public sortFiles(files: ReadonlyArray<H2FileMetadata>): H2FileMetadata[] {
    return files
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  }

  /**
   * Lists direct folders and files from loaded local/sample workspace state when the
   * Clockie H2 extension bridge is offline.
   */
  public listOfflineEntries(
    workspaceFiles: ReadonlyArray<CloudFile>,
    targetProvider: CloudProvider,
    cleanPath: string
  ): { folders: H2FolderMetadata[]; files: H2FileMetadata[] } {
    const localDirs: H2FolderMetadata[] = workspaceFiles
      .filter(
        f =>
          f.isDirectory &&
          (!f.cloudProvider || f.cloudProvider === targetProvider) &&
          this.normalizePath(f.parentRelativePath || '') === cleanPath
      )
      .map(f => ({
        itemType: 'folder' as const,
        provider: f.cloudProvider,
        folderId: f.folderId,
        name: f.name,
        relativePath: this.normalizePath(f.path),
        parentRelativePath: this.normalizePath(f.parentRelativePath || ''),
      }));

    const localFiles: H2FileMetadata[] = workspaceFiles
      .filter(
        f =>
          !f.isDirectory &&
          !f.isUntitled &&
          !f.hiddenFromExplorer &&
          (!f.cloudProvider || f.cloudProvider === targetProvider) &&
          this.normalizePath(f.parentRelativePath || '') === cleanPath
      )
      .map(f => ({
        itemType: 'file' as const,
        provider: f.cloudProvider,
        fileId: f.cloudFileId,
        parentFolderId: f.parentId,
        name: f.name,
        relativePath: this.normalizePath(f.path),
        parentRelativePath: this.normalizePath(f.parentRelativePath || ''),
        mimeType: f.mimeType,
        contentType: f.contentType,
        encoding: f.encoding,
        revision: f.revision,
        sizeBytes: f.size,
        modifiedMs: f.modifiedMs,
      }));

    return {
      folders: this.sortDirectFolders(localDirs, cleanPath),
      files: this.sortFiles(localFiles),
    };
  }
}
