/**
 * Clockie H2 + File Manager — External Web App Bridge Client (Protocol v1.6 / H2_CLOUD_BRIDGE).
 * Implements:
 * - Zero-URL session binding (per-tab window.sessionStorage, never URL or localStorage)
 * - Strict v1.6 startup (H2_CONNECT_REQ/RES with protocolVersion: "1.6", supportedVersions: ["1.6"])
 * - Prerender-safe activation, MV3 session persistence, and single-flight SESSION_EXPIRED recovery
 * - Depth-limited multi-drive & driveRoot switching + lazy folder listing
 * - Lightweight file metadata/revision stat (H2_STAT_FILE_REQ/RES)
 * - Text & Base64 binary transfers (readBinaryFile / saveBinaryFile) with 32 MB payload guard
 * - Optimistic concurrency clash protection via normalized revision / expectedRevision
 * - Real-time file & folder observation (H2_OBSERVE_FILE / H2_OBSERVE_FOLDER / H2_UNOBSERVE)
 *   with live push listeners (H2_FILE_CHANGED_EVENT / H2_FOLDER_CHANGED_EVENT)
 * - Dedicated folder ops, same-drive native moves, and clean disconnect.
 *
 * Official Documentation:
 * - Window.postMessage: https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage
 * - Window.sessionStorage: https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage
 * - Speculation Rules / Prerendering API: https://developer.mozilla.org/en-US/docs/Web/API/Document/prerendering
 * - Base64 / Uint8Array Encoding: https://developer.mozilla.org/en-US/docs/Glossary/Base64
 */

import {
  CloudProvider,
  H2AccessMode,
  H2Capabilities,
  H2ChangeEventType,
  H2DriveStatus,
  H2LaunchedScope,
  H2SessionMode,
  H2WatchQuality,
} from '../types/ide';

export const H2_PROTOCOL = 'H2_CLOUD_BRIDGE' as const;
export const H2_PROTOCOL_VERSION = '1.6' as const;
export const H2_SESSION_STORAGE_KEY = 'h2_bridge_session_id' as const;
/** Default v1.6 single-message binary/text payload limit (32 MB raw bytes) */
export const H2_DEFAULT_MAX_PAYLOAD_BYTES = 33554432;

/**
 * Converts a Uint8Array into a Base64 string in 32 KB chunks to avoid call-stack limits
 * on large binary payloads such as SQLite databases or media files.
 */
export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return window.btoa(binary);
}

/**
 * Decodes a Base64 string into a Uint8Array (e.g. for binary H2_READ_FILE_RES payloads).
 */
