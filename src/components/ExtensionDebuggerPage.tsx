/**
 * Full-Page Extension Bridge Debugger Editor Tab View.
 * Displays live outgoing/incoming message packets, requestId correlation, per-tab sessionStorage
 * ID, sessionMode, launchedScope, drives, and capabilities.
 *
 * Delegates unified packet classification (fixing prior CONFLICT/TIMEOUT filter discrepancies),
 * safe truncated payload previews, capability/drive badge formatting, and full JSON debug report
 * assembly to `bridgeDiagnosticsPresenter`.
 *
 * Official Documentation:
 * - Window.postMessage: https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage
 * - Window.sessionStorage: https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage
 * - Clipboard API: https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowUpRight,
  ArrowDownLeft,
  Check,
  Copy,
  Trash2,
  X,
  ChevronRight,
  ChevronDown,
  Info,
  Bug,
  Globe,
  Plug,
  AlertCircle,
} from 'lucide-react';
import { BridgeMessage, ExtensionStatus, ExtensionHandshakeInfo } from '../types/ide';
import { H2_PROTOCOL_VERSION, H2_SESSION_STORAGE_KEY } from '../services/H2BridgeClient';
import {
  bridgeDiagnosticsPresenter,
  BridgeLogFilter,
} from '../core/BridgeDiagnosticsPresenter';
import { APP_TARGET_HOST, APP_TARGET_URL } from '../data/appMetadata';

interface ExtensionDebuggerPageProps {
  sessionId: string | null;
  messagesLog: BridgeMessage[];
  extensionStatus: ExtensionStatus;
  handshakeInfo: ExtensionHandshakeInfo | null;
  connectionError: string | null;
  connectionReasonCode: string | null;
  onClose: () => void;
  onClearLogs: () => void;
  onConnectBridge: () => void;
}

export const ExtensionDebuggerPage: React.FC<ExtensionDebuggerPageProps> = ({
  sessionId,
  messagesLog,
  extensionStatus,
  handshakeInfo,
  connectionError,
  connectionReasonCode,
  onClose,
  onClearLogs,
  onConnectBridge,
}) => {
  const [filter, setFilter] = useState<BridgeLogFilter>('all');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isLogCopied, setIsLogCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [showTargetDetails, setShowTargetDetails] = useState(true);

  const copiedIdTimerRef = useRef<number | null>(null);
  const logCopiedTimerRef = useRef<number | null>(null);
  const copyErrorTimerRef = useRef<number | null>(null);

  // Clean up all copy-feedback timers on unmount
  useEffect(() => {
    return () => {
      if (copiedIdTimerRef.current !== null) window.clearTimeout(copiedIdTimerRef.current);
      if (logCopiedTimerRef.current !== null) window.clearTimeout(logCopiedTimerRef.current);
      if (copyErrorTimerRef.current !== null) window.clearTimeout(copyErrorTimerRef.current);
    };
  }, []);

  const currentUrl = typeof window !== 'undefined' ? window.location.href : `${APP_TARGET_URL}/`;
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : APP_TARGET_URL;
  const currentHost = typeof window !== 'undefined' ? window.location.host : APP_TARGET_HOST;
  const currentPort =
    typeof window !== 'undefined'
      ? window.location.port || (window.location.protocol === 'https:' ? '443' : '80')
      : '443';

  const toggleExpand = (id: string) => {
    setExpandedIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const showCopyError = (message: string) => {
    setCopyError(message);
    if (copyErrorTimerRef.current !== null) window.clearTimeout(copyErrorTimerRef.current);
    copyErrorTimerRef.current = window.setTimeout(() => {
      setCopyError(null);
      copyErrorTimerRef.current = null;
    }, 3000);
  };

  const writeClipboardSafely = async (text: string): Promise<boolean> => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API is unavailable in this browser context.');
      }
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      showCopyError('Unable to copy to clipboard. Check browser clipboard permissions.');
      return false;
    }
  };

  const handleCopyMessage = async (msg: BridgeMessage, e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await writeClipboardSafely(JSON.stringify(msg, null, 2));
    if (!ok) return;
    setCopiedId(msg.id);
    if (copiedIdTimerRef.current !== null) window.clearTimeout(copiedIdTimerRef.current);
    copiedIdTimerRef.current = window.setTimeout(() => {
      setCopiedId(null);
      copiedIdTimerRef.current = null;
    }, 2000);
  };

  const handleCopyAllLogs = async () => {
    const reportJson = bridgeDiagnosticsPresenter.buildDebugReport({
      sessionId,
      extensionStatus,
      connectionError,
      connectionReasonCode,
      handshakeInfo,
      messagesLog,
      environment: {
        url: currentUrl,
        origin: currentOrigin,
        host: currentHost,
        port: currentPort,
      },
    });
    const ok = await writeClipboardSafely(reportJson);
    if (!ok) return;
    setIsLogCopied(true);
    if (logCopiedTimerRef.current !== null) window.clearTimeout(logCopiedTimerRef.current);
    logCopiedTimerRef.current = window.setTimeout(() => {
      setIsLogCopied(false);
      logCopiedTimerRef.current = null;
    }, 2000);
  };

  const filterCounts = useMemo(
    () => bridgeDiagnosticsPresenter.countByFilter(messagesLog),
    [messagesLog]
  );

  const filteredMessages = useMemo(
    () => bridgeDiagnosticsPresenter.filterMessages(messagesLog, filter),
    [messagesLog, filter]
  );

  const driveBadges = useMemo(
    () => bridgeDiagnosticsPresenter.formatDriveBadges(handshakeInfo?.drives),
    [handshakeInfo?.drives]
  );

  const capabilityBadges = useMemo(
    () => bridgeDiagnosticsPresenter.formatRawCapabilityBadges(handshakeInfo?.capabilities),
    [handshakeInfo?.capabilities]
  );

  return (
    <div className="h-full w-full flex flex-col bg-slate-50 dark:bg-[#121214] font-mono text-xs select-auto overflow-hidden">
      {/* Top Header Bar */}
      <div className="flex flex-wrap items-center justify-between px-4 py-2.5 bg-slate-100 dark:bg-[#1a1a1e] border-b border-slate-200 dark:border-zinc-800 select-auto gap-2 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="p-1.5 rounded bg-emerald-100 dark:bg-emerald-950 border border-emerald-500/40 text-emerald-700 dark:text-emerald-400">
            <Bug className="w-4 h-4" aria-hidden="true" />
          </div>
          <span className="font-bold text-slate-900 dark:text-white text-sm tracking-tight font-sans">
            Bridge Interactions Log (v{H2_PROTOCOL_VERSION})
          </span>

          <div
            className={`flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
              extensionStatus === 'connected'
                ? 'bg-emerald-50 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 dark:border-emerald-500/50'
                : extensionStatus === 'connecting'
                  ? 'bg-blue-50 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 border-blue-500/40 dark:border-blue-500/50'
                  : connectionReasonCode
                    ? 'bg-red-50 dark:bg-red-950/80 text-red-700 dark:text-red-300 border-red-500/40 dark:border-red-500/50'
                    : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-300 dark:border-zinc-700'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                extensionStatus === 'connected'
                  ? 'bg-emerald-500 dark:bg-emerald-400 animate-pulse'
                  : extensionStatus === 'connecting'
                    ? 'bg-blue-500 dark:bg-blue-400 animate-pulse'
                    : connectionReasonCode
                      ? 'bg-red-500 dark:bg-red-400'
                      : 'bg-slate-400 dark:bg-zinc-500'
              }`}
            />
            <span>
              {extensionStatus === 'connected'
                ? `${handshakeInfo?.sessionMode || 'connected'} • ${handshakeInfo?.accessMode || 'readwrite'} (${handshakeInfo?.provider || 'extension'})`
                : extensionStatus === 'connecting'
                  ? 'Connecting...'
                  : connectionReasonCode || 'Standalone'}
            </span>
          </div>

          <button
            type="button"
            aria-pressed={showTargetDetails}
            onClick={() => setShowTargetDetails(prev => !prev)}
            className={`px-2 py-0.5 rounded text-[10px] border transition flex items-center gap-1 ${
              showTargetDetails
                ? 'bg-white dark:bg-zinc-800 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 shadow-2xs'
                : 'bg-slate-200/70 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-300 dark:border-zinc-800'
            }`}
          >
            <Globe className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Session &amp; Target Specs</span>
          </button>
        </div>

        {/* Filters */}
        <div className="flex items-center gap-1 bg-white dark:bg-zinc-900/90 rounded border border-slate-200 dark:border-zinc-800 p-0.5 flex-wrap">
          <button
            type="button"
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
            className={`px-2 py-0.5 rounded text-[10px] transition ${
              filter === 'all'
                ? 'bg-emerald-600 text-white font-bold'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            All ({filterCounts.all})
          </button>
          <button
            type="button"
            aria-pressed={filter === 'outgoing'}
            onClick={() => setFilter('outgoing')}
            className={`px-2 py-0.5 rounded text-[10px] transition ${
              filter === 'outgoing'
                ? 'bg-blue-600 text-white font-bold'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Outgoing ↗ ({filterCounts.outgoing})
          </button>
          <button
            type="button"
            aria-pressed={filter === 'incoming'}
            onClick={() => setFilter('incoming')}
            className={`px-2 py-0.5 rounded text-[10px] transition ${
              filter === 'incoming'
                ? 'bg-emerald-600 text-white font-bold'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Incoming ↙ ({filterCounts.incoming})
          </button>
          <button
            type="button"
            aria-pressed={filter === 'fileOps'}
            onClick={() => setFilter('fileOps')}
            className={`px-2 py-0.5 rounded text-[10px] transition ${
              filter === 'fileOps'
                ? 'bg-emerald-600 text-white font-bold'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Tree / File Ops ({filterCounts.fileOps})
          </button>
          <button
            type="button"
            aria-pressed={filter === 'push'}
            onClick={() => setFilter('push')}
            className={`px-2 py-0.5 rounded text-[10px] transition ${
              filter === 'push'
                ? 'bg-blue-600 text-white font-bold'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Watch / Push ({filterCounts.push})
          </button>
          <button
            type="button"
            aria-pressed={filter === 'errors'}
            onClick={() => setFilter('errors')}
            className={`px-2 py-0.5 rounded text-[10px] transition ${
              filter === 'errors'
                ? 'bg-red-600 text-white font-bold'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Errors ({filterCounts.errors})
          </button>
        </div>

        {/* Action Controls + Close Button */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onConnectBridge}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-sans font-medium transition"
            title={`Send H2_CONNECT_REQ (Protocol v${H2_PROTOCOL_VERSION})`}
          >
            <Plug className="w-3 h-3" aria-hidden="true" />
            <span>Connect (H2_CONNECT_REQ)</span>
          </button>

          <button
            type="button"
            onClick={handleCopyAllLogs}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-300 border border-slate-300 dark:border-zinc-700 text-[11px] font-sans transition"
            title="Copy full unmodified JSON debug log"
          >
            {isLogCopied ? (
              <>
                <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" aria-hidden="true" />
                <span>Copy Log</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClearLogs}
            className="p-1.5 hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-500 dark:text-zinc-400 hover:text-red-600 dark:hover:text-red-400 rounded transition"
            title="Clear debug stream"
            aria-label="Clear debug stream"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 text-[11px] font-sans font-medium transition ml-1"
            title="Close Extension Bridge Debugger tab (Esc)"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Close</span>
            <kbd className="text-[10px] font-mono text-slate-500 dark:text-zinc-400 bg-slate-100 dark:bg-zinc-900 px-1 rounded">
              Esc
            </kbd>
          </button>
        </div>
      </div>

      {/* Transient Clipboard Error Notice */}
      {copyError && (
        <div className="px-4 py-1.5 bg-red-50 dark:bg-red-950/60 border-b border-red-200 dark:border-red-500/40 text-red-700 dark:text-red-200 text-[11px] font-sans flex items-center gap-1.5 shrink-0">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{copyError}</span>
        </div>
      )}

      {/* Target Destination & H2 Session Bar */}
      {showTargetDetails && (
        <div className="bg-slate-100/80 dark:bg-[#161619] border-b border-slate-200 dark:border-zinc-800 p-3 px-4 text-[11px] space-y-2 shrink-0">
          {connectionError && (
            <div className="p-2 rounded bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-500/40 text-red-700 dark:text-red-200 text-[10.5px]">
              {connectionReasonCode ? `[${connectionReasonCode}] ` : ''}
              {connectionError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 font-mono text-[10.5px]">
            <div className="p-2 rounded bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <div className="text-slate-500 dark:text-zinc-500 text-[9.5px]">Protocol &amp; Mode:</div>
              <div className="text-emerald-700 dark:text-emerald-300 font-semibold">
                H2_CLOUD_BRIDGE v{H2_PROTOCOL_VERSION} ({handshakeInfo?.sessionMode || 'unconnected'})
              </div>
            </div>

            <div className="p-2 rounded bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <div className="text-slate-500 dark:text-zinc-500 text-[9.5px]">
                sessionStorage ({H2_SESSION_STORAGE_KEY}):
              </div>
              <div
                className="text-slate-900 dark:text-white truncate font-semibold"
                title={sessionId || 'None active'}
              >
                {sessionId || 'No active session'}
              </div>
            </div>

            <div className="p-2 rounded bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <div className="text-slate-500 dark:text-zinc-500 text-[9.5px]">Origin &amp; Access Mode:</div>
              <div className="text-blue-700 dark:text-blue-300 truncate font-semibold">
                {currentOrigin} ({handshakeInfo?.accessMode || 'readwrite'})
              </div>
            </div>

            <div className="p-2 rounded bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <div className="text-slate-500 dark:text-zinc-500 text-[9.5px]">Scope &amp; Drive Root:</div>
              <div className="text-emerald-700 dark:text-emerald-300 truncate font-semibold">
                {handshakeInfo?.launchedScope
                  ? `${handshakeInfo.launchedScope.provider}:${handshakeInfo.launchedScope.rootName} (driveRoot: ${handshakeInfo.driveRootActive ? 'true' : 'false'})`
                  : `provider: ${handshakeInfo?.provider || 'none'}`}
              </div>
            </div>
          </div>

          {driveBadges.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-600 dark:text-zinc-400 pt-0.5">
              <span>Drives:</span>
              {driveBadges.map(badge => (
                <span
                  key={badge.drive}
                  className={`px-1.5 py-0.5 rounded border ${
                    badge.tone === 'emerald'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/30'
                      : badge.tone === 'blue'
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-500/30'
                        : 'bg-white dark:bg-zinc-900 text-slate-500 dark:text-zinc-500 border-slate-200 dark:border-zinc-800'
                  }`}
                >
                  {badge.drive}: {badge.compactLabel}
                </span>
              ))}
            </div>
          )}

          {capabilityBadges.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-600 dark:text-zinc-400">
              <span>Capabilities:</span>
              {capabilityBadges.map(badge => (
                <span
                  key={badge.key}
                  className={`px-1.5 py-0.5 rounded border ${
                    badge.tone === 'blue'
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-500/30'
                      : badge.tone === 'emerald'
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/30'
                        : 'bg-white dark:bg-zinc-900 text-slate-500 dark:text-zinc-500 border-slate-200 dark:border-zinc-800'
                  }`}
                >
                  {badge.label}: {badge.displayValue}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Debug Stream List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1.5 bg-white dark:bg-[#0b0b0d]">
        {filteredMessages.length === 0 ? (
          <div className="p-12 text-center text-slate-500 dark:text-zinc-500 text-xs italic space-y-2">
            <div>No H2_CLOUD_BRIDGE communication logged yet.</div>
            <div className="text-[11px] text-slate-400 dark:text-zinc-600 font-mono">
              Click Connect (H2_CONNECT_REQ) to start a v{H2_PROTOCOL_VERSION} session over window.postMessage.
            </div>
          </div>
        ) : (
          filteredMessages.map(msg => {
            const isExpanded = Boolean(expandedIds[msg.id]);
            const isOutgoing = msg.direction === 'outgoing';
            const category = bridgeDiagnosticsPresenter.classifyMessage(msg);
            const info = msg.dispatchInfo;

            return (
              <div
                key={msg.id}
                className={`rounded border transition text-[11px] ${
                  category === 'error'
                    ? 'bg-red-50/80 dark:bg-red-950/20 border-red-300 dark:border-red-500/40 hover:border-red-500 dark:hover:border-red-400'
                    : category === 'push'
                      ? 'bg-blue-50/70 dark:bg-blue-950/20 border-blue-200 dark:border-blue-500/30 hover:border-blue-400 dark:hover:border-blue-400/60'
                      : category === 'fileOp'
                        ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-500/30 hover:border-emerald-400 dark:hover:border-emerald-400/60'
                        : 'bg-slate-50 dark:bg-zinc-900/50 border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
                }`}
              >
                {/* Toggle expand/collapse via click or keyboard, preserving drag-to-copy selection */}
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  onClick={() => {
                    const selectedText = window.getSelection()?.toString();
                    if (selectedText && selectedText.length > 0) return;
                    toggleExpand(msg.id);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleExpand(msg.id);
                    }
                  }}
                  className="flex items-center justify-between px-3 py-2 cursor-pointer select-auto focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500/50 rounded"
                >
                  <div className="flex items-center gap-2 truncate">
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400 shrink-0" aria-hidden="true" />
                    )}

                    <span className="text-slate-500 dark:text-zinc-400 font-mono text-[10px] shrink-0">
                      {msg.formattedTime}
                    </span>

                    <span
                      className={`px-1.5 py-0.5 rounded font-bold text-[9px] flex items-center gap-1 shrink-0 ${
                        isOutgoing
                          ? 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30'
                          : msg.direction === 'incoming'
                            ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                            : 'bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-500/30'
                      }`}
                    >
                      {isOutgoing ? (
                        <ArrowUpRight className="w-2.5 h-2.5" aria-hidden="true" />
                      ) : msg.direction === 'incoming' ? (
                        <ArrowDownLeft className="w-2.5 h-2.5" aria-hidden="true" />
                      ) : (
                        <Info className="w-2.5 h-2.5" aria-hidden="true" />
                      )}
                      <span>
                        {isOutgoing ? 'Out' : msg.direction === 'incoming' ? 'In' : 'Event'}
                      </span>
                    </span>

                    <span
                      className={`font-semibold font-mono truncate ${
                        category === 'error'
                          ? 'text-red-700 dark:text-red-400'
                          : category === 'push'
                            ? 'text-blue-700 dark:text-blue-300'
                            : category === 'fileOp'
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {msg.type}
                    </span>

                    {msg.requestId && (
                      <span className="text-slate-500 dark:text-zinc-500 font-mono text-[10px] truncate hidden sm:inline">
                        [{msg.requestId}]
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {msg.roundtripMs !== undefined && (
                      <span className="text-slate-500 dark:text-zinc-500 text-[10px] font-mono">
                        {msg.roundtripMs}ms
                      </span>
                    )}

                    <span
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                        msg.status === 'received'
                          ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30'
                          : msg.status === 'error' || msg.status === 'timeout'
                            ? 'bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-500/30'
                            : 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30'
                      }`}
                    >
                      {msg.status || 'sent'}
                    </span>

                    <button
                      type="button"
                      onClick={e => handleCopyMessage(msg, e)}
                      className="p-1 hover:bg-slate-200 dark:hover:bg-zinc-800 rounded text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white transition"
                      title="Copy full message JSON"
                      aria-label={`Copy JSON for ${msg.type}`}
                    >
                      {copiedId === msg.id ? (
                        <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="p-3 bg-slate-100 dark:bg-black/80 border-t border-slate-200 dark:border-zinc-800/80 font-mono text-[10.5px] space-y-3">
                    {info && (
                      <div className="p-2.5 rounded bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-1">
                        <div className="text-emerald-700 dark:text-emerald-400 font-bold text-[10px] flex items-center gap-1.5 mb-1">
                          <Globe className="w-3 h-3" aria-hidden="true" />
                          <span>Dispatch Target &amp; Session Details:</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[10px] text-slate-700 dark:text-zinc-300">
                          <div>
                            Target URL:{' '}
                            <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                              {info.url}
                            </span>
                          </div>
                          <div>
                            Target Origin:{' '}
                            <span className="text-slate-900 dark:text-white font-bold">
                              {info.origin}
                            </span>
                          </div>
                          <div>
                            postMessage Target:{' '}
                            <span className="text-blue-700 dark:text-blue-300 font-bold">
                              {info.postMessageTarget}
                            </span>
                          </div>
                          <div>
                            Session ID:{' '}
                            <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                              {msg.sessionId || info.sessionId || 'none'}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    <div>
                      <div className="text-slate-600 dark:text-zinc-400 text-[10px] mb-1 font-bold tracking-wider">
                        Message Envelope:
                      </div>
                      <pre className="p-2.5 rounded bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-emerald-700 dark:text-emerald-300 overflow-x-auto whitespace-pre-wrap leading-relaxed">
                        <code>{bridgeDiagnosticsPresenter.formatPayloadPreview(msg.payload)}</code>
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Footer */}
      <div className="px-4 py-1.5 bg-slate-100 dark:bg-[#18181c] border-t border-slate-200 dark:border-zinc-800/80 flex items-center justify-between text-[10.5px] text-slate-600 dark:text-zinc-400 shrink-0">
        <div className="flex items-center gap-2">
          <span>Transport:</span>
          <span className="text-emerald-700 dark:text-emerald-400">
            window.postMessage(envelope, window.location.origin)
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span>
            Active Origin:{' '}
            <strong className="text-slate-900 dark:text-zinc-200">{currentOrigin}</strong>
          </span>
        </div>
      </div>
    </div>
  );
};
