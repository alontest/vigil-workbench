"""去掉 knowledge_entry.summary 的数据库默认值。

MySQL 8 不允许 TEXT / BLOB / JSON 列带 DEFAULT（错误 1101）。0007 已同步
去掉该默认值，让全新库能建表；这条迁移负责收敛已经跑过旧 0007 的库（例如
SQLite 开发库）。列仍 NOT NULL，默认值由应用层 ``KnowledgeEntry.summary``
的 ``default=""`` 提供。
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def _medium_text() -> sa.Text:
    return sa.Text().with_variant(mysql.MEDIUMTEXT(), "mysql")


def _is_sqlite() -> bool:
    return op.get_context().dialect.name == "sqlite"


def upgrade() -> None:
    if _is_sqlite():
        # SQLite 不支持 ALTER COLUMN ... DROP DEFAULT，batch 会重建表。
        with op.batch_alter_table("knowledge_entry") as batch:
            batch.alter_column(
                "summary",
                existing_type=_medium_text(),
                existing_nullable=False,
                server_default=None,
            )
    else:
        op.execute("ALTER TABLE knowledge_entry ALTER COLUMN summary DROP DEFAULT")


def downgrade() -> None:
    if _is_sqlite():
        with op.batch_alter_table("knowledge_entry") as batch:
            batch.alter_column(
                "summary",
                existing_type=_medium_text(),
                existing_nullable=False,
                server_default="",
            )
    # MySQL 8 无法给 TEXT 列恢复 DEFAULT；而且 0007 在该库上本就执行不了，
    # 0010 这个中间状态在 MySQL 上不可达，因此保持无默认值。
