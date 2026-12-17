/**
 * Global Capture-Phase Keyboard Shortcut & Two-Key Chord Hook for Monarch IDE.
 *
 * Encapsulates:
 * - Capture-phase `window` keydown registration (runs before Monaco Editor intercepts keys)
 * - Two-step chord state machine (`pendingChord` + automatic 2-second timeout & unmount cleanup)
 * - `Alt+G` Go-menu coordination (ArrowUp/Down/Enter navigation, Escape dismissal, and plain 'G' Go to Line)
 * - `Escape` closing of active virtual utility tabs when no top-level menu or modal is open
 *
 * Official Documentation:
 * - React Effects & Cleanup: https://react.dev/learn/synchronizing-with-effects
 * - MDN EventTarget.addEventListener (capture phase): https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BRIDGE_DEBUGGER_TAB_ID,
  BRIDGE_STATUS_TAB_ID,
  CUSTOM_SHORTCUTS_TAB_ID,
  PREFERENCES_TAB_ID,
  SYSTEM_SHORTCUTS_TAB_ID,
} from '../types/ide';
import { ShortcutCommandId } from '../data/shortcutCommands';
import { shortcutEngine } from '../core/ShortcutEngine';
import { TopMenuKey } from '../components/MenuBar';

export interface PendingChordState {
  prefix: string;
  nextKeys: string[];
}

export interface UseGlobalShortcutsOptions {
  customShortcuts: Record<string, string>;
  hasBlockingModal: boolean;
  openTopMenu: TopMenuKey | null;
  setOpenTopMenu: React.Dispatch<React.SetStateAction<TopMenuKey | null>>;
  activeTabId: string | null;
  onExecuteCommand: (commandId: ShortcutCommandId) => void;
  onGoToLine: () => void;
  onCloseTab: (tabId: string) => void;
  onNotify: (message: string) => void;
}

const VIRTUAL_TAB_IDS: ReadonlySet<string> = new Set([
  BRIDGE_STATUS_TAB_ID,
  BRIDGE_DEBUGGER_TAB_ID,
  PREFERENCES_TAB_ID,
  SYSTEM_SHORTCUTS_TAB_ID,
  CUSTOM_SHORTCUTS_TAB_ID,
]);

export function useGlobalShortcuts({
  customShortcuts,
  hasBlockingModal,
  openTopMenu,
  setOpenTopMenu,
  activeTabId,
  onExecuteCommand,
  onGoToLine,
  onCloseTab,
  onNotify,
}: UseGlobalShortcutsOptions): { pendingChord: PendingChordState | null } {
  const [pendingChord, setPendingChord] = useState<PendingChordState | null>(null);
  const pendingChordRef = useRef<PendingChordState | null>(null);
  const chordTimerRef = useRef<number | null>(null);
  const openTopMenuRef = useRef<TopMenuKey | null>(openTopMenu);

  useEffect(() => {
    openTopMenuRef.current = openTopMenu;
  }, [openTopMenu]);

  // Compile the active single-step & two-step chord dispatch table whenever custom overrides change
  const shortcutDispatchTable = useMemo(
    () => shortcutEngine.buildActiveDispatchTable(customShortcuts),
    [customShortcuts]
  );

  const clearPendingChord = useCallback(() => {
    if (chordTimerRef.current !== null) {
      window.clearTimeout(chordTimerRef.current);
      chordTimerRef.current = null;
    }
    pendingChordRef.current = null;
    setPendingChord(null);
  }, []);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (hasBlockingModal) {
        if (pendingChordRef.current) clearPendingChord();
        return;
      }

      // While the Go menu is open (activated via Alt+G), support Escape and arrow/Enter menu navigation
      if (openTopMenuRef.current === 'go') {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          clearPendingChord();
          setOpenTopMenu(null);
          return;
        }

        if (
          !e.ctrlKey &&
          !e.altKey &&
          !e.metaKey &&
          !e.shiftKey &&
          (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter')
        ) {
          if (pendingChordRef.current?.prefix === 'Alt+G') {
            clearPendingChord();
          }
          return;
        }
      }

      // If waiting for the second key of a two-step chord (e.g. Alt+T -> C, Alt+G -> G)
      if (pendingChordRef.current) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          clearPendingChord();
          if (openTopMenuRef.current === 'go') setOpenTopMenu(null);
          return;
        }

        const secondStep = shortcutEngine.formatKeyEventStep(e);
        if (!secondStep) {
          return;
        }

        e.preventDefault();
        e.stopPropagation();

        const activePrefix = pendingChordRef.current.prefix;
        const candidates = shortcutDispatchTable.chordPrefixes.get(activePrefix) || [];
        const matched = candidates.find(entry =>
          shortcutEngine.matchesChordSecondStep(secondStep, entry.steps[1], activePrefix)
        );
        clearPendingChord();
        if (openTopMenuRef.current) {
          setOpenTopMenu(null);
        }

        if (matched) {
          onExecuteCommand(matched.commandId);
        } else if (activePrefix === 'Alt+G') {
          const directSingle = shortcutDispatchTable.singleBindings.get(secondStep);
          if (directSingle) {
            onExecuteCommand(directSingle.commandId);
          } else {
            onNotify(`Unknown shortcut chord: ${activePrefix} ${secondStep}`);
          }
        } else {
          onNotify(`Unknown shortcut chord: ${activePrefix} ${secondStep}`);
        }
        return;
      }

      // If the Go menu remains open after the 2s chord indicator expired, pressing plain 'G' opens Go to line
      if (
        openTopMenuRef.current === 'go' &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !e.shiftKey &&
        e.code === 'KeyG'
      ) {
        e.preventDefault();
        e.stopPropagation();
        setOpenTopMenu(null);
        onGoToLine();
        return;
      }

      const step = shortcutEngine.formatKeyEventStep(e);
      if (!step) {
        return;
      }

      // Check two-key chord prefixes first
      const chordMatches = shortcutDispatchTable.chordPrefixes.get(step);
      if (chordMatches && chordMatches.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        if (step === 'Alt+G') {
          setOpenTopMenu('go');
        } else if (openTopMenuRef.current) {
          setOpenTopMenu(null);
        }
        const nextKeys = Array.from(new Set(chordMatches.map(m => m.steps[1])));
        const chordState: PendingChordState = { prefix: step, nextKeys };
        pendingChordRef.current = chordState;
        setPendingChord(chordState);
        if (chordTimerRef.current !== null) {
          window.clearTimeout(chordTimerRef.current);
        }
        chordTimerRef.current = window.setTimeout(() => {
          clearPendingChord();
        }, 2000);
        return;
      }

      // Always allow Alt+G to toggle the Go menu even if Go to line was remapped
      if (step === 'Alt+G') {
        e.preventDefault();
        e.stopPropagation();
        setOpenTopMenu(prev => (prev === 'go' ? null : 'go'));
        return;
      }

      // Single-step shortcuts
      const singleMatch = shortcutDispatchTable.singleBindings.get(step);
      if (singleMatch) {
        e.preventDefault();
        e.stopPropagation();
        if (openTopMenuRef.current) {
          setOpenTopMenu(null);
        }
        onExecuteCommand(singleMatch.commandId);
        return;
      }

      // Escape closes active virtual utility tabs when no top-level menu is open
      if (
        e.key === 'Escape' &&
        !openTopMenuRef.current &&
        activeTabId &&
        VIRTUAL_TAB_IDS.has(activeTabId)
      ) {
        e.preventDefault();
        onCloseTab(activeTabId);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
    };
  }, [
    hasBlockingModal,
    shortcutDispatchTable,
    clearPendingChord,
    setOpenTopMenu,
    onExecuteCommand,
    onGoToLine,
    activeTabId,
    onCloseTab,
    onNotify,
  ]);

  // Guaranteed chord timer cleanup on unmount
  useEffect(() => {
    return () => {
      if (chordTimerRef.current !== null) {
        window.clearTimeout(chordTimerRef.current);
        chordTimerRef.current = null;
      }
    };
  }, []);

  return { pendingChord };
}
