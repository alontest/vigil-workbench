"""新版极简 4 文件 spec 的状态头与防漂移机械守卫。

规则（对应 Vault decisions/dispatcher-agnostic-spec-truth-20261124.md）：
1. 仅校验新版极简 spec 目录（命名符合 `<topic>_YYYYMMDD` 且不含历史 `spec.json` 或 `technical-design/`）；
   历史 7 阶段 spec 与早期目录原样保留、自动跳过。
2. 若存在 `requirements.md`，顶部必须有合法 YAML 状态头：
   - `status` ∈ {draft, active, shipped, superseded}
   - `updated` 为合法 `YYYY-MM-DD` 日期
   - `landed_commits` 为列表（行内 `[]` / `[sha1, ...]` 或多行 `- sha1`）
3. `status: active` 时，同目录必须存在 `tasks.md`。
4. `status: shipped` 时，`landed_commits` 不能为空，且 `tasks.md`（若存在）不得残留未勾选的 `- [ ]`。
"""

from __future__ import annotations

import datetime as dt
import re
from pathlib import Path

TESTS_DIR = Path(__file__).resolve().parent
SPECS_DIR = TESTS_DIR.parent / "specs"

NEW_SPEC_DIR_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*_\d{8}$")
VALID_STATUSES = frozenset({"draft", "active", "shipped", "superseded"})
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
UNCHECKED_TASK_RE = re.compile(r"^\s*[-*]\s+\[\s\]\s+", re.M)


def is_minimal_spec_dir(spec_dir: Path) -> bool:
    """判断是否为新版极简 4 文件 spec 目录（自动跳过历史 spec）。"""
    if not spec_dir.is_dir():
        return False
    if not NEW_SPEC_DIR_RE.match(spec_dir.name):
        return False
    if (spec_dir / "spec.json").exists() or (spec_dir / "technical-design").is_dir():
        return False
    return True


def parse_frontmatter(text: str) -> dict[str, str | list[str]] | None:
    """用纯标准库解析顶部极简 YAML frontmatter（避免引入第三方依赖）。"""
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return None
    end_idx: int | None = None
    for idx in range(1, len(lines)):
        if lines[idx].strip() == "---":
            end_idx = idx
            break
    if end_idx is None:
        return None

    data: dict[str, str | list[str]] = {}
    current_list_key: str | None = None
    for raw_line in lines[1:end_idx]:
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if stripped.startswith("- ") and current_list_key is not None:
            item = stripped[2:].split("#", 1)[0].strip().strip("'\"")
            if item:
                existing = data[current_list_key]
                assert isinstance(existing, list)
                existing.append(item)
            continue

        current_list_key = None
        if ":" not in raw_line:
            continue
        key, raw_val = raw_line.split(":", 1)
        key = key.strip()
        val = raw_val.split("#", 1)[0].strip()
        if not val:
            data[key] = []
            current_list_key = key
        elif val.startswith("[") and val.endswith("]"):
            inner = val[1:-1].strip()
            if not inner:
                data[key] = []
            else:
                data[key] = [
                    part.strip().strip("'\"")
                    for part in inner.split(",")
                    if part.strip().strip("'\"")
                ]
        else:
            data[key] = val.strip("'\"")
    return data


def validate_spec_dir(spec_dir: Path) -> list[str]:
    """校验单个新版 spec 目录，返回违规描述列表。"""
    errors: list[str] = []
    name = spec_dir.name

    req_path = spec_dir / "requirements.md"
    design_path = spec_dir / "design.md"
    tasks_path = spec_dir / "tasks.md"

    if not any(p.exists() for p in (req_path, design_path, tasks_path)):
        errors.append(f"{name}: 缺少核心文件（requirements.md / design.md / tasks.md 至少存在其一）")
        return errors

    if not req_path.exists():
        return errors

    fm = parse_frontmatter(req_path.read_text(encoding="utf-8"))
    if fm is None:
        errors.append(f"{name}/requirements.md: 缺少顶部 YAML 状态头（--- ... ---）")
        return errors

    status = fm.get("status")
    if not isinstance(status, str) or status not in VALID_STATUSES:
        errors.append(
            f"{name}/requirements.md: status={status!r} 非法，必须属于 {sorted(VALID_STATUSES)}"
        )

    updated = fm.get("updated")
    if not isinstance(updated, str) or not DATE_RE.match(updated):
        errors.append(f"{name}/requirements.md: updated={updated!r} 非法，必须为 YYYY-MM-DD")
    else:
        try:
            dt.date.fromisoformat(updated)
        except ValueError:
            errors.append(f"{name}/requirements.md: updated={updated!r} 不是有效日历日期")

    landed = fm.get("landed_commits")
    if not isinstance(landed, list):
        errors.append(f"{name}/requirements.md: landed_commits 必须为 YAML 列表（如 []）")
        landed_list: list[str] = []
    else:
        landed_list = landed

    if status == "active" and not tasks_path.exists():
        errors.append(f"{name}: status=active 时必须存在 tasks.md")

    if status == "shipped":
        if not landed_list:
            errors.append(f"{name}/requirements.md: status=shipped 时 landed_commits 不能为空")
        if tasks_path.exists():
            tasks_text = tasks_path.read_text(encoding="utf-8")
            if UNCHECKED_TASK_RE.search(tasks_text):
                errors.append(f"{name}/tasks.md: status=shipped 时不能残留未勾选的 `- [ ]` 任务")

    return errors


