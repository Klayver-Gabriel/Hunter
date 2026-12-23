import React, { useState } from 'react';
import {
  SKILLS,
  allSkills,
  attackBreakdown,
  characterLevel,
  damageBreakdown,
  describeCriticalDamageEffect,
  displayName,
  equippedWeapon,
  evaluateEquipmentRegionUnlock,
  masteryState,
  parseUnlocks,
  resolveLevelingConfig,
  resolveUniqueModifications,
  resolveWeaponRollPlan,
  signed
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { CalculableLabel, ComponentRemoveButton } from '../../components/common/CalculableLabel.js';
import { ExpandableText } from '../../components/common/ExpandableText.js';
import { ThemeSectionIcon } from '../../components/common/ThemeSectionIcon.js';
import { WeaponConfigDialog, type EquipmentEditorTarget } from './WeaponConfigDialog.js';

export const ArmoryPage: React.FC = () => {
  const { activePage, readOnly, document: doc, store, rollTarget } = useApp();
  const [editorTarget, setEditorTarget] = useState<EquipmentEditorTarget | null>(null);
  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const isHidden = (id: string) => Boolean(appearance.components[id]?.hidden);
  const label = (id: string, fallback: string) => displayName(c, appearance, id, fallback);

  const weapon = equippedWeapon(c);
  const attack = weapon ? attackBreakdown(c, weapon) : null;
  const damage = weapon ? damageBreakdown(c, weapon) : null;
  const attackPlan = weapon ? resolveWeaponRollPlan(c, weapon, 'attack', appearance) : null;
  const damagePlan = weapon ? resolveWeaponRollPlan(c, weapon, 'damage', appearance) : null;
  const critDamagePlan = weapon
    ? resolveWeaponRollPlan(c, weapon, 'damage_crit', appearance)
    : null;
  const critEffectSummary = weapon
    ? describeCriticalDamageEffect(weapon.damageRoll?.criticalEffect)
    : '2× dados';

  const attachedWeaponMods = weapon
    ? resolveUniqueModifications(c.modifications, [`weapon:${weapon.id}`], { includeInactive: true })
    : [];

  const mState = weapon ? masteryState(c, weapon) : null;
  const progress = mState
    ? Math.max(0, Math.min(100, ((Number(mState.xp) || 0) / Math.max(1, Number(mState.xpToNext) || 100)) * 100))
    : 0;
  const unlocks = weapon ? parseUnlocks(weapon, [...SKILLS, ...allSkills(c)]) : [];

  const leveling = resolveLevelingConfig(c.calculations.leveling);
  const unlockCtx = {
    effectiveLevel: characterLevel(c),
    rawLevel: Number(c.info.level) || 1,
    levelLabel: displayName(c, appearance, 'field:info.level', leveling.label),
    levelUnit: leveling.unit,
    masteryLevel: mState?.level ?? 1,
    equipmentStage: weapon?.equipmentStage ?? 0
  };

  const customRegions = weapon?.regions?.filter(r => !r.hidden) || [];
  const showClassicMastery = Boolean(
    weapon &&
      weapon.showMastery !== false &&
      (weapon.showMastery === true || weapon.masteryUnlocks.trim().length > 0)
  );

  const visibleAttacks =
    (isHidden('attack:bonus') ? 0 : 1) + (isHidden('attack:damage') ? 0 : 1);

  return (
    <div
      className="sheet-page"
      id="page-armory"
      data-sheet-page="armory"
      hidden={activePage !== 'armory'}
    >
      <section
        className="panel codex-section removable-component"
        id="armory"
        aria-label={label('section:armory', 'Ataques')}
        data-component-hidden={isHidden('section:armory') ? '' : undefined}
      >
        <div className="panel__header">
          <div>
            <h2 className="panel__title" data-component-label="section:armory">
              <ThemeSectionIcon category="weapons" />
              {label('section:armory', 'Ataques')}
            </h2>
          </div>
          {weapon && (
            <div className="btn-row">
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                id="btn-weapon-config"
                onClick={() => setEditorTarget({ kind: 'weapon', item: weapon, initialTab: 'rolls' })}
              >
                {readOnly ? 'Ver detalhes' : 'Configurar rolagens & regiões'}
              </button>
            </div>
          )}
        </div>

        <div id="attack-panel">
          <div className="toolbar-row">
            <label
              className="removable-component component-removal-leaf"
              data-component-hidden={isHidden('weapon:equipped') ? '' : undefined}
            >
              <span data-component-label="weapon:equipped">
                {label('weapon:equipped', 'Arma equipada')}
              </span>{' '}
              <select
                id="equipped-weapon-select"
                disabled={readOnly}
                value={weapon?.id || ''}
                onChange={e => store.dispatch('equipWeapon', { id: e.target.value })}
              >
                <option value="">Nenhuma</option>
                {(c.library.weapons || []).map(item => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
              <ComponentRemoveButton componentId="weapon:equipped" fallback="Arma equipada" />
            </label>
          </div>

          {!weapon || !attack || !damage ? (
            <div className="empty-hint">Crie ou equipe uma arma na Biblioteca da Guilda.</div>
          ) : (
            <>
              <article className="weapon-summary" data-attack-count={visibleAttacks}>
                <div className="weapon-summary__icon">
                  {weapon.photo ? (
                    <img className="equipment-photo" src={weapon.photo} alt={`Foto de ${weapon.name}`} />
                  ) : (
                    weapon.icon || '⚔'
                  )}
                </div>
                <div className="weapon-summary__identity">
                  <span>{label('weapon:equipped', 'Arma equipada')}</span>
                  <h3>{weapon.name}</h3>
                  <small>
                    {weapon.dndElement || 'Sem elemento'} · Crítico {Number(weapon.critMin) || 20}–20
                  </small>
                  {weapon.description && (
                    <ExpandableText
                      text={weapon.description}
                      maxLines={2}
                      className="weapon-summary__desc"
                    />
                  )}
                </div>
                <div
                  className="attack-result removable-component component-removal-leaf"
                  data-component-hidden={isHidden('attack:bonus') ? '' : undefined}
                >
                  <CalculableLabel componentId="attack:bonus" fallback="Ataque" as="span" />
                  <strong>{signed(attack.total)}</strong>
                  <small>
                    {attack.error
                      ? attack.error
                      : attack.configured
                        ? 'Cálculo personalizado'
                        : weapon.attackRoll?.skillKey
                          ? `${label(`skill:${weapon.attackRoll.skillKey}`, weapon.attackRoll.skillKey)} (${signed(attack.ability)}) · ${signed(attack.buffs)} mods/buffs · ${signed(attack.mastery)} maestria`
                          : `${signed(attack.ability)} ${label(`attribute:${weapon.attackRoll?.ability || weapon.ability || 'for'}`, String(weapon.attackRoll?.ability || weapon.ability || 'for').toUpperCase())} · ${signed(attack.proficiency)} ${label('indicator:proficiency', 'prof.')} · ${signed(attack.buffs)} buffs/mods · ${signed(attack.mastery)} maestria`}
                  </small>
                  {attackPlan?.canRoll && (
                    <button
                      type="button"
                      className="roll-trigger-btn weapon-roll-btn"
                      data-weapon-roll="attack"
                      aria-label={`Rolar ataque de ${weapon.name}: ${attackPlan.formula}`}
                      title={`Rolar Ataque (${attackPlan.formula})`}
                      onClick={() =>
                        rollTarget(`weapon:${weapon.id}:attack`, `Ataque · ${weapon.name}`)
                      }
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M12 2 21 7v10l-9 5-9-5V7Z" />
                        <path d="M12 2v20M3 7l9 5 9-5" />
                      </svg>
                      <span>Rolar Ataque ({attackPlan.formula})</span>
                    </button>
                  )}
                  <ComponentRemoveButton componentId="attack:bonus" fallback="Ataque" />
                </div>
                <div
                  className="attack-result removable-component component-removal-leaf"
                  data-component-hidden={isHidden('attack:damage') ? '' : undefined}
                >
                  <CalculableLabel componentId="attack:damage" fallback="Dano" as="span" />
                  <strong>{damage.expression}</strong>
                  <small>
                    {damage.error
                      ? damage.error
                      : damage.configured
                        ? `Bônus numérico personalizado: ${signed(damage.totalBonus)}`
                        : `${damage.dice} ${signed(damage.ability)} ${label(`attribute:${weapon.damageRoll?.ability || weapon.ability || 'for'}`, String(weapon.damageRoll?.ability || weapon.ability || 'for').toUpperCase())} ${signed(damage.buffs)} buffs/mods ${signed(damage.mastery)} maestria`}
                  </small>
                  {damagePlan?.canRoll && (
                    <div className="weapon-damage-roll-stack">
                      <button
                        type="button"
                        className="roll-trigger-btn weapon-roll-btn weapon-roll-btn--damage"
                        data-weapon-roll="damage"
                        aria-label={`Rolar dano de ${weapon.name}: ${damagePlan.formula}`}
                        title={`Rolar Dano (${damagePlan.formula})`}
                        onClick={() =>
                          rollTarget(`weapon:${weapon.id}:damage`, `Dano · ${weapon.name}`)
                        }
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M12 2 21 7v10l-9 5-9-5V7Z" />
                          <path d="M12 2v20M3 7l9 5 9-5" />
                        </svg>
                        <span>Rolar Dano ({damagePlan.formula})</span>
                      </button>
                      {critDamagePlan?.canRoll && (
                        <button
                          type="button"
                          className="weapon-roll-btn weapon-roll-btn--crit"
                          data-weapon-roll="damage_crit"
                          aria-label={`Rolar dano crítico de ${weapon.name} (${critEffectSummary}): ${critDamagePlan.formula}`}
                          title={`Rolar Dano Crítico (${critEffectSummary} → ${critDamagePlan.formula})`}
                          onClick={() =>
                            rollTarget(
                              `weapon:${weapon.id}:damage_crit`,
                              `Dano Crítico · ${weapon.name}`
                            )
                          }
                        >
                          <span aria-hidden="true">⚡</span>
                          <span>Crítico · {critEffectSummary}</span>
                          <code>{critDamagePlan.formula}</code>
                        </button>
                      )}
                    </div>
                  )}
                  <ComponentRemoveButton componentId="attack:damage" fallback="Dano" />
                </div>
              </article>

              {attachedWeaponMods.length > 0 && (
                <div className="attached-mods-strip" aria-label="Modificações anexadas à arma">
                  <small>Modificações nesta arma:</small>
                  <div className="attached-mods-strip__list">
                    {attachedWeaponMods.map(mod => (
                      <span
                        key={mod.id}
                        className={`mod-target-chip${mod.active ? '' : ' is-empty'}`}
                        title={mod.description || mod.source}
                      >
                        <strong>{mod.name}</strong> ({mod.source})
                        {mod.numericBonus !== 0 ? ` ${signed(mod.numericBonus)}` : ''}
                        {mod.diceExpression ? ` +${mod.diceExpression}` : ''}
                        {mod.applyMode === 'contextual' ? ' · Contextual' : ''}
                        {!mod.active ? ' · Inativa' : ''}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Customizable Equipment Regions */}
              {customRegions.length > 0 && (
                <div className="equipment-regions-block" id="weapon-custom-regions">
                  <div className="equipment-regions-block__head">
                    <h3 className="subsection-title">Detalhes &amp; Regiões da Arma</h3>
                    {!readOnly && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--xs"
                        onClick={() =>
                          setEditorTarget({ kind: 'weapon', item: weapon, initialTab: 'regions' })
                        }
                      >
                        Personalizar regiões
                      </button>
                    )}
                  </div>
                  <div className="equipment-regions-grid">
                    {customRegions.map(region => {
                      const status = evaluateEquipmentRegionUnlock(region, unlockCtx);
                      const canManualToggle =
                        !readOnly &&
                        (region.unlock.mode === 'requirement' || region.unlock.mode === 'stage');
                      return (
                        <article
                          key={region.id}
                          className={`equipment-region-card${status.unlocked ? ' is-unlocked' : ' is-locked'}`}
                          data-region-card={region.id}
                        >
                          <div className="equipment-region-card__head">
                            <h4>{region.title}</h4>
                            <div className="btn-row">
                              <span className={`region-status-badge${status.unlocked ? ' is-unlocked' : ''}`}>
                                {status.statusText}
                              </span>
                              {canManualToggle && (
                                <button
                                  type="button"
                                  className="btn btn--ghost btn--xs"
                                  onClick={() =>
                                    store.dispatch('toggleEquipmentRegionUnlock', {
                                      kind: 'weapon',
                                      id: weapon.id,
                                      regionId: region.id
                                    })
                                  }
                                >
                                  {status.unlocked ? 'Bloquear' : 'Desbloquear'}
                                </button>
                              )}
                            </div>
                          </div>

                          {status.unlocked ? (
                            <>
                              {region.content && (
                                <ExpandableText
                                  text={region.content}
                                  maxLines={4}
                                  className="equipment-region-card__content"
                                />
                              )}
                              {region.showAttachedModifications && (
                                <div className="equipment-region-card__mods">
                                  {attachedWeaponMods.length === 0 ? (
                                    <small className="roll-config-editor__hint">
                                      Nenhuma modificação anexada a esta arma.
                                    </small>
                                  ) : (
                                    attachedWeaponMods.map(mod => (
                                      <div key={mod.id} className="region-mod-line">
                                        <strong>{mod.name}</strong> ({mod.source})
                                        {mod.numericBonus !== 0 ? ` · ${signed(mod.numericBonus)}` : ''}
                                        {mod.diceExpression ? ` · +${mod.diceExpression}` : ''}
                                        {mod.description ? ` — ${mod.description}` : ''}
                                      </div>
                                    ))
                                  )}
                                </div>
                              )}
                            </>
                          ) : (
                            <p className="equipment-region-card__locked-hint">
                              Conteúdo bloqueado até atender ao requisito: {status.statusText}.
                            </p>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {showClassicMastery && (
          <div
            className="mastery-section removable-component"
            data-component-hidden={isHidden('subsection:mastery') ? '' : undefined}
          >
            <h3 className="subsection-title" data-component-label="subsection:mastery">
              {label('subsection:mastery', 'Maestria da arma')}
            </h3>
            <div id="mastery-panel">
              {!weapon || !mState ? (
                <div className="empty-hint">Equipe uma arma para acompanhar sua maestria.</div>
              ) : (
                <div className="mastery-card">
                  <div className="mastery-card__head">
                    <div>
                      <span>{label('subsection:mastery', 'Maestria da arma')}</span>
                      <h3>{weapon.name}</h3>
                    </div>
                    <strong>Lv {Number(mState.level) || 1}</strong>
                  </div>
                  <div className="mastery-track">
                    <span style={{ width: `${progress}%` }} />
                  </div>
                  <div className="mastery-controls">
                    <label
                      className="removable-component component-removal-leaf"
                      data-component-hidden={isHidden('mastery:level') ? '' : undefined}
                    >
                      <span data-component-label="mastery:level">{label('mastery:level', 'Nível')}</span>{' '}
                      <input
                        type="number"
                        min={1}
                        max={20}
                        data-mastery="level"
                        readOnly={readOnly}
                        value={Number(mState.level) || 1}
                        onChange={e =>
                          store.dispatch('setMastery', { id: weapon.id, key: 'level', value: e.target.value })
                        }
                      />
                      <ComponentRemoveButton componentId="mastery:level" fallback="Nível" />
                    </label>
                    <label
                      className="removable-component component-removal-leaf"
                      data-component-hidden={isHidden('mastery:xp') ? '' : undefined}
                    >
                      <span data-component-label="mastery:xp">{label('mastery:xp', 'XP')}</span>{' '}
                      <input
                        type="number"
                        min={0}
                        data-mastery="xp"
                        readOnly={readOnly}
                        value={Number(mState.xp) || 0}
                        onChange={e =>
                          store.dispatch('setMastery', { id: weapon.id, key: 'xp', value: e.target.value })
                        }
                      />
                      <ComponentRemoveButton componentId="mastery:xp" fallback="XP" />
                    </label>
                    <label
                      className="removable-component component-removal-leaf"
                      data-component-hidden={isHidden('mastery:xpToNext') ? '' : undefined}
                    >
                      <span data-component-label="mastery:xpToNext">
                        {label('mastery:xpToNext', 'Próximo')}
                      </span>{' '}
                      <input
                        type="number"
                        min={1}
                        data-mastery="xpToNext"
                        readOnly={readOnly}
                        value={Number(mState.xpToNext) || 100}
                        onChange={e =>
                          store.dispatch('setMastery', { id: weapon.id, key: 'xpToNext', value: e.target.value })
                        }
                      />
                      <ComponentRemoveButton componentId="mastery:xpToNext" fallback="Próximo" />
                    </label>
                  </div>
                  <div className="unlock-list">
                    {unlocks.length === 0 ? (
                      <div className="empty-hint">Sem técnicas cadastradas.</div>
                    ) : (
                      unlocks.map((unlock, idx) => {
                        const parts: string[] = [];
                        if (unlock.effects.attack) parts.push(`${label('attack:bonus', 'Ataque')} ${signed(unlock.effects.attack)}`);
                        if (unlock.effects.damage) parts.push(`${label('attack:damage', 'Dano')} ${signed(unlock.effects.damage)}`);
                        if (unlock.effects.initiative) parts.push(`${label('metric:initiative', 'Iniciativa')} ${signed(unlock.effects.initiative)}`);
                        for (const [k, v] of Object.entries(unlock.effects.skills)) {
                          const sName = allSkills(c).find(s => s.key === k)?.name || k;
                          parts.push(`${label(`skill:${k}`, sName)} ${signed(v)}`);
                        }
                        return (
                          <div
                            key={idx}
                            className={`unlock ${unlock.level <= mState.level ? 'is-unlocked' : ''}`}
                          >
                            <span>Lv {unlock.level}</span>
                            <strong>{unlock.name}</strong>
                            <small>{parts.join(' · ') || unlock.description}</small>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
            <ComponentRemoveButton componentId="subsection:mastery" fallback="Maestria da arma" />
          </div>
        )}
        <ComponentRemoveButton componentId="section:armory" fallback="Ataques" />
      </section>

      <WeaponConfigDialog target={editorTarget} onClose={() => setEditorTarget(null)} />
    </div>
  );
};
