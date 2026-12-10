import React, { useRef, useState } from 'react';
import { useApp } from '../../context/AppContext.js';
import { importJSON } from '../../infrastructure/jsonFiles.js';

export const RecoveryScreen: React.FC = () => {
  const { recovery, recoverLocalSheet } = useApp();
  const [status, setStatus] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!recovery) return null;

  const handleDownloadOriginal = () => {
    if (recovery.loaded.raw === null) return;
    const url = URL.createObjectURL(new Blob([recovery.loaded.raw], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hunter-original.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const candidate = await importJSON(file);
      recoverLocalSheet(candidate);
    } catch (failure) {
      setStatus(`Recuperação não concluída: ${failure instanceof Error ? failure.message : String(failure)}`);
      event.target.value = '';
    }
  };

  return (
    <main id="app">
      <section className="panel">
        <h1>Não foi possível abrir sua ficha</h1>
        <p>{recovery.error.message} Seus dados não foram substituídos.</p>
        {recovery.loaded.raw !== null && (
          <button type="button" className="btn" onClick={handleDownloadOriginal}>
            Baixar original
          </button>
        )}
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          Importar ficha recuperada
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          id="recovery-file"
          hidden
          onChange={e => void handleFileChange(e)}
        />
        <button type="button" className="btn" onClick={() => window.location.reload()}>
          Tentar novamente
        </button>
        <p role="status">{status}</p>
      </section>
    </main>
  );
};
