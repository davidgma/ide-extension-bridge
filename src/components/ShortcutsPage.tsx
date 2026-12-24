/**
 * System Shortcuts & Custom Shortcuts Virtual Tab Pages (View -> Shortcuts).
 * - mode="system" (Alt+V S): Read-only searchable reference of all built-in IDE & Monaco shortcuts,
 *   highlighting any commands that currently have custom overrides.
 * - mode="custom" (Alt+V C): Interactive keyboard shortcut customizer supporting both 1-step
 *   shortcuts (e.g. Alt+S) and 2-step chords (e.g. Alt+T C), with live conflict detection
 *   (covering IDE commands and built-in Monaco shortcuts), key auto-repeat filtering, inline
 *   two-step Reset All confirmation, per-command reset/unbind, and full persistence in
 *   IdeSettings.customShortcuts (localStorage + JSON).
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - KeyboardEvent API (MDN): https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Keyboard,
  Sliders,
  Search,
  RotateCcw,
  Check,
  X,
  AlertTriangle,
  Pencil,
  Trash2,
} from 'lucide-react';
import { ShortcutCategory, ShortcutCommandId } from '../data/shortcutCommands';
import { shortcutEngine } from '../core/ShortcutEngine';

interface ShortcutsPageProps {
  mode: 'system' | 'custom';
  customShortcuts: Record<string, string>;
  onUpdateCustomShortcuts: (next: Record<string, string>) => void;
  onSwitchMode: (targetMode: 'system' | 'custom') => void;
  onRecordingStateChange?: (isRecording: boolean) => void;
  onClose: () => void;
}

const CATEGORIES: ReadonlyArray<'All' | ShortcutCategory> = [
  'All',
  'File',
  'Edit',
  'View',
  'Go',
  'Bridge',
  'Help',
];

export const ShortcutsPage: React.FC<ShortcutsPageProps> = ({
  mode,
  customShortcuts,
  onUpdateCustomShortcuts,
  onSwitchMode,
  onRecordingStateChange,
  onClose,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | ShortcutCategory>('All');

  // Interactive keybinding recording state (used only in mode="custom")
  const [editingCommandId, setEditingCommandId] = useState<ShortcutCommandId | null>(null);
  const [recordedSteps, setRecordedSteps] = useState<string[]>([]);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  // Refs keep the window capture listener stable for the entire recording session
  const recordedStepsRef = useRef<string[]>(recordedSteps);
  recordedStepsRef.current = recordedSteps;
  const customShortcutsRef = useRef<Record<string, string>>(customShortcuts);
  customShortcutsRef.current = customShortcuts;
  const onUpdateCustomShortcutsRef = useRef(onUpdateCustomShortcuts);
  onUpdateCustomShortcutsRef.current = onUpdateCustomShortcuts;

  const isRecording = mode === 'custom' && editingCommandId !== null;

  // Clear stale recording or reset-confirmation state whenever switching between system and custom modes
  useEffect(() => {
    if (mode !== 'custom') {
      setEditingCommandId(null);
      setRecordedSteps([]);
      setConfirmResetAll(false);
    }
  }, [mode]);

  useEffect(() => {
    onRecordingStateChange?.(isRecording);
    return () => onRecordingStateChange?.(false);
  }, [isRecording, onRecordingStateChange]);

  // Capture live keystrokes while recording a custom shortcut (supports 1-step or 2-step chords)
  useEffect(() => {
    if (!isRecording || !editingCommandId) return;

    const handleCaptureKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // Ignore OS key auto-repeat so holding a single key never produces a bogus 2-step chord
      if (e.repeat) return;

      if (e.key === 'Escape') {
        setEditingCommandId(null);
        setRecordedSteps([]);
        return;
      }

      if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        setRecordedSteps(prev => prev.slice(0, -1));
        return;
      }

      if (
        e.key === 'Enter' &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        recordedStepsRef.current.length > 0
      ) {
        const normalized = shortcutEngine.normalizeShortcutString(
          recordedStepsRef.current.join(' ')
        );
        if (!normalized) return;
        onUpdateCustomShortcutsRef.current({
          ...customShortcutsRef.current,
          [editingCommandId]: normalized,
        });
        setEditingCommandId(null);
        setRecordedSteps([]);
        return;
      }

      const step = shortcutEngine.formatKeyEventStep(e);
      if (!step) return;

      setRecordedSteps(prev => {
        if (prev.length >= 2) {
          return [step];
        }
        return [...prev, step];
      });
    };

    window.addEventListener('keydown', handleCaptureKeyDown, true);
    return () => window.removeEventListener('keydown', handleCaptureKeyDown, true);
  }, [isRecording, editingCommandId]);

  const startRecording = useCallback((commandId: ShortcutCommandId) => {
    setConfirmResetAll(false);
    setEditingCommandId(commandId);
    setRecordedSteps([]);
  }, []);

  const cancelRecording = useCallback(() => {
    setEditingCommandId(null);
    setRecordedSteps([]);
  }, []);

  const candidateNormalized = useMemo(
    () => shortcutEngine.normalizeShortcutString(recordedSteps.join(' ')),
    [recordedSteps]
  );

  const saveRecording = useCallback(() => {
    if (!editingCommandId || !candidateNormalized) return;
    onUpdateCustomShortcuts({
      ...customShortcuts,
      [editingCommandId]: candidateNormalized,
    });
    setEditingCommandId(null);
    setRecordedSteps([]);
  }, [editingCommandId, candidateNormalized, customShortcuts, onUpdateCustomShortcuts]);

  const clearCommandShortcut = useCallback(
    (commandId: ShortcutCommandId) => {
      onUpdateCustomShortcuts({
        ...customShortcuts,
        [commandId]: '',
      });
      if (editingCommandId === commandId) {
        setEditingCommandId(null);
        setRecordedSteps([]);
      }
    },
    [customShortcuts, onUpdateCustomShortcuts, editingCommandId]
  );

  const resetCommandShortcut = useCallback(
    (commandId: ShortcutCommandId) => {
      const next = { ...customShortcuts };
      delete next[commandId];
      onUpdateCustomShortcuts(next);
      if (editingCommandId === commandId) {
        setEditingCommandId(null);
        setRecordedSteps([]);
      }
    },
    [customShortcuts, onUpdateCustomShortcuts, editingCommandId]
  );

  const confirmAndResetAllCustomShortcuts = useCallback(() => {
    onUpdateCustomShortcuts({});
    setEditingCommandId(null);
    setRecordedSteps([]);
    setConfirmResetAll(false);
  }, [onUpdateCustomShortcuts]);

  const customCount = useMemo(
    () => shortcutEngine.countActiveCustomOverrides(customShortcuts),
    [customShortcuts]
  );

  useEffect(() => {
    if (customCount === 0 && confirmResetAll) {
      setConfirmResetAll(false);
    }
  }, [customCount, confirmResetAll]);

  const filteredCommands = useMemo(
    () => shortcutEngine.filterCommands(selectedCategory, searchQuery, customShortcuts),
    [selectedCategory, searchQuery, customShortcuts]
  );

  const filteredMonacoShortcuts = useMemo(
    () => shortcutEngine.filterMonacoBuiltInShortcuts(searchQuery),
    [searchQuery]
  );

  const editingCommandDef = editingCommandId
    ? shortcutEngine.getCommandById(editingCommandId)
    : undefined;

  const activeConflicts = useMemo(() => {
    if (!editingCommandId || !candidateNormalized) return [];
    return shortcutEngine.findShortcutConflicts(
      editingCommandId,
      candidateNormalized,
      customShortcuts
    );
  }, [editingCommandId, candidateNormalized, customShortcuts]);

  return (
    <div className="h-full w-full flex flex-col bg-slate-50 dark:bg-[#141417] text-slate-900 dark:text-zinc-200 overflow-hidden select-auto">
      {/* Header Bar */}
      <div className="px-6 py-4 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#18181b] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shadow-xs ${
              mode === 'system'
                ? 'bg-blue-600 text-white'
                : 'bg-emerald-600 text-white'
            }`}
          >
            {mode === 'system' ? (
              <Keyboard className="w-5 h-5" />
            ) : (
              <Sliders className="w-5 h-5" />
            )}
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900 dark:text-white">
              {mode === 'system' ? 'System Shortcuts' : 'Custom Shortcuts'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {mode === 'system'
                ? 'Standardised FreshFood Rocks IDE & Monaco built-in keyboard shortcuts (supports two-key chords).'
                : 'Record custom single-key or two-key chord overrides. Saved automatically in Preferences.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSwitchMode(mode === 'system' ? 'custom' : 'system')}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-800 dark:text-zinc-200 text-xs font-medium transition"
          >
            {mode === 'system'
              ? `Customize Shortcuts${customCount > 0 ? ` (${customCount})` : ''}`
              : 'View System Shortcuts'}
          </button>

          {mode === 'custom' && customCount > 0 && (
            confirmResetAll ? (
              <div className="flex items-center gap-1.5 pl-1">
                <button
                  type="button"
                  onClick={confirmAndResetAllCustomShortcuts}
                  className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-1 transition"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Confirm Reset ({customCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetAll(false)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 text-xs font-medium transition"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmResetAll(true)}
                className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-medium flex items-center gap-1.5 transition"
                title="Restore all commands to their default system shortcuts"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset All ({customCount})</span>
              </button>
            )
          )}

          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 text-xs font-medium transition"
            title="Close tab (Esc)"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
            <kbd className="text-[10px] font-mono text-slate-500 dark:text-zinc-400 bg-slate-100 dark:bg-zinc-900 px-1 rounded">
              Esc
            </kbd>
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="px-6 py-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-100/70 dark:bg-[#161619] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-1">
          {CATEGORIES.map(cat => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition ${
                selectedCategory === cat
                  ? 'bg-blue-600 text-white'
                  : 'bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-blue-400'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search commands or shortcuts..."
            className="w-full pl-8 pr-8 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 transition"
              title="Clear search"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Interactive Recording Banner when editing a custom binding */}
      {isRecording && editingCommandId && editingCommandDef && (
        <div className="px-6 py-3 bg-blue-50 dark:bg-blue-950/50 border-b border-blue-200 dark:border-blue-500/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="space-y-1 min-w-0">
            <div className="text-xs font-semibold text-blue-900 dark:text-blue-100 flex items-center gap-2">
              <span>Recording shortcut for:</span>
              <span className="font-mono text-blue-700 dark:text-blue-300">
                {editingCommandDef.category}: {editingCommandDef.label}
              </span>
            </div>
            <div className="text-[11px] text-slate-600 dark:text-zinc-300">
              Press 1 key combination (e.g. <kbd className="font-mono">Alt+K</kbd>) or 2 keys for a chord (e.g.{' '}
              <kbd className="font-mono">Alt+T</kbd> then <kbd className="font-mono">C</kbd>). Press{' '}
              <kbd className="font-mono">Enter</kbd> to save, <kbd className="font-mono">Backspace</kbd> to undo step, or{' '}
              <kbd className="font-mono">Esc</kbd> to cancel.
            </div>
            {activeConflicts.length > 0 && (
              <div className="flex items-start gap-1.5 text-[11px] text-red-700 dark:text-red-300 font-medium pt-0.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  Conflict with{' '}
                  {activeConflicts
                    .map(c =>
                      c.reason === 'prefix-overlap'
                        ? `${c.commandLabel} (${c.existingShortcut}, chord prefix overlap)`
                        : `${c.commandLabel} (${c.existingShortcut})`
                    )
                    .join(', ')}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="px-3 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border-2 border-blue-500 font-mono text-xs text-blue-700 dark:text-blue-300 min-w-[140px] text-center">
              {recordedSteps.length > 0 ? recordedSteps.join('  ') : 'Listening...'}
            </div>
            <button
              type="button"
              disabled={!candidateNormalized}
              onClick={saveRecording}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1 transition"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Save</span>
            </button>
            <button
              type="button"
              onClick={cancelRecording}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 text-xs font-medium transition"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Main Content Table */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        <div className="bg-white dark:bg-[#18181b] border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-zinc-900/80 border-b border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400">
                  <th className="px-4 py-2.5 font-semibold w-24">Menu</th>
                  <th className="px-4 py-2.5 font-semibold">Command</th>
                  <th className="px-4 py-2.5 font-semibold">
                    {mode === 'system' ? 'System Shortcut' : 'Active Shortcut'}
                  </th>
                  {mode === 'custom' && (
                    <th className="px-4 py-2.5 font-semibold text-right w-44">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-zinc-800/80">
                {filteredCommands.length === 0 ? (
                  <tr>
                    <td
                      colSpan={mode === 'custom' ? 4 : 3}
                      className="px-4 py-8 text-center text-xs text-slate-500 dark:text-zinc-400"
                    >
                      <div>No IDE commands match your current filter.</div>
                      {(searchQuery || selectedCategory !== 'All') && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setSelectedCategory('All');
                          }}
                          className="mt-2 px-3 py-1 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-blue-600 dark:text-blue-400 text-[11px] font-medium transition"
                        >
                          Clear filters
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredCommands.map(cmd => {
                    const active = shortcutEngine.getActiveShortcutsForCommand(
                      cmd.id,
                      customShortcuts
                    );
                    const isBeingEdited = editingCommandId === cmd.id;
                    const systemBadges = [
                      cmd.defaultShortcut,
                      ...(cmd.secondaryShortcuts || []),
                    ].filter(Boolean);

                    return (
                      <tr
                        key={cmd.id}
                        className={`transition ${
                          isBeingEdited
                            ? 'bg-blue-50/70 dark:bg-blue-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-zinc-900/50'
                        }`}
                      >
                        <td className="px-4 py-2.5 align-top">
                          <span className="inline-block px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 font-medium text-[11px]">
                            {cmd.category}
                          </span>
                        </td>

                        <td className="px-4 py-2.5 align-top">
                          <div className="font-semibold text-slate-900 dark:text-zinc-100">
                            {cmd.label}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                            {cmd.description}
                          </div>
                        </td>

                        <td className="px-4 py-2.5 align-top">
                          {mode === 'system' ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {systemBadges.length > 0 ? (
                                systemBadges.map(badge => (
                                  <kbd
                                    key={badge}
                                    className="px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 border border-slate-300 dark:border-zinc-700 text-blue-700 dark:text-blue-300 font-mono text-[11px]"
                                  >
                                    {badge}
                                  </kbd>
                                ))
                              ) : (
                                <span className="text-[11px] text-slate-400 dark:text-zinc-500 italic">
                                  Unassigned
                                </span>
                              )}
                              {cmd.silentAliases && cmd.silentAliases.length > 0 && (
                                <span className="text-[10.5px] text-slate-500 dark:text-zinc-500 font-mono">
                                  (alias: {cmd.silentAliases.join(', ')})
                                </span>
                              )}
                              {active.isCustom && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[10px] font-medium">
                                  Overridden: {active.visible[0] || 'Unbound'}
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {active.visible.length > 0 ? (
                                active.visible.map(badge => (
                                  <kbd
                                    key={badge}
                                    className={`px-2 py-0.5 rounded border font-mono text-[11px] ${
                                      active.isCustom
                                        ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300 font-semibold'
                                        : 'bg-slate-100 dark:bg-zinc-800 border-slate-300 dark:border-zinc-700 text-blue-700 dark:text-blue-300'
                                    }`}
                                  >
                                    {badge}
                                  </kbd>
                                ))
                              ) : (
                                <span className="text-[11px] text-slate-400 dark:text-zinc-500 italic">
                                  Unassigned
                                </span>
                              )}
                              {active.isCustom && (
                                <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
                                  Custom
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {mode === 'custom' && (
                          <td className="px-4 py-2.5 align-top text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => startRecording(cmd.id)}
                                className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium flex items-center gap-1 transition"
                                title="Record a new shortcut or two-key chord"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                              {active.visible.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => clearCommandShortcut(cmd.id)}
                                  className="p-1.5 rounded border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-red-50 dark:hover:bg-red-950/40 text-slate-500 dark:text-zinc-400 hover:text-red-600 dark:hover:text-red-400 transition"
                                  title="Unbind shortcut"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                              {active.isCustom && (
                                <button
                                  type="button"
                                  onClick={() => resetCommandShortcut(cmd.id)}
                                  className="p-1.5 rounded border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300 transition"
                                  title={`Reset to default (${cmd.defaultShortcut || 'Unassigned'})`}
                                >
                                  <RotateCcw className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Built-in Monaco Editor Shortcuts section in System Shortcuts view */}
        {mode === 'system' && selectedCategory === 'All' && filteredMonacoShortcuts.length > 0 && (
          <div className="bg-white dark:bg-[#18181b] border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden shadow-2xs">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/80">
              <h2 className="text-xs font-bold text-slate-900 dark:text-white">
                Built-in Monaco Editor Shortcuts
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Available natively whenever focus is inside the code editor.
              </p>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-zinc-800/80">
              {filteredMonacoShortcuts.map(item => (
                <div
                  key={item.shortcut}
                  className="px-4 py-2 flex items-center justify-between gap-4 text-xs"
                >
                  <span className="text-slate-700 dark:text-zinc-300">{item.description}</span>
                  <kbd className="px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 border border-slate-300 dark:border-zinc-700 text-emerald-700 dark:text-emerald-300 font-mono text-[11px] shrink-0">
                    {item.shortcut}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
