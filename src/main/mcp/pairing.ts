import crypto from 'node:crypto';
import type {
  McpPairedTokenInfo,
  McpPairingCodeInfo,
  McpPairingScope,
} from '../../shared/types';

export interface StoredPairedToken extends McpPairedTokenInfo {
  tokenHash: string;
}

interface PendingPairingCode {
  code: string;
  label: string;
  scope: McpPairingScope;
  createdAt: number;
  expiresAt: number;
  mcpUrl: string;
}

interface RegisteredOAuthClient {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  createdAt: number;
}

interface PendingOAuthAuthCode {
  code: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: McpPairingScope;
  label: string;
  expiresAt: number;
}

const PAIRING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_PAIRING_TTL_MS = 5 * 60 * 1000;
const OAUTH_CODE_TTL_MS = 5 * 60 * 1000;

const READ_ONLY_TOOLS = new Set([
  'ukihashi_list_rooms',
  'ukihashi_read_messages',
  'ukihashi_list_tasks',
  'ukihashi_list_team',
  'ukihashi_inspect_worktree',
  'ukihashi_list_approvals',
]);

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function sha256Base64Url(raw: string): string {
  return crypto
    .createHash('sha256')
    .update(raw, 'utf8')
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function randomCodeChunk(len: number): string {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += PAIRING_ALPHABET[bytes[i] % PAIRING_ALPHABET.length];
  }
  return out;
}

export function normalizePairingScope(raw: unknown): McpPairingScope {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'read_only' || s === 'read' || s === 'readonly') return 'read_only';
  if (s === 'full_access' || s === 'full' || s === 'admin') return 'full_access';
  return 'supervised';
}

// MCP authorizes each tool separately. Other read-only clients may only use observational routes.
export function isReadOnlyBridgeRequest(method: string, pathname: string): boolean {
  if (pathname === '/mcp' && method === 'POST') return true;
  return method === 'GET' && (
    pathname === '/messages' || pathname === '/api/rooms' ||
    /^\/api\/rooms\/[^/]+\/(?:snapshot|messages|events|codex-models)$/.test(pathname)
  );
}

export function isToolAllowedForPairingScope(
  toolName: string,
  scope: McpPairingScope,
  args?: Record<string, unknown>
): boolean {
  if (scope === 'full_access') return true;
  if (scope === 'read_only') {
    if (READ_ONLY_TOOLS.has(toolName)) return true;
    if (toolName === 'ukihashi_handoff') {
      const action = String(args?.action || 'get').trim().toLowerCase();
      return action === 'list' || action === 'get';
    }
    if (toolName === 'ukihashi_merge_worktree') {
      return args?.dryRun === true;
    }
    return false;
  }
  if (toolName === 'ukihashi_merge_worktree' && args?.dryRun !== true) {
    return false;
  }
  // 'supervised': allows normal collaboration tools & guarded exec (still hits guardrail), blocks privileged admin ops
  return toolName !== 'ukihashi_resolve_approval' && toolName !== 'ukihashi_recruit_agent';
}

export class McpPairingManager {
  private readonly pendingCodes = new Map<string, PendingPairingCode>();
  private readonly oauthClients = new Map<string, RegisteredOAuthClient>();
  private readonly oauthCodes = new Map<string, PendingOAuthAuthCode>();
  private tokens: StoredPairedToken[];
  private readonly persistFn?: (tokens: StoredPairedToken[]) => void;

  constructor(options?: {
    initialTokens?: StoredPairedToken[];
    onPersist?: (tokens: StoredPairedToken[]) => void;
  }) {
    this.tokens = Array.isArray(options?.initialTokens) ? [...options.initialTokens] : [];
    this.persistFn = options?.onPersist;
  }

  private persist(): void {
    this.persistFn?.(this.tokens);
  }

  private pruneExpired(nowMs = Date.now()): void {
    for (const [k, v] of this.pendingCodes.entries()) {
      if (nowMs > v.expiresAt) this.pendingCodes.delete(k);
    }
    for (const [k, v] of this.oauthCodes.entries()) {
      if (nowMs > v.expiresAt) this.oauthCodes.delete(k);
    }
  }

  private toPublicToken(t: StoredPairedToken): McpPairedTokenInfo {
    return {
      id: t.id,
      label: t.label,
      scope: t.scope,
      tokenPreview: t.tokenPreview,
      createdAt: t.createdAt,
      lastUsedAt: t.lastUsedAt,
      clientType: t.clientType,
    };
  }

