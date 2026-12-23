import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ABILITIES,
  ARMOR_SLOTS,
  WEAPON_ICONS,
  activeSkills,
  describeCriticalDamageEffect,
  displayName,
  isComponentHidden,
  normalizeCriticalDamageEffect,
  resolveLevelingConfig,
  resolveTargetRollPlan,
  signed,
  validateDiceExpression,
  type AbilityKey,
  type Armor,
  type ArmorSlotKey,
  type CriticalDamageEffectConfig,
  type CriticalDamageMode,
  type DicePoolSelection,
  type EquipmentRegion,
  type Weapon,
  type WeaponAttackRollConfig,
  type WeaponDamageRollConfig
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { CriticalRuleEditor } from '../customization/CriticalRuleEditor.js';
import { EquipmentRegionsEditor } from './EquipmentRegionsEditor.js';

export type EquipmentEditorTarget =
  | { kind: 'weapon'; item: Weapon | null; initialTab?: 'details' | 'rolls' | 'regions' | 'mods' }
  | { kind: 'armor'; item: Armor | null; initialTab?: 'details' | 'regions' | 'mods' };

interface WeaponConfigDialogProps {
  target: EquipmentEditorTarget | null;
  onClose: () => void;
}

type DialogTab = 'details' | 'rolls' | 'regions' | 'mods';

const CRIT_EFFECT_OPTIONS: ReadonlyArray<{
  mode: CriticalDamageMode;
  icon: string;
  title: string;
  hint: string;
}> = [
  {
    mode: 'multiply_dice',
    icon: '🎲',
    title: 'Multiplicar dados',
    hint: 'Ex.: 2d6 + 5 → 4d6 + 5'
  },
  {
    mode: 'multiply_total',
    icon: '⚡',
    title: 'Multiplicar total',
    hint: 'Ex.: (2d6 + 5) × 2'
  },
  {
    mode: 'multiply_dice_result',
    icon: '💥',
    title: 'Multiplicar rolagem',
    hint: 'Ex.: (2d6) × 2 + 5'
  },
  {
    mode: 'max_dice_plus_roll',
    icon: '🔥',
    title: 'Máximo + rolagem',
    hint: 'Crítico brutal (máx. + dados)'
  },
  {
    mode: 'extra_dice',
    icon: '➕',
    title: 'Dados extras',
    hint: 'Soma dados adicionais (ex.: +2d6)'
  }
];

