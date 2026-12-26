/**
 * Encapsulated Bridge Diagnostics Presenter for Monarch IDE.
 *
 * Single source of truth shared by ExtensionBridgeStatusPage and ExtensionDebuggerPage for:
 * - Consistent packet classification (Error, Watch/Push, Tree/File Ops, General)
 * - Log filtering and per-filter counters (resolving prior CONFLICT vs TIMEOUT discrepancies)
 * - Safe payload JSON preview formatting that truncates huge Base64 strings without freezing the UI
 * - Capability badge and drive status badge formatting
 * - Full unmodified JSON debug report generation for clipboard export
 *
 * Official Documentation:
 * - TypeScript Classes: https://www.typescriptlang.org/docs/handbook/2/classes.html
 * - JSON.stringify (MDN): https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify
 */

import {
  BridgeMessage,
  ExtensionHandshakeInfo,
  ExtensionStatus,
  H2DriveStatus,
} from '../types/ide';
import { BRIDGE_CAPABILITY_DESCRIPTORS } from '../data/bridgeProtocolSpec';
import { fileSystemService } from '../services/FileSystemService';
import { H2_PROTOCOL_VERSION, H2_SESSION_STORAGE_KEY } from '../services/H2BridgeClient';

export type BridgeLogFilter = 'all' | 'outgoing' | 'incoming' | 'fileOps' | 'push' | 'errors';

export type BridgeMessageCategory = 'error' | 'push' | 'fileOp' | 'general';

export interface CapabilityBadgeView {
  key: string;
  label: string;
  displayValue: string;
  tone: 'blue' | 'emerald' | 'neutral';
}

export interface DriveBadgeView {
  drive: string;
  statusLabel: string;
  compactLabel: string;
  tone: 'emerald' | 'blue' | 'neutral';
}

export interface BridgeDebugReportParams {
  sessionId: string | null;
  extensionStatus: ExtensionStatus;
  connectionError: string | null;
  connectionReasonCode: string | null;
  handshakeInfo: ExtensionHandshakeInfo | null;
  messagesLog: ReadonlyArray<BridgeMessage>;
  environment: {
    url: string;
    origin: string;
    host: string;
    port: string;
  };
}

/**
 * Stateless presenter encapsulating all Bridge Status & Debugger formatting and filtering rules.
 */
export class BridgeDiagnosticsPresenter {
  private readonly defaultMaxPreviewStringLength = 4000;

  /** Unified error check covering errors, failures, refusals, conflicts, timeouts, and oversize payloads */
  public isErrorMessage(msg: BridgeMessage): boolean {
    return (
      msg.type.includes('ERROR') ||
      msg.type.includes('FAILED') ||
      msg.type.includes('REFUSED') ||
      msg.type.includes('CONFLICT') ||
      msg.type.includes('TIMEOUT') ||
      msg.type.includes('PAYLOAD_TOO_LARGE') ||
      msg.status === 'error' ||
      msg.status === 'timeout'
    );
  }

  /** Returns true for real-time watch registration and unsolicited push events */
  public isPushMessage(msg: BridgeMessage): boolean {
    return (
      msg.type.includes('CHANGED_EVENT') ||
      msg.type.includes('OPEN_TARGET_EVENT') ||
      msg.type.includes('OBSERVE') ||
      msg.type.includes('UNOBSERVE')
    );
  }

  /** Returns true for tree, folder listing, stat, read, save, move, create, or delete packets */
  public isFileOpMessage(msg: BridgeMessage): boolean {
    return (
      msg.type.includes('STAT_FILE') ||
      msg.type.includes('READ_FILE') ||
      msg.type.includes('SAVE_FILE') ||
      msg.type.includes('DELETE_FILE') ||
      msg.type.includes('CREATE_FOLDER') ||
      msg.type.includes('DELETE_FOLDER') ||
      msg.type.includes('MOVE_FILE') ||
      msg.type.includes('MOVE_FOLDER') ||
      msg.type.includes('TREE') ||
      msg.type.includes('LIST_FOLDER')
    );
  }

  /** Classifies a packet into a single primary visual category */
  public classifyMessage(msg: BridgeMessage): BridgeMessageCategory {
    if (this.isErrorMessage(msg)) return 'error';
    if (this.isPushMessage(msg)) return 'push';
    if (this.isFileOpMessage(msg)) return 'fileOp';
    return 'general';
  }

  /** Tests whether a packet matches the active debugger filter */
  public matchesFilter(msg: BridgeMessage, filter: BridgeLogFilter): boolean {
    switch (filter) {
      case 'outgoing':
        return msg.direction === 'outgoing';
      case 'incoming':
        return msg.direction === 'incoming';
      case 'push':
        return this.isPushMessage(msg);
      case 'fileOps':
        return this.isFileOpMessage(msg);
      case 'errors':
        return this.isErrorMessage(msg);
      case 'all':
      default:
        return true;
    }
  }

  /** Filters a list of bridge messages using the unified rules */
  public filterMessages(
    messages: ReadonlyArray<BridgeMessage>,
    filter: BridgeLogFilter
  ): BridgeMessage[] {
    if (filter === 'all') return [...messages];
    return messages.filter(msg => this.matchesFilter(msg, filter));
  }

