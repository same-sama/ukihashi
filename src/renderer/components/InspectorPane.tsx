import React from 'react';
import { FolderGit2, FolderTree, ListTodo, ShieldAlert } from 'lucide-react';
import type {
  AgentProfile,
  ApprovalRequest,
  PolicyConfig,
  Room,
  TaskItem,
  WorktreeInfo,
} from '../../shared/types';
import { ApprovalsTab } from './ApprovalsTab';
import { FileTreeTab } from './FileTreeTab';
import { OrbitalSpinner } from './MotionPrimitives';
import { type NewTask, type TaskPatch } from './TaskBoard';
import { TasksTab } from './TasksTab';
import { WorktreesTab } from './WorktreesTab';

export type InspectorTab = 'tasks' | 'files' | 'worktrees' | 'approvals';

interface InspectorPaneProps {
  width?: number;
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  room: Room | null;
  agents: AgentProfile[];
  tasks: TaskItem[];
  resolvedDark?: boolean;
  activeFilePath?: string | null;
  fileTreeRefreshToken?: number;
  approvals: ApprovalRequest[];
  worktrees: WorktreeInfo[];
  policy: PolicyConfig;
  defaultMergeStrategy?: 'squash' | 'merge';
  onCreateTask: (input: NewTask) => Promise<TaskItem | null | void>;
  onUpdateTask: (taskId: string, patch: TaskPatch) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onDispatchTask?: (task: TaskItem, agent: AgentProfile) => Promise<void>;
  onCopyAgentPrompt?: (agent: AgentProfile, resumeOnly: boolean) => void;
  onOpenConnectModal?: () => void;
  onExpandTaskBoard?: () => void;
  onResolveApproval: (
    approvalId: string,
    decision: 'approved' | 'rejected',
    options?: { note?: string; editedCommand?: string }
  ) => Promise<void>;
  onOpenGlobalPolicySettings?: () => void;
  onBindRepo: () => Promise<void>;
  onOpenFile: (relativePath: string, name?: string) => void;
  onMentionFile?: (relativePath: string) => void;
  onRefreshWorktrees: () => Promise<void>;
  onViewDiff: (agentId: string, agentName: string, agentColor?: string) => Promise<void>;
  onSyncWorktree: (agentId: string) => Promise<void>;
  onMergeWorktree: (agentId: string, strategy: 'merge' | 'squash') => Promise<void>;
  onRemoveWorktree: (agentId: string) => Promise<void>;
  onOpenPath: (p: string) => Promise<void>;
}

