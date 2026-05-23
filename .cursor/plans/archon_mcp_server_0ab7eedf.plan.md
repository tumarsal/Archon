---
name: Archon MCP Server
overview: 'Добавить standalone MCP-сервер `archon-mcp` (stdio) как новый пакет `@archon/mcp` с CLI-входом `archon mcp serve`, переиспользующий `@archon/workflows` и `@archon/core` напрямую (без HTTP), с поэтапным rollout: read-only → write → run/observability.'
todos:
  - id: extract-workflow-authoring
    content: Создать packages/workflows/src/workflow-authoring.ts (list/get/save/validate) и рефакторить api.ts handlers
    status: in_progress
  - id: package-mcp-scaffold
    content: Добавить packages/mcp (@archcontextprotocol/sdk), server bootstrap, Zod tool schemas
    status: pending
  - id: cli-mcp-serve
    content: Добавить archon mcp serve в packages/cli/src/commands/mcp.ts + help
    status: pending
  - id: phase1-read-tools
    content: 'Реализовать P0 read tools: list_workflows, get_workflow, validate_workflow, list_commands'
    status: pending
  - id: phase2-write-tools
    content: save_workflow + security guards (readonly, path allowlist, bundled immutable)
    status: pending
  - id: phase3-run-observe
    content: validate_workflows batch, run_workflow async facade, list_workflow_runs, get_run_status
    status: pending
  - id: tests-mcp
    content: Unit + integration tests в packages/mcp; отдельный test script; api.workflows regression
    status: pending
  - id: docs-archon-mcp
    content: Новая страница guides/archon-mcp-server.md + callout в mcp-servers.md + guides/index
    status: pending
isProject: false
---

# Plan: Archon MCP Server for Workflow Authoring

## Summary

Внешние IDE-агенты (Cursor, Claude Desktop, Kimi CLI) сегодня создают и правят workflow через **skill + shell** ([`.claude/skills/archon/SKILL.md`](.claude/skills/archon/SKILL.md)) или **Web UI + REST** ([`packages/server/src/routes/api.ts`](packages/server/src/routes/api.ts)). Оба пути работают, но skill требует subprocess/`archon` в PATH и не даёт структурированного контракта; REST требует запущенный server и неудобен как subprocess MCP-клиента.

**Цель v1:** MCP-сервер `archon-mcp` (рабочее имя) с tools для discovery, чтения, валидации и сохранения workflow — **без дублирования бизнес-логики**, с явным отделением от существующего **`mcp:` на DAG-нодах** (per-node external MCP для Claude).

**Рекомендуемый MVP:** standalone stdio-процесс (`archon mcp serve`), импорт библиотек как CLI, общий слой `workflow-authoring` в `@archon/workflows` для get/save (сейчас зашито только в `api.ts`).

---

## Current State

| Путь          | Механизм                                                                                       | Зависимости                                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Discovery     | [`discoverWorkflowsWithConfig(cwd, loadConfig)`](packages/workflows/src/workflow-discovery.ts) | bundled → global → project                                                                                           |
| Parse L1–2    | [`parseWorkflow()`](packages/workflows/src/loader.ts)                                          | Zod `dagNodeSchema`, provider id                                                                                     |
| Validate L3   | [`validateWorkflowResources()`](packages/workflows/src/validator.ts)                           | commands, MCP configs, scripts on disk                                                                               |
| REST list     | `GET /api/workflows?cwd=`                                                                      | `discoverWorkflowsWithConfig`                                                                                        |
| REST validate | `POST /api/workflows/validate`                                                                 | **только** `parseWorkflow` (без L3)                                                                                  |
| REST get/save | `GET/PUT /api/workflows/:name`                                                                 | inline в `api.ts` (~140 строк)                                                                                       |
| CLI validate  | `archon validate workflows`                                                                    | discovery + L3                                                                                                       |
| CLI run       | [`workflowRunCommand`](packages/cli/src/commands/workflow.ts)                                  | `executeWorkflow`, git, isolation, DB                                                                                |
| Per-node MCP  | поле `mcp:` на нодах                                                                           | [`packages/docs-web/.../mcp-servers.md`](packages/docs-web/src/content/docs/guides/mcp-servers.md) — **другая фича** |

