import { Queue, Worker, type ConnectionOptions, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import type {
  EnqueueResult,
  StructuredLoggerPort,
  TaskHandler,
  TaskQueuePort
} from '../domain/ports.js';
import {
  DEFAULT_DLQ_NAME,
  DEFAULT_QUEUE_NAME,
  parseTaskEnvelope,
  type DeadLetterRecord,
  type EnqueueTaskOptions,
  type TaskEnvelope,
  type TaskType
} from '../domain/tasks.js';
import { StructuredLoggerService } from './structured-logger.service.js';

export interface BullMqAdapterOptions {
  redisUrl: string;
  queueName?: string;
  dlqName?: string;
  concurrency?: number;
  defaultTimeoutMs?: number;
  defaultAttempts?: number;
  defaultBackoffMs?: number;
  logger?: StructuredLoggerPort;
}

interface StoredJobPayload {
  task: TaskEnvelope;
  timeoutMs: number;
}

async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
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

function createRedisConnection(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false
  });
}

export class BullMqTaskQueueAdapter implements TaskQueuePort {
  private readonly redisUrl: string;
  private readonly queueName: string;
  private readonly dlqName: string;
  private readonly concurrency: number;
  private readonly defaultTimeoutMs: number;
  private readonly defaultAttempts: number;
  private readonly defaultBackoffMs: number;
  private readonly logger: StructuredLoggerPort;
  private readonly handlers = new Map<TaskType, TaskHandler<TaskEnvelope>>();

  private queueConn: Redis | null = null;
  private dlqConn: Redis | null = null;
  private workerConn: Redis | null = null;
  private queue: Queue<StoredJobPayload> | null = null;
  private dlq: Queue<DeadLetterRecord> | null = null;
  private worker: Worker<StoredJobPayload> | null = null;

  constructor(options: BullMqAdapterOptions) {
    this.redisUrl = options.redisUrl;
    this.queueName = options.queueName ?? DEFAULT_QUEUE_NAME;
    this.dlqName = options.dlqName ?? DEFAULT_DLQ_NAME;
    this.concurrency = options.concurrency ?? 4;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 15000;
    this.defaultAttempts = options.defaultAttempts ?? 3;
    this.defaultBackoffMs = options.defaultBackoffMs ?? 500;
    this.logger = options.logger ?? new StructuredLoggerService();
  }

  private ensureQueues(): { queue: Queue<StoredJobPayload>; dlq: Queue<DeadLetterRecord> } {
    if (!this.queue || !this.dlq) {
      this.queueConn = createRedisConnection(this.redisUrl);
      this.dlqConn = createRedisConnection(this.redisUrl);
      this.queue = new Queue<StoredJobPayload>(this.queueName, {
        connection: this.queueConn as unknown as ConnectionOptions
      });
      this.dlq = new Queue<DeadLetterRecord>(this.dlqName, {
        connection: this.dlqConn as unknown as ConnectionOptions
      });
    }
    return { queue: this.queue, dlq: this.dlq };
  }

  async publish(taskInput: TaskEnvelope, options: EnqueueTaskOptions = {}): Promise<EnqueueResult> {
    const task = parseTaskEnvelope(taskInput);
    const { queue } = this.ensureQueues();
    const jobId = task.idempotencyKey;
    const existing = await queue.getJob(jobId);
    if (existing) {
      this.logger.info('task.deduplicated', {
        correlationId: task.correlationId,
        taskType: task.type,
        idempotencyKey: jobId
      });
      return { jobId, deduplicated: true };
    }
    await queue.add(
      task.type,
      { task, timeoutMs: options.timeoutMs ?? this.defaultTimeoutMs },
      {
        jobId,
        attempts: options.maxAttempts ?? this.defaultAttempts,
        backoff: {
          type: 'exponential',
          delay: options.backoffMs ?? this.defaultBackoffMs
        },
        removeOnComplete: { count: 1000 },
        removeOnFail: { count: 1000 }
      }
    );
    this.logger.info('task.published', {
      correlationId: task.correlationId,
      taskType: task.type,
      version: task.version,
      idempotencyKey: jobId
    });
    return { jobId, deduplicated: false };
  }

  registerHandler<T extends TaskEnvelope>(taskType: T['type'], handler: TaskHandler<T>): void {
    this.handlers.set(taskType, handler as unknown as TaskHandler<TaskEnvelope>);
  }

  async startWorker(): Promise<void> {
    if (this.worker) return;
    const { dlq } = this.ensureQueues();
    this.workerConn = createRedisConnection(this.redisUrl);
    this.worker = new Worker<StoredJobPayload>(
      this.queueName,
      async (job: Job<StoredJobPayload>) => {
        const task = parseTaskEnvelope(job.data.task);
        const timeoutMs = job.data.timeoutMs ?? this.defaultTimeoutMs;
        const attempt = job.attemptsMade + 1;
        const maxAttempts = job.opts.attempts ?? this.defaultAttempts;
        const handler = this.handlers.get(task.type);
        if (!handler) {
          throw new Error(`Nenhum handler registrado para a tarefa ${task.type}.`);
        }

        this.logger.info('task.started', {
          correlationId: task.correlationId,
          taskType: task.type,
          idempotencyKey: task.idempotencyKey,
          jobId: job.id,
          attempt,
          maxAttempts
        });

        await withTimeout(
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
          jobId: job.id,
          attempt
        });
      },
      {
        connection: this.workerConn as unknown as ConnectionOptions,
        concurrency: this.concurrency
      }
    );

    this.worker.on('failed', async (job, error) => {
      if (!job) return;
      const maxAttempts = job.opts.attempts ?? this.defaultAttempts;
      const task = job.data?.task;
      this.logger.warn('task.attempt_failed', {
        correlationId: task?.correlationId,
        taskType: task?.type ?? job.name,
        idempotencyKey: task?.idempotencyKey ?? job.id,
        attempt: job.attemptsMade,
        maxAttempts,
        errorMessage: error.message
      });

      if (job.attemptsMade >= maxAttempts && task) {
        const record: DeadLetterRecord = {
          task,
          attempts: job.attemptsMade,
          failedAt: new Date().toISOString(),
          errorName: error.name || 'Error',
          errorMessage: error.message
        };
        try {
          await dlq.add(task.type, record, {
            jobId: `dlq:${task.idempotencyKey}:${Date.now()}`
          });
          this.logger.error('task.dead_lettered', {
            correlationId: task.correlationId,
            taskType: task.type,
            idempotencyKey: task.idempotencyKey,
            attempts: job.attemptsMade,
            errorName: record.errorName,
            errorMessage: record.errorMessage
          });
        } catch (dlqError) {
          this.logger.error('task.dlq_write_failed', {
            correlationId: task.correlationId,
            taskType: task.type,
            errorMessage: dlqError instanceof Error ? dlqError.message : String(dlqError)
          });
        }
      }
    });
  }

  async stopWorker(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
      this.worker = null;
    }
    if (this.workerConn) {
      this.workerConn.disconnect();
      this.workerConn = null;
    }
  }

  async close(): Promise<void> {
    await this.stopWorker();
    if (this.queue) {
      await this.queue.close();
      this.queue = null;
    }
    if (this.dlq) {
      await this.dlq.close();
      this.dlq = null;
    }
    if (this.queueConn) {
      this.queueConn.disconnect();
      this.queueConn = null;
    }
    if (this.dlqConn) {
      this.dlqConn.disconnect();
      this.dlqConn = null;
    }
  }
}
