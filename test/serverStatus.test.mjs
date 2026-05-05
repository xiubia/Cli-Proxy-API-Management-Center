import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import ts from 'typescript';

async function importTsModule(sourcePath) {
  const absoluteSource = resolve(sourcePath);
  const source = await readFile(absoluteSource, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      verbatimModuleSyntax: true,
    },
  }).outputText;
  const outputPath = resolve(
    'node_modules/.tmp/tests',
    absoluteSource.replace(/[:\\/]/g, '_').replace(/\.ts$/, '.mjs')
  );

  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, compiled, 'utf8');
  return import(`${pathToFileURL(outputPath).href}?t=${Date.now()}`);
}

const {
  formatBytes,
  formatDuration,
  getMetricTone,
  normalizeServerStatus,
} = await importTsModule('src/utils/serverStatus.ts');

test('normalizes nested CPU and memory metrics', () => {
  const status = normalizeServerStatus({
    cpu: {
      usage_percent: 38.4,
      cores: 8,
      load_average: [0.35, 0.42, 0.5],
    },
    memory: {
      total_bytes: 16 * 1024 * 1024 * 1024,
      used_bytes: 10 * 1024 * 1024 * 1024,
      free_bytes: 6 * 1024 * 1024 * 1024,
    },
    uptime_seconds: 3661,
    updated_at: '2026-05-05T08:00:00Z',
  });

  assert.equal(status.cpu.usagePercent, 38.4);
  assert.equal(status.cpu.cores, 8);
  assert.deepEqual(status.cpu.loadAverage, [0.35, 0.42, 0.5]);
  assert.equal(status.memory.usagePercent, 62.5);
  assert.equal(status.memory.totalBytes, 16 * 1024 * 1024 * 1024);
  assert.equal(status.uptimeSeconds, 3661);
  assert.equal(status.updatedAt, '2026-05-05T08:00:00Z');
});

test('normalizes flat payload aliases', () => {
  const status = normalizeServerStatus({
    cpu_percent: 82,
    cpu_cores: 12,
    memory_total: 1000,
    memory_used: 750,
    disk_total: 2000,
    disk_used: 500,
    goroutines: 24,
  });

  assert.equal(status.cpu.usagePercent, 82);
  assert.equal(status.cpu.cores, 12);
  assert.equal(status.memory.usagePercent, 75);
  assert.equal(status.disk?.usagePercent, 25);
  assert.equal(status.process?.goroutines, 24);
});

test('formats bytes, duration, and utilization tone', () => {
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5 MB');
  assert.equal(formatDuration(3661), '1h 1m');
  assert.equal(getMetricTone(91), 'danger');
  assert.equal(getMetricTone(76), 'warning');
  assert.equal(getMetricTone(30), 'normal');
});
