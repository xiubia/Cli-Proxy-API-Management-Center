import type { CredentialInfo } from '@/types/sourceInfo';
import type { SourceInfoMap } from '@/utils/sourceResolver';
import { resolveSourceDisplay } from '@/utils/sourceResolver';
import { parseTimestampMs } from '@/utils/timestamp';
import {
  extractLatencyMs,
  extractTotalTokens,
  formatDurationMs,
  normalizeAuthIndex,
  type UsageDetail,
  type UsageThinking,
} from '@/utils/usage';

export const ALL_FILTER = '__all__';
export const REQUEST_EVENT_ROW_HEIGHT = 52;
export const REQUEST_EVENT_LIST_MAX_HEIGHT = 416;

export type RequestEventRow = {
  id: string;
  timestamp: string;
  timestampMs: number;
  timestampLabel: string;
  model: string;
  sourceKey: string;
  sourceRaw: string;
  source: string;
  sourceType: string;
  authIndex: string;
  failed: boolean;
  latencyMs: number | null;
  latencyLabel: string;
  thinking: UsageThinking | null;
  thinkingLabel: string;
  inputTokens: number;
  inputTokensLabel: string;
  outputTokens: number;
  outputTokensLabel: string;
  reasoningTokens: number;
  reasoningTokensLabel: string;
  cachedTokens: number;
  cachedTokensLabel: string;
  totalTokens: number;
  totalTokensLabel: string;
};

export type RequestEventFilterOption = {
  value: string;
  label: string;
};

const toNonNegativeNumber = (value: unknown): number => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 0;
  }
  return parsed;
};

const normalizeThinkingText = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  return value.trim();
};

export const formatThinkingLabel = (thinking: UsageThinking | null): string => {
  if (!thinking) return '-';

  const intensity = normalizeThinkingText(thinking.intensity);
  const level = normalizeThinkingText(thinking.level);
  const mode = normalizeThinkingText(thinking.mode);
  const budget =
    typeof thinking.budget === 'number' && Number.isFinite(thinking.budget)
      ? thinking.budget
      : null;
  const label = intensity || level || (budget !== null ? String(budget) : mode);
  const budgetLabel = budget !== null ? budget.toLocaleString() : null;

  if (!label) return '-';
  if (budgetLabel !== null && label === String(budget)) {
    return budgetLabel;
  }
  if (mode === 'budget' && budget !== null && budget > 0) {
    return `${label} (${budgetLabel})`;
  }
  if (budget === -1 && label !== 'auto') {
    return `${label} (-1)`;
  }
  return label;
};

const formatTimestampLabel = (timestampMs: number, timestamp: string, locale: string): string => {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return timestamp || '-';
  }

  try {
    return new Date(timestampMs).toLocaleString(locale);
  } catch {
    return timestamp || '-';
  }
};

