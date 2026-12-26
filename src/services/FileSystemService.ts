/**
 * Encapsulated File System Service for Monarch IDE.
 * Provides path normalization, extension/MIME/language inference, media and binary
 * classification, resilient Base64/data-URL Blob decoding, human-readable size formatting,
 * and prototype-safe hierarchical file tree construction.
 *
 * Official Documentation:
 * - Monaco Editor Languages: https://microsoft.github.io/monaco-editor/
 * - MDN Common MIME Types: https://developer.mozilla.org/en-US/docs/Web/HTTP/MIME_types/Common_types
 * - MDN Blob API: https://developer.mozilla.org/en-US/docs/Web/API/Blob
 * - MDN Map: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map
 */

import { CloudFile, FileTreeNode } from '../types/ide';

interface MutableTreeNode {
  id: string;
  name: string;
  path: string;
  isDirectory: boolean;
  file?: CloudFile;
  childrenMap?: Map<string, MutableTreeNode>;
}

/**
 * Standalone service encapsulating all pure file-system, MIME, language, and tree logic.
 */
export class FileSystemService {
  private readonly imageExtensions: ReadonlySet<string> = new Set([
    'png',
    'jpg',
    'jpeg',
    'svg',
    'gif',
    'webp',
    'bmp',
    'ico',
    'avif',
  ]);

  private readonly videoExtensions: ReadonlySet<string> = new Set([
    'mp4',
    'm4v',
    'webm',
    'ogg',
    'mov',
  ]);

  private readonly audioExtensions: ReadonlySet<string> = new Set([
    'mp3',
    'wav',
    'flac',
    'aac',
    'm4a',
    'oga',
    'opus',
    'wma',
    'aiff',
  ]);

  private readonly markdownExtensions: ReadonlySet<string> = new Set(['md', 'markdown']);

  private readonly knownBinaryExtensions: ReadonlySet<string> = new Set([
    // Images (svg excluded because it is UTF-8 XML text)
    'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'tiff', 'tif', 'avif', 'heic',
    // Video & Audio
    'mp4', 'webm', 'ogg', 'mov', 'avi', 'mkv', 'm4v',
    'mp3', 'wav', 'flac', 'aac', 'm4a', 'oga', 'opus', 'wma', 'aiff',
    // Documents & Books
    'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'epub',
    // Archives & Packages
    'zip', 'tar', 'gz', 'tgz', 'bz2', '7z', 'rar', 'xz', 'jar', 'war',
    // Binaries, Fonts, Databases
    'exe', 'dll', 'so', 'dylib', 'bin', 'dmg', 'iso', 'img', 'msi', 'deb', 'rpm', 'apk', 'wasm',
    'class', 'pyc', 'o', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'db', 'sqlite', 'sqlite3',
  ]);

  private readonly knownTextExtensions: ReadonlySet<string> = new Set([
    'txt', 'text', 'log', 'csv', 'tsv', 'rst', 'adoc', 'tex', 'bib', 'cfg',
    'editorconfig', 'gitattributes', 'htaccess', 'npmrc', 'nvmrc', 'fish',
    'ksh', 'csh', 'awk', 'sed', 'pl', 'pm', 'scala', 'dart', 'ex', 'exs',
    'erl', 'hs', 'clj', 'zig', 'nim', 'astro', 'jsonl', 'ndjson', 'plist',
    'lock', 'diff', 'patch', 'env',
  ]);

  private readonly knownTextApplicationMimes: ReadonlySet<string> = new Set([
    'application/json',
    'application/ld+json',
    'application/x-ndjson',
    'application/javascript',
    'application/x-javascript',
    'application/ecmascript',
    'application/typescript',
    'application/x-typescript',
    'application/xml',
    'application/xhtml+xml',
    'application/sql',
    'application/x-sql',
    'application/x-sh',
    'application/x-shellscript',
    'application/x-bash',
    'application/x-zsh',
    'application/x-csh',
    'application/x-python',
    'application/x-python-code',
    'application/x-ruby',
    'application/x-perl',
    'application/x-php',
    'application/x-httpd-php',
    'application/x-yaml',
    'application/yaml',
    'application/toml',
    'application/graphql',
    'application/x-powershell',
    'application/x-bat',
    'application/x-ini',
    'application/x-wine-extension-ini',
    'application/csv',
  ]);

