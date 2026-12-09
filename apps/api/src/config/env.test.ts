import { describe, expect, it } from 'vitest';
import { parseEnv } from './env';

const valid = {
  DATABASE_URL: 'postgres://user:pass@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
};

describe('parseEnv', () => {
  it('applies defaults for optional values', () => {
    const env = parseEnv(valid);
    expect(env.NODE_ENV).toBe('development');
    expect(env.API_PORT).toBe(4000);
    expect(env.WEB_ORIGIN).toBe('http://localhost:5173');
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.CLOUDINARY_URL).toBeUndefined();
  });

  it('coerces the port from a string', () => {
    expect(parseEnv({ ...valid, API_PORT: '8080' }).API_PORT).toBe(8080);
  });

  it('treats blank values as unset', () => {
    const env = parseEnv({ ...valid, API_PORT: '', CLOUDINARY_URL: '' });
    expect(env.API_PORT).toBe(4000);
    expect(env.CLOUDINARY_URL).toBeUndefined();
  });

  it('accepts a well-formed Cloudinary URL and rejects a malformed one', () => {
    const ok = parseEnv({ ...valid, CLOUDINARY_URL: 'cloudinary://123:abc@my-cloud' });
    expect(ok.CLOUDINARY_URL).toBe('cloudinary://123:abc@my-cloud');
    expect(() => parseEnv({ ...valid, CLOUDINARY_URL: 'https://example.com' })).toThrow(
      'CLOUDINARY_URL',
    );
  });

  it('has safe defaults for proxy, rate limits and collaboration tuning', () => {
    const env = parseEnv(valid);
    expect(env.TRUST_PROXY).toBe(0);
    expect(env.RATE_LIMIT_SCALE).toBe(1);
    expect(env.COLLAB_EVICT_DELAY_MS).toBe(30_000);
    expect(env.COLLAB_VERSION_INTERVAL_MS).toBe(600_000);
    expect(env.COLLAB_VERSION_UPDATE_THRESHOLD).toBe(100);
  });

  it('bounds the rate limit scale and the proxy count', () => {
    expect(parseEnv({ ...valid, RATE_LIMIT_SCALE: '1000' }).RATE_LIMIT_SCALE).toBe(1000);
    expect(() => parseEnv({ ...valid, RATE_LIMIT_SCALE: '0' })).toThrow('RATE_LIMIT_SCALE');
    expect(() => parseEnv({ ...valid, RATE_LIMIT_SCALE: '5000' })).toThrow('RATE_LIMIT_SCALE');
    expect(() => parseEnv({ ...valid, TRUST_PROXY: '-1' })).toThrow('TRUST_PROXY');
    expect(parseEnv({ ...valid, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
  });

  it('rejects a missing database url', () => {
    const { DATABASE_URL: _omitted, ...rest } = valid;
    expect(() => parseEnv(rest)).toThrow('DATABASE_URL');
  });

  it('rejects an invalid port', () => {
    expect(() => parseEnv({ ...valid, API_PORT: '70000' })).toThrow('API_PORT');
  });

  it('rejects short secrets', () => {
    expect(() => parseEnv({ ...valid, JWT_ACCESS_SECRET: 'short' })).toThrow('JWT_ACCESS_SECRET');
  });

  it('rejects identical access and refresh secrets', () => {
    const secret = 'c'.repeat(32);
    expect(() =>
      parseEnv({ ...valid, JWT_ACCESS_SECRET: secret, JWT_REFRESH_SECRET: secret }),
    ).toThrow('JWT_REFRESH_SECRET');
  });

  it('rejects development secrets in production', () => {
    expect(() =>
      parseEnv({
        ...valid,
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: `dev-only-${'x'.repeat(30)}`,
      }),
    ).toThrow('production');
  });
});
