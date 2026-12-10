import { createHash } from 'node:crypto';
import type {
  ObjectStoragePort,
  PutObjectInput,
  StoredObject,
  StoredObjectMetadata
} from '../domain/ports.js';

export class MemoryObjectStorageAdapter implements ObjectStoragePort {
  private readonly objects = new Map<string, StoredObject>();

  async putObject(input: PutObjectInput): Promise<StoredObjectMetadata> {
    const body = Buffer.isBuffer(input.body)
      ? Buffer.from(input.body)
      : typeof input.body === 'string'
        ? Buffer.from(input.body, 'utf8')
        : Buffer.from(input.body);
    const etag = createHash('sha256').update(body).digest('hex');
    const lastModified = new Date();
    const record: StoredObject = {
      key: input.key,
      body,
      contentType: input.contentType,
      size: body.byteLength,
      etag,
      lastModified,
      metadata: { ...(input.metadata || {}) }
    };
    this.objects.set(input.key, record);
    return {
      key: record.key,
      contentType: record.contentType,
      size: record.size,
      etag: record.etag,
      lastModified: record.lastModified,
      metadata: { ...record.metadata }
    };
  }

  async getObject(key: string): Promise<StoredObject | null> {
    const found = this.objects.get(key);
    if (!found) return null;
    return {
      ...found,
      body: Buffer.from(found.body),
      metadata: { ...found.metadata }
    };
  }

  async deleteObject(key: string): Promise<boolean> {
    return this.objects.delete(key);
  }

  async headObject(key: string): Promise<StoredObjectMetadata | null> {
    const found = this.objects.get(key);
    if (!found) return null;
    return {
      key: found.key,
      contentType: found.contentType,
      size: found.size,
      etag: found.etag,
      lastModified: found.lastModified,
      metadata: { ...found.metadata }
    };
  }
}
