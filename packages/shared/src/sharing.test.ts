import { describe, expect, it } from 'vitest';
import { changeRoleSchema, setLinkSchema, shareDocumentSchema } from './sharing';

describe('shareDocumentSchema', () => {
  it('normalises the email and accepts the two shareable roles', () => {
    const result = shareDocumentSchema.parse({ email: '  Grace@Example.COM ', role: 'editor' });
    expect(result).toEqual({ email: 'grace@example.com', role: 'editor' });
    expect(shareDocumentSchema.safeParse({ email: 'a@b.co', role: 'viewer' }).success).toBe(true);
  });

  it('cannot hand out ownership', () => {
    expect(shareDocumentSchema.safeParse({ email: 'a@b.co', role: 'owner' }).success).toBe(false);
    expect(changeRoleSchema.safeParse({ role: 'owner' }).success).toBe(false);
    expect(setLinkSchema.safeParse({ role: 'owner' }).success).toBe(false);
  });

  it('rejects a bad email or a missing role', () => {
    expect(shareDocumentSchema.safeParse({ email: 'nope', role: 'viewer' }).success).toBe(false);
    expect(shareDocumentSchema.safeParse({ email: 'a@b.co' }).success).toBe(false);
  });
});
