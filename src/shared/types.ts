import type { LanguagePreference } from './i18n';

export type { LanguagePreference, ResolvedLocale } from './i18n';

export type CollaborationMode = 'peer' | 'coordinator';

export type CoordinatorWorkerMode = 'manual' | 'auto';
export type PeerStrategy = 'mention' | 'round_robin' | 'broadcast';
export type AgentProvider =
  | 'mcp_external'
  | 'codex_app_server'
  | 'acp_cli'
  | 'codex_cli'
  | 'antigravity_cli'
  | 'claude_cli'
  | 'deepseek_cli'
  | 'openai_api'
  | 'gemini_api'
  | 'custom_cli'
  | 'mock';

export type Transport = 'app_server' | 'acp' | 'cli' | 'mcp_window' | 'api';
export type ProviderKind = 'tool' | 'api';
export type CustomProviderType = 'acp' | 'cli' | 'openai_api' | 'mcp_window';

export interface CustomProviderConfig {
  id: string;
  name: string;
  type: CustomProviderType;
  command?: string;
  args?: string[];
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  color?: string;
}

export type AgentRole = 'peer' | 'lead' | 'worker';
export type AgentStatus =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'working'
  | 'waiting_approval'
  | 'error'
  | 'offline';

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type ApprovalStatus = 'pending' | 'executing' | 'approved' | 'rejected' | 'expired';

export type AuthorType = 'user' | 'agent' | 'system';
export type RoomStatus = 'active' | 'paused' | 'stopped';
export type TaskStatus = 'todo' | 'queued' | 'in_progress' | 'review' | 'blocked' | 'done';