```mermaid
flowchart LR
  subgraph today [Today]
    IDE[IDE Agent]
    Skill[archon skill]
    CLI[archon CLI]
    Web[Web UI]
    API[Hono REST api.ts]
    WF["@archon/workflows"]
    Core["@archon/core"]
    IDE --> Skill --> CLI
    IDE --> Web --> API
    CLI --> WF
    CLI --> Core
    API --> WF
    API --> Core
  end
```

---

## Proposed Architecture

```mermaid
flowchart TB
  Client[MCP Client Cursor Claude Desktop]
  Stdio[StdioTransport MCP SDK]
  MCPSrv["@archon/mcp McpServer"]
  AuthSvc["workflow-authoring service NEW"]
  WF["@archon/workflows"]
  Core["@archon/core loadConfig createWorkflowStore"]
  Paths["@archon/paths"]
  Git["@archon/git repo root"]
  Client --> Stdio --> MCPSrv
  MCPSrv --> AuthSvc
  MCPSrv -->|"Phase 2 run"| RunSvc["workflow-run facade NEW thin"]
  AuthSvc --> WF
  AuthSvc --> Paths
  AuthSvc --> Git
  RunSvc --> WF
  RunSvc --> Core
  APIRefactor["api.ts handlers"] -.->|"calls same"| AuthSvc
```

### Package layout

| Путь                                                                                           | Назначение                                                                             |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [`packages/mcp/`](packages/mcp/)                                                               | **`@archon/mcp`** — MCP SDK, tool handlers, Zod input schemas, server bootstrap        |
| [`packages/mcp/src/server.ts`](packages/mcp/src/server.ts)                                     | `createArchonMcpServer(options)`                                                       |
| [`packages/mcp/src/tools/*.ts`](packages/mcp/src/tools/)                                       | по одному файлу на tool                                                                |
| [`packages/workflows/src/workflow-authoring.ts`](packages/workflows/src/workflow-authoring.ts) | **NEW** — `listWorkflows`, `getWorkflow`, `saveWorkflow`, `validateWorkflowDefinition` |
| [`packages/cli/src/commands/mcp.ts`](packages/cli/src/commands/mcp.ts)                         | `archon mcp serve` → spawn/run `@archon/mcp`                                           |

**Почему отдельный пакет, а не только `cli/src/mcp/`:** зависимость `@modelcontextprotocol/sdk` изолирована; binary/CI может собирать `archon mcp` без `@archon/server`; тесты MCP без mock pollution от workflow.test.ts.

**Почему standalone, не HTTP-wrapper:**

| Критерий     | Standalone (рекомендуется)    | Thin wrapper → `:3090`            |
| ------------ | ----------------------------- | --------------------------------- |
| Запуск       | subprocess, без `bun run dev` | нужен server                      |
| Parity с CLI | полная                        | расхождение cwd/codebase fallback |
| CI тесты     | temp dirs + in-memory DB      | flaky port/network                |
| Save/get     | общий `workflow-authoring`    | дублирование или лишний hop       |

HTTP/SSE transport для MCP — **вне v1** (Phase 3+ / отдельный ADR).

### Транспорт v1

- **Только stdio** (`StdioServerTransport` из `@modelcontextprotocol/sdk`).
- Команда: `archon mcp serve` (алиас в help).
- Env bootstrap: тот же порядок, что CLI — [`strip-cwd-env-boot`](packages/paths/src/strip-cwd-env-boot.ts) + [`loadArchonEnv`](packages/paths/src/env-loader.ts) в entry `packages/mcp/src/main.ts` и в `cli.ts` перед fork.

### Привязка к проекту (cwd)

**Приоритет разрешения cwd** (fail fast, без silent fallback на случайный repo):

1. Параметр tool `cwd` (если передан) → `resolve(cwd)` → `git rev-parse --show-toplevel` (или явная ошибка «not a git repository» для run/save).
2. Иначе `process.env.ARCHON_CWD` (рекомендуется в `mcp.json` клиента).
3. Иначе `process.cwd()` с той же проверкой git root.

`codebaseId` в v1 **не обязателен** — single-developer; Web-only `validateCwd` против registered codebases не переносим в v1 (YAGNI). При необходимости P2: optional `codebaseId` → lookup `default_cwd` из SQLite.

