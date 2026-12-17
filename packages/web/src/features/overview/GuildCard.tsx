import React from 'react';
import { computeEffectiveLevel, displayName, resolveLevelingConfig } from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { EditableField } from '../../components/common/EditableField.js';
import { ComponentRemoveButton } from '../../components/common/CalculableLabel.js';

const RANK_COLOR_VAR: Record<string, string> = {
  'Low Rank': '--rank-low',
  'High Rank': '--rank-high',
  'Master Rank': '--rank-master',
  'Monster Hunter': '--rank-mhunter'
};

export const GuildCard: React.FC<{ layoutAttrs?: Record<string, string | undefined> }> = ({ layoutAttrs }) => {
  const { document: doc, store, readOnly, setPortraitEditorOpen } = useApp();
  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const info = c.info;
  const hidden = (id: string) => Boolean(appearance.components[id]?.hidden);

  const label = (id: string, fallback: string) => displayName(c, appearance, id, fallback);
  const commitField = (path: string, value: string | number) => {
    if (readOnly) return;
    store.dispatch('setField', { path, value });
  };

  const leveling = resolveLevelingConfig(c.calculations.leveling);
  const effectiveLevel = computeEffectiveLevel(info.level, c.calculations.leveling);
  const levelLabel = label('field:info.level', leveling.label);
  const rank = info.guildRank || 'Low Rank';
  const rankVar = RANK_COLOR_VAR[rank] || '--rank-low';
  const photo = info.photo || '';

  const levelFieldHidden = leveling.mode === 'none' || hidden('field:info.level');
  const rankFieldHidden = !leveling.showRank || hidden('field:info.guildRank');
  const sealHidden =
    !leveling.showSeal ||
    leveling.mode === 'none' ||
    hidden('badge:guild-seal') ||
    (levelFieldHidden && rankFieldHidden);

  const bylineFields = [
    { key: 'info.class', id: 'field:info.class', fallback: 'Classe', value: info.class },
    { key: 'info.subclass', id: 'field:info.subclass', fallback: 'Subclasse', value: info.subclass },
    { key: 'info.race', id: 'field:info.race', fallback: 'Raça', value: info.race },
    { key: 'info.background', id: 'field:info.background', fallback: 'Antecedente', value: info.background },
    { key: 'info.alignment', id: 'field:info.alignment', fallback: 'Alinhamento', value: info.alignment }
  ];
  const bylineVisibleCount = bylineFields.filter(f => !hidden(f.id)).length;
  const metaVisibleCount = [
    !hidden('field:info.xp'),
    !levelFieldHidden,
    !hidden('field:info.guildName'),
    !rankFieldHidden
  ].filter(Boolean).length;

  return (
    <header
      className={`guild-card${sealHidden ? ' guild-card--no-seal' : ''}`}
      id="guild-card"
      data-layout-section="guild-card"
      {...layoutAttrs}
    >
      <span className="rivet tl" />
      <span className="rivet tr" />
      <span className="rivet bl" />
      <span className="rivet br" />

      <div className="guild-card__identity">
        <div className="guild-card__name-row">
          <EditableField
            as="h1"
            className="guild-card__name field-input"
            fieldPath="info.name"
            ariaLabel="Nome do Caçador"
            value={info.name}
            placeholder="Nome do Caçador"
            readOnly={readOnly}
            onCommit={val => commitField('info.name', val)}
          />
        </div>

        <div
          className="guild-card__byline"
          data-component-empty={bylineVisibleCount === 0 ? '' : undefined}
          data-component-count={bylineVisibleCount}
        >
          {bylineFields.map(field => {
            const text = label(field.id, field.fallback);
            return (
              <span
                key={field.id}
                className="field removable-component component-removal-leaf"
                data-component-hidden={hidden(field.id) ? '' : undefined}
              >
                <label data-component-label={field.id}>{text}</label>
                <EditableField
                  fieldPath={field.key}
                  ariaLabel={text}
                  value={field.value}
                  placeholder="—"
                  readOnly={readOnly}
                  onCommit={val => commitField(field.key, val)}
                />
                <ComponentRemoveButton componentId={field.id} fallback={field.fallback} />
              </span>
            );
          })}
        </div>

        <div
          className="guild-card__meta-row"
          data-component-empty={metaVisibleCount === 0 ? '' : undefined}
          data-component-count={metaVisibleCount}
        >
          <span
            className="field removable-component component-removal-leaf"
            data-component-hidden={hidden('field:info.xp') ? '' : undefined}
          >
            <label data-component-label="field:info.xp">{label('field:info.xp', 'XP')}</label>
            <input
              className="field-input mono"
              type="number"
              min={0}
              data-field="info.xp"
              aria-label={label('field:info.xp', 'XP')}
              readOnly={readOnly}
              value={info.xp}
              style={{ width: 70 }}
              onChange={e => commitField('info.xp', Number(e.target.value) || 0)}
            />
            <ComponentRemoveButton componentId="field:info.xp" fallback="XP" />
          </span>

          <span
            className="field removable-component component-removal-leaf"
            data-component-hidden={levelFieldHidden ? '' : undefined}
          >
            <label data-component-label="field:info.level">{levelLabel}</label>
            <span className="guild-card__level-input-wrap">
              <input
                className="field-input mono"
                type="number"
                min={leveling.minValue}
                max={leveling.maxValue}
                step={leveling.step}
                data-field="info.level"
                aria-label={levelLabel}
                readOnly={readOnly}
                value={info.level}
                style={{ width: leveling.maxValue >= 100 ? 64 : 52 }}
                onChange={e => commitField('info.level', Number(e.target.value) || 0)}
              />
              {leveling.unit && <span className="guild-card__level-unit mono">{leveling.unit}</span>}
              {leveling.mode === 'stepped' && (
                <span
                  className="guild-card__effective-level mono"
                  title={`Nível de progressão: ${effectiveLevel} (sobe 1 a cada ${leveling.step}${leveling.unit})`}
                >
                  Nv. {effectiveLevel}
                </span>
              )}
            </span>
            <ComponentRemoveButton componentId="field:info.level" fallback={leveling.label} />
          </span>

          <span
            className="field removable-component component-removal-leaf"
            data-component-hidden={hidden('field:info.guildName') ? '' : undefined}
          >
            <label data-component-label="field:info.guildName">{label('field:info.guildName', 'Guilda')}</label>
            <EditableField
              fieldPath="info.guildName"
              ariaLabel={label('field:info.guildName', 'Guilda')}
              value={info.guildName}
              placeholder="Sem Guilda"
              readOnly={readOnly}
              onCommit={val => commitField('info.guildName', val)}
            />
            <ComponentRemoveButton componentId="field:info.guildName" fallback="Guilda" />
          </span>

          <span
            className="field removable-component component-removal-leaf"
            data-component-hidden={rankFieldHidden ? '' : undefined}
          >
            <label data-component-label="field:info.guildRank">{label('field:info.guildRank', 'Rank')}</label>
            <select
              className="field-input select-like mono"
              data-field="info.guildRank"
              aria-label={label('field:info.guildRank', 'Rank')}
              disabled={readOnly}
              value={rank}
              onChange={e => commitField('info.guildRank', e.target.value)}
            >
              <option value="Low Rank">Low Rank</option>
              <option value="High Rank">High Rank</option>
              <option value="Master Rank">Master Rank</option>
              <option value="Monster Hunter">Monster Hunter</option>
            </select>
            <ComponentRemoveButton componentId="field:info.guildRank" fallback="Rank" />
          </span>
        </div>
      </div>

      <div className="guild-card__portrait">
        <button
          type="button"
          className="guild-card__portrait-trigger"
          id="btn-character-photo"
          aria-haspopup="dialog"
          aria-controls="character-photo-editor"
          aria-label={photo ? 'Editar foto do personagem' : 'Adicionar foto do personagem'}
          disabled={readOnly}
          style={
            {
              '--portrait-width': `${info.photoWidth}px`,
              '--portrait-height': `${info.photoHeight}px`,
              '--portrait-x': `${info.photoX}%`,
              '--portrait-y': `${info.photoY}%`,
              '--portrait-zoom': `${info.photoZoom / 100}`
            } as React.CSSProperties
          }
          onClick={() => setPortraitEditorOpen(true)}
        >
          <img
            id="character-photo"
            src={photo || undefined}
            alt={photo ? `Retrato de ${info.name || 'personagem'}` : ''}
            hidden={!photo}
          />
          <span id="character-photo-placeholder" hidden={Boolean(photo)}>
            Adicionar
            <br />
            foto
          </span>
          <span className="guild-card__portrait-edit" aria-hidden="true">
            ✎
          </span>
        </button>
      </div>

      <div
        className="guild-seal removable-component component-removal-leaf"
        id="guild-seal"
        data-component-hidden={sealHidden ? '' : undefined}
        style={{ '--rank-color': `var(${rankVar})` } as React.CSSProperties}
      >
        <div className="guild-seal__ring" />
        <div className="guild-seal__core">
          {!levelFieldHidden && (
            <>
              <span className="guild-seal__level" id="seal-level">
                {info.level ?? leveling.startValue}
                {leveling.unit}
              </span>
              <span className="guild-seal__level-label">{levelLabel}</span>
            </>
          )}
          {!rankFieldHidden ? (
            <span className="guild-seal__rank" id="seal-rank">
              {rank}
            </span>
          ) : leveling.mode === 'stepped' ? (
            <span className="guild-seal__tier" id="seal-tier">
              Nv. {effectiveLevel}
            </span>
          ) : null}
        </div>
        <ComponentRemoveButton componentId="badge:guild-seal" fallback="Brasão de Nível e Rank" />
      </div>
    </header>
  );
};
