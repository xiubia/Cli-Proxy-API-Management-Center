import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { List, type RowComponentProps } from 'react-window';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Select';
import { authFilesApi } from '@/services/api/authFiles';
import type {
  GeminiKeyConfig,
  OpenAIProviderConfig,
  ProviderKeyConfig,
} from '@/types';
import type { AuthFileItem } from '@/types/authFile';
import type { CredentialInfo } from '@/types/sourceInfo';
import {
  ALL_FILTER,
  buildRequestEventAuthIndexOptions,
  buildRequestEventModelOptions,
  buildRequestEventRows,
  buildRequestEventSourceOptions,
  buildThinkingTitle,
  filterRequestEventRows,
  normalizeRequestEventFilter,
  REQUEST_EVENT_LIST_MAX_HEIGHT,
  REQUEST_EVENT_ROW_HEIGHT,
  type RequestEventRow,
} from '@/components/usage/requestEventRows';
import { buildSourceInfoMap } from '@/utils/sourceResolver';
import { LATENCY_SOURCE_FIELD, type UsageDetail } from '@/utils/usage';
import { downloadBlob } from '@/utils/download';
import styles from '@/pages/UsagePage.module.scss';

type RequestEventsRowListProps = {
  rows: RequestEventRow[];
  hasLatencyData: boolean;
  gridClassName: string;
  successLabel: string;
  failureLabel: string;
  thinkingModeLabel: string;
  thinkingLevelLabel: string;
  thinkingBudgetLabel: string;
};

const encodeCsv = (value: string | number): string => {
  const text = String(value ?? '');
  const trimmedLeft = text.replace(/^\s+/, '');
  const safeText = trimmedLeft && /^[=+\-@]/.test(trimmedLeft) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
};

const RequestEventsVirtualRow = ({
  index,
  style,
  rows,
  hasLatencyData,
  gridClassName,
  successLabel,
  failureLabel,
  thinkingModeLabel,
  thinkingLevelLabel,
  thinkingBudgetLabel,
}: RowComponentProps<RequestEventsRowListProps>) => {
  const row = rows[index];
  const rowStyle: CSSProperties = {
    ...style,
    width: '100%',
  };

  return (
    <div
      style={rowStyle}
      className={`${gridClassName} ${styles.requestEventsTableBody} ${styles.requestEventsTableRow}`}
      role="row"
    >
      <div title={row.timestamp} className={styles.requestEventsTimestamp} role="cell">
        {row.timestampLabel}
      </div>
      <div className={styles.modelCell} role="cell">
        {row.model}
      </div>
      <div className={styles.requestEventsSourceCell} title={row.source} role="cell">
        <span>{row.source}</span>
        {row.sourceType && <span className={styles.credentialType}>{row.sourceType}</span>}
      </div>
      <div className={styles.requestEventsAuthIndex} title={row.authIndex} role="cell">
        {row.authIndex}
      </div>
      <div role="cell">
        <span
          className={
            row.failed ? styles.requestEventsResultFailed : styles.requestEventsResultSuccess
          }
        >
          {row.failed ? failureLabel : successLabel}
        </span>
      </div>
      {hasLatencyData && (
        <div className={styles.durationCell} role="cell">
          {row.latencyLabel}
        </div>
      )}
      <div role="cell">
        <span
          className={
            row.thinking ? styles.requestEventsThinkingBadge : styles.requestEventsThinkingEmpty
          }
          title={buildThinkingTitle(row.thinking, {
            mode: thinkingModeLabel,
            level: thinkingLevelLabel,
            budget: thinkingBudgetLabel,
          })}
        >
          {row.thinkingLabel}
        </span>
      </div>
      <div role="cell">{row.inputTokensLabel}</div>
      <div role="cell">{row.outputTokensLabel}</div>
      <div role="cell">{row.reasoningTokensLabel}</div>
      <div role="cell">{row.cachedTokensLabel}</div>
      <div role="cell">{row.totalTokensLabel}</div>
    </div>
  );
};

