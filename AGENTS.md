# AGENTS.md

<!-- 项目级常驻上下文：只放本项目独有的构建命令、架构约定与机械不变量（≤150 行）。
     通用工程原则、多 Agent 派单铁律与跨宿主路径翻译由全局底座 ~/.config/magpie/library/instructions.md 统一承载。 -->

## 项目

**Vigil · 鸮巡**（单用户自托管 AI 测试工作台）。后端 Python 3.12 + FastAPI + SQLAlchemy 2.1 + Alembic；前端 React 19 + TS + Vite + React Router 8 + TanStack Query 5 + CSS Modules/Radix。生产 MySQL 8.4，开发/测试 SQLite。`web/dist` 由后端同源托管。

## 常用命令

```bash
uv sync --frozen                    # 安装依赖
uv run pytest -q                    # 后端测试（SQLite）
VIGIL_TEST_DATABASE_URL='mysql+asyncmy://...' uv run pytest   # 双方言
uv run alembic upgrade head         # 迁移
cd web && npm run test -- --run     # 前端测试
cd web && npm run build             # 前端构建
uv run uvicorn vigil_workbench.main:create_app --factory --host 127.0.0.1 --port 8000
```

## 架构约定

- **模型出口唯一**：只能走 `AiGateway.complete`。它收口超时 120s、重试、并发、200,000 字符预算与 `AiCallRecord` 生命周期。
- **凭证只由基座持有**：密钥来自环境变量，回显一律掩码，日志一律脱敏。其他域不读密钥、不直连供应商。
- **跨域只走进程内接口**：不跨域读写对方数据表。`projectId` / `sessionId` / `kbId` / `repoBindingId` 都只是 ID 引用。
- **`kbId` 是字符串**：`CHAR(32)` uuid4 hex，core 侧 `kb_id` 已是 `str`。
- **迁移链顺序**：不得插队或改历史迁移。最新版本号以 `migrations/versions/`、`src/vigil_workbench/startup.py` 的 `HEAD_REVISION` 和 `tests/core/test_db_migrations.py` 为准。

## 双方言纪律

SQLite 绿 ≠ MySQL 绿。CI 有独立 MySQL job。

- 大文本用 `Text().with_variant(MEDIUMTEXT, "mysql")`
- 唯一性靠可空 `current_flag` / `active_flag`（`'1'` / `NULL`），不用布尔列做唯一键
- 新建表直接声明 CHECK，不用 `batch_alter_table` 改历史迁移
- JSON 列用 `sa.JSON`，不建索引
- 改迁移必须在**空库**上跑一次 MySQL `alembic upgrade head`；CI 的 `mysql-tests` job 是唯一的真库门禁。渲染通过 ≠ 可执行：`1101`（TEXT 带 DEFAULT）、`1553`（索引先于外键被删）这类只有真库才会拒绝

## 仓库不变量

以下规则由本地 `pytest` 与 CI 自动兜底，不靠人工记忆：

| 规则 | 由什么保证 |
| --- | --- |
| 迁移与模型渲染出的 MySQL DDL 中，CHECK 不得引用自增列，TEXT / MEDIUMTEXT / BLOB / JSON 列不得带 DEFAULT（只渲染与静态扫描，不执行 DDL） | `tests/core/test_mysql_ddl_rules.py` |
| 用例名里的 TC 编号必须登记在 `specs/<spec>/test-verification/tc-map.json` | `tests/test_spec_tc_sync.py` |
| 新版极简 spec 的 YAML 状态头、`active` 必有 `tasks.md`、`shipped` 必有 commits 且无未勾项 | `tests/test_spec_state_guard.py` |

## 验收矩阵

| 变更面 | 必跑门禁 |
| --- | --- |
| 迁移 | 空库 MySQL `alembic upgrade head` + `uv run pytest tests/core/test_mysql_ddl_rules.py` |
| 新 / 改 API 契约 | 相关 pytest 契约用例 + 真进程一条 curl（`.claude/skills/verify-workbench-service/verifyctl.sh start <run-id>`） |
| 新 / 改页面 | `cd web && npm run test:e2e` 覆盖该页主流程，且对真后端而非 Vite dev server；对应用例不存在时标「待补」 |
| 启动 / 鉴权 / 静态托管 | `.claude/skills/verify-workbench-service/verifyctl.sh start <run-id>`（真进程、SPA 托管与重启恢复） |
| `AiGateway.complete` / 会话事件 | `.claude/skills/verify-ai-call-lifecycle/run-formal.sh` |
| 纯文档 | `uv run pytest tests/test_spec_state_guard.py tests/test_spec_tc_sync.py` + 本文件引用的路径真实存在 |

- 派单前先列变更面，再按表写验收命令；缺一行不派。
- `uv run pytest` 全绿不能顶替 live lane：单测不驱动真进程与真浏览器。
- 表里没有可跑命令的变更面标「待补」，先补用例再合功能。

## 测试命名

用例名必须带 TC 编号：`test_tc101_rejects_index_without_entries`。全站统一 `TC-xxx` 编号，不再按域另起测试前缀；来源为 `specs/<spec>/tasks.md`（历史 spec 在 `technical-design/` 下），不得自创。新增 TC 必须在同一提交登记 `specs/<spec>/test-verification/tc-map.json`。

## 目录

```
src/vigil_workbench/   后端：api/ services/ adapters/ db/ core/ knowledge/ repos/
migrations/versions/   Alembic 迁移
web/src/               前端：app/ features/ components/ lib/ styles/
tests/                 后端测试
specs/<topic>_<YYYYMMDD>/  极简 4 文件结构：requirements.md（可选）、design.md、tasks.md、
                           test-verification/tc-map.json；requirements.md 顶部统一 4 行 YAML
                           状态头（status: draft|active|shipped|superseded、updated、landed_commits）。
                           历史 spec 沿用旧结构保留不改
docs/                  活文档区（不维护人工进度表）；docs/archive/ 为历史快照区
.claude/skills/        仓库自有运行时/形式化验证 skill（verify-ai-call-lifecycle、verify-workbench-service）
```

## 本项目接入说明

通用工程原则与多 Agent 派单契约由全局底座自动生效；进入本项目额外遵守：

1. 开工先读本文件与当前 `status: active` 的 spec，再读相关现有实现与测试，不凭文档猜文件位置。
2. 改动涉及启动迁移链、鉴权/静态托管或 `AiGateway.complete` 时，按需执行 `.claude/skills/` 下对应的验证 skill（`verify-workbench-service`、`verify-ai-call-lifecycle`）。
3. 交付前跑完上方后端/前端实测命令，按实勾选 `tasks.md`、更新状态头与 `tc-map.json`，回报精确 HEAD SHA 与真实输出。

## 硬约束

- 所有代码改动、构建、git 写操作交给 coding agent（主控派发的 Claude Code / Codex worker，或本地终端）；除非用户明确要求自己动手。
- `specs/` 下的历史阶段产物不修改（保留当时决策痕迹）；废弃命令只在文档顶部加时期说明。
