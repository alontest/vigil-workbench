"""代码平台连接仓储：列表、名称查重、活跃绑定计数与轮换同步。"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from vigil_workbench.db.base import utcnow
from vigil_workbench.db.models import RepoBinding, RepoProviderConnection


class RepoConnectionRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def get(self, connection_id: str) -> RepoProviderConnection | None:
        return await self.db.get(RepoProviderConnection, connection_id)

    async def get_by_ids(
        self, connection_ids: Sequence[str]
    ) -> dict[str, RepoProviderConnection]:
        unique_ids = sorted({cid for cid in connection_ids if cid})
        if not unique_ids:
            return {}
        rows = await self.db.scalars(
            select(RepoProviderConnection).where(
                RepoProviderConnection.connection_id.in_(unique_ids)
            )
        )
        return {row.connection_id: row for row in rows}

    async def find_by_name_key(
        self, name_key: str
    ) -> RepoProviderConnection | None:
        return await self.db.scalar(
            select(RepoProviderConnection).where(
                RepoProviderConnection.name_key == name_key
            )
        )

    async def list_all(
        self, *, provider: str | None = None
    ) -> list[RepoProviderConnection]:
        stmt = select(RepoProviderConnection)
        if provider is not None:
            stmt = stmt.where(RepoProviderConnection.provider == provider)
        stmt = stmt.order_by(
            RepoProviderConnection.created_at.desc(),
            RepoProviderConnection.connection_id.desc(),
        )
        return list(await self.db.scalars(stmt))

    async def active_binding_counts(
        self, connection_ids: Sequence[str]
    ) -> dict[str, int]:
        unique_ids = sorted({cid for cid in connection_ids if cid})
        if not unique_ids:
            return {}
        rows = await self.db.execute(
            select(RepoBinding.connection_id, func.count(RepoBinding.binding_id))
            .where(
                RepoBinding.connection_id.in_(unique_ids),
                RepoBinding.active_flag == "1",
            )
            .group_by(RepoBinding.connection_id)
        )
        return {str(cid): int(count) for cid, count in rows.all() if cid}

    async def active_binding_count(self, connection_id: str) -> int:
        count = await self.db.scalar(
            select(func.count(RepoBinding.binding_id)).where(
                RepoBinding.connection_id == connection_id,
                RepoBinding.active_flag == "1",
            )
        )
        return int(count or 0)

    async def sync_linked_bindings_on_token_rotation(
        self,
        connection_id: str,
        *,
        masked: str,
        expires_at: datetime | None,
        now: datetime | None = None,
    ) -> None:
        """连接轮换令牌后，刷新所有关联活跃绑定的掩码并重置失效状态。"""
        moment = now or utcnow()
        await self.db.execute(
            update(RepoBinding)
            .where(
                RepoBinding.connection_id == connection_id,
                RepoBinding.active_flag == "1",
            )
            .values(
                token_masked=masked,
                token_expires_at=expires_at,
                updated_at=moment,
            )
            .execution_options(synchronize_session="evaluate")
        )
        await self.db.execute(
            update(RepoBinding)
            .where(
                RepoBinding.connection_id == connection_id,
                RepoBinding.active_flag == "1",
                RepoBinding.status == "token_invalid",
            )
            .values(status="unverified", updated_at=moment)
            .execution_options(synchronize_session="evaluate")
        )

    async def sync_linked_bindings_expiry(
        self,
        connection_id: str,
        *,
        expires_at: datetime | None,
        now: datetime | None = None,
    ) -> None:
        await self.db.execute(
            update(RepoBinding)
            .where(
                RepoBinding.connection_id == connection_id,
                RepoBinding.active_flag == "1",
            )
            .values(token_expires_at=expires_at, updated_at=now or utcnow())
            .execution_options(synchronize_session="evaluate")
        )

    async def detach_revoked_bindings(self, connection_id: str) -> None:
        await self.db.execute(
            update(RepoBinding)
            .where(
                RepoBinding.connection_id == connection_id,
                RepoBinding.active_flag.is_(None),
            )
            .values(connection_id=None)
            .execution_options(synchronize_session=False)
        )

    async def delete(self, connection_id: str) -> bool:
        result = await self.db.execute(
            delete(RepoProviderConnection).where(
                RepoProviderConnection.connection_id == connection_id
            )
        )
        return (result.rowcount or 0) == 1


__all__ = ["RepoConnectionRepository"]
