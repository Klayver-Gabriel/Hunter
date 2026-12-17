import React from 'react';
import { useApp } from '../../context/AppContext.js';
import { CheetsEmblem } from '../../components/brand/CheetsEmblem.js';
import { LoginSpellcasters } from './LoginSpellcasters.js';

export const LoginScreen: React.FC = () => {
  const { screen, account, loginMessage, loginError, chooseGoogleLogin, chooseLocalMode } = useApp();
  const visible = screen === 'loading' || screen === 'login' || screen === 'error';
  const isLoading = screen === 'loading';
  const isLoginReady = screen === 'login';
  const googleDisabled = !isLoginReady || !account.enabled || Boolean(account.unavailable);
  const localDisabled = !isLoginReady;
  const showRetry = screen === 'error' || (isLoginReady && Boolean(account.unavailable));

  return (
    <main
      id="login-screen"
      className={`login-screen${isLoading ? ' is-loading' : ''}`}
      aria-labelledby="login-title"
      hidden={!visible}
    >
      <div className="login-atmosphere" aria-hidden="true">
        <span className="login-atmosphere__ring login-atmosphere__ring--outer" />
        <span className="login-atmosphere__ring login-atmosphere__ring--inner" />
        <span className="login-atmosphere__grid" />
      </div>

      <LoginSpellcasters />

      <div className="login-card">
        <span className="login-card__corner login-card__corner--tl" aria-hidden="true" />
        <span className="login-card__corner login-card__corner--tr" aria-hidden="true" />
        <span className="login-card__corner login-card__corner--bl" aria-hidden="true" />
        <span className="login-card__corner login-card__corner--br" aria-hidden="true" />

        <p className="login-eyebrow">Fichas automáticas e customização sem limites</p>

        <div className="login-mark">
          <CheetsEmblem variant="hero" loading={isLoading} interactive />
        </div>

        <h1 id="login-title">Cheets</h1>
        <p className="login-tagline">
          Fichas vivas, sistemas sob medida e campanhas compartilhadas para qualquer universo.
        </p>

        <div className="login-options" hidden={isLoading || screen === 'error'}>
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

        <p
          className={`login-status${loginError ? ' is-error' : ''}${isLoading ? ' is-loading' : ''}`}
          id="login-status"
          role="status"
          aria-live="polite"
        >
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

      <footer className="login-runes" aria-hidden="true">
        <span>d4</span>
        <span>·</span>
        <span>d6</span>
        <span>·</span>
        <span>d8</span>
        <span>·</span>
        <span>d10</span>
        <span>·</span>
        <span>d12</span>
        <span>·</span>
        <span className="login-runes__accent">d20</span>
      </footer>
    </main>
  );
};
