import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { createDefaultSystems, validateSystemProfile, type SystemProfile } from '@cheets/core';
import { AppError } from '../../shared/domain/errors.js';
import { SYSTEM_REPOSITORY_PORT, type SystemRepositoryPort } from '../../shared/domain/ports.js';

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;

function validRevision(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new AppError(400, 'invalid_revision', 'Revisão inválida.');
  }
  return value;
}

@Injectable()
export class SystemsService {
  constructor(
    @Inject(SYSTEM_REPOSITORY_PORT) private readonly repository: SystemRepositoryPort
  ) {}

  private normalize(raw: Record<string, unknown>, id: string, revision = 1): SystemProfile {
    try {
      return validateSystemProfile({ ...raw, id, revision });
    } catch (error) {
      throw new AppError(
        400,
        'invalid_system',
        error instanceof Error ? error.message : 'Sistema inválido.'
      );
    }
  }

  async exists(owner: string, id: string): Promise<boolean> {
    return Boolean(await this.repository.get(owner, id));
  }

  async list(owner: string): Promise<Array<SystemProfile & { updatedAt?: string }>> {
    await this.repository.seed(owner, createDefaultSystems());
    return this.repository.list(owner);
  }

  async create(owner: string, input: Record<string, unknown>): Promise<SystemProfile & { updatedAt?: string }> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new AppError(400, 'invalid_system', 'Sistema inválido.');
    }
    const profile = this.normalize(input, `sys_${randomUUID()}`);
    const result = await this.repository.create(owner, profile);
    if (!result) throw new AppError(409, 'conflict', 'Esse sistema já existe.');
    return result;
  }

  async update(
    owner: string,
    id: string,
    input: Record<string, unknown>
  ): Promise<SystemProfile & { updatedAt?: string }> {
    if (!idPattern.test(id) || !input || typeof input !== 'object' || Array.isArray(input)) {
      throw new AppError(400, 'invalid_system', 'Sistema inválido.');
    }
    const revision = validRevision(input.revision);
    const profile = this.normalize(input, id, revision + 1);
    const result = await this.repository.update(owner, id, revision, profile);
    if (!result) {
      if (!(await this.repository.get(owner, id))) {
        throw new AppError(404, 'not_found', 'Sistema não encontrado.');
      }
      throw new AppError(409, 'conflict', 'O sistema mudou em outra aba ou dispositivo.');
    }
    return result;
  }

  async remove(owner: string, id: string, input: Record<string, unknown>): Promise<void> {
    if (!idPattern.test(id)) throw new AppError(404, 'not_found', 'Sistema não encontrado.');
    if (id === 'dnd5e' || id === 'tormenta20') {
      throw new AppError(
        409,
        'system_default',
        'Os sistemas padrão podem ser editados, mas não excluídos.'
      );
    }
    const revision = validRevision(input?.revision);
    const removed = await this.repository.remove(owner, id, revision);
    if (removed === 'used') {
      throw new AppError(409, 'system_in_use', 'Este sistema está vinculado a uma ou mais fichas.');
    }
    if (!removed) {
      if (!(await this.repository.get(owner, id))) {
        throw new AppError(404, 'not_found', 'Sistema não encontrado.');
      }
      throw new AppError(
        409,
        'conflict',
        'O sistema está sendo editado em outra aba ou dispositivo.'
      );
    }
  }
}
