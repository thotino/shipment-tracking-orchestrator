# Shipment Tracking Orchestrator

[English](#english) | [Français](#français)

---

## English

### Table of contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Modules](#modules)
- [Getting started](#getting-started)
- [Maintenance](#maintenance)
- [Repository structure](#repository-structure)
- [Known issues and TODOs](#known-issues-and-todos)

### Overview

Shipment Tracking Orchestrator is a small data pipeline that loads shipment tracking records, sends them through Kafka, indexes them into Elasticsearch, and serves them over an HTTP API.

| Component          | Type                        | Technology                                                  |
| ------------------ | --------------------------- | ----------------------------------------------------------- |
| `feed-processor`   | One-shot Node.js worker     | TypeScript, `kafkajs`, `csv-parse`, `winston`               |
| `tracking-indexer` | One-shot Node.js worker     | TypeScript, `@confluentinc/kafka-javascript`, `@elastic/elasticsearch`, `winston` |
| `tracking-api`     | HTTP API                    | TypeScript, NestJS 12, `class-validator`, `@elastic/elasticsearch` |
| `broker`           | Kafka broker (KRaft mode)   | `apache/kafka:latest`                                       |
| `elasticsearch`    | Elasticsearch single node   | `elasticsearch-wolfi:9.5.6`                                 |

All three Node.js modules target **Node.js 26** (`.nvmrc` = `v26`; Docker images use `node:26` and `node:26-slim`).

### Architecture

```mermaid
flowchart LR
    CSV[("feed-processor/data/expeditions.csv")]
    FP["feed-processor<br/>(one-shot worker)"]
    K[["Kafka topic<br/>shipment-tracking<br/>(3 partitions, 24h retention)"]]
    TI["tracking-indexer<br/>(one-shot worker)"]
    ES[("Elasticsearch<br/>indices shipment-tracking-{timestamp}<br/>aliases latest- / previous-shipment-tracking")]
    API["tracking-api<br/>(NestJS, port 3000)"]
    C(["HTTP client"])

    CSV -- "read (; delimited)" --> FP
    FP -- "produce JSON<br/>key = id_expedition" --> K
    K -- "snapshot read<br/>(low to high watermark)" --> TI
    TI -- "create index, bulk index,<br/>rotate aliases" --> ES
    C -- "GET /tracking, /tracking/:id, /health" --> API
    API -- "get / search on<br/>latest-shipment-tracking" --> ES
```

Data flow, step by step:

1. **`feed-processor`** reads `data/expeditions.csv`, turns each row into a JSON message (adding an `id` field equal to `id_expedition`) and produces it to the `shipment-tracking` topic, keyed by `id`. Then it exits.
2. **`tracking-indexer`** takes a *snapshot* of the topic: for every partition it reads from the low watermark up to the high watermark observed at startup, bulk-indexes the messages into a brand new index `shipment-tracking-<Date.now()>`, then switches aliases (`latest-shipment-tracking` -> new index, `previous-shipment-tracking` -> former latest) and deletes older indices. Then it exits.
3. **`tracking-api`** always queries the `latest-shipment-tracking` alias, so a new indexation run becomes visible atomically when the alias is swapped.

#### Component interactions

The diagram below shows each component, the internal layers involved in each exchange, and the protocol or client library used.

```mermaid
flowchart LR
    subgraph FPB["feed-processor (one-shot worker)"]
        direction TB
        CSV[("data/expeditions.csv")]
        FPR["FeedRepository<br/>(csv-parse stream)"]
        FPS["MessageProductionService"]
        FPM["MessageRepository<br/>(batches of 100)"]
        FPC["KafkaProducer<br/>(kafkajs)"]
        CSV --> FPR --> FPS --> FPM --> FPC
    end

    subgraph KB["Kafka"]
        direction TB
        INIT["init-topic<br/>(one-shot, kafka-topics.sh)"]
        BROKER[["broker :9092<br/>topic shipment-tracking<br/>3 partitions"]]
        INIT -- "create topic<br/>(if not exists)" --> BROKER
    end

    subgraph TIB["tracking-indexer (one-shot worker)"]
        direction TB
        TIC["KafkaConsumerConnector<br/>(librdkafka)"]
        TIM["TrackingMessageRepository"]
        TIS["IndexMessageService<br/>+ AliasRotationService"]
        TIX["TrackingIndexRepository"]
        TIE["TrackingStoreConnector<br/>(@elastic/elasticsearch)"]
        TIC --> TIM --> TIS --> TIX --> TIE
    end

    ES[("elasticsearch :9200<br/>shipment-tracking-{timestamp}<br/>latest-shipment-tracking<br/>previous-shipment-tracking")]

    subgraph APIB["tracking-api (NestJS, :3000)"]
        direction TB
        CTRL["TrackingController<br/>HealthController"]
        SVC["TrackingService"]
        REPO["TrackingRepository"]
        CON["TrackingStoreConnector<br/>(@elastic/elasticsearch)"]
        CTRL --> SVC --> REPO --> CON
    end

    CLIENT(["HTTP client"])

    FPC -- "Kafka protocol<br/>sendBatch<br/>key = id_expedition" --> BROKER
    BROKER -- "Kafka protocol<br/>queryWatermarkOffsets, assign,<br/>consume (batches of 10)" --> TIC
    TIE -- "HTTP REST<br/>indices.create, bulk, flush,<br/>indices.get, updateAliases,<br/>indices.delete" --> ES
    CLIENT -- "HTTP GET<br/>/tracking, /tracking/:id, /health" --> CTRL
    CON -- "HTTP REST<br/>get / search on<br/>latest-shipment-tracking" --> ES
```

Sequence of a complete run, from ingestion to serving:

```mermaid
sequenceDiagram
    autonumber
    participant FP as feed-processor
    participant K as Kafka (shipment-tracking)
    participant TI as tracking-indexer
    participant ES as Elasticsearch
    participant API as tracking-api
    actor C as HTTP client

    Note over FP,K: 1. Ingestion
    FP->>FP: Stream expeditions.csv rows (csv-parse)
    loop Batches of 100 messages
        FP->>K: sendBatch (key = id_expedition, value = JSON row + id)
    end

    Note over K,ES: 2. Indexing (topic snapshot)
    TI->>ES: indices.create shipment-tracking-{timestamp}
    TI->>K: queryWatermarkOffsets (every partition)
    TI->>K: assign partitions from the low watermark
    loop Until every partition reaches its startup high watermark
        TI->>K: consume(10)
        K-->>TI: messages
        TI->>ES: bulk index (_id = id)
    end
    TI->>ES: indices.flush
    TI->>ES: indices.get shipment-tracking-* (with aliases)
    TI->>ES: updateAliases (latest to new index, previous to former latest)
    TI->>ES: indices.delete (indices beyond the 2 most recent)

    Note over C,ES: 3. Serving
    C->>API: GET /tracking (q, offset, limit)
    API->>ES: search on latest-shipment-tracking
    ES-->>API: hits + total
    API-->>C: 200 JSON + Content-Range header
    C->>API: GET /tracking/:id
    API->>ES: get on latest-shipment-tracking
    ES-->>API: document or not found
    API-->>C: 200 JSON or 404
```

Startup order enforced by Docker Compose (`depends_on` conditions):

```mermaid
flowchart LR
    BROKER["broker"] -- "service_healthy" --> INIT["init-topic"]
    INIT -- "service_completed_successfully" --> FP["feed-processor"]
    FP -- "service_completed_successfully" --> TI["tracking-indexer"]
    ES["elasticsearch"] -- "service_healthy" --> TI
    ES -- "service_healthy" --> API["tracking-api"]
```

Summary of the interactions:

| From               | To                 | Protocol / client                          | Interaction                                                                 |
| ------------------ | ------------------ | ------------------------------------------ | --------------------------------------------------------------------------- |
| `init-topic`       | `broker`           | Kafka admin (`kafka-topics.sh`)            | Creates the `shipment-tracking` topic once the broker is healthy.           |
| `feed-processor`   | `broker`           | Kafka protocol (`kafkajs`)                 | Produces one JSON message per CSV row, keyed by `id_expedition`.            |
| `tracking-indexer` | `broker`           | Kafka protocol (`@confluentinc/kafka-javascript`) | Reads the whole topic as a snapshot (assign, no offset commit).      |
| `tracking-indexer` | `elasticsearch`    | HTTP REST (`@elastic/elasticsearch`)       | Creates a new index, bulk-indexes, rotates the aliases, purges old indices. |
| HTTP client        | `tracking-api`     | HTTP (port `3000`)                         | Searches and reads shipments, liveness probe.                               |
| `tracking-api`     | `elasticsearch`    | HTTP REST (`@elastic/elasticsearch`)       | `search` and `get` on the `latest-shipment-tracking` alias only.            |

> The two workers do not talk to each other or to `tracking-api` directly: Kafka decouples ingestion from indexing, and the `latest-shipment-tracking` alias decouples indexing from serving. Under Docker Compose the workers still use hard-coded `localhost` endpoints, see [Known issues and TODOs](#known-issues-and-todos).

### Modules

All modules follow the same layered architecture (see [Layered code conventions](#layered-code-conventions)). The two workers have no HTTP layer, so they only use `connectors`, `repositories` and `services`, wired together by `src/main.ts`.

#### `feed-processor`

- **Role**: reads the shipment feed (CSV) and publishes one Kafka message per shipment.
- **Input**: `data/expeditions.csv` (resolved relative to the compiled/source file: `../data/expeditions.csv`). Semicolon-delimited with a header row. Columns: `id_expedition`, `date_expedition`, `expediteur`, `destinataire`, `ville_depart`, `ville_arrivee`, `transporteur`, `statut`, `poids_kg`, `code_suivi`.
- **Output**: Kafka topic `shipment-tracking`. Message key = `id_expedition`, value = the CSV row as JSON plus an `id` field. Messages are sent with `sendBatch` in batches of 100 (`src/utils.ts` `batchify`).
- **Configuration**:

  | Setting                          | Where                            | Value / default                    |
  | -------------------------------- | -------------------------------- | ---------------------------------- |
  | Kafka brokers                    | hard-coded in `src/connectors/KafkaProducer.ts` | `localhost:9092`    |
  | Kafka client id                  | hard-coded                       | `shipment-tracking-producer`       |
  | kafkajs log level                | hard-coded                       | `DEBUG`                            |
  | Topic                            | hard-coded in `src/repositories/MessageRepository.ts` | `shipment-tracking` |
  | `LOG_LEVEL`                      | env var (`src/logger.ts`)        | `info`                             |
  | `KAFKAJS_NO_PARTITIONER_WARNING` | set by `npm run dev` and the Dockerfile | `1`                         |

  `config` and `dotenv` are listed as dependencies but are not used by the source code at the moment.
- **Layers**:

  ```text
  src/
  ├── main.ts                              # entrypoint: connect, run service, disconnect
  ├── connectors/KafkaProducer.ts          # kafkajs client + producer
  ├── repositories/FeedRepository.ts       # streams CSV rows (async generator)
  ├── repositories/MessageRepository.ts    # batches + produces messages to Kafka
  ├── services/MessageProductionService.ts # orchestrates feed -> Kafka
  ├── utils.ts                             # batchify helper
  ├── logger.ts                            # winston logger
  └── types/tracking-messages.d.ts
  ```

#### `tracking-indexer`

- **Role**: builds a fresh Elasticsearch index from the full content of the Kafka topic and promotes it through alias rotation.
- **Input**: Kafka topic `shipment-tracking`, consumed with librdkafka (`@confluentinc/kafka-javascript`). Partitions are explicitly *assigned* (not subscribed) from their low watermark; auto-commit is disabled and no offsets are committed. Consumption stops when every partition reaches the high watermark captured at startup, or on `SIGINT`/`SIGTERM`. Batches of 10 messages.
- **Output**: Elasticsearch.
  - New index per run: `shipment-tracking-<epoch ms>`, created with `number_of_shards: 1`. No explicit mapping (Elasticsearch dynamic mapping applies).
  - Document `_id` = message `id` (i.e. `id_expedition`).
  - Aliases: `latest-shipment-tracking` (new index) and `previous-shipment-tracking` (former latest).
  - Retention: the 2 most recent `shipment-tracking-*` indices are kept, older ones are deleted.
  - If filling the index fails, the new index is deleted.
- **Configuration**:

  | Setting            | Where                                         | Value / default                     |
  | ------------------ | --------------------------------------------- | ----------------------------------- |
  | Kafka bootstrap    | hard-coded in `src/connectors/KafkaConsumerConnector.ts` | `localhost:9092`         |
  | Consumer group id  | hard-coded                                    | `shipment-tracking-consumer-group`  |
  | Topic              | hard-coded                                    | `shipment-tracking`                 |
  | Elasticsearch URL  | hard-coded in `src/connectors/index.ts`       | `http://localhost:9200`             |
  | `LOG_LEVEL`        | env var (`src/logger.ts`)                     | `info` (`error`, `warn`, `info`, `debug`) |

  Logs are JSON with a timestamp and error stacks. A `config/default.json` file exists (and is copied into the Docker image) but is **not read** by the source code yet.
- **Layers**:

  ```text
  src/
  ├── main.ts                                  # entrypoint, AbortController on SIGINT/SIGTERM
  ├── connectors/KafkaConsumerConnector.ts     # librdkafka consumer, snapshot / drain logic
  ├── connectors/TrackingStoreConnector.ts     # Elasticsearch client
  ├── repositories/TrackingMessageRepository.ts # Kafka messages -> documents + positions
  ├── repositories/TrackingIndexRepository.ts   # index create / bulk / flush / aliases / delete
  ├── services/IndexMessageService.ts          # orchestrates a full indexation run
  ├── services/AliasRotationService.ts         # alias swap + old index purge
  ├── logger.ts
  └── types/
  ```

#### `tracking-api`

- **Role**: read-only HTTP API over the indexed shipments (NestJS).
- **Input**: Elasticsearch alias `latest-shipment-tracking`.
- **Output**: JSON over HTTP, port `3000` by default.
- **Configuration**:

  | Env var              | Required | Default | Description                                                 |
  | -------------------- | -------- | ------- | ----------------------------------------------------------- |
  | `TRACKING_STORE_URL` | yes      | none    | Elasticsearch URL. Read with `ConfigService.getOrThrow`, the app fails at startup if missing. |
  | `PORT`               | no       | `3000`  | HTTP port (invalid values fall back to `3000`).             |

  `@nestjs/config` loads a `.env` file from the module directory. This file is git-ignored and there is no `.env.example`; create it yourself (see [Run a module locally](#run-a-module-locally)).
- **Endpoints**:

  | Method | Route            | Description |
  | ------ | ---------------- | ----------- |
  | `GET`  | `/health`        | Liveness probe, always returns `200 {"status":"ok"}`. It does **not** check Elasticsearch. |
  | `GET`  | `/tracking`      | Search / list shipments. |
  | `GET`  | `/tracking/:id`  | Get one shipment by id (e.g. `EXP-0001`). Returns `404` if it does not exist. |

  Query parameters for `GET /tracking`:

  | Param    | Type    | Default | Rules                                                     |
  | -------- | ------- | ------- | --------------------------------------------------------- |
  | `q`      | string  | none    | Optional, trimmed, max 256 chars. Full-text `multi_match` on all fields (`AND` operator, `fuzziness: AUTO`, lenient). Without `q`, `match_all`. |
  | `offset` | integer | `0`     | `>= 0`, and `offset + limit <= 10000`.                    |
  | `limit`  | integer | `20`    | Between `1` and `100`.                                    |

  - Results are sorted by `_score` descending.
  - The total is returned in a `Content-Range` header: `items <first>-<last>/<total>`, or `items */<total>` when the page is empty.
  - The global `ValidationPipe` uses `whitelist` + `forbidNonWhitelisted`: any unknown query parameter returns `400`.
  - Each item is the indexed document with `id` set to the Elasticsearch `_id`.
- **OpenAPI / Swagger**: not configured.
- **Layers**:

  ```text
  src/
  ├── main.ts                         # bootstrap, global ValidationPipe, shutdown hooks
  ├── AppModule.ts                    # ConfigModule, TrackingModule, ConnectorsModule, health
  ├── connectors/
  │   ├── TrackingStoreConnector.ts   # Elasticsearch client
  │   └── connectors.module.ts        # global module, connect on bootstrap / close on shutdown
  ├── tracking/
  │   ├── controllers/                # routes, DTO validation, HTTP errors, Content-Range
  │   ├── dto/                        # SearchTrackingQueryDto, TrackingIdParamDto
  │   ├── services/                   # orchestration, raises TrackingNotFoundError
  │   ├── repositories/               # Elasticsearch get/search, mapping to Tracking entity
  │   ├── entities/                   # Tracking entity
  │   ├── errors/                     # business errors
  │   └── tracking.module.ts
  ├── health/                         # HealthController + HealthService
  └── types/
  ```

#### Infrastructure (Docker Compose)

| Service            | Image / build                  | Ports        | Notes |
| ------------------ | ------------------------------ | ------------ | ----- |
| `broker`           | `apache/kafka:latest`          | `9092`, `9093` | KRaft single node (broker + controller). Advertised listener `PLAINTEXT://localhost:9092`. Auto topic creation **disabled**. Volume `kafkadata`. Healthcheck via `kafka-topics.sh --list`. |
| `init-topic`       | `apache/kafka:latest`          | -            | One-shot. Creates `shipment-tracking` (3 partitions, replication factor 1, `retention.ms=86400000`, `segment.ms=3600000`) once the broker is healthy. |
| `elasticsearch`    | `elasticsearch-wolfi:9.5.6`    | `9200`       | `discovery.type=single-node`, security disabled, `mem_limit: 1g`. Volume `esdata`. |
| `tracking-api`     | `./tracking-api`               | `3000`       | `TRACKING_STORE_URL=http://elasticsearch:9200`. Starts when Elasticsearch is healthy. Healthcheck on `/health`. |
| `feed-processor`   | `./feed-processor`             | -            | One-shot (`restart: "no"`). Starts after `init-topic` completes successfully. |
| `tracking-indexer` | `./tracking-indexer`           | -            | One-shot (`restart: "no"`). Starts after Elasticsearch is healthy **and** `feed-processor` completed successfully. |

### Getting started

#### Prerequisites

- Docker with Docker Compose v2 (`docker compose`) and BuildKit (the Dockerfiles use `RUN --mount=type=cache`).
- Node.js 26 and npm (for local development). With nvm: `nvm use` inside each module.
- The input file `feed-processor/data/expeditions.csv`. **It is git-ignored (`*.csv`)**, so it is not present in a fresh clone. TODO: document where to obtain this file. The `feed-processor` Docker build fails without it (`COPY data ./data`).
- Free ports: `3000`, `9092`, `9093`, `9200`.
- Native build toolchain may be required by `@confluentinc/kafka-javascript` during `npm ci` on some platforms. TODO: confirm local requirements.

#### Start the whole stack with Docker Compose

```bash
docker compose up -d --build
docker compose ps
```

> **Important:** the two workers currently hard-code `localhost:9092` and `localhost:9200`, and the broker advertises `localhost:9092`. Inside a container, `localhost` is the container itself, so `feed-processor` and `tracking-indexer` **cannot reach Kafka / Elasticsearch when run by Compose** as the code stands. Since `tracking-indexer` waits for `feed-processor` to complete successfully, it will not start either. See [Known issues and TODOs](#known-issues-and-todos).

Recommended workflow until this is fixed: run the infrastructure and the API with Compose, and the workers locally.

```bash
# 1. Infrastructure + API
docker compose up -d broker init-topic elasticsearch tracking-api

# 2. Produce messages
cd feed-processor && npm ci && npm run dev && cd ..

# 3. Index them into Elasticsearch
cd tracking-indexer && npm ci && npm run dev && cd ..
```

#### Run a module locally

Start at least the infrastructure first: `docker compose up -d broker init-topic elasticsearch`.

| Module             | Install    | Dev command        | Notes |
| ------------------ | ---------- | ------------------ | ----- |
| `feed-processor`   | `npm ci`   | `npm run dev`      | Runs `src/main.ts` through `tsx`, reads `data/expeditions.csv`, exits when done. |
| `tracking-indexer` | `npm ci`   | `npm run dev`      | Runs `src/main.ts` through `tsx`, exits when the topic is drained. `Ctrl+C` aborts cleanly. |
| `tracking-api`     | `npm ci`   | `npm run start:dev` | `nest start --watch`. Alternative: `npm run build && npm start`. TODO: `start:dev` has not been verified (no `nest-cli.json` in the module). |

For `tracking-api`, create `tracking-api/.env`:

```dotenv
TRACKING_STORE_URL=http://localhost:9200
# PORT=3000
```

Production-like run of a worker: `npm run build && node dist/main.js`.

#### Verify it works

```bash
# API liveness
curl -s http://localhost:3000/health
# {"status":"ok"}

# Kafka topic
docker exec broker /opt/kafka/bin/kafka-topics.sh \
  --bootstrap-server localhost:9092 --describe --topic shipment-tracking

# Peek at a few messages
docker exec broker /opt/kafka/bin/kafka-console-consumer.sh \
  --bootstrap-server localhost:9092 --topic shipment-tracking \
  --from-beginning --max-messages 5 --property print.key=true

# Elasticsearch indices and aliases
curl -s "http://localhost:9200/_cat/indices/shipment-tracking-*?v"
curl -s "http://localhost:9200/_cat/aliases/*-shipment-tracking?v"

# Search (look at the Content-Range header for the total)
curl -si "http://localhost:3000/tracking?q=Lyon&offset=0&limit=5"

# One shipment
curl -s http://localhost:3000/tracking/EXP-0001
```

### Maintenance

#### Quality checks per module

Run these commands in each module directory (`feed-processor/`, `tracking-indexer/`, `tracking-api/`) after every change:

```bash
npm run test       # vitest run
npm run lint       # eslint .
npm run build      # tsc (tracking-api: tsc + tsc-alias with tsconfig.build.json)
npm run prettier   # prettier --write "src/**/*.ts"
```

There is no root `package.json`: each module is installed, tested and built independently.

Tests (Vitest, `clearMocks` / `mockReset` / `restoreMocks` enabled):

| Module             | Current tests |
| ------------------ | ------------- |
| `feed-processor`   | `src/__tests__/logger.test.ts` |
| `tracking-indexer` | `src/__tests__/logger.test.ts` |
| `tracking-api`     | Unit: `tracking.controller.spec.ts`, `tracking.service.spec.ts`, `HealthController.test.ts`, `HealthService.test.ts`. E2E: `src/health/__tests__/health.e2e.test.ts` (boots the Nest app on a random port and replaces `ConnectorsModule` with `ConnectorsTestingModule`, so no Elasticsearch is needed). |

Tests live in `__tests__/` folders next to the code and are named `*.test.ts` or `*.spec.ts`. They are excluded from the TypeScript build and from the Docker build context.

#### Layered code conventions

| Layer          | Responsibility | Must not |
| -------------- | -------------- | -------- |
| `connectors`   | Transport: clients and connection lifecycle for a data source (Kafka, Elasticsearch). Expose `connect()` / `close()` (`BaseConnectorInterface`). | Contain queries or business rules. |
| `repositories` | Data access: build queries, call connectors, map raw responses to entities. | Raise business errors or know about HTTP. |
| `services`     | Orchestration and application logic. Raise business errors (e.g. `TrackingNotFoundError`). | Talk to connectors directly or know about HTTP. |
| `controllers`  | HTTP only (`tracking-api`): routes, schema validation (DTOs with `class-validator`), parameter extraction, responses, mapping business errors to HTTP exceptions. | Contain business logic or queries. |

Dependencies always point downwards: `controllers -> services -> repositories -> connectors`.

#### Adding a feature or endpoint (`tracking-api`)

1. **Connector** (only for a new data source): add a class in `src/connectors/` implementing `BaseConnectorInterface`, register it in `connectors.module.ts` (provider + `CONNECTORS` list so it is connected on bootstrap and closed on shutdown) and export it. Add a fake to `connectors/__tests__/connectors.testing-module.ts`.
2. **Repository**: in `src/<feature>/repositories/`, build the Elasticsearch request and map hits to an entity in `src/<feature>/entities/`.
3. **Service**: in `src/<feature>/services/`, orchestrate repositories and throw business errors defined in `src/<feature>/errors/`.
4. **Controller + DTO**: in `src/<feature>/controllers/` and `src/<feature>/dto/`, declare the route, validate inputs with `class-validator` / `class-transformer`, and translate business errors into Nest HTTP exceptions (see `TrackingController.findOne`).
5. **Module**: register controller and providers in `<feature>.module.ts` and import it in `AppModule.ts`.
6. **Tests**: add unit tests per layer in `__tests__/` and, if useful, an e2e test overriding `ConnectorsModule` with `ConnectorsTestingModule`. Note from `HealthController`: tsx/vitest do not emit decorator metadata, so an explicit `@Inject(...)` may be needed for constructor injection in tests.
7. Run test, lint, build, prettier.

For the workers, follow the same steps without the controller: add or extend a connector, a repository and a service, and call the service from `src/main.ts`.

#### Logs and troubleshooting

```bash
docker compose logs -f tracking-api
docker compose logs broker init-topic
docker compose logs elasticsearch
LOG_LEVEL=debug npm run dev     # workers, local
```

| Symptom | Likely cause |
| ------- | ------------ |
| `feed-processor` / `tracking-indexer` containers fail to connect | Hard-coded `localhost` endpoints, see [Known issues and TODOs](#known-issues-and-todos). Run the workers locally. |
| `feed-processor` fails with an unknown topic error | `init-topic` did not run or failed (auto topic creation is disabled). Check `docker compose logs init-topic`. |
| `feed-processor` image build fails on `COPY data ./data` | `data/expeditions.csv` is missing (git-ignored). |
| `tracking-indexer` throws `FAILED_TO_GET_TOPIC` | Topic missing or has no partitions. |
| `GET /tracking` returns `500` | Alias `latest-shipment-tracking` does not exist yet (no successful indexation run), or Elasticsearch is down. Check `_cat/aliases`. |
| `GET /tracking/:id` returns `404` | Unknown id, or alias not created yet. |
| `GET /tracking` returns `400` | Unknown query parameter, `limit` outside 1..100, or `offset + limit > 10000`. |
| `tracking-api` exits at startup | `TRACKING_STORE_URL` missing, or Elasticsearch unreachable (connectors ping it on bootstrap). |
| Elasticsearch unhealthy / killed | Not enough memory (`mem_limit: 1g`). |

#### Updating dependencies

Per module:

```bash
npm outdated
npm update                       # within semver ranges
npm install <package>@latest     # major upgrades, one at a time
npm run test && npm run lint && npm run build
```

- Always commit `package-lock.json`: the Dockerfiles use `npm ci`.
- `@confluentinc/kafka-javascript` is a native module; the Dockerfiles run `npm rebuild @confluentinc/kafka-javascript` after `npm ci --ignore-scripts`.
- To change the Node.js version, update `.nvmrc` and the `NODE_VERSION` build arg in each Dockerfile together.
- Docker images: `apache/kafka:latest` is not pinned; Elasticsearch is pinned to `9.5.6` and its version should stay compatible with the `@elastic/elasticsearch` client (`^9.5.1`).

#### Useful Docker Compose commands

```bash
docker compose up -d --build                    # build and start everything
docker compose build --no-cache tracking-api    # rebuild one image from scratch
docker compose up -d --build tracking-api       # rebuild and restart one service
docker compose run --rm feed-processor          # re-run a one-shot worker
docker compose run --rm tracking-indexer
docker compose ps                               # status and health
docker compose logs -f <service>                # follow logs
docker compose stop                             # stop, keep containers and data
docker compose down                             # remove containers, keep volumes
docker compose down -v                          # remove containers AND volumes (kafkadata, esdata): full reset
```

### Repository structure

```text
.
├── docker-compose.yml          # Kafka, topic init, Elasticsearch, API and workers
├── .claude/CLAUDE.md           # project instructions for AI assistants
├── feed-processor/
│   ├── data/expeditions.csv    # input feed (git-ignored)
│   ├── src/                    # connectors / repositories / services / main.ts
│   ├── Dockerfile, .dockerignore
│   ├── package.json, tsconfig.json, vitest.config.ts, eslint.config.ts, .prettierrc.json
│   └── .nvmrc
├── tracking-indexer/
│   ├── config/default.json     # not read by the code yet
│   ├── src/                    # connectors / repositories / services / main.ts
│   ├── Dockerfile, .dockerignore
│   ├── package.json, tsconfig.json, vitest.config.ts, eslint.config.ts, .prettierrc.json
│   └── .nvmrc
└── tracking-api/
    ├── src/                    # NestJS app: connectors / tracking / health
    ├── .env                    # local only (git-ignored)
    ├── Dockerfile, .dockerignore
    ├── package.json, tsconfig.json, tsconfig.build.json, vitest.config.ts, eslint.config.ts, .prettierrc.json
    └── .nvmrc
```

Each module also contains an empty `README.md`.

### Known issues and TODOs

- **Worker connectivity in Docker Compose**: `feed-processor` and `tracking-indexer` hard-code `localhost:9092` / `localhost:9200`, and the broker only advertises `PLAINTEXT://localhost:9092`. TODO: make endpoints configurable (env vars or `config/`) and add an internal listener (e.g. `broker:29092`) for containers.
- **Missing input data**: `feed-processor/data/expeditions.csv` is git-ignored. TODO: document how to obtain it or provide a sample.
- **`feed-processor` sends only the first batch**: `MessageRepository.produce` returns inside the batch loop, so only the first 100 rows are produced per run.
- **Unused configuration**: `tracking-indexer/config/default.json` (and the `config` / `dotenv` dependencies in both workers) are not used by the code.
- **No `.env.example`** for `tracking-api`.
- **No OpenAPI / Swagger** documentation for the API.
- **No explicit Elasticsearch mapping**: `IndexMessageService` passes `mapping: null` / `settings: null`; all CSV values are indexed as strings with dynamic mapping.
- TODO: license and contribution guidelines are not defined.

---

## Français

### Sommaire

- [Vue d'ensemble](#vue-densemble)
- [Architecture et flux de données](#architecture-et-flux-de-données)
- [Modules du projet](#modules-du-projet)
- [Démarrage](#démarrage)
- [Maintenance et exploitation](#maintenance-et-exploitation)
- [Structure du dépôt](#structure-du-dépôt)
- [Problèmes connus et TODO](#problèmes-connus-et-todo)

### Vue d'ensemble

Shipment Tracking Orchestrator est un petit pipeline de données : il charge des données de suivi d'expéditions, les fait transiter par Kafka, les indexe dans Elasticsearch et les expose via une API HTTP.

| Composant          | Type                          | Technologie                                                 |
| ------------------ | ----------------------------- | ----------------------------------------------------------- |
| `feed-processor`   | Worker Node.js à exécution unique | TypeScript, `kafkajs`, `csv-parse`, `winston`            |
| `tracking-indexer` | Worker Node.js à exécution unique | TypeScript, `@confluentinc/kafka-javascript`, `@elastic/elasticsearch`, `winston` |
| `tracking-api`     | API HTTP                      | TypeScript, NestJS 12, `class-validator`, `@elastic/elasticsearch` |
| `broker`           | Broker Kafka (mode KRaft)     | `apache/kafka:latest`                                       |
| `elasticsearch`    | Elasticsearch, nœud unique    | `elasticsearch-wolfi:9.5.6`                                 |

Les trois modules Node.js ciblent **Node.js 26** (`.nvmrc` = `v26` ; les images Docker utilisent `node:26` et `node:26-slim`).

### Architecture et flux de données

```mermaid
flowchart LR
    CSV[("feed-processor/data/expeditions.csv")]
    FP["feed-processor<br/>(worker one-shot)"]
    K[["Topic Kafka<br/>shipment-tracking<br/>(3 partitions, rétention 24h)"]]
    TI["tracking-indexer<br/>(worker one-shot)"]
    ES[("Elasticsearch<br/>index shipment-tracking-{timestamp}<br/>alias latest- / previous-shipment-tracking")]
    API["tracking-api<br/>(NestJS, port 3000)"]
    C(["Client HTTP"])

    CSV -- "lecture (séparateur ;)" --> FP
    FP -- "production JSON<br/>clé = id_expedition" --> K
    K -- "lecture snapshot<br/>(low à high watermark)" --> TI
    TI -- "création d'index, bulk,<br/>rotation des alias" --> ES
    C -- "GET /tracking, /tracking/:id, /health" --> API
    API -- "get / search sur<br/>latest-shipment-tracking" --> ES
```

Le flux, étape par étape :

1. **`feed-processor`** lit `data/expeditions.csv`, transforme chaque ligne en message JSON (en ajoutant un champ `id` égal à `id_expedition`) et le publie dans le topic `shipment-tracking`, avec `id` comme clé. Puis il s'arrête.
2. **`tracking-indexer`** prend un *snapshot* du topic : pour chaque partition, il lit du low watermark jusqu'au high watermark relevé au démarrage, indexe les messages en bulk dans un nouvel index `shipment-tracking-<Date.now()>`, puis bascule les alias (`latest-shipment-tracking` -> nouvel index, `previous-shipment-tracking` -> ancien latest) et supprime les index plus anciens. Puis il s'arrête.
3. **`tracking-api`** interroge toujours l'alias `latest-shipment-tracking` : une nouvelle indexation devient visible de façon atomique au moment de la bascule d'alias.

#### Interactions entre composants

Le schéma ci-dessous montre chaque composant, les couches internes impliquées dans chaque échange, et le protocole ou la bibliothèque cliente utilisés.

```mermaid
flowchart LR
    subgraph FPB["feed-processor (worker one-shot)"]
        direction TB
        CSV[("data/expeditions.csv")]
        FPR["FeedRepository<br/>(flux csv-parse)"]
        FPS["MessageProductionService"]
        FPM["MessageRepository<br/>(lots de 100)"]
        FPC["KafkaProducer<br/>(kafkajs)"]
        CSV --> FPR --> FPS --> FPM --> FPC
    end

    subgraph KB["Kafka"]
        direction TB
        INIT["init-topic<br/>(one-shot, kafka-topics.sh)"]
        BROKER[["broker :9092<br/>topic shipment-tracking<br/>3 partitions"]]
        INIT -- "création du topic<br/>(s'il n'existe pas)" --> BROKER
    end

    subgraph TIB["tracking-indexer (worker one-shot)"]
        direction TB
        TIC["KafkaConsumerConnector<br/>(librdkafka)"]
        TIM["TrackingMessageRepository"]
        TIS["IndexMessageService<br/>+ AliasRotationService"]
        TIX["TrackingIndexRepository"]
        TIE["TrackingStoreConnector<br/>(@elastic/elasticsearch)"]
        TIC --> TIM --> TIS --> TIX --> TIE
    end

    ES[("elasticsearch :9200<br/>shipment-tracking-{timestamp}<br/>latest-shipment-tracking<br/>previous-shipment-tracking")]

    subgraph APIB["tracking-api (NestJS, :3000)"]
        direction TB
        CTRL["TrackingController<br/>HealthController"]
        SVC["TrackingService"]
        REPO["TrackingRepository"]
        CON["TrackingStoreConnector<br/>(@elastic/elasticsearch)"]
        CTRL --> SVC --> REPO --> CON
    end

    CLIENT(["Client HTTP"])

    FPC -- "protocole Kafka<br/>sendBatch<br/>clé = id_expedition" --> BROKER
    BROKER -- "protocole Kafka<br/>queryWatermarkOffsets, assign,<br/>consume (lots de 10)" --> TIC
    TIE -- "HTTP REST<br/>indices.create, bulk, flush,<br/>indices.get, updateAliases,<br/>indices.delete" --> ES
    CLIENT -- "HTTP GET<br/>/tracking, /tracking/:id, /health" --> CTRL
    CON -- "HTTP REST<br/>get / search sur<br/>latest-shipment-tracking" --> ES
```

Séquence d'une exécution complète, de l'ingestion à la consultation :

```mermaid
sequenceDiagram
    autonumber
    participant FP as feed-processor
    participant K as Kafka (shipment-tracking)
    participant TI as tracking-indexer
    participant ES as Elasticsearch
    participant API as tracking-api
    actor C as Client HTTP

    Note over FP,K: 1. Ingestion
    FP->>FP: Lecture en flux des lignes de expeditions.csv (csv-parse)
    loop Lots de 100 messages
        FP->>K: sendBatch (clé = id_expedition, valeur = ligne JSON + id)
    end

    Note over K,ES: 2. Indexation (snapshot du topic)
    TI->>ES: indices.create shipment-tracking-{timestamp}
    TI->>K: queryWatermarkOffsets (chaque partition)
    TI->>K: assign des partitions depuis le low watermark
    loop Jusqu'au high watermark de démarrage sur chaque partition
        TI->>K: consume(10)
        K-->>TI: messages
        TI->>ES: bulk index (_id = id)
    end
    TI->>ES: indices.flush
    TI->>ES: indices.get shipment-tracking-* (avec les alias)
    TI->>ES: updateAliases (latest vers le nouvel index, previous vers l'ancien latest)
    TI->>ES: indices.delete (index au-delà des 2 plus récents)

    Note over C,ES: 3. Consultation
    C->>API: GET /tracking (q, offset, limit)
    API->>ES: search sur latest-shipment-tracking
    ES-->>API: résultats + total
    API-->>C: 200 JSON + en-tête Content-Range
    C->>API: GET /tracking/:id
    API->>ES: get sur latest-shipment-tracking
    ES-->>API: document ou introuvable
    API-->>C: 200 JSON ou 404
```

Ordre de démarrage imposé par Docker Compose (conditions `depends_on`) :

```mermaid
flowchart LR
    BROKER["broker"] -- "service_healthy" --> INIT["init-topic"]
    INIT -- "service_completed_successfully" --> FP["feed-processor"]
    FP -- "service_completed_successfully" --> TI["tracking-indexer"]
    ES["elasticsearch"] -- "service_healthy" --> TI
    ES -- "service_healthy" --> API["tracking-api"]
```

Synthèse des interactions :

| Source             | Cible              | Protocole / client                         | Interaction                                                                  |
| ------------------ | ------------------ | ------------------------------------------ | ---------------------------------------------------------------------------- |
| `init-topic`       | `broker`           | Admin Kafka (`kafka-topics.sh`)            | Crée le topic `shipment-tracking` une fois le broker sain.                   |
| `feed-processor`   | `broker`           | Protocole Kafka (`kafkajs`)                | Produit un message JSON par ligne du CSV, avec `id_expedition` comme clé.    |
| `tracking-indexer` | `broker`           | Protocole Kafka (`@confluentinc/kafka-javascript`) | Lit tout le topic en snapshot (assign, sans commit d'offset).        |
| `tracking-indexer` | `elasticsearch`    | HTTP REST (`@elastic/elasticsearch`)       | Crée un nouvel index, indexe en bulk, bascule les alias, purge les anciens index. |
| Client HTTP        | `tracking-api`     | HTTP (port `3000`)                         | Recherche et lecture des expéditions, sonde de vie.                          |
| `tracking-api`     | `elasticsearch`    | HTTP REST (`@elastic/elasticsearch`)       | `search` et `get` uniquement sur l'alias `latest-shipment-tracking`.         |

> Les deux workers ne communiquent ni entre eux ni directement avec `tracking-api` : Kafka découple l'ingestion de l'indexation, et l'alias `latest-shipment-tracking` découple l'indexation de la consultation. Sous Docker Compose, les workers utilisent encore des adresses `localhost` codées en dur, voir [Problèmes connus et TODO](#problèmes-connus-et-todo).

### Modules du projet

Tous les modules suivent la même architecture en couches (voir [Conventions de code en couches](#conventions-de-code-en-couches)). Les deux workers n'ont pas de couche HTTP : ils utilisent uniquement `connectors`, `repositories` et `services`, assemblés par `src/main.ts`.

#### Module `feed-processor`

- **Rôle** : lit le flux d'expéditions (CSV) et publie un message Kafka par expédition.
- **Entrée** : `data/expeditions.csv` (résolu relativement au fichier compilé/source : `../data/expeditions.csv`). Séparateur `;`, ligne d'en-tête. Colonnes : `id_expedition`, `date_expedition`, `expediteur`, `destinataire`, `ville_depart`, `ville_arrivee`, `transporteur`, `statut`, `poids_kg`, `code_suivi`.
- **Sortie** : topic Kafka `shipment-tracking`. Clé = `id_expedition`, valeur = la ligne CSV en JSON plus un champ `id`. Envoi via `sendBatch` par lots de 100 (`batchify` dans `src/utils.ts`).
- **Configuration** :

  | Paramètre                        | Emplacement                      | Valeur / défaut                    |
  | -------------------------------- | -------------------------------- | ---------------------------------- |
  | Brokers Kafka                    | en dur dans `src/connectors/KafkaProducer.ts` | `localhost:9092`      |
  | Client id Kafka                  | en dur                           | `shipment-tracking-producer`       |
  | Niveau de log kafkajs            | en dur                           | `DEBUG`                            |
  | Topic                            | en dur dans `src/repositories/MessageRepository.ts` | `shipment-tracking` |
  | `LOG_LEVEL`                      | variable d'env. (`src/logger.ts`) | `info`                            |
  | `KAFKAJS_NO_PARTITIONER_WARNING` | défini par `npm run dev` et le Dockerfile | `1`                       |

  `config` et `dotenv` figurent dans les dépendances mais ne sont pas utilisés par le code actuellement.
- **Couches** :

  ```text
  src/
  ├── main.ts                              # point d'entrée : connexion, service, déconnexion
  ├── connectors/KafkaProducer.ts          # client + producteur kafkajs
  ├── repositories/FeedRepository.ts       # lecture en flux des lignes CSV (générateur async)
  ├── repositories/MessageRepository.ts    # mise en lots + production Kafka
  ├── services/MessageProductionService.ts # orchestration flux -> Kafka
  ├── utils.ts                             # helper batchify
  ├── logger.ts                            # logger winston
  └── types/tracking-messages.d.ts
  ```

#### Module `tracking-indexer`

- **Rôle** : construit un nouvel index Elasticsearch à partir de tout le contenu du topic Kafka et le promeut par rotation d'alias.
- **Entrée** : topic Kafka `shipment-tracking`, consommé avec librdkafka (`@confluentinc/kafka-javascript`). Les partitions sont explicitement *assignées* (pas de subscribe) à partir du low watermark ; l'auto-commit est désactivé et aucun offset n'est commité. La consommation s'arrête quand chaque partition atteint le high watermark relevé au démarrage, ou sur `SIGINT`/`SIGTERM`. Lots de 10 messages.
- **Sortie** : Elasticsearch.
  - Un nouvel index par exécution : `shipment-tracking-<epoch ms>`, créé avec `number_of_shards: 1`. Pas de mapping explicite (mapping dynamique d'Elasticsearch).
  - `_id` du document = `id` du message (donc `id_expedition`).
  - Alias : `latest-shipment-tracking` (nouvel index) et `previous-shipment-tracking` (ancien latest).
  - Rétention : les 2 index `shipment-tracking-*` les plus récents sont conservés, les autres supprimés.
  - Si le remplissage échoue, le nouvel index est supprimé.
- **Configuration** :

  | Paramètre          | Emplacement                                   | Valeur / défaut                     |
  | ------------------ | --------------------------------------------- | ----------------------------------- |
  | Bootstrap Kafka    | en dur dans `src/connectors/KafkaConsumerConnector.ts` | `localhost:9092`           |
  | Group id           | en dur                                        | `shipment-tracking-consumer-group`  |
  | Topic              | en dur                                        | `shipment-tracking`                 |
  | URL Elasticsearch  | en dur dans `src/connectors/index.ts`         | `http://localhost:9200`             |
  | `LOG_LEVEL`        | variable d'env. (`src/logger.ts`)             | `info` (`error`, `warn`, `info`, `debug`) |

  Les logs sont au format JSON avec horodatage et stack des erreurs. Un fichier `config/default.json` existe (et est copié dans l'image Docker) mais n'est **pas lu** par le code pour l'instant.
- **Couches** :

  ```text
  src/
  ├── main.ts                                   # point d'entrée, AbortController sur SIGINT/SIGTERM
  ├── connectors/KafkaConsumerConnector.ts      # consommateur librdkafka, logique snapshot / drain
  ├── connectors/TrackingStoreConnector.ts      # client Elasticsearch
  ├── repositories/TrackingMessageRepository.ts # messages Kafka -> documents + positions
  ├── repositories/TrackingIndexRepository.ts   # création / bulk / flush / alias / suppression d'index
  ├── services/IndexMessageService.ts           # orchestre une indexation complète
  ├── services/AliasRotationService.ts          # bascule d'alias + purge des anciens index
  ├── logger.ts
  └── types/
  ```

#### Module `tracking-api`

- **Rôle** : API HTTP en lecture seule sur les expéditions indexées (NestJS).
- **Entrée** : alias Elasticsearch `latest-shipment-tracking`.
- **Sortie** : JSON via HTTP, port `3000` par défaut.
- **Configuration** :

  | Variable             | Obligatoire | Défaut | Description                                                 |
  | -------------------- | ----------- | ------ | ----------------------------------------------------------- |
  | `TRACKING_STORE_URL` | oui         | aucun  | URL d'Elasticsearch. Lue via `ConfigService.getOrThrow` : l'application échoue au démarrage si elle est absente. |
  | `PORT`               | non         | `3000` | Port HTTP (une valeur invalide retombe sur `3000`).         |

  `@nestjs/config` charge un fichier `.env` depuis le dossier du module. Ce fichier est ignoré par git et il n'existe pas de `.env.example` : créez-le vous-même (voir [Lancer un module en local](#lancer-un-module-en-local)).
- **Endpoints** :

  | Méthode | Route           | Description |
  | ------- | --------------- | ----------- |
  | `GET`   | `/health`       | Sonde de vie, renvoie toujours `200 {"status":"ok"}`. Ne vérifie **pas** Elasticsearch. |
  | `GET`   | `/tracking`     | Recherche / liste des expéditions. |
  | `GET`   | `/tracking/:id` | Récupère une expédition par id (ex. `EXP-0001`). Renvoie `404` si elle n'existe pas. |

  Paramètres de requête de `GET /tracking` :

  | Paramètre | Type    | Défaut | Règles                                                    |
  | --------- | ------- | ------ | --------------------------------------------------------- |
  | `q`       | string  | aucun  | Optionnel, trimé, 256 caractères max. Recherche plein texte `multi_match` sur tous les champs (opérateur `AND`, `fuzziness: AUTO`, lenient). Sans `q` : `match_all`. |
  | `offset`  | entier  | `0`    | `>= 0`, et `offset + limit <= 10000`.                     |
  | `limit`   | entier  | `20`   | Entre `1` et `100`.                                       |

  - Les résultats sont triés par `_score` décroissant.
  - Le total est renvoyé dans l'en-tête `Content-Range` : `items <premier>-<dernier>/<total>`, ou `items */<total>` si la page est vide.
  - Le `ValidationPipe` global utilise `whitelist` + `forbidNonWhitelisted` : tout paramètre inconnu renvoie `400`.
  - Chaque élément est le document indexé, avec `id` égal au `_id` Elasticsearch.
- **OpenAPI / Swagger** : non configuré.
- **Couches** :

  ```text
  src/
  ├── main.ts                         # bootstrap, ValidationPipe global, shutdown hooks
  ├── AppModule.ts                    # ConfigModule, TrackingModule, ConnectorsModule, health
  ├── connectors/
  │   ├── TrackingStoreConnector.ts   # client Elasticsearch
  │   └── connectors.module.ts        # module global, connexion au bootstrap / fermeture à l'arrêt
  ├── tracking/
  │   ├── controllers/                # routes, validation DTO, erreurs HTTP, Content-Range
  │   ├── dto/                        # SearchTrackingQueryDto, TrackingIdParamDto
  │   ├── services/                   # orchestration, lève TrackingNotFoundError
  │   ├── repositories/               # get/search Elasticsearch, mapping vers l'entité Tracking
  │   ├── entities/                   # entité Tracking
  │   ├── errors/                     # erreurs métier
  │   └── tracking.module.ts
  ├── health/                         # HealthController + HealthService
  └── types/
  ```

#### Infrastructure (Docker Compose)

| Service            | Image / build                  | Ports        | Notes |
| ------------------ | ------------------------------ | ------------ | ----- |
| `broker`           | `apache/kafka:latest`          | `9092`, `9093` | KRaft mono-nœud (broker + controller). Listener annoncé `PLAINTEXT://localhost:9092`. Création automatique de topics **désactivée**. Volume `kafkadata`. Healthcheck via `kafka-topics.sh --list`. |
| `init-topic`       | `apache/kafka:latest`          | -            | Exécution unique. Crée `shipment-tracking` (3 partitions, facteur de réplication 1, `retention.ms=86400000`, `segment.ms=3600000`) une fois le broker sain. |
| `elasticsearch`    | `elasticsearch-wolfi:9.5.6`    | `9200`       | `discovery.type=single-node`, sécurité désactivée, `mem_limit: 1g`. Volume `esdata`. |
| `tracking-api`     | `./tracking-api`               | `3000`       | `TRACKING_STORE_URL=http://elasticsearch:9200`. Démarre quand Elasticsearch est sain. Healthcheck sur `/health`. |
| `feed-processor`   | `./feed-processor`             | -            | Exécution unique (`restart: "no"`). Démarre après la réussite de `init-topic`. |
| `tracking-indexer` | `./tracking-indexer`           | -            | Exécution unique (`restart: "no"`). Démarre quand Elasticsearch est sain **et** que `feed-processor` s'est terminé avec succès. |

### Démarrage

#### Prérequis

- Docker avec Docker Compose v2 (`docker compose`) et BuildKit (les Dockerfiles utilisent `RUN --mount=type=cache`).
- Node.js 26 et npm (pour le développement local). Avec nvm : `nvm use` dans chaque module.
- Le fichier d'entrée `feed-processor/data/expeditions.csv`. **Il est ignoré par git (`*.csv`)** et n'est donc pas présent après un clone. TODO : documenter comment obtenir ce fichier. Le build Docker de `feed-processor` échoue sans lui (`COPY data ./data`).
- Ports libres : `3000`, `9092`, `9093`, `9200`.
- Une chaîne de compilation native peut être nécessaire pour `@confluentinc/kafka-javascript` lors du `npm ci` selon la plateforme. TODO : confirmer les prérequis locaux.

#### Lancer toute la stack avec Docker Compose

```bash
docker compose up -d --build
docker compose ps
```

> **Important :** les deux workers utilisent en dur `localhost:9092` et `localhost:9200`, et le broker annonce `localhost:9092`. Dans un conteneur, `localhost` désigne le conteneur lui-même : en l'état, `feed-processor` et `tracking-indexer` **ne peuvent pas joindre Kafka / Elasticsearch lorsqu'ils sont lancés par Compose**. Comme `tracking-indexer` attend la réussite de `feed-processor`, il ne démarre pas non plus. Voir [Problèmes connus et TODO](#problèmes-connus-et-todo).

Procédure recommandée en attendant une correction : lancer l'infrastructure et l'API avec Compose, et les workers en local.

```bash
# 1. Infrastructure + API
docker compose up -d broker init-topic elasticsearch tracking-api

# 2. Produire les messages
cd feed-processor && npm ci && npm run dev && cd ..

# 3. Les indexer dans Elasticsearch
cd tracking-indexer && npm ci && npm run dev && cd ..
```

#### Lancer un module en local

Démarrez d'abord au minimum l'infrastructure : `docker compose up -d broker init-topic elasticsearch`.

| Module             | Installation | Commande de dev     | Notes |
| ------------------ | ------------ | ------------------- | ----- |
| `feed-processor`   | `npm ci`     | `npm run dev`       | Exécute `src/main.ts` via `tsx`, lit `data/expeditions.csv`, s'arrête à la fin. |
| `tracking-indexer` | `npm ci`     | `npm run dev`       | Exécute `src/main.ts` via `tsx`, s'arrête quand le topic est entièrement lu. `Ctrl+C` interrompt proprement. |
| `tracking-api`     | `npm ci`     | `npm run start:dev` | `nest start --watch`. Alternative : `npm run build && npm start`. TODO : `start:dev` n'a pas été vérifié (pas de `nest-cli.json` dans le module). |

Pour `tracking-api`, créez `tracking-api/.env` :

```dotenv
TRACKING_STORE_URL=http://localhost:9200
# PORT=3000
```

Exécution d'un worker en mode « production » : `npm run build && node dist/main.js`.

#### Vérifier le fonctionnement

```bash
# Sonde de vie de l'API
curl -s http://localhost:3000/health
# {"status":"ok"}

# Topic Kafka
docker exec broker /opt/kafka/bin/kafka-topics.sh \
  --bootstrap-server localhost:9092 --describe --topic shipment-tracking

# Afficher quelques messages
docker exec broker /opt/kafka/bin/kafka-console-consumer.sh \
  --bootstrap-server localhost:9092 --topic shipment-tracking \
  --from-beginning --max-messages 5 --property print.key=true

# Index et alias Elasticsearch
curl -s "http://localhost:9200/_cat/indices/shipment-tracking-*?v"
curl -s "http://localhost:9200/_cat/aliases/*-shipment-tracking?v"

# Recherche (le total est dans l'en-tête Content-Range)
curl -si "http://localhost:3000/tracking?q=Lyon&offset=0&limit=5"

# Une expédition
curl -s http://localhost:3000/tracking/EXP-0001
```

### Maintenance et exploitation

#### Vérifications qualité par module

Après chaque modification, lancez ces commandes dans le dossier du module concerné (`feed-processor/`, `tracking-indexer/`, `tracking-api/`) :

```bash
npm run test       # vitest run
npm run lint       # eslint .
npm run build      # tsc (tracking-api : tsc + tsc-alias avec tsconfig.build.json)
npm run prettier   # prettier --write "src/**/*.ts"
```

Il n'y a pas de `package.json` à la racine : chaque module s'installe, se teste et se build indépendamment.

Tests (Vitest, avec `clearMocks` / `mockReset` / `restoreMocks`) :

| Module             | Tests actuels |
| ------------------ | ------------- |
| `feed-processor`   | `src/__tests__/logger.test.ts` |
| `tracking-indexer` | `src/__tests__/logger.test.ts` |
| `tracking-api`     | Unitaires : `tracking.controller.spec.ts`, `tracking.service.spec.ts`, `HealthController.test.ts`, `HealthService.test.ts`. E2E : `src/health/__tests__/health.e2e.test.ts` (démarre l'application Nest sur un port aléatoire et remplace `ConnectorsModule` par `ConnectorsTestingModule` : aucun Elasticsearch n'est nécessaire). |

Les tests se trouvent dans des dossiers `__tests__/` à côté du code et sont nommés `*.test.ts` ou `*.spec.ts`. Ils sont exclus du build TypeScript et du contexte de build Docker.

#### Conventions de code en couches

| Couche         | Responsabilité | Ne doit pas |
| -------------- | -------------- | ----------- |
| `connectors`   | Transport : clients et cycle de vie de la connexion à une source de données (Kafka, Elasticsearch). Exposent `connect()` / `close()` (`BaseConnectorInterface`). | Contenir des requêtes ou des règles métier. |
| `repositories` | Accès aux données : construction des requêtes, appel des connecteurs, transformation des réponses en entités. | Lever des erreurs métier ou connaître HTTP. |
| `services`     | Orchestration et logique applicative. Lèvent les erreurs métier (ex. `TrackingNotFoundError`). | Appeler directement les connecteurs ou connaître HTTP. |
| `controllers`  | HTTP uniquement (`tracking-api`) : routes, validation des schémas (DTO `class-validator`), extraction des paramètres, réponses, conversion des erreurs métier en exceptions HTTP. | Contenir de la logique métier ou des requêtes. |

Les dépendances vont toujours vers le bas : `controllers -> services -> repositories -> connectors`.

#### Ajouter une fonctionnalité ou un endpoint (`tracking-api`)

1. **Connecteur** (uniquement pour une nouvelle source de données) : ajoutez une classe dans `src/connectors/` implémentant `BaseConnectorInterface`, enregistrez-la dans `connectors.module.ts` (provider + liste `CONNECTORS` pour la connexion au bootstrap et la fermeture à l'arrêt) et exportez-la. Ajoutez un faux dans `connectors/__tests__/connectors.testing-module.ts`.
2. **Repository** : dans `src/<feature>/repositories/`, construisez la requête Elasticsearch et transformez les hits en entité dans `src/<feature>/entities/`.
3. **Service** : dans `src/<feature>/services/`, orchestrez les repositories et levez les erreurs métier définies dans `src/<feature>/errors/`.
4. **Controller + DTO** : dans `src/<feature>/controllers/` et `src/<feature>/dto/`, déclarez la route, validez les entrées avec `class-validator` / `class-transformer` et traduisez les erreurs métier en exceptions HTTP Nest (voir `TrackingController.findOne`).
5. **Module** : déclarez controller et providers dans `<feature>.module.ts` et importez-le dans `AppModule.ts`.
6. **Tests** : ajoutez des tests unitaires par couche dans `__tests__/` et, si utile, un test e2e qui remplace `ConnectorsModule` par `ConnectorsTestingModule`. Remarque issue de `HealthController` : tsx/vitest n'émettent pas les métadonnées de décorateurs, un `@Inject(...)` explicite peut donc être nécessaire pour l'injection par constructeur dans les tests.
7. Lancez test, lint, build, prettier.

Pour les workers, suivez les mêmes étapes sans controller : ajoutez ou étendez un connecteur, un repository et un service, puis appelez le service depuis `src/main.ts`.

#### Logs et dépannage

```bash
docker compose logs -f tracking-api
docker compose logs broker init-topic
docker compose logs elasticsearch
LOG_LEVEL=debug npm run dev     # workers, en local
```

| Symptôme | Cause probable |
| -------- | -------------- |
| Les conteneurs `feed-processor` / `tracking-indexer` n'arrivent pas à se connecter | Endpoints `localhost` en dur, voir [Problèmes connus et TODO](#problèmes-connus-et-todo). Lancez les workers en local. |
| `feed-processor` échoue sur un topic inconnu | `init-topic` n'a pas tourné ou a échoué (création automatique désactivée). Voir `docker compose logs init-topic`. |
| Le build de l'image `feed-processor` échoue sur `COPY data ./data` | `data/expeditions.csv` est absent (ignoré par git). |
| `tracking-indexer` lève `FAILED_TO_GET_TOPIC` | Topic absent ou sans partition. |
| `GET /tracking` renvoie `500` | L'alias `latest-shipment-tracking` n'existe pas encore (aucune indexation réussie), ou Elasticsearch est indisponible. Vérifiez `_cat/aliases`. |
| `GET /tracking/:id` renvoie `404` | Id inconnu, ou alias pas encore créé. |
| `GET /tracking` renvoie `400` | Paramètre inconnu, `limit` hors de 1..100, ou `offset + limit > 10000`. |
| `tracking-api` s'arrête au démarrage | `TRACKING_STORE_URL` absente, ou Elasticsearch injoignable (les connecteurs le pinguent au bootstrap). |
| Elasticsearch non sain / tué | Mémoire insuffisante (`mem_limit: 1g`). |

#### Mise à jour des dépendances

Dans chaque module :

```bash
npm outdated
npm update                       # dans les plages semver
npm install <package>@latest     # montées de version majeures, une à la fois
npm run test && npm run lint && npm run build
```

- Committez toujours `package-lock.json` : les Dockerfiles utilisent `npm ci`.
- `@confluentinc/kafka-javascript` est un module natif ; les Dockerfiles lancent `npm rebuild @confluentinc/kafka-javascript` après `npm ci --ignore-scripts`.
- Pour changer de version de Node.js, mettez à jour ensemble `.nvmrc` et l'argument de build `NODE_VERSION` de chaque Dockerfile.
- Images Docker : `apache/kafka:latest` n'est pas figée ; Elasticsearch est figé en `9.5.6` et doit rester compatible avec le client `@elastic/elasticsearch` (`^9.5.1`).

#### Commandes Docker Compose utiles

```bash
docker compose up -d --build                    # build et démarrage de tout
docker compose build --no-cache tracking-api    # rebuild complet d'une image
docker compose up -d --build tracking-api       # rebuild et redémarrage d'un service
docker compose run --rm feed-processor          # relancer un worker one-shot
docker compose run --rm tracking-indexer
docker compose ps                               # état et santé
docker compose logs -f <service>                # suivre les logs
docker compose stop                             # arrêt, conteneurs et données conservés
docker compose down                             # suppression des conteneurs, volumes conservés
docker compose down -v                          # suppression des conteneurs ET des volumes (kafkadata, esdata) : remise à zéro
```

### Structure du dépôt

```text
.
├── docker-compose.yml          # Kafka, init du topic, Elasticsearch, API et workers
├── .claude/CLAUDE.md           # instructions projet pour les assistants IA
├── feed-processor/
│   ├── data/expeditions.csv    # flux d'entrée (ignoré par git)
│   ├── src/                    # connectors / repositories / services / main.ts
│   ├── Dockerfile, .dockerignore
│   ├── package.json, tsconfig.json, vitest.config.ts, eslint.config.ts, .prettierrc.json
│   └── .nvmrc
├── tracking-indexer/
│   ├── config/default.json     # pas encore lu par le code
│   ├── src/                    # connectors / repositories / services / main.ts
│   ├── Dockerfile, .dockerignore
│   ├── package.json, tsconfig.json, vitest.config.ts, eslint.config.ts, .prettierrc.json
│   └── .nvmrc
└── tracking-api/
    ├── src/                    # application NestJS : connectors / tracking / health
    ├── .env                    # local uniquement (ignoré par git)
    ├── Dockerfile, .dockerignore
    ├── package.json, tsconfig.json, tsconfig.build.json, vitest.config.ts, eslint.config.ts, .prettierrc.json
    └── .nvmrc
```

Chaque module contient également un `README.md` vide.

### Problèmes connus et TODO

- **Connectivité des workers dans Docker Compose** : `feed-processor` et `tracking-indexer` utilisent en dur `localhost:9092` / `localhost:9200`, et le broker n'annonce que `PLAINTEXT://localhost:9092`. TODO : rendre les endpoints configurables (variables d'environnement ou `config/`) et ajouter un listener interne (ex. `broker:29092`) pour les conteneurs.
- **Données d'entrée absentes** : `feed-processor/data/expeditions.csv` est ignoré par git. TODO : documenter comment l'obtenir ou fournir un échantillon.
- **`feed-processor` n'envoie que le premier lot** : `MessageRepository.produce` fait un `return` dans la boucle des lots, donc seules les 100 premières lignes sont produites à chaque exécution.
- **Configuration inutilisée** : `tracking-indexer/config/default.json` (ainsi que les dépendances `config` / `dotenv` des deux workers) ne sont pas utilisés par le code.
- **Pas de `.env.example`** pour `tracking-api`.
- **Pas de documentation OpenAPI / Swagger** pour l'API.
- **Pas de mapping Elasticsearch explicite** : `IndexMessageService` passe `mapping: null` / `settings: null` ; toutes les valeurs CSV sont indexées comme des chaînes via le mapping dynamique.
- TODO : licence et règles de contribution non définies.
