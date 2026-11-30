# PNA - Personal Notifier API

API pessoal de notificações via WhatsApp para homelab, aplicações pessoais e webhooks externos.

O serviço envia notificações exclusivamente para **um único número destinatário** (configurado via variável de ambiente), utilizando uma conta secundária do WhatsApp como remetente através da **Evolution API**, com processamento assíncrono via **BullMQ + Valkey** e persistência em **PostgreSQL + Prisma**.

> **Uso exclusivamente pessoal:** não há suporte a múltiplos destinatários, campanhas ou disparos em massa. Qualquer tentativa de enviar campos extras (como `recipient` ou `number`) no payload é rejeitada com `400 Bad Request`.

---

## Stack Tecnológica

- **Node.js 22+ / TypeScript (ESM)**
- **NestJS 11**
- **PostgreSQL 16 + Prisma ORM**
- **Valkey 8 (Redis-compatible) + BullMQ**
- **Evolution API v2** (atrás de uma camada de abstração `MessagingProvider`)
- **Docker & Docker Compose**
- **Vitest**

---

## Arquitetura

- **API (`dist/main.js`)**: recebe requisições autenticadas por API Key, aplica rate limiting por aplicação no Valkey, persiste a notificação no PostgreSQL e enfileira o job no BullMQ.
- **Worker (`dist/worker.js`)**: processo independente que consome a fila `notifications` respeitando prioridades (`high` > `normal` > `low`), cadência global de envio (proteção da conta remetente), retry com backoff exponencial e falhas permanentes.
- **Evolution API**: gerencia a sessão do WhatsApp remetente e envia atualizações de status (`DELIVERED`, `READ`, `connection.update`) para `POST /api/v1/webhooks/evolution` de forma autenticada e idempotente.

---

## Variáveis de Ambiente

Copie `.env.example` para `.env` e preencha os valores:

```bash
cp .env.example .env
```

| Variável | Obrigatória | Padrão | Descrição |
|---|---|---|---|
| `NODE_ENV` | Não | `development` | Ambiente (`development`, `test`, `production`) |
| `PORT` | Não | `3000` | Porta HTTP da API |
| `LOG_LEVEL` | Não | `log` | Nível de log (`verbose`, `debug`, `log`, `warn`, `error`) |
| `POSTGRES_USER` | Sim (Docker) | `postgres` | Usuário do PostgreSQL |
| `POSTGRES_PASSWORD` | Sim (Docker) | — | Senha do PostgreSQL |
| `POSTGRES_DB` | Não | `personal_notify` | Database da API |
| `EVOLUTION_DB` | Não | `evolution` | Database separado usado pela Evolution API |
| `DATABASE_URL` | Sim | — | String de conexão Prisma/PostgreSQL |
| `VALKEY_HOST` | Não | `localhost` | Host do Valkey |
| `VALKEY_PORT` | Não | `6379` | Porta do Valkey |
| `VALKEY_PASSWORD` | Sim (Docker) | — | Senha do Valkey |
| `VALKEY_DB` | Não | `0` | DB do Valkey para a API/BullMQ |
| `EVOLUTION_VALKEY_DB` | Não | `1` | DB do Valkey para cache da Evolution API |
| `ADMIN_API_KEY` | Sim | — | Chave administrativa (mín. 16 caracteres) |
| `API_KEY_PEPPER` | Sim | — | Segredo HMAC-SHA256 para hash das API Keys (mín. 16 caracteres) |
| `DEFAULT_RATE_LIMIT_PER_MINUTE` | Não | `30` | Limite padrão de requisições/minuto por aplicação |
| `WHATSAPP_RECIPIENT_NUMBER` | Sim | — | Seu WhatsApp principal (somente dígitos com DDI, ex.: `5511999999999`) |
| `MESSAGING_PROVIDER` | Não | `evolution` | Provedor ativo (`evolution`) |
| `EVOLUTION_API_URL` | Sim | — | URL base da Evolution API |
| `EVOLUTION_API_KEY` | Sim | — | Global API Key da Evolution API |
| `EVOLUTION_INSTANCE_NAME` | Sim | `personal-notify-sender` | Nome da instância remetente na Evolution API |
| `EVOLUTION_REQUEST_TIMEOUT_MS` | Não | `15000` | Timeout HTTP (ms) para chamadas à Evolution API |
| `EVOLUTION_AUTO_RECONNECT` | Não | `true` | Tenta reiniciar a instância automaticamente se detectar desconexão |
| `EVOLUTION_WEBHOOK_SECRET` | Sim | — | Segredo compartilhado para validar webhooks (mín. 16 caracteres) |
| `EVOLUTION_WEBHOOK_URL` | Não | `http://api:3000/api/v1/webhooks/evolution?secret=...` | URL configurada na Evolution API |
| `EXAMPLE_WEBHOOK_SECRET` | Não | — | Segredo opcional para o adaptador de exemplo (`POST /api/v1/webhooks/inbound/example`) |
| `INBOUND_WEBHOOK_MAX_SKEW_SECONDS` | Não | `300` | Janela máxima (segundos) de anti-replay para timestamps de webhooks |
| `QUEUE_NAME` | Não | `notifications` | Nome da fila BullMQ |
| `QUEUE_MAX_ATTEMPTS` | Não | `5` | Máximo de tentativas por mensagem |
| `QUEUE_BACKOFF_DELAY_MS` | Não | `3000` | Atraso inicial (ms) do backoff exponencial |
| `WORKER_CONCURRENCY` | Não | `1` | Concorrência do worker |
| `WORKER_RATE_LIMIT_MAX` | Não | `1` | Máximo de envios por janela no worker |
| `WORKER_RATE_LIMIT_DURATION_MS` | Não | `1500` | Janela (ms) do rate limiter global de saída |

