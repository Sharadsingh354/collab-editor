export type EditorDialog = 'link' | 'image' | null;

export interface EditorUiState {
  dialog: EditorDialog;
  pendingUploads: number;
  uploadError: string | null;
}

export const initialEditorUiState: EditorUiState = {
  dialog: null,
  pendingUploads: 0,
  uploadError: null,
};

// Pure state transitions, kept separate from the Zustand store so they can be tested directly.

export function uploadStarted(state: EditorUiState): Partial<EditorUiState> {
  return { pendingUploads: state.pendingUploads + 1, uploadError: null };
}

export function uploadFinished(state: EditorUiState, error?: string): Partial<EditorUiState> {
  return {
    pendingUploads: Math.max(0, state.pendingUploads - 1),
    // A later success must not hide an earlier failure from the same batch.
    uploadError: error ?? state.uploadError,
  };
}
