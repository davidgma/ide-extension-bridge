/**
 * Encapsulated Tab History & Save-Before-Close Queue Manager for Monarch IDE.
 *
 * Responsibilities:
 * - Maintains a bounded LIFO undo-close stack (up to 20 single-tab or multi-tab close batches)
 * - Computes deterministic next open-tab lists, active-tab fallbacks, and wrap-around tab cycling
 * - Tracks in-flight "save then close" file IDs alongside a FIFO Save-As prompt queue so closing
 *   multiple dirty untitled tabs prompts each untitled file sequentially without stranding any
 *
 * Official Documentation:
 * - TypeScript Classes: https://www.typescriptlang.org/docs/handbook/2/classes.html
 * - MDN Array: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array
 */

import { CloudFile, ExtensionStatus, OpenTab } from '../types/ide';

export interface ClosedTabSnapshot {
  tab: OpenTab;
  fileSnapshot?: CloudFile;
  originalIndex: number;
}

export interface CloseTabsTransition {
  nextTabs: OpenTab[];
  nextActiveTabId: string | null;
  nextFiles: CloudFile[];
  clearedContentIds: string[];
  stackSize: number;
}

export interface RestoreTabsTransition {
  restored: boolean;
  nextTabs: OpenTab[];
  nextFiles: CloudFile[];
  nextActiveTabId: string | null;
  filesToReload: CloudFile[];
  restoredContentById: Record<string, string>;
  restoredCount: number;
  singleTitle?: string;
  stackSize: number;
}

/**
 * Standalone stateful OO manager owning closed-tab undo snapshots and the multi-untitled
 * Save-As close queue for a workspace session.
 */
export class TabHistoryManager {
  private readonly maxUndoBatches: number;
  private closedBatches: ClosedTabSnapshot[][] = [];
  private pendingSaveThenCloseIds: Set<string> = new Set();
  private pendingSaveAsQueue: string[] = [];

  constructor(maxUndoBatches = 20) {
    this.maxUndoBatches = Math.max(1, maxUndoBatches);
  }

  /** Returns the current number of undoable close batches */
  public getUndoStackSize(): number {
    return this.closedBatches.length;
  }

  /** Marks a file ID to be auto-closed once its cloud save succeeds */
  public markPendingSaveThenClose(fileId: string): void {
    this.pendingSaveThenCloseIds.add(fileId);
  }

  /** Checks whether a file ID is awaiting auto-close upon save confirmation */
  public hasPendingSaveThenClose(fileId: string): boolean {
    return this.pendingSaveThenCloseIds.has(fileId);
  }

  /** Removes a file ID from the pending save-then-close set */
  public clearPendingSaveThenClose(fileId: string): void {
    this.pendingSaveThenCloseIds.delete(fileId);
  }

  /**
   * Queues one or more dirty untitled file IDs for sequential SaveAsModal prompting
   * and returns the first file ID to prompt immediately.
   */
  public enqueueSaveAsPrompt(fileIds: readonly string[], closeAfterSave: boolean): string | null {
    for (const id of fileIds) {
      if (closeAfterSave) {
        this.pendingSaveThenCloseIds.add(id);
      }
      if (!this.pendingSaveAsQueue.includes(id)) {
        this.pendingSaveAsQueue.push(id);
      }
    }
    return this.pendingSaveAsQueue[0] ?? null;
  }

  /**
   * Removes a finished or cancelled file ID from the Save-As queue (clearing its close flag
   * when cancelled) and returns the next queued untitled file ID, or null if the queue is empty.
   */
  public advanceSaveAsQueue(finishedFileId: string, wasCancelled: boolean): string | null {
    this.pendingSaveAsQueue = this.pendingSaveAsQueue.filter(id => id !== finishedFileId);
    if (wasCancelled) {
      this.pendingSaveThenCloseIds.delete(finishedFileId);
    }
    return this.pendingSaveAsQueue[0] ?? null;
  }

