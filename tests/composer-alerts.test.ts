import { NativeAccessPicker } from '../src/renderer/components/NativeAccessPicker';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ChatPane } from '../src/renderer/components/ChatPane';
import { Sidebar } from '../src/renderer/components/Sidebar';
import { I18nProvider } from '../src/renderer/i18n';
import type { AgentProfile, ApprovalRequest, Room } from '../src/shared/types';

const room = { id: 'room', name: 'Project', mode: 'peer' } as Room;
const codex = {
  id: 'codex', name: 'Codex', provider: 'codex_app_server', status: 'thinking',
} as AgentProfile;

describe('approval and member controls', () => {
  it('keeps managed and native prompts together above the message field', () => {
    const pane = createElement(ChatPane, {
      room, agents: [codex], messages: [], streamingByAgent: {},
      pendingApprovals: [{
        id: 'request', actionType: 'acp_tool', agentId: codex.id, agentName: codex.name,
        riskLevel: 'high', command: 'npm run build',
      } as ApprovalRequest],
      agentActivities: [{
        roomId: room.id, agentId: 'external', agentName: 'Claude', source: 'gui',
        phase: 'waiting_permission', updatedAt: new Date().toISOString(),
        detail: null, toolName: null, attentionPrompt: 'Read project files',
      }],
      onSendMessage: vi.fn(), onQuickApprove: vi.fn(), onQuickReject: vi.fn(),
      onJumpToApprovals: vi.fn(), onFocusNativeApp: vi.fn(),
    });
    const html = renderToStaticMarkup(createElement(I18nProvider, { initialPreference: 'en-US', children: pane }));
    const [above, stack] = html.split('data-chat-composer-stack');
    expect(above).not.toContain('npm run build');
    const [alerts, field] = stack.split('data-drop-zone="composer"');
    expect(field).toContain('<textarea');
    expect(alerts.match(/role="alert"/g)).toHaveLength(2);
    expect(alerts).toContain('Native approval request from Codex');
    expect(alerts).toContain('npm run build');
    expect(alerts).toContain('Read project files');
    expect(alerts).not.toContain('>high<');
    expect(alerts).toContain('Approve');
    expect(alerts).toContain('Reject');
  });

  it('shows the busy member menu without a separate stop button', () => {
    const sidebar = createElement(Sidebar, {
      rooms: [room], activeRoom: room, agents: [codex], serverUrl: '',
      onStopAgent: vi.fn(), onSelectRoom: vi.fn(), onOpenCreateRoom: vi.fn(),
      onDeleteRoom: vi.fn(), onOpenAgentModal: vi.fn(), onWakeAgent: vi.fn(),
      onOpenSettings: vi.fn(), onOpenJoinRemote: vi.fn(),
    });
    const html = renderToStaticMarkup(createElement(I18nProvider, { initialPreference: 'en-US', children: sidebar }));
    expect(html).toContain('More actions for Codex');
    expect(html).not.toContain('Stop Codex');
    expect(html).not.toContain('lucide-square');
  });
});

it('only exposes native CLI access when the member supports it', () => {
  const render = (agent: AgentProfile) => renderToStaticMarkup(createElement(I18nProvider, {
    initialPreference: 'en-US', children: createElement(NativeAccessPicker, { agent }),
  }));
  for (const provider of ['codex_cli', 'codex_app_server'] as const) {
    const html = render({ ...codex, provider, sessionId: 'old' });
    expect(html.match(/<option /g)).toHaveLength(3);
    expect(html).not.toMatch(/Inherit session|Native default|lucide-shield|optgroup/);
    expect(html).toContain('Workspace write');
    expect(html).toContain('Read only');
    expect(html).toContain('Full access');
  }
  expect(render(codex)).toContain('CLI permissions for Codex');
  expect(render({ ...codex, provider: 'mcp_external' })).toBe('');
  expect(render({ ...codex, isRemote: true })).toBe('');
  expect(render({ ...codex, args: ['custom'] })).toBe('');
});
