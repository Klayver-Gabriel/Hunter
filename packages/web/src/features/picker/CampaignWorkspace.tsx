import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext.js';
import type { CampaignRoomDetail } from '../../infrastructure/remoteApi.js';

export const CampaignWorkspace: React.FC = () => {
  const {
    account,
    remoteApi,
    remoteCampaigns,
    refreshRemote,
    openRemoteSheet
  } = useApp();

  const [createTitle, setCreateTitle] = useState('');
  const [joinInvite, setJoinInvite] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [invitesByCampaign, setInvitesByCampaign] = useState<Record<string, string>>({});
  const [room, setRoom] = useState<CampaignRoomDetail | null>(null);
  const roomDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = roomDialogRef.current;
    if (!dialog) return;
    if (room && !dialog.open) dialog.showModal();
    else if (!room && dialog.open) dialog.close();
  }, [room]);

  const user = account.user;

  const run = async (fn: () => Promise<void>) => {
    if (busy || !remoteApi) return;
    setBusy(true);
    setStatus('');
    try {
      await fn();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Não foi possível concluir a ação da campanha.');
    } finally {
      setBusy(false);
    }
  };

  const inviteUrlFor = (invite: string) => {
    const u = new URL('/', window.location.href);
    u.searchParams.set('campaignInvite', invite);
    return u.href;
  };

  return (
    <div id="campaign-workspace">
      <section className="campaign-section" aria-labelledby="campaign-title">
        <header className="campaign-section__header">
          <div>
            <span className="sheet-eyebrow">Jogue em grupo</span>
            <h2 id="campaign-title">Campanhas e aventuras</h2>
            <p>Crie uma sala e reúna personagens de diferentes jogadores.</p>
          </div>
        </header>

        <div className="campaign-tools">
          <form
            id="campaign-create-form"
            className="campaign-form"
            onSubmit={e => {
              e.preventDefault();
              if (!createTitle.trim()) return;
              void run(async () => {
                const res = await remoteApi!.createCampaign({ title: createTitle.trim() });
                setInvitesByCampaign(prev => ({ ...prev, [res.id]: res.invite }));
                setCreateTitle('');
                await refreshRemote();
              });
            }}
          >
            <label>
              Nome da campanha
              <input
                name="title"
                maxLength={120}
                required
                placeholder="Ex.: A trilha do eclipse"
                value={createTitle}
                onChange={e => setCreateTitle(e.target.value)}
              />
            </label>
            <button className="btn btn--primary" type="submit" disabled={busy}>
              Criar campanha
            </button>
          </form>

          <form
            id="campaign-join-form"
            className="campaign-form"
            onSubmit={e => {
              e.preventDefault();
              if (!joinInvite.trim()) return;
              void run(async () => {
                const res = await remoteApi!.requestCampaignJoin(joinInvite.trim());
                setJoinInvite('');
                await refreshRemote();
                setStatus(
                  res.status === 'member'
                    ? 'Você já participa desta campanha.'
                    : 'Pedido enviado. O mestre precisa aprovar sua entrada.'
                );
              });
            }}
          >
            <label>
              Entrar com convite
              <input
                name="invite"
                maxLength={43}
                required
                autoComplete="off"
                placeholder="Cole o código do convite"
                value={joinInvite}
                onChange={e => setJoinInvite(e.target.value)}
              />
            </label>
            <button className="btn btn--ghost" type="submit" disabled={busy}>
              Solicitar entrada
            </button>
          </form>
        </div>

        <p className="campaign-status" id="campaign-status" role="status" aria-live="polite">
          {status}
        </p>

        <div className="campaign-grid" id="campaign-list">
          {remoteCampaigns.campaigns.length === 0 ? (
            <p className="campaign-empty">
              Nenhuma campanha ainda. Crie uma sala ou use um convite para entrar.
            </p>
          ) : (
            remoteCampaigns.campaigns.map(campaign => {
              const pendingReq = remoteCampaigns.requests.find(r => r.campaignId === campaign.id);
              const invite = invitesByCampaign[campaign.id];
              return (
                <article
                  className={`campaign-card campaign-card--${campaign.role}`}
                  data-campaign-id={campaign.id}
                  key={campaign.id}
                >
                  <div className="campaign-card__copy">
                    <div className="campaign-card__title-row">
                      <h3>{campaign.title}</h3>
                      <span className={`role-badge role-badge--${campaign.role}`}>
                        {campaign.role === 'master' ? 'Mestre' : 'Jogador'}
                      </span>
                    </div>
                    <p>
                      {campaign.memberCount} integrante{campaign.memberCount === 1 ? '' : 's'}
                    </p>
                    {pendingReq && (
                      <small className="campaign-card__pending">
                        Seu pedido de entrada aguarda aprovação.
                      </small>
                    )}
                  </div>
                  <div className="campaign-card__actions">
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          setRoom(await remoteApi!.getCampaign(campaign.id));
                        })
                      }
                    >
                      Abrir sala
                    </button>
                    {campaign.role === 'master' ? (
                      <>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              const res = await remoteApi!.rotateCampaignInvite(campaign.id);
                              setInvitesByCampaign(prev => ({ ...prev, [campaign.id]: res.invite }));
                            })
                          }
                        >
                          Novo convite
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm campaign-delete"
                          disabled={busy}
                          onClick={() => {
                            if (
                              !window.confirm(
                                'Encerrar esta campanha? Os vínculos serão removidos, mas nenhuma ficha será apagada.'
                              )
                            ) {
                              return;
                            }
                            void run(async () => {
                              await remoteApi!.removeCampaign(campaign.id);
                              setRoom(null);
                              await refreshRemote();
                            });
                          }}
                        >
                          Encerrar campanha
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await remoteApi!.leaveCampaign(campaign.id);
                            await refreshRemote();
                          })
                        }
                      >
                        Sair da campanha
                      </button>
                    )}
                  </div>
                  {invite && (
                    <div className="campaign-invite-output">
                      <label>
                        Link de convite
                        <input readOnly data-invite-url="" value={inviteUrlFor(invite)} />
                      </label>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        data-copy-invite=""
                        onClick={async () => {
                          const url = inviteUrlFor(invite);
                          try {
                            await navigator.clipboard.writeText(url);
                            setStatus('Link copiado. Envie-o aos jogadores.');
                          } catch {
                            setStatus('Selecione e copie o link para enviar aos jogadores.');
                          }
                        }}
                      >
                        Copiar link
                      </button>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </section>

      <dialog
        ref={roomDialogRef}
        className="campaign-room"
        id="campaign-room"
        aria-labelledby="campaign-room-title"
        onClose={() => setRoom(null)}
        onClick={e => {
          if (e.target === e.currentTarget) setRoom(null);
        }}
      >
        {room && (
          <>
            <header>
              <div>
                <span className="sheet-eyebrow">Sala da campanha</span>
                <h2 id="campaign-room-title">{room.title}</h2>
              </div>
              <button
                type="button"
                className="sheet-dialog-close"
                data-campaign-close=""
                aria-label="Fechar"
                onClick={() => setRoom(null)}
              >
                ×
              </button>
            </header>

            <section aria-labelledby="campaign-members-title">
              <h3 id="campaign-members-title">Jogadores</h3>
              <div id="campaign-members" className="campaign-members">
                {room.members.map(member => (
                  <div className="campaign-member" key={member.id}>
                    <span>
                      {member.name}
                      {member.role === 'master' ? ' · Mestre' : ''}
                    </span>
                    {room.role === 'master' && member.role !== 'master' && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await remoteApi!.removeCampaignMember(room.id, member.id);
                            await refreshRemote();
                            setRoom(await remoteApi!.getCampaign(room.id));
                          })
                        }
                      >
                        Remover
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section aria-labelledby="campaign-characters-title">
              <h3 id="campaign-characters-title">Personagens</h3>
              <div id="campaign-characters" className="campaign-roster">
                {room.characters.length === 0 ? (
                  <p>Nenhum personagem vinculado. Use os seletores nos cartões de ficha.</p>
                ) : (
                  room.characters.map(ch => (
                    <article className="campaign-character" key={ch.id}>
                      <div className="campaign-character__copy">
                        <strong>{ch.title || 'Sem título'}</strong>
                        <span>
                          {ch.ownerName} · {ch.systemTitle || ch.systemId || 'Sistema não informado'}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            setRoom(null);
                            await openRemoteSheet(ch.id);
                          })
                        }
                      >
                        Abrir ficha
                      </button>
                      {(room.role === 'master' || ch.ownerId === user?.id) && (
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              await remoteApi!.unlinkCampaignCharacter(room.id, ch.id);
                              await refreshRemote();
                              setRoom(await remoteApi!.getCampaign(room.id));
                            })
                          }
                        >
                          Desvincular
                        </button>
                      )}
                    </article>
                  ))
                )}
              </div>
            </section>

            <section
              id="campaign-requests-section"
              aria-labelledby="campaign-requests-title"
              hidden={room.role !== 'master'}
            >
              <h3 id="campaign-requests-title">Pedidos para entrar</h3>
              <div id="campaign-requests" className="campaign-requests">
                {(room.joinRequests || []).map(req => (
                  <div className="campaign-request" key={req.id}>
                    <span>{req.name}</span>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await remoteApi!.decideCampaignRequest(room.id, req.id, 'approve');
                          await refreshRemote();
                          setRoom(await remoteApi!.getCampaign(room.id));
                        })
                      }
                    >
                      Aprovar
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await remoteApi!.decideCampaignRequest(room.id, req.id, 'reject');
                          await refreshRemote();
                          setRoom(await remoteApi!.getCampaign(room.id));
                        })
                      }
                    >
                      Recusar
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <p className="campaign-room-status" id="campaign-room-status" role="status" aria-live="polite">
              {room.role === 'master'
                ? 'Como mestre, você pode editar as fichas vinculadas.'
                : 'As fichas são compartilhadas para consulta; cada dono edita a própria ficha.'}
            </p>
          </>
        )}
      </dialog>
    </div>
  );
};
