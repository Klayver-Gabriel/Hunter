import React, { useEffect, useRef, useState } from 'react';
import {
  ABILITIES,
  uid,
  validateSystemProfile,
  type AbilityKey,
  type SkillTemplateRow,
  type SystemProfile
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import type { SheetListItem } from '../../infrastructure/remoteApi.js';
import { CampaignWorkspace } from './CampaignWorkspace.js';
import { SkillTrainingStepsEditor } from '../rules/SkillTrainingStepsEditor.js';
import { CheetsEmblem } from '../../components/brand/CheetsEmblem.js';

const PIX_KEY = '09590124356';

export const SheetPickerPage: React.FC = () => {
  const {
    screen,
    account,
    colorScheme,
    toggleLightDark,
    remoteApi,
    remoteSheets,
    sharedSheets,
    remoteSystems,
    remoteCampaigns,
    pickerFeedback,
    setPickerFeedback,
    refreshRemote,
    openRemoteSheet,
    createNewSheet,
    importSheetFile,
    logoutAccount,
    changeSheetSystem,
    createSystemProfile,
    saveSystemProfile,
    duplicateSystemProfile,
    deleteSystemProfile
  } = useApp();

  const [selectedNewSystem, setSelectedNewSystem] = useState('dnd5e');
  const [systemsOpen, setSystemsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pixFeedback, setPixFeedback] = useState('');
  const [optimisticLinks, setOptimisticLinks] = useState<Record<string, boolean>>({});

  // Sheet system change dialog
  const [changingEntry, setChangingEntry] = useState<SheetListItem | null>(null);
  const [pickedSystemId, setPickedSystemId] = useState('');
  const [sheetSystemFeedback, setSheetSystemFeedback] = useState('');
  const sheetSystemDialogRef = useRef<HTMLDialogElement | null>(null);

  // System editor dialog
  const [editingSystem, setEditingSystem] = useState<SystemProfile | null>(null);
  const [sysTitle, setSysTitle] = useState('');
  const [sysSkills, setSysSkills] = useState<SkillTemplateRow[]>([]);
  const [sysConfigJson, setSysConfigJson] = useState('');
  const [sysError, setSysError] = useState('');
  const systemEditorDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    if (remoteSystems.length > 0 && !remoteSystems.some(s => s.id === selectedNewSystem)) {
      setSelectedNewSystem(remoteSystems[0]!.id);
    }
  }, [remoteSystems, selectedNewSystem]);

  useEffect(() => {
    const dialog = sheetSystemDialogRef.current;
    if (!dialog) return;
    if (changingEntry && !dialog.open) dialog.showModal();
    else if (!changingEntry && dialog.open) dialog.close();
  }, [changingEntry]);

  useEffect(() => {
    const dialog = systemEditorDialogRef.current;
    if (!dialog) return;
    if (editingSystem && !dialog.open) dialog.showModal();
    else if (!editingSystem && dialog.open) dialog.close();
  }, [editingSystem]);

  const run = async (fn: () => Promise<{ message?: string } | boolean | void>) => {
    if (busy) return false;
    setBusy(true);
    setPickerFeedback('');
    try {
      const res = await fn();
      if (res && typeof res === 'object' && res.message) setPickerFeedback(res.message);
      return res !== false;
    } catch (error) {
      setPickerFeedback(error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openSystemEditor = (system: SystemProfile) => {
    setEditingSystem(structuredClone(system));
    setSysTitle(system.title);
    setSysSkills(structuredClone(system.config.skills));
    setSysConfigJson(
      JSON.stringify(
        {
          calculations: system.config.calculations,
          appearance: system.config.appearance,
          attributes: system.config.attributes,
          resources: system.config.resources
        },
        null,
        2
      )
    );
    setSysError('');
  };

  const systemsById = new Map(remoteSystems.map(s => [s.id, s]));

  return (
    <main
      id="sheet-picker"
      className="sheet-picker"
      aria-labelledby="picker-title"
      hidden={screen !== 'picker'}
    >
      <div className="picker-shell">
        <aside className="picker-rail" aria-label="CHEETS">
          <div className="picker-brand">
            <div className="picker-brand__mark">
              <CheetsEmblem variant="rail" interactive />
            </div>
            <a className="picker-brand__text" href="#picker-title" aria-label="CHEETS — suas fichas">
              <strong>CHEETS</strong>
              <small>Códice de Aventuras</small>
            </a>
          </div>
          <span className="picker-rail__ornament" aria-hidden="true" />
          <div className="picker-rail__footer">
            <button
              type="button"
              className="btn btn--ghost btn--sm picker-rail__theme"
              title={colorScheme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
              aria-label={colorScheme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
              onClick={toggleLightDark}
            >
              <span aria-hidden="true">◐</span>
              <span>{colorScheme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
            </button>
            <span className="picker-rail__dice" aria-hidden="true">
              d4 · d6 · d8 · d12 · d20
            </span>
          </div>
        </aside>

        <div className="picker-main">
          <header className="picker-heading">
            <div>
              <span className="sheet-eyebrow">Sua conta</span>
              <p id="picker-account">{screen === 'picker' ? (account.user?.name || '') : ''}</p>
            </div>
            <div className="picker-actions">
              <label className="picker-system-select">
                Sistema da nova ficha
                <select
                  id="picker-system-select"
                  value={selectedNewSystem}
                  onChange={e => setSelectedNewSystem(e.target.value)}
                >
                  {remoteSystems.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn btn--primary"
                id="picker-new"
                disabled={busy}
                onClick={() => void run(() => createNewSheet(selectedNewSystem))}
              >
                Nova ficha
              </button>
              <label className="btn btn--ghost" htmlFor="picker-file">
                Importar JSON
              </label>
              <input
                id="picker-file"
                type="file"
                accept=".json,application/json"
                hidden
                onChange={event => {
                  const file = event.target.files?.[0];
                  if (file) void run(() => importSheetFile(file));
                  event.target.value = '';
                }}
              />
              <button
                type="button"
                className="btn btn--ghost"
                id="picker-systems"
                aria-expanded={systemsOpen}
                aria-controls="system-library"
                disabled={busy}
                onClick={() => setSystemsOpen(prev => !prev)}
              >
                Gerenciar sistemas
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                id="picker-refresh"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await refreshRemote();
                  })
                }
              >
                Atualizar
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                id="picker-logout"
                disabled={busy}
                onClick={() => void run(() => logoutAccount())}
              >
                Sair
              </button>
            </div>
          </header>

          <p className="picker-feedback" id="picker-feedback" role="status" aria-live="polite">
            {pickerFeedback}
          </p>

          <section className="picker-sheets" aria-labelledby="picker-title">
            <div className="picker-section-title">
              <h1 id="picker-title">Suas fichas</h1>
              <span aria-hidden="true" />
            </div>
            <p className="picker-status" id="picker-status" role="status">
              {remoteSheets.length === 0
                ? 'Você ainda não tem fichas. Crie uma ou importe um arquivo JSON.'
                : `${remoteSheets.length} ficha${remoteSheets.length === 1 ? '' : 's'} na sua conta.`}
            </p>
            {remoteSheets.length === 0 && (
              <div className="picker-empty-banner" aria-hidden="true">
                <svg viewBox="0 0 48 48" fill="none">
                  <circle cx="24" cy="24" r="20" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 4" />
                  <path d="M24 8 28.5 19.5 40 24 28.5 28.5 24 40 19.5 28.5 8 24 19.5 19.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                  <circle cx="24" cy="24" r="3" fill="currentColor" />
                </svg>
                <div>
                  <strong>Sua mesa começa aqui</strong>
                  <span>Escolha um sistema acima e crie sua primeira ficha para iniciar a crônica.</span>
                </div>
              </div>
            )}
            <div className="picker-grid" id="picker-grid">
              {remoteSheets.map(entry => {
                const title = entry.title || 'Sem título';
                const currentSystem = systemsById.get(entry.systemId);
                const selectedCampaignsCount = remoteCampaigns.links.filter(
                  l => l.sheetId === entry.id
                ).length;

                return (
                  <article className="picker-card" data-sheet-id={entry.id} key={entry.id}>
                    <div className="picker-card__visual">
                      <span className="picker-card__portrait">
                        <span className="picker-card__icon" aria-hidden="true">
                          {title.trim().slice(0, 1).toUpperCase() || 'F'}
                        </span>
                        {entry.hasPortrait && (
                          <img
                            loading="lazy"
                            alt=""
                            src={`/api/sheets/${encodeURIComponent(entry.id)}/portrait`}
                          />
                        )}
                      </span>
                      <button
                        type="button"
                        className="picker-card__system"
                        data-sheet-system={entry.id}
                        aria-haspopup="dialog"
                        aria-controls="sheet-system-dialog"
                        aria-label={`Alterar sistema da ficha ${title}. Sistema atual: ${currentSystem?.title || 'não encontrado'}`}
                        disabled={busy || remoteSystems.length === 0}
                        onClick={() => {
                          setChangingEntry(entry);
                          setPickedSystemId(entry.systemId);
                          setSheetSystemFeedback('');
                        }}
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M12 2v20M2 12h20M5 5l14 14M19 5 5 19" />
                          <circle cx="12" cy="12" r="5" />
                        </svg>
                        <span>{currentSystem?.title || 'Sistema não encontrado'}</span>
                      </button>
                    </div>

                    <span className="picker-card__details">
                      <button
                        type="button"
                        className="picker-card__open"
                        aria-label={`Abrir ficha ${title}`}
                        disabled={busy}
                        onClick={() => void run(() => openRemoteSheet(entry.id))}
                      >
                        <strong>{title}</strong>
                        <span className="picker-card__open-hint">Abrir ficha</span>
                      </button>
                    </span>

                    {remoteCampaigns.campaigns.length > 0 && (
                      <details className="picker-card__campaigns">
                        <summary>Campanhas · {selectedCampaignsCount}</summary>
                        <div className="picker-card__campaign-options">
                          {remoteCampaigns.campaigns.map(campaign => {
                            const linkKey = `${campaign.id}:${entry.id}`;
                            const serverChecked = remoteCampaigns.links.some(
                              l => l.sheetId === entry.id && l.campaignId === campaign.id
                            );
                            const checked =
                              linkKey in optimisticLinks ? optimisticLinks[linkKey]! : serverChecked;
                            return (
                              <label key={campaign.id}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  aria-label={`${campaign.title} para ${title}`}
                                  onChange={e => {
                                    const nextChecked = e.target.checked;
                                    setOptimisticLinks(prev => ({ ...prev, [linkKey]: nextChecked }));
                                    void run(async () => {
                                      try {
                                        if (!remoteApi) return;
                                        if (nextChecked) {
                                          await remoteApi.linkCampaignCharacter(campaign.id, entry.id);
                                        } else {
                                          await remoteApi.unlinkCampaignCharacter(campaign.id, entry.id);
                                        }
                                        await refreshRemote();
                                      } finally {
                                        setOptimisticLinks(prev => {
                                          const next = { ...prev };
                                          delete next[linkKey];
                                          return next;
                                        });
                                      }
                                    });
                                  }}
                                />
                                <span>{campaign.title}</span>
                              </label>
                            );
                          })}
                        </div>
                      </details>
                    )}
                  </article>
                );
              })}
            </div>
          </section>

          {sharedSheets.length > 0 && (
            <section className="picker-section picker-section--shared" aria-labelledby="shared-sheets-heading">
              <div className="picker-section__head">
                <span className="sheet-eyebrow">Acesso em grupo</span>
                <h2 id="shared-sheets-heading">Compartilhadas comigo</h2>
              </div>
              <div className="picker-grid" id="shared-picker-grid">
                {sharedSheets.map(entry => {
                  const title = entry.title || 'Sem título';
                  return (
                    <article
                      className="picker-card picker-card--shared"
                      data-shared-sheet-id={entry.id}
                      key={entry.id}
                    >
                      <div className="picker-card__visual">
                        <span className="picker-card__portrait">
                          <span className="picker-card__icon" aria-hidden="true">
                            {title.trim().slice(0, 1).toUpperCase() || 'F'}
                          </span>
                          {entry.hasPortrait && (
                            <img
                              loading="lazy"
                              alt=""
                              src={`/api/sheets/${encodeURIComponent(entry.id)}/portrait`}
                            />
                          )}
                        </span>
                      </div>
                      <span className="picker-card__details">
                        <button
                          type="button"
                          className="picker-card__open"
                          aria-label={`Abrir ficha compartilhada ${title}`}
                          disabled={busy}
                          onClick={() => void run(() => openRemoteSheet(entry.id))}
                        >
                          <strong>{title}</strong>
                          <span className="picker-card__open-hint">
                            {entry.ownerName} · {entry.campaignTitle}
                          </span>
                          <span className={`role-badge ${entry.canEdit ? 'role-badge--edit' : 'role-badge--view'}`}>
                            {entry.canEdit ? 'Pode editar' : 'Somente visualização'}
                          </span>
                        </button>
                      </span>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          <CampaignWorkspace />

          <section
            className="system-library"
            id="system-library"
            hidden={!systemsOpen}
            aria-labelledby="system-library-title"
          >
            <header>
              <div>
                <span className="sheet-eyebrow">Biblioteca da conta</span>
                <h2 id="system-library-title">Sistemas de jogo</h2>
              </div>
              <button
                type="button"
                className="btn"
                id="system-create"
                disabled={busy}
                onClick={() => {
                  const source = remoteSystems.find(item => item.id === 'dnd5e') || remoteSystems[0];
                  if (source) {
                    void run(() =>
                      createSystemProfile({ title: 'Novo sistema', config: structuredClone(source.config) })
                    );
                  }
                }}
              >
                Criar sistema
              </button>
            </header>
            <p>Perícias, cálculos, atributos, recursos e aparência compartilhados pelas fichas vinculadas.</p>
            <div id="system-list">
              {remoteSystems.map(system => {
                const count = remoteSheets.filter(e => e.systemId === system.id).length;
                const isBuiltin = system.id === 'dnd5e' || system.id === 'tormenta20';
                return (
                  <article className="system-list-row" key={system.id}>
                    <div>
                      <strong>{system.title}</strong>
                      <span>
                        {count} ficha{count === 1 ? '' : 's'} vinculada{count === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="cloud-actions">
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        disabled={busy}
                        onClick={() => openSystemEditor(system)}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        disabled={busy}
                        onClick={() => void run(() => duplicateSystemProfile(system))}
                      >
                        Duplicar
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        disabled={busy || isBuiltin || count > 0}
                        title={
                          isBuiltin
                            ? 'Os sistemas padrão não podem ser excluídos.'
                            : count > 0
                              ? 'Desvincule as fichas antes de excluir este sistema.'
                              : 'Excluir sistema'
                        }
                        onClick={() => void run(() => deleteSystemProfile(system))}
                      >
                        Excluir
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          <section className="developer-support" aria-labelledby="developer-support-title">
            <div className="developer-support__mark" aria-hidden="true">
              PIX
            </div>
            <div className="developer-support__copy">
              <h2 id="developer-support-title">Apoiar o projeto</h2>
              <p>Contribuições via PIX ajudam a manter o CHEETS.</p>
            </div>
            <div className="developer-support__pix">
              <span>Chave PIX</span>
              <code id="picker-pix-key">{PIX_KEY}</code>
              <button
                className="btn btn--ghost btn--sm"
                id="picker-copy-pix"
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(PIX_KEY);
                    setPixFeedback('Chave PIX copiada.');
                  } catch {
                    setPixFeedback('Não foi possível copiar. Selecione e copie a chave PIX acima.');
                  }
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <rect x="8" y="8" width="12" height="12" rx="2" />
                  <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
                </svg>
                Copiar chave
              </button>
              <p id="picker-pix-feedback" role="status" aria-live="polite">
                {pixFeedback}
              </p>
            </div>
          </section>
        </div>
      </div>

      <dialog
        ref={sheetSystemDialogRef}
        className="sheet-system-dialog"
        id="sheet-system-dialog"
        aria-labelledby="sheet-system-title"
        onClose={() => setChangingEntry(null)}
        onClick={e => {
          if (e.target === e.currentTarget) setChangingEntry(null);
        }}
      >
        <form onSubmit={e => e.preventDefault()}>
          <header>
            <div>
              <span className="sheet-eyebrow">Sistema desta ficha</span>
              <h2 id="sheet-system-title">Alterar sistema</h2>
            </div>
            <button
              type="button"
              className="sheet-dialog-close"
              data-sheet-system-close=""
              aria-label="Fechar"
              onClick={() => setChangingEntry(null)}
            >
              ×
            </button>
          </header>
          <p id="sheet-system-description">
            Os padrões do sistema serão aplicados; os ajustes desta ficha permanecem individuais.
          </p>
          <div
            id="sheet-system-options"
            className="sheet-system-options"
            role="radiogroup"
            aria-labelledby="sheet-system-title"
          >
            {remoteSystems.map(system => (
              <label className="sheet-system-option" key={system.id}>
                <input
                  type="radio"
                  name="sheet-system"
                  value={system.id}
                  checked={pickedSystemId === system.id}
                  onChange={() => setPickedSystemId(system.id)}
                />
                <span className="sheet-system-option__text">
                  <strong>{system.title}</strong>
                  <small>
                    {changingEntry?.systemId === system.id
                      ? 'Sistema atual'
                      : pickedSystemId === system.id
                        ? 'Sistema selecionado'
                        : 'Padrões aplicados com ajustes locais preservados'}
                  </small>
                </span>
              </label>
            ))}
          </div>
          <p id="sheet-system-feedback" role="status" aria-live="polite">
            {sheetSystemFeedback}
          </p>
          <footer>
            <button
              type="button"
              className="btn btn--ghost"
              data-sheet-system-close=""
              onClick={() => setChangingEntry(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn"
              id="sheet-system-confirm"
              disabled={busy || remoteSystems.length === 0}
              onClick={async () => {
                if (!changingEntry || !pickedSystemId) return;
                if (pickedSystemId === changingEntry.systemId) {
                  setChangingEntry(null);
                  return;
                }
                const ok = await run(() => changeSheetSystem(changingEntry.id, pickedSystemId));
                if (ok) {
                  setSheetSystemFeedback('Sistema da ficha atualizado.');
                  setChangingEntry(null);
                }
              }}
            >
              Confirmar sistema
            </button>
          </footer>
        </form>
      </dialog>

      <dialog
        ref={systemEditorDialogRef}
        className="system-editor"
        id="system-editor"
        aria-labelledby="system-editor-title"
        onClose={() => setEditingSystem(null)}
        onClick={e => {
          if (e.target === e.currentTarget) setEditingSystem(null);
        }}
      >
        <form
          id="system-editor-form"
          onSubmit={async event => {
            event.preventDefault();
            if (!editingSystem) return;
            try {
              const advanced = JSON.parse(sysConfigJson) as Record<string, unknown>;
              const next = validateSystemProfile({
                ...editingSystem,
                title: sysTitle,
                config: {
                  ...advanced,
                  skills: sysSkills.map(s => ({
                    ...s,
                    name: s.name.trim(),
                    bonus: Number(s.bonus),
                    trainingSteps: (s.trainingSteps || []).map(step => ({
                      id: step.id,
                      name: step.name.trim(),
                      bonus: Number(step.bonus),
                      ...(step.rollExpression?.trim()
                        ? { rollExpression: step.rollExpression.trim() }
                        : {})
                    }))
                  }))
                }
              });
              const ok = await run(() => saveSystemProfile(next));
              if (ok) setEditingSystem(null);
            } catch (error) {
              setSysError(error instanceof Error ? error.message : String(error));
            }
          }}
        >
          <header>
            <div>
              <span className="sheet-eyebrow">Sistema da conta</span>
              <h2 id="system-editor-title">Editar sistema</h2>
            </div>
            <button
              type="button"
              className="sheet-dialog-close"
              data-system-close=""
              aria-label="Fechar"
              onClick={() => setEditingSystem(null)}
            >
              ×
            </button>
          </header>

          <label className="system-title-field">
            Título
            <input
              name="title"
              maxLength={120}
              required
              value={sysTitle}
              onChange={e => setSysTitle(e.target.value)}
            />
          </label>

          <div className="system-skills-heading">
            <h3>Perícias</h3>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              id="system-skill-add"
              onClick={() =>
                setSysSkills(prev => [
                  ...prev,
                  {
                    key: uid('skill'),
                    name: 'Nova perícia',
                    ability: 'int',
                    bonus: 0,
                    trainingSteps: [{ id: uid('step'), name: 'Treinado', bonus: 2 }]
                  }
                ])
              }
            >
              + Perícia
            </button>
          </div>

          <div className="system-skill-rows" id="system-skill-rows">
            {sysSkills.map((skill, idx) => (
              <div className="system-skill-row" data-skill-key={skill.key} key={skill.key}>
                <label>
                  Perícia
                  <input
                    data-skill-name=""
                    value={skill.name}
                    maxLength={120}
                    required
                    onChange={e =>
                      setSysSkills(prev =>
                        prev.map((s, i) => (i === idx ? { ...s, name: e.target.value } : s))
                      )
                    }
                  />
                </label>
                <label>
                  Atributo
                  <select
                    data-skill-ability=""
                    value={skill.ability}
                    onChange={e =>
                      setSysSkills(prev =>
                        prev.map((s, i) =>
                          i === idx ? { ...s, ability: e.target.value as AbilityKey } : s
                        )
                      )
                    }
                  >
                    {ABILITIES.map(a => (
                      <option key={a.key} value={a.key}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Bônus
                  <input
                    data-skill-bonus=""
                    type="number"
                    step="any"
                    value={skill.bonus}
                    required
                    onChange={e =>
                      setSysSkills(prev =>
                        prev.map((s, i) => (i === idx ? { ...s, bonus: Number(e.target.value) } : s))
                      )
                    }
                  />
                </label>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  data-skill-remove=""
                  onClick={() => setSysSkills(prev => prev.filter((_, i) => i !== idx))}
                >
                  Remover
                </button>
                <SkillTrainingStepsEditor
                  skillKey={skill.key}
                  skillName={skill.name}
                  steps={skill.trainingSteps || []}
                  onChange={nextSteps =>
                    setSysSkills(prev =>
                      prev.map((s, i) => (i === idx ? { ...s, trainingSteps: nextSteps } : s))
                    )
                  }
                  onApplyToAll={templateSteps =>
                    setSysSkills(prev =>
                      prev.map(s => ({
                        ...s,
                        trainingSteps: templateSteps.map(step => ({ ...step }))
                      }))
                    )
                  }
                />
              </div>
            ))}
          </div>

          <details className="system-advanced">
            <summary>Outras regras, atributos, recursos e aparência</summary>
            <p>Edite estes dados em JSON. Os valores atuais do personagem permanecem na ficha.</p>
            <label htmlFor="system-config-json">Configuração adicional</label>
            <textarea
              id="system-config-json"
              rows={16}
              spellCheck={false}
              value={sysConfigJson}
              onChange={e => setSysConfigJson(e.target.value)}
            />
          </details>

          <p className="system-editor-error" id="system-editor-error" role="alert" hidden={!sysError}>
            {sysError}
          </p>

          <footer>
            <button
              type="button"
              className="btn btn--ghost"
              data-system-close=""
              onClick={() => setEditingSystem(null)}
            >
              Cancelar
            </button>
            <button type="submit" className="btn" disabled={busy}>
              Salvar sistema
            </button>
          </footer>
        </form>
      </dialog>
    </main>
  );
};
