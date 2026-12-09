import { eq } from 'drizzle-orm';
import type { Executor } from '@/db/client';
import { users, type NewUserRow, type UserRow } from '@/db/schema';

export interface UsersRepository {
  findById(id: string): Promise<UserRow | undefined>;
  findByEmail(email: string): Promise<UserRow | undefined>;
  create(values: Pick<NewUserRow, 'email' | 'displayName' | 'passwordHash'>): Promise<UserRow>;
  updateProfile(
    id: string,
    values: { displayName?: string; avatarUrl?: string | null },
  ): Promise<UserRow | undefined>;
}

export function createUsersRepository(db: Executor): UsersRepository {
  return {
    async findById(id) {
      const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      return row;
    },

    async findByEmail(email) {
      const [row] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      return row;
    },

    async create(values) {
      const [row] = await db.insert(users).values(values).returning();
      if (!row) throw new Error('insert into users returned no row');
      return row;
    },

    async updateProfile(id, values) {
      const [row] = await db
        .update(users)
        .set({ ...values, updatedAt: new Date() })
        .where(eq(users.id, id))
        .returning();
      return row;
    },
  };
}
