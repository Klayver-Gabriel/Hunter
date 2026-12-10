import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client
} from '@aws-sdk/client-s3';
import type {
  ObjectStoragePort,
  PutObjectInput,
  StoredObject,
  StoredObjectMetadata
} from '../domain/ports.js';

export interface S3StorageOptions {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

function isNotFoundError(error: unknown): boolean {
  const err = error as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
  return (
    err?.name === 'NotFound' ||
    err?.name === 'NoSuchKey' ||
    err?.$metadata?.httpStatusCode === 404
  );
}

export class S3ObjectStorageAdapter implements ObjectStoragePort {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(options: S3StorageOptions) {
    this.bucket = options.bucket;
    this.client = new S3Client({
      endpoint: options.endpoint,
      region: options.region,
      forcePathStyle: options.forcePathStyle,
      credentials:
        options.accessKeyId && options.secretAccessKey
          ? {
              accessKeyId: options.accessKeyId,
              secretAccessKey: options.secretAccessKey
            }
          : undefined
    });
  }

  async ensureBucket(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch (error) {
      if (isNotFoundError(error)) {
        await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
        return;
      }
      throw error;
    }
  }

  async putObject(input: PutObjectInput): Promise<StoredObjectMetadata> {
    const body = Buffer.isBuffer(input.body)
      ? input.body
      : typeof input.body === 'string'
        ? Buffer.from(input.body, 'utf8')
        : Buffer.from(input.body);
    const result = await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: input.key,
        Body: body,
        ContentType: input.contentType,
        Metadata: input.metadata
      })
    );
    return {
      key: input.key,
      contentType: input.contentType,
      size: body.byteLength,
      etag: result.ETag?.replace(/^"|"$/g, ''),
      lastModified: new Date(),
      metadata: { ...(input.metadata || {}) }
    };
  }

  async getObject(key: string): Promise<StoredObject | null> {
    try {
      const result = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key
        })
      );
      if (!result.Body) return null;
      const bytes = await result.Body.transformToByteArray();
      const body = Buffer.from(bytes);
      return {
        key,
        body,
        contentType: result.ContentType || 'application/octet-stream',
        size: body.byteLength,
        etag: result.ETag?.replace(/^"|"$/g, ''),
        lastModified: result.LastModified,
        metadata: { ...(result.Metadata || {}) }
      };
    } catch (error) {
      if (isNotFoundError(error)) return null;
      throw error;
    }
  }

  async deleteObject(key: string): Promise<boolean> {
    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: key
        })
      );
      return true;
    } catch (error) {
      if (isNotFoundError(error)) return false;
      throw error;
    }
  }

  async headObject(key: string): Promise<StoredObjectMetadata | null> {
    try {
      const result = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: key
        })
      );
      return {
        key,
        contentType: result.ContentType || 'application/octet-stream',
        size: Number(result.ContentLength || 0),
        etag: result.ETag?.replace(/^"|"$/g, ''),
        lastModified: result.LastModified,
        metadata: { ...(result.Metadata || {}) }
      };
    } catch (error) {
      if (isNotFoundError(error)) return null;
      throw error;
    }
  }
}
