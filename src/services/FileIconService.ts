/**
 * Encapsulated File & Tab Icon Classification Service for Monarch IDE.
 *
 * Centralizes extension, MIME-type, and virtual-tab icon + colour mapping in a single
 * stateless service so Workspace Explorer (`Sidebar`) and Editor Tabs (`TabsBar`) stay
 * visually consistent without duplicating extension switch ladders.
 *
 * Official Documentation:
 * - TypeScript Classes: https://www.typescriptlang.org/docs/handbook/2/classes.html
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 * - Tailwind CSS Colors: https://tailwindcss.com/docs/colors
 */

import { OpenTab } from '../types/ide';
import { fileSystemService } from './FileSystemService';

export type FileIconKind =
  | 'radio'
  | 'bug'
  | 'sliders-horizontal'
  | 'keyboard'
  | 'sliders'
  | 'pdf'
  | 'audio'
  | 'image'
  | 'video'
  | 'archive'
  | 'code2'
  | 'file-code'
  | 'json'
  | 'markdown'
  | 'database'
  | 'terminal'
  | 'file';

export interface FileIconDescriptor {
  kind: FileIconKind;
  colorClass: string;
  label: string;
}

/**
 * Stateless service resolving semantic icon kinds and blue/emerald/red colour classes
 * for cloud files and singleton IDE utility tabs.
 */
export class FileIconService {
  /**
   * Resolves the icon descriptor for a virtual IDE tab (`bridge-status`, `preferences`, etc.),
   * or returns `null` when the tab represents a normal file.
   */
  public resolveVirtualTabIcon(kind: OpenTab['kind']): FileIconDescriptor | null {
    switch (kind) {
      case 'bridge-status':
        return {
          kind: 'radio',
          colorClass: 'text-emerald-600 dark:text-emerald-400',
          label: 'Bridge Status',
        };
      case 'bridge-debugger':
        return {
          kind: 'bug',
          colorClass: 'text-blue-600 dark:text-blue-400',
          label: 'Bridge Debugger',
        };
      case 'preferences':
        return {
          kind: 'sliders-horizontal',
          colorClass: 'text-blue-600 dark:text-blue-400',
          label: 'Preferences',
        };
      case 'system-shortcuts':
        return {
          kind: 'keyboard',
          colorClass: 'text-blue-600 dark:text-blue-400',
          label: 'System Shortcuts',
        };
      case 'custom-shortcuts':
        return {
          kind: 'sliders',
          colorClass: 'text-emerald-600 dark:text-emerald-400',
          label: 'Custom Shortcuts',
        };
      default:
        return null;
    }
  }

  /**
   * Resolves the icon descriptor for a file based on its filename and optional MIME type.
   * Uses `defaultKind` (`'file'` in Explorer, `'file-code'` in TabsBar) for unrecognized extensions.
   */
  public resolveFileIcon(
    filename: string,
    mimeType?: string,
    defaultKind: 'file' | 'file-code' = 'file'
  ): FileIconDescriptor {
    if (fileSystemService.isPdfFile(filename, mimeType)) {
      return {
        kind: 'pdf',
        colorClass: 'text-red-600 dark:text-red-400',
        label: 'PDF document',
      };
    }
    if (fileSystemService.isAudioFile(filename, mimeType)) {
      return {
        kind: 'audio',
        colorClass: 'text-blue-600 dark:text-blue-400',
        label: 'Audio file',
      };
    }
    if (fileSystemService.isImageFile(filename)) {
      return {
        kind: 'image',
        colorClass: 'text-emerald-600 dark:text-emerald-400',
        label: 'Image file',
      };
    }
    if (fileSystemService.isVideoFile(filename)) {
      return {
        kind: 'video',
        colorClass: 'text-blue-600 dark:text-blue-400',
        label: 'Video file',
      };
    }
    if (fileSystemService.isKnownBinaryExtension(filename)) {
      return {
        kind: 'archive',
        colorClass: 'text-slate-600 dark:text-zinc-300',
        label: 'Binary file',
      };
    }

    const ext = fileSystemService.getFileExtension(filename);
    if (ext === 'ts' || ext === 'tsx' || ext === 'mts' || ext === 'cts') {
      return {
        kind: 'code2',
        colorClass: 'text-blue-600 dark:text-blue-400',
        label: 'TypeScript',
      };
    }
    if (ext === 'js' || ext === 'jsx' || ext === 'mjs' || ext === 'cjs') {
      return {
        kind: 'file-code',
        colorClass: 'text-red-600 dark:text-red-400',
        label: 'JavaScript',
      };
    }
    if (ext === 'json') {
      return {
        kind: 'json',
        colorClass: 'text-emerald-600 dark:text-emerald-400',
        label: 'JSON',
      };
    }
    if (ext === 'css' || ext === 'scss' || ext === 'sass' || ext === 'less') {
      return {
        kind: 'file-code',
        colorClass: 'text-sky-600 dark:text-sky-400',
        label: 'Stylesheet',
      };
    }
    if (ext === 'md' || ext === 'markdown' || ext === 'mdx') {
      return {
        kind: 'markdown',
        colorClass: 'text-teal-600 dark:text-teal-400',
        label: 'Markdown',
      };
    }
    if (ext === 'sql') {
      return {
        kind: 'database',
        colorClass: 'text-blue-600 dark:text-blue-300',
        label: 'SQL',
      };
    }
    if (ext === 'py' || ext === 'python') {
      return {
        kind: 'file-code',
        colorClass: 'text-emerald-600 dark:text-emerald-400',
        label: 'Python',
      };
    }
    if (ext === 'sh' || ext === 'bash' || ext === 'zsh') {
      return {
        kind: 'terminal',
        colorClass: 'text-green-600 dark:text-green-400',
        label: 'Shell script',
      };
    }

    return {
      kind: defaultKind,
      colorClass: 'text-slate-500 dark:text-zinc-400',
      label: 'File',
    };
  }
}

/** Shared singleton icon classification service */
export const fileIconService = new FileIconService();
