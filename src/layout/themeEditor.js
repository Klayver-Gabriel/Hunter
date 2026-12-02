import { uid } from '../domain/character.js';
import { ICON_CATEGORIES, THEME_ICONS, createIconSVG } from '../domain/themeIcons.js';
import { COLOR_PALETTES, THEME_PRESETS } from '../domain/themePresets.js';
import {
  EQUIPMENT_COLUMNS,
  FONT_PRESETS,
  LAYOUT_SECTIONS,
  MAX_BACKGROUND_IMAGE_LENGTH,
  OVERVIEW_COLUMNS,
  RULES_COLUMNS,
  createDefaultTheme,
  defaultColorsFor,
  validateTheme
} from '../domain/themeSchema.js';
import { escapeHTML } from './html.js';
import { createPhotoDataUrl } from './photo.js';

const TABS = [
  { key: 'presets', label: 'Presets' },
  { key: 'colors', label: 'Cores e fundo' },
  { key: 'typography', label: 'Tipografia' },
  { key: 'components', label: 'Componentes' },
  { key: 'decorations', label: 'Ícones e decoração' },
  { key: 'layout', label: 'Layout da ficha' }
];

const COLOR_FIELDS = [
  ['primary', 'Cor principal'],
  ['secondary', 'Cor secundária'],
  ['accent', 'Cor de destaque'],
  ['pageBg', 'Fundo da página'],
  ['surfaceBg', 'Fundo dos painéis'],
  ['surfaceAltBg', 'Fundo secundário'],
  ['textPrimary', 'Texto primário'],
  ['textSecondary', 'Texto secundário'],
  ['border', 'Bordas e divisórias'],
  ['stateHover', 'Estado hover'],
  ['stateSelected', 'Estado selecionado'],
  ['stateFocus', 'Anel de foco'],
  ['stateDisabled', 'Estado desabilitado']
];

const SECTION_META = new Map(LAYOUT_SECTIONS.map(item => [item.id, item]));

function renderSelectField(path, label, options, current) {
  const opts = options.map(([value, text]) => `<option value="${escapeHTML(value)}" ${String(value) === String(current) ? 'selected' : ''}>${escapeHTML(text)}</option>`).join('');
  return `<label class="theme-field"><span>${escapeHTML(label)}</span><select data-theme-path="${escapeHTML(path)}">${opts}</select></label>`;
}

function setPath(obj, path, value) {
  const keys = path.split('.');
  let target = obj;
  for (let i = 0; i < keys.length - 1; i++) target = target[keys[i]];
  target[keys[keys.length - 1]] = value;
}