Dica para gerar segredos fortes:

```bash
openssl rand -hex 32
```

---

## Instalação e Uso com Docker Compose (Homelab)

### 1. Configurar o `.env`

```bash
cp .env.example .env
# Edite o .env com seus segredos e seu WHATSAPP_RECIPIENT_NUMBER
```

### 2. Subir a stack

```bash
docker compose up -d --build
```

Os seguintes serviços serão iniciados:
- `pwn-postgres` (PostgreSQL 16 com volumes persistentes e bancos `personal_notify` e `evolution`)
- `pwn-valkey` (Valkey 8 com AOF habilitado)
- `pwn-evolution-api` (Evolution API exposta **apenas** em `127.0.0.1:8080`)
- `pwn-api` (executa `prisma migrate deploy` automaticamente e inicia `dist/main.js`)
- `pwn-worker` (processo separado `dist/worker.js` consumindo a fila BullMQ)

### 3. Criar a instância e parear o WhatsApp secundário (Evolution API)

Como a Evolution API fica vinculada apenas a `127.0.0.1:8080`, execute no próprio servidor (ou via túnel SSH):

```bash
# Substitua pelos valores do seu .env
export EVOLUTION_API_KEY="sua_evolution_api_key"
export EVOLUTION_INSTANCE_NAME="personal-notify-sender"

curl -X POST http://127.0.0.1:8080/instance/create \
  -H "Content-Type: application/json" \
  -H "apikey: ${EVOLUTION_API_KEY}" \
  -d "{
    \"instanceName\": \"${EVOLUTION_INSTANCE_NAME}\",
    \"integration\": \"WHATSAPP-BAILEYS\",
    \"qrcode\": true
  }"
```

Para obter o QR Code (base64 ou pairing code) e conectar a **conta secundária do WhatsApp**:

```bash
curl -X GET "http://127.0.0.1:8080/instance/connect/${EVOLUTION_INSTANCE_NAME}" \
  -H "apikey: ${EVOLUTION_API_KEY}"
```

Após escanear o QR Code no WhatsApp secundário, confirme o estado da conexão pela própria API:

```bash
curl -s http://localhost:3000/api/v1/health/whatsapp \
  -H "X-API-Key: ${ADMIN_API_KEY}"
```

---

## Exemplos de Integração (cURL)

### 1. Verificar saúde da aplicação

```bash
curl -s http://localhost:3000/api/v1/health
```

### 2. Criar uma aplicação (Admin)

```bash
curl -X POST http://localhost:3000/api/v1/applications \
  -H "Content-Type: application/json" \
  -H "X-API-Key: ${ADMIN_API_KEY}" \
  -d '{
    "name": "homelab",
    "description": "Alertas de infraestrutura e monitoramento",
    "rateLimitPerMinute": 30
  }'
```

### 3. Gerar uma API Key para a aplicação (Admin)

```bash
curl -X POST "http://localhost:3000/api/v1/applications/${APP_ID}/keys" \
  -H "Content-Type: application/json" \
  -H "X-API-Key: ${ADMIN_API_KEY}" \
  -d '{
    "name": "uptime-kuma"
  }'
```

> A chave (`pwn_...`) é retornada **uma única vez**. Apenas o hash HMAC-SHA256 é persistido no banco.

Alternativa via CLI (bootstrap rápido):

```bash
docker compose exec api npx tsx src/scripts/bootstrap-key.ts --app homelab --key-name default
```

### 4. Enviar uma notificação

Aceita o header `X-API-Key: <chave>` ou `Authorization: Bearer <chave>`.

```bash
curl -X POST http://localhost:3000/api/v1/messages \
  -H "Content-Type: application/json" \
  -H "X-API-Key: ${APP_API_KEY}" \
  -d '{
    "title": "Homelab",
    "message": "O serviço Nextcloud está indisponível.",
    "priority": "high"
  }'
```

