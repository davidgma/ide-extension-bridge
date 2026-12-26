/**
 * Encapsulated Clockie H2 Session Controller (Protocol v1.7+ / H2_CLOUD_BRIDGE).
 *
 * Coordinates the full lifecycle of the browser-to-extension bridge independently of React:
 * 1. Zero-URL Session Binding via per-tab window.sessionStorage ("h2_bridge_session_id").
 * 2. Multi-version negotiation (v1.7+ baseline) and single-pass drive-root cold launch using
 *    authoritative launchedScope driveRelativePath / parentRelativePath metadata.
 * 3. Monotonic connection generation guard preventing concurrent/rapid startBridge() calls
 *    from letting a destroyed older client overwrite active session state.
 * 4. Unified in-flight save token tracking across saveCloudFile, saveAllCloudFiles, and
 *    saveAsCloudFile so `isSaving` never flickers off mid-batch or under concurrent saves.
 * 5. Silent SESSION_EXPIRED auto-recovery in direct mode with immediate cleanup of stale
 *    activeObservations so the UI never reports expired observers as live.
 * 6. Resilient concurrent batch reads via Promise.allSettled using one shared response mapper.
 * 7. Chrome Omnibox prerendering deferral, clean pagehide teardown (preserving sessionStorage
 *    for F5 reload), and automatic Back-Forward Cache (pageshow) reconnection.
 *
 * Official Documentation:
 * - Window.postMessage: https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage
 * - Window.sessionStorage: https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage
 * - Page Transition Events (pagehide / pageshow bfcache): https://developer.mozilla.org/en-US/docs/Web/API/Window/pageshow_event
 * - Document.prerendering / prerenderingchange: https://developer.mozilla.org/en-US/docs/Web/API/Document/prerendering
 */

import {
  BridgeMessage,
  CloudFile,
  CloudProvider,
  DirectStartupDriveMode,
  ExtensionHandshakeInfo,
  ExtensionStatus,
  H2ActiveObservation,
  H2LaunchedScope,
} from '../types/ide';
import {
  H2_DEFAULT_MAX_PAYLOAD_BYTES,
  H2_PROTOCOL,
  H2_PROTOCOL_VERSION,
  H2_SESSION_STORAGE_KEY,
  H2BridgeClient,
  H2BridgeError,
  H2CreateFolderRes,
  H2DeleteFileRes,
  H2DeleteFolderRes,
  H2FileChangedEvent,
  H2FolderChangedEvent,
  H2MoveFileRes,
  H2MoveFolderRes,
  H2ObserveFileRes,
  H2ObserveFolderRes,
  H2OpenTargetEvent,
  H2SaveFileRes,
  H2StatFileRes,
  H2UnobserveRes,
  H2WorkspaceTree,
} from '../services/H2BridgeClient';
import { H2InteractionLogger } from '../services/H2InteractionLogger';
import { FileSystemService, fileSystemService } from '../services/FileSystemService';
import { ExtractedDriveEntries, H2TreeMapper, h2TreeMapper } from './H2TreeMapper';

export interface H2MoveErrorInfo {
  itemType: 'file' | 'folder';
  provider: CloudProvider;
  driveRoot: boolean;
  itemId?: string;
  oldRelativePath: string;
  targetRelativePath: string;
  overwrite: boolean;
  error: string;
  reasonCode: string | null;
}

/** Reported when H2_SAVE_FILE_REQ fails with reasonCode === "CONFLICT" (v1.6 optimistic concurrency) */
export interface H2SaveConflictInfo {
  localId: string;
  relativePath: string;
  provider: CloudProvider;
  currentRevision?: string;
  exists?: boolean;
  modifiedMs?: number;
  sizeBytes?: number;
  fileId?: string;
  error: string;
}

/** Metadata passed when a drive-root workspace load should reveal a launched file's parent folder */
export interface H2RevealFileContext {
  provider: CloudProvider;
  filePath: string;
  parentPath: string;
  fileId?: string;
  parentFolderId?: string;
}

/** Metadata passed when a drive-root workspace load should reveal a cold-launched folder */
export interface H2RevealFolderContext {
  provider: CloudProvider;
  folderPath: string;
  folderId?: string;
}

/** Callback and startup-option surface consumed by H2SessionController */
export interface H2SessionCallbacks {
  onWorkspaceTreeLoaded?: (
    files: CloudFile[],
    provider: CloudProvider,
    rootName: string,
    primaryRelativePath: string,
    launchedItemType: 'folder' | 'file' | 'workspace',
    meta?: {
      isLaunchedScope: boolean;
      revealFileContext?: H2RevealFileContext;
      revealFolderContext?: H2RevealFolderContext;
    }
  ) => void;
  onMonarchShortcutLaunched?: (info: { provider: CloudProvider }) => void;
  onDirectSessionStarted?: (info: {
    provider: CloudProvider;
    driveMode: DirectStartupDriveMode;
    loadingTree: boolean;
  }) => void;
  onFolderChildrenLoaded?: (
    basePath: string,
    provider: CloudProvider,
    childrenItems: CloudFile[]
  ) => void;
  onFolderChildrenLoadError?: (
    basePath: string,
    error: string,
    provider?: CloudProvider
  ) => void;
  onFileContentLoaded?: (
    relativePath: string,
    updatedFields: Partial<CloudFile>,
    meta?: { localId?: string; provider?: CloudProvider; fileId?: string }
  ) => void;
  onFileContentLoadError?: (
    relativePath: string,
    error: string,
    meta?: { localId?: string; provider?: CloudProvider; fileId?: string }
  ) => void;
  onFileSaveConfirmed?: (localId: string, res: H2SaveFileRes, savedContent: string) => void;
  onFileSaveError?: (localId: string, error: string) => void;
  onFileSaveConflict?: (info: H2SaveConflictInfo) => void;
  onFileChangedEvent?: (event: H2FileChangedEvent, meta: { isSelfOrigin: boolean }) => void;
  onFolderChangedEvent?: (event: H2FolderChangedEvent, meta: { isSelfOrigin: boolean }) => void;
  onOpenTargetEvent?: (event: H2OpenTargetEvent) => void;
  onItemDeleted?: (
    itemType: 'file' | 'folder',
    relativePath: string,
    res: H2DeleteFileRes | H2DeleteFolderRes
  ) => void;
  onItemDeleteError?: (relativePath: string, error: string) => void;
  onFolderCreated?: (
    res: H2CreateFolderRes,
    fallback: { provider: CloudProvider; driveRoot: boolean; relativePath: string }
  ) => void;
  onFolderCreateError?: (relativePath: string, error: string) => void;
  onItemMoved?: (
    itemType: 'file' | 'folder',
    provider: CloudProvider,
    oldRelativePath: string,
    newRelativePath: string,
    res: H2MoveFileRes | H2MoveFolderRes
  ) => void;
  onItemMoveError?: (info: H2MoveErrorInfo) => void;
  directStartupDriveMode?: DirectStartupDriveMode;
  directStartupDrive?: string;
  onDrivesDiscovered?: (driveKeys: string[]) => void;
  onStartupSkippedNotice?: (message: string) => void;
}

/** Immutable reactive snapshot pushed to React subscribers whenever bridge state changes */
export interface H2SessionSnapshot {
  sessionId: string | null;
  extensionStatus: ExtensionStatus;
  handshakeInfo: ExtensionHandshakeInfo | null;
  connectionError: string | null;
  connectionReasonCode: string | null;
  messagesLog: BridgeMessage[];
  activeObservations: H2ActiveObservation[];
  isSaving: boolean;
}

/**
 * Returns true when Chrome is speculatively prerendering this page in the background
 * (e.g. while typing ide.freshfood.rocks into a Ctrl+T omnibox before pressing Enter).
 */
function isDocumentPrerendering(): boolean {
  return (
    typeof document !== 'undefined' &&
    Boolean((document as Document & { prerendering?: boolean }).prerendering)
  );
}

/** Extracts a readable message string from an unknown thrown value */
function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err) return err;
  return fallback;
}

/**
 * Stateful domain controller encapsulating the Clockie H2 v1.6 session, capabilities,
 * save coordination, observation registry, and browser lifecycle listeners.
 */
export class H2SessionController {
  private readonly logger: H2InteractionLogger;
  private readonly mapper: H2TreeMapper;
  private readonly fs: FileSystemService;
  private readonly getCallbacks: () => H2SessionCallbacks;

  private client: H2BridgeClient | null = null;
  /** Monotonic generation counter to invalidate superseded startBridge() promises */
  private connectionGeneration = 0;
  private hasBooted = false;
  private manuallyDisconnected = false;
  private refusedReason: string | null = null;
  /** Unified set of active save tokens across saveCloudFile, saveAllCloudFiles, and saveAsCloudFile */
  private readonly activeSaveTokens = new Set<string>();
  private saveTokenSeq = 0;

