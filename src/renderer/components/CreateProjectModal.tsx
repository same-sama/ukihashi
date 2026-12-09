import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  GitBranch,
  LoaderCircle,
  X,
} from 'lucide-react';
import type { ProjectDirInfo } from '../../shared/types';
import {
  extractParentDirs,
  formatHomeShortPath,
  getFolderBaseName,
  isValidSingleFolderSegment,
  joinDisplayPath,
  normalizeProjectPath,
  sanitizeProjectFolderName,
} from '../../shared/project-dir';
import { useT } from '../i18n';
import { creationMessages } from '../i18n/messages/creation';

export type ProjectAddKind = 'create' | 'existing';

export interface CreateProjectSubmitResult {
  repoPath: string;
  displayName: string;
  gitInitialized: boolean;
  openCreateRoom: boolean;
}

interface CreateProjectModalProps {
  existingProjects: string[];
  defaultParentDir?: string | null;
  onPickDirectory: (options?: { title?: string }) => Promise<string | null>;
  onInspectProjectDir: (
    dirPath: string,
    options?: { initGit?: boolean }
  ) => Promise<ProjectDirInfo>;
  onCreateProjectDir: (input: {
    parentDir: string;
    folderName: string;
    initGit?: boolean;
  }) => Promise<{
    path: string;
    isGit: boolean;
    baseBranch: string | null;
    gitInitialized: boolean;
  }>;
  onComplete: (result: CreateProjectSubmitResult) => void;
  onClose: () => void;
}

const INK = '#18181b';

