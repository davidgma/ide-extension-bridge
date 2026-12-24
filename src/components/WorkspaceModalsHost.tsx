/**
 * Declarative Workspace Modals Host for Monarch IDE.
 *
 * Groups all nine top-level workspace dialogs (Command Palette / Quick Open, Open Cloud File,
 * Workspace Search, Bridge Documentation, About Monarch IDE, Preferences Export, Preferences
 * Import, Save As, and Unsaved Changes confirmation) in one dedicated host component so
 * App.tsx stays concise and easy to audit.
 *
 * Official Documentation:
 * - React Component Composition: https://react.dev/learn/passing-props-to-a-component
 */

import React from 'react';
import {
  CloudFile,
  CloudProvider,
  ExtensionHandshakeInfo,
  ExtensionStatus,
  IdeSettings,
  SelectedExplorerFolder,
} from '../types/ide';
import {
  H2CreateFolderRes,
  H2ReadFileRes,
  H2SaveFileRes,
} from '../services/H2BridgeClient';
import { ImportLocationMetadata } from '../services/SettingsManager';
import { ExtractedDriveEntries } from '../core/H2TreeMapper';
import { CommandPaletteModal, IdeCommand } from './CommandPaletteModal';
import { OpenCloudFileModal, OpenCloudFileSelection } from './OpenCloudFileModal';
import { SearchWorkspaceModal } from './SearchWorkspaceModal';
import { ShortcutsModal } from './ShortcutsModal';
import { AboutModal } from './AboutModal';
import { PreferencesExportModal } from './PreferencesExportModal';
import { PreferencesImportModal } from './PreferencesImportModal';
import { SaveAsModal, SaveAsConfirmParams } from './SaveAsModal';
import { UnsavedChangesModal, PendingTabCloseRequest } from './UnsavedChangesModal';

export interface WorkspaceModalsHostProps {
  // Workspace data
  files: CloudFile[];
  selectedFolder: SelectedExplorerFolder | null;
  settings: IdeSettings;
  extensionStatus: ExtensionStatus;
  handshakeInfo: ExtensionHandshakeInfo | null;
  isReadOnly: boolean;
  canSave: boolean;
  canCreateFolders: boolean;
  connectedDrives: CloudProvider[];
  defaultModalDrive: CloudProvider;
  ideCommands: IdeCommand[];

  // Modal visibility & target state
  isPaletteOpen: boolean;
  paletteInitialMode: 'files' | 'commands';
  isOpenFileModalOpen: boolean;
  isSearchOpen: boolean;
  isShortcutsOpen: boolean;
  isAboutOpen: boolean;
  isExportPrefsOpen: boolean;
  isImportPrefsOpen: boolean;
  saveAsTargetFile: CloudFile | null;
  pendingCloseRequest: PendingTabCloseRequest | null;

  // Bridge RPC adapters
  listDriveEntries: (params: {
    provider: CloudProvider;
    relativePath?: string;
    folderId?: string;
    driveRoot?: boolean;
    maxDepth?: number;
  }) => Promise<ExtractedDriveEntries>;
  readRawCloudFile: (params: {
    provider: CloudProvider;
    relativePath: string;
    fileId?: string;
    driveRoot?: boolean;
  }) => Promise<H2ReadFileRes>;
  saveRawCloudFile: (params: {
    provider: CloudProvider;
    relativePath: string;
    fileId?: string;
    content: string;
    mimeType?: string;
    driveRoot?: boolean;
  }) => Promise<H2SaveFileRes>;
  createRawCloudFolder: (params: {
    provider: CloudProvider;
    driveRoot?: boolean;
    relativePath: string;
    parentRelativePath?: string;
    parentFolderId?: string;
    folderName?: string;
  }) => Promise<H2CreateFolderRes>;

  // Modal callbacks
  onClosePalette: () => void;
  onSelectFile: (fileId: string) => void;
  onOpenCloudFileSelection: (selection: OpenCloudFileSelection) => void;
  onCloseOpenFileModal: () => void;
  onCloseSearch: () => void;
  onCloseShortcuts: () => void;
  onOpenSystemShortcuts: () => void;
  onCloseAbout: () => void;
  onPersistExportOptions: (patch: Partial<IdeSettings>) => void;
  onCloseExportPrefs: () => void;
  onImportPreferences: (
    rawJson: unknown,
    importLocationUsed?: ImportLocationMetadata
  ) => IdeSettings;
  onCloseImportPrefs: () => void;
  onConfirmSaveToCloud: (params: SaveAsConfirmParams) => Promise<boolean>;
  onDownloadLocalFallback: (sourceFile: CloudFile, downloadFilename: string) => void;
  onCloseSaveAs: () => void;
  onUnsavedSaveAndClose: () => void;
  onUnsavedDiscardAndClose: () => void;
  onCancelPendingClose: () => void;
  onNotify: (message: string) => void;
}

