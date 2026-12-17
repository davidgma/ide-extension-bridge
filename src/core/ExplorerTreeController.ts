/**
 * Encapsulated Workspace Explorer Tree Domain Controller for Monarch IDE.
 *
 * Isolates all non-React file-explorer business logic previously embedded in `Sidebar.tsx`:
 * - Active-drive filtering & visible file counting (excluding untitled & detached tabs)
 * - Safe relative path sanitization (rejecting "." / ".." traversal and repeated slashes)
 * - Ancestor path resolution for programmatic folder reveal & scrolling
 * - Same-drive drag-and-drop drop-target validation (`same-parent`, `self-or-child`, `cross-drive`)
 * - Active-drive-scoped bulk collapse, lazy expand, and budgeted progressive full-expand batching
 *
 * Official Documentation:
 * - TypeScript Classes: https://www.typescriptlang.org/docs/handbook/2/classes.html
 * - HTML Drag and Drop API: https://developer.mozilla.org/en-US/docs/Web/API/HTML_Drag_and_Drop_API
 */

import { CloudFile, CloudProvider, FileTreeNode, H2DriveStatus } from '../types/ide';
import { fileSystemService } from '../services/FileSystemService';

export interface ExplorerDraggingItem {
  itemType: 'file' | 'folder';
  id?: string;
  path: string;
  name: string;
  parentPath: string;
  provider: CloudProvider;
}

export type DropInvalidReason = 'same-parent' | 'self-or-child' | 'cross-drive';

export interface DropTargetEvaluation {
  valid: boolean;
  reason?: DropInvalidReason;
}

export interface FullExpandBatchResult {
  batch: CloudFile[];
  overrides: Record<string, boolean>;
  shouldStop: boolean;
}

/**
 * Encapsulated domain controller powering the Workspace File Explorer.
 */
export class ExplorerTreeController {
  private readonly maxFullExpandRequests: number;
  private readonly fullExpandBatchSize: number;

  constructor(maxFullExpandRequests = 40, fullExpandBatchSize = 6) {
    this.maxFullExpandRequests = maxFullExpandRequests;
    this.fullExpandBatchSize = fullExpandBatchSize;
  }

  /**
   * Filters workspace items to those visible in the Explorer for the currently selected drive.
   * Excludes untitled scratchpads and detached open tabs (`hiddenFromExplorer`).
   */
  public getDriveVisibleItems(files: CloudFile[], selectedDrive?: CloudProvider): CloudFile[] {
    return files.filter(
      f =>
        !f.isUntitled &&
        !f.hiddenFromExplorer &&
        (!selectedDrive || selectedDrive === 'all' || !f.cloudProvider || f.cloudProvider === selectedDrive)
    );
  }

  /**
   * Counts visible non-directory files for the active Explorer drive.
   */
  public countVisibleFiles(driveVisibleItems: CloudFile[]): number {
    let count = 0;
    for (const item of driveVisibleItems) {
      if (!item.isDirectory) count++;
    }
    return count;
  }

  /**
   * Applies the Explorer search filter and constructs the hierarchical `FileTreeNode[]`.
   */
  public buildFilteredTree(driveVisibleItems: CloudFile[], searchTerm: string): FileTreeNode[] {
    const query = searchTerm.trim().toLowerCase();
    const matched = query
      ? driveVisibleItems.filter(
          f => f.path.toLowerCase().includes(query) || f.name.toLowerCase().includes(query)
        )
      : driveVisibleItems;
    return fileSystemService.buildFileTree(matched);
  }

  /**
   * Returns connected drives sorted in deterministic insertion order.
   */
  public getConnectedDrives(drives?: Record<string, H2DriveStatus>): Array<[string, H2DriveStatus]> {
    if (!drives) return [];
    return Object.entries(drives).filter(([, status]) => Boolean(status?.connected));
  }

  /**
   * Sanitizes a user-entered relative file or folder path (collapsing duplicate slashes,
   * trimming outer slashes, and discarding `.` / `..` segments).
   */
  public sanitizeUserPath(rawPath: string): string {
    return fileSystemService.normalizeRelativePath(rawPath);
  }

  /**
   * Returns the normalized parent directory path for an item, or `""` when at the root.
   */
  public getParentPath(itemPath: string): string {
    return fileSystemService.getParentPath(itemPath);
  }

  /**
   * Returns all progressive ancestor paths for a target path (e.g. `"a/b/c"` -> `["a", "a/b", "a/b/c"]`).
   */
  public getAncestorPaths(targetPath: string): string[] {
    const clean = this.sanitizeUserPath(targetPath);
    if (!clean) return [];
    const segments = clean.split('/');
    const result: string[] = [];
    let accum = '';
    for (const seg of segments) {
      accum = accum ? `${accum}/${seg}` : seg;
      result.push(accum);
    }
    return result;
  }

