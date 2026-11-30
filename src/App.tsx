/**
 * Main Application Entry & Workspace Orchestrator for FreshFood Rocks - Monarch IDE.
 * Coordinates file state, open editor tabs, Monaco editor preferences, and
 * Clockie H2 Bridge Protocol v1.6 (H2_CLOUD_BRIDGE) communication:
 * - Zero-URL session binding via per-tab window.sessionStorage
 * - Strict v1.6 H2_CONNECT_REQ/RES startup (prerender-safe, MV3 session persistence, SESSION_EXPIRED recovery)
 * - Depth-limited multi-drive & driveRoot switching + lazy folder expansion
 * - Lightweight stat, lazy/concurrent text & binary Base64 reads (32 MB guard)
 * - Optimistic concurrency via normalized revision / expectedRevision with inline conflict resolution
 * - Real-time file & folder observation (H2_OBSERVE_FILE/FOLDER, H2_FILE_CHANGED_EVENT/H2_FOLDER_CHANGED_EVENT)
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Window.postMessage: https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage
 * - Window.sessionStorage: https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  CloudFile,
  CloudProvider,
  OpenTab,
  OpenTabKind,
  SelectedExplorerFolder,
  BRIDGE_STATUS_TAB_ID,
  BRIDGE_DEBUGGER_TAB_ID,
  PREFERENCES_TAB_ID,
  SYSTEM_SHORTCUTS_TAB_ID,
  CUSTOM_SHORTCUTS_TAB_ID,
} from './types/ide';
import {
  INITIAL_CLOUD_FILES,
  inferMimeType,
  isImageFile,
  isVideoFile,
  isPdfFile,
  isAudioFile,
  isMarkdownFile,
  isKnownBinaryExtension,
  base64ToBlob,
} from './utils/fileSystem';
import {
  H2SaveFileRes,
  H2DeleteFileRes,
  H2CreateFolderRes,
  H2DeleteFolderRes,
  H2MoveFileRes,
  H2MoveFolderRes,
  H2FileChangedEvent,
  H2FolderChangedEvent,
} from './utils/h2BridgeClient';
import {
  buildActiveDispatchTable,
  formatKeyEventStep,
  getEffectivePrimaryShortcut,
  matchesChordSecondStep,
  ShortcutCommandId,
} from './utils/shortcuts';
import {
  useExtensionBridge,
  H2MoveErrorInfo,
  H2SaveConflictInfo,
} from './hooks/useExtensionBridge';
import { useDynamicFavicon } from './hooks/useDynamicFavicon';
import { useIdeSettings } from './hooks/useIdeSettings';
import { MenuBar, EditorMenuAction, TopMenuKey } from './components/MenuBar';
import {
  Sidebar,
  SidebarFolderActionSignal,
  SidebarNavigateFolderSignal,
  SidebarMoveConflict,
} from './components/Sidebar';
import { TabsBar } from './components/TabsBar';
import { EditorArea, EditorActionHandle } from './components/EditorArea';
import { ExtensionBridgeStatusPage } from './components/ExtensionBridgeStatusPage';
import { ExtensionDebuggerPage } from './components/ExtensionDebuggerPage';
import { PreferencesPage } from './components/PreferencesPage';
import { ShortcutsPage } from './components/ShortcutsPage';
import { StatusBar } from './components/StatusBar';
import { CommandPaletteModal, IdeCommand } from './components/CommandPaletteModal';
import { SearchWorkspaceModal } from './components/SearchWorkspaceModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { AboutModal } from './components/AboutModal';
import { PreferencesExportModal } from './components/PreferencesExportModal';
import { PreferencesImportModal } from './components/PreferencesImportModal';
import { SaveAsModal, SaveAsConfirmParams } from './components/SaveAsModal';
import { OpenCloudFileModal, OpenCloudFileSelection } from './components/OpenCloudFileModal';
import { UnsavedChangesModal, PendingTabCloseRequest } from './components/UnsavedChangesModal';
import { AlertTriangle, X } from 'lucide-react';

interface ClosedTabSnapshot {
  tab: OpenTab;
  fileSnapshot?: CloudFile;
  originalIndex: number;
}

export default function App() {
  // State: Workspace files & cloud provider metadata (start empty to avoid flashing demo tabs before Clockie H2 responds)
  const [files, setFiles] = useState<CloudFile[]>([]);
  const [cloudProvider, setCloudProvider] = useState<CloudProvider>('Standalone');
  const [selectedDrive, setSelectedDrive] = useState<CloudProvider | undefined>(undefined);
  const [workspaceName, setWorkspaceName] = useState('Cloud Workspace');

  // State: Open tabs
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);

  // State: Persisted IDE preferences & Light/Dark theme (stored in localStorage)
  const {
    settings,
    setColorMode,
    setEditorTheme,
    updateSettings,
    resetSettings,
    importSettingsFromJson,
  } = useIdeSettings();
  const activeTheme = settings.editorTheme;
  const wordWrap = settings.wordWrap;
  const minimap = settings.minimap;
  const isSidebarOpen = settings.sidebarOpen;

  // State: Resizable sidebar drag status, folder expand/collapse trigger & active Explorer folder
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [folderActionSignal, setFolderActionSignal] = useState<SidebarFolderActionSignal | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<SelectedExplorerFolder | null>(null);
  const [navigateToFolderSignal, setNavigateToFolderSignal] =
    useState<SidebarNavigateFolderSignal | null>(null);

  // State: Cursor telemetry
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const [selectionLength, setSelectionLength] = useState(0);

  // State: Modals & Unified Command Palette / Quick Open
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [paletteInitialMode, setPaletteInitialMode] = useState<'files' | 'commands'>('files');
  const [isOpenFileModalOpen, setIsOpenFileModalOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isExportPrefsOpen, setIsExportPrefsOpen] = useState(false);
  const [isImportPrefsOpen, setIsImportPrefsOpen] = useState(false);
  const [saveAsTargetFileId, setSaveAsTargetFileId] = useState<string | null>(null);
  const [pendingCloseRequest, setPendingCloseRequest] = useState<PendingTabCloseRequest | null>(null);
  const [editorFocusSignal, setEditorFocusSignal] = useState<{ fileId: string; nonce: number } | null>(null);
  const [statusNotification, setStatusNotification] = useState<string | null>(null);
  const [moveConflict, setMoveConflict] = useState<SidebarMoveConflict | null>(null);
  const [closedTabsCount, setClosedTabsCount] = useState(0);
  const [isRecordingShortcut, setIsRecordingShortcut] = useState(false);
  const [openTopMenu, setOpenTopMenu] = useState<TopMenuKey | null>(null);
  const [pendingChord, setPendingChord] = useState<{ prefix: string; nextKeys: string[] } | null>(
    null
  );

  const readCloudFileRef = useRef<((file: CloudFile) => Promise<void>) | null>(null);
  const statCloudFileRef = useRef<
    ((params: {
      provider?: CloudProvider;
      driveRoot?: boolean;
      relativePath: string;
      fileId?: string;
    }) => Promise<any>) | null
  >(null);
  const filesRef = useRef<CloudFile[]>(files);
  const openTabsRef = useRef<OpenTab[]>(openTabs);
  const knownBridgeDrivesRef = useRef<string[]>(settings.knownBridgeDrives);
  const settingsRef = useRef(settings);
  const handleNewFileRef = useRef<(kind?: 'txt' | 'md') => void>(() => {});
  const pendingShortcutTargetRef = useRef<{ provider: CloudProvider; folderPath: string } | null>(null);
  const untitledCounterRef = useRef<number>(1);
  const latestContentByIdRef = useRef<Record<string, string>>({});
  const pendingSaveThenCloseIdsRef = useRef<Set<string>>(new Set());
  const closedTabsStackRef = useRef<ClosedTabSnapshot[][]>([]);
  const editorActionsRef = useRef<EditorActionHandle | null>(null);
  const openTopMenuRef = useRef<TopMenuKey | null>(null);
  const pendingChordRef = useRef<{ prefix: string; nextKeys: string[] } | null>(null);
  const chordTimerRef = useRef<number | null>(null);

  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  useEffect(() => {
    openTabsRef.current = openTabs;
  }, [openTabs]);

  useEffect(() => {
    openTopMenuRef.current = openTopMenu;
  }, [openTopMenu]);

  useEffect(() => {
    knownBridgeDrivesRef.current = settings.knownBridgeDrives;
    settingsRef.current = settings;
  }, [settings]);

  // Status toast helper
  const notify = useCallback((msg: string) => {
    setStatusNotification(msg);
    setTimeout(() => {
      setStatusNotification(current => (current === msg ? null : current));
    }, 3500);
  }, []);

  // Generate a non-colliding rename suggestion when a move/rename target already exists
  const buildUniqueSuggestion = useCallback(
    (targetPath: string, itemType: 'file' | 'folder', provider: CloudProvider) => {
      const cleanTarget = targetPath.replace(/^\/+|\/+$/g, '');
      const lastSlash = cleanTarget.lastIndexOf('/');
      const parentDir = lastSlash >= 0 ? cleanTarget.slice(0, lastSlash) : '';
      const baseName = lastSlash >= 0 ? cleanTarget.slice(lastSlash + 1) : cleanTarget;

      let stem = baseName;
      let ext = '';
      if (itemType === 'file') {
        const dotIdx = baseName.lastIndexOf('.');
        if (dotIdx > 0) {
          stem = baseName.slice(0, dotIdx);
          ext = baseName.slice(dotIdx);
        }
      }

      const existingPaths = new Set(
        filesRef.current
          .filter(f => !provider || f.cloudProvider === provider)
          .map(f => f.path)
      );

      let suffix = '-copy';
      let attempt = 1;
      while (attempt < 50) {
        const candidateName = `${stem}${suffix}${ext}`;
        const candidatePath = parentDir ? `${parentDir}/${candidateName}` : candidateName;
        if (!existingPaths.has(candidatePath)) {
          return candidatePath;
        }
        attempt += 1;
        suffix = `-copy-${attempt}`;
      }
      return parentDir ? `${parentDir}/${stem}-${Date.now()}${ext}` : `${stem}-${Date.now()}${ext}`;
    },
    []
  );

  // Synchronize local workspace tree & open tabs after a move/rename (including folder subtrees).
  // Never silently closes open tabs if a move overwrites an open target file or folder.
  const applyLocalMove = useCallback(
    ({
      itemType,
      provider,
      oldPath,
      newPath,
      updatedId,
      updatedParentId,
      updatedRevision,
    }: {
      itemType: 'file' | 'folder';
      provider: CloudProvider;
      oldPath: string;
      newPath: string;
      updatedId?: string;
      updatedParentId?: string;
      updatedRevision?: string;
    }) => {
      const cleanOld = oldPath.replace(/^\/+|\/+$/g, '');
      const cleanNew = newPath.replace(/^\/+|\/+$/g, '');
      if (!cleanOld || !cleanNew) return;

      const newLastSlash = cleanNew.lastIndexOf('/');
      const newName = newLastSlash >= 0 ? cleanNew.slice(newLastSlash + 1) : cleanNew;
      const newParentPath = newLastSlash >= 0 ? cleanNew.slice(0, newLastSlash) : '';

      const openFileIds = new Set(
        openTabsRef.current
          .filter(t => !t.kind || t.kind === 'file')
          .map(t => t.fileId)
      );

      const prevFiles = filesRef.current;
      const matchesProvider = (item: CloudFile) =>
        !provider || !item.cloudProvider || item.cloudProvider === provider;

      const sourceFile =
        itemType === 'file'
          ? prevFiles.find(
              item =>
                !item.isDirectory &&
                !item.hiddenFromExplorer &&
                matchesProvider(item) &&
                item.path === cleanOld
            )
          : undefined;
      const displacedFile =
        itemType === 'file'
          ? prevFiles.find(
              item =>
                !item.isDirectory &&
                !item.hiddenFromExplorer &&
                matchesProvider(item) &&
                item.path === cleanNew
            )
          : undefined;

      // If an un-open source file overwrites an open target tab, re-point the open tab in place
      // to the moved file and reload its content rather than closing the user's tab.
      const shouldRepointDisplacedTab = Boolean(
        itemType === 'file' &&
          displacedFile &&
          openFileIds.has(displacedFile.id) &&
          (!sourceFile || !openFileIds.has(sourceFile.id))
      );

      let fileToReloadAfterRepoint: CloudFile | null = null;
      const updatedTabPathsById = new Map<string, { path: string; title?: string; isDirty?: boolean }>();

      const nextFiles: CloudFile[] = [];
      for (const item of prevFiles) {
        if (!matchesProvider(item) || item.hiddenFromExplorer) {
          nextFiles.push(item);
          continue;
        }

        if (itemType === 'file') {
          if (shouldRepointDisplacedTab && displacedFile) {
            if (sourceFile && item.id === sourceFile.id) {
              // Absorbed into the displaced tab's file entry below
              continue;
            }
            if (item.id === displacedFile.id) {
              const adoptedContent = sourceFile?.contentLoaded ? sourceFile.content : item.content;
              const needsRemoteReload = !sourceFile?.contentLoaded;
              const repointed: CloudFile = {
                ...item,
                path: cleanNew,
                name: newName,
                parentRelativePath: newParentPath,
                cloudFileId: updatedId ?? sourceFile?.cloudFileId ?? item.cloudFileId,
                parentId: updatedParentId ?? sourceFile?.parentId ?? item.parentId,
                revision: updatedRevision ?? sourceFile?.revision,
                content: needsRemoteReload ? '' : adoptedContent,
                contentLoaded: !needsRemoteReload,
                isLoadingContent: needsRemoteReload,
                loadError: undefined,
                externalChange: null,
                externalVersion: (item.externalVersion ?? 0) + 1,
                hiddenFromExplorer: false,
                isDirty: false,
                lastModified: new Date().toLocaleTimeString(),
              };
              if (!needsRemoteReload) {
                latestContentByIdRef.current[repointed.id] = adoptedContent;
              } else {
                fileToReloadAfterRepoint = repointed;
              }
              updatedTabPathsById.set(repointed.id, { path: cleanNew, title: newName, isDirty: false });
              nextFiles.push(repointed);
              continue;
            }
          }

          if (!item.isDirectory && item.path === cleanOld) {
            updatedTabPathsById.set(item.id, { path: cleanNew, title: newName });
            nextFiles.push({
              ...item,
              path: cleanNew,
              name: newName,
              parentRelativePath: newParentPath,
              cloudFileId: updatedId ?? item.cloudFileId,
              parentId: updatedParentId ?? item.parentId,
              revision: updatedRevision ?? item.revision,
              lastModified: new Date().toLocaleTimeString(),
            });
          } else if (!item.isDirectory && item.path === cleanNew) {
            // Source file is also open in another tab: keep displaced open tab with inline notice
            if (openFileIds.has(item.id)) {
              nextFiles.push({
                ...item,
                hiddenFromExplorer: true,
                externalChange: {
                  eventType: 'deleted',
                  message:
                    'This file was overwritten by a moved file. You can Save As a copy or close this tab.',
                },
              });
            }
          } else {
            nextFiles.push(item);
          }
        } else {
          if (item.isDirectory && item.path === cleanOld) {
            nextFiles.push({
              ...item,
              id: `dir-${item.cloudProvider}-${cleanNew}`,
              path: cleanNew,
              name: newName,
              parentRelativePath: newParentPath,
              folderId: updatedId ?? item.folderId,
              parentId: updatedParentId ?? item.parentId,
              lastModified: new Date().toLocaleTimeString(),
            });
          } else if (item.path.startsWith(`${cleanOld}/`)) {
            const suffix = item.path.slice(cleanOld.length + 1);
            const updatedPath = `${cleanNew}/${suffix}`;
            const updatedParent = updatedPath.includes('/')
              ? updatedPath.slice(0, updatedPath.lastIndexOf('/'))
              : '';
            if (!item.isDirectory) {
              updatedTabPathsById.set(item.id, { path: updatedPath });
            }
            nextFiles.push({
              ...item,
              path: updatedPath,
              parentRelativePath: updatedParent,
            });
          } else if (item.path === cleanNew || item.path.startsWith(`${cleanNew}/`)) {
            // Keep any open file tabs inside an overwritten folder open with a clear banner
            if (!item.isDirectory && openFileIds.has(item.id)) {
              nextFiles.push({
                ...item,
                hiddenFromExplorer: true,
                externalChange: {
                  eventType: 'deleted',
                  message:
                    'This file was overwritten by a moved folder. You can Save As a copy or close this tab.',
                },
              });
            }
          } else {
            nextFiles.push(item);
          }
        }
      }

      filesRef.current = nextFiles;
      setFiles(nextFiles);

      // Update paths/titles on moved tabs without closing any open tabs
      if (updatedTabPathsById.size > 0) {
        setOpenTabs(prevTabs =>
          prevTabs.map(t => {
            const patch = updatedTabPathsById.get(t.fileId);
            if (!patch) return t;
            return {
              ...t,
              path: patch.path,
              title: patch.title ?? t.title,
              isDirty: patch.isDirty ?? t.isDirty,
            };
          })
        );
      }

      if (fileToReloadAfterRepoint) {
        readCloudFileRef.current?.(fileToReloadAfterRepoint);
      }
    },
    []
  );

  // Merge newly discovered drive keys from Clockie H2 into localStorage cache without redundant writes
  const handleDrivesDiscovered = useCallback(
    (driveKeys: string[]) => {
      const cleaned = driveKeys.map(k => k.trim()).filter(k => Boolean(k) && k !== 'all');
      if (cleaned.length === 0) return;
      const existing = knownBridgeDrivesRef.current;
      const merged = Array.from(new Set([...existing, ...cleaned]));
      if (merged.length !== existing.length) {
        knownBridgeDrivesRef.current = merged;
        updateSettings({ knownBridgeDrives: merged });
      }
    },
    [updateSettings]
  );

  // Clockie H2 Bridge Protocol v1.6 (H2_CLOUD_BRIDGE) hook
  const {
    sessionId,
    extensionStatus,
    handshakeInfo,
    connectionError,
    connectionReasonCode,
    messagesLog,
    activeObservations,
    isSaving,
    startBridge,
    stopBridge,
    requestWorkspaceTree,
    switchDriveRoot,
    expandFolder,
    statCloudFile,
    readCloudFile,
    saveCloudFile,
    saveAllCloudFiles,
    deleteCloudItem,
    createCloudFolder,
    moveCloudItem,
    observeCloudFile,
    unobserveCloud,
    listDriveEntries,
    readRawCloudFile,
    saveRawCloudFile,
    saveAsCloudFile,
    createRawCloudFolder,
    dismissConnectionError,
    clearLogs,
  } = useExtensionBridge({
    directStartupDriveMode: settings.directStartupDriveMode,
    directStartupDrive: settings.directStartupDrive,
    onDrivesDiscovered: handleDrivesDiscovered,
    onStartupSkippedNotice: notify,
    onMonarchShortcutLaunched: ({ provider }) => {
      handleNewFileRef.current();
      setSelectedDrive(provider);
      const rawTarget = settingsRef.current.monarchShortcutFolder || '';
      const cleanTarget = rawTarget.trim().replace(/^\/+|\/+$/g, '');
      setSelectedFolder({ provider, path: cleanTarget, folderId: undefined });
      pendingShortcutTargetRef.current = { provider, folderPath: cleanTarget };
    },
    onWorkspaceTreeLoaded: (incomingItems, provider, rootName, primaryRelativePath) => {
      setMoveConflict(null);
      const primaryFile = primaryRelativePath
        ? incomingItems.find(item => !item.isDirectory && item.path === primaryRelativePath)
        : undefined;

      const hydratedList = primaryFile
        ? incomingItems.map(item =>
            item.id === primaryFile.id
              ? { ...item, isLoadingContent: true, loadError: undefined }
              : item
          )
        : incomingItems;

      // Preserve ALL currently open tabs (clean, dirty, and untitled) across drive switches,
      // tree refreshes, and Return to Launched Scope so switching Explorer drives never closes tabs.
      const prevFiles = filesRef.current;
      const openFileIds = new Set(
        openTabsRef.current
          .filter(t => !t.kind || t.kind === 'file')
          .map(t => t.fileId)
      );
      const preservedCandidates = prevFiles.filter(
        f => !f.isDirectory && (openFileIds.has(f.id) || f.isUntitled || f.isDirty)
      );

      const matchedPrevIds = new Set<string>();
      const relinkedTabMeta = new Map<string, { path: string; title: string }>();
      let resolvedPrimaryFile: CloudFile | undefined = primaryFile;

      const matchesIncomingFile = (prevFile: CloudFile, incoming: CloudFile): boolean => {
        if (prevFile.isUntitled) return false;
        const sameProvider =
          !prevFile.cloudProvider ||
          !incoming.cloudProvider ||
          prevFile.cloudProvider === incoming.cloudProvider;
        if (!sameProvider) return false;
        // Prefer stable cloudFileId match across driveRoot <-> launchedScope switches
        if (prevFile.cloudFileId && incoming.cloudFileId) {
          return prevFile.cloudFileId === incoming.cloudFileId;
        }
        // Fallback to path + driveRoot match when cloudFileId is unavailable
        return (
          prevFile.path === incoming.path &&
          Boolean(prevFile.driveRoot) === Boolean(incoming.driveRoot)
        );
      };

      const mergedIncoming = hydratedList.map(item => {
        if (item.isDirectory) return item;
        const prevMatch = preservedCandidates.find(
          prevFile => !matchedPrevIds.has(prevFile.id) && matchesIncomingFile(prevFile, item)
        );
        if (!prevMatch) return item;

        matchedPrevIds.add(prevMatch.id);
        relinkedTabMeta.set(prevMatch.id, { path: item.path, title: item.name });

        const keepExistingContent = Boolean(prevMatch.contentLoaded || prevMatch.isDirty);
        const mergedRecord: CloudFile = {
          ...item,
          // Keep the existing client-side id so open tabs and Monaco editor models never remount
          id: prevMatch.id,
          hiddenFromExplorer: false,
          content: keepExistingContent ? prevMatch.content : item.content,
          contentLoaded: keepExistingContent ? true : item.contentLoaded,
          isLoadingContent: keepExistingContent ? false : item.isLoadingContent,
          isDirty: Boolean(prevMatch.isDirty),
          externalVersion: prevMatch.externalVersion,
          externalChange: prevMatch.externalChange,
          binaryUrl: keepExistingContent ? prevMatch.binaryUrl : item.binaryUrl,
          isBinary: prevMatch.isBinary ?? item.isBinary,
        };

        if (primaryFile && item.id === primaryFile.id) {
          resolvedPrimaryFile = mergedRecord;
        }
        return mergedRecord;
      });

      // Keep any open, dirty, or untitled files not in this Explorer tree detached (hiddenFromExplorer)
      // so their tabs stay fully functional without appearing in another drive's tree.
      const detachedPreserved = preservedCandidates
        .filter(prevFile => !matchedPrevIds.has(prevFile.id))
        .map(prevFile =>
          prevFile.isUntitled ? prevFile : { ...prevFile, hiddenFromExplorer: true }
        );

      const nextFiles = [...mergedIncoming, ...detachedPreserved];
      filesRef.current = nextFiles;
      setFiles(nextFiles);
      setCloudProvider(provider);
      setSelectedDrive(provider);
      setWorkspaceName(rootName || 'Cloud Workspace');

      setOpenTabs(prevTabs => {
        // Keep EVERY existing tab open; only refresh path/title for re-linked files
        const updatedTabs = prevTabs.map(t => {
          const meta = relinkedTabMeta.get(t.fileId);
          return meta ? { ...t, path: meta.path, title: meta.title } : t;
        });

        if (resolvedPrimaryFile) {
          const alreadyOpen = updatedTabs.some(t => t.fileId === resolvedPrimaryFile!.id);
          return alreadyOpen
            ? updatedTabs
            : [
                ...updatedTabs,
                {
                  fileId: resolvedPrimaryFile.id,
                  path: resolvedPrimaryFile.path,
                  title: resolvedPrimaryFile.name,
                  previewMode: 'split',
                },
              ];
        }
        return updatedTabs;
      });

      if (resolvedPrimaryFile) {
        setActiveTabId(resolvedPrimaryFile.id);
        if (!resolvedPrimaryFile.contentLoaded && !resolvedPrimaryFile.isDirty) {
          readCloudFileRef.current?.(resolvedPrimaryFile);
        }
      }

      // If triggered by the custom "Monarch IDE" pcloud shortcut, highlight & expand the configured folder
      const shortcutTarget = pendingShortcutTargetRef.current;
      if (shortcutTarget && (!provider || provider === shortcutTarget.provider)) {
        pendingShortcutTargetRef.current = null;
        const desiredPath = shortcutTarget.folderPath.trim().replace(/^\/+|\/+$/g, '');
        if (desiredPath) {
          const matchedDir =
            incomingItems.find(
              item =>
                item.isDirectory &&
                item.path === desiredPath &&
                (!item.cloudProvider || item.cloudProvider === provider)
            ) ||
            incomingItems.find(
              item =>
                item.isDirectory &&
                item.path.toLowerCase() === desiredPath.toLowerCase() &&
                (!item.cloudProvider || item.cloudProvider === provider)
            );

          if (matchedDir) {
            const targetProv = matchedDir.cloudProvider || provider;
            setSelectedFolder({
              provider: targetProv,
              path: matchedDir.path,
              folderId: matchedDir.folderId,
            });
            setNavigateToFolderSignal({
              provider: targetProv,
              path: matchedDir.path,
              expand: true,
              nonce: Date.now() + Math.random(),
            });
          } else {
            setSelectedFolder({ provider, path: '', folderId: undefined });
            notify(`Shortcut folder "${desiredPath}" was not found on ${provider}; using root.`);
          }
        } else {
          setSelectedFolder({ provider, path: '', folderId: undefined });
        }
      } else if (primaryFile) {
        const parentPath = (primaryFile.parentRelativePath || '').replace(/^\/+|\/+$/g, '');
        const parentDir = parentPath
          ? incomingItems.find(
              d =>
                d.isDirectory &&
                d.path === parentPath &&
                (!primaryFile.cloudProvider || d.cloudProvider === primaryFile.cloudProvider)
            )
          : undefined;
        setSelectedFolder({
          provider: primaryFile.cloudProvider || provider,
          path: parentPath,
          folderId: parentDir?.folderId ?? primaryFile.parentId,
        });
      } else if (primaryRelativePath) {
        const cleanPrimary = primaryRelativePath.replace(/^\/+|\/+$/g, '');
        const launchedDir = incomingItems.find(d => d.isDirectory && d.path === cleanPrimary);
        setSelectedFolder({
          provider: launchedDir?.cloudProvider || provider,
          path: launchedDir ? launchedDir.path : '',
          folderId: launchedDir?.folderId,
        });
      } else {
        setSelectedFolder(prev => {
          if (prev && (provider === 'all' || !prev.provider || prev.provider === provider)) {
            return prev;
          }
          return { provider: provider === 'all' ? '' : provider, path: '', folderId: undefined };
        });
      }

      const fileCount = incomingItems.filter(i => !i.isDirectory).length;
      const folderCount = incomingItems.filter(i => i.isDirectory).length;
      notify(`Loaded ${fileCount} files, ${folderCount} folders from ${provider}`);
    },

    onFolderChildrenLoaded: (basePath, provider, childrenItems) => {
      setFiles(prev => {
        const cleanBase = basePath.replace(/^\/+|\/+$/g, '');
        const existingMap = new Map<string, CloudFile>();
        for (const item of prev) {
          const key = `${item.isDirectory ? 'dir' : 'file'}:${item.cloudProvider}:${item.path}`;
          if (item.isDirectory && item.path === cleanBase && (!provider || item.cloudProvider === provider)) {
            existingMap.set(key, {
              ...item,
              childrenLoaded: true,
              isLoadingChildren: false,
            });
          } else {
            existingMap.set(key, item);
          }
        }

        for (const child of childrenItems) {
          const key = `${child.isDirectory ? 'dir' : 'file'}:${child.cloudProvider}:${child.path}`;
          const prevItem = existingMap.get(key);
          if (prevItem && !child.isDirectory && prevItem.contentLoaded) {
            existingMap.set(key, {
              ...prevItem,
              size: child.size ?? prevItem.size,
              modifiedMs: child.modifiedMs ?? prevItem.modifiedMs,
            });
          } else {
            existingMap.set(key, child);
          }
        }

        return Array.from(existingMap.values());
      });
    },

    onFolderChildrenLoadError: (basePath, error) => {
      const cleanBase = basePath.replace(/^\/+|\/+$/g, '');
      setFiles(prev =>
        prev.map(item =>
          item.isDirectory && item.path === cleanBase
            ? { ...item, isLoadingChildren: false }
            : item
        )
      );
      notify(`Failed to list ${cleanBase}: ${error}`);
    },

    onFileContentLoaded: (relativePath, updatedFields) => {
      setFiles(prev =>
        prev.map(f => {
          if (!f.isDirectory && f.path === relativePath) {
            if (typeof updatedFields.content === 'string') {
              latestContentByIdRef.current[f.id] = updatedFields.content;
            }
            return {
              ...f,
              ...updatedFields,
              externalVersion: (f.externalVersion ?? 0) + 1,
            };
          }
          return f;
        })
      );
    },

    onFileContentLoadError: (relativePath, error) => {
      setFiles(prev =>
        prev.map(f =>
          !f.isDirectory && f.path === relativePath
            ? { ...f, isLoadingContent: false, loadError: error }
            : f
        )
      );
      notify(`Failed to load ${relativePath}: ${error}`);
    },

    onFileSaveConfirmed: (localId, res: H2SaveFileRes, savedContent: string) => {
      let hasNewerLocalEdits = false;
      setFiles(prev =>
        prev.map(f => {
          if (f.id === localId) {
            const latestContent = latestContentByIdRef.current[f.id] ?? f.content;
            const stillModified = latestContent !== savedContent;
            hasNewerLocalEdits = stillModified;
            const resolvedProvider = res.provider || f.cloudProvider;
            const belongsToActiveExplorer =
              !selectedDrive || selectedDrive === 'all' || resolvedProvider === selectedDrive;
            return {
              ...f,
              isUntitled: false,
              hiddenFromExplorer: belongsToActiveExplorer ? false : f.hiddenFromExplorer,
              cloudProvider: resolvedProvider,
              cloudFileId: res.fileId ?? f.cloudFileId,
              parentId: res.parentFolderId ?? f.parentId,
              path: res.relativePath || f.path,
              name: res.filename || f.name,
              mimeType: res.filename ? inferMimeType(res.filename) : f.mimeType,
              revision: res.revision ?? f.revision,
              externalChange: null,
              size: res.sizeBytes ?? f.size,
              modifiedMs: res.modifiedMs ?? f.modifiedMs,
              lastModified: res.modifiedMs
                ? new Date(res.modifiedMs).toLocaleTimeString()
                : new Date().toLocaleTimeString(),
              isDirty: stillModified,
            };
          }
          return f;
        })
      );

      const shouldAutoClose =
        pendingSaveThenCloseIdsRef.current.has(localId) && !hasNewerLocalEdits;

      if (shouldAutoClose) {
        pendingSaveThenCloseIdsRef.current.delete(localId);
        setOpenTabs(prev => {
          const nextTabs = prev.filter(t => t.fileId !== localId);
          setActiveTabId(curr =>
            curr === localId ? nextTabs[nextTabs.length - 1]?.fileId ?? null : curr
          );
          return nextTabs;
        });
      } else {
        setOpenTabs(prev =>
          prev.map(t =>
            t.fileId === localId
              ? {
                  ...t,
                  path: res.relativePath || t.path,
                  title: res.filename || t.title,
                  isDirty: hasNewerLocalEdits,
                }
              : t
          )
        );
      }

      notify(`Saved ${res.filename || res.relativePath} to ${res.provider || cloudProvider}`);
    },

    onFileSaveError: (localId, error) => {
      pendingSaveThenCloseIdsRef.current.delete(localId);
      notify(`Save error: ${error}`);
    },

    onFileSaveConflict: (info: H2SaveConflictInfo) => {
      pendingSaveThenCloseIdsRef.current.delete(info.localId);
      setFiles(prev =>
        prev.map(f =>
          f.id === info.localId
            ? {
                ...f,
                externalChange: {
                  eventType: 'conflict',
                  currentRevision: info.currentRevision,
                  modifiedMs: info.modifiedMs,
                  sizeBytes: info.sizeBytes,
                  message:
                    'Another session or device modified this file since you opened it. Reload the cloud version, overwrite it, or Save As a copy.',
                },
              }
            : f
        )
      );
      notify(`Save conflict on ${info.relativePath} — choose Reload, Overwrite, or Save As Copy.`);
    },

    onFileChangedEvent: (event: H2FileChangedEvent, { isSelfOrigin }) => {
      // Echo suppression: skip our own session's edits unless resync_required is emitted
      if (isSelfOrigin && event.eventType !== 'resync_required') {
        return;
      }

      const cleanEventPath = (event.relativePath || '').replace(/^\/+|\/+$/g, '');
      const matchedFile = filesRef.current.find(
        f =>
          !f.isDirectory &&
          !f.isUntitled &&
          (!event.provider || !f.cloudProvider || f.cloudProvider === event.provider) &&
          (f.path === cleanEventPath || (Boolean(event.fileId) && f.cloudFileId === event.fileId))
      );

      if (event.eventType === 'watch_error') {
        notify(`Live watch warning (${cleanEventPath}): ${event.error || 'Watcher interrupted'}`);
        return;
      }

      if (!matchedFile) return;

      if (event.eventType === 'resync_required') {
        // Re-stat lightweight metadata to determine whether the file actually changed or vanished
        void statCloudFileRef.current?.({
          provider: matchedFile.cloudProvider,
          driveRoot: matchedFile.driveRoot,
          relativePath: matchedFile.path,
          fileId: matchedFile.cloudFileId,
        })
          .then(stat => {
            if (!stat) return;
            if (!stat.exists) {
              setFiles(prev =>
                prev.map(f =>
                  f.id === matchedFile.id
                    ? {
                        ...f,
                        externalChange: {
                          eventType: 'deleted',
                          message:
                            'This file no longer exists on the cloud drive. Re-save it to recreate it or Save As elsewhere.',
                        },
                      }
                    : f
                )
              );
              notify(`File "${matchedFile.name}" was deleted externally.`);
            } else if (stat.revision && stat.revision !== matchedFile.revision) {
              const latestRecord = filesRef.current.find(f => f.id === matchedFile.id);
              if (latestRecord && !latestRecord.isDirty) {
                readCloudFileRef.current?.(latestRecord);
                notify(`Resynced "${latestRecord.name}" from ${latestRecord.cloudProvider}`);
              } else if (latestRecord) {
                setFiles(prev =>
                  prev.map(f =>
                    f.id === latestRecord.id
                      ? {
                          ...f,
                          externalChange: {
                            eventType: 'modified',
                            currentRevision: stat.revision,
                            modifiedMs: stat.modifiedMs,
                            sizeBytes: stat.sizeBytes,
                            message:
                              'File changed on cloud while you have unsaved edits. Reload from Cloud or Overwrite Cloud.',
                          },
                        }
                      : f
                  )
                );
              }
            }
          })
          .catch(() => {
            // Best-effort resync stat
          });
        return;
      }

      if (event.eventType === 'modified' || event.eventType === 'created') {
        if (event.revision && matchedFile.revision && event.revision === matchedFile.revision) {
          return;
        }
        if (!matchedFile.isDirty) {
          // Clean local buffer: silently reload fresh cloud content
          setFiles(prev =>
            prev.map(f =>
              f.id === matchedFile.id
                ? { ...f, isLoadingContent: true, loadError: undefined, externalChange: null }
                : f
            )
          );
          readCloudFileRef.current?.(matchedFile);
          notify(`Reloaded "${matchedFile.name}" after external cloud update`);
        } else {
          // Dirty local buffer: never discard user edits — display inline banner
          setFiles(prev =>
            prev.map(f =>
              f.id === matchedFile.id
                ? {
                    ...f,
                    externalChange: {
                      eventType: 'modified',
                      currentRevision: event.revision,
                      modifiedMs: event.modifiedMs,
                      sizeBytes: event.sizeBytes,
                      originClientName: event.originClientName,
                      message:
                        'This file was updated on the cloud while you have unsaved local edits.',
                    },
                  }
                : f
            )
          );
          notify(`External update detected for "${matchedFile.name}" (unsaved edits preserved)`);
        }
        return;
      }

      if (event.eventType === 'deleted') {
        const isOpen = openTabsRef.current.some(t => t.fileId === matchedFile.id);
        if (isOpen || matchedFile.isDirty) {
          setFiles(prev =>
            prev.map(f =>
              f.id === matchedFile.id
                ? {
                    ...f,
                    hiddenFromExplorer: true,
                    externalChange: {
                      eventType: 'deleted',
                      originClientName: event.originClientName,
                      message:
                        'This file was deleted or moved to trash externally. You can re-save it to cloud or Save As a copy.',
                    },
                  }
                : f
            )
          );
          notify(`"${matchedFile.name}" was deleted externally`);
        } else {
          setFiles(prev => prev.filter(f => f.id !== matchedFile.id));
        }
        return;
      }

      if ((event.eventType === 'moved' || event.eventType === 'renamed') && event.newRelativePath) {
        applyLocalMove({
          itemType: 'file',
          provider: event.provider || matchedFile.cloudProvider,
          oldPath: matchedFile.path,
          newPath: event.newRelativePath,
          updatedId: event.fileId,
          updatedRevision: event.revision,
        });
        notify(`"${matchedFile.name}" moved externally -> ${event.newRelativePath}`);
      }
    },

    onFolderChangedEvent: (event: H2FolderChangedEvent, { isSelfOrigin }) => {
      if (isSelfOrigin && event.eventType !== 'resync_required') {
        return;
      }
      if (event.eventType === 'watch_error') {
        notify(`Folder watch warning (${event.watchedRelativePath || '/'}): ${event.error || 'Interrupted'}`);
        return;
      }
      if (
        event.eventType === 'created' ||
        event.eventType === 'deleted' ||
        event.eventType === 'moved' ||
        event.eventType === 'renamed'
      ) {
        notify(
          `Cloud folder update (${event.provider}): ${event.eventType} ${event.relativePath || event.watchedRelativePath}`
        );
      }
    },

    onItemDeleted: (itemType, relativePath, res: H2DeleteFileRes | H2DeleteFolderRes) => {
      // Never auto-close open tabs when deleting from the Explorer: keep open file tabs intact
      // with hiddenFromExplorer: true and an inline recovery banner (Re-save / Save As Copy).
      const openFileIds = new Set(
        openTabsRef.current
          .filter(t => !t.kind || t.kind === 'file')
          .map(t => t.fileId)
      );
      const fileId = 'fileId' in res ? res.fileId : undefined;
      const deleteActionLabel = res.trashed ? 'moved to trash' : 'deleted';

      setFiles(prev => {
        const next: CloudFile[] = [];
        for (const item of prev) {
          const isMatch =
            itemType === 'folder'
              ? item.path === relativePath ||
                item.path.startsWith(`${relativePath}/`) ||
                (Boolean(res.folderId) && item.folderId === res.folderId)
              : item.path === relativePath || (Boolean(fileId) && item.cloudFileId === fileId);

          if (isMatch) {
            if (!item.isDirectory && openFileIds.has(item.id)) {
              next.push({
                ...item,
                hiddenFromExplorer: true,
                externalChange: {
                  eventType: 'deleted',
                  message: `This file was ${deleteActionLabel} from the Explorer. You can re-save it to cloud or Save As a copy.`,
                },
              });
            }
          } else {
            next.push(item);
          }
        }
        return next;
      });

      notify(`${res.trashed ? 'Trashed' : 'Deleted'} ${relativePath}`);
    },

    onItemDeleteError: (relativePath, error) => {
      notify(`Delete failed (${relativePath}): ${error}`);
    },

    onFolderCreated: (res: H2CreateFolderRes, fallback) => {
      const resolvedPath = (res.relativePath || fallback.relativePath).replace(/^\/+|\/+$/g, '');
      const resolvedProvider = res.provider || fallback.provider;
      const parts = resolvedPath.split('/').filter(Boolean);
      const leafName = res.folderName || parts[parts.length - 1] || resolvedPath;

      setFiles(prev => {
        const next = [...prev];
        let accum = '';
        for (let i = 0; i < parts.length; i++) {
          const part = parts[i];
          accum = accum ? `${accum}/${part}` : part;
          const isLeaf = i === parts.length - 1;
          const parentPath = accum.includes('/') ? accum.slice(0, accum.lastIndexOf('/')) : '';
          const existingIdx = next.findIndex(
            item => item.isDirectory && item.path === accum && item.cloudProvider === resolvedProvider
          );

          if (existingIdx >= 0) {
            if (isLeaf) {
              next[existingIdx] = {
                ...next[existingIdx],
                folderId: res.folderId ?? next[existingIdx].folderId,
                name: leafName,
                parentRelativePath: res.parentRelativePath ?? parentPath,
                childrenLoaded: true,
                driveRoot: fallback.driveRoot,
                lastModified: new Date().toLocaleTimeString(),
              };
            }
          } else {
            next.push({
              id: `dir-${resolvedProvider}-${accum}`,
              folderId: isLeaf ? res.folderId : undefined,
              name: isLeaf ? leafName : part,
              path: accum,
              parentRelativePath: isLeaf ? (res.parentRelativePath ?? parentPath) : parentPath,
              content: '',
              contentLoaded: true,
              childrenLoaded: true,
              driveRoot: fallback.driveRoot,
              isDirectory: true,
              cloudProvider: resolvedProvider,
              lastModified: new Date().toLocaleTimeString(),
            });
          }
        }
        return next;
      });

      notify(`Created folder ${resolvedPath}`);
    },

    onFolderCreateError: (relativePath, error) => {
      notify(`Create folder failed (${relativePath}): ${error}`);
    },

    onItemMoved: (itemType, provider, oldRelativePath, newRelativePath, res) => {
      const updatedId =
        itemType === 'folder'
          ? (res as H2MoveFolderRes).folderId
          : (res as H2MoveFileRes).fileId;
      const updatedParentId = res.parentFolderId;
      const updatedRevision =
        itemType === 'file' ? (res as H2MoveFileRes).revision : undefined;
      applyLocalMove({
        itemType,
        provider,
        oldPath: oldRelativePath,
        newPath: newRelativePath,
        updatedId,
        updatedParentId,
        updatedRevision,
      });
      setMoveConflict(null);
      notify(`Moved ${oldRelativePath} -> ${newRelativePath}`);
    },

    onItemMoveError: (info: H2MoveErrorInfo) => {
      const looksLikeCollision =
        !info.overwrite &&
        (info.reasonCode === 'ALREADY_EXISTS' ||
          info.reasonCode === 'CONFLICT' ||
          /exist|already|conflict|overwrite|duplicate|eexist/i.test(info.error));

      if (looksLikeCollision) {
        setMoveConflict({
          itemType: info.itemType,
          provider: info.provider,
          driveRoot: info.driveRoot,
          itemId: info.itemId,
          oldRelativePath: info.oldRelativePath,
          targetRelativePath: info.targetRelativePath,
          suggestedRelativePath: buildUniqueSuggestion(
            info.targetRelativePath,
            info.itemType,
            info.provider
          ),
          errorMessage: info.error,
        });
      }
      notify(`Move failed (${info.oldRelativePath}): ${info.error}`);
    },
  });

  useEffect(() => {
    readCloudFileRef.current = readCloudFile;
  }, [readCloudFile]);

  useEffect(() => {
    statCloudFileRef.current = statCloudFile;
  }, [statCloudFile]);

  // Keep the browser tab favicon black when disconnected/connecting and deep red when connected
  useDynamicFavicon(extensionStatus === 'connected');

  // Derived v1.6 permission / capability flags
  const isReadOnly = extensionStatus === 'connected' && handshakeInfo?.accessMode === 'readonly';
  const canSave = !isReadOnly && (extensionStatus !== 'connected' || handshakeInfo?.capabilities?.save !== false);
  const canCreateFiles = !isReadOnly && (extensionStatus !== 'connected' || handshakeInfo?.capabilities?.createFiles !== false);
  const canCreateFolders = !isReadOnly && (extensionStatus !== 'connected' || handshakeInfo?.capabilities?.createFolders !== false);
  const canDeleteFiles = !isReadOnly && (extensionStatus !== 'connected' || handshakeInfo?.capabilities?.deleteFiles !== false);
  const canDeleteFolders = !isReadOnly && (extensionStatus !== 'connected' || handshakeInfo?.capabilities?.deleteFolders !== false);
  const canMoveFiles = !isReadOnly && (extensionStatus !== 'connected' || handshakeInfo?.capabilities?.moveFiles !== false);
  const canMoveFolders = !isReadOnly && (extensionStatus !== 'connected' || handshakeInfo?.capabilities?.moveFolders !== false);

  const connectedDrives = useMemo<CloudProvider[]>(() => {
    const driveMap = handshakeInfo?.drives;
    if (driveMap && typeof driveMap === 'object') {
      const list = Object.entries(driveMap)
        .filter(([, st]) => st?.connected)
        .map(([drive]) => drive);
      if (list.length > 0) return list;
    }
    if (handshakeInfo?.provider && handshakeInfo.provider !== 'all') {
      return [handshakeInfo.provider];
    }
    return ['pcloud'];
  }, [handshakeInfo?.drives, handshakeInfo?.provider]);

  const activeFile = useMemo(
    () => files.find(f => f.id === activeTabId && !f.isDirectory) || null,
    [files, activeTabId]
  );
  const activeTab = useMemo(
    () => openTabs.find(t => t.fileId === activeTabId),
    [openTabs, activeTabId]
  );

  const saveAsTargetFile = useMemo(
    () => files.find(f => f.id === saveAsTargetFileId && !f.isDirectory) || null,
    [files, saveAsTargetFileId]
  );

  const dirtyFilesCount = useMemo(
    () => files.filter(f => !f.isDirectory && f.isDirty).length,
    [files]
  );

  // True when the active tab is a loaded text/code document mounted in Monaco
  const hasActiveTextEditor = useMemo(() => {
    if (!activeFile) return false;
    if (activeTab?.kind && activeTab.kind !== 'file') return false;
    if (activeFile.isLoadingContent || activeFile.contentLoaded === false) return false;
    if (isMarkdownFile(activeFile.name) && activeTab?.previewMode === 'preview') return false;
    if (
      activeFile.isBinary ||
      activeFile.contentType === 'binary' ||
      activeFile.encoding === 'base64' ||
      isImageFile(activeFile.name) ||
      isVideoFile(activeFile.name) ||
      isAudioFile(activeFile.name, activeFile.mimeType) ||
      isPdfFile(activeFile.name, activeFile.mimeType) ||
      isKnownBinaryExtension(activeFile.name)
    ) {
      return false;
    }
    return true;
  }, [activeFile, activeTab?.kind, activeTab?.previewMode]);

  // v1.6 Real-Time Observation: automatically observe the currently active cloud file
  // and cleanly unobserve when switching tabs, closing files, or disconnecting.
  const activeObserveTarget = useMemo(() => {
    if (
      extensionStatus !== 'connected' ||
      handshakeInfo?.capabilities?.observeFiles === false ||
      !activeFile ||
      activeFile.isDirectory ||
      activeFile.isUntitled ||
      !activeFile.path ||
      !activeFile.cloudProvider ||
      activeFile.cloudProvider === 'Standalone' ||
      activeFile.cloudProvider === 'Local Scratchpad'
    ) {
      return null;
    }
    return {
      provider: activeFile.cloudProvider,
      driveRoot: Boolean(activeFile.driveRoot ?? handshakeInfo?.driveRootActive),
      relativePath: activeFile.path,
      fileId: activeFile.cloudFileId,
    };
  }, [
    extensionStatus,
    handshakeInfo?.capabilities?.observeFiles,
    handshakeInfo?.driveRootActive,
    activeFile?.id,
    activeFile?.isDirectory,
    activeFile?.isUntitled,
    activeFile?.path,
    activeFile?.cloudProvider,
    activeFile?.driveRoot,
    activeFile?.cloudFileId,
  ]);

  useEffect(() => {
    if (!activeObserveTarget) return;
    let cancelled = false;
    let currentObsId: string | null = null;

    void observeCloudFile({
      provider: activeObserveTarget.provider,
      driveRoot: activeObserveTarget.driveRoot,
      relativePath: activeObserveTarget.relativePath,
      fileId: activeObserveTarget.fileId,
    }).then(res => {
      if (!res?.observationId) return;
      if (cancelled) {
        void unobserveCloud(res.observationId);
      } else {
        currentObsId = res.observationId;
      }
    });

    return () => {
      cancelled = true;
      if (currentObsId) {
        void unobserveCloud(currentObsId);
      }
    };
  }, [
    activeObserveTarget?.provider,
    activeObserveTarget?.driveRoot,
    activeObserveTarget?.relativePath,
    activeObserveTarget?.fileId,
    observeCloudFile,
    unobserveCloud,
  ]);

  // Sync persisted sidebar width into CSS custom property without inline JSX styles
  useEffect(() => {
    document.documentElement.style.setProperty('--monarch-sidebar-width', `${settings.sidebarWidth}px`);
  }, [settings.sidebarWidth]);

  const handleSidebarResizeMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = settings.sidebarWidth;
      let latestWidth = startWidth;
      setIsResizingSidebar(true);

      const handleMouseMove = (moveEvent: MouseEvent) => {
        const delta = moveEvent.clientX - startX;
        const clamped = Math.min(560, Math.max(180, Math.round(startWidth + delta)));
        latestWidth = clamped;
        document.documentElement.style.setProperty('--monarch-sidebar-width', `${clamped}px`);
      };

      const handleMouseUp = () => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
        setIsResizingSidebar(false);
        updateSettings({ sidebarWidth: latestWidth });
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [settings.sidebarWidth, updateSettings]
  );

  const handleCursorChange = useCallback((pos: { line: number; col: number }, selLen: number) => {
    setCursorPos(prev => (prev.line === pos.line && prev.col === pos.col ? prev : pos));
    setSelectionLength(prev => (prev === selLen ? prev : selLen));
  }, []);

  // Manual sample workspace loader when disconnected (merges with existing open tabs instead of closing them)
  const handleLoadSampleWorkspace = useCallback(() => {
    const sampleIds = new Set(INITIAL_CLOUD_FILES.map(f => f.id));
    const openFileIds = new Set(
      openTabsRef.current
        .filter(t => !t.kind || t.kind === 'file')
        .map(t => t.fileId)
    );
    const preservedOpenFiles = filesRef.current
      .filter(f => !f.isDirectory && !sampleIds.has(f.id) && (openFileIds.has(f.id) || f.isUntitled || f.isDirty))
      .map(f => (f.isUntitled ? f : { ...f, hiddenFromExplorer: true }));

    const mergedFiles = [...INITIAL_CLOUD_FILES, ...preservedOpenFiles];
    filesRef.current = mergedFiles;
    setFiles(mergedFiles);
    setCloudProvider('Standalone');
    setSelectedDrive(undefined);
    setWorkspaceName('FreshFood Vault');

    const sampleTabs: OpenTab[] = [
      { fileId: 'file-readme', path: 'README.md', title: 'README.md', previewMode: 'split' },
      { fileId: 'file-engine-ts', path: 'src/api/freshfood-engine.ts', title: 'freshfood-engine.ts', previewMode: 'code' },
    ];
    setOpenTabs(prevTabs => {
      const existingIds = new Set(prevTabs.map(t => t.fileId));
      const additions = sampleTabs.filter(t => !existingIds.has(t.fileId));
      return [...prevTabs, ...additions];
    });
    setActiveTabId('file-readme');
    notify('Loaded sample workspace');
  }, [notify]);

  // Open or focus a singleton virtual editor tab (Bridge Status / Debugger / Preferences)
  const openVirtualTab = useCallback(
    (tabId: string, title: string, kind: OpenTabKind) => {
      setOpenTabs(prev => {
        if (prev.some(t => t.fileId === tabId)) return prev;
        return [
          ...prev,
          {
            fileId: tabId,
            path: title,
            title,
            previewMode: 'code',
            kind,
          },
        ];
      });
      setActiveTabId(tabId);
    },
    []
  );

  const handleOpenBridgeStatus = useCallback(() => {
    openVirtualTab(BRIDGE_STATUS_TAB_ID, 'Extension Bridge Status', 'bridge-status');
  }, [openVirtualTab]);

  const handleOpenBridgeDebugger = useCallback(() => {
    openVirtualTab(BRIDGE_DEBUGGER_TAB_ID, 'Bridge Interactions Log', 'bridge-debugger');
  }, [openVirtualTab]);

  const handleOpenPreferences = useCallback(() => {
    openVirtualTab(PREFERENCES_TAB_ID, 'Preferences', 'preferences');
  }, [openVirtualTab]);

  const handleOpenSystemShortcuts = useCallback(() => {
    openVirtualTab(SYSTEM_SHORTCUTS_TAB_ID, 'System Shortcuts', 'system-shortcuts');
  }, [openVirtualTab]);

  const handleOpenCustomShortcuts = useCallback(() => {
    openVirtualTab(CUSTOM_SHORTCUTS_TAB_ID, 'Custom Shortcuts', 'custom-shortcuts');
  }, [openVirtualTab]);

  // File selection & lazy H2_READ_FILE_REQ hydration
  const handleSelectFile = useCallback(
    (fileId: string) => {
      const file = files.find(f => f.id === fileId);
      if (!file || file.isDirectory) return;

      setOpenTabs(prev => {
        const exists = prev.some(t => t.fileId === fileId);
        if (exists) return prev;
        return [...prev, { fileId: file.id, path: file.path, title: file.name, previewMode: 'split' }];
      });
      setActiveTabId(fileId);

      if (file.contentLoaded === false && !file.isLoadingContent) {
        setFiles(prev =>
          prev.map(f => (f.id === fileId ? { ...f, isLoadingContent: true, loadError: undefined } : f))
        );
        readCloudFile(file);
      }
    },
    [files, readCloudFile]
  );

  // Select any tab (virtual Bridge/Preferences/Shortcuts tabs or workspace file tabs)
  const handleSelectTab = useCallback(
    (tabId: string) => {
      if (
        tabId === BRIDGE_STATUS_TAB_ID ||
        tabId === BRIDGE_DEBUGGER_TAB_ID ||
        tabId === PREFERENCES_TAB_ID ||
        tabId === SYSTEM_SHORTCUTS_TAB_ID ||
        tabId === CUSTOM_SHORTCUTS_TAB_ID
      ) {
        setActiveTabId(tabId);
        return;
      }
      handleSelectFile(tabId);
    },
    [handleSelectFile]
  );

  // Lazy folder expansion via H2_LIST_FOLDER_REQ
  const handleExpandFolder = useCallback(
    (folder: CloudFile) => {
      setFiles(prev =>
        prev.map(item =>
          item.id === folder.id ? { ...item, isLoadingChildren: true } : item
        )
      );
      expandFolder(folder, 1);
    },
    [expandFolder]
  );

  // Switch connected drives (passes driveRoot: true so launched sessions can also browse full drive roots)
  const handleSelectDrive = useCallback(
    (drive: CloudProvider) => {
      setSelectedDrive(drive);
      setSelectedFolder({
        provider: drive === 'all' ? '' : drive,
        path: '',
        folderId: undefined,
      });
      switchDriveRoot(drive, 2);
    },
    [switchDriveRoot]
  );

  // Return from full driveRoot view back to originally launchedScope
  const handleReturnToLaunchedScope = useCallback(() => {
    const scope = handshakeInfo?.launchedScope;
    if (!scope) return;
    setSelectedDrive(scope.provider);
    setSelectedFolder({
      provider: scope.provider,
      path: '',
      folderId: scope.rootFolderId,
    });
    requestWorkspaceTree({
      provider: scope.provider,
      driveRoot: false,
      maxDepth: 2,
      primaryRelativePathOverride: scope.primaryRelativePath || '',
      launchedItemTypeOverride: scope.launchedItemType,
      fallbackRootName: scope.rootName,
    });
  }, [handshakeInfo?.launchedScope, requestWorkspaceTree]);

  const handleRefreshTree = useCallback(() => {
    requestWorkspaceTree({
      provider: selectedDrive || handshakeInfo?.provider || 'all',
      driveRoot: Boolean(handshakeInfo?.driveRootActive),
      maxDepth: 2,
    });
  }, [selectedDrive, handshakeInfo?.provider, handshakeInfo?.driveRootActive, requestWorkspaceTree]);

  // Retry failed lazy file load (or reload explicitly as base64)
  const handleRetryLoadFile = useCallback(
    (file: CloudFile, encodingOverride?: 'utf-8' | 'base64') => {
      setFiles(prev =>
        prev.map(f =>
          f.id === file.id
            ? { ...f, isLoadingContent: true, loadError: undefined, externalChange: null }
            : f
        )
      );
      readCloudFile(file, encodingOverride);
    },
    [readCloudFile]
  );

  // v1.6 Conflict / External Change resolution: discard local edits & reload cloud copy
  const handleReloadFromCloud = useCallback(
    (file: CloudFile) => {
      setFiles(prev =>
        prev.map(f =>
          f.id === file.id
            ? { ...f, isLoadingContent: true, loadError: undefined, externalChange: null, isDirty: false }
            : f
        )
      );
      readCloudFile(file);
    },
    [readCloudFile]
  );

  // v1.6 Conflict / External Change resolution: force-save local buffer without expectedRevision check
  const handleForceOverwriteCloud = useCallback(
    (file: CloudFile) => {
      const latestRecord = filesRef.current.find(f => f.id === file.id) || file;
      const freshContent = latestContentByIdRef.current[latestRecord.id] ?? latestRecord.content;
      setFiles(prev =>
        prev.map(f => (f.id === latestRecord.id ? { ...f, externalChange: null } : f))
      );
      saveCloudFile({ ...latestRecord, content: freshContent }, { ignoreRevision: true });
    },
    [saveCloudFile]
  );

  // v1.6 Conflict / External Change resolution: dismiss banner while keeping current local buffer
  const handleDismissExternalChange = useCallback((fileId: string) => {
    setFiles(prev =>
      prev.map(f => (f.id === fileId ? { ...f, externalChange: null } : f))
    );
  }, []);

  // Open Drive directly from File -> Open Drive menu (ensures Sidebar is visible and switches drive root)
  const handleOpenDriveFromMenu = useCallback(
    (drive: CloudProvider) => {
      const driveLabels: Record<string, string> = {
        pcloud: 'pCloud',
        gdrive: 'Google Drive',
        dropbox: 'Dropbox',
        local: 'Local',
      };
      const label = driveLabels[drive] || drive;
      updateSettings({ sidebarOpen: true });

      if (extensionStatus !== 'connected') {
        notify(`Clockie H2 bridge is offline — connect first to open ${label}.`);
        return;
      }
      if (handshakeInfo?.drives && handshakeInfo.drives[drive] && !handshakeInfo.drives[drive].connected) {
        notify(`${label} is not currently connected in Clockie H2.`);
        return;
      }
      handleSelectDrive(drive);
    },
    [updateSettings, extensionStatus, handshakeInfo?.drives, handleSelectDrive, notify]
  );

  // Open a file chosen in File -> Open... (OpenCloudFileModal) without disturbing open tabs or Explorer drive
  const handleOpenCloudFileSelection = useCallback(
    (selection: OpenCloudFileSelection) => {
      const cleanPath = selection.relativePath.replace(/^\/+|\/+$/g, '');
      const existing = filesRef.current.find(
        f =>
          !f.isDirectory &&
          !f.isUntitled &&
          f.cloudProvider === selection.provider &&
          ((selection.fileId && f.cloudFileId === selection.fileId) || f.path === cleanPath)
      );

      if (existing) {
        handleSelectFile(existing.id);
        return;
      }

      const belongsToCurrentExplorer =
        !selectedDrive || selectedDrive === 'all' || selection.provider === selectedDrive;
      const parentPath = cleanPath.includes('/')
        ? cleanPath.slice(0, cleanPath.lastIndexOf('/'))
        : '';
      const isBin =
        selection.contentType === 'binary' ||
        selection.encoding === 'base64' ||
        isKnownBinaryExtension(selection.name);

      const newFile: CloudFile = {
        id: selection.fileId
          ? `${selection.provider}:${String(selection.fileId)}`
          : `h2-${selection.provider}-${cleanPath}`,
        cloudFileId: selection.fileId,
        parentId: selection.parentFolderId,
        parentRelativePath: parentPath,
        name: selection.name,
        path: cleanPath,
        content: '',
        contentLoaded: false,
        isLoadingContent: true,
        driveRoot: selection.driveRoot,
        isDirectory: false,
        hiddenFromExplorer: !belongsToCurrentExplorer,
        cloudProvider: selection.provider,
        mimeType: selection.mimeType || inferMimeType(selection.name),
        contentType: selection.contentType,
        encoding: selection.encoding,
        revision: selection.revision,
        size: selection.sizeBytes,
        modifiedMs: selection.modifiedMs,
        lastModified: selection.modifiedMs
          ? new Date(selection.modifiedMs).toLocaleTimeString()
          : undefined,
        isBinary: isBin,
        isDirty: false,
      };

      const nextFiles = [...filesRef.current, newFile];
      filesRef.current = nextFiles;
      setFiles(nextFiles);
      setOpenTabs(prev =>
        prev.some(t => t.fileId === newFile.id)
          ? prev
          : [
              ...prev,
              { fileId: newFile.id, path: newFile.path, title: newFile.name, previewMode: 'split' },
            ]
      );
      setActiveTabId(newFile.id);
      readCloudFile(newFile);
    },
    [handleSelectFile, selectedDrive, readCloudFile]
  );

  // View -> Refresh (Alt+V R): refreshes Explorer tree AND reloads active clean cloud file
  const handleViewRefresh = useCallback(() => {
    if (extensionStatus !== 'connected') {
      notify('Bridge is offline — nothing to refresh.');
      return;
    }
    handleRefreshTree();
    if (
      activeFile &&
      !activeFile.isDirectory &&
      !activeFile.isUntitled &&
      !activeFile.isDirty &&
      activeFile.cloudProvider !== 'Standalone' &&
      activeFile.cloudProvider !== 'Local Scratchpad'
    ) {
      handleReloadFromCloud(activeFile);
      notify(`Refreshed workspace tree and reloaded ${activeFile.name}`);
    } else {
      notify('Refreshed workspace tree');
    }
  }, [extensionStatus, handleRefreshTree, activeFile, handleReloadFromCloud, notify]);

  // Edit menu actions routed to active Monaco editor
  const handleEditAction = useCallback(
    async (action: EditorMenuAction) => {
      const handle = editorActionsRef.current;
      if (!handle) {
        notify('Focus a text editor tab to use this edit action.');
        return;
      }

      if (action === 'undo') {
        handle.undo();
      } else if (action === 'redo') {
        handle.redo();
      } else if (action === 'cut') {
        if (isReadOnly) {
          notify('Editing is disabled in read-only mode.');
          return;
        }
        await handle.cut();
      } else if (action === 'copy') {
        await handle.copy();
      } else if (action === 'paste') {
        if (isReadOnly) {
          notify('Editing is disabled in read-only mode.');
          return;
        }
        const result = await handle.paste();
        if (result === 'permission-denied') {
          notify('Clipboard read blocked by browser — press Ctrl+V to paste.');
        }
      } else if (action === 'selectAll') {
        handle.selectAll();
      } else if (action === 'invertSelection') {
        handle.invertSelection();
      }
    },
    [isReadOnly, notify]
  );

  // Go menu: cycle between open tabs with wrap-around (Alt+Down / Alt+Up)
  const handleSwitchTabByOffset = useCallback(
    (offset: 1 | -1) => {
      const tabs = openTabsRef.current;
      if (tabs.length <= 1) return;
      const currentIdx = tabs.findIndex(tab => tab.fileId === activeTabId);
      const nextIdx =
        currentIdx === -1 ? 0 : (currentIdx + offset + tabs.length) % tabs.length;
      handleSelectTab(tabs[nextIdx].fileId);
    },
    [activeTabId, handleSelectTab]
  );

  const handleNextTab = useCallback(() => {
    handleSwitchTabByOffset(1);
  }, [handleSwitchTabByOffset]);

  const handlePreviousTab = useCallback(() => {
    handleSwitchTabByOffset(-1);
  }, [handleSwitchTabByOffset]);

  // Go menu: move current line(s) down/up in Monaco (Ctrl+Shift+Down / Ctrl+Shift+Up)
  const handleMoveLineDown = useCallback(() => {
    if (!hasActiveTextEditor || isReadOnly) return;
    editorActionsRef.current?.moveLineDown();
  }, [hasActiveTextEditor, isReadOnly]);

  const handleMoveLineUp = useCallback(() => {
    if (!hasActiveTextEditor || isReadOnly) return;
    editorActionsRef.current?.moveLineUp();
  }, [hasActiveTextEditor, isReadOnly]);

  // Go menu: open Monaco Go to Line dialog (Alt+G G / Ctrl+G)
  const handleGoToLine = useCallback(() => {
    if (!hasActiveTextEditor) return;
    editorActionsRef.current?.goToLine();
  }, [hasActiveTextEditor]);

  // Immediately close the given tab IDs, recording a snapshot for File -> Undo close tab (Alt+T U)
  const executeCloseTabs = useCallback(
    (tabIdsToClose: string[], discardDirty = false) => {
      if (tabIdsToClose.length === 0) return;
      const closeSet = new Set(tabIdsToClose);

      // Snapshot closed tabs (and their files) as a single undoable batch (single tab or Close All batch)
      const currentTabs = openTabsRef.current;
      const currentFiles = filesRef.current;
      const batch: ClosedTabSnapshot[] = [];
      currentTabs.forEach((tab, idx) => {
        if (!closeSet.has(tab.fileId)) return;
        const matchedFile =
          !tab.kind || tab.kind === 'file'
            ? currentFiles.find(f => f.id === tab.fileId && !f.isDirectory)
            : undefined;
        const latestText = matchedFile
          ? latestContentByIdRef.current[matchedFile.id] ?? matchedFile.content
          : undefined;
        batch.push({
          tab: { ...tab },
          fileSnapshot: matchedFile
            ? {
                ...matchedFile,
                content: latestText ?? matchedFile.content,
                isDirty: discardDirty ? false : matchedFile.isDirty,
              }
            : undefined,
          originalIndex: idx,
        });
      });

      if (batch.length > 0) {
        closedTabsStackRef.current = [...closedTabsStackRef.current.slice(-19), batch];
        setClosedTabsCount(closedTabsStackRef.current.length);
      }

      setOpenTabs(prev => {
        const nextTabs = prev.filter(t => !closeSet.has(t.fileId));
        setActiveTabId(curr => {
          if (!curr || !closeSet.has(curr)) return curr;
          if (nextTabs.length === 0) return null;
          const closedIdx = prev.findIndex(t => t.fileId === curr);
          const nextActive = nextTabs[Math.min(nextTabs.length - 1, Math.max(0, closedIdx - 1))];
          return nextActive?.fileId ?? null;
        });
        return nextTabs;
      });

      setFiles(prev =>
        prev.flatMap(f => {
          if (!closeSet.has(f.id)) return [f];
          // Remove untitled scratchpads and detached hiddenFromExplorer files once explicitly closed
          if (f.isUntitled || f.hiddenFromExplorer) {
            delete latestContentByIdRef.current[f.id];
            return [];
          }
          if (discardDirty && f.isDirty) {
            delete latestContentByIdRef.current[f.id];
            if (extensionStatus === 'connected') {
              return [
                {
                  ...f,
                  content: '',
                  contentLoaded: false,
                  isDirty: false,
                  externalVersion: (f.externalVersion ?? 0) + 1,
                },
              ];
            }
            return [{ ...f, isDirty: false }];
          }
          return [f];
        })
      );
    },
    [extensionStatus]
  );

  // File -> Undo close tab (Alt+T U): restores the last closed tab or Close All batch
  const handleUndoCloseTab = useCallback(() => {
    const stack = closedTabsStackRef.current;
    if (stack.length === 0) {
      notify('No recently closed tabs to reopen.');
      return;
    }

    const batch = stack.pop()!;
    setClosedTabsCount(stack.length);

    const filesToReload: CloudFile[] = [];
    const currentFiles = [...filesRef.current];
    let filesChanged = false;

    for (const snap of batch) {
      if (!snap.fileSnapshot) continue;
      const existingIdx = currentFiles.findIndex(f => f.id === snap.fileSnapshot!.id);
      if (existingIdx >= 0) {
        const existing = currentFiles[existingIdx];
        if (existing.contentLoaded === false && !existing.isLoadingContent) {
          currentFiles[existingIdx] = {
            ...existing,
            isLoadingContent: true,
            loadError: undefined,
          };
          filesToReload.push(currentFiles[existingIdx]);
          filesChanged = true;
        }
      } else {
        const restored: CloudFile = {
          ...snap.fileSnapshot,
          externalVersion: (snap.fileSnapshot.externalVersion ?? 0) + 1,
        };
        if (restored.contentLoaded) {
          latestContentByIdRef.current[restored.id] = restored.content;
        } else if (!restored.isUntitled) {
          restored.isLoadingContent = true;
          filesToReload.push(restored);
        }
        currentFiles.push(restored);
        filesChanged = true;
      }
    }

    if (filesChanged) {
      filesRef.current = currentFiles;
      setFiles(currentFiles);
    }

    setOpenTabs(prev => {
      const next = [...prev];
      const existingIds = new Set(next.map(t => t.fileId));
      const sorted = [...batch].sort((a, b) => a.originalIndex - b.originalIndex);
      for (const snap of sorted) {
        if (existingIds.has(snap.tab.fileId)) continue;
        const insertAt = Math.min(Math.max(0, snap.originalIndex), next.length);
        next.splice(insertAt, 0, snap.tab);
        existingIds.add(snap.tab.fileId);
      }
      return next;
    });

    const lastRestored = batch[batch.length - 1];
    if (lastRestored) {
      setActiveTabId(lastRestored.tab.fileId);
    }

    filesToReload.forEach(file => readCloudFile(file));

    notify(
      batch.length === 1
        ? `Reopened ${batch[0].tab.title}`
        : `Reopened ${batch.length} closed tabs`
    );
  }, [readCloudFile, notify]);

  // Tab close (checks for unsaved edits before closing file tabs)
  const handleCloseTab = useCallback(
    (fileId: string, e?: React.MouseEvent) => {
      e?.stopPropagation();
      const targetFile = filesRef.current.find(f => f.id === fileId && !f.isDirectory);
      if (targetFile?.isDirty) {
        setPendingCloseRequest({
          mode: 'single',
          targetFileIds: [fileId],
          dirtyFiles: [targetFile],
        });
        return;
      }
      executeCloseTabs([fileId], false);
    },
    [executeCloseTabs]
  );

  const handleCloseAllTabs = useCallback(() => {
    const targetIds = openTabs.map(t => t.fileId);
    if (targetIds.length === 0) return;
    const targetSet = new Set(targetIds);
    const dirtyFiles = filesRef.current.filter(
      f => targetSet.has(f.id) && !f.isDirectory && f.isDirty
    );
    if (dirtyFiles.length > 0) {
      setPendingCloseRequest({
        mode: 'all',
        targetFileIds: targetIds,
        dirtyFiles,
      });
      return;
    }
    executeCloseTabs(targetIds, false);
  }, [openTabs, executeCloseTabs]);

  const handleCloseOtherTabs = useCallback(
    (keepFileId: string) => {
      const targetIds = openTabs.filter(t => t.fileId !== keepFileId).map(t => t.fileId);
      if (targetIds.length === 0) return;
      const targetSet = new Set(targetIds);
      const dirtyFiles = filesRef.current.filter(
        f => targetSet.has(f.id) && !f.isDirectory && f.isDirty
      );
      if (dirtyFiles.length > 0) {
        setPendingCloseRequest({
          mode: 'others',
          keepFileId,
          targetFileIds: targetIds,
          dirtyFiles,
        });
        return;
      }
      executeCloseTabs(targetIds, false);
    },
    [openTabs, executeCloseTabs]
  );

  const handleSetPreviewMode = useCallback((fileId: string, mode: 'code' | 'split' | 'preview') => {
    setOpenTabs(prev => prev.map(t => (t.fileId === fileId ? { ...t, previewMode: mode } : t)));
  }, []);

  // Create a standalone untitled scratchpad file (File -> New -> Text file / Markdown file)
  const handleNewFile = useCallback(
    (kind: 'txt' | 'md' = 'txt') => {
      const num = untitledCounterRef.current++;
      const ext = kind === 'md' ? 'md' : 'txt';
      const title = `Untitled-${num}.${ext}`;
      const newId = `untitled-${Date.now()}-${num}`;
      const newFile: CloudFile = {
        id: newId,
        name: title,
        path: title,
        parentRelativePath: '',
        content: '',
        externalVersion: 1,
        contentLoaded: true,
        driveRoot: false,
        isDirectory: false,
        isUntitled: true,
        cloudProvider: 'Local Scratchpad',
        mimeType: kind === 'md' ? 'text/markdown' : 'text/plain',
        contentType: 'text',
        encoding: 'utf-8',
        lastModified: new Date().toLocaleTimeString(),
        isDirty: false,
      };

      latestContentByIdRef.current[newId] = '';
      setFiles(prev => [...prev, newFile]);
      setOpenTabs(prev => [
        ...prev,
        {
          fileId: newId,
          path: title,
          title,
          previewMode: kind === 'md' ? 'split' : 'code',
        },
      ]);
      setActiveTabId(newId);
      setEditorFocusSignal({ fileId: newId, nonce: Date.now() + Math.random() });
      notify(`New ${kind === 'md' ? 'Markdown' : 'text'} file: ${title}`);
    },
    [notify]
  );

  const handleNewTextFile = useCallback(() => handleNewFile('txt'), [handleNewFile]);
  const handleNewMarkdownFile = useCallback(() => handleNewFile('md'), [handleNewFile]);

  useEffect(() => {
    handleNewFileRef.current = handleNewFile;
  }, [handleNewFile]);

  // Content edits
  const handleContentChange = useCallback(
    (fileId: string, newContent: string) => {
      if (isReadOnly) return;
      latestContentByIdRef.current[fileId] = newContent;
      setFiles(prev =>
        prev.map(f => (f.id === fileId ? { ...f, content: newContent, isDirty: true } : f))
      );
    },
    [isReadOnly]
  );

  // Open Save As... modal for the active file or a specified file
  const handleOpenSaveAs = useCallback(
    (targetOverride?: CloudFile) => {
      const target = targetOverride || activeFile;
      if (!target) return;
      if (target.isLoadingContent || target.contentLoaded === false) {
        notify('Wait for file content to finish loading before saving.');
        return;
      }
      setSaveAsTargetFileId(target.id);
    },
    [activeFile, notify]
  );

  // Save current file (untitled files automatically route to Save As...)
  const handleSaveCurrent = useCallback(
    (targetOverride?: CloudFile) => {
      const candidate = targetOverride || activeFile;
      if (!candidate) return;
      const latestRecord = filesRef.current.find(f => f.id === candidate.id) || candidate;

      if (latestRecord.isLoadingContent || latestRecord.contentLoaded === false) {
        notify('Wait for file content to finish loading before saving.');
        return;
      }

      if (latestRecord.isUntitled) {
        setSaveAsTargetFileId(latestRecord.id);
        return;
      }

      if (isReadOnly || !canSave) {
        notify('Workspace is in read-only mode (saving disabled)');
        return;
      }

      const freshContent = latestContentByIdRef.current[latestRecord.id] ?? latestRecord.content;
      saveCloudFile({ ...latestRecord, content: freshContent });
    },
    [activeFile, isReadOnly, canSave, saveCloudFile, notify]
  );

  // Save all dirty files (saving cloud-backed files immediately, and prompting Save As for untitled files)
  const handleSaveAll = useCallback(() => {
    if (isReadOnly || !canSave) {
      notify('Workspace is in read-only mode (saving disabled)');
      return;
    }
    const dirtyCloudFiles = filesRef.current
      .filter(f => !f.isDirectory && f.isDirty && !f.isUntitled)
      .map(f => ({ ...f, content: latestContentByIdRef.current[f.id] ?? f.content }));
    const firstDirtyUntitled = filesRef.current.find(
      f => !f.isDirectory && f.isDirty && f.isUntitled
    );

    if (dirtyCloudFiles.length > 0) {
      saveAllCloudFiles(dirtyCloudFiles);
      notify(`Saving ${dirtyCloudFiles.length} file${dirtyCloudFiles.length === 1 ? '' : 's'}...`);
    }

    if (firstDirtyUntitled) {
      setSaveAsTargetFileId(firstDirtyUntitled.id);
    } else if (dirtyCloudFiles.length === 0) {
      notify('All files are up-to-date');
    }
  }, [isReadOnly, canSave, saveAllCloudFiles, notify]);

  // Confirm actions from UnsavedChangesModal
  const handleUnsavedDiscardAndClose = useCallback(() => {
    if (!pendingCloseRequest) return;
    const ids = pendingCloseRequest.targetFileIds;
    setPendingCloseRequest(null);
    executeCloseTabs(ids, true);
  }, [pendingCloseRequest, executeCloseTabs]);

  const handleUnsavedSaveAndClose = useCallback(() => {
    if (!pendingCloseRequest) return;
    const req = pendingCloseRequest;
    setPendingCloseRequest(null);

    const dirtyIds = new Set(req.dirtyFiles.map(f => f.id));
    const cleanIds = req.targetFileIds.filter(id => !dirtyIds.has(id));
    if (cleanIds.length > 0) {
      executeCloseTabs(cleanIds, false);
    }

    const dirtyCloud = req.dirtyFiles
      .filter(f => !f.isUntitled)
      .map(f => ({ ...f, content: latestContentByIdRef.current[f.id] ?? f.content }));
    const dirtyUntitled = req.dirtyFiles.filter(f => f.isUntitled);

    dirtyCloud.forEach(f => pendingSaveThenCloseIdsRef.current.add(f.id));
    dirtyUntitled.forEach(f => pendingSaveThenCloseIdsRef.current.add(f.id));

    if (dirtyCloud.length > 0) {
      if (extensionStatus !== 'connected' || isReadOnly || !canSave) {
        dirtyCloud.forEach(f => pendingSaveThenCloseIdsRef.current.delete(f.id));
        notify('Cannot save cloud files while disconnected or read-only.');
      } else {
        saveAllCloudFiles(dirtyCloud);
      }
    }

    if (dirtyUntitled.length > 0) {
      setActiveTabId(dirtyUntitled[0].id);
      setSaveAsTargetFileId(dirtyUntitled[0].id);
    }
  }, [
    pendingCloseRequest,
    executeCloseTabs,
    extensionStatus,
    isReadOnly,
    canSave,
    saveAllCloudFiles,
    notify,
  ]);

  // Helper: ensure missing directory nodes along a saved path exist in the Explorer tree
  const ensureFolderNodesInTree = useCallback(
    (
      list: CloudFile[],
      parentFolderPath: string,
      targetProvider: CloudProvider,
      driveRootFlag: boolean
    ): CloudFile[] => {
      const cleanParent = parentFolderPath.replace(/^\/+|\/+$/g, '');
      if (!cleanParent) return list;
      const parts = cleanParent.split('/').filter(Boolean);
      const next = [...list];
      let accum = '';
      for (const part of parts) {
        accum = accum ? `${accum}/${part}` : part;
        const exists = next.some(
          item =>
            item.isDirectory &&
            item.path === accum &&
            (!item.cloudProvider || item.cloudProvider === targetProvider)
        );
        if (!exists) {
          const parentOfFolder = accum.includes('/') ? accum.slice(0, accum.lastIndexOf('/')) : '';
          next.push({
            id: `dir-${targetProvider}-${accum}`,
            name: part,
            path: accum,
            parentRelativePath: parentOfFolder,
            content: '',
            contentLoaded: true,
            childrenLoaded: true,
            driveRoot: driveRootFlag,
            isDirectory: true,
            cloudProvider: targetProvider,
            lastModified: new Date().toLocaleTimeString(),
          });
        }
      }
      return next;
    },
    []
  );

  // Execute cloud save from SaveAsModal (promotes untitled files OR creates a second tab on Save As...)
  const handleConfirmSaveToCloud = useCallback(
    async ({
      sourceFile,
      provider,
      driveRoot,
      relativePath,
      existingFileId,
      isOverwrite,
    }: SaveAsConfirmParams): Promise<boolean> => {
      const freshContent = latestContentByIdRef.current[sourceFile.id] ?? sourceFile.content;
      const isBinary = Boolean(sourceFile.isBinary);
      let contentToSend = freshContent || '';
      if (isBinary && !contentToSend && sourceFile.binaryUrl?.startsWith('data:')) {
        const commaIdx = sourceFile.binaryUrl.indexOf(',');
        if (commaIdx >= 0) {
          contentToSend = sourceFile.binaryUrl.slice(commaIdx + 1);
        }
      }

      // v1.6 create-only clash guard: send expectedRevision: "NONE" when creating a brand-new path
      const expectedRevision =
        !isOverwrite && handshakeInfo?.capabilities?.expectedRevision !== false
          ? 'NONE'
          : undefined;

      const res = await saveAsCloudFile({
        provider,
        driveRoot,
        relativePath,
        existingFileId,
        mimeType: inferMimeType(relativePath),
        contentType: isBinary ? 'binary' : 'text',
        encoding: isBinary ? 'base64' : 'utf-8',
        content: contentToSend,
        expectedRevision,
      });

      const resolvedProvider = res.provider || provider;
      const resolvedPath = (res.relativePath || relativePath).replace(/^\/+|\/+$/g, '');
      const resolvedName =
        res.filename || resolvedPath.split('/').pop() || sourceFile.name;
      const resolvedParent = resolvedPath.includes('/')
        ? resolvedPath.slice(0, resolvedPath.lastIndexOf('/'))
        : '';
      const resolvedMime = inferMimeType(resolvedName);
      const timeLabel = res.modifiedMs
        ? new Date(res.modifiedMs).toLocaleTimeString()
        : new Date().toLocaleTimeString();

      const wasUntitled = Boolean(sourceFile.isUntitled);
      const isSameExistingFile =
        !wasUntitled &&
        resolvedProvider === sourceFile.cloudProvider &&
        resolvedPath === sourceFile.path;

      if (wasUntitled || isSameExistingFile) {
        const belongsToActiveExplorer =
          !selectedDrive || selectedDrive === 'all' || resolvedProvider === selectedDrive;
        setFiles(prev => {
          const updated = prev.map(f =>
            f.id === sourceFile.id
              ? {
                  ...f,
                  isUntitled: false,
                  hiddenFromExplorer: !belongsToActiveExplorer,
                  cloudProvider: resolvedProvider,
                  driveRoot,
                  cloudFileId: res.fileId ?? f.cloudFileId,
                  parentId: res.parentFolderId ?? f.parentId,
                  parentRelativePath: resolvedParent,
                  name: resolvedName,
                  path: resolvedPath,
                  mimeType: resolvedMime,
                  content: freshContent,
                  revision: res.revision ?? f.revision,
                  externalChange: null,
                  size: res.sizeBytes ?? f.size,
                  modifiedMs: res.modifiedMs ?? Date.now(),
                  lastModified: timeLabel,
                  isDirty: false,
                }
              : f
          );
          return ensureFolderNodesInTree(updated, resolvedParent, resolvedProvider, driveRoot);
        });

        if (pendingSaveThenCloseIdsRef.current.has(sourceFile.id)) {
          pendingSaveThenCloseIdsRef.current.delete(sourceFile.id);
          executeCloseTabs([sourceFile.id], false);
        } else {
          setOpenTabs(prev =>
            prev.map(t =>
              t.fileId === sourceFile.id
                ? { ...t, path: resolvedPath, title: resolvedName, isDirty: false }
                : t
            )
          );
        }

        setSelectedFolder({
          provider: resolvedProvider,
          path: resolvedParent,
          folderId: res.parentFolderId,
        });

        notify(`Saved ${resolvedPath} to ${resolvedProvider}`);
        return true;
      }

      // Existing file Save As to a different filename/folder/drive -> add a second tab!
      const newFileId = res.fileId
        ? `${resolvedProvider}:${String(res.fileId)}`
        : `h2-${resolvedProvider}-${resolvedPath}-${Date.now()}`;

      const belongsToActiveExplorerCopy =
        !selectedDrive || selectedDrive === 'all' || resolvedProvider === selectedDrive;
      let finalIdToActivate = newFileId;
      setFiles(prev => {
        const existingMatch = prev.find(
          f =>
            !f.isDirectory &&
            !f.isUntitled &&
            f.cloudProvider === resolvedProvider &&
            f.path === resolvedPath
        );
        if (existingMatch) {
          finalIdToActivate = existingMatch.id;
        }

        const nextList = existingMatch
          ? prev.map(f =>
              f.id === existingMatch.id
                ? {
                    ...f,
                    hiddenFromExplorer: !belongsToActiveExplorerCopy,
                    cloudFileId: res.fileId ?? f.cloudFileId,
                    parentId: res.parentFolderId ?? f.parentId,
                    parentRelativePath: resolvedParent,
                    name: resolvedName,
                    path: resolvedPath,
                    mimeType: resolvedMime,
                    content: freshContent,
                    revision: res.revision ?? f.revision,
                    externalChange: null,
                    contentLoaded: true,
                    externalVersion: (f.externalVersion ?? 0) + 1,
                    size: res.sizeBytes ?? f.size,
                    modifiedMs: res.modifiedMs ?? Date.now(),
                    lastModified: timeLabel,
                    isDirty: false,
                  }
                : f
            )
          : [
              ...prev,
              {
                id: newFileId,
                cloudFileId: res.fileId,
                parentId: res.parentFolderId,
                parentRelativePath: resolvedParent,
                name: resolvedName,
                path: resolvedPath,
                content: freshContent,
                revision: res.revision,
                externalChange: null,
                externalVersion: 1,
                contentLoaded: true,
                driveRoot,
                isDirectory: false,
                isUntitled: false,
                hiddenFromExplorer: !belongsToActiveExplorerCopy,
                cloudProvider: resolvedProvider,
                mimeType: resolvedMime,
                contentType: isBinary ? ('binary' as const) : ('text' as const),
                encoding: isBinary ? ('base64' as const) : ('utf-8' as const),
                size: res.sizeBytes,
                modifiedMs: res.modifiedMs ?? Date.now(),
                lastModified: timeLabel,
                isDirty: false,
              },
            ];

        latestContentByIdRef.current[existingMatch ? existingMatch.id : newFileId] = freshContent;
        return ensureFolderNodesInTree(nextList, resolvedParent, resolvedProvider, driveRoot);
      });

      setOpenTabs(prev => {
        const alreadyOpen = prev.some(t => t.fileId === finalIdToActivate);
        if (alreadyOpen) {
          return prev.map(t =>
            t.fileId === finalIdToActivate
              ? { ...t, path: resolvedPath, title: resolvedName, isDirty: false }
              : t
          );
        }
        return [
          ...prev,
          {
            fileId: finalIdToActivate,
            path: resolvedPath,
            title: resolvedName,
            previewMode: 'split',
          },
        ];
      });
      setActiveTabId(finalIdToActivate);
      notify(`Saved copy as ${resolvedPath} (${resolvedProvider})`);
      return true;
    },
    [
      handshakeInfo?.capabilities?.expectedRevision,
      selectedDrive,
      saveAsCloudFile,
      ensureFolderNodesInTree,
      executeCloseTabs,
      notify,
    ]
  );

  // Local download fallback inside SaveAsModal when offline or read-only
  const handleDownloadLocalFallback = useCallback(
    (sourceFile: CloudFile, downloadFilename: string) => {
      const freshContent = latestContentByIdRef.current[sourceFile.id] ?? sourceFile.content;
      const mime = inferMimeType(downloadFilename);
      const isBinaryPayload =
        Boolean(sourceFile.isBinary) ||
        sourceFile.encoding === 'base64' ||
        isKnownBinaryExtension(downloadFilename);

      const blob = isBinaryPayload
        ? base64ToBlob(sourceFile.binaryUrl || freshContent, mime) || new Blob([freshContent], { type: mime })
        : new Blob([freshContent], { type: mime });

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = downloadFilename;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify(`Downloaded ${downloadFilename} to computer`);
    },
    [notify]
  );

  // Create new file
  const handleCreateFile = useCallback(
    (rawPath: string, content = '') => {
      if (isReadOnly || !canCreateFiles) {
        notify('File creation is disabled in read-only mode');
        return;
      }

      const cleanPath = rawPath.replace(/^\/+|\/+$/g, '');
      if (!cleanPath) return;

      const parts = cleanPath.split('/');
      const name = parts[parts.length - 1];
      const parentRelativePath = parts.slice(0, -1).join('/');
      const targetProvider =
        selectedDrive && selectedDrive !== 'all' ? selectedDrive : cloudProvider;

      const newFile: CloudFile = {
        id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        path: cleanPath,
        parentRelativePath,
        content,
        contentLoaded: true,
        driveRoot: Boolean(handshakeInfo?.driveRootActive),
        mimeType: inferMimeType(name),
        contentType: 'text',
        encoding: 'utf-8',
        cloudProvider: targetProvider,
        lastModified: new Date().toLocaleTimeString(),
        isDirty: extensionStatus !== 'connected',
      };

      setFiles(prev => [...prev, newFile]);
      setOpenTabs(prev => [
        ...prev,
        { fileId: newFile.id, path: newFile.path, title: newFile.name, previewMode: 'split' },
      ]);
      setActiveTabId(newFile.id);

      if (extensionStatus === 'connected') {
        saveCloudFile(newFile);
      } else {
        notify(`Created ${cleanPath}`);
      }
    },
    [
      isReadOnly,
      canCreateFiles,
      selectedDrive,
      cloudProvider,
      handshakeInfo?.driveRootActive,
      extensionStatus,
      saveCloudFile,
      notify,
    ]
  );

  // Create directory entry via H2_CREATE_FOLDER_REQ when connected (or locally when disconnected)
  const handleCreateFolder = useCallback(
    (rawFolderPath: string, parentFolderId?: string, parentProvider?: CloudProvider) => {
      if (isReadOnly || !canCreateFolders) {
        notify('Folder creation is disabled in read-only mode');
        return;
      }

      const cleanPath = rawFolderPath.replace(/^\/+|\/+$/g, '');
      if (!cleanPath) return;

      const parts = cleanPath.split('/');
      const folderName = parts[parts.length - 1];
      const parentRelativePath = parts.slice(0, -1).join('/');
      const parentMatch = parentRelativePath
        ? files.find(f => f.isDirectory && f.path === parentRelativePath)
        : undefined;
      const resolvedParentFolderId = parentFolderId ?? parentMatch?.folderId;
      const targetProvider =
        parentProvider && parentProvider !== 'all'
          ? parentProvider
          : parentMatch?.cloudProvider && parentMatch.cloudProvider !== 'all'
            ? parentMatch.cloudProvider
            : selectedDrive && selectedDrive !== 'all'
              ? selectedDrive
              : cloudProvider !== 'all'
                ? cloudProvider
                : connectedDrives[0] || 'pcloud';

      if (extensionStatus === 'connected') {
        createCloudFolder({
          provider: targetProvider,
          driveRoot: Boolean(handshakeInfo?.driveRootActive),
          relativePath: cleanPath,
          parentRelativePath,
          parentFolderId: resolvedParentFolderId,
          folderName,
        });
        return;
      }

      setFiles(prev => {
        if (prev.some(item => item.isDirectory && item.path === cleanPath)) {
          return prev;
        }
        const newFolder: CloudFile = {
          id: `dir-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: folderName,
          path: cleanPath,
          parentRelativePath,
          content: '',
          contentLoaded: true,
          childrenLoaded: true,
          driveRoot: Boolean(handshakeInfo?.driveRootActive),
          isDirectory: true,
          cloudProvider: targetProvider,
          lastModified: new Date().toLocaleTimeString(),
        };
        return [...prev, newFolder];
      });
      notify(`Created folder ${cleanPath}`);
    },
    [
      isReadOnly,
      canCreateFolders,
      files,
      selectedDrive,
      cloudProvider,
      connectedDrives,
      extensionStatus,
      handshakeInfo?.driveRootActive,
      createCloudFolder,
      notify,
    ]
  );

  // Delete file
  const handleDeleteFile = useCallback(
    (fileId: string) => {
      if (isReadOnly || !canDeleteFiles) {
        notify('File deletion is disabled in read-only mode');
        return;
      }

      const target = files.find(f => f.id === fileId && !f.isDirectory);
      if (!target) return;

      if (extensionStatus === 'connected') {
        deleteCloudItem({
          provider: target.cloudProvider,
          driveRoot: Boolean(target.driveRoot ?? handshakeInfo?.driveRootActive),
          itemType: 'file',
          relativePath: target.path,
          fileId: target.cloudFileId,
          permanent: false,
        });
      } else {
        // Offline delete: keep open tab intact with hiddenFromExplorer + recovery banner
        const isOpenInTab = openTabsRef.current.some(t => t.fileId === fileId);
        if (isOpenInTab) {
          setFiles(prev =>
            prev.map(f =>
              f.id === fileId
                ? {
                    ...f,
                    hiddenFromExplorer: true,
                    externalChange: {
                      eventType: 'deleted',
                      message:
                        'This file was deleted from the Explorer. You can Save As a copy or close this tab.',
                    },
                  }
                : f
            )
          );
        } else {
          setFiles(prev => prev.filter(f => f.id !== fileId));
        }
        notify(`Deleted ${target.path}`);
      }
    },
    [isReadOnly, canDeleteFiles, files, extensionStatus, handshakeInfo?.driveRootActive, deleteCloudItem, notify]
  );

  // Delete folder & descendants (uses H2_DELETE_FOLDER_REQ when connected)
  const handleDeleteFolder = useCallback(
    (folderPath: string, folderId?: string, folderProvider?: CloudProvider) => {
      if (isReadOnly || !canDeleteFolders) {
        notify('Folder deletion is disabled in read-only mode');
        return;
      }

      const cleanPath = folderPath.replace(/^\/+|\/+$/g, '');
      if (!cleanPath) return;

      if (extensionStatus === 'connected') {
        const matchedFolder = files.find(
          f => f.isDirectory && f.path === cleanPath && (!folderProvider || f.cloudProvider === folderProvider)
        );
        deleteCloudItem({
          provider: folderProvider || matchedFolder?.cloudProvider || cloudProvider,
          driveRoot: Boolean(matchedFolder?.driveRoot ?? handshakeInfo?.driveRootActive),
          itemType: 'folder',
          relativePath: cleanPath,
          folderId: folderId ?? matchedFolder?.folderId,
          permanent: false,
        });
      } else {
        // Offline folder delete: keep open file tabs inside the folder intact with recovery banner
        const openFileIds = new Set(
          openTabsRef.current
            .filter(t => !t.kind || t.kind === 'file')
            .map(t => t.fileId)
        );
        setFiles(prev =>
          prev.flatMap(f => {
            const isMatch = f.path === cleanPath || f.path.startsWith(`${cleanPath}/`);
            if (!isMatch) return [f];
            if (!f.isDirectory && openFileIds.has(f.id)) {
              return [
                {
                  ...f,
                  hiddenFromExplorer: true,
                  externalChange: {
                    eventType: 'deleted',
                    message:
                      'This file was deleted from the Explorer. You can Save As a copy or close this tab.',
                  },
                },
              ];
            }
            return [];
          })
        );
        notify(`Deleted folder ${cleanPath}`);
      }
    },
    [
      isReadOnly,
      canDeleteFolders,
      extensionStatus,
      handshakeInfo?.driveRootActive,
      deleteCloudItem,
      cloudProvider,
      files,
      notify,
    ]
  );

  // Rename file via H2_MOVE_FILE_REQ (or local collision check/rename when disconnected)
  const handleRenameFile = useCallback(
    (fileId: string, newPath: string) => {
      if (isReadOnly || !canMoveFiles) {
        notify('File rename/move is disabled in read-only mode');
        return;
      }
      const target = files.find(f => f.id === fileId && !f.isDirectory);
      if (!target) return;
      const cleanPath = newPath.replace(/^\/+|\/+$/g, '');
      if (!cleanPath || cleanPath === target.path) return;

      if (extensionStatus === 'connected') {
        moveCloudItem({
          itemType: 'file',
          provider: target.cloudProvider,
          targetProvider: target.cloudProvider,
          driveRoot: Boolean(target.driveRoot ?? handshakeInfo?.driveRootActive),
          relativePath: target.path,
          fileId: target.cloudFileId,
          targetRelativePath: cleanPath,
          overwrite: false,
        });
      } else {
        const collides = files.some(
          f => f.id !== fileId && f.cloudProvider === target.cloudProvider && f.path === cleanPath
        );
        if (collides) {
          setMoveConflict({
            itemType: 'file',
            provider: target.cloudProvider,
            driveRoot: Boolean(target.driveRoot),
            itemId: target.cloudFileId,
            oldRelativePath: target.path,
            targetRelativePath: cleanPath,
            suggestedRelativePath: buildUniqueSuggestion(cleanPath, 'file', target.cloudProvider),
            errorMessage: `"${cleanPath}" already exists in this workspace.`,
          });
          return;
        }
        applyLocalMove({
          itemType: 'file',
          provider: target.cloudProvider,
          oldPath: target.path,
          newPath: cleanPath,
        });
        notify(`Renamed to ${cleanPath.split('/').pop() || cleanPath}`);
      }
    },
    [
      isReadOnly,
      canMoveFiles,
      files,
      extensionStatus,
      handshakeInfo?.driveRootActive,
      moveCloudItem,
      buildUniqueSuggestion,
      applyLocalMove,
      notify,
    ]
  );

  // Rename or move folder via H2_MOVE_FOLDER_REQ
  const handleRenameFolder = useCallback(
    (folderPath: string, newFolderPath: string, folderId?: string, folderProvider?: CloudProvider) => {
      if (isReadOnly || !canMoveFolders) {
        notify('Folder rename/move is disabled in read-only mode');
        return;
      }
      const cleanOld = folderPath.replace(/^\/+|\/+$/g, '');
      const cleanNew = newFolderPath.replace(/^\/+|\/+$/g, '');
      if (!cleanOld || !cleanNew || cleanOld === cleanNew) return;
      if (cleanNew === cleanOld || cleanNew.startsWith(`${cleanOld}/`)) {
        notify('Cannot move a folder inside itself');
        return;
      }

      const matchedFolder = files.find(
        f => f.isDirectory && f.path === cleanOld && (!folderProvider || f.cloudProvider === folderProvider)
      );
      const resolvedProvider =
        folderProvider ||
        matchedFolder?.cloudProvider ||
        (selectedDrive && selectedDrive !== 'all' ? selectedDrive : cloudProvider);

      if (extensionStatus === 'connected') {
        moveCloudItem({
          itemType: 'folder',
          provider: resolvedProvider,
          targetProvider: resolvedProvider,
          driveRoot: Boolean(matchedFolder?.driveRoot ?? handshakeInfo?.driveRootActive),
          relativePath: cleanOld,
          folderId: folderId ?? matchedFolder?.folderId,
          targetRelativePath: cleanNew,
          overwrite: false,
        });
      } else {
        const collides = files.some(
          f => f.cloudProvider === resolvedProvider && f.path === cleanNew
        );
        if (collides) {
          setMoveConflict({
            itemType: 'folder',
            provider: resolvedProvider,
            driveRoot: Boolean(matchedFolder?.driveRoot),
            itemId: folderId ?? matchedFolder?.folderId,
            oldRelativePath: cleanOld,
            targetRelativePath: cleanNew,
            suggestedRelativePath: buildUniqueSuggestion(cleanNew, 'folder', resolvedProvider),
            errorMessage: `"${cleanNew}" already exists in this workspace.`,
          });
          return;
        }
        applyLocalMove({
          itemType: 'folder',
          provider: resolvedProvider,
          oldPath: cleanOld,
          newPath: cleanNew,
        });
        notify(`Moved ${cleanOld} -> ${cleanNew}`);
      }
    },
    [
      isReadOnly,
      canMoveFolders,
      files,
      selectedDrive,
      cloudProvider,
      extensionStatus,
      handshakeInfo?.driveRootActive,
      moveCloudItem,
      buildUniqueSuggestion,
      applyLocalMove,
      notify,
    ]
  );

  // Handle drag-and-drop moves in Sidebar (disallows cross-drive drops; uses same-drive native moves)
  const handleMoveItem = useCallback(
    ({
      itemType,
      sourcePath,
      targetFolderPath,
      itemId,
      sourceProvider,
      targetProvider,
    }: {
      itemType: 'file' | 'folder';
      sourcePath: string;
      targetFolderPath: string;
      itemId?: string;
      sourceProvider: CloudProvider;
      targetProvider: CloudProvider;
    }) => {
      if (isReadOnly || (itemType === 'folder' ? !canMoveFolders : !canMoveFiles)) {
        notify('Move operations are disabled in read-only mode');
        return;
      }
      if (sourceProvider && targetProvider && sourceProvider !== targetProvider) {
        notify(`Cross-drive move blocked: cannot move from ${sourceProvider} to ${targetProvider}.`);
        return;
      }

      const cleanSource = sourcePath.replace(/^\/+|\/+$/g, '');
      const cleanDestFolder = targetFolderPath.replace(/^\/+|\/+$/g, '');
      const baseName = cleanSource.split('/').pop() || cleanSource;
      const targetRelativePath = cleanDestFolder ? `${cleanDestFolder}/${baseName}` : baseName;
      if (!cleanSource || targetRelativePath === cleanSource) return;

      if (
        itemType === 'folder' &&
        (targetRelativePath === cleanSource || targetRelativePath.startsWith(`${cleanSource}/`))
      ) {
        notify('Cannot move a folder inside itself');
        return;
      }

      const sourceItem = files.find(
        f =>
          Boolean(f.isDirectory) === (itemType === 'folder') &&
          f.path === cleanSource &&
          (!sourceProvider || f.cloudProvider === sourceProvider)
      );
      const effectiveProvider = sourceProvider || sourceItem?.cloudProvider || cloudProvider;

      if (extensionStatus === 'connected') {
        moveCloudItem({
          itemType,
          provider: effectiveProvider,
          targetProvider: effectiveProvider,
          driveRoot: Boolean(sourceItem?.driveRoot ?? handshakeInfo?.driveRootActive),
          relativePath: cleanSource,
          fileId: itemType === 'file' ? itemId ?? sourceItem?.cloudFileId : undefined,
          folderId: itemType === 'folder' ? itemId ?? sourceItem?.folderId : undefined,
          targetRelativePath,
          overwrite: false,
        });
      } else {
        const collides = files.some(
          f => f.cloudProvider === effectiveProvider && f.path === targetRelativePath
        );
        if (collides) {
          setMoveConflict({
            itemType,
            provider: effectiveProvider,
            driveRoot: Boolean(sourceItem?.driveRoot),
            itemId: itemId ?? (itemType === 'folder' ? sourceItem?.folderId : sourceItem?.cloudFileId),
            oldRelativePath: cleanSource,
            targetRelativePath,
            suggestedRelativePath: buildUniqueSuggestion(
              targetRelativePath,
              itemType,
              effectiveProvider
            ),
            errorMessage: `"${targetRelativePath}" already exists in this workspace.`,
          });
          return;
        }
        applyLocalMove({
          itemType,
          provider: effectiveProvider,
          oldPath: cleanSource,
          newPath: targetRelativePath,
        });
        notify(`Moved ${cleanSource} -> ${targetRelativePath}`);
      }
    },
    [
      isReadOnly,
      canMoveFolders,
      canMoveFiles,
      files,
      cloudProvider,
      extensionStatus,
      handshakeInfo?.driveRootActive,
      moveCloudItem,
      buildUniqueSuggestion,
      applyLocalMove,
      notify,
    ]
  );

  // Conflict resolution: retry with overwrite: true
  const handleResolveMoveConflictOverwrite = useCallback(() => {
    if (!moveConflict) return;
    const conflict = moveConflict;
    setMoveConflict(null);

    if (extensionStatus === 'connected') {
      moveCloudItem({
        itemType: conflict.itemType,
        provider: conflict.provider,
        targetProvider: conflict.provider,
        driveRoot: conflict.driveRoot,
        relativePath: conflict.oldRelativePath,
        fileId: conflict.itemType === 'file' ? conflict.itemId : undefined,
        folderId: conflict.itemType === 'folder' ? conflict.itemId : undefined,
        targetRelativePath: conflict.targetRelativePath,
        overwrite: true,
      });
    } else {
      applyLocalMove({
        itemType: conflict.itemType,
        provider: conflict.provider,
        oldPath: conflict.oldRelativePath,
        newPath: conflict.targetRelativePath,
      });
      notify(`Overwrote ${conflict.targetRelativePath}`);
    }
  }, [moveConflict, extensionStatus, moveCloudItem, applyLocalMove, notify]);

  // Conflict resolution: move using renamed suggestion
  const handleResolveMoveConflictRename = useCallback(
    (newRelativePath: string) => {
      if (!moveConflict) return;
      const conflict = moveConflict;
      const cleanNew = newRelativePath.replace(/^\/+|\/+$/g, '');
      if (!cleanNew || cleanNew === conflict.oldRelativePath) {
        setMoveConflict(null);
        return;
      }

      if (extensionStatus === 'connected') {
        setMoveConflict(null);
        moveCloudItem({
          itemType: conflict.itemType,
          provider: conflict.provider,
          targetProvider: conflict.provider,
          driveRoot: conflict.driveRoot,
          relativePath: conflict.oldRelativePath,
          fileId: conflict.itemType === 'file' ? conflict.itemId : undefined,
          folderId: conflict.itemType === 'folder' ? conflict.itemId : undefined,
          targetRelativePath: cleanNew,
          overwrite: false,
        });
      } else {
        const collides = files.some(
          f => f.cloudProvider === conflict.provider && f.path === cleanNew
        );
        if (collides) {
          setMoveConflict({
            ...conflict,
            targetRelativePath: cleanNew,
            suggestedRelativePath: buildUniqueSuggestion(cleanNew, conflict.itemType, conflict.provider),
            errorMessage: `"${cleanNew}" also already exists.`,
          });
          return;
        }
        setMoveConflict(null);
        applyLocalMove({
          itemType: conflict.itemType,
          provider: conflict.provider,
          oldPath: conflict.oldRelativePath,
          newPath: cleanNew,
        });
        notify(`Moved ${conflict.oldRelativePath} -> ${cleanNew}`);
      }
    },
    [moveConflict, extensionStatus, moveCloudItem, files, buildUniqueSuggestion, applyLocalMove, notify]
  );

  // Upload files from local disk
  const handleUploadFiles = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (isReadOnly || !canCreateFiles) {
        notify('File uploads are disabled in read-only mode');
        return;
      }
      const fileList = e.target.files;
      if (!fileList || fileList.length === 0) return;

      const targetProvider =
        selectedDrive && selectedDrive !== 'all' ? selectedDrive : cloudProvider;

      Array.from(fileList).forEach(f => {
        const isImg = f.type.startsWith('image/') && !f.type.includes('svg');
        const isVid = f.type.startsWith('video/');
        const isAud = f.type.startsWith('audio/') || isAudioFile(f.name, f.type);
        const isPdf = isPdfFile(f.name, f.type);
        const isBinaryUpload = isImg || isVid || isAud || isPdf || isKnownBinaryExtension(f.name);
        const resolvedMime = f.type || inferMimeType(f.name);
        const targetPath = `uploads/${f.name}`;

        if (isBinaryUpload) {
          const reader = new FileReader();
          reader.onload = evt => {
            const dataUrl = (evt.target?.result as string) || '';
            const commaIdx = dataUrl.indexOf(',');
            const base64Content = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
            const newFile: CloudFile = {
              id: `upload-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: f.name,
              path: targetPath,
              parentRelativePath: 'uploads',
              content: base64Content,
              contentLoaded: true,
              driveRoot: Boolean(handshakeInfo?.driveRootActive),
              isBinary: true,
              contentType: 'binary',
              encoding: 'base64',
              binaryUrl: dataUrl,
              mimeType: resolvedMime,
              size: f.size,
              cloudProvider: targetProvider,
              lastModified: new Date().toLocaleTimeString(),
              isDirty: true,
            };
            setFiles(prev => [...prev, newFile]);
            setOpenTabs(prev => [
              ...prev,
              { fileId: newFile.id, path: newFile.path, title: newFile.name, previewMode: 'code' },
            ]);
            setActiveTabId(newFile.id);
          };
          reader.readAsDataURL(f);
        } else {
          const reader = new FileReader();
          reader.onload = evt => {
            const text = (evt.target?.result as string) || '';
            const newFile: CloudFile = {
              id: `upload-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: f.name,
              path: targetPath,
              parentRelativePath: 'uploads',
              content: text,
              contentLoaded: true,
              driveRoot: Boolean(handshakeInfo?.driveRootActive),
              contentType: 'text',
              encoding: 'utf-8',
              mimeType: resolvedMime,
              size: f.size,
              cloudProvider: targetProvider,
              lastModified: new Date().toLocaleTimeString(),
              isDirty: true,
            };
            setFiles(prev => [...prev, newFile]);
            setOpenTabs(prev => [
              ...prev,
              { fileId: newFile.id, path: newFile.path, title: newFile.name, previewMode: 'split' },
            ]);
            setActiveTabId(newFile.id);
          };
          reader.readAsText(f);
        }
      });

      notify(`Imported ${fileList.length} files`);
      e.target.value = '';
    },
    [isReadOnly, canCreateFiles, selectedDrive, cloudProvider, handshakeInfo?.driveRootActive, notify]
  );

  const openQuickOpen = useCallback(() => {
    setPaletteInitialMode('files');
    setIsPaletteOpen(true);
  }, []);

  const openCommandPalette = useCallback(() => {
    setPaletteInitialMode('commands');
    setIsPaletteOpen(true);
  }, []);

  const triggerSidebarFolderAction = useCallback(
    (action: 'collapse' | 'expand-lazy' | 'expand-full') => {
      updateSettings({ sidebarOpen: true });
      setFolderActionSignal({ action, nonce: Date.now() + Math.random() });
    },
    [updateSettings]
  );

  // Active shortcut dispatch table derived from system defaults + user customShortcuts overrides
  const shortcutDispatchTable = useMemo(
    () => buildActiveDispatchTable(settings.customShortcuts),
    [settings.customShortcuts]
  );

  const clearPendingChord = useCallback(() => {
    if (chordTimerRef.current !== null) {
      window.clearTimeout(chordTimerRef.current);
      chordTimerRef.current = null;
    }
    pendingChordRef.current = null;
    setPendingChord(null);
  }, []);

  // Central command executor invoked by both single-key shortcuts and two-key chords
  const executeShortcutCommand = useCallback(
    (commandId: ShortcutCommandId) => {
      switch (commandId) {
        case 'file.newText':
        case 'file.newTab':
          handleNewTextFile();
          break;
        case 'file.newMarkdown':
          handleNewMarkdownFile();
          break;
        case 'file.closeTab':
          if (activeTabId) handleCloseTab(activeTabId);
          break;
        case 'file.closeAllTabs':
          handleCloseAllTabs();
          break;
        case 'file.undoCloseTab':
          handleUndoCloseTab();
          break;
        case 'file.open':
          setIsOpenFileModalOpen(true);
          break;
        case 'file.quickOpen':
          openQuickOpen();
          break;
        case 'file.openDrive.pcloud':
          handleOpenDriveFromMenu('pcloud');
          break;
        case 'file.openDrive.gdrive':
          handleOpenDriveFromMenu('gdrive');
          break;
        case 'file.openDrive.dropbox':
          handleOpenDriveFromMenu('dropbox');
          break;
        case 'file.openDrive.local':
          handleOpenDriveFromMenu('local');
          break;
        case 'file.save':
          handleSaveCurrent();
          break;
        case 'file.saveAs':
          handleOpenSaveAs();
          break;
        case 'file.saveAll':
          handleSaveAll();
          break;
        case 'edit.undo':
          void handleEditAction('undo');
          break;
        case 'edit.redo':
          void handleEditAction('redo');
          break;
        case 'edit.cut':
          void handleEditAction('cut');
          break;
        case 'edit.copy':
          void handleEditAction('copy');
          break;
        case 'edit.paste':
          void handleEditAction('paste');
          break;
        case 'edit.selectAll':
          void handleEditAction('selectAll');
          break;
        case 'edit.invertSelection':
          void handleEditAction('invertSelection');
          break;
        case 'edit.preferences':
          handleOpenPreferences();
          break;
        case 'view.refresh':
          handleViewRefresh();
          break;
        case 'view.toggleSidebar':
          updateSettings({ sidebarOpen: !isSidebarOpen });
          break;
        case 'view.searchWorkspace':
          setIsSearchOpen(true);
          break;
        case 'view.toggleWordWrap':
          updateSettings({ wordWrap: !wordWrap });
          break;
        case 'view.toggleMinimap':
          updateSettings({ minimap: !minimap });
          break;
        case 'view.systemShortcuts':
          handleOpenSystemShortcuts();
          break;
        case 'view.customShortcuts':
          handleOpenCustomShortcuts();
          break;
        case 'view.commandPalette':
          openCommandPalette();
          break;
        case 'go.nextTab':
          handleNextTab();
          break;
        case 'go.previousTab':
          handlePreviousTab();
          break;
        case 'go.moveLineDown':
          handleMoveLineDown();
          break;
        case 'go.moveLineUp':
          handleMoveLineUp();
          break;
        case 'go.goToLine':
          handleGoToLine();
          break;
        case 'bridge.status':
          handleOpenBridgeStatus();
          break;
        case 'bridge.interactionsLog':
          handleOpenBridgeDebugger();
          break;
        case 'help.bridgeDocs':
          setIsShortcutsOpen(true);
          break;
        case 'help.about':
          setIsAboutOpen(true);
          break;
      }
    },
    [
      handleNewTextFile,
      handleNewMarkdownFile,
      activeTabId,
      handleCloseTab,
      handleCloseAllTabs,
      handleUndoCloseTab,
      openQuickOpen,
      handleOpenDriveFromMenu,
      handleSaveCurrent,
      handleOpenSaveAs,
      handleSaveAll,
      handleEditAction,
      handleOpenPreferences,
      handleViewRefresh,
      updateSettings,
      isSidebarOpen,
      wordWrap,
      minimap,
      handleOpenSystemShortcuts,
      handleOpenCustomShortcuts,
      openCommandPalette,
      handleNextTab,
      handlePreviousTab,
      handleMoveLineDown,
      handleMoveLineUp,
      handleGoToLine,
      handleOpenBridgeStatus,
      handleOpenBridgeDebugger,
    ]
  );

  // Global capture-phase shortcut & two-key chord engine (runs before Monaco receives key events)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const hasBlockingModal = Boolean(
        isPaletteOpen ||
          isOpenFileModalOpen ||
          isSearchOpen ||
          isShortcutsOpen ||
          isAboutOpen ||
          isExportPrefsOpen ||
          isImportPrefsOpen ||
          saveAsTargetFileId ||
          pendingCloseRequest ||
          isRecordingShortcut
      );

      if (hasBlockingModal) {
        if (pendingChordRef.current) clearPendingChord();
        return;
      }

      // While the Go menu is open (activated via Alt+G), support Escape, ArrowUp/Down/Enter navigation, and 'G' -> Go to line
      if (openTopMenuRef.current === 'go') {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          clearPendingChord();
          setOpenTopMenu(null);
          return;
        }

        if (
          !e.ctrlKey &&
          !e.altKey &&
          !e.metaKey &&
          !e.shiftKey &&
          (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter')
        ) {
          // Clear any active Alt+G chord status indicator silently and let MenuBar navigate/activate the Go menu
          if (pendingChordRef.current?.prefix === 'Alt+G') {
            clearPendingChord();
          }
          return;
        }
      }

      // If waiting for the second key of a two-step chord (e.g. Alt+T -> C, Alt+G -> G), capture it cleanly
      if (pendingChordRef.current) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          clearPendingChord();
          if (openTopMenuRef.current === 'go') setOpenTopMenu(null);
          return;
        }

        const secondStep = formatKeyEventStep(e);
        if (!secondStep) {
          // Ignore lone modifier presses (e.g. releasing/re-pressing Alt mid-chord)
          return;
        }

        e.preventDefault();
        e.stopPropagation();

        const activePrefix = pendingChordRef.current.prefix;
        const candidates = shortcutDispatchTable.chordPrefixes.get(activePrefix) || [];
        const matched = candidates.find(entry =>
          matchesChordSecondStep(secondStep, entry.steps[1], activePrefix)
        );
        clearPendingChord();
        if (openTopMenuRef.current) {
          setOpenTopMenu(null);
        }

        if (matched) {
          executeShortcutCommand(matched.commandId);
        } else if (activePrefix === 'Alt+G') {
          const directSingle = shortcutDispatchTable.singleBindings.get(secondStep);
          if (directSingle) {
            executeShortcutCommand(directSingle.commandId);
          } else {
            notify(`Unknown shortcut chord: ${activePrefix} ${secondStep}`);
          }
        } else {
          notify(`Unknown shortcut chord: ${activePrefix} ${secondStep}`);
        }
        return;
      }

      // If the Go menu is still open after the 2s chord banner expired, pressing plain 'G' still runs Go to line
      if (
        openTopMenuRef.current === 'go' &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !e.shiftKey &&
        e.code === 'KeyG'
      ) {
        e.preventDefault();
        e.stopPropagation();
        setOpenTopMenu(null);
        handleGoToLine();
        return;
      }

      const step = formatKeyEventStep(e);
      if (!step) {
        return;
      }

      // Check two-key chord prefixes first (e.g. Alt+N, Alt+T, Alt+O, Alt+E, Alt+V, Alt+G, Alt+B, Alt+H)
      const chordMatches = shortcutDispatchTable.chordPrefixes.get(step);
      if (chordMatches && chordMatches.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        // Alt+G activates the Go dropdown menu in addition to accepting the Alt+G G chord
        if (step === 'Alt+G') {
          setOpenTopMenu('go');
        } else if (openTopMenuRef.current) {
          setOpenTopMenu(null);
        }
        const nextKeys = Array.from(new Set(chordMatches.map(m => m.steps[1])));
        const chordState = { prefix: step, nextKeys };
        pendingChordRef.current = chordState;
        setPendingChord(chordState);
        if (chordTimerRef.current !== null) {
          window.clearTimeout(chordTimerRef.current);
        }
        chordTimerRef.current = window.setTimeout(() => {
          clearPendingChord();
        }, 2000);
        return;
      }

      // Always allow Alt+G to toggle the Go menu even if the user remapped Go to line to another shortcut
      if (step === 'Alt+G') {
        e.preventDefault();
        e.stopPropagation();
        setOpenTopMenu(prev => (prev === 'go' ? null : 'go'));
        return;
      }

      // Check single-step shortcuts (e.g. Alt+Down, Alt+Up, Ctrl+Shift+Down/Up, Alt+S, Ctrl+P, F1)
      const singleMatch = shortcutDispatchTable.singleBindings.get(step);
      if (singleMatch) {
        e.preventDefault();
        e.stopPropagation();
        if (openTopMenuRef.current) {
          setOpenTopMenu(null);
        }
        executeShortcutCommand(singleMatch.commandId);
        return;
      }

      // Escape closes active virtual utility tabs (only when no top-level menu is open)
      if (
        e.key === 'Escape' &&
        !openTopMenuRef.current &&
        (activeTabId === BRIDGE_STATUS_TAB_ID ||
          activeTabId === BRIDGE_DEBUGGER_TAB_ID ||
          activeTabId === PREFERENCES_TAB_ID ||
          activeTabId === SYSTEM_SHORTCUTS_TAB_ID ||
          activeTabId === CUSTOM_SHORTCUTS_TAB_ID)
      ) {
        e.preventDefault();
        handleCloseTab(activeTabId);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
    };
  }, [
    shortcutDispatchTable,
    executeShortcutCommand,
    clearPendingChord,
    handleGoToLine,
    activeTabId,
    handleCloseTab,
    notify,
    isPaletteOpen,
    isOpenFileModalOpen,
    isSearchOpen,
    isShortcutsOpen,
    isAboutOpen,
    isExportPrefsOpen,
    isImportPrefsOpen,
    saveAsTargetFileId,
    pendingCloseRequest,
    isRecordingShortcut,
  ]);

  // Clean up chord timer on unmount
  useEffect(() => {
    return () => {
      if (chordTimerRef.current !== null) {
        window.clearTimeout(chordTimerRef.current);
      }
    };
  }, []);

  // Unified IDE Command list for Command Palette (Ctrl+Shift+P / F1 / >)
  const ideCommands = useMemo<IdeCommand[]>(() => {
    const sc = (id: ShortcutCommandId) =>
      getEffectivePrimaryShortcut(id, settings.customShortcuts) || undefined;
    return [
      {
        id: 'file.newText',
        category: 'File',
        label: 'New Text file',
        shortcut: sc('file.newText'),
        action: handleNewTextFile,
      },
      {
        id: 'file.newMarkdown',
        category: 'File',
        label: 'New Markdown file',
        shortcut: sc('file.newMarkdown'),
        action: handleNewMarkdownFile,
      },
      {
        id: 'file.newTab',
        category: 'File',
        label: 'New tab',
        shortcut: sc('file.newTab'),
        action: handleNewTextFile,
      },
      {
        id: 'file.closeTab',
        category: 'File',
        label: 'Close tab',
        shortcut: sc('file.closeTab'),
        disabled: !activeTabId,
        action: () => activeTabId && handleCloseTab(activeTabId),
      },
      {
        id: 'file.closeAllTabs',
        category: 'File',
        label: 'Close all tabs',
        shortcut: sc('file.closeAllTabs'),
        disabled: openTabs.length === 0,
        action: handleCloseAllTabs,
      },
      {
        id: 'file.undoCloseTab',
        category: 'File',
        label: 'Undo close tab',
        shortcut: sc('file.undoCloseTab'),
        disabled: closedTabsCount === 0,
        action: handleUndoCloseTab,
      },
      {
        id: 'file.open',
        category: 'File',
        label: 'Open...',
        shortcut: sc('file.open'),
        action: () => setIsOpenFileModalOpen(true),
      },
      {
        id: 'file.quickOpen',
        category: 'File',
        label: 'Quick Open...',
        shortcut: sc('file.quickOpen'),
        action: openQuickOpen,
      },
      {
        id: 'file.openDrive.pcloud',
        category: 'File',
        label: 'Open Drive: pCloud',
        shortcut: sc('file.openDrive.pcloud'),
        action: () => handleOpenDriveFromMenu('pcloud'),
      },
      {
        id: 'file.openDrive.gdrive',
        category: 'File',
        label: 'Open Drive: Google Drive',
        shortcut: sc('file.openDrive.gdrive'),
        action: () => handleOpenDriveFromMenu('gdrive'),
      },
      {
        id: 'file.openDrive.dropbox',
        category: 'File',
        label: 'Open Drive: Dropbox',
        shortcut: sc('file.openDrive.dropbox'),
        action: () => handleOpenDriveFromMenu('dropbox'),
      },
      {
        id: 'file.openDrive.local',
        category: 'File',
        label: 'Open Drive: Local',
        shortcut: sc('file.openDrive.local'),
        action: () => handleOpenDriveFromMenu('local'),
      },
      {
        id: 'file.save',
        category: 'File',
        label: 'Save Active File',
        shortcut: sc('file.save'),
        disabled:
          !activeFile ||
          activeFile.isLoadingContent ||
          activeFile.contentLoaded === false ||
          isSaving ||
          (!activeFile.isUntitled && (isReadOnly || !canSave)),
        action: () => handleSaveCurrent(),
      },
      {
        id: 'file.saveAs',
        category: 'File',
        label: 'Save As...',
        shortcut: sc('file.saveAs'),
        disabled:
          !activeFile ||
          activeFile.isLoadingContent ||
          activeFile.contentLoaded === false ||
          isSaving,
        action: () => handleOpenSaveAs(),
      },
      {
        id: 'file.saveAll',
        category: 'File',
        label: `Save All Modified Files${dirtyFilesCount > 0 ? ` (${dirtyFilesCount})` : ''}`,
        shortcut: sc('file.saveAll'),
        disabled: dirtyFilesCount === 0 || isSaving || isReadOnly || !canSave,
        action: handleSaveAll,
      },
      {
        id: 'edit.invertSelection',
        category: 'Edit',
        label: 'Invert Selection',
        shortcut: sc('edit.invertSelection'),
        disabled: !hasActiveTextEditor,
        action: () => void handleEditAction('invertSelection'),
      },
      {
        id: 'edit.preferences',
        category: 'Edit',
        label: 'Open Preferences',
        shortcut: sc('edit.preferences'),
        action: handleOpenPreferences,
      },
      {
        id: 'view.refresh',
        category: 'View',
        label: 'Refresh Workspace & Active File',
        shortcut: sc('view.refresh'),
        disabled: extensionStatus !== 'connected',
        action: handleViewRefresh,
      },
      {
        id: 'view.toggleSidebar',
        category: 'View',
        label: 'Toggle Primary Side Bar',
        shortcut: sc('view.toggleSidebar'),
        active: isSidebarOpen,
        action: () => updateSettings({ sidebarOpen: !isSidebarOpen }),
      },
      {
        id: 'view.searchWorkspace',
        category: 'View',
        label: 'Search Workspace...',
        shortcut: sc('view.searchWorkspace'),
        action: () => setIsSearchOpen(true),
      },
      {
        id: 'view.toggleWordWrap',
        category: 'View',
        label: 'Toggle Word Wrap',
        shortcut: sc('view.toggleWordWrap'),
        active: wordWrap,
        action: () => updateSettings({ wordWrap: !wordWrap }),
      },
      {
        id: 'view.toggleMinimap',
        category: 'View',
        label: 'Toggle Code Minimap',
        shortcut: sc('view.toggleMinimap'),
        active: minimap,
        action: () => updateSettings({ minimap: !minimap }),
      },
      {
        id: 'view.systemShortcuts',
        category: 'View',
        label: 'Shortcuts: System shortcuts',
        shortcut: sc('view.systemShortcuts'),
        action: handleOpenSystemShortcuts,
      },
      {
        id: 'view.customShortcuts',
        category: 'View',
        label: 'Shortcuts: Custom shortcuts',
        shortcut: sc('view.customShortcuts'),
        action: handleOpenCustomShortcuts,
      },
      {
        id: 'view.expandFoldersLazy',
        category: 'View',
        label: 'Expand All Folders - Lazy (Loaded Only)',
        action: () => triggerSidebarFolderAction('expand-lazy'),
      },
      {
        id: 'view.expandFoldersFull',
        category: 'View',
        label: 'Expand All Folders - Full (Load Nested)',
        action: () => triggerSidebarFolderAction('expand-full'),
      },
      {
        id: 'view.collapseFolders',
        category: 'View',
        label: 'Collapse All Folders',
        action: () => triggerSidebarFolderAction('collapse'),
      },
      {
        id: 'go.nextTab',
        category: 'Go',
        label: 'Next tab',
        shortcut: sc('go.nextTab'),
        disabled: openTabs.length <= 1,
        action: handleNextTab,
      },
      {
        id: 'go.previousTab',
        category: 'Go',
        label: 'Previous tab',
        shortcut: sc('go.previousTab'),
        disabled: openTabs.length <= 1,
        action: handlePreviousTab,
      },
      {
        id: 'go.moveLineDown',
        category: 'Go',
        label: 'Move line down',
        shortcut: sc('go.moveLineDown'),
        disabled: !hasActiveTextEditor || isReadOnly,
        action: handleMoveLineDown,
      },
      {
        id: 'go.moveLineUp',
        category: 'Go',
        label: 'Move line up',
        shortcut: sc('go.moveLineUp'),
        disabled: !hasActiveTextEditor || isReadOnly,
        action: handleMoveLineUp,
      },
      {
        id: 'go.goToLine',
        category: 'Go',
        label: 'Go to line',
        shortcut: sc('go.goToLine'),
        disabled: !hasActiveTextEditor,
        action: handleGoToLine,
      },
      {
        id: 'bridge.status',
        category: 'Bridge',
        label: 'Open Extension Bridge Status',
        shortcut: sc('bridge.status'),
        action: handleOpenBridgeStatus,
      },
      {
        id: 'bridge.interactionsLog',
        category: 'Bridge',
        label: 'Show Interactions Log',
        shortcut: sc('bridge.interactionsLog'),
        action: handleOpenBridgeDebugger,
      },
      {
        id: 'bridge.connect',
        category: 'Bridge',
        label: 'Connect to Clockie H2 Bridge',
        disabled: extensionStatus === 'connected',
        action: () => startBridge(),
      },
      {
        id: 'bridge.disconnect',
        category: 'Bridge',
        label: 'Disconnect Bridge Session',
        disabled: extensionStatus === 'disconnected',
        action: stopBridge,
      },
      {
        id: 'preferences.lightMode',
        category: 'Preferences',
        label: 'Switch Color Theme to Light Mode',
        active: settings.colorMode === 'light',
        action: () => {
          setColorMode('light');
          notify('Switched to Light mode');
        },
      },
      {
        id: 'preferences.darkMode',
        category: 'Preferences',
        label: 'Switch Color Theme to Dark Mode',
        active: settings.colorMode === 'dark',
        action: () => {
          setColorMode('dark');
          notify('Switched to Dark mode');
        },
      },
      {
        id: 'preferences.exportJson',
        category: 'Preferences',
        label: 'Export Preferences to JSON...',
        action: () => setIsExportPrefsOpen(true),
      },
      {
        id: 'preferences.importJson',
        category: 'Preferences',
        label: 'Import Preferences from JSON...',
        action: () => setIsImportPrefsOpen(true),
      },
      {
        id: 'preferences.reset',
        category: 'Preferences',
        label: 'Reset Preferences to Defaults',
        action: () => {
          resetSettings();
          notify('Preferences reset to defaults');
        },
      },
      {
        id: 'help.bridgeDocs',
        category: 'Help',
        label: 'Bridge Documentation',
        shortcut: sc('help.bridgeDocs'),
        action: () => setIsShortcutsOpen(true),
      },
      {
        id: 'help.about',
        category: 'Help',
        label: 'About Monarch IDE',
        shortcut: sc('help.about'),
        action: () => setIsAboutOpen(true),
      },
    ];
  }, [
    settings.customShortcuts,
    settings.colorMode,
    handleNewTextFile,
    handleNewMarkdownFile,
    activeTabId,
    handleCloseTab,
    openTabs.length,
    handleCloseAllTabs,
    closedTabsCount,
    handleUndoCloseTab,
    openQuickOpen,
    handleOpenDriveFromMenu,
    activeFile,
    isSaving,
    isReadOnly,
    canSave,
    handleSaveCurrent,
    handleOpenSaveAs,
    dirtyFilesCount,
    handleSaveAll,
    hasActiveTextEditor,
    handleEditAction,
    handleOpenPreferences,
    extensionStatus,
    handleViewRefresh,
    isSidebarOpen,
    updateSettings,
    wordWrap,
    minimap,
    handleOpenSystemShortcuts,
    handleOpenCustomShortcuts,
    triggerSidebarFolderAction,
    handleNextTab,
    handlePreviousTab,
    handleMoveLineDown,
    handleMoveLineUp,
    handleGoToLine,
    handleOpenBridgeStatus,
    handleOpenBridgeDebugger,
    startBridge,
    stopBridge,
    setColorMode,
    notify,
    resetSettings,
  ]);

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-50 dark:bg-[#18181b] text-slate-900 dark:text-zinc-200 select-auto overflow-hidden">
      {/* Always-Visible Standardised Main Menu Bar + Centered Command Palette Bar */}
      <MenuBar
        workspaceName={workspaceName}
        hasActiveFile={Boolean(activeFile)}
        hasActiveTextEditor={hasActiveTextEditor}
        hasActiveTab={Boolean(activeTabId)}
        openTabsCount={openTabs.length}
        closedTabsCount={closedTabsCount}
        isActiveFileUntitled={Boolean(activeFile?.isUntitled)}
        isActiveFileLoaded={Boolean(activeFile && activeFile.contentLoaded !== false && !activeFile.isLoadingContent)}
        dirtyFilesCount={dirtyFilesCount}
        isSaving={isSaving}
        isReadOnly={isReadOnly}
        canSave={canSave}
        isBridgeConnected={extensionStatus === 'connected'}
        drives={handshakeInfo?.drives}
        sidebarOpen={isSidebarOpen}
        wordWrap={wordWrap}
        minimap={minimap}
        customShortcuts={settings.customShortcuts}
        openMenu={openTopMenu}
        onOpenMenuChange={setOpenTopMenu}
        onOpenCommandPalette={openCommandPalette}
        onNewTextFile={handleNewTextFile}
        onNewMarkdownFile={handleNewMarkdownFile}
        onNewTab={handleNewTextFile}
        onCloseActiveTab={() => {
          if (activeTabId) handleCloseTab(activeTabId);
        }}
        onCloseAllTabs={handleCloseAllTabs}
        onUndoCloseTab={handleUndoCloseTab}
        onOpenCloudFileModal={() => setIsOpenFileModalOpen(true)}
        onOpenQuickOpen={openQuickOpen}
        onOpenDrive={handleOpenDriveFromMenu}
        onSaveCurrent={() => handleSaveCurrent()}
        onSaveAs={() => handleOpenSaveAs()}
        onSaveAll={handleSaveAll}
        onEditAction={action => void handleEditAction(action)}
        onOpenPreferences={handleOpenPreferences}
        onRefreshView={handleViewRefresh}
        onToggleSidebar={() => updateSettings({ sidebarOpen: !isSidebarOpen })}
        onOpenSearch={() => setIsSearchOpen(true)}
        onToggleWordWrap={() => updateSettings({ wordWrap: !wordWrap })}
        onToggleMinimap={() => updateSettings({ minimap: !minimap })}
        onOpenSystemShortcuts={handleOpenSystemShortcuts}
        onOpenCustomShortcuts={handleOpenCustomShortcuts}
        onNextTab={handleNextTab}
        onPreviousTab={handlePreviousTab}
        onMoveLineDown={handleMoveLineDown}
        onMoveLineUp={handleMoveLineUp}
        onGoToLine={handleGoToLine}
        onOpenBridgeStatus={handleOpenBridgeStatus}
        onOpenBridgeDebugger={handleOpenBridgeDebugger}
        onOpenBridgeDocs={() => setIsShortcutsOpen(true)}
        onOpenAbout={() => setIsAboutOpen(true)}
      />

      {/* Graceful Connection Refusal Notice */}
      {connectionError && extensionStatus !== 'connected' && (
        <div className="px-4 py-1.5 bg-red-50 dark:bg-red-950/70 border-b border-red-200 dark:border-red-500/40 text-red-900 dark:text-red-100 text-xs flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
            <span>
              <strong>H2 Bridge Notice{connectionReasonCode ? ` (${connectionReasonCode})` : ''}:</strong>{' '}
              {connectionError}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => startBridge()}
              className="px-2.5 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium transition"
            >
              Retry Connect
            </button>
            <button
              onClick={dismissConnectionError}
              className="p-0.5 hover:bg-red-100 dark:hover:bg-red-900/60 rounded text-red-700 dark:text-red-300"
              title="Dismiss notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace: Resizable Sidebar + Splitter + Editor */}
      <div className="flex-1 flex overflow-hidden">
        {isSidebarOpen && (
          <>
            <div className="w-[var(--monarch-sidebar-width,260px)] h-full shrink-0 overflow-hidden">
              <Sidebar
                files={files}
                activeFileId={activeTabId}
                selectedFolder={selectedFolder}
                cloudProvider={cloudProvider}
                workspaceName={workspaceName}
                isConnected={extensionStatus === 'connected'}
                isReadOnly={isReadOnly}
                canCreateFiles={canCreateFiles}
                canCreateFolders={canCreateFolders}
                canDeleteFiles={canDeleteFiles}
                canDeleteFolders={canDeleteFolders}
                canMoveFiles={canMoveFiles}
                canMoveFolders={canMoveFolders}
                defaultFoldersExpanded={settings.sidebarDefaultFoldersExpanded}
                folderActionSignal={folderActionSignal}
                navigateToFolderSignal={navigateToFolderSignal}
                moveConflict={moveConflict}
                drives={handshakeInfo?.drives}
                selectedDrive={selectedDrive}
                launchedScope={handshakeInfo?.launchedScope}
                driveRootActive={handshakeInfo?.driveRootActive}
                onSelectDrive={handleSelectDrive}
                onReturnToLaunchedScope={handleReturnToLaunchedScope}
                onRefreshTree={handleRefreshTree}
                onExpandFolder={handleExpandFolder}
                onSelectFile={handleSelectFile}
                onSelectFolder={setSelectedFolder}
                onCreateFile={handleCreateFile}
                onCreateFolder={handleCreateFolder}
                onDeleteFile={handleDeleteFile}
                onDeleteFolder={handleDeleteFolder}
                onRenameFile={handleRenameFile}
                onRenameFolder={handleRenameFolder}
                onMoveItem={handleMoveItem}
                onResolveMoveConflictOverwrite={handleResolveMoveConflictOverwrite}
                onResolveMoveConflictRename={handleResolveMoveConflictRename}
                onDismissMoveConflict={() => setMoveConflict(null)}
                onCrossDriveDropBlocked={(sourceProvider, targetProvider) => {
                  notify(
                    `Cross-drive move blocked: cannot move items from ${sourceProvider} to ${targetProvider}.`
                  );
                }}
                onUploadFiles={handleUploadFiles}
              />
            </div>

            {/* Resizable Vertical Splitter Divider */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize primary sidebar"
              onMouseDown={handleSidebarResizeMouseDown}
              onDoubleClick={() => {
                updateSettings({ sidebarWidth: 260 });
                notify('Sidebar width reset to 260 px');
              }}
              title="Drag to resize sidebar (double-click to reset)"
              className={`w-1 h-full shrink-0 cursor-col-resize transition-colors border-r border-slate-200 dark:border-zinc-800 ${
                isResizingSidebar
                  ? 'bg-blue-600 border-blue-600'
                  : 'bg-slate-100 dark:bg-[#1b1b1e] hover:bg-blue-500/80 dark:hover:bg-blue-500/80'
              }`}
            />
          </>
        )}

        {/* Center Editor Container */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-white dark:bg-[#18181b]">
          <TabsBar
            openTabs={openTabs}
            activeTabId={activeTabId}
            files={files}
            closeTabShortcut={getEffectivePrimaryShortcut('file.closeTab', settings.customShortcuts)}
            onSelectTab={handleSelectTab}
            onCloseTab={handleCloseTab}
            onCloseAllTabs={handleCloseAllTabs}
            onCloseOtherTabs={handleCloseOtherTabs}
            onSetPreviewMode={handleSetPreviewMode}
          />

          <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
            <div className="flex-1 min-h-0 overflow-hidden">
              <EditorArea
                activeFile={activeFile}
                activeTab={activeTab}
                activeTheme={activeTheme}
                wordWrap={wordWrap}
                minimap={minimap}
                fontSize={settings.fontSize}
                tabSize={settings.tabSize}
                isReadOnly={isReadOnly}
                isBridgeConnected={extensionStatus === 'connected'}
                isConnectingBridge={extensionStatus === 'connecting'}
                bridgeStatusView={
                  <ExtensionBridgeStatusPage
                    sessionId={sessionId}
                    extensionStatus={extensionStatus}
                    handshakeInfo={handshakeInfo}
                    connectionError={connectionError}
                    connectionReasonCode={connectionReasonCode}
                    messagesLog={messagesLog}
                    activeObservations={activeObservations}
                    onUnobserve={id => {
                      void unobserveCloud(id);
                    }}
                    onConnectBridge={() => startBridge()}
                    onStopBridge={stopBridge}
                    onClearLogs={clearLogs}
                    onClose={() => handleCloseTab(BRIDGE_STATUS_TAB_ID)}
                  />
                }
                bridgeDebuggerView={
                  <ExtensionDebuggerPage
                    sessionId={sessionId}
                    messagesLog={messagesLog}
                    extensionStatus={extensionStatus}
                    handshakeInfo={handshakeInfo}
                    connectionError={connectionError}
                    connectionReasonCode={connectionReasonCode}
                    onClose={() => handleCloseTab(BRIDGE_DEBUGGER_TAB_ID)}
                    onClearLogs={clearLogs}
                    onConnectBridge={() => startBridge()}
                  />
                }
                preferencesView={
                  <PreferencesPage
                    settings={settings}
                    isBridgeConnected={extensionStatus === 'connected'}
                    drives={handshakeInfo?.drives}
                    onSetColorMode={mode => {
                      setColorMode(mode);
                      notify(`Switched to ${mode === 'light' ? 'Light' : 'Dark'} mode`);
                    }}
                    onSetEditorTheme={theme => {
                      setEditorTheme(theme);
                      notify(`Editor theme: ${theme}`);
                    }}
                    onUpdateSettings={updateSettings}
                    onOpenExportPreferences={() => setIsExportPrefsOpen(true)}
                    onOpenImportPreferences={() => setIsImportPrefsOpen(true)}
                    onResetPreferences={() => {
                      resetSettings();
                      notify('Preferences reset to defaults');
                    }}
                    onClose={() => handleCloseTab(PREFERENCES_TAB_ID)}
                  />
                }
                systemShortcutsView={
                  <ShortcutsPage
                    mode="system"
                    customShortcuts={settings.customShortcuts}
                    onUpdateCustomShortcuts={next => {
                      updateSettings({ customShortcuts: next });
                      notify('Custom shortcuts updated');
                    }}
                    onSwitchMode={target =>
                      target === 'custom'
                        ? handleOpenCustomShortcuts()
                        : handleOpenSystemShortcuts()
                    }
                    onClose={() => handleCloseTab(SYSTEM_SHORTCUTS_TAB_ID)}
                  />
                }
                customShortcutsView={
                  <ShortcutsPage
                    mode="custom"
                    customShortcuts={settings.customShortcuts}
                    onUpdateCustomShortcuts={next => {
                      updateSettings({ customShortcuts: next });
                      notify('Custom shortcuts saved');
                    }}
                    onSwitchMode={target =>
                      target === 'system'
                        ? handleOpenSystemShortcuts()
                        : handleOpenCustomShortcuts()
                    }
                    onRecordingStateChange={setIsRecordingShortcut}
                    onClose={() => handleCloseTab(CUSTOM_SHORTCUTS_TAB_ID)}
                  />
                }
                newFileShortcutLabel={getEffectivePrimaryShortcut('file.newText', settings.customShortcuts)}
                quickOpenShortcutLabel={getEffectivePrimaryShortcut('file.quickOpen', settings.customShortcuts)}
                searchShortcutLabel={getEffectivePrimaryShortcut('view.searchWorkspace', settings.customShortcuts)}
                editorActionsRef={editorActionsRef}
                onLoadSampleWorkspace={handleLoadSampleWorkspace}
                onContentChange={handleContentChange}
                onSaveFile={handleSaveCurrent}
                onSaveAsFile={handleOpenSaveAs}
                onNewFile={handleNewTextFile}
                onRetryLoadFile={handleRetryLoadFile}
                onReloadFromCloud={handleReloadFromCloud}
                onOverwriteCloud={handleForceOverwriteCloud}
                onDismissExternalChange={handleDismissExternalChange}
                onCursorChange={handleCursorChange}
                onOpenQuickOpen={openQuickOpen}
                onOpenCommandPalette={openCommandPalette}
                onOpenSearch={() => setIsSearchOpen(true)}
                onOpenFile={handleSelectFile}
                files={files}
                focusTrigger={editorFocusSignal}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Status Bar */}
      <StatusBar
        activeFile={activeFile}
        activeTab={activeTab}
        cursorPos={cursorPos}
        selectionLength={selectionLength}
        tabSize={settings.tabSize}
        extensionStatus={extensionStatus}
        isReadOnly={isReadOnly}
        statusNotification={statusNotification}
        pendingChord={pendingChord}
        onOpenBridgeStatus={handleOpenBridgeStatus}
      />

      {/* Unified Quick Open (Ctrl+P) & Command Palette (Ctrl+Shift+P / F1 / >) Modal */}
      <CommandPaletteModal
        isOpen={isPaletteOpen}
        initialMode={paletteInitialMode}
        files={files}
        commands={ideCommands}
        onClose={() => setIsPaletteOpen(false)}
        onSelectFile={handleSelectFile}
      />

      {/* File -> Open Cloud File Picker Modal (Alt+O O) */}
      <OpenCloudFileModal
        isOpen={isOpenFileModalOpen}
        files={files}
        selectedFolder={selectedFolder}
        isBridgeConnected={extensionStatus === 'connected'}
        availableDrives={connectedDrives}
        defaultDrive={
          selectedDrive && selectedDrive !== 'all'
            ? selectedDrive
            : cloudProvider !== 'all' && cloudProvider !== 'Standalone'
              ? cloudProvider
              : connectedDrives[0] || 'pcloud'
        }
        listDriveEntries={listDriveEntries}
        onOpenFile={handleOpenCloudFileSelection}
        onClose={() => setIsOpenFileModalOpen(false)}
      />

      {/* Global Workspace Search (Ctrl+Shift+F) Modal */}
      <SearchWorkspaceModal
        isOpen={isSearchOpen}
        files={files}
        onClose={() => setIsSearchOpen(false)}
        onSelectFile={handleSelectFile}
      />

      {/* Bridge Documentation Modal (Help -> Bridge Documentation) */}
      <ShortcutsModal
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
        onOpenSystemShortcuts={handleOpenSystemShortcuts}
      />

      {/* About Monarch IDE Modal (Alt+H A) */}
      <AboutModal
        isOpen={isAboutOpen}
        extensionStatus={extensionStatus}
        handshakeInfo={handshakeInfo}
        onClose={() => setIsAboutOpen(false)}
      />

      {/* Export Preferences to JSON Modal (Step 1b) */}
      <PreferencesExportModal
        isOpen={isExportPrefsOpen}
        settings={settings}
        isBridgeConnected={extensionStatus === 'connected'}
        isReadOnly={isReadOnly}
        canSave={canSave}
        availableDrives={connectedDrives}
        listDriveEntries={listDriveEntries}
        saveRawCloudFile={saveRawCloudFile}
        onPersistExportOptions={updateSettings}
        onExportSuccess={notify}
        onClose={() => setIsExportPrefsOpen(false)}
      />

      {/* Import Preferences from JSON Modal (Step 1b) */}
      <PreferencesImportModal
        isOpen={isImportPrefsOpen}
        settings={settings}
        isBridgeConnected={extensionStatus === 'connected'}
        availableDrives={connectedDrives}
        listDriveEntries={listDriveEntries}
        readRawCloudFile={readRawCloudFile}
        onImportPreferences={importSettingsFromJson}
        onImportSuccess={notify}
        onClose={() => setIsImportPrefsOpen(false)}
      />
      {/* Save / Save As Cloud Destination Modal */}
      <SaveAsModal
        isOpen={Boolean(saveAsTargetFile)}
        targetFile={saveAsTargetFile}
        files={files}
        selectedFolder={selectedFolder}
        isBridgeConnected={extensionStatus === 'connected'}
        isReadOnly={isReadOnly}
        canSave={canSave}
        canCreateFolders={canCreateFolders}
        availableDrives={connectedDrives}
        defaultDrive={
          selectedDrive && selectedDrive !== 'all'
            ? selectedDrive
            : cloudProvider !== 'all' && cloudProvider !== 'Standalone'
              ? cloudProvider
              : connectedDrives[0] || 'pcloud'
        }
        listDriveEntries={listDriveEntries}
        createRawCloudFolder={createRawCloudFolder}
        onConfirmSaveToCloud={handleConfirmSaveToCloud}
        onDownloadLocalFallback={handleDownloadLocalFallback}
        onClose={() => {
          if (saveAsTargetFile) {
            pendingSaveThenCloseIdsRef.current.delete(saveAsTargetFile.id);
          }
          setSaveAsTargetFileId(null);
        }}
      />

      {/* Unsaved Changes Confirmation Modal when Closing Dirty Tabs */}
      <UnsavedChangesModal
        request={pendingCloseRequest}
        onSaveAndClose={handleUnsavedSaveAndClose}
        onDiscardAndClose={handleUnsavedDiscardAndClose}
        onCancel={() => setPendingCloseRequest(null)}
      />
    </div>
  );
}
