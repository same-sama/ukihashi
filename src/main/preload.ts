import { contextBridge, ipcRenderer } from 'electron';
import type {
  AgentProfile,
  AgentProvider,
  AgentRole,
  AppBootstrapState,
  AppSettings,
  ApprovalRequest,
  CollaborationMode,
  DecisionGateResolution,
  DetectedCli,
  DiscoveredAgent,
  LocalAgentSession,
  McpConnectionBundle,
  McpConnectionTestResult,
  MediaPreviewResult,
  Message,
  MessageAttachment,
  NativeLeadKit,
  PeerStrategy,
  PolicyConfig,
  RemoteBridgeStatus,
  Room,
  RoomSnapshot,
  StorageInfo,
  StructuredDiffFile,
  TaskItem,
  TaskStatus,
  TerminalSessionInfo,
  UkihashiEvent,
  WorkspaceFileContent,
  WorkspaceFileEntry,
  WorktreeDiffBundle,
  WorktreeInfo,
  WorktreeRemovalCheck,
} from '../shared/types';

export type NativeMenuAction = 'open-settings' | 'new-room' | 'open-command';

export interface UkihashiBridge {
  bootstrap: () => Promise<AppBootstrapState>;
  selectRoom: (roomId: string) => Promise<RoomSnapshot | null>;
  createRoom: (input: {
    name: string;
    description?: string;
    repoPath?: string | null;
    mode?: CollaborationMode;
    peerStrategy?: PeerStrategy;
    maxAutoTurns?: number;
    withDemoMock?: boolean;
  }) => Promise<{ rooms: Room[]; snapshot: RoomSnapshot | null }>;
  updateRoom: (roomId: string, patch: Record<string, unknown>) => Promise<RoomSnapshot | null>;
  deleteRoom: (
    roomId: string,
    cleanupWorktrees?: boolean
  ) => Promise<{ rooms: Room[]; activeRoomId: string | null; snapshot: RoomSnapshot | null }>;
  upsertAgent: (input: {
    id?: string;
    roomId: string;
    name: string;
    role: AgentRole;
    provider: AgentProvider;
    command?: string;
    args?: string[];
    model?: string;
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
    replyTo?: number | null;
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
  pickDirectory: () => Promise<string | null>;
  pickFiles: () => Promise<string[]>;
  saveAttachment: (input: {
    roomId: string;
    fileName: string;
    sourcePath?: string;
    dataBase64?: string;
    mimeType?: string;
  }) => Promise<MessageAttachment>;
  readMediaPreview: (roomId: string | null, rawPath: string) => Promise<MediaPreviewResult>;
  listWorkspaceDir: (
    roomId: string,
    relativeDir?: string
  ) => Promise<{ ok: boolean; entries: WorkspaceFileEntry[]; truncated?: boolean; error?: string }>;
  searchWorkspaceFiles: (roomId: string, query: string) => Promise<WorkspaceFileEntry[]>;
  readWorkspaceFile: (roomId: string, rawPath: string) => Promise<WorkspaceFileContent>;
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
  pickSqlite: () => Promise<string | null>;
  importLegacyDb: (
    sqlitePath: string,
    roomName?: string
  ) => Promise<{ rooms: Room[]; importedCount: number; snapshot: RoomSnapshot | null }>;
  refreshWorktrees: (roomId: string) => Promise<WorktreeInfo[]>;
  getWorktreeDiff: (roomId: string, agentId: string) => Promise<string>;
  listWorktreeDiffFiles: (roomId: string, agentId: string) => Promise<WorktreeDiffBundle>;
  getWorktreeFileDiff: (roomId: string, agentId: string, filePath: string) => Promise<StructuredDiffFile>;
  syncWorktree: (
    roomId: string,
    agentId: string
  ) => Promise<{ ok: boolean; message: string; conflicts?: string[]; snapshot: RoomSnapshot | null }>;
  mergeWorktree: (
    roomId: string,
    agentId: string,
    strategy: 'merge' | 'squash'
  ) => Promise<{ ok: boolean; message: string; conflicts?: string[]; snapshot: RoomSnapshot | null }>;
  checkWorktreeRemoval: (roomId: string, agentId: string) => Promise<WorktreeRemovalCheck>;
  removeWorktree: (roomId: string, agentId: string, deleteBranch: boolean) => Promise<RoomSnapshot | null>;
  openPath: (targetPath: string) => Promise<void>;
  revealPath: (targetPath: string) => Promise<void>;
  scanProjectRules: (
    dirPath: string | null
  ) => Promise<Array<{ relativePath: string; absolutePath: string }>>;
  createTask: (
    roomId: string,
    input: { title: string; description?: string; assignedAgentId?: string | null }
  ) => Promise<TaskItem[]>;
  updateTask: (
    roomId: string,
    taskId: string,
    patch: {
      title?: string;
      description?: string;
      status?: TaskStatus;
      assignedAgentId?: string | null;
    }
  ) => Promise<TaskItem[]>;
  deleteTask: (roomId: string, taskId: string) => Promise<TaskItem[]>;
  dispatchTask: (
    roomId: string,
    taskId: string,
    agentId: string
  ) => Promise<{ task: TaskItem; woken: boolean; message: Message; tasks: TaskItem[] }>;
  getMcpBundle: (roomId: string | null) => Promise<McpConnectionBundle>;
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
  testMcpConnection: (roomId: string | null) => Promise<McpConnectionTestResult>;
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
  bootstrap: () => ipcRenderer.invoke('ukihashi:bootstrap'),
  selectRoom: (roomId) => ipcRenderer.invoke('ukihashi:select-room', roomId),
  createRoom: (input) => ipcRenderer.invoke('ukihashi:create-room', input),
  updateRoom: (roomId, patch) => ipcRenderer.invoke('ukihashi:update-room', roomId, patch),
  deleteRoom: (roomId, cleanupWorktrees) =>
    ipcRenderer.invoke('ukihashi:delete-room', roomId, cleanupWorktrees),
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
  pickDirectory: () => ipcRenderer.invoke('ukihashi:pick-directory'),
  pickFiles: () => ipcRenderer.invoke('ukihashi:pick-files'),
  saveAttachment: (input) => ipcRenderer.invoke('ukihashi:save-attachment', input),
  readMediaPreview: (roomId, rawPath) => ipcRenderer.invoke('ukihashi:read-media-preview', roomId, rawPath),
  listWorkspaceDir: (roomId, relativeDir) =>
    ipcRenderer.invoke('ukihashi:list-workspace-dir', roomId, relativeDir),
  searchWorkspaceFiles: (roomId, query) =>
    ipcRenderer.invoke('ukihashi:search-workspace-files', roomId, query),
  readWorkspaceFile: (roomId, rawPath) =>
    ipcRenderer.invoke('ukihashi:read-workspace-file', roomId, rawPath),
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
  pickSqlite: () => ipcRenderer.invoke('ukihashi:pick-sqlite'),
  importLegacyDb: (sqlitePath, roomName) =>
    ipcRenderer.invoke('ukihashi:import-legacy-db', sqlitePath, roomName),
  refreshWorktrees: (roomId) => ipcRenderer.invoke('ukihashi:refresh-worktrees', roomId),
  getWorktreeDiff: (roomId, agentId) => ipcRenderer.invoke('ukihashi:get-worktree-diff', roomId, agentId),
  listWorktreeDiffFiles: (roomId, agentId) =>
    ipcRenderer.invoke('ukihashi:list-worktree-diff-files', roomId, agentId),
  getWorktreeFileDiff: (roomId, agentId, filePath) =>
    ipcRenderer.invoke('ukihashi:get-worktree-file-diff', roomId, agentId, filePath),
  syncWorktree: (roomId, agentId) => ipcRenderer.invoke('ukihashi:sync-worktree', roomId, agentId),
  mergeWorktree: (roomId, agentId, strategy) =>
    ipcRenderer.invoke('ukihashi:merge-worktree', roomId, agentId, strategy),
  checkWorktreeRemoval: (roomId, agentId) =>
    ipcRenderer.invoke('ukihashi:check-worktree-removal', roomId, agentId),
  removeWorktree: (roomId, agentId, deleteBranch) =>
    ipcRenderer.invoke('ukihashi:remove-worktree', roomId, agentId, deleteBranch),
  openPath: (targetPath) => ipcRenderer.invoke('ukihashi:open-path', targetPath),
  revealPath: (targetPath) => ipcRenderer.invoke('ukihashi:reveal-path', targetPath),
  scanProjectRules: (dirPath) => ipcRenderer.invoke('ukihashi:scan-project-rules', dirPath),
  createTask: (roomId, input) => ipcRenderer.invoke('ukihashi:create-task', roomId, input),
  updateTask: (roomId, taskId, patch) => ipcRenderer.invoke('ukihashi:update-task', roomId, taskId, patch),
  deleteTask: (roomId, taskId) => ipcRenderer.invoke('ukihashi:delete-task', roomId, taskId),
  dispatchTask: (roomId, taskId, agentId) =>
    ipcRenderer.invoke('ukihashi:dispatch-task', roomId, taskId, agentId),
  getMcpBundle: (roomId) => ipcRenderer.invoke('ukihashi:get-mcp-bundle', roomId),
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
  testMcpConnection: (roomId) => ipcRenderer.invoke('ukihashi:test-mcp-connection', roomId),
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