export function base64ToUint8(b64: string): Uint8Array {
  const bin = window.atob(b64 || '');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export interface H2BaseEnvelope {
  protocol: typeof H2_PROTOCOL;
  protocolVersion: typeof H2_PROTOCOL_VERSION;
  sessionId?: string;
  /** Unique correlation ID (omitted on unsolicited push events) */
  requestId?: string;
  type: string;
}

export interface H2BridgeReadyMsg {
  protocol: typeof H2_PROTOCOL;
  protocolVersion: string;
  type: 'H2_BRIDGE_READY';
  source?: string;
  __h2FromExtension: true;
}

export interface H2ConnectReq extends H2BaseEnvelope {
  type: 'H2_CONNECT_REQ';
  requestId: string;
  clientName: string;
  previousSessionId?: string;
  supportedVersions: string[];
}

export interface H2ConnectRes extends H2BaseEnvelope {
  type: 'H2_CONNECT_RES';
  sessionId: string | undefined;
  requestId: string;
  __h2FromExtension: true;
  source?: string;
  success: boolean;
  reasonCode: string | null;
  negotiatedVersion: string;
  sessionMode: H2SessionMode;
  provider: CloudProvider;
  rootName: string;
  launchedItemType?: 'folder' | 'file' | 'workspace';
  primaryRelativePath?: string;
  launchedScope?: H2LaunchedScope | null;
  accessMode: H2AccessMode;
  drives?: Record<string, H2DriveStatus>;
  capabilities: H2Capabilities;
  error: string | null;
}

export interface H2FolderMetadata {
  itemType: 'folder';
  provider?: CloudProvider;
  name: string;
  relativePath: string;
  parentRelativePath: string;
  folderId?: string;
  parentFolderId?: string;
  childrenLoaded?: boolean;
  modifiedMs?: number;
}

export interface H2FileMetadata {
  itemType: 'file';
  provider?: CloudProvider;
  name: string;
  relativePath: string;
  parentRelativePath: string;
  fileId?: string;
  parentFolderId?: string;
  mimeType?: string;
  contentType?: 'text' | 'binary';
  encoding?: 'utf-8' | 'base64';
  /** Normalized provider-agnostic revision string (v1.6) */
  revision?: string;
  sizeBytes?: number;
  modifiedMs?: number;
}

export interface H2WorkspaceTree extends H2BaseEnvelope {
  type: 'H2_WORKSPACE_TREE' | 'H2_LIST_FOLDER_RES';
  sessionId: string;
  requestId: string;
  __h2FromExtension: true;
  source?: string;
  success: boolean;
  provider: CloudProvider;
  driveRoot?: boolean;
  basePath?: string;
  maxDepth?: number;
  rootName: string;
  rootFolderId?: string;
  launchedItemType?: 'folder' | 'file' | 'workspace';
  primaryRelativePath?: string;
  stats?: {
    totalFolders: number;
    totalFiles: number;
    totalBytes: number;
  };
  folders?: H2FolderMetadata[];
  files?: H2FileMetadata[];
  tree?: any;
  drives?: Record<string, any>;
  error: string | null;
}

/** Type 3: Lightweight file metadata & revision check without downloading file bytes */
export interface H2StatFileRes extends H2BaseEnvelope {
  type: 'H2_STAT_FILE_RES';
  sessionId: string;
  requestId: string;
  __h2FromExtension: true;
  source?: string;
  success: boolean;
  exists: boolean;
  itemType?: 'file' | 'folder';
  provider: CloudProvider;
  fileId?: string;
  parentFolderId?: string;
  name?: string;
  relativePath: string;
  mimeType?: string;
  contentType?: 'text' | 'binary';
  encoding?: 'utf-8' | 'base64';
  revision?: string;
  sizeBytes?: number;
  modifiedMs?: number;
  error: string | null;
}

export interface H2ReadFileRes extends H2BaseEnvelope {
  type: 'H2_READ_FILE_RES';
  sessionId: string;
  requestId: string;
  __h2FromExtension: true;
  source?: string;
  success: boolean;
  provider: CloudProvider;
  fileId?: string;
  parentFolderId?: string;
  filename: string;
  relativePath: string;
  mimeType?: string;
  contentType: 'text' | 'binary';
  encoding: 'utf-8' | 'base64';
  content: string;
  revision?: string;
  sizeBytes?: number;
  modifiedMs?: number;
  error: string | null;
}

export interface H2SaveFileRes extends H2BaseEnvelope {
  type: 'H2_SAVE_FILE_RES';
  sessionId: string;
  requestId: string;
  __h2FromExtension: true;
  source?: string;
  success: boolean;
  created?: boolean;
  provider: CloudProvider;
  fileId?: string;
  parentFolderId?: string;
  filename: string;
  relativePath: string;
  revision?: string;
  sizeBytes?: number;
  modifiedMs?: number;
  error: string | null;
}

export interface H2DeleteFileRes extends H2BaseEnvelope {
  type: 'H2_DELETE_FILE_RES';
  sessionId: string;
  requestId: string;
  __h2FromExtension: true;
  source?: string;
  success: boolean;
  provider: CloudProvider;
  itemType?: 'file' | 'folder';
  fileId?: string;
  folderId?: string;
  relativePath: string;
  trashed?: boolean;
  error: string | null;
}

export interface H2CreateFolderRes extends H2BaseEnvelope {
  type: 'H2_CREATE_FOLDER_RES';
  sessionId: string;
  requestId: string;
  __h2FromExtension: true;
  source?: string;
  success: boolean;
  created?: boolean;
  provider: CloudProvider;
  folderId?: string;
  folderName?: string;
  relativePath: string;
  parentRelativePath?: string;
  error: string | null;
}

export interface H2DeleteFolderRes extends H2BaseEnvelope {
  type: 'H2_DELETE_FOLDER_RES';
  sessionId: string;
  requestId: string;
  __h2FromExtension: true;
  source?: string;
  success: boolean;
  provider: CloudProvider;
  itemType?: 'folder';
  folderId?: string;
  relativePath: string;
  trashed?: boolean;
  error: string | null;
}

export interface H2MoveFileRes extends H2BaseEnvelope {
  type: 'H2_MOVE_FILE_RES';
  sessionId: string;
  requestId: string;
  __h2FromExtension: true;
  source?: string;
  success: boolean;
  provider: CloudProvider;
  fileId?: string;
  parentFolderId?: string;
  filename?: string;
  relativePath?: string;
  previousRelativePath?: string;
  targetRelativePath?: string;
  revision?: string;
  sizeBytes?: number;
  modifiedMs?: number;
  error: string | null;
}

export interface H2MoveFolderRes extends H2BaseEnvelope {
  type: 'H2_MOVE_FOLDER_RES';
  sessionId: string;
  requestId: string;
  __h2FromExtension: true;
  source?: string;
  success: boolean;
  provider: CloudProvider;
  folderId?: string;
  parentFolderId?: string;
  folderName?: string;
  relativePath?: string;
  previousRelativePath?: string;
  targetRelativePath?: string;
  modifiedMs?: number;
  error: string | null;
}

/** Type 11b: Live file observation subscription acknowledgement */
export interface H2ObserveFileRes extends H2BaseEnvelope {
  type: 'H2_OBSERVE_FILE_RES';
  sessionId: string;
  requestId: string;
  __h2FromExtension: true;
  source?: string;
  success: boolean;
  observationId: string;
  provider: CloudProvider;
  relativePath: string;
  fileId?: string;
  exists?: boolean;
  revision?: string;
  modifiedMs?: number;
  sizeBytes?: number;
  watchQuality?: H2WatchQuality;
  pollIntervalMs?: number;
  debounceMs?: number;
  error: string | null;
}

/** Type 12b: Live folder observation subscription acknowledgement */
export interface H2ObserveFolderRes extends H2BaseEnvelope {
  type: 'H2_OBSERVE_FOLDER_RES';
  sessionId: string;
  requestId: string;
  __h2FromExtension: true;
  source?: string;
  success: boolean;
  observationId: string;
  provider: CloudProvider;
  relativePath: string;
  folderId?: string;
  recursive?: boolean;
  watchQuality?: H2WatchQuality;
  pollIntervalMs?: number;
  debounceMs?: number;
  error: string | null;
}

/** Type 13b: Unobserve acknowledgement */
export interface H2UnobserveRes extends H2BaseEnvelope {
  type: 'H2_UNOBSERVE_RES';
  sessionId: string;
  requestId: string;
  __h2FromExtension: true;
  source?: string;
  success: boolean;
  observationId?: string;
  all?: boolean;
  removedCount?: number;
  error: string | null;
}

/** Type 14: Unsolicited live file change push event (NO requestId) */
export interface H2FileChangedEvent extends H2BaseEnvelope {
  type: 'H2_FILE_CHANGED_EVENT';
  sessionId: string;
  source?: string;
  __h2FromExtension: true;
  observationId: string;
  eventType: H2ChangeEventType;
  provider: CloudProvider;
  relativePath: string;
  newRelativePath?: string;
  fileId?: string;
  revision?: string;
  modifiedMs?: number;
  sizeBytes?: number;
  originSessionId?: string | null;
  originClientName?: string | null;
  timestampMs?: number;
  error?: string | null;
}

/** Type 15: Unsolicited live folder change push event (NO requestId) */
export interface H2FolderChangedEvent extends H2BaseEnvelope {
  type: 'H2_FOLDER_CHANGED_EVENT';
  sessionId: string;
  source?: string;
  __h2FromExtension: true;
  observationId: string;
  eventType: H2ChangeEventType;
  itemType?: 'file' | 'folder';
  provider: CloudProvider;
  watchedRelativePath: string;
  relativePath: string;
  newRelativePath?: string;
  fileId?: string;
  folderId?: string;
  revision?: string;
  modifiedMs?: number;
  sizeBytes?: number;
  originSessionId?: string | null;
  originClientName?: string | null;
  timestampMs?: number;
  error?: string | null;
}

export interface H2DisconnectRes extends H2BaseEnvelope {
  type: 'H2_DISCONNECT_RES';
  sessionId: string;
  requestId: string;
  __h2FromExtension: true;
  source?: string;
  success: boolean;
  error: string | null;
}

export interface H2BridgeErrorDetails {
  currentRevision?: string;
  exists?: boolean;
  modifiedMs?: number;
  sizeBytes?: number;
  maxPayloadBytes?: number;
  fileId?: string;
}

export class H2BridgeError extends Error {
  public reasonCode: string | null;
  public currentRevision?: string;
  public exists?: boolean;
  public modifiedMs?: number;
  public sizeBytes?: number;
  public maxPayloadBytes?: number;
  public fileId?: string;

  constructor(
    message: string,
    reasonCode: string | null = null,
    details: H2BridgeErrorDetails = {}
  ) {
    super(message);
    this.name = 'H2BridgeError';
    this.reasonCode = reasonCode;
    if (details.currentRevision !== undefined) this.currentRevision = details.currentRevision;
    if (details.exists !== undefined) this.exists = details.exists;
    if (details.modifiedMs !== undefined) this.modifiedMs = details.modifiedMs;
    if (details.sizeBytes !== undefined) this.sizeBytes = details.sizeBytes;
    if (details.maxPayloadBytes !== undefined) this.maxPayloadBytes = details.maxPayloadBytes;
    if (details.fileId !== undefined) this.fileId = details.fileId;
  }
}

export interface H2BridgeLoggerHooks {
  onReady?: (msg: H2BridgeReadyMsg) => void;
  onOutgoing?: (type: string, envelope: H2BaseEnvelope & Record<string, any>) => void;
  onIncoming?: (type: string, envelope: any, roundtripMs?: number) => void;
  onTimeout?: (type: string, requestId: string, errorMessage: string) => void;
  /** Invoked after an automatic one-shot silent H2_CONNECT_REQ recovers an expired sessionId */
  onSessionRecovered?: (res: H2ConnectRes, expiredSessionId: string | null) => void;
}

/**
 * Returns true when an extension error indicates the bound bridge sessionId is unknown or expired
 * (for example after a Chrome omnibox prerender tab swap or an MV3 service worker restart).
 */
export function isSessionExpiredError(err: unknown): boolean {
  if (!(err instanceof H2BridgeError)) return false;
  const code = (err.reasonCode || '').toUpperCase();
  if (
    code === 'SESSION_EXPIRED' ||
    code === 'UNKNOWN_SESSION' ||
    code === 'INVALID_SESSION'
  ) {
    return true;
  }
  return /unknown or expired bridge sessionid|session.*expired|unknown.*session/i.test(
    err.message || ''
  );
}

/**
 * Spec-compliant H2 Bridge Client for Protocol v1.6 (H2_CLOUD_BRIDGE).
 * Strictly binds session state to per-tab window.sessionStorage (never URL or localStorage).
 */
export class H2BridgeClient {
  public readonly storageKey: string;
  public sessionId: string | null = null;
  public sessionInfo: H2ConnectRes | null = null;
  private _clientName = 'FreshFood Rocks - Monarch IDE';
  /** Deduplicates concurrent session recoveries if multiple parallel requests fail at once */
  private _recoveryPromise: Promise<H2ConnectRes> | null = null;
  private pending = new Map<
    string,
    {
      type: string;
      startedAt: number;
      resolve: (data: any) => void;
      reject: (err: Error) => void;
    }
  >();
  private _fileListeners = new Set<(event: H2FileChangedEvent) => void>();
  private _folderListeners = new Set<(event: H2FolderChangedEvent) => void>();
  private hooks: H2BridgeLoggerHooks;
  private _onMsg: (event: MessageEvent) => void;

  constructor(hooks: H2BridgeLoggerHooks = {}, storageKey = H2_SESSION_STORAGE_KEY) {
    this.storageKey = storageKey;
    this.hooks = hooks;

    this._onMsg = (event: MessageEvent) => {
      if (event.source !== window) return;
      const d = event.data;
      if (!d || typeof d !== 'object') return;
      if (d.protocol !== H2_PROTOCOL || d.__h2FromExtension !== true) return;

      if (d.type === 'H2_BRIDGE_READY') {
        this.hooks.onIncoming?.('H2_BRIDGE_READY', d);
        this.hooks.onReady?.(d as H2BridgeReadyMsg);
        return;
      }

      // Unsolicited v1.6 push events (no requestId)
      if (d.type === 'H2_FILE_CHANGED_EVENT') {
        if (this.sessionId && d.sessionId && d.sessionId !== this.sessionId) return;
        this.hooks.onIncoming?.('H2_FILE_CHANGED_EVENT', d);
        this._fileListeners.forEach(fn => {
          try {
            fn(d as H2FileChangedEvent);
          } catch {
            // Isolate listener errors
          }
        });
        return;
      }

      if (d.type === 'H2_FOLDER_CHANGED_EVENT') {
        if (this.sessionId && d.sessionId && d.sessionId !== this.sessionId) return;
        this.hooks.onIncoming?.('H2_FOLDER_CHANGED_EVENT', d);
        this._folderListeners.forEach(fn => {
          try {
            fn(d as H2FolderChangedEvent);
          } catch {
            // Isolate listener errors
          }
        });
        return;
      }

      const entry = d.requestId ? this.pending.get(d.requestId) : undefined;
      const roundtripMs = entry ? Math.round(performance.now() - entry.startedAt) : undefined;

      if (entry && d.requestId) {
        if (this.sessionId && d.sessionId && d.sessionId !== this.sessionId) return;
        this.pending.delete(d.requestId);
        this.hooks.onIncoming?.(d.type, d, roundtripMs);

        if (d.success) {
          if (d.sessionId) {
            this.sessionId = d.sessionId;
            try {
              window.sessionStorage.setItem(this.storageKey, d.sessionId);
            } catch {
              // Ignore storage quota / sandboxed errors
            }
          }
          entry.resolve(d);
        } else {
          entry.reject(
            new H2BridgeError(d.error || `${d.type} failed`, d.reasonCode || null, {
              currentRevision: d.currentRevision,
              exists: d.exists,
              modifiedMs: d.modifiedMs,
              sizeBytes: d.sizeBytes,
              maxPayloadBytes: d.maxPayloadBytes,
              fileId: d.fileId,
            })
          );
        }
      } else {
        if (this.sessionId && d.sessionId && d.sessionId !== this.sessionId) return;
        this.hooks.onIncoming?.(d.type || 'H2_UNKNOWN', d);
      }
    };

    window.addEventListener('message', this._onMsg);
  }

  /** Subscribe to live H2_FILE_CHANGED_EVENT push notifications; returns unsubscribe function */
  public onFileChanged(handler: (event: H2FileChangedEvent) => void): () => void {
    this._fileListeners.add(handler);
    return () => {
      this._fileListeners.delete(handler);
    };
  }

  /** Subscribe to live H2_FOLDER_CHANGED_EVENT push notifications; returns unsubscribe function */
  public onFolderChanged(handler: (event: H2FolderChangedEvent) => void): () => void {
    this._folderListeners.add(handler);
    return () => {
      this._folderListeners.delete(handler);
    };
  }

  public _post(type: string, payload: Record<string, any> = {}, explicitReqId?: string): string {
    const requestId =
      explicitReqId || `${type}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const envelope: H2BaseEnvelope & Record<string, any> = {
      protocol: H2_PROTOCOL,
      protocolVersion: H2_PROTOCOL_VERSION,
      requestId,
      type,
      ...payload,
    };

    // Omit sessionId on H2_CONNECT_REQ per v1.6 spec; include on all subsequent requests
    if (this.sessionId && type !== 'H2_CONNECT_REQ') {
      envelope.sessionId = this.sessionId;
    }

    this.hooks.onOutgoing?.(type, envelope);

    const targetOrigin =
      typeof window !== 'undefined' && window.location.origin && window.location.origin !== 'null'
        ? window.location.origin
        : '*';

    window.postMessage(envelope, targetOrigin);
    return requestId;
  }

  /** Sends a single postMessage request without automatic session retry */
  private _sendRequest<T = any>(
    type: string,
    payload: Record<string, any> = {},
    timeoutMs = 60000
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const startedAt = performance.now();
      const requestId = this._post(type, payload);

      const timer = window.setTimeout(() => {
        if (this.pending.has(requestId)) {
          this.pending.delete(requestId);
          const errorMessage = `${type} timed out after ${timeoutMs}ms`;
          this.hooks.onTimeout?.(type, requestId, errorMessage);
          reject(new H2BridgeError(errorMessage, 'TIMEOUT'));
        }
      }, timeoutMs);

      this.pending.set(requestId, {
        type,
        startedAt,
        resolve: (d: T) => {
          window.clearTimeout(timer);
          resolve(d);
        },
        reject: (e: Error) => {
          window.clearTimeout(timer);
          reject(e);
        },
      });
    });
  }

  /**
   * Single-flight reconnect helper (v1.6): clears any stale sessionId from memory & sessionStorage
   * and mints a fresh session via H2_CONNECT_REQ. Concurrent callers share one in-flight promise.
   */
  public reconnect(): Promise<H2ConnectRes> {
    if (this._recoveryPromise) {
      return this._recoveryPromise;
    }

    let expiredSessionId = this.sessionId;
    try {
      if (!expiredSessionId) {
        expiredSessionId = window.sessionStorage.getItem(this.storageKey);
      }
      window.sessionStorage.removeItem(this.storageKey);
    } catch {
      // Ignore storage errors
    }
    this.sessionId = null;

    const recovery = this.connect(this._clientName, {
      previousSessionIdOverride: expiredSessionId || undefined,
    })
      .then(res => {
        if (res.success && res.sessionId) {
          this.hooks.onSessionRecovered?.(res, expiredSessionId);
          return res;
        }
        throw new H2BridgeError(
          res.error || 'Failed to recover bridge session',
          res.reasonCode || 'SESSION_EXPIRED'
        );
      })
      .finally(() => {
        if (this._recoveryPromise === recovery) {
          this._recoveryPromise = null;
        }
      });

    this._recoveryPromise = recovery;
    return recovery;
  }

  /**
   * Sends a request and automatically performs a single-flight reconnect + one-shot retry
   * when Clockie H2 returns reasonCode: "SESSION_EXPIRED" in direct mode (v1.6).
   */
  public async request<T = any>(
    type: string,
    payload: Record<string, any> = {},
    timeoutMs = 60000
  ): Promise<T> {
    try {
      return await this._sendRequest<T>(type, payload, timeoutMs);
    } catch (err) {
      const isDirectSession = !this.sessionInfo || this.sessionInfo.sessionMode === 'direct';
      const canAutoRecover =
        type !== 'H2_CONNECT_REQ' &&
        type !== 'H2_DISCONNECT_REQ' &&
        isDirectSession &&
        isSessionExpiredError(err);

      if (!canAutoRecover) {
        throw err;
      }

      // Re-establish a fresh direct session once and transparently retry the original request
      await this.reconnect();
      return await this._sendRequest<T>(type, payload, timeoutMs);
    }
  }

  /** Type 1a/1b: Unified v1.6 connection request (clean URL, per-tab sessionStorage) */
  public async connect(
    clientName = 'FreshFood Rocks - Monarch IDE',
    options: { previousSessionIdOverride?: string } = {}
  ): Promise<H2ConnectRes> {
    this._clientName = clientName;
    let previousSessionId: string | null = options.previousSessionIdOverride ?? null;
    try {
      if (!previousSessionId) {
        previousSessionId = window.sessionStorage.getItem(this.storageKey);
      }
      window.sessionStorage.removeItem(this.storageKey);
    } catch {
      previousSessionId = options.previousSessionIdOverride ?? null;
    }

    const res = await this._sendRequest<H2ConnectRes>(
      'H2_CONNECT_REQ',
      {
        clientName,
        previousSessionId: previousSessionId || undefined,
        supportedVersions: [H2_PROTOCOL_VERSION],
      },
      15000
    );
    this.sessionInfo = res;
    return res;
  }

  /** Type 2a: Request workspace tree (depth-limited, optional driveRoot / provider switch) */
  public requestTree({
    provider,
    driveRoot = false,
    basePath,
    baseFolderId,
    maxDepth,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    basePath?: string;
    baseFolderId?: string;
    maxDepth?: number;
  } = {}): Promise<H2WorkspaceTree> {
    const payload: Record<string, any> = { driveRoot };
    if (provider !== undefined) payload.provider = provider;
    if (basePath !== undefined) payload.basePath = basePath;
    if (baseFolderId !== undefined && baseFolderId !== '') payload.baseFolderId = baseFolderId;
    if (maxDepth !== undefined) payload.maxDepth = maxDepth;
    return this.request<H2WorkspaceTree>('H2_WORKSPACE_TREE_REQ', payload);
  }

  /** Helper: Switch out of a launched scope to the root of a connected drive */
  public switchDriveRoot(provider: CloudProvider, maxDepth = 2): Promise<H2WorkspaceTree> {
    return this.requestTree({ provider, driveRoot: true, maxDepth });
  }

  /** Type 2b/2c: Single-folder / depth-limited shorthand listing */
  public listFolder({
    provider,
    driveRoot = false,
    basePath,
    baseFolderId,
    maxDepth = 1,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    basePath?: string;
    baseFolderId?: string;
    maxDepth?: number;
  } = {}): Promise<H2WorkspaceTree> {
    const payload: Record<string, any> = { driveRoot, maxDepth };
    if (provider !== undefined) payload.provider = provider;
    if (basePath !== undefined) payload.basePath = basePath;
    if (baseFolderId !== undefined && baseFolderId !== '') payload.baseFolderId = baseFolderId;
    return this.request<H2WorkspaceTree>('H2_LIST_FOLDER_REQ', payload);
  }

  /** Type 3: Lightweight metadata + revision stat without downloading bytes */
  public statFile({
    provider,
    driveRoot = false,
    relativePath,
    fileId,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    fileId?: string;
  }): Promise<H2StatFileRes> {
    const payload: Record<string, any> = { driveRoot, relativePath };
    if (provider && provider !== 'all') payload.provider = provider;
    if (fileId !== undefined && fileId !== '') payload.fileId = fileId;
    return this.request<H2StatFileRes>('H2_STAT_FILE_REQ', payload);
  }

  /** Type 4: Lazily read individual file content (utf-8 text or base64 binary; returns revision) */
  public readFile(
    relativePath: string,
    fileId?: string,
    encoding?: 'utf-8' | 'base64',
    provider?: CloudProvider,
    driveRoot = false
  ): Promise<H2ReadFileRes> {
    const payload: Record<string, any> = { relativePath, driveRoot };
    if (provider && provider !== 'all') payload.provider = provider;
    if (fileId !== undefined && fileId !== '') payload.fileId = fileId;
    if (encoding) payload.encoding = encoding;
    return this.request<H2ReadFileRes>('H2_READ_FILE_REQ', payload);
  }

  /** Type 4 Binary Helper: Reads file as Base64 and decodes into Uint8Array bytes */
  public async readBinaryFile({
    provider,
    driveRoot = false,
    relativePath,
    fileId,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    fileId?: string;
  }): Promise<H2ReadFileRes & { bytes: Uint8Array }> {
    const res = await this.readFile(relativePath, fileId, 'base64', provider, driveRoot);
    return {
      ...res,
      bytes: base64ToUint8(res.content || ''),
    };
  }

  /** Type 4 Concurrent Batch: Fetch multiple files simultaneously via Promise.all */
  public readFiles(
    items: Array<{
      relativePath: string;
      fileId?: string;
      encoding?: 'utf-8' | 'base64';
      provider?: CloudProvider;
      driveRoot?: boolean;
    }>
  ): Promise<H2ReadFileRes[]> {
    return Promise.all(
      items.map(it =>
        this.readFile(it.relativePath, it.fileId, it.encoding, it.provider, Boolean(it.driveRoot))
      )
    );
  }

  /**
   * Type 5: Save file edits or create new files/subdirectories.
   * Supports v1.6 optimistic concurrency via expectedRevision (or "NONE" for create-only).
   */
  public saveFile({
    provider,
    driveRoot = false,
    relativePath,
    fileId,
    mimeType,
    contentType = 'text',
    encoding = 'utf-8',
    content,
    expectedRevision,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    fileId?: string;
    mimeType?: string;
    contentType?: 'text' | 'binary';
    encoding?: 'utf-8' | 'base64';
    content: string;
    expectedRevision?: string;
  }): Promise<H2SaveFileRes> {
    const payload: Record<string, any> = {
      driveRoot,
      relativePath,
      mimeType,
      contentType,
      encoding,
      content,
    };
    if (provider && provider !== 'all') payload.provider = provider;
    if (fileId !== undefined && fileId !== '') payload.fileId = fileId;
    if (expectedRevision !== undefined && expectedRevision !== '') {
      payload.expectedRevision = expectedRevision;
    }
    return this.request<H2SaveFileRes>('H2_SAVE_FILE_REQ', payload);
  }

  /** Type 5 Binary Helper: Encodes Uint8Array to Base64 and saves as binary with optional expectedRevision */
  public saveBinaryFile({
    provider,
    driveRoot = false,
    relativePath,
    fileId,
    mimeType = 'application/vnd.sqlite3',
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
  }): Promise<H2SaveFileRes> {
    return this.saveFile({
      provider,
      driveRoot,
      relativePath,
      fileId,
      mimeType,
      contentType: 'binary',
      encoding: 'base64',
      content: uint8ToBase64(bytes),
      expectedRevision,
    });
  }

  /** Type 6: Delete or trash a file */
  public deleteFile({
    provider,
    driveRoot = false,
    relativePath,
    fileId,
    permanent = false,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    fileId?: string;
    permanent?: boolean;
  }): Promise<H2DeleteFileRes> {
    const payload: Record<string, any> = {
      driveRoot,
      relativePath,
      permanent,
    };
    if (provider && provider !== 'all') payload.provider = provider;
    if (fileId !== undefined && fileId !== '') payload.fileId = fileId;
    return this.request<H2DeleteFileRes>('H2_DELETE_FILE_REQ', payload);
  }

  /** Type 7: Create nested folder(s) in the cloud */
  public createFolder({
    provider,
    driveRoot = false,
    relativePath,
    parentRelativePath,
    parentFolderId,
    folderName,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    relativePath?: string;
    parentRelativePath?: string;
    parentFolderId?: string;
    folderName?: string;
  }): Promise<H2CreateFolderRes> {
    const payload: Record<string, any> = { driveRoot };
    if (provider && provider !== 'all') payload.provider = provider;
    if (relativePath !== undefined && relativePath !== '') payload.relativePath = relativePath;
    if (parentRelativePath !== undefined) payload.parentRelativePath = parentRelativePath;
    if (parentFolderId !== undefined && parentFolderId !== '') payload.parentFolderId = parentFolderId;
    if (folderName !== undefined && folderName !== '') payload.folderName = folderName;
    return this.request<H2CreateFolderRes>('H2_CREATE_FOLDER_REQ', payload);
  }

  /** Type 8: Recursively delete or trash a folder */
  public deleteFolder({
    provider,
    driveRoot = false,
    relativePath,
    folderId,
    permanent = false,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    folderId?: string;
    permanent?: boolean;
  }): Promise<H2DeleteFolderRes> {
    const payload: Record<string, any> = {
      driveRoot,
      relativePath,
      permanent,
    };
    if (provider && provider !== 'all') payload.provider = provider;
    if (folderId !== undefined && folderId !== '') payload.folderId = folderId;
    return this.request<H2DeleteFolderRes>('H2_DELETE_FOLDER_REQ', payload);
  }

  /** Helper: Route deletion to H2_DELETE_FOLDER_REQ or H2_DELETE_FILE_REQ */
  public deleteItem({
    provider,
    driveRoot = false,
    itemType = 'file',
    relativePath,
    fileId,
    folderId,
    permanent = false,
  }: {
    provider?: CloudProvider;
    driveRoot?: boolean;
    itemType?: 'file' | 'folder';
    relativePath: string;
    fileId?: string;
    folderId?: string;
    permanent?: boolean;
  }): Promise<H2DeleteFileRes | H2DeleteFolderRes> {
    if (itemType === 'folder') {
      return this.deleteFolder({ provider, driveRoot, relativePath, folderId, permanent });
    }
    return this.deleteFile({ provider, driveRoot, relativePath, fileId, permanent });
  }

  /** Type 9: Same-drive native file move or rename */
  public moveFile({
    provider,
    targetProvider,
    driveRoot = false,
    relativePath,
    fileId,
    targetRelativePath,
    targetParentPath,
    newName,
    overwrite = false,
  }: {
    provider?: CloudProvider;
    targetProvider?: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    fileId?: string;
    targetRelativePath?: string;
    targetParentPath?: string;
    newName?: string;
    overwrite?: boolean;
  }): Promise<H2MoveFileRes> {
    const payload: Record<string, any> = {
      driveRoot,
      relativePath,
      overwrite,
    };
    if (provider && provider !== 'all') payload.provider = provider;
    if (targetProvider && targetProvider !== 'all') payload.targetProvider = targetProvider;
    if (fileId !== undefined && fileId !== '') payload.fileId = fileId;
    if (targetRelativePath !== undefined) payload.targetRelativePath = targetRelativePath;
    if (targetParentPath !== undefined) payload.targetParentPath = targetParentPath;
    if (newName !== undefined && newName !== '') payload.newName = newName;
    return this.request<H2MoveFileRes>('H2_MOVE_FILE_REQ', payload);
  }

  /** Type 10: Same-drive native folder move or rename */
  public moveFolder({
    provider,
    targetProvider,
    driveRoot = false,
    relativePath,
    folderId,
    targetRelativePath,
    targetParentPath,
    newName,
    overwrite = false,
  }: {
    provider?: CloudProvider;
    targetProvider?: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    folderId?: string;
    targetRelativePath?: string;
    targetParentPath?: string;
    newName?: string;
    overwrite?: boolean;
  }): Promise<H2MoveFolderRes> {
    const payload: Record<string, any> = {
      driveRoot,
      relativePath,
      overwrite,
    };
    if (provider && provider !== 'all') payload.provider = provider;
    if (targetProvider && targetProvider !== 'all') payload.targetProvider = targetProvider;
    if (folderId !== undefined && folderId !== '') payload.folderId = folderId;
    if (targetRelativePath !== undefined) payload.targetRelativePath = targetRelativePath;
    if (targetParentPath !== undefined) payload.targetParentPath = targetParentPath;
    if (newName !== undefined && newName !== '') payload.newName = newName;
    return this.request<H2MoveFolderRes>('H2_MOVE_FOLDER_REQ', payload);
  }

  /** Type 11a/11b: Subscribe to live change events for a single file */
  public observeFile({
    provider,
    driveRoot = false,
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
  }): Promise<H2ObserveFileRes> {
    const payload: Record<string, any> = { driveRoot, relativePath };
    if (provider && provider !== 'all') payload.provider = provider;
    if (fileId !== undefined && fileId !== '') payload.fileId = fileId;
    if (pollIntervalMs !== undefined) payload.pollIntervalMs = pollIntervalMs;
    if (debounceMs !== undefined) payload.debounceMs = debounceMs;
    return this.request<H2ObserveFileRes>('H2_OBSERVE_FILE_REQ', payload);
  }

  /** Type 12a/12b: Subscribe to live change events for a folder */
  public observeFolder({
    provider,
    driveRoot = false,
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
  }): Promise<H2ObserveFolderRes> {
    const payload: Record<string, any> = { driveRoot, relativePath, recursive };
    if (provider && provider !== 'all') payload.provider = provider;
    if (folderId !== undefined && folderId !== '') payload.folderId = folderId;
    if (pollIntervalMs !== undefined) payload.pollIntervalMs = pollIntervalMs;
    if (debounceMs !== undefined) payload.debounceMs = debounceMs;
    return this.request<H2ObserveFolderRes>('H2_OBSERVE_FOLDER_REQ', payload);
  }

  /** Type 13a/13b: Stop one observation by ID or all observations for this session */
  public unobserve(
    observationIdOrOptions: string | { observationId?: string; all?: boolean } = { all: true }
  ): Promise<H2UnobserveRes> {
    const payload =
      typeof observationIdOrOptions === 'string'
        ? { observationId: observationIdOrOptions }
        : observationIdOrOptions || { all: true };
    return this.request<H2UnobserveRes>('H2_UNOBSERVE_REQ', payload, 15000);
  }

  /** Type 16a/16b: Gracefully terminate the active bridge session & clear sessionStorage */
  public async disconnect(): Promise<void> {
    try {
      window.sessionStorage.removeItem(this.storageKey);
    } catch {
      // Ignore storage errors
    }
    if (this.sessionId) {
      await this.request<H2DisconnectRes>('H2_DISCONNECT_REQ', {}, 5000).catch(() => {});
      this.sessionId = null;
    }
    this.destroy();
  }

  public destroy(): void {
    this._recoveryPromise = null;
    this._fileListeners.clear();
    this._folderListeners.clear();
    this.pending.forEach(entry => {
      entry.reject(new H2BridgeError('H2BridgeClient destroyed', 'DESTROYED'));
    });
    this.pending.clear();
    window.removeEventListener('message', this._onMsg);
  }
}