### Переиспользование кода (tool → функция)

| MCP tool             | Прямой вызов                                                  | Не использовать                      |
| -------------------- | ------------------------------------------------------------- | ------------------------------------ |
| `list_workflows`     | `discoverWorkflowsWithConfig(cwd, loadConfig)`                | HTTP GET                             |
| `get_workflow`       | `getWorkflowByName(cwd, name)` **NEW** в `workflow-authoring` | copy api.ts                          |
| `validate_workflow`  | `parseWorkflow` + opt. `validateWorkflowResources`            | HTTP POST only                       |
| `save_workflow`      | `saveProjectWorkflow(cwd, name, definition)` **NEW**          | HTTP PUT                             |
| `list_commands`      | extract из api.ts → `listCommands(cwd)` **NEW** или shared    | HTTP                                 |
| `validate_workflows` | loop: discovery + L3 (как CLI validate)                       | —                                    |
| `run_workflow`       | thin facade → shared с `workflowRunCommand` core              | raw `executeWorkflow` в tool handler |
| `list_workflow_runs` | `workflowDb.listWorkflowRuns` via `createWorkflowStore()`     | HTTP                                 |
| `get_run_status`     | `getWorkflowRun` + status/events summary                      | HTTP                                 |

**Рефакторинг (Phase 0):** вынести get/save/list-commands из [`api.ts`](packages/server/src/routes/api.ts) в `@archon/workflows/workflow-authoring` (или `@archon/core` если понадобится `loadRepoConfig` — предпочтительно workflows + inject `loadConfig`).

**Важное расхождение с REST:** `POST /api/workflows/validate` делает только L1–2. MCP tool `validate_workflow` должен поддержать `depth: "schema" | "full"` (default `"full"` для агентов) — **улучшение относительно REST**, документировать в Open Questions.

---

## MCP Tools (catalog)

Общие поля (все mutating/read tools кроме batch-only):

```typescript
// packages/mcp/src/schemas/common.ts
const cwdParam = z
  .string()
  .optional()
  .describe('Absolute path to git repo root or subdir; overrides ARCHON_CWD');
```

### P0

#### `list_workflows`

- **Input:** `{ cwd?: string }`
- **Output:** `{ workflows: { name, source, description?, nodeCount? }[], errors?: WorkflowLoadError[] }`
- **Errors:** `NOT_GIT_REPO`, `DISCOVERY_FAILED`
- **Idempotent:** yes

#### `get_workflow`

- **Input:** `{ cwd?: string, name: string }`
- **Output:** `{ workflow: WorkflowDefinition, filename, source }` — reuse [`getWorkflowResponseSchema`](packages/server/src/routes/schemas/workflow.schemas.ts)
- **Errors:** `NOT_FOUND`, `INVALID_NAME`, `PARSE_ERROR` (file corrupt)
- **Idempotent:** yes

#### `validate_workflow`

- **Input:** `{ cwd?: string, definition: Record<string, unknown>, depth?: 'schema' | 'full' }`
- **Output:** `{ valid: boolean, errors?: ValidationIssue[] | string[] }`
- **Errors:** `SERIALIZE_FAILED`
- **Idempotent:** yes

#### `save_workflow`

- **Input:** `{ cwd?: string, name: string, definition: Record<string, unknown>, confirm?: boolean }`
- **Output:** `{ workflow, filename, path, source: 'project' }`
- **Errors:** `INVALID_NAME`, `VALIDATION_FAILED`, `READ_ONLY_MODE`, `PATH_OUTSIDE_REPO`, `BUNDLED_IMMUTABLE`
- **Idempotent:** **no** (overwrite)
- **Guards:** только `<repoRoot>/.archon/workflows/<name>.yaml`; `confirm: true` обязателен если `ARCHON_MCP_MODE=readonly` (fail)

### P1

#### `list_commands`

- **Input:** `{ cwd?: string }`
- **Output:** `{ commands: { name, source }[] }`

#### `validate_workflows`

- **Input:** `{ cwd?: string, names?: string[] }` — пусто = all
- **Output:** `{ results: WorkflowValidationResult[] }` — типы из [`validator.ts`](packages/workflows/src/validator.ts)

#### `run_workflow`

