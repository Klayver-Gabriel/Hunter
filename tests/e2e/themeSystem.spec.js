import { test, expect } from './helpers/localFixture.js';
import { createDefaultTheme } from '../../src/domain/themeSchema.js';
import { buildThemeExportPayload } from '../../src/application/themeTransfer.js';

test('editor de temas aplica prévia em tempo real, suporta desfazer/cancelar, salva e preserva cálculos', async ({ page }) => {
  await page.goto('/');

  // Abrir editor visual pelo botão na ficha
  await page.locator('#btn-theme-editor').click();
  await expect(page.locator('#theme-studio-dialog')).toBeVisible();

  // Selecionar preset e testar prévia ao vivo + cancelar sem salvar
  await page.locator('[data-apply-preset="preset_cyberpunk"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme-texture', 'scanlines');
  await page.locator('#theme-undo').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme-texture', 'scanlines');

  page.once('dialog', d => d.accept());
  await page.locator('#theme-studio-cancel').click();
  await expect(page.locator('#theme-studio-dialog')).toBeHidden();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme-custom', 'true');

  // Reabrir, personalizar cores, tipografia e componentes e salvar como novo tema
  await page.locator('#btn-theme-editor').click();
  await page.locator('#theme-draft-name').fill('Forja Rubra');
  await page.locator('[data-studio-tab="colors"]').click();
  await page.locator('[data-color-hex="identity.colors.primary"]').fill('#e05544');
  await page.locator('[data-color-hex="identity.colors.primary"]').dispatchEvent('input');
  await page.locator('[data-studio-tab="components"]').click();
  await page.locator('[data-theme-path="components.resources.barShape"]').selectOption('segmented');
  await page.locator('[data-studio-tab="decorations"]').click();
  await page.locator('[data-theme-path="decorations.ornament"]').selectOption('diamond');
  await page.locator('#theme-studio-save').click();

  await expect(page.locator('#theme-studio-dialog')).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('data-theme-resource-bar', 'segmented');
  await expect(page.locator('html')).toHaveAttribute('data-theme-ornament', 'diamond');

  // Cálculos continuam funcionando normalmente com tema personalizado
  await page.getByRole('spinbutton', { name: 'CON', exact: true }).fill('14');
  await page.getByRole('spinbutton', { name: 'CON', exact: true }).press('Tab');
  await expect(page.getByRole('spinbutton', { name: 'HP máximo', exact: true })).toHaveValue('12');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme-resource-bar', 'segmented');
  await expect(page.locator('html')).toHaveAttribute('data-theme-ornament', 'diamond');
});

test('editor de layout reorganiza seções, cria grupo visual, oculta não-obrigatório e protege obrigatórios', async ({ page }) => {
  await page.goto('/');
  await page.locator('#btn-theme-editor').click();
  await page.locator('[data-studio-tab="layout"]').click();

  // Seções obrigatórias não possuem checkbox de ocultação; características possui
  await expect(page.locator('[data-placement-hidden="guild-card"]')).toHaveCount(0);
  await expect(page.locator('[data-placement-hidden="attributes"]')).toHaveCount(0);
  await expect(page.locator('[data-placement-hidden="characteristics-panel"]')).toHaveCount(1);

  // Mover "Recursos" para cima de "Atributos"
  await page.locator('[data-layout-step="resources"][data-dir="-1"]').click();

  // Criar grupo visual e associar "Atributos"
  await page.locator('#visual-group-new-title').fill('Bloco Principal');
  await page.locator('#visual-group-add').click();
  await page.locator('[data-placement-group="attributes"]').selectOption({ index: 1 });

  await page.locator('#theme-draft-name').fill('Layout Invertido');
  await page.locator('#theme-studio-save').click();

  // Verificar que o grupo visual foi aplicado e atributos preservam edição
  await expect(page.locator('.theme-visual-group h3')).toHaveText('Bloco Principal');
  await expect(page.locator('.theme-visual-group #attributes')).toBeVisible();
  await page.getByRole('spinbutton', { name: 'FOR', exact: true }).fill('16');
  await page.getByRole('spinbutton', { name: 'FOR', exact: true }).press('Tab');
  await expect(page.locator('.attr-tile__mod').first()).toHaveText('+3');

  await page.reload();
  await expect(page.locator('.theme-visual-group h3')).toHaveText('Bloco Principal');
  await expect(page.getByRole('spinbutton', { name: 'FOR', exact: true })).toHaveValue('16');
});

test('galeria de temas importa JSON com prévia sem sobrescrever tema ativo e valida payloads inválidos', async ({ page }) => {
  await page.goto('/');
  await page.locator('#btn-theme-gallery').click();
  await expect(page.locator('#theme-gallery-dialog')).toBeVisible();

  const validTheme = createDefaultTheme({ id: 'ext_1', name: 'Tema da Comunidade', description: 'Estilo arcano importado', origin: 'custom' });
  validTheme.identity.colors.primary = '#33aa99';
  const payload = buildThemeExportPayload(validTheme);

  await page.locator('#gallery-import-file').setInputFiles({
    name: 'arcano.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(payload))
  });

  await expect(page.locator('#theme-import-preview')).toBeVisible();
  await expect(page.locator('#theme-import-preview')).toContainText('Tema da Comunidade');
  await page.locator('#gallery-confirm-import').click();

  // Importar NÃO aplica automaticamente por cima do tema atual
  await expect(page.locator('html')).not.toHaveAttribute('data-theme-custom', 'true');
  const importedCard = page.locator('[data-gallery-theme]', { hasText: 'Tema da Comunidade' });
  await expect(importedCard).toBeVisible();

  // Aplicar manualmente o tema importado
  await importedCard.locator('[data-gallery-apply]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme-custom', 'true');

  // Tentar importar JSON malicioso/inválido exibe erro seguro
  await page.locator('#gallery-import-file').setInputFiles({
    name: 'malicioso.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'cheets-theme', theme: { name: 'Evil', identity: { colors: { primary: 'expression(alert(1))' } } } }))
  });
  await expect(page.locator('#gallery-error')).toBeVisible();
  await expect(page.locator('#gallery-error')).toContainText('Cor inválida');
});

test('link compartilhado (?themeShare=...) abre prévia e permite importar com segurança', async ({ page }) => {
  const sharedTheme = createDefaultTheme({ id: 'shared_src', name: 'Tema Linkado', description: 'Recebido via link', origin: 'custom' });
  sharedTheme.decorations.ornament = 'brackets';

  await page.route('**/api/shared-themes/ShareTokenValid123456', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        shareId: 'ShareTokenValid123456',
        title: 'Tema Linkado',
        description: 'Recebido via link',
        author: 'Mestre',
        theme: sharedTheme
      })
    });
  });

  await page.goto('/?themeShare=ShareTokenValid123456');
  await expect(page.locator('#theme-gallery-dialog')).toBeVisible();
  await expect(page.locator('#theme-import-preview')).toContainText('Tema Linkado');
  await page.locator('#gallery-confirm-import').click();
  const card = page.locator('[data-gallery-theme]', { hasText: 'Tema Linkado' });
  await expect(card).toBeVisible();
  await card.locator('[data-gallery-apply]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme-ornament', 'brackets');
});

test('editor e galeria funcionam em viewport móvel sem transbordamento horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.locator('#btn-theme-editor').click();
  await expect(page.locator('#theme-studio-dialog')).toBeVisible();
  await page.locator('[data-apply-preset="preset_high_fantasy"]').click();
  await page.locator('#theme-studio-save').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
