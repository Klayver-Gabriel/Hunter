# Cheets

Plataforma generalista de fichas de personagem de RPG construída em **TypeScript estrito**, com frontend **React + Vite** (`@cheets/web`), núcleo puro de domínio e motor de cálculos (`@cheets/core`), backend HTTP modular em **NestJS** (`@cheets/backend`), **PostgreSQL**, e arquitetura desacoplada para **workers assíncronos**, **filas (BullMQ/Redis)** e **armazenamento de objetos S3/MinIO**. Consulte [docs/architecture.md](docs/architecture.md) para os detalhes arquiteturais e ADRs.

Na tela inicial, selecione **Entrar com Google** para acessar as fichas da conta ou **Usar armazenamento local** para abrir as fichas deste navegador. O login Google utiliza redirecionamento na mesma janela e retorna à tela principal.

A aba **Fichas**, primeiro item da barra lateral, reúne as operações de arquivos e conta:

- **Salvar ficha** abre as opções **Salvar na conta** e **Salvar como JSON**. O JSON inclui personagem, aparência e configurações de cálculo.
- **Abrir ficha** permite selecionar uma ficha da conta ou escolher um arquivo JSON. Ao abrir um JSON autenticado, confirme a criação da ficha na conta.
- **Nova ficha** inicia outro personagem. **Excluir ficha da conta** remove a ficha ativa da lista remota.

Com login, as edições são salvas automaticamente na conta. No modo local, o autosave grava neste navegador; as operações da conta exigem login.

Consulte [autenticação, persistência e implantação](docs/remote-sheets.md) para configurar Google, banco, domínio, proxy/túnel, migração e recuperação.

## Docker

Prepare o ambiente:

```sh
npm run docker:setup
```

Preencha `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no `.env`. Cadastre `http://127.0.0.1:4173/auth/google/callback` como URI de redirecionamento autorizada do cliente Google.

```sh
npm run docker:up
```

Abra `http://127.0.0.1:4173`. O Compose inicia PostgreSQL, aplica a migração e inicia a aplicação. As senhas do banco são geradas pelo comando de configuração. Os dados ficam no volume Docker `postgres_data`, no host do Docker.

