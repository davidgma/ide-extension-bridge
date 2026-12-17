/**
 * Encapsulated Command Palette & File Quick-Open Engine for Monarch IDE.
 *
 * Provides:
 * - `>` prefix mode detection and toggling between Command mode and File Quick-Open mode
 * - Multi-token ranked matching for both workspace files (exact/prefix filename matches ranked
 *   above deeper path matches) and IDE commands (matching across category, label, and shortcut)
 * - Disabled-skipping circular keyboard traversal so ArrowUp / ArrowDown never trap selection
 *   on unavailable commands
 *
 * Official Documentation:
 * - TypeScript Classes: https://www.typescriptlang.org/docs/handbook/2/classes.html
 */

import { CloudFile } from '../types/ide';

export interface IdeCommand {
  id: string;
  category: string;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  active?: boolean;
  action: () => void;
}

/**
 * Stateless domain engine driving Command Palette filtering, ranking, and navigation.
 */
export class CommandPaletteEngine {
  /** Returns true when the query targets Commands mode (`>` prefix) */
  public isCommandMode(query: string): boolean {
    return query.startsWith('>');
  }

  /** Extracts normalized lowercase whitespace-separated search tokens */
  public extractTokens(query: string): string[] {
    const raw = this.isCommandMode(query) ? query.slice(1) : query;
    return raw
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
  }

  /** Toggles between `>` Command mode and File Quick-Open mode while preserving typed text */
  public toggleModePrefix(query: string): string {
    if (query.startsWith('>')) {
      return query.slice(1).trimStart();
    }
    return `>${query}`;
  }

  /**
   * Filters and ranks workspace files matching all query tokens across name, path, and provider.
   * Exact/prefix filename matches are ranked above general path substring matches.
   */
  public filterAndRankFiles(files: ReadonlyArray<CloudFile>, query: string): CloudFile[] {
    const eligible = files.filter(f => !f.isDirectory && !f.isUntitled);
    const tokens = this.extractTokens(query);
    if (tokens.length === 0) {
      return eligible;
    }

    const fullQuery = tokens.join(' ');
    const scored: Array<{ file: CloudFile; score: number }> = [];

    for (const file of eligible) {
      const nameLower = file.name.toLowerCase();
      const pathLower = file.path.toLowerCase();
      const haystack = `${nameLower} ${pathLower} ${(file.cloudProvider || '').toLowerCase()}`;

      if (!tokens.every(token => haystack.includes(token))) {
        continue;
      }

      let score = 0;
      if (nameLower === fullQuery) score += 100;
      else if (nameLower.startsWith(fullQuery)) score += 70;
      else if (nameLower.includes(fullQuery)) score += 45;
      else if (pathLower.includes(fullQuery)) score += 25;

      for (const token of tokens) {
        if (nameLower.startsWith(token)) score += 15;
        else if (nameLower.includes(token)) score += 8;
      }

      scored.push({ file, score });
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.file.path.localeCompare(b.file.path, undefined, {
        sensitivity: 'base',
        numeric: true,
      });
    });

    return scored.map(entry => entry.file);
  }

  /**
   * Filters and ranks IDE commands matching all query tokens across category, label, and shortcut.
   * Enabled commands are prioritized ahead of disabled commands at equal relevance.
   */
  public filterAndRankCommands(
    commands: ReadonlyArray<IdeCommand>,
    query: string
  ): IdeCommand[] {
    const tokens = this.extractTokens(query);
    if (tokens.length === 0) {
      return [...commands];
    }

    const fullQuery = tokens.join(' ');
    const scored: Array<{ cmd: IdeCommand; score: number; originalIndex: number }> = [];

    commands.forEach((cmd, originalIndex) => {
      const labelLower = cmd.label.toLowerCase();
      const categoryLower = cmd.category.toLowerCase();
      const haystack = `${categoryLower}: ${labelLower} ${(cmd.shortcut || '').toLowerCase()}`;

      if (!tokens.every(token => haystack.includes(token))) {
        return;
      }

      let score = 0;
      if (labelLower === fullQuery) score += 100;
      else if (labelLower.startsWith(fullQuery)) score += 70;
      else if (labelLower.includes(fullQuery)) score += 45;
      else if (haystack.includes(fullQuery)) score += 25;

      if (!cmd.disabled) score += 10;

      scored.push({ cmd, score, originalIndex });
    });

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.originalIndex - b.originalIndex;
    });

    return scored.map(entry => entry.cmd);
  }

  /** Returns the first enabled item index, or -1 if none are selectable */
  public getFirstEnabledIndex(count: number, isDisabled: (idx: number) => boolean): number {
    for (let i = 0; i < count; i++) {
      if (!isDisabled(i)) return i;
    }
    return -1;
  }

  /**
   * Moves forward (+1) or backward (-1) across enabled items with wrap-around,
   * automatically skipping disabled commands.
   */
  public getStepEnabledIndex(
    count: number,
    currentIndex: number,
    direction: 1 | -1,
    isDisabled: (idx: number) => boolean
  ): number {
    const enabledIndices: number[] = [];
    for (let i = 0; i < count; i++) {
      if (!isDisabled(i)) {
        enabledIndices.push(i);
      }
    }
    if (enabledIndices.length === 0) return -1;

    const currentPos = enabledIndices.indexOf(currentIndex);
    if (currentPos === -1) {
      return direction === 1 ? enabledIndices[0] : enabledIndices[enabledIndices.length - 1];
    }
    const nextPos = (currentPos + direction + enabledIndices.length) % enabledIndices.length;
    return enabledIndices[nextPos];
  }
}

/** Shared singleton Command Palette engine */
export const commandPaletteEngine = new CommandPaletteEngine();
