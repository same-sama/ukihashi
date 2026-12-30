import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AttentionItem,
  AgentProfile,
  AgentProvider,
  AgentRole,
  AppBootstrapState,
  AppSettings,
  ApprovalOutputResult,
  ApprovalRequest,
  CollaborationMode,
  CoordinatorWorkerMode,
  CreateProjectDirResult,
  CreateRoomAgentInput,
  DecisionGateResolution,
  DetectedCli,
  DiscoveredAgent,
  GitBranchInfo,
  HandoffPack,
  HandoffTransferResult,
  ListMessagesPageOptions,
  LocalAgentSession,
  McpConnectionBundle,
  McpConnectionTestResult,
  McpPairedTokenInfo,
  McpPairingCodeInfo,
  McpPairingScope,
  MediaPreviewOptions,
  MediaPreviewResult,
  Message,
  MessageAttachment,
  MessageContextResult,
  MessageSearchHit,
  MessagesPageResult,
  NativeLeadKit,
  NativeLeadTakeoverState,
  OpenNativeLeadResult,
  OrchestrationCoverageSummary,
  OrchestrationInstallOptions,
  OrchestrationInstallResult,
  PeerStrategy,
  PolicyConfig,
  ProjectDirInfo,
  ProjectHistorySnapshot,
  PromoteScratchResult,
  PullRequestResult,
  RemoteBridgeStatus,
  Room,
  RoomSnapshot,
  RoomUsageSummary,
  ScratchDirInfo,
  StorageInfo,
  StructuredDiffFile,
  TaskItem,
  TaskStatus,
  TerminalBufferWithSeq,
  TerminalSessionInfo,
  UkihashiEvent,
  WorkspaceFileContent,
  WorkspaceFileEntry,
  WorkspaceHandoffDraft,
  WorkspaceHandoffPreview,
  WorktreeDiffBundle,
  WorktreeInfo,
  WorktreeRecord,
  WorktreeRemovalCheck,
} from '../shared/types';

export type NativeMenuAction = 'open-settings' | 'new-room' | 'open-command' | 'open-attention';

function readInitialThemeArg(): 'dark' | 'light' | undefined {
  for (const arg of process.argv) {
    if (arg === '--ukihashi-theme=dark') return 'dark';
    if (arg === '--ukihashi-theme=light') return 'light';
  }
  return undefined;
}