export const WorkspaceModalsHost: React.FC<WorkspaceModalsHostProps> = ({
  files,
  selectedFolder,
  settings,
  extensionStatus,
  handshakeInfo,
  isReadOnly,
  canSave,
  canCreateFolders,
  connectedDrives,
  defaultModalDrive,
  ideCommands,
  isPaletteOpen,
  paletteInitialMode,
  isOpenFileModalOpen,
  isSearchOpen,
  isShortcutsOpen,
  isAboutOpen,
  isExportPrefsOpen,
  isImportPrefsOpen,
  saveAsTargetFile,
  pendingCloseRequest,
  listDriveEntries,
  readRawCloudFile,
  saveRawCloudFile,
  createRawCloudFolder,
  onClosePalette,
  onSelectFile,
  onOpenCloudFileSelection,
  onCloseOpenFileModal,
  onCloseSearch,
  onCloseShortcuts,
  onOpenSystemShortcuts,
  onCloseAbout,
  onPersistExportOptions,
  onCloseExportPrefs,
  onImportPreferences,
  onCloseImportPrefs,
  onConfirmSaveToCloud,
  onDownloadLocalFallback,
  onCloseSaveAs,
  onUnsavedSaveAndClose,
  onUnsavedDiscardAndClose,
  onCancelPendingClose,
  onNotify,
}) => {
  const isBridgeConnected = extensionStatus === 'connected';

  return (
    <>
      {/* Unified Quick Open (Ctrl+P) & Command Palette (Ctrl+Shift+P / F1 / >) Modal */}
      <CommandPaletteModal
        isOpen={isPaletteOpen}
        initialMode={paletteInitialMode}
        files={files}
        commands={ideCommands}
        onClose={onClosePalette}
        onSelectFile={onSelectFile}
      />

      {/* File -> Open Cloud File Picker Modal */}
      <OpenCloudFileModal
        isOpen={isOpenFileModalOpen}
        files={files}
        selectedFolder={selectedFolder}
        isBridgeConnected={isBridgeConnected}
        availableDrives={connectedDrives}
        defaultDrive={defaultModalDrive}
        listDriveEntries={listDriveEntries}
        onOpenFile={onOpenCloudFileSelection}
        onClose={onCloseOpenFileModal}
      />

      {/* Global Workspace Search Modal */}
      <SearchWorkspaceModal
        isOpen={isSearchOpen}
        files={files}
        onClose={onCloseSearch}
        onSelectFile={onSelectFile}
      />

      {/* Bridge Documentation Modal */}
      <ShortcutsModal
        isOpen={isShortcutsOpen}
        onClose={onCloseShortcuts}
        onOpenSystemShortcuts={onOpenSystemShortcuts}
      />

      {/* About FreshFood Rocks IDE Modal */}
      <AboutModal
        isOpen={isAboutOpen}
        extensionStatus={extensionStatus}
        handshakeInfo={handshakeInfo}
        onClose={onCloseAbout}
      />

      {/* Export Preferences to JSON Modal */}
      <PreferencesExportModal
        isOpen={isExportPrefsOpen}
        settings={settings}
        isBridgeConnected={isBridgeConnected}
        isReadOnly={isReadOnly}
        canSave={canSave}
        availableDrives={connectedDrives}
        listDriveEntries={listDriveEntries}
        saveRawCloudFile={saveRawCloudFile}
        onPersistExportOptions={onPersistExportOptions}
        onExportSuccess={onNotify}
        onClose={onCloseExportPrefs}
      />

      {/* Import Preferences from JSON Modal */}
      <PreferencesImportModal
        isOpen={isImportPrefsOpen}
        settings={settings}
        isBridgeConnected={isBridgeConnected}
        availableDrives={connectedDrives}
        listDriveEntries={listDriveEntries}
        readRawCloudFile={readRawCloudFile}
        onImportPreferences={onImportPreferences}
        onImportSuccess={onNotify}
        onClose={onCloseImportPrefs}
      />

      {/* Save / Save As Cloud Destination Modal */}
      <SaveAsModal
        isOpen={Boolean(saveAsTargetFile)}
        targetFile={saveAsTargetFile}
        files={files}
        selectedFolder={selectedFolder}
        isBridgeConnected={isBridgeConnected}
        isReadOnly={isReadOnly}
        canSave={canSave}
        canCreateFolders={canCreateFolders}
        availableDrives={connectedDrives}
        defaultDrive={defaultModalDrive}
        listDriveEntries={listDriveEntries}
        createRawCloudFolder={createRawCloudFolder}
        onConfirmSaveToCloud={onConfirmSaveToCloud}
        onDownloadLocalFallback={onDownloadLocalFallback}
        onClose={onCloseSaveAs}
      />

      {/* Unsaved Changes Confirmation Modal when Closing Dirty Tabs */}
      <UnsavedChangesModal
        request={pendingCloseRequest}
        onSaveAndClose={onUnsavedSaveAndClose}
        onDiscardAndClose={onUnsavedDiscardAndClose}
        onCancel={onCancelPendingClose}
      />
    </>
  );
};