  private issueToken(params: {
    label: string;
    scope: McpPairingScope;
    clientType: 'pairing_code' | 'oauth';
    nowMs?: number;
  }): { token: string; info: McpPairedTokenInfo } {
    const rawToken = `uki_pair_${crypto.randomBytes(24).toString('hex')}`;
    const nowIso = new Date(params.nowMs ?? Date.now()).toISOString();
    const stored: StoredPairedToken = {
      id: `pt_${crypto.randomBytes(6).toString('hex')}`,
      label: params.label.trim() || '外部 MCP 客户端',
      scope: params.scope,
      tokenPreview: `${rawToken.slice(0, 13)}…${rawToken.slice(-4)}`,
      tokenHash: sha256Hex(rawToken),
      createdAt: nowIso,
      lastUsedAt: null,
      clientType: params.clientType,
    };
    this.tokens.unshift(stored);
    this.persist();
    return { token: rawToken, info: this.toPublicToken(stored) };
  }

  createPairingCode(params: {
    label?: string;
    scope?: McpPairingScope;
    mcpUrl: string;
    ttlMs?: number;
    nowMs?: number;
  }): McpPairingCodeInfo {
    const nowMs = params.nowMs ?? Date.now();
    this.pruneExpired(nowMs);
    const code = `UKI-${randomCodeChunk(4)}-${randomCodeChunk(4)}`;
    const ttlMs = Math.min(Math.max(params.ttlMs ?? DEFAULT_PAIRING_TTL_MS, 30_000), 30 * 60_000);
    const entry: PendingPairingCode = {
      code,
      label: params.label?.trim() || '外部 MCP 客户端',
      scope: normalizePairingScope(params.scope ?? 'supervised'),
      createdAt: nowMs,
      expiresAt: nowMs + ttlMs,
      mcpUrl: params.mcpUrl,
    };
    this.pendingCodes.set(code, entry);
    return {
      code: entry.code,
      label: entry.label,
      scope: entry.scope,
      createdAt: new Date(entry.createdAt).toISOString(),
      expiresAt: new Date(entry.expiresAt).toISOString(),
      mcpUrl: entry.mcpUrl,
    };
  }

  private consumePairingCode(rawCode: string, nowMs = Date.now()): PendingPairingCode | null {
    this.pruneExpired(nowMs);
    const normalized = rawCode.trim().toUpperCase();
    if (!normalized) return null;
    for (const [k, entry] of this.pendingCodes.entries()) {
      if (safeEqualString(k, normalized)) {
        this.pendingCodes.delete(k);
        return nowMs <= entry.expiresAt ? entry : null;
      }
    }
    return null;
  }

  exchangePairingCode(
    rawCode: string,
    clientLabel?: string,
    nowMs = Date.now()
  ): { token: string; info: McpPairedTokenInfo } | null {
    const entry = this.consumePairingCode(rawCode, nowMs);
    if (!entry) return null;
    return this.issueToken({
      label: clientLabel?.trim() || entry.label,
      scope: entry.scope,
      clientType: 'pairing_code',
      nowMs,
    });
  }

