import * as oidc from 'openid-client';
import { AppError } from '../../shared/domain/errors.js';
import type {
  AuthenticatedIdentity,
  IdentityFlow,
  IdentityProviderPort
} from '../../shared/domain/ports.js';
import type { AppConfig } from '../../shared/config/env.config.js';

export async function createGoogleIdentity(
  config: Pick<AppConfig, 'googleClientId' | 'googleClientSecret' | 'callbackUrl'>,
  options: { fetcher?: typeof fetch } = {}
): Promise<IdentityProviderPort> {
  const client = await oidc.discovery(
    new URL('https://accounts.google.com'),
    config.googleClientId,
    config.googleClientSecret,
    undefined,
    {
      timeout: 10,
      ...(options.fetcher ? { [oidc.customFetch]: options.fetcher } : {})
    }
  );
  // Validate ID-token signatures against the provider's published keys.
  oidc.enableNonRepudiationChecks(client);

  return {
    async start(): Promise<IdentityFlow & { url: string }> {
      const verifier = oidc.randomPKCECodeVerifier();
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const url = oidc.buildAuthorizationUrl(client, {
        redirect_uri: config.callbackUrl,
        scope: 'openid profile',
        response_type: 'code',
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: 'S256',
        state,
        nonce,
        prompt: 'select_account'
      });
      return { url: url.href, state, nonce, verifier };
    },
    async finish(url: URL, flow: IdentityFlow): Promise<AuthenticatedIdentity> {
      try {
        const tokens = await oidc.authorizationCodeGrant(client, url, {
          pkceCodeVerifier: flow.verifier,
          expectedState: flow.state,
          expectedNonce: flow.nonce,
          idTokenExpected: true
        });
        const claims = tokens.claims();
        if (!claims || claims.iss !== 'https://accounts.google.com' || typeof claims.sub !== 'string' || !claims.sub) {
          throw new Error('Identidade inválida.');
        }
        return {
          issuer: claims.iss,
          subject: claims.sub,
          name: String(claims.name || 'Caçador').slice(0, 200)
        };
      } catch {
        throw new AppError(401, 'invalid_login', 'Login inválido ou expirado. Tente novamente.');
      }
    }
  };
}
