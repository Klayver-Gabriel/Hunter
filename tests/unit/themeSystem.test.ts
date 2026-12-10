import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  buildShareLink,
  buildThemeExportPayload,
  createDefaultTheme,
  createThemeManager,
  extractShareToken,
  parseImportedTheme,
  THEME_PRESETS,
  validateTheme,
  validateThemeBackgroundImage,
  type ThemeDefinition
} from '@cheets/core';
import { ThemesService, type ThemeRepositoryPort } from '@cheets/backend';
import { createMemoryBackend } from '../../packages/web/src/infrastructure/sheetRepository.js';
import { createThemeStorage, THEME_STORAGE_KEY } from '../../packages/web/src/infrastructure/themeStorage.js';

test('todos os presets iniciais respeitam o schema estrito de tema', () => {
  assert.ok(THEME_PRESETS.length >= 7);
  for (const preset of THEME_PRESETS) {
    const validated = validateTheme(preset, { strict: true });
    assert.equal(validated.id, preset.id);
    assert.equal(validated.origin, 'builtin');
  }
});

test('validação de tema bloqueia protótipos, cores inválidas, URLs externas e ocultação de obrigatórios', () => {
  const malicious = JSON.parse('{"__proto__":{"polluted":true},"name":"Evil"}');
  assert.throws(() => validateTheme(malicious, { strict: true }), /proibida/);

  const badColor = createDefaultTheme({ id: 't1', name: 'Teste', origin: 'custom' });
  badColor.identity.colors.primary = 'javascript:alert(1)';
  assert.throws(() => validateTheme(badColor, { strict: true }), /Cor inválida/);

  assert.throws(() => validateThemeBackgroundImage('https://evil.example/bg.png'), /inválida/);
  assert.throws(() => validateThemeBackgroundImage('data:image/svg+xml;base64,PHN2Zz4='), /inválida/);

  const hideMandatory = createDefaultTheme({ id: 't2', name: 'Layout', origin: 'custom' });
  hideMandatory.layout.sectionPlacement = {
    'guild-card': { width: 'auto', hidden: true, collapsed: false, area: 'auto' },
    attributes: { width: 'auto', hidden: true, collapsed: false, area: 'auto' },
    'characteristics-panel': { width: 'full', hidden: true, collapsed: false, area: 'bottom' }
  };
  const sanitized = validateTheme(hideMandatory, { strict: true });
  assert.equal(sanitized.layout.sectionPlacement['guild-card']!.hidden, false);
  assert.equal(sanitized.layout.sectionPlacement.attributes!.hidden, false);
  assert.equal(sanitized.layout.sectionPlacement['characteristics-panel']!.hidden, true);
});

test('ThemeStorage recupera de corrupção e ThemeManager isola padrão, fichas e pré-visualização', async () => {
  const backend = createMemoryBackend();
  backend.setItem(THEME_STORAGE_KEY, '{corrupt json');
  const storage = createThemeStorage(() => backend);
  assert.equal(storage.load().ok, false);

  const manager = createThemeManager({ storage });
  assert.equal(manager.getActiveTheme().id, 'preset_codex');

  const savedResult = await manager.saveTheme({
    ...createDefaultTheme({ id: 'custom_1', name: 'Meu Tema', origin: 'custom' }),
    identity: {
      ...createDefaultTheme().identity,
      colors: { ...createDefaultTheme().identity.colors, primary: '#ff5500' }
    }
  });
  const saved = savedResult.theme;
  assert.equal(savedResult.sync.ok, true);
  assert.equal(manager.getActiveTheme().id, saved.id);
  assert.equal(manager.getActiveTheme().identity.colors.primary, '#ff5500');

  const previewDraft = createDefaultTheme({ id: saved.id, name: 'Preview', origin: 'custom' });
  previewDraft.identity.colors.primary = '#00ffaa';
  manager.startPreview(previewDraft);
  assert.equal(manager.getActiveTheme().identity.colors.primary, '#00ffaa');
  manager.stopPreview();
  assert.equal(manager.getActiveTheme().identity.colors.primary, '#ff5500');

  await manager.setDefaultTheme('preset_minimal');
  manager.setCurrentSheet('sheet_2');
  assert.equal(manager.getActiveTheme().id, 'preset_minimal');
  manager.setCurrentSheet('local');
  assert.equal(manager.getActiveTheme().id, saved.id);

  const copy = (await manager.duplicateTheme(saved.id, 'Cópia')).theme;
  await manager.renameTheme(copy.id, 'Cópia Editada');
  assert.equal(manager.listCustom().find(t => t.id === copy.id)!.name, 'Cópia Editada');
  await manager.deleteTheme(copy.id);
  assert.equal(manager.listCustom().some(t => t.id === copy.id), false);
  await assert.rejects(() => manager.deleteTheme('preset_codex'), /padrão/);
});

