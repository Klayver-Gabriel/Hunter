import type {
  EnqueueResult,
  StructuredLoggerPort,
  TaskHandler,
  TaskQueuePort
} from '../domain/ports.js';
import {
  parseTaskEnvelope,
  type DeadLetterRecord,
  type EnqueueTaskOptions,
  type TaskEnvelope,
  type TaskType
} from '../domain/tasks.js';
import { StructuredLoggerService } from './structured-logger.service.js';

export interface MemoryQueueOptions {
  defaultAttempts?: number;
  defaultBackoffMs?: number;
  defaultTimeoutMs?: number;
  logger?: StructuredLoggerPort;
}

interface QueuedItem {
  task: TaskEnvelope;
  maxAttempts: number;
  backoffMs: number;
  timeoutMs: number;
}

async function runWithTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`Tarefa excedeu o tempo limite de ${timeoutMs}ms.`));
        }, timeoutMs);
      })
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export class MemoryTaskQueueAdapter implements TaskQueuePort {
  private readonly handlers = new Map<TaskType, TaskHandler<TaskEnvelope>>();
  private readonly pending: QueuedItem[] = [];
  private readonly seenKeys = new Set<string>();
  private readonly deadLetters: DeadLetterRecord[] = [];
  private readonly logger: StructuredLoggerPort;
  private readonly defaultAttempts: number;
  private readonly defaultBackoffMs: number;
  private readonly defaultTimeoutMs: number;
  private running = false;
  private activeProcessing: Promise<void> | null = null;

  constructor(options: MemoryQueueOptions = {}) {
    this.defaultAttempts = options.defaultAttempts ?? 3;
    this.defaultBackoffMs = options.defaultBackoffMs ?? 25;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 5000;
    this.logger = options.logger ?? new StructuredLoggerService();
  }

  async publish(taskInput: TaskEnvelope, options: EnqueueTaskOptions = {}): Promise<EnqueueResult> {
    const task = parseTaskEnvelope(taskInput);
    const jobId = task.idempotencyKey;
    if (this.seenKeys.has(jobId)) {
      this.logger.info('task.deduplicated', {
        correlationId: task.correlationId,
        taskType: task.type,
        idempotencyKey: jobId
      });
      return { jobId, deduplicated: true };
    }
    this.seenKeys.add(jobId);
    this.pending.push({
      task,
      maxAttempts: options.maxAttempts ?? this.defaultAttempts,
      backoffMs: options.backoffMs ?? this.defaultBackoffMs,
      timeoutMs: options.timeoutMs ?? this.defaultTimeoutMs
    });
    this.logger.info('task.published', {
      correlationId: task.correlationId,
      taskType: task.type,
      version: task.version,
      idempotencyKey: jobId
    });
    if (this.running) {
      this.kick();
    }
    return { jobId, deduplicated: false };
  }

  registerHandler<T extends TaskEnvelope>(taskType: T['type'], handler: TaskHandler<T>): void {
    this.handlers.set(taskType, handler as unknown as TaskHandler<TaskEnvelope>);
  }

  async startWorker(): Promise<void> {
    this.running = true;
    this.kick();
  }

  async stopWorker(): Promise<void> {
    this.running = false;
    if (this.activeProcessing) {
      await this.activeProcessing;
    }
  }

  async drain(): Promise<void> {
    const wasRunning = this.running;
    this.running = true;
    while (this.activeProcessing || this.pending.length > 0) {
      if (this.activeProcessing) {
        await this.activeProcessing;
      }
      if (this.pending.length > 0) {
        await this.processLoop();
      }
    }
    this.running = wasRunning;
  }

  async getDeadLetters(): Promise<DeadLetterRecord[]> {
    return structuredClone(this.deadLetters);
  }

  async close(): Promise<void> {
    await this.stopWorker();
  }

  private kick(): void {
    if (!this.activeProcessing && this.running && this.pending.length > 0) {
      this.activeProcessing = this.processLoop().finally(() => {
        this.activeProcessing = null;
        if (this.running && this.pending.length > 0) this.kick();
      });
    }
  }

  private async processLoop(): Promise<void> {
    while (this.running && this.pending.length > 0) {
      const item = this.pending.shift()!;
      await this.executeItem(item);
    }
  }

  private async executeItem(item: QueuedItem): Promise<void> {
    const { task, maxAttempts, backoffMs, timeoutMs } = item;
    const handler = this.handlers.get(task.type);
    if (!handler) {
      const error = new Error(`Nenhum handler registrado para a tarefa ${task.type}.`);
      this.moveToDlq(task, 1, error);
      return;
    }

    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      this.logger.info('task.started', {
        correlationId: task.correlationId,
        taskType: task.type,
        idempotencyKey: task.idempotencyKey,
        attempt,
        maxAttempts
      });
      try {
        await runWithTimeout(
          signal =>
            handler.handle(task, {
              attempt,
              maxAttempts,
              signal,
              logger: this.logger
            }),
          timeoutMs
        );
        this.logger.info('task.completed', {
          correlationId: task.correlationId,
          taskType: task.type,
          idempotencyKey: task.idempotencyKey,
          attempt
        });
        return;
      } catch (error) {
        lastError = error;
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn('task.attempt_failed', {
          correlationId: task.correlationId,
          taskType: task.type,
          idempotencyKey: task.idempotencyKey,
          attempt,
          maxAttempts,
          errorMessage: message
        });
        if (attempt < maxAttempts) {
          const delay = backoffMs * Math.pow(2, attempt - 1);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }

    this.moveToDlq(task, maxAttempts, lastError);
  }

  private moveToDlq(task: TaskEnvelope, attempts: number, error: unknown): void {
    const err = error instanceof Error ? error : new Error(String(error));
    const record: DeadLetterRecord = {
      task,
      attempts,
      failedAt: new Date().toISOString(),
      errorName: err.name || 'Error',
      errorMessage: err.message
    };
    this.deadLetters.push(record);
    this.logger.error('task.dead_lettered', {
      correlationId: task.correlationId,
      taskType: task.type,
      idempotencyKey: task.idempotencyKey,
      attempts,
      errorName: record.errorName,
      errorMessage: record.errorMessage
    });
  }
}