  private snapshot: H2SessionSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribeLogger: () => void;

  constructor(
    getCallbacks: () => H2SessionCallbacks,
    deps: {
      logger?: H2InteractionLogger;
      mapper?: H2TreeMapper;
      fs?: FileSystemService;
    } = {}
  ) {
    this.getCallbacks = getCallbacks;
    this.logger = deps.logger ?? new H2InteractionLogger(200);
    this.mapper = deps.mapper ?? h2TreeMapper;
    this.fs = deps.fs ?? fileSystemService;

    this.snapshot = {
      sessionId: null,
      extensionStatus: 'disconnected',
      handshakeInfo: null,
      connectionError: null,
      connectionReasonCode: null,
      messagesLog: this.logger.getMessages(),
      activeObservations: [],
      isSaving: false,
    };

    // Keep snapshot.messagesLog synchronized with the ring-buffer logger
    this.unsubscribeLogger = this.logger.subscribe(() => {
      this.patchSnapshot({ messagesLog: this.logger.getMessages() });
    });
  }

  /** Returns the current immutable state snapshot (compatible with React useSyncExternalStore) */
  public getSnapshot = (): H2SessionSnapshot => {
    return this.snapshot;
  };

  /** Subscribes a listener to snapshot changes; returns an unsubscribe callback */
  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Replaces snapshot with a shallow copy and notifies all subscribers */
  private patchSnapshot(patch: Partial<H2SessionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach(listener => {
      try {
        listener();
      } catch {
        // Isolate subscriber errors
      }
    });
  }

  /** Registers an in-flight save token and updates `isSaving` */
  private beginSaveToken(token: string): void {
    this.activeSaveTokens.add(token);
    if (!this.snapshot.isSaving) {
      this.patchSnapshot({ isSaving: true });
    }
  }

  /** Removes a completed save token and updates `isSaving` strictly from remaining tokens */
  private endSaveToken(token: string): void {
    this.activeSaveTokens.delete(token);
    const stillSaving = this.activeSaveTokens.size > 0;
    if (this.snapshot.isSaving !== stillSaving) {
      this.patchSnapshot({ isSaving: stillSaving });
    }
  }

  /** Returns the effective maximum payload limit from extension capabilities or v1.6 default */
  private getMaxPayloadBytes(): number {
    return (
      this.snapshot.handshakeInfo?.capabilities?.maxPayloadBytes ?? H2_DEFAULT_MAX_PAYLOAD_BYTES
    );
  }

  /** Formats a user-friendly error message for read failures, including PAYLOAD_TOO_LARGE */
  private formatReadError(err: unknown): string {
    if (err instanceof H2BridgeError && err.reasonCode === 'PAYLOAD_TOO_LARGE') {
      const maxBytes = err.maxPayloadBytes ?? this.getMaxPayloadBytes();
      const actualLabel = err.sizeBytes ? ` (${this.fs.formatFileSize(err.sizeBytes)})` : '';
      const activeVersion = this.client?.protocolVersion || H2_PROTOCOL_VERSION;
      return `File exceeds the v${activeVersion} bridge payload limit of ${this.fs.formatFileSize(maxBytes)}${actualLabel}.`;
    }
    return getErrorMessage(err, 'Failed to read file');
  }

  /**
   * Attaches browser lifecycle listeners:
   * - Deferred startup when Chrome is speculatively prerendering (prerenderingchange)
   * - Auto-connect when Clockie H2 broadcasts H2_BRIDGE_READY
   * - Clean listener/timer teardown on pagehide (preserving sessionStorage for F5 reload)
   * - Automatic reconnection when restored from browser Back-Forward Cache (pageshow.persisted)
   */
  public attachLifecycle(): () => void {
    const bootConnectOnce = () => {
      if (this.hasBooted) return;
      this.hasBooted = true;
      void this.startBridge({ silentTimeout: true });
    };

    const handlePrerenderingChange = () => {
      if (!isDocumentPrerendering()) {
        bootConnectOnce();
      }
    };

    if (isDocumentPrerendering()) {
      // Wait until the user activates the prerendered tab so Clockie H2 binds to the real tabId
      document.addEventListener('prerenderingchange', handlePrerenderingChange, { once: true });
    } else {
      bootConnectOnce();
    }

    const handleReadyEvent = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (isDocumentPrerendering()) return;
      const d = event.data as Record<string, unknown> | null;
      if (
        d &&
        typeof d === 'object' &&
        d.protocol === H2_PROTOCOL &&
        d.__h2FromExtension === true &&
        d.type === 'H2_BRIDGE_READY'
      ) {
        if (
          this.snapshot.extensionStatus === 'disconnected' &&
          !this.manuallyDisconnected &&
          !this.refusedReason
        ) {
          this.hasBooted = true;
          void this.startBridge({ silentTimeout: true });
        }
      }
    };

    const handlePageHide = () => {
      // Tear down listeners/timers cleanly on refresh/navigation without wiping sessionStorage
      // so F5 reloads can still forward previousSessionId in H2_CONNECT_REQ.
      this.connectionGeneration++;
      if (this.client) {
        this.client.destroy();
        this.client = null;
      }
      if (this.snapshot.extensionStatus !== 'disconnected') {
        this.patchSnapshot({ extensionStatus: 'disconnected' });
      }
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      // When restored from browser Back-Forward Cache (bfcache), the previous client was destroyed
      // in pagehide — automatically reconnect unless manually disconnected or terminally refused.
      if (
        event.persisted &&
        !this.client &&
        !this.manuallyDisconnected &&
        !this.refusedReason
      ) {
        this.hasBooted = true;
        void this.startBridge({ silentTimeout: true });
      }
    };

