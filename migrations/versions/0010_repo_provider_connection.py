"""代码平台连接表 repo_provider_connection 与 repo_binding.connection_id。

将平台级只读凭证（云效 / GitHub 令牌）从单仓库绑定中独立出来，支持一次配置、
多仓库复用与统一令牌轮换。现有仓库绑定继续兼容（connection_id 允许为空）。
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

TABLE_ARGS = {
    "mysql_engine": "InnoDB",
    "mysql_charset": "utf8mb4",
    "mysql_collate": "utf8mb4_0900_ai_ci",
}

_CONNECTION_STATUSES = "('unverified', 'connected', 'token_invalid')"
_VERIFY_RESULTS = "('success', 'auth-error', 'unreachable', 'permission-denied')"


def upgrade() -> None:
    op.create_table(
        "repo_provider_connection",
        sa.Column("connection_id", sa.CHAR(length=32), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column(
            "name_key",
            sa.String(length=120).with_variant(
                sa.String(length=120, collation="utf8mb4_bin"), "mysql"
            ),
            nullable=False,
        ),
        sa.Column("provider", sa.String(length=20), nullable=False),
        sa.Column("api_base_url", sa.String(length=255), nullable=False),
        sa.Column("org_id", sa.String(length=128), nullable=True),
        sa.Column("org_name", sa.String(length=200), nullable=True),
        sa.Column("token_ciphertext", sa.String(length=2048), nullable=False),
        sa.Column("token_masked", sa.String(length=64), nullable=False),
        sa.Column("token_expires_at", sa.DateTime(), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default="unverified",
        ),
        sa.Column("last_verified_at", sa.DateTime(), nullable=True),
        sa.Column("last_verify_result", sa.String(length=20), nullable=True),
        sa.Column("last_verify_message", sa.String(length=500), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("connection_id", name="pk_repo_provider_connection"),
        sa.UniqueConstraint("name_key", name="uq_repo_provider_connection_name_key"),
        sa.CheckConstraint(
            "provider IN ('yunxiao', 'github')",
            name="ck_repo_provider_connection_provider",
        ),
        sa.CheckConstraint(
            f"status IN {_CONNECTION_STATUSES}",
            name="ck_repo_provider_connection_status",
        ),
        sa.CheckConstraint(
            f"last_verify_result IS NULL OR last_verify_result IN {_VERIFY_RESULTS}",
            name="ck_repo_provider_connection_last_verify_result",
        ),
        **TABLE_ARGS,
    )
    op.create_index(
        "ix_repo_provider_connection_provider_created",
        "repo_provider_connection",
        ["provider", "created_at"],
    )

    with op.batch_alter_table("repo_binding") as batch:
        batch.add_column(
            sa.Column("connection_id", sa.CHAR(length=32), nullable=True)
        )
        batch.create_foreign_key(
            "fk_repo_binding_connection_id",
            "repo_provider_connection",
            ["connection_id"],
            ["connection_id"],
            ondelete="SET NULL",
        )
        batch.create_index("ix_repo_binding_connection_id", ["connection_id"])


def downgrade() -> None:
    with op.batch_alter_table("repo_binding") as batch:
        # MySQL 要求先删外键再删它依赖的索引，否则报 1553。
        batch.drop_constraint("fk_repo_binding_connection_id", type_="foreignkey")
        batch.drop_index("ix_repo_binding_connection_id")
        batch.drop_column("connection_id")

    op.drop_index(
        "ix_repo_provider_connection_provider_created",
        table_name="repo_provider_connection",
    )
    op.drop_table("repo_provider_connection")
