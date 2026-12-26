/**
 * Core TypeScript definitions for FreshFood Rocks IDE & Clockie H2 Bridge Protocol v1.7 (H2_CLOUD_BRIDGE).
 * Zero-URL session binding via per-tab sessionStorage, multi-version negotiation (v1.7+ baseline),
 * full drive-root cold-launch metadata on launchedScope, prerender-safe activation, MV3 session
 * persistence, structured SESSION_EXPIRED recovery, real-time file/folder observation, optimistic
 * concurrency (revision / expectedRevision), lightweight stat, and binary Base64 transfer.
 *
 * Official Documentation:
 * - TypeScript Handbook: https://www.typescriptlang.org/docs/
 * - Window.postMessage API: https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage
 * - Window.sessionStorage: https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage
 */

export type CloudProvider = string;

export type ExtensionStatus = 'connected' | 'disconnected' | 'connecting';

export type H2AccessMode = 'readwrite' | 'readonly';

export type H2SessionMode = 'launched' | 'direct';

export type H2WatchQuality = 'cloud-push' | 'cloud-poll' | 'native' | 'local-poll';

export type H2ChangeEventType =
  | 'modified'
  | 'created'
  | 'deleted'
  | 'moved'
  | 'renamed'
  | 'resync_required'
  | 'watch_error';

export interface H2DriveStatus {
  connected: boolean;
  visible: boolean;
}

export interface H2LaunchedScope {
  provider: CloudProvider;
  rootName: string;
  rootFolderId?: string;
  /** Full drive-root path of the launched scope folder (no leading slash; "" at drive root) */
  rootPath?: string;
  launchedItemType: 'file' | 'folder' | 'workspace';
  /** Scope-relative path for driveRoot: false ("" on folder) */
  primaryRelativePath?: string;
  /** Full drive-root path of the launched file or folder (v1.7) */
  driveRelativePath?: string;
  /** Immediate parent folder of the launched item (no leading slash; "" at drive root) (v1.7) */
  parentRelativePath?: string;
  /** Populated when launchedItemType === "file" (may be "" on local) (v1.7) */
  fileId?: string;
  /** Populated when launchedItemType === "folder" (v1.7) */
  folderId?: string;
  /** Immediate parent folder ID when available (v1.7) */
  parentFolderId?: string;
  /** Display filename or folder name (v1.7) */
  name?: string;
  mimeType?: string;
  sizeBytes?: number;
  modifiedMs?: number;
}

export interface H2Capabilities {
  lazyTree?: boolean;
  lazyRead?: boolean;
  listFolder?: boolean;
  workspaceTreeDepth?: boolean;
  statFile?: boolean;
  observeFiles?: boolean;
  observeFolders?: boolean;
  pushOpenTarget?: boolean;
  launchedDrivePaths?: boolean;
  expectedRevision?: boolean;
  binaryBase64?: boolean;
  maxPayloadBytes?: number;
  multiDrive?: boolean;
  driveRootSwitch?: boolean;
  save?: boolean;
  createFiles?: boolean;
  createFolders?: boolean;
  deleteFiles?: boolean;
  deleteFolders?: boolean;
  moveFiles?: boolean;
  moveFolders?: boolean;
  nativeMove?: boolean;
  crossDriveMove?: boolean;
  trashByDefault?: boolean;
}

export interface H2ActiveObservation {
  observationId: string;
  targetType: 'file' | 'folder';
  provider: CloudProvider;
  relativePath: string;
  driveRoot: boolean;
  fileId?: string;
  folderId?: string;
  recursive?: boolean;
  watchQuality?: H2WatchQuality;
  pollIntervalMs?: number;
  debounceMs?: number;
  startedAt: string;
}

export interface ExternalChangeInfo {
  eventType: 'modified' | 'deleted' | 'conflict';
  currentRevision?: string;
  modifiedMs?: number;
  sizeBytes?: number;
  originClientName?: string | null;
  message?: string;
}

