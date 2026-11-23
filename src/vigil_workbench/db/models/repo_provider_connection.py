from __future__ import annotations

from uuid import uuid4

from sqlalchemy import (
    CHAR,
    CheckConstraint,
    Column,
    DateTime,
    Index,
    String,
    UniqueConstraint,
)

from vigil_workbench.db.base import Base, MYSQL_TABLE_ARGS, utcnow

_CONNECTION_STATUSES = "('unverified', 'connected', 'token_invalid')"
_VERIFY_RESULTS = "('success', 'auth-error', 'unreachable', 'permission-denied')"


class RepoProviderConnection(Base):
    """系统级代码平台只读凭证连接（云效 Codeup / GitHub）。"""

    __tablename__ = "repo_provider_connection"

    connection_id = Column(CHAR(32), primary_key=True, default=lambda: uuid4().hex)
    name = Column(String(120), nullable=False)
    name_key = Column(
        String(120).with_variant(String(120, collation="utf8mb4_bin"), "mysql"),
        nullable=False,
    )
    provider = Column(String(20), nullable=False)
    api_base_url = Column(String(255), nullable=False)
    org_id = Column(String(128), nullable=True)
    org_name = Column(String(200), nullable=True)
    token_ciphertext = Column(String(2048), nullable=False)
    token_masked = Column(String(64), nullable=False)
    token_expires_at = Column(DateTime, nullable=True)
    status = Column(String(20), nullable=False, default="unverified")
    last_verified_at = Column(DateTime, nullable=True)
    last_verify_result = Column(String(20), nullable=True)
    last_verify_message = Column(String(500), nullable=True)
    created_at = Column(DateTime, nullable=False, default=utcnow)
    updated_at = Column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)

    __table_args__ = (
        CheckConstraint(
            "provider IN ('yunxiao', 'github')",
            name="ck_repo_provider_connection_provider",
        ),
        CheckConstraint(
            f"status IN {_CONNECTION_STATUSES}",
            name="ck_repo_provider_connection_status",
        ),
        CheckConstraint(
            f"last_verify_result IS NULL OR last_verify_result IN {_VERIFY_RESULTS}",
            name="ck_repo_provider_connection_last_verify_result",
        ),
        UniqueConstraint("name_key", name="uq_repo_provider_connection_name_key"),
        Index("ix_repo_provider_connection_provider_created", "provider", "created_at"),
        MYSQL_TABLE_ARGS,
    )
