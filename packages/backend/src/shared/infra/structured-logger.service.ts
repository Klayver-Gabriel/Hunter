import { Injectable } from '@nestjs/common';
import type { StructuredLogContext, StructuredLoggerPort } from '../domain/ports.js';

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  event: string;
  correlationId?: string;
  [key: string]: unknown;
}

@Injectable()
export class StructuredLoggerService implements StructuredLoggerPort {
  private readonly sink: (entry: LogEntry) => void;

  constructor(sink?: (entry: LogEntry) => void) {
    this.sink =
      sink ||
      (entry => {
        const line = JSON.stringify(entry);
        if (entry.level === 'error') console.error(line);
        else if (entry.level === 'warn') console.warn(line);
        else console.log(line);
      });
  }

  info(event: string, context: StructuredLogContext = {}): void {
    this.write('info', event, context);
  }

  warn(event: string, context: StructuredLogContext = {}): void {
    this.write('warn', event, context);
  }

  error(event: string, context: StructuredLogContext = {}): void {
    this.write('error', event, context);
  }

  private write(level: LogLevel, event: string, context: StructuredLogContext): void {
    this.sink({
      timestamp: new Date().toISOString(),
      level,
      event,
      ...context
    });
  }
}