export interface CloudFile {
  /** Stable client-side key for React rendering and open tabs */
  id: string;
  /** Remote cloud file ID from H2_WORKSPACE_TREE / H2_SAVE_FILE_RES (undefined for newly created unsaved files) */
  cloudFileId?: string;
  /** Remote cloud folder ID when item is a directory */
  folderId?: string;
  /** Remote parent folder ID */
  parentId?: string;
  /** Parent folder relative path (e.g. "src" or "") */
  parentRelativePath?: string;
  /** Provider-agnostic normalized revision string for v1.6 optimistic concurrency (expectedRevision) */
  revision?: string;
  /** File or folder name (e.g. "index.ts" or "Untitled-1") */
  name: string;
  /** Relative path within workspace/drive root (e.g. "src/index.ts") */
  path: string;
  /** Text content or base64 content */
  content: string;
  /** Monotonic counter bumped only when content arrives from an external source (not local typing) */
  externalVersion?: number;
  /** Non-destructive conflict / external modification banner info from v1.6 watch events or save conflicts */
  externalChange?: ExternalChangeInfo | null;
  /** True when created via File -> New and not yet saved to any cloud drive */
  isUntitled?: boolean;
  /** True when an open tab's file belongs to another drive or was deleted/overwritten, keeping the tab intact while hiding it from the current Explorer tree */
  hiddenFromExplorer?: boolean;
  /** True when H2_WORKSPACE_TREE metadata has been hydrated with file content via H2_READ_FILE_RES */
  contentLoaded?: boolean;
  /** True while an H2_READ_FILE_REQ is currently in flight */
  isLoadingContent?: boolean;
  /** Error message if lazy content loading failed */
  loadError?: string;
  isDirectory?: boolean;
  /** For directories in depth-limited trees: false means deeper children have not been fetched yet */
  childrenLoaded?: boolean;
  /** True while an H2_LIST_FOLDER_REQ for this folder is in flight */
  isLoadingChildren?: boolean;
  /** Whether this item belongs to a full driveRoot browse (outside launchedScope) */
  driveRoot?: boolean;
  cloudProvider: CloudProvider;
  mimeType?: string;
  contentType?: 'text' | 'binary';
  encoding?: 'utf-8' | 'base64';
  size?: number;
  modifiedMs?: number;
  lastModified?: string;
  isDirty?: boolean;
  isBinary?: boolean;
  binaryUrl?: string;
}

export interface FileTreeNode {
  id: string;
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileTreeNode[];
  file?: CloudFile;
}

export const BRIDGE_STATUS_TAB_ID = '__bridge_status__' as const;
export const BRIDGE_DEBUGGER_TAB_ID = '__bridge_debugger__' as const;
export const PREFERENCES_TAB_ID = '__preferences__' as const;
export const SYSTEM_SHORTCUTS_TAB_ID = '__system_shortcuts__' as const;
export const CUSTOM_SHORTCUTS_TAB_ID = '__custom_shortcuts__' as const;

export type OpenTabKind =
  | 'file'
  | 'bridge-status'
  | 'bridge-debugger'
  | 'preferences'
  | 'system-shortcuts'
  | 'custom-shortcuts';

export interface OpenTab {
  fileId: string;
  path: string;
  title: string;
  kind?: OpenTabKind;
  isDirty?: boolean;
  previewMode?: 'code' | 'preview' | 'split';
}

export interface ExtensionHandshakeInfo {
  name: string;
  version: string;
  supportedVersions?: string[];
  sessionId: string;
  sessionMode?: H2SessionMode;
  accessMode?: H2AccessMode;
  provider: CloudProvider;
  rootName?: string;
  rootFolderId?: string;
  launchedItemType?: 'folder' | 'file' | 'workspace';
  primaryRelativePath?: string;
  launchedScope?: H2LaunchedScope | null;
  driveRootActive?: boolean;
  drives?: Record<string, H2DriveStatus>;
  capabilities?: H2Capabilities;
  stats?: {
    totalFolders: number;
    totalFiles: number;
    totalBytes: number;
  };
  connectedAt?: string;
  latencyMs?: number;
}

export interface DispatchTargetInfo {
  url: string;
  origin: string;
  host: string;
  protocol: string;
  port: string;
  postMessageTarget: string;
  sessionId: string | null;
}

export type H2MessageType =
  | 'H2_BRIDGE_READY'
  | 'H2_CONNECT_REQ'
  | 'H2_CONNECT_RES'
  | 'H2_WORKSPACE_TREE_REQ'
  | 'H2_WORKSPACE_TREE'
  | 'H2_LIST_FOLDER_REQ'
  | 'H2_LIST_FOLDER_RES'
  | 'H2_STAT_FILE_REQ'
  | 'H2_STAT_FILE_RES'
  | 'H2_READ_FILE_REQ'
  | 'H2_READ_FILE_RES'
  | 'H2_SAVE_FILE_REQ'
  | 'H2_SAVE_FILE_RES'
  | 'H2_DELETE_FILE_REQ'
  | 'H2_DELETE_FILE_RES'
  | 'H2_CREATE_FOLDER_REQ'
  | 'H2_CREATE_FOLDER_RES'
  | 'H2_DELETE_FOLDER_REQ'
  | 'H2_DELETE_FOLDER_RES'
  | 'H2_MOVE_FILE_REQ'
  | 'H2_MOVE_FILE_RES'
  | 'H2_MOVE_FOLDER_REQ'
  | 'H2_MOVE_FOLDER_RES'
  | 'H2_OBSERVE_FILE_REQ'
  | 'H2_OBSERVE_FILE_RES'
  | 'H2_OBSERVE_FOLDER_REQ'
  | 'H2_OBSERVE_FOLDER_RES'
  | 'H2_UNOBSERVE_REQ'
  | 'H2_UNOBSERVE_RES'
  | 'H2_FILE_CHANGED_EVENT'
  | 'H2_FOLDER_CHANGED_EVENT'
  | 'H2_OPEN_TARGET_EVENT'
  | 'H2_DISCONNECT_REQ'
  | 'H2_DISCONNECT_RES'
  | 'H2_SYSTEM_EVENT';

