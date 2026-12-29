import React from 'react';
import type { AgentProvider } from '../../shared/types';
import { useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';

export type AvatarStatusTone =
  | 'listening'
  | 'working'
  | 'detached'
  | 'idle'
  | 'approval'
  | 'error'
  | 'none';

interface BrandSpec {
  file: string;
  darkFile?: string;
  /** Monochrome mask icon that should adapt to current text color (light/dark) */
  template?: boolean;
}

const BRAND_RULES: Array<{ test: RegExp; spec: BrandSpec }> = [
  { test: /\b(antigravity|agy)\b/i, spec: { file: 'antigravity' } },
  { test: /\b(codex|openai|chatgpt|gpt)\b/i, spec: { file: 'chatgpt', template: true } },
  { test: /\b(claude|anthropic)\b/i, spec: { file: 'claude' } },
  { test: /\b(qoder|qodercli)\b/i, spec: { file: 'qoder', darkFile: 'qoder-dark' } },
  { test: /\b(codebuddy|codebody)\b/i, spec: { file: 'codebuddy' } },
  { test: /\b(workbuddy)\b/i, spec: { file: 'workbuddy' } },
  { test: /\b(cursor)\b/i, spec: { file: 'cursor', template: true } },
  { test: /\b(trae)\b/i, spec: { file: 'trae', template: true } },
  { test: /\b(kimi)\b/i, spec: { file: 'kimi', template: true } },
  { test: /\b(qwen)\b/i, spec: { file: 'qwen' } },
  { test: /\b(opencode)\b/i, spec: { file: 'opencode', darkFile: 'opencode-dark' } },
  { test: /\b(copilot)\b/i, spec: { file: 'copilot', template: true } },
  { test: /\b(deepseek|dsh)\b/i, spec: { file: 'deepseek' } },
  { test: /\b(grok)\b/i, spec: { file: 'grok', template: true } },
  { test: /\b(devin|windsurf)\b/i, spec: { file: 'devin' } },
  { test: /\b(goose)\b/i, spec: { file: 'goose', template: true } },
  { test: /\b(pi|omp)\b/i, spec: { file: 'pi', template: true } },
  { test: /\b(kilo|kilocode)\b/i, spec: { file: 'kilocode', template: true } },
  { test: /\b(zcode)\b/i, spec: { file: 'zcode', template: true } },
  { test: /\b(cline)\b/i, spec: { file: 'cline', template: true } },
  { test: /\b(roo)\b/i, spec: { file: 'roo-code', template: true } },
  { test: /\b(minimax|mcode)\b/i, spec: { file: 'minimax' } },
  { test: /\b(glm)\b/i, spec: { file: 'glm' } },
  { test: /\b(gemini)\b/i, spec: { file: 'antigravity' } },
];

export function resolveAgentBrand(input: {
  name?: string;
  id?: string;
  provider?: AgentProvider | string;
  command?: string;
}): BrandSpec | null {
  const haystack = [input.id, input.name, input.command].filter(Boolean).join(' ');
  for (const rule of BRAND_RULES) {
    if (rule.test.test(haystack)) {
      return rule.spec;
    }
  }
  // Provider fallback when user renamed the agent (e.g. "架构师" running codex_cli)
  if (
    input.provider === 'codex_app_server' ||
    input.provider === 'codex_cli' ||
    input.provider === 'openai_api'
  ) {
    return { file: 'chatgpt', template: true };
  }
  if (input.provider === 'antigravity_cli' || input.provider === 'gemini_api') {
    return { file: 'antigravity' };
  }
  if (input.provider === 'claude_cli') {
    return { file: 'claude' };
  }
  if (input.provider === 'deepseek_cli') {
    return { file: 'deepseek' };
  }
  return null;
}

export const AgentAvatar: React.FC<{
  name: string;
  id?: string;
  provider?: AgentProvider | string;
  command?: string;
  color?: string;
  size?: number;
  dark?: boolean;
  status?: AvatarStatusTone;
  dimmed?: boolean;
  /** Suppress animated working pulse when the parent row already renders `OneLightDot`. */
  quiet?: boolean;
  ringClass?: string;
}> = ({
  name,
  id,
  provider,
  command,
  color,
  size = 20,
  dark = false,
  status = 'none',
  dimmed = false,
  quiet = false,
  ringClass = 'ring-[var(--ag-surface)]',
}) => {
  const { t } = useT(chatMessages);
  const brand = resolveAgentBrand({ name, id, provider, command });
  const file = brand ? (dark && brand.darkFile ? brand.darkFile : brand.file) : null;
  const src = file ? `./agent-icons/${file}.png` : null;
  const iconPx = Math.round(size * 0.78);

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center rounded-md transition-opacity duration-200 ${
        dimmed ? 'opacity-65' : ''
      }`}
      style={{ width: size, height: size }}
    >
      {brand && src ? (
        brand.template ? (
          <span
            role="img"
            aria-label={name}
            style={{
              display: 'inline-block',
              width: iconPx,
              height: iconPx,
              backgroundColor: 'var(--ag-text)',
              maskImage: `url("${src}")`,
              WebkitMaskImage: `url("${src}")`,
              maskPosition: 'center',
              maskRepeat: 'no-repeat',
              maskSize: 'contain',
            }}
          />
        ) : (
          <img
            src={src}
            alt={name}
            width={iconPx}
            height={iconPx}
            draggable={false}
            className="select-none object-contain"
            style={{ width: iconPx, height: iconPx }}
          />
        )
      ) : (
        <span
          aria-hidden="true"
          className={`flex h-full w-full items-center justify-center rounded-md text-[10px] font-semibold ${
            color ? 'text-white' : 'bg-[var(--ag-text-secondary)] text-[var(--ag-canvas)]'
          }`}
          style={color ? { backgroundColor: color } : undefined}
        >
          {Array.from(name.trim())[0] || '·'}
        </span>
      )}

      {status === 'working' && (
        quiet ? (
          <span
            title={t('avatarStatusWorking')}
            className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-[var(--ag-highlight-dot)] ring-[1.5px] ${ringClass}`}
          />
        ) : (
          <span
            title={t('avatarStatusWorking')}
            className={`absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5 items-center justify-center rounded-full bg-[var(--ag-surface)] ring-1 ${ringClass}`}
          >
            <span className="ukihashi-one-light" />
          </span>
        )
      )}

      {status === 'listening' && (
        <span
          title={t('avatarStatusListening')}
          className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-[1.5px] ${ringClass}`}
        />
      )}

      {status === 'detached' && (
        <span
          title={t('avatarStatusDetached')}
          className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border-[1.5px] border-[var(--ag-text-muted)] bg-[var(--ag-surface)] ring-1 ${ringClass}`}
        />
      )}

      {status === 'approval' && (
        <span
          title={t('avatarStatusApproval')}
          className={`absolute -bottom-0.5 -right-0.5 flex h-2 w-2 items-center justify-center rounded-full bg-[var(--ag-text)] ring-[1.5px] ${ringClass}`}
        >
          <span className="ukihashi-ping-soft absolute inset-0 rounded-full bg-[var(--ag-text)]/55" />
        </span>
      )}

      {status === 'error' && (
        <span
          title={t('avatarStatusError')}
          className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-red-500 ring-[1.5px] ${ringClass}`}
        />
      )}
    </span>
  );
};
