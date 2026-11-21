import { createHash, randomBytes } from 'node:crypto';
import type { Database } from '../../infrastructure/database/client.js';
import type { Argon2PasswordHasher } from '../../infrastructure/security/password-hasher.js';
import { systemContext, type Actor } from '../../shared/context.js';
import { AppError, unauthorized } from '../../shared/errors/app-error.js';
import type { AuditLog } from '../audit/index.js';
import type { ProfilesService } from '../profiles/index.js';
import type { UserRecord, UsersService } from '../users/index.js';
import type { SessionsRepository } from './sessions.repository.js';

export interface RegistrationInput {
  email: string;
  password: string;
  displayName: string;
  timezone: string;
}

export interface IssuedSession {
  user: UserRecord;
  token: string;
  expiresAt: Date;
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Opaque, server-side sessions: the token is random, only its SHA-256 hash is
 * stored, and every lookup re-checks the account status so deactivation and
 * logout take effect immediately.
 */
export class AuthService {
  private dummyHash: Promise<string> | null = null;

  constructor(
    private readonly db: Database,
    private readonly users: UsersService,
    private readonly profiles: ProfilesService,
    private readonly sessions: SessionsRepository,
    private readonly hasher: Argon2PasswordHasher,
    private readonly audit: AuditLog,
    private readonly sessionTtlHours: number,
  ) {}

  async register(input: RegistrationInput, correlationId: string): Promise<IssuedSession> {
    const passwordHash = await this.hasher.hash(input.password);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = this.expiry();

    const user = await this.db.transaction(async (tx) => {
      const created = await this.users.create(tx, {
        email: input.email,
        displayName: input.displayName,
        passwordHash,
        role: 'member',
      });
      await this.profiles.createForMember(tx, created.id, input.timezone);
      await this.sessions.create(tx, created.id, hashToken(token), expiresAt);
      await this.audit.record(tx, systemContext(correlationId), {
        action: 'user.registered',
        resourceType: 'user',
        resourceId: created.id,
        metadata: { role: created.role },
      });
      return created;
    });

    return { user, token, expiresAt };
  }

  async login(email: string, password: string): Promise<IssuedSession> {
    const user = await this.users.findByEmail(email);

    // Verify against a throwaway hash for unknown emails so response timing
    // does not reveal which addresses have accounts.
    const passwordHash = user?.passwordHash ?? (await this.getDummyHash());
    const valid = await this.hasher.verify(passwordHash, password);

    if (!user || !valid) throw unauthorized('That email and password combination is not correct.');
    if (user.status !== 'active') {
      throw new AppError(403, 'account_deactivated', 'This account has been deactivated.');
    }

    const token = randomBytes(32).toString('base64url');
    const expiresAt = this.expiry();
    await this.sessions.create(this.db, user.id, hashToken(token), expiresAt);
    return { user, token, expiresAt };
  }

  async logout(token: string) {
    await this.sessions.revoke(hashToken(token));
  }

  async authenticate(token: string): Promise<Actor | null> {
    if (token.length < 20 || token.length > 100) return null;
    const session = await this.sessions.findActive(hashToken(token));
    return session
      ? { userId: session.userId, role: session.role, sessionId: session.sessionId }
      : null;
  }

  private expiry() {
    return new Date(Date.now() + this.sessionTtlHours * 60 * 60 * 1000);
  }

  private getDummyHash() {
    this.dummyHash ??= this.hasher.hash(randomBytes(16).toString('hex'));
    return this.dummyHash;
  }
}
