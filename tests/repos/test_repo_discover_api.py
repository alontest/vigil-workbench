"""仓库发现 API：不落库、令牌不泄露。用例名带 TC 编号。"""

from __future__ import annotations

import logging
import uuid
from typing import Any

import pytest
import pytest_asyncio
from sqlalchemy import func, select

from helpers import build_client, make_app, seed_admin
from vigil_workbench.db.models import RepoBinding
from vigil_workbench.repos.types import (
    Page,
    ProviderError,
    RepositoryRef,
    RepositorySummary,
)
from vigil_workbench.services.repos import connectivity_service

ADMIN = "test-admin-secret"
ORIGIN = {"origin": "http://testserver"}
DISCOVER_URL = "/api/v1/repo-bindings/discover"


def token() -> str:
    return f"ghp_RISENTINEL_{uuid.uuid4().hex}"


def _summary(repo_id: str, full_name: str) -> RepositorySummary:
    return RepositorySummary(
        repo_id=repo_id,
        full_name=full_name,
        display_name=full_name.rsplit("/", 1)[-1],
        default_branch="master",
        web_url=f"https://example.com/{full_name}",
    )


class _FakeProvider:
    name = "yunxiao"

    def __init__(self, summaries: tuple[RepositorySummary, ...] = ()) -> None:
        self.summaries = summaries
        self.closed = False

    async def list_repositories(
        self, *, search: str | None, cursor: str | None, limit: int
    ) -> Page[RepositorySummary]:
        return Page(items=self.summaries, next_cursor=None, total=len(self.summaries))

    async def aclose(self) -> None:
        self.closed = True


class _AuthErrorProvider(_FakeProvider):
    async def list_repositories(
        self, *, search: str | None, cursor: str | None, limit: int
    ) -> Page[RepositorySummary]:
        raise ProviderError("auth")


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


async def _binding_count(database) -> int:  # noqa: ANN001
    async with database.sessionmaker() as db:
        return await db.scalar(select(func.count()).select_from(RepoBinding))


def _discover_payload(**overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {"provider": "yunxiao", "orgId": "9912", "token": token()}
    body.update(overrides)
    return body


@pytest.mark.asyncio
async def test_tc253_discover_lists_repos_without_persisting(
    api, monkeypatch
) -> None:
    client, database = api
    sentinel = token()
    fake = _FakeProvider(
        (
            _summary("71001", "acme/checkout"),
            _summary("71002", "acme/portal"),
        )
    )
    monkeypatch.setattr(
        connectivity_service,
        "build_provider",
        lambda ref, tok, **kwargs: fake,
    )

    response = await client.post(
        DISCOVER_URL, json=_discover_payload(token=sentinel), headers=ORIGIN
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["result"] == "success"
    assert body["total"] == 2
    assert body["truncated"] is False
    assert body["items"] == [
        {
            "repoIdentifier": "71001",
            "pathWithNamespace": "acme/checkout",
            "displayName": "checkout",
            "defaultBranch": "master",
            "webUrl": "https://example.com/acme/checkout",
        },
        {
            "repoIdentifier": "71002",
            "pathWithNamespace": "acme/portal",
            "displayName": "portal",
            "defaultBranch": "master",
            "webUrl": "https://example.com/acme/portal",
        },
    ]
    assert fake.closed is True
    assert await _binding_count(database) == 0
    assert sentinel not in response.text


@pytest.mark.asyncio
async def test_tc254_discover_auth_error_maps_and_hides_token(
    api, monkeypatch, caplog
) -> None:
    client, database = api
    sentinel = token()
    fake = _AuthErrorProvider()
    monkeypatch.setattr(
        connectivity_service,
        "build_provider",
        lambda ref, tok, **kwargs: fake,
    )

    caplog.set_level(logging.DEBUG, logger="vigil_workbench")
    response = await client.post(
        DISCOVER_URL, json=_discover_payload(token=sentinel), headers=ORIGIN
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["result"] == "auth-error"
    assert body["message"] == "供应商令牌无效或已过期。"
    assert "items" not in body
    assert fake.closed is True
    assert sentinel not in response.text
    assert sentinel not in caplog.text
    assert await _binding_count(database) == 0
