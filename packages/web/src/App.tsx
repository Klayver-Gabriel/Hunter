import React from 'react';
import { AppProvider, useApp, type SaveIndicatorStatus } from './context/AppContext.js';
import { LoginScreen } from './features/auth/LoginScreen.js';
import { RecoveryScreen } from './features/auth/RecoveryScreen.js';
import { SheetPickerPage } from './features/picker/SheetPickerPage.js';
import { GuildNavSidebar } from './features/navigation/GuildNavSidebar.js';
import { WorkspaceHeader } from './features/navigation/WorkspaceHeader.js';
import { CloudSheetsPage } from './features/account/CloudSheetsPage.js';
import { OverviewPage } from './features/overview/OverviewPage.js';
import { PortraitEditorDialog } from './features/overview/PortraitEditorDialog.js';
import { RulesPage } from './features/rules/RulesPage.js';
import { SkillTemplateEditorDialog } from './features/rules/SkillTemplateEditorDialog.js';
import { EquipmentPage } from './features/equipment/EquipmentPage.js';
import { ArmoryPage } from './features/equipment/ArmoryPage.js';
import { LibraryPage } from './features/equipment/LibraryPage.js';
import { RecordsPage } from './features/records/RecordsPage.js';
import { TemporalEffectsPage } from './features/temporal/TemporalEffectsPage.js';
import { RulesDialog } from './features/temporal/RulesDialog.js';
import { CalculationsPage } from './features/customization/CalculationsPage.js';
import { ComponentEditorDialog } from './features/customization/ComponentEditorDialog.js';
import { ComponentNamesDialog } from './features/customization/ComponentNamesDialog.js';
import { ThemeEditorDialog } from './features/customization/ThemeEditorDialog.js';
import { ThemeGalleryDialog } from './features/customization/ThemeGalleryDialog.js';
import { SheetShareDialog } from './features/sharing/SheetShareDialog.js';
import { DiceRollTray } from './components/dice/DiceRollTray.js';
import { EntryModal } from './components/common/EntryModal.js';

const SAVE_STATUS_LABELS: Record<SaveIndicatorStatus, string> = {
  empty: 'Nenhuma ficha remota aberta',
  pending: 'Alterações pendentes',
  saving: 'Salvando…',
  saved: 'Salvo',
  error: 'Erro ao salvar',
  conflict: 'Conflito de versão',
  expired: 'Entre novamente para salvar'
};

const CheetsShell: React.FC = () => {
  const { screen, mode, activePage, readOnly, removingComponents, saveStatus } = useApp();
  const isWorkspace = screen === 'workspace';
  const isErrorStatus = saveStatus === 'error' || saveStatus === 'conflict' || saveStatus === 'expired';

  return (
    <>
      <LoginScreen />
      <SheetPickerPage />

      {screen === 'recovery' ? (
        <RecoveryScreen />
      ) : (
        <>
          <GuildNavSidebar />

          <main
            id="app"
            data-active-area={activePage}
            className={`${readOnly ? 'sheet-readonly' : ''} ${removingComponents ? 'is-removing-components' : ''}`.trim()}
            hidden={!isWorkspace}
          >
            <WorkspaceHeader />
            <CloudSheetsPage />
            <OverviewPage />
            <RulesPage />
            <ArmoryPage />
            <EquipmentPage />
            <LibraryPage />
            <RecordsPage />
            <CalculationsPage />
            <TemporalEffectsPage />
            <footer className="app-footer">
              <span>
                {mode === 'local'
                  ? 'Cheets · Armazenamento neste navegador'
                  : 'Cheets · Fichas da sua conta'}
              </span>
              <span className="app-footer__sigil" aria-hidden="true">
                ✦ d20
              </span>
            </footer>
          </main>

          <PortraitEditorDialog />
          <SkillTemplateEditorDialog />
          <ComponentEditorDialog />
          <ComponentNamesDialog />
          <RulesDialog />
          <ThemeEditorDialog />
          <ThemeGalleryDialog />
          <SheetShareDialog />
          <EntryModal />
        </>
      )}

      <DiceRollTray />

      <div
        className={`save-indicator ${saveStatus === 'saving' ? 'saving' : ''} ${isErrorStatus ? 'save-error' : ''}`.trim()}
        id="save-indicator"
        role="status"
        hidden={!isWorkspace && screen !== 'recovery'}
      >
        <span className="save-indicator__dot" />
        <span id="save-indicator-text">{SAVE_STATUS_LABELS[saveStatus]}</span>
      </div>
    </>
  );
};

export const App: React.FC = () => (
  <AppProvider>
    <CheetsShell />
  </AppProvider>
);
