/**
 * Thin React Adapter Hook for `CloudDriveBrowserController`.
 *
 * Manages lazy cloud directory browsing, stale-request guarding, breadcrumbs, offline
 * fallback, automatic root fallback, and parent navigation for cloud picker/save modals.
 *
 * Official Documentation:
 * - React Hooks: https://react.dev/reference/react/hooks
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CloudFile, CloudProvider } from '../types/ide';
import { H2FileMetadata, H2FolderMetadata } from '../services/H2BridgeClient';
import {
  BreadcrumbSegment,
  CloudDriveBrowserController,
  ListDriveEntriesFn,
} from '../core/CloudDriveBrowserController';

export interface UseCloudDriveBrowserOptions {
  availableDrives: CloudProvider[];
  defaultDrive?: CloudProvider;
  isBridgeConnected: boolean;
  workspaceFiles?: ReadonlyArray<CloudFile>;
  listDriveEntries: ListDriveEntriesFn;
}

export interface LoadFolderOptions {
  allowRootFallback?: boolean;
  fallbackNoticePrefix?: string;
}

export function useCloudDriveBrowser({
  availableDrives,
  defaultDrive,
  isBridgeConnected,
  workspaceFiles = [],
  listDriveEntries,
}: UseCloudDriveBrowserOptions) {
  const controllerRef = useRef<CloudDriveBrowserController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new CloudDriveBrowserController();
  }
  const controller = controllerRef.current;

  const driveOptions = useMemo(
    () => controller.resolveDriveOptions(availableDrives, defaultDrive),
    [controller, availableDrives, defaultDrive]
  );

  const [provider, setProvider] = useState<CloudProvider>(driveOptions[0]);
  const [folderPath, setFolderPath] = useState<string>('');
  const [currentFolderId, setCurrentFolderId] = useState<string | undefined>(undefined);
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbSegment[]>([]);
  const [folders, setFolders] = useState<H2FolderMetadata[]>([]);
  const [files, setFiles] = useState<H2FileMetadata[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Keep latest refs so `loadFolder` stays referentially stable across background re-renders
  const workspaceFilesRef = useRef(workspaceFiles);
  workspaceFilesRef.current = workspaceFiles;
  const isBridgeConnectedRef = useRef(isBridgeConnected);
  isBridgeConnectedRef.current = isBridgeConnected;
  const listDriveEntriesRef = useRef(listDriveEntries);
  listDriveEntriesRef.current = listDriveEntries;

  // Invalidate any in-flight listing when the consuming modal unmounts
  useEffect(() => {
    return () => {
      controller.invalidatePendingRequests();
    };
  }, [controller]);

  const loadFolder = useCallback(
    async (
      targetProvider: CloudProvider,
      targetPath: string,
      targetFolderId?: string,
      options: LoadFolderOptions = {}
    ) => {
      const token = controller.nextRequestToken();
      const cleanPath = controller.normalizePath(targetPath);

      setProvider(targetProvider);
      setFolderPath(cleanPath);
      setCurrentFolderId(targetFolderId);
      setBreadcrumbs(prev => controller.deriveBreadcrumbs(cleanPath, prev, targetFolderId));
      setError(null);
      setNotice(null);

      if (!isBridgeConnectedRef.current) {
        const offline = controller.listOfflineEntries(
          workspaceFilesRef.current,
          targetProvider,
          cleanPath
        );
        setFolders(offline.folders);
        setFiles(offline.files);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      try {
        const res = await listDriveEntriesRef.current({
          provider: targetProvider,
          basePath: cleanPath,
          baseFolderId: targetFolderId,
          maxDepth: 1,
        });

        if (!controller.isCurrentRequest(token)) return;

        setFolders(controller.sortDirectFolders(res.folders, cleanPath));
        setFiles(controller.sortFiles(res.files));
      } catch (err: unknown) {
        if (!controller.isCurrentRequest(token)) return;
        const message = err instanceof Error ? err.message : undefined;

        if (options.allowRootFallback && cleanPath) {
          setNotice(
            options.fallbackNoticePrefix ||
              `Folder "${cleanPath}" could not be opened directly on ${targetProvider}. Showing drive root instead.`
          );
          try {
            const rootRes = await listDriveEntriesRef.current({
              provider: targetProvider,
              basePath: '',
              maxDepth: 1,
            });
            if (!controller.isCurrentRequest(token)) return;
            setFolderPath('');
            setCurrentFolderId(undefined);
            setBreadcrumbs([]);
            setFolders(controller.sortDirectFolders(rootRes.folders, ''));
            setFiles(controller.sortFiles(rootRes.files));
          } catch (rootErr: unknown) {
            if (!controller.isCurrentRequest(token)) return;
            const rootMsg = rootErr instanceof Error ? rootErr.message : undefined;
            setFolders([]);
            setFiles([]);
            setError(rootMsg || `Failed to list ${targetProvider} root`);
          }
        } else {
          setFolders([]);
          setFiles([]);
          setError(message || `Failed to list folder "${cleanPath || '/'}"`);
        }
      } finally {
        if (controller.isCurrentRequest(token)) {
          setIsLoading(false);
        }
      }
    },
    [controller]
  );

  const openSubfolder = useCallback(
    (folder: H2FolderMetadata) => {
      const cleanSub = controller.normalizePath(folder.relativePath);
      setBreadcrumbs(prev => controller.deriveBreadcrumbs(cleanSub, prev, folder.folderId));
      return loadFolder(provider, cleanSub, folder.folderId, { allowRootFallback: false });
    },
    [controller, loadFolder, provider]
  );

  const navigateUp = useCallback(() => {
    const cleanCurrent = controller.normalizePath(folderPath);
    if (!cleanCurrent) return Promise.resolve();
    const parentPath = controller.getParentPath(cleanCurrent);
    const parentSeg = breadcrumbs.find(b => b.path === parentPath);
    return loadFolder(provider, parentPath, parentSeg?.folderId, { allowRootFallback: false });
  }, [controller, folderPath, breadcrumbs, loadFolder, provider]);

  const switchDrive = useCallback(
    (nextDrive: CloudProvider) => {
      setBreadcrumbs([]);
      return loadFolder(nextDrive, '', undefined, { allowRootFallback: false });
    },
    [loadFolder]
  );

  const setManualFolderPath = useCallback(
    (nextRawPath: string) => {
      setFolderPath(nextRawPath);
      setCurrentFolderId(undefined);
      setBreadcrumbs(prev => controller.deriveBreadcrumbs(nextRawPath, prev));
    },
    [controller]
  );

  const invalidate = useCallback(() => {
    controller.invalidatePendingRequests();
    setIsLoading(false);
  }, [controller]);

  return {
    controller,
    driveOptions,
    provider,
    folderPath,
    currentFolderId,
    breadcrumbs,
    folders,
    files,
    isLoading,
    notice,
    error,
    setError,
    setNotice,
    setManualFolderPath,
    loadFolder,
    openSubfolder,
    navigateUp,
    switchDrive,
    invalidate,
  };
}
