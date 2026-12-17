/**
 * Workspace Connection Notice Banner for Monarch IDE.
 *
 * Displays a dismissible red/blue notice strip below the MenuBar whenever the Clockie H2
 * bridge refuses or loses a connection, offering a direct retry action.
 *
 * Official Documentation:
 * - React Components: https://react.dev/learn/your-first-component
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { ExtensionStatus } from '../types/ide';

export interface WorkspaceConnectionBannerProps {
  extensionStatus: ExtensionStatus;
  connectionError: string | null;
  connectionReasonCode: string | null;
  onRetryConnect: () => void;
  onDismiss: () => void;
}

export const WorkspaceConnectionBanner: React.FC<WorkspaceConnectionBannerProps> = ({
  extensionStatus,
  connectionError,
  connectionReasonCode,
  onRetryConnect,
  onDismiss,
}) => {
  if (!connectionError || extensionStatus === 'connected') {
    return null;
  }

  return (
    <div
      role="alert"
      className="px-4 py-1.5 bg-red-50 dark:bg-red-950/70 border-b border-red-200 dark:border-red-500/40 text-red-900 dark:text-red-100 text-xs flex items-center justify-between gap-3 shrink-0"
    >
      <div className="flex items-center gap-2 min-w-0">
        <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
        <span className="break-words">
          <strong>
            H2 Bridge Notice{connectionReasonCode ? ` (${connectionReasonCode})` : ''}:
          </strong>{' '}
          {connectionError}
        </span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onRetryConnect}
          className="px-2.5 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium transition cursor-pointer"
        >
          Retry Connect
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="p-0.5 hover:bg-red-100 dark:hover:bg-red-900/60 rounded text-red-700 dark:text-red-300 cursor-pointer"
          title="Dismiss notice"
          aria-label="Dismiss bridge connection notice"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
