/**
 * Encapsulated Monaco Theme & Monarch DSL Registry for Monarch IDE.
 * Defines the custom FreshFood editor themes (favouring blue, emerald/green, teal, and coral-red
 * syntax hues over bright purple/yellow) and registers the custom "freshfood-dsl" Monarch tokenizer
 * idempotently per Monaco instance using a WeakSet.
 *
 * Official Documentation:
 * - Monaco Editor Custom Themes: https://microsoft.github.io/monaco-editor/docs.html#functions/editor.defineTheme.html
 * - Monarch Syntax Highlighting: https://microsoft.github.io/monaco-editor/monarch.html
 * - MDN WeakSet: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakSet
 */

import type { Monaco } from '@monaco-editor/react';
import { EditorTheme, UiColorMode } from '../types/ide';

export interface EditorThemeDescriptor {
  id: EditorTheme;
  label: string;
  mode: UiColorMode;
  description: string;
}

export class MonarchThemeRegistry {
  /** Tracks Monaco instances that have already been configured so repeated editor mounts are no-ops */
  private readonly registeredInstances = new WeakSet<Monaco>();

  /** Single source of truth for selectable Monaco editor themes displayed in Preferences */
  private readonly themeDescriptors: ReadonlyArray<EditorThemeDescriptor> = [
    {
      id: 'freshfood-dark',
      label: 'FreshFood Dark',
      mode: 'dark',
      description: 'Deep charcoal background with emerald and blue syntax accents.',
    },
    {
      id: 'freshfood-cyber',
      label: 'High Contrast Cyber',
      mode: 'dark',
      description: 'Ultra-crisp dark surface with vivid cyan, green, and blue tokens.',
    },
    {
      id: 'vs-dark',
      label: 'VS Dark+',
      mode: 'dark',
      description: 'Classic Visual Studio Code dark theme.',
    },
    {
      id: 'hc-black',
      label: 'High Contrast Black',
      mode: 'dark',
      description: 'Pure black canvas designed for maximum contrast readability.',
    },
    {
      id: 'freshfood-light',
      label: 'FreshFood Light',
      mode: 'light',
      description: 'Clean bright workspace balanced for daylight reading.',
    },
    {
      id: 'vs',
      label: 'VS Light',
      mode: 'light',
      description: 'Classic Visual Studio Code light theme.',
    },
  ];

  /** Returns the read-only catalog of all supported Monarch & built-in VS Code editor themes */
  public getThemeDescriptors(): ReadonlyArray<EditorThemeDescriptor> {
    return this.themeDescriptors;
  }

  /**
   * Registers all custom FreshFood themes and the "freshfood-dsl" Monarch language once per Monaco instance.
   */
  public register(monaco: Monaco): void {
    if (this.registeredInstances.has(monaco)) {
      return;
    }

    this.defineThemes(monaco);
    this.registerFreshFoodDsl(monaco);
    this.registeredInstances.add(monaco);
  }

