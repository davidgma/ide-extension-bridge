/**
 * Encapsulated Safe Markdown Block & Inline AST Parser for Monarch IDE.
 *
 * Parses Markdown into a structured AST (blocks + inline nodes) rendered purely as React
 * elements — eliminating raw HTML injection (no dangerouslySetInnerHTML) and validating all
 * link URLs against a strict safe-protocol allowlist (https:, http:, mailto:, #anchors, and
 * relative paths).
 *
 * Also handles:
 * - Windows CRLF (\r\n) and legacy CR (\r) line-ending normalization
 * - Graceful EOF flushing of unclosed fenced code blocks during live split-screen typing
 * - Proper grouping of consecutive unordered (<ul>), ordered (<ol>), task-list, and blockquote items
 * - Inline formatting (**bold**, *italic*, ~~strikethrough~~, `code`, [links](url)) across
 *   paragraphs, headings, lists, blockquotes, and table headers/cells
 *
 * Official Documentation:
 * - CommonMark Spec: https://spec.commonmark.org/
 * - GitHub Flavored Markdown Spec: https://github.github.com/gfm/
 * - TypeScript Discriminated Unions: https://www.typescriptlang.org/docs/handbook/2/narrowing.html
 */

export type MarkdownInlineNode =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: MarkdownInlineNode[] }
  | { type: 'em'; children: MarkdownInlineNode[] }
  | { type: 'strike'; children: MarkdownInlineNode[] }
  | { type: 'code'; text: string }
  | { type: 'link'; label: string; href: string };

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; inlines: MarkdownInlineNode[] }
  | { type: 'hr' }
  | { type: 'blockquote'; lines: MarkdownInlineNode[][] }
  | { type: 'code'; language: string; code: string; isClosed: boolean }
  | { type: 'table'; headers: MarkdownInlineNode[][]; rows: MarkdownInlineNode[][][] }
  | { type: 'task-list'; items: Array<{ checked: boolean; inlines: MarkdownInlineNode[] }> }
  | { type: 'ul'; items: MarkdownInlineNode[][] }
  | { type: 'ol'; items: MarkdownInlineNode[][] }
  | { type: 'paragraph'; inlines: MarkdownInlineNode[] }
  | { type: 'spacer' };

/**
 * Encapsulated parser turning Markdown source text into a safe, typed block/inline AST.
 */
export class MarkdownParser {
  /**
   * Validates a Markdown link URL so only safe destinations are emitted as clickable anchors.
   * Rejects dangerous schemes such as javascript:, vbscript:, data:, and control characters.
   */
  public sanitizeHref(rawUrl: string): string | null {
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;

    // Strip ASCII control characters and whitespace when checking the protocol scheme
    const compact = trimmed.replace(/[\u0000-\u0020\u007f]+/g, '');
    if (!compact) return null;

    const schemeMatch = compact.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
    if (schemeMatch) {
      const scheme = schemeMatch[1].toLowerCase();
      if (scheme === 'https' || scheme === 'http' || scheme === 'mailto') {
        return trimmed;
      }
      return null;
    }

    // Reject protocol-relative URLs (//evil.example) unless explicitly http(s)
    if (compact.startsWith('//')) {
      return null;
    }

    // Allow fragment anchors (#section) and relative workspace paths
    return trimmed;
  }

  /**
   * Parses a Markdown document into an ordered list of typed MarkdownBlock nodes.
   */
  public parse(rawText: string): MarkdownBlock[] {
    if (!rawText) return [];
    const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = normalized.split('\n');
    const blocks: MarkdownBlock[] = [];

    let inCodeBlock = false;
    let codeBlockLang = '';
    let codeBlockLines: string[] = [];

    let tableRows: string[][] = [];
    let ulItems: MarkdownInlineNode[][] = [];
    let olItems: MarkdownInlineNode[][] = [];
    let taskItems: Array<{ checked: boolean; inlines: MarkdownInlineNode[] }> = [];
    let quoteLines: MarkdownInlineNode[][] = [];

    const flushTable = () => {
      if (tableRows.length === 0) return;
      const headerRow = tableRows[0];
      const bodyRows = tableRows
        .slice(1)
        .filter(row => !row.every(cell => /^[-:| ]+$/.test(cell.trim())));

      blocks.push({
        type: 'table',
        headers: headerRow.map(cell => this.parseInline(cell.trim())),
        rows: bodyRows.map(row => row.map(cell => this.parseInline(cell.trim()))),
      });
      tableRows = [];
    };

    const flushUl = () => {
      if (ulItems.length === 0) return;
      blocks.push({ type: 'ul', items: ulItems });
      ulItems = [];
    };

    const flushOl = () => {
      if (olItems.length === 0) return;
      blocks.push({ type: 'ol', items: olItems });
      olItems = [];
    };

    const flushTasks = () => {
      if (taskItems.length === 0) return;
      blocks.push({ type: 'task-list', items: taskItems });
      taskItems = [];
    };

    const flushQuote = () => {
      if (quoteLines.length === 0) return;
      blocks.push({ type: 'blockquote', lines: quoteLines });
      quoteLines = [];
    };

    const flushAllOpenContainers = () => {
      flushTable();
      flushUl();
      flushOl();
      flushTasks();
      flushQuote();
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      // Fenced code blocks (``` or ~~~)
      if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
        if (!inCodeBlock) {
          flushAllOpenContainers();
          inCodeBlock = true;
          codeBlockLang = trimmed.slice(3).trim();
          codeBlockLines = [];
        } else {
          inCodeBlock = false;
          blocks.push({
            type: 'code',
            language: codeBlockLang,
            code: codeBlockLines.join('\n'),
            isClosed: true,
          });
          codeBlockLang = '';
          codeBlockLines = [];
        }
        continue;
      }

      if (inCodeBlock) {
        codeBlockLines.push(line);
        continue;
      }

      // Markdown pipe tables
      if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length >= 2) {
        flushUl();
        flushOl();
        flushTasks();
        flushQuote();
        const cols = trimmed.split('|').slice(1, -1);
        tableRows.push(cols);
        continue;
      }
      flushTable();