- **Input:** `{ cwd?: string, name: string, message: string, branch?: string, noWorktree?: boolean, confirm: true }`
- **Output:** `{ runId: string, status: 'started', warnings: string[] }` — **не блокировать** stdio до конца run
- **Errors:** `NOT_GIT_REPO`, `WORKFLOW_NOT_FOUND`, `RUN_DISABLED`, `CONFIRM_REQUIRED`
- **Idempotent:** no
- **Warnings в output:** isolation создаёт worktree; долгий run; требует provider credentials в env

### P2

#### `list_workflow_runs`

- **Input:** `{ cwd?: string, status?: WorkflowRunStatus, limit?: number }`
- **Output:** `{ runs: WorkflowRun[] }`

#### `get_run_status`

- **Input:** `{ runId: string }`
- **Output:** `{ run, recentEvents?: WorkflowEvent[] }`

### Resources (optional P2, не tools)

- `archon://workflows/{name}` — YAML/JSON definition (read-only)
- `archon://docs/authoring-workflows` — ссылка на docs slug, не дублировать весь контент

---

## Config and Installation

### Cursor `mcp.json` (пример)

```json
{
  "mcpServers": {
    "archon": {
      "command": "archon",
      "args": ["mcp", "serve"],
      "env": {
        "ARCHON_CWD": "/absolute/path/to/your/repo"
      }
    }
  }
}
```

Dev (source tree):

```json
{
  "command": "bun",
  "args": ["run", "cli", "mcp", "serve"],
  "cwd": "/path/to/Archon",
  "env": { "ARCHON_CWD": "/path/to/target-repo" }
}
```

### Env flags

| Variable               | Default     | Effect                                       |
| ---------------------- | ----------- | -------------------------------------------- |
| `ARCHON_CWD`           | —           | default repo для tools без `cwd`             |
| `ARCHON_MCP_MODE`      | `readwrite` | `readonly` → block save/run                  |
| `ARCHON_MCP_ALLOW_RUN` | unset       | `1` required для `run_workflow` (доп. guard) |
| `LOG_LEVEL`            | `info`      | Pino                                         |

### Связь со skill

- [`archon skill install`](packages/cli/src/commands/skill.ts) — **без изменений в v1**; в docs добавить секцию «Optional: Archon MCP Server» со ссылкой на новую страницу.
- Skill остаётся для **run** и интерактивных workflow; MCP — для **structured authoring/validate** в IDE.

### Naming в документации

| Концепт        | Документ                                                                                  | Термин                                 |
| -------------- | ----------------------------------------------------------------------------------------- | -------------------------------------- |
| `mcp:` на ноде | существующий [`mcp-servers.md`](packages/docs-web/src/content/docs/guides/mcp-servers.md) | **Workflow Node MCP** / «per-node MCP» |
| Новый сервер   | **NEW** `guides/archon-mcp-server.md`                                                     | **Archon MCP Server** / `archon-mcp`   |

В [`mcp-servers.md`](packages/docs-web/src/content/docs/guides/mcp-servers.md) — callout в начале: «это не Archon MCP Server».

---

## Security

Single-developer, но IDE-агент может ошибиться:

1. **`ARCHON_MCP_MODE=readonly`** — Phase 0 default в примерах docs; save/run отклоняются с явной ошибкой.
2. **Path allowlist** — `save_workflow` пишет только в `join(repoRoot, '.archon/workflows/')`; `realpath` + prefix check; запрет `..`, absolute paths в name.
3. **Immutable bundled** — отказ save/delete для `source: 'bundled'` (как REST DELETE).
4. **`run_workflow`** — требует `confirm: true` + `ARCHON_MCP_ALLOW_RUN=1`; документировать риски worktree/AI cost.
5. **No silent HTTP fallback** — не подключаться к localhost:3090 если library call failed.
6. **Secrets** — не возвращать env var values в tool outputs; не логировать definition целиком на `info`.

---

## Phases and Estimates

