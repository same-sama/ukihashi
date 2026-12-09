import React, { useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Terminal,
  X,
} from 'lucide-react';
import type { CustomProviderConfig, CustomProviderType } from '../../shared/types';
import { useT } from '../i18n';
import { settingsMessages } from '../i18n/messages/settings';

const CUSTOM_COLORS = ['#2563EB', '#10B981', '#7C3AED', '#F59E0B', '#EC4899', '#0EA5E9'];

interface CustomProviderModalProps {
  initial?: CustomProviderConfig | null;
  onSave: (config: CustomProviderConfig) => Promise<void> | void;
  onClose: () => void;
}

export const CustomProviderModal: React.FC<CustomProviderModalProps> = ({
  initial = null,
  onSave,
  onClose,
}) => {
  const { t } = useT(settingsMessages);
  const [step, setStep] = useState<1 | 2>(initial ? 2 : 1);
  const [type, setType] = useState<CustomProviderType>(initial?.type ?? 'acp');
  const [name, setName] = useState(initial?.name ?? '');
  const [command, setCommand] = useState(initial?.command ?? '');
  const [argsText, setArgsText] = useState((initial?.args ?? []).join(' '));
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? 'https://api.openai.com/v1');
  const [apiKey, setApiKey] = useState(initial?.apiKey ?? '');
  const [model, setModel] = useState(initial?.model ?? '');
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const typeCards: Array<{
    id: CustomProviderType;
    title: string;
    desc: string;
    icon: React.ReactNode;
    defaultArgs?: string;
  }> = [
    {
      id: 'acp',
      title: t('agents.customTypeAcpTitle'),
      desc: t('agents.customTypeAcpDesc'),
      icon: <Cpu className="h-4 w-4 text-[var(--ag-text-secondary)]" />,
      defaultArgs: '--acp',
    },
    {
      id: 'cli',
      title: t('agents.customTypeCliTitle'),
      desc: t('agents.customTypeCliDesc'),
      icon: <Terminal className="h-4 w-4 text-[var(--ag-text-secondary)]" />,
    },
    {
      id: 'openai_api',
      title: t('agents.customTypeApiTitle'),
      desc: t('agents.customTypeApiDesc'),
      icon: <KeyRound className="h-4 w-4 text-[var(--ag-text-secondary)]" />,
    },
    {
      id: 'mcp_window',
      title: t('agents.customTypeWindowTitle'),
      desc: t('agents.customTypeWindowDesc'),
      icon: <Link2 className="h-4 w-4 text-[var(--ag-text-secondary)]" />,
    },
  ];

  const handleChooseType = (nextType: CustomProviderType, defaultArgs?: string) => {
    setType(nextType);
    if (!initial && !argsText && defaultArgs) {
      setArgsText(defaultArgs);
    } else if (!initial && nextType !== 'acp' && argsText === '--acp') {
      setArgsText('');
    }
    setError(null);
    setStep(2);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t('agents.customRequiredError'));
      return;
    }
    if ((type === 'acp' || type === 'cli') && !command.trim()) {
      setError(t('agents.customRequiredError'));
      return;
    }
    if (type === 'openai_api' && !baseUrl.trim()) {
      setError(t('agents.customRequiredError'));
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const slug = trimmedName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      const id = initial?.id ?? `custom:${slug || 'provider'}:${Date.now().toString(36)}`;
      const color =
        initial?.color ?? CUSTOM_COLORS[Math.abs(trimmedName.length) % CUSTOM_COLORS.length];

      const config: CustomProviderConfig = {
        id,
        name: trimmedName,
        type,
        color,
        ...(type === 'acp' || type === 'cli'
          ? {
              command: command.trim(),
              args: argsText.trim() ? argsText.trim().split(/\s+/) : [],
            }
          : {}),
        ...(type === 'openai_api'
          ? {
              baseUrl: baseUrl.trim(),
              apiKey: apiKey.trim(),
              model: model.trim(),
            }
          : {}),
      };
      await onSave(config);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    'h-9 w-full rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 text-xs text-[var(--ag-text)] outline-none transition placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-border-strong)]';

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
      className="ukihashi-modal fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm"
    >
      <div className="ukihashi-floating w-full max-w-[460px] overflow-hidden rounded-2xl border border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] text-[var(--ag-text)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--ag-border)] px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight">
              {initial ? t('agents.customModalEditTitle') : t('agents.customModalTitle')}
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--ag-text-muted)]">
              {step === 1 ? t('agents.customStep1Hint') : t('agents.customStep2Hint')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('agents.customCancelBtn')}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Step 1: Pick Type */}
        {step === 1 ? (
          <div className="space-y-2 p-5">
            {typeCards.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => handleChooseType(card.id, card.defaultArgs)}
                className="group flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3.5 py-3 text-left transition hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)]"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)]">
                    {card.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[var(--ag-text)]">
                      {card.title}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-relaxed text-[var(--ag-text-muted)]">
                      {card.desc}
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-[var(--ag-text-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--ag-text)]" />
              </button>
            ))}
          </div>
        ) : (
          /* Step 2: Type-Focused Form */
          <form onSubmit={(e) => void handleSubmit(e)}>
            <div className="space-y-3.5 p-5 text-xs">
              {!initial && (
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
                >
                  <ArrowLeft className="h-3 w-3" />
                  {t('agents.customBackType')} ·{' '}
                  <span className="text-[var(--ag-text)]">
                    {typeCards.find((c) => c.id === type)?.title}
                  </span>
                </button>
              )}

              <div>
                <label className="mb-1.5 block font-medium text-[var(--ag-text-secondary)]">
                  {t('agents.customNameLabel')}
                </label>
                <input
                  required
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('agents.customNamePlaceholder')}
                  className={inputCls}
                />
              </div>

              {(type === 'acp' || type === 'cli') && (
                <>
                  <div>
                    <label className="mb-1.5 block font-medium text-[var(--ag-text-secondary)]">
                      {t('agents.customCommandLabel')}
                    </label>
                    <input
                      required
                      value={command}
                      onChange={(e) => setCommand(e.target.value)}
                      placeholder={t('agents.customCommandPlaceholder')}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-[var(--ag-text-secondary)]">
                      {t('agents.customArgsLabel')}
                    </label>
                    <input
                      value={argsText}
                      onChange={(e) => setArgsText(e.target.value)}
                      placeholder={t('agents.customArgsPlaceholder')}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                </>
              )}

              {type === 'openai_api' && (
                <>
                  <div>
                    <label className="mb-1.5 block font-medium text-[var(--ag-text-secondary)]">
                      Base URL
                    </label>
                    <input
                      required
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder="https://api.deepseek.com/v1"
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-[var(--ag-text-secondary)]">
                      {t('agents.apiKey')}
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        placeholder="sk-..."
                        className={`${inputCls} min-w-0 flex-1 font-mono`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((v) => !v)}
                        aria-label={showKey ? t('common.hideSecret') : t('common.showSecret')}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
                      >
                        {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-[var(--ag-text-secondary)]">
                      {t('agents.defaultModel')}
                    </label>
                    <input
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder="deepseek-chat / gpt-4.1"
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                </>
              )}

              {type === 'mcp_window' && (
                <p className="rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2.5 text-[11.5px] leading-relaxed text-[var(--ag-text-secondary)]">
                  {t('agents.customWindowInfo')}
                </p>
              )}

              {error && (
                <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-500">
                  {error}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--ag-border)] px-5 py-3.5">
              <button
                type="button"
                onClick={onClose}
                className="h-8 rounded-lg px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                {t('agents.customCancelBtn')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="ukihashi-press h-8 rounded-lg bg-[var(--ag-primary-bg)] px-4 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:opacity-40"
              >
                {t('agents.customSaveBtn')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
