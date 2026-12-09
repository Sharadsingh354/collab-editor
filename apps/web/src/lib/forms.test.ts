import { describe, expect, it } from 'vitest';
import { fieldErrorsFrom } from './forms';

describe('fieldErrorsFrom', () => {
  it('keeps the first message for each field', () => {
    const errors = fieldErrorsFrom([
      { path: ['email'], message: 'Enter a valid email address.' },
      { path: ['email'], message: 'Second message' },
      { path: ['password'], message: 'Use at least 10 characters.' },
    ]);
    expect(errors).toEqual({
      email: 'Enter a valid email address.',
      password: 'Use at least 10 characters.',
    });
  });

  it('files form-level issues under an underscore key', () => {
    expect(fieldErrorsFrom([{ path: [], message: 'Provide at least one field.' }])).toEqual({
      _: 'Provide at least one field.',
    });
  });
});
