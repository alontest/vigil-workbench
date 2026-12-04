"""迁移 0010：repo_provider_connection 表与 repo_binding.connection_id。"""

from __future__ import annotations

import asyncio
import os
import uuid
from typing import Any

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import delete, inspect, select, text

from vigil_workbench.db.base import Base, utcnow
from vigil_workbench.db.engine import Database, create_engine_from_url
from vigil_workbench.db.models import (
    ProjectContext,
    RepoBinding,
    RepoProviderConnection,
)
from vigil_workbench.startup import HEAD_REVISION


def _url(tmp_path) -> str:  # noqa: ANN001
    return os.environ.get(
        "VIGIL_TEST_DATABASE_URL",
        f"sqlite+aiosqlite:///{tmp_path / 'repo_conn_migrated.db'}",
    )


def _config(url: str) -> Config:
    config = Config("alembic.ini")
    config.set_main_option("sqlalchemy.url", url)
    return config


async def _reset(url: str) -> None:
    engine = create_engine_from_url(url)
    try:
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.drop_all)
            await connection.execute(text("DROP TABLE IF EXISTS alembic_version"))
    finally:
        await engine.dispose()


async def _snapshot(url: str) -> dict[str, Any]:
    engine = create_engine_from_url(url)
    try:
        async with engine.connect() as connection:
            return await connection.run_sync(_inspect_sync)
    finally:
        await engine.dispose()


def _inspect_sync(connection) -> dict[str, Any]:  # noqa: ANN001
    inspector = inspect(connection)
    tables = set(inspector.get_table_names())
    result: dict[str, Any] = {
        "tables": tables,
        "version": str(
            connection.execute(text("SELECT version_num FROM alembic_version")).scalar()
        ),
        "binding_columns": {
            item["name"] for item in inspector.get_columns("repo_binding")
        }
        if "repo_binding" in tables
        else set(),
        "binding_indexes": {
            item["name"] for item in inspector.get_indexes("repo_binding")
        }
        if "repo_binding" in tables
        else set(),
        "conn_uniques": {
            item["name"]
            for item in inspector.get_unique_constraints("repo_provider_connection")
        }
        if "repo_provider_connection" in tables
        else set(),
        "conn_checks": {
            item["name"]
            for item in inspector.get_check_constraints("repo_provider_connection")
        }
        if "repo_provider_connection" in tables
        else set(),
    }
    return result


async def _fk_set_null_scenario(url: str) -> None:
    database = Database(create_engine_from_url(url))
    try:
        async with database.sessionmaker() as db:
            now = utcnow()
            name = f"连接迁移-{uuid.uuid4().hex}"
            project = ProjectContext(name=name, name_key=name)
            db.add(project)
            await db.flush()

            conn = RepoProviderConnection(
                connection_id=uuid.uuid4().hex,
                name="云效测试连接",
                name_key="云效测试连接",
                provider="yunxiao",
                api_base_url="https://openapi-rdc.aliyuncs.com",
                org_id="org-1",
                org_name="测试组织",
                token_ciphertext="enc:secret",
                token_masked="pt-****1234",
                status="connected",
                created_at=now,
                updated_at=now,
            )
            db.add(conn)
            await db.flush()

            binding = RepoBinding(
                binding_id=uuid.uuid4().hex,
                project_id=project.project_id,
                connection_id=conn.connection_id,
                provider="yunxiao",
                api_base_url="https://openapi-rdc.aliyuncs.com",
                org_id="org-1",
                repo_id="1001",
                repo_name="team/app",
                repo_key="yunxiao:1001",
                display_name="team/app",
                active_flag="1",
                created_at=now,
                updated_at=now,
            )
            db.add(binding)
            await db.commit()

            binding_id = binding.binding_id
            await db.execute(
                delete(RepoProviderConnection).where(
                    RepoProviderConnection.connection_id == conn.connection_id
                )
            )
            await db.commit()
            db.expire_all()

            refreshed = await db.scalar(
                select(RepoBinding).where(RepoBinding.binding_id == binding_id)
            )
            assert refreshed is not None
            assert refreshed.connection_id is None
    finally:
        await database.dispose()


def test_tc257_migration_0010_repo_provider_connection(
    tmp_path, monkeypatch
) -> None:  # noqa: ANN001
    monkeypatch.delenv("VIGIL_DATABASE_URL", raising=False)
    url = _url(tmp_path)
    asyncio.run(_reset(url))
    command.upgrade(_config(url), "0010")

    assert ScriptDirectory.from_config(_config(url)).get_heads() == [HEAD_REVISION]
    up = asyncio.run(_snapshot(url))
    assert up["version"] == "0010"
    assert "repo_provider_connection" in up["tables"]
    assert "connection_id" in up["binding_columns"]
    assert "ix_repo_binding_connection_id" in up["binding_indexes"]
    assert "uq_repo_provider_connection_name_key" in up["conn_uniques"]
    assert up["conn_checks"] >= {
        "ck_repo_provider_connection_provider",
        "ck_repo_provider_connection_status",
        "ck_repo_provider_connection_last_verify_result",
    }

    asyncio.run(_fk_set_null_scenario(url))

    command.downgrade(_config(url), "0009")
    down = asyncio.run(_snapshot(url))
    assert down["version"] == "0009"
    assert "repo_provider_connection" not in down["tables"]
    assert "connection_id" not in down["binding_columns"]

    command.upgrade(_config(url), "head")
    again = asyncio.run(_snapshot(url))
    assert again["version"] == HEAD_REVISION
    assert "repo_provider_connection" in again["tables"]
