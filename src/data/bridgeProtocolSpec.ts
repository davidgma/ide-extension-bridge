/**
 * Clockie H2 Cloud Bridge Protocol v1.7 Reference Specification & Capability Descriptors.
 *
 * Single source of truth shared by ExtensionBridgeStatusPage and ShortcutsModal
 * (Help -> Bridge Documentation) so protocol documentation never drifts out of sync.
 *
 * Official Documentation:
 * - Window.postMessage (MDN): https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage
 * - Chrome Extensions MV3: https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3
 */

import { ExtensionHandshakeInfo } from '../types/ide';

export interface BridgeCapabilityDescriptor {
  key: keyof NonNullable<ExtensionHandshakeInfo['capabilities']>;
  label: string;
  isBytes?: boolean;
}

export interface BridgeProtocolMessageSpec {
  type: string;
  direction: string;
  description: string;
}

export interface BridgeProtocolHighlight {
  title: string;
  description: string;
}

/** Ordered list of v1.7 bridge capabilities rendered in the Extension Bridge Status view */
export const BRIDGE_CAPABILITY_DESCRIPTORS: ReadonlyArray<BridgeCapabilityDescriptor> = [
  { key: 'lazyTree', label: 'Lazy Tree' },
  { key: 'lazyRead', label: 'Lazy Read' },
  { key: 'listFolder', label: 'List Folder' },
  { key: 'workspaceTreeDepth', label: 'Tree Depth' },
  { key: 'multiDrive', label: 'Multi-Drive' },
  { key: 'driveRootSwitch', label: 'Drive Root Switch' },
  { key: 'launchedDrivePaths', label: 'Launched Drive Paths' },
  { key: 'pushOpenTarget', label: 'Push Open Target' },
  { key: 'statFile', label: 'Stat File' },
  { key: 'observeFiles', label: 'Observe Files' },
  { key: 'observeFolders', label: 'Observe Folders' },
  { key: 'expectedRevision', label: 'Expected Revision' },
  { key: 'binaryBase64', label: 'Binary Base64' },
  { key: 'maxPayloadBytes', label: 'Max Payload', isBytes: true },
  { key: 'save', label: 'Save Files' },
  { key: 'createFiles', label: 'Create Files' },
  { key: 'createFolders', label: 'Create Folders' },
  { key: 'deleteFiles', label: 'Delete Files' },
  { key: 'deleteFolders', label: 'Delete Folders' },
  { key: 'moveFiles', label: 'Move Files' },
  { key: 'moveFolders', label: 'Move Folders' },
  { key: 'nativeMove', label: 'Native Move' },
  { key: 'crossDriveMove', label: 'Cross-Drive Move' },
  { key: 'trashByDefault', label: 'Trash by Default' },
];

/** Detailed H2_CLOUD_BRIDGE v1.7 message specification catalog */
export const BRIDGE_PROTOCOL_MESSAGES: ReadonlyArray<BridgeProtocolMessageSpec> = [
  {
    type: 'Type 0: H2_BRIDGE_READY',
    direction: 'Extension -> Web App',
    description:
      'Emitted at document_start & DOMContentLoaded with supportedVersions when bridge listeners are ready (deferred while document.prerendering === true).',
  },
  {
    type: 'Type 1a/1b: H2_CONNECT_REQ / H2_CONNECT_RES',
    direction: 'v1.7+ Negotiation',
    description:
      'Negotiates protocolVersion via supportedVersions: ["1.7"] -> negotiatedVersion, returns full drive-root launchedScope metadata (driveRelativePath, parentRelativePath, fileId/folderId), and persists sessions across MV3 SW restarts and tab swaps.',
  },
  {
    type: 'Type 2a: H2_WORKSPACE_TREE_REQ / H2_WORKSPACE_TREE',
    direction: 'Bidirectional',
    description:
      'Requests depth-limited metadata trees (with normalized file revisions) with optional provider and driveRoot: true/false.',
  },
  {
    type: 'Type 2b/2c: H2_LIST_FOLDER_REQ / H2_LIST_FOLDER_RES',
    direction: 'Bidirectional',
    description:
      'Lazily expands folders with childrenLoaded: false (supports driveRoot switching).',
  },
  {
    type: 'Type 3a/3b: H2_STAT_FILE_REQ / H2_STAT_FILE_RES',
    direction: 'Lightweight Stat',
    description:
      'Fetches exists, fileId, normalized revision, modifiedMs, and sizeBytes without downloading file bytes.',
  },
  {
    type: 'Type 4a/4b: H2_READ_FILE_REQ / H2_READ_FILE_RES',
    direction: 'Text & Base64 Binary',
    description:
      'Lazily reads utf-8 text or base64 binary files (including SQLite DBs up to 32 MB) and returns revision.',
  },
  {
    type: 'Type 5a/5b: H2_SAVE_FILE_REQ / H2_SAVE_FILE_RES',
    direction: 'Optimistic Concurrency',
    description:
      'Saves text or base64 binary files with optional expectedRevision (or "NONE" for create-only); returns CONFLICT on external changes.',
  },
  {
    type: 'Type 6a/6b: H2_DELETE_FILE_REQ / H2_DELETE_FILE_RES',
    direction: 'Readwrite Only',
    description: 'Deletes or trashes individual files.',
  },
  {
    type: 'Type 7a/7b: H2_CREATE_FOLDER_REQ / H2_CREATE_FOLDER_RES',
    direction: 'Readwrite Only',
    description:
      'Creates nested folders in the cloud and returns folderId, folderName, and relativePath.',
  },
  {
    type: 'Type 8a/8b: H2_DELETE_FOLDER_REQ / H2_DELETE_FOLDER_RES',
    direction: 'Readwrite Only',
    description: 'Recursively deletes or trashes a folder by relativePath or folderId.',
  },
  {
    type: 'Type 9a/9b: H2_MOVE_FILE_REQ / H2_MOVE_FILE_RES',
    direction: 'Same-Drive Native',
    description: 'Native same-drive file move or rename (cross-drive moves are disallowed).',
  },
  {
    type: 'Type 10a/10b: H2_MOVE_FOLDER_REQ / H2_MOVE_FOLDER_RES',
    direction: 'Same-Drive Native',
    description:
      'Native same-drive folder pointer move or rename (rejects self/descendant targets).',
  },
  {
    type: 'Type 11a/11b: H2_OBSERVE_FILE_REQ / H2_OBSERVE_FILE_RES',
    direction: 'Real-Time Watch',
    description:
      'Subscribes to live change events for a single file; reports watchQuality (cloud-push, cloud-poll, native, local-poll).',
  },
  {
    type: 'Type 12a/12b: H2_OBSERVE_FOLDER_REQ / H2_OBSERVE_FOLDER_RES',
    direction: 'Real-Time Watch',
    description:
      'Subscribes to live file/folder change events within a folder (direct or recursive).',
  },
  {
    type: 'Type 13a/13b: H2_UNOBSERVE_REQ / H2_UNOBSERVE_RES',
    direction: 'Real-Time Watch',
    description:
      'Stops a specific observationId or all observations ({ all: true }) for this session.',
  },
  {
    type: 'Type 14 & 15: H2_FILE_CHANGED_EVENT / H2_FOLDER_CHANGED_EVENT',
    direction: 'Unsolicited Push',
    description:
      'Live push events (no requestId) with eventType, revision, and originSessionId for echo suppression.',
  },
  {
    type: 'Type 16a/16b: H2_DISCONNECT_REQ / H2_DISCONNECT_RES',
    direction: 'Bidirectional',
    description: 'Tears down active session and watchers cleanly and clears sessionStorage.',
  },
  {
    type: 'Type 17: H2_OPEN_TARGET_EVENT',
    direction: 'Unsolicited Push',
    description:
      'Opens a file (with full drive-root relativePath and parentRelativePath) in a new or existing editor tab, or focuses a folder in Explorer, inside an already-open IDE session without reloading the page.',
  },
];

