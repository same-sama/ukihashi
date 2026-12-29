import { ModalBackdrop } from './ModalBackdrop';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  AtSign,
  Check,
  ChevronDown,
  ChevronUp,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  Play,
  Plus,
  Radio,
  Repeat,
  Search,
  Sparkles,
  UserCheck,
  UserPlus,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  CollaborationMode,
  CoordinatorWorkerMode,
  CreateRoomAgentInput,
  DiscoveredAgent,
  PeerStrategy,
} from '../../shared/types';
import {
  buildCreateRoomAgentsPayload,
  buildWizardAgentOptions,
  createCustomWizardOption,
  getPeerStrategyMeta,
  getTurnBudgetPresets,
  matchesWizardOptionQuery,
  pickDefaultLeadKey,
  pickDefaultPeerKeys,
  pickDefaultWorkerKeys,
  type WizardAgentOption,
  type WizardConnectionKind,
} from '../utils/room-wizard';
import { useT } from '../i18n';
import { creationMessages } from '../i18n/messages/creation';
import { AgentAvatar } from './AgentAvatar';
import { ChessKingIcon } from './ChessKingIcon';
import {
  DelegationComicStage,
  ModeComicStage,
  PeerStrategyComicStage,
  type ComicCharacterSpec,
} from './ModeComicIllustration';
import {
  Step3ProviderModeGuide,
  markProviderGuideSeen,
  readProviderGuideSeen,
} from './ProviderModeHoverPreview';

export interface CreateRoomWizardSubmitInput {
  name: string;
  mode: CollaborationMode;
  coordinatorWorkerMode: CoordinatorWorkerMode;
  peerStrategy: PeerStrategy;
  maxAutoTurns: number;
  repoPath: string | null;
  withDemoMock: boolean;
  agents: CreateRoomAgentInput[];
}

export interface CreateRoomHandoffMeta {
  sourceRoomName: string;
  sourceMode: CollaborationMode;
  taskCount: number;
  copyScratchCount: number;
}

interface CreateRoomModalProps {
  defaultMode?: CollaborationMode;
  defaultPeerStrategy?: PeerStrategy;
  defaultMaxAutoTurns?: number;
  initialRepoPath?: string | null;
  initialName?: string;
  handoffMeta?: CreateRoomHandoffMeta | null;
  onBackToHandoff?: () => void;
  existingProjects?: string[];
  discoveredAgents?: DiscoveredAgent[];
  appSettings?: AppSettings | null;
  resolvedDark?: boolean;
  isFirstRoom?: boolean;
  onCreate: (input: CreateRoomWizardSubmitInput) => Promise<void>;
  onPickDirectory: () => Promise<string | null>;
  onClose: () => void;
}

function partitionSectionOptions(
  pool: WizardAgentOption[],
  query: string,
  pinnedKeys: Set<string>
): {
  detected: WizardAgentOption[];
  undetected: WizardAgentOption[];
  totalUndetected: number;
} {
  const detectedRaw = pool.filter((o) => o.detected || pinnedKeys.has(o.key));
  const detected = detectedRaw.length > 0 ? detectedRaw : pool.slice(0, 3);
  const detectedKeys = new Set(detected.map((o) => o.key));
  const allUndetected = pool.filter((o) => !detectedKeys.has(o.key));
  const q = query.trim();
  const undetected = q
    ? allUndetected.filter((o) => matchesWizardOptionQuery(o, q))
    : allUndetected;
  return {
    detected,
    undetected,
    totalUndetected: allUndetected.length,
  };
}

function toComicChar(opt: WizardAgentOption): ComicCharacterSpec {
  return { id: opt.catalogId, name: opt.name, color: opt.color };
}

