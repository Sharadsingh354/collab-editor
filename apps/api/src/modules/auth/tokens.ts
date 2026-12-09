import { createHmac, randomBytes } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import { ACCESS_TOKEN_TTL_SECONDS } from '@collab/shared';

export interface TokenServiceOptions {
  accessSecret: string;
  refreshSecret: string;
  /** Injectable clock so tests can mint expired tokens without sleeping. */
  now?: () => Date;
}

export interface TokenService {
  signAccessToken(userId: string): Promise<string>;
  /** Returns the user id, or undefined for a missing, tampered or expired token. */
  verifyAccessToken(token: string): Promise<string | undefined>;
  generateRefreshToken(): string;
  /** Refresh tokens are random and opaque; only this keyed hash is stored in the database. */
  hashRefreshToken(token: string): string;
}

export function createTokenService({
  accessSecret,
  refreshSecret,
  now = () => new Date(),
}: TokenServiceOptions): TokenService {
  const accessKey = new TextEncoder().encode(accessSecret);

  return {
    async signAccessToken(userId) {
      const issuedAt = Math.floor(now().getTime() / 1000);
      return new SignJWT({})
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(userId)
        .setIssuedAt(issuedAt)
        .setExpirationTime(issuedAt + ACCESS_TOKEN_TTL_SECONDS)
        .sign(accessKey);
    },

    async verifyAccessToken(token) {
      try {
        const { payload } = await jwtVerify(token, accessKey, {
          algorithms: ['HS256'],
          currentDate: now(),
        });
        return typeof payload.sub === 'string' ? payload.sub : undefined;
      } catch {
        return undefined;
      }
    },

    generateRefreshToken() {
      return randomBytes(32).toString('base64url');
    },

    hashRefreshToken(token) {
      return createHmac('sha256', refreshSecret).update(token).digest('hex');
    },
  };
}