export interface UkihashiBridge {
  initialTheme?: 'dark' | 'light';
  getPathForFile?: (file: File) => string | null;
  dictate?: (pcm: ArrayBuffer, locale: string) => Promise<string | null>;
  getAttention: () => Promise<AttentionItem[]>;
  onAttention: (cb: (items: AttentionItem[]) => void) => () => void;
  bootstrap: () => Promise<AppBootstrapState>;
  selectRoom: (roomId: string) => Promise<RoomSnapshot | null>;
  listMessagesPage: (roomId: string, options?: ListMessagesPageOptions) => Promise<MessagesPageResult>;
  getMessageContext: (
    roomId: string,
    messageId: number,
    windowSize?: number
  ) => Promise<MessageContextResult | null>;
  getThreadMessages: (roomId: string, rootId: number) => Promise<Message[]>;
  searchRoomMessages: (roomId: string, query: string, limit?: number) => Promise<MessageSearchHit[]>;
  getApprovalOutput: (approvalId: string) => Promise<ApprovalOutputResult | null>;
  createRoom: (input: {
    name: string;
    description?: string;
    repoPath?: string | null;
    mode?: CollaborationMode;
    coordinatorWorkerMode?: CoordinatorWorkerMode;
    peerStrategy?: PeerStrategy;
    maxAutoTurns?: number;
    withDemoMock?: boolean;
    agents?: CreateRoomAgentInput[];
    handoff?: WorkspaceHandoffDraft | null;
  }) => Promise<{ rooms: Room[]; snapshot: RoomSnapshot | null }>;
  updateRoom: (roomId: string, patch: Record<string, unknown>) => Promise<RoomSnapshot | null>;
  inspectScratchDir: (roomId: string) => Promise<ScratchDirInfo>;
  promoteScratchRoom: (
    roomId: string,
    options?: {
      mode?: 'in_place' | 'target_dir';
      initGit?: boolean;
      targetDir?: string;
      copyFiles?: boolean;
    }
  ) => Promise<PromoteScratchResult>;
  deleteRoom: (
    roomId: string,
    cleanupWorktrees?: boolean,
    cleanupScratch?: boolean
  ) => Promise<{ rooms: Room[]; activeRoomId: string | null; snapshot: RoomSnapshot | null }>;
  readNativeAccess: (roomId: string, agentId: string) => Promise<import('../shared/native-access').NativeAccess | null>;
  setNativeAccess: (roomId: string, agentId: string, provider: AgentProvider, access: import('../shared/native-access').NativeAccess | null) => Promise<void>;
  upsertAgent: (input: {
    id?: string;
    roomId: string;
    name: string;
    role: AgentRole;
    provider: AgentProvider;
    command?: string;
    args?: string[];
    model?: string;
    effort?: string;
    apiKey?: string;
    baseUrl?: string;
    systemPrompt?: string;
    color?: string;
    sessionId?: string | null;
  }) => Promise<RoomSnapshot | null>;
  deleteAgent: (roomId: string, agentId: string) => Promise<RoomSnapshot | null>;
  postMessage: (input: {
    roomId: string;
    body: string;
    fromMainChat?: boolean;
    replyTo?: number | null;
    selection?: Partial<import('../shared/types').ModelSelection> & { agentId: string };
    attachments?: MessageAttachment[];
  }) => Promise<Message>;
  wakeAgent: (roomId: string, agentId: string) => Promise<{ ok: boolean }>;
  stopAgent: (roomId: string, agentId: string) => Promise<{ ok: boolean }>;
  resetAgentSession: (roomId: string, agentId: string) => Promise<{ ok: boolean }>;
  emergencyStop: (roomId: string) => Promise<Room | null>;
  togglePause: (roomId: string) => Promise<Room | null>;
  continueRoom: (
    roomId: string,
    mode: 'resume' | 'extend_10' | 'escalate_lead'
  ) => Promise<{ room: Room | null; wokenAgents: string[] }>;
  resolveDecisionGate: (
    roomId: string,
    messageId: number,
    resolution: DecisionGateResolution
  ) => Promise<{ updatedMessage: Message | null; replyMessage: Message | null; wokenAgents: string[] }>;
  resolveApproval: (
    approvalId: string,
    decision: 'approved' | 'rejected',
    options?: { note?: string; editedCommand?: string }
  ) => Promise<ApprovalRequest | null>;
  updatePolicy: (policy: PolicyConfig) => Promise<PolicyConfig>;
  pickDirectory: (options?: { title?: string }) => Promise<string | null>;
  inspectProjectDir: (
    dirPath: string,
    options?: { initGit?: boolean }
  ) => Promise<ProjectDirInfo>;
  createProjectDir: (input: {
    parentDir: string;
    folderName: string;
    initGit?: boolean;
  }) => Promise<CreateProjectDirResult>;
  trashProjectDir: (dirPath: string) => Promise<{ ok: boolean; trashed: boolean; path: string }>;
  pickFiles: (options?: {
    roomId?: string | null;
    defaultPath?: string | null;
    mode?: 'any' | 'file' | 'folder';
  }) => Promise<string[]>;
  saveAttachment: (input: {
    roomId: string;
    fileName: string;
    sourcePath?: string;
    dataBase64?: string;
    dataBytes?: Uint8Array | ArrayBuffer;
    mimeType?: string;
  }) => Promise<MessageAttachment>;
  readMediaPreview: (
    roomId: string | null,
    rawPath: string,
    options?: MediaPreviewOptions
  ) => Promise<MediaPreviewResult>;
  listWorkspaceDir: (
    roomId: string,
    relativeDir?: string,
    worktreeId?: string | null
  ) => Promise<{ ok: boolean; entries: WorkspaceFileEntry[]; truncated?: boolean; error?: string }>;
  searchWorkspaceFiles: (
    roomId: string,
    query: string,
    worktreeId?: string | null
  ) => Promise<WorkspaceFileEntry[]>;
  readWorkspaceFile: (
    roomId: string,
    rawPath: string,
    worktreeId?: string | null,
    options?: MediaPreviewOptions
  ) => Promise<WorkspaceFileContent>;
  copyFileToWorkspace: (
    roomId: string,
    sourcePath: string
  ) => Promise<{ ok: boolean; relativePath?: string; absolutePath?: string; name?: string; error?: string }>;
  terminalCreate: (
    roomId: string,
    options?: { title?: string; cwd?: string; cols?: number; rows?: number }
  ) => Promise<TerminalSessionInfo>;
  terminalWrite: (sessionId: string, data: string) => Promise<{ ok: boolean }>;
  terminalResize: (sessionId: string, cols: number, rows: number) => Promise<{ ok: boolean }>;
  terminalClose: (sessionId: string) => Promise<{ ok: boolean }>;
  terminalList: (roomId: string) => Promise<TerminalSessionInfo[]>;
  terminalBuffer: (sessionId: string) => Promise<string>;
  terminalBufferWithSeq: (sessionId: string) => Promise<TerminalBufferWithSeq>;
  pickSqlite: () => Promise<string | null>;
  importLegacyDb: (
    sqlitePath: string,
    roomName?: string
  ) => Promise<{ rooms: Room[]; importedCount: number; snapshot: RoomSnapshot | null }>;
  listGitBranches: (roomId: string) => Promise<GitBranchInfo[]>;
  createWorktree: (
    roomId: string,
    input: {
      agentId?: string | null;
      taskId?: string | null;
      baseBranch?: string;
      branchName?: string;
      label?: string;
      activate?: boolean;
    }
  ) => Promise<{ record: WorktreeRecord; snapshot: RoomSnapshot | null }>;
  switchAgentWorktree: (
    roomId: string,
    agentId: string,
    worktreeId: string
  ) => Promise<{ agent: AgentProfile; worktree: WorktreeRecord; snapshot: RoomSnapshot | null }>;
  refreshWorktrees: (roomId: string) => Promise<WorktreeInfo[]>;
  readTurnDiff: (id: number, file: string) => Promise<string[]>;
  undoTurn: (id: number) => Promise<boolean>;
  getWorktreeDiff: (roomId: string, targetId: string) => Promise<string>;
  listWorktreeDiffFiles: (roomId: string, targetId: string) => Promise<WorktreeDiffBundle>;
  getWorktreeFileDiff: (roomId: string, targetId: string, filePath: string) => Promise<StructuredDiffFile>;
  syncWorktree: (
    roomId: string,
    targetId: string
  ) => Promise<{ ok: boolean; message: string; conflicts?: string[]; snapshot: RoomSnapshot | null }>;
  commitWorktree: (
    roomId: string,
    targetId: string,
    commitMessage?: string
  ) => Promise<{ ok: boolean; message: string; commitSha?: string; snapshot: RoomSnapshot | null }>;
  pushWorktree: (
    roomId: string,
    targetId: string,
    options?: { autoCommitMessage?: string }
  ) => Promise<{ ok: boolean; message: string; remoteUrl?: string; snapshot: RoomSnapshot | null }>;
  createPullRequest: (
    roomId: string,
    targetId: string,
    input?: { title?: string; body?: string; draft?: boolean }
  ) => Promise<PullRequestResult & { snapshot: RoomSnapshot | null }>;
  mergeWorktree: (
    roomId: string,
    targetId: string,
    strategy: 'merge' | 'squash',
    options?: { commitMessage?: string }
  ) => Promise<{ ok: boolean; message: string; conflicts?: string[]; snapshot: RoomSnapshot | null }>;
  checkWorktreeRemoval: (roomId: string, targetId: string) => Promise<WorktreeRemovalCheck>;
  removeWorktree: (roomId: string, targetId: string, deleteBranch: boolean) => Promise<RoomSnapshot | null>;
  openPath: (targetPath: string) => Promise<void>;
  revealPath: (targetPath: string) => Promise<void>;
  openExternal: (url: string) => Promise<{ ok: boolean }>;
  scanProjectRules: (
    dirPath: string | null
  ) => Promise<Array<{ relativePath: string; absolutePath: string }>>;
  createTask: (
    roomId: string,
    input: {
      title: string;
      description?: string;
      assignedAgentId?: string | null;
      baseBranch?: string | null;
      isolatedWorktree?: boolean;
      branchName?: string;
    }
  ) => Promise<TaskItem[]>;
  updateTask: (
    roomId: string,
    taskId: string,
    patch: {
      title?: string;
      description?: string;
      status?: TaskStatus;
      assignedAgentId?: string | null;
      baseBranch?: string | null;
      worktreeId?: string | null;
    }
  ) => Promise<TaskItem[]>;
  deleteTask: (roomId: string, taskId: string) => Promise<TaskItem[]>;
  getRoomUsage: (roomId: string) => Promise<RoomUsageSummary>;
  getProjectHistory: (
    roomId: string,
    scope?: 'project' | 'room'
  ) => Promise<ProjectHistorySnapshot | null>;
  dispatchTask: (
    roomId: string,
    taskId: string,
    agentId: string,
    options?: { isolatedWorktree?: boolean; baseBranch?: string; worktreeId?: string }
  ) => Promise<{ task: TaskItem; woken: boolean; message: Message; tasks: TaskItem[] }>;
  getMcpBundle: (roomId: string | null) => Promise<McpConnectionBundle>;
  codexModels: (query?: string | import('../shared/types').CodexModelsQuery) => Promise<import('../shared/types').CodexModel[]>;
  apiModels: (query?: import('../shared/types').ApiModelsQuery) => Promise<import('../shared/types').ApiModel[]>;
  detectClis: () => Promise<DetectedCli[]>;
  discoverAgents: () => Promise<DiscoveredAgent[]>;
  listLocalSessions: (options?: {
    repoPath?: string | null;
    limit?: number;
  }) => Promise<LocalAgentSession[]>;
  getLeadKit: (roomId: string | null) => Promise<NativeLeadKit | null>;
  installLeadRules: (
    roomId: string,
    targetFile: 'AGENTS.md' | 'CLAUDE.md'
  ) => Promise<{ ok: boolean; filePath: string; created: boolean; message: string; kit: NativeLeadKit }>;
  updateAppSettings: (
    settings: AppSettings
  ) => Promise<{ appSettings: AppSettings; detectedClis: DetectedCli[]; remoteStatus: RemoteBridgeStatus }>;
  getStorageInfo: () => Promise<StorageInfo>;
  installCodexMcp: () => Promise<{ ok: boolean; message: string; storageInfo: StorageInfo }>;
  installAntigravityMcp: () => Promise<{ ok: boolean; message: string; storageInfo: StorageInfo }>;
  installMcpClient: (clientId: string) => Promise<{ ok: boolean; message: string; storageInfo: StorageInfo }>;
  installHookClient: (clientId: string) => Promise<{ ok: boolean; message: string; storageInfo: StorageInfo }>;
  uninstallHookClient: (clientId: string) => Promise<{ ok: boolean; message: string; storageInfo: StorageInfo }>;
  getOrchestrationCoverage: (
    roomId?: string | null
  ) => Promise<{
    coverage: OrchestrationCoverageSummary;
    storageInfo: StorageInfo;
    leadKit: NativeLeadKit | null;
  }>;
  installOrchestration: (
    options?: OrchestrationInstallOptions
  ) => Promise<OrchestrationInstallResult>;
  buildHandoff: (input: {
    roomId: string;
    fromAgent: string;
    toAgent?: string | null;
    taskId?: string | null;
    summary?: string | null;
    nextSteps?: string[] | null;
    notifyRoom?: boolean;
  }) => Promise<HandoffPack>;
  transferHandoff: (input: {
    roomId: string;
    fromAgent: string;
    toAgent: string;
    taskId?: string | null;
    summary?: string | null;
    nextSteps?: string[] | null;
    wakeTarget?: boolean;
  }) => Promise<HandoffTransferResult>;
  listHandoffs: (roomId: string, toAgent?: string | null) => Promise<HandoffPack[]>;
  previewWorkspaceHandoff: (sourceRoomId: string) => Promise<WorkspaceHandoffPreview>;
  openNativeLead: (roomId: string) => Promise<OpenNativeLeadResult>;
  releaseNativeLead: (roomId: string) => Promise<{ ok: boolean; syncedCount: number }>;
  syncNativeLead: (
    roomId: string
  ) => Promise<{ ok: boolean; syncedCount: number; state: NativeLeadTakeoverState | null }>;
  focusNativeApp: (
    roomId: string,
    agentId?: string | null
  ) => Promise<{ ok: boolean; appName: string | null; error?: string }>;
  dismissNativeAttention: (roomId: string, agentId: string) => Promise<{ ok: boolean }>;
  setWorkerKeepOpen: (
    roomId: string,
    agentId: string,
    keepOpen: boolean
  ) => Promise<{ keepOpen: boolean; keepOpenAgentIds: string[] }>;
  listKeepOpenWorkers: (roomId: string) => Promise<string[]>;
  listPairingState: () => Promise<{
    codes: McpPairingCodeInfo[];
    tokens: McpPairedTokenInfo[];
    localMcpUrl: string;
    remoteMcpUrl: string | null;
  }>;
  createPairingCode: (input?: {
    label?: string;
    scope?: McpPairingScope;
  }) => Promise<{
    created: McpPairingCodeInfo;
    codes: McpPairingCodeInfo[];
    tokens: McpPairedTokenInfo[];
    localMcpUrl: string;
    remoteMcpUrl: string | null;
  }>;
  revokePairingCode: (code: string) => Promise<{
    codes: McpPairingCodeInfo[];
    tokens: McpPairedTokenInfo[];
  }>;
  revokePairedToken: (id: string) => Promise<{
    codes: McpPairingCodeInfo[];
    tokens: McpPairedTokenInfo[];
  }>;
  testMcpConnection: (roomId: string | null) => Promise<McpConnectionTestResult>;
  disconnectMember: (roomId: string, agentId: string, confirmedBusy: boolean) => Promise<boolean>;
  issueSessionTicket: (roomId: string, agentId: string, takeover: boolean) => Promise<string>;
  pingMcpAgent: (roomId: string, agentId: string) => Promise<{ ok: boolean; message: string }>;
  getRemoteStatus: () => Promise<RemoteBridgeStatus>;
  rotateRemoteToken: () => Promise<{ appSettings: AppSettings; remoteStatus: RemoteBridgeStatus }>;
  remoteConnect: (input: {
    baseUrl: string;
    token: string;
  }) => Promise<{ activeRoomId: string | null; rooms: Array<Room & { agents: AgentProfile[] }> }>;
  remoteSnapshot: (input: {
    baseUrl: string;
    token: string;
    roomId: string;
  }) => Promise<{ room: Room; agents: AgentProfile[]; messages: Message[]; tasks: TaskItem[] }>;
  remotePost: (input: {
    baseUrl: string;
    token: string;
    roomId: string;
    author: string;
    body: string;
    replyTo?: number | null;
  }) => Promise<{ message: Message }>;
  remoteSubscribeStart: (input: {
    baseUrl: string;
    token: string;
    roomId: string;
  }) => Promise<{ ok: boolean }>;
  remoteSubscribeStop: () => Promise<{ ok: boolean }>;
  onRemoteEvent: (cb: (event: UkihashiEvent) => void) => () => void;
  onRemoteSseState: (
    cb: (payload: { roomId: string; state: 'connected' | 'reconnecting' | 'error'; error?: string }) => void
  ) => () => void;
  onEvent: (cb: (event: UkihashiEvent) => void) => () => void;
  onMenuAction: (cb: (action: NativeMenuAction) => void) => () => void;
}

