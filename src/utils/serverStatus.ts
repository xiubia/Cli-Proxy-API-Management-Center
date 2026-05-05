export type MetricTone = 'normal' | 'warning' | 'danger' | 'muted';

export interface ServerStatusResource {
  usagePercent: number | null;
  totalBytes?: number | null;
  usedBytes?: number | null;
  freeBytes?: number | null;
}

export interface ServerStatusCpu {
  usagePercent: number | null;
  cores: number | null;
  loadAverage: number[];
}

export interface NormalizedServerStatus {
  cpu: ServerStatusCpu;
  memory: ServerStatusResource;
  disk?: ServerStatusResource;
  process?: {
    goroutines?: number | null;
    threads?: number | null;
  };
  uptimeSeconds: number | null;
  updatedAt: string | null;
  hostname: string | null;
  os: string | null;
  arch: string | null;
}

type UnknownRecord = Record<string, unknown>;

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

function isRecord(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function toStringValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function readNumber(record: UnknownRecord | null, keys: string[]): number | null {
  if (!record) return null;
  for (const key of keys) {
    const value = toNumber(record[key]);
    if (value !== null) return value;
  }
  return null;
}

function readString(record: UnknownRecord | null, keys: string[]): string | null {
  if (!record) return null;
  for (const key of keys) {
    const value = toStringValue(record[key]);
    if (value !== null) return value;
  }
  return null;
}

function readNumberArray(record: UnknownRecord | null, keys: string[]): number[] {
  if (!record) return [];
  for (const key of keys) {
    const value = record[key];
    if (!Array.isArray(value)) continue;
    return value.map(toNumber).filter((item): item is number => item !== null);
  }
  return [];
}

function normalizePercent(value: number | null): number | null {
  if (value === null) return null;
  return Math.max(0, Math.min(100, Number(value.toFixed(2))));
}

function calculatePercent(usedBytes: number | null, totalBytes: number | null): number | null {
  if (usedBytes === null || totalBytes === null || totalBytes <= 0) return null;
  return normalizePercent((usedBytes / totalBytes) * 100);
}

function normalizeResource(
  root: UnknownRecord,
  nested: UnknownRecord | null,
  prefix: string
): ServerStatusResource {
  const totalBytes = readNumber(nested, ['totalBytes', 'total_bytes', 'total']) ??
    readNumber(root, [`${prefix}TotalBytes`, `${prefix}_total_bytes`, `${prefix}_total`]);
  const freeBytes = readNumber(nested, ['freeBytes', 'free_bytes', 'free', 'available']) ??
    readNumber(root, [`${prefix}FreeBytes`, `${prefix}_free_bytes`, `${prefix}_free`]);
  const usedBytes = readNumber(nested, ['usedBytes', 'used_bytes', 'used']) ??
    readNumber(root, [`${prefix}UsedBytes`, `${prefix}_used_bytes`, `${prefix}_used`]) ??
    (totalBytes !== null && freeBytes !== null ? totalBytes - freeBytes : null);
  const usagePercent =
    normalizePercent(
      readNumber(nested, ['usagePercent', 'usage_percent', 'usedPercent', 'used_percent', 'percent'])
    ) ??
    normalizePercent(
      readNumber(root, [
        `${prefix}UsagePercent`,
        `${prefix}_usage_percent`,
        `${prefix}Percent`,
        `${prefix}_percent`,
      ])
    ) ??
    calculatePercent(usedBytes, totalBytes);

  return {
    usagePercent,
    totalBytes,
    usedBytes,
    freeBytes,
  };
}

export function normalizeServerStatus(payload: unknown): NormalizedServerStatus {
  const root = isRecord(payload) ? payload : {};
  const cpu = isRecord(root.cpu) ? root.cpu : null;
  const memory = isRecord(root.memory) ? root.memory : null;
  const disk = isRecord(root.disk) ? root.disk : null;
  const process = isRecord(root.process) ? root.process : null;

  return {
    cpu: {
      usagePercent:
        normalizePercent(readNumber(cpu, ['usagePercent', 'usage_percent', 'percent'])) ??
        normalizePercent(readNumber(root, ['cpuUsagePercent', 'cpu_usage_percent', 'cpuPercent', 'cpu_percent'])),
      cores:
        readNumber(cpu, ['cores', 'cpuCores', 'cpu_cores']) ??
        readNumber(root, ['cpuCores', 'cpu_cores', 'cores']),
      loadAverage: readNumberArray(cpu, ['loadAverage', 'load_average', 'loadavg']),
    },
    memory: normalizeResource(root, memory, 'memory'),
    disk: disk || readNumber(root, ['disk_total', 'diskTotal', 'disk_used', 'diskUsed']) !== null
      ? normalizeResource(root, disk, 'disk')
      : undefined,
    process: {
      goroutines:
        readNumber(process, ['goroutines', 'goRoutines']) ??
        readNumber(root, ['goroutines', 'goRoutines']),
      threads: readNumber(process, ['threads']) ?? readNumber(root, ['threads']),
    },
    uptimeSeconds:
      readNumber(root, ['uptimeSeconds', 'uptime_seconds', 'uptime']) ??
      readNumber(process, ['uptimeSeconds', 'uptime_seconds', 'uptime']),
    updatedAt:
      readString(root, ['updatedAt', 'updated_at', 'timestamp', 'time']) ??
      readString(process, ['updatedAt', 'updated_at']),
    hostname: readString(root, ['hostname', 'host']) ?? readString(process, ['hostname', 'host']),
    os: readString(root, ['os', 'platform']) ?? readString(process, ['os', 'platform']),
    arch: readString(root, ['arch', 'architecture']) ?? readString(process, ['arch', 'architecture']),
  };
}

export function formatBytes(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '--';
  if (value <= 0) return '0 B';

  let unitIndex = 0;
  let size = value;
  while (size >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }

  const formatted = size >= 10 || Number.isInteger(size) ? size.toFixed(0) : size.toFixed(1);
  return `${formatted} ${BYTE_UNITS[unitIndex]}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '--';
  }

  const totalMinutes = Math.floor(seconds / 60);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function getMetricTone(percent: number | null | undefined): MetricTone {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return 'muted';
  if (percent >= 90) return 'danger';
  if (percent >= 75) return 'warning';
  return 'normal';
}