export interface BridgeMessage {
  id: string;
  direction: 'incoming' | 'outgoing' | 'event';
  /** Known v1.7 protocol message type, with autocomplete preserved alongside arbitrary strings */
  type: H2MessageType | (string & {});
  requestId?: string;
  sessionId?: string | null;
  channel?: 'postMessage' | 'system';
  payload: any;
  response?: any;
  status?: 'sent' | 'received' | 'error' | 'timeout';
  roundtripMs?: number;
  timestamp: number;
  formattedTime: string;
  dispatchInfo?: DispatchTargetInfo;
}

export type EditorTheme = 'freshfood-dark' | 'freshfood-cyber' | 'freshfood-light' | 'vs-dark' | 'vs' | 'hc-black';

export type UiColorMode = 'light' | 'dark';

export type DirectStartupDriveMode = 'all' | 'single' | 'none';

export interface SelectedExplorerFolder {
  provider: CloudProvider;
  path: string;
  folderId?: string;
}

/**
 * Persisted IDE user preferences stored in localStorage and exported/imported via JSON.
 * Strictly separate from Clockie H2 bridge sessionId (which stays in per-tab sessionStorage).
 */
export interface IdeSettings {
  /** Whole-IDE shell color mode ('light' | 'dark') */
  colorMode: UiColorMode;
  /** Active Monaco Editor syntax/color theme */
  editorTheme: EditorTheme;
  /** Remembered Monaco theme for Dark mode */
  lastDarkEditorTheme: EditorTheme;
  /** Remembered Monaco theme for Light mode */
  lastLightEditorTheme: EditorTheme;
  /** Editor font size in pixels */
  fontSize: number;
  /** Spaces per indentation tab */
  tabSize: number;
  /** Wrap long lines in Monaco */
  wordWrap: boolean;
  /** Show code minimap in Monaco */
  minimap: boolean;
  /** Primary sidebar width in pixels */
  sidebarWidth: number;
  /** Whether the primary sidebar is visible */
  sidebarOpen: boolean;
  /** Whether loaded sidebar folders start expanded by default (false = contracted) */
  sidebarDefaultFoldersExpanded: boolean;
  /** Preferred cloud provider for exporting preferences JSON (e.g. "pcloud") */
  preferencesExportProvider: string;
  /** Preferred cloud folder path for exporting preferences JSON (e.g. "2026/downloads") */
  preferencesExportFolder: string;
  /** Preferred filename for exporting preferences JSON */
  preferencesExportFilename: string;
  /** When true, the default export filename updates to today's date automatically */
  preferencesUseAutoDateFilename: boolean;
  /** Most recent cloud provider used when importing preferences JSON */
  preferencesLastImportProvider: string;
  /** Most recent cloud folder path used when importing preferences JSON */
  preferencesLastImportFolder: string;
  /** Most recent filename used when importing preferences JSON */
  preferencesLastImportFile: string;
  /** Which drives to load on direct startup ('all' | 'single' | 'none') */
  directStartupDriveMode: DirectStartupDriveMode;
  /** Selected drive key when directStartupDriveMode is 'single' */
  directStartupDrive: string;
  /** Locally cached list of drive keys discovered from Clockie H2 for offline preferences UI */
  knownBridgeDrives: string[];
  /** Cloud or local drive key paired with the default startup / new-file folder (e.g. 'pcloud', 'gdrive', 'local') */
  defaultStartupFolderDrive: string;
  /** Default folder shown in Explorer and pre-filled in Save As on direct bridge startup and Clockie H2 shortcut launches */
  monarchShortcutFolder: string;
  /** User-defined keyboard shortcut overrides keyed by command ID (e.g. { "file.save": "Alt+S" }) */
  customShortcuts: Record<string, string>;
}

