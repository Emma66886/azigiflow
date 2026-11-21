import type { Database, Executor } from '../../infrastructure/database/client.js';
import type { RequestContext } from '../../shared/context.js';
import type { UserRole, UserStatus } from '../../shared/domain.js';
import { conflict, notFound, unprocessable } from '../../shared/errors/app-error.js';
import type { AuditLog } from '../audit/index.js';
import type { NewUser, UserRecord, UsersRepository } from './users.repository.js';

export interface PasswordHasher {
  hash(password: string): Promise<string>;
}

export interface StaffAccountInput {
  email: string;
  displayName: string;
  password: string;
  role: Extract<UserRole, 'concierge' | 'admin'>;
}

export const normaliseEmail = (email: string) => email.trim().toLowerCase();

export class UsersService {
  constructor(
    private readonly db: Database,
    private readonly repository: UsersRepository,
    private readonly hasher: PasswordHasher,
    private readonly audit: AuditLog,
  ) {}

  findById(id: string) {
    return this.repository.findById(id);
  }

  findByEmail(email: string) {
    return this.repository.findByEmail(normaliseEmail(email));
  }

  findManyByIds(ids: string[]) {
    return this.repository.findManyByIds(ids);
  }

  /** Inserts inside the caller's transaction; throws 409 when the email is taken. */
  async create(executor: Executor, user: NewUser): Promise<UserRecord> {
    const created = await this.repository.insert(executor, {
      ...user,
      email: normaliseEmail(user.email),
    });
    if (!created) throw conflict('email_taken', 'An account with this email already exists.');
    return created;
  }

  async rename(executor: Executor, userId: string, displayName: string): Promise<UserRecord> {
    const user = await this.repository.rename(executor, userId, displayName.trim());
    if (!user) throw notFound('user');
    return user;
  }

  async listStaff() {
    return this.repository.listByRoles(['concierge', 'admin']);
  }

  async createStaffAccount(context: RequestContext, input: StaffAccountInput): Promise<UserRecord> {
    const passwordHash = await this.hasher.hash(input.password);
    return this.db.transaction(async (tx) => {
      const user = await this.create(tx, {
        email: input.email,
        displayName: input.displayName,
        passwordHash,
        role: input.role,
      });
      await this.audit.record(tx, context, {
        action: 'user.created',
        resourceType: 'user',
        resourceId: user.id,
        metadata: { role: user.role },
      });
      return user;
    });
  }

  /**
   * Deactivation takes effect on the next request: session lookup joins on
   * user status, so existing sessions stop authenticating immediately.
   */
  async setStatus(
    context: RequestContext,
    userId: string,
    status: UserStatus,
  ): Promise<UserRecord> {
    if (userId === context.actor.userId && status === 'deactivated') {
      throw unprocessable('You cannot deactivate your own account.');
    }
    return this.db.transaction(async (tx) => {
      const user = await this.repository.setStatus(tx, userId, status);
      if (!user) throw notFound('user');
      await this.audit.record(tx, context, {
        action: status === 'deactivated' ? 'user.deactivated' : 'user.reactivated',
        resourceType: 'user',
        resourceId: user.id,
        metadata: { role: user.role },
      });
      return user;
    });
  }
}
