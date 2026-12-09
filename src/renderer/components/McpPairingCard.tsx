import React, { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
import type {
  McpPairedTokenInfo,
  McpPairingCodeInfo,
  McpPairingScope,
} from '../../shared/types';
import { useT } from '../i18n';
import { settingsMessages } from '../i18n/messages/settings';

interface McpPairingCardProps {
  remoteEnabled: boolean;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

const SCOPE_LABEL_KEYS: Record<McpPairingScope, keyof typeof settingsMessages> = {
  read_only: 'pairing.scopeReadOnly',
  supervised: 'pairing.scopeSupervised',
  full_access: 'pairing.scopeFullAccess',
};

export const McpPairingCard: React.FC<McpPairingCardProps> = ({ remoteEnabled, onNotify }) => {
  const { t, formatTime } = useT(settingsMessages);
  const [codes, setCodes] = useState<McpPairingCodeInfo[]>([]);
  const [tokens, setTokens] = useState<McpPairedTokenInfo[]>([]);
  const [localMcpUrl, setLocalMcpUrl] = useState('');
  const [remoteMcpUrl, setRemoteMcpUrl] = useState<string | null>(null);
  const [labelInput, setLabelInput] = useState('');
  const [scope, setScope] = useState<McpPairingScope>('supervised');
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showCommands, setShowCommands] = useState(false);

  const loadState = useCallback(async () => {
    try {
      const res = await window.ukihashi.listPairingState();
      setCodes(res.codes);
      setTokens(res.tokens);
      setLocalMcpUrl(res.localMcpUrl);
      setRemoteMcpUrl(res.remoteMcpUrl);
    } catch {
      // ignore initial load error
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState, remoteEnabled]);

  const copyText = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
  };

  const handleGenerate = async () => {
    setBusy(true);
    try {
      const res = await window.ukihashi.createPairingCode({
        label: labelInput.trim() || undefined,
        scope,
      });
      setCodes(res.codes);
      setTokens(res.tokens);
      setLocalMcpUrl(res.localMcpUrl);
      setRemoteMcpUrl(res.remoteMcpUrl);
      setLabelInput('');
      copyText(res.created.code, res.created.code);
      onNotify?.(t('pairing.generatedNotice', { code: res.created.code }), 'success');
    } catch (err) {
      onNotify?.(t('pairing.generateFailed', { error: (err as Error).message }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const activeUrl = remoteMcpUrl ?? localMcpUrl;

  return (
    <div className="divide-y divide-[var(--ag-border)] border-t border-[var(--ag-border)] text-xs">
      <div className="py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ag-text)]">
              <KeyRound className="h-4 w-4 text-[var(--ag-text-secondary)]" />
              {t('pairing.title')}
            </div>
            <p className="mt-0.5 text-[var(--ag-text-secondary)]">
              {t('pairing.subtitle')}
            </p>
          </div>
          {activeUrl && (
            <button
              type="button"
              onClick={() => copyText('mcp-url', activeUrl)}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:border-[var(--ag-border-strong)] hover:text-[var(--ag-text)]"
            >
              {copiedKey === 'mcp-url' ? (
                <Check className="h-3 w-3 text-emerald-500" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copiedKey === 'mcp-url' ? t('pairing.copiedEndpoint') : t('pairing.copyMcpUrl')}
            </button>
          )}
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
            placeholder={t('pairing.labelPlaceholder')}
            className="h-8 min-w-[180px] flex-1 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 text-xs outline-none focus:border-[var(--ag-accent)]"
          />
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as McpPairingScope)}
            className="h-8 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 text-xs"
          >
            <option value="read_only">{t('pairing.scopeReadOnly')}</option>
            <option value="supervised">{t('pairing.scopeSupervised')}</option>
            <option value="full_access">{t('pairing.scopeFullAccess')}</option>
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGenerate()}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--ag-primary-bg)] px-3 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('pairing.generateBtn')}
          </button>
        </div>

        {codes.length > 0 && (
          <div className="mt-3 space-y-1.5">
            {codes.map((c) => {
              const expTime = formatTime(c.expiresAt, {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              });
              return (
                <div
                  key={c.code}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--ag-elevated)] px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <code className="font-mono text-[13px] font-semibold tracking-wider text-[var(--ag-text)] tabular-nums">
                      {c.code}
                    </code>
                    <span className="rounded bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)]">
                      {t(SCOPE_LABEL_KEYS[c.scope])}
                    </span>
                    <span className="truncate text-[11px] text-[var(--ag-text-muted)]">
                      {t('pairing.expiresAt', { label: c.label, time: expTime })}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => copyText(c.code, c.code)}
                      className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      {copiedKey === c.code ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedKey === c.code ? t('common.copied') : t('common.copy')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.ukihashi.revokePairingCode(c.code);
                        setCodes(res.codes);
                        setTokens(res.tokens);
                      }}
                      title={t('pairing.revokeCodeTitle')}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] hover:bg-red-500/10 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-3">
          <button
            type="button"
            onClick={() => setShowCommands((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
          >
            {showCommands ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            {t('pairing.toggleCommands')}
          </button>
          {showCommands && activeUrl && (
            <div className="mt-2 space-y-2 rounded-xl bg-[var(--ag-canvas)] p-3 font-mono text-[11px] text-[var(--ag-text-secondary)]">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">claude mcp add --transport http ukihashi {activeUrl}</span>
                <button
                  type="button"
                  onClick={() =>
                    copyText('cmd-claude', `claude mcp add --transport http ukihashi ${activeUrl}`)
                  }
                  className="shrink-0 font-sans text-[10px] text-[var(--ag-text)] hover:underline"
                >
                  {copiedKey === 'cmd-claude' ? t('common.copied') : t('common.copy')}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">codex mcp add ukihashi --url {activeUrl}</span>
                <button
                  type="button"
                  onClick={() => copyText('cmd-codex', `codex mcp add ukihashi --url ${activeUrl}`)}
                  className="shrink-0 font-sans text-[10px] text-[var(--ag-text)] hover:underline"
                >
                  {copiedKey === 'cmd-codex' ? t('common.copied') : t('common.copy')}
                </button>
              </div>
              <div className="font-sans text-[10.5px] text-[var(--ag-text-muted)]">
                {t('pairing.oauthHintPrefix')}
                <code className="font-mono">{activeUrl}</code>
                {t('pairing.oauthHintSuffix')}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Authorized Paired Tokens */}
      <div className="py-3.5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[12px] font-medium text-[var(--ag-text)]">
            {t('pairing.authorizedTitle', { count: tokens.length })}
          </span>
        </div>
        {tokens.length === 0 ? (
          <div className="text-[11px] text-[var(--ag-text-muted)]">
            {t('pairing.authorizedEmpty')}
          </div>
        ) : (
          <div className="divide-y divide-[var(--ag-border)]">
            {tokens.map((token) => (
              <div key={token.id} className="flex items-center justify-between gap-2 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-medium text-[var(--ag-text)]">{token.label}</span>
                  <span className="rounded bg-[var(--ag-subtle)] px-1.5 py-px text-[10px] text-[var(--ag-text-secondary)]">
                    {t(SCOPE_LABEL_KEYS[token.scope])}
                  </span>
                  <span className="rounded bg-[var(--ag-subtle)] px-1.5 py-px text-[10px] text-[var(--ag-text-muted)]">
                    {token.clientType === 'oauth' ? 'OAuth' : t('pairing.clientTypeCode')}
                  </span>
                  <code className="hidden font-mono text-[10.5px] text-[var(--ag-text-muted)] sm:inline">
                    {token.tokenPreview}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await window.ukihashi.revokePairedToken(token.id);
                    setCodes(res.codes);
                    setTokens(res.tokens);
                    onNotify?.(t('pairing.revokedNotice', { label: token.label }), 'info');
                  }}
                  className="shrink-0 rounded-md px-2 py-0.5 text-[11px] text-[var(--ag-text-muted)] transition hover:bg-red-500/10 hover:text-red-500"
                >
                  {t('pairing.revokeBtn')}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
