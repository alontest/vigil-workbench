"""代码平台连接 API 与按连接绑定仓库行为测试（TC-258..TC-261）。"""

from __future__ import annotations

import logging
import uuid
from typing import Any

import pytest
import pytest_asyncio
from sqlalchemy import func, select

from helpers import build_client, make_app, seed_admin
from vigil_workbench.db.models import ProjectContext, RepoBinding, RepoProviderConnection
from vigil_workbench.repos.types import (
    OrganizationSummary,
    Page,
    ProviderError,
    RepositoryRef,
    RepositorySummary,
)
from vigil_workbench.services.repos import (
    connection_service,
    connectivity_service,
)

ADMIN = "test-admin-secret"
ORIGIN = {"origin": "http://testserver"}


def _secret(prefix: str = "pt") -> str:
    return f"{prefix}_SENTINEL_{uuid.uuid4().hex}"


def _summary(repo_id: str, full_name: str) -> RepositorySummary:
    return RepositorySummary(
        repo_id=repo_id,
        full_name=full_name,
        display_name=full_name.rsplit("/", 1)[-1],
        default_branch="main",
        web_url=f"https://example.com/{full_name}",
    )


class _FakeProvider:
    token_expires_at = None

    def __init__(
        self,
        *,
        token_seen: list[str] | None = None,
        token: str = "",
        orgs: tuple[OrganizationSummary, ...] = (),
        repos: tuple[RepositorySummary, ...] = (),
        error: ProviderError | None = None,
    ) -> None:
        self._token = token
        self._orgs = orgs
        self._repos = repos
        self._error = error
        self.closed = False
        if token_seen is not None:
            token_seen.append(token)

    async def list_organizations(self) -> tuple[OrganizationSummary, ...]:
        if self._error is not None:
            raise self._error
        return self._orgs

    async def list_repositories(
        self, *, search: str | None, cursor: str | None, limit: int
    ) -> Page[RepositorySummary]:
        if self._error is not None:
            raise self._error
        items = self._repos
        if search:
            q = search.lower()
            items = tuple(r for r in items if q in r.full_name.lower())
        return Page(items=items[:limit], next_cursor=None, total=len(items))

    async def get_repository(self, repo: RepositoryRef) -> RepositorySummary:
        if self._error is not None:
            raise self._error
        return _summary(repo.repo_id, repo.repo_name)

    async def aclose(self) -> None:
        self.closed = True


@pytest_asyncio.fixture
async def api(settings, database):  # noqa: ANN001, ANN201
    await seed_admin(database.sessionmaker, ADMIN)
    async with database.sessionmaker() as db:
        project = ProjectContext(name="连接测试项目", name_key="连接测试项目")
        db.add(project)
        await db.commit()
        await db.refresh(project)
        project_id = project.project_id

    app = make_app(settings=settings, database=database)
    async with build_client(app) as client:
        login = await client.post(
            "/api/v1/auth/login", json={"password": ADMIN}, headers=ORIGIN
        )
        assert login.status_code == 200
        yield client, database, project_id


