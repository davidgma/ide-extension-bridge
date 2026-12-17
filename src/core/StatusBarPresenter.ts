/**
 * Encapsulated Status Bar Presenter for Monarch IDE.
 *
 * Computes active-tab path labels, copyable paths, human-readable file sizes, and
 * viewer/load-state classifications consistent with `EditorArea` (including `contentType`,
 * `encoding === 'base64'`, heuristic binary detection, and lazy-load states).
 *
 * Official Documentation:
 * - TypeScript Classes: https://www.typescriptlang.org/docs/handbook/2/classes.html
 */

import { CloudFile, OpenTab } from '../types/ide';
import { fileSystemService } from '../services/FileSystemService';

export type StatusBarMetricsModel =
  | { kind: 'none' }
  | { kind: 'loading'; label: string }
  | { kind: 'error'; label: string }
  | { kind: 'unloaded'; label: string; formattedSize: string }
  | { kind: 'media'; viewerLabel: string; encodingLabel: string; formattedSize: string }
  | { kind: 'code'; language: string; encodingLabel: string };

export interface StatusBarPathInfo {
  displayLabel: string | null;
  copyValue: string | null;
  isCloudFile: boolean;
}

/**
 * Stateless presenter formatting active file/tab metadata for the bottom StatusBar.
 */
export class StatusBarPresenter {
  /**
   * Builds the full path display label and copyable string for the currently active tab.
   */
  public resolveActivePath(
    activeFile: CloudFile | null,
    activeTab?: OpenTab
  ): StatusBarPathInfo {
    if (activeFile) {
      if (activeFile.isUntitled) {
        return {
          displayLabel: `${activeFile.name} (Unsaved)`,
          copyValue: activeFile.name,
          isCloudFile: false,
        };
      }

      const hasCloudProvider = Boolean(
        activeFile.cloudProvider &&
          activeFile.cloudProvider !== 'Standalone' &&
          activeFile.cloudProvider !== 'Local Scratchpad'
      );
      const fullPath = hasCloudProvider
        ? `${activeFile.cloudProvider}/${activeFile.path}`
        : activeFile.path;

      return {
        displayLabel: fullPath,
        copyValue: fullPath,
        isCloudFile: true,
      };
    }

    if (activeTab?.title) {
      return {
        displayLabel: activeTab.title,
        copyValue: null,
        isCloudFile: false,
      };
    }

    return {
      displayLabel: null,
      copyValue: null,
      isCloudFile: false,
    };
  }

  /**
   * Classifies the active file into its exact viewer or load state, staying aligned with `EditorArea`.
   */
  public resolveMetricsModel(activeFile: CloudFile | null): StatusBarMetricsModel {
    if (!activeFile) {
      return { kind: 'none' };
    }

    if (activeFile.isLoadingContent) {
      return { kind: 'loading', label: 'Loading...' };
    }

    if (activeFile.loadError) {
      return { kind: 'error', label: 'Load failed' };
    }

    const formattedSize = fileSystemService.formatFileSize(activeFile.size);

    if (activeFile.contentLoaded === false) {
      return { kind: 'unloaded', label: 'Metadata only', formattedSize };
    }

    const viewerLabel = this.classifyNonCodeViewer(activeFile);
    if (viewerLabel) {
      return {
        kind: 'media',
        viewerLabel,
        encodingLabel: activeFile.encoding === 'base64' ? 'Base64' : 'Binary',
        formattedSize,
      };
    }

    return {
      kind: 'code',
      language: fileSystemService.getMonacoLanguage(activeFile.name),
      encodingLabel: activeFile.encoding === 'base64' ? 'Base64' : 'UTF-8',
    };
  }

  /**
   * Returns a non-code viewer label when `EditorArea` routes the file to `MediaViewer`,
   * or `null` when it renders in Monaco / MarkdownViewer.
   */
  private classifyNonCodeViewer(file: CloudFile): string | null {
    if (fileSystemService.isPdfFile(file.name, file.mimeType)) return 'PDF Document';
    if (fileSystemService.isAudioFile(file.name, file.mimeType)) return 'Audio';
    if (fileSystemService.isVideoFile(file.name)) return 'Video';
    if (fileSystemService.isImageFile(file.name)) return 'Image';

    const isBinary =
      Boolean(file.isBinary) ||
      file.contentType === 'binary' ||
      file.encoding === 'base64' ||
      fileSystemService.isKnownBinaryExtension(file.name) ||
      fileSystemService.looksLikeBinaryContent(file.content);

    return isBinary ? 'Binary' : null;
  }
}

/** Shared singleton presenter instance */
export const statusBarPresenter = new StatusBarPresenter();