export function createThemeEditor({ themeManager, onOpenGallery }) {
  let dialog = null;
  let activeTab = 'presets';
  let draft = null;
  let undoStack = [];
  let redoStack = [];
  let dirty = false;
  let statusText = '';
  let statusKind = 'info';
  let saving = false;

  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'theme-studio-dialog';
    dialog.className = 'theme-studio-dialog';
    dialog.setAttribute('aria-labelledby', 'theme-studio-title');
    dialog.innerHTML = `
      <div class="theme-studio">
        <header class="theme-studio__header">
          <div class="theme-studio__title-wrap">
            <small>Personalização modular</small>
            <h2 id="theme-studio-title">Editor de Temas</h2>
          </div>
          <div class="theme-studio__header-actions">
            <button type="button" class="btn btn--ghost btn--sm" id="theme-undo" disabled>Desfazer</button>
            <button type="button" class="btn btn--ghost btn--sm" id="theme-redo" disabled>Refazer</button>
            <button type="button" class="btn btn--ghost btn--sm" id="theme-reset-default">Restaurar padrão</button>
            <button type="button" class="btn btn--ghost btn--sm" id="theme-open-gallery">Galeria</button>
          </div>
        </header>
        <div class="theme-studio__body">
          <nav class="theme-studio__nav" role="tablist" aria-label="Categorias do editor de temas">
            ${TABS.map(t => `<button type="button" class="theme-studio__tab" role="tab" data-studio-tab="${t.key}" aria-selected="${t.key === activeTab}">${escapeHTML(t.label)}</button>`).join('')}
          </nav>
          <div class="theme-studio__panel" id="theme-studio-panel"></div>
          <aside class="theme-studio__preview-pane" aria-label="Pré-visualização em tempo real">
            <div class="theme-field">
              <span>Nome do tema</span>
              <input id="theme-draft-name" type="text" maxlength="80" placeholder="Meu tema personalizado">
            </div>
            <div class="theme-field">
              <span>Descrição opcional</span>
              <textarea id="theme-draft-description" rows="2" maxlength="300" placeholder="Notas sobre o estilo visual ou sistema"></textarea>
            </div>
            <div class="theme-preview-stage" id="theme-preview-stage">
              <div class="theme-preview-card">
                <div class="theme-preview-card__title" id="preview-heading">Prévia da ficha</div>
                <div class="theme-preview-card__text">As alterações são aplicadas ao vivo na ficha e refletidas aqui.</div>
              </div>
              <div class="theme-preview-attrs">
                <div class="attr-tile"><div class="attr-tile__label">FOR</div><div class="attr-tile__score">16</div><span class="attr-tile__mod">+3</span></div>
                <div class="attr-tile"><div class="attr-tile__label">DES</div><div class="attr-tile__score">14</div><span class="attr-tile__mod">+2</span></div>
              </div>
              <div class="resource resource--hp">
                <div class="resource__head"><span class="resource__name">HP</span><span class="mono">24 / 30</span></div>
                <div class="resource__track"><div class="resource__fill" style="width:80%"></div></div>
              </div>
              <div class="btn-row">
                <button type="button" class="btn btn--primary btn--sm">Ação principal</button>
                <button type="button" class="btn btn--ghost btn--sm">Secundária</button>
              </div>
            </div>
          </aside>
        </div>
        <footer class="theme-studio__footer">
          <p class="theme-studio__status" id="theme-studio-status" role="status" aria-live="polite"></p>
          <div class="btn-row">
            <button type="button" class="btn btn--ghost" id="theme-studio-cancel">Cancelar</button>
            <button type="button" class="btn btn--ghost" id="theme-studio-save-copy">Salvar como novo</button>
            <button type="button" class="btn btn--primary" id="theme-studio-save">Salvar tema</button>
          </div>
        </footer>
      </div>`;
    document.body.append(dialog);
    bindDialogEvents();
    return dialog;
  }

  function setStatus(text = '', kind = 'info') {
    statusText = text;
    statusKind = kind;
  }

  function pushSnapshot() {
    undoStack.push(structuredClone(draft));
    if (undoStack.length > 40) undoStack.shift();
    redoStack = [];
    dirty = true;
  }

  function applyDraft(nextDraft, { recordUndo = true, message = '', kind = 'info' } = {}) {
    if (saving) return;
    if (recordUndo) pushSnapshot();
    draft = validateTheme(nextDraft, { strict: false });
    setStatus(message, kind);
    themeManager.startPreview(draft);
    renderStudio();
  }

  function renderPresetsTab() {
    const activePresetId = draft.id;
    const all = themeManager.listAll();
    return `
      <h3>Temas iniciais e modelos</h3>
      <div class="theme-studio__group">
        <h4>Presets prontos</h4>
        <div class="theme-preset-grid">
          ${THEME_PRESETS.map(preset => `
            <button type="button" class="theme-preset-card" data-apply-preset="${escapeHTML(preset.id)}" data-active="${activePresetId === preset.id}">
              <strong>${escapeHTML(preset.name)}</strong>
              <span class="theme-swatches">
                <span class="theme-swatch" style="background:${preset.identity.colors.pageBg}"></span>
                <span class="theme-swatch" style="background:${preset.identity.colors.surfaceBg}"></span>
                <span class="theme-swatch" style="background:${preset.identity.colors.primary}"></span>
                <span class="theme-swatch" style="background:${preset.identity.colors.secondary}"></span>
              </span>
              <span class="theme-preset-card__meta">${escapeHTML(preset.description)}</span>
            </button>`).join('')}
        </div>
      </div>
      ${all.filter(t => t.origin !== 'builtin').length ? `
      <div class="theme-studio__group">
        <h4>Seus temas salvos</h4>
        <div class="theme-preset-grid">
          ${all.filter(t => t.origin !== 'builtin').map(item => `
            <button type="button" class="theme-preset-card" data-apply-preset="${escapeHTML(item.id)}" data-active="${activePresetId === item.id}">
              <strong>${escapeHTML(item.name)}</strong>
              <span class="theme-swatches">
                <span class="theme-swatch" style="background:${item.identity.colors.pageBg}"></span>
                <span class="theme-swatch" style="background:${item.identity.colors.surfaceBg}"></span>
                <span class="theme-swatch" style="background:${item.identity.colors.primary}"></span>
                <span class="theme-swatch" style="background:${item.identity.colors.secondary}"></span>
              </span>
              <span class="theme-preset-card__meta">${escapeHTML(item.description || 'Tema personalizado')}</span>
            </button>`).join('')}
        </div>
      </div>` : ''}`;
  }

  function renderColorsTab() {
    const colors = draft.identity.colors;
    return `
      <h3>Cores e identidade visual</h3>
      <div class="theme-studio__group">
        <h4>Paletas prontas</h4>
        <div class="theme-palette-grid">
          ${COLOR_PALETTES.map(p => `
            <button type="button" class="theme-palette-btn" data-apply-palette="${escapeHTML(p.id)}">
              <strong>${escapeHTML(p.name)}</strong>
              <span class="theme-swatches">
                <span class="theme-swatch" style="background:${p.colors.pageBg}"></span>
                <span class="theme-swatch" style="background:${p.colors.surfaceBg}"></span>
                <span class="theme-swatch" style="background:${p.colors.primary}"></span>
                <span class="theme-swatch" style="background:${p.colors.secondary}"></span>
                <span class="theme-swatch" style="background:${p.colors.textPrimary}"></span>
              </span>
            </button>`).join('')}
        </div>
      </div>
      <div class="theme-studio__group">
        <h4>Base e fundos especiais</h4>
        <div class="theme-field-grid">
          ${renderSelectField('baseTheme', 'Polaridade base', [['dark', 'Escuro'], ['light', 'Claro']], draft.baseTheme)}
          <label class="theme-field">
            <span>Opacidade dos painéis (${colors.surfaceOpacity}%)</span>
            <input type="range" min="65" max="100" step="1" data-theme-range="identity.colors.surfaceOpacity" value="${colors.surfaceOpacity}">
          </label>
          <label class="theme-field">
            <span>Gradiente de fundo</span>
            <select data-theme-bool="identity.colors.gradientEnabled">
              <option value="false" ${!colors.gradientEnabled ? 'selected' : ''}>Cor sólida</option>
              <option value="true" ${colors.gradientEnabled ? 'selected' : ''}>Gradiente linear</option>
            </select>
          </label>
          <label class="theme-field">
            <span>Cor final do gradiente</span>
            <div class="theme-color-control">
              <input type="color" data-color-picker="identity.colors.gradientEnd" value="${colors.gradientEnd}">
              <input type="text" data-color-hex="identity.colors.gradientEnd" value="${colors.gradientEnd}" maxlength="7">
            </div>
          </label>
          <label class="theme-field">
            <span>Ângulo do gradiente (${colors.gradientAngle}°)</span>
            <input type="range" min="0" max="360" step="5" data-theme-range="identity.colors.gradientAngle" value="${colors.gradientAngle}">
          </label>
        </div>
      </div>
      <div class="theme-studio__group">
        <h4>Personalização manual (HEX e seletor)</h4>
        <div class="theme-field-grid">
          ${COLOR_FIELDS.map(([key, label]) => `
            <label class="theme-field">
              <span>${escapeHTML(label)}</span>
              <div class="theme-color-control">
                <input type="color" data-color-picker="identity.colors.${key}" value="${colors[key]}">
                <input type="text" data-color-hex="identity.colors.${key}" value="${colors[key]}" maxlength="7">
              </div>
            </label>`).join('')}
        </div>
      </div>`;
  }

  function renderTypographyTab() {
    const t = draft.identity.typography;
    return `
      <h3>Tipografia</h3>
      <div class="theme-studio__group">
        <h4>Combinação rápida de fontes</h4>
        <div class="theme-field-grid">
          ${renderSelectField('identity.typography.preset', 'Conjunto tipográfico', Object.entries(FONT_PRESETS).map(([k, v]) => [k, v.label]), t.preset)}
        </div>
      </div>
      <div class="theme-studio__group">
        <h4>Ajustes individuais</h4>
        <div class="theme-field-grid">
          ${renderSelectField('identity.typography.displayFont', 'Fonte dos títulos', [
            ['alegreya', 'Alegreya (Serifada)'], ['sourceSans', 'Source Sans 3'], ['georgia', 'Georgia (Clássica)'], ['systemSans', 'Sans do sistema']
          ], t.displayFont)}
          ${renderSelectField('identity.typography.bodyFont', 'Fonte dos textos', [
            ['sourceSans', 'Source Sans 3'], ['alegreya', 'Alegreya'], ['serifClean', 'Serifada de leitura'], ['georgia', 'Georgia'], ['systemSans', 'Sans do sistema']
          ], t.bodyFont)}
          ${renderSelectField('identity.typography.monoFont', 'Fonte numérica / código', [
            ['systemMono', 'Monoespaçada padrão'], ['courier', 'Courier clássica']
          ], t.monoFont)}
          <label class="theme-field">
            <span>Tamanho base (${t.baseSize}px)</span>
            <input type="range" min="13" max="20" step="1" data-theme-range="identity.typography.baseSize" value="${t.baseSize}">
          </label>
          ${renderSelectField('identity.typography.headingWeight', 'Peso dos títulos', [['500', 'Médio (500)'], ['600', 'Seminegrito (600)'], ['700', 'Negrito (700)']], t.headingWeight)}
          ${renderSelectField('identity.typography.headingStyle', 'Estilo dos títulos', [['normal', 'Normal'], ['uppercase', 'Caixa alta'], ['italic', 'Itálico']], t.headingStyle)}
          ${renderSelectField('identity.typography.letterSpacing', 'Espaçamento entre letras', [['tight', 'Compacto'], ['normal', 'Padrão'], ['wide', 'Aberto']], t.letterSpacing)}
          ${renderSelectField('identity.typography.numericStyle', 'Estilo dos números', [['tabular', 'Tabular alinhado'], ['oldstyle', 'Estilo antigo'], ['badge', 'Destaque técnico']], t.numericStyle)}
        </div>
      </div>`;
  }

  function renderComponentsTab() {
    const c = draft.components;
    return `
      <h3>Formatos dos componentes</h3>
      <div class="theme-studio__group">
        <h4>Estrutura geral</h4>
        <div class="theme-field-grid">
          ${renderSelectField('components.global.radius', 'Arredondamento', [['sharp', 'Reto'], ['soft', 'Suave'], ['rounded', 'Arredondado'], ['pill', 'Cápsula']], c.global.radius)}
          ${renderSelectField('components.global.borderStyle', 'Estilo das bordas', [['solid', 'Sólida'], ['dashed', 'Tracejada'], ['subtle', 'Discreta'], ['none', 'Sem borda']], c.global.borderStyle)}
          ${renderSelectField('components.global.shadow', 'Sombras e profundidade', [['none', 'Plana'], ['subtle', 'Sutil'], ['elevated', 'Elevada'], ['glow', 'Brilho de contorno']], c.global.shadow)}
          ${renderSelectField('components.global.density', 'Espaçamento dos campos', [['compact', 'Compacto'], ['comfortable', 'Equilibrado'], ['spacious', 'Expandido']], c.global.density)}
          ${renderSelectField('components.global.surfaceVariant', 'Aparência das seções', [['panel', 'Painel padrão'], ['card', 'Cartão destacado'], ['flat', 'Superfície plana']], c.global.surfaceVariant)}
        </div>
      </div>
      <div class="theme-studio__group">
        <h4>Personalização por categoria</h4>
        <div class="theme-field-grid">
          ${renderSelectField('components.attributes.style', 'Atributos', [['tile', 'Bloco padrão'], ['badge', 'Cápsula'], ['minimal', 'Minimalista'], ['framed', 'Moldura destacada']], c.attributes.style)}
          ${renderSelectField('components.attributes.indicator', 'Indicador numérico (modificador)', [['pill', 'Pílula'], ['circle', 'Círculo'], ['bracket', 'Colchetes'], ['plain', 'Texto limpo']], c.attributes.indicator)}
          ${renderSelectField('components.skills.style', 'Perícias', [['grouped', 'Agrupadas padrão'], ['striped', 'Linhas alternadas'], ['compact', 'Lista compacta'], ['cards', 'Cartões individuais']], c.skills.style)}
          ${renderSelectField('components.resources.barShape', 'Barras de recursos', [['pill', 'Arredondada'], ['sharp', 'Reta'], ['segmented', 'Segmentada'], ['slim', 'Fina minimalista']], c.resources.barShape)}
          ${renderSelectField('components.records.cardStyle', 'Poderes, magias e diário', [['panel', 'Painel simples'], ['modular', 'Faixa lateral destacada'], ['bordered', 'Borda reforçada']], c.records.cardStyle)}
        </div>
      </div>`;
  }

  function renderDecorationsTab() {
    const d = draft.decorations;
    const iconOptions = Object.entries(THEME_ICONS).map(([key, item]) => [key, item.label]);
    return `
      <h3>Símbolos, ícones e decoração</h3>
      <div class="theme-studio__group">
        <h4>Textura e ornamentos</h4>
        <div class="theme-field-grid">
          ${renderSelectField('decorations.texture', 'Textura de fundo', [
            ['none', 'Nenhuma'], ['grain', 'Grão sutil'], ['grid', 'Grade tática'], ['parchment', 'Pergaminho'], ['runes', 'Aura mística'], ['scanlines', 'Linhas digitais']
          ], d.texture)}
          ${renderSelectField('decorations.ornament', 'Ornamento nos títulos', [
            ['none', 'Nenhum'], ['line', 'Sublinhado dourado'], ['diamond', 'Diamante ✦'], ['runic', 'Rúnico ◈'], ['brackets', 'Colchetes [ ]']
          ], d.ornament)}
          <label class="theme-field">
            <span>Véu de legibilidade da imagem (${d.backgroundOverlay}%)</span>
            <input type="range" min="20" max="92" step="2" data-theme-range="decorations.backgroundOverlay" value="${d.backgroundOverlay}">
          </label>
        </div>
      </div>
      <div class="theme-studio__group">
        <h4>Imagem de fundo personalizada</h4>
        <div class="btn-row">
          <input id="theme-bg-file" type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden>
          <button type="button" class="btn btn--ghost btn--sm" id="theme-bg-choose">${d.backgroundImage ? 'Trocar imagem' : 'Enviar imagem'}</button>
          ${d.backgroundImage ? '<button type="button" class="btn btn--ghost btn--sm" id="theme-bg-remove">Remover imagem</button>' : ''}
        </div>
        <small class="theme-studio__status">Formatos aceitos: JPEG, PNG, WebP ou AVIF (compactada automaticamente para até 240 KB).</small>
      </div>
      <div class="theme-studio__group">
        <h4>Ícones por categoria</h4>
        <div class="theme-field-grid">
          ${ICON_CATEGORIES.map(cat => renderSelectField(`decorations.icons.${cat.key}`, cat.label, iconOptions, d.icons[cat.key] || 'none')).join('')}
        </div>
      </div>`;
  }

  function renderLayoutTab() {
    const l = draft.layout;
    const placement = l.sectionPlacement || {};
    const groups = l.visualGroups || [];
    const groupedMap = new Map();
    for (const group of groups) {
      for (const secId of group.sectionIds) groupedMap.set(secId, group.id);
    }

    const renderListSection = (listKey, ids) => ids.map((id, index) => {
      const meta = SECTION_META.get(id);
      if (!meta) return '';
      const cfg = placement[id] || { width: 'auto', hidden: false, area: 'auto' };
      const isOverview = listKey === 'overviewOrder';
      return `
        <div class="layout-editor-item" data-layout-item="${escapeHTML(id)}" data-layout-list="${escapeHTML(listKey)}">
          <div class="layout-editor-item__left">
            <button type="button" class="layout-editor-handle" data-layout-drag aria-label="Arrastar ${escapeHTML(meta.label)}">⋮⋮</button>
            <div>
              <strong>${escapeHTML(meta.label)}</strong>
              ${meta.mandatory ? '<small class="theme-preset-card__meta">Obrigatório na ficha</small>' : ''}
            </div>
          </div>
          <div class="layout-editor-item__controls">
            ${isOverview ? `
              <select data-placement-area="${escapeHTML(id)}" aria-label="Região de ${escapeHTML(meta.label)}">
                <option value="auto" ${cfg.area === 'auto' ? 'selected' : ''}>Região automática</option>
                <option value="top" ${cfg.area === 'top' ? 'selected' : ''}>Topo</option>
                <option value="left" ${cfg.area === 'left' ? 'selected' : ''}>Coluna esquerda</option>
                <option value="right" ${cfg.area === 'right' ? 'selected' : ''}>Coluna direita</option>
                <option value="bottom" ${cfg.area === 'bottom' ? 'selected' : ''}>Rodapé</option>
              </select>
              <select data-placement-width="${escapeHTML(id)}" aria-label="Largura de ${escapeHTML(meta.label)}">
                <option value="auto" ${cfg.width === 'auto' ? 'selected' : ''}>Largura automática</option>
                <option value="full" ${cfg.width === 'full' ? 'selected' : ''}>Largura inteira</option>
                <option value="half" ${cfg.width === 'half' ? 'selected' : ''}>Meia largura</option>
              </select>
              ${groups.length ? `
                <select data-placement-group="${escapeHTML(id)}" aria-label="Grupo visual de ${escapeHTML(meta.label)}">
                  <option value="">Sem grupo visual</option>
                  ${groups.map(g => `<option value="${escapeHTML(g.id)}" ${groupedMap.get(id) === g.id ? 'selected' : ''}>${escapeHTML(g.title)}</option>`).join('')}
                </select>` : ''}
            ` : ''}
            ${!meta.mandatory ? `
              <label class="visibility-check">
                <input type="checkbox" data-placement-hidden="${escapeHTML(id)}" ${cfg.hidden ? 'checked' : ''}> Ocultar
              </label>` : ''}
            <button type="button" class="btn btn--ghost btn--xs" data-layout-step="${escapeHTML(id)}" data-list="${escapeHTML(listKey)}" data-dir="-1" ${index === 0 ? 'disabled' : ''} aria-label="Mover ${escapeHTML(meta.label)} para cima">↑</button>
            <button type="button" class="btn btn--ghost btn--xs" data-layout-step="${escapeHTML(id)}" data-list="${escapeHTML(listKey)}" data-dir="1" ${index === ids.length - 1 ? 'disabled' : ''} aria-label="Mover ${escapeHTML(meta.label)} para baixo">↓</button>
          </div>
        </div>`;
    }).join('');

    return `
      <h3>Organização da ficha</h3>
      <div class="theme-studio__group">
        <h4>Distribuição em colunas</h4>
        <div class="theme-field-grid">
          ${renderSelectField('layout.overviewColumns', 'Colunas da Visão Geral', OVERVIEW_COLUMNS.map(c => [c, c === '1fr' ? '1 coluna' : `2 colunas (${c})`]), l.overviewColumns)}
          ${renderSelectField('layout.rulesColumns', 'Colunas de Perícias e Resistências', RULES_COLUMNS.map(c => [c, c === '1fr' ? '1 coluna' : `2 colunas (${c})`]), l.rulesColumns)}
          ${renderSelectField('layout.equipmentColumns', 'Colunas de Equipamentos', EQUIPMENT_COLUMNS.map(c => [c, c === '1fr' ? '1 coluna' : `2 colunas (${c})`]), l.equipmentColumns)}
        </div>
      </div>
      <div class="theme-studio__group">
        <h4>Visão geral (arraste ou use as setas para reordenar)</h4>
        <div class="layout-editor-list" data-layout-container="overviewOrder">
          ${renderListSection('overviewOrder', l.overviewOrder)}
        </div>
      </div>
      <div class="theme-studio__group">
        <h4>Grupos visuais da Visão Geral</h4>
        <div class="btn-row" style="margin-bottom: 10px;">
          <input id="visual-group-new-title" type="text" maxlength="80" placeholder="Nome do novo grupo visual" style="flex: 1 1 200px;">
          <button type="button" class="btn btn--ghost btn--sm" id="visual-group-add">+ Criar grupo visual</button>
        </div>
        ${groups.length ? groups.map(group => `
          <div class="layout-editor-item" style="margin-bottom: 8px;">
            <input type="text" data-visual-group-title="${escapeHTML(group.id)}" value="${escapeHTML(group.title)}" maxlength="80" aria-label="Nome do grupo visual">
            <div class="layout-editor-item__controls">
              <label class="visibility-check">
                <input type="checkbox" data-visual-group-collapsed="${escapeHTML(group.id)}" ${group.collapsed ? 'checked' : ''}> Recolhido
              </label>
              <button type="button" class="btn btn--ghost btn--xs" data-visual-group-remove="${escapeHTML(group.id)}">Remover grupo</button>
            </div>
          </div>`).join('') : '<small class="theme-studio__status">Nenhum grupo visual criado. Crie um grupo acima e atribua seções.</small>'}
      </div>
      <div class="theme-studio__group">
        <h4>Regras e Perícias</h4>
        <div class="layout-editor-list" data-layout-container="rulesOrder">
          ${renderListSection('rulesOrder', l.rulesOrder)}
        </div>
      </div>
      <div class="theme-studio__group">
        <h4>Equipamento & Buffs</h4>
        <div class="layout-editor-list" data-layout-container="equipmentOrder">
          ${renderListSection('equipmentOrder', l.equipmentOrder)}
        </div>
      </div>`;
  }

  function renderStudio() {
    if (!dialog || !draft) return;
    dialog.querySelectorAll('[data-studio-tab]').forEach(btn => {
      btn.setAttribute('aria-selected', String(btn.dataset.studioTab === activeTab));
    });
    const panel = dialog.querySelector('#theme-studio-panel');
    const renderers = {
      presets: renderPresetsTab,
      colors: renderColorsTab,
      typography: renderTypographyTab,
      components: renderComponentsTab,
      decorations: renderDecorationsTab,
      layout: renderLayoutTab
    };
    panel.innerHTML = renderers[activeTab]();

    const previewTitle = dialog.querySelector('#preview-heading');
    previewTitle.querySelector('.theme-section-icon')?.remove();
    const iconSvg = createIconSVG(draft.decorations.icons.powers, 'theme-section-icon');
    if (iconSvg) previewTitle.prepend(iconSvg);

    const nameInput = dialog.querySelector('#theme-draft-name');
    const descInput = dialog.querySelector('#theme-draft-description');
    if (document.activeElement !== nameInput) nameInput.value = draft.name;
    if (document.activeElement !== descInput) descInput.value = draft.description;

    dialog.querySelector('#theme-undo').disabled = saving || undoStack.length === 0;
    dialog.querySelector('#theme-redo').disabled = saving || redoStack.length === 0;
    dialog.querySelector('#theme-studio-save').disabled = saving;
    dialog.querySelector('#theme-studio-save-copy').disabled = saving;
    dialog.querySelector('#theme-studio-cancel').disabled = saving;
    dialog.querySelector('#theme-reset-default').disabled = saving;
    dialog.querySelector('#theme-studio-save').textContent = saving ? 'Salvando...' : 'Salvar tema';
    dialog.querySelector('#theme-studio-save-copy').textContent = saving ? 'Salvando...' : 'Salvar como novo';
    const status = dialog.querySelector('#theme-studio-status');
    status.textContent = statusText || (dirty ? 'Alterações em pré-visualização (ainda não salvas).' : 'Pré-visualização sincronizada.');
    status.style.color = statusKind === 'error' ? 'var(--danger, #c0392b)' : statusKind === 'warning' ? 'var(--warning, #b7791f)' : '';
  }

  function startLayoutDrag(event, handle) {
    const item = handle.closest('[data-layout-item]');
    const listEl = item?.closest('[data-layout-container]');
    if (!item || !listEl || event.button !== 0) return;
    event.preventDefault();
    const listKey = listEl.dataset.layoutContainer;
    item.classList.add('layout-editor-item--dragging');

    const onMove = moveEvent => {
      const siblings = [...listEl.querySelectorAll('[data-layout-item]')];
      const hovered = siblings.find(el => {
        if (el === item) return false;
        const r = el.getBoundingClientRect();
        return moveEvent.clientY >= r.top && moveEvent.clientY <= r.bottom;
      });
      if (!hovered) return;
      const r = hovered.getBoundingClientRect();
      if (moveEvent.clientY < r.top + r.height / 2) listEl.insertBefore(item, hovered);
      else listEl.insertBefore(item, hovered.nextElementSibling);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      item.classList.remove('layout-editor-item--dragging');
      const nextOrder = [...listEl.querySelectorAll('[data-layout-item]')].map(el => el.dataset.layoutItem);
      if (JSON.stringify(nextOrder) !== JSON.stringify(draft.layout[listKey])) {
        const next = structuredClone(draft);
        next.layout[listKey] = nextOrder;
        applyDraft(next);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function bindDialogEvents() {
    dialog.querySelector('.theme-studio__nav').addEventListener('click', event => {
      const tab = event.target.closest('[data-studio-tab]');
      if (!tab) return;
      activeTab = tab.dataset.studioTab;
      renderStudio();
    });

    dialog.querySelector('#theme-undo').addEventListener('click', () => {
      if (saving || !undoStack.length) return;
      redoStack.push(structuredClone(draft));
      draft = undoStack.pop();
      dirty = true;
      setStatus('');
      themeManager.startPreview(draft);
      renderStudio();
    });

    dialog.querySelector('#theme-redo').addEventListener('click', () => {
      if (saving || !redoStack.length) return;
      undoStack.push(structuredClone(draft));
      draft = redoStack.pop();
      dirty = true;
      setStatus('');
      themeManager.startPreview(draft);
      renderStudio();
    });

    dialog.querySelector('#theme-reset-default').addEventListener('click', () => {
      if (saving) return;
      applyDraft(createDefaultTheme({ id: draft.origin === 'builtin' ? 'preset_codex' : draft.id, name: draft.origin === 'builtin' ? 'Códice Padrão' : draft.name, origin: draft.origin }), {
        message: 'Configurações padrão restauradas na pré-visualização.'
      });
    });

    dialog.querySelector('#theme-open-gallery').addEventListener('click', () => {
      if (saving) return;
      cancelAndClose();
      onOpenGallery?.();
    });

    dialog.querySelector('#theme-draft-name').addEventListener('input', event => {
      draft.name = event.target.value;
      dirty = true;
    });
    dialog.querySelector('#theme-draft-description').addEventListener('input', event => {
      draft.description = event.target.value;
      dirty = true;
    });

    const panel = dialog.querySelector('#theme-studio-panel');
    panel.addEventListener('pointerdown', event => {
      const handle = event.target.closest('[data-layout-drag]');
      if (handle) startLayoutDrag(event, handle);
    });

    panel.addEventListener('click', async event => {
      const presetBtn = event.target.closest('[data-apply-preset]');
      if (presetBtn) {
        const chosen = themeManager.listAll().find(t => t.id === presetBtn.dataset.applyPreset);
        if (chosen) applyDraft(structuredClone(chosen), { message: `Modelo "${chosen.name}" carregado na pré-visualização.` });
        return;
      }

      const paletteBtn = event.target.closest('[data-apply-palette]');
      if (paletteBtn) {
        const palette = COLOR_PALETTES.find(p => p.id === paletteBtn.dataset.applyPalette);
        if (palette) {
          const next = structuredClone(draft);
          next.baseTheme = palette.baseTheme;
          next.identity.colors = { ...next.identity.colors, ...palette.colors };
          applyDraft(next, { message: `Paleta "${palette.name}" aplicada.` });
        }
        return;
      }

      if (event.target.id === 'theme-bg-choose') {
        panel.querySelector('#theme-bg-file')?.click();
        return;
      }

      if (event.target.id === 'theme-bg-remove') {
        const next = structuredClone(draft);
        next.decorations.backgroundImage = '';
        applyDraft(next, { message: 'Imagem de fundo removida.' });
        return;
      }

      const stepBtn = event.target.closest('[data-layout-step]');
      if (stepBtn) {
        const listKey = stepBtn.dataset.list;
        const id = stepBtn.dataset.layoutStep;
        const dir = Number(stepBtn.dataset.dir);
        const order = [...draft.layout[listKey]];
        const idx = order.indexOf(id);
        const target = idx + dir;
        if (idx >= 0 && target >= 0 && target < order.length) {
          [order[idx], order[target]] = [order[target], order[idx]];
          const next = structuredClone(draft);
          next.layout[listKey] = order;
          applyDraft(next);
        }
        return;
      }

      if (event.target.id === 'visual-group-add') {
        const input = panel.querySelector('#visual-group-new-title');
        const title = input?.value.trim();
        if (!title) { statusText = 'Informe um nome para o grupo visual.'; renderStudio(); return; }
        const next = structuredClone(draft);
        next.layout.visualGroups.push({ id: uid('vgroup'), title: title.slice(0, 80), collapsed: false, sectionIds: [] });
        applyDraft(next, { message: `Grupo visual "${title}" criado.` });
        return;
      }

      const removeGroupBtn = event.target.closest('[data-visual-group-remove]');
      if (removeGroupBtn) {
        const next = structuredClone(draft);
        next.layout.visualGroups = next.layout.visualGroups.filter(g => g.id !== removeGroupBtn.dataset.visualGroupRemove);
        applyDraft(next);
      }
    });

    panel.addEventListener('input', event => {
      const target = event.target;
      if (target.dataset.colorPicker) {
        const next = structuredClone(draft);
        setPath(next, target.dataset.colorPicker, target.value);
        const hexInput = panel.querySelector(`[data-color-hex="${CSS.escape(target.dataset.colorPicker)}"]`);
        if (hexInput) hexInput.value = target.value;
        applyDraft(next, { recordUndo: false });
        return;
      }
      if (target.dataset.colorHex) {
        const val = target.value.trim();
        if (/^#[0-9a-fA-F]{6}$/.test(val)) {
          const next = structuredClone(draft);
          setPath(next, target.dataset.colorHex, val.toLowerCase());
          const picker = panel.querySelector(`[data-color-picker="${CSS.escape(target.dataset.colorHex)}"]`);
          if (picker) picker.value = val.toLowerCase();
          applyDraft(next, { recordUndo: false });
        }
        return;
      }
      if (target.dataset.themeRange) {
        const next = structuredClone(draft);
        setPath(next, target.dataset.themeRange, Number(target.value));
        applyDraft(next, { recordUndo: false });
      }
    });

    panel.addEventListener('change', async event => {
      const target = event.target;
      if (target.id === 'theme-bg-file') {
        const file = target.files?.[0];
        if (!file) return;
        try {
          const url = await createPhotoDataUrl(file, { maxBytes: 240 * 1024, maxLength: MAX_BACKGROUND_IMAGE_LENGTH });
          const next = structuredClone(draft);
          next.decorations.backgroundImage = url;
          applyDraft(next, { message: 'Imagem de fundo aplicada.' });
        } catch (error) {
          statusText = error.message;
          renderStudio();
        }
        return;
      }

      if (target.dataset.themePath) {
        const path = target.dataset.themePath;
        const next = structuredClone(draft);
        setPath(next, path, target.value);
        if (path === 'identity.typography.preset' && FONT_PRESETS[target.value]) {
          const preset = FONT_PRESETS[target.value];
          next.identity.typography.displayFont = preset.display;
          next.identity.typography.bodyFont = preset.body;
          next.identity.typography.monoFont = preset.mono;
        }
        if (path === 'baseTheme') {
          const basePalette = defaultColorsFor(target.value);
          next.identity.colors = { ...next.identity.colors, ...basePalette };
        }
        applyDraft(next);
        return;
      }

      if (target.dataset.themeBool) {
        const next = structuredClone(draft);
        setPath(next, target.dataset.themeBool, target.value === 'true');
        applyDraft(next);
        return;
      }

      if (target.dataset.colorPicker || target.dataset.themeRange) {
        pushSnapshot();
        return;
      }

      if (target.dataset.placementArea || target.dataset.placementWidth || target.dataset.placementHidden) {
        const id = target.dataset.placementArea || target.dataset.placementWidth || target.dataset.placementHidden;
        const next = structuredClone(draft);
        next.layout.sectionPlacement[id] ||= { width: 'auto', hidden: false, collapsed: false, area: 'auto' };
        if (target.dataset.placementArea) next.layout.sectionPlacement[id].area = target.value;
        if (target.dataset.placementWidth) next.layout.sectionPlacement[id].width = target.value;
        if (target.dataset.placementHidden) next.layout.sectionPlacement[id].hidden = target.checked;
        applyDraft(next);
        return;
      }

      if (target.dataset.placementGroup) {
        const sectionId = target.dataset.placementGroup;
        const targetGroupId = target.value;
        const next = structuredClone(draft);
        for (const group of next.layout.visualGroups) {
          group.sectionIds = group.sectionIds.filter(id => id !== sectionId);
          if (group.id === targetGroupId) group.sectionIds.push(sectionId);
        }
        applyDraft(next);
        return;
      }

      if (target.dataset.visualGroupTitle) {
        const next = structuredClone(draft);
        const group = next.layout.visualGroups.find(g => g.id === target.dataset.visualGroupTitle);
        if (group && target.value.trim()) {
          group.title = target.value.trim().slice(0, 80);
          applyDraft(next);
        }
        return;
      }

      if (target.dataset.visualGroupCollapsed) {
        const next = structuredClone(draft);
        const group = next.layout.visualGroups.find(g => g.id === target.dataset.visualGroupCollapsed);
        if (group) {
          group.collapsed = target.checked;
          applyDraft(next);
        }
      }
    });

    dialog.querySelector('#theme-studio-cancel').addEventListener('click', cancelAndClose);
    dialog.addEventListener('cancel', event => { event.preventDefault(); cancelAndClose(); });

    async function persist({ asCopy = false } = {}) {
      if (saving) return;
      saving = true;
      setStatus('Salvando tema...', 'info');
      renderStudio();
      try {
        const baseName = dialog.querySelector('#theme-draft-name').value.trim() || draft.name || 'Tema personalizado';
        const description = dialog.querySelector('#theme-draft-description').value.trim();
        const isBuiltin = draft.origin === 'builtin';
        const payload = {
          ...structuredClone(draft),
          name: asCopy && !isBuiltin ? `${baseName} (cópia)`.slice(0, 80) : isBuiltin && baseName === draft.name ? `${baseName} (personalizado)`.slice(0, 80) : baseName,
          description,
          id: asCopy || isBuiltin ? undefined : draft.id
        };
        const result = await themeManager.saveTheme(payload, { applyToCurrentSheet: true });
        const savedTheme = result?.theme || result;
        draft = structuredClone(savedTheme);
        dirty = false;
        saving = false;
        if (result?.sync && result.sync.ok === false) {
          setStatus(result.sync.warning, 'warning');
          renderStudio();
          return;
        }
        setStatus('');
        dialog.close();
      } catch (error) {
        saving = false;
        setStatus(error.message, 'error');
        renderStudio();
      }
    }

    dialog.querySelector('#theme-studio-save').addEventListener('click', () => persist({ asCopy: false }));
    dialog.querySelector('#theme-studio-save-copy').addEventListener('click', () => persist({ asCopy: true }));
  }

  function cancelAndClose() {
    if (saving) return;
    if (dirty && !confirm('Descartar alterações não salvas na pré-visualização do tema?')) return;
    themeManager.stopPreview();
    dirty = false;
    setStatus('');
    dialog?.close();
  }

  function open(initialTab = 'presets') {
    ensureDialog();
    activeTab = initialTab;
    draft = structuredClone(themeManager.getActiveTheme());
    undoStack = [];
    redoStack = [];
    dirty = false;
    saving = false;
    setStatus('');
    themeManager.startPreview(draft);
    renderStudio();
    if (!dialog.open) dialog.showModal();
  }

  return { open };
}
