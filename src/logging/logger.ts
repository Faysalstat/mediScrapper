import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import { config } from '../config/index.js';

fs.mkdirSync(config.LOG_DIR, { recursive: true });

const today = new Date().toISOString().slice(0, 10);
const logFilePath = path.join(config.LOG_DIR, `scraper-${today}.log`);

const targets: pino.TransportTargetOptions[] = [
  { target: 'pino/file', options: { destination: logFilePath, mkdir: true }, level: config.LOG_LEVEL },
];

if (process.stdout.isTTY) {
  targets.push({ target: 'pino-pretty', options: { colorize: true }, level: config.LOG_LEVEL });
} else {
  targets.push({ target: 'pino/file', options: { destination: 1 }, level: config.LOG_LEVEL });
}

export const logger = pino({ level: config.LOG_LEVEL }, pino.transport({ targets }));