export const WeaponConfigDialog: React.FC<WeaponConfigDialogProps> = ({ target, onClose }) => {
  const { document: doc, store, readOnly } = useApp();
  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const leveling = resolveLevelingConfig(c.calculations.leveling);
  const levelLabel = displayName(c, appearance, 'field:info.level', leveling.label);

  const [tab, setTab] = useState<DialogTab>('details');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('⚔');
  const [damageDice, setDamageDice] = useState('1d6');
  const [ability, setAbility] = useState<AbilityKey>('for');
  const [proficient, setProficient] = useState(true);
  const [critMin, setCritMin] = useState(20);
  const [dndElement, setDndElement] = useState('');
  const [showMastery, setShowMastery] = useState(false);
  const [masteryUnlocks, setMasteryUnlocks] = useState('');
  const [equipmentStage, setEquipmentStage] = useState(0);

  // Armor fields
  const [slot, setSlot] = useState<ArmorSlotKey>('chest');
  const [acBonus, setAcBonus] = useState(0);
  const [resistances, setResistances] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [slotsText, setSlotsText] = useState('');

  // Weapon roll configs
  const [attackRoll, setAttackRoll] = useState<WeaponAttackRollConfig>({
    enabled: true,
    expression: '1d20'
  });
  const [damageRoll, setDamageRoll] = useState<WeaponDamageRollConfig>({
    enabled: true,
    expression: '1d6',
    includeAbilityModifier: true,
    criticalEffect: { mode: 'multiply_dice', multiplier: 2 }
  });

  // Regions
  const [regions, setRegions] = useState<EquipmentRegion[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!target) {
      if (dialog.open) dialog.close();
      return;
    }
    setTab(target.initialTab || 'details');
    setError('');

    if (target.kind === 'weapon') {
      const w = target.item;
      setName(w?.name || '');
      setDescription(w?.description || '');
      setIcon(w?.icon || '⚔');
      setDamageDice(w?.damageDice || '1d6');
      setAbility(w?.ability || 'for');
      setProficient(w ? w.proficient !== false : true);
      setCritMin(Number(w?.critMin) || 20);
      setDndElement(w?.dndElement || '');
      setShowMastery(w ? w.showMastery !== false && Boolean(w.masteryUnlocks || w.showMastery) : false);
      setMasteryUnlocks(w?.masteryUnlocks || '');
      setEquipmentStage(Number(w?.equipmentStage) || 0);
      setAttackRoll(
        w?.attackRoll
          ? structuredClone(w.attackRoll)
          : {
              enabled: true,
              expression: '1d20',
              ability: w?.ability || 'for',
              includeProficiency: w ? w.proficient !== false : true
            }
      );
      setDamageRoll(
        w?.damageRoll
          ? {
              ...structuredClone(w.damageRoll),
              criticalEffect: normalizeCriticalDamageEffect(w.damageRoll.criticalEffect)
            }
          : {
              enabled: true,
              expression: w?.damageDice || '1d6',
              ability: w?.ability || 'for',
              includeAbilityModifier: true,
              criticalEffect: { mode: 'multiply_dice', multiplier: 2 }
            }
      );
      setRegions(w?.regions ? structuredClone(w.regions) : []);
    } else {
      const a = target.item;
      setName(a?.name || '');
      setDescription(a?.description || '');
      setSlot(a?.slot || 'chest');
      setAcBonus(Number(a?.acBonus) || 0);
      setResistances(a?.resistances || '');
      setSkillsText(a?.skills || '');
      setSlotsText(a?.slots || '');
      setEquipmentStage(Number(a?.equipmentStage) || 0);
      setRegions(a?.regions ? structuredClone(a.regions) : []);
    }

    if (!dialog.open) dialog.showModal();
  }, [target]);

  const visibleAbilities = useMemo(
    () =>
      ABILITIES.filter(
        a => a.key === ability || !isComponentHidden(c, appearance, `attribute:${a.key}`)
      ),
    [c, appearance, ability]
  );

  const visibleSkills = useMemo(
    () =>
      activeSkills(c).filter(
        s => s.key === attackRoll.skillKey || !isComponentHidden(c, appearance, `skill:${s.key}`)
      ),
    [c, appearance, attackRoll.skillKey]
  );

  const critEffect = normalizeCriticalDamageEffect(damageRoll.criticalEffect);

  const updateCritEffect = (patch: Partial<CriticalDamageEffectConfig>) => {
    const nextMode = patch.mode ?? critEffect.mode;
    const next: CriticalDamageEffectConfig = {
      ...critEffect,
      ...patch,
      mode: nextMode
    };
    if (nextMode === 'extra_dice') {
      next.extraDice = patch.extraDice ?? critEffect.extraDice ?? '1d6';
      delete next.multiplier;
    } else if (nextMode === 'max_dice_plus_roll') {
      delete next.multiplier;
      delete next.extraDice;
    } else {
      next.multiplier = patch.multiplier ?? critEffect.multiplier ?? 2;
      delete next.extraDice;
    }
    setDamageRoll(prev => ({ ...prev, criticalEffect: next }));
  };

  const previewRollFormulas = useMemo(() => {
    if (!target || target.kind !== 'weapon') return null;
    try {
      const draftChar = structuredClone(c);
      const previewId = target.item?.id || 'weapon_preview';
      const candidate: Weapon = {
        ...(target.item || {
          id: previewId,
          name: name || 'Arma',
          icon,
          damageDice,
          ability,
          proficient,
          critMin,
          dndElement,
          masteryUnlocks
        }),
        id: previewId,
        name: name || 'Arma',
        damageDice,
        ability,
        proficient,
        critMin,
        attackRoll,
        damageRoll
      };
      const existingIdx = draftChar.library.weapons.findIndex(w => w.id === previewId);
      if (existingIdx >= 0) draftChar.library.weapons[existingIdx] = candidate;
      else draftChar.library.weapons.push(candidate);

      const atkPlan = resolveTargetRollPlan(
        draftChar,
        `weapon:${previewId}:attack`,
        `Ataque · ${candidate.name}`,
        appearance
      );
      const dmgPlan = resolveTargetRollPlan(
        draftChar,
        `weapon:${previewId}:damage`,
        `Dano · ${candidate.name}`,
        appearance
      );
      const critDmgPlan = resolveTargetRollPlan(
        draftChar,
        `weapon:${previewId}:damage_crit`,
        `Dano Crítico · ${candidate.name}`,
        appearance
      );
      return { atkPlan, dmgPlan, critDmgPlan };
    } catch {
      return null;
    }
  }, [
    target,
    c,
    appearance,
    name,
    icon,
    damageDice,
    ability,
    proficient,
    critMin,
    dndElement,
    masteryUnlocks,
    attackRoll,
    damageRoll
  ]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!target || readOnly) return;
    setError('');
    try {
      if (!name.trim()) throw new Error('Informe o nome do equipamento.');
      if (target.kind === 'weapon') {
        if (attackRoll.expression.trim()) {
          validateDiceExpression(attackRoll.expression, { allowEmpty: true });
        }
        if (damageRoll.expression.trim()) {
          validateDiceExpression(damageRoll.expression, { allowEmpty: true });
        }
        if (critEffect.mode === 'extra_dice') {
          validateDiceExpression(critEffect.extraDice || '', { allowEmpty: false });
        }
        const effectiveDamageDice = damageRoll.expression.trim() || damageDice.trim() || '1d6';
        store.dispatch('saveWeapon', {
          id: target.item?.id,
          data: {
            title: name.trim(),
            description,
            icon,
            damageDice: effectiveDamageDice,
            ability,
            proficient,
            critMin: Number(critMin) || 20,
            dndElement,
            showMastery,
            masteryUnlocks,
            equipmentStage,
            attackRoll,
            damageRoll: {
              ...damageRoll,
              expression: effectiveDamageDice,
              criticalEffect: critEffect
            },
            regions
          }
        });
      } else {
        store.dispatch('saveArmor', {
          id: target.item?.id,
          data: {
            title: name.trim(),
            description,
            slot,
            acBonus: Number(acBonus) || 0,
            resistances,
            skills: skillsText,
            slots: slotsText,
            equipmentStage,
            regions
          }
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar equipamento.');
    }
  };

  const attachTargetKey = target?.item ? `${target.kind}:${target.item.id}` : null;
  const allMods = c.modifications || [];
  const attachedCount = attachTargetKey
    ? allMods.filter(m => m.attachedTargets.includes(attachTargetKey)).length
    : 0;

  const tabs: Array<{ id: DialogTab; icon: string; label: string; badge?: number }> =
    target?.kind === 'weapon'
      ? [
          { id: 'details', icon: '✦', label: 'Detalhes' },
          { id: 'rolls', icon: '⚔', label: 'Ataque, Dano & Crítico' },
          { id: 'regions', icon: '❖', label: 'Regiões', badge: regions.length },
          ...(attachTargetKey
            ? [{ id: 'mods' as const, icon: '◈', label: 'Modificações', badge: attachedCount }]
            : [])
        ]
      : [
          { id: 'details', icon: '✦', label: 'Detalhes' },
          { id: 'regions', icon: '❖', label: 'Regiões', badge: regions.length },
          ...(attachTargetKey
            ? [{ id: 'mods' as const, icon: '◈', label: 'Modificações', badge: attachedCount }]
            : [])
        ];

  return (
    <dialog
      ref={dialogRef}
      className="modal rules-dialog weapon-config-dialog"
      id="equipment-config-dialog"
      aria-labelledby="equip-config-title"
      onClose={onClose}
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {target && (
        <form className="equip-dialog-form" onSubmit={handleSubmit}>
          <header className="equip-dialog-header">
            <div className="equip-dialog-header__title">
              <span className="sheet-eyebrow">
                {target.kind === 'weapon' ? 'Arsenal · Arma' : 'Equipamento · Armadura'}
              </span>
              <h2 id="equip-config-title">
                {target.item
                  ? target.item.name
                  : target.kind === 'weapon'
                    ? 'Nova arma'
                    : 'Nova armadura'}
              </h2>
            </div>
            <button
              type="button"
              className="equip-dialog-close"
              aria-label="Fechar janela"
              onClick={onClose}
            >
              ×
            </button>
          </header>

          <nav className="equip-tabs" role="tablist" aria-label="Abas do equipamento">
            {tabs.map(t => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`equip-tab${tab === t.id ? ' is-active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                <span className="equip-tab__icon" aria-hidden="true">
                  {t.icon}
                </span>
                <span>{t.label}</span>
                {t.badge !== undefined && t.badge > 0 && (
                  <span className="equip-tab__badge">{t.badge}</span>
                )}
              </button>
            ))}
          </nav>

          {/* DETAILS TAB */}
          <div className="equip-tab-body" hidden={tab !== 'details'}>
            <div className="equip-card-section">
              <div className="equip-form-grid">
                <label className="equip-field equip-field--wide">
                  Nome
                  <input
                    type="text"
                    required
                    maxLength={120}
                    disabled={readOnly}
                    value={name}
                    onChange={e => setName(e.target.value)}
                  />
                </label>

                {target.kind === 'weapon' ? (
                  <>
                    <label className="equip-field">
                      Ícone
                      <select disabled={readOnly} value={icon} onChange={e => setIcon(e.target.value)}>
                        {WEAPON_ICONS.map(opt => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="equip-field">
                      Atributo principal
                      <select
                        disabled={readOnly}
                        value={ability}
                        onChange={e => {
                          const nextAbility = e.target.value as AbilityKey;
                          setAbility(nextAbility);
                          setAttackRoll(prev => ({ ...prev, ability: nextAbility }));
                          setDamageRoll(prev => ({ ...prev, ability: nextAbility }));
                        }}
                      >
                        {visibleAbilities.map(a => (
                          <option key={a.key} value={a.key}>
                            {displayName(c, appearance, `attribute:${a.key}`, a.label)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="equip-field">
                      Dados base de dano
                      <input
                        type="text"
                        disabled={readOnly}
                        placeholder="Ex.: 2d6"
                        value={damageDice}
                        onChange={e => {
                          setDamageDice(e.target.value);
                          setDamageRoll(prev => ({ ...prev, expression: e.target.value }));
                        }}
                      />
                    </label>
                    <label className="equip-field">
                      Margem de crítico
                      <input
                        type="number"
                        min={2}
                        max={1000}
                        disabled={readOnly}
                        value={critMin}
                        onChange={e => setCritMin(Number(e.target.value) || 20)}
                      />
                    </label>
                    <label className="equip-field">
                      Elemento / tipo
                      <input
                        type="text"
                        disabled={readOnly}
                        placeholder="Ex.: Cortante, Fogo"
                        value={dndElement}
                        onChange={e => setDndElement(e.target.value)}
                      />
                    </label>
                    <label className="equip-field">
                      Etapa atual
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={readOnly}
                        value={equipmentStage}
                        onChange={e => setEquipmentStage(Math.max(0, Number(e.target.value) || 0))}
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <label className="equip-field">
                      Peça
                      <select
                        disabled={readOnly}
                        value={slot}
                        onChange={e => setSlot(e.target.value as ArmorSlotKey)}
                      >
                        {ARMOR_SLOTS.map(s => (
                          <option key={s.key} value={s.key}>
                            {displayName(c, appearance, `armor:${s.key}`, s.label)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="equip-field">
                      Bônus de {displayName(c, appearance, 'metric:armor', 'CA')}
                      <input
                        type="number"
                        disabled={readOnly}
                        value={acBonus}
                        onChange={e => setAcBonus(Number(e.target.value) || 0)}
                      />
                    </label>
                    <label className="equip-field">
                      Resistências
                      <input
                        type="text"
                        disabled={readOnly}
                        value={resistances}
                        onChange={e => setResistances(e.target.value)}
                      />
                    </label>
                    <label className="equip-field">
                      Slots
                      <input
                        type="text"
                        disabled={readOnly}
                        value={slotsText}
                        onChange={e => setSlotsText(e.target.value)}
                      />
                    </label>
                    <label className="equip-field">
                      Etapa atual
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={readOnly}
                        value={equipmentStage}
                        onChange={e => setEquipmentStage(Math.max(0, Number(e.target.value) || 0))}
                      />
                    </label>
                  </>
                )}
              </div>

              <label className="equip-field">
                Descrição (opcional)
                <textarea
                  rows={2}
                  maxLength={2000}
                  disabled={readOnly}
                  placeholder="Notas rápidas, aparência ou propriedades..."
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                />
              </label>

              {target.kind === 'weapon' && (
                <div className="equip-toggle-row">
                  <label className="component-checkbox">
                    <input
                      type="checkbox"
                      disabled={readOnly}
                      checked={proficient}
                      onChange={e => {
                        setProficient(e.target.checked);
                        setAttackRoll(prev => ({ ...prev, includeProficiency: e.target.checked }));
                      }}
                    />
                    Usa {displayName(c, appearance, 'indicator:proficiency', 'proficiência')} no ataque
                  </label>

                  <label className="component-checkbox">
                    <input
                      type="checkbox"
                      disabled={readOnly}
                      checked={showMastery}
                      onChange={e => setShowMastery(e.target.checked)}
                    />
                    Mostrar painel clássico de Maestria
                  </label>
                </div>
              )}

              {target.kind === 'weapon' && showMastery && (
                <label className="equip-field">
                  Desbloqueios de maestria (ex.: 3|Técnica|attack:2)
                  <textarea
                    rows={3}
                    disabled={readOnly}
                    value={masteryUnlocks}
                    onChange={e => setMasteryUnlocks(e.target.value)}
                  />
                </label>
              )}
            </div>
          </div>

          {/* ROLLS & CRITICAL EFFECT TAB (Weapon only) */}
          {target.kind === 'weapon' && (
            <div className="equip-tab-body" hidden={tab !== 'rolls'}>
              {/* Attack Roll Card */}
              <section className="equip-card-section">
                <div className="equip-card-section__head">
                  <div>
                    <h3>⚔ Teste de Ataque</h3>
                    <small>Como o acerto desta arma é rolado na mesa.</small>
                  </div>
                  <label className="component-checkbox">
                    <input
                      type="checkbox"
                      disabled={readOnly}
                      checked={attackRoll.enabled !== false}
                      onChange={e => setAttackRoll({ ...attackRoll, enabled: e.target.checked })}
                    />
                    Ativo
                  </label>
                </div>

                {attackRoll.enabled !== false && (
                  <>
                    <div className="equip-form-grid">
                      <label className="equip-field">
                        Dados do ataque
                        <input
                          type="text"
                          disabled={readOnly}
                          placeholder="1d20 (ou vazio p/ herdar da perícia)"
                          value={attackRoll.expression}
                          onChange={e => setAttackRoll({ ...attackRoll, expression: e.target.value })}
                        />
                      </label>
                      <label className="equip-field">
                        Perícia usada (opcional)
                        <select
                          disabled={readOnly}
                          value={attackRoll.skillKey || ''}
                          onChange={e =>
                            setAttackRoll({
                              ...attackRoll,
                              skillKey: e.target.value || undefined
                            })
                          }
                        >
                          <option value="">Atributo + Proficiência</option>
                          {visibleSkills.map(sk => (
                            <option key={sk.key} value={sk.key}>
                              {displayName(c, appearance, `skill:${sk.key}`, sk.name)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="equip-field">
                        Margem de crítico
                        <input
                          type="number"
                          min={2}
                          max={1000}
                          disabled={readOnly}
                          value={critMin}
                          onChange={e => setCritMin(Number(e.target.value) || 20)}
                        />
                      </label>
                      <label className="equip-field">
                        Bônus extra
                        <input
                          type="number"
                          step="any"
                          disabled={readOnly}
                          value={attackRoll.extraBonus ?? 0}
                          onChange={e =>
                            setAttackRoll({ ...attackRoll, extraBonus: Number(e.target.value) || 0 })
                          }
                        />
                      </label>
                      <label className="equip-field">
                        Seleção de dados
                        <select
                          disabled={readOnly}
                          value={attackRoll.selection || 'sum'}
                          onChange={e => {
                            const sel = e.target.value as DicePoolSelection;
                            setAttackRoll({
                              ...attackRoll,
                              selection: sel === 'sum' ? undefined : sel
                            });
                          }}
                        >
                          <option value="sum">Somar todos</option>
                          <option value="keep_highest">Pegar maior</option>
                          <option value="keep_lowest">Pegar menor</option>
                        </select>
                      </label>
                    </div>

                    {previewRollFormulas?.atkPlan && (
                      <div className="equip-preview-bar">
                        <span className="equip-preview-chip">
                          <small>Ataque</small>
                          <code>
                            {previewRollFormulas.atkPlan.error ||
                              previewRollFormulas.atkPlan.formula ||
                              '—'}
                          </code>
                        </span>
                        <span className="equip-preview-chip">
                          <small>Crítico natural</small>
                          <code>{critMin}–20</code>
                        </span>
                      </div>
                    )}

                    <details className="equip-advanced-toggle">
                      <summary>
                        Avançado: personalizar condição de detecção de crítico no ataque
                      </summary>
                      <div className="equip-advanced-toggle__body">
                        <CriticalRuleEditor
                          compact
                          title="Condição personalizada de acerto crítico (opcional)"
                          value={attackRoll.criticalRule}
                          onChange={next => setAttackRoll({ ...attackRoll, criticalRule: next })}
                          disabled={readOnly}
                        />
                      </div>
                    </details>
                  </>
                )}
              </section>

              {/* Damage & Critical Effect Card */}
              <section className="equip-card-section equip-card-section--damage">
                <div className="equip-card-section__head">
                  <div>
                    <h3>🩸 Dano &amp; Efeito do Crítico</h3>
                    <small>Defina os dados de dano e o que muda ao rolar dano crítico.</small>
                  </div>
                  <label className="component-checkbox">
                    <input
                      type="checkbox"
                      disabled={readOnly}
                      checked={damageRoll.enabled !== false}
                      onChange={e => setDamageRoll({ ...damageRoll, enabled: e.target.checked })}
                    />
                    Ativo
                  </label>
                </div>

                {damageRoll.enabled !== false && (
                  <>
                    <div className="equip-form-grid">
                      <label className="equip-field">
                        Dados de dano
                        <input
                          type="text"
                          disabled={readOnly}
                          placeholder="2d6"
                          value={damageRoll.expression}
                          onChange={e => {
                            setDamageRoll({ ...damageRoll, expression: e.target.value });
                            setDamageDice(e.target.value);
                          }}
                        />
                      </label>
                      <label className="equip-field">
                        Atributo do dano
                        <select
                          disabled={readOnly}
                          value={damageRoll.ability || ability}
                          onChange={e =>
                            setDamageRoll({ ...damageRoll, ability: e.target.value as AbilityKey })
                          }
                        >
                          {visibleAbilities.map(a => (
                            <option key={a.key} value={a.key}>
                              {displayName(c, appearance, `attribute:${a.key}`, a.label)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="equip-field">
                        Bônus extra
                        <input
                          type="number"
                          step="any"
                          disabled={readOnly}
                          value={damageRoll.extraBonus ?? 0}
                          onChange={e =>
                            setDamageRoll({ ...damageRoll, extraBonus: Number(e.target.value) || 0 })
                          }
                        />
                      </label>
                    </div>

                    <label className="component-checkbox">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={damageRoll.includeAbilityModifier !== false}
                        onChange={e =>
                          setDamageRoll({ ...damageRoll, includeAbilityModifier: e.target.checked })
                        }
                      />
                      Somar modificador de atributo no dano
                    </label>

                    <div className="crit-effect-picker">
                      <div className="crit-effect-picker__head">
                        <strong>⚡ O que o crítico faz no dano?</strong>
                        <span className="crit-effect-pill">
                          {describeCriticalDamageEffect(critEffect)}
                        </span>
                      </div>

                      <div className="crit-effect-grid" role="radiogroup" aria-label="Efeito de crítico no dano">
                        {CRIT_EFFECT_OPTIONS.map(opt => {
                          const selected = critEffect.mode === opt.mode;
                          return (
                            <button
                              key={opt.mode}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              disabled={readOnly}
                              className={`crit-effect-card${selected ? ' is-selected' : ''}`}
                              onClick={() => updateCritEffect({ mode: opt.mode })}
                            >
                              <span className="crit-effect-card__icon" aria-hidden="true">
                                {opt.icon}
                              </span>
                              <span className="crit-effect-card__body">
                                <strong>{opt.title}</strong>
                                <small>{opt.hint}</small>
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="crit-effect-controls">
                        {(critEffect.mode === 'multiply_dice' ||
                          critEffect.mode === 'multiply_dice_result' ||
                          critEffect.mode === 'multiply_total') && (
                          <div className="crit-mult-bar">
                            <span>Multiplicador:</span>
                            {[2, 3, 4].map(mult => (
                              <button
                                key={mult}
                                type="button"
                                disabled={readOnly}
                                className={`crit-mult-btn${(critEffect.multiplier ?? 2) === mult ? ' is-active' : ''}`}
                                onClick={() => updateCritEffect({ multiplier: mult })}
                              >
                                ×{mult}
                              </button>
                            ))}
                            <input
                              type="number"
                              min={2}
                              max={10}
                              step={1}
                              aria-label="Multiplicador personalizado"
                              disabled={readOnly}
                              className="crit-mult-input"
                              value={critEffect.multiplier ?? 2}
                              onChange={e =>
                                updateCritEffect({
                                  multiplier: Math.min(10, Math.max(2, Number(e.target.value) || 2))
                                })
                              }
                            />
                          </div>
                        )}

                        {critEffect.mode === 'extra_dice' && (
                          <label className="equip-field">
                            Dados adicionais no crítico (ex.: 2d6, 1d10)
                            <input
                              type="text"
                              disabled={readOnly}
                              placeholder="2d6"
                              value={critEffect.extraDice || ''}
                              onChange={e => updateCritEffect({ extraDice: e.target.value })}
                            />
                          </label>
                        )}

                        {critEffect.mode !== 'extra_dice' && critEffect.mode !== 'multiply_total' && (
                          <label className="component-checkbox">
                            <input
                              type="checkbox"
                              disabled={readOnly}
                              checked={Boolean(critEffect.applyToModifications)}
                              onChange={e =>
                                updateCritEffect({ applyToModifications: e.target.checked })
                              }
                            />
                            Aplicar também aos dados extras de modificações anexadas
                          </label>
                        )}
                      </div>
                    </div>

                    {previewRollFormulas?.dmgPlan && (
                      <div className="equip-preview-bar">
                        <span className="equip-preview-chip">
                          <small>Dano normal</small>
                          <code>
                            {previewRollFormulas.dmgPlan.error ||
                              previewRollFormulas.dmgPlan.formula ||
                              '—'}
                          </code>
                        </span>
                        <span className="equip-preview-chip equip-preview-chip--crit">
                          <small>⚡ Dano crítico</small>
                          <code>
                            {previewRollFormulas.critDmgPlan?.error ||
                              previewRollFormulas.critDmgPlan?.formula ||
                              '—'}
                          </code>
                        </span>
                      </div>
                    )}
                  </>
                )}
              </section>
            </div>
          )}

          {/* REGIONS TAB */}
          <div className="equip-tab-body" hidden={tab !== 'regions'}>
            <EquipmentRegionsEditor
              regions={regions}
              onChange={setRegions}
              levelLabel={levelLabel}
              isSteppedLevel={leveling.mode === 'stepped'}
              supportsMastery={target.kind === 'weapon'}
              disabled={readOnly}
            />
          </div>

          {/* ATTACHED MODIFICATIONS TAB */}
          {attachTargetKey && (
            <div className="equip-tab-body" hidden={tab !== 'mods'}>
              {allMods.length === 0 ? (
                <div className="regions-empty-zone">
                  <p className="regions-empty-zone__title">Nenhuma modificação cadastrada na ficha</p>
                  <small>
                    Crie encantamentos, melhorias ou talentos em{' '}
                    <strong>Equipamento → Modificações anexáveis</strong> e volte aqui para anexar.
                  </small>
                </div>
              ) : (
                <div className="mod-attach-list">
                  {allMods.map(mod => {
                    const attached = mod.attachedTargets.includes(attachTargetKey);
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        disabled={readOnly}
                        aria-pressed={attached}
                        className={`mod-attach-pill${attached ? ' is-active' : ''}`}
                        onClick={() =>
                          store.dispatch('setModificationAttachment', {
                            id: mod.id,
                            target: attachTargetKey,
                            attach: !attached
                          })
                        }
                      >
                        <span className="toggle-glow-dot" aria-hidden="true" />
                        <span className="mod-attach-pill__body">
                          <strong>{mod.name}</strong>
                          <small>
                            {mod.source}
                            {mod.numericBonus !== 0 ? ` · ${signed(mod.numericBonus)}` : ''}
                            {mod.diceExpression ? ` · +${mod.diceExpression}` : ''}
                            {mod.applyMode === 'contextual' ? ' · Contextual' : ' · Auto'}
                            {!mod.active ? ' · Inativa' : ''}
                          </small>
                        </span>
                        <span className="mod-attach-pill__state">
                          {attached ? 'Anexada' : 'Inativa'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {error && (
            <p className="rule-errors" role="alert">
              {error}
            </p>
          )}

          <footer className="equip-dialog-footer">
            <div className="equip-dialog-footer__left">
              {target.item && !readOnly && (
                <button
                  type="button"
                  className="btn btn--danger-ghost"
                  onClick={() => {
                    store.dispatch(target.kind === 'weapon' ? 'deleteWeapon' : 'deleteArmor', {
                      id: target.item!.id
                    });
                    onClose();
                  }}
                >
                  Excluir
                </button>
              )}
            </div>
            <div className="equip-dialog-footer__right">
              <button type="button" className="btn btn--ghost" onClick={onClose}>
                Cancelar
              </button>
              {!readOnly && (
                <button type="submit" className="btn btn--primary">
                  Salvar alterações
                </button>
              )}
            </div>
          </footer>
        </form>
      )}
    </dialog>
  );
};
