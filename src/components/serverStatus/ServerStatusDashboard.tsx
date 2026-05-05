import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconInfo, IconRefreshCw, IconSidebarSystem, IconTimer } from '@/components/ui/icons';
import { useInterval } from '@/hooks/useInterval';
import { serverStatusApi } from '@/services/api';
import { useAuthStore } from '@/stores';
import {
  formatBytes,
  formatDuration,
  getMetricTone,
  type MetricTone,
  type NormalizedServerStatus,
  type ServerStatusResource,
} from '@/utils/serverStatus';
import styles from '@/pages/DashboardPage.module.scss';

const REFRESH_INTERVAL_MS = 10_000;

function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '--';
  return `${Number.isInteger(value) ? value.toFixed(0) : value.toFixed(1)}%`;
}

function formatUpdatedAt(value: string | null, fallback: Date | null, language: string): string {
  const date = value ? new Date(value) : fallback;
  if (!date || Number.isNaN(date.getTime())) return '--';
  return date.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function getToneClass(tone: MetricTone): string {
  switch (tone) {
    case 'danger':
      return styles.metricDanger;
    case 'warning':
      return styles.metricWarning;
    case 'muted':
      return styles.metricMuted;
    default:
      return styles.metricNormal;
  }
}

interface MetricCardProps {
  title: string;
  value: string;
  percent?: number | null;
  tone?: MetricTone;
  icon: ReactNode;
  details: Array<{ label: string; value: string }>;
}

function MetricCard({ title, value, percent, tone = 'normal', icon, details }: MetricCardProps) {
  const normalizedPercent = percent === null || percent === undefined ? 0 : Math.max(0, Math.min(100, percent));
  const style = { '--metric-percent': `${normalizedPercent}%` } as CSSProperties;

  return (
    <div className={`${styles.serverMetricCard} ${getToneClass(tone)}`}>
      <div className={styles.serverMetricTop}>
        <span className={styles.serverMetricIcon}>{icon}</span>
        <span className={styles.serverMetricTitle}>{title}</span>
      </div>
      <div className={styles.serverMetricBody}>
        <div className={styles.serverMetricRing} style={style}>
          <span>{value}</span>
        </div>
        <div className={styles.serverMetricDetails}>
          {details.map((detail) => (
            <div key={detail.label} className={styles.serverMetricDetail}>
              <span>{detail.label}</span>
              <strong>{detail.value}</strong>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function buildResourceDetails(
  resource: ServerStatusResource,
  labels: { used: string; total: string; free: string }
) {
  return [
    { label: labels.used, value: formatBytes(resource.usedBytes) },
    { label: labels.total, value: formatBytes(resource.totalBytes) },
    { label: labels.free, value: formatBytes(resource.freeBytes) },
  ];
}

export function ServerStatusDashboard() {
  const { t, i18n } = useTranslation();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const [status, setStatus] = useState<NormalizedServerStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [lastFetchedAt, setLastFetchedAt] = useState<Date | null>(null);

  const fetchStatus = useCallback(async () => {
    if (connectionStatus !== 'connected') {
      setStatus(null);
      setError(null);
      setUnsupported(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await serverStatusApi.getStatus();
      setStatus(data);
      setUnsupported(false);
      setLastFetchedAt(new Date());
    } catch (err: unknown) {
      const apiError = err as { status?: number; message?: string };
      if (apiError.status === 404 || apiError.status === 405) {
        setUnsupported(true);
        setStatus(null);
        return;
      }
      setError(apiError.message || t('server_status.load_failed'));
    } finally {
      setLoading(false);
    }
  }, [connectionStatus, t]);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  useInterval(
    () => {
      void fetchStatus();
    },
    connectionStatus === 'connected' ? REFRESH_INTERVAL_MS : null
  );

  const isDisconnected = connectionStatus !== 'connected';
  const memoryDetails = status
    ? buildResourceDetails(status.memory, {
        used: t('server_status.used'),
        total: t('server_status.total'),
        free: t('server_status.free'),
      })
    : [];
  const diskDetails = status?.disk
    ? buildResourceDetails(status.disk, {
        used: t('server_status.used'),
        total: t('server_status.total'),
        free: t('server_status.free'),
      })
    : [];
  const cpuLoad = status?.cpu.loadAverage.length
    ? status.cpu.loadAverage.map((item) => item.toFixed(2)).join(' / ')
    : '--';

  return (
    <section className={styles.serverStatusSection}>
      <div className={styles.sectionHeader}>
        <div>
          <h2 className={styles.sectionHeading}>{t('server_status.title')}</h2>
          <p className={styles.sectionSubheading}>{t('server_status.subtitle')}</p>
        </div>
        <div className={styles.serverStatusActions}>
          <span className={styles.serverStatusUpdated}>
            {t('server_status.updated_at', {
              time: formatUpdatedAt(status?.updatedAt ?? null, lastFetchedAt, i18n.language),
            })}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void fetchStatus()}
            loading={loading}
            disabled={isDisconnected}
          >
            <IconRefreshCw size={15} />
            {t('common.refresh')}
          </Button>
        </div>
      </div>

      {isDisconnected ? (
        <div className={styles.serverStatusNotice}>
          <IconInfo size={18} />
          <span>{t('server_status.connection_required')}</span>
        </div>
      ) : unsupported ? (
        <div className={styles.serverStatusNotice}>
          <IconInfo size={18} />
          <span>{t('server_status.unsupported')}</span>
        </div>
      ) : error ? (
        <div className={`${styles.serverStatusNotice} ${styles.serverStatusNoticeError}`}>
          <IconInfo size={18} />
          <span>{error}</span>
        </div>
      ) : (
        <div className={styles.serverStatusGrid} aria-busy={loading}>
          <MetricCard
            title={t('server_status.cpu')}
            value={formatPercent(status?.cpu.usagePercent)}
            percent={status?.cpu.usagePercent}
            tone={getMetricTone(status?.cpu.usagePercent)}
            icon={<IconSidebarSystem size={20} />}
            details={[
              { label: t('server_status.cores'), value: status?.cpu.cores?.toString() ?? '--' },
              { label: t('server_status.load_average'), value: cpuLoad },
            ]}
          />
          <MetricCard
            title={t('server_status.memory')}
            value={formatPercent(status?.memory.usagePercent)}
            percent={status?.memory.usagePercent}
            tone={getMetricTone(status?.memory.usagePercent)}
            icon={<IconSidebarSystem size={20} />}
            details={memoryDetails}
          />
          {status?.disk && (
            <MetricCard
              title={t('server_status.disk')}
              value={formatPercent(status.disk.usagePercent)}
              percent={status.disk.usagePercent}
              tone={getMetricTone(status.disk.usagePercent)}
              icon={<IconSidebarSystem size={20} />}
              details={diskDetails}
            />
          )}
          <div className={styles.serverInfoCard}>
            <div className={styles.serverMetricTop}>
              <span className={styles.serverMetricIcon}>
                <IconTimer size={20} />
              </span>
              <span className={styles.serverMetricTitle}>{t('server_status.runtime')}</span>
            </div>
            <div className={styles.serverInfoRows}>
              <div>
                <span>{t('server_status.uptime')}</span>
                <strong>{formatDuration(status?.uptimeSeconds)}</strong>
              </div>
              <div>
                <span>{t('server_status.hostname')}</span>
                <strong>{status?.hostname ?? '--'}</strong>
              </div>
              <div>
                <span>{t('server_status.platform')}</span>
                <strong>{[status?.os, status?.arch].filter(Boolean).join(' / ') || '--'}</strong>
              </div>
              <div>
                <span>{t('server_status.goroutines')}</span>
                <strong>{status?.process?.goroutines ?? status?.process?.threads ?? '--'}</strong>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
