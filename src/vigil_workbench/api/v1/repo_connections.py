"""代码平台连接接口：云效 / GitHub 令牌托管、组织自动探测与仓库浏览。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Response

from vigil_workbench.api.deps import require_same_origin
from vigil_workbench.api.schemas.repo import (
    RepoConnectionCreate,
    RepoConnectionProbeOrgs,
    RepoConnectionTestInput,
    RepoConnectionUpdate,
)
from vigil_workbench.services.repos import connection_service

router = APIRouter(
    tags=["repo-connections"],
    dependencies=[Depends(require_same_origin)],
)


# 静态路径排在动态 /{connection_id} 之前。
@router.post("/repo-connections/probe-orgs")
async def probe_connection_orgs(
    payload: RepoConnectionProbeOrgs,
) -> dict[str, object]:
    return await connection_service.probe_organizations(
        provider=payload.provider,
        api_base_url=payload.api_base_url,
        token=payload.token,
    )


@router.post("/repo-connections/test")
async def test_unsaved_connection(
    payload: RepoConnectionTestInput,
) -> dict[str, object]:
    return await connection_service.test_unsaved_connection(
        provider=payload.provider,
        api_base_url=payload.api_base_url,
        org_id=payload.org_id,
        token=payload.token,
    )


@router.get("/repo-connections")
async def list_repo_connections(
    provider: str | None = None,
) -> dict[str, object]:
    items = await connection_service.list_connections(provider=provider)
    return {"items": items}


@router.post("/repo-connections", status_code=201)
async def create_repo_connection(
    payload: RepoConnectionCreate,
) -> dict[str, object]:
    return await connection_service.create_connection(
        name=payload.name,
        provider=payload.provider,
        api_base_url=payload.api_base_url,
        org_id=payload.org_id,
        org_name=payload.org_name,
        token=payload.token,
    )


@router.patch("/repo-connections/{connection_id}")
async def update_repo_connection(
    connection_id: str, payload: RepoConnectionUpdate
) -> dict[str, object]:
    return await connection_service.update_connection(
        connection_id,
        name=payload.name,
        api_base_url=payload.api_base_url,
        org_id=payload.org_id,
        org_name=payload.org_name,
        token=payload.token,
    )


@router.post("/repo-connections/{connection_id}/test")
async def test_saved_connection(connection_id: str) -> dict[str, object]:
    return await connection_service.test_saved_connection(connection_id)


@router.get("/repo-connections/{connection_id}/repositories")
async def list_connection_repositories(
    connection_id: str,
    search: str | None = None,
    limit: int = Query(50, ge=1, le=100),
) -> dict[str, object]:
    return await connection_service.list_connection_repositories(
        connection_id, search=search, limit=limit
    )


@router.delete("/repo-connections/{connection_id}", status_code=204)
async def delete_repo_connection(connection_id: str) -> Response:
    await connection_service.delete_connection(connection_id)
    return Response(status_code=204)
