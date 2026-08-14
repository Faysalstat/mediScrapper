import notifier from 'node-notifier';
import { logger } from './logger.js';

export interface AlertPayload {
  title: string;
  message: string;
}

export interface AlertSink {
  fire(payload: AlertPayload): void;
}

export class ConsoleAlertSink implements AlertSink {
  fire(payload: AlertPayload): void {
    const banner = '!'.repeat(60);
    // eslint-disable-next-line no-console
    console.log(`\n${banner}\nALERT: ${payload.title}\n${payload.message}\n${banner}\n`);
    logger.warn({ alert: payload.title }, payload.message);
  }
}

export class ToastAlertSink implements AlertSink {
  fire(payload: AlertPayload): void {
    notifier.notify({
      title: payload.title,
      message: payload.message,
      sound: true,
      wait: false,
    });
  }
}

class CompositeAlertSink implements AlertSink {
  constructor(private readonly sinks: AlertSink[]) {}
  fire(payload: AlertPayload): void {
    for (const sink of this.sinks) {
      try {
        sink.fire(payload);
      } catch (err) {
        logger.error({ err }, 'Alert sink failed to fire');
      }
    }
  }
}

/**
 * Default alert sink used across the app: console banner (always visible in logs) plus a
 * Windows toast notification (so a stalled unattended run is noticeable even away from a
 * terminal). Swap in a Slack/webhook sink later without touching call sites.
 */
export const defaultAlertSink: AlertSink = new CompositeAlertSink([new ConsoleAlertSink(), new ToastAlertSink()]);
