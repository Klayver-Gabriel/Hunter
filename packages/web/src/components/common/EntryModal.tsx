import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext.js';
import { createPhotoDataUrl } from '../../infrastructure/photo.js';

export const EntryModal: React.FC = () => {
  const { entryModal, closeEntryModal, readOnly } = useApp();
  const [title, setTitle] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoErrors, setPhotoErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const fileInputsRef = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (!entryModal) return;
    setTitle(String(entryModal.entry?.title ?? ''));
    const next: Record<string, string> = {};
    for (const field of entryModal.fields) {
      const raw = entryModal.entry
        ? entryModal.entry[field.key]
        : entryModal.defaults?.[field.key] ?? '';
      next[field.key] = raw == null ? '' : String(raw);
    }
    setValues(next);
    setPhotoErrors({});
    setPhotoLoading(false);
    setFormError('');
    requestAnimationFrame(() => {
      if (readOnly) closeBtnRef.current?.focus();
      else titleInputRef.current?.focus();
    });
  }, [entryModal, readOnly]);

  useEffect(() => {
    if (!entryModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeEntryModal();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [entryModal, closeEntryModal]);

  if (!entryModal) {
    return <div className="modal-backdrop" id="modal-backdrop" hidden />;
  }

  const locked = readOnly && Boolean(entryModal.entry);

  const handlePhotoChange = async (key: string, file: File | undefined) => {
    if (!file) return;
    setPhotoErrors(prev => ({ ...prev, [key]: '' }));
    setPhotoLoading(true);
    try {
      const dataUrl = await createPhotoDataUrl(file);
      setValues(prev => ({ ...prev, [key]: dataUrl }));
    } catch (error) {
      setPhotoErrors(prev => ({
        ...prev,
        [key]: error instanceof Error ? error.message : 'Erro ao processar foto.'
      }));
    } finally {
      setPhotoLoading(false);
    }
  };

  const handleSave = () => {
    if (locked || photoLoading) return;
    try {
      entryModal.onSave({ title: title.trim() || 'Sem título', ...values });
      closeEntryModal();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleDelete = () => {
    if (!entryModal.onDelete || locked) return;
    try {
      entryModal.onDelete();
      closeEntryModal();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div
      className="modal-backdrop"
      id="modal-backdrop"
      onClick={e => {
        if (e.target === e.currentTarget) closeEntryModal();
      }}
    >
      <div className="modal" id="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title-input">
        <button
          ref={closeBtnRef}
          type="button"
          className="modal__close"
          id="modal-close"
          aria-label="Fechar"
          onClick={closeEntryModal}
        >
          &times;
        </button>
        <div className="modal__header">
          <div className="modal__eyebrow" id="modal-eyebrow">
            {entryModal.eyebrow}
          </div>
          <input
            ref={titleInputRef}
            className="modal__title-input"
            id="modal-title-input"
            placeholder="Nome"
            readOnly={locked}
            value={title}
            onChange={e => setTitle(e.target.value)}
          />
        </div>
        <div id="modal-body">
          {entryModal.fields.map(field => {
            const val = values[field.key] ?? '';
            if (field.type === 'photo') {
              return (
                <div className="modal__field modal__photo-field" data-photo-field={field.key} key={field.key}>
                  <label htmlFor={`mf-${field.key}-file`}>{field.label}</label>
                  <div className="modal__photo-preview" data-photo-preview hidden={!val}>
                    {val && <img src={val} alt="Prévia da foto do equipamento" />}
                  </div>
                  {!locked && (
                    <div className="modal__photo-actions">
                      <input
                        ref={el => {
                          fileInputsRef.current[field.key] = el;
                        }}
                        id={`mf-${field.key}-file`}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/avif"
                        data-photo-input
                        aria-describedby={`mf-${field.key}-help`}
                        hidden
                        onChange={e => {
                          const file = e.target.files?.[0];
                          void handlePhotoChange(field.key, file);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        data-photo-choose
                        aria-label={`Selecionar ${field.label}`}
                        onClick={() => fileInputsRef.current[field.key]?.click()}
                      >
                        Selecionar foto
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        data-photo-remove
                        hidden={!val}
                        onClick={() => {
                          setValues(prev => ({ ...prev, [field.key]: '' }));
                          setPhotoErrors(prev => ({ ...prev, [field.key]: '' }));
                        }}
                      >
                        Remover foto
                      </button>
                    </div>
                  )}
                  <small id={`mf-${field.key}-help`}>
                    Imagens são redimensionadas e compactadas para até 400 KB.
                  </small>
                  <p className="modal__photo-error" data-photo-error role="alert" hidden={!photoErrors[field.key]}>
                    {photoErrors[field.key]}
                  </p>
                </div>
              );
            }

            if (field.type === 'textarea') {
              return (
                <div className="modal__field" key={field.key}>
                  <label htmlFor={`mf-${field.key}`}>{field.label}</label>
                  <textarea
                    id={`mf-${field.key}`}
                    data-key={field.key}
                    rows={field.rows || 4}
                    readOnly={locked}
                    value={val}
                    onChange={e => setValues(prev => ({ ...prev, [field.key]: e.target.value }))}
                  />
                </div>
              );
            }

            if (field.type === 'select') {
              return (
                <div className="modal__field" key={field.key}>
                  <label htmlFor={`mf-${field.key}`}>{field.label}</label>
                  <select
                    id={`mf-${field.key}`}
                    data-key={field.key}
                    disabled={locked}
                    value={val}
                    onChange={e => setValues(prev => ({ ...prev, [field.key]: e.target.value }))}
                  >
                    {(field.options || []).map(option => {
                      const optVal = typeof option === 'object' ? option.value : option;
                      const optLabel = typeof option === 'object' ? option.label : option;
                      return (
                        <option key={optVal} value={optVal}>
                          {optLabel}
                        </option>
                      );
                    })}
                  </select>
                </div>
              );
            }

            return (
              <div className="modal__field" key={field.key}>
                <label htmlFor={`mf-${field.key}`}>{field.label}</label>
                <input
                  id={`mf-${field.key}`}
                  data-key={field.key}
                  type={field.type || 'text'}
                  readOnly={locked}
                  value={val}
                  onChange={e => setValues(prev => ({ ...prev, [field.key]: e.target.value }))}
                />
              </div>
            );
          })}
          {formError && (
            <p id="modal-error" role="alert">
              {formError}
            </p>
          )}
        </div>
        <div className="modal__footer">
          <button
            type="button"
            className="btn btn--ghost"
            id="modal-delete"
            hidden={locked || !entryModal.onDelete}
            onClick={handleDelete}
          >
            Excluir
          </button>
          <div className="btn-row">
            <button type="button" className="btn btn--ghost" id="modal-cancel" onClick={closeEntryModal}>
              {locked ? 'Fechar' : 'Cancelar'}
            </button>
            <button
              type="button"
              className="btn btn--primary"
              id="modal-save"
              hidden={locked}
              disabled={photoLoading}
              onClick={handleSave}
            >
              Salvar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
