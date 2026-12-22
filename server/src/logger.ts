import pino from 'pino';

/** Session tokens travel in these headers; they must never reach the logs. */
export const LOG_REDACT_PATHS = ['req.headers.cookie', 'res.headers["set-cookie"]'];

export function buildLoggerOptions(level: string): pino.LoggerOptions {
  return {
    level,
    base: { service: 'receipts' },
    redact: { paths: LOG_REDACT_PATHS, censor: '[redacted]' },
  };
}

export const logger = pino(
  buildLoggerOptions(
    process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  ),
);