test('ThemeTransfer exporta sem dados privados e valida links e JSONs importados', () => {
  const source = createDefaultTheme({ id: 'theme_1', name: 'Arcano', description: 'Tema místico', origin: 'custom' });
  const exported = buildThemeExportPayload(source);
  assert.equal(exported.format, 'cheets-theme');
  assert.equal(exported.theme.name, 'Arcano');
  assert.equal((exported as unknown as Record<string, unknown>).character, undefined);

  const imported = parseImportedTheme(JSON.stringify(exported));
  assert.equal(imported.name, 'Arcano');
  assert.equal(imported.origin, 'imported');
  assert.notEqual(imported.id, 'theme_1');

  assert.throws(() => parseImportedTheme(JSON.stringify({ format: 'outro', theme: {} })), /não é um tema válido/);
  assert.throws(() => parseImportedTheme('{invalido'), /JSON de tema inválido/);

  const link = buildShareLink('AbCdEfGhIjKlMnOpQrStUvWx', 'https://cheets.example');
  assert.equal(extractShareToken(link, 'https://cheets.example'), 'AbCdEfGhIjKlMnOpQrStUvWx');
  assert.throws(
    () => extractShareToken('https://evil.example/?themeShare=AbCdEfGhIjKlMnOpQrStUvWx', 'https://cheets.example'),
    /instância/
  );
  assert.throws(() => extractShareToken('javascript:alert(1)', 'https://cheets.example'), /Protocolo/);
});

test('serviço de temas no servidor valida, compartilha, lista e revoga com isolamento por dono', async () => {
  const themesStore = new Map<string, Map<string, ThemeDefinition>>();
  const sharesStore = new Map<string, {
    shareId: string;
    themeId: string | null;
    title: string;
    description: string;
    theme: ThemeDefinition;
    ownerId: string;
    authorName: string;
    createdAt: string;
    revoked: boolean;
  }>();
  const prefsStore = new Map<string, { defaultThemeId: string; sheetThemes: Record<string, string> }>();

  const repository: ThemeRepositoryPort = {
    async list(owner) {
      return {
        themes: [...(themesStore.get(owner)?.values() ?? [])],
        defaultThemeId: prefsStore.get(owner)?.defaultThemeId ?? 'preset_codex',
        sheetThemes: prefsStore.get(owner)?.sheetThemes ?? {}
      };
    },
    async save(owner, theme) {
      if (!themesStore.has(owner)) themesStore.set(owner, new Map());
      themesStore.get(owner)!.set(theme.id, theme);
      return theme;
    },
    async remove(owner, id) {
      return themesStore.get(owner)?.delete(id) ?? false;
    },
    async savePreferences(owner, prefs) {
      prefsStore.set(owner, prefs);
      return prefs;
    },
    async share(owner, entry) {
      const record = {
        ...entry,
        ownerId: owner,
        authorName: 'Aventureiro',
        createdAt: new Date().toISOString(),
        revoked: false
      };
      sharesStore.set(entry.shareId, record);
      return {
        shareId: entry.shareId,
        themeId: entry.themeId,
        title: entry.title,
        description: entry.description,
        createdAt: record.createdAt
      };
    },
    async listShared(owner) {
      return [...sharesStore.values()].filter(s => s.ownerId === owner && !s.revoked);
    },
    async revokeShare(owner, shareId) {
      const entry = sharesStore.get(shareId);
      if (!entry || entry.ownerId !== owner || entry.revoked) return false;
      entry.revoked = true;
      return true;
    },
    async getShared(shareId) {
      const entry = sharesStore.get(shareId);
      return entry && !entry.revoked ? entry : null;
    }
  };

  const service = new ThemesService(repository);
  const base = createDefaultTheme({ id: 't_userA', name: 'Tema A', origin: 'custom' });
  await service.save('userA', base);
  const shared = await service.share('userA', {
    themeId: 't_userA',
    title: 'Tema Compartilhado',
    description: 'Para grupo',
    theme: base
  });
  const fetched = await service.getShared(shared.shareId);
  assert.equal(fetched.title, 'Tema Compartilhado');
  assert.equal((fetched as unknown as Record<string, unknown>).ownerId, undefined);

  await assert.rejects(() => service.revokeShare('userB', shared.shareId), /não encontrado/i);
  await service.revokeShare('userA', shared.shareId);
  await assert.rejects(() => service.getShared(shared.shareId), /não encontrado/i);
});

