import { asc, eq, inArray } from 'drizzle-orm';
import type { Database, Executor } from '../../infrastructure/database/client.js';
import { users } from '../../infrastructure/database/schema/index.js';
import type { UserRole, UserStatus } from '../../shared/domain.js';

export type UserRecord = typeof users.$inferSelect;

export interface NewUser {
  email: string;
  displayName: string;
  passwordHash: string;
  role: UserRole;
}

export class UsersRepository {
  constructor(private readonly db: Database) {}

  /** Returns null when the email is already registered. */
  async insert(executor: Executor, user: NewUser): Promise<UserRecord | null> {
    const [row] = await executor
      .insert(users)
      .values(user)
      .onConflictDoNothing({ target: users.email })
      .returning();
    return row ?? null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id));
    return row ?? null;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    const [row] = await this.db.select().from(users).where(eq(users.email, email));
    return row ?? null;
  }

  async findManyByIds(ids: string[]): Promise<UserRecord[]> {
    if (ids.length === 0) return [];
    return this.db.select().from(users).where(inArray(users.id, ids));
  }

  async listByRoles(roles: UserRole[]): Promise<UserRecord[]> {
    return this.db
      .select()
      .from(users)
      .where(inArray(users.role, roles))
      .orderBy(asc(users.role), asc(users.displayName));
  }

  async rename(executor: Executor, id: string, displayName: string): Promise<UserRecord | null> {
    const [row] = await executor
      .update(users)
      .set({ displayName })
      .where(eq(users.id, id))
      .returning();
    return row ?? null;
  }

  async setStatus(executor: Executor, id: string, status: UserStatus): Promise<UserRecord | null> {
    const [row] = await executor.update(users).set({ status }).where(eq(users.id, id)).returning();
    return row ?? null;
  }
}
