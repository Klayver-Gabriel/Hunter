import React from 'react';
import {
  uid,
  type EquipmentRegion,
  type EquipmentUnlockMode
} from '@cheets/core';

interface EquipmentRegionsEditorProps {
  regions: EquipmentRegion[];
  onChange: (next: EquipmentRegion[]) => void;
  levelLabel?: string;
  isSteppedLevel?: boolean;
  supportsMastery?: boolean;
  disabled?: boolean;
}

const STARTER_TEMPLATES: ReadonlyArray<{
  icon: string;
  title: string;
  subtitle: string;
  region: () => EquipmentRegion;
}> = [
  {
    icon: '📜',
    title: 'Descrição',
    subtitle: 'História, aparência ou notas',
    region: () => ({
      id: uid('reg'),
      title: 'Descrição',
      content: '',
      unlock: { mode: 'always' }
    })
  },
  {
    icon: '◈',
    title: 'Modificações',
    subtitle: 'Lista mods anexados ao item',
    region: () => ({
      id: uid('reg'),
      title: 'Modificações',
      content: '',
      showAttachedModifications: true,
      unlock: { mode: 'always' }
    })
  },
  {
    icon: '✦',
    title: 'Efeitos',
    subtitle: 'Passivas, maldições ou bônus',
    region: () => ({
      id: uid('reg'),
      title: 'Efeitos',
      content: '',
      unlock: { mode: 'always' }
    })
  },
  {
    icon: '▲',
    title: 'Progressão',
    subtitle: 'Desbloqueia por nível ou marco',
    region: () => ({
      id: uid('reg'),
      title: 'Habilidade Especial',
      content: '',
      unlock: { mode: 'character_level', threshold: 5, requirementLabel: '' }
    })
  }
];

