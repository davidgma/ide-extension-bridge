/**
 * Main Application Entry & Workspace Orchestrator for FreshFood Rocks IDE.
 *
 * Thin top-level React coordinator connecting:
 * - Clockie H2 Bridge Protocol v1.6 (`useExtensionBridge` / `H2SessionController`)
 * - Pure workspace file & tree transitions (`workspaceFileController`)
 * - Bounded tab undo-close history & sequential Save-As close queue (`TabHistoryManager`)
 * - Command Palette & shortcut dispatch registry (`commandRegistryBuilder`)
 * - Capture-phase global shortcuts & two-key chord engine (`useGlobalShortcuts`)
 * - Leak-free sidebar resizing (`useSidebarResize`), dynamic favicon (`useDynamicFavicon`),
 *   and persisted preferences (`useIdeSettings`)
 * - Declarative chrome, views, banner (`WorkspaceConnectionBanner`), and modals (`WorkspaceModalsHost`)
 *
 * Official Documentation:
 * - React: https://react.dev/reference/react
 * - Window beforeunload event: https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event
 * - FileReader API: https://developer.mozilla.org/en-US/docs/Web/API/FileReader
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
import { fileSystemService } from './services/FileSystemService';
import {
  H2_DEFAULT_MAX_PAYLOAD_BYTES,
  H2SaveFileRes,
  H2DeleteFileRes,
  H2CreateFolderRes,
  H2DeleteFolderRes,
  H2MoveFileRes,
  H2MoveFolderRes,
  H2FileChangedEvent,
  H2FolderChangedEvent,
  H2OpenTargetEvent,
  H2StatFileRes,
} from './services/H2BridgeClient';
import { ShortcutCommandId } from './data/shortcutCommands';
import { shortcutEngine } from './core/ShortcutEngine';
import { workspaceFileController, FileReadMatchMeta } from './core/WorkspaceFileController';
import { TabHistoryManager } from './core/TabHistoryManager';
import { commandRegistryBuilder, CommandRegistryContext } from './core/CommandRegistryBuilder';
import {
  useExtensionBridge,
  H2MoveErrorInfo,
  H2SaveConflictInfo,
} from './hooks/useExtensionBridge';
import { useDynamicFavicon } from './hooks/useDynamicFavicon';
import { useIdeSettings } from './hooks/useIdeSettings';
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts';
import { useSidebarResize } from './hooks/useSidebarResize';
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
import { WorkspaceConnectionBanner } from './components/WorkspaceConnectionBanner';
import { WorkspaceModalsHost } from './components/WorkspaceModalsHost';
import { SaveAsConfirmParams } from './components/SaveAsModal';
import { OpenCloudFileSelection } from './components/OpenCloudFileModal';
import { PendingTabCloseRequest } from './components/UnsavedChangesModal';

const VIRTUAL_TAB_IDS: ReadonlySet<string> = new Set([
  BRIDGE_STATUS_TAB_ID,
  BRIDGE_DEBUGGER_TAB_ID,
  PREFERENCES_TAB_ID,
  SYSTEM_SHORTCUTS_TAB_ID,
  CUSTOM_SHORTCUTS_TAB_ID,
]);

export default function App() {
  // Workspace files & active cloud provider metadata
  const [files, setFiles] = useState<CloudFile[]>([]);
  const [cloudProvider, setCloudProvider] = useState<CloudProvider>('Standalone');
  const [selectedDrive, setSelectedDrive] = useState<CloudProvider | undefined>(undefined);
  const [workspaceName, setWorkspaceName] = useState('Cloud Workspace');

  // Open editor & virtual utility tabs
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);

  // Persisted IDE preferences & Light/Dark theme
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

  // Sidebar navigation & conflict signals
  const [folderActionSignal, setFolderActionSignal] = useState<SidebarFolderActionSignal | null>(
    null
  );
  const [selectedFolder, setSelectedFolder] = useState<SelectedExplorerFolder | null>(null);
  const [navigateToFolderSignal, setNavigateToFolderSignal] =
    useState<SidebarNavigateFolderSignal | null>(null);
  const [moveConflict, setMoveConflict] = useState<SidebarMoveConflict | null>(null);

  // Editor cursor telemetry & focus trigger
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const [selectionLength, setSelectionLength] = useState(0);
  const [editorFocusSignal, setEditorFocusSignal] = useState<{
    fileId: string;
    nonce: number;
  } | null>(null);

  // Modal & menu visibility state
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [paletteInitialMode, setPaletteInitialMode] = useState<'files' | 'commands'>('files');
  const [isOpenFileModalOpen, setIsOpenFileModalOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isExportPrefsOpen, setIsExportPrefsOpen] = useState(false);
  const [isImportPrefsOpen, setIsImportPrefsOpen] = useState(false);
  const [saveAsTargetFileId, setSaveAsTargetFileId] = useState<string | null>(null);
  const [pendingCloseRequest, setPendingCloseRequest] = useState<PendingTabCloseRequest | null>(
    null
  );
  const [statusNotification, setStatusNotification] = useState<string | null>(null);
  const [closedTabsCount, setClosedTabsCount] = useState(0);
  const [isRecordingShortcut, setIsRecordingShortcut] = useState(false);
  const [openTopMenu, setOpenTopMenu] = useState<TopMenuKey | null>(null);

  // Synchronized refs to keep callbacks referentially stable while typing in Monaco
  const filesRef = useRef<CloudFile[]>(files);
  const openTabsRef = useRef<OpenTab[]>(openTabs);
  const activeTabIdRef = useRef<string | null>(activeTabId);
  const selectedDriveRef = useRef<CloudProvider | undefined>(selectedDrive);
  const cloudProviderRef = useRef<CloudProvider>(cloudProvider);
  const knownBridgeDrivesRef = useRef<string[]>(settings.knownBridgeDrives);
  const settingsRef = useRef(settings);

  const readCloudFileRef = useRef<((file: CloudFile) => Promise<void>) | null>(null);
  const statCloudFileRef = useRef<
    | ((params: {
        provider?: CloudProvider;
        driveRoot?: boolean;
        relativePath: string;
        fileId?: string;
      }) => Promise<H2StatFileRes | null>)
    | null
  >(null);
  const switchDriveRootRef = useRef<
    ((provider: CloudProvider, maxDepth?: number) => Promise<void>) | null
  >(null);
  const openFolderTargetRef = useRef<
    | ((params: {
        provider: CloudProvider;
        driveRoot?: boolean;
        basePath: string;
        baseFolderId?: string;
        maxDepth?: number;
        silentError?: boolean;
      }) => Promise<boolean>)
    | null
  >(null);
  const driveRootActiveRef = useRef<boolean>(false);
  const handleNewFileRef = useRef<(kind?: 'txt' | 'md', options?: { silent?: boolean }) => string>(
    () => ''
  );
  const autoOpenedUntitledIdRef = useRef<string | null>(null);
  const hasAutoOpenedStartupRef = useRef<boolean>(false);
  const isDirectOrShortcutStartupRef = useRef<boolean>(false);
  const pendingShortcutTargetRef = useRef<{
    provider: CloudProvider;
    folderPath: string;
    isDirectDefault?: boolean;
  } | null>(null);
  const untitledCounterRef = useRef<number>(1);
  const latestContentByIdRef = useRef<Record<string, string>>({});
  const tabHistoryRef = useRef<TabHistoryManager>(new TabHistoryManager(20));
  const lastCompletedSaveAsIdRef = useRef<string | null>(null);
  const editorActionsRef = useRef<EditorActionHandle | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    selectedDriveRef.current = selectedDrive;
  }, [selectedDrive]);

  useEffect(() => {
    cloudProviderRef.current = cloudProvider;
  }, [cloudProvider]);

  useEffect(() => {
    knownBridgeDrivesRef.current = settings.knownBridgeDrives;
    settingsRef.current = settings;
  }, [settings]);

  // Synchronous state-and-ref committers prevent stale closures and React 19 updater races
  const commitFiles = useCallback((updater: (prev: CloudFile[]) => CloudFile[]): CloudFile[] => {
    const next = updater(filesRef.current);
    filesRef.current = next;
    setFiles(next);
    return next;
  }, []);

  const commitOpenTabs = useCallback((updater: (prev: OpenTab[]) => OpenTab[]): OpenTab[] => {
    const next = updater(openTabsRef.current);
    openTabsRef.current = next;
    setOpenTabs(next);
    return next;
  }, []);

  const commitActiveTabId = useCallback(
    (nextOrUpdater: string | null | ((curr: string | null) => string | null)) => {
      const next =
        typeof nextOrUpdater === 'function'
          ? nextOrUpdater(activeTabIdRef.current)
          : nextOrUpdater;
      activeTabIdRef.current = next;
      setActiveTabId(next);
    },
    []
  );

  // Reveal a drive-root folder (and its immediate children) in the Explorer sidebar,
  // lazily listing it via H2_LIST_FOLDER_REQ if it wasn't loaded by the initial maxDepth: 2 tree.
  const revealFolderInExplorer = useCallback(
    async (params: { provider: CloudProvider; folderPath: string; folderId?: string }) => {
      const { provider, folderId } = params;
      if (!provider || provider === 'all') return;

      const cleanFolderPath = fileSystemService.normalizeRelativePath(params.folderPath || '');
      if (!cleanFolderPath) {
        setSelectedFolder({ provider, path: '', folderId: undefined });
        return;
      }

      const existingDir = filesRef.current.find(
        item =>
          item.isDirectory &&
          item.path === cleanFolderPath &&
          (!item.cloudProvider || item.cloudProvider === provider)
      );

      if (existingDir && existingDir.childrenLoaded !== false) {
        setSelectedFolder({
          provider,
          path: cleanFolderPath,
          folderId: existingDir.folderId ?? folderId,
        });
        setNavigateToFolderSignal({
          provider,
          path: cleanFolderPath,
          expand: true,
          nonce: Date.now() + Math.random(),
        });
        return;
      }

      // Ensure intermediate ancestor folders exist (unloaded so Sidebar lazily fetches their siblings)
      commitFiles(prev =>
        workspaceFileController.ensureFolderNodes(prev, cleanFolderPath, provider, true, false)
      );

      await openFolderTargetRef.current?.({
        provider,
        driveRoot: true,
        basePath: cleanFolderPath,
        baseFolderId: folderId || undefined,
        maxDepth: 1,
        silentError: true,
      });

      const resolvedDir = filesRef.current.find(
        item =>
          item.isDirectory &&
          item.path === cleanFolderPath &&
          (!item.cloudProvider || item.cloudProvider === provider)
      );

      setSelectedFolder({
        provider,
        path: cleanFolderPath,
        folderId: resolvedDir?.folderId ?? folderId,
      });
      setNavigateToFolderSignal({
        provider,
        path: cleanFolderPath,
        expand: true,
        nonce: Date.now() + Math.random(),
      });
    },
    [commitFiles]
  );

  // Reveal a file's parent folder (and all sibling files/folders) in the Explorer sidebar.
  const revealFileParentInExplorer = useCallback(
    async (params: {
      provider: CloudProvider;
      filePath: string;
      parentPath: string;
      fileId?: string;
      parentFolderId?: string;
    }) => {
      const { provider, fileId, parentFolderId } = params;
      if (!provider || provider === 'all') return;

      const cleanFilePath = fileSystemService.normalizeRelativePath(params.filePath || '');
      const matchedFile =
        (fileId
          ? filesRef.current.find(
              f => !f.isDirectory && f.cloudProvider === provider && f.cloudFileId === fileId
            )
          : undefined) ||
        (cleanFilePath
          ? filesRef.current.find(
              f => !f.isDirectory && f.cloudProvider === provider && f.path === cleanFilePath
            )
          : undefined);

      const resolvedParentPath = fileSystemService.normalizeRelativePath(
        params.parentPath || matchedFile?.parentRelativePath || fileSystemService.getParentPath(cleanFilePath)
      );
      const resolvedParentId = parentFolderId || matchedFile?.parentId || undefined;

      await revealFolderInExplorer({
        provider,
        folderPath: resolvedParentPath,
        folderId: resolvedParentId,
      });

      const latestMatched =
        (matchedFile ? filesRef.current.find(f => f.id === matchedFile.id) : undefined) ||
        (fileId
          ? filesRef.current.find(
              f => !f.isDirectory && f.cloudProvider === provider && f.cloudFileId === fileId
            )
          : undefined);
      if (latestMatched?.hiddenFromExplorer) {
        commitFiles(prev =>
          prev.map(f => (f.id === latestMatched.id ? { ...f, hiddenFromExplorer: false } : f))
        );
      }
    },
    [commitFiles, revealFolderInExplorer]
  );

  // Leak-free status toast helper: clears any pending timer on re-notify and unmount
  const notify = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setStatusNotification(msg);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setStatusNotification(null);
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  // Synchronize local workspace tree & open tabs after a move/rename via WorkspaceFileController
  const applyLocalMove = useCallback(
    (params: {
      itemType: 'file' | 'folder';
      provider: CloudProvider;
      oldPath: string;
      newPath: string;
      updatedId?: string;
      updatedParentId?: string;
      updatedRevision?: string;
    }) => {
      const result = workspaceFileController.applyLocalMove(
        filesRef.current,
        openTabsRef.current,
        params
      );
      Object.assign(latestContentByIdRef.current, result.adoptedContentById);
      filesRef.current = result.nextFiles;
      setFiles(result.nextFiles);

      if (result.updatedTabPathsById.size > 0) {
        commitOpenTabs(prevTabs =>
          prevTabs.map(t => {
            const patch = result.updatedTabPathsById.get(t.fileId);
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

      if (result.fileToReloadAfterRepoint) {
        void readCloudFileRef.current?.(result.fileToReloadAfterRepoint);
      }
    },
    [commitOpenTabs]
  );

  // Merge newly discovered drive keys from Clockie H2 into localStorage cache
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

  // Clockie H2 Bridge Protocol v1.7+ (H2_CLOUD_BRIDGE) hook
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
    openFolderTarget,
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
      isDirectOrShortcutStartupRef.current = true;
      const autoId = autoOpenedUntitledIdRef.current;
      autoOpenedUntitledIdRef.current = null;
      if (autoId && openTabsRef.current.some(t => t.fileId === autoId)) {
        commitActiveTabId(autoId);
        setEditorFocusSignal({ fileId: autoId, nonce: Date.now() + Math.random() });
      } else {
        handleNewFileRef.current('txt');
      }
      setSelectedDrive(provider);
      const cleanTarget = fileSystemService.normalizeRelativePath(
        settingsRef.current.monarchShortcutFolder || ''
      );
      setSelectedFolder({ provider, path: cleanTarget, folderId: undefined });
      pendingShortcutTargetRef.current = {
        provider,
        folderPath: cleanTarget,
        isDirectDefault: false,
      };
    },
    onDirectSessionStarted: ({ provider, loadingTree }) => {
      isDirectOrShortcutStartupRef.current = true;
      const autoId = autoOpenedUntitledIdRef.current;
      autoOpenedUntitledIdRef.current = null;
      if (autoId && openTabsRef.current.some(t => t.fileId === autoId)) {
        commitActiveTabId(autoId);
      } else if (openTabsRef.current.length === 0) {
        handleNewFileRef.current('txt', { silent: true });
      }

      const cleanTarget = fileSystemService.normalizeRelativePath(
        settingsRef.current.monarchShortcutFolder || ''
      );
      const configuredDrive = (settingsRef.current.defaultStartupFolderDrive || '').trim();
      const targetProvider: CloudProvider =
        configuredDrive && configuredDrive !== 'all'
          ? configuredDrive
          : provider && provider !== 'all'
            ? provider
            : settingsRef.current.directStartupDrive || '';

      setSelectedFolder({
        provider: targetProvider === 'all' ? '' : targetProvider,
        path: cleanTarget,
        folderId: undefined,
      });

      if (loadingTree && cleanTarget) {
        pendingShortcutTargetRef.current = {
          provider: targetProvider || 'all',
          folderPath: cleanTarget,
          isDirectDefault: true,
        };
      } else {
        pendingShortcutTargetRef.current = null;
      }
    },
    onWorkspaceTreeLoaded: (
      incomingItems,
      provider,
      rootName,
      primaryRelativePath,
      _launchedItemType,
      treeMeta
    ) => {
      setMoveConflict(null);

      // Remove untouched auto-opened untitled tab when a real Clockie H2 launched scope arrives
      const autoId = autoOpenedUntitledIdRef.current;
      const keepAutoUntitled = isDirectOrShortcutStartupRef.current;
      autoOpenedUntitledIdRef.current = null;
      isDirectOrShortcutStartupRef.current = false;

      let baseFiles = filesRef.current;
      let baseTabs = openTabsRef.current;
      if (autoId && !keepAutoUntitled) {
        const autoFile = baseFiles.find(f => f.id === autoId);
        const autoContent = latestContentByIdRef.current[autoId] ?? autoFile?.content ?? '';
        const isUntouched = Boolean(autoFile?.isUntitled && !autoFile.isDirty && autoContent === '');
        const isLaunchedScope = Boolean(treeMeta?.isLaunchedScope);
        if (isUntouched && isLaunchedScope) {
          baseFiles = baseFiles.filter(f => f.id !== autoId);
          baseTabs = baseTabs.filter(t => t.fileId !== autoId);
          delete latestContentByIdRef.current[autoId];
          if (untitledCounterRef.current === 2) {
            untitledCounterRef.current = 1;
          }
          if (activeTabIdRef.current === autoId) {
            commitActiveTabId(null);
          }
        }
      }

      const reconciled = workspaceFileController.reconcileWorkspaceTree(
        baseFiles,
        baseTabs,
        incomingItems,
        primaryRelativePath
      );

      filesRef.current = reconciled.nextFiles;
      setFiles(reconciled.nextFiles);
      setCloudProvider(provider);
      setSelectedDrive(provider);
      setWorkspaceName(rootName || 'Cloud Workspace');

      const resolvedPrimary = reconciled.resolvedPrimaryFile;
      const prunedTabs = baseTabs;
      commitOpenTabs(() => {
        const updatedTabs = prunedTabs.map(t => {
          const meta = reconciled.relinkedTabMeta.get(t.fileId);
          return meta ? { ...t, path: meta.path, title: meta.title } : t;
        });

        if (resolvedPrimary && !updatedTabs.some(t => t.fileId === resolvedPrimary.id)) {
          return [
            ...updatedTabs,
            {
              fileId: resolvedPrimary.id,
              path: resolvedPrimary.path,
              title: resolvedPrimary.name,
              previewMode: 'split',
            },
          ];
        }
        return updatedTabs;
      });

      if (resolvedPrimary) {
        commitActiveTabId(resolvedPrimary.id);
        if (!resolvedPrimary.contentLoaded && !resolvedPrimary.isDirty) {
          void readCloudFileRef.current?.(resolvedPrimary);
        }
      }

      // Highlight & expand configured startup/shortcut folder, primary file's parent, or launched folder
      const shortcutTarget = pendingShortcutTargetRef.current;
      const matchesShortcutProvider =
        shortcutTarget &&
        (!provider ||
          provider === 'all' ||
          !shortcutTarget.provider ||
          shortcutTarget.provider === 'all' ||
          provider === shortcutTarget.provider);

      if (treeMeta?.revealFileContext) {
        pendingShortcutTargetRef.current = null;
        void revealFileParentInExplorer(treeMeta.revealFileContext);
      } else if (treeMeta?.revealFolderContext) {
        pendingShortcutTargetRef.current = null;
        void revealFolderInExplorer(treeMeta.revealFolderContext);
      } else if (shortcutTarget && !matchesShortcutProvider) {
        // Default save folder targets another drive than the single loaded drive; keep Save As target intact
        pendingShortcutTargetRef.current = null;
        setSelectedFolder({
          provider: shortcutTarget.provider === 'all' ? '' : shortcutTarget.provider,
          path: fileSystemService.normalizeRelativePath(shortcutTarget.folderPath),
          folderId: undefined,
        });
      } else if (shortcutTarget && matchesShortcutProvider) {
        pendingShortcutTargetRef.current = null;
        const desiredPath = fileSystemService.normalizeRelativePath(shortcutTarget.folderPath);
        if (desiredPath) {
          const preferredProv =
            shortcutTarget.provider && shortcutTarget.provider !== 'all'
              ? shortcutTarget.provider
              : provider && provider !== 'all'
                ? provider
                : settingsRef.current.defaultStartupFolderDrive ||
                  settingsRef.current.directStartupDrive ||
                  'pcloud';
          const matchesProvider = (item: CloudFile) =>
            !provider || provider === 'all'
              ? true
              : !item.cloudProvider || item.cloudProvider === provider;

          const matchedDir =
            incomingItems.find(
              item =>
                item.isDirectory &&
                item.path === desiredPath &&
                item.cloudProvider === preferredProv
            ) ||
            incomingItems.find(
              item =>
                item.isDirectory &&
                item.path.toLowerCase() === desiredPath.toLowerCase() &&
                item.cloudProvider === preferredProv
            ) ||
            incomingItems.find(
              item => item.isDirectory && item.path === desiredPath && matchesProvider(item)
            ) ||
            incomingItems.find(
              item =>
                item.isDirectory &&
                item.path.toLowerCase() === desiredPath.toLowerCase() &&
                matchesProvider(item)
            );

          if (matchedDir) {
            const targetProv = matchedDir.cloudProvider || (provider === 'all' ? '' : provider);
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
          } else if (preferredProv && preferredProv !== 'all' && openFolderTargetRef.current) {
            // Folder may exist deeper than initial maxDepth: 2 — probe lazily before falling back to root
            const probeProvider = preferredProv;
            const isDirectDefault = Boolean(shortcutTarget.isDirectDefault);
            void (async () => {
              const found = await openFolderTargetRef.current?.({
                provider: probeProvider,
                driveRoot: true,
                basePath: desiredPath,
                maxDepth: 1,
                silentError: true,
              });

              if (found) {
                commitFiles(prev =>
                  workspaceFileController.ensureFolderNodes(prev, desiredPath, probeProvider, true)
                );
                const resolvedDir = filesRef.current.find(
                  item =>
                    item.isDirectory &&
                    item.path === desiredPath &&
                    (!item.cloudProvider || item.cloudProvider === probeProvider)
                );
                setSelectedFolder({
                  provider: probeProvider,
                  path: desiredPath,
                  folderId: resolvedDir?.folderId,
                });
                setNavigateToFolderSignal({
                  provider: probeProvider,
                  path: desiredPath,
                  expand: true,
                  nonce: Date.now() + Math.random(),
                });
              } else {
                const fallbackProv = provider === 'all' ? probeProvider : provider;
                setSelectedFolder({ provider: fallbackProv, path: '', folderId: undefined });
                notify(
                  isDirectDefault
                    ? `Default startup folder "${probeProvider}:/${desiredPath}" was not found; using root.`
                    : `Shortcut folder "${desiredPath}" was not found on ${probeProvider}; using root.`
                );
              }
            })();
          } else {
            const fallbackProv = provider === 'all' ? '' : provider;
            setSelectedFolder({ provider: fallbackProv, path: '', folderId: undefined });
            notify(
              shortcutTarget.isDirectDefault
                ? `Default startup folder "${desiredPath}" was not found; using root.`
                : `Shortcut folder "${desiredPath}" was not found on ${provider}; using root.`
            );
          }
        } else {
          setSelectedFolder({
            provider:
              shortcutTarget.provider && shortcutTarget.provider !== 'all'
                ? shortcutTarget.provider
                : provider === 'all'
                  ? ''
                  : provider,
            path: '',
            folderId: undefined,
          });
        }
      } else if (resolvedPrimary) {
        const parentPath = fileSystemService.normalizeRelativePath(
          resolvedPrimary.parentRelativePath || ''
        );
        const parentDir = parentPath
          ? incomingItems.find(
              d =>
                d.isDirectory &&
                d.path === parentPath &&
                (!resolvedPrimary.cloudProvider || d.cloudProvider === resolvedPrimary.cloudProvider)
            )
          : undefined;
        setSelectedFolder({
          provider: resolvedPrimary.cloudProvider || provider,
          path: parentPath,
          folderId: parentDir?.folderId ?? resolvedPrimary.parentId,
        });
      } else if (primaryRelativePath) {
        const cleanPrimary = fileSystemService.normalizeRelativePath(primaryRelativePath);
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
      const nextFiles = workspaceFileController.mergeFolderChildren(
        filesRef.current,
        basePath,
        provider,
        childrenItems
      );
      filesRef.current = nextFiles;
      setFiles(nextFiles);

      // Keep openTabs path/title synced if a lazily loaded folder relinked an open file record
      const filesById = new Map(nextFiles.map(f => [f.id, f]));
      const hasTabDrift = openTabsRef.current.some(t => {
        if (t.kind && t.kind !== 'file') return false;
        const matched = filesById.get(t.fileId);
        return Boolean(matched && (matched.path !== t.path || matched.name !== t.title));
      });
      if (hasTabDrift) {
        commitOpenTabs(prev =>
          prev.map(t => {
            if (t.kind && t.kind !== 'file') return t;
            const matched = filesById.get(t.fileId);
            return matched && (matched.path !== t.path || matched.name !== t.title)
              ? { ...t, path: matched.path, title: matched.name }
              : t;
          })
        );
      }
    },

    onFolderChildrenLoadError: (basePath, error, provider) => {
      const cleanBase = fileSystemService.normalizeRelativePath(basePath);
      commitFiles(prev => workspaceFileController.clearFolderLoadingState(prev, cleanBase, provider));
      notify(`Failed to list ${cleanBase}: ${error}`);
    },

    onFileContentLoaded: (relativePath, updatedFields, meta?: FileReadMatchMeta) => {
      const { nextFiles, updatedLocalIds } = workspaceFileController.applyFileContentLoaded(
        filesRef.current,
        relativePath,
        updatedFields,
        meta
      );
      if (typeof updatedFields.content === 'string') {
        updatedLocalIds.forEach(id => {
          latestContentByIdRef.current[id] = updatedFields.content as string;
        });
      }
      filesRef.current = nextFiles;
      setFiles(nextFiles);
    },

    onFileContentLoadError: (relativePath, error, meta?: FileReadMatchMeta) => {
      commitFiles(prev =>
        workspaceFileController.applyFileContentLoadError(prev, relativePath, error, meta)
      );
      notify(`Failed to load ${relativePath}: ${error}`);
    },

    onFileSaveConfirmed: (localId, res: H2SaveFileRes, savedContent: string) => {
      // Pure synchronous calculation avoids React 19 batched state-updater race bugs
      const { nextFiles, hasNewerLocalEdits } = workspaceFileController.applyFileSaveConfirmed(
        filesRef.current,
        localId,
        res,
        savedContent,
        latestContentByIdRef.current,
        selectedDriveRef.current
      );
      filesRef.current = nextFiles;
      setFiles(nextFiles);

      const shouldAutoClose =
        tabHistoryRef.current.hasPendingSaveThenClose(localId) && !hasNewerLocalEdits;

      if (shouldAutoClose) {
        tabHistoryRef.current.clearPendingSaveThenClose(localId);
        const nextTabs = commitOpenTabs(prev => prev.filter(t => t.fileId !== localId));
        commitActiveTabId(curr =>
          curr === localId ? nextTabs[nextTabs.length - 1]?.fileId ?? null : curr
        );
      } else {
        commitOpenTabs(prev =>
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

      notify(
        `Saved ${res.filename || res.relativePath} to ${res.provider || cloudProviderRef.current}`
      );
    },

    onFileSaveError: (localId, error) => {
      tabHistoryRef.current.clearPendingSaveThenClose(localId);
      notify(`Save error: ${error}`);
    },

    onFileSaveConflict: (info: H2SaveConflictInfo) => {
      tabHistoryRef.current.clearPendingSaveThenClose(info.localId);
      commitFiles(prev =>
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
      if (isSelfOrigin && event.eventType !== 'resync_required') {
        return;
      }

      const cleanEventPath = fileSystemService.normalizeRelativePath(event.relativePath || '');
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
        void statCloudFileRef.current
          ?.({
            provider: matchedFile.cloudProvider,
            driveRoot: matchedFile.driveRoot,
            relativePath: matchedFile.path,
            fileId: matchedFile.cloudFileId,
          })
          .then(stat => {
            if (!stat) return;
            if (!stat.exists) {
              commitFiles(prev =>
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
                void readCloudFileRef.current?.(latestRecord);
                notify(`Resynced "${latestRecord.name}" from ${latestRecord.cloudProvider}`);
              } else if (latestRecord) {
                commitFiles(prev =>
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
          commitFiles(prev =>
            prev.map(f =>
              f.id === matchedFile.id
                ? { ...f, isLoadingContent: true, loadError: undefined, externalChange: null }
                : f
            )
          );
          void readCloudFileRef.current?.(matchedFile);
          notify(`Reloaded "${matchedFile.name}" after external cloud update`);
        } else {
          commitFiles(prev =>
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
          commitFiles(prev =>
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
          commitFiles(prev => prev.filter(f => f.id !== matchedFile.id));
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
      if (isSelfOrigin && event.eventType !== 'resync_required') return;
      if (event.eventType === 'watch_error') {
        notify(
          `Folder watch warning (${event.watchedRelativePath || '/'}): ${event.error || 'Interrupted'}`
        );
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

    onOpenTargetEvent: (event: H2OpenTargetEvent) => {
      if (event.itemType === 'file') {
        const resolved = workspaceFileController.resolveOpenTargetFile(
          filesRef.current,
          event,
          selectedDriveRef.current
        );
        if (!resolved) return;

        const { nextFiles, targetFile, isNew } = resolved;
        filesRef.current = nextFiles;
        setFiles(nextFiles);

        const wasAlreadyOpen = openTabsRef.current.some(t => t.fileId === targetFile.id);
        commitOpenTabs(prev => {
          if (prev.some(t => t.fileId === targetFile.id)) {
            return prev.map(t =>
              t.fileId === targetFile.id && (t.path !== targetFile.path || t.title !== targetFile.name)
                ? { ...t, path: targetFile.path, title: targetFile.name }
                : t
            );
          }
          return [
            ...prev,
            {
              fileId: targetFile.id,
              path: targetFile.path,
              title: targetFile.name,
              previewMode: 'split',
            },
          ];
        });

        commitActiveTabId(targetFile.id);
        setEditorFocusSignal({ fileId: targetFile.id, nonce: Date.now() + Math.random() });

        if (isNew) {
          void readCloudFileRef.current?.(targetFile);
        } else if (targetFile.contentLoaded === false && !targetFile.isLoadingContent) {
          commitFiles(prev =>
            prev.map(f =>
              f.id === targetFile.id ? { ...f, isLoadingContent: true, loadError: undefined } : f
            )
          );
          void readCloudFileRef.current?.(targetFile);
        }

        notify(
          wasAlreadyOpen
            ? `Focused ${targetFile.name} (${targetFile.cloudProvider})`
            : `Opened ${targetFile.name} (${targetFile.cloudProvider})`
        );

        // Reveal the file's drive, parent folder, and sibling files/folders in the Explorer sidebar
        const targetProvider = event.provider;
        const cleanFilePath = fileSystemService.normalizeRelativePath(
          event.relativePath || targetFile.path || ''
        );
        const targetParentPath =
          event.parentRelativePath !== undefined
            ? fileSystemService.normalizeRelativePath(event.parentRelativePath)
            : fileSystemService.getParentPath(cleanFilePath);
        const targetParentId = event.parentFolderId || targetFile.parentId || undefined;
        const targetFileId = targetFile.cloudFileId || (event.fileId || undefined);

        if (targetProvider && targetProvider !== 'all') {
          const needsDriveRootSwitch =
            (selectedDriveRef.current !== targetProvider && selectedDriveRef.current !== 'all') ||
            !driveRootActiveRef.current;

          void (async () => {
            if (needsDriveRootSwitch) {
              setSelectedDrive(targetProvider);
              await switchDriveRootRef.current?.(targetProvider, 2);
            }
            await revealFileParentInExplorer({
              provider: targetProvider,
              filePath: cleanFilePath,
              parentPath: targetParentPath,
              fileId: targetFileId,
              parentFolderId: targetParentId,
            });
          })();
        }
        return;
      }

      if (event.itemType === 'folder') {
        const cleanPath = fileSystemService.normalizeRelativePath(event.relativePath || '');
        updateSettings({ sidebarOpen: true });

        const needsDriveRootSwitch =
          (selectedDriveRef.current !== event.provider && selectedDriveRef.current !== 'all') ||
          !driveRootActiveRef.current;

        void (async () => {
          if (needsDriveRootSwitch) {
            setSelectedDrive(event.provider);
            await switchDriveRootRef.current?.(event.provider, 1);
          }

          if (cleanPath) {
            commitFiles(prev => workspaceFileController.prepareOpenTargetFolder(prev, event));
          }

          setSelectedFolder({
            provider: event.provider,
            path: cleanPath,
            folderId: event.folderId || undefined,
          });

          if (cleanPath) {
            setNavigateToFolderSignal({
              provider: event.provider,
              path: cleanPath,
              expand: true,
              nonce: Date.now() + Math.random(),
            });
          }

          await openFolderTargetRef.current?.({
            provider: event.provider,
            driveRoot: event.driveRoot !== false,
            basePath: cleanPath,
            baseFolderId: event.folderId || undefined,
            maxDepth: 1,
          });

          notify(`Opened folder ${cleanPath || '/'} (${event.provider})`);
        })();
      }
    },

    onItemDeleted: (itemType, relativePath, res: H2DeleteFileRes | H2DeleteFolderRes) => {
      commitFiles(prev =>
        workspaceFileController.applyItemDeletion(
          prev,
          openTabsRef.current,
          itemType,
          relativePath,
          res
        )
      );
      notify(`${res.trashed ? 'Trashed' : 'Deleted'} ${relativePath}`);
    },

    onItemDeleteError: (relativePath, error) => {
      notify(`Delete failed (${relativePath}): ${error}`);
    },

    onFolderCreated: (res: H2CreateFolderRes, fallback) => {
      commitFiles(prev => workspaceFileController.applyFolderCreation(prev, res, fallback));
      notify(`Created folder ${res.relativePath || fallback.relativePath}`);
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
          suggestedRelativePath: workspaceFileController.buildUniqueSuggestion(
            filesRef.current,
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

  useEffect(() => {
    switchDriveRootRef.current = switchDriveRoot;
  }, [switchDriveRoot]);

  useEffect(() => {
    openFolderTargetRef.current = openFolderTarget;
  }, [openFolderTarget]);

  useEffect(() => {
    driveRootActiveRef.current = Boolean(handshakeInfo?.driveRootActive);
  }, [handshakeInfo?.driveRootActive]);

  // Dynamic favicon reflecting bridge connectivity
  useDynamicFavicon(extensionStatus === 'connected');

  // Derived v1.6 permission & capability flags
  const isReadOnly = extensionStatus === 'connected' && handshakeInfo?.accessMode === 'readonly';
  const canSave =
    !isReadOnly && (extensionStatus !== 'connected' || handshakeInfo?.capabilities?.save !== false);
  const canCreateFiles =
    !isReadOnly &&
    (extensionStatus !== 'connected' || handshakeInfo?.capabilities?.createFiles !== false);
  const canCreateFolders =
    !isReadOnly &&
    (extensionStatus !== 'connected' || handshakeInfo?.capabilities?.createFolders !== false);
  const canDeleteFiles =
    !isReadOnly &&
    (extensionStatus !== 'connected' || handshakeInfo?.capabilities?.deleteFiles !== false);
  const canDeleteFolders =
    !isReadOnly &&
    (extensionStatus !== 'connected' || handshakeInfo?.capabilities?.deleteFolders !== false);
  const canMoveFiles =
    !isReadOnly &&
    (extensionStatus !== 'connected' || handshakeInfo?.capabilities?.moveFiles !== false);
  const canMoveFolders =
    !isReadOnly &&
    (extensionStatus !== 'connected' || handshakeInfo?.capabilities?.moveFolders !== false);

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

  const defaultModalDrive: CloudProvider =
    selectedDrive && selectedDrive !== 'all'
      ? selectedDrive
      : cloudProvider !== 'all' && cloudProvider !== 'Standalone'
        ? cloudProvider
        : connectedDrives[0] || 'pcloud';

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
  const hasActiveTextEditor = useMemo(
    () => workspaceFileController.hasActiveTextEditor(activeFile, activeTab),
    [activeFile, activeTab]
  );

  // Prompt before closing or refreshing the browser tab whenever unsaved edits exist
  useEffect(() => {
    if (dirtyFilesCount === 0) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirtyFilesCount]);

  // v1.6 Real-Time Observation for the active cloud file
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

  // Leak-free resizable sidebar hook
  const handleCommitSidebarWidth = useCallback(
    (width: number) => updateSettings({ sidebarWidth: width }),
    [updateSettings]
  );
  const { isResizingSidebar, handleSidebarResizeMouseDown, handleResetSidebarWidth } =
    useSidebarResize({
      sidebarWidth: settings.sidebarWidth,
      onCommitWidth: handleCommitSidebarWidth,
      onResetNotice: notify,
    });

  const handleCursorChange = useCallback((pos: { line: number; col: number }, selLen: number) => {
    setCursorPos(prev => (prev.line === pos.line && prev.col === pos.col ? prev : pos));
    setSelectionLength(prev => (prev === selLen ? prev : selLen));
  }, []);

  // Load sample offline workspace while keeping existing open/dirty/untitled tabs intact
  const handleLoadSampleWorkspace = useCallback(() => {
    commitFiles(prev =>
      workspaceFileController.applySampleWorkspaceMerge(prev, openTabsRef.current)
    );
    setCloudProvider('Standalone');
    setSelectedDrive(undefined);
    setWorkspaceName('FreshFood Vault');

    const sampleTabs: OpenTab[] = [
      { fileId: 'file-readme', path: 'README.md', title: 'README.md', previewMode: 'split' },
      {
        fileId: 'file-engine-ts',
        path: 'src/api/freshfood-engine.ts',
        title: 'freshfood-engine.ts',
        previewMode: 'code',
      },
    ];
    commitOpenTabs(prevTabs => {
      const existingIds = new Set(prevTabs.map(t => t.fileId));
      return [...prevTabs, ...sampleTabs.filter(t => !existingIds.has(t.fileId))];
    });
    commitActiveTabId('file-readme');
    notify('Loaded sample workspace');
  }, [commitFiles, commitOpenTabs, commitActiveTabId, notify]);

  // Open or focus a singleton virtual editor tab
  const openVirtualTab = useCallback(
    (tabId: string, title: string, kind: OpenTabKind) => {
      commitOpenTabs(prev => {
        if (prev.some(t => t.fileId === tabId)) return prev;
        return [...prev, { fileId: tabId, path: title, title, previewMode: 'code', kind }];
      });
      commitActiveTabId(tabId);
    },
    [commitOpenTabs, commitActiveTabId]
  );

  const handleOpenBridgeStatus = useCallback(
    () => openVirtualTab(BRIDGE_STATUS_TAB_ID, 'Extension Bridge Status', 'bridge-status'),
    [openVirtualTab]
  );
  const handleOpenBridgeDebugger = useCallback(
    () => openVirtualTab(BRIDGE_DEBUGGER_TAB_ID, 'Bridge Interactions Log', 'bridge-debugger'),
    [openVirtualTab]
  );
  const handleOpenPreferences = useCallback(
    () => openVirtualTab(PREFERENCES_TAB_ID, 'Preferences', 'preferences'),
    [openVirtualTab]
  );
  const handleOpenSystemShortcuts = useCallback(
    () => openVirtualTab(SYSTEM_SHORTCUTS_TAB_ID, 'System Shortcuts', 'system-shortcuts'),
    [openVirtualTab]
  );
  const handleOpenCustomShortcuts = useCallback(
    () => openVirtualTab(CUSTOM_SHORTCUTS_TAB_ID, 'Custom Shortcuts', 'custom-shortcuts'),
    [openVirtualTab]
  );

  // Select a workspace file (reads from filesRef so callback remains stable while typing)
  const handleSelectFile = useCallback(
    (fileId: string) => {
      const file = filesRef.current.find(f => f.id === fileId);
      if (!file || file.isDirectory) return;

      commitOpenTabs(prev =>
        prev.some(t => t.fileId === fileId)
          ? prev
          : [...prev, { fileId: file.id, path: file.path, title: file.name, previewMode: 'split' }]
      );
      commitActiveTabId(fileId);

      if (file.contentLoaded === false && !file.isLoadingContent) {
        commitFiles(prev =>
          prev.map(f =>
            f.id === fileId ? { ...f, isLoadingContent: true, loadError: undefined } : f
          )
        );
        void readCloudFile(file);
      }
    },
    [commitOpenTabs, commitActiveTabId, commitFiles, readCloudFile]
  );

  const handleSelectTab = useCallback(
    (tabId: string) => {
      if (VIRTUAL_TAB_IDS.has(tabId)) {
        commitActiveTabId(tabId);
        return;
      }
      handleSelectFile(tabId);
    },
    [commitActiveTabId, handleSelectFile]
  );

  // Explorer drive / tree actions
  const handleExpandFolder = useCallback(
    (folder: CloudFile) => {
      commitFiles(prev =>
        prev.map(item => (item.id === folder.id ? { ...item, isLoadingChildren: true } : item))
      );
      void expandFolder(folder, 1);
    },
    [commitFiles, expandFolder]
  );

  const handleSelectDrive = useCallback(
    (drive: CloudProvider) => {
      setSelectedDrive(drive);
      setSelectedFolder({ provider: drive === 'all' ? '' : drive, path: '', folderId: undefined });
      void switchDriveRoot(drive, 2);
    },
    [switchDriveRoot]
  );

  const handleReturnToLaunchedScope = useCallback(() => {
    const scope = handshakeInfo?.launchedScope;
    if (!scope) return;
    setSelectedDrive(scope.provider);
    setSelectedFolder({ provider: scope.provider, path: '', folderId: scope.rootFolderId });
    void requestWorkspaceTree({
      provider: scope.provider,
      driveRoot: false,
      maxDepth: 2,
      primaryRelativePathOverride: scope.primaryRelativePath || '',
      launchedItemTypeOverride: scope.launchedItemType,
      fallbackRootName: scope.rootName,
    });
  }, [handshakeInfo?.launchedScope, requestWorkspaceTree]);

  const handleRefreshTree = useCallback(() => {
    void requestWorkspaceTree({
      provider: selectedDriveRef.current || handshakeInfo?.provider || 'all',
      driveRoot: Boolean(handshakeInfo?.driveRootActive),
      maxDepth: 2,
    });
  }, [handshakeInfo?.provider, handshakeInfo?.driveRootActive, requestWorkspaceTree]);

  const handleRetryLoadFile = useCallback(
    (file: CloudFile, encodingOverride?: 'utf-8' | 'base64') => {
      commitFiles(prev =>
        prev.map(f =>
          f.id === file.id
            ? { ...f, isLoadingContent: true, loadError: undefined, externalChange: null }
            : f
        )
      );
      void readCloudFile(file, encodingOverride);
    },
    [commitFiles, readCloudFile]
  );

  const handleReloadFromCloud = useCallback(
    (file: CloudFile) => {
      commitFiles(prev =>
        prev.map(f =>
          f.id === file.id
            ? {
                ...f,
                isLoadingContent: true,
                loadError: undefined,
                externalChange: null,
                isDirty: false,
              }
            : f
        )
      );
      void readCloudFile(file);
    },
    [commitFiles, readCloudFile]
  );

  const handleForceOverwriteCloud = useCallback(
    (file: CloudFile) => {
      const latestRecord = filesRef.current.find(f => f.id === file.id) || file;
      const freshContent = latestContentByIdRef.current[latestRecord.id] ?? latestRecord.content;
      commitFiles(prev =>
        prev.map(f => (f.id === latestRecord.id ? { ...f, externalChange: null } : f))
      );
      void saveCloudFile({ ...latestRecord, content: freshContent }, { ignoreRevision: true });
    },
    [commitFiles, saveCloudFile]
  );

  const handleDismissExternalChange = useCallback(
    (fileId: string) => {
      commitFiles(prev => prev.map(f => (f.id === fileId ? { ...f, externalChange: null } : f)));
    },
    [commitFiles]
  );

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
      if (
        handshakeInfo?.drives &&
        handshakeInfo.drives[drive] &&
        !handshakeInfo.drives[drive].connected
      ) {
        notify(`${label} is not currently connected in Clockie H2.`);
        return;
      }
      handleSelectDrive(drive);
    },
    [updateSettings, extensionStatus, handshakeInfo?.drives, handleSelectDrive, notify]
  );

  const handleOpenCloudFileSelection = useCallback(
    (selection: OpenCloudFileSelection) => {
      const { nextFiles, targetFile, isNew } = workspaceFileController.resolveCloudFileSelection(
        filesRef.current,
        selection,
        selectedDriveRef.current
      );
      if (!isNew) {
        handleSelectFile(targetFile.id);
        return;
      }

      filesRef.current = nextFiles;
      setFiles(nextFiles);
      commitOpenTabs(prev =>
        prev.some(t => t.fileId === targetFile.id)
          ? prev
          : [
              ...prev,
              {
                fileId: targetFile.id,
                path: targetFile.path,
                title: targetFile.name,
                previewMode: 'split',
              },
            ]
      );
      commitActiveTabId(targetFile.id);
      void readCloudFile(targetFile);
    },
    [handleSelectFile, commitOpenTabs, commitActiveTabId, readCloudFile]
  );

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

  // Edit & Go actions routed to Monaco Editor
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

  const handleNextTab = useCallback(() => {
    const nextId = tabHistoryRef.current.computeNextTabByOffset(
      openTabsRef.current,
      activeTabIdRef.current,
      1
    );
    if (nextId) handleSelectTab(nextId);
  }, [handleSelectTab]);

  const handlePreviousTab = useCallback(() => {
    const prevId = tabHistoryRef.current.computeNextTabByOffset(
      openTabsRef.current,
      activeTabIdRef.current,
      -1
    );
    if (prevId) handleSelectTab(prevId);
  }, [handleSelectTab]);

  const handleMoveLineDown = useCallback(() => {
    if (!hasActiveTextEditor || isReadOnly) return;
    editorActionsRef.current?.moveLineDown();
  }, [hasActiveTextEditor, isReadOnly]);

  const handleMoveLineUp = useCallback(() => {
    if (!hasActiveTextEditor || isReadOnly) return;
    editorActionsRef.current?.moveLineUp();
  }, [hasActiveTextEditor, isReadOnly]);

  const handleGoToLine = useCallback(() => {
    if (!hasActiveTextEditor) return;
    editorActionsRef.current?.goToLine();
  }, [hasActiveTextEditor]);

  // Tab closing & undo-close history via TabHistoryManager
  const executeCloseTabs = useCallback(
    (tabIdsToClose: string[], discardDirty = false) => {
      if (tabIdsToClose.length === 0) return;
      const transition = tabHistoryRef.current.computeCloseTabs({
        currentTabs: openTabsRef.current,
        currentFiles: filesRef.current,
        activeTabId: activeTabIdRef.current,
        tabIdsToClose,
        latestContentMap: latestContentByIdRef.current,
        discardDirty,
        extensionStatus,
      });

      transition.clearedContentIds.forEach(id => {
        delete latestContentByIdRef.current[id];
      });
      filesRef.current = transition.nextFiles;
      setFiles(transition.nextFiles);
      openTabsRef.current = transition.nextTabs;
      setOpenTabs(transition.nextTabs);
      commitActiveTabId(transition.nextActiveTabId);
      setClosedTabsCount(transition.stackSize);
    },
    [extensionStatus, commitActiveTabId]
  );

  const handleUndoCloseTab = useCallback(() => {
    const restored = tabHistoryRef.current.popRestoreBatch(
      openTabsRef.current,
      filesRef.current
    );
    if (!restored.restored) {
      notify('No recently closed tabs to reopen.');
      return;
    }

    Object.assign(latestContentByIdRef.current, restored.restoredContentById);
    filesRef.current = restored.nextFiles;
    setFiles(restored.nextFiles);
    openTabsRef.current = restored.nextTabs;
    setOpenTabs(restored.nextTabs);
    if (restored.nextActiveTabId) {
      commitActiveTabId(restored.nextActiveTabId);
    }
    setClosedTabsCount(restored.stackSize);
    restored.filesToReload.forEach(file => {
      void readCloudFile(file);
    });

    notify(
      restored.restoredCount === 1
        ? `Reopened ${restored.singleTitle || 'tab'}`
        : `Reopened ${restored.restoredCount} closed tabs`
    );
  }, [commitActiveTabId, readCloudFile, notify]);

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
    const targetIds = openTabsRef.current.map(t => t.fileId);
    if (targetIds.length === 0) return;
    const targetSet = new Set(targetIds);
    const dirtyFiles = filesRef.current.filter(
      f => targetSet.has(f.id) && !f.isDirectory && f.isDirty
    );
    if (dirtyFiles.length > 0) {
      setPendingCloseRequest({ mode: 'all', targetFileIds: targetIds, dirtyFiles });
      return;
    }
    executeCloseTabs(targetIds, false);
  }, [executeCloseTabs]);

  const handleCloseOtherTabs = useCallback(
    (keepFileId: string) => {
      const targetIds = openTabsRef.current
        .filter(t => t.fileId !== keepFileId)
        .map(t => t.fileId);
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
    [executeCloseTabs]
  );

  const handleSetPreviewMode = useCallback(
    (fileId: string, mode: 'code' | 'split' | 'preview') => {
      commitOpenTabs(prev =>
        prev.map(t => (t.fileId === fileId ? { ...t, previewMode: mode } : t))
      );
    },
    [commitOpenTabs]
  );

  // Create standalone untitled scratchpad file
  const handleNewFile = useCallback(
    (kind: 'txt' | 'md' = 'txt', options?: { silent?: boolean }): string => {
      const num = untitledCounterRef.current++;
      const newFile = workspaceFileController.createUntitledFile(kind, num);
      latestContentByIdRef.current[newFile.id] = '';

      commitFiles(prev => [...prev, newFile]);
      commitOpenTabs(prev => [
        ...prev,
        {
          fileId: newFile.id,
          path: newFile.path,
          title: newFile.name,
          previewMode: kind === 'md' ? 'split' : 'code',
        },
      ]);
      commitActiveTabId(newFile.id);
      setEditorFocusSignal({ fileId: newFile.id, nonce: Date.now() + Math.random() });
      if (!options?.silent) {
        notify(`New ${kind === 'md' ? 'Markdown' : 'text'} file: ${newFile.name}`);
      }
      return newFile.id;
    },
    [commitFiles, commitOpenTabs, commitActiveTabId, notify]
  );

  const handleNewTextFile = useCallback(() => handleNewFile('txt'), [handleNewFile]);
  const handleNewMarkdownFile = useCallback(() => handleNewFile('md'), [handleNewFile]);

  useEffect(() => {
    handleNewFileRef.current = handleNewFile;
  }, [handleNewFile]);

  // Open an untitled text file immediately on manual load (offline or awaiting bridge handshake).
  // If Clockie H2 responds with a launchedScope file/folder, the untouched tab is replaced cleanly.
  useEffect(() => {
    if (hasAutoOpenedStartupRef.current) return;
    hasAutoOpenedStartupRef.current = true;
    if (openTabsRef.current.length === 0) {
      const createdId = handleNewFile('txt', { silent: true });
      autoOpenedUntitledIdRef.current = createdId;
    }
  }, [handleNewFile]);

  // Content edits
  const handleContentChange = useCallback(
    (fileId: string, newContent: string) => {
      if (isReadOnly) return;
      latestContentByIdRef.current[fileId] = newContent;
      commitFiles(prev =>
        prev.map(f => (f.id === fileId ? { ...f, content: newContent, isDirty: true } : f))
      );
    },
    [isReadOnly, commitFiles]
  );

  // Save / Save As / Save All / Unsaved Close workflows
  const handleOpenSaveAs = useCallback(
    (targetOverride?: CloudFile) => {
      const target =
        targetOverride ||
        filesRef.current.find(f => f.id === activeTabIdRef.current && !f.isDirectory) ||
        null;
      if (!target) return;
      if (target.isLoadingContent || target.contentLoaded === false) {
        notify('Wait for file content to finish loading before saving.');
        return;
      }
      setSaveAsTargetFileId(target.id);
    },
    [notify]
  );

  const handleSaveCurrent = useCallback(
    (targetOverride?: CloudFile) => {
      const candidate =
        targetOverride ||
        filesRef.current.find(f => f.id === activeTabIdRef.current && !f.isDirectory) ||
        null;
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
      void saveCloudFile({ ...latestRecord, content: freshContent });
    },
    [isReadOnly, canSave, saveCloudFile, notify]
  );

  const handleSaveAll = useCallback(() => {
    if (isReadOnly || !canSave) {
      notify('Workspace is in read-only mode (saving disabled)');
      return;
    }
    const dirtyCloudFiles = filesRef.current
      .filter(f => !f.isDirectory && f.isDirty && !f.isUntitled)
      .map(f => ({ ...f, content: latestContentByIdRef.current[f.id] ?? f.content }));
    const dirtyUntitled = filesRef.current.filter(f => !f.isDirectory && f.isDirty && f.isUntitled);

    if (dirtyCloudFiles.length > 0) {
      void saveAllCloudFiles(dirtyCloudFiles);
      notify(`Saving ${dirtyCloudFiles.length} file${dirtyCloudFiles.length === 1 ? '' : 's'}...`);
    }

    if (dirtyUntitled.length > 0) {
      const nextPromptId = tabHistoryRef.current.enqueueSaveAsPrompt(
        dirtyUntitled.map(f => f.id),
        false
      );
      if (nextPromptId) {
        commitActiveTabId(nextPromptId);
        setSaveAsTargetFileId(nextPromptId);
      }
    } else if (dirtyCloudFiles.length === 0) {
      notify('All files are up-to-date');
    }
  }, [isReadOnly, canSave, saveAllCloudFiles, commitActiveTabId, notify]);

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

    dirtyCloud.forEach(f => tabHistoryRef.current.markPendingSaveThenClose(f.id));

    if (dirtyCloud.length > 0) {
      if (extensionStatus !== 'connected' || isReadOnly || !canSave) {
        dirtyCloud.forEach(f => tabHistoryRef.current.clearPendingSaveThenClose(f.id));
        notify('Cannot save cloud files while disconnected or read-only.');
      } else {
        void saveAllCloudFiles(dirtyCloud);
      }
    }

    if (dirtyUntitled.length > 0) {
      // Queue ALL dirty untitled tabs sequentially so none are stranded after the first saves
      const firstPromptId = tabHistoryRef.current.enqueueSaveAsPrompt(
        dirtyUntitled.map(f => f.id),
        true
      );
      if (firstPromptId) {
        commitActiveTabId(firstPromptId);
        setSaveAsTargetFileId(firstPromptId);
      }
    }
  }, [
    pendingCloseRequest,
    executeCloseTabs,
    extensionStatus,
    isReadOnly,
    canSave,
    saveAllCloudFiles,
    commitActiveTabId,
    notify,
  ]);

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

      const expectedRevision =
        !isOverwrite && handshakeInfo?.capabilities?.expectedRevision !== false
          ? 'NONE'
          : undefined;

      const res = await saveAsCloudFile({
        provider,
        driveRoot,
        relativePath,
        existingFileId,
        mimeType: fileSystemService.inferMimeType(relativePath),
        contentType: isBinary ? 'binary' : 'text',
        encoding: isBinary ? 'base64' : 'utf-8',
        content: contentToSend,
        expectedRevision,
      });

      // Pure synchronous calculation eliminates React 19 updater side-effect bugs
      const outcome = workspaceFileController.applySaveAsResult(filesRef.current, {
        sourceFile,
        provider,
        driveRoot,
        relativePath,
        freshContent,
        isBinary,
        res,
        selectedDrive: selectedDriveRef.current,
      });

      latestContentByIdRef.current[outcome.activatedFileId] = freshContent;
      filesRef.current = outcome.nextFiles;
      setFiles(outcome.nextFiles);
      lastCompletedSaveAsIdRef.current = sourceFile.id;

      if (outcome.promotedInPlace) {
        if (tabHistoryRef.current.hasPendingSaveThenClose(sourceFile.id)) {
          tabHistoryRef.current.clearPendingSaveThenClose(sourceFile.id);
          executeCloseTabs([sourceFile.id], false);
        } else {
          commitOpenTabs(prev =>
            prev.map(t =>
              t.fileId === sourceFile.id
                ? { ...t, path: outcome.resolvedPath, title: outcome.resolvedName, isDirty: false }
                : t
            )
          );
        }
        setSelectedFolder({
          provider: outcome.resolvedProvider,
          path: outcome.resolvedParent,
          folderId: res.parentFolderId,
        });
        notify(`Saved ${outcome.resolvedPath} to ${outcome.resolvedProvider}`);
        return true;
      }

      commitOpenTabs(prev => {
        const alreadyOpen = prev.some(t => t.fileId === outcome.activatedFileId);
        if (alreadyOpen) {
          return prev.map(t =>
            t.fileId === outcome.activatedFileId
              ? { ...t, path: outcome.resolvedPath, title: outcome.resolvedName, isDirty: false }
              : t
          );
        }
        return [
          ...prev,
          {
            fileId: outcome.activatedFileId,
            path: outcome.resolvedPath,
            title: outcome.resolvedName,
            previewMode: 'split',
          },
        ];
      });
      commitActiveTabId(outcome.activatedFileId);
      notify(`Saved copy as ${outcome.resolvedPath} (${outcome.resolvedProvider})`);
      return true;
    },
    [
      handshakeInfo?.capabilities?.expectedRevision,
      saveAsCloudFile,
      executeCloseTabs,
      commitOpenTabs,
      commitActiveTabId,
      notify,
    ]
  );

  const handleCloseSaveAsModal = useCallback(() => {
    const closingId = saveAsTargetFileId;
    if (!closingId) {
      setSaveAsTargetFileId(null);
      return;
    }

    const wasCompleted = lastCompletedSaveAsIdRef.current === closingId;
    lastCompletedSaveAsIdRef.current = null;
    const nextQueuedId = tabHistoryRef.current.advanceSaveAsQueue(closingId, !wasCompleted);

    if (nextQueuedId && filesRef.current.some(f => f.id === nextQueuedId && !f.isDirectory)) {
      commitActiveTabId(nextQueuedId);
      setSaveAsTargetFileId(nextQueuedId);
      return;
    }
    setSaveAsTargetFileId(null);
  }, [saveAsTargetFileId, commitActiveTabId]);

  const handleDownloadLocalFallback = useCallback(
    (sourceFile: CloudFile, downloadFilename: string) => {
      const freshContent = latestContentByIdRef.current[sourceFile.id] ?? sourceFile.content;
      workspaceFileController.downloadFileToDisk(sourceFile, freshContent, downloadFilename);
      notify(`Downloaded ${downloadFilename} to computer`);
    },
    [notify]
  );

  // Create file / folder / delete / rename / move handlers (read filesRef to avoid keystroke churn)
  const handleCreateFile = useCallback(
    (rawPath: string, content = '') => {
      if (isReadOnly || !canCreateFiles) {
        notify('File creation is disabled in read-only mode');
        return;
      }

      const targetProvider =
        selectedDriveRef.current && selectedDriveRef.current !== 'all'
          ? selectedDriveRef.current
          : cloudProviderRef.current;

      const { nextFiles, createdFile, existingDuplicate } = workspaceFileController.createLocalFile(
        filesRef.current,
        rawPath,
        content,
        targetProvider,
        Boolean(handshakeInfo?.driveRootActive),
        extensionStatus === 'connected'
      );

      if (existingDuplicate) {
        handleSelectFile(existingDuplicate.id);
        notify(`"${existingDuplicate.path}" already exists — opened existing file.`);
        return;
      }
      if (!createdFile) return;

      latestContentByIdRef.current[createdFile.id] = content;
      filesRef.current = nextFiles;
      setFiles(nextFiles);
      commitOpenTabs(prev => [
        ...prev,
        {
          fileId: createdFile.id,
          path: createdFile.path,
          title: createdFile.name,
          previewMode: 'split',
        },
      ]);
      commitActiveTabId(createdFile.id);

      if (extensionStatus === 'connected') {
        void saveCloudFile(createdFile);
      } else {
        notify(`Created ${createdFile.path}`);
      }
    },
    [
      isReadOnly,
      canCreateFiles,
      handshakeInfo?.driveRootActive,
      extensionStatus,
      handleSelectFile,
      commitOpenTabs,
      commitActiveTabId,
      saveCloudFile,
      notify,
    ]
  );

  const handleCreateFolder = useCallback(
    (rawFolderPath: string, parentFolderId?: string, parentProvider?: CloudProvider) => {
      if (isReadOnly || !canCreateFolders) {
        notify('Folder creation is disabled in read-only mode');
        return;
      }

      const cleanPath = fileSystemService.normalizeRelativePath(rawFolderPath);
      if (!cleanPath) return;

      const folderName = fileSystemService.getBaseName(cleanPath);
      const parentRelativePath = fileSystemService.getParentPath(cleanPath);
      const parentMatch = parentRelativePath
        ? filesRef.current.find(f => f.isDirectory && f.path === parentRelativePath)
        : undefined;
      const resolvedParentFolderId = parentFolderId ?? parentMatch?.folderId;
      const targetProvider =
        parentProvider && parentProvider !== 'all'
          ? parentProvider
          : parentMatch?.cloudProvider && parentMatch.cloudProvider !== 'all'
            ? parentMatch.cloudProvider
            : selectedDriveRef.current && selectedDriveRef.current !== 'all'
              ? selectedDriveRef.current
              : cloudProviderRef.current !== 'all'
                ? cloudProviderRef.current
                : connectedDrives[0] || 'pcloud';

      if (extensionStatus === 'connected') {
        void createCloudFolder({
          provider: targetProvider,
          driveRoot: Boolean(handshakeInfo?.driveRootActive),
          relativePath: cleanPath,
          parentRelativePath,
          parentFolderId: resolvedParentFolderId,
          folderName,
        });
        return;
      }

      commitFiles(prev =>
        workspaceFileController.applyOfflineFolderCreation(
          prev,
          cleanPath,
          targetProvider,
          Boolean(handshakeInfo?.driveRootActive)
        )
      );
      notify(`Created folder ${cleanPath}`);
    },
    [
      isReadOnly,
      canCreateFolders,
      connectedDrives,
      extensionStatus,
      handshakeInfo?.driveRootActive,
      createCloudFolder,
      commitFiles,
      notify,
    ]
  );

  const handleDeleteFile = useCallback(
    (fileId: string) => {
      if (isReadOnly || !canDeleteFiles) {
        notify('File deletion is disabled in read-only mode');
        return;
      }

      const target = filesRef.current.find(f => f.id === fileId && !f.isDirectory);
      if (!target) return;

      if (extensionStatus === 'connected') {
        void deleteCloudItem({
          provider: target.cloudProvider,
          driveRoot: Boolean(target.driveRoot ?? handshakeInfo?.driveRootActive),
          itemType: 'file',
          relativePath: target.path,
          fileId: target.cloudFileId,
          permanent: false,
        });
      } else {
        commitFiles(prev =>
          workspaceFileController.applyOfflineFileDeletion(prev, openTabsRef.current, fileId)
        );
        notify(`Deleted ${target.path}`);
      }
    },
    [
      isReadOnly,
      canDeleteFiles,
      extensionStatus,
      handshakeInfo?.driveRootActive,
      deleteCloudItem,
      commitFiles,
      notify,
    ]
  );

  const handleDeleteFolder = useCallback(
    (folderPath: string, folderId?: string, folderProvider?: CloudProvider) => {
      if (isReadOnly || !canDeleteFolders) {
        notify('Folder deletion is disabled in read-only mode');
        return;
      }

      const cleanPath = fileSystemService.normalizeRelativePath(folderPath);
      if (!cleanPath) return;

      if (extensionStatus === 'connected') {
        const matchedFolder = filesRef.current.find(
          f =>
            f.isDirectory &&
            f.path === cleanPath &&
            (!folderProvider || f.cloudProvider === folderProvider)
        );
        void deleteCloudItem({
          provider: folderProvider || matchedFolder?.cloudProvider || cloudProviderRef.current,
          driveRoot: Boolean(matchedFolder?.driveRoot ?? handshakeInfo?.driveRootActive),
          itemType: 'folder',
          relativePath: cleanPath,
          folderId: folderId ?? matchedFolder?.folderId,
          permanent: false,
        });
      } else {
        commitFiles(prev =>
          workspaceFileController.applyOfflineFolderDeletion(
            prev,
            openTabsRef.current,
            cleanPath,
            folderProvider
          )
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
      commitFiles,
      notify,
    ]
  );

  const handleRenameFile = useCallback(
    (fileId: string, newPath: string) => {
      if (isReadOnly || !canMoveFiles) {
        notify('File rename/move is disabled in read-only mode');
        return;
      }
      const target = filesRef.current.find(f => f.id === fileId && !f.isDirectory);
      if (!target) return;
      const cleanPath = fileSystemService.normalizeRelativePath(newPath);
      if (!cleanPath || cleanPath === target.path) return;

      if (extensionStatus === 'connected') {
        void moveCloudItem({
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
        const collides = filesRef.current.some(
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
            suggestedRelativePath: workspaceFileController.buildUniqueSuggestion(
              filesRef.current,
              cleanPath,
              'file',
              target.cloudProvider
            ),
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
        notify(`Renamed to ${fileSystemService.getBaseName(cleanPath) || cleanPath}`);
      }
    },
    [
      isReadOnly,
      canMoveFiles,
      extensionStatus,
      handshakeInfo?.driveRootActive,
      moveCloudItem,
      applyLocalMove,
      notify,
    ]
  );

  const handleRenameFolder = useCallback(
    (folderPath: string, newFolderPath: string, folderId?: string, folderProvider?: CloudProvider) => {
      if (isReadOnly || !canMoveFolders) {
        notify('Folder rename/move is disabled in read-only mode');
        return;
      }
      const cleanOld = fileSystemService.normalizeRelativePath(folderPath);
      const cleanNew = fileSystemService.normalizeRelativePath(newFolderPath);
      if (!cleanOld || !cleanNew || cleanOld === cleanNew) return;
      if (cleanNew === cleanOld || cleanNew.startsWith(`${cleanOld}/`)) {
        notify('Cannot move a folder inside itself');
        return;
      }

      const matchedFolder = filesRef.current.find(
        f =>
          f.isDirectory &&
          f.path === cleanOld &&
          (!folderProvider || f.cloudProvider === folderProvider)
      );
      const resolvedProvider =
        folderProvider ||
        matchedFolder?.cloudProvider ||
        (selectedDriveRef.current && selectedDriveRef.current !== 'all'
          ? selectedDriveRef.current
          : cloudProviderRef.current);

      if (extensionStatus === 'connected') {
        void moveCloudItem({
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
        const collides = filesRef.current.some(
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
            suggestedRelativePath: workspaceFileController.buildUniqueSuggestion(
              filesRef.current,
              cleanNew,
              'folder',
              resolvedProvider
            ),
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
      extensionStatus,
      handshakeInfo?.driveRootActive,
      moveCloudItem,
      applyLocalMove,
      notify,
    ]
  );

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
        notify(
          `Cross-drive move blocked: cannot move from ${sourceProvider} to ${targetProvider}.`
        );
        return;
      }

      const cleanSource = fileSystemService.normalizeRelativePath(sourcePath);
      const cleanDestFolder = fileSystemService.normalizeRelativePath(targetFolderPath);
      const baseName = fileSystemService.getBaseName(cleanSource);
      const targetRelativePath = cleanDestFolder ? `${cleanDestFolder}/${baseName}` : baseName;
      if (!cleanSource || targetRelativePath === cleanSource) return;

      if (
        itemType === 'folder' &&
        (targetRelativePath === cleanSource || targetRelativePath.startsWith(`${cleanSource}/`))
      ) {
        notify('Cannot move a folder inside itself');
        return;
      }

      const sourceItem = filesRef.current.find(
        f =>
          Boolean(f.isDirectory) === (itemType === 'folder') &&
          f.path === cleanSource &&
          (!sourceProvider || f.cloudProvider === sourceProvider)
      );
      const effectiveProvider =
        sourceProvider || sourceItem?.cloudProvider || cloudProviderRef.current;

      if (extensionStatus === 'connected') {
        void moveCloudItem({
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
        const collides = filesRef.current.some(
          f => f.cloudProvider === effectiveProvider && f.path === targetRelativePath
        );
        if (collides) {
          setMoveConflict({
            itemType,
            provider: effectiveProvider,
            driveRoot: Boolean(sourceItem?.driveRoot),
            itemId:
              itemId ?? (itemType === 'folder' ? sourceItem?.folderId : sourceItem?.cloudFileId),
            oldRelativePath: cleanSource,
            targetRelativePath,
            suggestedRelativePath: workspaceFileController.buildUniqueSuggestion(
              filesRef.current,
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
      extensionStatus,
      handshakeInfo?.driveRootActive,
      moveCloudItem,
      applyLocalMove,
      notify,
    ]
  );

  const handleResolveMoveConflictOverwrite = useCallback(() => {
    if (!moveConflict) return;
    const conflict = moveConflict;
    setMoveConflict(null);

    if (extensionStatus === 'connected') {
      void moveCloudItem({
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

  const handleResolveMoveConflictRename = useCallback(
    (newRelativePath: string) => {
      if (!moveConflict) return;
      const conflict = moveConflict;
      const cleanNew = fileSystemService.normalizeRelativePath(newRelativePath);
      if (!cleanNew || cleanNew === conflict.oldRelativePath) {
        setMoveConflict(null);
        return;
      }

      if (extensionStatus === 'connected') {
        setMoveConflict(null);
        void moveCloudItem({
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
        const collides = filesRef.current.some(
          f => f.cloudProvider === conflict.provider && f.path === cleanNew
        );
        if (collides) {
          setMoveConflict({
            ...conflict,
            targetRelativePath: cleanNew,
            suggestedRelativePath: workspaceFileController.buildUniqueSuggestion(
              filesRef.current,
              cleanNew,
              conflict.itemType,
              conflict.provider
            ),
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
    [moveConflict, extensionStatus, moveCloudItem, applyLocalMove, notify]
  );

  // Upload files from local disk with maxPayloadBytes guard, uploads/ folder synthesis & error handling
  const handleUploadFiles = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (isReadOnly || !canCreateFiles) {
        notify('File uploads are disabled in read-only mode');
        return;
      }
      const fileList = e.target.files;
      if (!fileList || fileList.length === 0) return;

      const targetProvider =
        selectedDriveRef.current && selectedDriveRef.current !== 'all'
          ? selectedDriveRef.current
          : cloudProviderRef.current;
      const maxBytes =
        handshakeInfo?.capabilities?.maxPayloadBytes ?? H2_DEFAULT_MAX_PAYLOAD_BYTES;

      let acceptedCount = 0;

      Array.from(fileList).forEach(f => {
        if (f.size > maxBytes) {
          notify(
            `Skipped "${f.name}" (${fileSystemService.formatFileSize(f.size)}) — exceeds ${fileSystemService.formatFileSize(maxBytes)} limit.`
          );
          return;
        }
        acceptedCount += 1;

        const isImg = f.type.startsWith('image/') && !f.type.includes('svg');
        const isVid = f.type.startsWith('video/');
        const isAud = f.type.startsWith('audio/') || fileSystemService.isAudioFile(f.name, f.type);
        const isPdf = fileSystemService.isPdfFile(f.name, f.type);
        const isBinaryUpload =
          isImg || isVid || isAud || isPdf || fileSystemService.isKnownBinaryExtension(f.name);
        const resolvedMime = f.type || fileSystemService.inferMimeType(f.name);

        const reader = new FileReader();
        reader.onerror = () => {
          notify(`Failed to read uploaded file "${f.name}".`);
        };

        if (isBinaryUpload) {
          reader.onload = evt => {
            const dataUrl = (evt.target?.result as string) || '';
            const commaIdx = dataUrl.indexOf(',');
            const base64Content = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
            const { nextFiles, createdFile } = workspaceFileController.createUploadedFile(
              filesRef.current,
              {
                filename: f.name,
                content: base64Content,
                mimeType: resolvedMime,
                sizeBytes: f.size,
                isBinary: true,
                binaryUrl: dataUrl,
                targetProvider,
                driveRoot: Boolean(handshakeInfo?.driveRootActive),
              }
            );
            latestContentByIdRef.current[createdFile.id] = base64Content;
            filesRef.current = nextFiles;
            setFiles(nextFiles);
            commitOpenTabs(prev => [
              ...prev,
              {
                fileId: createdFile.id,
                path: createdFile.path,
                title: createdFile.name,
                previewMode: 'code',
              },
            ]);
            commitActiveTabId(createdFile.id);
          };
          reader.readAsDataURL(f);
        } else {
          reader.onload = evt => {
            const text = (evt.target?.result as string) || '';
            const { nextFiles, createdFile } = workspaceFileController.createUploadedFile(
              filesRef.current,
              {
                filename: f.name,
                content: text,
                mimeType: resolvedMime,
                sizeBytes: f.size,
                isBinary: false,
                targetProvider,
                driveRoot: Boolean(handshakeInfo?.driveRootActive),
              }
            );
            latestContentByIdRef.current[createdFile.id] = text;
            filesRef.current = nextFiles;
            setFiles(nextFiles);
            commitOpenTabs(prev => [
              ...prev,
              {
                fileId: createdFile.id,
                path: createdFile.path,
                title: createdFile.name,
                previewMode: 'split',
              },
            ]);
            commitActiveTabId(createdFile.id);
          };
          reader.readAsText(f);
        }
      });

      if (acceptedCount > 0) {
        notify(`Imported ${acceptedCount} file${acceptedCount === 1 ? '' : 's'}`);
      }
      e.target.value = '';
    },
    [
      isReadOnly,
      canCreateFiles,
      handshakeInfo?.capabilities?.maxPayloadBytes,
      handshakeInfo?.driveRootActive,
      commitOpenTabs,
      commitActiveTabId,
      notify,
    ]
  );

  // Palette & Explorer folder triggers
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

  // Unified Command Registry context shared by both Command Palette and global keyboard shortcuts
  const commandContext = useMemo<CommandRegistryContext>(
    () => ({
      activeTabId,
      activeFile,
      openTabsCount: openTabs.length,
      closedTabsCount,
      dirtyFilesCount,
      hasActiveTextEditor,
      isSaving,
      isReadOnly,
      canSave,
      extensionStatus,
      isSidebarOpen,
      wordWrap,
      minimap,
      colorMode: settings.colorMode,
      customShortcuts: settings.customShortcuts,
      onNewTextFile: handleNewTextFile,
      onNewMarkdownFile: handleNewMarkdownFile,
      onCloseTab: id => handleCloseTab(id),
      onCloseAllTabs: handleCloseAllTabs,
      onUndoCloseTab: handleUndoCloseTab,
      onOpenCloudFileModal: () => setIsOpenFileModalOpen(true),
      onOpenQuickOpen: openQuickOpen,
      onOpenCommandPalette: openCommandPalette,
      onOpenDrive: handleOpenDriveFromMenu,
      onSaveCurrent: () => handleSaveCurrent(),
      onOpenSaveAs: () => handleOpenSaveAs(),
      onSaveAll: handleSaveAll,
      onEditAction: action => {
        void handleEditAction(action);
      },
      onOpenPreferences: handleOpenPreferences,
      onViewRefresh: handleViewRefresh,
      onToggleSidebar: () => updateSettings({ sidebarOpen: !isSidebarOpen }),
      onOpenSearch: () => setIsSearchOpen(true),
      onToggleWordWrap: () => updateSettings({ wordWrap: !wordWrap }),
      onToggleMinimap: () => updateSettings({ minimap: !minimap }),
      onOpenSystemShortcuts: handleOpenSystemShortcuts,
      onOpenCustomShortcuts: handleOpenCustomShortcuts,
      onSidebarFolderAction: triggerSidebarFolderAction,
      onNextTab: handleNextTab,
      onPreviousTab: handlePreviousTab,
      onMoveLineDown: handleMoveLineDown,
      onMoveLineUp: handleMoveLineUp,
      onGoToLine: handleGoToLine,
      onOpenBridgeStatus: handleOpenBridgeStatus,
      onOpenBridgeDebugger: handleOpenBridgeDebugger,
      onConnectBridge: () => {
        void startBridge();
      },
      onDisconnectBridge: stopBridge,
      onSetColorMode: mode => {
        setColorMode(mode);
        notify(`Switched to ${mode === 'light' ? 'Light' : 'Dark'} mode`);
      },
      onOpenExportPreferences: () => setIsExportPrefsOpen(true),
      onOpenImportPreferences: () => setIsImportPrefsOpen(true),
      onResetPreferences: () => {
        resetSettings();
        notify('Preferences reset to defaults');
      },
      onOpenBridgeDocs: () => setIsShortcutsOpen(true),
      onOpenAbout: () => setIsAboutOpen(true),
    }),
    [
      activeTabId,
      activeFile,
      openTabs.length,
      closedTabsCount,
      dirtyFilesCount,
      hasActiveTextEditor,
      isSaving,
      isReadOnly,
      canSave,
      extensionStatus,
      isSidebarOpen,
      wordWrap,
      minimap,
      settings.colorMode,
      settings.customShortcuts,
      handleNewTextFile,
      handleNewMarkdownFile,
      handleCloseTab,
      handleCloseAllTabs,
      handleUndoCloseTab,
      openQuickOpen,
      openCommandPalette,
      handleOpenDriveFromMenu,
      handleSaveCurrent,
      handleOpenSaveAs,
      handleSaveAll,
      handleEditAction,
      handleOpenPreferences,
      handleViewRefresh,
      updateSettings,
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
      resetSettings,
      notify,
    ]
  );

  const ideCommands = useMemo(
    () => commandRegistryBuilder.buildPaletteCommands(commandContext),
    [commandContext]
  );

  const handleExecuteShortcutCommand = useCallback(
    (commandId: ShortcutCommandId) => {
      commandRegistryBuilder.executeShortcutCommand(commandId, commandContext);
    },
    [commandContext]
  );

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

  // Capture-phase global shortcut & two-key chord hook
  const { pendingChord } = useGlobalShortcuts({
    customShortcuts: settings.customShortcuts,
    hasBlockingModal,
    openTopMenu,
    setOpenTopMenu,
    activeTabId,
    onExecuteCommand: handleExecuteShortcutCommand,
    onGoToLine: handleGoToLine,
    onCloseTab: id => handleCloseTab(id),
    onNotify: notify,
  });

  return (
    <div className="h-dvh w-full flex flex-col bg-slate-50 dark:bg-[#18181b] text-slate-900 dark:text-zinc-200 select-auto overflow-hidden">
      {/* Main Menu Bar + Centered Command Palette Trigger */}
      <MenuBar
        workspaceName={workspaceName}
        hasActiveFile={Boolean(activeFile)}
        hasActiveTextEditor={hasActiveTextEditor}
        hasActiveTab={Boolean(activeTabId)}
        openTabsCount={openTabs.length}
        closedTabsCount={closedTabsCount}
        isActiveFileUntitled={Boolean(activeFile?.isUntitled)}
        isActiveFileLoaded={Boolean(
          activeFile && activeFile.contentLoaded !== false && !activeFile.isLoadingContent
        )}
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
        onEditAction={action => {
          void handleEditAction(action);
        }}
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
      <WorkspaceConnectionBanner
        extensionStatus={extensionStatus}
        connectionError={connectionError}
        connectionReasonCode={connectionReasonCode}
        onRetryConnect={() => {
          void startBridge();
        }}
        onDismiss={dismissConnectionError}
      />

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
              onDoubleClick={handleResetSidebarWidth}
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
            closeTabShortcut={shortcutEngine.getEffectivePrimaryShortcut(
              'file.closeTab',
              settings.customShortcuts
            )}
            newTabShortcut={shortcutEngine.getEffectivePrimaryShortcut(
              'file.newTab',
              settings.customShortcuts
            )}
            onSelectTab={handleSelectTab}
            onNewTab={handleNewTextFile}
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
                    onConnectBridge={() => {
                      void startBridge();
                    }}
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
                    onConnectBridge={() => {
                      void startBridge();
                    }}
                  />
                }
                preferencesView={
                  <PreferencesPage
                    settings={settings}
                    isBridgeConnected={extensionStatus === 'connected'}
                    drives={handshakeInfo?.drives}
                    availableDrives={connectedDrives}
                    listDriveEntries={listDriveEntries}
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
                newFileShortcutLabel={shortcutEngine.getEffectivePrimaryShortcut(
                  'file.newText',
                  settings.customShortcuts
                )}
                quickOpenShortcutLabel={shortcutEngine.getEffectivePrimaryShortcut(
                  'file.quickOpen',
                  settings.customShortcuts
                )}
                searchShortcutLabel={shortcutEngine.getEffectivePrimaryShortcut(
                  'view.searchWorkspace',
                  settings.customShortcuts
                )}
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

      {/* All Top-Level Workspace Modals */}
      <WorkspaceModalsHost
        files={files}
        selectedFolder={selectedFolder}
        settings={settings}
        extensionStatus={extensionStatus}
        handshakeInfo={handshakeInfo}
        isReadOnly={isReadOnly}
        canSave={canSave}
        canCreateFolders={canCreateFolders}
        connectedDrives={connectedDrives}
        defaultModalDrive={defaultModalDrive}
        ideCommands={ideCommands}
        isPaletteOpen={isPaletteOpen}
        paletteInitialMode={paletteInitialMode}
        isOpenFileModalOpen={isOpenFileModalOpen}
        isSearchOpen={isSearchOpen}
        isShortcutsOpen={isShortcutsOpen}
        isAboutOpen={isAboutOpen}
        isExportPrefsOpen={isExportPrefsOpen}
        isImportPrefsOpen={isImportPrefsOpen}
        saveAsTargetFile={saveAsTargetFile}
        pendingCloseRequest={pendingCloseRequest}
        listDriveEntries={listDriveEntries}
        readRawCloudFile={readRawCloudFile}
        saveRawCloudFile={saveRawCloudFile}
        createRawCloudFolder={createRawCloudFolder}
        onClosePalette={() => setIsPaletteOpen(false)}
        onSelectFile={handleSelectFile}
        onOpenCloudFileSelection={handleOpenCloudFileSelection}
        onCloseOpenFileModal={() => setIsOpenFileModalOpen(false)}
        onCloseSearch={() => setIsSearchOpen(false)}
        onCloseShortcuts={() => setIsShortcutsOpen(false)}
        onOpenSystemShortcuts={handleOpenSystemShortcuts}
        onCloseAbout={() => setIsAboutOpen(false)}
        onPersistExportOptions={updateSettings}
        onCloseExportPrefs={() => setIsExportPrefsOpen(false)}
        onImportPreferences={importSettingsFromJson}
        onCloseImportPrefs={() => setIsImportPrefsOpen(false)}
        onConfirmSaveToCloud={handleConfirmSaveToCloud}
        onDownloadLocalFallback={handleDownloadLocalFallback}
        onCloseSaveAs={handleCloseSaveAsModal}
        onUnsavedSaveAndClose={handleUnsavedSaveAndClose}
        onUnsavedDiscardAndClose={handleUnsavedDiscardAndClose}
        onCancelPendingClose={() => setPendingCloseRequest(null)}
        onNotify={notify}
      />
    </div>
  );
}