const ProjectModeComic: React.FC<{ kind: ProjectAddKind; active: boolean }> = ({
  kind,
  active,
}) => {
  const { t } = useT(creationMessages);
  const patternId = React.useId();

  return (
    <div
      className={`ukihashi-comic-panel relative overflow-hidden rounded-xl border border-black/10 dark:border-white/[0.12] ${
        active ? 'ukihashi-comic-active' : ''
      }`}
    >
      <svg
        viewBox="0 0 220 78"
        className="block h-[72px] w-full select-none"
        role="img"
        aria-label={kind === 'create' ? t('project.comicCreateAria') : t('project.comicImportAria')}
      >
        <defs>
          <pattern id={patternId} width="12" height="12" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="0.85" fill={INK} opacity="0.065" />
          </pattern>
        </defs>

        <rect width="220" height="78" fill="var(--ag-comic-paper)" />
        <rect width="220" height="78" fill={`url(#${patternId})`} />
        <rect
          x="5"
          y="5"
          width="210"
          height="68"
          rx="7"
          fill="none"
          stroke={INK}
          strokeWidth="0.9"
          opacity="0.1"
        />
        <path
          d="M 18 65 Q 110 62.5 202 65"
          fill="none"
          stroke={INK}
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.3"
        />

        {kind === 'create' ? (
          <>
            {/* Cute sparkles around the brand-new folder */}
            <g stroke="#f59e0b" strokeWidth="1.6" strokeLinecap="round" opacity="0.85">
              <path d="M 52 24 L 52 18 M 49 21 L 55 21" />
              <path d="M 118 16 L 121 12" />
              <path d="M 74 16 L 71 12" />
            </g>

            {/* Brand-new folder character growing crisp black stick arms & legs */}
            <g transform="translate(92, 64)">
              <ellipse cx={0} cy={1} rx={19} ry={3} fill={INK} opacity={0.11} />
              <g className="ukihashi-comic-bob-1">
                {/* Legs */}
                <path
                  d="M -7 -16 Q -10 -8 -10 -3"
                  fill="none"
                  stroke={INK}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                />
                <ellipse cx={-12} cy={-2} rx={4.2} ry={2.1} fill={INK} />
                <path
                  d="M 7 -16 Q 10 -8 10 -3"
                  fill="none"
                  stroke={INK}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                />
                <ellipse cx={12} cy={-2} rx={4.2} ry={2.1} fill={INK} />

                {/* Waving arms */}
                <path
                  d="M -18 -29 Q -28 -33 -32 -42"
                  fill="none"
                  stroke={INK}
                  strokeWidth={2.4}
                  strokeLinecap="round"
                />
                <circle cx={-32.4} cy={-43} r={2.2} fill={INK} />
                <path
                  d="M 18 -29 Q 29 -33 32 -42"
                  fill="none"
                  stroke={INK}
                  strokeWidth={2.4}
                  strokeLinecap="round"
                />
                <circle cx={32.4} cy={-43} r={2.2} fill={INK} />

                {/* Folder back & crisp blank sheet peeking out */}
                <path
                  d="M -19 -42 L -6 -42 L -2 -38 L 19 -38 Q 21 -38 21 -36 L 21 -18 Q 21 -15 18 -15 L -18 -15 Q -21 -15 -21 -18 L -21 -40 Q -21 -42 -19 -42 Z"
                  fill="#fde68a"
                  stroke={INK}
                  strokeWidth={1.8}
                  strokeLinejoin="round"
                />
                <rect
                  x={-11}
                  y={-47}
                  width={22}
                  height={14}
                  rx={2.5}
                  fill="#ffffff"
                  stroke={INK}
                  strokeWidth={1.5}
                />
                {/* Folder front flap */}
                <path
                  d="M -21 -35 L 21 -35 L 20 -18 Q 20 -15 17 -15 L -17 -15 Q -20 -15 -20 -18 Z"
                  fill="#fbbf24"
                  stroke={INK}
                  strokeWidth={1.8}
                  strokeLinejoin="round"
                />
                {/* Plus emblem on front */}
                <circle cx={0} cy={-25} r={6.2} fill="#ffffff" stroke={INK} strokeWidth={1.35} />
                <path d="M -3 -25 L 3 -25 M 0 -28 L 0 -22" stroke={INK} strokeWidth={1.7} strokeLinecap="round" />
              </g>
            </g>

            {/* Tiny comic speech pill */}
            <g transform="translate(158, 30)">
              <rect x={-26} y={-11} width={52} height={20} rx={10} fill="#ffffff" stroke={INK} strokeWidth={1.5} />
              <path d="M -19 9 L -25 13 L -13 9 Z" fill="#ffffff" stroke={INK} strokeWidth={1.3} strokeLinejoin="round" />
              <line x1={-19} y1={8.4} x2={-13.5} y2={8.4} stroke="#ffffff" strokeWidth={2} />
              <text
                x={0}
                y={2.3}
                textAnchor="middle"
                fill={INK}
                fontSize={8.8}
                fontWeight="700"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                {t('project.comicBubbleNew')}
              </text>
            </g>
          </>
        ) : (
          <>
            {/* Walking existing folder carrying code pages */}
            <g transform="translate(66, 64)">
              <ellipse cx={0} cy={1} rx={17} ry={2.8} fill={INK} opacity={0.11} />
              <g className="ukihashi-comic-dust" stroke={INK} strokeWidth={1.25} fill="none" strokeLinecap="round" opacity={0.4}>
                <path d="M -23 -4 C -27 -5 -27 -9 -23 -10" />
                <path d="M -29 -2.5 L -34 -2.5" />
              </g>
              <g className="ukihashi-comic-stride-f1">
                {/* Walking legs */}
                <path d="M -6 -16 Q -11 -9 -14 -3" fill="none" stroke={INK} strokeWidth={2.4} strokeLinecap="round" />
                <ellipse cx={-15.5} cy={-2} rx={3.9} ry={2} transform="rotate(18 -15.5 -2)" fill={INK} />
                <path d="M 6 -16 Q 11 -9 13 -2" fill="none" stroke={INK} strokeWidth={2.4} strokeLinecap="round" />
                <ellipse cx={15.5} cy={-1.8} rx={4.1} ry={2} transform="rotate(-10 15.5 -1.8)" fill={INK} />

                {/* Swinging arms */}
                <path d="M -16 -28 Q -24 -25 -26 -19" fill="none" stroke={INK} strokeWidth={2.3} strokeLinecap="round" />
                <circle cx={-26.2} cy={-18.5} r={2} fill={INK} />
                <path d="M 16 -28 Q 24 -30 27 -36" fill="none" stroke={INK} strokeWidth={2.3} strokeLinecap="round" />
                <circle cx={27.3} cy={-36.5} r={2} fill={INK} />

                {/* Folder with code sheets */}
                <path
                  d="M -17 -41 L -5 -41 L -1 -37 L 17 -37 Q 19 -37 19 -35 L 19 -18 Q 19 -15 16 -15 L -16 -15 Q -19 -15 -19 -18 L -19 -39 Q -19 -41 -17 -41 Z"
                  fill="#e4e4e7"
                  stroke={INK}
                  strokeWidth={1.75}
                  strokeLinejoin="round"
                />
                <rect x={-12} y={-46} width={22} height={14} rx={2} fill="#ffffff" stroke={INK} strokeWidth={1.4} />
                <line x1={-8} y1={-42} x2={5} y2={-42} stroke={INK} strokeWidth={1.3} strokeLinecap="round" opacity={0.65} />
                <line x1={-8} y1={-38.5} x2={1} y2={-38.5} stroke={INK} strokeWidth={1.3} strokeLinecap="round" opacity={0.45} />
                <path
                  d="M -19 -34 L 19 -34 L 18 -18 Q 18 -15 15 -15 L -15 -15 Q -18 -15 -18 -18 Z"
                  fill="#f4f4f5"
                  stroke={INK}
                  strokeWidth={1.75}
                  strokeLinejoin="round"
                />
                {/* Tiny git-branch glyph */}
                <circle cx={-4} cy={-26.5} r={1.8} fill={INK} />
                <circle cx={4} cy={-26.5} r={1.8} fill={INK} />
                <circle cx={-4} cy={-20.5} r={1.8} fill={INK} />
                <path d="M -4 -24.7 L -4 -22.3 M 4 -24.7 Q 4 -22.5 -2.2 -21.2" fill="none" stroke={INK} strokeWidth={1.3} strokeLinecap="round" />
              </g>
            </g>

            {/* Animated dashed relay arrow */}
            <path
              d="M 101 38 Q 118 28 133 38"
              fill="none"
              stroke={INK}
              strokeWidth={1.6}
              strokeDasharray="3.5 3"
              strokeLinecap="round"
              opacity={0.45}
              className="ukihashi-comic-dash"
            />
            <path d="M 129 33 L 134 38.5 L 128 41.5" fill="none" stroke={INK} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" opacity={0.5} />

            {/* Miniature Ukihashi project list slot receiving the folder */}
            <g transform="translate(168, 39)">
              <rect x={-26} y={-20} width={52} height={40} rx={8} fill="#ffffff" stroke={INK} strokeWidth={1.6} />
              <line x1={-16} y1={-9} x2={12} y2={-9} stroke={INK} strokeWidth={2.2} strokeLinecap="round" opacity={0.8} />
              <line x1={-16} y1={-1} x2={6} y2={-1} stroke={INK} strokeWidth={1.6} strokeLinecap="round" opacity={0.35} />
              <line x1={-16} y1={7} x2={14} y2={7} stroke={INK} strokeWidth={1.6} strokeLinecap="round" opacity={0.35} />
              <circle cx={21} cy={-15} r={7.5} fill="#10b981" stroke={INK} strokeWidth={1.4} />
              <path d="M 18 -15 L 20.2 -12.8 L 24.4 -17.4" fill="none" stroke="#ffffff" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
            </g>
          </>
        )}
      </svg>
    </div>
  );
};

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({
  existingProjects,
  defaultParentDir = null,
  onPickDirectory,
  onInspectProjectDir,
  onCreateProjectDir,
  onComplete,
  onClose,
}) => {
  const { t } = useT(creationMessages);
  const recentParents = useMemo(() => {
    const derived = extractParentDirs(existingProjects);
    const preferred = defaultParentDir ? normalizeProjectPath(defaultParentDir) : '';
    if (!preferred) return derived;
    return [preferred, ...derived.filter((d) => d !== preferred)];
  }, [existingProjects, defaultParentDir]);

  const [kind, setKind] = useState<ProjectAddKind>('create');
  const [projectName, setProjectName] = useState('');
  const [parentDir, setParentDir] = useState<string>(() => recentParents[0] ?? '');
  const [customFolderName, setCustomFolderName] = useState('');
  const [folderEditedManually, setFolderEditedManually] = useState(false);
  const [createInitGit, setCreateInitGit] = useState(true);

  const [existingDir, setExistingDir] = useState<string>('');
  const [existingInfo, setExistingInfo] = useState<ProjectDirInfo | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [existingInitGit, setExistingInitGit] = useState(false);
  const [nameEditedManuallyForExisting, setNameEditedManuallyForExisting] = useState(false);

  const [submittingAction, setSubmittingAction] = useState<'only' | 'workspace' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    requestAnimationFrame(() => nameInputRef.current?.focus());
  }, [kind]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submittingAction) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submittingAction]);

  const effectiveFolderName = useMemo(() => {
    if (folderEditedManually) return customFolderName.trim();
    return sanitizeProjectFolderName(projectName);
  }, [folderEditedManually, customFolderName, projectName]);

  const folderDiffersFromName =
    Boolean(projectName.trim()) && effectiveFolderName !== projectName.trim();

  const targetPreviewPath = useMemo(() => {
    if (!parentDir || !effectiveFolderName) return '';
    return joinDisplayPath(parentDir, effectiveFolderName);
  }, [parentDir, effectiveFolderName]);

  const existingNormalizedSet = useMemo(
    () => new Set(existingProjects.map((p) => normalizeProjectPath(p)).filter(Boolean)),
    [existingProjects]
  );

  const alreadyRegisteredPath = useMemo(() => {
    const candidate =
      kind === 'create'
        ? normalizeProjectPath(targetPreviewPath)
        : normalizeProjectPath(existingDir);
    if (!candidate) return false;
    return existingNormalizedSet.has(candidate);
  }, [kind, targetPreviewPath, existingDir, existingNormalizedSet]);

  const handlePickParent = async () => {
    const picked = await onPickDirectory({ title: t('project.pickParentTitle') });
    if (picked) {
      setParentDir(normalizeProjectPath(picked));
      setError(null);
      requestAnimationFrame(() => nameInputRef.current?.focus());
    }
  };

  const handlePickExisting = async () => {
    const picked = await onPickDirectory({ title: t('project.pickExistingTitle') });
    if (!picked) return;
    const normalized = normalizeProjectPath(picked);
    setExistingDir(normalized);
    setExistingInitGit(false);
    setError(null);
    const folderLabel = getFolderBaseName(normalized);
    if (!nameEditedManuallyForExisting || !projectName.trim()) {
      setProjectName(folderLabel);
      setNameEditedManuallyForExisting(false);
    }
    setInspecting(true);
    try {
      const info = await onInspectProjectDir(normalized);
      setExistingInfo(info);
    } catch {
      setExistingInfo(null);
    } finally {
      setInspecting(false);
    }
  };

  const canSubmit = useMemo(() => {
    if (submittingAction) return false;
    if (kind === 'create') {
      return (
        Boolean(projectName.trim()) &&
        Boolean(parentDir.trim()) &&
        isValidSingleFolderSegment(effectiveFolderName)
      );
    }
    return Boolean(existingDir.trim()) && Boolean(projectName.trim());
  }, [submittingAction, kind, projectName, parentDir, effectiveFolderName, existingDir]);

  const submitProject = async (openCreateRoom: boolean) => {
    if (!canSubmit) {
      if (kind === 'create') {
        if (!projectName.trim()) setError(t('project.errNameRequired'));
        else if (!isValidSingleFolderSegment(effectiveFolderName))
          setError(t('project.errInvalidFolder'));
        else if (!parentDir.trim()) setError(t('project.errParentRequired'));
      } else {
        if (!existingDir.trim()) setError(t('project.errExistingRequired'));
        else if (!projectName.trim()) setError(t('project.errDisplayNameRequired'));
      }
      return;
    }

    setSubmittingAction(openCreateRoom ? 'workspace' : 'only');
    setError(null);
    try {
      const displayName = projectName.trim();
      if (kind === 'create') {
        const res = await onCreateProjectDir({
          parentDir,
          folderName: effectiveFolderName,
          initGit: createInitGit,
        });
        onComplete({
          repoPath: normalizeProjectPath(res.path),
          displayName,
          gitInitialized: res.gitInitialized,
          openCreateRoom,
        });
        onClose();
      } else {
        const info = await onInspectProjectDir(existingDir, {
          initGit: existingInitGit && !existingInfo?.isGit,
        });
        if (!info.exists || !info.isDirectory) {
          setError(t('project.errFolderNotFound', { path: existingDir }));
          return;
        }
        onComplete({
          repoPath: normalizeProjectPath(info.path),
          displayName,
          gitInitialized: Boolean(info.gitInitialized),
          openCreateRoom,
        });
        onClose();
      }
    } catch (err) {
      setError((err as Error).message || t('project.errAddFailed'));
    } finally {
      setSubmittingAction(null);
    }
  };

  return (
    <div
      className="ukihashi-modal fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[6px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submittingAction) onClose();
      }}
    >
      <form
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) {
            e.preventDefault();
          }
        }}
        onSubmit={(e) => {
          e.preventDefault();
          void submitProject(true);
        }}
        className="ukihashi-floating flex max-h-[90vh] w-full max-w-[540px] flex-col overflow-hidden rounded-2xl border border-[var(--ag-border-strong)] text-xs text-[var(--ag-text)]"
      >
        {/* Sticky Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--ag-border)] px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-[var(--ag-text)]">
              {t('project.title')}
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--ag-text-muted)]">
              {t('project.subtitle')}
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(submittingAction)}
            onClick={onClose}
            aria-label={t('common.close')}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="ukihashi-tab-panel-in flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Two comic mode cards */}
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                {
                  id: 'create',
                  title: t('project.cardCreateTitle'),
                  desc: t('project.cardCreateDesc'),
                  icon: <FolderPlus className="h-3.5 w-3.5 text-[var(--ag-text-secondary)]" />,
                },
                {
                  id: 'existing',
                  title: t('project.cardImportTitle'),
                  desc: t('project.cardImportDesc'),
                  icon: <FolderOpen className="h-3.5 w-3.5 text-[var(--ag-text-secondary)]" />,
                },
              ] as const
            ).map((card) => {
              const selected = kind === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => {
                    setKind(card.id);
                    setError(null);
                  }}
                  aria-pressed={selected}
                  className={`group relative flex flex-col rounded-2xl border p-2.5 text-left transition duration-150 ${
                    selected
                      ? 'border-[var(--ag-text)] bg-[var(--ag-canvas)] shadow-sm ring-1 ring-[var(--ag-text)]'
                      : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] hover:border-[var(--ag-border-strong)]'
                  }`}
                >
                  <span
                    className={`absolute right-4 top-4 z-10 inline-flex h-4 w-4 items-center justify-center rounded-full border transition ${
                      selected
                        ? 'border-[var(--ag-primary-bg)] bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
                        : 'border-black/20 bg-white/85 text-transparent group-hover:border-black/35'
                    }`}
                  >
                    <Check className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                  <ProjectModeComic kind={card.id} active={selected} />
                  <div className="mt-2 px-0.5">
                    <div className="flex items-center gap-1.5 text-[12.5px] font-semibold tracking-tight text-[var(--ag-text)]">
                      {card.icon}
                      <span>{card.title}</span>
                    </div>
                    <p className="mt-0.5 text-[10.5px] leading-snug text-[var(--ag-text-muted)]">
                      {card.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {kind === 'create' ? (
            <div className="space-y-3.5">
              {/* Project Name */}
              <div className="space-y-1.5">
                <label
                  htmlFor="create-project-name"
                  className="block text-[11.5px] font-medium text-[var(--ag-text-secondary)]"
                >
                  {t('project.nameLabel')}
                </label>
                <input
                  id="create-project-name"
                  ref={nameInputRef}
                  required
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="off"
                  autoComplete="off"
                  translate="no"
                  value={projectName}
                  onChange={(e) => {
                    setProjectName(e.target.value);
                    setError(null);
                  }}
                  placeholder={t('project.namePlaceholder')}
                  className="h-9 w-full rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 text-[13px] text-[var(--ag-text)] outline-none transition placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-accent)]"
                />
                {(folderDiffersFromName || folderEditedManually) && (
                  <div className="flex items-center gap-2 pt-0.5 text-[10.5px] text-[var(--ag-text-muted)]">
                    <span className="shrink-0">{t('project.folderNameLabel')}</span>
                    <input
                      type="text"
                      spellCheck={false}
                      autoCorrect="off"
                      autoCapitalize="off"
                      autoComplete="off"
                      translate="no"
                      value={folderEditedManually ? customFolderName : effectiveFolderName}
                      onChange={(e) => {
                        setFolderEditedManually(true);
                        setCustomFolderName(e.target.value);
                        setError(null);
                      }}
                      placeholder={t('project.folderNamePlaceholder')}
                      className="h-6 min-w-0 flex-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 font-mono text-[10.5px] text-[var(--ag-text)] outline-none focus:border-[var(--ag-accent)]"
                    />
                    {folderEditedManually && (
                      <button
                        type="button"
                        onClick={() => {
                          setFolderEditedManually(false);
                          setCustomFolderName('');
                        }}
                        className="shrink-0 text-[10px] text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
                      >
                        {t('project.syncWithName')}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Parent Location */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-medium text-[var(--ag-text-secondary)]">
                    {t('project.locationLabel')}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handlePickParent()}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                  >
                    <FolderOpen className="h-3 w-3" />
                    {t('project.browseLocation')}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void handlePickParent()}
                  title={parentDir || t('project.pickParentTooltip')}
                  className={`flex h-9 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left transition ${
                    parentDir
                      ? 'border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] hover:border-[var(--ag-accent)]'
                      : 'border-dashed border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] hover:border-[var(--ag-accent)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                    <span
                      className={`truncate font-mono text-[11.5px] ${
                        parentDir ? 'text-[var(--ag-text)]' : 'text-[var(--ag-text-muted)]'
                      }`}
                    >
                      {parentDir ? formatHomeShortPath(parentDir) : t('project.pickParentPlaceholder')}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-md bg-[var(--ag-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-secondary)]">
                    {parentDir ? t('common.editChange') : t('common.select')}
                  </span>
                </button>

                {recentParents.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    <span className="mr-0.5 text-[10px] text-[var(--ag-text-muted)]">
                      {t('project.recentDirs')}
                    </span>
                    {recentParents.slice(0, 4).map((dir) => {
                      const active = normalizeProjectPath(parentDir) === dir;
                      return (
                        <button
                          key={dir}
                          type="button"
                          onClick={() => {
                            setParentDir(dir);
                            setError(null);
                          }}
                          title={dir}
                          className={`inline-flex h-5 max-w-[180px] items-center rounded-md px-2 font-mono text-[10px] transition ${
                            active
                              ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)] ring-1 ring-[var(--ag-border-strong)]'
                              : 'border border-[var(--ag-border)] bg-[var(--ag-canvas)] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                          }`}
                        >
                          <span className="truncate">{formatHomeShortPath(dir)}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {targetPreviewPath && (
                  <div
                    title={targetPreviewPath}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 text-[10.5px] text-[var(--ag-text-muted)]"
                  >
                    <span className="shrink-0">{t('project.willCreateDir')}</span>
                    <span className="truncate font-mono text-[var(--ag-text-secondary)]">
                      {formatHomeShortPath(targetPreviewPath)}
                    </span>
                  </div>
                )}
              </div>

              {/* Git Init Toggle */}
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2.5 transition hover:border-[var(--ag-border-strong)]">
                <input
                  type="checkbox"
                  checked={createInitGit}
                  onChange={(e) => setCreateInitGit(e.target.checked)}
                  className="mt-0.5"
                />
                <div className="min-w-0">
                  <div className="text-[11.5px] font-medium text-[var(--ag-text)]">
                    {t('project.gitInitBefore')}
                    <code className="font-mono text-[10.5px]">git init</code>
                    {t('project.gitInitAfter')}
                  </div>
                  <p className="mt-0.5 text-[10.5px] text-[var(--ag-text-muted)]">
                    {t('project.gitInitHint')}
                  </p>
                </div>
              </label>
            </div>
          ) : (
            <div className="space-y-3.5">
              {/* Pick existing folder */}
              <div className="space-y-1.5">
                <span className="block text-[11.5px] font-medium text-[var(--ag-text-secondary)]">
                  {t('project.localFolderLabel')}
                </span>
                {existingDir ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => void handlePickExisting()}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      title={existingDir}
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--ag-subtle)] text-[var(--ag-text-secondary)]">
                        {existingInfo?.isGit ? (
                          <FolderGit2 className="h-4 w-4" />
                        ) : (
                          <FolderOpen className="h-4 w-4" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-[12.5px] font-medium text-[var(--ag-text)]">
                            {getFolderBaseName(existingDir)}
                          </span>
                          {inspecting ? (
                            <LoaderCircle className="h-3 w-3 shrink-0 animate-spin text-[var(--ag-text-muted)]" />
                          ) : existingInfo?.isGit ? (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-500/12 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-emerald-600 dark:text-emerald-400">
                              <GitBranch className="h-2.5 w-2.5" />
                              {existingInfo.baseBranch || 'git'}
                            </span>
                          ) : existingInfo ? (
                            <span className="shrink-0 rounded bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[9.5px] text-[var(--ag-text-muted)]">
                              {t('project.plainFolderBadge')}
                            </span>
                          ) : null}
                        </span>
                        <span className="block truncate font-mono text-[10.5px] text-[var(--ag-text-muted)]">
                          {formatHomeShortPath(existingDir)}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePickExisting()}
                      className="shrink-0 rounded-lg bg-[var(--ag-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      {t('common.change')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handlePickExisting()}
                    className="flex w-full items-center gap-2.5 rounded-xl border border-dashed border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] px-3 py-3 text-left transition hover:border-[var(--ag-accent)]"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--ag-hover)] text-[var(--ag-text-muted)]">
                      <FolderOpen className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12.5px] font-medium text-[var(--ag-text)]">
                        {t('project.chooseExistingHeading')}
                      </span>
                      <span className="block text-[10.5px] text-[var(--ag-text-muted)]">
                        {t('project.chooseExistingHint')}
                      </span>
                    </span>
                  </button>
                )}
              </div>

              {/* Custom Display Name */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="import-project-name"
                    className="text-[11.5px] font-medium text-[var(--ag-text-secondary)]"
                  >
                    {t('project.nameLabel')}
                  </label>
                  <span className="text-[10px] text-[var(--ag-text-muted)]">
                    {t('project.aliasOnlyHint')}
                  </span>
                </div>
                <input
                  id="import-project-name"
                  ref={nameInputRef}
                  required
                  value={projectName}
                  onChange={(e) => {
                    setProjectName(e.target.value);
                    setNameEditedManuallyForExisting(true);
                    setError(null);
                  }}
                  placeholder={existingDir ? getFolderBaseName(existingDir) : t('project.importNamePlaceholder')}
                  className="h-9 w-full rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 text-[13px] text-[var(--ag-text)] outline-none transition placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-accent)]"
                />
              </div>

              {/* Optional git init when plain non-Git directory */}
              {existingDir && existingInfo && !existingInfo.isGit && (
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 text-[11px] text-[var(--ag-text-secondary)]">
                  <input
                    type="checkbox"
                    checked={existingInitGit}
                    onChange={(e) => setExistingInitGit(e.target.checked)}
                  />
                  <span>
                    {t('project.existingGitInitBefore')}
                    <code className="font-mono text-[10px]">git init</code>
                    {t('project.gitInitAfter')}
                  </span>
                </label>
              )}

              {alreadyRegisteredPath && (
                <div className="rounded-lg bg-[var(--ag-subtle)] px-3 py-2 text-[11px] text-[var(--ag-text-secondary)]">
                  {t('project.alreadyRegistered')}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-red-500/10 px-3 py-2 text-[11.5px] text-red-500">
              {error}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--ag-border)] px-5 py-3.5">
          <button
            type="button"
            disabled={Boolean(submittingAction)}
            onClick={onClose}
            className="h-8 rounded-lg px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-40"
          >
            {t('common.cancel')}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => void submitProject(false)}
              className="ukihashi-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] px-3 text-xs font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submittingAction === 'only' && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
              {t('project.submitOnly')}
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="ukihashi-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--ag-primary-bg)] px-3.5 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submittingAction === 'workspace' ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              ) : null}
              <span>{t('project.submitAndNewRoom')}</span>
              {submittingAction !== 'workspace' && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
