import { test, expect } from './helpers/localFixture.js';
import { openPage } from './helpers/navigation.js';

async function addPower(page, { title, source = '', description = '', groupId } = {}) {
  await page.locator('#record-add').click();
  await page.locator('#modal-title-input').fill(title);
  if (source) await page.locator('#mf-source').fill(source);
  if (description) await page.locator('#mf-description').fill(description);
  if (groupId !== undefined) await page.locator('#mf-groupId').selectOption(groupId);
  await page.locator('#modal-save').click();
}

async function dragCard(page, sourceHandle, targetBox, before = true) {
  const src = await sourceHandle.boundingBox();
  const sx = src.x + src.width / 2;
  const sy = src.y + src.height / 2;
  const tx = before ? targetBox.x + targetBox.width * 0.25 : targetBox.x + targetBox.width * 0.75;
  const ty = before ? targetBox.y + 8 : targetBox.y + targetBox.height - 8;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 10, sy + 10, { steps: 3 });
  await page.mouse.move(tx, ty, { steps: 10 });
  await page.mouse.up();
}

test('descrição de poderes preserva quebras de linha na visualização', async ({ page }) => {
  await page.goto('/');
  await openPage(page, 'records');
  const multiLine = 'Efeito principal:\n- Reduz 2 de dano.\n\nObservação:\nNão impede deslocamento.';
  await addPower(page, { title: 'Postura defensiva', source: 'Combate', description: multiLine });

  const excerpt = page.locator('#tab-powers .entry-card__excerpt');
  await expect(excerpt).toHaveText(multiLine);
  expect(await excerpt.evaluate(el => getComputedStyle(el).whiteSpace)).toBe('pre-wrap');

  await page.getByRole('button', { name: 'Mostrar em lista' }).click();
  await expect(excerpt).toHaveText(multiLine);
  const lineHeight = await excerpt.evaluate(el => parseFloat(getComputedStyle(el).lineHeight));
  const box = await excerpt.boundingBox();
  expect(box.height).toBeGreaterThan(lineHeight * 3);
});

test('poderes podem ser reordenados por arraste na grade e na lista e persistem após recarga', async ({ page }) => {
  await page.goto('/');
  await openPage(page, 'records');
  await addPower(page, { title: 'Primeiro', description: 'A' });
  await addPower(page, { title: 'Segundo', description: 'B' });
  await addPower(page, { title: 'Terceiro', description: 'C' });

  const titles = () => page.locator('#tab-powers .entry-card__title').allTextContents();
  expect(await titles()).toEqual(['Primeiro', 'Segundo', 'Terceiro']);

  // Reordenar na grade: arrastar "Terceiro" antes de "Primeiro"
  const thirdHandle = page.locator('#tab-powers .entry-card').nth(2).locator('[data-drag-handle]');
  const firstCardBox = await page.locator('#tab-powers .entry-card').nth(0).boundingBox();
  await dragCard(page, thirdHandle, firstCardBox, true);
  expect(await titles()).toEqual(['Terceiro', 'Primeiro', 'Segundo']);

  // Mudar para lista e reordenar: arrastar "Segundo" antes de "Primeiro"
  await page.getByRole('button', { name: 'Mostrar em lista' }).click();
  const secondInList = page.locator('#tab-powers .entry-card').nth(2).locator('[data-drag-handle]');
  const middleCardBox = await page.locator('#tab-powers .entry-card').nth(1).boundingBox();
  await dragCard(page, secondInList, middleCardBox, true);
  expect(await titles()).toEqual(['Terceiro', 'Segundo', 'Primeiro']);

  // Ações do menu (...) também reordenam e editam
  await page.locator('#tab-powers .entry-card').nth(0).locator('[data-entry-menu]').click();
  await page.getByRole('menuitem', { name: 'Mover para baixo' }).click();
  expect(await titles()).toEqual(['Segundo', 'Terceiro', 'Primeiro']);

  await expect(page.locator('#save-indicator-text')).toHaveText('Salvo');
  await page.reload();
  await openPage(page, 'records');
  expect(await titles()).toEqual(['Segundo', 'Terceiro', 'Primeiro']);
});

test('grupos de poderes permitem criar, organizar por arraste e excluir mantendo os poderes', async ({ page }) => {
  await page.goto('/');
  await openPage(page, 'records');

  await page.locator('#record-add-group').click();
  await page.locator('#power-group-title-input').fill('Combate');
  await page.locator('#power-group-save').click();

  await page.locator('#record-add-group').click();
  await page.locator('#power-group-title-input').fill('Exploração');
  await page.locator('#power-group-save').click();

  const combateGroup = page.locator('.record-group').filter({ hasText: 'Combate' }).first();
  const exploracaoGroup = page.locator('.record-group').filter({ hasText: 'Exploração' }).first();

  await combateGroup.locator('[data-group-add-power]').click();
  await page.locator('#modal-title-input').fill('Postura defensiva');
  await page.locator('#modal-save').click();
  await expect(combateGroup.locator('.entry-card__title')).toHaveText('Postura defensiva');

  // Arrastar poder de Combate para Exploração
  const handle = combateGroup.locator('.entry-card [data-drag-handle]');
  const targetDropBox = await exploracaoGroup.locator('[data-group-drop]').boundingBox();
  await dragCard(page, handle, targetDropBox, true);
  await expect(exploracaoGroup.locator('.entry-card__title')).toHaveText('Postura defensiva');
  await expect(combateGroup.locator('.entry-card')).toHaveCount(0);

  // Renomear e colapsar grupo
  await exploracaoGroup.locator('[data-group-rename]').click();
  await page.locator('#power-group-title-input').fill('Furtividade');
  await page.locator('#power-group-save').click();
  await expect(page.locator('.record-group__title', { hasText: 'Furtividade' })).toBeVisible();

  // Recarregar e verificar persistência
  await expect(page.locator('#save-indicator-text')).toHaveText('Salvo');
  await page.reload();
  await openPage(page, 'records');
  const furtividadeGroup = page.locator('.record-group').filter({ hasText: 'Furtividade' }).first();
  await expect(furtividadeGroup.locator('.entry-card__title')).toHaveText('Postura defensiva');

  // Excluir grupo mantém o poder em "Sem grupo"
  page.once('dialog', dialog => dialog.accept());
  await furtividadeGroup.locator('[data-group-delete]').click();
  await expect(page.locator('#tab-powers .entry-card__title')).toHaveText('Postura defensiva');
});

test('layout modular de poderes não transborda horizontalmente no celular', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await openPage(page, 'records');
  await page.locator('#record-add-group').click();
  await page.locator('#power-group-title-input').fill('Combate');
  await page.locator('#power-group-save').click();
  await addPower(page, { title: 'Postura defensiva', source: 'Combate', description: 'Linha 1\nLinha 2' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Mostrar em lista' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
