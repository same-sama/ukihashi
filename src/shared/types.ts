export type CollaborationMode = 'peer' | 'coordinator';
export type PeerStrategy = 'mention' | 'round_robin' | 'broadcast';
export type AgentProvider =
  | 'mcp_external'
  | 'codex_app_server'
  | 'acp_cli'
  | 'codex_cli'
  | 'antigravity_cli'
  | 'claude_cli'
  | 'openai_api'
  | 'gemini_api'
  | 'custom_cli'
  | 'mock';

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
  baseBranch: string;
  autoWorktree: boolean;
  mode: CollaborationMode;
  leadAgentId: string | null;
  peerStrategy: PeerStrategy;
  maxAutoTurns: number;
  autoTurnCount: number;
  status: RoomStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AgentProfile {
  id: string;
  roomId: string;
  name: string;
  role: AgentRole;
  provider: AgentProvider;
  command: string;
  args: string[];
  model: string;
  apiKey: string;
  baseUrl: string;
  systemPrompt: string;
  color: string;
  status: AgentStatus;
  lastReadMessageId: number;
  worktreePath: string | null;
  branchName: string | null;
  sessionId: string | null;
  isRemote?: boolean;
  createdAt: string;
}

export interface MessageAttachment {
  id: string;
  name: string;
  path: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'image' | 'file';
}

export interface MediaPreviewResult {
  ok: boolean;
  dataUrl?: string;
  mimeType?: string;
  sizeBytes?: number;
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
  | { kind: 'custom'; text: string };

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
  command: string;
  cwd: string;
  actionType: string;
  riskLevel: RiskLevel;
  riskReasons: string[];
  status: ApprovalStatus;
  decisionNote: string | null;
  output: string | null;
  exitCode: number | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ConflictNotice {
  otherAgentId: string;
  otherAgentName: string;
  files: string[];
  hasMergeConflict: boolean;
}

export interface WorktreeInfo {
  agentId: string;
  agentName: string;
  agentColor: string;
  worktreePath: string | null;
  branchName: string | null;
  exists: boolean;
  aheadCount: number;
  behindCount?: number;
  changedFiles: string[];
  dirtyFiles?: string[];
  committedFiles?: string[];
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
  agentId: string;
  agentName: string;
  branchName: string | null;
  baseBranch: string;
  files: DiffFileSummary[];
  totalAdditions: number;
  totalDeletions: number;
}

export interface TaskItem {
  id: string;
  roomId: string;
  title: string;
  description: string;
  assignedAgentId: string | null;
  createdBy: string;
  status: TaskStatus;
  worktreeBranch: string | null;
  createdAt: string;
  updatedAt: string;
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
  color: string;
  installed: boolean;
  binaryPath: string | null;
  acpAvailable: boolean;
  acpBinaryPath: string | null;
  capabilities: AgentCapabilities;
  compliance: AgentCompliancePolicy;
}

export interface LocalAgentSession {
  id: string;
  client: 'codex' | 'claude';
  provider: 'codex_app_server' | 'claude_cli';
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
  systemPrompt: string;
  worktreePath: string | null;
  branchName: string | null;
  hasSession: boolean;
  canDirectInvoke: boolean;
  isRemote: boolean;
}

export interface ConsultAgentResult {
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

export type AgentHookPhase = 'thinking' | 'tool_use' | 'tool_done' | 'stopped' | 'idle';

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

export interface RoomSnapshot {
  room: Room;
  agents: AgentProfile[];
  messages: Message[];
  approvals: ApprovalRequest[];
  tasks: TaskItem[];
  worktrees: WorktreeInfo[];
  mcpTelemetry?: AgentMcpTelemetry[];
  agentActivities?: AgentActivitySnapshot[];
}

export type ThemePreference = 'dark' | 'light' | 'system';
export type FontSizePreference = 'compact' | 'default' | 'comfortable';
export type SendShortcut = 'enter' | 'cmd_enter';

export interface AppSettings {
  theme: ThemePreference;
  fontSize: FontSizePreference;
  sendShortcut: SendShortcut;
  notifyOnHighRiskApproval: boolean;
  notifyOnPause: boolean;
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
  };
  apiDefaults: {
    openaiApiKey: string;
    openaiBaseUrl: string;
    openaiModel: string;
    geminiApiKey: string;
    geminiBaseUrl: string;
    geminiModel: string;
  };
  remoteBridge: RemoteBridgeConfig;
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
  kind?: 'markdown' | 'code' | 'image' | 'binary';
  content?: string;
  dataUrl?: string;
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

export interface AppBootstrapState {
  rooms: Room[];
  activeRoomId: string | null;
  snapshot: RoomSnapshot | null;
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
  | { type: 'worktree:updated'; roomId: string; worktrees: WorktreeInfo[] }
  | { type: 'mcp:telemetry'; roomId: string; telemetry: AgentMcpTelemetry[] }
  | { type: 'agent:activity'; roomId: string; activities: AgentActivitySnapshot[] }
  | { type: 'terminal:data'; sessionId: string; roomId: string; chunk: string }
  | { type: 'terminal:exit'; sessionId: string; roomId: string; exitCode: number | null };
