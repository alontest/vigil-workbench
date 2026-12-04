"""知识库健康度聚合 API。用例名带 TC 编号。"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
import pytest_asyncio

from helpers import build_client, make_app, seed_admin, seed_project

ADMIN = "test-admin-secret"
ORIGIN = {"origin": "http://testserver"}
IMPORT_URL = "/api/v1/knowledge-bases"


def make_index(entries: list[dict[str, Any]], *, name: str) -> bytes:
    document = {
        "schema": "knowledge/v1",
        "name": name,
        "entries": entries,
    }
    return json.dumps(document, ensure_ascii=False).encode("utf-8")


def _files(index: bytes) -> list[tuple[str, tuple[str, bytes, str]]]:
    return [("files", ("index.json", index, "application/json"))]


@pytest_asyncio.fixture
async def api(settings, database):  # noqa: ANN001, ANN201
    await seed_admin(database.sessionmaker, ADMIN)
    app = make_app(settings=settings, database=database)
    async with build_client(app) as client:
        login = await client.post(
            "/api/v1/auth/login", json={"password": ADMIN}, headers=ORIGIN
        )
        assert login.status_code == 200
        yield client, database


async def _import(
    client,  # noqa: ANN001
    project_id: int,
    entries: list[dict[str, Any]],
    *,
    name: str,
) -> dict[str, Any]:
    response = await client.post(
        IMPORT_URL,
        data={"projectId": str(project_id), "name": name},
        files=_files(make_index(entries, name=name)),
        headers=ORIGIN,
    )
    assert response.status_code == 201, response.text
    return response.json()["kb"]


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


@pytest.mark.asyncio
async def test_tc325_health_aggregates_type_coverage_dangling_and_freshness(api) -> None:
    client, database = api
    project_id = await seed_project(database.sessionmaker)
    now = datetime.now(timezone.utc)
    stale = _iso(now - timedelta(days=60))
    fresh = _iso(now - timedelta(days=1))

    kb = await _import(
        client,
        project_id,
        [
            {
                "id": "ENT-001",
                "zh_name": "支付单",
                "zh_definition": "一次支付请求",
                "code_paths": ["src/pay.py"],
                "neighbors": [{"id": "ENT-002"}, {"id": "ENT-999"}],
                "updated_at": stale,
            },
            {
                "id": "ENT-002",
                "zh_name": "退款单",
                "zh_definition": "一次退款请求",
                "neighbors": [{"id": "term-001"}, {"id": "ENT-500"}],
                "updated_at": fresh,
            },
            {
                "id": "TERM-001",
                "zh_name": "收单",
                "zh_definition": "受理支付",
            },
            {
                "id": "BR-001",
                "zh_name": "重复支付拦截",
                "zh_definition": "同一订单不可重复支付",
                "code_paths": ["src/risk.py", "src/guard.py"],
                "neighbors": [
                    {"id": "ENT-999"},
                    {"id": "ENT-999"},
                    {"id": 1234},
                ],
                "updated_at": stale,
            },
        ],
        name="健康度库",
    )
    await _import(
        client,
        project_id,
        [{"id": "ENT-500", "zh_name": "其他库实体", "zh_definition": "仅存在于其他库"}],
        name="另一个库",
    )

    response = await client.get(f"/api/v1/knowledge-bases/{kb['kbId']}/health")
    assert response.status_code == 200, response.text
    body = response.json()

    assert body["kbId"] == kb["kbId"]
    assert body["totalEntries"] == 4
    assert body["typeDistribution"] == {
        "term": 1,
        "entity": 2,
        "state": 0,
        "rule": 1,
        "process": 0,
        "api": 0,
        "domain_event": 0,
        "other": 0,
    }
    assert body["codePathCoverage"] == {"covered": 2, "total": 4, "ratio": 0.5}
    # ENT-001→ENT-999、ENT-002→ENT-500（别库）、BR-001→ENT-999 两次；
    # term-001 大小写归一到本库 TERM-001，非字符串 id 不算引用。
    assert body["danglingReferences"] == 4
    assert body["freshnessDistribution"] == {"fresh": 1, "stale": 2, "unknown": 1}

    entries = await client.get(f"/api/v1/knowledge-bases/{kb['kbId']}/entries")
    assert entries.status_code == 200, entries.text
    page = entries.json()
    assert page["countsByType"] == body["typeDistribution"]
    assert page["total"] == body["totalEntries"]


@pytest.mark.asyncio
async def test_tc326_health_returns_404_for_unknown_kb(api) -> None:
    client, _database = api
    response = await client.get("/api/v1/knowledge-bases/" + "0" * 32 + "/health")
    assert response.status_code == 404
    assert response.json()["code"] == "kb_not_found"