export const InspectorPane: React.FC<InspectorPaneProps> = ({
  width = 308,
  activeTab,
  onChangeTab,
  room,
  agents,
  tasks,
  resolvedDark = false,
  activeFilePath = null,
  fileTreeRefreshToken = 0,
  approvals,
  worktrees,
  policy,
  defaultMergeStrategy,
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  onDispatchTask,
  onCopyAgentPrompt,
  onOpenConnectModal,
  onExpandTaskBoard,
  onResolveApproval,
  onOpenGlobalPolicySettings,
  onBindRepo,
  onOpenFile,
  onMentionFile,
  onRefreshWorktrees,
  onViewDiff,
  onSyncWorktree,
  onMergeWorktree,
  onRemoveWorktree,
  onOpenPath,
}) => {
  const pendingCount = approvals.filter((a) => a.status === 'pending').length;
  const conflictCount = worktrees.filter((w) => w.conflictsWith.length > 0).length;
  const openTasksCount = tasks.filter((t) => t.status !== 'done').length;
  const hasRunningTask = tasks.some((t) => t.status === 'in_progress');
  const tabOrder: InspectorTab[] = ['tasks', 'files', 'worktrees', 'approvals'];
  const activeTabIndex = Math.max(0, tabOrder.indexOf(activeTab));

  return (
    <aside
      aria-label="房间右侧工作区"
      style={{ width }}
      className="ukihashi-inspector-in flex h-full shrink-0 flex-col border-l border-[var(--ag-border)] bg-[var(--ag-surface)]"
    >
      {/* Full-height column header aligned with macOS 40px titlebar (Orca-style sliding pill) */}
      <div className="drag-region flex h-10 shrink-0 items-center border-b border-[var(--ag-border)] px-1.5 text-[11.5px] select-none">
        <div className="no-drag relative grid w-full grid-cols-4 items-center gap-0.5">
          {/* Sliding macOS elevated thumb */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-1/4 rounded-md bg-[var(--ag-elevated)] shadow-sm ring-1 ring-[var(--ag-border)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ transform: `translateX(${activeTabIndex * 100}%)` }}
          />
          <button
            type="button"
            onClick={() => onChangeTab('tasks')}
            title="当前房间任务"
            className={`relative z-10 flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-md px-1 font-medium transition-colors ${
              activeTab === 'tasks'
                ? 'text-[var(--ag-text)]'
                : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
            }`}
          >
            {hasRunningTask ? (
              <OrbitalSpinner className="h-3.5 w-3.5 text-[var(--ag-accent)]" />
            ) : (
              <ListTodo className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>任务</span>
            {openTasksCount > 0 && (
              <span className="font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                {openTasksCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('files')}
            title="当前项目文件"
            className={`relative z-10 flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-md px-1 font-medium transition-colors ${
              activeTab === 'files'
                ? 'text-[var(--ag-text)]'
                : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
            }`}
          >
            <FolderTree className="h-3.5 w-3.5 shrink-0" />
            <span>文件</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('worktrees')}
            title="Git 分支与 Worktree"
            className={`relative z-10 flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-md px-1 font-medium transition-colors ${
              activeTab === 'worktrees'
                ? 'text-[var(--ag-text)]'
                : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
            }`}
          >
            <FolderGit2 className="h-3.5 w-3.5 shrink-0" />
            <span>分支</span>
            {conflictCount > 0 && (
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('approvals')}
            title="高危命令审批"
            className={`relative z-10 flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-md px-1 font-medium transition-colors ${
              activeTab === 'approvals'
                ? 'text-[var(--ag-text)]'
                : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span>审批</span>
            {pendingCount > 0 && (
              <span className="rounded-full bg-red-500 px-1.5 font-mono text-[10px] font-semibold tabular-nums text-white">
                {pendingCount}
              </span>
            )}
          </button>
        </div>
      </div>

      <div key={activeTab} className="ukihashi-tab-panel-in min-h-0 flex-1 overflow-y-auto">
        {activeTab === 'tasks' && (
          <TasksTab
            tasks={tasks}
            agents={agents}
            worktrees={worktrees}
            resolvedDark={resolvedDark}
            onCreateTask={onCreateTask}
            onUpdateTask={onUpdateTask}
            onDeleteTask={onDeleteTask}
            onDispatchTask={onDispatchTask}
            onCopyAgentPrompt={onCopyAgentPrompt}
            onOpenConnectModal={onOpenConnectModal}
            onViewAgentDiff={room?.repoPath ? onViewDiff : undefined}
            onExpandBoard={onExpandTaskBoard}
          />
        )}
        {activeTab === 'files' && (
          <FileTreeTab
            room={room}
            activeFilePath={activeFilePath}
            refreshToken={fileTreeRefreshToken}
            onBindRepo={onBindRepo}
            onOpenFile={onOpenFile}
            onMentionFile={onMentionFile}
            onOpenPath={onOpenPath}
          />
        )}
        {activeTab === 'worktrees' && (
          <WorktreesTab
            room={room}
            worktrees={worktrees}
            defaultMergeStrategy={defaultMergeStrategy}
            onBindRepo={onBindRepo}
            onRefresh={onRefreshWorktrees}
            onViewDiff={onViewDiff}
            onSync={onSyncWorktree}
            onMerge={onMergeWorktree}
            onRemove={onRemoveWorktree}
            onOpenPath={onOpenPath}
          />
        )}
        {activeTab === 'approvals' && (
          <ApprovalsTab
            approvals={approvals}
            policy={policy}
            onResolve={onResolveApproval}
            onOpenGlobalPolicySettings={onOpenGlobalPolicySettings}
          />
        )}
      </div>
    </aside>
  );
};
