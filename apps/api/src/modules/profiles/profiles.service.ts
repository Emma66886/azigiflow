import type { Database, Executor } from '../../infrastructure/database/client.js';
import type { RequestContext } from '../../shared/context.js';
import type { NotificationChannel } from '../../shared/domain.js';
import { notFound, unprocessable } from '../../shared/errors/app-error.js';
import type { AuditLog } from '../audit/index.js';
import type { UsersService } from '../users/index.js';
import { ASSISTANT_FACT_TTL_DAYS, isFactKey } from './profile-facts.js';
import type { ProfilePatch, ProfilesRepository } from './profiles.repository.js';

export interface ProfileUpdate {
  displayName?: string;
  timezone?: string;
  phone?: string | null;
  preferredChannels?: NotificationChannel[];
  emailOptIn?: boolean;
  smsOptIn?: boolean;
  personalizationOptIn?: boolean;
}

export interface MemberContact {
  userId: string;
  email: string;
  displayName: string;
  timezone: string;
  phone: string | null;
  emailOptIn: boolean;
  smsOptIn: boolean;
}

const CONSENT_FIELDS = ['emailOptIn', 'smsOptIn', 'personalizationOptIn'] as const;

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export class ProfilesService {
  constructor(
    private readonly db: Database,
    private readonly repository: ProfilesRepository,
    private readonly users: UsersService,
    private readonly audit: AuditLog,
  ) {}

  async createForMember(executor: Executor, userId: string, timezone: string) {
    await this.repository.insert(executor, userId, isValidTimezone(timezone) ? timezone : 'UTC');
  }

  async getMe(context: RequestContext) {
    const user = await this.users.findById(context.actor.userId);
    if (!user) throw notFound('account');
    const profile = user.role === 'member' ? await this.repository.find(user.id) : null;
    return { user, profile };
  }

  async update(context: RequestContext, update: ProfileUpdate) {
    const userId = context.actor.userId;
    const current = await this.repository.find(userId);
    if (!current) throw notFound('profile');

    if (update.timezone !== undefined && !isValidTimezone(update.timezone)) {
      throw unprocessable('That time zone is not recognised.', [
        { field: 'timezone', message: 'Use an IANA time zone such as America/Chicago' },
      ]);
    }
    const phone = update.phone === undefined ? current.phone : update.phone;
    const smsOptIn = update.smsOptIn ?? current.smsOptIn;
    if (smsOptIn && !phone) {
      throw unprocessable('Add a mobile number before turning on text reminders.', [
        { field: 'phone', message: 'Required for SMS reminders' },
      ]);
    }

    const patch: ProfilePatch = {
      timezone: update.timezone,
      phone: update.phone,
      preferredChannels: update.preferredChannels,
      emailOptIn: update.emailOptIn,
      smsOptIn: update.smsOptIn,
      personalizationOptIn: update.personalizationOptIn,
    };
    for (const key of Object.keys(patch) as (keyof ProfilePatch)[]) {
      if (patch[key] === undefined) delete patch[key];
    }

    const changedConsent = CONSENT_FIELDS.filter(
      (field) => update[field] !== undefined && update[field] !== current[field],
    );

    return this.db.transaction(async (tx) => {
      if (update.displayName !== undefined) await this.users.rename(tx, userId, update.displayName);
      const profile = await this.repository.update(tx, userId, patch);

      if (changedConsent.length > 0) {
        let removedFacts = 0;
        if (update.personalizationOptIn === false) {
          removedFacts = await this.repository.deleteAssistantFacts(tx, userId);
        }
        await this.audit.record(tx, context, {
          action: 'profile.consent_updated',
          resourceType: 'member_profile',
          resourceId: userId,
          metadata: {
            changed: changedConsent,
            ...Object.fromEntries(changedConsent.map((field) => [field, update[field]])),
            removed_assistant_facts: removedFacts,
          },
        });
      }
      return profile!;
    });
  }

  listFacts(context: RequestContext) {
    return this.repository.listFacts(context.actor.userId, { activeOnly: false });
  }

  async addFact(context: RequestContext, key: string, value: string) {
    if (!isFactKey(key)) throw unprocessable('That detail is not something AggiFlow stores.');
    return this.repository.upsertMemberFact(context.actor.userId, key, value.trim());
  }

  async correctFact(context: RequestContext, factId: string, value: string) {
    const fact = await this.repository.correctFact(context.actor.userId, factId, value.trim());
    if (!fact) throw notFound('saved detail');
    return fact;
  }

  async deleteFact(context: RequestContext, factId: string) {
    await this.db.transaction(async (tx) => {
      const fact = await this.repository.deleteFact(tx, context.actor.userId, factId);
      if (!fact) throw notFound('saved detail');
      await this.audit.record(tx, context, {
        action: 'profile_fact.deleted',
        resourceType: 'profile_fact',
        resourceId: fact.id,
        metadata: { fact_key: fact.factKey, source: fact.source },
      });
    });
  }

  /** Facts usable for personalisation right now; empty when the member has opted out. */
  async factsForContext(memberId: string): Promise<{ key: string; value: string }[]> {
    const profile = await this.repository.find(memberId);
    if (!profile?.personalizationOptIn) return [];
    const facts = await this.repository.listFacts(memberId, { activeOnly: true });
    return facts.map((fact) => ({ key: fact.factKey, value: fact.factValue }));
  }

  async personalizationEnabled(memberId: string): Promise<boolean> {
    const profile = await this.repository.find(memberId);
    return profile?.personalizationOptIn ?? false;
  }

  async recordAssistantFacts(
    executor: Executor,
    memberId: string,
    facts: { key: string; value: string }[],
  ) {
    const expiresAt = new Date(Date.now() + ASSISTANT_FACT_TTL_DAYS * 24 * 60 * 60 * 1000);
    await this.repository.upsertAssistantFacts(executor, memberId, facts, expiresAt);
  }

  /** Rejects scheduling on a channel the member has not opted into. */
  async assertChannelAllowed(memberId: string, channel: NotificationChannel) {
    const profile = await this.repository.find(memberId);
    if (!profile) throw notFound('profile');
    if (channel === 'email' && !profile.emailOptIn) {
      throw unprocessable('Email reminders are turned off in your profile.', [
        { field: 'channel', message: 'Email is not enabled' },
      ]);
    }
    if (channel === 'sms' && (!profile.smsOptIn || !profile.phone)) {
      throw unprocessable(
        'Text reminders need a mobile number and SMS turned on in your profile.',
        [{ field: 'channel', message: 'SMS is not enabled' }],
      );
    }
  }

  async contactFor(memberId: string): Promise<MemberContact | null> {
    const contact = await this.repository.contact(memberId);
    if (!contact || contact.status !== 'active') return null;
    return {
      userId: contact.userId,
      email: contact.email,
      displayName: contact.displayName,
      timezone: contact.timezone,
      phone: contact.phone,
      emailOptIn: contact.emailOptIn,
      smsOptIn: contact.smsOptIn,
    };
  }

  async basicsFor(memberId: string) {
    const contact = await this.repository.contact(memberId);
    return contact ? { displayName: contact.displayName, timezone: contact.timezone } : null;
  }
}