/** Concise grouped protocol highlights displayed in the Bridge Documentation modal */
export const BRIDGE_PROTOCOL_DOC_HIGHLIGHTS: ReadonlyArray<BridgeProtocolHighlight> = [
  {
    title: 'H2_BRIDGE_READY',
    description:
      'Emitted at document_start & DOMContentLoaded with supportedVersions when extension listeners attach (deferred automatically while Chrome prerenders a tab).',
  },
  {
    title: 'H2_CONNECT_REQ / H2_CONNECT_RES',
    description:
      'v1.7+ multi-version negotiation with full drive-root launchedScope metadata, MV3 session persistence, tab-swap survival, structured SESSION_EXPIRED direct-mode auto-recovery, and capabilities.',
  },
  {
    title: 'H2_WORKSPACE_TREE_REQ / H2_LIST_FOLDER_REQ',
    description:
      'Depth-limited, multi-drive & driveRoot-switchable folder trees with normalized file revisions.',
  },
  {
    title: 'H2_STAT_FILE_REQ / H2_STAT_FILE_RES',
    description: 'Lightweight metadata and revision check without downloading file bytes.',
  },
  {
    title: 'H2_READ_FILE_REQ / H2_READ_FILE_RES',
    description:
      'Lazy and concurrent (Promise.all) utf-8 text or base64 binary transfer (including SQLite databases up to 32 MB).',
  },
  {
    title: 'H2_SAVE_FILE_REQ (expectedRevision)',
    description:
      'Optimistic concurrency cloud saves (and "NONE" create-only guard) returning CONFLICT if edited externally.',
  },
  {
    title: 'H2_CREATE_FOLDER_REQ / H2_DELETE_FOLDER_REQ / H2_DELETE_FILE_REQ',
    description: 'Dedicated folder and file management.',
  },
  {
    title: 'H2_MOVE_FILE_REQ / H2_MOVE_FOLDER_REQ',
    description:
      'Same-drive native pointer-based moves & renames with overwrite/collision handling.',
  },
  {
    title: 'H2_OBSERVE_FILE / H2_OBSERVE_FOLDER / H2_UNOBSERVE',
    description:
      'Real-time live watches emitting unsolicited H2_FILE_CHANGED_EVENT and H2_FOLDER_CHANGED_EVENT push notifications with echo suppression.',
  },
  {
    title: 'H2_OPEN_TARGET_EVENT',
    description:
      'Unsolicited push event from Clockie H2 File Manager that opens a cloud file in a new or focused editor tab (or expands a folder in Explorer) without reloading the IDE tab.',
  },
  {
    title: 'H2_DISCONNECT_REQ / H2_DISCONNECT_RES',
    description: 'Clean watcher & session teardown and sessionStorage cleanup.',
  },
];
