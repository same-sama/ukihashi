import type { AgentProfile, AgentProvider } from './types';

const codex = ['read-only', 'workspace-write', 'danger-full-access'] as const;
const presets = {
  codex_app_server: codex,
  codex_cli: codex,
  claude_cli: ['manual', 'plan', 'acceptEdits', 'auto', 'dontAsk', 'bypassPermissions'],
  deepseek_cli: ['workspace-write', 'danger-full-access'],
  antigravity_cli: ['sandbox', 'turbo'],
} as const;

export type NativeAccess = 'default' | typeof presets[keyof typeof presets][number];
export function nativeOptions(agent: Pick<AgentProfile, 'provider' | 'args' | 'isRemote' | 'existingSession'>): readonly NativeAccess[] {
  if (agent.isRemote || agent.existingSession || agent.args?.length) return [];
  return Object.hasOwn(presets, agent.provider) ? presets[agent.provider as keyof typeof presets] : [];
}

export function isFullAccess(value?: NativeAccess | null): boolean {
  return value === 'danger-full-access' || value === 'bypassPermissions' || value === 'turbo';
}

export function codexPermissions(access?: NativeAccess | null) {
  if (!access || !codex.some(v => v === access)) return {};
  return { sandbox: access, approvalPolicy: isFullAccess(access) ? 'never' : 'on-request' };
}

export function nativeFlags(provider: AgentProvider, access?: NativeAccess | null): string[] {
  if (!access || !nativeOptions({ provider, args: [] }).includes(access)) return [];
  switch (provider) {
    case 'codex_cli':
      // exec is noninteractive. Use global flags before exec, including on resume.
      return ['--sandbox', access, '--ask-for-approval', 'never'];
    case 'claude_cli':
    case 'deepseek_cli':
      return ['--permission-mode', access];
    case 'antigravity_cli':
      return [access === 'turbo' ? '--dangerously-skip-permissions' : '--sandbox'];
    default: return [];
  }
}
