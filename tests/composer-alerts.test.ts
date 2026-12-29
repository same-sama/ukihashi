// @vitest-environment jsdom
import { NativeAccessPicker } from '../src/renderer/components/NativeAccessPicker';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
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
  it('keeps managed and native prompts together above the message field with <=1 primary CTA', () => {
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
    // Enforce <= 1 primary CTA across stacked alerts + composer dock
    expect((stack.match(/ukihashi-btn-primary/g) ?? []).length).toBeLessThanOrEqual(1);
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

it('only exposes native CLI access when the member supports it and opens a Tahoe popover', async () => {
  const renderStatic = (agent: AgentProfile) => renderToStaticMarkup(createElement(I18nProvider, {
    initialPreference: 'en-US', children: createElement(NativeAccessPicker, { agent }),
  }));

  expect(renderStatic(codex)).toContain('CLI permissions for Codex');
  expect(renderStatic(codex)).not.toContain('<select');
  expect(renderStatic({ ...codex, provider: 'mcp_external' })).toBe('');
  expect(renderStatic({ ...codex, isRemote: true })).toBe('');
  expect(renderStatic({ ...codex, args: ['custom'] })).toBe('');

  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ukihashi', {
    readNativeAccess: vi.fn().mockResolvedValue('workspace-write'),
    setNativeAccess: vi.fn().mockResolvedValue(undefined),
  });

  try {
    for (const provider of ['codex_cli', 'codex_app_server'] as const) {
      const container = document.body.appendChild(document.createElement('div'));
      const root = createRoot(container);
      await act(async () => {
        root.render(
          createElement(I18nProvider, {
            initialPreference: 'en-US',
            children: createElement(NativeAccessPicker, {
              agent: { ...codex, provider, sessionId: 'old' },
            }),
          })
        );
      });

      const trigger = container.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]')!;
      expect(trigger).toBeTruthy();
      expect(container.querySelector('select')).toBeNull();

      await act(async () => {
        trigger.click();
      });

      const options = container.querySelectorAll('[role="option"]');
      expect(options).toHaveLength(3);
      const text = container.textContent ?? '';
      expect(text).not.toMatch(/Inherit session|Native default/);
      expect(text).toContain('Workspace write');
      expect(text).toContain('Read only');
      expect(text).toContain('Full access');
      expect(text).toContain('Write inside project only');

      // Escape closes the popover cleanly
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });
      expect(container.querySelector('[role="listbox"]')).toBeNull();

      act(() => root.unmount());
      container.remove();
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
