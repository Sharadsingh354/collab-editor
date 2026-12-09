import { and, eq, isNull } from 'drizzle-orm';
import type { Executor } from '@/db/client';
import { refreshTokens, type NewRefreshTokenRow, type RefreshTokenRow } from '@/db/schema';

export interface RefreshTokensRepository {
  insert(values: NewRefreshTokenRow): Promise<void>;
  findByHash(tokenHash: string): Promise<RefreshTokenRow | undefined>;
  /**
   * Atomically revokes a token that is still active. Returns undefined when the token was already
   * revoked, which is how two concurrent refreshes with the same token are told apart.
   */
  claim(id: string): Promise<RefreshTokenRow | undefined>;
  revokeFamily(familyId: string): Promise<void>;
}

export function createRefreshTokensRepository(db: Executor): RefreshTokensRepository {
  return {
    async insert(values) {
      await db.insert(refreshTokens).values(values);
    },

    async findByHash(tokenHash) {
      const [row] = await db
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, tokenHash))
        .limit(1);
      return row;
    },

    async claim(id) {
      const [row] = await db
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshTokens.id, id), isNull(refreshTokens.revokedAt)))
        .returning();
      return row;
    },

    async revokeFamily(familyId) {
      await db
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)));
    },
  };
}
