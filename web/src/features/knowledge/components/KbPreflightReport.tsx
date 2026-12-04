import type {
  CountsByType,
  DiffEntry,
  KnowledgePreflightResponse,
} from "../api/types";
import { ENTRY_TYPES, ENTRY_TYPE_LABELS } from "../api/types";
import styles from "./knowledge.module.css";

function formatNumber(value: number): string {
  return value.toLocaleString("zh-CN");
}

function formatTypeSummary(counts: CountsByType): string {
  const parts = ENTRY_TYPES.filter((type) => counts[type] > 0).map(
    (type) => `${ENTRY_TYPE_LABELS[type]} ${formatNumber(counts[type])}`,
  );
  return parts.length > 0 ? parts.join(" · ") : "无";
}

function DiffItems({
  items,
  showTypeChange,
}: {
  items: DiffEntry[];
  showTypeChange: boolean;
}) {
  if (items.length === 0) {
    return <p className={styles.muted}>无</p>;
  }
  return (
    <ul className={styles.diffList}>
      {items.map((item) => (
        <li key={item.code} className={styles.diffRow}>
          <code className={styles.diffCode}>{item.code}</code>
          <span>{item.title}</span>
          {showTypeChange && item.typeChanged && item.previousType ? (
            <span className={styles.muted}>
              （{ENTRY_TYPE_LABELS[item.previousType]} →{" "}
              {ENTRY_TYPE_LABELS[item.type]}）
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function KbPreflightReport({
  preflight,
}: {
  preflight: KnowledgePreflightResponse;
}) {
  const { report, diff, existing } = preflight;
  const counts = report.counts ?? {};
  const coverage = report.codePaths;
  const percent = `${(coverage.ratio * 100).toFixed(1)}%`;
  const skippedReasons = Object.entries(report.skippedByReason ?? {});

  return (
    <section className={styles.card} aria-label="导入预检">
      <div className={styles.sectionHead}>
        <h2 style={{ margin: 0 }}>导入预检</h2>
        <span className={styles.muted}>
          {preflight.name} ·{" "}
          {existing
            ? `v${existing.version} → v${preflight.version}`
            : `v${preflight.version}`}
        </span>
      </div>

      <p>
        将导入 {formatNumber(counts.entries ?? 0)} 条 · 跳过{" "}
        {formatNumber(counts.skipped ?? 0)} 条 · 文件 {counts.files ?? 0} 个
      </p>

      <div className={styles.preflightGrid}>
        <div className={styles.preflightMetric}>
          <span className={styles.preflightValue}>
            {formatTypeSummary(report.typeCounts)}
          </span>
          <span className={styles.muted}>类型分布</span>
        </div>
        <div className={styles.preflightMetric}>
          <span className={styles.preflightValue}>
            {coverage.covered}/{coverage.total}（{percent}）
          </span>
          <span className={styles.muted}>code_paths 覆盖</span>
        </div>
        <div className={styles.preflightMetric}>
          <span className={styles.preflightValue}>
            {formatNumber(report.danglingNeighbors.count)}
          </span>
          <span className={styles.muted}>悬空 neighbors</span>
        </div>
      </div>

      {skippedReasons.length > 0 ? (
        <div className={styles.stack}>
          <h3 style={{ margin: 0 }}>跳过原因</h3>
          <ul className={styles.reasonList}>
            {skippedReasons.map(([reason, total]) => (
              <li key={reason}>
                <code>{reason}</code> · {formatNumber(total)} 条
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {report.danglingNeighbors.items.length > 0 ? (
        <div className={styles.stack}>
          <h3 style={{ margin: 0 }}>悬空引用</h3>
          <ul className={styles.reasonList}>
            {report.danglingNeighbors.items.map((item) => (
              <li key={`${item.code}-${item.neighborCode}`}>
                <code>{item.code}</code> → <code>{item.neighborCode}</code>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className={styles.stack}>
        <h3 style={{ margin: 0 }}>
          {existing ? `与 v${existing.version} 的差异` : "版本差异"}
        </h3>
        {diff === null ? (
          <p className={styles.muted}>首次导入，无可比对版本。</p>
        ) : (
          <>
            <p>
              新增 {formatNumber(diff.counts.added)} · 变更{" "}
              {formatNumber(diff.counts.changed)} · 删除{" "}
              {formatNumber(diff.counts.deleted)}
            </p>
            {diff.counts.added === 0 &&
            diff.counts.changed === 0 &&
            diff.counts.deleted === 0 ? (
              <p className={styles.bannerWarn}>与当前版本无差异。</p>
            ) : (
              <div className={styles.diffGrid}>
                <div className={styles.diffColumn}>
                  <strong>新增 {formatNumber(diff.counts.added)}</strong>
                  <DiffItems items={diff.added} showTypeChange={false} />
                </div>
                <div className={styles.diffColumn}>
                  <strong>变更 {formatNumber(diff.counts.changed)}</strong>
                  <DiffItems items={diff.changed} showTypeChange />
                </div>
                <div className={styles.diffColumn}>
                  <strong>删除 {formatNumber(diff.counts.deleted)}</strong>
                  <DiffItems items={diff.deleted} showTypeChange={false} />
                </div>
              </div>
            )}
            {diff.truncated ? (
              <p className={styles.muted}>列表已截断，数字为全量统计。</p>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
