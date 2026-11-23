/**
 * Full-Page Extension Bridge Status Editor Tab View.
 * Displays Clockie H2 Bridge v1.6 connection status, Connect/Disconnect controls,
 * per-tab sessionStorage details, drives, capabilities (including maxPayloadBytes),
 * active real-time file/folder observations, live message stream, and protocol spec.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Window.postMessage: https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage
 * - Window.sessionStorage: https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage
 * - Document.prerendering: https://developer.mozilla.org/en-US/docs/Web/API/Document/prerendering
 */

import React, { useState } from 'react';
import {
  X,
  Radio,
  Trash2,
  Terminal,
  ShieldCheck,
  FileCode,
  Plug,
  HardDrive,
  AlertTriangle,
  Lock,
  Eye,
  StopCircle,
} from 'lucide-react';
import {
  BridgeMessage,
  ExtensionStatus,
  ExtensionHandshakeInfo,
  H2ActiveObservation,
} from '../types/ide';
import { H2_SESSION_STORAGE_KEY } from '../utils/h2BridgeClient';
import { formatFileSize } from '../utils/fileSystem';

interface ExtensionBridgeStatusPageProps {
  sessionId: string | null;
  extensionStatus: ExtensionStatus;
  handshakeInfo: ExtensionHandshakeInfo | null;
  connectionError: string | null;
  connectionReasonCode: string | null;
  messagesLog: BridgeMessage[];
  activeObservations?: H2ActiveObservation[];
  onUnobserve?: (observationId: string) => void;
  onConnectBridge: () => void;
  onStopBridge: () => void;
  onClearLogs: () => void;
  onClose: () => void;
}

