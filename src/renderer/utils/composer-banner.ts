import { translateFrom, type ResolvedLocale } from '../../shared/i18n';
import type {
  AgentProfile,
  DecisionGatePayload,
  Message,
  NativeLeadTakeoverState,
  Room,
} from '../../shared/types';
import { appMessages } from '../i18n/messages/app';

export type ComposerBannerState =
  | {
      kind: 'folded_worker_gate';
      firstGateMsg: Message;
      gateAuthor: string;
      extraCount: number;
      tooltip: string;
      leadAgentName: string | null;
    }
  | {
      kind: 'visible_decision_gate';
      text: string;
      tooltip: string;
      targetMsgId: number;
      visibleCount: number;
      foldedExtraCount: number;
    }
  | {
      kind: 'paused_reason';
      gateReason: string;
      text: string;
      requestedBy: string;
      leadAgentName: string | null;
    }
  | {
      kind: 'offline_listeners';
      namesText: string;
      count: number;
    };

export interface SelectComposerBannerInput {
  room: Room | null;
  agents: AgentProfile[];
  messages: Message[];
  replyTo: number | null;
  isPureLeadMode: boolean;
  pendingWorkerGates: Message[];
  visibleOfflineAgents: AgentProfile[];
  nativeTakeover?: NativeLeadTakeoverState | null;
  locale?: ResolvedLocale;
}

/**
 * Selects AT MOST ONE banner to display above the chat composer, strictly by priority:
 *   1. Pending decision gates (folded legacy worker gate OR visible decision gate — never duplicated)
 *   2. Other `paused` reasons (need_user / turn_limit / circuit_broken / manual pause)
 *   3. Offline MCP listener notice (only when no higher-priority status is shown)
 */
export function selectComposerBanner(
  input: SelectComposerBannerInput
): ComposerBannerState | null {
  const {
    room,
    agents,
    messages,
    replyTo,
    isPureLeadMode,
    pendingWorkerGates,
    visibleOfflineAgents,
    nativeTakeover = null,
    locale = 'zh-CN',
  } = input;

  if (!room) return null;

  const leadAgent =
    room.mode === 'coordinator'
      ? (agents.find((a) => a.id === room.leadAgentId) ??
          agents.find((a) => a.role === 'lead') ??
          null)
      : null;

  const pendingGateMsgs = messages.filter((m) => {
    const g = m.metadata?.decisionGate as DecisionGatePayload | undefined;
    return g?.status === 'pending';
  });

  const foldedWorkerGates = isPureLeadMode ? pendingWorkerGates : [];
  const foldedWorkerGateIds = new Set(foldedWorkerGates.map((m) => m.id));
  const visiblePendingGates = pendingGateMsgs.filter((m) => !foldedWorkerGateIds.has(m.id));

  // Priority 1a: Visible pending decision gate(s) in the active chat view
  if (visiblePendingGates.length > 0) {
    const explicitReplyGate =
      replyTo !== null ? (visiblePendingGates.find((m) => m.id === replyTo) ?? null) : null;
    const focusMsg = explicitReplyGate ?? visiblePendingGates[0];
    const focusGate = focusMsg.metadata?.decisionGate as DecisionGatePayload | undefined;
    const singleFocus = Boolean(explicitReplyGate || visiblePendingGates.length === 1);
    const extraCount = foldedWorkerGates.length;
    const text = singleFocus
      ? extraCount > 0
        ? translateFrom(appMessages, locale, 'bannerVisibleGateSingleExtra', { extra: extraCount })
        : translateFrom(appMessages, locale, 'bannerVisibleGateSingle')
      : extraCount > 0
        ? translateFrom(appMessages, locale, 'bannerVisibleGateMultiExtra', {
            count: visiblePendingGates.length,
            extra: extraCount,
          })
        : translateFrom(appMessages, locale, 'bannerVisibleGateMulti', {
            count: visiblePendingGates.length,
          });

    return {
      kind: 'visible_decision_gate',
      text,
      tooltip:
        focusGate?.question?.trim() ||
        translateFrom(appMessages, locale, 'bannerVisibleGateTooltipFallback'),
      targetMsgId: focusMsg.id,
      visibleCount: visiblePendingGates.length,
      foldedExtraCount: foldedWorkerGates.length,
    };
  }

  // Priority 1b: All pending gates are folded legacy worker gates (e.g. hidden in pure Lead view)
  if (foldedWorkerGates.length > 0) {
    const firstGateMsg = foldedWorkerGates[0];
    const firstGate = firstGateMsg.metadata?.decisionGate as DecisionGatePayload | undefined;
    return {
      kind: 'folded_worker_gate',
      firstGateMsg,
      gateAuthor: firstGateMsg.author,
      extraCount: foldedWorkerGates.length - 1,
      tooltip:
        firstGate?.question?.trim() ||
        translateFrom(appMessages, locale, 'bannerWorkerGateTooltipFallback', {
          author: firstGateMsg.author,
        }),
      leadAgentName: leadAgent?.name ?? null,
    };
  }

  // Priority 2: Other paused room reasons (without active decision gate card)
  if (room.status === 'paused') {
    const lastGateMsg = [...messages]
      .reverse()
      .find((m) => m.authorType === 'system' && typeof m.metadata?.gateReason === 'string');
    const gateReason = String(lastGateMsg?.metadata?.gateReason || '');
    const requestedBy = String(
      lastGateMsg?.metadata?.requestedBy ||
        translateFrom(appMessages, locale, 'bannerMemberFallback')
    );
    const text =
      gateReason === 'need_user'
        ? translateFrom(appMessages, locale, 'bannerPausedNeedUser', { name: requestedBy })
        : gateReason === 'turn_limit'
          ? translateFrom(appMessages, locale, 'bannerPausedTurnLimit', { max: room.maxAutoTurns })
          : gateReason === 'circuit_broken'
            ? translateFrom(appMessages, locale, 'bannerPausedCircuitBroken')
            : translateFrom(appMessages, locale, 'bannerPausedManual');

    return {
      kind: 'paused_reason',
      gateReason,
      text,
      requestedBy,
      leadAgentName: leadAgent?.name ?? null,
    };
  }

  // Priority 3: Offline external MCP listener notice (suppressed during active native GUI takeover
  // because the dedicated animated takeover dock already replaces the composer and tracks the Lead)
  if (room.status !== 'stopped' && !nativeTakeover?.active && visibleOfflineAgents.length > 0) {
    const sep = translateFrom(appMessages, locale, 'listSeparator');
    return {
      kind: 'offline_listeners',
      namesText: visibleOfflineAgents.map((a) => `@${a.name}`).join(sep),
      count: visibleOfflineAgents.length,
    };
  }

  return null;
}
