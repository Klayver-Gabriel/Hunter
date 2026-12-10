import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildShareLink,
  extractShareToken,
  parseImportedTheme,
  type SharedThemeRecord,
  type ThemeDefinition
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { exportThemeJSONFile, readThemeFile } from '../../infrastructure/jsonFiles.js';
import { fetchSharedTheme } from '../../infrastructure/remoteApi.js';

interface PendingImport {
  shareId?: string;
  title: string;
  description: string;
  author: string;
  theme: ThemeDefinition;
}

export const ThemeGalleryDialog: React.FC = () => {
  const { themeGalleryOpen, closeThemeGallery, openThemeEditor, themeManager } = useApp();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [shareLinkInput, setShareLinkInput] = useState('');
  const [shareDraft, setShareDraft] = useState<{ theme: ThemeDefinition; name: string; description: string } | null>(null);
  const [shareResultUrl, setShareResultUrl] = useState('');
  const [sharedLinks, setSharedLinks] = useState<SharedThemeRecord[]>([]);
  const [statusText, setStatusText] = useState('');
  const [errorText, setErrorText] = useState('');
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);

  const forceRefresh = () => setTick(t => t + 1);

  const loadSharedLinks = useCallback(async () => {
    if (!themeManager.isRemoteEnabled()) {
      setSharedLinks([]);
      return;
    }
    try {
      setSharedLinks(await themeManager.listSharedThemes());
    } catch {
      setSharedLinks([]);
    }
  }, [themeManager]);

  const previewShareLink = async (rawLink: string) => {
    setErrorText('');
    setStatusText('');
    try {
      const token = extractShareToken(rawLink, window.location.origin);
      const data = await fetchSharedTheme(token);
      const validated = parseImportedTheme(data.theme);
      setPendingImport({
        shareId: data.shareId,
        title: data.title,
        description: data.description,
        author: data.author,
        theme: validated
      });
    } catch (error) {
      setPendingImport(null);
      setErrorText(error instanceof Error ? error.message : String(error));
    }
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (themeGalleryOpen.open && !dialog.open) {
      setErrorText('');
      setStatusText('');
      setShareDraft(null);
      setShareResultUrl('');
      setPendingImport(null);
      dialog.showModal();
      void loadSharedLinks();
      if (themeGalleryOpen.shareToken) {
        void previewShareLink(themeGalleryOpen.shareToken);
      }
    } else if (!themeGalleryOpen.open && dialog.open) {
      dialog.close();
    }
  }, [themeGalleryOpen, loadSharedLinks]);

  const runAction = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      forceRefresh();
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const renderSwatches = (theme: ThemeDefinition) => {
    const c = theme.identity.colors;
    return (
      <span className="theme-swatches">
        <span className="theme-swatch" style={{ background: c.pageBg }} />
        <span className="theme-swatch" style={{ background: c.surfaceBg }} />
        <span className="theme-swatch" style={{ background: c.primary }} />
        <span className="theme-swatch" style={{ background: c.secondary }} />
        <span className="theme-swatch" style={{ background: c.textPrimary }} />
      </span>
    );
  };

  const activeId = themeManager.getActiveThemeId();
  const defaultId = themeManager.getDefaultThemeId();
  const custom = themeManager.listCustom();
  const presets = themeManager.listPresets();

  const renderCard = (theme: ThemeDefinition, isBuiltin: boolean) => {
    const isActive = theme.id === activeId;
    const isDefault = theme.id === defaultId;
    const originBadge = isBuiltin ? 'Preset' : theme.origin === 'imported' ? 'Importado' : 'Personalizado';

    return (
      <article
        key={theme.id}
        className="theme-preset-card"
        data-gallery-theme={theme.id}
        data-active={String(isActive)}
      >
        <strong>{theme.name}</strong>
        {renderSwatches(theme)}
        <div className="theme-preset-card__meta">
          <span>{originBadge}</span>
          {isDefault && <span>· Padrão</span>}
          {isActive && <span>· Ativo nesta ficha</span>}
        </div>
        <p className="theme-preview-card__text">{theme.description || 'Sem descrição.'}</p>
        <div className="theme-preset-card__actions">
          <button
            type="button"
            className="btn btn--primary btn--xs"
            data-gallery-apply={theme.id}
            disabled={busy}
            onClick={() =>
              void runAction(async () => {
                const res = await themeManager.applyToSheet(theme.id);
                if (!res.ok) setErrorText(res.warning);
                else {
                  setErrorText('');
                  setStatusText(`Tema “${theme.name}” aplicado nesta ficha.`);
                }
              })
            }
          >
            Aplicar
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--xs"
            data-gallery-default={theme.id}
            disabled={busy}
            onClick={() =>
              void runAction(async () => {
                const res = await themeManager.setDefaultTheme(theme.id);
                if (!res.ok) setErrorText(res.warning);
                else {
                  setErrorText('');
                  setStatusText(`“${theme.name}” definido como tema padrão.`);
                }
              })
            }
          >
            Definir padrão
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--xs"
            data-gallery-duplicate={theme.id}
            disabled={busy}
            onClick={() =>
              void runAction(async () => {
                const res = await themeManager.duplicateTheme(theme.id);
                if (!res.sync.ok) setErrorText(res.sync.warning);
                else {
                  setErrorText('');
                  setStatusText(`Cópia “${res.theme.name}” criada.`);
                }
              })
            }
          >
            Duplicar
          </button>
          {!isBuiltin && (
            <>
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                data-gallery-edit={theme.id}
                disabled={busy}
                onClick={() =>
                  void runAction(async () => {
                    await themeManager.applyToSheet(theme.id);
                    closeThemeGallery();
                    openThemeEditor('colors');
                  })
                }
              >
                Editar
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                data-gallery-rename={theme.id}
                disabled={busy}
                onClick={() => {
                  const nextName = window.prompt('Novo nome para o tema:', theme.name);
                  if (!nextName?.trim()) return;
                  void runAction(async () => {
                    const res = await themeManager.renameTheme(theme.id, nextName.trim());
                    if (!res.sync.ok) setErrorText(res.sync.warning);
                    else {
                      setErrorText('');
                      setStatusText('Tema renomeado.');
                    }
                  });
                }}
              >
                Renomear
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                data-gallery-delete={theme.id}
                disabled={busy}
                onClick={() => {
                  if (!window.confirm(`Excluir o tema “${theme.name}”?`)) return;
                  void runAction(async () => {
                    const res = await themeManager.deleteTheme(theme.id);
                    if (!res.sync.ok) setErrorText(res.sync.warning);
                    else {
                      setErrorText('');
                      setStatusText('Tema excluído.');
                    }
                  });
                }}
              >
                Excluir
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn--ghost btn--xs"
            data-gallery-share={theme.id}
            disabled={busy}
            onClick={() => {
              setShareDraft({ theme, name: theme.name, description: theme.description || '' });
              setShareResultUrl('');
              setErrorText('');
            }}
          >
            Compartilhar tema
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--xs"
            data-gallery-export={theme.id}
            disabled={busy}
            onClick={() => {
              exportThemeJSONFile(theme);
              setStatusText(`JSON de “${theme.name}” exportado.`);
            }}
          >
            Exportar JSON
          </button>
        </div>
      </article>
    );
  };

  return (
    <dialog
      ref={dialogRef}
      id="theme-gallery-dialog"
      className="theme-gallery-dialog"
      aria-labelledby="theme-gallery-title"
      onClose={closeThemeGallery}
    >
      <div className="theme-gallery-toolbar">
        <div>
          <span className="sheet-eyebrow">Biblioteca e Comunidade</span>
          <h2 id="theme-gallery-title">Galeria de Temas</h2>
        </div>
        <div className="btn-row">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            id="gallery-open-import"
            disabled={busy}
            onClick={() => document.getElementById('gallery-import-link')?.focus()}
          >
            Importar tema
          </button>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            id="gallery-new-theme"
            disabled={busy}
            onClick={() => {
              closeThemeGallery();
              openThemeEditor('colors');
            }}
          >
            Abrir editor visual
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            id="gallery-close"
            onClick={closeThemeGallery}
          >
            Fechar
          </button>
        </div>
      </div>

      <p id="gallery-feedback" className="theme-studio__status" role="status" aria-live="polite">
        {busy ? 'Processando tema...' : statusText}
      </p>
      <p id="gallery-error" className="rule-errors" role="alert" hidden={!errorText}>
        {errorText}
      </p>

      <div id="gallery-content">
        {(shareDraft || shareResultUrl) && (
          <section className="theme-gallery-section theme-import-preview" id="gallery-share-panel">
            <h3>Compartilhar tema</h3>
            {shareDraft && (
              <>
                <div className="theme-field-grid">
                  <label className="theme-field">
                    <span>Nome público do tema</span>
                    <input
                      id="share-theme-name"
                      type="text"
                      maxLength={80}
                      value={shareDraft.name}
                      onChange={e =>
                        setShareDraft(prev => (prev ? { ...prev, name: e.target.value } : null))
                      }
                    />
                  </label>
                  <label className="theme-field">
                    <span>Descrição opcional</span>
                    <input
                      id="share-theme-description"
                      type="text"
                      maxLength={300}
                      value={shareDraft.description}
                      onChange={e =>
                        setShareDraft(prev => (prev ? { ...prev, description: e.target.value } : null))
                      }
                    />
                  </label>
                </div>
                <div className="btn-row" style={{ marginTop: 10 }}>
                  {themeManager.isRemoteEnabled() ? (
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      id="share-generate-link"
                      disabled={busy}
                      onClick={() =>
                        void runAction(async () => {
                          const shared = await themeManager.shareTheme(shareDraft.theme, {
                            name: shareDraft.name,
                            description: shareDraft.description
                          });
                          setShareResultUrl(buildShareLink(shared.shareId, window.location.origin));
                          setStatusText('Link de compartilhamento gerado.');
                          await loadSharedLinks();
                        })
                      }
                    >
                      Gerar link compartilhável
                    </button>
                  ) : (
                    <span className="theme-studio__status">
                      No modo local, exporte como arquivo JSON para enviar a outra pessoa.
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    id="share-export-json"
                    disabled={busy}
                    onClick={() => {
                      exportThemeJSONFile(shareDraft.theme, {
                        name: shareDraft.name,
                        description: shareDraft.description
                      });
                      setStatusText('Arquivo JSON exportado.');
                    }}
                  >
                    Exportar JSON
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    id="share-cancel"
                    onClick={() => {
                      setShareDraft(null);
                      setShareResultUrl('');
                    }}
                  >
                    Fechar
                  </button>
                </div>
              </>
            )}
            {shareResultUrl && (
              <div className="theme-share-box">
                <input id="share-generated-url" type="text" readOnly value={shareResultUrl} />
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  id="share-copy-link"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(shareResultUrl);
                      setStatusText('Link copiado.');
                    } catch {
                      setStatusText('Selecione e copie o link acima.');
                    }
                  }}
                >
                  Copiar link
                </button>
              </div>
            )}
          </section>
        )}

        <section className="theme-gallery-section" id="gallery-import-panel">
          <h3>Importar tema</h3>
          <div className="theme-field-grid">
            <div className="theme-field">
              <label htmlFor="gallery-import-link">Link de compartilhamento</label>
              <div className="theme-share-box">
                <input
                  id="gallery-import-link"
                  type="text"
                  placeholder="Cole o link (?themeShare=...) ou código"
                  value={shareLinkInput}
                  onChange={e => setShareLinkInput(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  id="gallery-fetch-link"
                  disabled={busy}
                  onClick={() => void runAction(() => previewShareLink(shareLinkInput))}
                >
                  Visualizar prévia
                </button>
              </div>
            </div>
            <div className="theme-field">
              <span>Ou importar arquivo JSON</span>
              <div className="theme-share-box">
                <input
                  ref={fileInputRef}
                  id="gallery-import-file"
                  type="file"
                  accept=".json,application/json"
                  hidden
                  onChange={async e => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setErrorText('');
                    setStatusText('');
                    try {
                      const theme = await readThemeFile(file);
                      setPendingImport({
                        title: theme.name,
                        description: theme.description,
                        author: theme.author,
                        theme
                      });
                    } catch (err) {
                      setPendingImport(null);
                      setErrorText(err instanceof Error ? err.message : String(err));
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  id="gallery-choose-json"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Escolher arquivo JSON
                </button>
              </div>
            </div>
          </div>

          {pendingImport && (
            <div className="theme-import-preview" id="theme-import-preview">
              <h4>Prévia do tema recebido</h4>
              <p>
                <strong>{pendingImport.title || pendingImport.theme.name}</strong> · por{' '}
                {pendingImport.author || pendingImport.theme.author || 'Comunidade'}
              </p>
              {renderSwatches(pendingImport.theme)}
              <p className="theme-preview-card__text">
                {pendingImport.description || pendingImport.theme.description || 'Sem descrição.'}
              </p>
              <div className="btn-row" style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  id="gallery-confirm-import"
                  disabled={busy}
                  onClick={() =>
                    void runAction(async () => {
                      const res = await themeManager.importTheme(pendingImport.theme);
                      setPendingImport(null);
                      setShareLinkInput('');
                      if (!res.sync.ok) setErrorText(res.sync.warning);
                      else {
                        setErrorText('');
                        setStatusText(
                          `Tema “${res.theme.name}” adicionado à sua biblioteca. Aplique quando desejar.`
                        );
                      }
                    })
                  }
                >
                  Adicionar à biblioteca
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  id="gallery-cancel-import"
                  onClick={() => setPendingImport(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="theme-gallery-section">
          <h3>Minha biblioteca</h3>
          {custom.length > 0 ? (
            <div className="theme-preset-grid">{custom.map(theme => renderCard(theme, false))}</div>
          ) : (
            <p className="theme-studio__status">
              Você ainda não salvou nem importou temas personalizados.
            </p>
          )}
        </section>

        <section className="theme-gallery-section">
          <h3>Temas prontos (Presets)</h3>
          <div className="theme-preset-grid">{presets.map(theme => renderCard(theme, true))}</div>
        </section>

        {themeManager.isRemoteEnabled() && sharedLinks.length > 0 && (
          <section className="theme-gallery-section">
            <h3>Links compartilhados por você</h3>
            <div className="layout-editor-list">
              {sharedLinks.map(item => {
                const url = buildShareLink(item.shareId, window.location.origin);
                return (
                  <div className="layout-editor-item" key={item.shareId}>
                    <div>
                      <strong>{item.title}</strong>
                      <small className="theme-preset-card__meta">{url}</small>
                    </div>
                    <div className="btn-row">
                      <button
                        type="button"
                        className="btn btn--ghost btn--xs"
                        data-copy-shared={item.shareId}
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(url);
                            setStatusText('Link copiado.');
                          } catch {
                            setStatusText(url);
                          }
                        }}
                      >
                        Copiar link
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--xs"
                        data-revoke-shared={item.shareId}
                        onClick={() =>
                          void runAction(async () => {
                            await themeManager.revokeShare(item.shareId);
                            await loadSharedLinks();
                            setStatusText('Compartilhamento revogado.');
                          })
                        }
                      >
                        Revogar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </dialog>
  );
};