  /** Computes packet counts per debugger filter pill */
  public countByFilter(messages: ReadonlyArray<BridgeMessage>): Record<BridgeLogFilter, number> {
    const counts: Record<BridgeLogFilter, number> = {
      all: messages.length,
      outgoing: 0,
      incoming: 0,
      fileOps: 0,
      push: 0,
      errors: 0,
    };

    for (const msg of messages) {
      if (msg.direction === 'outgoing') counts.outgoing++;
      if (msg.direction === 'incoming') counts.incoming++;
      if (this.isFileOpMessage(msg)) counts.fileOps++;
      if (this.isPushMessage(msg)) counts.push++;
      if (this.isErrorMessage(msg)) counts.errors++;
    }

    return counts;
  }

  /**
   * Formats a message payload for on-screen `<pre>` display, truncating oversized string values
   * (such as multi-megabyte Base64 file transfers) so DOM rendering stays responsive while
   * clipboard copy retains the complete unmodified payload.
   */
  public formatPayloadPreview(
    payload: unknown,
    maxStringLength: number = this.defaultMaxPreviewStringLength
  ): string {
    const seen = new WeakSet<object>();

    const replacer = (_key: string, value: unknown): unknown => {
      if (typeof value === 'string' && value.length > maxStringLength) {
        const preview = value.slice(0, maxStringLength);
        return `${preview}… [truncated ${value.length.toLocaleString()} chars total — use Copy for full payload]`;
      }
      if (value && typeof value === 'object') {
        if (seen.has(value)) {
          return '[Circular]';
        }
        seen.add(value);
      }
      return value;
    };

    try {
      return JSON.stringify(payload, replacer, 2) ?? 'undefined';
    } catch {
      return String(payload);
    }
  }

  /** Formats structured v1.7 capabilities for ExtensionBridgeStatusPage */
  public formatStandardCapabilityBadges(
    capabilities?: ExtensionHandshakeInfo['capabilities']
  ): CapabilityBadgeView[] {
    return BRIDGE_CAPABILITY_DESCRIPTORS.map(({ key, label, isBytes }) => {
      const rawVal = capabilities?.[key];
      const isNumber = typeof rawVal === 'number';
      const isTruthy = Boolean(rawVal);
      const displayValue = isNumber
        ? isBytes
          ? fileSystemService.formatFileSize(rawVal)
          : String(rawVal)
        : isTruthy
          ? 'yes'
          : 'no';

      const tone: CapabilityBadgeView['tone'] = isTruthy
        ? isNumber
          ? 'blue'
          : 'emerald'
        : 'neutral';

      return { key, label, displayValue, tone };
    });
  }

  /** Formats raw capability map entries for ExtensionDebuggerPage */
  public formatRawCapabilityBadges(
    capabilities?: ExtensionHandshakeInfo['capabilities']
  ): CapabilityBadgeView[] {
    if (!capabilities) return [];
    return Object.entries(capabilities).map(([key, rawVal]) => {
      const isNumber = typeof rawVal === 'number';
      const displayValue = isNumber
        ? key === 'maxPayloadBytes'
          ? fileSystemService.formatFileSize(rawVal)
          : String(rawVal)
        : rawVal
          ? 'true'
          : 'false';

      const tone: CapabilityBadgeView['tone'] = rawVal
        ? isNumber
          ? 'blue'
          : 'emerald'
        : 'neutral';

      return { key, label: key, displayValue, tone };
    });
  }

  /** Formats connected/hidden/offline drive status badges */
  public formatDriveBadges(drives?: Record<string, H2DriveStatus>): DriveBadgeView[] {
    if (!drives) return [];
    return Object.entries(drives).map(([drive, status]) => {
      const tone: DriveBadgeView['tone'] = status.connected
        ? status.visible
          ? 'emerald'
          : 'blue'
        : 'neutral';

      const statusLabel = status.connected
        ? status.visible
          ? 'connected'
          : 'hidden-in-sidebar'
        : 'offline';

      const compactLabel = status.connected
        ? status.visible
          ? 'connected'
          : 'connected (hidden)'
        : 'offline';

      return { drive, statusLabel, compactLabel, tone };
    });
  }

  /** Builds the complete, unmodified JSON diagnostic report for Copy Log */
  public buildDebugReport(params: BridgeDebugReportParams): string {
    const debugReport = {
      timestamp: new Date().toISOString(),
      protocol: 'H2_CLOUD_BRIDGE',
      protocolVersion: params.handshakeInfo?.version || H2_PROTOCOL_VERSION,
      storageKey: H2_SESSION_STORAGE_KEY,
      sessionId: params.sessionId,
      extensionStatus: params.extensionStatus,
      connectionError: params.connectionError,
      connectionReasonCode: params.connectionReasonCode,
      handshakeInfo: params.handshakeInfo,
      environment: params.environment,
      messagesCount: params.messagesLog.length,
      messages: params.messagesLog,
    };
    return JSON.stringify(debugReport, null, 2);
  }
}

/** Shared singleton bridge diagnostics presenter */
export const bridgeDiagnosticsPresenter = new BridgeDiagnosticsPresenter();
