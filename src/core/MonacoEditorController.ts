/**
 * Encapsulated Monaco Editor Imperative Controller for Monarch IDE.
 *
 * Wraps the mounted Monaco IStandaloneCodeEditor and Monaco namespace to provide:
 * - Automatic lifecycle cleanup of Monaco event disposables and onDidDispose safety
 * - Safe model resolution via editor.getModel() (preventing monaco.Uri.parse() failures on
 *   file IDs containing provider colons, spaces, '#', or '?')
 * - External-version content synchronization that never clobbers rapid local typing
 * - Read-only enforcement across all mutating menu actions (Undo, Redo, Cut, Paste, Move Line)
 * - Clean multi-selection inversion math
 *
 * Official Documentation:
 * - Monaco Editor API: https://microsoft.github.io/monaco-editor/docs.html
 * - Monaco Editor React: https://github.com/suren-atoyan/monaco-react
 * - Clipboard API (MDN): https://developer.mozilla.org/en-US/docs/Web/API/Clipboard
 */

import type { Monaco } from '@monaco-editor/react';
import type { editor as MonacoEditor, IDisposable, Selection } from 'monaco-editor';
import { EditorTheme } from '../types/ide';
import { monarchThemeRegistry } from '../services/MonarchThemeRegistry';

export interface EditorActionHandle {
  undo: () => boolean;
  redo: () => boolean;
  cut: () => Promise<boolean>;
  copy: () => Promise<boolean>;
  paste: () => Promise<'ok' | 'permission-denied' | 'no-editor'>;
  selectAll: () => boolean;
  invertSelection: () => boolean;
  moveLineUp: () => boolean;
  moveLineDown: () => boolean;
  goToLine: () => boolean;
}

export interface MonacoCursorCallback {
  (pos: { line: number; col: number }, selectionLength: number): void;
}

/**
 * Encapsulated imperative controller managing a mounted Monaco editor instance.
 */
export class MonacoEditorController {
  private editor: MonacoEditor.IStandaloneCodeEditor | null = null;
  private monaco: Monaco | null = null;
  private readonly disposables: IDisposable[] = [];
  /** Tracks the last externalVersion synced per file ID so local typing is never overwritten */
  private readonly syncedExternalVersions = new Map<string, number>();
  private readOnly = false;

  /** Updates the enforced read-only state for imperative menu commands */
  public setReadOnly(isReadOnly: boolean): void {
    this.readOnly = isReadOnly;
  }

  /** Records the initial externalVersion already loaded into a file's Monaco model */
  public recordSyncedVersion(fileId: string, externalVersion: number): void {
    this.syncedExternalVersions.set(fileId, externalVersion);
  }

  /**
   * Attaches a newly mounted Monaco editor instance, registers custom Monarch themes/languages,
   * binds cursor/selection listeners, and clears references automatically upon disposal.
   */
  public attach(
    editor: MonacoEditor.IStandaloneCodeEditor,
    monaco: Monaco,
    options: {
      theme: EditorTheme;
      isReadOnly: boolean;
      initialFileId?: string;
      initialExternalVersion?: number;
      getCursorCallback: () => MonacoCursorCallback;
    }
  ): void {
    this.clearDisposables();
    this.editor = editor;
    this.monaco = monaco;
    this.readOnly = options.isReadOnly;

    monarchThemeRegistry.register(monaco);
    monaco.editor.setTheme(options.theme);

    if (options.initialFileId !== undefined) {
      this.syncedExternalVersions.set(
        options.initialFileId,
        options.initialExternalVersion ?? 0
      );
    }

    this.disposables.push(
      editor.onDidChangeCursorPosition(e => {
        options.getCursorCallback()({ line: e.position.lineNumber, col: e.position.column }, 0);
      })
    );

    this.disposables.push(
      editor.onDidChangeCursorSelection(e => {
        const model = editor.getModel();
        if (model && !model.isDisposed()) {
          const text = model.getValueInRange(e.selection);
          options.getCursorCallback()(
            { line: e.selection.positionLineNumber, col: e.selection.positionColumn },
            text.length
          );
        }
      })
    );

    this.disposables.push(
      editor.onDidDispose(() => {
        if (this.editor === editor) {
          this.editor = null;
        }
      })
    );
  }

  /** Switches the active Monaco editor theme if Monaco is mounted */
  public setTheme(theme: EditorTheme): void {
    if (this.monaco) {
      this.monaco.editor.setTheme(theme);
    }
  }