  /**
   * Records a close-batch snapshot and computes the updated tabs, active tab fallback,
   * and cleaned workspace file list.
   */
  public computeCloseTabs(params: {
    currentTabs: readonly OpenTab[];
    currentFiles: readonly CloudFile[];
    activeTabId: string | null;
    tabIdsToClose: readonly string[];
    latestContentMap: Readonly<Record<string, string>>;
    discardDirty: boolean;
    extensionStatus: ExtensionStatus;
  }): CloseTabsTransition {
    const {
      currentTabs,
      currentFiles,
      activeTabId,
      tabIdsToClose,
      latestContentMap,
      discardDirty,
      extensionStatus,
    } = params;

    const closeSet = new Set(tabIdsToClose);
    const batch: ClosedTabSnapshot[] = [];

    currentTabs.forEach((tab, idx) => {
      if (!closeSet.has(tab.fileId)) return;
      const matchedFile =
        !tab.kind || tab.kind === 'file'
          ? currentFiles.find(f => f.id === tab.fileId && !f.isDirectory)
          : undefined;
      const latestText = matchedFile
        ? latestContentMap[matchedFile.id] ?? matchedFile.content
        : undefined;

      batch.push({
        tab: { ...tab },
        fileSnapshot: matchedFile
          ? {
              ...matchedFile,
              content: latestText ?? matchedFile.content,
              isDirty: discardDirty ? false : matchedFile.isDirty,
            }
          : undefined,
        originalIndex: idx,
      });
    });

    if (batch.length > 0) {
      this.closedBatches = [...this.closedBatches.slice(-(this.maxUndoBatches - 1)), batch];
    }

    const nextTabs = currentTabs.filter(t => !closeSet.has(t.fileId));
    let nextActiveTabId = activeTabId;
    if (activeTabId && closeSet.has(activeTabId)) {
      if (nextTabs.length === 0) {
        nextActiveTabId = null;
      } else {
        const closedIdx = currentTabs.findIndex(t => t.fileId === activeTabId);
        const fallbackTab = nextTabs[Math.min(nextTabs.length - 1, Math.max(0, closedIdx - 1))];
        nextActiveTabId = fallbackTab?.fileId ?? null;
      }
    }

    const clearedContentIds: string[] = [];
    const nextFiles = currentFiles.flatMap(f => {
      if (!closeSet.has(f.id)) return [f];
      if (f.isUntitled || f.hiddenFromExplorer) {
        clearedContentIds.push(f.id);
        return [];
      }
      if (discardDirty && f.isDirty) {
        clearedContentIds.push(f.id);
        if (extensionStatus === 'connected') {
          return [
            {
              ...f,
              content: '',
              contentLoaded: false,
              isDirty: false,
              externalVersion: (f.externalVersion ?? 0) + 1,
            },
          ];
        }
        return [{ ...f, isDirty: false }];
      }
      return [f];
    });

    // Ensure closed tabs are also removed from any pending save-then-close tracking
    tabIdsToClose.forEach(id => {
      this.pendingSaveThenCloseIds.delete(id);
      this.pendingSaveAsQueue = this.pendingSaveAsQueue.filter(queued => queued !== id);
    });

    return {
      nextTabs,
      nextActiveTabId,
      nextFiles,
      clearedContentIds,
      stackSize: this.closedBatches.length,
    };
  }

  /**
   * Pops the most recent closed-tab batch and restores its tabs (at their original indices)
   * and any detached/untitled file records.
   */
  public popRestoreBatch(
    currentTabs: readonly OpenTab[],
    currentFiles: readonly CloudFile[]
  ): RestoreTabsTransition {
    const batch = this.closedBatches.pop();
    if (!batch || batch.length === 0) {
      return {
        restored: false,
        nextTabs: [...currentTabs],
        nextFiles: [...currentFiles],
        nextActiveTabId: null,
        filesToReload: [],
        restoredContentById: {},
        restoredCount: 0,
        stackSize: this.closedBatches.length,
      };
    }

    const filesToReload: CloudFile[] = [];
    const restoredContentById: Record<string, string> = {};
    const nextFiles = [...currentFiles];

    for (const snap of batch) {
      if (!snap.fileSnapshot) continue;
      const existingIdx = nextFiles.findIndex(f => f.id === snap.fileSnapshot!.id);
      if (existingIdx >= 0) {
        const existing = nextFiles[existingIdx];
        if (existing.contentLoaded === false && !existing.isLoadingContent) {
          const updated: CloudFile = {
            ...existing,
            isLoadingContent: true,
            loadError: undefined,
          };
          nextFiles[existingIdx] = updated;
          filesToReload.push(updated);
        }
      } else {
        const restored: CloudFile = {
          ...snap.fileSnapshot,
          externalVersion: (snap.fileSnapshot.externalVersion ?? 0) + 1,
        };
        if (restored.contentLoaded) {
          restoredContentById[restored.id] = restored.content;
        } else if (!restored.isUntitled) {
          restored.isLoadingContent = true;
          filesToReload.push(restored);
        }
        nextFiles.push(restored);
      }
    }

    const nextTabs = [...currentTabs];
    const existingIds = new Set(nextTabs.map(t => t.fileId));
    const sorted = [...batch].sort((a, b) => a.originalIndex - b.originalIndex);
    for (const snap of sorted) {
      if (existingIds.has(snap.tab.fileId)) continue;
      const insertAt = Math.min(Math.max(0, snap.originalIndex), nextTabs.length);
      nextTabs.splice(insertAt, 0, snap.tab);
      existingIds.add(snap.tab.fileId);
    }

    const lastRestored = batch[batch.length - 1];
    return {
      restored: true,
      nextTabs,
      nextFiles,
      nextActiveTabId: lastRestored?.tab.fileId ?? null,
      filesToReload,
      restoredContentById,
      restoredCount: batch.length,
      singleTitle: batch.length === 1 ? batch[0].tab.title : undefined,
      stackSize: this.closedBatches.length,
    };
  }

  /**
   * Computes the target tab ID when cycling forward (+1) or backward (-1) with wrap-around.
   */
  public computeNextTabByOffset(
    openTabs: readonly OpenTab[],
    activeTabId: string | null,
    offset: 1 | -1
  ): string | null {
    if (openTabs.length <= 1) return null;
    const currentIdx = openTabs.findIndex(tab => tab.fileId === activeTabId);
    const nextIdx =
      currentIdx === -1 ? 0 : (currentIdx + offset + openTabs.length) % openTabs.length;
    return openTabs[nextIdx]?.fileId ?? null;
  }
}
