import React from 'react';
import { useApp } from '../../context/AppContext.js';

export const LoginScreen: React.FC = () => {
  const { screen, account, loginMessage, chooseGoogleLogin, chooseLocalMode } = useApp();
  const visible = screen === 'loading' || screen === 'login' || screen === 'error';
  const isLoginReady = screen === 'login';
  const googleDisabled = !isLoginReady || !account.enabled || Boolean(account.unavailable);
  const localDisabled = !isLoginReady;
  const showRetry = screen === 'error' || (isLoginReady && Boolean(account.unavailable));

  return (
    <main id="login-screen" className="login-screen" aria-labelledby="login-title" hidden={!visible}>
      <div className="login-card">
        <div className="login-mark" aria-hidden="true">
          <img src="/assets/icons/cheets-mark.svg" alt="" />
        </div>
        <h1 id="login-title">Cheets</h1>
        <div className="login-options" hidden={screen === 'loading' || screen === 'error'}>
          <button
            type="button"
            className="login-google"
            id="login-google"
            disabled={googleDisabled}
            onClick={chooseGoogleLogin}
          >
            <img src="/assets/icons/google-g.png" width={20} height={20} alt="" />
            <span>Entrar com Google</span>
          </button>
          <div className="login-divider">
            <span>ou</span>
          </div>
          <button
            type="button"
            className="login-local"
            id="login-local"
            disabled={localDisabled}
            onClick={chooseLocalMode}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="4" y="3" width="16" height="13" rx="2" />
              <path d="M2 20h20M9 16v4M15 16v4" />
            </svg>
            <span>Usar armazenamento local</span>
          </button>
          <p className="login-local-note">Suas fichas ficam salvas neste navegador.</p>
        </div>
        <p className="login-status" id="login-status" role="status" aria-live="polite">
          {loginMessage}
        </p>
        <button
          type="button"
          className="login-retry"
          id="login-retry"
          hidden={!showRetry}
          onClick={() => window.location.reload()}
        >
          Tentar conexão novamente
        </button>
      </div>
    </main>
  );
};
