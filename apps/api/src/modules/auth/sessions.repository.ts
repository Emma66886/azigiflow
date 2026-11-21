import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Database, Executor } from '../../infrastructure/database/client.js';
import { sessions, users } from '../../infrastructure/database/schema/index.js';

export class SessionsRepository {
  constructor(private readonly db: Database) {}

  async create(executor: Executor, userId: string, tokenHash: string, expiresAt: Date) {
    const [row] = await executor
      .insert(sessions)
      .values({ userId, tokenHash, expiresAt })
      .returning();
    return row!;
  }

  /** Resolves a live session for an active user, or null. */
  async findActive(tokenHash: string) {
    const [row] = await this.db
      .select({ sessionId: sessions.id, userId: users.id, role: users.role })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(
        and(
          eq(sessions.tokenHash, tokenHash),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, new Date()),
          eq(users.status, 'active'),
        ),
      );
    return row ?? null;
  }

  async revoke(tokenHash: string) {
    await this.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)));
  }
}
