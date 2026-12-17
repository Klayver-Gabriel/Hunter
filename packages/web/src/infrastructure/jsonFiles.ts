import {
  buildThemeExportPayload,
  exportSystemTemplateBundle,
  parseImportedTheme,
  parseSystemTemplateBundle,
  type SheetDocument,
  type SystemProfile,
  type SystemProfileConfig,
  type SystemTemplateBundle,
  type ThemeDefinition,
  type ThemeExportPayload
} from '@cheets/core';

export function exportJSON(sheet: SheetDocument, system: SystemProfile | null = null): void {
  const bundle = system ? { ...sheet, systemBundle: structuredClone(system) } : sheet;
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = String(sheet.character.info.name || 'cacador')
    .trim()
    .replace(/[^a-z0-9\-_]+/gi, '_')
    .toLowerCase();
  a.href = url;
  a.download = `hunterscodex_${safeName || 'ficha'}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function importJSON(file: File): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        resolve(JSON.parse(String(reader.result)));
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(reader.error || new Error('Não foi possível ler o arquivo.'));
    reader.readAsText(file);
  });
}

export function exportThemeJSONFile(
  theme: ThemeDefinition,
  meta: { name?: string; description?: string; author?: string } = {}
): ThemeExportPayload {
  const payload = buildThemeExportPayload(theme, meta);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const slug =
    payload.theme.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'tema';
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `cheets-tema-${slug}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return payload;
}

export async function readThemeFile(file: File | null | undefined): Promise<ThemeDefinition> {
  if (!file) throw new Error('Nenhum arquivo selecionado.');
  if (file.size > 600_000) throw new Error('Arquivo de tema excede 600 KB.');
  const text = await file.text();
  return parseImportedTheme(text);
}

export function exportSystemTemplateJSONFile(
  profile: Pick<SystemProfile, 'title' | 'config'>
): SystemTemplateBundle {
  const payload = exportSystemTemplateBundle(profile);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const slug =
    payload.title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'sistema';
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `cheets-sistema-${slug}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return payload;
}

export async function readSystemTemplateFile(
  file: File | null | undefined
): Promise<{ title: string; config: SystemProfileConfig }> {
  if (!file) throw new Error('Nenhum arquivo selecionado.');
  if (file.size > 1_500_000) throw new Error('Arquivo de sistema excede 1,5 MB.');
  const parsed = await importJSON(file);
  return parseSystemTemplateBundle(parsed);
}
