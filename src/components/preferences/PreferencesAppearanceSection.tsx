/**
 * Preferences Appearance & Theme Section Component.
 * Renders Workspace Color Mode (Light / Dark) controls and the Monaco Editor Syntax Theme grid
 * sourced directly from `monarchThemeRegistry.getThemeDescriptors()`.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - WAI-ARIA Button Toggle (`aria-pressed`): https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Attributes/aria-pressed
 */

import React from 'react';
import { Palette, Sun, Moon, Check } from 'lucide-react';
import { EditorTheme, IdeSettings, UiColorMode } from '../../types/ide';
import { monarchThemeRegistry } from '../../services/MonarchThemeRegistry';

interface PreferencesAppearanceSectionProps {
  settings: IdeSettings;
  onSetColorMode: (mode: UiColorMode) => void;
  onSetEditorTheme: (theme: EditorTheme) => void;
}

export const PreferencesAppearanceSection: React.FC<PreferencesAppearanceSectionProps> = ({
  settings,
  onSetColorMode,
  onSetEditorTheme,
}) => {
  const themeDescriptors = monarchThemeRegistry.getThemeDescriptors();

  return (
    <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#1e1e22] overflow-hidden shadow-2xs">
      <div className="px-5 py-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/60 flex items-center gap-2">
        <Palette className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
        <h2 className="text-xs font-semibold text-slate-900 dark:text-white">
          Appearance &amp; Theme
        </h2>
      </div>

      <div className="p-5 space-y-5">
        {/* Light / Dark Shell Color Mode */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
              Workspace Color Mode
            </div>
            <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 mt-0.5">
              Switches the entire IDE shell and restores your last matching Light or Dark editor theme.
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-pressed={settings.colorMode === 'light'}
              onClick={() => onSetColorMode('light')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition ${
                settings.colorMode === 'light'
                  ? 'bg-blue-600 text-white border-blue-500 shadow-xs'
                  : 'bg-slate-50 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-300 dark:border-zinc-700 hover:border-blue-400'
              }`}
            >
              <Sun className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Light Mode</span>
            </button>
            <button
              type="button"
              aria-pressed={settings.colorMode === 'dark'}
              onClick={() => onSetColorMode('dark')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition ${
                settings.colorMode === 'dark'
                  ? 'bg-blue-600 text-white border-blue-500 shadow-xs'
                  : 'bg-slate-50 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-300 dark:border-zinc-700 hover:border-blue-400'
              }`}
            >
              <Moon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Dark Mode</span>
            </button>
          </div>
        </div>

        {/* Monaco Editor Syntax Theme Grid */}
        <div className="border-t border-slate-200 dark:border-zinc-800/80 pt-4">
          <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100 mb-1">
            Editor Syntax Theme
          </div>
          <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 mb-3">
            Selecting a Light or Dark syntax theme automatically switches Workspace Color Mode to match.
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {themeDescriptors.map(theme => {
              const isSelected = settings.editorTheme === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSetEditorTheme(theme.id)}
                  className={`p-3 rounded-lg border text-left transition ${
                    isSelected
                      ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-blue-500/40'
                      : 'border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 hover:border-slate-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      {theme.label}
                    </span>
                    <span className="flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-400">
                      {theme.mode === 'light' ? 'Light' : 'Dark'}
                      {isSelected && (
                        <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      )}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
                    {theme.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
