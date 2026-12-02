import {
  buildShareLink,
  exportThemeJSON,
  extractShareToken,
  parseImportedTheme,
  readThemeFile
} from '../application/themeTransfer.js';
import { fetchSharedTheme } from '../infrastructure/remoteApi.js';
import { escapeHTML } from './html.js';

export function createThemeGallery({ themeManager, onEditTheme, fetchShared = fetchSharedTheme }) {
  let dialog = null;
  let pendingImport = null;
  let shareDraft = null;
  let shareResult = null;
  let sharedLinks = [];
  let statusText = '';
  let errorText = '';
  let busy = false;

  function setStatus(text = '') { statusText = text; }
  function setError(text = '') { errorText = text; }
  function resultMessage(result, successText) {
    if (result?.sync && result.sync.ok === false) {
      setError(result.sync.warning);
      return null;
    }
    setError('');
    return successText;
  }
  async function runAction(action) {
    if (busy) return;
    busy = true;
    render();
    try {
      await action();
    } finally {
      busy = false;
      render();
    }
  }

  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'theme-gallery-dialog';
    dialog.className = 'theme-gallery-dialog';
    dialog.setAttribute('aria-labelledby', 'theme-gallery-title');
    dialog.innerHTML = `
      <div class="theme-gallery-toolbar">
        <div>
          <span class="sheet-eyebrow">Biblioteca e Comunidade</span>
          <h2 id="theme-gallery-title">Galeria de Temas</h2>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn--ghost btn--sm" id="gallery-open-import">Importar tema</button>
          <button type="button" class="btn btn--primary btn--sm" id="gallery-new-theme">Abrir editor visual</button>
          <button type="button" class="btn btn--ghost btn--sm" id="gallery-close">Fechar</button>
        </div>
      </div>
      <p id="gallery-feedback" class="theme-studio__status" role="status" aria-live="polite"></p>
      <p id="gallery-error" class="rule-errors" role="alert" hidden></p>
      <div id="gallery-content"></div>`;
    document.body.append(dialog);
    bindEvents();
    return dialog;
  }

  function renderSwatches(theme) {
    const c = theme.identity.colors;
    return `
      <span class="theme-swatches">
        <span class="theme-swatch" style="background:${c.pageBg}"></span>
        <span class="theme-swatch" style="background:${c.surfaceBg}"></span>
        <span class="theme-swatch" style="background:${c.primary}"></span>
        <span class="theme-swatch" style="background:${c.secondary}"></span>
        <span class="theme-swatch" style="background:${c.textPrimary}"></span>
      </span>`;
  }

  function renderThemeCard(theme, { isActive, isDefault, isBuiltin }) {
    const originBadge = isBuiltin ? 'Preset' : theme.origin === 'imported' ? 'Importado' : 'Personalizado';
    return `
      <article class="theme-preset-card" data-gallery-theme="${escapeHTML(theme.id)}" data-active="${isActive}">
        <strong>${escapeHTML(theme.name)}</strong>
        ${renderSwatches(theme)}
        <div class="theme-preset-card__meta">
          <span>${originBadge}</span>
          ${isDefault ? '<span>· Padrão</span>' : ''}
          ${isActive ? '<span>· Ativo nesta ficha</span>' : ''}
        </div>
        <p class="theme-preview-card__text">${escapeHTML(theme.description || 'Sem descrição.')}</p>
        <div class="theme-preset-card__actions">
          <button type="button" class="btn btn--primary btn--xs" data-gallery-apply="${escapeHTML(theme.id)}">Aplicar</button>
          <button type="button" class="btn btn--ghost btn--xs" data-gallery-default="${escapeHTML(theme.id)}">Definir padrão</button>
          <button type="button" class="btn btn--ghost btn--xs" data-gallery-duplicate="${escapeHTML(theme.id)}">Duplicar</button>
          ${!isBuiltin ? `
            <button type="button" class="btn btn--ghost btn--xs" data-gallery-edit="${escapeHTML(theme.id)}">Editar</button>
            <button type="button" class="btn btn--ghost btn--xs" data-gallery-rename="${escapeHTML(theme.id)}">Renomear</button>
            <button type="button" class="btn btn--ghost btn--xs" data-gallery-delete="${escapeHTML(theme.id)}">Excluir</button>
          ` : ''}
          <button type="button" class="btn btn--ghost btn--xs" data-gallery-share="${escapeHTML(theme.id)}">Compartilhar tema</button>
          <button type="button" class="btn btn--ghost btn--xs" data-gallery-export="${escapeHTML(theme.id)}">Exportar JSON</button>
        </div>
      </article>`;
  }

  function renderImportSection() {
    return `
      <section class="theme-gallery-section" id="gallery-import-panel">
        <h3>Importar tema</h3>
        <div class="theme-field-grid">
          <div class="theme-field">
            <label for="gallery-import-link">Link de compartilhamento</label>
            <div class="theme-share-box">
              <input id="gallery-import-link" type="text" placeholder="Cole o link (?themeShare=...) ou código">
              <button type="button" class="btn btn--ghost btn--sm" id="gallery-fetch-link">Visualizar prévia</button>
            </div>
          </div>
          <div class="theme-field">
            <span>Ou importar arquivo JSON</span>
            <div class="theme-share-box">
              <input id="gallery-import-file" type="file" accept=".json,application/json" hidden>
              <button type="button" class="btn btn--ghost btn--sm" id="gallery-choose-json">Escolher arquivo JSON</button>
            </div>
          </div>
        </div>
        ${pendingImport ? `
          <div class="theme-import-preview" id="theme-import-preview">
            <h4>Prévia do tema recebido</h4>
            <p><strong>${escapeHTML(pendingImport.title || pendingImport.theme.name)}</strong> · por ${escapeHTML(pendingImport.author || pendingImport.theme.author || 'Comunidade')}</p>
            ${renderSwatches(pendingImport.theme)}
            <p class="theme-preview-card__text">${escapeHTML(pendingImport.description || pendingImport.theme.description || 'Sem descrição.')}</p>
            <div class="btn-row" style="margin-top: 10px;">
              <button type="button" class="btn btn--primary btn--sm" id="gallery-confirm-import">Adicionar à biblioteca</button>
              <button type="button" class="btn btn--ghost btn--sm" id="gallery-cancel-import">Cancelar</button>
            </div>
          </div>` : ''}
      </section>`;
  }

  function renderShareSection() {
    if (!shareDraft && !shareResult) return '';
    return `
      <section class="theme-gallery-section theme-import-preview" id="gallery-share-panel">
        <h3>Compartilhar tema</h3>
        ${shareDraft ? `
          <div class="theme-field-grid">
            <label class="theme-field">
              <span>Nome público do tema</span>
              <input id="share-theme-name" type="text" maxlength="80" value="${escapeHTML(shareDraft.name)}">
            </label>
            <label class="theme-field">
              <span>Descrição opcional</span>
              <input id="share-theme-description" type="text" maxlength="300" value="${escapeHTML(shareDraft.description || '')}">
            </label>
          </div>
          <div class="btn-row" style="margin-top: 10px;">
            ${themeManager.isRemoteEnabled()
              ? '<button type="button" class="btn btn--primary btn--sm" id="share-generate-link">Gerar link compartilhável</button>'
              : '<span class="theme-studio__status">No modo local, exporte como arquivo JSON para enviar a outra pessoa.</span>'}
            <button type="button" class="btn btn--ghost btn--sm" id="share-export-json">Exportar JSON</button>
            <button type="button" class="btn btn--ghost btn--sm" id="share-cancel">Fechar</button>
          </div>` : ''}
        ${shareResult ? `
          <div class="theme-share-box">
            <input id="share-generated-url" type="text" readonly value="${escapeHTML(shareResult.url)}">
            <button type="button" class="btn btn--primary btn--sm" id="share-copy-link">Copiar link</button>
          </div>` : ''}
      </section>`;
  }

  function render() {
    if (!dialog) return;
    const activeId = themeManager.getActiveThemeId();
    const defaultId = themeManager.getDefaultThemeId();
    const custom = themeManager.listCustom();
    const presets = themeManager.listPresets();

    dialog.querySelector('#gallery-feedback').textContent = busy ? 'Processando tema...' : statusText;
    const errEl = dialog.querySelector('#gallery-error');
    errEl.hidden = !errorText;
    errEl.textContent = errorText;

    const content = dialog.querySelector('#gallery-content');
    content.innerHTML = `
      ${renderShareSection()}
      ${renderImportSection()}
      <section class="theme-gallery-section">
        <h3>Minha biblioteca</h3>
        ${custom.length ? `
          <div class="theme-preset-grid">
            ${custom.map(theme => renderThemeCard(theme, {
              isActive: theme.id === activeId,
              isDefault: theme.id === defaultId,
              isBuiltin: false
            })).join('')}
          </div>` : '<p class="theme-studio__status">Você ainda não salvou nem importou temas personalizados.</p>'}
      </section>
      <section class="theme-gallery-section">
        <h3>Temas prontos (Presets)</h3>
        <div class="theme-preset-grid">
          ${presets.map(theme => renderThemeCard(theme, {
            isActive: theme.id === activeId,
            isDefault: theme.id === defaultId,
            isBuiltin: true
          })).join('')}
        </div>
      </section>
      ${themeManager.isRemoteEnabled() && sharedLinks.length ? `
      <section class="theme-gallery-section">
        <h3>Links compartilhados por você</h3>
        <div class="layout-editor-list">
          ${sharedLinks.map(item => `
            <div class="layout-editor-item">
              <div>
                <strong>${escapeHTML(item.title)}</strong>
                <small class="theme-preset-card__meta">${escapeHTML(buildShareLink(item.shareId))}</small>
              </div>
              <div class="btn-row">
                <button type="button" class="btn btn--ghost btn--xs" data-copy-shared="${escapeHTML(item.shareId)}">Copiar link</button>
                <button type="button" class="btn btn--ghost btn--xs" data-revoke-shared="${escapeHTML(item.shareId)}">Revogar</button>
              </div>
            </div>`).join('')}
        </div>
      </section>` : ''}`;
    dialog.querySelectorAll('button, input, select, textarea').forEach(el => {
      if (el.id === 'gallery-close') return;
      el.disabled = busy;
    });
  }

  async function refreshSharedLinks() {
    if (!themeManager.isRemoteEnabled()) { sharedLinks = []; return; }
    try { sharedLinks = await themeManager.listSharedThemes(); }
    catch { sharedLinks = []; }
  }

  async function previewShareLink(rawLink) {
    setError('');
    setStatus('');
    try {
      const token = extractShareToken(rawLink, location.origin);
      const data = await fetchShared(token);
      const validated = parseImportedTheme(data.theme);
      pendingImport = {
        shareId: data.shareId,
        title: data.title,
        description: data.description,
        author: data.author,
        theme: validated
      };
      setStatus('Prévia do tema carregada. Confirme para adicionar à sua biblioteca.');
    } catch (error) {
      setError(error.message);
    }
  }

  function bindEvents() {
    dialog.querySelector('#gallery-close').addEventListener('click', () => dialog.close());
    dialog.querySelector('#gallery-new-theme').addEventListener('click', () => {
      dialog.close();
      onEditTheme?.();
    });
    dialog.querySelector('#gallery-open-import').addEventListener('click', () => {
      dialog.querySelector('#gallery-import-link')?.focus();
    });

    const content = dialog.querySelector('#gallery-content');
    content.addEventListener('click', async event => {
      const target = event.target;
      if (busy) return;
      setError('');
      try {
        const applyBtn = target.closest('[data-gallery-apply]');
        if (applyBtn) {
          await runAction(async () => {
            const result = await themeManager.applyToSheet(applyBtn.dataset.galleryApply);
            const msg = resultMessage(result, 'Tema aplicado a esta ficha.');
            if (msg) setStatus(msg);
          });
          return;
        }

        const defaultBtn = target.closest('[data-gallery-default]');
        if (defaultBtn) {
          await runAction(async () => {
            const result = await themeManager.setDefaultTheme(defaultBtn.dataset.galleryDefault);
            const msg = resultMessage(result, 'Tema definido como padrão.');
            if (msg) setStatus(msg);
          });
          return;
        }

        const dupBtn = target.closest('[data-gallery-duplicate]');
        if (dupBtn) {
          await runAction(async () => {
            const result = await themeManager.duplicateTheme(dupBtn.dataset.galleryDuplicate);
            const copy = result?.theme || result;
            const msg = resultMessage(result, `Cópia "${copy.name}" adicionada à biblioteca.`);
            if (msg) setStatus(msg);
          });
          return;
        }

        const editBtn = target.closest('[data-gallery-edit]');
        if (editBtn) {
          await runAction(async () => {
            const result = await themeManager.applyToSheet(editBtn.dataset.galleryEdit);
            if (result?.sync && result.sync.ok === false) {
              setError(result.sync.warning);
              return;
            }
            dialog.close();
            onEditTheme?.();
          });
          return;
        }

        const renameBtn = target.closest('[data-gallery-rename]');
        if (renameBtn) {
          const theme = themeManager.listCustom().find(t => t.id === renameBtn.dataset.galleryRename);
          const nextName = theme ? prompt('Novo nome do tema:', theme.name) : null;
          if (nextName && nextName.trim()) {
            await runAction(async () => {
              const result = await themeManager.renameTheme(theme.id, nextName.trim());
              const msg = resultMessage(result, 'Tema renomeado.');
              if (msg) setStatus(msg);
            });
          }
          return;
        }

        const deleteBtn = target.closest('[data-gallery-delete]');
        if (deleteBtn) {
          const theme = themeManager.listCustom().find(t => t.id === deleteBtn.dataset.galleryDelete);
          if (theme && confirm(`Excluir o tema "${theme.name}" da sua biblioteca?`)) {
            await runAction(async () => {
              const result = await themeManager.deleteTheme(theme.id);
              const msg = resultMessage(result, 'Tema excluído.');
              if (msg) setStatus(msg);
            });
          }
          return;
        }

        const shareBtn = target.closest('[data-gallery-share]');
        if (shareBtn) {
          const theme = themeManager.listAll().find(t => t.id === shareBtn.dataset.galleryShare);
          if (theme) {
            shareDraft = structuredClone(theme);
            shareResult = null;
            render();
          }
          return;
        }

        const exportBtn = target.closest('[data-gallery-export]');
        if (exportBtn) {
          const theme = themeManager.listAll().find(t => t.id === exportBtn.dataset.galleryExport);
          if (theme) {
            exportThemeJSON(theme);
            setStatus(`Tema "${theme.name}" exportado em JSON.`);
            render();
          }
          return;
        }

        if (target.id === 'share-generate-link' && shareDraft) {
          await runAction(async () => {
            const name = content.querySelector('#share-theme-name')?.value.trim() || shareDraft.name;
            const description = content.querySelector('#share-theme-description')?.value.trim() || '';
            const created = await themeManager.shareTheme(shareDraft, { name, description });
            shareResult = { shareId: created.shareId, url: buildShareLink(created.shareId) };
            setStatus('Link de compartilhamento criado.');
            await refreshSharedLinks();
          });
          return;
        }

        if (target.id === 'share-export-json' && shareDraft) {
          const name = content.querySelector('#share-theme-name')?.value.trim() || shareDraft.name;
          const description = content.querySelector('#share-theme-description')?.value.trim() || '';
          exportThemeJSON(shareDraft, { name, description });
          setStatus('Arquivo JSON do tema baixado.');
          render();
          return;
        }

        if (target.id === 'share-cancel') {
          shareDraft = null;
          shareResult = null;
          render();
          return;
        }

        if (target.id === 'share-copy-link' && shareResult) {
          await navigator.clipboard?.writeText(shareResult.url);
          setStatus('Link copiado para a área de transferência.');
          render();
          return;
        }

        const copySharedBtn = target.closest('[data-copy-shared]');
        if (copySharedBtn) {
          await navigator.clipboard?.writeText(buildShareLink(copySharedBtn.dataset.copyShared));
          setStatus('Link copiado.');
          render();
          return;
        }

        const revokeBtn = target.closest('[data-revoke-shared]');
        if (revokeBtn) {
          await runAction(async () => {
            await themeManager.revokeShare(revokeBtn.dataset.revokeShared);
            await refreshSharedLinks();
            setStatus('Compartilhamento revogado.');
          });
          return;
        }

        if (target.id === 'gallery-fetch-link') {
          const raw = content.querySelector('#gallery-import-link')?.value || '';
          await runAction(async () => { await previewShareLink(raw); });
          return;
        }

        if (target.id === 'gallery-choose-json') {
          content.querySelector('#gallery-import-file')?.click();
          return;
        }

        if (target.id === 'gallery-confirm-import' && pendingImport) {
          await runAction(async () => {
            const result = await themeManager.importTheme(pendingImport.theme);
            const imported = result?.theme || result;
            pendingImport = null;
            const msg = resultMessage(result, `Tema "${imported.name}" importado para a sua biblioteca. Clique em Aplicar quando quiser usá-lo.`);
            if (msg) setStatus(msg);
          });
          return;
        }

        if (target.id === 'gallery-cancel-import') {
          pendingImport = null;
          setStatus('Importação cancelada.');
          render();
        }
      } catch (error) {
        setError(error.message);
        render();
      }
    });

    content.addEventListener('change', async event => {
      if (event.target.id !== 'gallery-import-file') return;
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      setError('');
      try {
        const theme = await readThemeFile(file);
        pendingImport = {
          title: theme.name,
          description: theme.description,
          author: theme.author,
          theme
        };
        setStatus('Prévia do JSON carregada. Confirme para importar sem alterar o tema atual.');
      } catch (error) {
        setError(error.message);
      }
      render();
    });
  }

  async function open({ shareToken } = {}) {
    ensureDialog();
    setStatus('');
    setError('');
    shareDraft = null;
    shareResult = null;
    await runAction(async () => {
      await refreshSharedLinks();
      if (shareToken) await previewShareLink(shareToken);
    });
    if (!dialog.open) dialog.showModal();
  }

  return { open };
}
