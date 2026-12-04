"""导入预检聚合与版本差异：纯函数，无 DB / 无文件系统依赖。"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from vigil_workbench.knowledge.types import EntryType, ParsedEntry, ParsedIndex


@dataclass(frozen=True)
class ExistingEntry:
    """当前版本条目的最小投影，只保留差异判定需要的字段。"""

    code: str
    code_key: str
    type: str
    title: str
    content_digest: str | None


def type_counts(entries: Sequence[ParsedEntry]) -> dict[str, int]:
    """八类固定键，缺省为 0，前端无需处理缺失类型。"""
    counts = {item.value: 0 for item in EntryType}
    for entry in entries:
        counts[entry.type.value] += 1
    return counts


def code_path_coverage(entries: Sequence[ParsedEntry]) -> dict[str, Any]:
    total = len(entries)
    covered = sum(1 for entry in entries if entry.code_paths)
    return {
        "covered": covered,
        "total": total,
        "ratio": round(covered / total, 4) if total else 0.0,
    }


def dangling_neighbors(
    entries: Sequence[ParsedEntry], *, limit: int
) -> dict[str, Any]:
    """``neighbors`` 指向本包内不存在的编号时记为悬空，按 owner-neighbor 计数。"""
    package = {entry.code_key for entry in entries}
    items: list[dict[str, str]] = []
    count = 0
    for entry in entries:
        for neighbor in entry.neighbors or ():
            code = neighbor.get("id")
            if not isinstance(code, str) or not code:
                continue
            if code.casefold() in package:
                continue
            count += 1
            if len(items) < limit:
                items.append({"code": entry.code, "neighborCode": code})
    return {"count": count, "truncated": count > len(items), "items": items}


def _added(entry: ParsedEntry) -> dict[str, Any]:
    return {"code": entry.code, "type": entry.type.value, "title": entry.title}


def _changed(entry: ParsedEntry, previous: ExistingEntry) -> dict[str, Any]:
    return {
        "code": entry.code,
        "type": entry.type.value,
        "title": entry.title,
        "previousType": previous.type,
        "typeChanged": previous.type != entry.type.value,
    }


def version_diff(
    parsed: ParsedIndex,
    existing: Sequence[ExistingEntry],
    *,
    limit: int,
) -> dict[str, Any]:
    """与同名当前版本比较三态差异；``counts`` 为全量，列表按数量截断。"""
    incoming = {entry.code_key: entry for entry in parsed.entries}
    previous = {entry.code_key: entry for entry in existing}
    added = [
        _added(incoming[key]) for key in sorted(incoming.keys() - previous.keys())
    ]
    changed = [
        _changed(incoming[key], previous[key])
        for key in sorted(incoming.keys() & previous.keys())
        if previous[key].content_digest != incoming[key].content_digest
        or previous[key].type != incoming[key].type.value
    ]
    deleted = [
        {
            "code": previous[key].code,
            "type": previous[key].type,
            "title": previous[key].title,
        }
        for key in sorted(previous.keys() - incoming.keys())
    ]
    return {
        "added": added[:limit],
        "changed": changed[:limit],
        "deleted": deleted[:limit],
        "counts": {
            "added": len(added),
            "changed": len(changed),
            "deleted": len(deleted),
        },
        "truncated": any(
            len(bucket) > limit for bucket in (added, changed, deleted)
        ),
    }


__all__ = [
    "ExistingEntry",
    "code_path_coverage",
    "dangling_neighbors",
    "type_counts",
    "version_diff",
]
