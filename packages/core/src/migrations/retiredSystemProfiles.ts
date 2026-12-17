import { createSkillTables, defaultTrainingStepsForTemplate } from '../character/skillTemplates.js';

/** Compatibility with documents saved before the full system selector was removed. */
export function restoreDndProfile(raw: Record<string, unknown>): Record<string, unknown> {
  if (raw.schemaVersion !== 4) return raw;
  const profiles = raw.systemProfiles as Record<string, Record<string, unknown>> | undefined;
  const profile = profiles?.dnd5e || (raw.systemId === 'dnd5e' && raw.dnd ? raw : null);
  if (!profile?.dnd || !profile.attributes || !Array.isArray(profile.resources)) {
    throw new Error('Esta ficha não contém o perfil anterior. Importe uma cópia da ficha anterior à troca de sistema.');
  }
  const result = structuredClone({
    ...raw,
    ...profile,
    schemaVersion: 3,
    info: { ...((raw.info as Record<string, unknown>) || {}), ...((profile.info as Record<string, unknown>) || {}) }
  }) as Record<string, unknown>;
  delete result.systemId;
  delete result.systemProfiles;
  delete result.recordRules;

  const recordRules = profile.recordRules as Record<string, Record<string, Record<string, unknown>>> | undefined;
  const library = (result.library as Record<string, unknown> | undefined) || {};
  for (const kind of ['weapons', 'armors', 'spells'] as const) {
    const records = kind === 'spells' ? result.spells : library[kind];
    if (!Array.isArray(records)) continue;
    const restored = records.map((record: Record<string, unknown>) => ({
      ...record,
      ...(recordRules?.[kind]?.[String(record.id)] || {})
    }));
    if (kind === 'spells') result.spells = restored;
    else library[kind] = restored;
  }

  const tormenta = (profiles?.tormenta20?.tormenta as {
    crafts?: Array<{ id: string; name: string }>;
    skills?: Record<string, { bonus?: number; trained?: boolean }>;
  } | undefined);
  const skillTables = createSkillTables();
  result.skillTables = skillTables;
  if (raw.systemId === 'tormenta20') skillTables.activeId = 'tormenta20';
  const tormentaTemplate = skillTables.templates.tormenta20!;
  for (const craft of tormenta?.crafts || []) {
    tormentaTemplate.push({
      key: `t20_${craft.id}`,
      name: `Ofício (${craft.name})`,
      ability: 'int',
      bonus: 0,
      trainingSteps: defaultTrainingStepsForTemplate('tormenta20')
    });
  }
  const dnd = result.dnd as { skills: Record<string, { trainingStepId: string | null }> };
  for (const skill of tormentaTemplate) {
    const state = tormenta?.skills?.[skill.key.slice(4)];
    skill.bonus = state?.bonus ?? 0;
    dnd.skills[skill.key] = { trainingStepId: state?.trained ? 'trained' : null };
  }
  return result;
}
