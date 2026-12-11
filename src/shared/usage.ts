import type { TokenUsageMetrics } from './types';

function toSafeInt(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

export function normalizeTokenUsage(raw: {
  inputTokens?: unknown;
  outputTokens?: unknown;
  cachedInputTokens?: unknown;
  cacheWriteTokens?: unknown;
  reasoningTokens?: unknown;
  totalTokens?: unknown;
  costUsd?: unknown;
}, format: 'standard' | 'anthropic' = 'standard'): TokenUsageMetrics {
  const outputTokens = toSafeInt(raw.outputTokens);
  const cachedInputTokens = toSafeInt(raw.cachedInputTokens);
  const cacheWriteTokens = toSafeInt(raw.cacheWriteTokens);
  const inputTokens = toSafeInt(raw.inputTokens) + (format === 'anthropic' ? cachedInputTokens + cacheWriteTokens : 0);
  const reasoningTokens = toSafeInt(raw.reasoningTokens);
  const reportedTotal = toSafeInt(raw.totalTokens);
  const computedTotal = Math.max(inputTokens + outputTokens, reportedTotal);
  const rawCost = Number(raw.costUsd);
  const costUsd = Number.isFinite(rawCost) && rawCost >= 0 ? rawCost : null;
  return {
    inputTokens,
    outputTokens,
    cachedInputTokens,
    cacheWriteTokens,
    reasoningTokens,
    totalTokens: computedTotal,
    costUsd,
  };
}

export function hasNonZeroUsage(usage: TokenUsageMetrics | null | undefined): boolean {
  if (!usage) return false;
  return (
    usage.totalTokens > 0 ||
    usage.inputTokens > 0 ||
    usage.outputTokens > 0 ||
    usage.cachedInputTokens > 0 ||
    usage.cacheWriteTokens > 0 ||
    usage.reasoningTokens > 0
  );
}

export function addTokenUsage(a: TokenUsageMetrics, b: TokenUsageMetrics): TokenUsageMetrics {
  const costA = typeof a.costUsd === 'number' && Number.isFinite(a.costUsd) ? a.costUsd : null;
  const costB = typeof b.costUsd === 'number' && Number.isFinite(b.costUsd) ? b.costUsd : null;
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cachedInputTokens: a.cachedInputTokens + b.cachedInputTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    reasoningTokens: a.reasoningTokens + b.reasoningTokens,
    totalTokens: a.totalTokens + b.totalTokens,
    costUsd: costA !== null || costB !== null ? Number(((costA ?? 0) + (costB ?? 0)).toFixed(6)) : null,
  };
}

export function emptyTokenUsage(): TokenUsageMetrics {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    costUsd: null,
  };
}

/**
 * Compact human-readable token formatter using SI suffixes (e.g. 950, 14.2k, 1.35M).
 */
export function formatCompactTokens(tokens: number): string {
  const n = Math.max(0, Math.round(tokens));
  if (n < 1_000) return String(n);
  if (n < 10_000) return `${(n / 1_000).toFixed(2).replace(/\.?0+$/, '')}k`;
  if (n < 1_000_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${(n / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
}

export function formatUsdCost(costUsd: number | null | undefined): string | null {
  if (typeof costUsd !== 'number' || !Number.isFinite(costUsd) || costUsd <= 0) return null;
  if (costUsd < 0.005) return '<$0.01';
  if (costUsd < 1) return `$${costUsd.toFixed(3).replace(/0$/, '')}`;
  return `$${costUsd.toFixed(2)}`;
}

/**
 * Best-effort USD cost estimation per 1M tokens for well-known API models when the
 * provider does not return an authoritative `total_cost_usd`. Returns null for unknown models.
 */
interface ModelRatePerMillion {
  pattern: RegExp;
  input: number;
  cachedInput: number;
  output: number;
}

const MODEL_RATES: readonly ModelRatePerMillion[] = [
  { pattern: /^gpt-5\.4\b/i, input: 2.5, cachedInput: 0.25, output: 15 },
  { pattern: /^gpt-5(\.\d)?-mini\b/i, input: 0.25, cachedInput: 0.025, output: 2 },
  { pattern: /^gpt-5(\.\d)?-nano\b/i, input: 0.05, cachedInput: 0.005, output: 0.4 },
  { pattern: /^gpt-5\b/i, input: 1.25, cachedInput: 0.125, output: 10 },
  { pattern: /^gpt-4\.1-mini\b/i, input: 0.4, cachedInput: 0.1, output: 1.6 },
  { pattern: /^gpt-4\.1-nano\b/i, input: 0.1, cachedInput: 0.025, output: 0.4 },
  { pattern: /^gpt-4\.1\b/i, input: 2, cachedInput: 0.5, output: 8 },
  { pattern: /^gpt-4o-mini\b/i, input: 0.15, cachedInput: 0.075, output: 0.6 },
  { pattern: /^gpt-4o\b/i, input: 2.5, cachedInput: 1.25, output: 10 },
  { pattern: /^o4-mini\b/i, input: 1.1, cachedInput: 0.275, output: 4.4 },
  { pattern: /^o3-mini\b/i, input: 1.1, cachedInput: 0.55, output: 4.4 },
  { pattern: /^o3\b/i, input: 2, cachedInput: 0.5, output: 8 },
  { pattern: /claude-opus-4/i, input: 15, cachedInput: 1.5, output: 75 },
  { pattern: /claude-sonnet-4|claude-3-7-sonnet|claude-3-5-sonnet/i, input: 3, cachedInput: 0.3, output: 15 },
  { pattern: /claude-haiku-4|claude-3-5-haiku/i, input: 0.8, cachedInput: 0.08, output: 4 },
  { pattern: /gemini-2\.5-pro|gemini-3.*pro/i, input: 1.25, cachedInput: 0.31, output: 10 },
  { pattern: /gemini-2\.5-flash|gemini-3.*flash/i, input: 0.3, cachedInput: 0.075, output: 2.5 },
  { pattern: /deepseek-reasoner|deepseek-r1/i, input: 0.55, cachedInput: 0.14, output: 2.19 },
  { pattern: /deepseek-chat|deepseek-v3/i, input: 0.27, cachedInput: 0.07, output: 1.1 },
];

export function estimateUsageCostUsd(model: string, usage: TokenUsageMetrics): number | null {
  if (typeof usage.costUsd === 'number' && Number.isFinite(usage.costUsd) && usage.costUsd > 0) {
    return usage.costUsd;
  }
  const normalized = (model || '').trim().split(/\s*·\s*/)[0]?.replace(/^models\//, '') ?? '';
  if (!normalized) return null;
  const rate = MODEL_RATES.find((r) => r.pattern.test(normalized));
  if (!rate) return null;
  const cached = Math.min(usage.cachedInputTokens, usage.inputTokens);
  const billableInput = Math.max(0, usage.inputTokens - cached - usage.cacheWriteTokens);
  const cost =
    (billableInput * rate.input +
      cached * rate.cachedInput +
      usage.cacheWriteTokens * rate.input * 1.25 +
      usage.outputTokens * rate.output) /
    1_000_000;
  return Number.isFinite(cost) && cost > 0 ? Number(cost.toFixed(6)) : null;
}
