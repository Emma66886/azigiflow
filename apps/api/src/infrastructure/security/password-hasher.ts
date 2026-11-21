import { hash, verify } from '@node-rs/argon2';

/** Argon2id with the OWASP baseline parameters (19 MiB, 2 iterations). */
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export class Argon2PasswordHasher {
  hash(password: string) {
    return hash(password, OPTIONS);
  }

  verify(passwordHash: string, password: string) {
    return verify(passwordHash, password);
  }
}