def validate_specs_root(specs_root: Path) -> list[str]:
    errors: list[str] = []
    if not specs_root.is_dir():
        return errors
    for child in sorted(specs_root.iterdir()):
        if is_minimal_spec_dir(child):
            errors.extend(validate_spec_dir(child))
    return errors


def test_guard_all_minimal_specs_are_valid() -> None:
    errors = validate_specs_root(SPECS_DIR)
    assert not errors, "极简 spec 状态守卫未通过：\n" + "\n".join(errors)


def test_guard_skips_legacy_specs(tmp_path: Path) -> None:
    legacy_json = tmp_path / "old-feature_20261117"
    legacy_json.mkdir()
    (legacy_json / "spec.json").write_text("{}", encoding="utf-8")
    (legacy_json / "requirements.md").write_text("# no frontmatter", encoding="utf-8")

    legacy_td = tmp_path / "test-case_20261121"
    (legacy_td / "technical-design").mkdir(parents=True)
    (legacy_td / "requirements.md").write_text("# no frontmatter", encoding="utf-8")

    assert validate_specs_root(tmp_path) == []


def test_guard_catches_missing_and_invalid_frontmatter(tmp_path: Path) -> None:
    s1 = tmp_path / "feat-a_20261125"
    s1.mkdir()
    (s1 / "requirements.md").write_text("# 缺状态头\n", encoding="utf-8")
    errs = validate_spec_dir(s1)
    assert any("缺少顶部 YAML 状态头" in e for e in errs)

    s2 = tmp_path / "feat-b_20261125"
    s2.mkdir()
    (s2 / "requirements.md").write_text(
        "---\nstatus: wip\nupdated: 2026/11/25\nlanded_commits: abc1234\n---\n",
        encoding="utf-8",
    )
    errs = validate_spec_dir(s2)
    assert len(errs) == 3


def test_guard_catches_active_without_tasks(tmp_path: Path) -> None:
    spec = tmp_path / "feat-active_20261125"
    spec.mkdir()
    (spec / "requirements.md").write_text(
        "---\nstatus: active\nupdated: 2026-11-25\nlanded_commits: []\n---\n",
        encoding="utf-8",
    )
    errs = validate_spec_dir(spec)
    assert any("必须存在 tasks.md" in e for e in errs)


def test_guard_catches_shipped_without_commits_or_with_unchecked_tasks(tmp_path: Path) -> None:
    spec = tmp_path / "feat-shipped_20261125"
    spec.mkdir()
    (spec / "requirements.md").write_text(
        "---\nstatus: shipped\nupdated: 2026-11-25\nlanded_commits: []\n---\n",
        encoding="utf-8",
    )
    (spec / "tasks.md").write_text("- [x] done\n- [ ] still open\n", encoding="utf-8")
    errs = validate_spec_dir(spec)
    assert any("landed_commits 不能为空" in e for e in errs)
    assert any("未勾选" in e for e in errs)


def test_guard_accepts_valid_shipped_spec_with_block_commits(tmp_path: Path) -> None:
    spec = tmp_path / "feat-ok_20261125"
    spec.mkdir()
    (spec / "requirements.md").write_text(
        "---\nstatus: shipped\nupdated: 2026-11-25\nlanded_commits:\n  - 7554b73\n---\n",
        encoding="utf-8",
    )
    (spec / "tasks.md").write_text("- [x] TASK-001\n", encoding="utf-8")
    assert validate_spec_dir(spec) == []
