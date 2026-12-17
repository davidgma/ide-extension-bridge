/**
 * Preferences Editor & Workspace Layout Section Component.
 * Controls Monaco font size, tab size, word wrap, minimap, primary sidebar visibility/width,
 * and default Explorer folder expansion state with accessible toggle semantics.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - HTML Range Input (MDN): https://developer.mozilla.org/en-US/docs/Web/HTML/Element/input/range
 */

import React from 'react';
import { Type, WrapText, Map as MapIcon, PanelLeft } from 'lucide-react';
import { IdeSettings } from '../../types/ide';

interface PreferencesEditorSectionProps {
  settings: IdeSettings;
  onUpdateSettings: (patch: Partial<IdeSettings>) => void;
}

export const PreferencesEditorSection: React.FC<PreferencesEditorSectionProps> = ({
  settings,
  onUpdateSettings,
}) => {
  return (
    <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#1e1e22] overflow-hidden shadow-2xs">
      <div className="px-5 py-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/60 flex items-center gap-2">
        <Type className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        <h2 className="text-xs font-semibold text-slate-900 dark:text-white">
          Editor &amp; Workspace Layout
        </h2>
      </div>

      <div className="divide-y divide-slate-200 dark:divide-zinc-800/80">
        {/* Font Size */}
        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
              Editor Font Size
            </div>
            <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 mt-0.5">
              Controls font size in the Monaco code editor (10 px – 28 px).
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              aria-label="Decrease editor font size"
              onClick={() =>
                onUpdateSettings({
                  fontSize: Math.max(10, Number((settings.fontSize - 0.5).toFixed(1))),
                })
              }
              className="w-7 h-7 rounded-md border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 hover:bg-slate-200 dark:hover:bg-zinc-800 text-xs font-bold transition"
            >
              -
            </button>
            <input
              type="range"
              min={10}
              max={28}
              step={0.5}
              value={settings.fontSize}
              onChange={e => onUpdateSettings({ fontSize: Number(e.target.value) })}
              className="w-32 accent-blue-600 cursor-pointer"
              aria-label="Editor font size"
            />
            <button
              type="button"
              aria-label="Increase editor font size"
              onClick={() =>
                onUpdateSettings({
                  fontSize: Math.min(28, Number((settings.fontSize + 0.5).toFixed(1))),
                })
              }
              className="w-7 h-7 rounded-md border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 hover:bg-slate-200 dark:hover:bg-zinc-800 text-xs font-bold transition"
            >
              +
            </button>
            <span className="w-14 text-right font-mono text-xs text-slate-800 dark:text-zinc-200">
              {settings.fontSize} px
            </span>
          </div>
        </div>

        {/* Tab Size */}
        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
              Tab Size (Spaces)
            </div>
            <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 mt-0.5">
              Number of spaces rendered per indentation level.
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {[2, 4, 8].map(size => (
              <button
                key={size}
                type="button"
                aria-pressed={settings.tabSize === size}
                onClick={() => onUpdateSettings({ tabSize: size })}
                className={`px-3 py-1 rounded-md border font-mono text-xs transition ${
                  settings.tabSize === size
                    ? 'bg-blue-600 text-white border-blue-500 font-semibold'
                    : 'bg-slate-50 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-300 dark:border-zinc-700 hover:border-blue-400'
                }`}
              >
                {size} spaces
              </button>
            ))}
          </div>
        </div>

        {/* Word Wrap */}
        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <WrapText className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                Word Wrap
              </div>
              <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Wrap long lines cleanly inside the editor viewport without horizontal scrolling.
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-pressed={settings.wordWrap}
            onClick={() => onUpdateSettings({ wordWrap: !settings.wordWrap })}
            className={`px-3 py-1 rounded-md border text-xs font-medium transition shrink-0 ${
              settings.wordWrap
                ? 'bg-emerald-600 text-white border-emerald-500'
                : 'bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-300 dark:border-zinc-700'
            }`}
          >
            {settings.wordWrap ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        {/* Minimap */}
        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <MapIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                Code Minimap
              </div>
              <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Show a scaled overview of the active file along the right edge of the editor.
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-pressed={settings.minimap}
            onClick={() => onUpdateSettings({ minimap: !settings.minimap })}
            className={`px-3 py-1 rounded-md border text-xs font-medium transition shrink-0 ${
              settings.minimap
                ? 'bg-emerald-600 text-white border-emerald-500'
                : 'bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-300 dark:border-zinc-700'
            }`}
          >
            {settings.minimap ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        {/* Primary Side Bar */}
        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <PanelLeft className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                Primary Side Bar
              </div>
              <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Drag the divider between the sidebar and editor to resize (currently{' '}
                <span className="font-mono text-slate-800 dark:text-zinc-200">
                  {settings.sidebarWidth} px
                </span>
                ).
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onUpdateSettings({ sidebarWidth: 260 })}
              className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 hover:bg-slate-200 dark:hover:bg-zinc-800 text-xs transition"
            >
              Reset Width (260 px)
            </button>
            <button
              type="button"
              aria-pressed={settings.sidebarOpen}
              onClick={() => onUpdateSettings({ sidebarOpen: !settings.sidebarOpen })}
              className={`px-3 py-1 rounded-md border text-xs font-medium transition ${
                settings.sidebarOpen
                  ? 'bg-blue-600 text-white border-blue-500'
                  : 'bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-300 dark:border-zinc-700'
              }`}
            >
              {settings.sidebarOpen ? 'Visible' : 'Hidden'}
            </button>
          </div>
        </div>

        {/* Default Sidebar Folder State */}
        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
              Default Sidebar Folder State
            </div>
            <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 mt-0.5">
              Choose whether loaded folders in the sidebar start contracted or expanded by default.
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-pressed={!settings.sidebarDefaultFoldersExpanded}
              onClick={() => onUpdateSettings({ sidebarDefaultFoldersExpanded: false })}
              className={`px-3 py-1 rounded-md border text-xs font-medium transition ${
                !settings.sidebarDefaultFoldersExpanded
                  ? 'bg-blue-600 text-white border-blue-500'
                  : 'bg-slate-50 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-300 dark:border-zinc-700 hover:border-blue-400'
              }`}
            >
              Contracted (Default)
            </button>
            <button
              type="button"
              aria-pressed={settings.sidebarDefaultFoldersExpanded}
              onClick={() => onUpdateSettings({ sidebarDefaultFoldersExpanded: true })}
              className={`px-3 py-1 rounded-md border text-xs font-medium transition ${
                settings.sidebarDefaultFoldersExpanded
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-slate-50 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-300 dark:border-zinc-700 hover:border-emerald-400'
              }`}
            >
              Expanded
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
