import { describe, expect, it } from 'vitest';
import { createLogger } from '../../src/shared/observability/logger.js';
import { LogCapture } from '../support/harness.js';

describe('log redaction', () => {
  it('removes credentials, contact details and member content', () => {
    const capture = new LogCapture();
    const logger = createLogger({ level: 'info', pretty: false, service: 'test' }, capture);

    logger.info(
      {
        req: { headers: { authorization: 'Bearer secret-token', cookie: 'aggiflow_session=abc' } },
        password: 'hunter2-hunter2',
        member: { email: 'rosa@example.com', phone: '+15550100123', content: 'I feel unwell' },
        reminderId: 'rem-123',
      },
      'test event',
    );

    const line = capture.text;
    for (const secret of [
      'secret-token',
      'aggiflow_session=abc',
      'hunter2',
      'rosa@example.com',
      '+15550100123',
      'I feel unwell',
    ]) {
      expect(line).not.toContain(secret);
    }
    expect(line).toContain('rem-123');
    expect(line).toContain('[redacted]');
  });
});
