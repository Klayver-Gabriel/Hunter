import React, { useState } from 'react';
import {
  ARMOR_SLOTS,
  SKILL_TEMPLATES,
  allSkills,
  characterLevel,
  displayName,
  evaluateEquipmentRegionUnlock,
  isComponentHidden,
  resolveLevelingConfig,
  resolveUniqueModifications,
  signed,
  type Buff
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { CalculableLabel, ComponentRemoveButton } from '../../components/common/CalculableLabel.js';
import { ExpandableText } from '../../components/common/ExpandableText.js';
import { ModificationsPanel } from './ModificationsPanel.js';
import { WeaponConfigDialog, type EquipmentEditorTarget } from './WeaponConfigDialog.js';

export const EquipmentPage: React.FC = () => {
  const {
    activePage,
    readOnly,
    document: doc,
    calculated,
    store,
    activeTheme,
    openEntryModal
  } = useApp();

  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const [editorTarget, setEditorTarget] = useState<EquipmentEditorTarget | null>(null);
  const isHidden = (id: string) => Boolean(appearance.components[id]?.hidden);
  const label = (id: string, fallback: string) => displayName(c, appearance, id, fallback);
  const leveling = resolveLevelingConfig(c.calculations.leveling);
  const unlockCtx = {
    effectiveLevel: characterLevel(c),
    rawLevel: Number(c.info.level) || 1,
    levelLabel: label('field:info.level', leveling.label),
    levelUnit: leveling.unit
  };

  const openBuffEditor = (buff: Buff | null) => {
    const skillOptions = Object.entries(c.skillTables.templates).flatMap(([id, skills]) =>
      skills
        .filter(skill => skill.key === buff?.skill || !isComponentHidden(c, appearance, `skill:${skill.key}`))
        .map(skill => ({
          value: skill.key,
          label: `${c.systemTitles?.[id] || SKILL_TEMPLATES.find(t => t.id === id)?.name || id} · ${label(`skill:${skill.key}`, skill.name)}`
        }))
    );
    if (buff?.skill && !skillOptions.some(o => o.value === buff.skill)) {
      skillOptions.push({ value: buff.skill, label: `${buff.skill} (fora da tabela)` });
    }
    const skillsSectionLabel = label('subsection:skills', 'Perícia');
    openEntryModal({
      eyebrow: buff ? 'Editar Buff' : 'Novo Buff',
      entry: buff ? { title: buff.name, ...buff } : null,
      fields: [
        { key: 'source', label: 'Origem (item, skill, talento)', type: 'text' },
        { key: 'skill', label: `${skillsSectionLabel} afetada`, type: 'select', options: [{ value: '', label: 'Nenhuma' }, ...skillOptions] },
        { key: 'skillBonus', label: `Bônus em ${skillsSectionLabel}`, type: 'number' },
        { key: 'attack', label: `Bônus de ${label('attack:bonus', 'Ataque')}`, type: 'number' },
        { key: 'damage', label: `Bônus fixo de ${label('attack:damage', 'Dano')}`, type: 'number' },
        { key: 'damageDice', label: `Dados adicionais de ${label('attack:damage', 'Dano')} (ex.: 3d6 Fogo)`, type: 'text' },
        { key: 'armorClass', label: label('metric:armor', 'Classe de Armadura'), type: 'number' },
        { key: 'initiative', label: label('metric:initiative', 'Iniciativa'), type: 'number' },
        { key: 'hp', label: label('metric:hp', 'Vida Máxima'), type: 'number' }
      ],
      onSave: data => store.dispatch('saveBuff', { id: buff?.id, data }),
      onDelete: buff ? () => store.dispatch('deleteBuff', { id: buff.id }) : null
    });
  };

  const buffTags = (buff: Buff): string[] => {
    const map: ReadonlyArray<readonly [keyof Buff, string, string]> = [
      ['attack', 'attack:bonus', 'Ataque'],
      ['damage', 'attack:damage', 'Dano'],
      ['armorClass', 'metric:armor', 'CA'],
      ['initiative', 'metric:initiative', 'Iniciativa'],
      ['hp', 'metric:hp', 'HP']
    ];
    const tags: string[] = [];
    for (const [key, compId, fb] of map) {
      if (Number(buff[key])) tags.push(`${label(compId, fb)} ${signed(Number(buff[key]))}`);
    }
    const skill = allSkills(c).find(item => item.key === buff.skill);
    if (skill && Number(buff.skillBonus)) {
      tags.push(`${label(`skill:${skill.key}`, skill.name)} ${signed(buff.skillBonus)}`);
    }
    if (String(buff.damageDice || '').trim()) {
      tags.push(`+ ${String(buff.damageDice).trim()}`);
    }
    return tags.length ? tags : ['Sem modificadores'];
  };

  const layout = activeTheme.layout;
  const placement = layout.sectionPlacement || {};
  const equipmentOrder = layout.equipmentOrder || ['equip-armor', 'equip-buffs'];

  const armorBlock = (
    <div
      key="equip-armor"
      className="removable-component"
      data-layout-section="equip-armor"
      data-layout-hidden={placement['equip-armor']?.hidden ? '' : undefined}
      data-component-hidden={isHidden('subsection:equipped-armor') ? '' : undefined}
    >
      <h3 className="subsection-title" data-component-label="subsection:equipped-armor">
        {label('subsection:equipped-armor', 'Armadura equipada')}
      </h3>
      <div className="armor-slots" id="armor-slots">
        {ARMOR_SLOTS.map(slot => {
          const compatible = (c.library.armors || []).filter(item => item.slot === slot.key);
          const equippedId = c.equipment.armor[slot.key] || '';
          const item = compatible.find(candidate => candidate.id === equippedId);
          const slotLabel = label(`armor:${slot.key}`, slot.label);
          return (
            <article
              key={slot.key}
              className={`armor-slot removable-component component-removal-leaf ${item ? 'is-equipped' : ''}`}
              data-component-hidden={isHidden(`armor:${slot.key}`) ? '' : undefined}
            >
              <div className="armor-slot__icon">
                {item?.photo ? (
                  <img className="equipment-photo" src={item.photo} alt={`Foto de ${item.name}`} />
                ) : item ? (
                  '⬢'
                ) : (
                  '◇'
                )}
              </div>
              <div className="armor-slot__body">
                <span data-component-label={`armor:${slot.key}`}>{slotLabel}</span>
                <select
                  data-armor-slot={slot.key}
                  aria-label={slotLabel}
                  disabled={readOnly}
                  value={equippedId}
                  onChange={e => store.dispatch('equipArmor', { slot: slot.key, id: e.target.value })}
                >
                  <option value="">Vazio</option>
                  {compatible.map(candidate => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name}
                    </option>
                  ))}
                </select>
                {item ? (
                  <>
                    <small>
                      {label('metric:armor', 'CA')} {signed(item.acBonus)} · Slots {item.slots || '—'} ·{' '}
                      {item.resistances || 'Sem resistências'}
                    </small>
                    {(() => {
                      const armorMods = resolveUniqueModifications(c.modifications, [`armor:${item.id}`]);
                      const visibleRegions = (item.regions || []).filter(r => !r.hidden);
                      return (
                        <>
                          {armorMods.length > 0 && (
                            <div className="armor-slot__mods">
                              {armorMods.map(m => (
                                <span key={m.id} className="mod-target-chip">
                                  {m.name}
                                  {m.armorClassBonus
                                    ? ` CA ${signed(m.armorClassBonus)}`
                                    : m.numericBonus !== 0
                                      ? ` ${signed(m.numericBonus)}`
                                      : ''}
                                </span>
                              ))}
                            </div>
                          )}
                          {visibleRegions.length > 0 && (
                            <div className="armor-slot__regions">
                              {visibleRegions.map(reg => {
                                const st = evaluateEquipmentRegionUnlock(reg, {
                                  ...unlockCtx,
                                  equipmentStage: item.equipmentStage ?? 0
                                });
                                return (
                                  <div key={reg.id} className={`armor-region-mini${st.unlocked ? '' : ' is-locked'}`}>
                                    <div className="armor-region-mini__head">
                                      <strong>{reg.title}</strong>
                                      {!st.unlocked && <small>{st.statusText}</small>}
                                    </div>
                                    {st.unlocked && reg.content && (
                                      <ExpandableText text={reg.content} maxLines={2} />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          <div className="armor-slot__footer">
                            <button
                              type="button"
                              className="btn btn--ghost btn--xs"
                              onClick={() =>
                                setEditorTarget({ kind: 'armor', item, initialTab: 'regions' })
                              }
                            >
                              {readOnly ? 'Ver regiões' : 'Regiões & Mods'}
                            </button>
                          </div>
                        </>
                      );
                    })()}
                  </>
                ) : (
                  <small>Nenhuma peça equipada</small>
                )}
              </div>
              <ComponentRemoveButton componentId={`armor:${slot.key}`} fallback={slot.label} />
            </article>
          );
        })}

        <div
          className="armor-total removable-component component-removal-leaf"
          data-component-hidden={isHidden('armor:total') ? '' : undefined}
        >
          <CalculableLabel componentId="armor:total" fallback="Bônus de CA das peças" as="span" />
          <strong>{signed(calculated.values['armor:total'] ?? 0)}</strong>
          <ComponentRemoveButton componentId="armor:total" fallback="Bônus de CA das peças" />
        </div>
      </div>
      <ComponentRemoveButton componentId="subsection:equipped-armor" fallback="Armadura equipada" />
    </div>
  );

  const buffsBlock = (
    <div
      key="equip-buffs"
      className="removable-component"
      data-layout-section="equip-buffs"
      data-layout-hidden={placement['equip-buffs']?.hidden ? '' : undefined}
      data-component-hidden={isHidden('subsection:buffs') ? '' : undefined}
    >
      <h3 className="subsection-title" data-component-label="subsection:buffs">
        {label('subsection:buffs', 'Efeitos ativos')}
      </h3>
      <div className="buff-list" id="buff-list">
        {c.buffs.length === 0 ? (
          <div className="empty-hint">
            Nenhum buff ativo. Adicione skills, talentos ou efeitos de itens.
          </div>
        ) : (
          c.buffs.map(buff => (
            <article
              key={buff.id}
              className="buff-card removable-component component-removal-leaf"
              data-buff-edit={buff.id}
              data-component-hidden={isHidden(`record:buffs:${buff.id}`) ? '' : undefined}
              tabIndex={0}
              onClick={() => openBuffEditor(buff)}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  openBuffEditor(buff);
                }
              }}
            >
              <div>
                <span>{buff.source || 'Buff'}</span>
                <strong data-component-label={`record:buffs:${buff.id}`}>{buff.name}</strong>
              </div>
              <div className="effect-tags">
                {buffTags(buff).map((tag, i) => (
                  <span key={i}>{tag}</span>
                ))}
              </div>
              <ComponentRemoveButton componentId={`record:buffs:${buff.id}`} fallback={buff.name} />
            </article>
          ))
        )}
      </div>
      <ComponentRemoveButton componentId="subsection:buffs" fallback="Efeitos ativos" />
    </div>
  );

  return (
    <div
      className="sheet-page"
      id="page-equipment"
      data-sheet-page="equipment"
      hidden={activePage !== 'equipment'}
    >
      <section
        className="panel codex-section removable-component"
        id="equipment"
        aria-label={label('section:equipment', 'Equipamento & Buffs')}
        data-component-hidden={isHidden('section:equipment') ? '' : undefined}
      >
        <div className="panel__header">
          <div>
            <h2 className="panel__title" data-component-label="section:equipment">
              {label('section:equipment', 'Equipamento & Buffs')}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            id="btn-add-buff"
            disabled={readOnly}
            onClick={() => openBuffEditor(null)}
          >
            + Buff
          </button>
        </div>

        <div
          className="equipment-layout"
          style={{ '--equipment-columns': layout.equipmentColumns || '1fr 1fr' } as React.CSSProperties}
        >
          {equipmentOrder.map(id => (id === 'equip-armor' ? armorBlock : buffsBlock))}
        </div>
        <ComponentRemoveButton componentId="section:equipment" fallback="Equipamento & Buffs" />
      </section>

      <ModificationsPanel />
      <WeaponConfigDialog target={editorTarget} onClose={() => setEditorTarget(null)} />
    </div>
  );
};