  /**
   * Normalizes a relative workspace/cloud path by converting backslashes to forward slashes,
   * collapsing repeated slashes, removing leading/trailing slashes, and discarding "." / ".." segments.
   */
  public normalizeRelativePath(rawPath: string): string {
    if (!rawPath) return '';
    const segments = rawPath
      .trim()
      .replace(/\\/g, '/')
      .split('/')
      .filter(seg => seg.length > 0 && seg !== '.' && seg !== '..');
    return segments.join('/');
  }

  /**
   * Returns the final filename segment from a bare filename or relative/nested path.
   */
  public getBaseName(pathOrName: string): string {
    if (!pathOrName) return '';
    const normalized = pathOrName.replace(/\\/g, '/').replace(/\/+$/, '');
    const lastSlash = normalized.lastIndexOf('/');
    return lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
  }

  /**
   * Returns the normalized parent directory path for a relative path, or "" if at the root.
   */
  public getParentPath(relativePath: string): string {
    const clean = this.normalizeRelativePath(relativePath);
    const lastSlash = clean.lastIndexOf('/');
    return lastSlash >= 0 ? clean.slice(0, lastSlash) : '';
  }

  /**
   * Extracts the lowercase extension from a filename or path.
   * Ignores dots in parent folder names and leading-only dotfiles (e.g. ".gitignore" -> "").
   */
  public getFileExtension(filename: string): string {
    const baseName = this.getBaseName(filename);
    const lastDot = baseName.lastIndexOf('.');
    if (lastDot <= 0 || lastDot === baseName.length - 1) {
      return '';
    }
    return baseName.slice(lastDot + 1).toLowerCase();
  }

  /**
   * Infers the MIME type for a filename or path.
   * Known binary extensions without a specific mapping fall back to "application/octet-stream"
   * rather than "text/plain".
   */
  public inferMimeType(filename: string): string {
    const ext = this.getFileExtension(filename);
    switch (ext) {
      case 'ts':
      case 'mts':
      case 'cts':
        return 'text/typescript';
      case 'tsx':
        return 'text/typescript-jsx';
      case 'js':
      case 'mjs':
      case 'cjs':
        return 'text/javascript';
      case 'jsx':
        return 'text/jsx';
      case 'json':
        return 'application/json';
      case 'html':
      case 'htm':
      case 'vue':
      case 'svelte':
        return 'text/html';
      case 'css':
        return 'text/css';
      case 'scss':
      case 'sass':
        return 'text/x-scss';
      case 'less':
        return 'text/x-less';
      case 'py':
      case 'python':
        return 'text/x-python';
      case 'md':
      case 'markdown':
      case 'mdx':
        return 'text/markdown';
      case 'sql':
        return 'application/sql';
      case 'yaml':
      case 'yml':
        return 'text/yaml';
      case 'sh':
      case 'bash':
      case 'zsh':
        return 'text/x-shellscript';
      case 'xml':
        return 'application/xml';
      case 'svg':
        return 'image/svg+xml';
      case 'png':
        return 'image/png';
      case 'jpg':
      case 'jpeg':
        return 'image/jpeg';
      case 'gif':
        return 'image/gif';
      case 'webp':
        return 'image/webp';
      case 'avif':
        return 'image/avif';
      case 'bmp':
        return 'image/bmp';
      case 'ico':
        return 'image/x-icon';
      case 'tif':
      case 'tiff':
        return 'image/tiff';
      case 'mp4':
      case 'm4v':
        return 'video/mp4';
      case 'webm':
        return 'video/webm';
      case 'mov':
        return 'video/quicktime';
      case 'ogg':
        return 'video/ogg';
      case 'mp3':
        return 'audio/mpeg';
      case 'wav':
        return 'audio/wav';
      case 'flac':
        return 'audio/flac';
      case 'aac':
        return 'audio/aac';
      case 'm4a':
        return 'audio/mp4';
      case 'oga':
      case 'opus':
        return 'audio/ogg';
      case 'aiff':
        return 'audio/aiff';
      case 'pdf':
        return 'application/pdf';
      case 'zip':
        return 'application/zip';
      case 'gz':
      case 'tgz':
        return 'application/gzip';
      case 'tar':
        return 'application/x-tar';
      case '7z':
        return 'application/x-7z-compressed';
      case 'rar':
        return 'application/vnd.rar';
      case 'doc':
        return 'application/msword';
      case 'docx':
        return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      case 'xls':
        return 'application/vnd.ms-excel';
      case 'xlsx':
        return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      case 'ppt':
        return 'application/vnd.ms-powerpoint';
      case 'pptx':
        return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
      case 'wasm':
        return 'application/wasm';
      case 'sqlite':
      case 'sqlite3':
      case 'db':
        return 'application/vnd.sqlite3';
      default:
        return this.knownBinaryExtensions.has(ext) ? 'application/octet-stream' : 'text/plain';
    }
  }

