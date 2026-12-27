//
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');


const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const FETCH_INTERVAL_MS = 120_000;
const MIN_RETRY_MS = 60_000;
const ERROR_BACKOFF_MS = 300_000;
const LOCK_STALE_MS = 60_000;
const CACHE_MAX_AGE_MS = 15 * 60_000;
const CACHE_FILE = 'hud-usage-api.json';
const LOCK_FILE = 'hud-usage-api.lock';
const SNAPSHOT_FILE = 'hud-usage.json';

function configDir(env = process.env) {
  const dir = env.CLAUDE_CONFIG_DIR?.trim();
  return dir ? dir.replace(/\/+$/, '') : path.join(os.homedir(), '.claude');
}

function keychainService(env = process.env) {
  const dir = env.CLAUDE_CONFIG_DIR;
  return dir?.trim()
    ? `Claude Code-credentials-${crypto.createHash('sha256').update(dir).digest('hex').slice(0, 8)}`
    : 'Claude Code-credentials';
}

function userAgent(env = process.env) {
  for (const dir of (env.PATH ?? '').split(':')) {
    try {
      const version = fs.realpathSync(path.join(dir, 'claude')).match(/\/versions\/(?:bundles\/)?(\d+\.\d+\.\d+)/)?.[1];
      if (version) return `claude-code/${version}`;
    } catch {}
  }
  return 'claude-code/2.1.0';
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeIfChanged(file, value) {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  try {
    if (fs.readFileSync(file, 'utf8') === text) return;
  } catch {}
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

function usageWindow(used, resetsAt) {
  const percent = typeof used === 'number' && Number.isFinite(used) ? Math.min(100, Math.max(0, Math.round(used))) : null;
  const reset = typeof resetsAt === 'string' ? Date.parse(resetsAt) : NaN;
  return percent === null || !Number.isFinite(reset) ? null : { used: percent, resets_at: reset };
}

function parseUsageResponse(body) {
  const limits = Array.isArray(body?.limits) ? body.limits : [];
  const all = limits.find((limit) => limit?.kind === 'weekly_all');
  const scoped = [];
  for (const limit of limits) {
    if (limit?.kind !== 'weekly_scoped') continue;
    const label = limit.scope?.model?.display_name?.trim();
    const window = usageWindow(limit.percent, limit.resets_at);
    if (label && window) scoped.push({ label, ...window });
  }
  return {
    weekly: usageWindow(all?.percent, all?.resets_at) ?? usageWindow(body?.seven_day?.utilization, body?.seven_day?.resets_at),
    five_hour: usageWindow(body?.five_hour?.utilization, body?.five_hour?.resets_at),
    scoped,
  };
}

function lockBusy(lock, now) {
  try {
    return now - fs.statSync(lock).mtimeMs < LOCK_STALE_MS;
  } catch {
    return false;
  }
}

async function fetchUsage(env = process.env) {
  const dir = configDir(env);
  const lock = path.join(dir, LOCK_FILE);
  const now = Date.now();
  if (lockBusy(lock, now)) return;
  fs.rmSync(lock, { force: true });
  try {
    fs.writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
  } catch {
    return;
  }
  const cache = readJson(path.join(dir, CACHE_FILE)) ?? {};
  let retryMs = FETCH_INTERVAL_MS;
  try {
    const credentials = JSON.parse(execFileSync('/usr/bin/security', ['find-generic-password', '-s', keychainService(env), '-w'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5_000,
    }));
    const oauth = credentials?.claudeAiOauth;
    if (!oauth?.accessToken || (Number.isFinite(oauth.expiresAt) && oauth.expiresAt <= now)) {
      cache.error = 'token_unavailable';
      retryMs = MIN_RETRY_MS;
    } else {
      const response = await fetch(USAGE_URL, {
        headers: { Authorization: `Bearer ${oauth.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': userAgent(env) },
        signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) {
        Object.assign(cache, parseUsageResponse(await response.json()), { fetched_at: now, error: null });
      } else {
        const retryAfter = Number(response.headers.get('retry-after')) * 1000;
        cache.error = `http_${response.status}`;
        retryMs = response.status === 429 && retryAfter > 0 ? Math.max(retryAfter, MIN_RETRY_MS) : ERROR_BACKOFF_MS;
      }
    }
  } catch {
    cache.error = 'fetch_failed';
    retryMs = ERROR_BACKOFF_MS;
  }
  cache.next_fetch_at = now + retryMs;
  try {
    writeIfChanged(path.join(dir, CACHE_FILE), cache);
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

function refreshInBackground(dir, cache, now, env) {
  if ((cache?.next_fetch_at ?? 0) > now || lockBusy(path.join(dir, LOCK_FILE), now)) return;
  const child = spawn(process.execPath, [__filename, '--fetch'], {
    cwd: dir,
    env,
    detached: true,
    stdio: 'ignore',
  });
  child.on('error', () => {});
  child.unref();
}

function orcaScoped(dir, now) {
  const match = dir.match(/^(.*\/orca)\/claude-profiles\/([0-9a-f-]{36})\/home$/);
  if (!match) return null;
  const readings = readJson(path.join(match[1], 'orca-usage-readings.json'));
  const point = readings?.series?.[`local|claude|${match[2]}|fableWeekly`]?.points?.at(-1);
  if (!Array.isArray(point) || !point.every(Number.isFinite) || point[2] * 1000 <= now) return null;
  return { updatedAt: point[0] * 1000, scoped: [{ label: 'Fable', used: point[1], resets_at: point[2] * 1000 }] };
}


function bridgeUsage({ env = process.env, now = Date.now() } = {}) {
  const dir = configDir(env);
  const cache = readJson(path.join(dir, CACHE_FILE));
  if (process.platform === 'darwin') refreshInBackground(dir, cache, now, env);
  const fresh = cache && now - (cache.fetched_at ?? 0) <= CACHE_MAX_AGE_MS ? cache : null;

  const source = fresh ? { updatedAt: fresh.fetched_at, scoped: fresh.scoped ?? [] } : orcaScoped(dir, now);
  if (source) {
    const scoped = source.scoped
      .filter((window) => window.resets_at > now)
      .map((window) => ({ display_name: window.label, utilization: window.used, resets_at: new Date(window.resets_at).toISOString() }));
    writeIfChanged(path.join(dir, SNAPSHOT_FILE), { updated_at: new Date(source.updatedAt).toISOString(), model_scoped: scoped });
  }
  return fresh;
}

if (require.main === module && process.argv.includes('--fetch') && process.platform === 'darwin') fetchUsage().catch(() => {});
module.exports = { bridgeUsage, parseUsageResponse };
