import React, { useEffect, useRef, useState } from 'react';
import {
  COLOR_PALETTES,
  EQUIPMENT_COLUMNS,
  FONT_PRESETS,
  ICON_CATEGORIES,
  LAYOUT_SECTIONS,
  MAX_BACKGROUND_IMAGE_LENGTH,
  OVERVIEW_COLUMNS,
  RULES_COLUMNS,
  THEME_ICONS,
  THEME_PRESETS,
  createDefaultTheme,
  defaultColorsFor,
  uid,
  validateTheme,
  type FontPresetId,
  type ThemeColors,
  type ThemeDefinition,
  type ThemeIconId
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { createPhotoDataUrl } from '../../infrastructure/photo.js';
import { ThemeSectionIcon } from '../../components/common/ThemeSectionIcon.js';

const TABS = [
  { key: 'presets', label: 'Presets' },
  { key: 'colors', label: 'Cores e fundo' },
  { key: 'typography', label: 'Tipografia' },
  { key: 'components', label: 'Componentes' },
  { key: 'decorations', label: 'Ícones e decoração' },
  { key: 'layout', label: 'Layout da ficha' }
] as const;

const COLOR_FIELDS: ReadonlyArray<readonly [keyof ThemeColors, string]> = [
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

function setByPath(obj: unknown, path: string, value: unknown): void {
  const keys = path.split('.');
  let target = obj as Record<string, unknown>;
  for (let i = 0; i < keys.length - 1; i++) {
    target = target[keys[i]!] as Record<string, unknown>;
  }
  target[keys[keys.length - 1]!] = value;
}

export const ThemeEditorDialog: React.FC = () => {
  const { themeEditorOpen, closeThemeEditor, openThemeGallery, themeManager } = useApp();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const bgInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<string>('presets');
  const [draft, setDraft] = useState<ThemeDefinition>(() => createDefaultTheme());
  const [undoStack, setUndoStack] = useState<ThemeDefinition[]>([]);
  const [redoStack, setRedoStack] = useState<ThemeDefinition[]>([]);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<{ text: string; kind: 'info' | 'error' }>({ text: '', kind: 'info' });
  const [saving, setSaving] = useState(false);
  const [newGroupTitle, setNewGroupTitle] = useState('');
  const [dragSectionId, setDragSectionId] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (themeEditorOpen.open && !dialog.open) {
      const current = themeManager.getActiveTheme();
      setDraft(structuredClone(current));
      setUndoStack([]);
      setRedoStack([]);
      setDirty(false);
      setStatus({ text: '', kind: 'info' });
      setActiveTab(themeEditorOpen.initialTab || 'presets');
      themeManager.startPreview(current);
      dialog.showModal();
    } else if (!themeEditorOpen.open && dialog.open) {
      themeManager.stopPreview();
      dialog.close();
    }
  }, [themeEditorOpen, themeManager]);

  const applyDraft = (
    nextDraft: ThemeDefinition,
    { recordUndo = true, message = '', kind = 'info' as 'info' | 'error' } = {}
  ) => {
    if (saving) return;
    if (recordUndo) {
      setUndoStack(prev => [...prev.slice(-39), structuredClone(draft)]);
      setRedoStack([]);
      setDirty(true);
    }
    const validated = validateTheme(nextDraft, { strict: false });
    setDraft(validated);
    setStatus({ text: message, kind });
    themeManager.startPreview(validated);
  };

  const updatePath = (path: string, value: unknown, message = '') => {
    const next = structuredClone(draft);
    setByPath(next, path, value);
    applyDraft(next, { message });
  };

  const handleUndo = () => {
    if (!undoStack.length) return;
    const previous = undoStack[undoStack.length - 1]!;
    setUndoStack(prev => prev.slice(0, -1));
    setRedoStack(prev => [...prev, structuredClone(draft)]);
    setDraft(previous);
    themeManager.startPreview(previous);
    setStatus({ text: 'Alteração desfeita.', kind: 'info' });
  };

  const handleRedo = () => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1]!;
    setRedoStack(prev => prev.slice(0, -1));
    setUndoStack(prev => [...prev, structuredClone(draft)]);
    setDraft(next);
    themeManager.startPreview(next);
    setStatus({ text: 'Alteração refeita.', kind: 'info' });
  };

  const handleCancel = () => {
    if (saving) return;
    if (dirty && !window.confirm('Descartar alterações não salvas deste tema?')) return;
    themeManager.stopPreview();
    closeThemeEditor();
  };

  const handleSave = async (asCopy: boolean) => {
    if (saving) return;
    const candidate = structuredClone(draft);
    if (!candidate.name.trim()) {
      setStatus({ text: 'Informe um nome para o tema antes de salvar.', kind: 'error' });
      return;
    }
    if (asCopy || candidate.origin === 'builtin') {
      candidate.id = '';
      if (asCopy && !candidate.name.endsWith('(cópia)')) {
        candidate.name = `${candidate.name.trim()} (cópia)`.slice(0, 80);
      }
    }
    setSaving(true);
    setStatus({ text: 'Salvando tema...', kind: 'info' });
    try {
      const saved = await themeManager.saveTheme(candidate, { applyToCurrentSheet: true });
      setDirty(false);
      if (saved.sync && !saved.sync.ok) {
        setStatus({ text: saved.sync.warning, kind: 'error' });
        return;
      }
      closeThemeEditor();
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : String(error), kind: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const stepSection = (listKey: 'overviewOrder' | 'rulesOrder' | 'equipmentOrder', sectionId: string, dir: -1 | 1) => {
    const next = structuredClone(draft);
    const list = [...next.layout[listKey]];
    const idx = list.indexOf(sectionId);
    const targetIdx = idx + dir;
    if (idx === -1 || targetIdx < 0 || targetIdx >= list.length) return;
    [list[idx], list[targetIdx]] = [list[targetIdx]!, list[idx]!];
    next.layout[listKey] = list;
    applyDraft(next);
  };

  const reorderSection = (listKey: 'overviewOrder' | 'rulesOrder' | 'equipmentOrder', sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const next = structuredClone(draft);
    const list = next.layout[listKey].filter(id => id !== sourceId);
    const targetIdx = list.indexOf(targetId);
    if (targetIdx === -1) return;
    list.splice(targetIdx, 0, sourceId);
    next.layout[listKey] = list;
    applyDraft(next);
  };

  const allThemes = themeManager.listAll();
  const customThemes = allThemes.filter(t => t.origin !== 'builtin');

  return (
    <dialog
      ref={dialogRef}
      id="theme-studio-dialog"
      className="theme-studio-dialog"
      aria-labelledby="theme-studio-title"
      onCancel={e => {
        e.preventDefault();
        handleCancel();
      }}
    >
      {themeEditorOpen.open && (
      <div className="theme-studio">
        <header className="theme-studio__header">
          <div className="theme-studio__title-wrap">
            <small>Personalização modular</small>
            <h2 id="theme-studio-title">Editor de Temas</h2>
          </div>
          <div className="theme-studio__header-actions">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              id="theme-undo"
              disabled={!undoStack.length || saving}
              onClick={handleUndo}
            >
              Desfazer
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              id="theme-redo"
              disabled={!redoStack.length || saving}
              onClick={handleRedo}
            >
              Refazer
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              id="theme-reset-default"
              disabled={saving}
              onClick={() => applyDraft(createDefaultTheme(), { message: 'Restaurado para Códice Padrão.' })}
            >
              Restaurar padrão
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              id="theme-open-gallery"
              disabled={saving}
              onClick={() => {
                closeThemeEditor();
                openThemeGallery();
              }}
            >
              Galeria
            </button>
          </div>
        </header>

        <div className="theme-studio__body">
          <nav className="theme-studio__nav" role="tablist" aria-label="Categorias do editor de temas">
            {TABS.map(t => (
              <button
                key={t.key}
                type="button"
                className="theme-studio__tab"
                role="tab"
                data-studio-tab={t.key}
                aria-selected={t.key === activeTab}
                onClick={() => setActiveTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </nav>

          <div className="theme-studio__panel" id="theme-studio-panel">
            {activeTab === 'presets' && (
              <>
                <h3>Temas iniciais e modelos</h3>
                <div className="theme-studio__group">
                  <h4>Presets prontos</h4>
                  <div className="theme-preset-grid">
                    {THEME_PRESETS.map(preset => (
                      <button
                        key={preset.id}
                        type="button"
                        className="theme-preset-card"
                        data-apply-preset={preset.id}
                        data-active={String(draft.id === preset.id)}
                        onClick={() => applyDraft(structuredClone(preset), { message: `Preset “${preset.name}” aplicado na prévia.` })}
                      >
                        <strong>{preset.name}</strong>
                        <span className="theme-swatches">
                          <span className="theme-swatch" style={{ background: preset.identity.colors.pageBg }} />
                          <span className="theme-swatch" style={{ background: preset.identity.colors.surfaceBg }} />
                          <span className="theme-swatch" style={{ background: preset.identity.colors.primary }} />
                          <span className="theme-swatch" style={{ background: preset.identity.colors.secondary }} />
                        </span>
                        <span className="theme-preset-card__meta">{preset.description}</span>
                      </button>
                    ))}
                  </div>
                </div>
                {customThemes.length > 0 && (
                  <div className="theme-studio__group">
                    <h4>Seus temas salvos</h4>
                    <div className="theme-preset-grid">
                      {customThemes.map(item => (
                        <button
                          key={item.id}
                          type="button"
                          className="theme-preset-card"
                          data-apply-preset={item.id}
                          data-active={String(draft.id === item.id)}
                          onClick={() => applyDraft(structuredClone(item), { message: `Tema “${item.name}” carregado na prévia.` })}
                        >
                          <strong>{item.name}</strong>
                          <span className="theme-swatches">
                            <span className="theme-swatch" style={{ background: item.identity.colors.pageBg }} />
                            <span className="theme-swatch" style={{ background: item.identity.colors.surfaceBg }} />
                            <span className="theme-swatch" style={{ background: item.identity.colors.primary }} />
                            <span className="theme-swatch" style={{ background: item.identity.colors.secondary }} />
                          </span>
                          <span className="theme-preset-card__meta">{item.description || 'Tema personalizado'}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {activeTab === 'colors' && (
              <>
                <h3>Cores e identidade visual</h3>
                <div className="theme-studio__group">
                  <h4>Paletas prontas</h4>
                  <div className="theme-palette-grid">
                    {COLOR_PALETTES.map(p => (
                      <button
                        key={p.id}
                        type="button"
                        className="theme-palette-btn"
                        data-apply-palette={p.id}
                        onClick={() => {
                          const next = structuredClone(draft);
                          next.baseTheme = p.baseTheme;
                          next.identity.colors = { ...next.identity.colors, ...p.colors };
                          if (next.origin === 'builtin') next.origin = 'custom';
                          applyDraft(next, { message: `Paleta “${p.name}” aplicada.` });
                        }}
                      >
                        <strong>{p.name}</strong>
                        <span className="theme-swatches">
                          <span className="theme-swatch" style={{ background: p.colors.pageBg }} />
                          <span className="theme-swatch" style={{ background: p.colors.surfaceBg }} />
                          <span className="theme-swatch" style={{ background: p.colors.primary }} />
                          <span className="theme-swatch" style={{ background: p.colors.secondary }} />
                          <span className="theme-swatch" style={{ background: p.colors.textPrimary }} />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="theme-studio__group">
                  <h4>Base e fundos especiais</h4>
                  <div className="theme-field-grid">
                    <label className="theme-field">
                      <span>Polaridade base</span>
                      <select
                        data-theme-path="baseTheme"
                        value={draft.baseTheme}
                        onChange={e => {
                          const polarity = e.target.value as 'light' | 'dark';
                          const next = structuredClone(draft);
                          next.baseTheme = polarity;
                          next.identity.colors = { ...defaultColorsFor(polarity), ...next.identity.colors };
                          if (next.origin === 'builtin') next.origin = 'custom';
                          applyDraft(next);
                        }}
                      >
                        <option value="dark">Escuro</option>
                        <option value="light">Claro</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Opacidade dos painéis ({draft.identity.colors.surfaceOpacity}%)</span>
                      <input
                        type="range"
                        min={65}
                        max={100}
                        step={1}
                        data-theme-range="identity.colors.surfaceOpacity"
                        value={draft.identity.colors.surfaceOpacity}
                        onChange={e => updatePath('identity.colors.surfaceOpacity', Number(e.target.value))}
                      />
                    </label>
                    <label className="theme-field">
                      <span>Gradiente de fundo</span>
                      <select
                        data-theme-bool="identity.colors.gradientEnabled"
                        value={String(draft.identity.colors.gradientEnabled)}
                        onChange={e => updatePath('identity.colors.gradientEnabled', e.target.value === 'true')}
                      >
                        <option value="false">Cor sólida</option>
                        <option value="true">Gradiente linear</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Cor final do gradiente</span>
                      <div className="theme-color-control">
                        <input
                          type="color"
                          data-color-picker="identity.colors.gradientEnd"
                          value={draft.identity.colors.gradientEnd}
                          onChange={e => updatePath('identity.colors.gradientEnd', e.target.value)}
                        />
                        <input
                          type="text"
                          data-color-hex="identity.colors.gradientEnd"
                          value={draft.identity.colors.gradientEnd}
                          maxLength={7}
                          onChange={e => {
                            const val = e.target.value.trim();
                            if (/^#[0-9a-fA-F]{6}$/.test(val)) {
                              const next = structuredClone(draft);
                              if (next.origin === 'builtin') next.origin = 'custom';
                              next.identity.colors.gradientEnd = val.toLowerCase();
                              applyDraft(next);
                            }
                          }}
                        />
                      </div>
                    </label>
                    <label className="theme-field">
                      <span>Ângulo do gradiente ({draft.identity.colors.gradientAngle}°)</span>
                      <input
                        type="range"
                        min={0}
                        max={360}
                        step={5}
                        data-theme-range="identity.colors.gradientAngle"
                        value={draft.identity.colors.gradientAngle}
                        onChange={e => updatePath('identity.colors.gradientAngle', Number(e.target.value))}
                      />
                    </label>
                  </div>
                </div>

                <div className="theme-studio__group">
                  <h4>Personalização manual (HEX e seletor)</h4>
                  <div className="theme-field-grid">
                    {COLOR_FIELDS.map(([key, lbl]) => {
                      const val = String(draft.identity.colors[key]);
                      const path = `identity.colors.${key}`;
                      return (
                        <label className="theme-field" key={key}>
                          <span>{lbl}</span>
                          <div className="theme-color-control">
                            <input
                              type="color"
                              data-color-picker={path}
                              value={val}
                              onChange={e => {
                                const next = structuredClone(draft);
                                if (next.origin === 'builtin') next.origin = 'custom';
                                setByPath(next, path, e.target.value);
                                applyDraft(next);
                              }}
                            />
                            <input
                              type="text"
                              data-color-hex={path}
                              defaultValue={val}
                              key={`${key}-${val}`}
                              maxLength={7}
                              onInput={e => {
                                const v = (e.currentTarget.value || '').trim();
                                if (/^#[0-9a-fA-F]{6}$/.test(v)) {
                                  const next = structuredClone(draft);
                                  if (next.origin === 'builtin') next.origin = 'custom';
                                  setByPath(next, path, v.toLowerCase());
                                  applyDraft(next);
                                }
                              }}
                            />
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {activeTab === 'typography' && (
              <>
                <h3>Tipografia</h3>
                <div className="theme-studio__group">
                  <div className="theme-field-grid">
                    <label className="theme-field">
                      <span>Combinação predefinida</span>
                      <select
                        data-font-preset=""
                        value={draft.identity.typography.preset}
                        onChange={e => {
                          const presetId = e.target.value as FontPresetId;
                          const preset = FONT_PRESETS[presetId];
                          const next = structuredClone(draft);
                          if (next.origin === 'builtin') next.origin = 'custom';
                          next.identity.typography.preset = presetId;
                          next.identity.typography.displayFont = preset.display;
                          next.identity.typography.bodyFont = preset.body;
                          next.identity.typography.monoFont = preset.mono;
                          applyDraft(next);
                        }}
                      >
                        {Object.entries(FONT_PRESETS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Tamanho base ({draft.identity.typography.baseSize}px)</span>
                      <input
                        type="range"
                        min={13}
                        max={20}
                        step={1}
                        data-theme-range="identity.typography.baseSize"
                        value={draft.identity.typography.baseSize}
                        onChange={e => updatePath('identity.typography.baseSize', Number(e.target.value))}
                      />
                    </label>
                    <label className="theme-field">
                      <span>Peso dos títulos</span>
                      <select
                        data-theme-path="identity.typography.headingWeight"
                        value={draft.identity.typography.headingWeight}
                        onChange={e => updatePath('identity.typography.headingWeight', e.target.value)}
                      >
                        <option value="500">Médio (500)</option>
                        <option value="600">Seminegrito (600)</option>
                        <option value="700">Negrito (700)</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Estilo dos títulos</span>
                      <select
                        data-theme-path="identity.typography.headingStyle"
                        value={draft.identity.typography.headingStyle}
                        onChange={e => updatePath('identity.typography.headingStyle', e.target.value)}
                      >
                        <option value="normal">Normal</option>
                        <option value="uppercase">Caixa alta</option>
                        <option value="italic">Itálico</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Espaçamento entre letras</span>
                      <select
                        data-theme-path="identity.typography.letterSpacing"
                        value={draft.identity.typography.letterSpacing}
                        onChange={e => updatePath('identity.typography.letterSpacing', e.target.value)}
                      >
                        <option value="tight">Compacto</option>
                        <option value="normal">Normal</option>
                        <option value="wide">Amplo</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Estilo de números e indicadores</span>
                      <select
                        data-theme-path="identity.typography.numericStyle"
                        value={draft.identity.typography.numericStyle}
                        onChange={e => updatePath('identity.typography.numericStyle', e.target.value)}
                      >
                        <option value="tabular">Tabular alinhado</option>
                        <option value="oldstyle">Clássico (Oldstyle)</option>
                        <option value="badge">Destaque em etiqueta</option>
                      </select>
                    </label>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'components' && (
              <>
                <h3>Formatos dos componentes</h3>
                <div className="theme-studio__group">
                  <h4>Superfícies globais</h4>
                  <div className="theme-field-grid">
                    <label className="theme-field">
                      <span>Arredondamento</span>
                      <select
                        data-theme-path="components.global.radius"
                        value={draft.components.global.radius}
                        onChange={e => {
                          const next = structuredClone(draft);
                          if (next.origin === 'builtin') next.origin = 'custom';
                          setByPath(next, 'components.global.radius', e.target.value);
                          applyDraft(next);
                        }}
                      >
                        <option value="sharp">Reto</option>
                        <option value="soft">Suave</option>
                        <option value="rounded">Arredondado</option>
                        <option value="pill">Pílula</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Estilo das bordas</span>
                      <select
                        data-theme-path="components.global.borderStyle"
                        value={draft.components.global.borderStyle}
                        onChange={e => {
                          const next = structuredClone(draft);
                          if (next.origin === 'builtin') next.origin = 'custom';
                          setByPath(next, 'components.global.borderStyle', e.target.value);
                          applyDraft(next);
                        }}
                      >
                        <option value="solid">Sólida</option>
                        <option value="dashed">Tracejada</option>
                        <option value="subtle">Discreta</option>
                        <option value="none">Sem bordas</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Sombras e profundidade</span>
                      <select
                        data-theme-path="components.global.shadow"
                        value={draft.components.global.shadow}
                        onChange={e => updatePath('components.global.shadow', e.target.value)}
                      >
                        <option value="none">Nenhuma</option>
                        <option value="subtle">Sutil</option>
                        <option value="elevated">Elevada</option>
                        <option value="glow">Brilho de destaque</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Densidade</span>
                      <select
                        data-theme-path="components.global.density"
                        value={draft.components.global.density}
                        onChange={e => updatePath('components.global.density', e.target.value)}
                      >
                        <option value="compact">Compacta</option>
                        <option value="comfortable">Confortável</option>
                        <option value="spacious">Espaçosa</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Aparência dos blocos</span>
                      <select
                        data-theme-path="components.global.surfaceVariant"
                        value={draft.components.global.surfaceVariant}
                        onChange={e => updatePath('components.global.surfaceVariant', e.target.value)}
                      >
                        <option value="panel">Painéis</option>
                        <option value="card">Cartões elevados</option>
                        <option value="flat">Plano minimalista</option>
                      </select>
                    </label>
                  </div>
                </div>

                <div className="theme-studio__group">
                  <h4>Por categoria de componente</h4>
                  <div className="theme-field-grid">
                    <label className="theme-field">
                      <span>Estilo dos atributos</span>
                      <select
                        data-theme-path="components.attributes.style"
                        value={draft.components.attributes.style}
                        onChange={e => updatePath('components.attributes.style', e.target.value)}
                      >
                        <option value="tile">Blocos clássicos</option>
                        <option value="badge">Distintivo</option>
                        <option value="minimal">Minimalista</option>
                        <option value="framed">Emoldurado</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Indicador de modificador</span>
                      <select
                        data-theme-path="components.attributes.indicator"
                        value={draft.components.attributes.indicator}
                        onChange={e => updatePath('components.attributes.indicator', e.target.value)}
                      >
                        <option value="pill">Pílula</option>
                        <option value="circle">Circular</option>
                        <option value="bracket">Colchetes técnicos</option>
                        <option value="plain">Limpo</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Estilo das perícias</span>
                      <select
                        data-theme-path="components.skills.style"
                        value={draft.components.skills.style}
                        onChange={e => updatePath('components.skills.style', e.target.value)}
                      >
                        <option value="grouped">Agrupadas</option>
                        <option value="striped">Zebradas</option>
                        <option value="compact">Compactas</option>
                        <option value="cards">Cartões</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Barras de recursos</span>
                      <select
                        data-theme-path="components.resources.barShape"
                        value={draft.components.resources.barShape}
                        onChange={e => {
                          const next = structuredClone(draft);
                          if (next.origin === 'builtin') next.origin = 'custom';
                          next.components.resources.barShape = e.target.value as ThemeDefinition['components']['resources']['barShape'];
                          applyDraft(next);
                        }}
                      >
                        <option value="pill">Arredondada</option>
                        <option value="sharp">Reta</option>
                        <option value="segmented">Segmentada</option>
                        <option value="slim">Fina</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Cartões de registros</span>
                      <select
                        data-theme-path="components.records.cardStyle"
                        value={draft.components.records.cardStyle}
                        onChange={e => updatePath('components.records.cardStyle', e.target.value)}
                      >
                        <option value="panel">Painel padrão</option>
                        <option value="modular">Modular com destaque</option>
                        <option value="bordered">Borda acentuada</option>
                      </select>
                    </label>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'decorations' && (
              <>
                <h3>Símbolos, ícones e elementos decorativos</h3>
                <div className="theme-studio__group">
                  <h4>Textura, ornamentos e imagem de fundo</h4>
                  <div className="theme-field-grid">
                    <label className="theme-field">
                      <span>Textura de fundo</span>
                      <select
                        data-theme-path="decorations.texture"
                        value={draft.decorations.texture}
                        onChange={e => {
                          const next = structuredClone(draft);
                          if (next.origin === 'builtin') next.origin = 'custom';
                          next.decorations.texture = e.target.value as ThemeDefinition['decorations']['texture'];
                          applyDraft(next);
                        }}
                      >
                        <option value="none">Nenhuma</option>
                        <option value="grain">Grão de papel / forja</option>
                        <option value="grid">Grade tática</option>
                        <option value="parchment">Pergaminho</option>
                        <option value="runes">Runas sutis</option>
                        <option value="scanlines">Linhas de varredura</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Ornamento de títulos</span>
                      <select
                        data-theme-path="decorations.ornament"
                        value={draft.decorations.ornament}
                        onChange={e => {
                          const next = structuredClone(draft);
                          if (next.origin === 'builtin') next.origin = 'custom';
                          next.decorations.ornament = e.target.value as ThemeDefinition['decorations']['ornament'];
                          applyDraft(next);
                        }}
                      >
                        <option value="none">Nenhum</option>
                        <option value="line">Linha fina</option>
                        <option value="diamond">Diamante</option>
                        <option value="runic">Rúnico</option>
                        <option value="brackets">Colchetes</option>
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Escurecimento da imagem ({draft.decorations.backgroundOverlay}%)</span>
                      <input
                        type="range"
                        min={0}
                        max={92}
                        step={2}
                        data-theme-range="decorations.backgroundOverlay"
                        value={draft.decorations.backgroundOverlay}
                        onChange={e => updatePath('decorations.backgroundOverlay', Number(e.target.value))}
                      />
                    </label>
                    <div className="theme-field">
                      <span>Imagem de fundo (máx. 250 KB)</span>
                      <div className="btn-row">
                        <input
                          ref={bgInputRef}
                          type="file"
                          id="theme-bg-upload"
                          accept="image/jpeg,image/png,image/webp"
                          hidden
                          onChange={async e => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            try {
                              const dataUrl = await createPhotoDataUrl(file, {
                                maxBytes: 240 * 1024,
                                maxLength: MAX_BACKGROUND_IMAGE_LENGTH
                              });
                              const next = structuredClone(draft);
                              if (next.origin === 'builtin') next.origin = 'custom';
                              next.decorations.backgroundImage = dataUrl;
                              applyDraft(next, { message: 'Imagem de fundo aplicada.' });
                            } catch (err) {
                              setStatus({
                                text: err instanceof Error ? err.message : 'Imagem inválida.',
                                kind: 'error'
                              });
                            }
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => bgInputRef.current?.click()}
                        >
                          Enviar imagem
                        </button>
                        {draft.decorations.backgroundImage && (
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            onClick={() => updatePath('decorations.backgroundImage', '', 'Imagem removida.')}
                          >
                            Remover
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="theme-studio__group">
                  <h4>Biblioteca de ícones por categoria</h4>
                  <div className="theme-field-grid">
                    {ICON_CATEGORIES.map(cat => (
                      <label className="theme-field" key={cat.key}>
                        <span>
                          <ThemeSectionIcon iconId={draft.decorations.icons[cat.key]} /> {cat.label}
                        </span>
                        <select
                          data-theme-path={`decorations.icons.${cat.key}`}
                          value={draft.decorations.icons[cat.key]}
                          onChange={e => {
                            const next = structuredClone(draft);
                            if (next.origin === 'builtin') next.origin = 'custom';
                            next.decorations.icons[cat.key] = e.target.value as ThemeIconId;
                            applyDraft(next);
                          }}
                        >
                          {Object.entries(THEME_ICONS).map(([id, spec]) => (
                            <option key={id} value={id}>
                              {spec.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </div>
              </>
            )}

            {activeTab === 'layout' && (
              <>
                <h3>Editor de Layout da ficha</h3>
                <div className="theme-studio__group">
                  <h4>Colunas das páginas</h4>
                  <div className="theme-field-grid">
                    <label className="theme-field">
                      <span>Colunas da Visão geral</span>
                      <select
                        data-theme-path="layout.overviewColumns"
                        value={draft.layout.overviewColumns}
                        onChange={e => updatePath('layout.overviewColumns', e.target.value)}
                      >
                        {OVERVIEW_COLUMNS.map(col => (
                          <option key={col} value={col}>
                            {col}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Colunas de Perícias</span>
                      <select
                        data-theme-path="layout.rulesColumns"
                        value={draft.layout.rulesColumns}
                        onChange={e => updatePath('layout.rulesColumns', e.target.value)}
                      >
                        {RULES_COLUMNS.map(col => (
                          <option key={col} value={col}>
                            {col}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="theme-field">
                      <span>Colunas de Equipamento</span>
                      <select
                        data-theme-path="layout.equipmentColumns"
                        value={draft.layout.equipmentColumns}
                        onChange={e => updatePath('layout.equipmentColumns', e.target.value)}
                      >
                        {EQUIPMENT_COLUMNS.map(col => (
                          <option key={col} value={col}>
                            {col}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                <div className="theme-studio__group">
                  <h4>Ordem, área e visibilidade (Visão geral)</h4>
                  <div className="layout-editor-list">
                    {draft.layout.overviewOrder.map((secId, index) => {
                      const meta = SECTION_META.get(secId);
                      if (!meta) return null;
                      const cfg = draft.layout.sectionPlacement[secId] || {
                        width: 'auto',
                        hidden: false,
                        collapsed: false,
                        area: 'auto'
                      };
                      const assignedGroup = draft.layout.visualGroups.find(g => g.sectionIds.includes(secId))?.id || '';
                      return (
                        <div
                          key={secId}
                          className="layout-editor-item"
                          draggable
                          onDragStart={() => setDragSectionId(secId)}
                          onDragOver={e => e.preventDefault()}
                          onDrop={() => {
                            if (dragSectionId) reorderSection('overviewOrder', dragSectionId, secId);
                            setDragSectionId(null);
                          }}
                        >
                          <div>
                            <strong>{meta.label}</strong>
                            {meta.mandatory && <small className="theme-preset-card__meta"> · Obrigatória</small>}
                          </div>
                          <div className="btn-row">
                            <button
                              type="button"
                              className="btn btn--ghost btn--xs"
                              data-layout-step={secId}
                              data-dir="-1"
                              disabled={index === 0}
                              onClick={() => stepSection('overviewOrder', secId, -1)}
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              className="btn btn--ghost btn--xs"
                              data-layout-step={secId}
                              data-dir="1"
                              disabled={index === draft.layout.overviewOrder.length - 1}
                              onClick={() => stepSection('overviewOrder', secId, 1)}
                            >
                              ↓
                            </button>
                            <select
                              aria-label={`Área de ${meta.label}`}
                              value={cfg.area}
                              onChange={e => {
                                const next = structuredClone(draft);
                                if (next.origin === 'builtin') next.origin = 'custom';
                                next.layout.sectionPlacement[secId] = {
                                  ...cfg,
                                  area: e.target.value as typeof cfg.area
                                };
                                applyDraft(next);
                              }}
                            >
                              <option value="auto">Auto</option>
                              <option value="top">Topo</option>
                              <option value="left">Esquerda</option>
                              <option value="right">Direita</option>
                              <option value="bottom">Base</option>
                            </select>
                            <select
                              aria-label={`Largura de ${meta.label}`}
                              value={cfg.width}
                              onChange={e => {
                                const next = structuredClone(draft);
                                if (next.origin === 'builtin') next.origin = 'custom';
                                next.layout.sectionPlacement[secId] = {
                                  ...cfg,
                                  width: e.target.value as typeof cfg.width
                                };
                                applyDraft(next);
                              }}
                            >
                              <option value="auto">Largura auto</option>
                              <option value="full">Largura total</option>
                              <option value="half">Meia largura</option>
                            </select>
                            {draft.layout.visualGroups.length > 0 && (
                              <select
                                data-placement-group={secId}
                                aria-label={`Grupo visual de ${meta.label}`}
                                value={assignedGroup}
                                onChange={e => {
                                  const targetGroupId = e.target.value;
                                  const next = structuredClone(draft);
                                  if (next.origin === 'builtin') next.origin = 'custom';
                                  for (const g of next.layout.visualGroups) {
                                    g.sectionIds = g.sectionIds.filter(id => id !== secId);
                                  }
                                  if (targetGroupId) {
                                    const target = next.layout.visualGroups.find(g => g.id === targetGroupId);
                                    if (target) target.sectionIds.push(secId);
                                  }
                                  applyDraft(next);
                                }}
                              >
                                <option value="">Sem grupo</option>
                                {draft.layout.visualGroups.map(g => (
                                  <option key={g.id} value={g.id}>
                                    {g.title}
                                  </option>
                                ))}
                              </select>
                            )}
                            {!meta.mandatory && (
                              <label>
                                <input
                                  type="checkbox"
                                  data-placement-hidden={secId}
                                  checked={cfg.hidden}
                                  onChange={e => {
                                    const next = structuredClone(draft);
                                    if (next.origin === 'builtin') next.origin = 'custom';
                                    next.layout.sectionPlacement[secId] = { ...cfg, hidden: e.target.checked };
                                    applyDraft(next);
                                  }}
                                />{' '}
                                Ocultar
                              </label>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="theme-studio__group">
                  <h4>Agrupamentos visuais</h4>
                  <div className="theme-share-box">
                    <input
                      id="visual-group-new-title"
                      type="text"
                      maxLength={80}
                      placeholder="Nome do novo grupo visual"
                      value={newGroupTitle}
                      onChange={e => setNewGroupTitle(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      id="visual-group-add"
                      onClick={() => {
                        const title = newGroupTitle.trim();
                        if (!title) return;
                        const next = structuredClone(draft);
                        if (next.origin === 'builtin') next.origin = 'custom';
                        next.layout.visualGroups.push({
                          id: uid('vgrp'),
                          title,
                          collapsed: false,
                          sectionIds: []
                        });
                        setNewGroupTitle('');
                        applyDraft(next, { message: `Grupo visual “${title}” criado.` });
                      }}
                    >
                      + Criar grupo
                    </button>
                  </div>

                  {draft.layout.visualGroups.length > 0 && (
                    <div className="layout-editor-list" style={{ marginTop: 8 }}>
                      {draft.layout.visualGroups.map(group => (
                        <div className="layout-editor-item" key={group.id}>
                          <input
                            type="text"
                            maxLength={80}
                            value={group.title}
                            onChange={e => {
                              const next = structuredClone(draft);
                              const g = next.layout.visualGroups.find(item => item.id === group.id);
                              if (g) g.title = e.target.value;
                              applyDraft(next);
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn--ghost btn--xs"
                            onClick={() => {
                              const next = structuredClone(draft);
                              next.layout.visualGroups = next.layout.visualGroups.filter(item => item.id !== group.id);
                              applyDraft(next);
                            }}
                          >
                            Remover grupo
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <aside className="theme-studio__preview-pane" aria-label="Pré-visualização em tempo real">
            <div className="theme-field">
              <span>Nome do tema</span>
              <input
                id="theme-draft-name"
                type="text"
                maxLength={80}
                placeholder="Meu tema personalizado"
                value={draft.name}
                onChange={e => {
                  const next = structuredClone(draft);
                  next.name = e.target.value;
                  setDraft(next);
                  setDirty(true);
                }}
              />
            </div>
            <div className="theme-field">
              <span>Descrição opcional</span>
              <textarea
                id="theme-draft-description"
                rows={2}
                maxLength={300}
                placeholder="Notas sobre o estilo visual ou sistema"
                value={draft.description}
                onChange={e => {
                  const next = structuredClone(draft);
                  next.description = e.target.value;
                  setDraft(next);
                  setDirty(true);
                }}
              />
            </div>

            <div className="theme-preview-stage" id="theme-preview-stage">
              <div className="theme-preview-card">
                <div className="theme-preview-card__title" id="preview-heading">
                  Prévia da ficha
                </div>
                <div className="theme-preview-card__text">
                  As alterações são aplicadas ao vivo na ficha e refletidas aqui.
                </div>
              </div>
              <div className="theme-preview-attrs">
                <div className="attr-tile">
                  <div className="attr-tile__label">FOR</div>
                  <div className="attr-tile__score">16</div>
                  <span className="attr-tile__mod">+3</span>
                </div>
                <div className="attr-tile">
                  <div className="attr-tile__label">DES</div>
                  <div className="attr-tile__score">14</div>
                  <span className="attr-tile__mod">+2</span>
                </div>
              </div>
              <div className="resource resource--hp">
                <div className="resource__head">
                  <span className="resource__name">HP</span>
                  <span className="mono">24 / 30</span>
                </div>
                <div className="resource__track">
                  <div className="resource__fill" style={{ width: '80%' }} />
                </div>
              </div>
              <div className="btn-row">
                <button type="button" className="btn btn--primary btn--sm">
                  Ação principal
                </button>
                <button type="button" className="btn btn--ghost btn--sm">
                  Secundária
                </button>
              </div>
            </div>
          </aside>
        </div>

        <footer className="theme-studio__footer">
          <p
            className={`theme-studio__status ${status.kind === 'error' ? 'rule-errors' : ''}`}
            id="theme-studio-status"
            role="status"
            aria-live="polite"
          >
            {status.text}
          </p>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn--ghost"
              id="theme-studio-cancel"
              disabled={saving}
              onClick={handleCancel}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              id="theme-studio-save-copy"
              disabled={saving}
              onClick={() => void handleSave(true)}
            >
              Salvar como novo
            </button>
            <button
              type="button"
              className="btn btn--primary"
              id="theme-studio-save"
              disabled={saving}
              onClick={() => void handleSave(false)}
            >
              Salvar tema
            </button>
          </div>
        </footer>
      </div>
      )}
    </dialog>
  );
};
