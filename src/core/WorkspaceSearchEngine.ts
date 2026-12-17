/**
 * Encapsulated Workspace Full-Text Search Engine for Monarch IDE.
 *
 * Handles:
 * - Accurate exclusion of binary, media, base64, and unloaded cloud files via `fileSystemService`
 * - CRLF-normalized line-by-line scanning supporting Case Sensitive and Whole Word options
 * - Safe React-friendly match snippet segmentation (no raw HTML or dangerouslySetInnerHTML)
 * - Deterministic result capping (default 500 matches) to keep large workspaces responsive
 *
 * Official Documentation:
 * - TypeScript Classes: https://www.typescriptlang.org/docs/handbook/2/classes.html
 * - String.prototype.indexOf (MDN): https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/indexOf
 */

import { CloudFile } from '../types/ide';
import { fileSystemService } from '../services/FileSystemService';

export interface SearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  maxResults?: number;
}

export interface SearchSnippetSegment {
  text: string;
  highlighted: boolean;
}

export interface WorkspaceSearchMatch {
  file: CloudFile;
  lineNumber: number;
  lineContent: string;
  segments: SearchSnippetSegment[];
}

export interface WorkspaceSearchReport {
  matches: WorkspaceSearchMatch[];
  truncated: boolean;
  unloadedCount: number;
  searchedFileCount: number;
}

const WORD_CHAR_RE = /[A-Za-z0-9_$]/;

/**
 * Encapsulated full-text search engine for loaded workspace files.
 */
export class WorkspaceSearchEngine {
  private readonly defaultMaxResults: number;

  constructor(defaultMaxResults = 500) {
    this.defaultMaxResults = defaultMaxResults;
  }

  /**
   * Returns true if a file is a loaded, searchable UTF-8 text file (excluding directories,
   * unloaded lazy entries, binary/base64 payloads, media files, and heuristic binary content).
   */
  public isSearchableFile(file: CloudFile): boolean {
    if (file.isDirectory || file.contentLoaded === false) return false;
    if (
      file.isBinary ||
      file.contentType === 'binary' ||
      file.encoding === 'base64' ||
      fileSystemService.isPdfFile(file.name, file.mimeType) ||
      fileSystemService.isAudioFile(file.name, file.mimeType) ||
      fileSystemService.isVideoFile(file.name) ||
      fileSystemService.isImageFile(file.name) ||
      fileSystemService.isKnownBinaryExtension(file.name)
    ) {
      return false;
    }
    if (fileSystemService.looksLikeBinaryContent(file.content)) {
      return false;
    }
    return true;
  }

  /**
   * Scans all loaded text files for `rawQuery` and returns capped match results with
   * pre-segmented highlight spans for safe React rendering.
   */
  public search(
    files: ReadonlyArray<CloudFile>,
    rawQuery: string,
    options: SearchOptions
  ): WorkspaceSearchReport {
    const unloadedCount = files.filter(f => !f.isDirectory && f.contentLoaded === false).length;
    const trimmedQuery = rawQuery.trim();
    if (trimmedQuery.length < 2) {
      return {
        matches: [],
        truncated: false,
        unloadedCount,
        searchedFileCount: 0,
      };
    }

    const maxResults = options.maxResults ?? this.defaultMaxResults;
    const needle = options.caseSensitive ? rawQuery : rawQuery.toLowerCase();
    const matches: WorkspaceSearchMatch[] = [];
    let truncated = false;
    let searchedFileCount = 0;

    for (const file of files) {
      if (!this.isSearchableFile(file)) continue;
      searchedFileCount++;

      const lines = (file.content || '').replace(/\r\n?/g, '\n').split('\n');
      for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
        const lineTrimmed = lines[lineIdx].trim();
        const spans = this.findMatchSpans(lineTrimmed, needle, options);
        if (spans.length === 0) continue;

        if (matches.length >= maxResults) {
          truncated = true;
          break;
        }

        matches.push({
          file,
          lineNumber: lineIdx + 1,
          lineContent: lineTrimmed,
          segments: this.buildHighlightSegments(lineTrimmed, spans),
        });
      }

      if (truncated) break;
    }

    return {
      matches,
      truncated,
      unloadedCount,
      searchedFileCount,
    };
  }

  /** Finds all non-overlapping `[start, end]` match spans within a single line */
  private findMatchSpans(
    line: string,
    needle: string,
    options: SearchOptions
  ): Array<[number, number]> {
    if (!needle) return [];
    const haystack = options.caseSensitive ? line : line.toLowerCase();
    const spans: Array<[number, number]> = [];
    let pos = 0;

    while (pos <= haystack.length - needle.length) {
      const found = haystack.indexOf(needle, pos);
      if (found === -1) break;

      const end = found + needle.length;
      if (!options.wholeWord || this.hasWordBoundaries(line, found, end)) {
        spans.push([found, end]);
        pos = end;
      } else {
        pos = found + 1;
      }
    }

    return spans;
  }

  /** Checks whether `[start, end)` sits on word boundaries */
  private hasWordBoundaries(line: string, start: number, end: number): boolean {
    const beforeChar = start > 0 ? line[start - 1] : '';
    const afterChar = end < line.length ? line[end] : '';
    const leftOk = !beforeChar || !WORD_CHAR_RE.test(beforeChar);
    const rightOk = !afterChar || !WORD_CHAR_RE.test(afterChar);
    return leftOk && rightOk;
  }

  /** Splits `line` into alternating plain and highlighted React-renderable segments */
  private buildHighlightSegments(
    line: string,
    spans: ReadonlyArray<[number, number]>
  ): SearchSnippetSegment[] {
    const segments: SearchSnippetSegment[] = [];
    let cursor = 0;
    for (const [start, end] of spans) {
      if (start > cursor) {
        segments.push({ text: line.slice(cursor, start), highlighted: false });
      }
      segments.push({ text: line.slice(start, end), highlighted: true });
      cursor = end;
    }
    if (cursor < line.length) {
      segments.push({ text: line.slice(cursor), highlighted: false });
    }
    return segments;
  }
}

/** Shared singleton Workspace Search engine */
export const workspaceSearchEngine = new WorkspaceSearchEngine();
