import { randomUUID } from 'node:crypto';
import type { LoginInput, PublicUser, RegisterInput, UpdateProfileInput } from '@collab/shared';
import { REFRESH_TOKEN_TTL_SECONDS } from '@collab/shared';
import type { Database, Executor } from '@/db/client';
import type { UserRow } from '@/db/schema';
import { AppError } from '@/middleware/error-handler';
import { createUsersRepository, type UsersRepository } from '@/modules/users/users.repository';
import { createRefreshTokensRepository } from './refresh-tokens.repository';
import type { PasswordHasher } from './passwords';
import { judgeRefreshToken } from './refresh-verdict';
import type { TokenService } from './tokens';

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResult {
  user: PublicUser;
  tokens: IssuedTokens;
}

export interface AuthService {
  register(input: RegisterInput): Promise<AuthResult>;
  login(input: LoginInput): Promise<AuthResult>;
  refresh(refreshToken: string): Promise<AuthResult>;
  logout(refreshToken: string | undefined): Promise<void>;
  getUser(userId: string): Promise<PublicUser>;
  updateProfile(userId: string, input: UpdateProfileInput): Promise<PublicUser>;
}

export interface AuthServiceDeps {
  db: Database;
  hasher: PasswordHasher;
  tokens: TokenService;
  now?: () => Date;
}

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    createdAt: row.createdAt.toISOString(),
  };
}

const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(err: unknown): boolean {
  // Drizzle wraps driver errors, so the Postgres code can sit on `cause`.
  const code = (e: unknown) =>
    typeof e === 'object' && e !== null && 'code' in e ? (e as { code: unknown }).code : undefined;
  const cause =
    typeof err === 'object' && err !== null && 'cause' in err
      ? (err as { cause: unknown }).cause
      : undefined;
  return code(err) === UNIQUE_VIOLATION || code(cause) === UNIQUE_VIOLATION;
}

const invalidCredentials = () =>
  new AppError(401, 'UNAUTHENTICATED', 'Email or password is incorrect.');
const sessionExpired = () =>
  new AppError(401, 'UNAUTHENTICATED', 'Your session has ended. Sign in again.');

export function createAuthService({
  db,
  hasher,
  tokens,
  now = () => new Date(),
}: AuthServiceDeps): AuthService {
  const users: UsersRepository = createUsersRepository(db);

  // Verified against when an email is unknown, so "no such account" costs the same time as
  // "wrong password" and the response does not reveal which accounts exist.
  let dummyHash: Promise<string> | undefined;
  const getDummyHash = () => (dummyHash ??= hasher.hash('not-a-real-password'));

  async function issueTokens(
    executor: Executor,
    userId: string,
    familyId: string,
  ): Promise<IssuedTokens> {
    const refreshToken = tokens.generateRefreshToken();
    await createRefreshTokensRepository(executor).insert({
      userId,
      familyId,
      tokenHash: tokens.hashRefreshToken(refreshToken),
      expiresAt: new Date(now().getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000),
    });
    return { accessToken: await tokens.signAccessToken(userId), refreshToken };
  }

  return {
    async register(input) {
      if (await users.findByEmail(input.email)) {
        throw new AppError(409, 'CONFLICT', 'An account with this email already exists.');
      }
      const passwordHash = await hasher.hash(input.password);

      try {
        return await db.transaction(async (tx) => {
          const user = await createUsersRepository(tx).create({
            email: input.email,
            displayName: input.displayName,
            passwordHash,
          });
          const issued = await issueTokens(tx, user.id, randomUUID());
          return { user: toPublicUser(user), tokens: issued };
        });
      } catch (err) {
        // Two simultaneous sign-ups with one email: the unique index decides, we report it cleanly.
        if (isUniqueViolation(err)) {
          throw new AppError(409, 'CONFLICT', 'An account with this email already exists.');
        }
        throw err;
      }
    },

    async login(input) {
      const user = await users.findByEmail(input.email);
      const hashToCheck = user?.passwordHash ?? (await getDummyHash());
      const passwordOk = await hasher.verify(hashToCheck, input.password);
      if (!user || !passwordOk) throw invalidCredentials();

      const issued = await issueTokens(db, user.id, randomUUID());
      return { user: toPublicUser(user), tokens: issued };
    },

    async refresh(refreshToken) {
      const tokenHash = tokens.hashRefreshToken(refreshToken);
      const outcome = await db.transaction(async (tx) => {
        const repo = createRefreshTokensRepository(tx);
        const row = await repo.findByHash(tokenHash);
        const verdict = judgeRefreshToken(row, now());
        if (!row || verdict === 'unknown') return { kind: 'rejected' as const };
        if (verdict === 'expired') return { kind: 'rejected' as const };

        // 'reused' (already rotated) or a lost race on claim(): treat both as theft.
        const claimed = verdict === 'ok' ? await repo.claim(row.id) : undefined;
        if (!claimed) {
          await repo.revokeFamily(row.familyId);
          return { kind: 'reused' as const };
        }

        const issued = await issueTokens(tx, row.userId, row.familyId);
        return { kind: 'rotated' as const, userId: row.userId, issued };
      });

      // A reuse must commit its family revocation, so it is reported after the transaction ends.
      if (outcome.kind !== 'rotated') throw sessionExpired();

      const user = await users.findById(outcome.userId);
      if (!user) throw sessionExpired();
      return { user: toPublicUser(user), tokens: outcome.issued };
    },

    async logout(refreshToken) {
      if (!refreshToken) return;
      const repo = createRefreshTokensRepository(db);
      const row = await repo.findByHash(tokens.hashRefreshToken(refreshToken));
      if (row) await repo.revokeFamily(row.familyId);
    },

    async getUser(userId) {
      const user = await users.findById(userId);
      if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
      return toPublicUser(user);
    },

    async updateProfile(userId, input) {
      const values: { displayName?: string; avatarUrl?: string | null } = {};
      if (input.displayName !== undefined) values.displayName = input.displayName;
      if (input.avatarUrl !== undefined) values.avatarUrl = input.avatarUrl;

      const user = await users.updateProfile(userId, values);
      if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
      return toPublicUser(user);
    },
  };
}
