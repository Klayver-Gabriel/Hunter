# Arquitetura Cheets (v2 — TypeScript, React + Vite, NestJS, Workers/Filas e S3)

## 1. Visão Geral

O **Cheets** foi migrado de JavaScript ESM puro e servidor HTTP manual para uma arquitetura modular em **TypeScript em modo estrito** organizada em **npm workspaces**, seguindo **Clean Architecture**, **SOLID** e separação estrita entre regras de negócio, apresentação e infraestrutura.

```text
packages/
├── core/      # @cheets/core — Domínio puro, motor de cálculo, temas, migrações e casos de uso (zero framework/DOM/DB)
├── backend/   # @cheets/backend — API HTTP NestJS (main.ts) + Worker assíncrono separado (worker.main.ts)
└── web/       # @cheets/web — Frontend React + Vite + TypeScript estrito
```

---

## 2. Matriz de Dependências e Decisões Técnicas (ADRs)

Todas as versões foram verificadas diretamente no registro oficial do npm antes da adoção:

| Pacote | Versão Alvo | Motivo / Compatibilidade |
| :--- | :--- | :--- |
| `typescript` | `^5.9.3` | Compatível com `typescript-eslint` (`>=4.8.4 <6.1.0`), NestJS decorators (`emitDecoratorMetadata`) e Vite. |
| `react` / `react-dom` | `^19.3.1` | Runtime React 19 estável para interface declarativa e modular. |
| `vite` / `@vitejs/plugin-react` | `^8.4.2` / `^6.3.1` | Build rápido de frontend com HMR e proxy local para `/api` e `/auth`. |
| `react-router` | `^8.5.4` | Navegação declarativa sincronizada com rotas/hash da ficha. |
| `@tanstack/react-query` | `^5.108.7` | Cache, revalidação e mutações tipadas para chamadas remotas. |
| `react-hook-form` + `@hookform/resolvers` | `^7.93.0` / `^7.0.13` | Formulários controlados com validação nas bordas via Zod. |
| `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express` | `^12.6.3` | Backend HTTP modular com injeção de dependências nativa e suporte ESM em Node 24. |
| `@nestjs/bullmq` + `bullmq` + `ioredis` | `^12.0.2` / `^6.7.13` / `^6.1.1` | Adaptador de filas assíncronas com backoff exponencial, timeouts e DLQ atrás da interface `TaskQueuePort`. |
| `@aws-sdk/client-s3` | `^3.1188.0` | Adaptador S3 v3 modular compatível com MinIO local e provedores S3 externos atrás de `ObjectStoragePort`. |
| `zod` | `^4.6.7` | Validação de entrada nas bordas (HTTP DTOs, env config, payloads versionados de fila e formulários). |
| `pg` / `openid-client` | `^8.23.1` / `^6.8.8` | Preservam integralmente a camada PostgreSQL e o fluxo Google OIDC com PKCE S256 já validados. |
| `vitest` / `@playwright/test` | `^5.1.2` / `^1.63.0` | Testes unitários/integração nativos em TypeScript e suíte E2E em navegador real. |

---

## 3. Regras de Dependência (Clean Architecture)

1. **`@cheets/core` não depende de frameworks nem infraestrutura**:
   - Regras de personagem, atributos, perícias, motor de fórmulas/progressões (`auto_calc_engine`), perfis de sistemas de RPG, aparência, migrações de documento e sistema modular de temas vivem em `@cheets/core`.
   - Zero imports de React, NestJS, Express, `pg`, `bullmq`, `@aws-sdk/*` ou APIs do DOM.
2. **Backend organizado por domínio/funcionalidade (`auth`, `sheets`, `systems`, `campaigns`, `themes`, `events`, `health`)**:
   - Controllers HTTP (`*.controller.ts`) apenas validam bordas, extraem contexto de sessão/correlação e delegam para Application Services (`*.service.ts`).
   - Application Services dependem apenas de **interfaces (ports)** e tokens de injeção — nunca instanciam `pg`, `BullMQ` ou `S3Client` diretamente.
3. **Validação automatizada de fronteiras**:
   - `tests/unit/architectureBoundaries.test.ts` verifica estaticamente os imports de `@cheets/core` e `@cheets/backend`, garantindo que nenhuma camada interna importe camadas externas e que `worker.main.ts` não importe controllers HTTP.

---

## 4. Workers, Filas e Armazenamento de Objetos