const api: UkihashiBridge = {
  initialTheme: readInitialThemeArg(),
  getPathForFile: (file: File): string | null => {
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function') {
        return webUtils.getPathForFile(file) || null;
      }
    } catch {
      // ignore in non-Electron or synthetic File environments
    }
    return null;
  },
  dictate: process.argv.includes('--ukihashi-dictation')
    ? (pcm, locale) => ipcRenderer.invoke('ukihashi:dictate', pcm, locale)
    : undefined,
  getAttention: () => ipcRenderer.invoke('ukihashi:get-attention'),
  onAttention: cb => {
    const listener = (_e: Electron.IpcRendererEvent, items: AttentionItem[]) => cb(items);
    ipcRenderer.on('ukihashi:attention', listener);
    return () => ipcRenderer.removeListener('ukihashi:attention', listener);
  },
  bootstrap: () => ipcRenderer.invoke('ukihashi:bootstrap'),
  selectRoom: (roomId) => ipcRenderer.invoke('ukihashi:select-room', roomId),
  listMessagesPage: (roomId, options) =>
    ipcRenderer.invoke('ukihashi:list-messages-page', roomId, options),
  getMessageContext: (roomId, messageId, windowSize) =>
    ipcRenderer.invoke('ukihashi:get-message-context', roomId, messageId, windowSize),
  getThreadMessages: (roomId, rootId) =>
    ipcRenderer.invoke('ukihashi:get-thread-messages', roomId, rootId),
  searchRoomMessages: (roomId, query, limit) =>
    ipcRenderer.invoke('ukihashi:search-room-messages', roomId, query, limit),
  getApprovalOutput: (approvalId) => ipcRenderer.invoke('ukihashi:get-approval-output', approvalId),
  createRoom: (input) => ipcRenderer.invoke('ukihashi:create-room', input),
  updateRoom: (roomId, patch) => ipcRenderer.invoke('ukihashi:update-room', roomId, patch),
  inspectScratchDir: (roomId) => ipcRenderer.invoke('ukihashi:inspect-scratch-dir', roomId),
  promoteScratchRoom: (roomId, options) =>
    ipcRenderer.invoke('ukihashi:promote-scratch-room', roomId, options),
  deleteRoom: (roomId, cleanupWorktrees, cleanupScratch) =>
    ipcRenderer.invoke('ukihashi:delete-room', roomId, cleanupWorktrees, cleanupScratch),
  readNativeAccess: (...args) => ipcRenderer.invoke('ukihashi:read-native-access', ...args),
  setNativeAccess: (...args) => ipcRenderer.invoke('ukihashi:set-native-access', ...args),
  upsertAgent: (input) => ipcRenderer.invoke('ukihashi:upsert-agent', input),
  deleteAgent: (roomId, agentId) => ipcRenderer.invoke('ukihashi:delete-agent', roomId, agentId),
  postMessage: (input) => ipcRenderer.invoke('ukihashi:post-message', input),
  wakeAgent: (roomId, agentId) => ipcRenderer.invoke('ukihashi:wake-agent', roomId, agentId),
  stopAgent: (roomId, agentId) => ipcRenderer.invoke('ukihashi:stop-agent', roomId, agentId),
  resetAgentSession: (roomId, agentId) =>
    ipcRenderer.invoke('ukihashi:reset-agent-session', roomId, agentId),
  emergencyStop: (roomId) => ipcRenderer.invoke('ukihashi:emergency-stop', roomId),
  togglePause: (roomId) => ipcRenderer.invoke('ukihashi:toggle-pause', roomId),
  continueRoom: (roomId, mode) => ipcRenderer.invoke('ukihashi:continue-room', roomId, mode),
  resolveDecisionGate: (roomId, messageId, resolution) =>
    ipcRenderer.invoke('ukihashi:resolve-decision-gate', roomId, messageId, resolution),
  resolveApproval: (approvalId, decision, options) =>
    ipcRenderer.invoke('ukihashi:resolve-approval', approvalId, decision, options),
  updatePolicy: (policy) => ipcRenderer.invoke('ukihashi:update-policy', policy),
  pickDirectory: (options) => ipcRenderer.invoke('ukihashi:pick-directory', options),
  inspectProjectDir: (dirPath, options) =>
    ipcRenderer.invoke('ukihashi:inspect-project-dir', dirPath, options),
  createProjectDir: (input) => ipcRenderer.invoke('ukihashi:create-project-dir', input),
  trashProjectDir: (dirPath) => ipcRenderer.invoke('ukihashi:trash-project-dir', dirPath),
  pickFiles: (options) => ipcRenderer.invoke('ukihashi:pick-files', options ?? {}),
  saveAttachment: (input) => ipcRenderer.invoke('ukihashi:save-attachment', input),
  readMediaPreview: (roomId, rawPath, options) =>
    ipcRenderer.invoke('ukihashi:read-media-preview', roomId, rawPath, options),
  listWorkspaceDir: (roomId, relativeDir, worktreeId) =>
    ipcRenderer.invoke('ukihashi:list-workspace-dir', roomId, relativeDir, worktreeId),
  searchWorkspaceFiles: (roomId, query, worktreeId) =>
    ipcRenderer.invoke('ukihashi:search-workspace-files', roomId, query, worktreeId),
  readWorkspaceFile: (roomId, rawPath, worktreeId, options) =>
    ipcRenderer.invoke('ukihashi:read-workspace-file', roomId, rawPath, worktreeId, options),
  copyFileToWorkspace: (roomId, sourcePath) =>
    ipcRenderer.invoke('ukihashi:copy-file-to-workspace', roomId, sourcePath),
  terminalCreate: (roomId, options) =>
    ipcRenderer.invoke('ukihashi:terminal-create', roomId, options),
  terminalWrite: (sessionId, data) =>
    ipcRenderer.invoke('ukihashi:terminal-write', sessionId, data),
  terminalResize: (sessionId, cols, rows) =>
    ipcRenderer.invoke('ukihashi:terminal-resize', sessionId, cols, rows),
  terminalClose: (sessionId) => ipcRenderer.invoke('ukihashi:terminal-close', sessionId),
  terminalList: (roomId) => ipcRenderer.invoke('ukihashi:terminal-list', roomId),
  terminalBuffer: (sessionId) => ipcRenderer.invoke('ukihashi:terminal-buffer', sessionId),
  terminalBufferWithSeq: (sessionId) =>
    ipcRenderer.invoke('ukihashi:terminal-buffer-with-seq', sessionId),
  pickSqlite: () => ipcRenderer.invoke('ukihashi:pick-sqlite'),
  importLegacyDb: (sqlitePath, roomName) =>
    ipcRenderer.invoke('ukihashi:import-legacy-db', sqlitePath, roomName),
  listGitBranches: (roomId) => ipcRenderer.invoke('ukihashi:git-list-branches', roomId),
  createWorktree: (roomId, input) => ipcRenderer.invoke('ukihashi:worktree-create', roomId, input),
  switchAgentWorktree: (roomId, agentId, worktreeId) =>
    ipcRenderer.invoke('ukihashi:worktree-switch', roomId, agentId, worktreeId),
  refreshWorktrees: (roomId) => ipcRenderer.invoke('ukihashi:refresh-worktrees', roomId),
  readTurnDiff: (id, file) => ipcRenderer.invoke('ukihashi:read-turn-diff', id, file),
  undoTurn: id => ipcRenderer.invoke('ukihashi:undo-turn', id),
  getWorktreeDiff: (roomId, targetId) => ipcRenderer.invoke('ukihashi:get-worktree-diff', roomId, targetId),
  listWorktreeDiffFiles: (roomId, targetId) =>
    ipcRenderer.invoke('ukihashi:list-worktree-diff-files', roomId, targetId),
  getWorktreeFileDiff: (roomId, targetId, filePath) =>
    ipcRenderer.invoke('ukihashi:get-worktree-file-diff', roomId, targetId, filePath),
  syncWorktree: (roomId, targetId) => ipcRenderer.invoke('ukihashi:sync-worktree', roomId, targetId),
  commitWorktree: (roomId, targetId, commitMessage) =>
    ipcRenderer.invoke('ukihashi:worktree-commit', roomId, targetId, commitMessage),
  pushWorktree: (roomId, targetId, options) =>
    ipcRenderer.invoke('ukihashi:worktree-push', roomId, targetId, options),
  createPullRequest: (roomId, targetId, input) =>
    ipcRenderer.invoke('ukihashi:worktree-create-pr', roomId, targetId, input),
  mergeWorktree: (roomId, targetId, strategy, options) =>
    ipcRenderer.invoke('ukihashi:merge-worktree', roomId, targetId, strategy, options),
  checkWorktreeRemoval: (roomId, targetId) =>
    ipcRenderer.invoke('ukihashi:check-worktree-removal', roomId, targetId),
  removeWorktree: (roomId, targetId, deleteBranch) =>
    ipcRenderer.invoke('ukihashi:remove-worktree', roomId, targetId, deleteBranch),
  openPath: (targetPath) => ipcRenderer.invoke('ukihashi:open-path', targetPath),
  revealPath: (targetPath) => ipcRenderer.invoke('ukihashi:reveal-path', targetPath),
  openExternal: (url) => ipcRenderer.invoke('ukihashi:open-external', url),
  scanProjectRules: (dirPath) => ipcRenderer.invoke('ukihashi:scan-project-rules', dirPath),
  createTask: (roomId, input) => ipcRenderer.invoke('ukihashi:create-task', roomId, input),
  updateTask: (roomId, taskId, patch) => ipcRenderer.invoke('ukihashi:update-task', roomId, taskId, patch),
  deleteTask: (roomId, taskId) => ipcRenderer.invoke('ukihashi:delete-task', roomId, taskId),
  getRoomUsage: (roomId) => ipcRenderer.invoke('ukihashi:get-room-usage', roomId),
  getProjectHistory: (roomId, scope) =>
    ipcRenderer.invoke('ukihashi:get-project-history', roomId, scope ?? 'project'),
  dispatchTask: (roomId, taskId, agentId, options) =>
    ipcRenderer.invoke('ukihashi:dispatch-task', roomId, taskId, agentId, options),
  getMcpBundle: (roomId) => ipcRenderer.invoke('ukihashi:get-mcp-bundle', roomId),
  codexModels: (query) => ipcRenderer.invoke('ukihashi:codex-models', query),
  apiModels: (query) => ipcRenderer.invoke('ukihashi:api-models', query),
  detectClis: () => ipcRenderer.invoke('ukihashi:detect-clis'),
  discoverAgents: () => ipcRenderer.invoke('ukihashi:discover-agents'),
  listLocalSessions: (options) => ipcRenderer.invoke('ukihashi:list-local-sessions', options),
  getLeadKit: (roomId) => ipcRenderer.invoke('ukihashi:get-lead-kit', roomId),
  installLeadRules: (roomId, targetFile) =>
    ipcRenderer.invoke('ukihashi:install-lead-rules', roomId, targetFile),
  updateAppSettings: (settings) => ipcRenderer.invoke('ukihashi:update-app-settings', settings),
  getStorageInfo: () => ipcRenderer.invoke('ukihashi:get-storage-info'),
  installCodexMcp: () => ipcRenderer.invoke('ukihashi:install-codex-mcp'),
  installAntigravityMcp: () => ipcRenderer.invoke('ukihashi:install-antigravity-mcp'),
  installMcpClient: (clientId) => ipcRenderer.invoke('ukihashi:install-mcp-client', clientId),
  installHookClient: (clientId) => ipcRenderer.invoke('ukihashi:install-hook-client', clientId),
  uninstallHookClient: (clientId) => ipcRenderer.invoke('ukihashi:uninstall-hook-client', clientId),
  getOrchestrationCoverage: (roomId) =>
    ipcRenderer.invoke('ukihashi:get-orchestration-coverage', roomId ?? null),
  installOrchestration: (options) =>
    ipcRenderer.invoke('ukihashi:install-orchestration', options ?? {}),
  buildHandoff: (input) => ipcRenderer.invoke('ukihashi:build-handoff', input),
  transferHandoff: (input) => ipcRenderer.invoke('ukihashi:transfer-handoff', input),
  listHandoffs: (roomId, toAgent) =>
    ipcRenderer.invoke('ukihashi:list-handoffs', roomId, toAgent ?? null),
  previewWorkspaceHandoff: (sourceRoomId) =>
    ipcRenderer.invoke('ukihashi:preview-workspace-handoff', sourceRoomId),
  openNativeLead: (roomId) => ipcRenderer.invoke('ukihashi:open-native-lead', roomId),
  releaseNativeLead: (roomId) => ipcRenderer.invoke('ukihashi:release-native-lead', roomId),
  syncNativeLead: (roomId) => ipcRenderer.invoke('ukihashi:sync-native-lead', roomId),
  focusNativeApp: (roomId, agentId) =>
    ipcRenderer.invoke('ukihashi:focus-native-app', roomId, agentId ?? null),
  dismissNativeAttention: (roomId, agentId) =>
    ipcRenderer.invoke('ukihashi:dismiss-native-attention', roomId, agentId),
  setWorkerKeepOpen: (roomId, agentId, keepOpen) =>
    ipcRenderer.invoke('ukihashi:set-worker-keep-open', roomId, agentId, keepOpen),
  listKeepOpenWorkers: (roomId) => ipcRenderer.invoke('ukihashi:list-keep-open-workers', roomId),
  listPairingState: () => ipcRenderer.invoke('ukihashi:list-pairing-state'),
  createPairingCode: (input) => ipcRenderer.invoke('ukihashi:create-pairing-code', input ?? {}),
  revokePairingCode: (code) => ipcRenderer.invoke('ukihashi:revoke-pairing-code', code),
  revokePairedToken: (id) => ipcRenderer.invoke('ukihashi:revoke-paired-token', id),
  testMcpConnection: (roomId) => ipcRenderer.invoke('ukihashi:test-mcp-connection', roomId),
  disconnectMember: (roomId, agentId, confirmedBusy) =>
    ipcRenderer.invoke('ukihashi:disconnect-member', roomId, agentId, confirmedBusy),
  issueSessionTicket: (roomId, agentId, takeover) =>
    ipcRenderer.invoke('ukihashi:issue-session-ticket', roomId, agentId, takeover),
  pingMcpAgent: (roomId, agentId) => ipcRenderer.invoke('ukihashi:ping-mcp-agent', roomId, agentId),
  getRemoteStatus: () => ipcRenderer.invoke('ukihashi:get-remote-status'),
  rotateRemoteToken: () => ipcRenderer.invoke('ukihashi:rotate-remote-token'),
  remoteConnect: (input) => ipcRenderer.invoke('ukihashi:remote-connect', input),
  remoteSnapshot: (input) => ipcRenderer.invoke('ukihashi:remote-snapshot', input),
  remotePost: (input) => ipcRenderer.invoke('ukihashi:remote-post', input),
  remoteSubscribeStart: (input) => ipcRenderer.invoke('ukihashi:remote-subscribe-start', input),
  remoteSubscribeStop: () => ipcRenderer.invoke('ukihashi:remote-subscribe-stop'),
  onRemoteEvent: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: UkihashiEvent) => cb(payload);
    ipcRenderer.on('ukihashi:remote-event', listener);
    return () => ipcRenderer.removeListener('ukihashi:remote-event', listener);
  },
  onRemoteSseState: (cb) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      payload: { roomId: string; state: 'connected' | 'reconnecting' | 'error'; error?: string }
    ) => cb(payload);
    ipcRenderer.on('ukihashi:remote-sse-state', listener);
    return () => ipcRenderer.removeListener('ukihashi:remote-sse-state', listener);
  },
  onEvent: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: UkihashiEvent) => cb(payload);
    ipcRenderer.on('ukihashi:event', listener);
    return () => ipcRenderer.removeListener('ukihashi:event', listener);
  },
  onMenuAction: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, action: NativeMenuAction) => cb(action);
    ipcRenderer.on('ukihashi:menu-action', listener);
    return () => ipcRenderer.removeListener('ukihashi:menu-action', listener);
  },
};

contextBridge.exposeInMainWorld('ukihashi', api);
