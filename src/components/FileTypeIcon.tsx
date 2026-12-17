/**
 * Shared File & Virtual Tab Icon Component for Monarch IDE.
 *
 * Renders the appropriate Lucide icon resolved by `fileIconService`, always applying
 * `shrink-0` so icons never compress inside narrow Explorer rows or crowded editor tabs.
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Lucide React Icons: https://lucide.dev/guide/packages/lucide-react
 */

import React from 'react';
import {
  File,
  FileCode,
  FileText,
  FileJson,
  Code2,
  Terminal,
  Database,
  Image as ImageIcon,
  Film,
  Music,
  FileArchive,
  Radio,
  Bug,
  SlidersHorizontal,
  Keyboard,
  Sliders,
} from 'lucide-react';
import { OpenTab } from '../types/ide';
import { fileIconService } from '../services/FileIconService';

interface FileTypeIconProps {
  filename: string;
  mimeType?: string;
  tabKind?: OpenTab['kind'];
  defaultKind?: 'file' | 'file-code';
  sizeClass?: string;
}

export const FileTypeIcon: React.FC<FileTypeIconProps> = ({
  filename,
  mimeType,
  tabKind,
  defaultKind = 'file',
  sizeClass = 'w-3.5 h-3.5',
}) => {
  const descriptor =
    (tabKind ? fileIconService.resolveVirtualTabIcon(tabKind) : null) ??
    fileIconService.resolveFileIcon(filename, mimeType, defaultKind);

  const className = `${sizeClass} ${descriptor.colorClass} shrink-0`;

  switch (descriptor.kind) {
    case 'radio':
      return <Radio className={className} aria-hidden="true" />;
    case 'bug':
      return <Bug className={className} aria-hidden="true" />;
    case 'sliders-horizontal':
      return <SlidersHorizontal className={className} aria-hidden="true" />;
    case 'keyboard':
      return <Keyboard className={className} aria-hidden="true" />;
    case 'sliders':
      return <Sliders className={className} aria-hidden="true" />;
    case 'pdf':
    case 'markdown':
      return <FileText className={className} aria-hidden="true" />;
    case 'audio':
      return <Music className={className} aria-hidden="true" />;
    case 'image':
      return <ImageIcon className={className} aria-hidden="true" />;
    case 'video':
      return <Film className={className} aria-hidden="true" />;
    case 'archive':
      return <FileArchive className={className} aria-hidden="true" />;
    case 'code2':
      return <Code2 className={className} aria-hidden="true" />;
    case 'file-code':
      return <FileCode className={className} aria-hidden="true" />;
    case 'json':
      return <FileJson className={className} aria-hidden="true" />;
    case 'database':
      return <Database className={className} aria-hidden="true" />;
    case 'terminal':
      return <Terminal className={className} aria-hidden="true" />;
    case 'file':
    default:
      return <File className={className} aria-hidden="true" />;
  }
};
