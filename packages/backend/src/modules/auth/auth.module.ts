import { Global, Module, type DynamicModule } from '@nestjs/common';
import {
  AUTH_REPOSITORY_PORT,
  IDENTITY_PROVIDER_PORT,
  type AuthRepositoryPort,
  type IdentityProviderPort
} from '../../shared/domain/ports.js';
import { PostgresAuthRepository } from './postgres-auth.repository.js';
import { AuthController } from './auth.controller.js';
import { SessionGuard } from '../../shared/http/session.guard.js';

export interface AuthModuleOptions {
  identity: IdentityProviderPort;
  authRepository?: AuthRepositoryPort;
}

@Global()
@Module({})
export class AuthModule {
  static forRoot(options: AuthModuleOptions): DynamicModule {
    const authRepoProvider = options.authRepository
      ? { provide: AUTH_REPOSITORY_PORT, useValue: options.authRepository }
      : { provide: AUTH_REPOSITORY_PORT, useClass: PostgresAuthRepository };

    return {
      module: AuthModule,
      controllers: [AuthController],
      providers: [
        { provide: IDENTITY_PROVIDER_PORT, useValue: options.identity },
        authRepoProvider,
        SessionGuard
      ],
      exports: [AUTH_REPOSITORY_PORT, IDENTITY_PROVIDER_PORT, SessionGuard]
    };
  }
}
