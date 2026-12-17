/**
 * Encapsulated Media Blob, Object URL & Download Service for Monarch IDE.
 *
 * Centralizes:
 * - Converting CloudFile payloads (data: URLs, raw Base64, unencoded %PDF-, or UTF-8 text)
 *   into typed Blob objects for PDF, Audio, Video, and binary downloads
 * - Resolving isolated image `src` strings (keeping SVGs safely inside <img src="data:image/svg+xml;utf8,...">)
 * - Managing temporary download Object URLs with generous revocation timing (15s)
 * - Formatting playback timestamps (mm:ss / hh:mm:ss)
 *
 * Official Documentation:
 * - MDN Blob API: https://developer.mozilla.org/en-US/docs/Web/API/Blob
 * - MDN URL.createObjectURL: https://developer.mozilla.org/en-US/docs/Web/API/URL/createObjectURL_static
 */

import { CloudFile } from '../types/ide';
import { FileSystemService, fileSystemService } from './FileSystemService';

const DOWNLOAD_REVOKE_DELAY_MS = 15000;

/**
 * Standalone service encapsulating media Blob construction, image URL resolution,
 * browser file downloads, and playback time formatting.
 */
export class MediaBlobManager {
  private readonly fs: FileSystemService;

  constructor(fs: FileSystemService = fileSystemService) {
    this.fs = fs;
  }

  /**
   * Builds a typed Blob from a CloudFile's binaryUrl or content payload so Object URLs
   * stay valid for Chrome's PDF viewer, <audio>, <video>, and browser downloads.
   */
  public buildFileBlob(file: CloudFile, fallbackMime?: string): Blob | null {
    const mime =
      fallbackMime || file.mimeType || this.fs.inferMimeType(file.name) || 'application/octet-stream';

    if (file.binaryUrl && file.binaryUrl.startsWith('data:')) {
      const fromDataUrl = this.fs.base64ToBlob(file.binaryUrl, mime);
      if (fromDataUrl) return fromDataUrl;
    }

    if (file.content) {
      if (file.encoding === 'base64' || file.isBinary || file.content.startsWith('data:')) {
        const fromBase64 = this.fs.base64ToBlob(file.content, mime);
        if (fromBase64) return fromBase64;
      }

      // Fallback for raw %PDF- payloads if extension returned unencoded bytes as string
      if (this.fs.isPdfFile(file.name, mime) && file.content.startsWith('%PDF-')) {
        const bytes = new Uint8Array(file.content.length);
        for (let i = 0; i < file.content.length; i++) {
          bytes[i] = file.content.charCodeAt(i) & 0xff;
        }
        return new Blob([bytes], { type: 'application/pdf' });
      }

      return new Blob([file.content], { type: mime });
    }

    return null;
  }

  /**
   * Resolves a safe `<img src>` URL for raster and SVG image files.
   * SVGs are encoded into a data URL for `<img>` isolation so embedded scripts cannot execute.
   */
  public resolveImageSource(file: CloudFile, resolvedMime: string, isSvg: boolean): string {
    if (file.binaryUrl) return file.binaryUrl;
    if (isSvg) {
      return `data:image/svg+xml;utf8,${encodeURIComponent(file.content || '')}`;
    }
    if (file.content && (file.encoding === 'base64' || file.isBinary)) {
      return `data:${resolvedMime || 'image/png'};base64,${file.content}`;
    }
    return '';
  }

  /** Triggers a clean browser download for any media, SVG, or generic binary CloudFile */
  public triggerDownload(
    file: CloudFile,
    options: {
      isSvg: boolean;
      resolvedMime: string;
      existingBlob?: Blob | null;
    }
  ): void {
    const link = document.createElement('a');
    link.download = file.name;
    link.rel = 'noopener noreferrer';

    let blobToDownload: Blob | null = null;
    if (options.isSvg) {
      blobToDownload = new Blob([file.content || ''], {
        type: 'image/svg+xml;charset=utf-8',
      });
    } else {
      blobToDownload = options.existingBlob || this.buildFileBlob(file, options.resolvedMime);
    }

    if (blobToDownload) {
      const tempUrl = URL.createObjectURL(blobToDownload);
      link.href = tempUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(tempUrl), DOWNLOAD_REVOKE_DELAY_MS);
      return;
    }

    if (file.binaryUrl) {
      link.href = file.binaryUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  }

  /** Formats seconds into compact mm:ss or h:mm:ss playback timestamps */
  public formatMediaTime(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const total = Math.floor(seconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const paddedSecs = String(secs).padStart(2, '0');
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, '0')}:${paddedSecs}`;
    }
    return `${mins}:${paddedSecs}`;
  }
}

/** Shared singleton instance used across MediaViewer and ImageViewerPane */
export const mediaBlobManager = new MediaBlobManager();