@pytest.mark.asyncio
async def test_tc258_probe_orgs_api_stateless_and_redacts_token(
    api, monkeypatch, caplog
) -> None:
    client, database, _ = api
    sentinel = _secret("pt")
    fakes: list[_FakeProvider] = []

    def fake_builder(ref, tok, **kwargs):  # noqa: ANN001, ANN202
        fake = _FakeProvider(
            token=tok,
            orgs=(
                OrganizationSummary("org-aaa", "家乐在线", None),
                OrganizationSummary("org-bbb", "家乐在线商城", "电商"),
            ),
        )
        fakes.append(fake)
        return fake

    monkeypatch.setattr(connection_service, "build_provider", fake_builder)
    caplog.set_level(logging.DEBUG, logger="vigil_workbench")

    resp = await client.post(
        "/api/v1/repo-connections/probe-orgs",
        json={"provider": "yunxiao", "token": sentinel},
        headers=ORIGIN,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["result"] == "success"
    assert body["organizations"] == [
        {"orgId": "org-aaa", "name": "家乐在线", "description": None},
        {"orgId": "org-bbb", "name": "家乐在线商城", "description": "电商"},
    ]
    assert sentinel not in resp.text
    assert sentinel not in caplog.text
    assert fakes[0].closed is True

    async with database.sessionmaker() as db:
        count = await db.scalar(
            select(func.count()).select_from(RepoProviderConnection)
        )
        assert count == 0

    # Auth error maps cleanly without leaking token
    monkeypatch.setattr(
        connection_service,
        "build_provider",
        lambda ref, tok, **kwargs: _FakeProvider(error=ProviderError("auth")),
    )
    err_resp = await client.post(
        "/api/v1/repo-connections/probe-orgs",
        json={"provider": "yunxiao", "token": sentinel},
        headers=ORIGIN,
    )
    assert err_resp.status_code == 200
    assert err_resp.json()["result"] == "auth-error"
    assert sentinel not in err_resp.text


@pytest.mark.asyncio
async def test_tc259_connection_crud_test_and_delete_guard(
    api, monkeypatch
) -> None:
    client, _database, project_id = api
    yx_token = _secret("pt")
    gh_token = _secret("ghp")

    # Create Yunxiao + GitHub connections
    r1 = await client.post(
        "/api/v1/repo-connections",
        json={
            "name": "云效 · 家乐商城",
            "provider": "yunxiao",
            "orgId": "691bd13de6c3e0425dbdc7ee",
            "orgName": "家乐在线商城",
            "token": yx_token,
        },
        headers=ORIGIN,
    )
    assert r1.status_code == 201, r1.text
    conn1 = r1.json()
    assert conn1["status"] == "unverified"
    assert conn1["orgName"] == "家乐在线商城"
    assert conn1["activeBindingCount"] == 0
    assert yx_token not in r1.text

    r2 = await client.post(
        "/api/v1/repo-connections",
        json={
            "name": "GitHub 主账号",
            "provider": "github",
            "token": gh_token,
        },
        headers=ORIGIN,
    )
    assert r2.status_code == 201, r2.text
    conn2 = r2.json()
    assert conn2["orgId"] is None
    assert gh_token not in r2.text

    # Duplicate name -> 409
    dup = await client.post(
        "/api/v1/repo-connections",
        json={
            "name": "github 主账号",
            "provider": "github",
            "token": gh_token,
        },
        headers=ORIGIN,
    )
    assert dup.status_code == 409

    # List & filter by provider
    all_resp = await client.get("/api/v1/repo-connections", headers=ORIGIN)
    assert len(all_resp.json()["items"]) == 2
    yx_only = await client.get(
        "/api/v1/repo-connections?provider=yunxiao", headers=ORIGIN
    )
    assert len(yx_only.json()["items"]) == 1
    assert yx_only.json()["items"][0]["connectionId"] == conn1["connectionId"]

    # Test saved connection -> marks connected
    monkeypatch.setattr(
        connection_service,
        "build_provider",
        lambda ref, tok, **kwargs: _FakeProvider(
            token=tok, repos=(_summary("1001", "QA/demo"),)
        ),
    )
    test_resp = await client.post(
        f"/api/v1/repo-connections/{conn1['connectionId']}/test",
        headers=ORIGIN,
    )
    assert test_resp.status_code == 200
    assert test_resp.json()["result"] == "success"
    assert test_resp.json()["connectionStatus"] == "connected"

    # Create binding using conn1 -> delete conn1 blocked (409)
    bind = await client.post(
        f"/api/v1/projects/{project_id}/repo-bindings",
        json={
            "connectionId": conn1["connectionId"],
            "repoIdentifier": "1001",
        },
        headers=ORIGIN,
    )
    assert bind.status_code == 201, bind.text
    binding_id = bind.json()["bindingId"]

    blocked = await client.delete(
        f"/api/v1/repo-connections/{conn1['connectionId']}", headers=ORIGIN
    )
    assert blocked.status_code == 409
    assert blocked.json()["code"] == "connection_in_use"

    # Unbind -> now delete succeeds (204)
    unbind = await client.post(
        f"/api/v1/repo-bindings/{binding_id}/unbind", headers=ORIGIN
    )
    assert unbind.status_code == 200
    deleted = await client.delete(
        f"/api/v1/repo-connections/{conn1['connectionId']}", headers=ORIGIN
    )
    assert deleted.status_code == 204


@pytest.mark.asyncio
async def test_tc260_binding_via_connection_and_token_rotation(
    api, monkeypatch
) -> None:
    client, database, project_id = api
    token_v1 = _secret("pt_v1")
    token_v2 = _secret("pt_v2")

    created_conn = await client.post(
        "/api/v1/repo-connections",
        json={
            "name": "云效研发组织",
            "provider": "yunxiao",
            "orgId": "org-dev",
            "orgName": "研发部",
            "token": token_v1,
        },
        headers=ORIGIN,
    )
    assert created_conn.status_code == 201
    conn_id = created_conn.json()["connectionId"]
    mask_v1 = created_conn.json()["tokenMasked"]

    # Create two bindings from the same connection without sending any token
    b1 = await client.post(
        f"/api/v1/projects/{project_id}/repo-bindings",
        json={"connectionId": conn_id, "repoIdentifier": "6001"},
        headers=ORIGIN,
    )
    b2 = await client.post(
        f"/api/v1/projects/{project_id}/repo-bindings",
        json={"connectionId": conn_id, "repoIdentifier": "6002"},
        headers=ORIGIN,
    )
    assert b1.status_code == 201, b1.text
    assert b2.status_code == 201, b2.text
    assert b1.json()["connectionId"] == conn_id
    assert b1.json()["connectionName"] == "云效研发组织"
    assert b1.json()["tokenMasked"] == mask_v1

    # Verify DB does not duplicate secret on repo_binding rows
    async with database.sessionmaker() as db:
        row = await db.get(RepoBinding, b1.json()["bindingId"])
        assert row is not None
        assert row.connection_id == conn_id
        assert row.token_ciphertext is None

    # Test binding fails with auth error -> binding becomes token_invalid
    seen_tokens: list[str] = []
    monkeypatch.setattr(
        connectivity_service,
        "build_provider",
        lambda ref, tok, **kwargs: _FakeProvider(
            token_seen=seen_tokens, token=tok, error=ProviderError("auth")
        ),
    )
    failed = await client.post(
        f"/api/v1/repo-bindings/{b1.json()['bindingId']}/test-connection",
        headers=ORIGIN,
    )
    assert failed.status_code == 200
    assert failed.json()["result"] == "auth-error"
    assert failed.json()["bindingStatus"] == "token_invalid"
    assert seen_tokens == [token_v1]

    # Rotate token once on the connection -> propagates to linked bindings
    rotated = await client.patch(
        f"/api/v1/repo-connections/{conn_id}",
        json={"token": token_v2},
        headers=ORIGIN,
    )
    assert rotated.status_code == 200, rotated.text
    mask_v2 = rotated.json()["tokenMasked"]
    assert mask_v2 != mask_v1
    assert token_v2 not in rotated.text

    listed = await client.get(
        f"/api/v1/projects/{project_id}/repo-bindings", headers=ORIGIN
    )
    by_id = {item["bindingId"]: item for item in listed.json()["items"]}
    assert by_id[b1.json()["bindingId"]]["status"] == "unverified"
    assert by_id[b1.json()["bindingId"]]["tokenMasked"] == mask_v2
    assert by_id[b2.json()["bindingId"]]["tokenMasked"] == mask_v2

    # Subsequent test on binding automatically uses token_v2
    seen_tokens.clear()
    monkeypatch.setattr(
        connectivity_service,
        "build_provider",
        lambda ref, tok, **kwargs: _FakeProvider(token_seen=seen_tokens, token=tok),
    )
    ok = await client.post(
        f"/api/v1/repo-bindings/{b1.json()['bindingId']}/test-connection",
        headers=ORIGIN,
    )
    assert ok.status_code == 200
    assert ok.json()["result"] == "success"
    assert ok.json()["bindingStatus"] == "connected"
    assert seen_tokens == [token_v2]


@pytest.mark.asyncio
async def test_tc261_list_connection_repositories_uses_saved_token(
    api, monkeypatch
) -> None:
    client, _database, _project_id = api
    sentinel = _secret("pt")

    created = await client.post(
        "/api/v1/repo-connections",
        json={
            "name": "云效浏览测试",
            "provider": "yunxiao",
            "orgId": "org-browse",
            "token": sentinel,
        },
        headers=ORIGIN,
    )
    assert created.status_code == 201
    conn_id = created.json()["connectionId"]

    seen_tokens: list[str] = []
    monkeypatch.setattr(
        connection_service,
        "build_provider",
        lambda ref, tok, **kwargs: _FakeProvider(
            token_seen=seen_tokens,
            token=tok,
            repos=(
                _summary("9001", "QA/mall-api"),
                _summary("9002", "QA/mall-web"),
            ),
        ),
    )

    resp = await client.get(
        f"/api/v1/repo-connections/{conn_id}/repositories?search=api",
        headers=ORIGIN,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["result"] == "success"
    assert body["total"] == 1
    assert body["items"][0]["repoIdentifier"] == "9001"
    assert body["items"][0]["pathWithNamespace"] == "QA/mall-api"
    assert seen_tokens == [sentinel]
    assert sentinel not in resp.text