export const buildRequestEventRows = ({
  details,
  locale,
  sourceInfoMap,
  authFileMap,
}: {
  details: UsageDetail[];
  locale: string;
  sourceInfoMap: SourceInfoMap;
  authFileMap: Map<string, CredentialInfo>;
}): RequestEventRow[] => {
  const sourceLabelKeyMap = new Map<string, Set<string>>();

  const baseRows = details.map((detail, index) => {
    const timestamp = detail.timestamp;
    const timestampMs =
      typeof detail.__timestampMs === 'number' && detail.__timestampMs > 0
        ? detail.__timestampMs
        : parseTimestampMs(timestamp);
    const sourceRaw = String(detail.source ?? '').trim();
    const authIndexRaw = detail.auth_index as unknown;
    const authIndex =
      authIndexRaw === null || authIndexRaw === undefined || authIndexRaw === ''
        ? '-'
        : String(authIndexRaw);
    const sourceInfo = resolveSourceDisplay(sourceRaw, authIndexRaw, sourceInfoMap, authFileMap);
    const source = sourceInfo.displayName;
    const sourceKey = sourceInfo.identityKey ?? `source:${sourceRaw || source}`;
    const sourceType = sourceInfo.type;
    const model = String(detail.__modelName ?? '').trim() || '-';
    const inputTokens = toNonNegativeNumber(detail.tokens?.input_tokens);
    const outputTokens = toNonNegativeNumber(detail.tokens?.output_tokens);
    const reasoningTokens = toNonNegativeNumber(detail.tokens?.reasoning_tokens);
    const cachedTokens = Math.max(
      toNonNegativeNumber(detail.tokens?.cached_tokens),
      toNonNegativeNumber(detail.tokens?.cache_tokens)
    );
    const totalTokens = Math.max(
      toNonNegativeNumber(detail.tokens?.total_tokens),
      extractTotalTokens(detail)
    );
    const latencyMs = extractLatencyMs(detail);
    const thinking = detail.thinking ?? null;

    const sourceKeys = sourceLabelKeyMap.get(source) ?? new Set<string>();
    sourceKeys.add(sourceKey);
    sourceLabelKeyMap.set(source, sourceKeys);

    return {
      id: `${timestamp}-${model}-${sourceKey}-${authIndex}-${index}`,
      timestamp,
      timestampMs: Number.isNaN(timestampMs) ? 0 : timestampMs,
      timestampLabel: formatTimestampLabel(timestampMs, timestamp, locale),
      model,
      sourceKey,
      sourceRaw: sourceRaw || '-',
      source,
      sourceType,
      authIndex,
      failed: detail.failed === true,
      latencyMs,
      latencyLabel: formatDurationMs(latencyMs),
      thinking,
      thinkingLabel: formatThinkingLabel(thinking),
      inputTokens,
      inputTokensLabel: inputTokens.toLocaleString(),
      outputTokens,
      outputTokensLabel: outputTokens.toLocaleString(),
      reasoningTokens,
      reasoningTokensLabel: reasoningTokens.toLocaleString(),
      cachedTokens,
      cachedTokensLabel: cachedTokens.toLocaleString(),
      totalTokens,
      totalTokensLabel: totalTokens.toLocaleString(),
    };
  });

  const buildDisambiguatedSourceLabel = (row: RequestEventRow) => {
    const labelKeyCount = sourceLabelKeyMap.get(row.source)?.size ?? 0;
    if (labelKeyCount <= 1) {
      return row.source;
    }

    if (row.authIndex !== '-') {
      return `${row.source} · ${row.authIndex}`;
    }

    if (row.sourceRaw !== '-' && row.sourceRaw !== row.source) {
      return `${row.source} · ${row.sourceRaw}`;
    }

    if (row.sourceType) {
      return `${row.source} · ${row.sourceType}`;
    }

    return `${row.source} · ${row.sourceKey}`;
  };

  return baseRows
    .map((row) => ({
      ...row,
      source: buildDisambiguatedSourceLabel(row),
    }))
    .sort((a, b) => b.timestampMs - a.timestampMs);
};

export const buildRequestEventModelOptions = (
  rows: RequestEventRow[],
  allLabel: string
): RequestEventFilterOption[] => [
  { value: ALL_FILTER, label: allLabel },
  ...Array.from(new Set(rows.map((row) => row.model))).map((model) => ({
    value: model,
    label: model,
  })),
];

export const buildRequestEventSourceOptions = (
  rows: RequestEventRow[],
  allLabel: string
): RequestEventFilterOption[] => {
  const optionMap = new Map<string, string>();

  rows.forEach((row) => {
    if (!optionMap.has(row.sourceKey)) {
      optionMap.set(row.sourceKey, row.source);
    }
  });

  return [
    { value: ALL_FILTER, label: allLabel },
    ...Array.from(optionMap.entries()).map(([value, label]) => ({
      value,
      label,
    })),
  ];
};

export const buildRequestEventAuthIndexOptions = (
  rows: RequestEventRow[],
  allLabel: string
): RequestEventFilterOption[] => [
  { value: ALL_FILTER, label: allLabel },
  ...Array.from(new Set(rows.map((row) => row.authIndex))).map((authIndex) => ({
    value: authIndex,
    label: authIndex,
  })),
];

export const filterRequestEventRows = ({
  rows,
  modelFilter,
  sourceFilter,
  authIndexFilter,
}: {
  rows: RequestEventRow[];
  modelFilter: string;
  sourceFilter: string;
  authIndexFilter: string;
}): RequestEventRow[] =>
  rows.filter((row) => {
    const modelMatched = modelFilter === ALL_FILTER || row.model === modelFilter;
    const sourceMatched = sourceFilter === ALL_FILTER || row.sourceKey === sourceFilter;
    const authIndexMatched = authIndexFilter === ALL_FILTER || row.authIndex === authIndexFilter;
    return modelMatched && sourceMatched && authIndexMatched;
  });

export const buildThinkingTitle = (
  thinking: UsageThinking | null,
  labels: {
    mode: string;
    level: string;
    budget: string;
  }
): string | undefined => {
  if (!thinking) return undefined;

  return [
    thinking.mode ? `${labels.mode}: ${thinking.mode}` : '',
    thinking.level ? `${labels.level}: ${thinking.level}` : '',
    typeof thinking.budget === 'number'
      ? `${labels.budget}: ${thinking.budget.toLocaleString()}`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
};

export const normalizeRequestEventFilter = (
  value: string,
  optionValues: Set<string>
): string => (optionValues.has(value) ? value : ALL_FILTER);

export const resolveAuthIndexKey = (value: unknown): string =>
  normalizeAuthIndex(value) ?? '-';
