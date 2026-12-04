"""仓库绑定与代码平台连接请求体。"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class _CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class RepoConnectionProbeOrgs(_CamelModel):
    provider: str = "yunxiao"
    api_base_url: str | None = None
    token: str


class RepoConnectionTestInput(_CamelModel):
    provider: str
    api_base_url: str | None = None
    org_id: str | None = None
    token: str


class RepoConnectionCreate(_CamelModel):
    name: str
    provider: str
    api_base_url: str | None = None
    org_id: str | None = None
    org_name: str | None = None
    token: str


class RepoConnectionUpdate(_CamelModel):
    name: str | None = None
    api_base_url: str | None = None
    org_id: str | None = None
    org_name: str | None = None
    token: str | None = None


class RepoBindingCreate(_CamelModel):
    connection_id: str | None = None
    provider: str | None = None
    repo_identifier: str
    org_id: str | None = None
    api_base_url: str | None = None
    token: str | None = None


class RepoTokenUpdate(_CamelModel):
    token: str


class RepoConnectionTest(_CamelModel):
    connection_id: str | None = None
    provider: str | None = None
    repo_identifier: str
    org_id: str | None = None
    api_base_url: str | None = None
    token: str | None = None


class RepoDiscoverInput(_CamelModel):
    provider: str
    org_id: str | None = None
    api_base_url: str | None = None
    token: str
    search: str | None = None


class RepoDiscoverItem(_CamelModel):
    repo_identifier: str
    path_with_namespace: str
    display_name: str
    default_branch: str | None = None
    web_url: str | None = None
