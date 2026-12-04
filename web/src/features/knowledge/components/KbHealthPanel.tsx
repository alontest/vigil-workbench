import { Spinner } from "../../../components/ui/Loading";
import {
  ENTRY_TYPES,
  ENTRY_TYPE_LABELS,
  type FreshnessState,
} from "../api/types";
import { FRESHNESS_LABELS } from "../format";
import { useKnowledgeHealth } from "../hooks/useKnowledgeHealth";
import styles from "./knowledge.module.css";

const FRESHNESS_ORDER: FreshnessState[] = ["fresh", "stale", "unknown"];

export function KbHealthPanel({ kbId }: { kbId: string }) {
  const healthQuery = useKnowledgeHealth(kbId);

  if (healthQuery.isPending) {
    return (
      <div className={styles.card}>
        <Spinner label="统计健康度" />
      </div>
    );
  }
  if (healthQuery.isError || !healthQuery.data) {
    return (
      <p className={styles.bannerWarning} role="status">
        健康度加载失败，条目浏览不受影响。
      </p>
    );
  }

  const health = healthQuery.data;
  const coveragePercent = Math.round(health.codePathCoverage.ratio * 100);
  const coveredTypes = ENTRY_TYPES.filter(
    (type) => health.typeDistribution[type] > 0,
  );

  return (
    <section
      className={styles.card}
      aria-labelledby="kb-health-title"
      data-testid="kb-health"
    >
      <div className={styles.sectionHead}>
        <h2 id="kb-health-title" className={styles.stepTitle}>
          健康度
        </h2>
        <span className={styles.muted}>共 {health.totalEntries} 条</span>
      </div>
      <div className={styles.healthGrid}>
        <div className={styles.healthBlock}>
          <h3 className={styles.healthBlockTitle}>类型分布</h3>
          {coveredTypes.length === 0 ? (
            <p className={styles.muted}>—</p>
          ) : (
            <ul className={styles.healthRows}>
              {coveredTypes.map((type) => (
                <li key={type} className={styles.healthRow}>
                  <span>{ENTRY_TYPE_LABELS[type]}</span>
                  <span className={styles.healthRowNum}>
                    {health.typeDistribution[type]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={styles.healthBlock}>
          <h3 className={styles.healthBlockTitle}>code_paths 覆盖率</h3>
          <p className={styles.healthFigure}>{coveragePercent}%</p>
          <p className={styles.muted}>
            {health.codePathCoverage.covered} / {health.codePathCoverage.total} 条
          </p>
        </div>
        <div className={styles.healthBlock}>
          <h3 className={styles.healthBlockTitle}>悬空引用</h3>
          <p
            className={
              health.danglingReferences > 0
                ? `${styles.healthFigure} ${styles.healthWarn}`
                : styles.healthFigure
            }
          >
            {health.danglingReferences}
          </p>
          <p className={styles.muted}>指向本库不存在的编号</p>
        </div>
        <div className={styles.healthBlock}>
          <h3 className={styles.healthBlockTitle}>新鲜度分布</h3>
          <ul className={styles.healthRows}>
            {FRESHNESS_ORDER.map((state) => (
              <li key={state} className={styles.healthRow}>
                <span>{FRESHNESS_LABELS[state]}</span>
                <span className={styles.healthRowNum}>
                  {health.freshnessDistribution[state]}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
