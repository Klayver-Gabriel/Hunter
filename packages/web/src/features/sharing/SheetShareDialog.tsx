import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext.js';
import type { SheetSharesOverviewResponse } from '../../infrastructure/remoteApi.js';

type ExpirationPreset = 'never' | '24h' | '7d' | '30d';

function computeExpiresAt(preset: ExpirationPreset): string | null {
  if (preset === 'never') return null;
  const hours = preset === '24h' ? 24 : preset === '7d' ? 24 * 7 : 24 * 30;
  return new Date(Date.now() + hours * 3600 * 1000).toISOString();
}

function formatExpiration(expiresAt: string | null): string {
  if (!expiresAt) return 'Sem expiração';
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return 'Sem expiração';
  return `Expira em ${date.toLocaleDateString('pt-BR')}`;
}

export const SheetShareDialog: React.FC = () => {
  const {
    sheetShareOpen,
    setSheetShareOpen,
    remoteApi,
    currentRemoteEntry
  } = useApp();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [overview, setOverview] = useState<SheetSharesOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const [selectedCampaignId, setSelectedCampaignId] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [campaignPermission, setCampaignPermission] = useState<'view' | 'edit'>('view');

  const [linkPermission, setLinkPermission] = useState<'view' | 'edit'>('view');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkExpiry, setLinkExpiry] = useState<ExpirationPreset>('never');
  const [generatedUrl, setGeneratedUrl] = useState('');

  const sheetId = currentRemoteEntry?.id || '';

  const loadOverview = useCallback(async () => {
    if (!remoteApi || !sheetId) return;
    setLoading(true);
    setErrorMessage('');
    try {
      const data = await remoteApi.getSheetShares(sheetId);
      setOverview(data);
      const firstCampaignWithMembers =
        data.campaigns.find(c => c.members.length > 0) || data.campaigns[0];
      setSelectedCampaignId(prev =>
        data.campaigns.some(c => c.id === prev) ? prev : firstCampaignWithMembers?.id || ''
      );
      const activeCampaign =
        data.campaigns.find(c => c.id === (selectedCampaignId || firstCampaignWithMembers?.id)) ||
        firstCampaignWithMembers;
      setSelectedUserId(prev =>
        activeCampaign?.members.some(m => m.id === prev) ? prev : activeCampaign?.members[0]?.id || ''
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Não foi possível carregar os compartilhamentos.'
      );
    } finally {
      setLoading(false);
    }
  }, [remoteApi, sheetId, selectedCampaignId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (sheetShareOpen && !dialog.open) {
      setStatusMessage('');
      setErrorMessage('');
      setGeneratedUrl('');
      dialog.showModal();
      void loadOverview();
    } else if (!sheetShareOpen && dialog.open) {
      dialog.close();
    }
  }, [sheetShareOpen, loadOverview]);

  const activeCampaign = overview?.campaigns.find(c => c.id === selectedCampaignId) || null;

  useEffect(() => {
    if (!activeCampaign) {
      setSelectedUserId('');
      return;
    }
    if (!activeCampaign.members.some(m => m.id === selectedUserId)) {
      setSelectedUserId(activeCampaign.members[0]?.id || '');
    }
  }, [activeCampaign, selectedUserId]);

  const copyText = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setStatusMessage('Link copiado para a área de transferência.');
    } catch {
      setStatusMessage('Não foi possível copiar automaticamente. Copie o link exibido abaixo.');
    }
  };

  const handleGrantCampaignShare = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!remoteApi || !sheetId || !selectedCampaignId || !selectedUserId) return;
    setBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      await remoteApi.upsertSheetShare(sheetId, {
        campaignId: selectedCampaignId,
        targetUserId: selectedUserId,
        permission: campaignPermission
      });
      await loadOverview();
      setStatusMessage('Permissão de compartilhamento na campanha atualizada.');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Erro ao compartilhar ficha.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleCampaignShare = async (
    campaignId: string,
    targetUserId: string,
    nextPermission: 'view' | 'edit'
  ) => {
    if (!remoteApi || !sheetId) return;
    setBusy(true);
    setErrorMessage('');
    try {
      await remoteApi.upsertSheetShare(sheetId, {
        campaignId,
        targetUserId,
        permission: nextPermission
      });
      await loadOverview();
      setStatusMessage(
        nextPermission === 'edit'
          ? 'Acesso alterado para visualização e edição.'
          : 'Acesso alterado para somente visualização.'
      );
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Erro ao alterar permissão.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeCampaignShare = async (shareId: string) => {
    if (!remoteApi || !sheetId) return;
    setBusy(true);
    setErrorMessage('');
    try {
      await remoteApi.revokeSheetShare(sheetId, shareId);
      await loadOverview();
      setStatusMessage('Compartilhamento revogado.');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Erro ao revogar acesso.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLink = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!remoteApi || !sheetId) return;
    setBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const created = await remoteApi.createSheetShareLink(sheetId, {
        permission: linkPermission,
        label: linkLabel.trim(),
        expiresAt: computeExpiresAt(linkExpiry)
      });
      const url = `${window.location.origin}/?sheetShare=${encodeURIComponent(created.token)}`;
      setGeneratedUrl(url);
      setLinkLabel('');
      await loadOverview();
      await copyText(url);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Erro ao gerar link.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleLinkPermission = async (linkId: string, nextPermission: 'view' | 'edit') => {
    if (!remoteApi || !sheetId) return;
    setBusy(true);
    setErrorMessage('');
    try {
      await remoteApi.updateSheetShareLink(sheetId, linkId, { permission: nextPermission });
      await loadOverview();
      setStatusMessage('Permissão do link atualizada.');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Erro ao atualizar link.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeLink = async (linkId: string) => {
    if (!remoteApi || !sheetId) return;
    setBusy(true);
    setErrorMessage('');
    try {
      await remoteApi.revokeSheetShareLink(sheetId, linkId);
      await loadOverview();
      setStatusMessage('Link revogado. Ele não pode mais ser usado.');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Erro ao revogar link.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="modal share-sheet-dialog"
      id="sheet-share-dialog"
      aria-labelledby="sheet-share-title"
      onClose={() => {
        setSheetShareOpen(false);
        document.getElementById('btn-share-sheet')?.focus();
      }}
      onClick={event => {
        if (event.target === event.currentTarget) setSheetShareOpen(false);
      }}
    >
      <div className="share-sheet-dialog__content">
        <header className="share-sheet-dialog__header">
          <div>
            <span className="sheet-eyebrow">Acesso controlado</span>
            <h2 id="sheet-share-title">Compartilhar ficha</h2>
          </div>
          <button
            type="button"
            className="sheet-dialog-close"
            aria-label="Fechar"
            onClick={() => setSheetShareOpen(false)}
          >
            ×
          </button>
        </header>

        <p className="share-sheet-dialog__intro">
          Compartilhe apenas esta ficha com participantes da sua campanha ou gere um link direto.
          O compartilhamento não expõe outras fichas nem dados da campanha.
        </p>

        {loading && <p role="status">Carregando compartilhamentos…</p>}

        <section className="share-section" aria-labelledby="share-campaign-heading">
          <h3 id="share-campaign-heading">Compartilhar na campanha</h3>
          {overview && overview.campaigns.length === 0 ? (
            <p className="share-section__empty">
              Você ainda não participa de nenhuma campanha para compartilhar diretamente com membros.
            </p>
          ) : (
            <form className="share-form" onSubmit={handleGrantCampaignShare}>
              <label>
                Campanha
                <select
                  id="share-campaign-select"
                  value={selectedCampaignId}
                  disabled={busy || !overview?.campaigns.length}
                  onChange={e => setSelectedCampaignId(e.target.value)}
                >
                  {(overview?.campaigns || []).map(campaign => (
                    <option key={campaign.id} value={campaign.id}>
                      {campaign.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Participante
                <select
                  id="share-member-select"
                  value={selectedUserId}
                  disabled={busy || !activeCampaign?.members.length}
                  onChange={e => setSelectedUserId(e.target.value)}
                >
                  {activeCampaign?.members.length ? (
                    activeCampaign.members.map(member => (
                      <option key={member.id} value={member.id}>
                        {member.name} ({member.role === 'master' ? 'Mestre' : 'Jogador'})
                      </option>
                    ))
                  ) : (
                    <option value="">Nenhum outro participante na campanha</option>
                  )}
                </select>
              </label>
              <label>
                Nível de acesso
                <select
                  id="share-campaign-permission"
                  value={campaignPermission}
                  disabled={busy}
                  onChange={e => setCampaignPermission(e.target.value as 'view' | 'edit')}
                >
                  <option value="view">Somente visualização</option>
                  <option value="edit">Visualização e edição</option>
                </select>
              </label>
              <button
                type="submit"
                className="btn btn--primary btn--sm"
                id="btn-grant-campaign-share"
                disabled={busy || !selectedCampaignId || !selectedUserId}
              >
                Conceder acesso
              </button>
            </form>
          )}

          {overview && overview.campaignShares.length > 0 && (
            <ul className="share-list" id="campaign-shares-list">
              {overview.campaignShares.map(share => (
                <li key={share.id} className="share-list__item" data-share-id={share.id}>
                  <div className="share-list__info">
                    <strong>{share.targetUserName}</strong>
                    <small>
                      {share.campaignTitle} ·{' '}
                      {share.permission === 'edit' ? 'Pode editar' : 'Somente visualização'}
                    </small>
                  </div>
                  <div className="share-list__actions">
                    <select
                      aria-label={`Permissão de ${share.targetUserName}`}
                      value={share.permission}
                      disabled={busy}
                      onChange={e =>
                        void handleToggleCampaignShare(
                          share.campaignId,
                          share.targetUserId,
                          e.target.value as 'view' | 'edit'
                        )
                      }
                    >
                      <option value="view">Visualizar</option>
                      <option value="edit">Editar</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      disabled={busy}
                      onClick={() => void handleRevokeCampaignShare(share.id)}
                    >
                      Revogar
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="share-section" aria-labelledby="share-link-heading">
          <h3 id="share-link-heading">Compartilhar por link</h3>
          <form className="share-form" onSubmit={handleCreateLink}>
            <label>
              Permissão do link
              <select
                id="share-link-permission"
                value={linkPermission}
                disabled={busy}
                onChange={e => setLinkPermission(e.target.value as 'view' | 'edit')}
              >
                <option value="view">Somente visualização</option>
                <option value="edit">Visualização e edição (exige login)</option>
              </select>
            </label>
            <label>
              Expiração
              <select
                id="share-link-expiry"
                value={linkExpiry}
                disabled={busy}
                onChange={e => setLinkExpiry(e.target.value as ExpirationPreset)}
              >
                <option value="never">Sem expiração</option>
                <option value="24h">24 horas</option>
                <option value="7d">7 dias</option>
                <option value="30d">30 dias</option>
              </select>
            </label>
            <label>
              Rótulo (opcional)
              <input
                id="share-link-label"
                type="text"
                maxLength={120}
                placeholder="Ex.: Mesa de sábado"
                value={linkLabel}
                disabled={busy}
                onChange={e => setLinkLabel(e.target.value)}
              />
            </label>
            <button
              type="submit"
              className="btn btn--primary btn--sm"
              id="btn-create-share-link"
              disabled={busy}
            >
              Gerar link
            </button>
          </form>

          {generatedUrl && (
            <div className="share-generated-link" id="share-generated-link">
              <label>
                Link gerado (copie agora; o token não é armazenado em texto puro):
                <input type="text" readOnly value={generatedUrl} onFocus={e => e.target.select()} />
              </label>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                id="btn-copy-share-link"
                onClick={() => void copyText(generatedUrl)}
              >
                Copiar link
              </button>
            </div>
          )}

          {overview && overview.links.length > 0 ? (
            <ul className="share-list" id="share-links-list">
              {overview.links.map(link => (
                <li key={link.id} className="share-list__item" data-share-link-id={link.id}>
                  <div className="share-list__info">
                    <strong>{link.label || 'Link direto'}</strong>
                    <small>
                      {link.permission === 'edit'
                        ? 'Edição (exige login)'
                        : 'Somente visualização'}{' '}
                      · {formatExpiration(link.expiresAt)}
                    </small>
                  </div>
                  <div className="share-list__actions">
                    <select
                      aria-label={`Permissão do link ${link.label || link.id}`}
                      value={link.permission}
                      disabled={busy}
                      onChange={e =>
                        void handleToggleLinkPermission(link.id, e.target.value as 'view' | 'edit')
                      }
                    >
                      <option value="view">Visualizar</option>
                      <option value="edit">Editar</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      data-revoke-link={link.id}
                      disabled={busy}
                      onClick={() => void handleRevokeLink(link.id)}
                    >
                      Revogar
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="share-section__empty">Nenhum link ativo para esta ficha.</p>
          )}
        </section>

        <p className="share-dialog-status" role="status" aria-live="polite" hidden={!statusMessage}>
          {statusMessage}
        </p>
        <p className="rule-errors" role="alert" hidden={!errorMessage}>
          {errorMessage}
        </p>

        <div className="modal__footer">
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => setSheetShareOpen(false)}
          >
            Fechar
          </button>
        </div>
      </div>
    </dialog>
  );
};
