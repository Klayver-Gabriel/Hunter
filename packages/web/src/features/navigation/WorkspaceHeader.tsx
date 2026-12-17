import React from 'react';
import { displayName } from '@cheets/core';
import {
  EQUIPMENT_PAGES,
  PAGE_DESCRIPTIONS,
  useApp,
  type PageKey
} from '../../context/AppContext.js';
import { CheetsEmblem } from '../../components/brand/CheetsEmblem.js';

const AREA_MOTIFS: Record<PageKey, string> = {
  sheets: 'Cofre de Fichas',
  'guild-card': 'Brasão do Personagem',
  'dnd-rules': 'Exploração & Testes',
  equipment: 'Forja & Equipamento',
  armory: 'Lâmina & Maestria',
  library: 'Acervo de Arsenal',
  records: 'Grimório & Crônicas',
  calculations: 'Engrenagens do Sistema',
  temporal: 'Tempo & Anomalias'
};

const DEFAULT_PAGE_TITLES: Record<PageKey, string> = {
  sheets: 'Ficha e conta',
  'guild-card': 'Visão geral',
  'dnd-rules': 'Perícias',
  equipment: 'Equipamento',
  armory: 'Arsenal',
  library: 'Biblioteca',
  records: 'Registros',
  calculations: 'Configurações',
  temporal: 'Efeitos'
};

export const WorkspaceHeader: React.FC = () => {
  const {
    mode,
    account,
    readOnly,
    isSheetOwner,
    shareAccessNote,
    document: doc,
    store,
    activePage,
    selectPage,
    pageTitleOverride,
    pageDescriptionOverride,
    colorScheme,
    themeStatus,
    removingComponents,
    toggleRemovingComponents,
    toggleLightDark,
    setNameEditorOpen,
    setSheetShareOpen,
    openThemeEditor,
    openThemeGallery,
    showPicker
  } = useApp();

  const char = doc.character;
  const appearance = doc.sheetAppearance;
  const isHidden = (sectionId: string) => Boolean(appearance.components[`section:${sectionId}`]?.hidden);

  const profiles = store.getSystemProfiles();
  const profile = profiles.find(item => item.id === char.systemId);
  const builtInNames: Record<string, string> = { dnd5e: 'D&D 5e', tormenta20: 'Tormenta20' };
  const systemName =
    profile?.title || char.systemTitle || builtInNames[char.systemId] || char.systemId || '';

  const resolvedTitle =
    pageTitleOverride ??
    (activePage === 'calculations' || activePage === 'sheets'
      ? DEFAULT_PAGE_TITLES[activePage]
      : displayName(char, appearance, `section:${activePage}`, DEFAULT_PAGE_TITLES[activePage]));
  const resolvedDescription = pageDescriptionOverride ?? PAGE_DESCRIPTIONS[activePage];
  const showEquipmentSubNav = EQUIPMENT_PAGES.includes(activePage);

  return (
    <>
      <p
        className="sheet-access-note"
        id="sheet-access-note"
        role="status"
        hidden={!readOnly && !shareAccessNote}
      >
        {shareAccessNote || 'Ficha compartilhada para consulta. O dono e o mestre da campanha podem editar.'}
      </p>

      <header className="workspace-heading">
        <div className="workspace-heading__copy">
          <span className="workspace-heading__motif">{AREA_MOTIFS[activePage]}</span>
          <h2 id="page-title" tabIndex={-1}>
            {resolvedTitle}
          </h2>
          <p id="page-description">{resolvedDescription}</p>
        </div>
        <div className="workspace-system" id="workspace-system" hidden={!systemName}>
          <CheetsEmblem variant="compact" className="workspace-system__mark" />
          <span>
            <small>Sistema ativo</small>
            <strong id="workspace-system-name">{systemName}</strong>
          </span>
        </div>
      </header>

      <div className="top-actions">
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          id="btn-my-sheets"
          hidden={mode !== 'remote'}
          onClick={() => void showPicker()}
        >
          {account.user ? 'Minhas fichas' : 'Entrar'}
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          id="btn-share-sheet"
          hidden={!isSheetOwner}
          onClick={() => setSheetShareOpen(true)}
        >
          Compartilhar
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          id="btn-theme"
          title={colorScheme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
          aria-label={colorScheme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
          onClick={toggleLightDark}
        >
          <span aria-hidden="true">◐</span>
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          id="btn-theme-editor"
          onClick={() => openThemeEditor()}
        >
          Personalizar
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          id="btn-theme-gallery"
          onClick={() => openThemeGallery()}
        >
          Galeria de temas
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          id="btn-edit-names"
          disabled={readOnly}
          onClick={() => setNameEditorOpen(true)}
        >
          Editar componentes
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          id="btn-remove-components"
          aria-pressed={removingComponents}
          disabled={readOnly}
          onClick={toggleRemovingComponents}
        >
          {removingComponents ? 'Concluir remoção' : 'Remover componentes'}
        </button>
      </div>

      <nav className="equipment-navigation" aria-label="Áreas de equipamento" hidden={!showEquipmentSubNav}>
        {(
          [
            {
              key: 'equipment',
              fallback: 'Equipamento',
              icon: (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m8 3-5 5 4 4v9h10v-9l4-4-5-5-4 3z" />
                  <path d="M9 3a3 3 0 0 0 6 0" />
                </svg>
              )
            },
            {
              key: 'armory',
              fallback: 'Arsenal',
              icon: (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m5 19 12-12M14 3h7v7L8 20l-4-4L14 3Z" />
                  <path d="m3 14 7 7M3 21l3-3" />
                </svg>
              )
            },
            {
              key: 'library',
              fallback: 'Biblioteca',
              icon: (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 4h4v16H4zM10 4h4v16h-4zM16 5l3-1 4 15-3 1z" />
                </svg>
              )
            }
          ] as const
        ).map(item => {
          const label = displayName(char, appearance, `section:${item.key}`, item.fallback);
          const hidden = isHidden(item.key);
          return (
            <a
              key={item.key}
              className="equipment-navigation__link"
              data-page-link=""
              data-component-hidden={hidden ? '' : undefined}
              href={`#${item.key}`}
              aria-controls={`page-${item.key}`}
              aria-current={activePage === item.key ? 'page' : undefined}
              aria-label={label}
              title={label}
              onClick={event => {
                event.preventDefault();
                selectPage(item.key, { focus: true, push: true });
              }}
            >
              {item.icon}
              <span data-nav-label="">{label}</span>
            </a>
          );
        })}
      </nav>

      <p id="theme-status" role="status">
        {themeStatus}
      </p>
      <p id="component-removal-hint" role="status" hidden={!removingComponents}>
        Use × para remover um componente da tela. Você pode restaurá-lo em Editar componentes.
      </p>
    </>
  );
};
