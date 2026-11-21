import { and, asc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import type { Database, Executor } from '../../infrastructure/database/client.js';
import { memberProfiles, profileFacts, users } from '../../infrastructure/database/schema/index.js';
import type { NotificationChannel } from '../../shared/domain.js';

export type ProfileRecord = typeof memberProfiles.$inferSelect;
export type FactRecord = typeof profileFacts.$inferSelect;

export interface ProfilePatch {
  timezone?: string;
  phone?: string | null;
  preferredChannels?: NotificationChannel[];
  emailOptIn?: boolean;
  smsOptIn?: boolean;
  personalizationOptIn?: boolean;
}

export class ProfilesRepository {
  constructor(private readonly db: Database) {}

  async insert(executor: Executor, userId: string, timezone: string) {
    await executor.insert(memberProfiles).values({ userId, timezone });
  }

  async find(userId: string): Promise<ProfileRecord | null> {
    const [row] = await this.db
      .select()
      .from(memberProfiles)
      .where(eq(memberProfiles.userId, userId));
    return row ?? null;
  }

  async update(
    executor: Executor,
    userId: string,
    patch: ProfilePatch,
  ): Promise<ProfileRecord | null> {
    if (Object.keys(patch).length === 0) return this.find(userId);
    const [row] = await executor
      .update(memberProfiles)
      .set(patch)
      .where(eq(memberProfiles.userId, userId))
      .returning();
    return row ?? null;
  }

  async contact(userId: string) {
    const [row] = await this.db
      .select({
        userId: users.id,
        email: users.email,
        displayName: users.displayName,
        status: users.status,
        timezone: memberProfiles.timezone,
        phone: memberProfiles.phone,
        emailOptIn: memberProfiles.emailOptIn,
        smsOptIn: memberProfiles.smsOptIn,
        personalizationOptIn: memberProfiles.personalizationOptIn,
      })
      .from(users)
      .innerJoin(memberProfiles, eq(memberProfiles.userId, users.id))
      .where(eq(users.id, userId));
    return row ?? null;
  }

  async listFacts(userId: string, options: { activeOnly: boolean }): Promise<FactRecord[]> {
    return this.db
      .select()
      .from(profileFacts)
      .where(
        and(
          eq(profileFacts.userId, userId),
          options.activeOnly
            ? or(isNull(profileFacts.expiresAt), gt(profileFacts.expiresAt, new Date()))
            : undefined,
        ),
      )
      .orderBy(asc(profileFacts.factKey));
  }

  async upsertMemberFact(userId: string, key: string, value: string): Promise<FactRecord> {
    const [row] = await this.db
      .insert(profileFacts)
      .values({ userId, factKey: key, factValue: value, source: 'member', confidence: 1 })
      .onConflictDoUpdate({
        target: [profileFacts.userId, profileFacts.factKey],
        set: {
          factValue: value,
          source: 'member',
          confidence: 1,
          expiresAt: null,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row!;
  }

  /** Assistant facts never overwrite something the member entered or corrected. */
  async upsertAssistantFacts(
    executor: Executor,
    userId: string,
    facts: { key: string; value: string }[],
    expiresAt: Date,
  ) {
    if (facts.length === 0) return;
    await executor
      .insert(profileFacts)
      .values(
        facts.map((fact) => ({
          userId,
          factKey: fact.key,
          factValue: fact.value,
          source: 'assistant' as const,
          confidence: 0.7,
          expiresAt,
        })),
      )
      .onConflictDoUpdate({
        target: [profileFacts.userId, profileFacts.factKey],
        set: {
          factValue: sql`excluded.fact_value`,
          expiresAt: sql`excluded.expires_at`,
          updatedAt: new Date(),
        },
        setWhere: eq(profileFacts.source, 'assistant'),
      });
  }

  async correctFact(userId: string, factId: string, value: string): Promise<FactRecord | null> {
    const [row] = await this.db
      .update(profileFacts)
      .set({ factValue: value, source: 'member', confidence: 1, expiresAt: null })
      .where(and(eq(profileFacts.id, factId), eq(profileFacts.userId, userId)))
      .returning();
    return row ?? null;
  }

  async deleteFact(executor: Executor, userId: string, factId: string): Promise<FactRecord | null> {
    const [row] = await executor
      .delete(profileFacts)
      .where(and(eq(profileFacts.id, factId), eq(profileFacts.userId, userId)))
      .returning();
    return row ?? null;
  }

  async deleteAssistantFacts(executor: Executor, userId: string): Promise<number> {
    const rows = await executor
      .delete(profileFacts)
      .where(and(eq(profileFacts.userId, userId), eq(profileFacts.source, 'assistant')))
      .returning({ id: profileFacts.id });
    return rows.length;
  }
}
