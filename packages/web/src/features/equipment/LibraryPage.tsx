import React, { useState } from 'react';
import {
  ABILITIES,
  ARMOR_SLOTS,
  WEAPON_ICONS,
  describeCriticalDamageEffect,
  displayName,
  isComponentHidden,
  resolveUniqueModifications,
  signed,
  type Armor,
  type Weapon
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { ComponentRemoveButton } from '../../components/common/CalculableLabel.js';
import { WeaponConfigDialog, type EquipmentEditorTarget } from './WeaponConfigDialog.js';

export const LibraryPage: React.FC = () => {
  const { activePage, readOnly, document: doc, store, openEntryModal, rollTarget } = useApp();
  const [editorTarget, setEditorTarget] = useState<EquipmentEditorTarget | null>(null);
  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const isHidden = (id: string) => Boolean(appearance.components[id]?.hidden);
  const label = (id: string, fallback: string) => displayName(c, appearance, id, fallback);

  const openWeaponEditor = (weapon: Weapon | null) => {
    openEntryModal({
      eyebrow: weapon ? 'Editar arma da biblioteca' : 'Nova arma da biblioteca',
      entry: weapon ? { title: weapon.name, ...weapon } : null,
      fields: [
        { key: 'icon', label: 'Ícone', type: 'select', options: WEAPON_ICONS },
        { key: 'damageDice', label: 'Dano (ex.: 2d6)', type: 'text' },
        {
          key: 'ability',
          label: `Atributo de ${label('attack:bonus', 'Ataque')}`,
          type: 'select',
          options: ABILITIES.filter(
            item => item.key === weapon?.ability || !isComponentHidden(c, appearance, `attribute:${item.key}`)
          ).map(item => ({
            value: item.key,
            label: label(`attribute:${item.key}`, `${item.short} — ${item.label}`)
          }))
        },
        {
          key: 'proficient',
          label: `Usa ${label('indicator:proficiency', 'proficiência')}?`,
          type: 'select',
          options: [
            { value: 'true', label: 'Sim' },
            { value: 'false', label: 'Não' }
          ]
        },
        { key: 'critMin', label: 'Crítico mínimo (19 = 19–20)', type: 'number' },
        { key: 'dndElement', label: 'Elemento', type: 'text' },
        {
          key: 'masteryUnlocks',
          label: 'Desbloqueios — ex.: 3|Técnica|pericia.atletismo:2',
          type: 'textarea',
          rows: 5
        },
        { key: 'photo', label: 'Foto do equipamento', type: 'photo' }
      ],
      onSave: data => store.dispatch('saveWeapon', { id: weapon?.id, data }),
      onDelete: weapon ? () => store.dispatch('deleteWeapon', { id: weapon.id }) : null
    });
  };

  const openArmorEditor = (item: Armor | null) => {
    openEntryModal({
      eyebrow: item ? 'Editar armadura da biblioteca' : 'Nova armadura da biblioteca',
      entry: item ? { title: item.name, ...item } : null,
      fields: [
        {
          key: 'slot',
          label: 'Peça',
          type: 'select',
          options: ARMOR_SLOTS.filter(
            slot => slot.key === item?.slot || !isComponentHidden(c, appearance, `armor:${slot.key}`)
          ).map(slot => ({
            value: slot.key,
            label: label(`armor:${slot.key}`, slot.label)
          }))
        },
        { key: 'acBonus', label: `Bônus de ${label('metric:armor', 'CA')}`, type: 'number' },
        { key: 'resistances', label: 'Resistências', type: 'text' },
        { key: 'skills', label: 'Skills', type: 'textarea', rows: 3 },
        { key: 'slots', label: 'Slots (ex.: 2-1-1)', type: 'text' },
        { key: 'photo', label: 'Foto do equipamento', type: 'photo' }
      ],
      onSave: data => store.dispatch('saveArmor', { id: item?.id, data }),
      onDelete: item ? () => store.dispatch('deleteArmor', { id: item.id }) : null
    });
  };

  return (
    <div
      className="sheet-page"
      id="page-library"
      data-sheet-page="library"
      hidden={activePage !== 'library'}
    >
      <section
        className="panel codex-section removable-component"
        id="library"
        aria-label={label('section:library', 'Biblioteca')}
        data-component-hidden={isHidden('section:library') ? '' : undefined}
      >
        <div className="panel__header">
          <div>
            <h2 className="panel__title" data-component-label="section:library">
              {label('section:library', 'Biblioteca')}
            </h2>
          </div>
        </div>

        <div
          className="library-block removable-component"
          data-component-hidden={isHidden('subsection:weapons') ? '' : undefined}
        >
          <div className="library-heading">
            <h3 className="subsection-title" data-component-label="subsection:weapons">
              {label('subsection:weapons', 'Armas')}
            </h3>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              id="btn-add-weapon"
              disabled={readOnly}
              onClick={() => openWeaponEditor(null)}
            >
              + Arma
            </button>
          </div>
          <div className="library-grid" id="weapon-library">
            {c.library.weapons.length === 0 ? (
              <div className="empty-hint">Nenhuma arma cadastrada.</div>
            ) : (
              c.library.weapons.map(weapon => {
                const equipped = c.equipment.weaponId === weapon.id;
                const modCount = resolveUniqueModifications(c.modifications, [`weapon:${weapon.id}`]).length;
                const regionCount = (weapon.regions || []).filter(r => !r.hidden).length;
                const critSummary = describeCriticalDamageEffect(weapon.damageRoll?.criticalEffect);
                return (
                  <article
                    key={weapon.id}
                    className={`library-card removable-component component-removal-leaf ${equipped ? 'is-equipped' : ''}`}
                    data-component-hidden={isHidden(`record:weapons:${weapon.id}`) ? '' : undefined}
                  >
                    <div className="library-card__icon">
                      {weapon.photo ? (
                        <img className="equipment-photo" src={weapon.photo} alt={`Foto de ${weapon.name}`} />
                      ) : (
                        weapon.icon || '⚔'
                      )}
                    </div>
                    <div className="library-card__body">
                      <div className="library-card__meta-top">
                        <span className="library-card__kind">Arma</span>
                        {equipped && (
                          <span className="library-card__chip library-card__chip--cyan">✦ Equipada</span>
                        )}
                      </div>
                      <strong data-component-label={`record:weapons:${weapon.id}`}>{weapon.name}</strong>
                      <div className="library-card__chips">
                        <span className="library-card__chip library-card__chip--accent">
                          {weapon.damageRoll?.expression || weapon.damageDice || '—'}
                        </span>
                        <span className="library-card__chip">
                          {label(
                            `attribute:${weapon.ability || 'for'}`,
                            String(weapon.ability || 'for').toUpperCase()
                          )}
                        </span>
                        <span className="library-card__chip">
                          Crit {Number(weapon.critMin) || 20}–20 ({critSummary})
                        </span>
                        {modCount > 0 && (
                          <span className="library-card__chip library-card__chip--cyan">
                            {modCount} mod{modCount === 1 ? '' : 's'}
                          </span>
                        )}
                        {regionCount > 0 && (
                          <span className="library-card__chip">
                            {regionCount} região{regionCount === 1 ? '' : 'ões'}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="library-card__actions">
                      <div className="library-card__roll-group">
                        <button
                          type="button"
                          className="hud-roll-pill hud-roll-pill--attack"
                          title="Rolar ataque desta arma"
                          onClick={() => rollTarget(`weapon:${weapon.id}:attack`, `Ataque · ${weapon.name}`)}
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M12 2 21 7v10l-9 5-9-5V7Z" />
                            <path d="M12 2v20M3 7l9 5 9-5" />
                          </svg>
                          <span>Ataque</span>
                        </button>
                        <button
                          type="button"
                          className="hud-roll-pill hud-roll-pill--damage"
                          title="Rolar dano desta arma"
                          onClick={() => rollTarget(`weapon:${weapon.id}:damage`, `Dano · ${weapon.name}`)}
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M12 2 21 7v10l-9 5-9-5V7Z" />
                            <path d="M12 2v20M3 7l9 5 9-5" />
                          </svg>
                          <span>Dano</span>
                        </button>
                        <button
                          type="button"
                          className="hud-roll-pill hud-roll-pill--crit"
                          title={`Rolar dano crítico (${critSummary})`}
                          aria-label={`Rolar dano crítico de ${weapon.name} (${critSummary})`}
                          onClick={() =>
                            rollTarget(
                              `weapon:${weapon.id}:damage_crit`,
                              `Dano Crítico · ${weapon.name}`
                            )
                          }
                        >
                          <span aria-hidden="true">⚡</span>
                          <span>Crítico</span>
                        </button>
                      </div>
                      <div className="library-card__manage-group">
                        <button
                          type="button"
                          className={`btn btn--xs ${equipped ? 'btn--equipped' : 'btn--ghost'}`}
                          data-equip-weapon={weapon.id}
                          disabled={readOnly}
                          onClick={() => store.dispatch('equipWeapon', { id: weapon.id, toggle: true })}
                        >
                          {equipped ? 'Remover' : 'Equipar'}
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--xs"
                          data-config-weapon={weapon.id}
                          onClick={() => setEditorTarget({ kind: 'weapon', item: weapon, initialTab: 'rolls' })}
                        >
                          Configurar
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--xs"
                          data-edit-weapon={weapon.id}
                          aria-label={`Edição rápida de ${weapon.name}`}
                          title="Edição rápida"
                          disabled={readOnly}
                          onClick={() => openWeaponEditor(weapon)}
                        >
                          ✎
                        </button>
                      </div>
                    </div>
                    <ComponentRemoveButton componentId={`record:weapons:${weapon.id}`} fallback={weapon.name} />
                  </article>
                );
              })
            )}
          </div>
          <ComponentRemoveButton componentId="subsection:weapons" fallback="Armas" />
        </div>

        <div
          className="library-block removable-component"
          data-component-hidden={isHidden('subsection:armors') ? '' : undefined}
        >
          <div className="library-heading">
            <h3 className="subsection-title" data-component-label="subsection:armors">
              {label('subsection:armors', 'Armaduras')}
            </h3>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              id="btn-add-armor"
              disabled={readOnly}
              onClick={() => openArmorEditor(null)}
            >
              + Peça
            </button>
          </div>
          <div className="library-grid" id="armor-library">
            {c.library.armors.length === 0 ? (
              <div className="empty-hint">Nenhuma peça cadastrada.</div>
            ) : (
              c.library.armors.map(item => {
                const equipped = c.equipment.armor[item.slot] === item.id;
                const slot = ARMOR_SLOTS.find(s => s.key === item.slot);
                const modCount = resolveUniqueModifications(c.modifications, [`armor:${item.id}`]).length;
                const regionCount = (item.regions || []).filter(r => !r.hidden).length;
                return (
                  <article
                    key={item.id}
                    className={`library-card removable-component component-removal-leaf ${equipped ? 'is-equipped' : ''}`}
                    data-component-hidden={isHidden(`record:armors:${item.id}`) ? '' : undefined}
                  >
                    <div className="library-card__icon">
                      {item.photo ? (
                        <img className="equipment-photo" src={item.photo} alt={`Foto de ${item.name}`} />
                      ) : (
                        '⬢'
                      )}
                    </div>
                    <div className="library-card__body">
                      <div className="library-card__meta-top">
                        <span className="library-card__kind">
                          {slot ? label(`armor:${slot.key}`, slot.label) : 'Armadura'}
                        </span>
                        {equipped && (
                          <span className="library-card__chip library-card__chip--cyan">✦ Equipada</span>
                        )}
                      </div>
                      <strong data-component-label={`record:armors:${item.id}`}>{item.name}</strong>
                      <div className="library-card__chips">
                        <span className="library-card__chip library-card__chip--accent">
                          CA {signed(item.acBonus)}
                        </span>
                        {item.slots && <span className="library-card__chip">Slots {item.slots}</span>}
                        {item.resistances && (
                          <span className="library-card__chip">{item.resistances}</span>
                        )}
                        {modCount > 0 && (
                          <span className="library-card__chip library-card__chip--cyan">
                            {modCount} mod{modCount === 1 ? '' : 's'}
                          </span>
                        )}
                        {regionCount > 0 && (
                          <span className="library-card__chip">
                            {regionCount} região{regionCount === 1 ? '' : 'ões'}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="library-card__actions">
                      <div className="library-card__manage-group">
                        <button
                          type="button"
                          className={`btn btn--xs ${equipped ? 'btn--equipped' : 'btn--ghost'}`}
                          data-equip-armor={item.id}
                          disabled={readOnly}
                          onClick={() => store.dispatch('equipArmor', { id: item.id, toggle: true })}
                        >
                          {equipped ? 'Remover' : 'Equipar'}
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--xs"
                          data-config-armor={item.id}
                          onClick={() => setEditorTarget({ kind: 'armor', item, initialTab: 'regions' })}
                        >
                          Regiões &amp; Mods
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--xs"
                          data-edit-armor={item.id}
                          aria-label={`Edição rápida de ${item.name}`}
                          title="Edição rápida"
                          disabled={readOnly}
                          onClick={() => openArmorEditor(item)}
                        >
                          ✎
                        </button>
                      </div>
                    </div>
                    <ComponentRemoveButton componentId={`record:armors:${item.id}`} fallback={item.name} />
                  </article>
                );
              })
            )}
          </div>
          <ComponentRemoveButton componentId="subsection:armors" fallback="Armaduras" />
        </div>
        <ComponentRemoveButton componentId="section:library" fallback="Biblioteca" />
      </section>

      <WeaponConfigDialog target={editorTarget} onClose={() => setEditorTarget(null)} />
    </div>
  );
};