| Phase                 | Scope                                                                                    | Tools              | Deps refactor                         | Size  |
| --------------------- | ---------------------------------------------------------------------------------------- | ------------------ | ------------------------------------- | ----- |
| **0 — Foundation**    | `@archon/mcp` package, `archon mcp serve`, `workflow-authoring` extract, api.ts refactor | —                  | `workflow-authoring.ts`, api handlers | **M** |
| **1 — Read-only**     | list/get/validate/list_commands                                                          | P0 read + validate | —                                     | **M** |
| **2 — Write**         | save_workflow                                                                            | P0 save            | guards                                | **S** |
| **3 — Batch**         | validate_workflows                                                                       | P1                 | —                                     | **S** |
| **4 — Run**           | run_workflow facade (async start)                                                        | P1                 | extract run kernel from workflow.ts   | **L** |
| **5 — Observability** | list_runs, get_status, optional resources                                                | P2                 | —                                     | **M** |

**Total MVP (P0+P1 read/write validate):** ~2–3 weeks engineer-time.

---

## Testing Strategy

### Unit (`packages/mcp`)

- Каждый tool handler с mock `workflow-authoring` (не `mock.module` глобально на workflows).
- Zod input rejection → MCP error content.

### Integration

- Temp git repo fixture: `.archon/workflows/foo.yaml`
- `list_workflows` / `get_workflow` / `save_workflow` roundtrip
- `readonly` mode denies save
- **Без сети**, без реального `executeWorkflow` в CI по умолчанию

### `workflow-authoring` tests

- В [`packages/workflows`](packages/workflows/package.json) отдельный `bun test` файл — не смешивать с `validator.test.ts` mock patterns

### CI

- Добавить `"test": "bun test ..."` в `packages/mcp/package.json`
- Root `bun run test` подхватит через workspaces filter
- **Не** запускать MCP integration в том же процессе, что `workflow.test.ts` (mock.module)

### Server regression

- [`api.workflows.test.ts`](packages/server/src/routes/api.workflows.test.ts) — убедиться, что refactored handlers ведут себя идентично

---

## Documentation

**NEW:** [`packages/docs-web/src/content/docs/guides/archon-mcp-server.md`](packages/docs-web/src/content/docs/guides/archon-mcp-server.md)

- Problem statement, install, env, tool reference, security, contrast с Workflow Node MCP
- Добавить в [`guides/index.md`](packages/docs-web/src/content/docs/guides/index.md)

**Touch:** [`mcp-servers.md`](packages/docs-web/src/content/docs/guides/mcp-servers.md) — disambiguation callout only

**Не менять:** root README (per user rule)

**Skill:** опциональная одна строка в `SKILL.md` routing table → new doc URL

---

## Open Questions

1. **Save scope:** v1 только `project` (`.archon/workflows/`) или также `global` (`~/.archon/workflows/`)? REST save сейчас только project.
2. **Validate parity:** обновить `POST /api/workflows/validate` до L3 (`full`) или оставить расхождение?
3. **`run_workflow` в stdio:** только fire-and-forget + poll, или опциональный blocking mode?
4. **Binary builds:** встраивать `archon mcp serve` в compiled binary сразу или только source/bun link в v1?
5. **Delete workflow tool:** нужен ли `delete_workflow` в P1 (REST уже имеет DELETE)?
6. **HTTP MCP transport:** нужен ли remote server use case в roadmap Q3?

---

## Out of Scope (v1)

- Замена per-node `mcp:` / Claude MCP config loading
- Parity с Web UI Builder (визуальный DAG, drag-drop)
- Multi-tenant auth, OAuth, API keys на MCP transport
- HTTP/SSE MCP server
- Управление chat/conversations, adapters, codebase registration через MCP
- Замена `archon skill` для execution-heavy flows
- `defaultAssistant` / provider setup (остаётся `archon setup` / doctor)
- Marketplace `workflow search/install` через MCP
- Автоматическое редактирование `mcp.json` клиента (только docs examples)

---

## Problem Statement (1 абзац)

Разработчики всё чаще работают в IDE с нативным MCP, где инструменты типизированы и вызываются моделью напрямую; Archon при этом остаётся за shell-skill и отдельным Web UI. **Archon MCP Server** даёт тем же агентам структурированный, воспроизводимый API для list/get/validate/save workflow поверх уже существующих модулей `discoverWorkflowsWithConfig`, `parseWorkflow` и validator — без второго HTTP-сервиса и без путаницы с **Workflow Node MCP** (`mcp:`), который подключает GitHub/Postgres к отдельным DAG-нодам во время выполнения Claude.
