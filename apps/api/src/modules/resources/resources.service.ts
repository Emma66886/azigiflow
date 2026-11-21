import { and, asc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import type { Database } from '../../infrastructure/database/client.js';
import { resources } from '../../infrastructure/database/schema/index.js';
import type { GoalCategory } from '../../shared/domain.js';

export type ResourceRecord = typeof resources.$inferSelect;

export const RESOURCE_DISCLAIMER =
  'These listings are illustrative demo data. They have not been verified, and AggiFlow does not endorse any provider.';

export class ResourcesService {
  constructor(private readonly db: Database) {}

  async search(filters: { category?: GoalCategory; query?: string; limit: number }) {
    const term = filters.query?.trim();
    const pattern = term ? `%${term.replace(/[%_\\]/g, (char) => `\\${char}`)}%` : null;
    return this.db
      .select()
      .from(resources)
      .where(
        and(
          filters.category ? eq(resources.category, filters.category) : undefined,
          pattern
            ? or(
                ilike(resources.title, pattern),
                ilike(resources.summary, pattern),
                sql`array_to_string(${resources.tags}, ' ') ilike ${pattern}`,
              )
            : undefined,
        ),
      )
      .orderBy(asc(resources.category), asc(resources.title))
      .limit(filters.limit);
  }

  /** A small, category-balanced selection for the goals in a new plan. */
  async recommendFor(categories: GoalCategory[], limit = 3): Promise<ResourceRecord[]> {
    const unique = [...new Set(categories)].filter((category) => category !== 'other');
    if (unique.length === 0) return [];

    const rows = await this.db
      .select()
      .from(resources)
      .where(inArray(resources.category, unique))
      .orderBy(asc(resources.title));

    const byCategory = new Map(
      unique.map((category) => [category, rows.filter((row) => row.category === category)]),
    );
    const picked: ResourceRecord[] = [];
    for (let round = 0; picked.length < limit && round < limit; round += 1) {
      for (const category of unique) {
        const candidate = byCategory.get(category)?.[round];
        if (candidate && picked.length < limit) picked.push(candidate);
      }
    }
    return picked;
  }

  async findByIds(ids: string[]): Promise<ResourceRecord[]> {
    if (ids.length === 0) return [];
    return this.db.select().from(resources).where(inArray(resources.id, ids));
  }
}
