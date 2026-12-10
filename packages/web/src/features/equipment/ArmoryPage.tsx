import React from 'react';
import {
  SKILLS,
  allSkills,
  attackBreakdown,
  damageBreakdown,
  displayName,
  equippedWeapon,
  masteryState,
  parseUnlocks,
  signed
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { CalculableLabel, ComponentRemoveButton } from '../../components/common/CalculableLabel.js';
import { ThemeSectionIcon } from '../../components/common/ThemeSectionIcon.js';

export const ArmoryPage: React.FC = () => {
  const { activePage, readOnly, document: doc, store } = useApp();
  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const isHidden = (id: string) => Boolean(appearance.components[id]?.hidden);
  const label = (id: string, fallback: string) => displayName(c, appearance, id, fallback);

  const weapon = equippedWeapon(c);
  const attack = weapon ? attackBreakdown(c, weapon) : null;
  const damage = weapon ? damageBreakdown(c, weapon) : null;
  const mState = weapon ? masteryState(c, weapon) : null;
  const progress = mState
    ? Math.max(0, Math.min(100, ((Number(mState.xp) || 0) / Math.max(1, Number(mState.xpToNext) || 100)) * 100))
    : 0;
  const unlocks = weapon ? parseUnlocks(weapon, [...SKILLS, ...allSkills(c)]) : [];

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
                      : `${signed(attack.ability)} ${label(`attribute:${weapon.ability || 'for'}`, String(weapon.ability || 'for').toUpperCase())} · ${signed(attack.proficiency)} ${label('indicator:proficiency', 'prof.')} · ${signed(attack.buffs)} buffs · ${signed(attack.mastery)} maestria`}
                </small>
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
                      : `${damage.dice} ${signed(damage.ability)} ${label(`attribute:${weapon.ability || 'for'}`, String(weapon.ability || 'for').toUpperCase())} ${signed(damage.buffs)} buffs ${signed(damage.mastery)} maestria`}
                </small>
                <ComponentRemoveButton componentId="attack:damage" fallback="Dano" />
              </div>
            </article>
          )}
        </div>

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
        <ComponentRemoveButton componentId="section:armory" fallback="Ataques" />
      </section>
    </div>
  );
};