  /**
   * Resolves the non-disposed Monaco text model matching the given file ID.
   * Wraps `monaco.Uri.parse` / `monaco.Uri.file` in try/catch so unusual provider IDs never throw,
   * and verifies identity before falling back to `editor.getModel()` so switching tabs can never
   * accidentally overwrite another file's model.
   */
  private resolveActiveModel(fileId: string): MonacoEditor.ITextModel | null {
    if (this.monaco) {
      try {
        const parsed = this.monaco.Uri.parse(fileId);
        const byParsed = this.monaco.editor.getModel(parsed);
        if (byParsed && !byParsed.isDisposed()) {
          return byParsed;
        }
      } catch {
        // Fall through to Uri.file lookup
      }

      try {
        const fileUri = this.monaco.Uri.file(fileId);
        const byFileUri = this.monaco.editor.getModel(fileUri);
        if (byFileUri && !byFileUri.isDisposed()) {
          return byFileUri;
        }
      } catch {
        // Fall through to active model verification
      }
    }

    const activeModel = this.editor?.getModel() ?? null;
    if (activeModel && !activeModel.isDisposed()) {
      const uriStr = activeModel.uri.toString();
      if (uriStr === fileId || activeModel.uri.path === fileId || activeModel.uri.path === `/${fileId}`) {
        return activeModel;
      }
    }

    return null;
  }

  /**
   * Synchronizes Monaco model content ONLY when `externalVersion` changed (e.g. Reload from Cloud
   * or live external change), leaving normal local user keystrokes untouched.
   */
  public syncExternalContent(fileId: string, content: string, externalVersion: number): void {
    const model = this.resolveActiveModel(fileId);
    if (!model) return;

    const prevSynced = this.syncedExternalVersions.get(fileId);
    if (prevSynced !== externalVersion) {
      if (model.getValue() !== content) {
        model.setValue(content);
      }
      this.syncedExternalVersions.set(fileId, externalVersion);
    }
  }

  /** Updates the active model's syntax language when an untitled or renamed file changes extension */
  public syncModelLanguage(fileId: string, language: string): void {
    if (!this.monaco) return;
    const model = this.resolveActiveModel(fileId);
    if (model && model.getLanguageId() !== language) {
      this.monaco.editor.setModelLanguage(model, language);
    }
  }

  /** Jumps the editor cursor to line 1, column 1 and focuses Monaco */
  public focusStart(): void {
    if (!this.editor) return;
    const model = this.editor.getModel();
    if (!model || model.isDisposed()) return;
    this.editor.setPosition({ lineNumber: 1, column: 1 });
    this.editor.revealPosition({ lineNumber: 1, column: 1 });
    this.editor.focus();
  }

  /** Returns the active non-disposed editor and model pair, or null if no text editor is mounted */
  private getActiveContext(): {
    editor: MonacoEditor.IStandaloneCodeEditor;
    model: MonacoEditor.ITextModel;
  } | null {
    if (!this.editor) return null;
    const model = this.editor.getModel();
    if (!model || model.isDisposed()) return null;
    return { editor: this.editor, model };
  }

