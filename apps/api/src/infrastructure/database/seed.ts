import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { Argon2PasswordHasher } from '../security/password-hasher.js';
import { createDatabase } from './client.js';
import { memberProfiles, profileFacts, resources, users } from './schema/index.js';
import { DEMO_PASSWORD, SEED_RESOURCES, SEED_USERS } from './seed-data.js';

/** Idempotent: safe to run on every start. Existing rows are left untouched. */
export async function seedDemoData(databaseUrl: string) {
  const handle = createDatabase(databaseUrl, 2);
  const passwordHash = await new Argon2PasswordHasher().hash(DEMO_PASSWORD);

  try {
    await handle.db.transaction(async (tx) => {
      for (const seed of SEED_USERS) {
        const [user] = await tx
          .insert(users)
          .values({
            email: seed.email,
            displayName: seed.displayName,
            role: seed.role,
            passwordHash,
          })
          .onConflictDoNothing({ target: users.email })
          .returning();
        if (!user || !seed.profile) continue;

        await tx.insert(memberProfiles).values({
          userId: user.id,
          timezone: seed.profile.timezone,
          phone: seed.profile.phone,
          smsOptIn: seed.profile.smsOptIn,
          preferredChannels: seed.profile.smsOptIn ? ['email', 'sms'] : ['email'],
        });
        await tx.insert(profileFacts).values({
          userId: user.id,
          factKey: 'preferred_name',
          factValue: seed.displayName.split(' ')[0]!,
          source: 'member',
        });
      }

      await tx
        .insert(resources)
        .values(SEED_RESOURCES)
        .onConflictDoUpdate({
          target: resources.slug,
          set: {
            title: sql`excluded.title`,
            summary: sql`excluded.summary`,
            contact: sql`excluded.contact`,
            tags: sql`excluded.tags`,
          },
        });
    });
  } finally {
    await handle.close();
  }
}

const invokedDirectly = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (invokedDirectly) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set');
    process.exit(1);
  }
  seedDemoData(url)
    .then(() =>
      console.log(
        `Seeded ${SEED_USERS.length} demo accounts and ${SEED_RESOURCES.length} resources`,
      ),
    )
    .catch((error: unknown) => {
      console.error('Seeding failed', error);
      process.exit(1);
    });
}
