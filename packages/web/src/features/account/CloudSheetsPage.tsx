import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext.js';

export const CloudSheetsPage: React.FC = () => {
  const {
    activePage,
    account,
    remoteLocked,
    saveStatus,
    document: doc,
    currentRemoteEntry,
    remoteSheets,
    cloudFeedback,
    setCloudFeedback,
    refreshRemote,
    openRemoteSheet,
    createNewSheet,
    saveRemoteSheet,
    saveRemoteCopy,
    deleteRemoteSheet,
    exportCurrentSheet,
    importSheetFile,
    startLocalMigration,
    localImportModal,
    closeLocalImportModal,
    confirmLocalMigration,
    reloginWithRecovery,
    returnToLogin,
    logoutAccount
  } = useApp();

  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [selectedMigration, setSelectedMigration] = useState<number[]>([]);
  const [migrationError, setMigrationError] = useState('');
  const saveDialogRef = useRef<HTMLDialogElement | null>(null);
  const openDialogRef = useRef<HTMLDialogElement | null>(null);
  const migrateDialogRef = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (currentRemoteEntry?.id) setSelectedId(currentRemoteEntry.id);
  }, [currentRemoteEntry?.id]);

  useEffect(() => {
    const dialog = migrateDialogRef.current;
    if (!dialog) return;
    if (localImportModal && !dialog.open) {
      setSelectedMigration([]);
      setMigrationError('');
      dialog.showModal();
    } else if (!localImportModal && dialog.open) {
      dialog.close();
    }
  }, [localImportModal]);

  const user = account.user;
  const hasEntry = Boolean(currentRemoteEntry);
  const canDeleteEntry = Boolean(
    currentRemoteEntry && (!currentRemoteEntry.ownerId || currentRemoteEntry.ownerId === user?.id)
  );
  const isAccountDisabled = !user || saveStatus === 'expired' || remoteLocked;

  const accountLabel = remoteLocked
    ? 'Acesso à conta encerrado'
    : user
      ? `${user.name} · Fichas da sua conta`
      : account.unavailable
        ? 'Modo local · conexão com a conta indisponível.'
        : 'Modo local deste navegador';

  const sheetTitle = remoteLocked ? 'Sessão encerrada' : doc.character.info.name || 'Sem título';

  const storageDescription = remoteLocked
    ? 'Entre na mesma conta para recuperar sua edição.'
    : !user
      ? 'As alterações são salvas automaticamente neste navegador.'
      : ({
          empty: 'Salve esta ficha na conta ou comece a editar para ativar o salvamento automático.',
          pending: 'Alterações aguardando o salvamento automático na conta.',
          saving: 'Salvando na sua conta…',
          saved: 'Ficha salva na conta. O salvamento automático está ativo.',
          error: 'Falha ao salvar na conta. Abra Salvar ficha para tentar novamente ou baixar o JSON.',
          conflict: 'A ficha foi alterada em outra sessão. Abra Salvar ficha para guardar uma cópia ou baixar o JSON.',
          expired: 'Sessão encerrada. Sua edição permanece nesta página.'
        }[saveStatus] || '');

  const accountHint = !user
    ? 'Entre com Google para abrir e salvar fichas na sua conta.'
    : saveStatus === 'expired'
      ? 'Entre novamente na mesma conta para continuar o salvamento.'
      : '';

  const runAction = async (fn: () => Promise<boolean | void> | void, closeDialog?: HTMLDialogElement | null) => {
    if (busy) return;
    setBusy(true);
    setCloudFeedback('');
    try {
      const result = await fn();
      if (result !== false && closeDialog?.open) {
        closeDialog.close();
        if (closeDialog === saveDialogRef.current) {
          document.getElementById('btn-save-sheet')?.focus();
        } else if (closeDialog === openDialogRef.current) {
          document.getElementById('page-title')?.focus();
        }
      }
    } catch (error) {
      setCloudFeedback(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="sheet-page" id="page-sheets" data-sheet-page="sheets" hidden={activePage !== 'sheets'}>
        <section id="sheets" className="cloud-panel" aria-label="Gerenciar fichas">
          <div className="sheet-account">
            <div>
              <span className="sheet-eyebrow">Seu espaço</span>
              <p id="cloud-account">{accountLabel}</p>
            </div>
            <div className="cloud-actions">
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                data-cloud="login"
                hidden={remoteLocked ? false : user ? saveStatus !== 'expired' : !account.enabled || Boolean(account.unavailable)}
                disabled={busy}
                onClick={() => void runAction(() => reloginWithRecovery())}
              >
                Entrar com Google
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                data-cloud="home"
                hidden={Boolean(user)}
                disabled={busy || remoteLocked}
                onClick={() => void runAction(() => returnToLogin())}
              >
                Voltar ao início
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                data-cloud="logout"
                hidden={!user || remoteLocked}
                disabled={busy}
                onClick={() => void runAction(() => logoutAccount())}
              >
                Sair
              </button>
            </div>
          </div>

          <div className="sheet-current">
            <span className="sheet-eyebrow">Ficha atual</span>
            <h3 id="sheet-current-title">{sheetTitle}</h3>
            <p id="sheet-storage">{storageDescription}</p>
            <div className="sheet-primary-actions">
              <button
                type="button"
                className="btn"
                id="btn-save-sheet"
                aria-haspopup="dialog"
                aria-controls="save-sheet-dialog"
                disabled={busy || remoteLocked}
                onClick={() => saveDialogRef.current?.showModal()}
              >
                Salvar ficha
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                id="btn-open-sheet"
                aria-haspopup="dialog"
                aria-controls="open-sheet-dialog"
                disabled={busy || remoteLocked}
                onClick={() => {
                  openDialogRef.current?.showModal();
                  if (user && saveStatus !== 'expired') {
                    void runAction(async () => {
                      await refreshRemote();
                    });
                  }
                }}
              >
                Abrir ficha
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                id="btn-new"
                data-cloud="new"
                disabled={busy || remoteLocked}
                onClick={() => void runAction(() => createNewSheet())}
              >
                Nova ficha
              </button>
            </div>
          </div>

          <p className="sheet-feedback" id="cloud-feedback" role="status">
            {cloudFeedback}
          </p>

          <div className="sheet-danger">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              data-cloud="delete"
              hidden={!user || remoteLocked || !canDeleteEntry}
              disabled={busy || isAccountDisabled || !hasEntry || !canDeleteEntry}
              onClick={() => void runAction(() => deleteRemoteSheet())}
            >
              Excluir ficha da conta
            </button>
          </div>
        </section>
      </div>

      <dialog
        ref={saveDialogRef}
        id="save-sheet-dialog"
        className="sheet-dialog"
        aria-labelledby="save-sheet-title"
        onClose={() => document.getElementById('btn-save-sheet')?.focus()}
      >
        <header>
          <h2 id="save-sheet-title">Salvar ficha</h2>
          <button
            type="button"
            className="sheet-dialog-close"
            aria-label="Fechar"
            data-close=""
            onClick={() => saveDialogRef.current?.close()}
          >
            ×
          </button>
        </header>
        <p>Escolha onde guardar sua ficha.</p>
        <div className="sheet-choices">
          <button
            type="button"
            className="sheet-choice"
            data-cloud="save"
            disabled={busy || isAccountDisabled}
            onClick={() => void runAction(() => saveRemoteSheet(), saveDialogRef.current)}
          >
            <strong>Salvar na conta</strong>
            <span>Confirmar o salvamento da ficha na sua conta.</span>
          </button>
          <button
            type="button"
            className="sheet-choice"
            data-cloud="export"
            disabled={busy}
            onClick={() => void runAction(() => exportCurrentSheet(), saveDialogRef.current)}
          >
            <strong>Salvar como JSON</strong>
            <span>Baixar uma cópia completa para o seu dispositivo.</span>
          </button>
        </div>
        <p className="sheet-account-hint">{accountHint}</p>
        <button
          type="button"
          className="btn btn--ghost"
          data-cloud="copy"
          hidden={!user || !['conflict', 'error'].includes(saveStatus) || remoteLocked}
          disabled={busy || isAccountDisabled}
          onClick={() => void runAction(() => saveRemoteCopy(), saveDialogRef.current)}
        >
          Salvar como cópia na conta
        </button>
        <p className="sheet-feedback" role="status">
          {cloudFeedback}
        </p>
      </dialog>

      <dialog ref={openDialogRef} id="open-sheet-dialog" className="sheet-dialog" aria-labelledby="open-sheet-title">
        <header>
          <h2 id="open-sheet-title">Abrir ficha</h2>
          <button
            type="button"
            className="sheet-dialog-close"
            aria-label="Fechar"
            data-close=""
            onClick={() => openDialogRef.current?.close()}
          >
            ×
          </button>
        </header>
        <div className="sheet-open-account">
          <h3>Da sua conta</h3>
          <label htmlFor="cloud-sheets">Minhas fichas</label>
          <select
            id="cloud-sheets"
            disabled={busy || isAccountDisabled}
            value={selectedId}
            onChange={e => setSelectedId(e.target.value)}
          >
            <option value="">Selecione uma ficha</option>
            {remoteSheets.map(entry => (
              <option key={entry.id} value={entry.id}>
                {entry.title}
              </option>
            ))}
          </select>
          <p id="sheet-list-status" role="status">
            {user
              ? remoteSheets.length
                ? `${remoteSheets.length} ficha${remoteSheets.length === 1 ? '' : 's'} na conta.`
                : 'Você ainda não possui fichas na conta.'
              : ''}
          </p>
          <div className="cloud-actions">
            <button
              type="button"
              className="btn"
              data-cloud="open"
              disabled={busy || isAccountDisabled || !selectedId}
              onClick={() =>
                void runAction(async () => {
                  if (!selectedId) return false;
                  await openRemoteSheet(selectedId);
                }, openDialogRef.current)
              }
            >
              Abrir da conta
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              data-cloud="refresh"
              disabled={busy || isAccountDisabled}
              onClick={() =>
                void runAction(async () => {
                  await refreshRemote();
                })
              }
            >
              Atualizar lista
            </button>
          </div>
        </div>
        <p className="sheet-account-hint">{accountHint}</p>
        <div className="sheet-open-json">
          <h3>Do seu dispositivo</h3>
          <p>
            {user
              ? 'O arquivo será aberto como uma nova ficha na sua conta, após sua confirmação.'
              : 'O arquivo será aberto e salvo neste navegador.'}
          </p>
          <button
            type="button"
            className="btn btn--ghost"
            id="btn-open-json"
            disabled={busy || remoteLocked}
            onClick={() => fileInputRef.current?.click()}
          >
            Escolher arquivo JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            id="file-import"
            accept=".json,application/json"
            hidden
            onChange={async event => {
              const file = event.target.files?.[0];
              if (file) {
                await runAction(() => importSheetFile(file), openDialogRef.current);
              }
              event.target.value = '';
            }}
          />
        </div>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          data-cloud="migrate"
          hidden={!user || remoteLocked}
          disabled={busy || isAccountDisabled}
          onClick={() => void runAction(() => startLocalMigration())}
        >
          Importar fichas deste navegador para minha conta
        </button>
        <p className="sheet-feedback" role="status">
          {cloudFeedback}
        </p>
      </dialog>

      {localImportModal && (
      <dialog ref={migrateDialogRef} className="cloud-import" onClose={closeLocalImportModal}>
        <h2>Importar fichas deste navegador para minha conta</h2>
        <p>
          Este navegador pode ser compartilhado. Selecione somente as fichas que deseja enviar. Os
          originais locais serão preservados.
        </p>
        {localImportModal.map((candidate, index) => (
          <label key={candidate.key}>
            <input
              type="checkbox"
              checked={selectedMigration.includes(index)}
              onChange={e =>
                setSelectedMigration(prev =>
                  e.target.checked ? [...prev, index] : prev.filter(i => i !== index)
                )
              }
            />
            <span>{`${candidate.title} · ${candidate.source} · ${candidate.bytes} bytes`}</span>
          </label>
        ))}
        <p role="status">{migrationError}</p>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={async () => {
            if (!localImportModal || !selectedMigration.length) {
              setMigrationError('Selecione pelo menos uma ficha.');
              return;
            }
            setBusy(true);
            setMigrationError('');
            try {
              await confirmLocalMigration(selectedMigration.map(i => localImportModal[i]!));
            } catch (error) {
              setMigrationError(error instanceof Error ? error.message : String(error));
            } finally {
              setBusy(false);
            }
          }}
        >
          Confirmar importação das selecionadas
        </button>
        <button
          type="button"
          className="btn btn--ghost"
          disabled={busy}
          onClick={closeLocalImportModal}
        >
          Cancelar
        </button>
      </dialog>
      )}
    </>
  );
};
