import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext.js';
import { createPhotoDataUrl } from '../../infrastructure/photo.js';

interface PortraitDraft {
  photo: string;
  width: number;
  height: number;
  x: number;
  y: number;
  zoom: number;
}

export const PortraitEditorDialog: React.FC = () => {
  const { portraitEditorOpen, setPortraitEditorOpen, document: doc, store } = useApp();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [draft, setDraft] = useState<PortraitDraft>({
    photo: '',
    width: 180,
    height: 220,
    x: 50,
    y: 50,
    zoom: 100
  });
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (portraitEditorOpen && !dialog.open) {
      const info = doc.character.info;
      setDraft({
        photo: info.photo || '',
        width: info.photoWidth,
        height: info.photoHeight,
        x: info.photoX,
        y: info.photoY,
        zoom: info.photoZoom
      });
      setStatus('');
      setPending(false);
      dialog.showModal();
    } else if (!portraitEditorOpen && dialog.open) {
      dialog.close();
    }
  }, [portraitEditorOpen, doc.character.info]);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setPending(true);
    setStatus('Preparando foto…');
    try {
      const photo = await createPhotoDataUrl(file);
      setDraft(prev => ({ ...prev, photo }));
      setStatus('');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Erro ao processar foto.');
    } finally {
      setPending(false);
      event.target.value = '';
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || !event.currentTarget.reportValidity()) return;
    try {
      store.dispatch('setCharacterPortrait', {
        photo: draft.photo,
        width: draft.width,
        height: draft.height,
        x: draft.x,
        y: draft.y,
        zoom: draft.zoom
      });
      setPortraitEditorOpen(false);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="modal rules-dialog character-photo-dialog"
      id="character-photo-editor"
      aria-labelledby="character-photo-editor-title"
      onClose={() => setPortraitEditorOpen(false)}
    >
      <form id="character-photo-editor-form" noValidate onSubmit={handleSubmit}>
        <div className="modal__header">
          <h2 id="character-photo-editor-title">Foto do personagem</h2>
          <p>Troque ou remova o retrato e ajuste o enquadramento.</p>
        </div>

        <div className="character-photo-editor__preview-wrap">
          <div
            className="character-photo-editor__preview"
            id="character-photo-editor-preview"
            style={
              {
                '--portrait-width': `${draft.width}px`,
                '--portrait-height': `${draft.height}px`,
                '--portrait-x': `${draft.x}%`,
                '--portrait-y': `${draft.y}%`,
                '--portrait-zoom': `${draft.zoom / 100}`
              } as React.CSSProperties
            }
          >
            <img
              id="character-photo-editor-image"
              src={draft.photo || undefined}
              alt="Prévia do retrato"
              hidden={!draft.photo}
            />
            <span id="character-photo-editor-placeholder" hidden={Boolean(draft.photo)}>
              Adicione uma foto para ver a prévia.
            </span>
          </div>
        </div>

        <div className="character-photo-editor__actions">
          <input
            ref={fileRef}
            id="character-photo-editor-input"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            hidden
            onChange={e => void handleFileChange(e)}
          />
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            id="btn-character-photo-replace"
            onClick={() => fileRef.current?.click()}
          >
            {draft.photo ? 'Trocar foto' : 'Adicionar foto'}
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            id="btn-character-photo-delete"
            hidden={!draft.photo}
            onClick={() => {
              setDraft(prev => ({ ...prev, photo: '' }));
              setStatus('A foto será removida ao aplicar.');
            }}
          >
            Remover foto
          </button>
        </div>

        <div className="character-photo-editor__controls">
          <label>
            Largura (px)
            <input
              name="width"
              type="number"
              min={120}
              max={360}
              step={1}
              required
              value={draft.width}
              onChange={e => setDraft(prev => ({ ...prev, width: Number(e.target.value) || prev.width }))}
            />
          </label>
          <label>
            Altura (px)
            <input
              name="height"
              type="number"
              min={120}
              max={360}
              step={1}
              required
              value={draft.height}
              onChange={e => setDraft(prev => ({ ...prev, height: Number(e.target.value) || prev.height }))}
            />
          </label>
          <label>
            Zoom <output id="character-photo-zoom-value">{draft.zoom}%</output>
            <input
              name="zoom"
              type="range"
              min={100}
              max={250}
              step={1}
              value={draft.zoom}
              onChange={e => setDraft(prev => ({ ...prev, zoom: Number(e.target.value) }))}
            />
          </label>
          <label>
            Posição horizontal <output id="character-photo-x-value">{draft.x}%</output>
            <input
              name="x"
              type="range"
              min={0}
              max={100}
              step={1}
              value={draft.x}
              onChange={e => setDraft(prev => ({ ...prev, x: Number(e.target.value) }))}
            />
          </label>
          <label>
            Posição vertical <output id="character-photo-y-value">{draft.y}%</output>
            <input
              name="y"
              type="range"
              min={0}
              max={100}
              step={1}
              value={draft.y}
              onChange={e => setDraft(prev => ({ ...prev, y: Number(e.target.value) }))}
            />
          </label>
        </div>

        <p id="character-photo-editor-status" className="character-photo-editor__status" role="status" aria-live="polite">
          {status}
        </p>

        <div className="modal__footer">
          <button
            type="button"
            className="btn btn--ghost"
            id="btn-character-photo-cancel"
            onClick={() => setPortraitEditorOpen(false)}
          >
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" id="btn-character-photo-apply" disabled={pending}>
            Aplicar
          </button>
        </div>
      </form>
    </dialog>
  );
};