  listActivePairingCodes(nowMs = Date.now()): McpPairingCodeInfo[] {
    this.pruneExpired(nowMs);
    return Array.from(this.pendingCodes.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((entry) => ({
        code: entry.code,
        label: entry.label,
        scope: entry.scope,
        createdAt: new Date(entry.createdAt).toISOString(),
        expiresAt: new Date(entry.expiresAt).toISOString(),
        mcpUrl: entry.mcpUrl,
      }));
  }

  revokePairingCode(code: string): boolean {
    return this.pendingCodes.delete(code.trim().toUpperCase());
  }

  listTokens(): McpPairedTokenInfo[] {
    return this.tokens.map((t) => this.toPublicToken(t));
  }

  revokeToken(id: string): boolean {
    const before = this.tokens.length;
    this.tokens = this.tokens.filter((t) => t.id !== id);
    if (this.tokens.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  verifyToken(rawToken: string, nowMs = Date.now()): McpPairedTokenInfo | null {
    const trimmed = rawToken.trim();
    if (!trimmed.startsWith('uki_pair_')) return null;
    const candidateHash = sha256Hex(trimmed);
    for (const entry of this.tokens) {
      if (safeEqualString(entry.tokenHash, candidateHash)) {
        entry.lastUsedAt = new Date(nowMs).toISOString();
        return this.toPublicToken(entry);
      }
    }
    return null;
  }

  /** OAuth 2.1 Dynamic Client Registration (RFC 7591) for MCP clients like ChatGPT / Claude / Codex */
  registerOAuthClient(params: {
    clientName?: string;
    redirectUris: string[];
  }): {
    client_id: string;
    client_name: string;
    redirect_uris: string[];
    grant_types: string[];
    response_types: string[];
    token_endpoint_auth_method: 'none';
  } {
    const validUris = Array.from(
      new Set(
        params.redirectUris
          .map((u) => u.trim())
          .filter((u) => {
            try {
              const parsed = new URL(u);
              if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
              if (parsed.hash || parsed.username || parsed.password) return false;
              return true;
            } catch {
              return false;
            }
          })
      )
    );
    if (validUris.length === 0) {
      throw new Error('redirect_uris 必须包含至少一个有效的 http/https 地址');
    }
    // Cap dynamic client registry size to prevent unbounded memory growth
    if (this.oauthClients.size >= 200) {
      const oldestKey = this.oauthClients.keys().next().value;
      if (oldestKey) this.oauthClients.delete(oldestKey);
    }
    const clientId = `ukic_${crypto.randomBytes(10).toString('hex')}`;
    const clientName = params.clientName?.trim().slice(0, 120) || 'External MCP Client';
    this.oauthClients.set(clientId, {
      clientId,
      clientName,
      redirectUris: validUris,
      createdAt: Date.now(),
    });
    return {
      client_id: clientId,
      client_name: clientName,
      redirect_uris: validUris,
      grant_types: ['authorization_code'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  getOAuthClient(clientId: string): RegisteredOAuthClient | null {
    return this.oauthClients.get(clientId) ?? null;
  }

  validateOAuthAuthorizeRequest(params: {
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    codeChallengeMethod?: string;
  }): { ok: true; client: RegisteredOAuthClient } | { ok: false; error: string } {
    const clientId = params.clientId.trim();
    const redirectUri = params.redirectUri.trim();
    const codeChallenge = params.codeChallenge.trim();
    const method = (params.codeChallengeMethod ?? 'S256').trim();

    if (!clientId) {
      return { ok: false, error: '缺少 client_id，请先通过 /oauth/register 注册客户端' };
    }
    const client = this.oauthClients.get(clientId);
    if (!client) {
      return { ok: false, error: '未注册的 OAuth 客户端 (client_id)，已拒绝授权' };
    }
    if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
      return { ok: false, error: 'redirect_uri 与客户端注册白名单不匹配，已拒绝授权' };
    }
    if (method && method !== 'S256') {
      return { ok: false, error: '仅支持 PKCE S256 (code_challenge_method=S256)' };
    }
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge)) {
      return { ok: false, error: '缺少或无效的 PKCE code_challenge (S256)' };
    }
    return { ok: true, client };
  }

  approveOAuthAuthorize(params: {
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    codeChallengeMethod?: string;
    pairingCode: string;
    label?: string;
    nowMs?: number;
  }): { code: string; scope: McpPairingScope } | null {
    const nowMs = params.nowMs ?? Date.now();
    const validation = this.validateOAuthAuthorizeRequest({
      clientId: params.clientId,
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      codeChallengeMethod: params.codeChallengeMethod,
    });
    if (!validation.ok) {
      return null;
    }
    const { client } = validation;
    const pairing = this.consumePairingCode(params.pairingCode, nowMs);
    if (!pairing) return null;

    const authCode = `ukia_${crypto.randomBytes(18).toString('hex')}`;
    this.oauthCodes.set(authCode, {
      code: authCode,
      clientId: client.clientId,
      redirectUri: params.redirectUri.trim(),
      codeChallenge: params.codeChallenge.trim(),
      scope: pairing.scope,
      label: params.label?.trim() || client.clientName || pairing.label,
      expiresAt: nowMs + OAUTH_CODE_TTL_MS,
    });
    return { code: authCode, scope: pairing.scope };
  }

  exchangeOAuthCode(params: {
    code: string;
    clientId?: string;
    redirectUri?: string;
    codeVerifier: string;
    nowMs?: number;
  }): {
    access_token: string;
    token_type: 'Bearer';
    scope: McpPairingScope;
    info: McpPairedTokenInfo;
  } | null {
    const nowMs = params.nowMs ?? Date.now();
    this.pruneExpired(nowMs);
    const pending = this.oauthCodes.get(params.code.trim());
    if (!pending) return null;
    this.oauthCodes.delete(pending.code);
    if (nowMs > pending.expiresAt) return null;
    // OAuth 2.1 requires exact client_id & redirect_uri binding on token exchange
    if (!params.clientId || pending.clientId !== params.clientId.trim()) return null;
    if (!params.redirectUri || pending.redirectUri !== params.redirectUri.trim()) return null;
    const verifier = params.codeVerifier.trim();
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return null;
    const computed = sha256Base64Url(verifier);
    if (!safeEqualString(computed, pending.codeChallenge)) return null;

    const issued = this.issueToken({
      label: pending.label,
      scope: pending.scope,
      clientType: 'oauth',
      nowMs,
    });
    return {
      access_token: issued.token,
      token_type: 'Bearer',
      scope: pending.scope,
      info: issued.info,
    };
  }
}
