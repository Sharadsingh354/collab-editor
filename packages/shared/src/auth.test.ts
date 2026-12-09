import { describe, expect, it } from 'vitest';
import { loginSchema, registerSchema, updateProfileSchema } from './auth';

const validRegistration = {
  email: 'ada@example.com',
  displayName: 'Ada',
  password: 'correct horse battery',
};

describe('registerSchema', () => {
  it('normalises the email and trims the name', () => {
    const result = registerSchema.parse({
      ...validRegistration,
      email: '  Ada@Example.COM ',
      displayName: '  Ada Lovelace ',
    });
    expect(result.email).toBe('ada@example.com');
    expect(result.displayName).toBe('Ada Lovelace');
  });

  it('rejects short passwords', () => {
    expect(registerSchema.safeParse({ ...validRegistration, password: 'short' }).success).toBe(
      false,
    );
  });

  it('rejects invalid emails and empty names', () => {
    expect(registerSchema.safeParse({ ...validRegistration, email: 'nope' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validRegistration, displayName: '   ' }).success).toBe(
      false,
    );
  });
});

describe('loginSchema', () => {
  it('accepts any non-empty password', () => {
    expect(loginSchema.safeParse({ email: 'ada@example.com', password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'ada@example.com', password: '' }).success).toBe(false);
  });
});

describe('updateProfileSchema', () => {
  it('needs at least one field', () => {
    expect(updateProfileSchema.safeParse({}).success).toBe(false);
    expect(updateProfileSchema.safeParse({ displayName: 'Ada' }).success).toBe(true);
  });

  it('accepts https avatars, null to clear, and rejects other schemes', () => {
    expect(
      updateProfileSchema.safeParse({ avatarUrl: 'https://cdn.example.com/a.png' }).success,
    ).toBe(true);
    expect(updateProfileSchema.safeParse({ avatarUrl: null }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ avatarUrl: 'javascript:alert(1)' }).success).toBe(false);
  });
});
