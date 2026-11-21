import {
  pino,
  stdSerializers,
  stdTimeFunctions,
  type DestinationStream,
  type Logger,
  type LoggerOptions,
} from 'pino';

/**
 * Member content, credentials and contact details never reach general-purpose
 * logs. Paths cover both top-level fields and one level of nesting, which is
 * how log calls in this codebase pass structured context.
 */
export const REDACTED_LOG_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-aggiflow-signature"]',
  'res.headers["set-cookie"]',
  ...[
    'password',
    'passwordHash',
    'token',
    'content',
    'body',
    'email',
    'phone',
    'factValue',
  ].flatMap((key) => [key, `*.${key}`]),
];

export interface LoggerSettings {
  level: string;
  pretty: boolean;
  service: string;
}

export function createLogger(settings: LoggerSettings, destination?: DestinationStream): Logger {
  const options: LoggerOptions = {
    level: settings.level,
    base: { service: settings.service },
    redact: { paths: REDACTED_LOG_PATHS, censor: '[redacted]' },
    serializers: { err: stdSerializers.err },
    timestamp: stdTimeFunctions.isoTime,
  };

  if (destination) return pino(options, destination);

  if (settings.pretty) {
    return pino({
      ...options,
      transport: {
        target: 'pino-pretty',
        options: { translateTime: 'SYS:HH:MM:ss.l', ignore: 'pid,hostname,service' },
      },
    });
  }

  return pino(options);
}

export type { Logger };
