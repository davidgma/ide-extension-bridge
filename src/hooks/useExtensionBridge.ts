/**
 * React hook managing the Clockie H2 Bridge Protocol v1.6 (H2_CLOUD_BRIDGE) lifecycle:
 * 1. Zero-URL Session Binding: never reads or writes #h2Session or ?h2Session in window.location;
 *    stores active sessionId strictly in per-tab window.sessionStorage ("h2_bridge_session_id").
 * 2. Strict v1.6 Startup (H2_CONNECT_REQ / H2_CONNECT_RES): sends protocolVersion: "1.6",
 *    supportedVersions: ["1.6"], and previousSessionId from sessionStorage; handles launched & direct modes.
 * 3. Custom "Monarch IDE" Shortcut Launch: when launched on pcloud file "Monarch IDE", immediately opens
 *    a new untitled file and fetches pcloud driveRoot asynchronously in the background.
 * 4. Multi-drive & driveRoot switching (switchDriveRoot / requestWorkspaceTree / listFolder).
 * 5. Lightweight stat (statCloudFile), lazy / concurrent text & binary Base64 reads (32 MB guard).
 * 6. Optimistic concurrency via normalized revision / expectedRevision with CONFLICT reporting.
 * 7. Real-time file & folder observation (H2_OBSERVE_FILE / H2_OBSERVE_FOLDER / H2_UNOBSERVE)
 *    with unsolicited push events (H2_FILE_CHANGED_EVENT / H2_FOLDER_CHANGED_EVENT) and echo suppression.
 * 8. Clean teardown on pagehide and explicit disconnect (H2_UNOBSERVE_REQ + H2_DISCONNECT_REQ).
 * 9. Chrome Omnibox Prerendering Guard (defers H2_CONNECT_REQ until document.prerendering === false
 *    and treats reasonCode: "PRERENDERING" as transient) plus direct-mode SESSION_EXPIRED auto-recovery.
 *
 * Official Documentation:
 * - React Hooks: https://react.dev/reference/react
 * - Window.postMessage: https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage
 * - Window.sessionStorage: https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage
 * - Document.prerendering / prerenderingchange: https://developer.mozilla.org/en-US/docs/Web/API/Document/prerendering
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  CloudFile,
  CloudProvider,
  ExtensionStatus,
  ExtensionHandshakeInfo,
  BridgeMessage,
  DispatchTargetInfo,
  H2DriveStatus,
  H2ActiveObservation,
  DirectStartupDriveMode,
} from '../types/ide';
import {
  H2_PROTOCOL,
  H2_PROTOCOL_VERSION,
  H2_SESSION_STORAGE_KEY,
  H2_DEFAULT_MAX_PAYLOAD_BYTES,
  H2BridgeClient,
  H2BridgeError,
  H2WorkspaceTree,
  H2StatFileRes,
  H2SaveFileRes,
  H2DeleteFileRes,
  H2CreateFolderRes,
  H2DeleteFolderRes,
  H2MoveFileRes,
  H2MoveFolderRes,
  H2ObserveFileRes,
  H2ObserveFolderRes,
  H2UnobserveRes,
  H2FileChangedEvent,
  H2FolderChangedEvent,
} from '../utils/h2BridgeClient';
import {
  inferMimeType,
  isKnownBinaryExtension,
  shouldRequestBase64,
  formatFileSize,
} from '../utils/fileSystem';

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

/** Helper to estimate raw payload byte size for utf-8 text or base64 binary strings */
function estimatePayloadBytes(content: string, encoding: 'utf-8' | 'base64'): number {
  if (!content) return 0;
  if (encoding === 'base64') {
    const clean = content.replace(/\s+/g, '').replace(/=+$/, '');
    return Math.floor((clean.length * 3) / 4);
  }
  return new Blob([content]).size;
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

interface UseExtensionBridgeProps {
  onWorkspaceTreeLoaded?: (
    files: CloudFile[],
    provider: CloudProvider,
    rootName: string,
    primaryRelativePath: string,
    launchedItemType: 'folder' | 'file' | 'workspace'
  ) => void;
  onMonarchShortcutLaunched?: (info: { provider: CloudProvider }) => void;
  onFolderChildrenLoaded?: (
    basePath: string,
    provider: CloudProvider,
    childrenItems: CloudFile[]
  ) => void;
  onFolderChildrenLoadError?: (basePath: string, error: string) => void;
  onFileContentLoaded?: (relativePath: string, updatedFields: Partial<CloudFile>) => void;
  onFileContentLoadError?: (relativePath: string, error: string) => void;
  onFileSaveConfirmed?: (localId: string, res: H2SaveFileRes, savedContent: string) => void;
  onFileSaveError?: (localId: string, error: string) => void;
  onFileSaveConflict?: (info: H2SaveConflictInfo) => void;
  onFileChangedEvent?: (event: H2FileChangedEvent, meta: { isSelfOrigin: boolean }) => void;
  onFolderChangedEvent?: (event: H2FolderChangedEvent, meta: { isSelfOrigin: boolean }) => void;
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

/** Converts H2_WORKSPACE_TREE / H2_LIST_FOLDER_RES items into Monarch IDE CloudFile records */
function mapTreePayloadToCloudFiles(
  treeMsg: H2WorkspaceTree,
  driveRootFlag = false
): CloudFile[] {
  const defaultProvider = treeMsg.provider || 'cloud';
  const effectiveDriveRoot = treeMsg.driveRoot ?? driveRootFlag;
  const folderItems: CloudFile[] = [];
  const fileItems: CloudFile[] = [];
  const seenKeys = new Set<string>();

  const pushFolder = (folder: any, fallbackProvider: string) => {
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

  const pushFile = (file: any, fallbackProvider: string) => {
    const provider = file.provider || fallbackProvider;
    const key = `file:${provider}:${file.relativePath}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);

    const isBin =
      file.contentType === 'binary' ||
      file.encoding === 'base64' ||
      isKnownBinaryExtension(file.name);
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
      mimeType: file.mimeType || inferMimeType(file.name),
      contentType: file.contentType,
      encoding: file.encoding,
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
          drivePayload.folders.forEach((f: any) => pushFolder(f, driveKey));
        }
        if (Array.isArray(drivePayload.files)) {
          drivePayload.files.forEach((f: any) => pushFile(f, driveKey));
        }
      }
    }
  }

  return [...folderItems, ...fileItems];
}

export function useExtensionBridge({
  onWorkspaceTreeLoaded,
  onMonarchShortcutLaunched,
  onFolderChildrenLoaded,
  onFolderChildrenLoadError,
  onFileContentLoaded,
  onFileContentLoadError,
  onFileSaveConfirmed,
  onFileSaveError,
  onFileSaveConflict,
  onFileChangedEvent,
  onFolderChangedEvent,
  onItemDeleted,
  onItemDeleteError,
  onFolderCreated,
  onFolderCreateError,
  onItemMoved,
  onItemMoveError,
  directStartupDriveMode = 'all',
  directStartupDrive = '',
  onDrivesDiscovered,
  onStartupSkippedNotice,
}: UseExtensionBridgeProps = {}) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [extensionStatus, setExtensionStatus] = useState<ExtensionStatus>('disconnected');
  const [handshakeInfo, setHandshakeInfo] = useState<ExtensionHandshakeInfo | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [connectionReasonCode, setConnectionReasonCode] = useState<string | null>(null);
  const [messagesLog, setMessagesLog] = useState<BridgeMessage[]>([]);
  const [activeObservations, setActiveObservations] = useState<H2ActiveObservation[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  const clientRef = useRef<H2BridgeClient | null>(null);
  const hasBootedRef = useRef(false);
  const manuallyDisconnectedRef = useRef(false);
  const refusedReasonRef = useRef<string | null>(null);
  const statusRef = useRef<ExtensionStatus>('disconnected');
  const savingIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    statusRef.current = extensionStatus;
  }, [extensionStatus]);

  // Stable refs for parent callbacks
  const onWorkspaceTreeLoadedRef = useRef(onWorkspaceTreeLoaded);
  const onMonarchShortcutLaunchedRef = useRef(onMonarchShortcutLaunched);
  const onFolderChildrenLoadedRef = useRef(onFolderChildrenLoaded);
  const onFolderChildrenLoadErrorRef = useRef(onFolderChildrenLoadError);
  const onFileContentLoadedRef = useRef(onFileContentLoaded);
  const onFileContentLoadErrorRef = useRef(onFileContentLoadError);
  const onFileSaveConfirmedRef = useRef(onFileSaveConfirmed);
  const onFileSaveErrorRef = useRef(onFileSaveError);
  const onFileSaveConflictRef = useRef(onFileSaveConflict);
  const onFileChangedEventRef = useRef(onFileChangedEvent);
  const onFolderChangedEventRef = useRef(onFolderChangedEvent);
  const onItemDeletedRef = useRef(onItemDeleted);
  const onItemDeleteErrorRef = useRef(onItemDeleteError);
  const onFolderCreatedRef = useRef(onFolderCreated);
  const onFolderCreateErrorRef = useRef(onFolderCreateError);
  const onItemMovedRef = useRef(onItemMoved);
  const onItemMoveErrorRef = useRef(onItemMoveError);
  const directStartupDriveModeRef = useRef<DirectStartupDriveMode>(directStartupDriveMode);
  const directStartupDriveRef = useRef<string>(directStartupDrive);
  const onDrivesDiscoveredRef = useRef(onDrivesDiscovered);
  const onStartupSkippedNoticeRef = useRef(onStartupSkippedNotice);

  useEffect(() => {
    onWorkspaceTreeLoadedRef.current = onWorkspaceTreeLoaded;
  }, [onWorkspaceTreeLoaded]);

  useEffect(() => {
    onMonarchShortcutLaunchedRef.current = onMonarchShortcutLaunched;
  }, [onMonarchShortcutLaunched]);

  useEffect(() => {
    onFolderChildrenLoadedRef.current = onFolderChildrenLoaded;
  }, [onFolderChildrenLoaded]);

  useEffect(() => {
    onFolderChildrenLoadErrorRef.current = onFolderChildrenLoadError;
  }, [onFolderChildrenLoadError]);

  useEffect(() => {
    onFileContentLoadedRef.current = onFileContentLoaded;
  }, [onFileContentLoaded]);

  useEffect(() => {
    onFileContentLoadErrorRef.current = onFileContentLoadError;
  }, [onFileContentLoadError]);

  useEffect(() => {
    onFileSaveConfirmedRef.current = onFileSaveConfirmed;
  }, [onFileSaveConfirmed]);

  useEffect(() => {
    onFileSaveErrorRef.current = onFileSaveError;
  }, [onFileSaveError]);

  useEffect(() => {
    onFileSaveConflictRef.current = onFileSaveConflict;
  }, [onFileSaveConflict]);

  useEffect(() => {
    onFileChangedEventRef.current = onFileChangedEvent;
  }, [onFileChangedEvent]);

  useEffect(() => {
    onFolderChangedEventRef.current = onFolderChangedEvent;
  }, [onFolderChangedEvent]);

  useEffect(() => {
    onItemDeletedRef.current = onItemDeleted;
  }, [onItemDeleted]);

  useEffect(() => {
    onItemDeleteErrorRef.current = onItemDeleteError;
  }, [onItemDeleteError]);

  useEffect(() => {
    onFolderCreatedRef.current = onFolderCreated;
  }, [onFolderCreated]);

  useEffect(() => {
    onFolderCreateErrorRef.current = onFolderCreateError;
  }, [onFolderCreateError]);

  useEffect(() => {
    onItemMovedRef.current = onItemMoved;
  }, [onItemMoved]);

  useEffect(() => {
    onItemMoveErrorRef.current = onItemMoveError;
  }, [onItemMoveError]);

  useEffect(() => {
    directStartupDriveModeRef.current = directStartupDriveMode;
  }, [directStartupDriveMode]);

  useEffect(() => {
    directStartupDriveRef.current = directStartupDrive;
  }, [directStartupDrive]);

  useEffect(() => {
    onDrivesDiscoveredRef.current = onDrivesDiscovered;
  }, [onDrivesDiscovered]);

  useEffect(() => {
    onStartupSkippedNoticeRef.current = onStartupSkippedNotice;
  }, [onStartupSkippedNotice]);

  const getDispatchInfo = useCallback((activeSid: string | null): DispatchTargetInfo => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://ide.freshfood.rocks';
    const url = typeof window !== 'undefined' ? window.location.href : 'https://ide.freshfood.rocks/';
    const host = typeof window !== 'undefined' ? window.location.host : 'ide.freshfood.rocks';
    const protocol = typeof window !== 'undefined' ? window.location.protocol : 'https:';
    const port =
      typeof window !== 'undefined'
        ? window.location.port || (protocol === 'https:' ? '443' : '80')
        : '443';

    return {
      url,
      origin,
      host,
      protocol,
      port,
      postMessageTarget: `window.postMessage(envelope, '${origin}')`,
      sessionId: activeSid,
    };
  }, []);

  const logMessage = useCallback(
    (
      direction: 'incoming' | 'outgoing' | 'event',
      type: string,
      payload: any,
      status: 'sent' | 'received' | 'error' | 'timeout' = 'sent',
      roundtripMs?: number,
      activeSid: string | null = null
    ) => {
      const now = new Date();
      const formattedTime = `${now.toLocaleTimeString([], { hour12: false })}.${String(
        now.getMilliseconds()
      ).padStart(3, '0')}`;

      const entry: BridgeMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        direction,
        type,
        requestId: payload?.requestId,
        sessionId: payload?.sessionId || activeSid,
        channel: direction === 'event' ? 'system' : 'postMessage',
        payload,
        status,
        roundtripMs,
        timestamp: Date.now(),
        formattedTime,
        dispatchInfo: getDispatchInfo(payload?.sessionId || activeSid),
      };

      setMessagesLog(prev => [entry, ...prev.slice(0, 199)]);
      return entry;
    },
    [getDispatchInfo]
  );

  const logMessageRef = useRef(logMessage);
  useEffect(() => {
    logMessageRef.current = logMessage;
  }, [logMessage]);

  const applyTreeResult = useCallback(
    (
      treeMsg: H2WorkspaceTree,
      options?: {
        isIncremental?: boolean;
        driveRoot?: boolean;
        fallbackProvider?: CloudProvider;
        fallbackRootName?: string;
        primaryRelativePathOverride?: string;
        launchedItemTypeOverride?: 'folder' | 'file' | 'workspace';
      }
    ) => {
      const isIncremental = Boolean(options?.isIncremental);
      const driveRootFlag = treeMsg.driveRoot ?? Boolean(options?.driveRoot);

      if (!treeMsg.success) {
        logMessageRef.current(
          'event',
          'H2_WORKSPACE_TREE_ERROR',
          { error: treeMsg.error || 'Workspace tree load failed', requestId: treeMsg.requestId },
          'error',
          undefined,
          treeMsg.sessionId
        );
        return;
      }

      const provider = treeMsg.provider || options?.fallbackProvider || 'cloud';
      const rootName = treeMsg.rootName || options?.fallbackRootName || 'Cloud Workspace';
      const launchedItemType =
        options?.launchedItemTypeOverride || treeMsg.launchedItemType || 'folder';
      const primaryRelativePath =
        options?.primaryRelativePathOverride ?? treeMsg.primaryRelativePath ?? '';

      const mappedItems = mapTreePayloadToCloudFiles(treeMsg, driveRootFlag);

      // If launched on a single file and tree response didn't include it explicitly, synthesize metadata so it opens & lazy-reads
      if (
        !isIncremental &&
        launchedItemType === 'file' &&
        primaryRelativePath &&
        !mappedItems.some(it => !it.isDirectory && it.path === primaryRelativePath)
      ) {
        const cleanRel = primaryRelativePath.replace(/^\/+|\/+$/g, '');
        const parts = cleanRel.split('/');
        const filename = parts[parts.length - 1] || cleanRel;
        mappedItems.push({
          id: `h2-${provider}-${cleanRel}`,
          name: filename,
          path: cleanRel,
          parentRelativePath: parts.slice(0, -1).join('/'),
          content: '',
          contentLoaded: false,
          isLoadingContent: false,
          driveRoot: driveRootFlag,
          isDirectory: false,
          cloudProvider: provider,
          mimeType: inferMimeType(filename),
          isDirty: false,
        });
      }

      let driveStatuses: Record<string, H2DriveStatus> | undefined;
      if (treeMsg.drives && typeof treeMsg.drives === 'object') {
        const candidate: Record<string, H2DriveStatus> = {};
        for (const [k, v] of Object.entries(treeMsg.drives)) {
          if (v && typeof v === 'object' && typeof v.connected === 'boolean') {
            candidate[k] = { connected: v.connected, visible: Boolean(v.visible) };
          }
        }
        if (Object.keys(candidate).length > 0) {
          driveStatuses = candidate;
          onDrivesDiscoveredRef.current?.(Object.keys(candidate));
        }
      }

      setHandshakeInfo(prev =>
        prev
          ? {
              ...prev,
              provider: isIncremental ? prev.provider : provider,
              rootName: isIncremental ? prev.rootName : rootName,
              rootFolderId: isIncremental ? prev.rootFolderId : treeMsg.rootFolderId || prev.rootFolderId,
              driveRootActive: isIncremental ? prev.driveRootActive : driveRootFlag,
              drives: driveStatuses || prev.drives,
              stats: isIncremental ? prev.stats : treeMsg.stats || prev.stats,
            }
          : prev
      );

      if (isIncremental) {
        onFolderChildrenLoadedRef.current?.(treeMsg.basePath || '', provider, mappedItems);
      } else {
        onWorkspaceTreeLoadedRef.current?.(
          mappedItems,
          provider,
          rootName,
          primaryRelativePath,
          launchedItemType
        );
      }
    },
    []
  );

  /** Type 16a/16b: Unobserve active watchers + explicit disconnect + sessionStorage cleanup */
  const stopBridge = useCallback(async () => {
    manuallyDisconnectedRef.current = true;
    const activeSid = clientRef.current?.sessionId || sessionId;
    if (clientRef.current) {
      await clientRef.current.unobserve({ all: true }).catch(() => {});
      await clientRef.current.disconnect();
      clientRef.current = null;
    } else {
      try {
        window.sessionStorage.removeItem(H2_SESSION_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    }
    setActiveObservations([]);
    statusRef.current = 'disconnected';
    setExtensionStatus('disconnected');
    setHandshakeInfo(null);
    setSessionId(null);
    logMessageRef.current(
      'event',
      'H2_SYSTEM_EVENT',
      { message: 'Extension bridge session closed (H2_UNOBSERVE_REQ + H2_DISCONNECT_REQ)' },
      'sent',
      undefined,
      activeSid
    );
  }, [sessionId]);

  /** Type 2a: Request workspace tree (supports driveRoot switching and depth limits) */
  const requestWorkspaceTree = useCallback(
    async ({
      provider,
      driveRoot = false,
      basePath,
      baseFolderId,
      maxDepth = 2,
      primaryRelativePathOverride,
      launchedItemTypeOverride,
      fallbackRootName,
    }: {
      provider?: CloudProvider;
      driveRoot?: boolean;
      basePath?: string;
      baseFolderId?: string;
      maxDepth?: number;
      primaryRelativePathOverride?: string;
      launchedItemTypeOverride?: 'folder' | 'file' | 'workspace';
      fallbackRootName?: string;
    } = {}) => {
      const client = clientRef.current;
      if (!client || !client.sessionId) return;

      try {
        const res = await client.requestTree({
          provider,
          driveRoot,
          basePath,
          baseFolderId,
          maxDepth,
        });
        applyTreeResult(res, {
          isIncremental: Boolean(basePath),
          driveRoot,
          fallbackProvider: provider,
          fallbackRootName,
          primaryRelativePathOverride,
          launchedItemTypeOverride,
        });
      } catch (err: any) {
        const errorMessage = err?.message || 'Tree request failed';
        logMessageRef.current(
          'event',
          'H2_WORKSPACE_TREE_ERROR',
          { provider, driveRoot, basePath, error: errorMessage },
          'error',
          undefined,
          client.sessionId
        );
        // Surface a brief toast only when the request still fails (including after any auto-recovery retry)
        onStartupSkippedNoticeRef.current?.(`Could not load drive tree: ${errorMessage}`);
      }
    },
    [applyTreeResult]
  );

  /** Switch to full root of any connected drive (driveRoot: true) */
  const switchDriveRoot = useCallback(
    async (provider: CloudProvider, maxDepth = 2) => {
      await requestWorkspaceTree({
        provider,
        driveRoot: true,
        maxDepth,
        fallbackRootName: provider === 'all' ? 'All Connected Drives' : `${provider} Root`,
      });
    },
    [requestWorkspaceTree]
  );

  /** Unified v1.6 connection via H2_CONNECT_REQ */
  const startBridge = useCallback(
    async (options?: { silentTimeout?: boolean }) => {
      const silentTimeout = Boolean(options?.silentTimeout);
      manuallyDisconnectedRef.current = false;
      refusedReasonRef.current = null;

      if (clientRef.current) {
        clientRef.current.destroy();
        clientRef.current = null;
      }

      setActiveObservations([]);
      setConnectionError(null);
      setConnectionReasonCode(null);
      // Update statusRef synchronously so a same-tick H2_BRIDGE_READY cannot trigger a duplicate connect
      statusRef.current = 'connecting';
      setExtensionStatus('connecting');
      setSessionId(null);

      const client = new H2BridgeClient({
        onOutgoing: (type, envelope) => {
          logMessageRef.current(
            'outgoing',
            type,
            envelope,
            'sent',
            undefined,
            envelope.sessionId || clientRef.current?.sessionId || null
          );
        },
        onIncoming: (type, envelope, roundtripMs) => {
          const status = envelope?.success === false ? 'error' : 'received';
          logMessageRef.current(
            'incoming',
            type,
            envelope,
            status,
            roundtripMs,
            envelope?.sessionId || clientRef.current?.sessionId || null
          );
        },
        onTimeout: (type, requestId, errorMessage) => {
          logMessageRef.current(
            'event',
            `${type}_TIMEOUT`,
            { requestId, error: errorMessage, sessionId: clientRef.current?.sessionId || null },
            'timeout',
            undefined,
            clientRef.current?.sessionId || null
          );
        },
        onSessionRecovered: (res, expiredSessionId) => {
          // Silently sync React state with the freshly minted sessionId and record in Debugger
          if (res.sessionId) {
            statusRef.current = 'connected';
            setExtensionStatus('connected');
            setSessionId(res.sessionId);
            setHandshakeInfo(prev =>
              prev
                ? {
                    ...prev,
                    sessionId: res.sessionId!,
                    version: res.negotiatedVersion || prev.version,
                    accessMode: res.accessMode || prev.accessMode,
                    drives: res.drives || prev.drives,
                    capabilities: res.capabilities || prev.capabilities,
                    connectedAt: new Date().toLocaleTimeString(),
                  }
                : prev
            );
            logMessageRef.current(
              'event',
              'H2_SYSTEM_EVENT',
              {
                message:
                  'Recovered expired bridge session silently via H2_CONNECT_REQ and retried request.',
                expiredSessionId,
                newSessionId: res.sessionId,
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
        const isSelfOrigin = Boolean(
          evt.originSessionId && client.sessionId && evt.originSessionId === client.sessionId
        );
        onFileChangedEventRef.current?.(evt, { isSelfOrigin });
      });

      client.onFolderChanged(evt => {
        const isSelfOrigin = Boolean(
          evt.originSessionId && client.sessionId && evt.originSessionId === client.sessionId
        );
        onFolderChangedEventRef.current?.(evt, { isSelfOrigin });
      });

      clientRef.current = client;

      try {
        const startTs = performance.now();
        const res = await client.connect('FreshFood Rocks - Monarch IDE');
        const latencyMs = Math.round(performance.now() - startTs);

        if (res.success && res.sessionId) {
          if (res.drives && typeof res.drives === 'object') {
            const discoveredKeys = Object.keys(res.drives);
            if (discoveredKeys.length > 0) {
              onDrivesDiscoveredRef.current?.(discoveredKeys);
            }
          }

          const scope = res.launchedScope || null;
          const isDirectMode = res.sessionMode === 'direct' && !scope;
          const startupMode = directStartupDriveModeRef.current;
          const chosenDrive = directStartupDriveRef.current.trim();

          const effectiveProvider = scope?.provider || res.provider || 'all';
          const effectiveRootName = scope?.rootName || res.rootName || 'Cloud Workspace';
          const effectiveItemType = scope?.launchedItemType || res.launchedItemType || 'folder';
          const effectivePrimaryPath = scope?.primaryRelativePath ?? res.primaryRelativePath ?? '';
          const normalizedPrimaryPath = effectivePrimaryPath.replace(/^\/+|\/+$/g, '');

          // Custom shortcut launch: pcloud file "Monarch IDE" starts a fresh untitled editor
          // immediately while asynchronously loading the pcloud root tree in the background.
          const isMonarchShortcut =
            effectiveProvider === 'pcloud' &&
            effectiveItemType === 'file' &&
            normalizedPrimaryPath === 'Monarch IDE';

          const canLoadSingleDrive =
            Boolean(chosenDrive) &&
            chosenDrive !== 'all' &&
            (res.drives ? Boolean(res.drives[chosenDrive]?.connected) : true);

          const initialProvider = isMonarchShortcut
            ? 'pcloud'
            : isDirectMode && startupMode === 'single' && canLoadSingleDrive
              ? chosenDrive
              : effectiveProvider;
          const initialRootName = isMonarchShortcut
            ? 'pcloud Root'
            : isDirectMode && startupMode === 'none'
              ? 'Select a Cloud Drive'
              : isDirectMode && startupMode === 'single'
                ? canLoadSingleDrive
                  ? `${chosenDrive} Root`
                  : 'Select a Cloud Drive'
                : effectiveRootName;
          const initialDriveRootActive =
            isMonarchShortcut || (isDirectMode && startupMode === 'single' && canLoadSingleDrive);

          statusRef.current = 'connected';
          setExtensionStatus('connected');
          setSessionId(res.sessionId);
          setHandshakeInfo({
            name: 'Clockie H2 Extension',
            version: res.negotiatedVersion || H2_PROTOCOL_VERSION,
            sessionId: res.sessionId,
            sessionMode: res.sessionMode,
            accessMode: res.accessMode || 'readwrite',
            provider: initialProvider,
            rootName: initialRootName,
            rootFolderId: isMonarchShortcut ? undefined : scope?.rootFolderId,
            launchedItemType: isMonarchShortcut ? 'workspace' : effectiveItemType,
            primaryRelativePath: isMonarchShortcut ? '' : effectivePrimaryPath,
            launchedScope: isMonarchShortcut ? null : scope,
            driveRootActive: initialDriveRootActive,
            drives: res.drives,
            capabilities: res.capabilities,
            connectedAt: new Date().toLocaleTimeString(),
            latencyMs,
          });

          if (isMonarchShortcut) {
            logMessageRef.current(
              'event',
              'H2_SYSTEM_EVENT',
              {
                message:
                  'Monarch IDE shortcut detected on pcloud: opening new untitled file & loading pcloud root asynchronously.',
                provider: effectiveProvider,
                launchedItemType: effectiveItemType,
                primaryRelativePath: normalizedPrimaryPath,
              },
              'sent',
              undefined,
              res.sessionId
            );
            onMonarchShortcutLaunchedRef.current?.({ provider: 'pcloud' });
            void requestWorkspaceTree({
              provider: 'pcloud',
              driveRoot: true,
              maxDepth: 2,
              primaryRelativePathOverride: '',
              launchedItemTypeOverride: 'workspace',
              fallbackRootName: 'pcloud Root',
            });
          } else if (!isDirectMode || startupMode === 'all') {
            // Launched mode always honors Clockie H2 scope; direct 'all' mode loads all connected drives
            await requestWorkspaceTree({
              provider: effectiveProvider,
              driveRoot: false,
              maxDepth: 2,
              primaryRelativePathOverride: effectivePrimaryPath,
              launchedItemTypeOverride: effectiveItemType,
              fallbackRootName: effectiveRootName,
            });
          } else if (startupMode === 'single' && canLoadSingleDrive) {
            await requestWorkspaceTree({
              provider: chosenDrive,
              driveRoot: true,
              maxDepth: 2,
              primaryRelativePathOverride: effectivePrimaryPath,
              launchedItemTypeOverride: effectiveItemType,
              fallbackRootName: `${chosenDrive} Root`,
            });
          } else {
            const skipNotice =
              startupMode === 'none'
                ? 'Bridge connected — select a drive in Explorer to load files.'
                : chosenDrive
                  ? `Preferred startup drive "${chosenDrive}" is not connected — select a drive in Explorer.`
                  : 'No startup drive selected — choose a drive in Explorer to load files.';

            logMessageRef.current(
              'event',
              'H2_SYSTEM_EVENT',
              { message: skipNotice, directStartupDriveMode: startupMode, chosenDrive },
              'sent',
              undefined,
              res.sessionId
            );
            onStartupSkippedNoticeRef.current?.(skipNotice);
          }
        } else {
          statusRef.current = 'disconnected';
          setExtensionStatus('disconnected');
          setSessionId(null);
          // v1.6: PRERENDERING is transient while a speculative tab is hidden — don't lock out reconnect
          if (res.reasonCode === 'PRERENDERING') {
            hasBootedRef.current = false;
            return;
          }
          setConnectionError(res.error || 'Connection refused');
          setConnectionReasonCode(res.reasonCode || null);
          refusedReasonRef.current = res.reasonCode || 'REFUSED';
        }
      } catch (err: any) {
        const reasonCode = err instanceof H2BridgeError ? err.reasonCode : null;
        statusRef.current = 'disconnected';
        setExtensionStatus('disconnected');
        setSessionId(null);

        if (reasonCode === 'PRERENDERING') {
          hasBootedRef.current = false;
          return;
        }

        if (reasonCode === 'TIMEOUT' && silentTimeout) {
          return;
        }

        refusedReasonRef.current = reasonCode;
        setConnectionError(err?.message || 'Bridge connection failed');
        setConnectionReasonCode(reasonCode);

        logMessageRef.current(
          'event',
          'H2_CONNECT_REFUSED',
          { reasonCode, error: err?.message || 'Connection failed' },
          'error',
          undefined,
          null
        );
      }
    },
    [requestWorkspaceTree]
  );

  // Boot connect (deferred until Chrome prerendering activates) + H2_BRIDGE_READY + pagehide teardown
  useEffect(() => {
    const bootConnectOnce = () => {
      if (hasBootedRef.current) return;
      hasBootedRef.current = true;
      startBridge({ silentTimeout: true });
    };

    const handlePrerenderingChange = () => {
      if (!isDocumentPrerendering()) {
        bootConnectOnce();
      }
    };

    if (isDocumentPrerendering()) {
      // Wait until the user actually activates the prerendered tab (e.g. pressing Enter in Ctrl+T)
      // so Clockie H2 binds the session to the real visible tabId rather than a temporary prerender frame.
      document.addEventListener('prerenderingchange', handlePrerenderingChange, { once: true });
    } else {
      bootConnectOnce();
    }

    const handleReadyEvent = (event: MessageEvent) => {
      if (event.source !== window) return;
      if (isDocumentPrerendering()) return;
      const d = event.data;
      if (
        d &&
        typeof d === 'object' &&
        d.protocol === H2_PROTOCOL &&
        d.__h2FromExtension === true &&
        d.type === 'H2_BRIDGE_READY'
      ) {
        // If we aren't actively connected/connecting and extension wasn't explicitly refused or manually stopped, auto-connect
        if (
          statusRef.current === 'disconnected' &&
          !manuallyDisconnectedRef.current &&
          !refusedReasonRef.current
        ) {
          hasBootedRef.current = true;
          startBridge({ silentTimeout: true });
        }
      }
    };

    const handlePageHide = () => {
      // Tear down listeners/timers cleanly on refresh/close without wiping sessionStorage
      // so F5 reloads can still forward previousSessionId in H2_CONNECT_REQ.
      if (clientRef.current) {
        clientRef.current.destroy();
        clientRef.current = null;
      }
    };

    window.addEventListener('message', handleReadyEvent);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      document.removeEventListener('prerenderingchange', handlePrerenderingChange);
      window.removeEventListener('message', handleReadyEvent);
      window.removeEventListener('pagehide', handlePageHide);
      if (clientRef.current) {
        clientRef.current.destroy();
        clientRef.current = null;
      }
    };
  }, [startBridge]);

  /** Type 2b/2c: Lazily expand a folder whose childrenLoaded === false */
  const expandFolder = useCallback(
    async (folder: CloudFile, maxDepth = 1) => {
      const client = clientRef.current;
      if (!client) return;

      const useDriveRoot = Boolean(folder.driveRoot ?? handshakeInfo?.driveRootActive);
      try {
        const res = await client.listFolder({
          provider: folder.cloudProvider,
          driveRoot: useDriveRoot,
          basePath: folder.path,
          baseFolderId: folder.folderId,
          maxDepth,
        });
        applyTreeResult(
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
      } catch (err: any) {
        onFolderChildrenLoadErrorRef.current?.(
          folder.path,
          err?.message || 'Failed to expand folder'
        );
      }
    },
    [applyTreeResult, handshakeInfo?.driveRootActive]
  );

  /** Type 4: Lazy individual file content read (captures v1.6 revision & handles PAYLOAD_TOO_LARGE) */
  const readCloudFile = useCallback(
    async (file: CloudFile, encodingOverride?: 'utf-8' | 'base64') => {
      const client = clientRef.current;
      if (!client) return;

      const inferredEncoding: 'utf-8' | 'base64' =
        encodingOverride || (shouldRequestBase64(file) ? 'base64' : file.encoding || 'utf-8');
      const useDriveRoot = Boolean(file.driveRoot ?? handshakeInfo?.driveRootActive);

      try {
        const res = await client.readFile(
          file.path,
          file.cloudFileId,
          inferredEncoding,
          file.cloudProvider,
          useDriveRoot
        );
        const resolvedMime = res.mimeType || file.mimeType || inferMimeType(file.name);
        const isBinary =
          res.contentType === 'binary' ||
          res.encoding === 'base64' ||
          isKnownBinaryExtension(file.name);

        let binaryUrl: string | undefined;
        if (res.content && (res.encoding === 'base64' || res.contentType === 'binary')) {
          binaryUrl = res.content.startsWith('data:')
            ? res.content
            : `data:${resolvedMime || 'application/octet-stream'};base64,${res.content}`;
        }

        onFileContentLoadedRef.current?.(file.path, {
          cloudFileId: res.fileId || file.cloudFileId,
          parentId: res.parentFolderId || file.parentId,
          cloudProvider: res.provider || file.cloudProvider,
          name: res.filename || file.name,
          mimeType: resolvedMime,
          contentType: res.contentType,
          encoding: res.encoding,
          content: res.content ?? '',
          revision: res.revision ?? file.revision,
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
        });
      } catch (err: any) {
        if (err instanceof H2BridgeError && err.reasonCode === 'PAYLOAD_TOO_LARGE') {
          const maxBytes =
            err.maxPayloadBytes ??
            handshakeInfo?.capabilities?.maxPayloadBytes ??
            H2_DEFAULT_MAX_PAYLOAD_BYTES;
          const actualLabel = err.sizeBytes ? ` (${formatFileSize(err.sizeBytes)})` : '';
          onFileContentLoadErrorRef.current?.(
            file.path,
            `File exceeds the v1.6 bridge payload limit of ${formatFileSize(maxBytes)}${actualLabel}.`
          );
          return;
        }
        onFileContentLoadErrorRef.current?.(file.path, err?.message || 'Failed to read file');
      }
    },
    [handshakeInfo?.driveRootActive, handshakeInfo?.capabilities?.maxPayloadBytes]
  );

  /** Type 4 Concurrent Batch: Fetch multiple files simultaneously via Promise.all */
  const readMultipleCloudFiles = useCallback(
    async (filesToRead: CloudFile[]) => {
      const client = clientRef.current;
      if (!client || filesToRead.length === 0) return;

      const responses = await client.readFiles(
        filesToRead.map(f => ({
          relativePath: f.path,
          fileId: f.cloudFileId,
          encoding: shouldRequestBase64(f) ? 'base64' : f.encoding || 'utf-8',
          provider: f.cloudProvider,
          driveRoot: Boolean(f.driveRoot ?? handshakeInfo?.driveRootActive),
        }))
      );

      responses.forEach((res, idx) => {
        const orig = filesToRead[idx];
        const resolvedMime = res.mimeType || orig.mimeType || inferMimeType(orig.name);
        const isBinary =
          res.contentType === 'binary' ||
          res.encoding === 'base64' ||
          isKnownBinaryExtension(orig.name);
        let binaryUrl: string | undefined;
        if (res.content && (res.encoding === 'base64' || res.contentType === 'binary')) {
          binaryUrl = res.content.startsWith('data:')
            ? res.content
            : `data:${resolvedMime || 'application/octet-stream'};base64,${res.content}`;
        }

        onFileContentLoadedRef.current?.(res.relativePath || orig.path, {
          cloudFileId: res.fileId || orig.cloudFileId,
          parentId: res.parentFolderId || orig.parentId,
          cloudProvider: res.provider || orig.cloudProvider,
          name: res.filename || orig.name,
          mimeType: resolvedMime,
          contentType: res.contentType,
          encoding: res.encoding,
          content: res.content ?? '',
          revision: res.revision ?? orig.revision,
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
        });
      });
    },
    [handshakeInfo?.driveRootActive]
  );

  /**
   * Type 5: Save existing file or create new file/subdirectories.
   * Enforces v1.6 maxPayloadBytes guard, sends expectedRevision for optimistic concurrency,
   * and routes CONFLICT responses to onFileSaveConflict so the user can reload or force-overwrite.
   */
  const saveCloudFile = useCallback(
    async (
      file: CloudFile,
      options?: { ignoreRevision?: boolean; expectedRevisionOverride?: string }
    ) => {
      const client = clientRef.current;
      if (!client) {
        logMessageRef.current(
          'event',
          'H2_SYSTEM_EVENT',
          { message: `Skipped H2_SAVE_FILE_REQ for "${file.path}": no active H2 bridge session.` },
          'error'
        );
        onFileSaveErrorRef.current?.(file.id, 'Extension bridge is not connected');
        return;
      }

      if (handshakeInfo?.accessMode === 'readonly' || handshakeInfo?.capabilities?.save === false) {
        const reason = 'Workspace is in read-only mode (save disabled by extension policy)';
        logMessageRef.current('event', 'H2_SYSTEM_EVENT', { message: reason, path: file.path }, 'error');
        onFileSaveErrorRef.current?.(file.id, reason);
        return;
      }

      if (savingIdsRef.current.has(file.id)) {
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
      const maxBytes =
        handshakeInfo?.capabilities?.maxPayloadBytes ?? H2_DEFAULT_MAX_PAYLOAD_BYTES;
      const estimatedBytes = estimatePayloadBytes(contentToSend, encoding);
      if (estimatedBytes > maxBytes) {
        const reason = `File "${file.name}" (${formatFileSize(estimatedBytes)}) exceeds the bridge payload limit of ${formatFileSize(maxBytes)}.`;
        logMessageRef.current('event', 'H2_PAYLOAD_TOO_LARGE', { path: file.path, estimatedBytes, maxBytes }, 'error');
        onFileSaveErrorRef.current?.(file.id, reason);
        return;
      }

      const supportsExpectedRevision = handshakeInfo?.capabilities?.expectedRevision !== false;
      const expectedRevision =
        !options?.ignoreRevision && supportsExpectedRevision
          ? options?.expectedRevisionOverride ?? file.revision
          : undefined;

      savingIdsRef.current.add(file.id);
      setIsSaving(true);
      try {
        const res = await client.saveFile({
          provider: file.cloudProvider,
          driveRoot: Boolean(file.driveRoot ?? handshakeInfo?.driveRootActive),
          relativePath: file.path,
          fileId: file.cloudFileId,
          mimeType: file.mimeType || inferMimeType(file.name),
          contentType: isBinary ? 'binary' : 'text',
          encoding,
          content: contentToSend,
          expectedRevision,
        });

        onFileSaveConfirmedRef.current?.(file.id, res, contentToSend);
      } catch (err: any) {
        if (err instanceof H2BridgeError && err.reasonCode === 'CONFLICT') {
          onFileSaveConflictRef.current?.({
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
          onFileSaveErrorRef.current?.(
            file.id,
            `Save rejected: payload exceeds bridge limit of ${formatFileSize(limit)}.`
          );
          return;
        }
        onFileSaveErrorRef.current?.(file.id, err?.message || 'Save failed');
      } finally {
        savingIdsRef.current.delete(file.id);
        setIsSaving(savingIdsRef.current.size > 0);
      }
    },
    [handshakeInfo]
  );

  const saveAllCloudFiles = useCallback(
    async (dirtyFiles: CloudFile[]) => {
      if (!clientRef.current || dirtyFiles.length === 0) return;
      setIsSaving(true);
      try {
        for (const f of dirtyFiles) {
          await saveCloudFile(f);
        }
      } finally {
        setIsSaving(false);
      }
    },
    [saveCloudFile]
  );

  /** Type 7/8 & 11/12: Delete file (H2_DELETE_FILE_REQ) or folder (H2_DELETE_FOLDER_REQ) */
  const deleteCloudItem = useCallback(
    async ({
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
    }) => {
      const client = clientRef.current;
      if (!client) {
        onItemDeleteErrorRef.current?.(relativePath, 'Extension bridge is not connected');
        return false;
      }

      if (handshakeInfo?.accessMode === 'readonly') {
        onItemDeleteErrorRef.current?.(
          relativePath,
          'Workspace is in read-only mode (delete disabled by extension policy)'
        );
        return false;
      }

      if (
        (itemType === 'folder' && handshakeInfo?.capabilities?.deleteFolders === false) ||
        (itemType === 'file' && handshakeInfo?.capabilities?.deleteFiles === false)
      ) {
        onItemDeleteErrorRef.current?.(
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

        onItemDeletedRef.current?.(itemType, res.relativePath || relativePath, res);
        return true;
      } catch (err: any) {
        onItemDeleteErrorRef.current?.(relativePath, err?.message || 'Delete failed');
        return false;
      }
    },
    [handshakeInfo]
  );

  /** Type 9/10: Create folder(s) via H2_CREATE_FOLDER_REQ */
  const createCloudFolder = useCallback(
    async ({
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
    }) => {
      const effectiveDriveRoot = Boolean(driveRoot ?? handshakeInfo?.driveRootActive);
      const client = clientRef.current;
      if (!client) {
        onFolderCreateErrorRef.current?.(relativePath, 'Extension bridge is not connected');
        return false;
      }

      if (
        handshakeInfo?.accessMode === 'readonly' ||
        handshakeInfo?.capabilities?.createFolders === false
      ) {
        onFolderCreateErrorRef.current?.(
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
        onFolderCreatedRef.current?.(res, {
          provider: res.provider || provider,
          driveRoot: effectiveDriveRoot,
          relativePath: res.relativePath || relativePath,
        });
        return true;
      } catch (err: any) {
        onFolderCreateErrorRef.current?.(
          relativePath,
          err?.message || 'Failed to create cloud folder'
        );
        return false;
      }
    },
    [handshakeInfo]
  );

  /** Type 13/14 & 15/16: Same-drive native move or rename via H2_MOVE_FILE_REQ / H2_MOVE_FOLDER_REQ */
  const moveCloudItem = useCallback(
    async ({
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
    }) => {
      const effectiveDriveRoot = Boolean(driveRoot ?? handshakeInfo?.driveRootActive);
      const itemId = itemType === 'folder' ? folderId : fileId;
      const client = clientRef.current;

      const emitMoveError = (error: string, reasonCode: string | null = null) => {
        onItemMoveErrorRef.current?.({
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

      const cleanTarget = targetRelativePath.replace(/^\/+|\/+$/g, '');
      const targetLastSlash = cleanTarget.lastIndexOf('/');
      const targetParentPath = targetLastSlash >= 0 ? cleanTarget.slice(0, targetLastSlash) : '';
      const newName = targetLastSlash >= 0 ? cleanTarget.slice(targetLastSlash + 1) : cleanTarget;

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

        const resolvedNewPath = (
          res.relativePath ||
          res.targetRelativePath ||
          cleanTarget
        ).replace(/^\/+|\/+$/g, '');

        onItemMovedRef.current?.(
          itemType,
          res.provider || provider,
          relativePath,
          resolvedNewPath,
          res
        );
        return true;
      } catch (err: any) {
        emitMoveError(
          err?.message || 'Move failed',
          err instanceof H2BridgeError ? err.reasonCode : null
        );
        return false;
      }
    },
    [handshakeInfo]
  );

  /**
   * Isolated Type 2b/2c folder listing for Preferences Export/Import modals.
   * Uses driveRoot: true directly against H2BridgeClient without mutating workspace tree state.
   */
  const listDriveEntries = useCallback(
    async ({
      provider,
      basePath = '',
      baseFolderId,
      maxDepth = 1,
    }: {
      provider: CloudProvider;
      basePath?: string;
      baseFolderId?: string;
      maxDepth?: number;
    }) => {
      const client = clientRef.current;
      if (!client || !client.sessionId) {
        throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
      }

      const cleanBasePath = basePath.replace(/^\/+|\/+$/g, '');
      const res = await client.listFolder({
        provider,
        driveRoot: true,
        basePath: cleanBasePath || undefined,
        baseFolderId,
        maxDepth,
      });

      const folders = [...(res.folders || [])];
      const filesList = [...(res.files || [])];

      // Support responses that group entries under res.drives[provider]
      if (res.drives && typeof res.drives === 'object') {
        const driveBucket = res.drives[provider];
        if (driveBucket && typeof driveBucket === 'object') {
          if (Array.isArray(driveBucket.folders)) folders.push(...driveBucket.folders);
          if (Array.isArray(driveBucket.files)) filesList.push(...driveBucket.files);
        }
      }

      return {
        provider: res.provider || provider,
        basePath: res.basePath ?? cleanBasePath,
        rootName: res.rootName,
        folders,
        files: filesList,
        drives: res.drives,
      };
    },
    []
  );

  /**
   * Isolated Type 3/4 file read for importing preferences JSON from any connected drive.
   */
  const readRawCloudFile = useCallback(
    async ({
      provider,
      relativePath,
      fileId,
    }: {
      provider: CloudProvider;
      relativePath: string;
      fileId?: string;
    }) => {
      const client = clientRef.current;
      if (!client || !client.sessionId) {
        throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
      }
      return client.readFile(relativePath, fileId, 'utf-8', provider, true);
    },
    []
  );

  /**
   * Isolated Type 5/6 file save for exporting preferences JSON to any connected drive.
   */
  const saveRawCloudFile = useCallback(
    async ({
      provider,
      relativePath,
      fileId,
      content,
    }: {
      provider: CloudProvider;
      relativePath: string;
      fileId?: string;
      content: string;
    }) => {
      const client = clientRef.current;
      if (!client || !client.sessionId) {
        throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
      }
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
    },
    [handshakeInfo]
  );

  /**
   * Promise-returning Type 5 save for File -> Save As... across any connected drive/folder.
   * Supports v1.6 expectedRevision (e.g. "NONE" for create-only) and payload size validation.
   */
  const saveAsCloudFile = useCallback(
    async ({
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
    }) => {
      const client = clientRef.current;
      if (!client || !client.sessionId) {
        throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
      }
      if (handshakeInfo?.accessMode === 'readonly' || handshakeInfo?.capabilities?.save === false) {
        throw new H2BridgeError(
          'Workspace is in read-only mode (saving disabled by extension policy)',
          'READ_ONLY'
        );
      }

      const maxBytes =
        handshakeInfo?.capabilities?.maxPayloadBytes ?? H2_DEFAULT_MAX_PAYLOAD_BYTES;
      const estimatedBytes = estimatePayloadBytes(content, encoding);
      if (estimatedBytes > maxBytes) {
        throw new H2BridgeError(
          `File (${formatFileSize(estimatedBytes)}) exceeds the bridge payload limit of ${formatFileSize(maxBytes)}.`,
          'PAYLOAD_TOO_LARGE',
          { maxPayloadBytes: maxBytes, sizeBytes: estimatedBytes }
        );
      }

      setIsSaving(true);
      try {
        return await client.saveFile({
          provider,
          driveRoot,
          relativePath,
          fileId: existingFileId,
          mimeType: mimeType || inferMimeType(relativePath),
          contentType,
          encoding,
          content,
          expectedRevision,
        });
      } finally {
        setIsSaving(savingIdsRef.current.size > 0);
      }
    },
    [handshakeInfo]
  );

  /**
   * Promise-returning Type 7 folder creation for modal pickers (e.g. Save As... -> New Folder).
   */
  const createRawCloudFolder = useCallback(
    async ({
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
    }) => {
      const client = clientRef.current;
      if (!client || !client.sessionId) {
        throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
      }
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
    },
    [handshakeInfo]
  );

  /** Type 3: Lightweight metadata + revision stat without downloading bytes */
  const statCloudFile = useCallback(
    async ({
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
      const client = clientRef.current;
      if (!client || !client.sessionId) {
        throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
      }
      return client.statFile({
        provider,
        driveRoot: Boolean(driveRoot ?? handshakeInfo?.driveRootActive),
        relativePath,
        fileId,
      });
    },
    [handshakeInfo?.driveRootActive]
  );

  /** Type 4 Binary Helper (v1.6): Fetch binary file (e.g. SQLite DB) as Base64 -> Uint8Array */
  const readBinaryCloudFile = useCallback(
    async ({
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
      const client = clientRef.current;
      if (!client || !client.sessionId) {
        throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
      }
      return client.readBinaryFile({
        provider,
        driveRoot: Boolean(driveRoot ?? handshakeInfo?.driveRootActive),
        relativePath,
        fileId,
      });
    },
    [handshakeInfo?.driveRootActive]
  );

  /** Type 5 Binary Helper (v1.6): Save Uint8Array bytes as Base64 with optional expectedRevision */
  const saveBinaryCloudFile = useCallback(
    async ({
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
      const client = clientRef.current;
      if (!client || !client.sessionId) {
        throw new H2BridgeError('Extension bridge is not connected', 'NOT_CONNECTED');
      }
      if (handshakeInfo?.accessMode === 'readonly' || handshakeInfo?.capabilities?.save === false) {
        throw new H2BridgeError(
          'Workspace is in read-only mode (saving disabled by extension policy)',
          'READ_ONLY'
        );
      }
      const maxBytes =
        handshakeInfo?.capabilities?.maxPayloadBytes ?? H2_DEFAULT_MAX_PAYLOAD_BYTES;
      if (bytes.byteLength > maxBytes) {
        throw new H2BridgeError(
          `Binary payload (${formatFileSize(bytes.byteLength)}) exceeds bridge limit of ${formatFileSize(maxBytes)}.`,
          'PAYLOAD_TOO_LARGE',
          { maxPayloadBytes: maxBytes, sizeBytes: bytes.byteLength }
        );
      }
      return client.saveBinaryFile({
        provider,
        driveRoot: Boolean(driveRoot ?? handshakeInfo?.driveRootActive),
        relativePath,
        fileId,
        mimeType: mimeType || inferMimeType(relativePath),
        bytes,
        expectedRevision,
      });
    },
    [handshakeInfo]
  );

  /** Type 11a/11b: Subscribe to live change events for a single cloud file */
  const observeCloudFile = useCallback(
    async ({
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
      const client = clientRef.current;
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
        if (res.success && res.observationId) {
          setActiveObservations(prev => {
            const filtered = prev.filter(o => o.observationId !== res.observationId);
            return [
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
            ];
          });
        }
        return res;
      } catch (err: any) {
        logMessageRef.current(
          'event',
          'H2_OBSERVE_FILE_ERROR',
          { provider, relativePath, error: err?.message || 'Failed to observe file' },
          'error',
          undefined,
          client.sessionId
        );
        return null;
      }
    },
    [handshakeInfo?.driveRootActive, handshakeInfo?.capabilities?.observeFiles]
  );

  /** Type 12a/12b: Subscribe to live change events for a cloud folder */
  const observeCloudFolder = useCallback(
    async ({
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
      const client = clientRef.current;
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
        if (res.success && res.observationId) {
          setActiveObservations(prev => {
            const filtered = prev.filter(o => o.observationId !== res.observationId);
            return [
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
            ];
          });
        }
        return res;
      } catch (err: any) {
        logMessageRef.current(
          'event',
          'H2_OBSERVE_FOLDER_ERROR',
          { provider, relativePath, error: err?.message || 'Failed to observe folder' },
          'error',
          undefined,
          client.sessionId
        );
        return null;
      }
    },
    [handshakeInfo?.driveRootActive, handshakeInfo?.capabilities?.observeFolders]
  );

  /** Type 13a/13b: Stop one observation by ID or all observations for this session */
  const unobserveCloud = useCallback(
    async (
      observationIdOrOptions: string | { observationId?: string; all?: boolean } = { all: true }
    ): Promise<H2UnobserveRes | null> => {
      const targetId =
        typeof observationIdOrOptions === 'string'
          ? observationIdOrOptions
          : observationIdOrOptions.observationId;
      const clearAll =
        typeof observationIdOrOptions !== 'string' && Boolean(observationIdOrOptions.all);

      setActiveObservations(prev => {
        if (clearAll || !targetId) return [];
        return prev.filter(o => o.observationId !== targetId);
      });

      const client = clientRef.current;
      if (!client || !client.sessionId) return null;

      try {
        return await client.unobserve(observationIdOrOptions);
      } catch {
        return null;
      }
    },
    []
  );

  return {
    sessionId,
    extensionStatus,
    handshakeInfo,
    connectionError,
    connectionReasonCode,
    messagesLog,
    activeObservations,
    isSaving,
    startBridge,
    stopBridge,
    requestWorkspaceTree,
    switchDriveRoot,
    expandFolder,
    statCloudFile,
    readCloudFile,
    readBinaryCloudFile,
    readMultipleCloudFiles,
    saveCloudFile,
    saveBinaryCloudFile,
    saveAllCloudFiles,
    deleteCloudItem,
    createCloudFolder,
    moveCloudItem,
    observeCloudFile,
    observeCloudFolder,
    unobserveCloud,
    listDriveEntries,
    readRawCloudFile,
    saveRawCloudFile,
    saveAsCloudFile,
    createRawCloudFolder,
    dismissConnectionError: () => {
      setConnectionError(null);
      setConnectionReasonCode(null);
    },
    clearLogs: () => setMessagesLog([]),
  };
}
