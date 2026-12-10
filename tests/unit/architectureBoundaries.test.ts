import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { test } from 'vitest';

const repoRoot = new URL('../../', import.meta.url).pathname;

async function tsFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(entry => {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) return tsFiles(full);
    return entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) ? [full] : [];
  }));
  return nested.flat();
}

function extractImportSpecifiers(source: string): string[] {
  const matches = source.matchAll(/(?:import|export)\s+(?:type\s+)?(?:[^'"]*?from\s+)?['"]([^'"]+)['"]/gs);
  return [...matches].map(m => m[1]!).filter(Boolean);
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

test('@cheets/core stays independent of frameworks, databases, queues and DOM globals', async () => {
  const coreRoot = join(repoRoot, 'packages/core/src');
  const forbiddenImports = ['react', '@nestjs/', 'pg', 'bullmq', 'ioredis', '@aws-sdk/', 'express', 'vite'];
  const forbiddenGlobals = [
    /\bdocument\.(?:getElementById|querySelector|querySelectorAll|createElement|body|documentElement|addEventListener|cookie|title)\b/,
    /\bwindow\./,
    /\blocalStorage\b/,
    /\bsessionStorage\b/
  ];
  const violations: string[] = [];

  for (const file of await tsFiles(coreRoot)) {
    const source = await readFile(file, 'utf8');
    const code = stripComments(source);
    const rel = relative(repoRoot, file);
    for (const specifier of extractImportSpecifiers(code)) {
      if (forbiddenImports.some(prefix => specifier === prefix || specifier.startsWith(prefix))) {
        violations.push(`${rel} imports forbidden package "${specifier}"`);
      }
    }
    for (const pattern of forbiddenGlobals) {
      if (pattern.test(code)) {
        violations.push(`${rel} references browser global ${pattern}`);
      }
    }
  }

  assert.deepEqual(violations, [], `Core purity violations:\n${violations.join('\n')}`);
});

test('backend application services and handlers never import infrastructure SDKs directly', async () => {
  const modulesRoot = join(repoRoot, 'packages/backend/src/modules');
  const forbiddenSdk = ['pg', 'bullmq', 'ioredis', '@aws-sdk/', 'express'];
  const violations: string[] = [];

  for (const file of await tsFiles(modulesRoot)) {
    if (!file.endsWith('.service.ts') && !file.endsWith('.handler.ts')) continue;
    if (file.includes('postgres-')) continue;
    const source = await readFile(file, 'utf8');
    const rel = relative(repoRoot, file);
    for (const specifier of extractImportSpecifiers(source)) {
      if (forbiddenSdk.some(prefix => specifier === prefix || specifier.startsWith(prefix))) {
        violations.push(`${rel} imports provider SDK "${specifier}"`);
      }
      if (specifier.includes('/shared/http/')) {
        violations.push(`${rel} imports HTTP layer "${specifier}"`);
      }
      if (specifier.includes('postgres-') || specifier.includes('bullmq-') || specifier.includes('s3-')) {
        violations.push(`${rel} imports concrete adapter "${specifier}"`);
      }
    }
  }

  assert.deepEqual(violations, [], `Application layer violations:\n${violations.join('\n')}`);
});

test('worker entrypoint and module never depend on HTTP controllers or AppModule', async () => {
  const workerFiles = [
    join(repoRoot, 'packages/backend/src/worker.module.ts'),
    join(repoRoot, 'packages/backend/src/worker.main.ts')
  ];
  const violations: string[] = [];

  for (const file of workerFiles) {
    const source = await readFile(file, 'utf8');
    const rel = relative(repoRoot, file);
    for (const specifier of extractImportSpecifiers(source)) {
      if (specifier.includes('.controller') || specifier.includes('app.module') || specifier.includes('/shared/http/')) {
        violations.push(`${rel} depends on HTTP artifact "${specifier}"`);
      }
    }
  }

  assert.deepEqual(violations, [], `Worker isolation violations:\n${violations.join('\n')}`);
});