  /**
   * Resolves the cloud provider owning a tree node, descending into children if the node
   * is a synthesized intermediate folder without its own `CloudFile` record.
   */
  public resolveNodeProvider(
    node: FileTreeNode,
    selectedDrive: CloudProvider | undefined,
    fallbackProvider: CloudProvider
  ): CloudProvider {
    if (node.file?.cloudProvider) return node.file.cloudProvider;
    if (node.children) {
      for (const child of node.children) {
        const resolved = this.resolveNodeProvider(child, selectedDrive, fallbackProvider);
        if (resolved) return resolved;
      }
    }
    return selectedDrive && selectedDrive !== 'all' ? selectedDrive : fallbackProvider;
  }

  /**
   * Resolves whether a folder node should currently appear expanded.
   */
  public isFolderExpanded(
    node: FileTreeNode,
    overrides: Record<string, boolean>,
    defaultFoldersExpanded: boolean
  ): boolean {
    if (Object.prototype.hasOwnProperty.call(overrides, node.path)) {
      return overrides[node.path];
    }
    if (node.file?.childrenLoaded === false) {
      return false;
    }
    return defaultFoldersExpanded;
  }

  /**
   * Builds an override map collapsing every folder in the active drive's visible items.
   */
  public buildCollapseAllOverrides(driveVisibleItems: CloudFile[]): Record<string, boolean> {
    const next: Record<string, boolean> = {};
    for (const item of driveVisibleItems) {
      if (item.isDirectory) {
        next[item.path] = false;
      }
    }
    return next;
  }

  /**
   * Builds an override map expanding only already-loaded folders in the active drive.
   */
  public buildExpandAllLazyOverrides(driveVisibleItems: CloudFile[]): Record<string, boolean> {
    const next: Record<string, boolean> = {};
    for (const item of driveVisibleItems) {
      if (item.isDirectory && item.childrenLoaded !== false) {
        next[item.path] = true;
      }
    }
    return next;
  }

  /**
   * Builds an override map marking all currently known folders in the active drive expanded.
   */
  public buildExpandAllFullOverrides(driveVisibleItems: CloudFile[]): Record<string, boolean> {
    const next: Record<string, boolean> = {};
    for (const item of driveVisibleItems) {
      if (item.isDirectory) {
        next[item.path] = true;
      }
    }
    return next;
  }

  /**
   * Computes the next progressive full-expand batch strictly from the active drive's
   * visible unloaded folders so switching drives never triggers background fetches on other drives.
   */
  public computeNextFullExpandBatch(
    driveVisibleItems: CloudFile[],
    requestsUsedSoFar: number
  ): FullExpandBatchResult {
    const unloadedFolders = driveVisibleItems.filter(
      f => f.isDirectory && f.childrenLoaded === false && !f.isLoadingChildren
    );
    const anyLoading = driveVisibleItems.some(f => f.isDirectory && Boolean(f.isLoadingChildren));

    if (unloadedFolders.length > 0 && requestsUsedSoFar < this.maxFullExpandRequests) {
      const remainingBudget = this.maxFullExpandRequests - requestsUsedSoFar;
      const batch = unloadedFolders.slice(0, Math.min(this.fullExpandBatchSize, remainingBudget));
      const overrides: Record<string, boolean> = {};
      for (const folder of batch) {
        overrides[folder.path] = true;
      }
      return { batch, overrides, shouldStop: false };
    }

    return {
      batch: [],
      overrides: {},
      shouldStop: !anyLoading,
    };
  }

  /**
   * Validates whether `dragItem` can be dropped into `targetFolderPath` on `targetProvider`.
   */
  public evaluateDropTarget(
    dragItem: ExplorerDraggingItem,
    targetFolderPath: string,
    targetProvider: CloudProvider
  ): DropTargetEvaluation {
    if (targetProvider && dragItem.provider && targetProvider !== dragItem.provider) {
      return { valid: false, reason: 'cross-drive' };
    }
    if (dragItem.parentPath === targetFolderPath) {
      return { valid: false, reason: 'same-parent' };
    }
    if (
      dragItem.itemType === 'folder' &&
      targetFolderPath &&
      (targetFolderPath === dragItem.path || targetFolderPath.startsWith(`${dragItem.path}/`))
    ) {
      return { valid: false, reason: 'self-or-child' };
    }
    return { valid: true };
  }
}

/** Shared singleton controller instance for Workspace Explorer operations */
export const explorerTreeController = new ExplorerTreeController();
