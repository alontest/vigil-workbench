"""知识库导入预检：聚合统计、同名版本差异与只读保证。用例名带 TC 编号。"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
import pytest_asyncio
from sqlalchemy import func, select

from helpers import build_client, make_app, seed_admin, seed_project
from vigil_workbench.db.models import KnowledgeBase, KnowledgeEntry
from vigil_workbench.knowledge.preflight import ExistingEntry, version_diff
from vigil_workbench.knowledge.types import (
    ImportReport,
    ParsedEntry,
    ParsedIndex,
    EntryType,
)
from vigil_workbench.services.knowledge import KnowledgeImportService

ADMIN = "test-admin-secret"
ORIGIN = {"origin": "http://testserver"}
PREFLIGHT_URL = "/api/v1/knowledge-bases/preflight"
IMPORT_URL = "/api/v1/knowledge-bases"


class Upload:
    def __init__(self, name: str, data: bytes) -> None:
        self.filename = name
        self._data = data
        self._pos = 0

    async def read(self, size: int = -1) -> bytes:
        if size is None or size < 0:
            chunk = self._data[self._pos :]
        else:
            chunk = self._data[self._pos : self._pos + size]
        self._pos += len(chunk)
        return chunk


def make_index(entries: list[dict[str, Any]], *, name: str = "支付域知识库") -> bytes:
    document: dict[str, Any] = {"schema": "knowledge/v1", "name": name, "entries": entries}
    return json.dumps(document, ensure_ascii=False).encode("utf-8")


def _uploads(
    entries: list[dict[str, Any]], docs: dict[str, bytes] | None = None
) -> list[Upload]:
    uploads = [Upload("index.json", make_index(entries))]
    for file_name, data in (docs or {}).items():
        uploads.append(Upload(file_name, data))
    return uploads


def _root(settings) -> Path:  # noqa: ANN001
    return settings.data_path / "knowledge-bases"


async def _assert_no_rows(sm) -> None:  # noqa: ANN001
    async with sm() as db:
        assert await db.scalar(select(func.count()).select_from(KnowledgeBase)) == 0
        assert await db.scalar(select(func.count()).select_from(KnowledgeEntry)) == 0


def _assert_no_storage(settings) -> None:  # noqa: ANN001
    root = _root(settings)
    if root.exists():
        assert [p.name for p in root.iterdir() if p.name != ".staging"] == []
        staging = root / ".staging"
        if staging.exists():
            assert list(staging.iterdir()) == []


REPORT_ENTRIES = [
    {
        "id": "ENT-001",
        "zh_name": "支付单",
        "zh_definition": "一次支付请求",
        "code_paths": ["src/a.py"],
        "neighbors": [{"id": "ENT-999"}],
    },
    {
        "id": "ENT-002",
        "zh_name": "退款",
        "zh_definition": "退回资金",
        "code_paths": [],
        "neighbors": [{"id": "ENT-001"}],
    },
    {
        "id": "TERM-001",
        "zh_name": "收单",
        "zh_definition": "受理支付",
        "code_paths": ["src/b.py", "src/c.py"],
    },
    {"zh_name": "无编号"},
    {"id": "ENT-001", "zh_name": "重复编号"},
]


@pytest.mark.asyncio
async def test_tc321_preflight_reports_coverage_and_writes_nothing(
    settings, database
) -> None:
    sm = database.sessionmaker
    project_id = await seed_project(sm)
    service = KnowledgeImportService(sessionmaker=sm)

    result = await service.preflight(
        project_id=project_id, name=None, files=_uploads(REPORT_ENTRIES)
    )

    report = result["report"]
    assert report["counts"]["entries"] == 3
    assert report["counts"]["skipped"] == 2
    assert report["skippedByReason"] == {
        "invalid_id": 1,
        "duplicate_code": 1,
    }
    assert report["typeCounts"] == {
        "term": 1,
        "entity": 2,
        "state": 0,
        "rule": 0,
        "process": 0,
        "api": 0,
        "domain_event": 0,
        "other": 0,
    }
    assert report["codePaths"] == {"covered": 2, "total": 3, "ratio": 0.6667}
    assert report["danglingNeighbors"] == {
        "count": 1,
        "truncated": False,
        "items": [{"code": "ENT-001", "neighborCode": "ENT-999"}],
    }
    assert result["existing"] is None
    assert result["diff"] is None
    assert result["version"] == 1

    await _assert_no_rows(sm)
    _assert_no_storage(settings)

    imported = await service.import_files(
        project_id=project_id, name=None, files=_uploads(REPORT_ENTRIES)
    )
    assert imported["kb"]["entryCount"] == report["counts"]["entries"]
    async with sm() as db:
        type_rows = await db.execute(
            select(KnowledgeEntry.type, func.count()).group_by(KnowledgeEntry.type)
        )
        assert {row[0]: int(row[1]) for row in type_rows.all()} == {
            key: value for key, value in report["typeCounts"].items() if value
        }


@pytest.mark.asyncio
async def test_tc322_preflight_diffs_against_current_version(settings, database) -> None:
    sm = database.sessionmaker
    project_id = await seed_project(sm)
    service = KnowledgeImportService(sessionmaker=sm)
    first = [
        {"id": "ENT-001", "zh_name": "支付单", "zh_definition": "保持不变"},
        {"id": "ENT-002", "zh_name": "退款", "zh_definition": "旧摘要"},
        {"id": "ENT-003", "zh_name": "关单", "zh_definition": "将被删除"},
    ]
    imported = await service.import_files(
        project_id=project_id, name="支付域知识库", files=_uploads(first)
    )
    current_id = imported["kb"]["kbId"]

    updated = [
        {"id": "ENT-001", "zh_name": "支付单", "zh_definition": "保持不变"},
        {"id": "ENT-002", "zh_name": "退款", "zh_definition": "新摘要"},
        {"id": "ENT-004", "zh_name": "对账", "zh_definition": "新增"},
    ]
    result = await service.preflight(
        project_id=project_id, name="支付域知识库", files=_uploads(updated)
    )

    assert result["version"] == 2
    assert result["existing"] == {
        "kbId": current_id,
        "version": 1,
        "entryCount": 3,
    }
    diff = result["diff"]
    assert diff["counts"] == {"added": 1, "changed": 1, "deleted": 1}
    assert [item["code"] for item in diff["added"]] == ["ENT-004"]
    assert [item["code"] for item in diff["changed"]] == ["ENT-002"]
    assert diff["changed"][0]["previousType"] == "entity"
    assert diff["changed"][0]["typeChanged"] is False
    assert [item["code"] for item in diff["deleted"]] == ["ENT-003"]

    async with sm() as db:
        assert await db.scalar(select(func.count()).select_from(KnowledgeBase)) == 1
        kb = await db.get(KnowledgeBase, current_id)
        assert kb is not None
        assert kb.version == 1
        assert kb.current_flag == "1"
        assert await db.scalar(select(func.count()).select_from(KnowledgeEntry)) == 3


def test_tc324_version_diff_marks_type_change_and_truncates() -> None:
    def entry(code: str, entry_type: EntryType, digest: str) -> ParsedEntry:
        return ParsedEntry(
            index=0,
            code=code,
            code_key=code.casefold(),
            type=entry_type,
            title=code,
            summary=digest,
            fields=None,
            tables=None,
            code_paths=None,
            neighbors=None,
            extras=None,
            source_doc=None,
            anchor=None,
            freshness_at=None,
            content_digest=digest,
        )

    entries = tuple(
        entry(f"ENT-{index:03d}", EntryType.ENTITY, f"digest-{index}")
        for index in range(1, 6)
    )
    parsed = ParsedIndex(
        schema="knowledge/v1",
        entries=entries,
        generated_at=None,
        report=ImportReport(),
        index_meta={},
    )
    existing = [
        ExistingEntry(
            code="ENT-001",
            code_key="ent-001",
            type="term",
            title="旧类型",
            content_digest="digest-1",
        ),
        ExistingEntry(
            code="ENT-002",
            code_key="ent-002",
            type="entity",
            title="旧标题",
            content_digest="digest-2",
        ),
    ]

    diff = version_diff(parsed, existing, limit=2)

    assert diff["changed"] == [
        {
            "code": "ENT-001",
            "type": "entity",
            "title": "ENT-001",
            "previousType": "term",
            "typeChanged": True,
        }
    ]
    assert diff["counts"] == {"added": 3, "changed": 1, "deleted": 0}
    assert diff["truncated"] is True
    assert [item["code"] for item in diff["added"]] == ["ENT-003", "ENT-004"]


@pytest_asyncio.fixture
async def api(settings, database):  # noqa: ANN001, ANN201
    await seed_admin(database.sessionmaker, ADMIN)
    app = make_app(settings=settings, database=database)
    async with build_client(app) as client:
        login = await client.post(
            "/api/v1/auth/login", json={"password": ADMIN}, headers=ORIGIN
        )
        assert login.status_code == 200
        yield client, database, settings


def _files(entries: list[dict[str, Any]]) -> list[tuple[str, tuple[str, bytes, str]]]:
    return [
        ("files", ("index.json", make_index(entries), "application/json")),
        ("files", ("ENT-001.md", b"# body", "text/markdown")),
    ]


@pytest.mark.asyncio
async def test_tc323_preflight_endpoint_is_dry_run(api) -> None:
    client, database, settings = api
    project_id = await seed_project(database.sessionmaker)

    response = await client.post(
        PREFLIGHT_URL,
        data={"projectId": str(project_id)},
        files=_files([{"id": "ENT-001", "zh_name": "支付单"}]),
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["report"]["counts"]["entries"] == 1
    assert body["diff"] is None
    await _assert_no_rows(database.sessionmaker)
    _assert_no_storage(settings)

    missing = await client.post(
        PREFLIGHT_URL,
        data={"projectId": "9999"},
        files=_files([{"id": "ENT-001", "zh_name": "支付单"}]),
        headers=ORIGIN,
    )
    assert missing.status_code == 404
    assert missing.json()["code"] == "project_not_found"

    invalid = await client.post(
        PREFLIGHT_URL,
        data={"projectId": str(project_id)},
        files=[("files", ("notes.txt", b"x", "text/plain"))],
        headers=ORIGIN,
    )
    assert invalid.status_code == 400
    assert invalid.json()["code"] == "unsupported_file_type"
    await _assert_no_rows(database.sessionmaker)
    _assert_no_storage(settings)
