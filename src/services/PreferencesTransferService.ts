/**
 * Encapsulated Preferences JSON Export & Import Transfer Service for Monarch IDE.
 *
 * Centralizes:
 * - Safe export filename & relative folder path validation (blocking `/` / `\` / `..` traversal)
 * - JSON serialization of merged IdeSettings snapshots
 * - UTF-8-safe Base64 cloud payload decoding via TextDecoder (preventing multi-byte corruption)
 * - Strict JSON object validation for imported preference backups
 * - Local `.json` Blob download with deferred Object URL cleanup for cross-browser reliability
 *
 * Official Documentation:
 * - TextDecoder API (MDN): https://developer.mozilla.org/en-US/docs/Web/API/TextDecoder
 * - Blob & Object URLs (MDN): https://developer.mozilla.org/en-US/docs/Web/API/URL/createObjectURL_static
 * - TypeScript Classes: https://www.typescriptlang.org/docs/handbook/2/classes.html
 */

import { IdeSettings } from '../types/ide';
import { fileSystemService } from './FileSystemService';

export interface FilenameValidationResult {
  valid: boolean;
  filename: string;
  error?: string;
}

/**
 * Standalone stateless service governing preferences JSON import/export transformations.
 */
export class PreferencesTransferService {
  private readonly illegalFilenameChars = /[/\\<>:"|?*\u0000-\u001F]/;

  /**
   * Normalizes and validates an export filename, enforcing a single filename (no directory
   * separators or `..` traversal segments) and guaranteeing a `.json` extension.
   */
  public validateExportFilename(raw: string): FilenameValidationResult {
    const trimmed = raw.trim();
    if (!trimmed) {
      return {
        valid: false,
        filename: '',
        error: 'Please enter a filename before exporting.',
      };
    }

    if (
      this.illegalFilenameChars.test(trimmed) ||
      trimmed === '.' ||
      trimmed === '..' ||
      trimmed.includes('..')
    ) {
      return {
        valid: false,
        filename: '',
        error:
          'Filename cannot contain folder separators (/ or \\), "..", or invalid filename characters.',
      };
    }

    const withExtension = trimmed.toLowerCase().endsWith('.json') ? trimmed : `${trimmed}.json`;
    return { valid: true, filename: withExtension };
  }

  /**
   * Sanitizes a relative cloud folder path (strips leading/trailing slashes and `..` segments).
   */
  public sanitizeFolderPath(rawFolder: string): string {
    return fileSystemService.normalizeRelativePath(rawFolder);
  }

  /**
   * Combines a sanitized folder path and filename into a clean drive-relative path.
   */
  public buildTargetRelativePath(folderPath: string, filename: string): string {
    const cleanFolder = this.sanitizeFolderPath(folderPath);
    return cleanFolder ? `${cleanFolder}/${filename}` : filename;
  }

  /**
   * Produces a formatted JSON string for the full IdeSettings snapshot including any pending patch.
   */
  public serializeSettings(settings: IdeSettings, patch?: Partial<IdeSettings>): string {
    const merged: IdeSettings = patch ? { ...settings, ...patch } : { ...settings };
    return JSON.stringify(merged, null, 2);
  }

  /**
   * Decodes text content returned by `H2_READ_FILE_RES`, decoding Base64 payloads as true UTF-8
   * via TextDecoder so non-ASCII characters (symbols, international folder names) stay intact.
   */
  public decodeCloudJsonPayload(content: string | undefined, encoding?: string): string {
    const raw = content ?? '';
    if (!raw || encoding !== 'base64') {
      return raw;
    }

    const cleanB64 = raw.includes(',') ? raw.split(',')[1] : raw;
    const binaryStr = window.atob(cleanB64);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }

  /**
   * Parses raw JSON text and validates that the root value is a plain JSON object.
   */
  public parseAndValidatePreferencesJson(
    rawText: string,
    sourceLabel: string
  ): Record<string, unknown> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error(`"${sourceLabel}" is not valid JSON.`);
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`"${sourceLabel}" does not contain a valid preferences JSON object.`);
    }

    return parsed as Record<string, unknown>;
  }

  /**
   * Triggers a local browser `.json` download and defers revoking the Object URL so Safari/Firefox
   * finish reading the Blob before cleanup.
   */
  public triggerLocalJsonDownload(jsonText: string, filename: string): void {
    const blob = new Blob([jsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }
}

/** Shared singleton preferences transfer service */
export const preferencesTransferService = new PreferencesTransferService();