export const CreateRoomModal: React.FC<CreateRoomModalProps> = ({
  defaultMode = 'coordinator',
  defaultPeerStrategy = 'mention',
  defaultMaxAutoTurns = 12,
  initialRepoPath = null,
  initialName = '',
  handoffMeta = null,
  onBackToHandoff,
  existingProjects = [],
  discoveredAgents = [],
  appSettings = null,
  resolvedDark = false,
  isFirstRoom = false,
  onCreate,
  onPickDirectory,
  onClose,
}) => {
  const { t, locale } = useT(creationMessages);
  const baseOptions = useMemo(
    () => buildWizardAgentOptions(discoveredAgents, locale, appSettings),
    [discoveredAgents, locale, appSettings]
  );
  const peerStrategyMeta = useMemo(() => getPeerStrategyMeta(locale), [locale]);
  const turnBudgetPresets = useMemo(() => getTurnBudgetPresets(locale), [locale]);
  const [customOptions, setCustomOptions] = useState<WizardAgentOption[]>([]);
  const allOptions = useMemo(
    () => [...baseOptions, ...customOptions],
    [baseOptions, customOptions]
  );
  const optionByKey = useMemo(
    () => new Map(allOptions.map((o) => [o.key, o])),
    [allOptions]
  );

  // Step ids: 'mode' (1) -> 'delegation' (2, coordinator only) -> 'setup' (final config)
  const [step, setStep] = useState<'mode' | 'delegation' | 'setup'>('mode');
  const [mode, setMode] = useState<CollaborationMode>(defaultMode);
  const [workerMode, setWorkerMode] = useState<CoordinatorWorkerMode>('manual');
  const [peerStrategy, setPeerStrategy] = useState<PeerStrategy>(defaultPeerStrategy);
  const [maxAutoTurns, setMaxAutoTurns] = useState<number>(defaultMaxAutoTurns);
  const [repoPath, setRepoPath] = useState<string | null>(initialRepoPath);
  const [name, setName] = useState(initialName);
  const [submitting, setSubmitting] = useState(false);

  // Coordinator selections
  const initialLead = useMemo(() => pickDefaultLeadKey(baseOptions), [baseOptions]);
  const [leadKey, setLeadKey] = useState<string | null>(initialLead);
  const [workerKeys, setWorkerKeys] = useState<string[]>(() =>
    pickDefaultWorkerKeys(baseOptions, initialLead)
  );
  const [soloLead, setSoloLead] = useState(false);

  // Peer selections
  const [peerKeys, setPeerKeys] = useState<string[]>(() => pickDefaultPeerKeys(baseOptions));

  // Per-agent connection mode override (managed CLI vs external MCP window)
  const [connectionByKey, setConnectionByKey] = useState<Record<string, WizardConnectionKind>>({});

  // Per-section inline expand/filter & custom-add state (Lead, Workers, Peers stay independent)
  const [leadExpanded, setLeadExpanded] = useState(false);
  const [leadQuery, setLeadQuery] = useState('');
  const [workersExpanded, setWorkersExpanded] = useState(false);
  const [workersQuery, setWorkersQuery] = useState('');
  const [peersExpanded, setPeersExpanded] = useState(false);
  const [peersQuery, setPeersQuery] = useState('');
  const [customTarget, setCustomTarget] = useState<'lead' | 'worker' | 'peer' | null>(null);
  const [customName, setCustomName] = useState('');
  const [showProviderGuide, setShowProviderGuide] = useState<boolean>(
    () => isFirstRoom || !readProviderGuideSeen()
  );

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const customInputRef = useRef<HTMLInputElement | null>(null);
  const leadSearchRef = useRef<HTMLInputElement | null>(null);
  const workersSearchRef = useRef<HTMLInputElement | null>(null);
  const peersSearchRef = useRef<HTMLInputElement | null>(null);

  // Focus room name smoothly when advancing to setup step
  useEffect(() => {
    if (step === 'setup') {
      requestAnimationFrame(() => nameInputRef.current?.focus());
    }
  }, [step]);

  // Global keyboard shortcuts: ArrowLeft/Right toggles cards & Enter advances on comic steps
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('dialog[open]')) return;
      const target = e.target as HTMLElement | null;
      const ignoreEnter =
        target?.tagName === 'BUTTON' && target.getAttribute('data-wizard-ignore-enter') === '1';

      if (step === 'mode') {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setMode('coordinator');
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setMode('peer');
        } else if (e.key === 'Enter' && !ignoreEnter) {
          e.preventDefault();
          setStep('delegation');
        }
      } else if (step === 'delegation') {
        if (mode === 'coordinator') {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setWorkerMode('manual');
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            setWorkerMode('auto');
          } else if (e.key === 'Enter' && !ignoreEnter) {
            e.preventDefault();
            setStep('setup');
          }
        } else {
          const order: PeerStrategy[] = ['mention', 'broadcast', 'round_robin'];
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setPeerStrategy((cur) => order[(order.indexOf(cur) + order.length - 1) % order.length]);
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            setPeerStrategy((cur) => order[(order.indexOf(cur) + 1) % order.length]);
          } else if (e.key === 'Enter' && !ignoreEnter) {
            e.preventDefault();
            setStep('setup');
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [step, mode, onClose]);

  const selectedFolderName = repoPath
    ? repoPath.split(/[/\\]/).filter(Boolean).pop() || repoPath
    : null;

  const uniqueProjects = useMemo(
    () =>
      Array.from(
        new Set(
          existingProjects
            .map((p) => p.trim().replace(/[/\\]+$/, ''))
            .filter(Boolean)
        )
      ),
    [existingProjects]
  );

  const customKeys = useMemo(() => customOptions.map((c) => c.key), [customOptions]);

  const leadSection = useMemo(() => {
    const pinned = new Set<string>([...(leadKey ? [leadKey] : []), ...customKeys]);
    return partitionSectionOptions(allOptions, leadQuery, pinned);
  }, [allOptions, leadQuery, leadKey, customKeys]);

  const workerPool = useMemo(
    () => allOptions.filter((o) => o.key !== leadKey),
    [allOptions, leadKey]
  );

  const workersSection = useMemo(() => {
    const pinned = new Set<string>([...workerKeys, ...customKeys]);
    return partitionSectionOptions(workerPool, workersQuery, pinned);
  }, [workerPool, workersQuery, workerKeys, customKeys]);

  const peersSection = useMemo(() => {
    const pinned = new Set<string>([...peerKeys, ...customKeys]);
    return partitionSectionOptions(allOptions, peersQuery, pinned);
  }, [allOptions, peersQuery, peerKeys, customKeys]);

  const getConnection = (opt: WizardAgentOption): WizardConnectionKind =>
    connectionByKey[opt.key] ?? opt.defaultConnection;

  const toggleConnection = (opt: WizardAgentOption) => {
    if (!opt.canManage) return;
    setConnectionByKey((prev) => ({
      ...prev,
      [opt.key]: (prev[opt.key] ?? opt.defaultConnection) === 'managed' ? 'mcp' : 'managed',
    }));
  };

  const handleSelectLead = (nextKey: string) => {
    setLeadKey((prevLead) => {
      if (prevLead === nextKey) return prevLead;
      // Swap cleanly if the new Lead was currently checked as a Worker
      setWorkerKeys((prevWorkers) => {
        if (!prevWorkers.includes(nextKey)) return prevWorkers;
        const filtered = prevWorkers.filter((k) => k !== nextKey);
        return prevLead && !filtered.includes(prevLead) ? [prevLead, ...filtered] : filtered;
      });
      return nextKey;
    });
  };

  const handleToggleWorker = (key: string) => {
    if (key === leadKey) return;
    setWorkerMode('manual');
    setSoloLead(false);
    setWorkerKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const handleTogglePeer = (key: string) => {
    setPeerKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const handleAddCustomAgent = () => {
    const trimmed = customName.trim();
    if (!trimmed) return;
    const targetRole = customTarget ?? (mode === 'peer' ? 'peer' : leadKey ? 'worker' : 'lead');
    const dup = allOptions.find((o) => o.name.toLowerCase() === trimmed.toLowerCase());
    if (dup) {
      if (targetRole === 'lead') {
        handleSelectLead(dup.key);
      } else if (targetRole === 'worker') {
        if (dup.key !== leadKey) {
          setWorkerMode('manual');
          setSoloLead(false);
          setWorkerKeys((prev) => (prev.includes(dup.key) ? prev : [...prev, dup.key]));
        }
      } else {
        setPeerKeys((prev) => (prev.includes(dup.key) ? prev : [...prev, dup.key]));
      }
      setCustomName('');
      setCustomTarget(null);
      return;
    }
    const created = createCustomWizardOption(trimmed, customOptions.length);
    setCustomOptions((prev) => [...prev, created]);
    if (targetRole === 'lead') {
      handleSelectLead(created.key);
    } else if (targetRole === 'worker') {
      setWorkerMode('manual');
      setSoloLead(false);
      setWorkerKeys((prev) => [...prev, created.key]);
    } else {
      setPeerKeys((prev) => [...prev, created.key]);
    }
    setCustomName('');
    setCustomTarget(null);
  };

  const openInlineCustomInput = (target: 'lead' | 'worker' | 'peer') => {
    setCustomTarget(target);
    setCustomName('');
    requestAnimationFrame(() => customInputRef.current?.focus());
  };

  const renderInlineCustomRow = (target: 'lead' | 'worker' | 'peer') => {
    if (customTarget !== target) return null;
    return (
      <div className="flex items-center gap-1.5 rounded-xl border border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] px-2.5 py-1.5">
        <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
        <input
          ref={customInputRef}
          type="text"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          value={customName}
          onChange={(e) => setCustomName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              handleAddCustomAgent();
            } else if (e.key === 'Escape') {
              e.stopPropagation();
              setCustomTarget(null);
              setCustomName('');
            }
          }}
          placeholder={t('wizard.customNamePlaceholder')}
          className="h-6 min-w-0 flex-1 bg-transparent text-[11.5px] text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)]"
        />
        <button
          type="button"
          onClick={handleAddCustomAgent}
          disabled={!customName.trim()}
          className="h-6 shrink-0 rounded-md bg-[var(--ag-primary-bg)] px-2.5 text-[10.5px] font-medium text-[var(--ag-primary-text)] disabled:opacity-40"
        >
          {t('common.add')}
        </button>
        <button
          type="button"
          onClick={() => {
            setCustomTarget(null);
            setCustomName('');
          }}
          aria-label={t('common.close')}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    );
  };

  const handlePickFolder = async () => {
    const picked = await onPickDirectory();
    if (picked) {
      setRepoPath(picked);
      if (step === 'setup') {
        requestAnimationFrame(() => nameInputRef.current?.focus());
      }
    }
  };

  const resolvedLeadOpt = leadKey ? optionByKey.get(leadKey) ?? null : null;
  const resolvedPoolOpts = useMemo(
    () =>
      allOptions.filter((o) => o.key !== leadKey && (o.installed || o.canManage)),
    [allOptions, leadKey]
  );
  const comicCandidates = useMemo(() => {
    const base =
      resolvedPoolOpts.length > 0
        ? resolvedPoolOpts
        : allOptions.filter((o) => o.key !== leadKey);
    return base.slice(0, 3).map(toComicChar);
  }, [resolvedPoolOpts, allOptions, leadKey]);
  const resolvedWorkerOpts = useMemo(
    () =>
      soloLead || workerMode === 'auto'
        ? []
        : workerKeys
            .filter((k) => k !== leadKey)
            .map((k) => optionByKey.get(k))
            .filter((o): o is WizardAgentOption => Boolean(o)),
    [soloLead, workerMode, workerKeys, leadKey, optionByKey]
  );
  const resolvedPeerOpts = useMemo(
    () =>
      peerKeys
        .map((k) => optionByKey.get(k))
        .filter((o): o is WizardAgentOption => Boolean(o)),
    [peerKeys, optionByKey]
  );

  const selectedAgentsPayload = useMemo(
    () =>
      buildCreateRoomAgentsPayload(
        mode,
        allOptions,
        { leadKey, workerKeys, soloLead, workerMode, connectionByKey },
        { memberKeys: peerKeys, connectionByKey }
      ),
    [mode, allOptions, leadKey, workerKeys, soloLead, workerMode, peerKeys, connectionByKey]
  );

  const canSubmit =
    Boolean(name.trim()) && !submitting && (mode === 'peer' || Boolean(resolvedLeadOpt));

  const submitLabel = submitting
    ? t('wizard.submitCreating')
    : mode === 'coordinator'
      ? workerMode === 'auto'
        ? t('wizard.submitCoordAuto')
        : soloLead || resolvedWorkerOpts.length === 0
          ? t('wizard.submitCoordSolo')
          : t('wizard.submitCoordSquad', { count: 1 + resolvedWorkerOpts.length })
      : selectedAgentsPayload.length === 0
        ? t('wizard.submitPeerEmpty')
        : t('wizard.submitPeerRoom', { count: selectedAgentsPayload.length });

  const activeStrategyMeta =
    peerStrategyMeta.find((m) => m.id === peerStrategy) ?? peerStrategyMeta[0];

  const turnBudgetLabel =
    maxAutoTurns === 0
      ? t('turnBudget.unlimitedLong')
      : t('turnBudget.cap', { count: maxAutoTurns });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || submitting) return;
    if (mode === 'coordinator' && !resolvedLeadOpt) return;
    setSubmitting(true);
    try {
      await onCreate({
        name: trimmed,
        mode,
        coordinatorWorkerMode: mode === 'coordinator' ? workerMode : 'manual',
        peerStrategy,
        maxAutoTurns,
        repoPath,
        withDemoMock: false,
        agents: selectedAgentsPayload,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const renderConnectionPill = (opt: WizardAgentOption, selected: boolean) => {
    const conn = getConnection(opt);
    const isManaged = conn === 'managed' && opt.canManage;
    if (!opt.canManage) {
      const label = opt.isCustom
        ? t('wizard.connCustomPill')
        : opt.appInstalled
          ? t('wizard.connDesktopPill')
          : t('wizard.connUninstalledPill');
      return (
        <span
          className={`shrink-0 text-[10.5px] font-medium ${
            selected ? 'text-[var(--ag-text-secondary)]' : 'text-[var(--ag-text-muted)]'
          }`}
        >
          {label}
        </span>
      );
    }
    return (
      <button
        type="button"
        title={
          isManaged
            ? t('wizard.connManagedTitle', { label: opt.managedLabel })
            : t('wizard.connMcpTitle', { label: opt.managedLabel })
        }
        onClick={(ev) => {
          ev.stopPropagation();
          toggleConnection(opt);
        }}
        className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition ${
          isManaged
            ? 'border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] text-[var(--ag-text)] hover:bg-[var(--ag-hover)]'
            : 'border-[var(--ag-border)] bg-transparent text-[var(--ag-text-secondary)] hover:border-[var(--ag-border-strong)] hover:text-[var(--ag-text)]'
        }`}
      >
        {isManaged ? t('wizard.connManagedPill', { label: opt.managedLabel }) : t('wizard.connMcpPill')}
      </button>
    );
  };

  const getOptionTooltip = (opt: WizardAgentOption): string =>
    opt.notice ||
    (opt.installed
      ? t('wizard.agentTooltipInstalled')
      : opt.appInstalled
        ? t('wizard.agentTooltipDesktop')
        : t('wizard.agentTooltipMcp'));

  const renderUndetectedDrawer = (params: {
    open: boolean;
    query: string;
    onQueryChange: (val: string) => void;
    searchRef: React.RefObject<HTMLInputElement>;
    items: WizardAgentOption[];
    totalCount: number;
    onPick: (opt: WizardAgentOption) => void;
    keyPrefix: string;
  }) => {
    if (!params.open) return null;
    return (
      <div className="space-y-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ag-text-muted)]" />
          <input
            ref={params.searchRef}
            type="text"
            spellCheck={false}
            value={params.query}
            onChange={(e) => params.onQueryChange(e.target.value)}
            placeholder={t('wizard.filterAgentsPlaceholder', { total: params.totalCount })}
            className="h-7 w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] pl-8 pr-7 text-[11px] text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-accent)]"
          />
          {params.query && (
            <button
              type="button"
              onClick={() => params.onQueryChange('')}
              className="absolute right-1.5 top-1/2 inline-flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        <div className="grid max-h-[188px] grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
          {params.items.map((opt) => (
            <div
              key={`${params.keyPrefix}-undetected-${opt.key}`}
              title={getOptionTooltip(opt)}
              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--ag-border)] px-2.5 py-1.5 transition hover:border-[var(--ag-border-strong)]"
            >
              <div className="flex min-w-0 items-center gap-2">
                <AgentAvatar
                  name={opt.name}
                  id={opt.catalogId}
                  color={opt.color}
                  size={18}
                  dark={resolvedDark}
                  dimmed
                />
                <span className="truncate text-[11.5px] text-[var(--ag-text-secondary)]">
                  {opt.name}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="text-[10px] text-[var(--ag-text-muted)]">
                  {t('wizard.connUninstalledPill')}
                </span>
                <button
                  type="button"
                  onClick={() => params.onPick(opt)}
                  className="inline-flex h-5 items-center gap-0.5 rounded-md border border-[var(--ag-border)] px-1.5 text-[10px] font-medium text-[var(--ag-text-secondary)] transition hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  <Plus className="h-2.5 w-2.5" />
                  {t('wizard.addAnywayBtn')}
                </button>
              </div>
            </div>
          ))}
          {params.items.length === 0 && (
            <div className="col-span-full py-3 text-center text-[11px] text-[var(--ag-text-muted)]">
              {t('wizard.noAgentsMatch')}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <ModalBackdrop label={handoffMeta ? t('wizard.titleHandoff') : t('wizard.titleNew')} onClose={onClose}>
      <div
        className={`ukihashi-floating flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-[var(--ag-border-strong)] text-xs text-[var(--ag-text)] transition-[max-width] duration-200 ${
          step === 'delegation' && mode === 'peer' ? 'max-w-[780px]' : 'max-w-[660px]'
        }`}
      >
        {/* Sticky Header with minimal 3-step indicator */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--ag-border)] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <h2 className="text-[15px] font-semibold tracking-tight text-[var(--ag-text)]">
              {handoffMeta ? t('wizard.titleHandoff') : t('wizard.titleNew')}
            </h2>
            <div className="hidden items-center gap-1.5 rounded-full bg-[var(--ag-subtle)] px-2.5 py-1 text-[10.5px] sm:inline-flex">
              <button
                type="button"
                data-wizard-ignore-enter="1"
                onClick={() => setStep('mode')}
                className={`inline-flex items-center gap-1 rounded-full transition ${
                  step === 'mode'
                    ? 'font-semibold text-[var(--ag-text)]'
                    : 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
                }`}
              >
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[9.5px] font-semibold ${
                    step === 'mode'
                      ? 'bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
                      : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {step !== 'mode' ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : '1'}
                </span>
                {t('wizard.stepMode')}
              </button>
              <span className="text-[var(--ag-text-muted)] opacity-45">/</span>
              <button
                type="button"
                data-wizard-ignore-enter="1"
                onClick={() => setStep('delegation')}
                className={`inline-flex items-center gap-1 rounded-full transition ${
                  step === 'delegation'
                    ? 'font-semibold text-[var(--ag-text)]'
                    : 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
                }`}
              >
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[9.5px] font-semibold ${
                    step === 'delegation'
                      ? 'bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
                      : step === 'setup'
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'bg-[var(--ag-hover)] text-[var(--ag-text-muted)]'
                  }`}
                >
                  {step === 'setup' ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : '2'}
                </span>
                {mode === 'coordinator' ? t('wizard.stepDelegation') : t('wizard.stepRouting')}
              </button>
              <span className="text-[var(--ag-text-muted)] opacity-45">/</span>
              <button
                type="button"
                data-wizard-ignore-enter="1"
                onClick={() => setStep('setup')}
                className={`inline-flex items-center gap-1 rounded-full transition ${
                  step === 'setup'
                    ? 'font-semibold text-[var(--ag-text)]'
                    : 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
                }`}
              >
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[9.5px] font-semibold ${
                    step === 'setup'
                      ? 'bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
                      : 'bg-[var(--ag-hover)] text-[var(--ag-text-muted)]'
                  }`}
                >
                  3
                </span>
                {t('wizard.stepSetup')}
              </button>
            </div>
          </div>
          <button
            type="button"
            data-wizard-ignore-enter="1"
            onClick={onClose}
            aria-label={t('common.close')}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {handoffMeta && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--ag-border)] bg-[var(--ag-surface)] px-5 py-2 text-[11px] text-[var(--ag-text-secondary)]">
            <span className="flex min-w-0 items-center gap-1.5">
              <ArrowRightLeft className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
              <span className="truncate">
                {t('wizard.handoffPrefix')}
                <strong className="font-medium text-[var(--ag-text)]">
                  {handoffMeta.sourceRoomName}
                </strong>
                {t('wizard.handoffSuffix', {
                  mode:
                    handoffMeta.sourceMode === 'coordinator'
                      ? t('wizard.handoffSourceCoordinator')
                      : t('wizard.handoffSourcePeer'),
                })}
                {handoffMeta.taskCount > 0
                  ? handoffMeta.taskCount === 1
                    ? t('wizard.handoffTasksOne')
                    : t('wizard.handoffTasksMany', { count: handoffMeta.taskCount })
                  : ''}
                {handoffMeta.copyScratchCount > 0
                  ? handoffMeta.copyScratchCount === 1
                    ? t('wizard.handoffScratchOne')
                    : t('wizard.handoffScratchMany', { count: handoffMeta.copyScratchCount })
                  : ''}
              </span>
            </span>
            {onBackToHandoff && (
              <button
                type="button"
                data-wizard-ignore-enter="1"
                onClick={onBackToHandoff}
                className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                {t('wizard.editHandoff')}
              </button>
            )}
          </div>
        )}

        {step === 'mode' ? (
          <>
            {/* STEP 1: Comic Mode Chooser */}
            <div className="ukihashi-tab-panel-in flex-1 overflow-y-auto px-5 py-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[13px] font-medium text-[var(--ag-text)]">
                    {t('wizard.modeHeading')}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[var(--ag-text-muted)]">
                    {t('wizard.modeSubheading')}
                  </p>
                </div>
                {selectedFolderName && (
                  <span
                    title={repoPath ?? undefined}
                    className="inline-flex max-w-[200px] items-center gap-1.5 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1 text-[11px] text-[var(--ag-text-secondary)]"
                  >
                    <FolderGit2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    <span className="truncate">{selectedFolderName}</span>
                  </span>
                )}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {/* Coordinator Card */}
                <button
                  type="button"
                  onClick={() => setMode('coordinator')}
                  onDoubleClick={() => {
                    setMode('coordinator');
                    setStep('delegation');
                  }}
                  aria-pressed={mode === 'coordinator'}
                  className={`group relative flex flex-col rounded-2xl border p-3 text-left transition duration-150 ${
                    mode === 'coordinator'
                      ? 'border-[var(--ag-text)] bg-[var(--ag-canvas)] shadow-md ring-1 ring-[var(--ag-text)]'
                      : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] hover:border-[var(--ag-border-strong)]'
                  }`}
                >
                  <span
                    className={`absolute right-5 top-5 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full border transition ${
                      mode === 'coordinator'
                        ? 'border-[var(--ag-primary-bg)] bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
                        : 'border-black/20 bg-white/85 text-transparent group-hover:border-black/35'
                    }`}
                  >
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>

                  <ModeComicStage mode="coordinator" active={mode === 'coordinator'} />

                  <div className="mt-3 px-1 pb-0.5">
                    <div className="flex items-center gap-1.5">
                      <ChessKingIcon className="h-3.5 w-3.5 text-[var(--ag-text-secondary)]" />
                      <span className="text-[13.5px] font-semibold tracking-tight text-[var(--ag-text)]">
                        {t('common.modeCoordinator')}
                      </span>
                      <span className="rounded-md bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)]">
                        {t('wizard.coordTag')}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--ag-text-secondary)]">
                      {t('wizard.coordDesc')}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px] text-[var(--ag-text-muted)]">
                      <span className="rounded-md bg-[var(--ag-subtle)] px-2 py-0.5">
                        {t('wizard.coordChip1')}
                      </span>
                      <span className="rounded-md bg-[var(--ag-subtle)] px-2 py-0.5">
                        {t('wizard.coordChip2')}
                      </span>
                    </div>
                  </div>
                </button>

                {/* Peer Card */}
                <button
                  type="button"
                  onClick={() => setMode('peer')}
                  onDoubleClick={() => {
                    setMode('peer');
                    setStep('delegation');
                  }}
                  aria-pressed={mode === 'peer'}
                  className={`group relative flex flex-col rounded-2xl border p-3 text-left transition duration-150 ${
                    mode === 'peer'
                      ? 'border-[var(--ag-text)] bg-[var(--ag-canvas)] shadow-md ring-1 ring-[var(--ag-text)]'
                      : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] hover:border-[var(--ag-border-strong)]'
                  }`}
                >
                  <span
                    className={`absolute right-5 top-5 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full border transition ${
                      mode === 'peer'
                        ? 'border-[var(--ag-primary-bg)] bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
                        : 'border-black/20 bg-white/85 text-transparent group-hover:border-black/35'
                    }`}
                  >
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>

                  <ModeComicStage mode="peer" active={mode === 'peer'} />

                  <div className="mt-3 px-1 pb-0.5">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--ag-text-secondary)]" />
                      <span className="text-[13.5px] font-semibold tracking-tight text-[var(--ag-text)]">
                        {t('common.modePeer')}
                      </span>
                      <span className="rounded-md bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)]">
                        {t('wizard.peerTag')}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--ag-text-secondary)]">
                      {t('wizard.peerDesc')}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px] text-[var(--ag-text-muted)]">
                      <span className="rounded-md bg-[var(--ag-subtle)] px-2 py-0.5">
                        {t('wizard.peerChip1')}
                      </span>
                      <span className="rounded-md bg-[var(--ag-subtle)] px-2 py-0.5">
                        {t('wizard.peerChip2')}
                      </span>
                    </div>
                  </div>
                </button>
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--ag-border)] bg-[var(--ag-canvas)] px-5 py-3.5">
              <span className="hidden text-[11px] text-[var(--ag-text-muted)] sm:inline">
                {t('wizard.keyboardHint')}
              </span>
              <div className="ml-auto flex items-center gap-2">
                <button
                  type="button"
                  data-wizard-ignore-enter="1"
                  onClick={onClose}
                  className="h-8 rounded-lg px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => setStep('delegation')}
                  className="ukihashi-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--ag-primary-bg)] px-4 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90"
                >
                  {t('common.next')}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        ) : step === 'delegation' && mode === 'coordinator' ? (
          <>
            {/* STEP 2 (Coordinator only): Comic Worker-Selection Guide */}
            <div className="ukihashi-tab-panel-in flex-1 overflow-y-auto px-5 py-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[13px] font-medium text-[var(--ag-text)]">
                    {t('wizard.delegationHeading')}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[var(--ag-text-muted)]">
                    {t('wizard.delegationSubheading')}
                  </p>
                </div>
                {selectedFolderName && (
                  <span
                    title={repoPath ?? undefined}
                    className="inline-flex max-w-[200px] items-center gap-1.5 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1 text-[11px] text-[var(--ag-text-secondary)]"
                  >
                    <FolderGit2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    <span className="truncate">{selectedFolderName}</span>
                  </span>
                )}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {/* Manual worker pick */}
                <button
                  type="button"
                  onClick={() => setWorkerMode('manual')}
                  onDoubleClick={() => {
                    setWorkerMode('manual');
                    setStep('setup');
                  }}
                  aria-pressed={workerMode === 'manual'}
                  className={`group relative flex flex-col rounded-2xl border p-3 text-left transition duration-150 ${
                    workerMode === 'manual'
                      ? 'border-[var(--ag-text)] bg-[var(--ag-canvas)] shadow-md ring-1 ring-[var(--ag-text)]'
                      : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] hover:border-[var(--ag-border-strong)]'
                  }`}
                >
                  <span
                    className={`absolute right-5 top-5 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full border transition ${
                      workerMode === 'manual'
                        ? 'border-[var(--ag-primary-bg)] bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
                        : 'border-black/20 bg-white/85 text-transparent group-hover:border-black/35'
                    }`}
                  >
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>

                  <DelegationComicStage
                    workerMode="manual"
                    active={workerMode === 'manual'}
                    lead={resolvedLeadOpt ? toComicChar(resolvedLeadOpt) : null}
                    candidates={comicCandidates}
                  />

                  <div className="mt-3 px-1 pb-0.5">
                    <div className="flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5 text-[var(--ag-text-secondary)]" />
                      <span className="text-[13.5px] font-semibold tracking-tight text-[var(--ag-text)]">
                        {t('wizard.manualTitle')}
                      </span>
                      <span className="rounded-md bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)]">
                        {t('wizard.manualTag')}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--ag-text-secondary)]">
                      {t('wizard.manualDesc')}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px] text-[var(--ag-text-muted)]">
                      <span className="rounded-md bg-[var(--ag-subtle)] px-2 py-0.5">
                        {t('wizard.manualChip1')}
                      </span>
                      <span className="rounded-md bg-[var(--ag-subtle)] px-2 py-0.5">
                        {t('wizard.manualChip2')}
                      </span>
                    </div>
                  </div>
                </button>

                {/* Auto recruit by Lead */}
                <button
                  type="button"
                  onClick={() => setWorkerMode('auto')}
                  onDoubleClick={() => {
                    setWorkerMode('auto');
                    setStep('setup');
                  }}
                  aria-pressed={workerMode === 'auto'}
                  className={`group relative flex flex-col rounded-2xl border p-3 text-left transition duration-150 ${
                    workerMode === 'auto'
                      ? 'border-[var(--ag-text)] bg-[var(--ag-canvas)] shadow-md ring-1 ring-[var(--ag-text)]'
                      : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] hover:border-[var(--ag-border-strong)]'
                  }`}
                >
                  <span
                    className={`absolute right-5 top-5 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full border transition ${
                      workerMode === 'auto'
                        ? 'border-[var(--ag-primary-bg)] bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
                        : 'border-black/20 bg-white/85 text-transparent group-hover:border-black/35'
                    }`}
                  >
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>

                  <DelegationComicStage
                    workerMode="auto"
                    active={workerMode === 'auto'}
                    lead={resolvedLeadOpt ? toComicChar(resolvedLeadOpt) : null}
                    candidates={comicCandidates}
                  />

                  <div className="mt-3 px-1 pb-0.5">
                    <div className="flex items-center gap-1.5">
                      <Wand2 className="h-3.5 w-3.5 text-[var(--ag-text-secondary)]" />
                      <span className="text-[13.5px] font-semibold tracking-tight text-[var(--ag-text)]">
                        {t('wizard.autoTitle')}
                      </span>
                      <span className="rounded-md bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)]">
                        {t('wizard.autoTag')}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--ag-text-secondary)]">
                      {t('wizard.autoDesc')}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px] text-[var(--ag-text-muted)]">
                      <span className="rounded-md bg-[var(--ag-subtle)] px-2 py-0.5">
                        {resolvedPoolOpts.length === 1
                          ? t('wizard.autoDetectedOne')
                          : t('wizard.autoDetectedMany', { count: resolvedPoolOpts.length })}
                      </span>
                      <span className="rounded-md bg-[var(--ag-subtle)] px-2 py-0.5">
                        {t('wizard.autoChip2')}
                      </span>
                    </div>
                  </div>
                </button>
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--ag-border)] bg-[var(--ag-canvas)] px-5 py-3.5">
              <button
                type="button"
                data-wizard-ignore-enter="1"
                onClick={() => setStep('mode')}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {t('common.back')}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-wizard-ignore-enter="1"
                  onClick={onClose}
                  className="h-8 rounded-lg px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => setStep('setup')}
                  className="ukihashi-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--ag-primary-bg)] px-4 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90"
                >
                  {t('common.next')}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        ) : step === 'delegation' ? (
          <>
            {/* STEP 2 (Peer only): Visual Collaboration Guide */}
            <div className="ukihashi-tab-panel-in flex-1 overflow-y-auto px-5 py-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[13px] font-medium text-[var(--ag-text)]">
                    {t('wizard.peerStepHeading')}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[var(--ag-text-muted)]">
                    {t('wizard.peerStepSubheading')}
                  </p>
                </div>
                {selectedFolderName && (
                  <span
                    title={repoPath ?? undefined}
                    className="inline-flex max-w-[200px] items-center gap-1.5 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1 text-[11px] text-[var(--ag-text-secondary)]"
                  >
                    <FolderGit2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    <span className="truncate">{selectedFolderName}</span>
                  </span>
                )}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {(
                  [
                    {
                      id: 'mention' as const,
                      icon: AtSign,
                      title: t('wizard.peerCardMentionTitle'),
                      tag: t('wizard.peerCardMentionTag'),
                      desc: t('wizard.peerCardMentionDesc'),
                      chips: [t('wizard.peerCardMentionChip1'), t('wizard.peerCardMentionChip2')],
                    },
                    {
                      id: 'broadcast' as const,
                      icon: Radio,
                      title: t('wizard.peerCardBroadcastTitle'),
                      tag: t('wizard.peerCardBroadcastTag'),
                      desc: t('wizard.peerCardBroadcastDesc'),
                      chips: [t('wizard.peerCardBroadcastChip1'), t('wizard.peerCardBroadcastChip2')],
                    },
                    {
                      id: 'round_robin' as const,
                      icon: Repeat,
                      title: t('wizard.peerCardRoundRobinTitle'),
                      tag: t('wizard.peerCardRoundRobinTag'),
                      desc: t('wizard.peerCardRoundRobinDesc'),
                      chips: [t('wizard.peerCardRoundRobinChip1'), t('wizard.peerCardRoundRobinChip2')],
                    },
                  ] as const
                ).map((card) => {
                  const Icon = card.icon;
                  const active = peerStrategy === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => setPeerStrategy(card.id)}
                      onDoubleClick={() => {
                        setPeerStrategy(card.id);
                        setStep('setup');
                      }}
                      aria-pressed={active}
                      className={`group relative flex flex-col rounded-2xl border p-2.5 text-left transition duration-150 ${
                        active
                          ? 'border-[var(--ag-text)] bg-[var(--ag-canvas)] shadow-md ring-1 ring-[var(--ag-text)]'
                          : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] hover:border-[var(--ag-border-strong)]'
                      }`}
                    >
                      <span
                        className={`absolute right-4 top-4 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full border transition ${
                          active
                            ? 'border-[var(--ag-primary-bg)] bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
                            : 'border-black/20 bg-white/85 text-transparent group-hover:border-black/35'
                        }`}
                      >
                        <Check className="h-3 w-3" strokeWidth={3} />
                      </span>

                      <PeerStrategyComicStage strategy={card.id} active={active} />

                      <div className="mt-2.5 flex flex-1 flex-col px-1 pb-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-secondary)]" />
                          <span className="text-[13px] font-semibold tracking-tight text-[var(--ag-text)]">
                            {card.title}
                          </span>
                          <span className="rounded-md bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--ag-text-secondary)]">
                            {card.tag}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--ag-text-secondary)]">
                          {card.desc}
                        </p>
                        <div className="mt-auto flex flex-wrap gap-1 pt-2.5 text-[9.5px] text-[var(--ag-text-muted)]">
                          {card.chips.map((chip) => (
                            <span key={chip} className="rounded-md bg-[var(--ag-subtle)] px-1.5 py-0.5">
                              {chip}
                            </span>
                          ))}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--ag-border)] bg-[var(--ag-canvas)] px-5 py-3.5">
              <button
                type="button"
                data-wizard-ignore-enter="1"
                onClick={() => setStep('mode')}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {t('common.back')}
              </button>
              <span className="hidden text-[11px] text-[var(--ag-text-muted)] sm:inline">
                {t('wizard.keyboardHint')}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-wizard-ignore-enter="1"
                  onClick={onClose}
                  className="h-8 rounded-lg px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => setStep('setup')}
                  className="ukihashi-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--ag-primary-bg)] px-4 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90"
                >
                  {t('common.next')}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="flex min-h-0 flex-1 flex-col">
            {/* STEP 2: Workspace & Agent Setup */}
            <div className="ukihashi-tab-panel-in flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {/* Live Dynamic Mini Comic Strip */}
              <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-2.5 sm:flex-row sm:items-center">
                <div className="w-full shrink-0 sm:w-[238px]">
                  <ModeComicStage
                    mode={mode}
                    compact
                    active
                    lead={resolvedLeadOpt ? toComicChar(resolvedLeadOpt) : null}
                    followers={resolvedWorkerOpts.map(toComicChar)}
                    soloLead={soloLead}
                    autoRecruit={mode === 'coordinator' && workerMode === 'auto'}
                    candidates={comicCandidates}
                    peers={resolvedPeerOpts.map(toComicChar)}
                  />
                </div>
                <div className="flex min-w-0 flex-1 items-center justify-between gap-2 px-1">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ag-text)]">
                      {mode === 'coordinator' ? (
                        <>
                          <ChessKingIcon className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-secondary)]" />
                          <span>{t('common.modeCoordinator')}</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-secondary)]" />
                          <span>{t('common.modePeer')}</span>
                        </>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-[var(--ag-text-secondary)]">
                      {mode === 'coordinator'
                        ? resolvedLeadOpt
                          ? workerMode === 'auto'
                            ? t('wizard.previewCoordAuto', { lead: resolvedLeadOpt.name })
                            : soloLead || resolvedWorkerOpts.length === 0
                              ? t('wizard.previewCoordSolo', { lead: resolvedLeadOpt.name })
                              : t('wizard.previewCoordSquad', {
                                  lead: resolvedLeadOpt.name,
                                  workers: resolvedWorkerOpts
                                    .map((w) => w.name)
                                    .join(t('common.listSeparator')),
                                })
                          : t('wizard.previewCoordPickLead')
                        : resolvedPeerOpts.length === 0
                          ? t('wizard.previewPeerEmpty', {
                              strategy: activeStrategyMeta.label,
                              budget: turnBudgetLabel,
                            })
                          : `${resolvedPeerOpts.map((p) => p.name).join(' · ')} · ${activeStrategyMeta.label} · ${turnBudgetLabel}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setStep('delegation')}
                      className="rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      {mode === 'coordinator' ? t('wizard.switchDelegation') : t('wizard.switchRouting')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep('mode')}
                      className="rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      {t('wizard.switchMode')}
                    </button>
                  </div>
                </div>
              </div>

              {/* Workspace Name & Folder */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-6">
                  <label
                    htmlFor="wizard-room-name"
                    className="block text-[11.5px] font-medium text-[var(--ag-text-secondary)]"
                  >
                    {t('wizard.roomNameLabel')}
                  </label>
                  <input
                    id="wizard-room-name"
                    ref={nameInputRef}
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={
                      selectedFolderName
                        ? t('wizard.roomNamePlaceholderFolder', { folder: selectedFolderName })
                        : mode === 'coordinator'
                          ? t('wizard.roomNamePlaceholderCoord')
                          : t('wizard.roomNamePlaceholderPeer')
                    }
                    className="h-9 w-full rounded-xl border border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] px-3 text-[12.5px] text-[var(--ag-text)] outline-none transition placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-accent)]"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-6">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-medium text-[var(--ag-text-secondary)]">
                      {t('wizard.projectFolderOptional')}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handlePickFolder()}
                      className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      <FolderPlus className="h-3 w-3" />
                      {repoPath ? t('common.change') : t('wizard.chooseFolderEllipsis')}
                    </button>
                  </div>
                  {repoPath ? (
                    <div className="flex h-9 items-center justify-between gap-2 rounded-xl border border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] px-2.5">
                      <button
                        type="button"
                        onClick={() => void handlePickFolder()}
                        title={repoPath}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-[var(--ag-accent)]" />
                        <span className="truncate font-mono text-[11.5px] text-[var(--ag-text)]">
                          {selectedFolderName}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRepoPath(null)}
                        title={t('wizard.clearFolderTitle')}
                        aria-label={t('wizard.clearFolderAria')}
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handlePickFolder()}
                      title={t('wizard.scratchTitle')}
                      className="flex h-9 w-full items-center gap-2 rounded-xl border border-dashed border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] px-2.5 text-left transition hover:border-[var(--ag-accent)]"
                    >
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                      <span className="truncate text-[11.5px] text-[var(--ag-text-muted)]">
                        {t('wizard.scratchPlaceholder')}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {uniqueProjects.length > 0 && (
                <div className="-mt-1.5 flex flex-wrap items-center gap-1">
                  <span className="mr-0.5 text-[10px] text-[var(--ag-text-muted)]">
                    {t('wizard.existingProjects')}
                  </span>
                  {uniqueProjects.slice(0, 6).map((proj) => {
                    const label = proj.split(/[/\\]/).filter(Boolean).pop() || proj;
                    const active = repoPath?.replace(/[/\\]+$/, '') === proj;
                    return (
                      <button
                        key={proj}
                        type="button"
                        onClick={() => setRepoPath(active ? null : proj)}
                        title={proj}
                        className={`inline-flex h-5 max-w-[150px] items-center gap-1 rounded-md border px-2 text-[10.5px] transition ${
                          active
                            ? 'border-[var(--ag-border-strong)] bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                            : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                        }`}
                      >
                        <FolderGit2 className="h-2.5 w-2.5 shrink-0 opacity-65" />
                        <span className="truncate">{label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Provider Configuration Section */}
              <div className="space-y-4 border-t border-[var(--ag-border)] pt-3.5">
                {showProviderGuide && (
                  <Step3ProviderModeGuide
                    onDismiss={() => {
                      markProviderGuideSeen();
                      setShowProviderGuide(false);
                    }}
                  />
                )}
                {mode === 'coordinator' ? (
                  <>
                    {/* 1. Pick Lead */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--ag-text)]">
                            <ChessKingIcon className="h-3.5 w-3.5 text-[var(--ag-text-secondary)]" />
                            {t('wizard.pickLeadHeading')}
                          </span>
                          <span className="hidden text-[10px] text-[var(--ag-text-muted)] sm:inline">
                            {t('wizard.toggleBadgeHint')}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {!showProviderGuide && (
                            <button
                              type="button"
                              onClick={() => setShowProviderGuide(true)}
                              className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                            >
                              <Play className="h-2.5 w-2.5" />
                              <span>{t('providerGuide.reopenBtn')}</span>
                            </button>
                          )}
                          {(leadSection.totalUndetected > 0 || leadExpanded) && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = !leadExpanded;
                                setLeadExpanded(next);
                                if (!next) setLeadQuery('');
                                else requestAnimationFrame(() => leadSearchRef.current?.focus());
                              }}
                              className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10.5px] font-medium transition ${
                                leadExpanded
                                  ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                                  : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                              }`}
                            >
                              {leadExpanded ? (
                                <>
                                  <ChevronUp className="h-3 w-3" />
                                  {t('wizard.collapseCatalog')}
                                </>
                              ) : (
                                <>
                                  <span>
                                    {t('wizard.expandCatalog', {
                                      total: leadSection.totalUndetected,
                                    })}
                                  </span>
                                  <ChevronDown className="h-3 w-3" />
                                </>
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openInlineCustomInput('lead')}
                            title={t('wizard.customAgentBtn')}
                            className="inline-flex h-6 items-center gap-0.5 rounded-md px-1.5 text-[10.5px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                          >
                            <Plus className="h-3 w-3" />
                            <span>{t('wizard.customAgentBtn')}</span>
                          </button>
                        </div>
                      </div>

                      {renderInlineCustomRow('lead')}

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {leadSection.detected.map((opt) => {
                          const isLead = leadKey === opt.key;
                          return (
                            <div
                              key={`lead-${opt.key}`}
                              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                                isLead
                                  ? 'border-[var(--ag-text)] bg-[var(--ag-canvas)] shadow-sm'
                                  : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleSelectLead(opt.key)}
                                title={getOptionTooltip(opt)}
                                aria-pressed={isLead}
                                className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch text-left"
                              >
                                <AgentAvatar
                                  name={opt.name}
                                  id={opt.catalogId}
                                  color={opt.color}
                                  size={22}
                                  dark={resolvedDark}
                                  status={opt.installed || opt.appInstalled ? 'listening' : 'none'}
                                  ringClass="ring-[var(--ag-canvas)]"
                                />
                                <span className="truncate text-[12px] font-medium text-[var(--ag-text)]">
                                  {opt.name}
                                </span>
                              </button>
                              {renderConnectionPill(opt, isLead)}
                            </div>
                          );
                        })}
                      </div>

                      {renderUndetectedDrawer({
                        open: leadExpanded,
                        query: leadQuery,
                        onQueryChange: setLeadQuery,
                        searchRef: leadSearchRef,
                        items: leadSection.undetected,
                        totalCount: leadSection.totalUndetected,
                        onPick: (opt) => {
                          handleSelectLead(opt.key);
                          setLeadExpanded(false);
                          setLeadQuery('');
                        },
                        keyPrefix: 'lead',
                      })}
                    </div>

                    {/* 2. Pick Workers / Solo Lead / Auto Recruit */}
                    <div className="space-y-2 border-t border-[var(--ag-border)] pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--ag-text)]">
                          {workerMode === 'auto' ? (
                            <Wand2 className="h-3.5 w-3.5 text-[var(--ag-text-secondary)]" />
                          ) : (
                            <UserPlus className="h-3.5 w-3.5 text-[var(--ag-text-secondary)]" />
                          )}
                          {t('wizard.pickWorkersHeading')}
                        </span>
                        <div className="inline-flex rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-0.5 text-[10.5px]">
                          <button
                            type="button"
                            onClick={() => {
                              setWorkerMode('manual');
                              setSoloLead(false);
                            }}
                            className={`rounded-md px-2 py-0.5 font-medium transition ${
                              workerMode === 'manual' && !soloLead
                                ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                                : 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
                            }`}
                          >
                            {t('wizard.segmentManual')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setWorkerMode('auto')}
                            className={`rounded-md px-2 py-0.5 font-medium transition ${
                              workerMode === 'auto'
                                ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                                : 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
                            }`}
                          >
                            {t('wizard.segmentAuto')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setWorkerMode('manual');
                              setSoloLead(true);
                            }}
                            className={`rounded-md px-2 py-0.5 font-medium transition ${
                              workerMode === 'manual' && soloLead
                                ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                                : 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
                            }`}
                          >
                            {t('wizard.segmentSolo')}
                          </button>
                        </div>
                      </div>

                      {workerMode === 'auto' ? (
                        <div className="space-y-2 rounded-xl border border-dashed border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] px-3 py-2.5 text-[11px] leading-relaxed text-[var(--ag-text-secondary)]">
                          <p>
                            {t('wizard.autoBoxP1')}
                            <strong className="text-[var(--ag-text)]">
                              {resolvedLeadOpt?.name ?? t('common.lead')}
                            </strong>
                            {t('wizard.autoBoxP2')}
                            <code className="rounded bg-[var(--ag-hover)] px-1 font-mono text-[10px]">
                              ukihashi_recruit_agent
                            </code>
                            {t('wizard.autoBoxP3')}
                            <code className="rounded bg-[var(--ag-hover)] px-1 font-mono text-[10px]">
                              ukihashi_ask_agent
                            </code>
                            {t('wizard.autoBoxP4')}
                          </p>
                          {resolvedPoolOpts.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[10px] text-[var(--ag-text-muted)]">
                                {t('wizard.autoPoolCount', { count: resolvedPoolOpts.length })}
                              </span>
                              {resolvedPoolOpts.map((cand) => (
                                <span
                                  key={`auto-pool-${cand.key}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-1.5 py-0.5 text-[10.5px] text-[var(--ag-text)]"
                                >
                                  <AgentAvatar
                                    name={cand.name}
                                    id={cand.catalogId}
                                    color={cand.color}
                                    size={14}
                                    dark={resolvedDark}
                                  />
                                  <span>{cand.name}</span>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p className="text-[10.5px] text-[var(--ag-text-muted)]">
                              {t('wizard.autoPoolEmpty')}
                            </p>
                          )}
                        </div>
                      ) : soloLead ? (
                        <div className="rounded-xl border border-dashed border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] px-3 py-2.5 text-[11px] leading-relaxed text-[var(--ag-text-secondary)]">
                          {t('wizard.soloBoxBefore')}
                          <strong className="text-[var(--ag-text)]">
                            {resolvedLeadOpt?.name ?? '—'}
                          </strong>
                          {t('wizard.soloBoxAfter')}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[10.5px] text-[var(--ag-text-muted)]">
                              {workerKeys.length > 0 ? `${workerKeys.length} / ${workersSection.detected.length}` : ''}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              {(workersSection.totalUndetected > 0 || workersExpanded) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = !workersExpanded;
                                    setWorkersExpanded(next);
                                    if (!next) setWorkersQuery('');
                                    else
                                      requestAnimationFrame(() =>
                                        workersSearchRef.current?.focus()
                                      );
                                  }}
                                  className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10.5px] font-medium transition ${
                                    workersExpanded
                                      ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                                      : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                                  }`}
                                >
                                  {workersExpanded ? (
                                    <>
                                      <ChevronUp className="h-3 w-3" />
                                      {t('wizard.collapseCatalog')}
                                    </>
                                  ) : (
                                    <>
                                      <span>
                                        {t('wizard.expandCatalog', {
                                          total: workersSection.totalUndetected,
                                        })}
                                      </span>
                                      <ChevronDown className="h-3 w-3" />
                                    </>
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openInlineCustomInput('worker')}
                                title={t('wizard.customAgentBtn')}
                                className="inline-flex h-6 items-center gap-0.5 rounded-md px-1.5 text-[10.5px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                              >
                                <Plus className="h-3 w-3" />
                                <span>{t('wizard.customAgentBtn')}</span>
                              </button>
                            </div>
                          </div>

                          {renderInlineCustomRow('worker')}

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {workersSection.detected.map((opt) => {
                              const checked = workerKeys.includes(opt.key);
                              return (
                                <div
                                  key={`worker-${opt.key}`}
                                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                                    checked
                                      ? 'border-[var(--ag-text)] bg-[var(--ag-canvas)] shadow-sm'
                                      : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)]'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleToggleWorker(opt.key)}
                                    title={getOptionTooltip(opt)}
                                    aria-pressed={checked}
                                    className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch text-left"
                                  >
                                    <span
                                      className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border transition ${
                                        checked
                                          ? 'border-[var(--ag-primary-bg)] bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
                                          : 'border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] text-transparent'
                                      }`}
                                    >
                                      <Check className="h-2.5 w-2.5" strokeWidth={3} />
                                    </span>
                                    <AgentAvatar
                                      name={opt.name}
                                      id={opt.catalogId}
                                      color={opt.color}
                                      size={20}
                                      dark={resolvedDark}
                                      status={opt.installed || opt.appInstalled ? 'listening' : 'none'}
                                      ringClass="ring-[var(--ag-canvas)]"
                                    />
                                    <span className="truncate text-[12px] font-medium text-[var(--ag-text)]">
                                      {opt.name}
                                    </span>
                                  </button>
                                  {renderConnectionPill(opt, checked)}
                                </div>
                              );
                            })}
                          </div>

                          {renderUndetectedDrawer({
                            open: workersExpanded,
                            query: workersQuery,
                            onQueryChange: setWorkersQuery,
                            searchRef: workersSearchRef,
                            items: workersSection.undetected,
                            totalCount: workersSection.totalUndetected,
                            onPick: (opt) => {
                              handleToggleWorker(opt.key);
                            },
                            keyPrefix: 'worker',
                          })}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    {/* Peer Mode: Prompt-free Participants + Compact Mechanics */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11.5px] font-medium text-[var(--ag-text)]">
                          {t('wizard.peerMembersHeading')}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          {!showProviderGuide && (
                            <button
                              type="button"
                              onClick={() => setShowProviderGuide(true)}
                              className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                            >
                              <Play className="h-2.5 w-2.5" />
                              <span>{t('providerGuide.reopenBtn')}</span>
                            </button>
                          )}
                          {peerKeys.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setPeerKeys([])}
                              className="inline-flex h-6 items-center rounded-md px-1.5 text-[10.5px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                            >
                              {t('common.clear')}
                            </button>
                          )}
                          {(peersSection.totalUndetected > 0 || peersExpanded) && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = !peersExpanded;
                                setPeersExpanded(next);
                                if (!next) setPeersQuery('');
                                else requestAnimationFrame(() => peersSearchRef.current?.focus());
                              }}
                              className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10.5px] font-medium transition ${
                                peersExpanded
                                  ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                                  : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                              }`}
                            >
                              {peersExpanded ? (
                                <>
                                  <ChevronUp className="h-3 w-3" />
                                  {t('wizard.collapseCatalog')}
                                </>
                              ) : (
                                <>
                                  <span>
                                    {t('wizard.expandCatalog', {
                                      total: peersSection.totalUndetected,
                                    })}
                                  </span>
                                  <ChevronDown className="h-3 w-3" />
                                </>
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openInlineCustomInput('peer')}
                            title={t('wizard.customAgentBtn')}
                            className="inline-flex h-6 items-center gap-0.5 rounded-md px-1.5 text-[10.5px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                          >
                            <Plus className="h-3 w-3" />
                            <span>{t('wizard.customAgentBtn')}</span>
                          </button>
                        </div>
                      </div>

                      {renderInlineCustomRow('peer')}

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {peersSection.detected.map((opt) => {
                          const checked = peerKeys.includes(opt.key);
                          return (
                            <div
                              key={`peer-${opt.key}`}
                              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                                checked
                                  ? 'border-[var(--ag-text)] bg-[var(--ag-canvas)] shadow-sm'
                                  : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleTogglePeer(opt.key)}
                                title={getOptionTooltip(opt)}
                                aria-pressed={checked}
                                className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch text-left"
                              >
                                <span
                                  className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border transition ${
                                    checked
                                      ? 'border-[var(--ag-primary-bg)] bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
                                      : 'border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] text-transparent'
                                  }`}
                                >
                                  <Check className="h-2.5 w-2.5" strokeWidth={3} />
                                </span>
                                <AgentAvatar
                                  name={opt.name}
                                  id={opt.catalogId}
                                  color={opt.color}
                                  size={20}
                                  dark={resolvedDark}
                                  status={opt.installed || opt.appInstalled ? 'listening' : 'none'}
                                  ringClass="ring-[var(--ag-canvas)]"
                                />
                                <span className="truncate text-[12px] font-medium text-[var(--ag-text)]">
                                  {opt.name}
                                </span>
                              </button>
                              {renderConnectionPill(opt, checked)}
                            </div>
                          );
                        })}
                      </div>

                      {renderUndetectedDrawer({
                        open: peersExpanded,
                        query: peersQuery,
                        onQueryChange: setPeersQuery,
                        searchRef: peersSearchRef,
                        items: peersSection.undetected,
                        totalCount: peersSection.totalUndetected,
                        onPick: (opt) => {
                          handleTogglePeer(opt.key);
                        },
                        keyPrefix: 'peer',
                      })}

                      <p className="text-[10.5px] text-[var(--ag-text-muted)]">
                        {t('wizard.peerMembersHint')}
                      </p>
                    </div>

                    {/* Lightweight room mechanics: Delivery + Turn Budget */}
                    <div className="flex flex-col gap-2.5 border-t border-[var(--ag-border)] pt-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10.5px] font-medium text-[var(--ag-text-secondary)]">
                            {t('wizard.routingLabel')}
                          </span>
                          <span className="text-[10px] text-[var(--ag-text-muted)]">
                            · {activeStrategyMeta.hint}
                          </span>
                        </div>
                        <div className="inline-flex rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-0.5">
                          {peerStrategyMeta.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setPeerStrategy(item.id)}
                              className={`h-6 rounded-md px-2 text-[10.5px] font-medium transition ${
                                peerStrategy === item.id
                                  ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                                  : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
                              }`}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="text-[10.5px] font-medium text-[var(--ag-text-secondary)]">
                          {t('wizard.autoRelayCapLabel')}
                        </div>
                        <div className="inline-flex rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-0.5">
                          {turnBudgetPresets.map((preset) => (
                            <button
                              key={preset.value}
                              type="button"
                              onClick={() => setMaxAutoTurns(preset.value)}
                              className={`h-6 rounded-md px-2 text-[10.5px] font-medium transition ${
                                maxAutoTurns === preset.value
                                  ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                                  : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--ag-border)] bg-[var(--ag-canvas)] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setStep('delegation')}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {t('common.back')}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 rounded-lg px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={!canSubmit}
                  className="ukihashi-press h-8 rounded-lg bg-[var(--ag-primary-bg)] px-4 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {submitLabel}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </ModalBackdrop>
  );
};
