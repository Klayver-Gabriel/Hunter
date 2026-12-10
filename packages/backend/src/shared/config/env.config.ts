export type QueueDriver = 'bullmq' | 'memory';
export type StorageDriver = 's3' | 'memory';

export interface AppConfig {
  publicUrl: string;
  callbackUrl: string;
  secure: boolean;
  databaseUrl: string;
  googleClientId: string;
  googleClientSecret: string;
  port: number;
  host: string;
  sessionSeconds: number;
  bodyLimit: number;
  trustedProxies: string[];
  limits: {
    authStart: number;
    authCallback: number;
    read: number;
    save: number;
    mutation: number;
  };
  queue: {
    driver: QueueDriver;
    redisUrl: string;
    queueName: string;
    dlqName: string;
    concurrency: number;
    defaultTimeoutMs: number;
    defaultAttempts: number;
    defaultBackoffMs: number;
  };
  storage: {
    driver: StorageDriver;
    endpoint: string;
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    forcePathStyle: boolean;
  };
}

export function readConfig(env: NodeJS.ProcessEnv = process.env, options: { requireOAuth?: boolean } = {}): AppConfig {
  const requireOAuth = options.requireOAuth ?? true;
  const publicUrl = new URL(env.PUBLIC_URL || 'http://127.0.0.1:4173');
  if (publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash || publicUrl.username || publicUrl.password) {
    throw new Error('PUBLIC_URL deve conter apenas a origem.');
  }
  if (
    publicUrl.protocol !== 'https:' &&
    !(publicUrl.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(publicUrl.hostname))
  ) {
    throw new Error('PUBLIC_URL exige HTTPS, exceto em loopback.');
  }
  const callbackUrl = new URL(env.GOOGLE_CALLBACK_URL || '/auth/google/callback', publicUrl);
  if (
    callbackUrl.origin !== publicUrl.origin ||
    callbackUrl.pathname !== '/auth/google/callback' ||
    callbackUrl.search ||
    callbackUrl.hash ||
    callbackUrl.username ||
    callbackUrl.password
  ) {
    throw new Error('Callback deve usar a mesma origem e /auth/google/callback.');
  }

  const requiredKeys = requireOAuth
    ? (['DATABASE_URL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] as const)
    : (['DATABASE_URL'] as const);

  for (const key of requiredKeys) {
    if (!env[key]) throw new Error(`Configure ${key} no ambiente privado.`);
  }

  const positive = (key: string, fallback: number): number => {
    const value = Number(env[key] || fallback);
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(`Configuração inválida: ${key}`);
    return value;
  };

  const rawQueueDriver = (env.QUEUE_DRIVER || (env.REDIS_URL ? 'bullmq' : 'memory')).toLowerCase();
  if (rawQueueDriver !== 'bullmq' && rawQueueDriver !== 'memory') {
    throw new Error('QUEUE_DRIVER deve ser "bullmq" ou "memory".');
  }
  const rawStorageDriver = (env.STORAGE_DRIVER || (env.S3_BUCKET && env.S3_ACCESS_KEY_ID ? 's3' : 'memory')).toLowerCase();
  if (rawStorageDriver !== 's3' && rawStorageDriver !== 'memory') {
    throw new Error('STORAGE_DRIVER deve ser "s3" ou "memory".');
  }

  return {
    publicUrl: publicUrl.origin,
    callbackUrl: callbackUrl.href,
    secure: publicUrl.protocol === 'https:',
    databaseUrl: env.DATABASE_URL || '',
    googleClientId: env.GOOGLE_CLIENT_ID || '',
    googleClientSecret: env.GOOGLE_CLIENT_SECRET || '',
    port: positive('PORT', 4173),
    host: env.HOST || '127.0.0.1',
    sessionSeconds: positive('SESSION_SECONDS', 28800),
    bodyLimit: positive('MAX_BODY_BYTES', 8388608),
    trustedProxies: (env.TRUSTED_PROXY_IPS || '')
      .split(',')
      .map(v => v.trim())
      .filter(Boolean),
    limits: {
      authStart: positive('RATE_AUTH_START', 20),
      authCallback: positive('RATE_AUTH_CALLBACK', 40),
      read: positive('RATE_READ', 300),
      save: positive('RATE_SAVE', 120),
      mutation: positive('RATE_MUTATION', 30)
    },
    queue: {
      driver: rawQueueDriver,
      redisUrl: env.REDIS_URL || 'redis://127.0.0.1:6379',
      queueName: env.QUEUE_NAME || 'cheets.tasks',
      dlqName: env.QUEUE_DLQ_NAME || 'cheets.dlq',
      concurrency: positive('WORKER_CONCURRENCY', 4),
      defaultTimeoutMs: positive('WORKER_TASK_TIMEOUT_MS', 15000),
      defaultAttempts: positive('WORKER_MAX_ATTEMPTS', 3),
      defaultBackoffMs: positive('WORKER_BACKOFF_MS', 500)
    },
    storage: {
      driver: rawStorageDriver,
      endpoint: env.S3_ENDPOINT || 'http://127.0.0.1:9000',
      region: env.S3_REGION || 'us-east-1',
      bucket: env.S3_BUCKET || 'cheets-artifacts',
      accessKeyId: env.S3_ACCESS_KEY_ID || '',
      secretAccessKey: env.S3_SECRET_ACCESS_KEY || '',
      forcePathStyle: (env.S3_FORCE_PATH_STYLE ?? 'true').toLowerCase() !== 'false'
    }
  };
}
