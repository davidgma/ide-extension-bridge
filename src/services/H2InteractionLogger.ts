/**
 * Encapsulated Clockie H2 Bridge Interaction Logger.
 * Maintains a bounded 200-entry ring buffer of outgoing, incoming, and system bridge
 * messages with millisecond timestamps and dispatch target metadata for the Debugger view.
 *
 * Official Documentation:
 * - Window.location API: https://developer.mozilla.org/en-US/docs/Web/API/Window/location
 * - Date.prototype.toLocaleTimeString: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/toLocaleTimeString
 */

import { BridgeMessage, DispatchTargetInfo } from '../types/ide';

export type H2LogDirection = 'incoming' | 'outgoing' | 'event';
export type H2LogStatus = 'sent' | 'received' | 'error' | 'timeout';

/**
 * Standalone, observable ring-buffer logger for H2_CLOUD_BRIDGE frames and system events.
 */
export class H2InteractionLogger {
  private readonly maxEntries: number;
  private messages: BridgeMessage[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(maxEntries = 200) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  /** Returns the current immutable snapshot of logged bridge messages (newest first) */
  public getMessages(): BridgeMessage[] {
    return this.messages;
  }

  /** Subscribes to log changes; returns an unsubscribe callback */
  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Captures current window origin/host metadata alongside the active sessionId */
  public buildDispatchInfo(activeSid: string | null): DispatchTargetInfo {
    const hasWindow = typeof window !== 'undefined';
    const origin = hasWindow ? window.location.origin : 'https://ide.freshfood.rocks';
    const url = hasWindow ? window.location.href : 'https://ide.freshfood.rocks/';
    const host = hasWindow ? window.location.host : 'ide.freshfood.rocks';
    const protocol = hasWindow ? window.location.protocol : 'https:';
    const port = hasWindow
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
  }

  /** Appends a new bridge log entry to the front of the ring buffer and notifies listeners */
  public log(
    direction: H2LogDirection,
    type: string,
    payload: unknown,
    status: H2LogStatus = 'sent',
    roundtripMs?: number,
    activeSid: string | null = null
  ): BridgeMessage {
    const now = new Date();
    const formattedTime = `${now.toLocaleTimeString([], { hour12: false })}.${String(
      now.getMilliseconds()
    ).padStart(3, '0')}`;

    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
    const payloadRequestId = typeof record?.requestId === 'string' ? record.requestId : undefined;
    const payloadSessionId = typeof record?.sessionId === 'string' ? record.sessionId : null;
    const resolvedSessionId = payloadSessionId || activeSid;

    const entry: BridgeMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      direction,
      type,
      requestId: payloadRequestId,
      sessionId: resolvedSessionId,
      channel: direction === 'event' ? 'system' : 'postMessage',
      payload,
      status,
      roundtripMs,
      timestamp: Date.now(),
      formattedTime,
      dispatchInfo: this.buildDispatchInfo(resolvedSessionId),
    };

    this.messages = [entry, ...this.messages.slice(0, this.maxEntries - 1)];
    this.notify();
    return entry;
  }

  /** Clears all logged entries and notifies subscribers */
  public clear(): void {
    if (this.messages.length === 0) return;
    this.messages = [];
    this.notify();
  }

  private notify(): void {
    this.listeners.forEach(listener => {
      try {
        listener();
      } catch {
        // Isolate subscriber errors
      }
    });
  }
}
