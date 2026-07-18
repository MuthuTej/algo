import fs from 'fs';
import path from 'path';
import winston from 'winston';
import { env } from '../config/env';

/**
 * Winston root logger. Every module derives a child with { module: '...' }.
 * - Console: colourised, human friendly
 * - combined.log: everything
 * - error.log: errors only
 * JournalEngine additionally mirrors log lines into SQLite for the app.
 */
if (!fs.existsSync(env.logDir)) {
  fs.mkdirSync(env.logDir, { recursive: true });
}

const fileFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
  winston.format.errors({ stack: true }),
  winston.format.json(),
);

const consoleFormat = winston.format.combine(
  winston.format.timestamp({ format: 'HH:mm:ss.SSS' }),
  winston.format.colorize(),
  winston.format.printf(({ timestamp, level, message, module, ...rest }) => {
    const mod = module ? `[${String(module)}]` : '';
    const extra = Object.keys(rest).length ? ` ${JSON.stringify(rest)}` : '';
    return `${timestamp} ${level} ${mod} ${message}${extra}`;
  }),
);

export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL ?? 'info',
  transports: [
    new winston.transports.Console({ format: consoleFormat }),
    new winston.transports.File({
      filename: path.join(env.logDir, 'combined.log'),
      format: fileFormat,
      maxsize: 10 * 1024 * 1024,
      maxFiles: 5,
      tailable: true,
    }),
    new winston.transports.File({
      filename: path.join(env.logDir, 'error.log'),
      level: 'error',
      format: fileFormat,
      maxsize: 10 * 1024 * 1024,
      maxFiles: 3,
      tailable: true,
    }),
  ],
});

/** Create a module-scoped child logger, e.g. moduleLogger('MarketEngine'). */
export function moduleLogger(module: string): winston.Logger {
  return logger.child({ module });
}