test('saveTheme aplica localmente e retorna warning quando sync remoto falha após commit local', async () => {
  const backend = createMemoryBackend();
  const storage = createThemeStorage(() => backend);
  const remoteApi = {
    saveTheme: async () => {
      throw new Error('rede indisponível');
    },
    saveThemePreferences: async () => ({ ok: true })
  };
  const manager = createThemeManager({ storage, remoteApi });

  const result = await manager.saveTheme({
    ...createDefaultTheme({ id: 'custom_remote', name: 'Remoto', origin: 'custom' }),
    identity: {
      ...createDefaultTheme().identity,
      colors: { ...createDefaultTheme().identity.colors, primary: '#112233' }
    }
  });

  assert.equal(result.sync.ok, false);
  assert.match(result.sync.warning!, /aplicado localmente/i);
  assert.equal(manager.listCustom().some(t => t.id === result.theme.id), true);
  assert.equal(manager.getActiveTheme().id, result.theme.id);
});

test('applyToSheet e deleteTheme reportam warning de sync sem desfazer alteração local', async () => {
  const backend = createMemoryBackend();
  const storage = createThemeStorage(() => backend);
  const remoteApi = {
    saveTheme: async () => ({ ok: true }),
    saveThemePreferences: async () => {
      throw new Error('prefs offline');
    },
    deleteTheme: async () => {
      throw new Error('delete offline');
    }
  };
  const manager = createThemeManager({ storage, remoteApi });
  const saved = (
    await manager.saveTheme(createDefaultTheme({ id: 't_sync', name: 'Sync', origin: 'custom' }), {
      applyToCurrentSheet: false
    })
  ).theme;

  const applyResult = await manager.applyToSheet(saved.id, 'sheet_1');
  assert.equal(applyResult.ok, false);
  assert.match(applyResult.warning!, /aplicado localmente/i);
  assert.equal(manager.getSheetThemeId('sheet_1'), saved.id);

  const deleteResult = await manager.deleteTheme(saved.id);
  assert.equal(deleteResult.sync.ok, false);
  assert.match(deleteResult.sync.warning!, /aplicado localmente/i);
  assert.equal(manager.listCustom().some(t => t.id === saved.id), false);
});

test('saves concorrentes não perdem temas diferentes', async () => {
  const backend = createMemoryBackend();
  const storage = createThemeStorage(() => backend);
  const resolvers: Array<(value: unknown) => void> = [];
  const remoteApi = {
    saveTheme: () =>
      new Promise(resolve => {
        resolvers.push(resolve);
      }),
    saveThemePreferences: async () => ({ ok: true })
  };
  const manager = createThemeManager({ storage, remoteApi });

  const p1 = manager.saveTheme(
    { ...createDefaultTheme({ id: 'c1', name: 'C1', origin: 'custom' }) },
    { applyToCurrentSheet: false }
  );
  const p2 = manager.saveTheme(
    { ...createDefaultTheme({ id: 'c2', name: 'C2', origin: 'custom' }) },
    { applyToCurrentSheet: false }
  );
  await new Promise(r => setTimeout(r, 0));
  resolvers.shift()?.({ ok: true });
  await new Promise(r => setTimeout(r, 0));
  resolvers.shift()?.({ ok: true });
  const [r1, r2] = await Promise.all([p1, p2]);

  assert.equal(r1.sync.ok, true);
  assert.equal(r2.sync.ok, true);
  assert.equal(manager.listCustom().some(t => t.id === 'c1'), true);
  assert.equal(manager.listCustom().some(t => t.id === 'c2'), true);
});