  /**
   * Resolves the Monaco Editor language ID for a filename or path, including dotfiles
   * (such as ".env", ".env.local", ".gitignore") and extensionless files ("Dockerfile", "Makefile").
   */
  public getMonacoLanguage(filename: string): string {
    const baseName = this.getBaseName(filename).toLowerCase();
    if (baseName === 'dockerfile' || baseName.startsWith('dockerfile.')) return 'dockerfile';
    if (baseName === 'makefile' || baseName === 'gnumakefile') return 'shell';
    if (baseName === '.env' || baseName.startsWith('.env.')) return 'ini';
    if (baseName === '.gitignore' || baseName === '.dockerignore' || baseName === '.npmrc') {
      return 'ini';
    }

    const ext = this.getFileExtension(baseName);
    switch (ext) {
      case 'ts':
      case 'tsx':
      case 'mts':
      case 'cts':
        return 'typescript';
      case 'js':
      case 'mjs':
      case 'cjs':
      case 'jsx':
        return 'javascript';
      case 'json':
        return 'json';
      case 'html':
      case 'htm':
      case 'vue':
      case 'svelte':
        return 'html';
      case 'css':
        return 'css';
      case 'scss':
      case 'sass':
        return 'scss';
      case 'less':
        return 'less';
      case 'py':
      case 'python':
        return 'python';
      case 'md':
      case 'markdown':
      case 'mdx':
        return 'markdown';
      case 'sql':
        return 'sql';
      case 'yaml':
      case 'yml':
        return 'yaml';
      case 'c':
      case 'h':
        return 'c';
      case 'cpp':
      case 'hpp':
      case 'cc':
        return 'cpp';
      case 'cs':
        return 'csharp';
      case 'java':
        return 'java';
      case 'kt':
      case 'kts':
        return 'kotlin';
      case 'swift':
        return 'swift';
      case 'go':
        return 'go';
      case 'rs':
        return 'rust';
      case 'sh':
      case 'bash':
      case 'zsh':
        return 'shell';
      case 'ps1':
        return 'powershell';
      case 'bat':
      case 'cmd':
        return 'bat';
      case 'xml':
      case 'svg':
        return 'xml';
      case 'dockerfile':
        return 'dockerfile';
      case 'graphql':
      case 'gql':
        return 'graphql';
      case 'php':
        return 'php';
      case 'rb':
        return 'ruby';
      case 'lua':
        return 'lua';
      case 'r':
        return 'r';
      case 'ini':
      case 'conf':
      case 'toml':
      case 'env':
      case 'properties':
        return 'ini';
      case 'ffd':
      case 'dsl':
        return 'freshfood-dsl';
      default:
        return 'plaintext';
    }
  }

  public isImageFile(filename: string): boolean {
    return this.imageExtensions.has(this.getFileExtension(filename));
  }

  public isVideoFile(filename: string): boolean {
    return this.videoExtensions.has(this.getFileExtension(filename));
  }