  /**
   * Creates the imperative EditorActionHandle exposed to MenuBar and App keyboard commands.
   * Blocks all mutating actions whenever `this.readOnly` is true so menu actions can never
   * bypass Clockie H2's read-only session policy.
   */
  public createActionHandle(): EditorActionHandle {
    return {
      undo: () => {
        if (this.readOnly) return false;
        const ctx = this.getActiveContext();
        if (!ctx) return false;
        ctx.editor.focus();
        ctx.editor.trigger('menu', 'undo', null);
        return true;
      },
      redo: () => {
        if (this.readOnly) return false;
        const ctx = this.getActiveContext();
        if (!ctx) return false;
        ctx.editor.focus();
        ctx.editor.trigger('menu', 'redo', null);
        return true;
      },
      cut: async () => {
        if (this.readOnly) return false;
        const ctx = this.getActiveContext();
        if (!ctx) return false;
        ctx.editor.focus();
        const selections: Selection[] = ctx.editor.getSelections() || [];
        const selectedTexts = selections
          .map(sel => ctx.model.getValueInRange(sel))
          .filter(t => t.length > 0);
        if (selectedTexts.length > 0) {
          try {
            await navigator.clipboard.writeText(selectedTexts.join('\n'));
          } catch {
            ctx.editor.trigger('menu', 'editor.action.clipboardCutAction', null);
            return true;
          }
          ctx.editor.executeEdits(
            'menu-cut',
            selections
              .filter(sel => !sel.isEmpty())
              .map(sel => ({ range: sel, text: '', forceMoveMarkers: true }))
          );
        }
        return true;
      },
      copy: async () => {
        const ctx = this.getActiveContext();
        if (!ctx) return false;
        ctx.editor.focus();
        const selections: Selection[] = ctx.editor.getSelections() || [];
        const selectedTexts = selections
          .map(sel => ctx.model.getValueInRange(sel))
          .filter(t => t.length > 0);
        if (selectedTexts.length > 0) {
          try {
            await navigator.clipboard.writeText(selectedTexts.join('\n'));
          } catch {
            ctx.editor.trigger('menu', 'editor.action.clipboardCopyAction', null);
          }
        }
        return true;
      },
      paste: async () => {
        if (this.readOnly) return 'no-editor';
        const ctx = this.getActiveContext();
        if (!ctx) return 'no-editor';
        ctx.editor.focus();
        try {
          const text = await navigator.clipboard.readText();
          const selections: Selection[] = ctx.editor.getSelections() || [];
          if (selections.length > 0) {
            ctx.editor.executeEdits(
              'menu-paste',
              selections.map(sel => ({ range: sel, text, forceMoveMarkers: true }))
            );
          }
          return 'ok';
        } catch {
          return 'permission-denied';
        }
      },
      selectAll: () => {
        const ctx = this.getActiveContext();
        if (!ctx) return false;
        ctx.editor.focus();
        ctx.editor.setSelection(ctx.model.getFullModelRange());
        return true;
      },
      invertSelection: () => {
        const ctx = this.getActiveContext();
        if (!ctx || !this.monaco) return false;
        const { editor, model } = ctx;
        const monaco = this.monaco;
        editor.focus();

        const fullLength = model.getValueLength();
        if (fullLength === 0) return true;

        const rawSelections: Selection[] = editor.getSelections() || [];
        const intervals: Array<[number, number]> = rawSelections
          .map(sel => {
            const start = model.getOffsetAt(sel.getStartPosition());
            const end = model.getOffsetAt(sel.getEndPosition());
            return start <= end
              ? ([start, end] as [number, number])
              : ([end, start] as [number, number]);
          })
          .filter(([start, end]) => end > start)
          .sort((a, b) => a[0] - b[0]);

        if (intervals.length === 0) {
          editor.setSelection(model.getFullModelRange());
          return true;
        }

        // Merge overlapping/adjacent selected spans
        const merged: Array<[number, number]> = [];
        for (const [start, end] of intervals) {
          if (merged.length === 0 || start > merged[merged.length - 1][1]) {
            merged.push([start, end]);
          } else {
            merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], end);
          }
        }

        // Compute complement ranges across [0, fullLength]
        const complement: Array<[number, number]> = [];
        let cursor = 0;
        for (const [start, end] of merged) {
          if (start > cursor) {
            complement.push([cursor, start]);
          }
          cursor = Math.max(cursor, end);
        }
        if (cursor < fullLength) {
          complement.push([cursor, fullLength]);
        }

        if (complement.length === 0) {
          editor.setSelection(new monaco.Selection(1, 1, 1, 1));
          return true;
        }

        const nextSelections = complement.map(([startOff, endOff]) => {
          const startPos = model.getPositionAt(startOff);
          const endPos = model.getPositionAt(endOff);
          return new monaco.Selection(
            startPos.lineNumber,
            startPos.column,
            endPos.lineNumber,
            endPos.column
          );
        });
        editor.setSelections(nextSelections);
        editor.revealRangeInCenterIfOutsideViewport(nextSelections[0]);
        return true;
      },
      moveLineUp: () => {
        if (this.readOnly) return false;
        const ctx = this.getActiveContext();
        if (!ctx) return false;
        ctx.editor.focus();
        const action = ctx.editor.getAction('editor.action.moveLinesUpAction');
        if (action) {
          void action.run();
        } else {
          ctx.editor.trigger('monarch-ide', 'editor.action.moveLinesUpAction', null);
        }
        return true;
      },
      moveLineDown: () => {
        if (this.readOnly) return false;
        const ctx = this.getActiveContext();
        if (!ctx) return false;
        ctx.editor.focus();
        const action = ctx.editor.getAction('editor.action.moveLinesDownAction');
        if (action) {
          void action.run();
        } else {
          ctx.editor.trigger('monarch-ide', 'editor.action.moveLinesDownAction', null);
        }
        return true;
      },
      goToLine: () => {
        const ctx = this.getActiveContext();
        if (!ctx) return false;
        ctx.editor.focus();
        const action = ctx.editor.getAction('editor.action.gotoLine');
        if (action) {
          void action.run();
        } else {
          ctx.editor.trigger('monarch-ide', 'editor.action.gotoLine', null);
        }
        return true;
      },
    };
  }

  /** Disposes all attached Monaco event listeners */
  private clearDisposables(): void {
    while (this.disposables.length > 0) {
      const d = this.disposables.pop();
      try {
        d?.dispose();
      } catch {
        // Ignore already-disposed Monaco handles
      }
    }
  }

  /** Full cleanup on component unmount */
  public dispose(): void {
    this.clearDisposables();
    this.editor = null;
    this.monaco = null;
  }
}
