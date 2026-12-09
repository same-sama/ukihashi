import type { ResolvedLocale } from './i18n';
import type { AgentProfile, ApiDefaults, ModelSelection } from './types';

export const EFFORT_LABELS_BY_LOCALE: Record<ResolvedLocale, Record<string, string>> = {
  'zh-CN': {
    minimal: '最低',
    low: '低',
    medium: '中',
    high: '高',
    xhigh: '超高',
    max: '最大',
    ultra: '极限',
  },
  'en-US': {
    minimal: 'Minimal',
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    xhigh: 'Extra high',
    max: 'Max',
    ultra: 'Ultra',
  },
  'ja-JP': {
    minimal: '最低',
    low: '低',
    medium: '中',
    high: '高',
    xhigh: '最高',
    max: '最大',
    ultra: '極限',
  },
};

const CLI_DEFAULT_LABEL: Record<ResolvedLocale, string> = {
  'zh-CN': 'CLI 默认',
  'en-US': 'CLI default',
  'ja-JP': 'CLI デフォルト',
};

export const EFFORT_LABELS: Record<string, string> = EFFORT_LABELS_BY_LOCALE['zh-CN'];

export function formatEffortLabel(
  effort?: string | null,
  locale: ResolvedLocale = 'zh-CN'
): string {
  const key = effort?.trim();
  if (!key) return '';
  return EFFORT_LABELS_BY_LOCALE[locale]?.[key] ?? EFFORT_LABELS[key] ?? key;
}

export function supportsCodexSelection(agent: Pick<AgentProfile, 'provider' | 'args'>): boolean {
  return (
    agent.provider === 'codex_app_server' ||
    (agent.provider === 'codex_cli' && agent.args.length === 0)
  );
}

export function supportsApiModelSelection(agent: Pick<AgentProfile, 'provider'>): boolean {
  return agent.provider === 'gemini_api' || agent.provider === 'openai_api';
}

export function effectiveApiModel(
  agent: Pick<AgentProfile, 'provider' | 'model'>,
  apiDefaults?: ApiDefaults | null
): string {
  if (agent.model?.trim()) return agent.model.trim();
  if (agent.provider === 'gemini_api') {
    return apiDefaults?.geminiModel?.trim() || 'gemini-2.5-pro';
  }
  if (agent.provider === 'openai_api') {
    return apiDefaults?.openaiModel?.trim() || 'gpt-4.1';
  }
  return '';
}

export function formatSelectionLabel(
  selection?: Partial<ModelSelection> | null,
  locale: ResolvedLocale = 'zh-CN'
): string {
  if (!selection) return '';
  const model = selection.model?.trim() || '';
  const effort = formatEffortLabel(selection.effort, locale);
  return [model, effort].filter(Boolean).join(' · ');
}

export function formatStoredModelLabel(
  raw?: string | null,
  locale: ResolvedLocale = 'zh-CN'
): string {
  const text = raw?.trim();
  if (!text) return '';
  const labels = EFFORT_LABELS_BY_LOCALE[locale] ?? EFFORT_LABELS;
  return text
    .split(' · ')
    .map((part) => {
      const trimmed = part.trim();
      return labels[trimmed] ?? trimmed;
    })
    .join(' · ');
}

export function modelRequestLabel(
  agent?: Pick<AgentProfile, 'provider' | 'args' | 'model' | 'effort'> | null,
  apiDefaults?: ApiDefaults | null,
  locale: ResolvedLocale = 'zh-CN'
): string {
  if (!agent) return '';
  if (supportsCodexSelection(agent)) {
    return [agent.model?.trim() || CLI_DEFAULT_LABEL[locale], agent.effort?.trim()]
      .filter(Boolean)
      .join(' · ');
  }
  if (supportsApiModelSelection(agent)) {
    return effectiveApiModel(agent, apiDefaults);
  }
  return '';
}

export function requestedModel(
  agent: Pick<AgentProfile, 'provider' | 'args' | 'model' | 'effort'>,
  apiDefaults?: ApiDefaults | null
): ModelSelection | undefined {
  if (supportsCodexSelection(agent)) {
    return { model: agent.model?.trim() || '', effort: agent.effort?.trim() || undefined };
  }
  if (supportsApiModelSelection(agent)) {
    return { model: effectiveApiModel(agent, apiDefaults) };
  }
  return undefined;
}