export const EquipmentRegionsEditor: React.FC<EquipmentRegionsEditorProps> = ({
  regions,
  onChange,
  levelLabel = 'Nível',
  isSteppedLevel = false,
  supportsMastery = true,
  disabled = false
}) => {
  const updateRegion = (index: number, patch: Partial<EquipmentRegion>) => {
    onChange(regions.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const updateUnlock = (index: number, patch: Partial<EquipmentRegion['unlock']>) => {
    onChange(
      regions.map((r, i) =>
        i === index ? { ...r, unlock: { ...r.unlock, ...patch } } : r
      )
    );
  };

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= regions.length) return;
    const next = [...regions];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item!);
    onChange(next);
  };

  return (
    <div className="regions-editor">
      <div className="regions-editor__head">
        <div className="regions-editor__intro">
          <strong>Áreas personalizadas do equipamento</strong>
          <small>
            Monte apenas os blocos que fazem sentido para o seu sistema — sempre visíveis ou
            desbloqueados por {levelLabel.toLowerCase()}, etapa ou requisito.
          </small>
        </div>

        {regions.length > 0 && (
          <div className="regions-editor__quick-pills">
            {STARTER_TEMPLATES.map(tpl => (
              <button
                key={tpl.title}
                type="button"
                className="regions-pill-btn"
                disabled={disabled || regions.length >= 24}
                onClick={() => onChange([...regions, tpl.region()])}
              >
                <span aria-hidden="true">{tpl.icon}</span>
                <span>+ {tpl.title}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {regions.length === 0 ? (
        <div className="regions-empty-zone">
          <p className="regions-empty-zone__title">Escolha um modelo rápido para começar</p>
          <div className="regions-starter-grid">
            {STARTER_TEMPLATES.map(tpl => (
              <button
                key={tpl.title}
                type="button"
                className="regions-starter-card"
                disabled={disabled}
                onClick={() => onChange([...regions, tpl.region()])}
              >
                <span className="regions-starter-card__icon" aria-hidden="true">
                  {tpl.icon}
                </span>
                <span className="regions-starter-card__text">
                  <strong>+ {tpl.title}</strong>
                  <small>{tpl.subtitle}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="regions-editor__list">
          {regions.map((region, index) => (
            <div
              key={region.id}
              className={`region-editor-card${region.hidden ? ' is-hidden' : ''}`}
              data-region-id={region.id}
            >
              <div className="region-editor-card__top">
                <label className="region-editor-card__title">
                  Nome da área
                  <input
                    type="text"
                    maxLength={80}
                    required
                    disabled={disabled}
                    value={region.title}
                    placeholder="Ex.: Descrição, Modificações, Maestria, Efeitos"
                    onChange={e => updateRegion(index, { title: e.target.value })}
                  />
                </label>

                <div className="region-editor-card__actions">
                  <button
                    type="button"
                    className="btn btn--ghost btn--xs"
                    aria-label={`Subir região ${region.title}`}
                    title="Mover para cima"
                    disabled={disabled || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--xs"
                    aria-label={`Descer região ${region.title}`}
                    title="Mover para baixo"
                    disabled={disabled || index === regions.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--xs"
                    disabled={disabled}
                    onClick={() => updateRegion(index, { hidden: !region.hidden })}
                  >
                    {region.hidden ? 'Mostrar' : 'Ocultar'}
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--xs region-btn-remove"
                    disabled={disabled}
                    onClick={() => onChange(regions.filter((_, i) => i !== index))}
                  >
                    Remover
                  </button>
                </div>
              </div>

              <label className="region-editor-card__content">
                Conteúdo
                <textarea
                  rows={2}
                  maxLength={4000}
                  disabled={disabled}
                  placeholder="Propriedades, habilidades, anotações ou efeitos..."
                  value={region.content}
                  onChange={e => updateRegion(index, { content: e.target.value })}
                />
              </label>

              <div className="region-editor-card__unlock-row">
                <label>
                  Quando exibir
                  <select
                    disabled={disabled}
                    value={region.unlock.mode}
                    onChange={e => {
                      const nextMode = e.target.value as EquipmentUnlockMode;
                      updateUnlock(index, {
                        mode: nextMode,
                        ...(nextMode === 'character_level' ||
                        nextMode === 'mastery_level' ||
                        nextMode === 'stage'
                          ? { threshold: region.unlock.threshold ?? 1 }
                          : {})
                      });
                    }}
                  >
                    <option value="always">Sempre visível</option>
                    <option value="character_level">Por {levelLabel} do personagem</option>
                    {supportsMastery && (
                      <option value="mastery_level">Por nível de maestria</option>
                    )}
                    <option value="stage">Por etapa do equipamento</option>
                    <option value="requirement">Por requisito manual</option>
                  </select>
                </label>

                {(region.unlock.mode === 'character_level' ||
                  region.unlock.mode === 'mastery_level' ||
                  region.unlock.mode === 'stage') && (
                  <label className="region-unlock-num">
                    Mínimo
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      step={1}
                      disabled={disabled}
                      value={region.unlock.threshold ?? 1}
                      onChange={e => updateUnlock(index, { threshold: Number(e.target.value) || 0 })}
                    />
                  </label>
                )}

                {region.unlock.mode !== 'always' && (
                  <label>
                    Rótulo (opcional)
                    <input
                      type="text"
                      maxLength={160}
                      disabled={disabled}
                      placeholder="Ex.: NEX 50%, Patente Oficial"
                      value={region.unlock.requirementLabel || ''}
                      onChange={e => updateUnlock(index, { requirementLabel: e.target.value })}
                    />
                  </label>
                )}
              </div>

              <div className="region-editor-card__toggles">
                <label className="component-checkbox">
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={Boolean(region.showAttachedModifications)}
                    onChange={e =>
                      updateRegion(index, { showAttachedModifications: e.target.checked })
                    }
                  />
                  Mostrar modificações anexadas aqui
                </label>

                {region.unlock.mode === 'character_level' && isSteppedLevel && (
                  <label className="component-checkbox">
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={Boolean(region.unlock.useRawLevel)}
                      onChange={e => updateUnlock(index, { useRawLevel: e.target.checked })}
                    />
                    Usar valor bruto ({levelLabel})
                  </label>
                )}

                {(region.unlock.mode === 'requirement' || region.unlock.mode === 'stage') && (
                  <label className="component-checkbox">
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={Boolean(region.unlock.unlocked)}
                      onChange={e => updateUnlock(index, { unlocked: e.target.checked })}
                    />
                    Desbloqueado
                  </label>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