  public isAudioFile(filename: string, mimeType?: string): boolean {
    if (mimeType && mimeType.toLowerCase().startsWith('audio/')) {
      return true;
    }
    return this.audioExtensions.has(this.getFileExtension(filename));
  }

  public isPdfFile(filename: string, mimeType?: string): boolean {
    if (mimeType && mimeType.toLowerCase() === 'application/pdf') {
      return true;
    }
    return this.getFileExtension(filename) === 'pdf';
  }

  public isMarkdownFile(filename: string): boolean {
    return this.markdownExtensions.has(this.getFileExtension(filename));
  }

  public isKnownBinaryExtension(filename: string): boolean {
    return this.knownBinaryExtensions.has(this.getFileExtension(filename));
  }

  /**
   * Returns true for known text/source/script filenames or text-based MIME types
   * (including application/x-shellscript, application/json, application/xml, +json, +xml)
   * so directory-listing heuristics never misclassify code/scripts as binary/base64.
   */
  public isKnownTextFile(filename: string, mimeType?: string): boolean {
    if (this.isKnownBinaryExtension(filename)) {
      return false;
    }

    const cleanMime = (mimeType || '').split(';')[0].trim().toLowerCase();
    if (cleanMime) {
      if (
        cleanMime.startsWith('text/') ||
        cleanMime === 'image/svg+xml' ||
        cleanMime.endsWith('+json') ||
        cleanMime.endsWith('+xml') ||
        this.knownTextApplicationMimes.has(cleanMime)
      ) {
        return true;
      }
    }

    const ext = this.getFileExtension(filename);
    if (ext && this.knownTextExtensions.has(ext)) {
      return true;
    }

    return this.getMonacoLanguage(filename) !== 'plaintext';
  }

  /**
   * Determines whether a file should be requested from Clockie H2 using base64 encoding.
   * Explicitly returns true for PDFs, audio, video, raster images, and common binary formats
   * even if directory tree metadata did not flag encoding/contentType in advance.
   */
  public shouldRequestBase64(file: {
    name: string;
    isBinary?: boolean;
    encoding?: 'utf-8' | 'base64';
    mimeType?: string;
  }): boolean {
    if (file.encoding === 'base64' || file.isBinary) return true;
    if (this.isPdfFile(file.name, file.mimeType)) return true;
    if (this.isAudioFile(file.name, file.mimeType)) return true;
    if (this.isVideoFile(file.name)) return true;
    if (this.isImageFile(file.name) && this.getFileExtension(file.name) !== 'svg') return true;
    return this.isKnownBinaryExtension(file.name);
  }