### 4.1. Separação de Processos
- **API HTTP**: `packages/backend/dist/main.js` — inicializa `NestFactory.create(AppModule)` com headers de segurança (CSP, `X-Frame-Options`, `HSTS`), cookies `HttpOnly`, validação de CSRF/`X-Account-ID`, rate limiting distribuído e serviço de arquivos estáticos do build Vite.
- **Worker Assíncrono**: `packages/backend/dist/worker.main.js` — inicializa `NestFactory.createApplicationContext(WorkerModule)` **sem servidor HTTP e sem controllers**, compartilhando módulos de domínio, aplicação e adaptadores de persistência/storage.

### 4.2. Contratos Internos (Ports)
- **`TaskQueuePort`**: publica tarefas versionadas e validadas por Zod (`version: 1`, `taskType`, `correlationId`, `idempotencyKey`, `payload`). Nunca transporta segredos ou arquivos binários grandes.
- **`ObjectStoragePort`**: operações agnósticas de provedor (`put`, `get`, `delete`, `head`) com metadados estruturados e sem exposição de SDKs/URLs específicas para a camada de aplicação.
- **Resiliência**:
  - **Idempotência**: chave determinística por tarefa (`sheet-snapshot:<sheetId>:rev:<revision>`) + verificação via `ObjectStoragePort.head()`.
  - **Retries e Backoff**: 3 tentativas com backoff exponencial (`1000ms` base) e `timeoutMs` explícito por execução.
  - **Dead-Letter Queue (`cheets.dlq`)**: falhas definitivas após esgotar tentativas são encaminhadas para a fila de mensagens mortas com erro sanitizado, `correlationId` e histórico de tentativas.
  - **Observabilidade**: `StructuredLoggerPort` emite logs JSON com `correlationId`, `taskType`, `jobId`, `attempt` e `durationMs`.

### 4.3. Fluxo Técnico de Referência (`sheet.snapshot.sync` / `sheet.artifact.cleanup`)
Sem introduzir funcionalidades novas de produto, o ciclo de persistência de fichas conecta API → Fila → Worker → Object Storage:
1. Ao criar/atualizar uma ficha no PostgreSQL (`SheetsService`), uma tarefa `sheet.snapshot.sync` (v1) leve é publicada na `TaskQueuePort` com `{ ownerId, sheetId, revision, fingerprint, correlationId }`.
2. O processo **Worker** consome a tarefa, verifica se o objeto `sheets/<ownerId>/<sheetId>/rev-<revision>.json` já existe (idempotência), lê a ficha autoritativa no PostgreSQL e grava o snapshot normalizado no `ObjectStoragePort` (MinIO/S3).
3. Ao excluir uma ficha (`DELETE /api/sheets/:id`), publica `sheet.artifact.cleanup` (v1) para remoção assíncrona do artefato no `ObjectStoragePort`.
4. Em ambientes sem Redis/MinIO (ex.: testes unitários ou `QUEUE_DRIVER=memory` / `STORAGE_DRIVER=memory`), os adaptadores em memória implementam os mesmos contratos de forma determinística.

### 4.4. Avaliação de Outbox Transacional
- **Decisão**: Não introduzir tabela de outbox transacional nesta etapa.
- **Justificativa**: O fluxo de referência (`sheet.snapshot.sync`) é derivado de estado autoritativo no PostgreSQL e 100% idempotente/reconciliável (a fonte da verdade continua sendo `hunter_sheets`). Falhas transitórias na publicação pós-commit são logadas estruturadamente sem bloquear a gravação síncrona da ficha. Caso surjam no futuro fluxos de efeitos externos não-reconciliáveis (ex.: cobranças ou webhooks transacionais), a camada `TaskQueuePort` já está isolada para receber um adaptador `PostgresOutboxQueueAdapter` sem alterar os casos de uso.

---

## 5. Preservação de Dados e Permissões PostgreSQL

- As migrações SQL `001_remote.sql`, `002_systems.sql`, `003_campaigns.sql` e `004_themes.sql` são preservadas de forma aditiva e compatível com bancos já existentes.
- `configureRuntimeRole` foi atualizado para conceder permissões explícitas ao papel `hunter_runtime` também nas tabelas `hunter_themes`, `hunter_theme_preferences` e `hunter_shared_themes`, mantendo a restrição de ausência de `DELETE` em `hunter_sheets` e `CREATE` em `public`.