export interface RequestEventsDetailsCardProps {
  details: UsageDetail[];
  loading: boolean;
  geminiKeys: GeminiKeyConfig[];
  claudeConfigs: ProviderKeyConfig[];
  codexConfigs: ProviderKeyConfig[];
  vertexConfigs: ProviderKeyConfig[];
  openaiProviders: OpenAIProviderConfig[];
}

export function RequestEventsDetailsCard({
  details,
  loading,
  geminiKeys,
  claudeConfigs,
  codexConfigs,
  vertexConfigs,
  openaiProviders,
}: RequestEventsDetailsCardProps) {
  const { t, i18n } = useTranslation();
  const latencyHint = t('usage_stats.latency_unit_hint', {
    field: LATENCY_SOURCE_FIELD,
    unit: t('usage_stats.duration_unit_ms'),
  });

  const [modelFilter, setModelFilter] = useState(ALL_FILTER);
  const [sourceFilter, setSourceFilter] = useState(ALL_FILTER);
  const [authIndexFilter, setAuthIndexFilter] = useState(ALL_FILTER);
  const [authFileMap, setAuthFileMap] = useState<Map<string, CredentialInfo>>(new Map());

  useEffect(() => {
    let cancelled = false;
    authFilesApi
      .list()
      .then((res) => {
        if (cancelled) return;
        const files = Array.isArray(res) ? res : (res as { files?: AuthFileItem[] })?.files;
        if (!Array.isArray(files)) return;
        const map = new Map<string, CredentialInfo>();
        files.forEach((file) => {
          const key =
            typeof file['auth_index'] === 'number' || typeof file['auth_index'] === 'string'
              ? String(file['auth_index'])
              : file.authIndex?.trim();
          if (!key) return;
          map.set(key, {
            name: file.name || key,
            type: (file.type || file.provider || '').toString(),
          });
        });
        setAuthFileMap(map);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const sourceInfoMap = useMemo(
    () =>
      buildSourceInfoMap({
        geminiApiKeys: geminiKeys,
        claudeApiKeys: claudeConfigs,
        codexApiKeys: codexConfigs,
        vertexApiKeys: vertexConfigs,
        openaiCompatibility: openaiProviders,
      }),
    [claudeConfigs, codexConfigs, geminiKeys, openaiProviders, vertexConfigs]
  );

  const rows = useMemo(
    () =>
      buildRequestEventRows({
        details,
        locale: i18n.language,
        sourceInfoMap,
        authFileMap,
      }),
    [authFileMap, details, i18n.language, sourceInfoMap]
  );

  const hasLatencyData = useMemo(() => rows.some((row) => row.latencyMs !== null), [rows]);
  const allFilterLabel = t('usage_stats.filter_all');

  const modelOptions = useMemo(
    () => buildRequestEventModelOptions(rows, allFilterLabel),
    [allFilterLabel, rows]
  );
  const sourceOptions = useMemo(
    () => buildRequestEventSourceOptions(rows, allFilterLabel),
    [allFilterLabel, rows]
  );
  const authIndexOptions = useMemo(
    () => buildRequestEventAuthIndexOptions(rows, allFilterLabel),
    [allFilterLabel, rows]
  );

  const modelOptionSet = useMemo(
    () => new Set(modelOptions.map((option) => option.value)),
    [modelOptions]
  );
  const sourceOptionSet = useMemo(
    () => new Set(sourceOptions.map((option) => option.value)),
    [sourceOptions]
  );
  const authIndexOptionSet = useMemo(
    () => new Set(authIndexOptions.map((option) => option.value)),
    [authIndexOptions]
  );

  const effectiveModelFilter = normalizeRequestEventFilter(modelFilter, modelOptionSet);
  const effectiveSourceFilter = normalizeRequestEventFilter(sourceFilter, sourceOptionSet);
  const effectiveAuthIndexFilter = normalizeRequestEventFilter(
    authIndexFilter,
    authIndexOptionSet
  );

  const filteredRows = useMemo(
    () =>
      filterRequestEventRows({
        rows,
        modelFilter: effectiveModelFilter,
        sourceFilter: effectiveSourceFilter,
        authIndexFilter: effectiveAuthIndexFilter,
      }),
    [effectiveAuthIndexFilter, effectiveModelFilter, effectiveSourceFilter, rows]
  );
  const requestEventsGridClassName = hasLatencyData
    ? `${styles.requestEventsTableGrid} ${styles.requestEventsTableGridWithLatency}`
    : `${styles.requestEventsTableGrid} ${styles.requestEventsTableGridWithoutLatency}`;

  const listHeight = useMemo(
    () =>
      Math.min(
        Math.max(filteredRows.length, 1) * REQUEST_EVENT_ROW_HEIGHT,
        REQUEST_EVENT_LIST_MAX_HEIGHT
      ),
    [filteredRows.length]
  );

  const rowProps = useMemo<RequestEventsRowListProps>(
    () => ({
      rows: filteredRows,
      hasLatencyData,
      gridClassName: requestEventsGridClassName,
      successLabel: t('stats.success'),
      failureLabel: t('stats.failure'),
      thinkingModeLabel: t('usage_stats.thinking_mode'),
      thinkingLevelLabel: t('usage_stats.thinking_level'),
      thinkingBudgetLabel: t('usage_stats.thinking_budget'),
    }),
    [filteredRows, hasLatencyData, requestEventsGridClassName, t]
  );

  const hasActiveFilters =
    effectiveModelFilter !== ALL_FILTER ||
    effectiveSourceFilter !== ALL_FILTER ||
    effectiveAuthIndexFilter !== ALL_FILTER;

  const handleClearFilters = () => {
    setModelFilter(ALL_FILTER);
    setSourceFilter(ALL_FILTER);
    setAuthIndexFilter(ALL_FILTER);
  };

  const handleExportCsv = () => {
    if (!filteredRows.length) return;

    const csvHeader = [
      'timestamp',
      'model',
      'source',
      'source_raw',
      'auth_index',
      'result',
      ...(hasLatencyData ? ['latency_ms'] : []),
      'thinking_intensity',
      'thinking_mode',
      'thinking_level',
      'thinking_budget',
      'input_tokens',
      'output_tokens',
      'reasoning_tokens',
      'cached_tokens',
      'total_tokens',
    ];

    const csvRows = filteredRows.map((row) =>
      [
        row.timestamp,
        row.model,
        row.source,
        row.sourceRaw,
        row.authIndex,
        row.failed ? 'failed' : 'success',
        ...(hasLatencyData ? [row.latencyMs ?? ''] : []),
        row.thinking?.intensity ?? '',
        row.thinking?.mode ?? '',
        row.thinking?.level ?? '',
        row.thinking?.budget ?? '',
        row.inputTokens,
        row.outputTokens,
        row.reasoningTokens,
        row.cachedTokens,
        row.totalTokens,
      ]
        .map((value) => encodeCsv(value))
        .join(',')
    );

    const content = [csvHeader.join(','), ...csvRows].join('\n');
    const fileTime = new Date().toISOString().replace(/[:.]/g, '-');
    downloadBlob({
      filename: `usage-events-${fileTime}.csv`,
      blob: new Blob([content], { type: 'text/csv;charset=utf-8' }),
    });
  };

  const handleExportJson = () => {
    if (!filteredRows.length) return;

    const payload = filteredRows.map((row) => ({
      timestamp: row.timestamp,
      model: row.model,
      source: row.source,
      source_raw: row.sourceRaw,
      auth_index: row.authIndex,
      failed: row.failed,
      ...(hasLatencyData && row.latencyMs !== null ? { latency_ms: row.latencyMs } : {}),
      ...(row.thinking ? { thinking: row.thinking } : {}),
      tokens: {
        input_tokens: row.inputTokens,
        output_tokens: row.outputTokens,
        reasoning_tokens: row.reasoningTokens,
        cached_tokens: row.cachedTokens,
        total_tokens: row.totalTokens,
      },
    }));

    const content = JSON.stringify(payload, null, 2);
    const fileTime = new Date().toISOString().replace(/[:.]/g, '-');
    downloadBlob({
      filename: `usage-events-${fileTime}.json`,
      blob: new Blob([content], { type: 'application/json;charset=utf-8' }),
    });
  };

  return (
    <Card
      title={t('usage_stats.request_events_title')}
      extra={
        <div className={styles.requestEventsActions}>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleClearFilters}
            disabled={!hasActiveFilters}
          >
            {t('usage_stats.clear_filters')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleExportCsv}
            disabled={filteredRows.length === 0}
          >
            {t('usage_stats.export_csv')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleExportJson}
            disabled={filteredRows.length === 0}
          >
            {t('usage_stats.export_json')}
          </Button>
        </div>
      }
    >
      <div className={styles.requestEventsToolbar}>
        <div className={styles.requestEventsFilterItem}>
          <span className={styles.requestEventsFilterLabel}>
            {t('usage_stats.request_events_filter_model')}
          </span>
          <Select
            value={effectiveModelFilter}
            options={modelOptions}
            onChange={setModelFilter}
            className={styles.requestEventsSelect}
            ariaLabel={t('usage_stats.request_events_filter_model')}
            fullWidth={false}
          />
        </div>
        <div className={styles.requestEventsFilterItem}>
          <span className={styles.requestEventsFilterLabel}>
            {t('usage_stats.request_events_filter_source')}
          </span>
          <Select
            value={effectiveSourceFilter}
            options={sourceOptions}
            onChange={setSourceFilter}
            className={styles.requestEventsSelect}
            ariaLabel={t('usage_stats.request_events_filter_source')}
            fullWidth={false}
          />
        </div>
        <div className={styles.requestEventsFilterItem}>
          <span className={styles.requestEventsFilterLabel}>
            {t('usage_stats.request_events_filter_auth_index')}
          </span>
          <Select
            value={effectiveAuthIndexFilter}
            options={authIndexOptions}
            onChange={setAuthIndexFilter}
            className={styles.requestEventsSelect}
            ariaLabel={t('usage_stats.request_events_filter_auth_index')}
            fullWidth={false}
          />
        </div>
      </div>

      {loading && rows.length === 0 ? (
        <div className={styles.hint}>{t('common.loading')}</div>
      ) : rows.length === 0 ? (
        <EmptyState
          title={t('usage_stats.request_events_empty_title')}
          description={t('usage_stats.request_events_empty_desc')}
        />
      ) : filteredRows.length === 0 ? (
        <EmptyState
          title={t('usage_stats.request_events_no_result_title')}
          description={t('usage_stats.request_events_no_result_desc')}
        />
      ) : (
        <>
          <div className={styles.requestEventsMeta}>
            <span>{t('usage_stats.request_events_count', { count: filteredRows.length })}</span>
            {hasLatencyData && <span className={styles.requestEventsLimitHint}>{latencyHint}</span>}
          </div>

          <div className={styles.requestEventsTableWrapper}>
            <div className={styles.requestEventsTableInner} role="table">
              <div
                className={`${requestEventsGridClassName} ${styles.requestEventsTableHeader}`}
                role="row"
              >
                <div role="columnheader">{t('usage_stats.request_events_timestamp')}</div>
                <div role="columnheader">{t('usage_stats.model_name')}</div>
                <div role="columnheader">{t('usage_stats.request_events_source')}</div>
                <div role="columnheader">{t('usage_stats.request_events_auth_index')}</div>
                <div role="columnheader">{t('usage_stats.request_events_result')}</div>
                {hasLatencyData && (
                  <div role="columnheader" title={latencyHint}>
                    {t('usage_stats.time')}
                  </div>
                )}
                <div role="columnheader">{t('usage_stats.thinking_intensity')}</div>
                <div role="columnheader">{t('usage_stats.input_tokens')}</div>
                <div role="columnheader">{t('usage_stats.output_tokens')}</div>
                <div role="columnheader">{t('usage_stats.reasoning_tokens')}</div>
                <div role="columnheader">{t('usage_stats.cached_tokens')}</div>
                <div role="columnheader">{t('usage_stats.total_tokens')}</div>
              </div>

              <List
                className={styles.requestEventsVirtualList}
                rowComponent={RequestEventsVirtualRow}
                rowCount={filteredRows.length}
                rowHeight={REQUEST_EVENT_ROW_HEIGHT}
                rowProps={rowProps}
                overscanCount={8}
                style={{ height: listHeight }}
              />
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