export const ExtensionBridgeStatusPage: React.FC<ExtensionBridgeStatusPageProps> = ({
  sessionId,
  extensionStatus,
  handshakeInfo,
  connectionError,
  connectionReasonCode,
  messagesLog,
  activeObservations = [],
  onUnobserve,
  onConnectBridge,
  onStopBridge,
  onClearLogs,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'status' | 'protocol'>('status');

  const capabilityEntries: Array<{
    key: keyof NonNullable<ExtensionHandshakeInfo['capabilities']>;
    label: string;
    isBytes?: boolean;
  }> = [
    { key: 'lazyTree', label: 'Lazy Tree' },
    { key: 'lazyRead', label: 'Lazy Read' },
    { key: 'listFolder', label: 'List Folder' },
    { key: 'workspaceTreeDepth', label: 'Tree Depth' },
    { key: 'multiDrive', label: 'Multi-Drive' },
    { key: 'driveRootSwitch', label: 'Drive Root Switch' },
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

  const protocolMessages = [
    {
      type: 'Type 0: H2_BRIDGE_READY',
      direction: 'Extension -> Web App',
      desc: 'Emitted at document_start & DOMContentLoaded when bridge listeners are ready (deferred while document.prerendering === true).',
    },
    {
      type: 'Type 1a/1b: H2_CONNECT_REQ / H2_CONNECT_RES',
      direction: 'Strict v1.6 Startup',
      desc: 'Connects with protocolVersion: "1.6", supportedVersions: ["1.6"], and previousSessionId from sessionStorage; persists sessions in chrome.storage.session across MV3 SW restarts and tab swaps.',
    },
    {
      type: 'Type 2a: H2_WORKSPACE_TREE_REQ / H2_WORKSPACE_TREE',
      direction: 'Bidirectional',
      desc: 'Requests depth-limited metadata trees (with normalized file revisions) with optional provider and driveRoot: true/false.',
    },
    {
      type: 'Type 2b/2c: H2_LIST_FOLDER_REQ / H2_LIST_FOLDER_RES',
      direction: 'Bidirectional',
      desc: 'Lazily expands folders with childrenLoaded: false (supports driveRoot switching).',
    },
    {
      type: 'Type 3a/3b: H2_STAT_FILE_REQ / H2_STAT_FILE_RES',
      direction: 'Lightweight Stat',
      desc: 'Fetches exists, fileId, normalized revision, modifiedMs, and sizeBytes without downloading file bytes.',
    },
    {
      type: 'Type 4a/4b: H2_READ_FILE_REQ / H2_READ_FILE_RES',
      direction: 'Text & Base64 Binary',
      desc: 'Lazily reads utf-8 text or base64 binary files (including SQLite DBs up to 32 MB) and returns revision.',
    },
    {
      type: 'Type 5a/5b: H2_SAVE_FILE_REQ / H2_SAVE_FILE_RES',
      direction: 'Optimistic Concurrency',
      desc: 'Saves text or base64 binary files with optional expectedRevision (or "NONE" for create-only); returns CONFLICT on external changes.',
    },
    {
      type: 'Type 6a/6b: H2_DELETE_FILE_REQ / H2_DELETE_FILE_RES',
      direction: 'Readwrite Only',
      desc: 'Deletes or trashes individual files.',
    },
    {
      type: 'Type 7a/7b: H2_CREATE_FOLDER_REQ / H2_CREATE_FOLDER_RES',
      direction: 'Readwrite Only',
      desc: 'Creates nested folders in the cloud and returns folderId, folderName, and relativePath.',
    },
    {
      type: 'Type 8a/8b: H2_DELETE_FOLDER_REQ / H2_DELETE_FOLDER_RES',
      direction: 'Readwrite Only',
      desc: 'Recursively deletes or trashes a folder by relativePath or folderId.',
    },
    {
      type: 'Type 9a/9b: H2_MOVE_FILE_REQ / H2_MOVE_FILE_RES',
      direction: 'Same-Drive Native',
      desc: 'Native same-drive file move or rename (cross-drive moves are disallowed).',
    },
    {
      type: 'Type 10a/10b: H2_MOVE_FOLDER_REQ / H2_MOVE_FOLDER_RES',
      direction: 'Same-Drive Native',
      desc: 'Native same-drive folder pointer move or rename (rejects self/descendant targets).',
    },
    {
      type: 'Type 11a/11b: H2_OBSERVE_FILE_REQ / H2_OBSERVE_FILE_RES',
      direction: 'Real-Time Watch',
      desc: 'Subscribes to live change events for a single file; reports watchQuality (cloud-push, cloud-poll, native, local-poll).',
    },
    {
      type: 'Type 12a/12b: H2_OBSERVE_FOLDER_REQ / H2_OBSERVE_FOLDER_RES',
      direction: 'Real-Time Watch',
      desc: 'Subscribes to live file/folder change events within a folder (direct or recursive).',
    },
    {
      type: 'Type 13a/13b: H2_UNOBSERVE_REQ / H2_UNOBSERVE_RES',
      direction: 'Real-Time Watch',
      desc: 'Stops a specific observationId or all observations ({ all: true }) for this session.',
    },
    {
      type: 'Type 14 & 15: H2_FILE_CHANGED_EVENT / H2_FOLDER_CHANGED_EVENT',
      direction: 'Unsolicited Push',
      desc: 'Live push events (no requestId) with eventType, revision, and originSessionId for echo suppression.',
    },
    {
      type: 'Type 16a/16b: H2_DISCONNECT_REQ / H2_DISCONNECT_RES',
      direction: 'Bidirectional',
      desc: 'Tears down active session and watchers cleanly and clears sessionStorage.',
    },
  ];

  return (
    <div className="h-full w-full flex flex-col bg-white dark:bg-[#0f0f11] select-auto overflow-hidden">
      {/* Page Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/80 shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
            <Radio className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span>Extension Bridge Status</span>
              <span className="text-xs px-2 py-0.5 rounded-full font-mono bg-blue-50 dark:bg-blue-950/70 border border-blue-200 dark:border-blue-500/40 text-blue-700 dark:text-blue-300 font-normal">
                H2_CLOUD_BRIDGE v1.6
              </span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Prerender-safe zero-URL sessionStorage binding, MV3 session persistence, structured SESSION_EXPIRED recovery, real-time observation, and binary Base64 transfer.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 text-xs font-medium transition"
          title="Close Extension Bridge Status tab (Esc)"
        >
          <X className="w-3.5 h-3.5" />
          <span>Close</span>
          <kbd className="text-[10px] font-mono text-slate-500 dark:text-zinc-400 bg-slate-100 dark:bg-zinc-900 px-1 rounded">
            Esc
          </kbd>
        </button>
      </div>

      {/* Connection Bar */}
      <div className="px-6 py-3 bg-slate-100/80 dark:bg-zinc-900/40 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          <div
            className={`flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border ${
              extensionStatus === 'connected'
                ? 'bg-emerald-50 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40'
                : extensionStatus === 'connecting'
                ? 'bg-blue-50 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-500/40'
                : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-300 dark:border-red-500/40'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                extensionStatus === 'connected'
                  ? 'bg-emerald-500 dark:bg-emerald-400'
                  : extensionStatus === 'connecting'
                  ? 'bg-blue-500 dark:bg-blue-400 animate-pulse'
                  : 'bg-red-500 dark:bg-red-400'
              }`}
            />
            <span>
              {extensionStatus === 'connected'
                ? `Connected (${handshakeInfo?.sessionMode || 'direct'})`
                : extensionStatus === 'connecting'
                ? 'Connecting...'
                : 'Disconnected'}
            </span>
          </div>

          {handshakeInfo?.accessMode === 'readonly' && (
            <span className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-red-50 dark:bg-red-950/70 text-red-700 dark:text-red-300 border border-red-300 dark:border-red-500/40">
              <Lock className="w-3 h-3" />
              Read-Only
            </span>
          )}

          <span className="text-xs text-slate-600 dark:text-zinc-400 font-mono">
            Session: <strong className="text-slate-900 dark:text-zinc-200">{sessionId || 'none'}</strong>
          </span>

          {handshakeInfo && (
            <span className="text-xs text-slate-600 dark:text-zinc-400 font-mono">
              Provider: <strong className="text-emerald-700 dark:text-emerald-400">{handshakeInfo.provider}</strong>
              {typeof handshakeInfo.latencyMs === 'number' && (
                <span className="text-slate-400 dark:text-zinc-500"> | {handshakeInfo.latencyMs}ms</span>
              )}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {(extensionStatus === 'connected' || extensionStatus === 'connecting') && (
            <button
              type="button"
              onClick={onStopBridge}
              className="px-2.5 py-1 text-xs rounded bg-red-50 dark:bg-red-950/80 hover:bg-red-100 dark:hover:bg-red-900 text-red-700 dark:text-red-200 border border-red-300 dark:border-red-700/60 transition"
            >
              Disconnect
            </button>
          )}

          <button
            type="button"
            onClick={onConnectBridge}
            className="px-2.5 py-1 text-xs rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium transition flex items-center gap-1"
            title="Send H2_CONNECT_REQ (Protocol v1.6)"
          >
            <Plug className="w-3 h-3" />
            <span>Connect (H2_CONNECT_REQ)</span>
          </button>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex items-center gap-1 px-6 pt-2 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#141416] text-xs shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('status')}
          className={`px-4 py-2 border-b-2 font-medium transition ${
            activeTab === 'status'
              ? 'border-emerald-600 dark:border-emerald-500 text-emerald-700 dark:text-emerald-400'
              : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
          }`}
        >
          Session, Drives & Stream ({messagesLog.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('protocol')}
          className={`px-4 py-2 border-b-2 font-medium transition ${
            activeTab === 'protocol'
              ? 'border-blue-600 dark:border-blue-500 text-blue-700 dark:text-blue-400'
              : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
          }`}
        >
          Protocol v1.6 Specification
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-6 bg-white dark:bg-[#0f0f11]">
        <div className="max-w-5xl mx-auto">
          {activeTab === 'status' && (
            <div className="space-y-5">
              {/* Connection refusal / authorization notice */}
              {connectionError && (
                <div className="p-4 rounded-xl border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-950/30 flex items-start gap-3 text-xs text-red-800 dark:text-red-200">
                  <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-semibold text-red-950 dark:text-white">
                      Extension Connection Notice
                      {connectionReasonCode ? ` (${connectionReasonCode})` : ''}
                    </div>
                    <p className="text-red-700 dark:text-red-200/90">{connectionError}</p>
                    {connectionReasonCode === 'ORIGIN_NOT_AUTHORIZED' && (
                      <p className="text-slate-700 dark:text-zinc-300 text-[11px]">
                        Authorize <code className="font-mono text-blue-700 dark:text-blue-300">{window.location.origin}</code> in the extension settings or launch directly from the File Manager.
                      </p>
                    )}
                    {connectionReasonCode === 'UNSUPPORTED_VERSION' && (
                      <p className="text-slate-700 dark:text-zinc-300 text-[11px]">
                        This web app requires H2_CLOUD_BRIDGE v1.6. Update your Clockie H2 extension to v1.6+.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Zero-URL Session Binding Summary */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/60 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-zinc-200">Zero-URL Session Storage</div>
                  <div className="text-slate-600 dark:text-zinc-400 font-mono text-[11px] mt-0.5">
                    sessionStorage[&quot;{H2_SESSION_STORAGE_KEY}&quot;] = {sessionId || 'null'}
                  </div>
                </div>
                {handshakeInfo?.launchedScope && (
                  <div className="text-right font-mono text-[11px] text-blue-700 dark:text-blue-300">
                    launchedScope: {handshakeInfo.launchedScope.provider}:{handshakeInfo.launchedScope.rootName} ({handshakeInfo.launchedScope.launchedItemType})
                  </div>
                )}
              </div>

              {/* Drives & Capabilities */}
              {handshakeInfo && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 space-y-2">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-200 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Capabilities ({handshakeInfo.accessMode || 'readwrite'})</span>
                    </h4>
                    <div className="flex flex-wrap gap-1.5">
                      {capabilityEntries.map(({ key, label, isBytes }) => {
                        const rawVal = handshakeInfo.capabilities?.[key];
                        const isNumber = typeof rawVal === 'number';
                        const isTruthy = Boolean(rawVal);
                        const displayValue = isNumber
                          ? isBytes
                            ? formatFileSize(rawVal)
                            : String(rawVal)
                          : isTruthy
                          ? 'yes'
                          : 'no';
                        return (
                          <span
                            key={key}
                            className={`px-2 py-0.5 rounded text-[11px] font-mono border ${
                              isTruthy
                                ? isNumber
                                  ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-500/30'
                                  : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/30'
                                : 'bg-white dark:bg-zinc-950 text-slate-500 dark:text-zinc-500 border-slate-200 dark:border-zinc-800'
                            }`}
                          >
                            {label}: {displayValue}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div className="p-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 space-y-2 text-xs font-mono text-slate-700 dark:text-zinc-300">
                    <h4 className="font-sans font-semibold text-slate-900 dark:text-zinc-200 flex items-center gap-2">
                      <HardDrive className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>Connected Drives & Workspace</span>
                    </h4>
                    <div>
                      Root: <span className="text-slate-900 dark:text-white">{handshakeInfo.rootName || '-'}</span>
                    </div>
                    <div>
                      Session Mode: <span className="text-blue-700 dark:text-blue-300">{handshakeInfo.sessionMode || 'direct'}</span>
                      {' | '}
                      Version: <span className="text-emerald-700 dark:text-emerald-300">{handshakeInfo.version}</span>
                    </div>
                    {handshakeInfo.drives && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {Object.entries(handshakeInfo.drives).map(([drive, status]) => (
                          <span
                            key={drive}
                            className={`px-2 py-0.5 rounded text-[10.5px] border ${
                              status.connected
                                ? status.visible
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/30'
                                  : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-500/30'
                                : 'bg-white dark:bg-zinc-950 text-slate-500 dark:text-zinc-500 border-slate-200 dark:border-zinc-800'
                            }`}
                          >
                            {drive}: {status.connected ? (status.visible ? 'connected' : 'hidden-in-sidebar') : 'offline'}
                          </span>
                        ))}
                      </div>
                    )}
                    {handshakeInfo.stats && (
                      <div className="pt-1 flex items-center gap-1.5">
                        <FileCode className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-emerald-700 dark:text-emerald-400">
                          {handshakeInfo.stats.totalFolders} folders, {handshakeInfo.stats.totalFiles} files
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Active v1.6 Real-Time File & Folder Observations */}
              {extensionStatus === 'connected' && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-200 flex items-center gap-2">
                      <Eye className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>Active Live Observations ({activeObservations.length})</span>
                    </h4>
                    <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                      Auto-watches the currently active cloud file
                    </span>
                  </div>

                  {activeObservations.length === 0 ? (
                    <div className="text-[11px] text-slate-500 dark:text-zinc-500 italic">
                      No active observations. Open a cloud-backed file to subscribe via H2_OBSERVE_FILE_REQ.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {activeObservations.map(obs => (
                        <div
                          key={obs.observationId}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-[11px] font-mono"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30 text-[10px]">
                              {obs.targetType}
                            </span>
                            <span className="text-slate-900 dark:text-zinc-100 truncate">
                              {obs.provider}/{obs.relativePath || '/'}
                            </span>
                            {obs.watchQuality && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 text-[10px]">
                                {obs.watchQuality}
                              </span>
                            )}
                            {typeof obs.pollIntervalMs === 'number' && (
                              <span className="text-slate-500 dark:text-zinc-400 text-[10px]">
                                poll: {obs.pollIntervalMs}ms
                              </span>
                            )}
                          </div>
                          {onUnobserve && (
                            <button
                              type="button"
                              onClick={() => onUnobserve(obs.observationId)}
                              className="px-2 py-0.5 rounded bg-red-50 dark:bg-red-950/70 hover:bg-red-100 dark:hover:bg-red-900 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-500/30 text-[10px] font-sans font-medium flex items-center gap-1 transition"
                              title="Send H2_UNOBSERVE_REQ"
                            >
                              <StopCircle className="w-3 h-3" />
                              <span>Stop</span>
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Live Message Log */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    <Terminal className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Real-Time Bridge Message Log</span>
                  </div>
                  <button
                    type="button"
                    onClick={onClearLogs}
                    className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-zinc-400 hover:text-red-600 dark:hover:text-red-400 transition"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear Log</span>
                  </button>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 p-3 max-h-[360px] overflow-y-auto font-mono text-xs space-y-2">
                  {messagesLog.length === 0 ? (
                    <div className="text-slate-500 dark:text-zinc-500 text-center py-6 italic text-[11px]">
                      No bridge messages recorded yet. Click Connect (H2_CONNECT_REQ) to test the extension bridge.
                    </div>
                  ) : (
                    messagesLog.map(msg => (
                      <div
                        key={msg.id}
                        className="p-2.5 rounded bg-white dark:bg-zinc-900/80 border border-slate-200 dark:border-zinc-800 text-[11px] select-text"
                      >
                        <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 pb-1 mb-1 border-b border-slate-200 dark:border-zinc-800/60">
                          <span
                            className={`px-1.5 py-0.5 rounded font-semibold text-[10px] ${
                              msg.direction === 'incoming'
                                ? 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30'
                                : msg.direction === 'outgoing'
                                ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                                : 'bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-500/30'
                            }`}
                          >
                            {msg.direction}
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-white">{msg.type}</span>
                          <span className="text-slate-400 dark:text-zinc-500 text-[10px]">{msg.formattedTime}</span>
                        </div>
                        <pre className="text-slate-700 dark:text-zinc-300 text-[10px] overflow-x-auto whitespace-pre-wrap">
                          {JSON.stringify(msg.payload, null, 2)}
                        </pre>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'protocol' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-blue-300 dark:border-blue-500/30 bg-blue-50 dark:bg-blue-950/20 text-xs text-slate-700 dark:text-zinc-300 space-y-1.5">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Zero-URL Session, Prerendering & MV3 Persistence Rules (v1.6)
                </div>
                <p>
                  URLs stay 100% clean (no <code className="text-red-700 dark:text-red-300 font-mono">#h2Session</code> or{' '}
                  <code className="text-red-700 dark:text-red-300 font-mono">?h2Session</code>). The active sessionId lives only in{' '}
                  <code className="text-emerald-700 dark:text-emerald-300 font-mono">
                    window.sessionStorage[&quot;{H2_SESSION_STORAGE_KEY}&quot;]
                  </code>{' '}
                  and persists across MV3 service worker restarts and tab swaps in Clockie H2.
                </p>
                <p>
                  Startup defers cleanly while <code className="text-blue-700 dark:text-blue-300 font-mono">document.prerendering === true</code>,
                  and any post-connect <code className="text-red-700 dark:text-red-300 font-mono">SESSION_EXPIRED</code> error in direct mode triggers a single-flight silent reconnect + retry.
                </p>
                <p>
                  Replies are accepted only when <code className="text-blue-700 dark:text-blue-300 font-mono">event.source === window</code>,{' '}
                  <code className="text-blue-700 dark:text-blue-300 font-mono">protocol === &quot;H2_CLOUD_BRIDGE&quot;</code>, and{' '}
                  <code className="text-blue-700 dark:text-blue-300 font-mono">__h2FromExtension === true</code>.
                </p>
              </div>

              <div className="border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-zinc-800 bg-slate-50 dark:bg-zinc-900/40">
                {protocolMessages.map(item => (
                  <div
                    key={item.type}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                        {item.type}
                      </div>
                      <div className="text-slate-600 dark:text-zinc-400 mt-0.5">{item.desc}</div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-700 text-blue-700 dark:text-blue-300 font-mono text-[11px] shrink-0 self-start sm:self-center">
                      {item.direction}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