Resposta esperada (`202 Accepted`):

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "application": {
    "id": "...",
    "name": "homelab"
  },
  "title": "Homelab",
  "message": "O serviço Nextcloud está indisponível.",
  "priority": "high",
  "status": "QUEUED",
  "attempts": 0,
  "maxAttempts": 5,
  "provider": "evolution",
  "providerMessageId": null,
  "lastError": null,
  "createdAt": "2026-11-30T14:00:00.000Z",
  "sentAt": null,
  "deliveredAt": null,
  "readAt": null,
  "updatedAt": "2026-11-30T14:00:00.000Z"
}
```

### 5. Consultar histórico de mensagens

Cada aplicação vê apenas suas próprias mensagens; `ADMIN_API_KEY` visualiza todas.

```bash
# Listar histórico (com filtros opcionais: status, priority, page, limit)
curl -s "http://localhost:3000/api/v1/messages?status=SENT&page=1&limit=20" \
  -H "X-API-Key: ${APP_API_KEY}"

# Consultar uma notificação específica
curl -s "http://localhost:3000/api/v1/messages/${MESSAGE_ID}" \
  -H "X-API-Key: ${APP_API_KEY}"
```

### 6. Revogar uma API Key (Admin)

```bash
curl -X DELETE "http://localhost:3000/api/v1/applications/${APP_ID}/keys/${KEY_ID}" \
  -H "X-API-Key: ${ADMIN_API_KEY}"
```

---

## Endpoints Disponíveis

| Método | Endpoint | Autenticação | Descrição |
|---|---|---|---|
| `POST` | `/api/v1/messages` | Application API Key | Enfileira notificação para o destinatário único |
| `GET` | `/api/v1/messages` | App Key ou Admin Key | Lista histórico (escopo da app ou global para admin) |
| `GET` | `/api/v1/messages/:id` | App Key ou Admin Key | Consulta detalhes de uma notificação |
| `GET` | `/api/v1/health` | Público | Saúde da API, PostgreSQL e Valkey |
| `GET` | `/api/v1/health/whatsapp` | Admin API Key | Estado da conexão com o provedor WhatsApp |
| `POST` | `/api/v1/webhooks/evolution` | Webhook Secret | Recebe eventos da Evolution API (idempotente) |
| `POST` | `/api/v1/webhooks/inbound/:source` | App API Key + HMAC | Recebe webhooks personalizados (inclui adaptador `example` como referência) |
| `POST` | `/api/v1/applications` | Admin API Key | Cria aplicação |
| `GET` | `/api/v1/applications` | Admin API Key | Lista aplicações |
| `POST` | `/api/v1/applications/:id/keys` | Admin API Key | Gera nova API Key |
| `GET` | `/api/v1/applications/:id/keys` | Admin API Key | Lista metadados das chaves |
| `DELETE` | `/api/v1/applications/:id/keys/:keyId` | Admin API Key | Revoga uma API Key |

---

## Desenvolvimento Local (sem Docker para API/Worker)

```bash
npm install
npx prisma generate
npx prisma migrate deploy

# Terminal 1 — API
npm run start:dev

# Terminal 2 — Worker BullMQ
npm run start:worker:dev
```

### Testes e Validação

```bash
npm run typecheck
npm run build
npm test
```

---

## Webhooks de Entrada Personalizados (`POST /api/v1/webhooks/inbound/:source`)

Para integrar serviços que enviam payloads próprios (com assinatura HMAC, formatos específicos etc.) sem precisar de um middleware externo, o projeto inclui uma arquitetura extensível de adaptadores em `src/webhooks/inbound/`.

- Veja o adaptador de referência em [src/webhooks/inbound/example.adapter.ts](src/webhooks/inbound/example.adapter.ts) (rota `POST /api/v1/webhooks/inbound/example`).
- Para criar o seu próprio adaptador:
  1. Copie `example.adapter.ts` implementando `InboundWebhookAdapter`.
  2. Registre o novo adaptador no array `INBOUND_WEBHOOK_ADAPTERS` em [src/webhooks/webhooks.module.ts](src/webhooks/webhooks.module.ts).
  3. Arquivos `src/webhooks/inbound/*.local.ts` são ignorados no `.gitignore` caso deseje manter integrações privadas apenas localmente.

---

## Substituição Futura do Provedor (ex.: WhatsApp Cloud API)

A regra de negócio depende apenas da interface `MessagingProvider` ([src/providers/messaging-provider.interface.ts](src/providers/messaging-provider.interface.ts)).

Para migrar para a WhatsApp Cloud API no futuro:
1. Criar `src/providers/whatsapp-cloud/whatsapp-cloud.provider.ts` implementando `MessagingProvider`.
2. Registrar o novo valor em `MESSAGING_PROVIDER` no schema de ambiente (`src/config/env.ts`) e no factory de `src/providers/providers.module.ts`.
3. Adicionar o endpoint de webhook correspondente em `src/webhooks/`.
