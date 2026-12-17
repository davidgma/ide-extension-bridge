/**
 * Inline Move / Rename Collision Resolution Prompt for Workspace Explorer.
 *
 * Displayed inside the Sidebar whenever `H2_MOVE_FILE_REQ` or `H2_MOVE_FOLDER_REQ`
 * reports an existing item at the target path, letting the user rename, overwrite, or cancel.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { CloudProvider } from '../types/ide';
import { explorerTreeController } from '../core/ExplorerTreeController';

export interface SidebarMoveConflict {
  itemType: 'file' | 'folder';
  provider: CloudProvider;
  driveRoot: boolean;
  itemId?: string;
  oldRelativePath: string;
  targetRelativePath: string;
  suggestedRelativePath: string;
  errorMessage: string;
}

interface SidebarMoveConflictBannerProps {
  conflict: SidebarMoveConflict;
  onResolveRename: (newRelativePath: string) => void;
  onResolveOverwrite: () => void;
  onDismiss: () => void;
}

export const SidebarMoveConflictBanner: React.FC<SidebarMoveConflictBannerProps> = ({
  conflict,
  onResolveRename,
  onResolveOverwrite,
  onDismiss,
}) => {
  const [renameInput, setRenameInput] = useState(conflict.suggestedRelativePath);

  // Sync suggested path whenever a new collision arrives
  useEffect(() => {
    setRenameInput(conflict.suggestedRelativePath);
  }, [conflict]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = explorerTreeController.sanitizeUserPath(renameInput);
    if (cleaned) {
      onResolveRename(cleaned);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="p-2.5 border-b border-red-200 dark:border-red-500/40 bg-red-50/90 dark:bg-red-950/35 space-y-2 text-xs"
    >
      <div className="flex items-start gap-1.5 text-red-800 dark:text-red-200">
        <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="font-semibold text-[11px]">Destination already exists</div>
          <div className="text-[10.5px] text-red-700 dark:text-red-300/90 break-all">
            {conflict.errorMessage}
          </div>
        </div>
      </div>

      <div>
        <label className="block text-[10px] font-mono text-slate-600 dark:text-zinc-400 mb-1">
          Rename destination or overwrite existing:
        </label>
        <input
          type="text"
          value={renameInput}
          onChange={e => setRenameInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              onDismiss();
            }
          }}
          className="w-full bg-white dark:bg-zinc-950 border border-blue-400 dark:border-blue-500/60 rounded px-2 py-1 text-[11px] font-mono text-slate-900 dark:text-white outline-none"
          autoFocus
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="submit"
          className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-semibold transition"
        >
          Move as Renamed
        </button>
        <button
          type="button"
          onClick={onResolveOverwrite}
          className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[10.5px] font-semibold transition"
        >
          Overwrite
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="px-2 py-1 rounded bg-white dark:bg-zinc-800 border border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 text-[10.5px] transition"
        >
          Cancel
        </button>
      </div>
    </form>
  );
};