  /**
   * Heuristic check to prevent accidental raw binary dumps in Monaco if a binary file lacks a known extension.
   */
  public looksLikeBinaryContent(content: string | undefined): boolean {
    if (!content) return false;
    const sample = content.slice(0, 4096);
    if (sample.includes('\u0000')) return true;
    let controlCount = 0;
    for (let i = 0; i < sample.length; i++) {
      const code = sample.charCodeAt(i);
      // Count non-printable control characters excluding tab (9), LF (10), CR (13)
      if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
        controlCount++;
      }
    }
    return sample.length > 0 && controlCount / sample.length > 0.05;
  }

  /**
   * Converts a Base64 string, URL-safe Base64 string, or data: URL (base64 or UTF-8 encoded)
   * into a typed Blob for safe object URL rendering and browser downloads.
   */
  public base64ToBlob(base64OrDataUrl: string, mimeType = 'application/octet-stream'): Blob | null {
    try {
      let payload = base64OrDataUrl.trim();
      let resolvedMime = mimeType;
      let isBase64DataUrl = true;

      if (payload.startsWith('data:')) {
        const commaIdx = payload.indexOf(',');
        if (commaIdx < 0) return null;
        const header = payload.slice(5, commaIdx);
        const mimeMatch = header.match(/^([^;]+)/);
        if (mimeMatch?.[1]) {
          resolvedMime = mimeMatch[1];
        }
        isBase64DataUrl = /;base64(?:;|$)/i.test(header);
        payload = payload.slice(commaIdx + 1);

        if (!isBase64DataUrl) {
          const decodedText = decodeURIComponent(payload);
          return new Blob([decodedText], { type: resolvedMime || 'application/octet-stream' });
        }
      }

      // Normalize whitespace, URL-safe Base64 characters (- and _), and missing '=' padding
      let cleanBase64 = payload.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
      if (!cleanBase64) return null;
      const remainder = cleanBase64.length % 4;
      if (remainder === 1) return null;
      if (remainder > 0) {
        cleanBase64 += '='.repeat(4 - remainder);
      }

      const binaryString = window.atob(cleanBase64);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      return new Blob([bytes], { type: resolvedMime || 'application/octet-stream' });
    } catch {
      return null;
    }
  }

  /**
   * Formats a byte count into a compact human-readable string (e.g. "1.42 MB").
   */
  public formatFileSize(bytes?: number): string {
    if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let value = bytes / 1024;
    let idx = 0;
    while (value >= 1024 && idx < units.length - 1) {
      value /= 1024;
      idx++;
    }
    return `${value.toFixed(value >= 10 ? 1 : 2)} ${units[idx]}`;
  }

  /**
   * Builds a deterministic, sorted hierarchical FileTreeNode array from a flat list of CloudFiles.
   * Uses ES6 Maps internally so folder/file names like "constructor" or "toString" never collide
   * with Object.prototype properties.
   */
  public buildFileTree(files: CloudFile[]): FileTreeNode[] {
    const rootMap = new Map<string, MutableTreeNode>();

    // Sort files by normalized path for deterministic tree assembly
    const sortedFiles = [...files].sort((a, b) =>
      this.normalizeRelativePath(a.path).localeCompare(this.normalizeRelativePath(b.path))
    );

    for (const file of sortedFiles) {
      const cleanPath = this.normalizeRelativePath(file.path);
      if (!cleanPath) continue;
      const parts = cleanPath.split('/');

      let currentMap = rootMap;
      let currentPath = '';

      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        currentPath = currentPath ? `${currentPath}/${part}` : part;
        const isLast = i === parts.length - 1;
        const isDirNode = !isLast || Boolean(file.isDirectory);

        let existing = currentMap.get(part);
        if (!existing) {
          existing = {
            id: isDirNode ? `dir-${currentPath}` : file.id,
            name: part,
            path: currentPath,
            isDirectory: isDirNode,
            file: isDirNode ? (isLast ? file : undefined) : file,
            childrenMap: isDirNode ? new Map<string, MutableTreeNode>() : undefined,
          };
          currentMap.set(part, existing);
        } else if (isLast && file.isDirectory && !existing.file) {
          existing.isDirectory = true;
          existing.file = file;
          if (!existing.childrenMap) {
            existing.childrenMap = new Map<string, MutableTreeNode>();
          }
        } else if (isDirNode && !existing.isDirectory) {
          existing.isDirectory = true;
          existing.id = `dir-${currentPath}`;
          if (!existing.childrenMap) {
            existing.childrenMap = new Map<string, MutableTreeNode>();
          }
        }

        if (isDirNode) {
          if (!existing.childrenMap) {
            existing.childrenMap = new Map<string, MutableTreeNode>();
          }
          currentMap = existing.childrenMap;
        }
      }
    }

    return this.finalizeTreeMap(rootMap);
  }

  private finalizeTreeMap(nodeMap: Map<string, MutableTreeNode>): FileTreeNode[] {
    const list = Array.from(nodeMap.values());
    list.sort((a, b) => {
      if (a.isDirectory && !b.isDirectory) return -1;
      if (!a.isDirectory && b.isDirectory) return 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
    });

    return list.map(node => {
      const result: FileTreeNode = {
        id: node.id,
        name: node.name,
        path: node.path,
        isDirectory: node.isDirectory,
        file: node.file,
      };
      if (node.isDirectory) {
        result.children = node.childrenMap ? this.finalizeTreeMap(node.childrenMap) : [];
      }
      return result;
    });
  }
}

/** Shared singleton instance used across Monarch IDE */
export const fileSystemService = new FileSystemService();