export interface Room {
  id: string;
  name: string;
  description: string;
  repoPath: string | null;
  scratchPath: string | null;
  baseBranch: string;
  autoWorktree: boolean;
  mode: CollaborationMode;
  leadAgentId: string | null;
  /** In coordinator mode: 'manual' = user picks workers; 'auto' = Lead may recruit/select local agents dynamically. */
  coordinatorWorkerMode?: CoordinatorWorkerMode;
  peerStrategy: PeerStrategy;
  maxAutoTurns: number;
  autoTurnCount: number;
  status: RoomStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ScratchDirInfo {
  scratchPath: string | null;
  exists: boolean;
  fileCount: number;
  nonEmpty: boolean;
  truncated?: boolean;
}

export interface CreateRoomAgentInput {
  name: string;
  role?: AgentRole;
  provider?: AgentProvider;
  command?: string;
  args?: string[];
  color?: string;
  model?: string;
  effort?: string;
  apiKey?: string;
  baseUrl?: string;
}

export interface PromoteScratchResult {
  ok: boolean;
  repoPath: string;
  gitInitialized: boolean;
  copiedCount: number;
  skippedCount: number;
  rooms: Room[];
  snapshot: RoomSnapshot | null;
}

export interface ProjectDirInfo {
  path: string;
  exists: boolean;
  isDirectory: boolean;
  isGit: boolean;
  gitRoot: string | null;
  baseBranch: string | null;
  gitInitialized?: boolean;
  fileCount?: number;
  nonEmpty?: boolean;
  truncated?: boolean;
  canTrash?: boolean;
  trashBlockedReason?: string;
}

export interface CreateProjectDirResult {
  path: string;
  isGit: boolean;
  baseBranch: string | null;
  gitInitialized: boolean;
}

export interface ModelSelection {
  model: string;
  effort?: string;
}

export type ApiDefaults = AppSettings['apiDefaults'];

export interface CodexModel {
  id: string;
  label: string;
  efforts: string[];
  defaultEffort?: string;
  isDefault: boolean;
}

export interface CodexModelsQuery {
  agentId?: string;
  roomId?: string;
  provider?: AgentProvider;
  command?: string;
  args?: string[];
}

export interface ApiModel {
  id: string;
  label: string;
}

export interface ApiModelsQuery {
  agentId?: string;
  provider?: 'gemini_api' | 'openai_api';
  apiKey?: string;
  baseUrl?: string;
}

export interface AgentProfile {
  nativeAccess?: import('./native-access').NativeAccess | null;
  id: string;
  roomId: string;
  name: string;
  role: AgentRole;
  provider: AgentProvider;
  command: string;
  args: string[];
  model: string;
  effort?: string;
  apiKey: string;
  baseUrl: string;
  systemPrompt: string;
  color: string;
  status: AgentStatus;
  lastReadMessageId: number;
  worktreePath: string | null;
  branchName: string | null;
  activeWorktreeId?: string | null;
  sessionId: string | null;
  isRemote?: boolean;
  /** The original desktop or terminal conversation owns its workspace and chooses when to listen. */
  existingSession?: boolean;
  /** A binding is independent of a live wait. Credentials never leave the main process. */
  memberBinding?: 'bound' | 'disconnected';
  createdAt: string;
}

export interface MessageAttachment {
  id: string;
  name: string;
  path: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'image' | 'file' | 'folder';
  width?: number;
  height?: number;
}

export interface MediaPreviewOptions {
  preferUrl?: boolean;
  maxWidth?: number;
}

export interface MediaPreviewResult {
  ok: boolean;
  dataUrl?: string;
  mediaUrl?: string;
  mimeType?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
  name?: string;
  resolvedPath?: string;
  error?: string;
}

export interface DecisionGateOption {
  id: string;
  label: string;
  whatHappens: string;
  tradeoff?: string;
  recommended?: boolean;
}

export interface DecisionGatePayload {
  id: string;
  status: 'pending' | 'resolved' | 'rejected';
  author: string;
  summary: string;
  question: string;
  multiSelect?: boolean;
  options: DecisionGateOption[];
  chosenOptionId?: string | null;
  chosenOptionIds?: string[] | null;
  chosenLabel?: string | null;
  resolutionText?: string | null;
  resolvedAt?: string | null;
}

export type PlanStepStatus = 'pending' | 'in_progress' | 'done' | 'failed' | 'skipped';

export interface PlanStep {
  title: string;
  status: PlanStepStatus;
  owner?: string;
}

export interface ExecutionPlanPayload {
  id: string;
  author: string;
  title?: string;
  steps: PlanStep[];
  startedAt: string;
  updatedAt: string;
}

export interface DeliverablePayload {
  author: string;
  summary: string;
  filesModified: string[];
  artifacts: string[];
  verification: string;
  knownIssues?: string | null;
}

export type DecisionGateResolution =
  | { kind: 'option'; optionId?: string; optionIds?: string[]; note?: string }
  | { kind: 'reject'; reason?: string }
  | { kind: 'custom'; text: string }
  | { kind: 'escalate_lead'; note?: string };

export interface Message {
  id: number;
  roomId: string;
  author: string;
  authorType: AuthorType;
  body: string;
  replyTo: number | null;
  mentions: string[];
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ApprovalRequest {
  id: string;
  roomId: string;
  agentId: string | null;
  agentName: string;
  worktreeId?: string | null;
  command: string;
  cwd: string;
  actionType: string;
  riskLevel: RiskLevel;
  riskReasons: string[];
  status: ApprovalStatus;
  decisionNote: string | null;
  output: string | null;
  outputTruncated?: boolean;
  exitCode: number | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ApprovalOutputResult {
  approvalId: string;
  output: string | null;
  truncated: boolean;
}

export type MessagePageScope = 'all' | 'mainline' | 'worker';

export interface ListMessagesPageOptions {
  beforeId?: number;
  limit?: number;
  scope?: MessagePageScope;
  workerName?: string;
}

export interface MessagesPageResult {
  messages: Message[];
  hasMore: boolean;
  oldestMessageId: number | null;
  totalCount: number;
  replyCounts: Record<number, number>;
}

export interface MessageContextResult {
  messages: Message[];
  targetMessageId: number;
  hasMoreBefore: boolean;
  hasMoreAfter: boolean;
  replyCounts: Record<number, number>;
}

export interface MessageSearchHit extends Message {
  snippet: string;
}

export interface TerminalBufferWithSeq {
  data: string;
  seq: number;
}

export type WorktreeStatus = 'active' | 'merged' | 'archived';

export interface WorktreeRecord {
  id: string;
  roomId: string;
  agentId: string | null;
  taskId: string | null;
  label: string;
  baseBranch: string;
  branchName: string;
  worktreePath: string;
  sessionId: string | null;
  status: WorktreeStatus;
  createdAt: string;
  updatedAt: string;
}

export interface GitBranchInfo {
  name: string;
  kind: 'local' | 'remote';
  isCurrent: boolean;
  isDefault: boolean;
  commitSha: string;
  updatedAt: string;
}

export interface PullRequestResult {
  ok: boolean;
  message: string;
  url?: string;
  mode?: 'gh' | 'compare_url';
  ghAvailable?: boolean;
}

export interface ConflictNotice {
  otherWorktreeId?: string;
  otherBranchName?: string | null;
  otherAgentId: string;
  otherAgentName: string;
  files: string[];
  hasMergeConflict: boolean;
}

export interface WorktreeInfo {
  id: string;
  agentId: string;
  agentName: string;
  agentColor: string;
  label?: string;
  baseBranch: string;
  taskId?: string | null;
  sessionId?: string | null;
  isActiveForAgent?: boolean;
  status?: WorktreeStatus;
  worktreePath: string | null;
  branchName: string | null;
  exists: boolean;
  /** Unique commits remain after squash. Only true when merging them adds no content. */
  contentMerged?: boolean;
  aheadCount: number;
  behindCount?: number;
  changedFiles: string[];
  dirtyFiles?: string[];
  committedFiles?: string[];
  fileStats?: DiffFileSummary[];
  totalAdditions?: number;
  totalDeletions?: number;
  diffStat: string;
  conflictsWith: ConflictNotice[];
}

export interface DiffFileSummary {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked';
  additions: number;
  deletions: number;
  isBinary: boolean;
  tooLarge: boolean;
}

export interface StructuredDiffFile extends DiffFileSummary {
  patch: string;
}

export interface WorktreeDiffBundle {
  worktreeId?: string | null;
  agentId: string;
  agentName: string;
  branchName: string | null;
  baseBranch: string;
  files: DiffFileSummary[];
  totalAdditions: number;
  totalDeletions: number;
}

export interface TaskItem {
  modelRequest?: string;
  modelActual?: string;
  id: string;
  roomId: string;
  title: string;
  description: string;
  assignedAgentId: string | null;
  createdBy: string;
  status: TaskStatus;
  worktreeBranch: string | null;
  worktreeId?: string | null;
  baseBranch?: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export interface TokenUsageMetrics {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  costUsd?: number | null;
}

export type UsageSource = 'adapter' | 'consult' | 'transcript_mirror' | 'manual';

export interface UsageRecord extends TokenUsageMetrics {
  id: string;
  roomId: string;
  taskId: string | null;
  agentId: string | null;
  agentName: string;
  provider: string;
  model: string;
  source: UsageSource;
  messageId: number | null;
  quotaPrimaryDeltaPct: number | null;
  quotaSecondaryDeltaPct: number | null;
  balanceDelta: number | null;
  balanceCurrency: string | null;
  durationMs: number | null;
  createdAt: string;
}

export interface MemberUsageSummary extends TokenUsageMetrics {
  agentId: string | null;
  agentName: string;
  provider: string;
  turnCount: number;
  taskCount: number;
  quotaPrimaryDeltaPct: number | null;
  quotaSecondaryDeltaPct: number | null;
  balanceDelta: number | null;
  balanceCurrency: string | null;
  lastModel: string;
  lastUsedAt: string | null;
}

export interface TaskUsageSummary extends TokenUsageMetrics {
  taskId: string;
  turnCount: number;
  quotaPrimaryDeltaPct: number | null;
  quotaSecondaryDeltaPct: number | null;
  balanceDelta: number | null;
  balanceCurrency: string | null;
  byMember: MemberUsageSummary[];
}

export interface RoomUsageSummary {
  roomId: string;
  totals: TokenUsageMetrics & {
    turnCount: number;
    quotaPrimaryDeltaPct: number | null;
    quotaSecondaryDeltaPct: number | null;
    balanceDelta: number | null;
    balanceCurrency: string | null;
  };
  byTask: Record<string, TaskUsageSummary>;
  byMember: MemberUsageSummary[];
  unassigned: TokenUsageMetrics & {
    turnCount: number;
    byMember: MemberUsageSummary[];
  };
}

export interface TaskHistoryDeliverable {
  messageId: number;
  author: string;
  summary: string;
  filesModified: string[];
  artifacts: string[];
  verification: string;
  knownIssues?: string | null;
  createdAt: string;
}

export interface TaskHistoryRelatedMessage {
  id: number;
  author: string;
  authorType: AuthorType;
  snippet: string;
  createdAt: string;
  isDeliverable?: boolean;
}

export interface ProjectHistoryTaskEntry {
  task: TaskItem;
  taskCode: string;
  roomId: string;
  roomName: string;
  isCurrentRoom: boolean;
  assigneeName: string | null;
  assigneeColor: string | null;
  assigneeProvider: AgentProvider | null;
  durationMs: number | null;
  deliverables: TaskHistoryDeliverable[];
  relatedMessages: TaskHistoryRelatedMessage[];
  usage: TaskUsageSummary | null;
}

export interface ProjectHistorySnapshot {
  scope: 'project' | 'room';
  projectPath: string | null;
  projectName: string | null;
  roomCount: number;
  rooms: Array<{
    id: string;
    name: string;
    status: RoomStatus;
    taskCount: number;
    doneCount: number;
    totalTokens: number;
  }>;
  entries: ProjectHistoryTaskEntry[];
  standaloneDeliverables: Array<{
    messageId: number;
    roomId: string;
    roomName: string;
    author: string;
    deliverable: DeliverablePayload;
    createdAt: string;
  }>;
  usageTotals: TokenUsageMetrics & {
    turnCount: number;
    taskCount: number;
    doneCount: number;
    quotaPrimaryDeltaPct: number | null;
    quotaSecondaryDeltaPct: number | null;
    balanceDelta: number | null;
    balanceCurrency: string | null;
  };
  memberBreakdown: MemberUsageSummary[];
  unassignedUsage: TokenUsageMetrics & { turnCount: number };
}

export interface PolicyConfig {
  autoApproveLow: boolean;
  autoApproveMedium: boolean;
  enforceWorktreeBoundary: boolean;
  safeCommandPrefixes: string[];
  blockedPatterns: string[];
  commandTimeoutMs: number;
  approvalTimeoutMs: number;
}

export interface DetectedCli {
  name: 'codex' | 'agy' | 'claude' | 'gemini' | 'git';
  found: boolean;
  path: string | null;
}

export interface AgentCapabilities {
  mcpNative: boolean;
  hookProbe: boolean;
  hookClientId?: string;
  stopHookDelivery: boolean;
  cliProvider?: Exclude<AgentProvider, 'mcp_external' | 'mock'>;
  acpCommand?: string;
  acpArgs?: string[];
}

export interface AgentCompliancePolicy {
  level: 'official' | 'caution';
  notice?: string;
}

export interface DiscoveredAgent {
  id: string;
  name: string;
  aliases?: string[];
  color: string;
  /** True when a runnable local CLI / ACP / App Server binary is available for managed execution */
  installed: boolean;
  binaryPath: string | null;
  acpAvailable: boolean;
  acpBinaryPath: string | null;
  /** True when a desktop GUI app / client installation is detected on this machine */
  appInstalled?: boolean;
  appPath?: string | null;
  capabilities: AgentCapabilities;
  compliance: AgentCompliancePolicy;
}

export interface LocalAgentSession {
  id: string;
  client: 'codex' | 'claude';
  provider: 'codex_app_server' | 'claude_cli';
  alreadyBound?: boolean;
  title: string;
  cwd: string | null;
  gitBranch: string | null;
  updatedAt: string;
  matchesRoomRepo: boolean;
  sourcePath: string;
}

export interface TeamMemberSummary {
  id: string;
  name: string;
  role: AgentRole;
  provider: AgentProvider;
  status: AgentStatus;
  model: string;
  effort?: string;
  systemPrompt: string;
  worktreePath: string | null;
  branchName: string | null;
  hasSession: boolean;
  canDirectInvoke: boolean;
  isRemote: boolean;
}

export interface ConsultAgentResult {
  requested?: ModelSelection;
  actual?: ModelSelection;
  agentName: string;
  provider: AgentProvider;
  status: 'completed' | 'error' | 'timed_out' | 'running';
  reply: string;
  progressUpdates?: string[];
  error?: string;
  sessionId?: string | null;
  worktreePath?: string | null;
  branchName?: string | null;
  changedFiles: string[];
  diffStat: string;
  conflictsWith: Array<{
    otherAgentName: string;
    files: string[];
    hasMergeConflict: boolean;
  }>;
  durationMs: number;
}

export interface ConsultJobRecord {
  jobId: string;
  roomId: string;
  caller: string;
  targets: string[];
  status: 'running' | 'completed' | 'partial_error' | 'error';
  createdAt: string;
  updatedAt: string;
  results: ConsultAgentResult[];
}

export interface NativeLeadKit {
  roomId: string;
  roomName: string;
  repoPath: string | null;
  members: TeamMemberSummary[];
  quickPrompt: string;
  rulesMarkdown: string;
  agentsMdInstalled: boolean;
  claudeMdInstalled: boolean;
}

export type NativeGuiClientId = 'antigravity' | 'codex' | 'claude';

export interface NativeGuiTargetInfo {
  supported: boolean;
  client: NativeGuiClientId | null;
  appName: string;
  installed: boolean;
  appPath: string | null;
  sessionId: string | null;
  canResumeExactSession: boolean;
  transcriptPath: string | null;
  /** True for managed Leads or connected/session-bound external MCP Leads */
  leadConnected: boolean;
}

export interface NativeLeadTakeoverState {
  roomId: string;
  agentId: string;
  agentName: string;
  client: NativeGuiClientId;
  appName: string;
  active: boolean;
  openedAt: string;
  sessionId: string | null;
  transcriptPath: string | null;
  mirrorStatus: 'watching' | 'waiting_session' | 'idle' | 'error';
  mirroredCount: number;
  lastMirroredAt: string | null;
  lastError?: string | null;
  promptCopied?: boolean;
}

export interface OpenNativeLeadResult {
  ok: boolean;
  state: NativeLeadTakeoverState;
  launchMethod: 'deeplink' | 'cli_desktop' | 'app_open' | 'refocus';
  promptCopied: boolean;
  resumedExactSession: boolean;
}

export interface NetworkAddress {
  label: string;
  address: string;
  url: string;
  kind: 'tailscale' | 'lan' | 'custom';
}

export interface RemoteBridgeConfig {
  enabled: boolean;
  token: string;
  allowRemoteExec: boolean;
  publicUrl: string;
}

export interface RemoteBridgeStatus {
  enabled: boolean;
  bindHost: string;
  port: number;
  token: string;
  allowRemoteExec: boolean;
  publicUrl: string;
  addresses: NetworkAddress[];
}

export interface McpConnectionBundle {
  serverUrl: string;
  mcpHttpUrl: string;
  stdioScriptPath: string;
  localToken: string;
  codexToml: string;
  antigravityJson: string;
  joinPrompt: string;
  remoteEnabled: boolean;
  remoteToken: string;
  remoteAddresses: NetworkAddress[];
  remoteHttpUrl: string;
  remoteCodexToml: string;
  remoteAntigravityJson: string;
  remoteJoinPrompt: string;
}

export type AgentHookPhase =
  | 'thinking'
  | 'tool_use'
  | 'tool_done'
  | 'listening'
  | 'waiting_user_input'
  | 'waiting_permission'
  | 'stopped'
  | 'idle';

export type NativeAttentionKind = 'question' | 'permission';

export type AgentErrorCode =
  | 'auth'
  | 'quota'
  | 'timeout'
  | 'not_found'
  | 'aborted'
  | 'session_expired'
  | 'unknown';

export interface AgentActivitySnapshot {
  roomId: string;
  agentId: string;
  agentName: string;
  source: string;
  phase: AgentHookPhase;
  toolName: string | null;
  detail: string | null;
  attentionKind?: NativeAttentionKind | null;
  attentionPrompt?: string | null;
  attentionOptions?: string[];
  nativeAppName?: string | null;
  attentionUncertain?: boolean;
  updatedAt: string;
}

export interface HookClientStatus {
  id: string;
  label: string;
  configPath: string;
  status: McpClientConfigStatus;
  events: string[];
}

export interface McpClientStatus {
  id: string;
  label: string;
  configPath: string;
  status: McpClientConfigStatus;
  detected: boolean;
}

export type OrchestrationClientOverallStatus =
  | 'ready'
  | 'partial'
  | 'outdated'
  | 'missing';

export interface OrchestrationClientCoverage {
  id: string;
  label: string;
  detected: boolean;
  supportsMcp: boolean;
  supportsHook: boolean;
  mcpStatus: McpClientConfigStatus | null;
  hookStatus: McpClientConfigStatus | null;
  mcpConfigPath: string | null;
  hookConfigPath: string | null;
  overallStatus: OrchestrationClientOverallStatus;
  stopHookDelivery: boolean;
}

export interface OrchestrationCoverageSummary {
  clients: OrchestrationClientCoverage[];
  detectedCount: number;
  readyCount: number;
  needsActionCount: number;
  overallStatus: 'ready' | 'partial' | 'missing' | 'none_detected';
}

export interface OrchestrationInstallOptions {
  clientIds?: string[];
  roomId?: string | null;
  includeMcp?: boolean;
  includeHook?: boolean;
  syncLeadRules?: boolean;
  force?: boolean;
}

export interface OrchestrationInstallItemResult {
  clientId: string;
  label: string;
  mcp?: { ok: boolean; upgraded?: boolean; skipped?: boolean; message: string };
  hook?: { ok: boolean; skipped?: boolean; message: string };
  ok: boolean;
}

export interface OrchestrationInstallResult {
  ok: boolean;
  message: string;
  installedCount: number;
  skippedCount: number;
  failedCount: number;
  results: OrchestrationInstallItemResult[];
  rulesUpdated?: Array<{ targetFile: 'AGENTS.md' | 'CLAUDE.md'; ok: boolean; message: string }>;
  coverage: OrchestrationCoverageSummary;
  storageInfo: StorageInfo;
  leadKit?: NativeLeadKit | null;
}

export interface RoomSnapshot {
  room: Room;
  agents: AgentProfile[];
  messages: Message[];
  approvals: ApprovalRequest[];
  tasks: TaskItem[];
  worktrees: WorktreeInfo[];
  usage?: RoomUsageSummary;
  mcpTelemetry?: AgentMcpTelemetry[];
  agentActivities?: AgentActivitySnapshot[];
  nativeLeadTarget?: NativeGuiTargetInfo | null;
  nativeTakeover?: NativeLeadTakeoverState | null;
  hasMoreMessages?: boolean;
  oldestMessageId?: number | null;
  totalMessageCount?: number;
  pendingDecisionGateMessages?: Message[];
  replyCountsByMessageId?: Record<number, number>;
}

export type ThemePreference = 'dark' | 'light' | 'system';
export type FontSizePreference = 'compact' | 'default' | 'comfortable';
export type SendShortcut = 'enter' | 'cmd_enter';

export interface OrchestrationSettings {
  /** Max consecutive Stop-Hook keepalive renewals per wait cycle (0 = disabled, default 4) */
  maxKeepaliveRenewals: number;
  /** Max total keepalive wait duration in seconds before releasing (default 1200 = 20m) */
  maxKeepaliveWaitSec: number;
  /** Notify room & Lead when an external GUI agent drops its wait listener unexpectedly (default true) */
  notifyOnWorkerDisconnect: boolean;
  /** Max nested delegation depth for ukihashi_ask_agent (1 = flat Lead -> Worker tree, default 2) */
  maxDelegationDepth: number;
  /** Auto-recycle idle completed managed worker sessions after timeout (default true) */
  autoCloseCompletedWorkers: boolean;
  /** Idle minutes after completion before recycling a worker session (default 2) */
  workerAutoCloseMinutes: number;
  /** Allow room Coordinator (Lead) to approve/reject non-critical worker permission prompts with a reason; human UI stays open and first decision wins (default false) */
  allowCoordinatorApprove: boolean;
  /** Auto-mirror native GUI Lead window transcripts into the room timeline (default true; disable to avoid duplicate local confirmations) */
  mirrorNativeLeadTranscript?: boolean;
}

export interface HandoffPack {
  id: string;
  roomId: string;
  roomName: string;
  fromAgent: string;
  toAgent: string | null;
  taskId: string | null;
  taskTitle: string | null;
  summary: string;
  nextSteps: string[];
  recentConclusions: Array<{
    author: string;
    snippet: string;
    createdAt: string;
    messageId?: number;
    truncated?: boolean;
  }>;
  worktree: {
    branchName: string | null;
    baseBranch: string | null;
    worktreePath: string | null;
    changedFiles: string[];
    diffStat: string;
  };
  promptText: string;
  createdAt: string;
  priorHandoffId?: string | null;
  omittedMessageCount?: number;
  charBudget?: number;
}

export interface HandoffTransferResult {
  ok: boolean;
  pack: HandoffPack;
  toAgent: string;
  delivered: boolean;
  deliveryMode: 'woken' | 'queued_offline' | 'queued_stopped';
  reassignedTaskId: string | null;
  reassignedTaskTitle: string | null;
  transferredLead?: boolean;
}

export interface WorkspaceHandoffPreview {
  sourceRoomId: string;
  sourceRoomName: string;
  sourceMode: CollaborationMode;
  repoPath: string | null;
  scratchPath: string | null;
  scratchFileCount: number;
  defaultSummary: string;
  defaultNextSteps: string[];
  candidateTasks: TaskItem[];
  packPromptText: string;
  omittedMessageCount: number;
  charCount: number;
  charBudget: number;
}

export interface WorkspaceHandoffDraft {
  sourceRoomId: string;
  summary: string;
  nextSteps: string[];
  taskIds: string[];
  copyScratchFiles?: boolean;
  markSourceTasksDone?: boolean;
  includeContextTail?: boolean;
}

export interface WorkspaceHandoffMetadata {
  sourceRoomId: string;
  sourceRoomName: string;
  sourceMode: CollaborationMode;
  targetMode: CollaborationMode;
  summary: string;
  nextSteps: string[];
  transferredTaskCount: number;
  copiedScratchFileCount: number;
  createdAt: string;
}

export type McpPairingScope = 'read_only' | 'supervised' | 'full_access';

export interface McpPairingCodeInfo {
  code: string;
  label: string;
  scope: McpPairingScope;
  createdAt: string;
  expiresAt: string;
  mcpUrl: string;
}

export interface McpPairedTokenInfo {
  id: string;
  label: string;
  scope: McpPairingScope;
  tokenPreview: string;
  createdAt: string;
  lastUsedAt: string | null;
  clientType: 'pairing_code' | 'oauth';
}

export interface ApiProviderCredential {
  apiKey: string;
  baseUrl: string;
  model: string;
}

export interface AppSettings {
  theme: ThemePreference;
  language: LanguagePreference;
  fontSize: FontSizePreference;
  sendShortcut: SendShortcut;
  notifyOnHighRiskApproval: boolean;
  notifyOnPause: boolean;
  keepAwakeWhileWorking?: boolean;
  notifyOnStall?: boolean;
  defaultMode: CollaborationMode;
  defaultPeerStrategy: PeerStrategy;
  defaultMaxAutoTurns: number;
  defaultMergeStrategy: 'squash' | 'merge';
  autoCreateWorktrees: boolean;
  localBridgePort: number;
  cliOverrides: {
    codex: string;
    agy: string;
    claude: string;
    gemini: string;
    deepseek?: string;
  };
  /** Per-provider custom binary overrides keyed by catalog id (e.g. 'codex', 'deepseek', 'qoder'). */
  providerBinaryOverrides?: Record<string, string>;
  /** User-pinned preferred Transport per Provider id (otherwise auto-selected by priority). */
  providerPreferences?: Record<string, Transport>;
  /** User-defined custom Providers added via the 2-step creator. */
  customProviders?: CustomProviderConfig[];
  apiDefaults: {
    openaiApiKey: string;
    openaiBaseUrl: string;
    openaiModel: string;
    geminiApiKey: string;
    geminiBaseUrl: string;
    geminiModel: string;
  };
  /** Per-vendor Model API credentials keyed by API catalog id (e.g. 'deepseek_api', 'anthropic_api', 'kimi_api'). */
  apiProviders?: Record<string, ApiProviderCredential>;
  remoteBridge: RemoteBridgeConfig;
  orchestration: OrchestrationSettings;
}

export type McpClientConfigStatus = 'configured' | 'outdated' | 'missing';

export interface AgentMcpTelemetry {
  roomId: string;
  agentName: string;
  bridgeVersion: string | null;
  expectedBridgeVersion: string;
  isLatestBridge: boolean;
  silentHoldSupported: boolean;
  lastSeenAt: string;
  lastTool: string | null;
  isWaiting: boolean;
  isRemote: boolean;
}

export interface McpDiagnosticCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface McpConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  serverUrl: string;
  expectedBridgeVersion: string;
  checks: McpDiagnosticCheck[];
  connectedAgents: AgentMcpTelemetry[];
}

export interface StorageInfo {
  dbPath: string;
  userDataDir: string;
  dbSizeBytes: number;
  stableMcpScriptPath: string;
  stableHookScriptPath?: string;
  codexConfigPath: string;
  codexConfigured: boolean;
  codexStatus: McpClientConfigStatus;
  antigravityConfigPath: string;
  antigravityConfigured: boolean;
  antigravityStatus: McpClientConfigStatus;
  mcpClients?: McpClientStatus[];
  hookClients?: HookClientStatus[];
  appVersion: string;
}

export interface WorktreeRemovalCheck {
  worktreeId?: string | null;
  baseBranch?: string;
  exists: boolean;
  dirtyFiles: string[];
  aheadCount: number;
  branchName: string | null;
}

export interface WorkspaceFileEntry {
  name: string;
  relativePath: string;
  absolutePath: string;
  kind: 'dir' | 'file';
  sizeBytes?: number;
  ext?: string;
}

export interface WorkspaceFileContent {
  ok: boolean;
  absolutePath?: string;
  relativePath?: string;
  name?: string;
  ext?: string;
  kind?: 'markdown' | 'code' | 'image' | 'video' | 'audio' | 'pdf' | 'binary';
  content?: string;
  dataUrl?: string;
  mediaUrl?: string;
  sizeBytes?: number;
  truncated?: boolean;
  lineCount?: number;
  mtimeMs?: number;
  outsideWorkspace?: boolean;
  error?: string;
}

export interface TerminalSessionInfo {
  id: string;
  roomId: string;
  title: string;
  cwd: string;
  shell: string;
  createdAt: string;
  alive: boolean;
  exitCode?: number | null;
}

export type AttentionItem = {
  id: string;
  roomId: string;
  roomName: string;
  agentName: string;
  since: string;
} & (
  | { kind: 'approval'; approval: ApprovalRequest }
  | { kind: 'decision'; messageId: number; gate: DecisionGatePayload }
  | { kind: 'turnLimit'; limit: number }
  | { kind: 'native'; activity: AgentActivitySnapshot }
  | { kind: 'stalled' | 'unreported' | 'blocked' | 'unavailable'; taskId: string; title: string }
);

export type RoomActivityTone = 'working' | 'attention' | 'listening' | 'paused' | 'stopped' | 'idle';

export interface RoomLiveSummary {
  roomId: string;
  agentStatuses: Record<string, AgentStatus>;
  pendingApprovalsCount: number;
  hasNativeAttention: boolean;
}

export interface AppBootstrapState {
  rooms: Room[];
  activeRoomId: string | null;
  snapshot: RoomSnapshot | null;
  roomSummaries?: Record<string, RoomLiveSummary>;
  policy: PolicyConfig;
  appSettings: AppSettings;
  storageInfo: StorageInfo;
  remoteStatus: RemoteBridgeStatus;
  detectedClis: DetectedCli[];
  discoveredAgents?: DiscoveredAgent[];
  serverUrl: string;
  portFallbackFrom: number | null;
  legacyDbPath: string | null;
}

export type UkihashiEvent =
  | { type: 'message:created'; roomId: string; message: Message }
  | { type: 'message:updated'; roomId: string; message: Message }
  | { type: 'agent:status'; roomId: string; agentId: string; status: AgentStatus }
  | { type: 'agent:stream'; roomId: string; agentId: string; agentName: string; chunk: string; done: boolean }
  | { type: 'room:updated'; room: Room }
  | { type: 'agents:updated'; roomId: string; agents: AgentProfile[] }
  | { type: 'approval:created'; approval: ApprovalRequest }
  | { type: 'approval:updated'; approval: ApprovalRequest }
  | { type: 'task:updated'; roomId: string; tasks: TaskItem[] }
  | { type: 'usage:updated'; roomId: string; usage: RoomUsageSummary }
  | { type: 'worktree:updated'; roomId: string; worktrees: WorktreeInfo[] }
  | { type: 'mcp:telemetry'; roomId: string; telemetry: AgentMcpTelemetry[] }
  | { type: 'agent:activity'; roomId: string; activities: AgentActivitySnapshot[] }
  | { type: 'native-takeover:updated'; roomId: string; state: NativeLeadTakeoverState | null }
  | { type: 'terminal:data'; sessionId: string; roomId: string; chunk: string; seq?: number }
  | { type: 'terminal:exit'; sessionId: string; roomId: string; exitCode: number | null };

export interface TurnFile {
  path: string;
  additions: number;
  deletions: number;
}
export interface TurnSummary {
  files: TurnFile[];
  undone?: boolean;
}
