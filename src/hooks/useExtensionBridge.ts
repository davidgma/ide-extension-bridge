/**
 * Slim React adapter hook for the Clockie H2 Bridge Protocol v1.7+ (H2_CLOUD_BRIDGE).
 *
 * All stateful session coordination, race-safe connection guards, unified save tracking,
 * observation management, payload mapping, and browser lifecycle handling live in
 * encapsulated domain classes:
 * - src/services/H2BridgeClient.ts (postMessage transport & single-flight session recovery)
 * - src/services/H2InteractionLogger.ts (200-entry ring buffer & dispatch metadata)
 * - src/core/H2TreeMapper.ts (protocol-to-CloudFile mapping & deduplication)
 * - src/core/H2SessionController.ts (session state machine & lifecycle controller)
 *
 * This hook instantiates one H2SessionController per mount, subscribes to its immutable
 * state snapshot via React's useSyncExternalStore, keeps all latest parent callbacks in a
 * single ref, and returns stable bound action references with zero dependency churn.
 *
 * Official Documentation:
 * - React Hooks: https://react.dev/reference/react
 * - React useSyncExternalStore: https://react.dev/reference/react/useSyncExternalStore
 */

import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  H2MoveErrorInfo,
  H2SaveConflictInfo,
  H2SessionCallbacks,
  H2SessionController,
} from '../core/H2SessionController';

export type { H2MoveErrorInfo, H2SaveConflictInfo };

export type UseExtensionBridgeProps = H2SessionCallbacks;

export function useExtensionBridge(props: UseExtensionBridgeProps = {}) {
  // Store the latest parent callbacks and startup options in a single ref so the
  // controller always invokes fresh closures without 20+ useEffect sync pairs.
  const callbacksRef = useRef<H2SessionCallbacks>(props);
  callbacksRef.current = {
    ...props,
    directStartupDriveMode: props.directStartupDriveMode ?? 'all',
    directStartupDrive: props.directStartupDrive ?? '',
  };

  // Lazily instantiate one encapsulated H2SessionController for the lifetime of the mount
  const controllerRef = useRef<H2SessionController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new H2SessionController(() => callbacksRef.current);
  }
  const controller = controllerRef.current;

  // Subscribe cleanly to immutable controller state snapshots
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  );

  // Attach prerender-safe startup, H2_BRIDGE_READY, pagehide, and bfcache pageshow listeners
  useEffect(() => {
    return controller.attachLifecycle();
  }, [controller]);

  return {
    sessionId: snapshot.sessionId,
    extensionStatus: snapshot.extensionStatus,
    handshakeInfo: snapshot.handshakeInfo,
    connectionError: snapshot.connectionError,
    connectionReasonCode: snapshot.connectionReasonCode,
    messagesLog: snapshot.messagesLog,
    activeObservations: snapshot.activeObservations,
    isSaving: snapshot.isSaving,
    startBridge: controller.startBridge,
    stopBridge: controller.stopBridge,
    requestWorkspaceTree: controller.requestWorkspaceTree,
    switchDriveRoot: controller.switchDriveRoot,
    expandFolder: controller.expandFolder,
    openFolderTarget: controller.openFolderTarget,
    statCloudFile: controller.statCloudFile,
    readCloudFile: controller.readCloudFile,
    readBinaryCloudFile: controller.readBinaryCloudFile,
    readMultipleCloudFiles: controller.readMultipleCloudFiles,
    saveCloudFile: controller.saveCloudFile,
    saveBinaryCloudFile: controller.saveBinaryCloudFile,
    saveAllCloudFiles: controller.saveAllCloudFiles,
    deleteCloudItem: controller.deleteCloudItem,
    createCloudFolder: controller.createCloudFolder,
    moveCloudItem: controller.moveCloudItem,
    observeCloudFile: controller.observeCloudFile,
    observeCloudFolder: controller.observeCloudFolder,
    unobserveCloud: controller.unobserveCloud,
    listDriveEntries: controller.listDriveEntries,
    readRawCloudFile: controller.readRawCloudFile,
    saveRawCloudFile: controller.saveRawCloudFile,
    saveAsCloudFile: controller.saveAsCloudFile,
    createRawCloudFolder: controller.createRawCloudFolder,
    dismissConnectionError: controller.dismissConnectionError,
    clearLogs: controller.clearLogs,
  };
}
