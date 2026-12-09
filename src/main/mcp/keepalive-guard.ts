export interface ClientKeepaliveProfile {
  clientId: string;
  /** Recommended per-call MCP hold window in seconds (0 = unlimited silent hold via bridge) */
  recommendedHoldSec: number;
  /** Whether the client has a strict built-in single tool-call timeout that favors chunked returns */
  strictToolTimeout: boolean;
  /** Recommended Stop-Hook reactive wait window in seconds (0 = unsupported/disabled) */
  stopHookWaitSec: number;
  /** Hook execution timeout written to client config (always > stopHookWaitSec) */
  stopHookTimeoutSec: number;
}

const DEFAULT_STOP_HOOK_WAIT_SEC = 240;
const DEFAULT_STOP_HOOK_TIMEOUT_SEC = 270;

export function getClientKeepaliveProfile(clientId: string): ClientKeepaliveProfile {
  const id = clientId.trim().toLowerCase();
  if (id === 'antigravity') {
    return {
      clientId: id,
      recommendedHoldSec: 45,
      strictToolTimeout: true,
      stopHookWaitSec: 0,
      stopHookTimeoutSec: 5,
    };
  }
  if (id === 'codex') {
    return {
      clientId: id,
      recommendedHoldSec: 0,
      strictToolTimeout: false,
      stopHookWaitSec: DEFAULT_STOP_HOOK_WAIT_SEC,
      stopHookTimeoutSec: DEFAULT_STOP_HOOK_TIMEOUT_SEC,
    };
  }
  if (id === 'qoder' || id === 'qoder-cn') {
    return {
      clientId: id,
      recommendedHoldSec: 0,
      strictToolTimeout: false,
      stopHookWaitSec: DEFAULT_STOP_HOOK_WAIT_SEC,
      stopHookTimeoutSec: DEFAULT_STOP_HOOK_TIMEOUT_SEC,
    };
  }
  return {
    clientId: id || 'unknown',
    recommendedHoldSec: 0,
    strictToolTimeout: false,
    stopHookWaitSec: DEFAULT_STOP_HOOK_WAIT_SEC,
    stopHookTimeoutSec: DEFAULT_STOP_HOOK_TIMEOUT_SEC,
  };
}

interface RenewalState {
  consecutiveRenewals: number;
  windowStartedAt: number;
  lastRenewalAt: number;
}

export type RenewalDecision =
  | {
      allowed: true;
      attempt: number;
      maxRenewals: number;
      elapsedSec: number;
      maxTotalWaitSec: number;
      prompt: string;
    }
  | {
      allowed: false;
      reason: 'disabled' | 'no_busy_teammate' | 'max_renewals' | 'max_duration';
      attempt: number;
      maxRenewals: number;
      elapsedSec: number;
      maxTotalWaitSec: number;
    };

/**
 * Unified server-side renewal budget & offline alert deduplicator for external GUI MCP agents.
 * Prevents runaway empty turns / token burn while keeping legitimate multi-minute waits alive.
 */
export class KeepaliveRenewalTracker {
  private readonly renewals = new Map<string, RenewalState>();
  private readonly offlineNoticeAt = new Map<string, number>();

  private key(roomId: string, agentId: string): string {
    return `${roomId}:${agentId}`;
  }

  reset(roomId: string, agentId: string): void {
    this.renewals.delete(this.key(roomId, agentId));
  }

  getState(roomId: string, agentId: string): RenewalState | null {
    return this.renewals.get(this.key(roomId, agentId)) ?? null;
  }

  /**
   * Checks whether an external agent whose wait cycle just elapsed should be asked to renew waiting.
   * Only allows renewal when another collaborator is actively working AND both renewal count
   * and total elapsed wait duration remain under configured limits.
   */
  tryConsumeRenewal(
    roomId: string,
    agentId: string,
    params: {
      hasBusyTeammate: boolean;
      maxRenewals: number;
      maxTotalWaitSec: number;
      waitedSec?: number;
      nowMs?: number;
    }
  ): RenewalDecision {
    const nowMs = params.nowMs ?? Date.now();
    const maxRenewals = Math.max(0, Math.floor(params.maxRenewals));
    const maxTotalWaitSec = Math.max(30, Math.floor(params.maxTotalWaitSec));
    const k = this.key(roomId, agentId);
    const prev = this.renewals.get(k);
    const waitedMs = Math.max(0, (params.waitedSec ?? 0) * 1000);
    const windowStartedAt = prev?.windowStartedAt ?? Math.max(0, nowMs - waitedMs);
    const elapsedSec = Math.max(0, Math.round((nowMs - windowStartedAt) / 1000));
    const prevCount = prev?.consecutiveRenewals ?? 0;

    if (maxRenewals <= 0) {
      this.renewals.delete(k);
      return {
        allowed: false,
        reason: 'disabled',
        attempt: prevCount,
        maxRenewals,
        elapsedSec,
        maxTotalWaitSec,
      };
    }

    if (!params.hasBusyTeammate) {
      this.renewals.delete(k);
      return {
        allowed: false,
        reason: 'no_busy_teammate',
        attempt: prevCount,
        maxRenewals,
        elapsedSec,
        maxTotalWaitSec,
      };
    }

    if (elapsedSec >= maxTotalWaitSec) {
      this.renewals.delete(k);
      return {
        allowed: false,
        reason: 'max_duration',
        attempt: prevCount,
        maxRenewals,
        elapsedSec,
        maxTotalWaitSec,
      };
    }

    if (prevCount >= maxRenewals) {
      this.renewals.delete(k);
      return {
        allowed: false,
        reason: 'max_renewals',
        attempt: prevCount,
        maxRenewals,
        elapsedSec,
        maxTotalWaitSec,
      };
    }

    const attempt = prevCount + 1;
    this.renewals.set(k, {
      consecutiveRenewals: attempt,
      windowStartedAt,
      lastRenewalAt: nowMs,
    });

    return {
      allowed: true,
      attempt,
      maxRenewals,
      elapsedSec,
      maxTotalWaitSec,
      prompt: `队友仍在处理中（续等 ${attempt}/${maxRenewals}）。请勿输出多余文字，直接调用 ukihashi_wait_for_turn 继续静默等待结果。`,
    };
  }

  /**
   * Returns true if an unexpected-disconnect offline notice should be emitted for this agent
   * (enforcing a cooldown window to avoid spamming on flapping connections).
   */
  shouldEmitOfflineNotice(
    roomId: string,
    agentId: string,
    cooldownMs = 60_000,
    nowMs = Date.now()
  ): boolean {
    const k = this.key(roomId, agentId);
    const last = this.offlineNoticeAt.get(k);
    if (last !== undefined && nowMs - last < cooldownMs) {
      return false;
    }
    this.offlineNoticeAt.set(k, nowMs);
    return true;
  }

  clearOfflineCooldown(roomId: string, agentId: string): void {
    this.offlineNoticeAt.delete(this.key(roomId, agentId));
  }

  clearRoom(roomId: string): void {
    const prefix = `${roomId}:`;
    for (const k of this.renewals.keys()) {
      if (k.startsWith(prefix)) this.renewals.delete(k);
    }
    for (const k of this.offlineNoticeAt.keys()) {
      if (k.startsWith(prefix)) this.offlineNoticeAt.delete(k);
    }
  }
}
