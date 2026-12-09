import { describe, expect, it } from 'vitest';
import { CAPABILITIES, can, isRole } from './roles';

describe('permission matrix', () => {
  it('lets the owner do everything', () => {
    for (const capability of CAPABILITIES) {
      expect(can('owner', capability)).toBe(true);
    }
  });

  it('lets editors edit and restore versions but not share or delete', () => {
    expect(can('editor', 'read')).toBe(true);
    expect(can('editor', 'edit')).toBe(true);
    expect(can('editor', 'restoreVersion')).toBe(true);
    expect(can('editor', 'share')).toBe(false);
    expect(can('editor', 'managePermissions')).toBe(false);
    expect(can('editor', 'delete')).toBe(false);
  });

  it('keeps viewers read-only', () => {
    expect(can('viewer', 'read')).toBe(true);
    expect(can('viewer', 'viewVersions')).toBe(true);
    expect(can('viewer', 'edit')).toBe(false);
    expect(can('viewer', 'restoreVersion')).toBe(false);
    expect(can('viewer', 'share')).toBe(false);
    expect(can('viewer', 'delete')).toBe(false);
  });
});

describe('isRole', () => {
  it('accepts the three roles and rejects everything else', () => {
    expect(isRole('owner')).toBe(true);
    expect(isRole('editor')).toBe(true);
    expect(isRole('viewer')).toBe(true);
    expect(isRole('admin')).toBe(false);
    expect(isRole(undefined)).toBe(false);
    expect(isRole(42)).toBe(false);
  });
});
