import { create } from 'zustand';
import {
  initialEditorUiState,
  uploadFinished,
  uploadStarted,
  type EditorDialog,
  type EditorUiState,
} from './editor-state';

interface EditorStore extends EditorUiState {
  openDialog: (dialog: Exclude<EditorDialog, null>) => void;
  closeDialog: () => void;
  beginUpload: () => void;
  endUpload: (error?: string) => void;
  /** Records a failure for a file that never started uploading (for example, wrong type). */
  failUpload: (message: string) => void;
  clearUploadError: () => void;
  reset: () => void;
}

/** UI-only editor state (open dialogs, upload progress). Document content lives in Yjs. */
export const useEditorStore = create<EditorStore>()((set) => ({
  ...initialEditorUiState,
  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null }),
  beginUpload: () => set(uploadStarted),
  endUpload: (error) => set((state) => uploadFinished(state, error)),
  failUpload: (message) => set({ uploadError: message }),
  clearUploadError: () => set({ uploadError: null }),
  reset: () => set(initialEditorUiState),
}));
