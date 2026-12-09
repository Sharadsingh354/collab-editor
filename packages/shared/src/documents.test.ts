import { describe, expect, it } from 'vitest';
import { createDocumentSchema, listDocumentsQuerySchema, renameDocumentSchema } from './documents';

describe('createDocumentSchema', () => {
  it('allows no title and trims a given one', () => {
    expect(createDocumentSchema.parse({}).title).toBeUndefined();
    expect(createDocumentSchema.parse({ title: '  Plan  ' }).title).toBe('Plan');
  });

  it('rejects blank and over-long titles', () => {
    expect(createDocumentSchema.safeParse({ title: '   ' }).success).toBe(false);
    expect(createDocumentSchema.safeParse({ title: 'x'.repeat(201) }).success).toBe(false);
    expect(createDocumentSchema.safeParse({ title: 'x'.repeat(200) }).success).toBe(true);
  });
});

describe('renameDocumentSchema', () => {
  it('requires a title', () => {
    expect(renameDocumentSchema.safeParse({}).success).toBe(false);
    expect(renameDocumentSchema.parse({ title: ' Notes ' }).title).toBe('Notes');
  });
});

describe('listDocumentsQuerySchema', () => {
  it('defaults the limit and coerces it from a string', () => {
    expect(listDocumentsQuerySchema.parse({}).limit).toBe(20);
    expect(listDocumentsQuerySchema.parse({ limit: '5' }).limit).toBe(5);
  });

  it('rejects out-of-range limits and array-valued parameters', () => {
    expect(listDocumentsQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(listDocumentsQuerySchema.safeParse({ limit: '51' }).success).toBe(false);
    expect(listDocumentsQuerySchema.safeParse({ query: ['a', 'b'] }).success).toBe(false);
  });

  it('trims the search text', () => {
    expect(listDocumentsQuerySchema.parse({ query: '  plan ' }).query).toBe('plan');
  });
});