  private defineThemes(monaco: Monaco): void {
    // 1. FreshFood Dark Theme (blue, emerald, teal, and coral-red syntax palette)
    monaco.editor.defineTheme('freshfood-dark', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '64748b', fontStyle: 'italic' },
        { token: 'keyword', foreground: '10b981', fontStyle: 'bold' },
        { token: 'identifier', foreground: 'e2e8f0' },
        { token: 'string', foreground: '2dd4bf' },
        { token: 'number', foreground: 'f87171' },
        { token: 'type', foreground: '38bdf8' },
        { token: 'delimiter', foreground: '94a3b8' },
        { token: 'tag', foreground: '34d399' },
        { token: 'attribute.name', foreground: '60a5fa' },
        { token: 'attribute.value', foreground: 'fca5a5' },
        { token: 'function', foreground: '60a5fa', fontStyle: 'bold' },
        { token: 'variable', foreground: 'cbd5e1' },
      ],
      colors: {
        'editor.background': '#18181b',
        'editor.foreground': '#e4e4e7',
        'editor.lineHighlightBackground': '#27272a50',
        'editorCursor.foreground': '#34d399',
        'editorWhitespace.foreground': '#3f3f46',
        'editorIndentGuide.background1': '#27272a',
        'editorIndentGuide.activeBackground1': '#10b981',
        'editorLineNumber.foreground': '#52525b',
        'editorLineNumber.activeForeground': '#34d399',
        'editor.selectionBackground': '#2563eb40',
        'editor.inactiveSelectionBackground': '#27272a80',
        'editorGutter.background': '#18181b',
      },
    });

    // 2. High Contrast Cyber Monarch Theme (high-contrast emerald, cyan-blue, and crimson-red)
    monaco.editor.defineTheme('freshfood-cyber', {
      base: 'hc-black',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '34d399', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'ef4444', fontStyle: 'bold' },
        { token: 'identifier', foreground: 'ffffff' },
        { token: 'string', foreground: '38bdf8' },
        { token: 'number', foreground: 'fb7185' },
        { token: 'type', foreground: '60a5fa', fontStyle: 'bold' },
        { token: 'function', foreground: '2dd4bf' },
        { token: 'delimiter', foreground: 'e2e8f0' },
      ],
      colors: {
        'editor.background': '#090a0f',
        'editor.foreground': '#ffffff',
        'editor.lineHighlightBackground': '#181b2a',
        'editorCursor.foreground': '#38bdf8',
        'editorLineNumber.foreground': '#475569',
        'editorLineNumber.activeForeground': '#38bdf8',
        'editor.selectionBackground': '#ef444440',
        'editorGutter.background': '#090a0f',
      },
    });

    // 3. FreshFood Clean Light Theme (emerald, royal blue, teal, and deep red syntax palette)
    monaco.editor.defineTheme('freshfood-light', {
      base: 'vs',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '64748b', fontStyle: 'italic' },
        { token: 'keyword', foreground: '059669', fontStyle: 'bold' },
        { token: 'string', foreground: '0f766e' },
        { token: 'number', foreground: 'dc2626' },
        { token: 'type', foreground: '0284c7' },
        { token: 'function', foreground: '2563eb' },
        { token: 'attribute.name', foreground: '1d4ed8' },
        { token: 'attribute.value', foreground: 'b91c1c' },
      ],
      colors: {
        'editor.background': '#f8fafc',
        'editor.foreground': '#0f172a',
        'editor.lineHighlightBackground': '#f1f5f9',
        'editorCursor.foreground': '#059669',
        'editorLineNumber.foreground': '#94a3b8',
        'editorLineNumber.activeForeground': '#059669',
        'editor.selectionBackground': '#2563eb25',
      },
    });
  }

  private registerFreshFoodDsl(monaco: Monaco): void {
    if (monaco.languages.getLanguages().some((lang: { id: string }) => lang.id === 'freshfood-dsl')) {
      return;
    }

    monaco.languages.register({ id: 'freshfood-dsl' });
    monaco.languages.setMonarchTokensProvider('freshfood-dsl', {
      defaultToken: 'invalid',
      keywords: [
        'workspace', 'pipeline', 'stream', 'freshness', 'cloud_drive',
        'sync', 'harvest', 'sensor', 'trigger', 'dispatch', 'metric',
      ],
      typeKeywords: ['int', 'float', 'string', 'boolean', 'timestamp', 'geo_point'],
      operators: ['=', '>', '<', '!', '~', '?', ':', '==', '<=', '>=', '!=', '&&', '||'],
      symbols: /[=><!~?:&|+\-*\/\^%]+/,
      tokenizer: {
        root: [
          [
            /[a-z_$][\w$]*/,
            {
              cases: {
                '@typeKeywords': 'type',
                '@keywords': 'keyword',
                '@default': 'identifier',
              },
            },
          ],
          [/[A-Z][\w\$]*/, 'type.identifier'],
          { include: '@whitespace' },
          [/[{}()\[\]]/, '@brackets'],
          [
            /@symbols/,
            {
              cases: {
                '@operators': 'operator',
                '@default': '',
              },
            },
          ],
          [/\d*\.\d+([eE][\-+]?\d+)?/, 'number.float'],
          [/0[xX][0-9a-fA-F]+/, 'number.hex'],
          [/\d+/, 'number'],
          [/[;,.]/, 'delimiter'],
          [/"([^"\\]|\\.)*$/, 'string.invalid'],
          [/"/, { token: 'string.quote', bracket: '@open', next: '@string' }],
        ],
        string: [
          [/[^\\"]+/, 'string'],
          [/\\./, 'string.escape'],
          [/"/, { token: 'string.quote', bracket: '@close', next: '@pop' }],
        ],
        whitespace: [
          [/[ \t\r\n]+/, 'white'],
          [/\/\/.*$/, 'comment'],
          [/\/\*/, 'comment', '@comment'],
        ],
        comment: [
          [/[^\/*]+/, 'comment'],
          [/\*\//, 'comment', '@pop'],
          [/[\/*]/, 'comment'],
        ],
      },
    });
  }
}

/** Shared singleton instance used by Monaco Editor mounts */
export const monarchThemeRegistry = new MonarchThemeRegistry();