      // Task list items (- [ ] / - [x] / * [X])
      const taskMatch = line.match(/^\s*[-*]\s+\[([ xX])\]\s+(.*)$/);
      if (taskMatch) {
        flushUl();
        flushOl();
        flushQuote();
        taskItems.push({
          checked: taskMatch[1].toLowerCase() === 'x',
          inlines: this.parseInline(taskMatch[2]),
        });
        continue;
      }
      flushTasks();

      // Unordered list items
      const ulMatch = line.match(/^\s*[-*]\s+(.*)$/);
      if (ulMatch) {
        flushOl();
        flushQuote();
        ulItems.push(this.parseInline(ulMatch[1]));
        continue;
      }
      flushUl();

      // Ordered list items
      const olMatch = line.match(/^\s*\d+\.\s+(.*)$/);
      if (olMatch) {
        flushQuote();
        olItems.push(this.parseInline(olMatch[1]));
        continue;
      }
      flushOl();

      // Blockquotes
      if (line.startsWith('> ') || trimmed === '>') {
        quoteLines.push(this.parseInline(line.startsWith('> ') ? line.slice(2) : ''));
        continue;
      }
      flushQuote();

      // ATX Headings (# .. ######)
      const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
      if (headingMatch) {
        const level = Math.min(6, Math.max(1, headingMatch[1].length)) as 1 | 2 | 3 | 4 | 5 | 6;
        blocks.push({
          type: 'heading',
          level,
          inlines: this.parseInline(headingMatch[2]),
        });
        continue;
      }

      // Horizontal rules (---, ***, ___)
      if (/^([-*_])\1{2,}\s*$/.test(trimmed)) {
        blocks.push({ type: 'hr' });
        continue;
      }

      // Blank line spacer
      if (trimmed === '') {
        blocks.push({ type: 'spacer' });
        continue;
      }

      // Regular paragraph line
      blocks.push({
        type: 'paragraph',
        inlines: this.parseInline(line),
      });
    }

    // Gracefully flush any unclosed code block so live typing stays visible in preview
    if (inCodeBlock) {
      blocks.push({
        type: 'code',
        language: codeBlockLang,
        code: codeBlockLines.join('\n'),
        isClosed: false,
      });
    }

    flushAllOpenContainers();
    return blocks;
  }

  /**
   * Tokenizes inline Markdown syntax into safe AST nodes without emitting raw HTML.
   * Supports inline `code`, [links](url), **bold**, ~~strikethrough~~, and *italic*.
   */
  public parseInline(text: string): MarkdownInlineNode[] {
    if (!text) return [];
    const nodes: MarkdownInlineNode[] = [];
    let i = 0;

    const pushText = (chunk: string) => {
      if (!chunk) return;
      const last = nodes[nodes.length - 1];
      if (last && last.type === 'text') {
        last.text += chunk;
      } else {
        nodes.push({ type: 'text', text: chunk });
      }
    };

    while (i < text.length) {
      // 1. Inline code span (`...`)
      if (text[i] === '`') {
        const closeIdx = text.indexOf('`', i + 1);
        if (closeIdx > i + 1) {
          nodes.push({ type: 'code', text: text.slice(i + 1, closeIdx) });
          i = closeIdx + 1;
          continue;
        }
      }

      // 2. Link ([label](url))
      if (text[i] === '[') {
        const closeBracket = text.indexOf(']', i + 1);
        if (closeBracket > i + 1 && text[closeBracket + 1] === '(') {
          const closeParen = text.indexOf(')', closeBracket + 2);
          if (closeParen > closeBracket + 2) {
            const label = text.slice(i + 1, closeBracket);
            const rawUrl = text.slice(closeBracket + 2, closeParen);
            const safeHref = this.sanitizeHref(rawUrl);
            if (safeHref) {
              nodes.push({ type: 'link', label, href: safeHref });
            } else {
              // Unsafe URL scheme: render only the plain text label safely
              pushText(label);
            }
            i = closeParen + 1;
            continue;
          }
        }
      }

      // 3. Bold (**...**)
      if (text.startsWith('**', i)) {
        const closeIdx = text.indexOf('**', i + 2);
        if (closeIdx > i + 2) {
          nodes.push({
            type: 'strong',
            children: this.parseInline(text.slice(i + 2, closeIdx)),
          });
          i = closeIdx + 2;
          continue;
        }
      }

      // 4. Strikethrough (~~...~~)
      if (text.startsWith('~~', i)) {
        const closeIdx = text.indexOf('~~', i + 2);
        if (closeIdx > i + 2) {
          nodes.push({
            type: 'strike',
            children: this.parseInline(text.slice(i + 2, closeIdx)),
          });
          i = closeIdx + 2;
          continue;
        }
      }

      // 5. Italic (*...*)
      if (text[i] === '*' && text[i + 1] !== '*') {
        const closeIdx = text.indexOf('*', i + 1);
        if (closeIdx > i + 1) {
          nodes.push({
            type: 'em',
            children: this.parseInline(text.slice(i + 1, closeIdx)),
          });
          i = closeIdx + 1;
          continue;
        }
      }

      // Plain character fallback
      pushText(text[i]);
      i++;
    }

    return nodes;
  }
}

/** Shared singleton MarkdownParser instance used by MarkdownViewer */
export const markdownParser = new MarkdownParser();