Para iniciar também o túnel ngrok, configure `COMPOSE_PROFILES=ngrok`, `NGROK_AUTHTOKEN`, `PUBLIC_URL` com seu domínio HTTPS do ngrok e `GOOGLE_CALLBACK_URL` com essa origem seguida de `/auth/google/callback` no `.env`. Execute `npm run docker:up` novamente. O túnel usa `restart: always` para voltar automaticamente quando o Docker iniciar após reiniciar o computador. O Docker deve estar habilitado para iniciar com o sistema. Consulte o [guia do ngrok](docs/remote-sheets.md#ngrok-no-docker-compose).

```sh
npm run docker:logs
npm run docker:down
```

`docker:down` preserva o volume de dados. Para PostgreSQL externo, utilize [compose.remote.yaml](compose.remote.yaml) conforme o [guia de execução](docs/remote-sheets.md#postgresql-externo).

## Desenvolvimento

Use Node.js 24 e npm:

```sh
npm ci
npm run build --workspace=@cheets/core
npm run dev        # Frontend React + Vite (porta 5173, proxy /api e /auth)
npm run dev:api    # Backend NestJS HTTP (porta 4173)
npm run dev:worker # Processo separado do Worker (BullMQ/Redis + S3/MinIO)
```

Para executar a versão compilada completa (API + frontend estático + worker):

```sh
npm run build
npm start          # Inicia a API HTTP NestJS (packages/backend/dist/main.js)
npm run start:worker # Inicia o Worker separado (packages/backend/dist/worker.main.js)
```

Para hospedar apenas o modo local, publique o diretório `packages/web/dist/` gerado por `npm run build` e configure o servidor para retornar `404` em `/api/session`. Para autenticação, campanhas, temas compartilhados e persistência remota, consulte o [guia de configuração](docs/remote-sheets.md).

## Verificações

```sh
npm ci
npx playwright install chromium
npm run test:all
```

`npm run test:all` executa lint, verificação de tipos (`typecheck`), testes unitários e de arquitetura/async (Vitest), integração remota (Vitest), build completo dos workspaces e testes E2E (Playwright). Os testes de integração PostgreSQL são ignorados quando `TEST_DATABASE_URL` não está configurada; os testes de integração in-memory (HTTP NestJS + fila + worker + armazenamento) executam sempre. O Playwright inicia o servidor de preview do frontend compilado na porta `4174` (configurável por `E2E_PORT`) e guarda traces das falhas em `test-results/`.

## Configuração de componentes

Dê **duplo clique no nome** de um atributo, recurso, perícia, resistência, defesa, iniciativa, proficiência, ataque, dano ou DT para abrir o editor desse componente. Com o nome focado, Enter ou Espaço abre o mesmo popup; no celular, use o botão ✎. Edite nível, XP e dados restantes diretamente nos respectivos campos.

O popup oferece **Padrão**, **Manual**, **Fórmula** e **Progressão por nível**, além de nome, prévia e parâmetros específicos. Opções avançadas guardam limites, regras de progressão, ajustes de combate e detalhamento do cálculo. Salvar confirma nome e configuração juntos. Cancelar ou Escape descarta o rascunho.

- `VALOR_PADRAO + MOD_INT` ajusta o cálculo original; uma expressão como `FOR * 2` substitui o cálculo base. Bônus temporários são aplicados uma vez depois da regra.
- O seletor **Usar outro valor** insere referências estáveis a outros componentes. Para recursos, há opções separadas para valor atual e máximo. Renomear não quebra referências; dependências circulares e exclusões de componentes referenciados são rejeitadas.
- Em recursos, **Não negativo** começa ativado. Desativar permite saldo atual negativo; o máximo continua maior ou igual a zero. Aumentar o máximo não recupera o recurso; reduzir o máximo limita o atual e recalcula os dependentes.
- Vida Máxima e HP compartilham a regra do recurso de vida. A DT de magias configura a conjuração global; cada magia também possui um popup contextual de DT, além do cadastro completo.
- Perícias das duas tabelas mantêm suas regras ao trocar a tabela visível. O cálculo padrão utiliza atributo, proficiência/expertise, bônus, buffs e maestria.

**Configurações** reúne criação e gestão de características personalizadas, exibidas em um bloco próprio da ficha. **Editar componentes** permite renomear em lote, ocultar e restaurar componentes. **Efeitos** mantém as ações explícitas de turno, rodada e descanso. Ocultar componentes preserva seus dados e cálculos.

## Personalização

Nomes de registros são gravados no cadastro; nomes estruturais são rótulos de apresentação. Os componentes utilizam IDs estáveis. O documento exportado inclui as configurações de aparência e cálculo.

Na **Biblioteca da Guilda**, edite uma arma ou armadura e selecione uma foto. A imagem é compactada para até 400 KB, fica salva junto à ficha e aparece na biblioteca e nas áreas em que o item está equipado. No cartão de cada atributo, use o lápis para abrir **Configurações** de cálculo; os campos de limite mínimo e máximo ficam visíveis ao abrir esse editor.

No cabeçalho da ficha, clique no retrato para abrir os controles de troca, remoção, largura, altura, zoom e posição do enquadramento. A foto e seus ajustes são salvos na ficha e incluídos no JSON exportado.

## Visualização de registros

Em **Registros**, alterne entre **Grade**, para localizar itens rapidamente, e **Lista**, para ler cada poder, magia ou anotação em uma linha com a descrição completa. A preferência é independente para cada aba e fica salva neste navegador; ela não altera o conteúdo da ficha.

Use **Buscar registros** para filtrar por título, origem/tipo, nível, escola, data ou descrição. A busca ignora diferenças de acentuação e acompanha a aba ativa.

## Formato e recuperação

O JSON exportado usa este envelope:

```json
{
  "formatVersion": 1,
  "character": { "schemaVersion": 5 },
  "sheetAppearance": {
    "version": 1,
    "components": {
      "resource:hp": {
        "label": "Vitalidade",
        "colors": { "dark": { "accent": "#aa3344" } }
      }
    },
    "layouts": { "desktop": {}, "mobile": {} }
  }
}
```

O exemplo omite os demais dados obrigatórios do personagem. Uma posição tem `{parent, x, y, w, h}`: `x`/`w` são percentuais da largura do contêiner; `y`/`h` usam pixels CSS. Seções ficam na raiz; campos podem ficar na raiz ou em uma seção. Mapas de layout vazios usam a disposição original.

Chaves de `localStorage`:

| Chave | Conteúdo |
| --- | --- |
| `hunterscodex:sheet:v1` | Documento atual, gravado em uma única operação |
| `hunterscodex:character:v1` | Ficha legada, preservada durante a migração |
| `hunterscodex:sheet:backup` | Conteúdo anterior à última migração ou substituição |
| `hunterscodex:preferences:v1` | Preferência de tema e visualização das listas, excluída da exportação |

O schema atual do personagem é 5. A importação aplica as migrações de documentos legados e preserva campos desconhecidos do personagem. Documentos sem aparência recebem a configuração padrão. A validação verifica a versão do schema, os identificadores e os valores de aparência.

Em erro de carregamento, use as opções da tela para baixar o original, importar uma ficha recuperada ou tentar novamente. Para recuperação manual, salve o conteúdo da chave de backup como arquivo JSON e use **Importar ficha recuperada**. O arquivo é validado antes de substituir o documento. Mantenha exportações periódicas para guardar cópias das fichas fora do navegador.

O autosave local utiliza debounce de 500 ms. Uma falha mantém as alterações na memória e mostra **Erro ao salvar**; use **Fichas → Salvar ficha → Salvar como JSON** para recuperar a edição. O indicador **Salvo** confirma a gravação em `localStorage`. Consulte o [guia de fichas remotas](docs/remote-sheets.md#autosave) para os estados de salvamento da conta.