    window.addEventListener('message', handleReadyEvent);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      document.removeEventListener('prerenderingchange', handlePrerenderingChange);
      window.removeEventListener('message', handleReadyEvent);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      this.hasBooted = false;
      this.connectionGeneration++;
      if (this.client) {
        this.client.destroy();
        this.client = null;
      }
    };
  }

  /** Disposes internal subscriptions (called when the owning hook unmounts) */
  public dispose(): void {
    this.connectionGeneration++;
    if (this.client) {
      this.client.destroy();
      this.client = null;
    }
    this.unsubscribeLogger();
    this.listeners.clear();
  }

  /** Applies an H2_WORKSPACE_TREE / H2_LIST_FOLDER_RES result to handshake state & callbacks */
  private applyTreeResult(
    treeMsg: H2WorkspaceTree,
    options?: {
      isIncremental?: boolean;
      driveRoot?: boolean;
      isLaunchedScope?: boolean;
      launchedScope?: H2LaunchedScope | null;
      revealFileContext?: H2RevealFileContext;
      revealFolderContext?: H2RevealFolderContext;
      fallbackProvider?: CloudProvider;
      fallbackRootName?: string;
      primaryRelativePathOverride?: string;
      launchedItemTypeOverride?: 'folder' | 'file' | 'workspace';
    }
  ): CloudFile[] | null {
    const callbacks = this.getCallbacks();
    const isIncremental = Boolean(options?.isIncremental);
    const driveRootFlag = treeMsg.driveRoot ?? Boolean(options?.driveRoot);

    if (!treeMsg.success) {
      this.logger.log(
        'event',
        'H2_WORKSPACE_TREE_ERROR',
        { error: treeMsg.error || 'Workspace tree load failed', requestId: treeMsg.requestId },
        'error',
        undefined,
        treeMsg.sessionId
      );
      return null;
    }

    const provider = treeMsg.provider || options?.fallbackProvider || 'cloud';
    const rootName = treeMsg.rootName || options?.fallbackRootName || 'Cloud Workspace';
    const launchedItemType =
      options?.launchedItemTypeOverride || treeMsg.launchedItemType || 'folder';
    const primaryRelativePath =
      options?.primaryRelativePathOverride ?? treeMsg.primaryRelativePath ?? '';

    const mappedItems = this.mapper.mapTreePayloadToCloudFiles(treeMsg, driveRootFlag);

    // If launched on a single file and tree response didn't include it (e.g. deeper than maxDepth: 2),
    // synthesize its record directly from v1.7 launchedScope metadata so the tab opens immediately
    // with the authoritative drive-root path and fileId.
    const normalizedPrimary = this.fs.normalizeRelativePath(primaryRelativePath);
    const scopeFileId = options?.launchedScope?.fileId?.trim() || undefined;
    if (
      !isIncremental &&
      launchedItemType === 'file' &&
      normalizedPrimary &&
      !mappedItems.some(
        it =>
          !it.isDirectory &&
          (this.fs.normalizeRelativePath(it.path) === normalizedPrimary ||
            (Boolean(scopeFileId) && it.cloudFileId === scopeFileId))
      )
    ) {
      mappedItems.push(
        this.mapper.synthesizeLaunchedSingleFile(
          provider,
          normalizedPrimary,
          driveRootFlag,
          options?.launchedScope
        )
      );
    }

    const driveStatuses = this.mapper.extractDriveStatuses(treeMsg.drives);
    if (driveStatuses) {
      callbacks.onDrivesDiscovered?.(Object.keys(driveStatuses));
    }

    const prev = this.snapshot.handshakeInfo;
    if (prev) {
      this.patchSnapshot({
        handshakeInfo: {
          ...prev,
          provider: isIncremental ? prev.provider : provider,
          rootName: isIncremental ? prev.rootName : rootName,
          rootFolderId: isIncremental ? prev.rootFolderId : treeMsg.rootFolderId || prev.rootFolderId,
          driveRootActive: isIncremental ? prev.driveRootActive : driveRootFlag,
          drives: driveStatuses || prev.drives,
          stats: isIncremental ? prev.stats : treeMsg.stats || prev.stats,
        },
      });
    }

    if (isIncremental) {
      callbacks.onFolderChildrenLoaded?.(treeMsg.basePath || '', provider, mappedItems);
    } else {
      callbacks.onWorkspaceTreeLoaded?.(
        mappedItems,
        provider,
        rootName,
        primaryRelativePath,
        launchedItemType,
        {
          isLaunchedScope: Boolean(options?.isLaunchedScope),
          revealFileContext: options?.revealFileContext,
          revealFolderContext: options?.revealFolderContext,
        }
      );
    }

    return mappedItems;
  }

  /** Type 16a/16b: Unobserve active watchers + explicit disconnect + sessionStorage cleanup */
  public stopBridge = async (): Promise<void> => {
    this.manuallyDisconnected = true;
    this.connectionGeneration++;
    const activeSid = this.client?.sessionId || this.snapshot.sessionId;

    if (this.client) {
      const targetClient = this.client;
      this.client = null;
      await targetClient.unobserve({ all: true }).catch(() => {});
      await targetClient.disconnect();
    } else {
      try {
        window.sessionStorage.removeItem(H2_SESSION_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    }

    this.patchSnapshot({
      activeObservations: [],
      extensionStatus: 'disconnected',
      handshakeInfo: null,
      sessionId: null,
    });

    this.logger.log(
      'event',
      'H2_SYSTEM_EVENT',
      { message: 'Extension bridge session closed (H2_UNOBSERVE_REQ + H2_DISCONNECT_REQ)' },
      'sent',
      undefined,
      activeSid
    );
  };

  /** Type 2a: Request workspace tree (supports driveRoot switching and depth limits) */
  public requestWorkspaceTree = async ({
    provider,
    driveRoot = false,
    isLaunchedScope = false,
    launchedScope,
    revealFileContext,
    revealFolderContext,
    basePath,
    baseFolderId,
    maxDepth = 2,
    primaryRelativePathOverride,
    launchedItemTypeOverride,
    fallbackRootName,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    isLaunchedScope?: boolean;
    launchedScope?: H2LaunchedScope | null;
    revealFileContext?: H2RevealFileContext;
    revealFolderContext?: H2RevealFolderContext;
    basePath?: string;
    baseFolderId?: string;
    maxDepth?: number;
    primaryRelativePathOverride?: string;
    launchedItemTypeOverride?: 'folder' | 'file' | 'workspace';
    fallbackRootName?: string;
  } = {}): Promise<CloudFile[] | null> => {
    const client = this.client;
    if (!client || !client.sessionId) return null;

    try {
      const res = await client.requestTree({
        provider,
        driveRoot,
        basePath,
        baseFolderId,
        maxDepth,
      });
      if (this.client !== client) return null;
      return this.applyTreeResult(res, {
        isIncremental: Boolean(basePath),
        driveRoot,
        isLaunchedScope,
        launchedScope,
        revealFileContext,
        revealFolderContext,
        fallbackProvider: provider,
        fallbackRootName,
        primaryRelativePathOverride,
        launchedItemTypeOverride,
      });
    } catch (err) {
      if (this.client !== client) return null;
      const errorMessage = getErrorMessage(err, 'Tree request failed');
      this.logger.log(
        'event',
        'H2_WORKSPACE_TREE_ERROR',
        { provider, driveRoot, basePath, error: errorMessage },
        'error',
        undefined,
        client.sessionId
      );
      this.getCallbacks().onStartupSkippedNotice?.(`Could not load drive tree: ${errorMessage}`);
      return null;
    }
  };

  /**
   * Resolves a drive-root-relative path from an optional launchedScope rootPath and a file path,
   * avoiding duplicate prefixing when primaryRelativePath is already drive-root-relative.
   */
  private resolveDriveFilePath(rootPath?: string, filePath?: string): string {
    const cleanRoot = this.fs.normalizeRelativePath(rootPath || '');
    const cleanFile = this.fs.normalizeRelativePath(filePath || '');
    if (!cleanRoot) return cleanFile;
    if (!cleanFile) return cleanRoot;
    if (cleanFile === cleanRoot || cleanFile.startsWith(`${cleanRoot}/`)) {
      return cleanFile;
    }
    if (cleanRoot.endsWith(`/${cleanFile}`)) {
      return cleanRoot;
    }
    return this.fs.normalizeRelativePath(`${cleanRoot}/${cleanFile}`);
  }

  /** Switch to full root of any connected drive (driveRoot: true) */
  public switchDriveRoot = async (provider: CloudProvider, maxDepth = 2): Promise<void> => {
    await this.requestWorkspaceTree({
      provider,
      driveRoot: true,
      maxDepth,
      fallbackRootName: provider === 'all' ? 'All Connected Drives' : `${provider} Root`,
    });
  };

  /** Unified v1.6 connection via H2_CONNECT_REQ with monotonic generation guard */
  public startBridge = async (options?: { silentTimeout?: boolean }): Promise<void> => {
    const silentTimeout = Boolean(options?.silentTimeout);
    this.manuallyDisconnected = false;
    this.refusedReason = null;

    // Bump generation BEFORE destroying any prior client so its rejection is recognized as stale
    const generation = ++this.connectionGeneration;

    if (this.client) {
      const previousClient = this.client;
      this.client = null;
      previousClient.destroy();
    }

    this.patchSnapshot({
      activeObservations: [],
      connectionError: null,
      connectionReasonCode: null,
      extensionStatus: 'connecting',
      sessionId: null,
    });

    const client = new H2BridgeClient({
      onOutgoing: (type, envelope) => {
        if (this.client !== client) return;
        this.logger.log(
          'outgoing',
          type,
          envelope,
          'sent',
          undefined,
          envelope.sessionId || client.sessionId || null
        );
      },
      onIncoming: (type, envelope, roundtripMs) => {
        if (this.client !== client) return;
        const status = envelope?.success === false ? 'error' : 'received';
        const envelopeSid = typeof envelope?.sessionId === 'string' ? envelope.sessionId : null;
        this.logger.log(
          'incoming',
          type,
          envelope,
          status,
          roundtripMs,
          envelopeSid || client.sessionId || null
        );
      },
      onTimeout: (type, requestId, errorMessage) => {
        if (this.client !== client) return;
        this.logger.log(
          'event',
          `${type}_TIMEOUT`,
          { requestId, error: errorMessage, sessionId: client.sessionId || null },
          'timeout',
          undefined,
          client.sessionId || null
        );
      },
      onSessionRecovered: (res, expiredSessionId) => {
        if (this.client !== client) return;
        if (res.sessionId) {
          const prev = this.snapshot.handshakeInfo;
          const droppedObserverCount = this.snapshot.activeObservations.length;

          // Clear stale observers registered under the expired sessionId so UI stays truthful
          this.patchSnapshot({
            extensionStatus: 'connected',
            sessionId: res.sessionId,
            activeObservations: [],
            handshakeInfo: prev
              ? {
                  ...prev,
                  sessionId: res.sessionId,
                  version: res.negotiatedVersion || prev.version,
                  supportedVersions: res.supportedVersions || prev.supportedVersions,
                  accessMode: res.accessMode || prev.accessMode,
                  drives: res.drives || prev.drives,
                  capabilities: res.capabilities || prev.capabilities,
                  connectedAt: new Date().toLocaleTimeString(),
                }
              : prev,
          });

          this.logger.log(
            'event',
            'H2_SYSTEM_EVENT',
            {
              message:
                droppedObserverCount > 0
                  ? `Recovered expired bridge session silently via H2_CONNECT_REQ, retried request, and cleared ${droppedObserverCount} expired observer(s).`
                  : 'Recovered expired bridge session silently via H2_CONNECT_REQ and retried request.',
              expiredSessionId,
              newSessionId: res.sessionId,
              clearedObservations: droppedObserverCount,
            },
            'received',
            undefined,
            res.sessionId
          );
        }
      },
    });

    // Attach v1.6 real-time push event listeners with echo suppression metadata
    client.onFileChanged(evt => {
      if (this.client !== client) return;
      const isSelfOrigin = Boolean(
        evt.originSessionId && client.sessionId && evt.originSessionId === client.sessionId
      );
      this.getCallbacks().onFileChangedEvent?.(evt, { isSelfOrigin });
    });

    client.onFolderChanged(evt => {
      if (this.client !== client) return;
      const isSelfOrigin = Boolean(
        evt.originSessionId && client.sessionId && evt.originSessionId === client.sessionId
      );
      this.getCallbacks().onFolderChangedEvent?.(evt, { isSelfOrigin });
    });

    client.onOpenTarget(evt => {
      if (this.client !== client) return;
      this.getCallbacks().onOpenTargetEvent?.(evt);
    });

    this.client = client;

    try {
      const startTs = performance.now();
      const res = await client.connect('FreshFood Rocks IDE');
      const latencyMs = Math.round(performance.now() - startTs);

      // Guard against a newer startBridge() / stopBridge() / pagehide that superseded this connect
      if (generation !== this.connectionGeneration || this.client !== client) {
        return;
      }

      const callbacks = this.getCallbacks();

      if (res.success && res.sessionId) {
        if (res.drives && typeof res.drives === 'object') {
          const discoveredKeys = Object.keys(res.drives);
          if (discoveredKeys.length > 0) {
            callbacks.onDrivesDiscovered?.(discoveredKeys);
          }
        }

        const scope = res.launchedScope || null;
        const isDirectMode = res.sessionMode === 'direct' && !scope;
        const startupMode = callbacks.directStartupDriveMode ?? 'all';
        const chosenDrive = (callbacks.directStartupDrive ?? '').trim();

        const effectiveProvider = scope?.provider || res.provider || 'all';
        const effectiveRootName = scope?.rootName || res.rootName || 'Cloud Workspace';
        const effectiveItemType = scope?.launchedItemType || res.launchedItemType || 'folder';
        const effectivePrimaryPath = scope?.primaryRelativePath ?? res.primaryRelativePath ?? '';
        const normalizedPrimaryPath = this.fs.normalizeRelativePath(effectivePrimaryPath);
        const normalizedScopeDrivePath = this.fs.normalizeRelativePath(
          scope?.driveRelativePath || ''
        );
        const launchedFileName = (scope?.name || '').trim();

        // Custom shortcut launch: pcloud file "FreshFood Rocks IDE" (or legacy "Monarch IDE")
        // starts a fresh untitled editor immediately while asynchronously loading pcloud root.
        const isMonarchShortcut =
          effectiveProvider === 'pcloud' &&
          effectiveItemType === 'file' &&
          (normalizedPrimaryPath === 'Monarch IDE' ||
            normalizedPrimaryPath === 'FreshFood Rocks IDE' ||
            launchedFileName === 'Monarch IDE' ||
            launchedFileName === 'FreshFood Rocks IDE');

        const canLoadSingleDrive =
          Boolean(chosenDrive) &&
          chosenDrive !== 'all' &&
          (res.drives ? Boolean(res.drives[chosenDrive]?.connected) : true);

        const canUseDriveRootLaunch =
          !isDirectMode &&
          !isMonarchShortcut &&
          Boolean(effectiveProvider) &&
          effectiveProvider !== 'all' &&
          res.capabilities?.driveRootSwitch !== false &&
          (effectiveItemType === 'file' || effectiveItemType === 'folder');

        const initialProvider = isMonarchShortcut
          ? 'pcloud'
          : isDirectMode && startupMode === 'single' && canLoadSingleDrive
            ? chosenDrive
            : effectiveProvider;
        const initialRootName = isMonarchShortcut
          ? 'pcloud Root'
          : canUseDriveRootLaunch
            ? `${effectiveProvider} Root`
            : isDirectMode && startupMode === 'none'
              ? 'Select a Cloud Drive'
              : isDirectMode && startupMode === 'single'
                ? canLoadSingleDrive
                  ? `${chosenDrive} Root`
                  : 'Select a Cloud Drive'
                : effectiveRootName;
        const initialDriveRootActive =
          isMonarchShortcut ||
          canUseDriveRootLaunch ||
          (isDirectMode && startupMode === 'single' && canLoadSingleDrive);

        this.patchSnapshot({
          extensionStatus: 'connected',
          sessionId: res.sessionId,
          handshakeInfo: {
            name: 'Clockie H2 Extension',
            version: res.negotiatedVersion || H2_PROTOCOL_VERSION,
            supportedVersions: res.supportedVersions,
            sessionId: res.sessionId,
            sessionMode: res.sessionMode,
            accessMode: res.accessMode || 'readwrite',
            provider: initialProvider,
            rootName: initialRootName,
            rootFolderId: isMonarchShortcut ? undefined : scope?.rootFolderId,
            launchedItemType: isMonarchShortcut ? 'workspace' : effectiveItemType,
            primaryRelativePath: isMonarchShortcut
              ? ''
              : normalizedScopeDrivePath || effectivePrimaryPath,
            launchedScope: isMonarchShortcut ? null : scope,
            driveRootActive: initialDriveRootActive,
            drives: res.drives,
            capabilities: res.capabilities,
            connectedAt: new Date().toLocaleTimeString(),
            latencyMs,
          },
        });

        if (isMonarchShortcut) {
          this.logger.log(
            'event',
            'H2_SYSTEM_EVENT',
            {
              message:
                'FreshFood Rocks IDE shortcut detected on pcloud: opening new untitled file & loading pcloud root asynchronously.',
              provider: effectiveProvider,
              launchedItemType: effectiveItemType,
              primaryRelativePath: normalizedPrimaryPath,
              driveRelativePath: normalizedScopeDrivePath || undefined,
            },
            'sent',
            undefined,
            res.sessionId
          );
          callbacks.onMonarchShortcutLaunched?.({ provider: 'pcloud' });
          void this.requestWorkspaceTree({
            provider: 'pcloud',
            driveRoot: true,
            maxDepth: 2,
            primaryRelativePathOverride: '',
            launchedItemTypeOverride: 'workspace',
            fallbackRootName: 'pcloud Root',
          });
        } else if (canUseDriveRootLaunch) {
          // Bridge v1.7 single-pass full-drive cold launch:
          // Use launchedScope.driveRelativePath / parentRelativePath / fileId / folderId directly
          // to load the full drive tree once, open any launched file with its authoritative full
          // drive path from millisecond zero, and expand the target folder in Explorer.
          const isFileLaunch = effectiveItemType === 'file';
          const driveFilePath = isFileLaunch
            ? normalizedScopeDrivePath ||
              this.resolveDriveFilePath(scope?.rootPath, normalizedPrimaryPath)
            : '';
          const driveFolderPath = !isFileLaunch
            ? normalizedScopeDrivePath || this.fs.normalizeRelativePath(scope?.rootPath || '')
            : '';
          const fileParentPath = isFileLaunch
            ? scope?.parentRelativePath !== undefined
              ? this.fs.normalizeRelativePath(scope.parentRelativePath)
              : this.fs.getParentPath(driveFilePath)
            : '';
          const fileId = (scope?.fileId || '').trim() || undefined;
          const fileParentFolderId =
            (scope?.parentFolderId || scope?.rootFolderId || '').trim() || undefined;
          const folderId = (scope?.folderId || scope?.rootFolderId || '').trim() || undefined;

          try {
            const driveTreeRes = await client.requestTree({
              provider: effectiveProvider,
              driveRoot: true,
              maxDepth: 2,
            });
            if (generation !== this.connectionGeneration || this.client !== client) {
              return;
            }
            if (driveTreeRes.success) {
              this.applyTreeResult(driveTreeRes, {
                isIncremental: false,
                driveRoot: true,
                isLaunchedScope: true,
                launchedScope: scope,
                fallbackProvider: effectiveProvider,
                fallbackRootName: `${effectiveProvider} Root`,
                launchedItemTypeOverride: effectiveItemType,
                primaryRelativePathOverride: isFileLaunch ? driveFilePath : driveFolderPath,
                revealFileContext: isFileLaunch
                  ? {
                      provider: effectiveProvider,
                      filePath: driveFilePath,
                      parentPath: fileParentPath,
                      fileId,
                      parentFolderId: fileParentFolderId,
                    }
                  : undefined,
                revealFolderContext: !isFileLaunch
                  ? {
                      provider: effectiveProvider,
                      folderPath: driveFolderPath,
                      folderId,
                    }
                  : undefined,
              });
            } else {
              throw new Error(driveTreeRes.error || 'driveRoot workspace tree request failed');
            }
          } catch (driveErr) {
            if (generation !== this.connectionGeneration || this.client !== client) {
              return;
            }
            // Restricted launched session refused driveRoot: true — fall back cleanly to launched scope
            this.logger.log(
              'event',
              'H2_SYSTEM_EVENT',
              {
                message:
                  'Drive root context unavailable for launched session; falling back to launched scope.',
                provider: effectiveProvider,
                launchedItemType: effectiveItemType,
                error: getErrorMessage(driveErr, 'driveRoot request rejected'),
              },
              'received',
              undefined,
              res.sessionId
            );
            await this.requestWorkspaceTree({
              provider: effectiveProvider,
              driveRoot: false,
              isLaunchedScope: true,
              launchedScope: scope,
              maxDepth: 2,
              primaryRelativePathOverride: effectivePrimaryPath,
              launchedItemTypeOverride: effectiveItemType,
              fallbackRootName: effectiveRootName,
            });
          }
        } else if (!isDirectMode || startupMode === 'all') {
          if (isDirectMode) {
            callbacks.onDirectSessionStarted?.({
              provider: initialProvider,
              driveMode: startupMode,
              loadingTree: true,
            });
          }
          await this.requestWorkspaceTree({
            provider: effectiveProvider,
            driveRoot: false,
            isLaunchedScope: Boolean(scope && !isMonarchShortcut),
            launchedScope: scope,
            maxDepth: 2,
            primaryRelativePathOverride: effectivePrimaryPath,
            launchedItemTypeOverride: effectiveItemType,
            fallbackRootName: effectiveRootName,
          });
        } else if (startupMode === 'single' && canLoadSingleDrive) {
          callbacks.onDirectSessionStarted?.({
            provider: chosenDrive,
            driveMode: startupMode,
            loadingTree: true,
          });
          await this.requestWorkspaceTree({
            provider: chosenDrive,
            driveRoot: true,
            maxDepth: 2,
            primaryRelativePathOverride: effectivePrimaryPath,
            launchedItemTypeOverride: effectiveItemType,
            fallbackRootName: `${chosenDrive} Root`,
          });
        } else {
          callbacks.onDirectSessionStarted?.({
            provider: initialProvider,
            driveMode: startupMode,
            loadingTree: false,
          });
          const skipNotice =
            startupMode === 'none'
              ? 'Bridge connected — select a drive in Explorer to load files.'
              : chosenDrive
                ? `Preferred startup drive "${chosenDrive}" is not connected — select a drive in Explorer.`
                : 'No startup drive selected — choose a drive in Explorer to load files.';

          this.logger.log(
            'event',
            'H2_SYSTEM_EVENT',
            { message: skipNotice, directStartupDriveMode: startupMode, chosenDrive },
            'sent',
            undefined,
            res.sessionId
          );
          callbacks.onStartupSkippedNotice?.(skipNotice);
        }
      } else {
        this.patchSnapshot({
          extensionStatus: 'disconnected',
          sessionId: null,
        });
        // v1.6: PRERENDERING is transient while a speculative tab is hidden — don't lock out reconnect
        if (res.reasonCode === 'PRERENDERING') {
          this.hasBooted = false;
          return;
        }
        this.refusedReason = res.reasonCode || 'REFUSED';
        this.patchSnapshot({
          connectionError: res.error || 'Connection refused',
          connectionReasonCode: res.reasonCode || null,
        });
      }
    } catch (err) {
      // Critical race-condition guard: if a newer connection superseded this one, do not touch state
      if (generation !== this.connectionGeneration || this.client !== client) {
        return;
      }

      const reasonCode = err instanceof H2BridgeError ? err.reasonCode : null;
      this.patchSnapshot({
        extensionStatus: 'disconnected',
        sessionId: null,
      });

      if (reasonCode === 'PRERENDERING') {
        this.hasBooted = false;
        return;
      }

      if (reasonCode === 'TIMEOUT' && silentTimeout) {
        return;
      }

      const message = getErrorMessage(err, 'Bridge connection failed');
      const supportedVersions = err instanceof H2BridgeError ? err.supportedVersions : undefined;
      this.refusedReason = reasonCode;
      this.patchSnapshot({
        connectionError:
          reasonCode === 'UNSUPPORTED_VERSION' && supportedVersions?.length
            ? `${message} (extension supports: ${supportedVersions.join(', ')})`
            : message,
        connectionReasonCode: reasonCode,
      });

      this.logger.log(
        'event',
        'H2_CONNECT_REFUSED',
        { reasonCode, error: message, supportedVersions },
        'error',
        undefined,
        null
      );
    }
  };

  /** Type 2b/2c: Lazily expand a folder whose childrenLoaded === false */
  public expandFolder = async (folder: CloudFile, maxDepth = 1): Promise<void> => {
    const client = this.client;
    if (!client) return;

    const useDriveRoot = Boolean(folder.driveRoot ?? this.snapshot.handshakeInfo?.driveRootActive);
    try {
      const res = await client.listFolder({
        provider: folder.cloudProvider,
        driveRoot: useDriveRoot,
        basePath: folder.path,
        baseFolderId: folder.folderId,
        maxDepth,
      });
      if (this.client !== client) return;
      this.applyTreeResult(
        {
          ...res,
          basePath: res.basePath ?? folder.path,
          provider: res.provider || folder.cloudProvider,
          driveRoot: useDriveRoot,
        },
        {
          isIncremental: true,
          driveRoot: useDriveRoot,
          fallbackProvider: folder.cloudProvider,
        }
      );
    } catch (err) {
      if (this.client !== client) return;
      this.getCallbacks().onFolderChildrenLoadError?.(
        folder.path,
        getErrorMessage(err, 'Failed to expand folder'),
        folder.cloudProvider
      );
    }
  };

  /**
   * Type 2b/2c: Lists a specific drive-root-relative folder pushed via H2_OPEN_TARGET_EVENT
   * without altering cold-start launchedScope behaviour.
   */
  public openFolderTarget = async ({
    provider,
    driveRoot = true,
    basePath,
    baseFolderId,
    maxDepth = 1,
    silentError = false,
  }: {
    provider: CloudProvider;
    driveRoot?: boolean;
    basePath: string;
    baseFolderId?: string;
    maxDepth?: number;
    silentError?: boolean;
  }): Promise<boolean> => {
    const client = this.client;
    if (!client) return false;

    const cleanBase = this.fs.normalizeRelativePath(basePath || '');
    try {
      const res = await client.listFolder({
        provider,
        driveRoot,
        basePath: cleanBase,
        baseFolderId: baseFolderId || undefined,
        maxDepth,
      });
      if (this.client !== client) return false;
      if (!res.success) {
        if (!silentError) {
          this.getCallbacks().onFolderChildrenLoadError?.(
            cleanBase,
            res.error || 'Failed to open pushed folder',
            provider
          );
        }
        return false;
      }
      this.applyTreeResult(
        {
          ...res,
          basePath: res.basePath ?? cleanBase,
          provider: res.provider || provider,
          driveRoot,
        },
        {
          isIncremental: true,
          driveRoot,
          fallbackProvider: provider,
        }
      );
      return true;
    } catch (err) {
      if (this.client !== client) return false;
      if (!silentError) {
        this.getCallbacks().onFolderChildrenLoadError?.(
          cleanBase,
          getErrorMessage(err, 'Failed to open pushed folder'),
          provider
        );
      }
      return false;
    }
  };

  /** Type 4: Lazy individual file content read (captures v1.6 revision & handles PAYLOAD_TOO_LARGE) */
  public readCloudFile = async (
    file: CloudFile,
    encodingOverride?: 'utf-8' | 'base64'
  ): Promise<void> => {
    const client = this.client;
    if (!client) return;

    const inferredEncoding: 'utf-8' | 'base64' =
      encodingOverride || (this.fs.shouldRequestBase64(file) ? 'base64' : file.encoding || 'utf-8');
    const useDriveRoot = Boolean(file.driveRoot ?? this.snapshot.handshakeInfo?.driveRootActive);

    try {
      const res = await client.readFile(
        file.path,
        file.cloudFileId,
        inferredEncoding,
        file.cloudProvider,
        useDriveRoot
      );
      if (this.client !== client) return;
      const patch = this.mapper.mapReadFileResponseToPatch(res, file);
      this.getCallbacks().onFileContentLoaded?.(file.path, patch, {
        localId: file.id,
        provider: res.provider || file.cloudProvider,
        fileId: res.fileId ?? file.cloudFileId,
      });
    } catch (err) {
      if (this.client !== client) return;
      this.getCallbacks().onFileContentLoadError?.(file.path, this.formatReadError(err), {
        localId: file.id,
        provider: file.cloudProvider,
        fileId: file.cloudFileId,
      });
    }
  };

  /**
   * Type 4 Resilient Concurrent Batch: Fetches multiple files in parallel via Promise.allSettled
   * so any single failed file reports via onFileContentLoadError without discarding the others.
   */
  public readMultipleCloudFiles = async (filesToRead: CloudFile[]): Promise<void> => {
    const client = this.client;
    if (!client || filesToRead.length === 0) return;

    const defaultDriveRoot = this.snapshot.handshakeInfo?.driveRootActive;
    const results = await client.readFilesSettled(
      filesToRead.map(f => ({
        relativePath: f.path,
        fileId: f.cloudFileId,
        encoding: this.fs.shouldRequestBase64(f) ? 'base64' : f.encoding || 'utf-8',
        provider: f.cloudProvider,
        driveRoot: Boolean(f.driveRoot ?? defaultDriveRoot),
      }))
    );

    if (this.client !== client) return;
    const callbacks = this.getCallbacks();

    results.forEach((outcome, idx) => {
      const orig = filesToRead[idx];
      if (outcome.status === 'fulfilled') {
        const res = outcome.value;
        const patch = this.mapper.mapReadFileResponseToPatch(res, orig);
        callbacks.onFileContentLoaded?.(res.relativePath || orig.path, patch, {
          localId: orig.id,
          provider: res.provider || orig.cloudProvider,
          fileId: res.fileId ?? orig.cloudFileId,
        });
      } else {
        callbacks.onFileContentLoadError?.(orig.path, this.formatReadError(outcome.reason), {
          localId: orig.id,
          provider: orig.cloudProvider,
          fileId: orig.cloudFileId,
        });
      }
    });
  };

  /**
   * Type 5: Save existing file or create new file/subdirectories.
   * Enforces v1.6 maxPayloadBytes guard, sends expectedRevision for optimistic concurrency,
   * and routes CONFLICT responses to onFileSaveConflict so the user can reload or force-overwrite.
   */
  public saveCloudFile = async (
    file: CloudFile,
    options?: { ignoreRevision?: boolean; expectedRevisionOverride?: string }
  ): Promise<void> => {
    const callbacks = this.getCallbacks();
    const client = this.client;
    const handshakeInfo = this.snapshot.handshakeInfo;

    if (!client) {
      this.logger.log(
        'event',
        'H2_SYSTEM_EVENT',
        { message: `Skipped H2_SAVE_FILE_REQ for "${file.path}": no active H2 bridge session.` },
        'error'
      );
      callbacks.onFileSaveError?.(file.id, 'Extension bridge is not connected');
      return;
    }

    if (handshakeInfo?.accessMode === 'readonly' || handshakeInfo?.capabilities?.save === false) {
      const reason = 'Workspace is in read-only mode (save disabled by extension policy)';
      this.logger.log('event', 'H2_SYSTEM_EVENT', { message: reason, path: file.path }, 'error');
      callbacks.onFileSaveError?.(file.id, reason);
      return;
    }

    const fileToken = `file:${file.id}`;
    if (this.activeSaveTokens.has(fileToken)) {
      return;
    }

    const isBinary = Boolean(file.isBinary);
    let contentToSend = file.content || '';
    if (isBinary && !contentToSend && file.binaryUrl?.startsWith('data:')) {
      const commaIdx = file.binaryUrl.indexOf(',');
      if (commaIdx >= 0) {
        contentToSend = file.binaryUrl.slice(commaIdx + 1);
      }
    }

    const encoding: 'utf-8' | 'base64' = isBinary ? 'base64' : 'utf-8';
    const maxBytes = this.getMaxPayloadBytes();
    const estimatedBytes = this.mapper.estimatePayloadBytes(contentToSend, encoding);
    if (estimatedBytes > maxBytes) {
      const reason = `File "${file.name}" (${this.fs.formatFileSize(estimatedBytes)}) exceeds the bridge payload limit of ${this.fs.formatFileSize(maxBytes)}.`;
      this.logger.log(
        'event',
        'H2_PAYLOAD_TOO_LARGE',
        { path: file.path, estimatedBytes, maxBytes },
        'error'
      );
      callbacks.onFileSaveError?.(file.id, reason);
      return;
    }

    const supportsExpectedRevision = handshakeInfo?.capabilities?.expectedRevision !== false;
    const expectedRevision =
      !options?.ignoreRevision && supportsExpectedRevision
        ? options?.expectedRevisionOverride ?? file.revision
        : undefined;

    this.beginSaveToken(fileToken);
    try {
      const res = await client.saveFile({
        provider: file.cloudProvider,
        driveRoot: Boolean(file.driveRoot ?? handshakeInfo?.driveRootActive),
        relativePath: file.path,
        fileId: file.cloudFileId,
        mimeType: file.mimeType || this.fs.inferMimeType(file.name),
        contentType: isBinary ? 'binary' : 'text',
        encoding,
        content: contentToSend,
        expectedRevision,
      });

      this.getCallbacks().onFileSaveConfirmed?.(file.id, res, contentToSend);
    } catch (err) {
      const latestCallbacks = this.getCallbacks();
      if (err instanceof H2BridgeError && err.reasonCode === 'CONFLICT') {
        latestCallbacks.onFileSaveConflict?.({
          localId: file.id,
          relativePath: file.path,
          provider: file.cloudProvider,
          currentRevision: err.currentRevision,
          exists: err.exists,
          modifiedMs: err.modifiedMs,
          sizeBytes: err.sizeBytes,
          fileId: err.fileId,
          error: err.message || 'File was modified externally on the cloud drive.',
        });
        return;
      }
      if (err instanceof H2BridgeError && err.reasonCode === 'PAYLOAD_TOO_LARGE') {
        const limit = err.maxPayloadBytes ?? maxBytes;
        latestCallbacks.onFileSaveError?.(
          file.id,
          `Save rejected: payload exceeds bridge limit of ${this.fs.formatFileSize(limit)}.`
        );
        return;
      }
      latestCallbacks.onFileSaveError?.(file.id, getErrorMessage(err, 'Save failed'));
    } finally {
      this.endSaveToken(fileToken);
    }
  };

  /** Saves all dirty cloud files sequentially while holding a single batch save token */
  public saveAllCloudFiles = async (dirtyFiles: CloudFile[]): Promise<void> => {
    if (!this.client || dirtyFiles.length === 0) return;
    const batchToken = `batch:${++this.saveTokenSeq}`;
    this.beginSaveToken(batchToken);
    try {
      for (const f of dirtyFiles) {
        await this.saveCloudFile(f);
      }
    } finally {
      this.endSaveToken(batchToken);
    }
  };

  /** Type 6/8: Delete file (H2_DELETE_FILE_REQ) or folder (H2_DELETE_FOLDER_REQ) */
  public deleteCloudItem = async ({
    provider,
    driveRoot,
    itemType,
    relativePath,
    fileId,
    folderId,
    permanent = false,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    itemType: 'file' | 'folder';
    relativePath: string;
    fileId?: string;
    folderId?: string;
    permanent?: boolean;
  }): Promise<boolean> => {
    const callbacks = this.getCallbacks();
    const client = this.client;
    const handshakeInfo = this.snapshot.handshakeInfo;

    if (!client) {
      callbacks.onItemDeleteError?.(relativePath, 'Extension bridge is not connected');
      return false;
    }

    if (handshakeInfo?.accessMode === 'readonly') {
      callbacks.onItemDeleteError?.(
        relativePath,
        'Workspace is in read-only mode (delete disabled by extension policy)'
      );
      return false;
    }

    if (
      (itemType === 'folder' && handshakeInfo?.capabilities?.deleteFolders === false) ||
      (itemType === 'file' && handshakeInfo?.capabilities?.deleteFiles === false)
    ) {
      callbacks.onItemDeleteError?.(
        relativePath,
        `${itemType === 'folder' ? 'Folder' : 'File'} deletion is disabled by extension policy`
      );
      return false;
    }

    try {
      const res = await client.deleteItem({
        provider,
        driveRoot: Boolean(driveRoot ?? handshakeInfo?.driveRootActive),
        itemType,
        relativePath,
        fileId,
        folderId,
        permanent,
      });

      this.getCallbacks().onItemDeleted?.(itemType, res.relativePath || relativePath, res);
      return true;
    } catch (err) {
      this.getCallbacks().onItemDeleteError?.(relativePath, getErrorMessage(err, 'Delete failed'));
      return false;
    }
  };

  /** Type 7: Create folder(s) via H2_CREATE_FOLDER_REQ */
  public createCloudFolder = async ({
    provider,
    driveRoot,
    relativePath,
    parentRelativePath,
    parentFolderId,
    folderName,
  }: {
    provider: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    parentRelativePath?: string;
    parentFolderId?: string;
    folderName?: string;
  }): Promise<boolean> => {
    const callbacks = this.getCallbacks();
    const handshakeInfo = this.snapshot.handshakeInfo;
    const effectiveDriveRoot = Boolean(driveRoot ?? handshakeInfo?.driveRootActive);
    const client = this.client;

    if (!client) {
      callbacks.onFolderCreateError?.(relativePath, 'Extension bridge is not connected');
      return false;
    }

    if (
      handshakeInfo?.accessMode === 'readonly' ||
      handshakeInfo?.capabilities?.createFolders === false
    ) {
      callbacks.onFolderCreateError?.(
        relativePath,
        'Folder creation is disabled by extension policy'
      );
      return false;
    }

    try {
      const res = await client.createFolder({
        provider,
        driveRoot: effectiveDriveRoot,
        relativePath,
        parentRelativePath,
        parentFolderId,
        folderName,
      });
      this.getCallbacks().onFolderCreated?.(res, {
        provider: res.provider || provider,
        driveRoot: effectiveDriveRoot,
        relativePath: res.relativePath || relativePath,
      });
      return true;
    } catch (err) {
      this.getCallbacks().onFolderCreateError?.(
        relativePath,
        getErrorMessage(err, 'Failed to create cloud folder')
      );
      return false;
    }
  };

  /** Type 9/10: Same-drive native move or rename via H2_MOVE_FILE_REQ / H2_MOVE_FOLDER_REQ */
  public moveCloudItem = async ({
    itemType,
    provider,
    targetProvider,
    driveRoot,
    relativePath,
    fileId,
    folderId,
    targetRelativePath,
    overwrite = false,
  }: {
    itemType: 'file' | 'folder';
    provider: CloudProvider;
    targetProvider?: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    fileId?: string;
    folderId?: string;
    targetRelativePath: string;
    overwrite?: boolean;
  }): Promise<boolean> => {
    const handshakeInfo = this.snapshot.handshakeInfo;
    const effectiveDriveRoot = Boolean(driveRoot ?? handshakeInfo?.driveRootActive);
    const itemId = itemType === 'folder' ? folderId : fileId;
    const client = this.client;

    const emitMoveError = (error: string, reasonCode: string | null = null) => {
      this.getCallbacks().onItemMoveError?.({
        itemType,
        provider,
        driveRoot: effectiveDriveRoot,
        itemId,
        oldRelativePath: relativePath,
        targetRelativePath,
        overwrite,
        error,
        reasonCode,
      });
    };

    if (!client) {
      emitMoveError('Extension bridge is not connected', 'NOT_CONNECTED');
      return false;
    }

    if (handshakeInfo?.accessMode === 'readonly') {
      emitMoveError('Workspace is in read-only mode (move disabled by extension policy)', 'READ_ONLY');
      return false;
    }

    if (
      (itemType === 'folder' && handshakeInfo?.capabilities?.moveFolders === false) ||
      (itemType === 'file' && handshakeInfo?.capabilities?.moveFiles === false)
    ) {
      emitMoveError(
        `Moving ${itemType === 'folder' ? 'folders' : 'files'} is disabled by extension policy`,
        'CAPABILITY_DISABLED'
      );
      return false;
    }

    if (targetProvider && provider && targetProvider !== provider) {
      emitMoveError(
        `Cannot move across different drives (${provider} -> ${targetProvider}).`,
        'CROSS_DRIVE_NOT_ALLOWED'
      );
      return false;
    }

    const cleanTarget = this.fs.normalizeRelativePath(targetRelativePath);
    const targetParentPath = this.fs.getParentPath(cleanTarget);
    const newName = this.fs.getBaseName(cleanTarget);

    try {
      const res =
        itemType === 'folder'
          ? await client.moveFolder({
              provider,
              targetProvider: targetProvider || provider,
              driveRoot: effectiveDriveRoot,
              relativePath,
              folderId,
              targetRelativePath: cleanTarget,
              targetParentPath,
              newName,
              overwrite,
            })
          : await client.moveFile({
              provider,
              targetProvider: targetProvider || provider,
              driveRoot: effectiveDriveRoot,
              relativePath,
              fileId,
              targetRelativePath: cleanTarget,
              targetParentPath,
              newName,
              overwrite,
            });

      const resolvedNewPath = this.fs.normalizeRelativePath(
        res.relativePath || res.targetRelativePath || cleanTarget
      );

      this.getCallbacks().onItemMoved?.(
        itemType,
        res.provider || provider,
        relativePath,
        resolvedNewPath,
        res
      );
      return true;
    } catch (err) {
      emitMoveError(
        getErrorMessage(err, 'Move failed'),
        err instanceof H2BridgeError ? err.reasonCode : null
      );
      return false;
    }
  };

  /**
   * Isolated Type 2b/2c folder listing for modal pickers (Preferences, Open File, Save As).
   * Uses driveRoot: true directly against H2BridgeClient without mutating workspace tree state,
   * and deduplicates entries across top-level arrays and drives[provider].
   */
  public listDriveEntries = async ({
    provider,
    basePath = '',
    baseFolderId,
    maxDepth = 1,
  }: {
    provider: CloudProvider;
    basePath?: string;
    baseFolderId?: string;
    maxDepth?: number;
  }): Promise<ExtractedDriveEntries> => {
    const client = this.client;
    if (!client || !client.sessionId) {
      throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
    }

    const cleanBasePath = this.fs.normalizeRelativePath(basePath);
    const res = await client.listFolder({
      provider,
      driveRoot: true,
      basePath: cleanBasePath || undefined,
      baseFolderId,
      maxDepth,
    });

    return this.mapper.extractDriveEntries(res, provider, cleanBasePath);
  };

  /** Isolated Type 4 file read for importing preferences JSON from any connected drive */
  public readRawCloudFile = async ({
    provider,
    relativePath,
    fileId,
  }: {
    provider: CloudProvider;
    relativePath: string;
    fileId?: string;
  }) => {
    const client = this.client;
    if (!client || !client.sessionId) {
      throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
    }
    return client.readFile(relativePath, fileId, 'utf-8', provider, true);
  };

  /** Isolated Type 5 file save for exporting preferences JSON to any connected drive */
  public saveRawCloudFile = async ({
    provider,
    relativePath,
    fileId,
    content,
  }: {
    provider: CloudProvider;
    relativePath: string;
    fileId?: string;
    content: string;
  }): Promise<H2SaveFileRes> => {
    const client = this.client;
    if (!client || !client.sessionId) {
      throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
    }
    const handshakeInfo = this.snapshot.handshakeInfo;
    if (handshakeInfo?.accessMode === 'readonly' || handshakeInfo?.capabilities?.save === false) {
      throw new H2BridgeError(
        'Workspace is in read-only mode (saving disabled by extension policy)',
        'READ_ONLY'
      );
    }

    return client.saveFile({
      provider,
      driveRoot: true,
      relativePath,
      fileId,
      mimeType: 'application/json',
      contentType: 'text',
      encoding: 'utf-8',
      content,
    });
  };

  /**
   * Promise-returning Type 5 save for File -> Save As... across any connected drive/folder.
   * Coordinates with the unified activeSaveTokens registry so `isSaving` stays accurate.
   */
  public saveAsCloudFile = async ({
    provider,
    driveRoot = true,
    relativePath,
    existingFileId,
    mimeType,
    contentType = 'text',
    encoding = 'utf-8',
    content,
    expectedRevision,
  }: {
    provider: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    existingFileId?: string;
    mimeType?: string;
    contentType?: 'text' | 'binary';
    encoding?: 'utf-8' | 'base64';
    content: string;
    expectedRevision?: string;
  }): Promise<H2SaveFileRes> => {
    const client = this.client;
    if (!client || !client.sessionId) {
      throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
    }
    const handshakeInfo = this.snapshot.handshakeInfo;
    if (handshakeInfo?.accessMode === 'readonly' || handshakeInfo?.capabilities?.save === false) {
      throw new H2BridgeError(
        'Workspace is in read-only mode (saving disabled by extension policy)',
        'READ_ONLY'
      );
    }

    const maxBytes = this.getMaxPayloadBytes();
    const estimatedBytes = this.mapper.estimatePayloadBytes(content, encoding);
    if (estimatedBytes > maxBytes) {
      throw new H2BridgeError(
        `File (${this.fs.formatFileSize(estimatedBytes)}) exceeds the bridge payload limit of ${this.fs.formatFileSize(maxBytes)}.`,
        'PAYLOAD_TOO_LARGE',
        { maxPayloadBytes: maxBytes, sizeBytes: estimatedBytes }
      );
    }

    const saveAsToken = `saveas:${++this.saveTokenSeq}`;
    this.beginSaveToken(saveAsToken);
    try {
      return await client.saveFile({
        provider,
        driveRoot,
        relativePath,
        fileId: existingFileId,
        mimeType: mimeType || this.fs.inferMimeType(relativePath),
        contentType,
        encoding,
        content,
        expectedRevision,
      });
    } finally {
      this.endSaveToken(saveAsToken);
    }
  };

  /** Promise-returning Type 7 folder creation for modal pickers (e.g. Save As... -> New Folder) */
  public createRawCloudFolder = async ({
    provider,
    driveRoot = true,
    relativePath,
    parentRelativePath,
    parentFolderId,
    folderName,
  }: {
    provider: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    parentRelativePath?: string;
    parentFolderId?: string;
    folderName?: string;
  }): Promise<H2CreateFolderRes> => {
    const client = this.client;
    if (!client || !client.sessionId) {
      throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
    }
    const handshakeInfo = this.snapshot.handshakeInfo;
    if (
      handshakeInfo?.accessMode === 'readonly' ||
      handshakeInfo?.capabilities?.createFolders === false
    ) {
      throw new H2BridgeError(
        'Folder creation is disabled by extension policy',
        'CAPABILITY_DISABLED'
      );
    }

    return client.createFolder({
      provider,
      driveRoot,
      relativePath,
      parentRelativePath,
      parentFolderId,
      folderName,
    });
  };

  /** Type 3: Lightweight metadata + revision stat without downloading bytes */
  public statCloudFile = async ({
    provider,
    driveRoot,
    relativePath,
    fileId,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    fileId?: string;
  }): Promise<H2StatFileRes> => {
    const client = this.client;
    if (!client || !client.sessionId) {
      throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
    }
    return client.statFile({
      provider,
      driveRoot: Boolean(driveRoot ?? this.snapshot.handshakeInfo?.driveRootActive),
      relativePath,
      fileId,
    });
  };

  /** Type 4 Binary Helper (v1.6): Fetch binary file (e.g. SQLite DB) as Base64 -> Uint8Array */
  public readBinaryCloudFile = async ({
    provider,
    driveRoot,
    relativePath,
    fileId,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    fileId?: string;
  }) => {
    const client = this.client;
    if (!client || !client.sessionId) {
      throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
    }
    return client.readBinaryFile({
      provider,
      driveRoot: Boolean(driveRoot ?? this.snapshot.handshakeInfo?.driveRootActive),
      relativePath,
      fileId,
    });
  };

  /** Type 5 Binary Helper (v1.6): Save Uint8Array bytes as Base64 with optional expectedRevision */
  public saveBinaryCloudFile = async ({
    provider,
    driveRoot,
    relativePath,
    fileId,
    mimeType,
    bytes,
    expectedRevision,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    fileId?: string;
    mimeType?: string;
    bytes: Uint8Array;
    expectedRevision?: string;
  }): Promise<H2SaveFileRes> => {
    const client = this.client;
    if (!client || !client.sessionId) {
      throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
    }
    const handshakeInfo = this.snapshot.handshakeInfo;
    if (handshakeInfo?.accessMode === 'readonly' || handshakeInfo?.capabilities?.save === false) {
      throw new H2BridgeError(
        'Workspace is in read-only mode (saving disabled by extension policy)',
        'READ_ONLY'
      );
    }
    const maxBytes = this.getMaxPayloadBytes();
    if (bytes.byteLength > maxBytes) {
      throw new H2BridgeError(
        `Binary payload (${this.fs.formatFileSize(bytes.byteLength)}) exceeds bridge limit of ${this.fs.formatFileSize(maxBytes)}.`,
        'PAYLOAD_TOO_LARGE',
        { maxPayloadBytes: maxBytes, sizeBytes: bytes.byteLength }
      );
    }
    return client.saveBinaryFile({
      provider,
      driveRoot: Boolean(driveRoot ?? handshakeInfo?.driveRootActive),
      relativePath,
      fileId,
      mimeType: mimeType || this.fs.inferMimeType(relativePath),
      bytes,
      expectedRevision,
    });
  };

  /** Type 11a/11b: Subscribe to live change events for a single cloud file */
  public observeCloudFile = async ({
    provider,
    driveRoot,
    relativePath,
    fileId,
    pollIntervalMs,
    debounceMs,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    fileId?: string;
    pollIntervalMs?: number;
    debounceMs?: number;
  }): Promise<H2ObserveFileRes | null> => {
    const client = this.client;
    const handshakeInfo = this.snapshot.handshakeInfo;
    if (!client || !client.sessionId) return null;
    if (handshakeInfo?.capabilities?.observeFiles === false) return null;

    const effectiveDriveRoot = Boolean(driveRoot ?? handshakeInfo?.driveRootActive);
    try {
      const res = await client.observeFile({
        provider,
        driveRoot: effectiveDriveRoot,
        relativePath,
        fileId,
        pollIntervalMs,
        debounceMs,
      });
      if (this.client !== client) return null;
      if (res.success && res.observationId) {
        const filtered = this.snapshot.activeObservations.filter(
          o => o.observationId !== res.observationId
        );
        this.patchSnapshot({
          activeObservations: [
            ...filtered,
            {
              observationId: res.observationId,
              targetType: 'file',
              provider: res.provider || provider || 'cloud',
              relativePath: res.relativePath || relativePath,
              driveRoot: effectiveDriveRoot,
              fileId: res.fileId ?? fileId,
              watchQuality: res.watchQuality,
              pollIntervalMs: res.pollIntervalMs,
              debounceMs: res.debounceMs,
              startedAt: new Date().toLocaleTimeString(),
            },
          ],
        });
      }
      return res;
    } catch (err) {
      this.logger.log(
        'event',
        'H2_OBSERVE_FILE_ERROR',
        { provider, relativePath, error: getErrorMessage(err, 'Failed to observe file') },
        'error',
        undefined,
        client.sessionId
      );
      return null;
    }
  };

  /** Type 12a/12b: Subscribe to live change events for a cloud folder */
  public observeCloudFolder = async ({
    provider,
    driveRoot,
    relativePath = '',
    folderId,
    recursive = false,
    pollIntervalMs,
    debounceMs,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    relativePath?: string;
    folderId?: string;
    recursive?: boolean;
    pollIntervalMs?: number;
    debounceMs?: number;
  }): Promise<H2ObserveFolderRes | null> => {
    const client = this.client;
    const handshakeInfo = this.snapshot.handshakeInfo;
    if (!client || !client.sessionId) return null;
    if (handshakeInfo?.capabilities?.observeFolders === false) return null;

    const effectiveDriveRoot = Boolean(driveRoot ?? handshakeInfo?.driveRootActive);
    try {
      const res = await client.observeFolder({
        provider,
        driveRoot: effectiveDriveRoot,
        relativePath,
        folderId,
        recursive,
        pollIntervalMs,
        debounceMs,
      });
      if (this.client !== client) return null;
      if (res.success && res.observationId) {
        const filtered = this.snapshot.activeObservations.filter(
          o => o.observationId !== res.observationId
        );
        this.patchSnapshot({
          activeObservations: [
            ...filtered,
            {
              observationId: res.observationId,
              targetType: 'folder',
              provider: res.provider || provider || 'cloud',
              relativePath: res.relativePath ?? relativePath,
              driveRoot: effectiveDriveRoot,
              folderId: res.folderId ?? folderId,
              recursive: res.recursive ?? recursive,
              watchQuality: res.watchQuality,
              pollIntervalMs: res.pollIntervalMs,
              debounceMs: res.debounceMs,
              startedAt: new Date().toLocaleTimeString(),
            },
          ],
        });
      }
      return res;
    } catch (err) {
      this.logger.log(
        'event',
        'H2_OBSERVE_FOLDER_ERROR',
        { provider, relativePath, error: getErrorMessage(err, 'Failed to observe folder') },
        'error',
        undefined,
        client.sessionId
      );
      return null;
    }
  };

  /** Type 13a/13b: Stop one observation by ID or all observations for this session */
  public unobserveCloud = async (
    observationIdOrOptions: string | { observationId?: string; all?: boolean } = { all: true }
  ): Promise<H2UnobserveRes | null> => {
    const targetId =
      typeof observationIdOrOptions === 'string'
        ? observationIdOrOptions
        : observationIdOrOptions.observationId;
    const clearAll =
      typeof observationIdOrOptions !== 'string' && Boolean(observationIdOrOptions.all);

    this.patchSnapshot({
      activeObservations:
        clearAll || !targetId
          ? []
          : this.snapshot.activeObservations.filter(o => o.observationId !== targetId),
    });

    const client = this.client;
    if (!client || !client.sessionId) return null;

    try {
      return await client.unobserve(observationIdOrOptions);
    } catch {
      return null;
    }
  };

  /** Clears any displayed connection error banner */
  public dismissConnectionError = (): void => {
    if (this.snapshot.connectionError === null && this.snapshot.connectionReasonCode === null) {
      return;
    }
    this.patchSnapshot({
      connectionError: null,
      connectionReasonCode: null,
    });
  };

  /** Clears the interaction debugger log ring buffer */
  public clearLogs = (): void => {
    this.logger.clear();
  };
}
