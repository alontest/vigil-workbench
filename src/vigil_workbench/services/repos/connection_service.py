"""代码平台连接生命周期、云效组织探测与基于已保存连接的仓库发现。"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime
from uuid import uuid4

from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from vigil_workbench.api.schemas.repo import RepoDiscoverItem
from vigil_workbench.api.serialization import to_rfc3339
from vigil_workbench.core.crypto import CredentialUnavailable
from vigil_workbench.db.base import utcnow
from vigil_workbench.db.engine import get_sessionmaker
from vigil_workbench.db.errors import is_unique_violation
from vigil_workbench.db.models import RepoBinding, RepoProviderConnection
from vigil_workbench.db.repositories.repo_connections import RepoConnectionRepository
from vigil_workbench.repos.constants import REPO_CONNECT_TIMEOUT_SECONDS
from vigil_workbench.repos.crypto import decrypt_token, encrypt_token, mask_token
from vigil_workbench.repos.errors import RepoDomainError, RepoValidationError
from vigil_workbench.repos.providers import build_provider
from vigil_workbench.repos.providers.yunxiao import YunxiaoProvider
from vigil_workbench.repos.redaction import safe_log_fields
from vigil_workbench.repos.types import (
    ProviderError,
    RepositoryRef,
    RepositorySummary,
    TestResult,
)
from vigil_workbench.repos.validation import YUNXIAO_API_BASE_URL, validate_provider
from vigil_workbench.services.repos.binding_service import (
    _resolve_api_base_url,
    repo_token_key,
    validate_token,
)

logger = logging.getLogger(__name__)

NAME_MAX_LENGTH = 120
ORG_NAME_MAX_LENGTH = 200
DISCOVER_LIMIT_MAX = 100
SUCCESS_MESSAGE = "连接成功。"
_TOKEN_INVALID_RESULTS = ("auth-error", "permission-denied")


@dataclass(frozen=True)
class _Probe:
    result: TestResult
    message: str
    repo_count_hint: int | None = None
    token_expires_at: datetime | None = None


def _classify(category: str) -> TestResult:
    if category == "auth":
        return "auth-error"
    if category in ("permission_denied", "not_found"):
        return "permission-denied"
    return "unreachable"


def _failure(error: ProviderError) -> _Probe:
    return _Probe(result=_classify(error.category), message=error.message)


def _validate_name(name: str) -> tuple[str, str]:
    cleaned = name.strip() if isinstance(name, str) else ""
    if not cleaned:
        raise RepoValidationError(
            "validation_error",
            "请求参数校验失败。",
            details=[{"field": "name", "message": "连接名称不能为空。"}],
        )
    if len(cleaned) > NAME_MAX_LENGTH:
        raise RepoValidationError(
            "validation_error",
            "请求参数校验失败。",
            details=[
                {
                    "field": "name",
                    "message": f"连接名称不能超过 {NAME_MAX_LENGTH} 字符。",
                }
            ],
        )
    return cleaned, cleaned.casefold()


def _clean_org_name(org_name: str | None) -> str | None:
    if not isinstance(org_name, str):
        return None
    cleaned = org_name.strip()
    if not cleaned:
        return None
    return cleaned[:ORG_NAME_MAX_LENGTH]


def _validate_org_id(provider: str, org_id: str | None) -> str | None:
    if provider == "github":
        return None
    cleaned = org_id.strip() if isinstance(org_id, str) else ""
    if not cleaned:
        raise RepoValidationError(
            "validation_error",
            "请求参数校验失败。",
            details=[{"field": "orgId", "message": "云效需要组织 ID。"}],
        )
    return cleaned


def _connection_ref(
    *,
    provider: str,
    api_base_url: str,
    org_id: str | None,
) -> RepositoryRef:
    return RepositoryRef(
        provider=provider,  # type: ignore[arg-type]
        repo_id="",
        repo_name="",
        api_base_url=api_base_url,
        org_id=org_id,
    )


def _discover_item(summary: RepositorySummary) -> dict[str, object]:
    item = RepoDiscoverItem(
        repo_identifier=summary.repo_id,
        path_with_namespace=summary.full_name,
        display_name=summary.display_name,
        default_branch=summary.default_branch,
        web_url=summary.web_url,
    )
    return item.model_dump(by_alias=True)


def serialize_connection(
    row: RepoProviderConnection, *, active_binding_count: int = 0
) -> dict[str, object]:
    return {
        "connectionId": row.connection_id,
        "name": row.name,
        "provider": row.provider,
        "apiBaseUrl": row.api_base_url,
        "orgId": row.org_id,
        "orgName": row.org_name,
        "tokenMasked": row.token_masked,
        "tokenExpiresAt": to_rfc3339(row.token_expires_at),
        "status": row.status,
        "activeBindingCount": active_binding_count,
        "lastVerifiedAt": to_rfc3339(row.last_verified_at),
        "lastVerifyResult": row.last_verify_result,
        "lastVerifyMessage": row.last_verify_message,
        "createdAt": to_rfc3339(row.created_at),
        "updatedAt": to_rfc3339(row.updated_at),
    }


async def require_connection(
    db: AsyncSession, connection_id: str
) -> RepoProviderConnection:
    row = await RepoConnectionRepository(db).get(connection_id)
    if row is None:
        raise RepoDomainError(
            "connection_not_found", "代码平台连接不存在。", status_code=404
        )
    return row


async def resolve_binding_ciphertext(
    db: AsyncSession, binding: RepoBinding
) -> str | None:
    """单点解析绑定实际生效的密文：优先取关联连接，兼容旧直连绑定。"""
    if binding.connection_id:
        conn = await RepoConnectionRepository(db).get(binding.connection_id)
        return conn.token_ciphertext if conn is not None else None
    return binding.token_ciphertext


async def probe_organizations(
    *,
    provider: str,
    api_base_url: str | None,
    token: str,
    timeout: float = REPO_CONNECT_TIMEOUT_SECONDS,
) -> dict[str, object]:
    """用未落库令牌查询云效所属组织列表；不写库、不记录令牌。"""
    cleaned_provider = validate_provider(provider)
    if cleaned_provider != "yunxiao":
        raise RepoValidationError(
            "validation_error",
            "请求参数校验失败。",
            details=[{"field": "provider", "message": "仅云效支持自动读取组织列表。"}],
        )
    origin = _resolve_api_base_url(cleaned_provider, api_base_url)
    validate_token(token)
    ref = _connection_ref(provider=cleaned_provider, api_base_url=origin, org_id=None)
    tested_at = utcnow()
    client = build_provider(ref, token, timeout=timeout)
    try:
        async with asyncio.timeout(timeout):
            orgs = await client.list_organizations()  # type: ignore[attr-defined]
    except TimeoutError:
        probe = _failure(ProviderError("timeout"))
    except ProviderError as exc:
        probe = _failure(exc)
    else:
        return {
            "result": "success",
            "organizations": [
                {
                    "orgId": org.org_id,
                    "name": org.name,
                    "description": org.description,
                }
                for org in orgs
            ],
            "testedAt": to_rfc3339(tested_at),
        }
    finally:
        await client.aclose()
    return {
        "result": probe.result,
        "message": probe.message,
        "testedAt": to_rfc3339(tested_at),
    }


async def _run_connection_probe(
    ref: RepositoryRef, token: str, *, timeout: float
) -> _Probe:
    client = build_provider(ref, token, timeout=timeout)
    try:
        async with asyncio.timeout(timeout):
            page = await client.list_repositories(search=None, cursor=None, limit=1)
    except TimeoutError:
        return _failure(ProviderError("timeout"))
    except ProviderError as exc:
        return _failure(exc)
    else:
        return _Probe(
            result="success",
            message=SUCCESS_MESSAGE,
            repo_count_hint=page.total,
            token_expires_at=client.token_expires_at,
        )
    finally:
        await client.aclose()


async def test_unsaved_connection(
    *,
    provider: str,
    api_base_url: str | None,
    org_id: str | None,
    token: str,
    timeout: float = REPO_CONNECT_TIMEOUT_SECONDS,
) -> dict[str, object]:
    """用表单值测试连接连通性；不落库。"""
    cleaned_provider = validate_provider(provider)
    cleaned_org = _validate_org_id(cleaned_provider, org_id)
    origin = _resolve_api_base_url(cleaned_provider, api_base_url)
    validate_token(token)
    ref = _connection_ref(
        provider=cleaned_provider, api_base_url=origin, org_id=cleaned_org
    )
    tested_at = utcnow()
    probe = await _run_connection_probe(ref, token, timeout=timeout)
    return {
        "result": probe.result,
        "message": probe.message,
        "testedAt": to_rfc3339(tested_at),
        "repoCountHint": probe.repo_count_hint,
        "tokenExpiresAt": to_rfc3339(probe.token_expires_at),
    }


async def list_connections(
    *, provider: str | None = None
) -> list[dict[str, object]]:
    cleaned_provider = validate_provider(provider) if provider is not None else None
    async with get_sessionmaker()() as db:
        repo = RepoConnectionRepository(db)
        rows = await repo.list_all(provider=cleaned_provider)
        counts = await repo.active_binding_counts([r.connection_id for r in rows])
    return [
        serialize_connection(row, active_binding_count=counts.get(row.connection_id, 0))
        for row in rows
    ]


async def create_connection(
    *,
    name: str,
    provider: str,
    api_base_url: str | None,
    org_id: str | None,
    org_name: str | None,
    token: str,
) -> dict[str, object]:
    cleaned_name, name_key = _validate_name(name)
    cleaned_provider = validate_provider(provider)
    cleaned_org = _validate_org_id(cleaned_provider, org_id)
    cleaned_org_name = (
        None if cleaned_provider == "github" else _clean_org_name(org_name)
    )
    origin = _resolve_api_base_url(cleaned_provider, api_base_url)
    validate_token(token)

    async with get_sessionmaker()() as db:
        repo = RepoConnectionRepository(db)
        if await repo.find_by_name_key(name_key) is not None:
            raise RepoDomainError(
                "duplicate_connection",
                "已存在同名代码平台连接。",
                status_code=409,
            )
        now = utcnow()
        row = RepoProviderConnection(
            connection_id=uuid4().hex,
            name=cleaned_name,
            name_key=name_key,
            provider=cleaned_provider,
            api_base_url=origin,
            org_id=cleaned_org,
            org_name=cleaned_org_name,
            token_ciphertext=encrypt_token(token, key=repo_token_key()),
            token_masked=mask_token(token),
            status="unverified",
            created_at=now,
            updated_at=now,
        )
        db.add(row)
        try:
            await db.commit()
        except DBAPIError as exc:
            await db.rollback()
            if is_unique_violation(exc):
                raise RepoDomainError(
                    "duplicate_connection",
                    "已存在同名代码平台连接。",
                    status_code=409,
                ) from exc
            raise
        await db.refresh(row)
        logger.info(
            "repo connection created %s",
            safe_log_fields(
                {"connectionId": row.connection_id, "provider": row.provider}
            ),
        )
        return serialize_connection(row, active_binding_count=0)


async def update_connection(
    connection_id: str,
    *,
    name: str | None = None,
    api_base_url: str | None = None,
    org_id: str | None = None,
    org_name: str | None = None,
    token: str | None = None,
) -> dict[str, object]:
    async with get_sessionmaker()() as db:
        repo = RepoConnectionRepository(db)
        row = await require_connection(db, connection_id)
        active_count = await repo.active_binding_count(connection_id)
        now = utcnow()

        if name is not None:
            cleaned_name, name_key = _validate_name(name)
            if name_key != row.name_key:
                existing = await repo.find_by_name_key(name_key)
                if existing is not None and existing.connection_id != connection_id:
                    raise RepoDomainError(
                        "duplicate_connection",
                        "已存在同名代码平台连接。",
                        status_code=409,
                    )
                row.name = cleaned_name
                row.name_key = name_key
            else:
                row.name = cleaned_name

        if api_base_url is not None:
            origin = _resolve_api_base_url(row.provider, api_base_url)
            if origin != row.api_base_url:
                if active_count > 0:
                    raise RepoDomainError(
                        "connection_in_use",
                        "已有活跃仓库绑定使用此连接，不能修改 API 域名。",
                        status_code=409,
                    )
                row.api_base_url = origin

        if org_id is not None and row.provider == "yunxiao":
            cleaned_org = _validate_org_id(row.provider, org_id)
            if cleaned_org != row.org_id:
                if active_count > 0:
                    raise RepoDomainError(
                        "connection_in_use",
                        "已有活跃仓库绑定使用此连接，不能切换组织 ID。",
                        status_code=409,
                    )
                row.org_id = cleaned_org

        if org_name is not None and row.provider == "yunxiao":
            row.org_name = _clean_org_name(org_name)

        if token is not None and token.strip():
            validate_token(token)
            masked = mask_token(token)
            row.token_ciphertext = encrypt_token(token, key=repo_token_key())
            row.token_masked = masked
            row.token_expires_at = None
            row.status = "unverified"
            row.last_verify_result = None
            row.last_verify_message = None
            await repo.sync_linked_bindings_on_token_rotation(
                connection_id, masked=masked, expires_at=None, now=now
            )

        row.updated_at = now
        await db.commit()
        await db.refresh(row)
        logger.info(
            "repo connection updated %s",
            safe_log_fields(
                {"connectionId": row.connection_id, "provider": row.provider}
            ),
        )
        return serialize_connection(row, active_binding_count=active_count)


async def test_saved_connection(
    connection_id: str, *, timeout: float = REPO_CONNECT_TIMEOUT_SECONDS
) -> dict[str, object]:
    async with get_sessionmaker()() as db:
        row = await require_connection(db, connection_id)
        ref = _connection_ref(
            provider=row.provider,
            api_base_url=row.api_base_url,
            org_id=row.org_id,
        )
        ciphertext = row.token_ciphertext

    tested_at = utcnow()
    try:
        token = decrypt_token(ciphertext, key=repo_token_key())
    except CredentialUnavailable:
        probe = _Probe("auth-error", ProviderError("auth").message)
    else:
        probe = await _run_connection_probe(ref, token, timeout=timeout)

    async with get_sessionmaker()() as db:
        repo = RepoConnectionRepository(db)
        row = await require_connection(db, connection_id)
        row.last_verified_at = tested_at
        row.last_verify_result = probe.result
        row.last_verify_message = (
            None if probe.result == "success" else probe.message
        )
        if probe.result == "success":
            row.status = "connected"
            row.token_expires_at = probe.token_expires_at
            await repo.sync_linked_bindings_expiry(
                connection_id, expires_at=probe.token_expires_at, now=tested_at
            )
        elif probe.result in _TOKEN_INVALID_RESULTS:
            row.status = "token_invalid"
        row.updated_at = tested_at
        await db.commit()
        status = row.status

    return {
        "result": probe.result,
        "message": probe.message,
        "testedAt": to_rfc3339(tested_at),
        "repoCountHint": probe.repo_count_hint,
        "tokenExpiresAt": to_rfc3339(probe.token_expires_at),
        "connectionStatus": status,
    }


async def list_connection_repositories(
    connection_id: str,
    *,
    search: str | None = None,
    limit: int = 50,
    timeout: float = REPO_CONNECT_TIMEOUT_SECONDS,
) -> dict[str, object]:
    bounded = max(1, min(limit, DISCOVER_LIMIT_MAX))
    async with get_sessionmaker()() as db:
        row = await require_connection(db, connection_id)
        ref = _connection_ref(
            provider=row.provider,
            api_base_url=row.api_base_url,
            org_id=row.org_id,
        )
        ciphertext = row.token_ciphertext

    tested_at = utcnow()
    try:
        token = decrypt_token(ciphertext, key=repo_token_key())
    except CredentialUnavailable:
        return {
            "result": "auth-error",
            "message": ProviderError("auth").message,
            "testedAt": to_rfc3339(tested_at),
        }

    client = build_provider(ref, token, timeout=timeout)
    try:
        async with asyncio.timeout(timeout):
            page = await client.list_repositories(
                search=search, cursor=None, limit=bounded
            )
    except TimeoutError:
        probe = _failure(ProviderError("timeout"))
    except ProviderError as exc:
        probe = _failure(exc)
    else:
        return {
            "result": "success",
            "items": [_discover_item(summary) for summary in page.items],
            "total": page.total,
            "truncated": page.next_cursor is not None,
            "testedAt": to_rfc3339(tested_at),
        }
    finally:
        await client.aclose()

    if probe.result in _TOKEN_INVALID_RESULTS:
        async with get_sessionmaker()() as db:
            row = await RepoConnectionRepository(db).get(connection_id)
            if row is not None:
                row.status = "token_invalid"
                row.last_verified_at = tested_at
                row.last_verify_result = probe.result
                row.last_verify_message = probe.message
                row.updated_at = tested_at
                await db.commit()

    return {
        "result": probe.result,
        "message": probe.message,
        "testedAt": to_rfc3339(tested_at),
    }


async def delete_connection(connection_id: str) -> None:
    async with get_sessionmaker()() as db:
        repo = RepoConnectionRepository(db)
        row = await require_connection(db, connection_id)
        active_count = await repo.active_binding_count(connection_id)
        if active_count > 0:
            raise RepoDomainError(
                "connection_in_use",
                f"该连接仍被 {active_count} 个活跃仓库绑定使用，请先解绑后再删除。",
                status_code=409,
            )
        await repo.detach_revoked_bindings(connection_id)
        await repo.delete(connection_id)
        await db.commit()
        logger.info(
            "repo connection deleted %s",
            safe_log_fields(
                {"connectionId": row.connection_id, "provider": row.provider}
            ),
        )


__all__ = [
    "YUNXIAO_API_BASE_URL",
    "build_provider",
    "create_connection",
    "delete_connection",
    "list_connection_repositories",
    "list_connections",
    "probe_organizations",
    "require_connection",
    "resolve_binding_ciphertext",
    "serialize_connection",
    "test_saved_connection",
    "test_unsaved_connection",
    "update_connection",
]
