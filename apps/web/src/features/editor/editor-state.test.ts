import { describe, expect, it } from 'vitest';
import { initialEditorUiState, uploadFinished, uploadStarted } from './editor-state';

describe('upload state', () => {
  it('counts concurrent uploads and clears the previous error when one starts', () => {
    const failed = { ...initialEditorUiState, uploadError: 'Old error' };
    const one = { ...failed, ...uploadStarted(failed) };
    expect(one.pendingUploads).toBe(1);
    expect(one.uploadError).toBe(null);

    const two = { ...one, ...uploadStarted(one) };
    expect(two.pendingUploads).toBe(2);
  });

  it('keeps a failure visible even if a later upload succeeds', () => {
    let state = { ...initialEditorUiState, ...uploadStarted(initialEditorUiState) };
    state = { ...state, ...uploadStarted(state) };
    state = { ...state, ...uploadFinished(state, 'Too large') };
    state = { ...state, ...uploadFinished(state) };
    expect(state.pendingUploads).toBe(0);
    expect(state.uploadError).toBe('Too large');
  });

  it('never goes below zero', () => {
    expect(uploadFinished(initialEditorUiState).pendingUploads).toBe(0);
  });
});
