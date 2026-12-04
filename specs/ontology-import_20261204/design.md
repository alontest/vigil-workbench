# 设计 — ontology-import 卡 A（导入预检 + 版本差异）

## 边界

预检只读：复用 `KnowledgeImportService` 的文件校验、`parse_index`、`match_bodies`、
`derive_name` 与 `name_key`，不调用 `KbStorage`，因此不会写暂存目录，也不落库。
差异只读当前版本的 `KnowledgeEntry`，用既有 `content_digest` 比较，不新增表或迁移。

## 数据形状

```text
POST /api/v1/knowledge-bases/preflight   multipart: projectId, name?, files[]
→ {
    projectId, name, version,
    existing: { kbId, version, entryCount } | null,
    report: {
      files[], counts{files,bytes,entries,skipped}, skippedEntries[],
      skippedByReason{reason: count}, unmatchedFiles[], duplicateBodies[], meta{},
      typeCounts{term,entity,...},                       // 八类固定键，缺省 0
      codePaths{covered,total,ratio},
      danglingNeighbors{count,truncated,items[{code,neighborCode}]}
    },
    diff: {
      added[{code,type,title}],
      changed[{code,type,title,previousType,typeChanged}],
      deleted[{code,type,title}],
      counts{added,changed,deleted}, truncated
    } | null
  }
```

`diff` 仅在存在同名当前版本时返回。`added` 为新包独有；`changed` 为同编号
`content_digest` 不同或类型不同；`deleted` 为旧版本有、新包无。列表按编号排序，
每桶上限 `VIGIL_KB_REPORT_MAX_ITEMS`，超出时 `truncated=true` 且 `counts` 仍为全量。

## 模块

- `knowledge/preflight.py`：纯函数聚合类型分布、`code_paths` 覆盖率、悬空 neighbors 与
  三态差异；`ExistingEntry` 是旧的当前版本条目的最小投影。
- `KnowledgeImportService.preflight()`：串联校验、解析、命名与只读差异查询。
- `knowledge_repo.entries_for_kb()`：按 `kb_id` 一次取回当前版本条目。
- `POST /knowledge-bases/preflight`：与导入共用 `KnowledgeImportForm`。
- 前端导入页：预检通过后展示报告与差异，才启用「提交导入」。

## 错误与回滚

预检与导入共用同一批校验和错误码（`unsupported_file_type`、`file_too_large`、
`index_json_*`、`project_not_found`）。预检无写入，无需回滚路径。

## 验收

- 预检后数据库零新增、`knowledge-bases/` 与 `.staging/` 无残留。
- 预检 `counts.entries` 与实际落库 `entryCount` 一致；首次导入 `diff=null`。
- 重导同名库返回新增/变更/删除三态，且不改变当前版本。
