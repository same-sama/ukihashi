import crypto from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import os from 'node:os';
import { URL } from 'node:url';
import type {
  AgentActivitySnapshot,
  AgentHookPhase,
  AgentMcpTelemetry,
  NetworkAddress,
  RemoteBridgeStatus,
  TaskStatus,
  UkihashiEvent,
} from '../../shared/types';
import { BRIDGE_VERSION } from '../../mcp/bridge-core';
import type { A2AOrchestrator, WaiterPayload } from '../a2a/orchestrator';
import type { UkihashiStore } from '../db/store';
import type { WorktreeManager } from '../git/worktree';
import { HookDeliveryQueue, isStopHookDeliveryAllowed } from '../mcp/hook-queue';
import { getRoomAttachmentsDir } from '../attachments';
import type { ApprovalManager } from '../policy/guardrail';

export const MCP_TOOLS = [
  {
    name: 'ukihashi_join',
    description:
      '一步接入 Ukihashi 协作房间：自动注册/确认身份、初始化专属隔离 Git Worktree、拉取近期聊天与未完成任务并返回精简协作协议。新对话接入时优先调用此工具。',
    inputSchema: {
      type: 'object',
      properties: {
        agentName: { type: 'string', description: '你的 Agent 名称，如 Codex 或 Antigravity' },
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
      },
      required: ['agentName'],
    },
  },
  {
    name: 'ukihashi_list_rooms',
    description: '列出 Ukihashi 桌面端中的所有协作房间、协作模式（平级/主控）及成员列表。',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'ukihashi_read_messages',
    description: '读取指定房间的聊天记录与未读增量消息。如果未传 roomId，则读取当前激活房间。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        after: { type: 'number', description: '只读取大于此消息 ID 的记录，默认 0' },
        agentName: { type: 'string', description: '可选 Agent 名称，若提供将同步更新其已读游标' },
      },
    },
  },
  {
    name: 'ukihashi_post_message',
    description:
      '向 Ukihashi 房间发送消息并自动唤醒被 @ 提及的协作者（或主控模式下唤醒对方）。完成回合时请带 [DONE] 或 [NEED_USER]。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        author: { type: 'string', description: '发言署名，如 Codex 或 Antigravity' },
        body: { type: 'string', description: '发言正文（支持 Markdown 与 @对方名称）' },
        replyTo: { type: 'number', description: '可选回复的消息 ID' },
        attachments: {
          type: 'array',
          items: { type: 'string' },
          description: '可选：本机图片或产物文件路径列表（绝对路径或相对本房间目录），Ukihashi 会自动内联预览并共享绝对路径给其他成员',
        },
        isProgress: {
          type: 'boolean',
          description: '可选：标记为阶段进度播报（true 时不会提前结束主控直调任务）',
        },
        isFinal: {
          type: 'boolean',
          description: '可选：标记为本轮最终完整回复（true 时立即结束当前主控直调等待并返回给主控）',
        },
      },
      required: ['author', 'body'],
    },
  },
  {
    name: 'ukihashi_wait_for_turn',
    description:
      '挂起等待 Ukihashi 自动唤醒。桥接层默认持续静默保活（断线自动重试，0 空回合不污染上下文），只在有新消息或人工唤醒时才返回最新未读消息、工作区信息和角色指令。无需自己编写外部轮询脚本。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        agentName: { type: 'string', description: '你的 Agent 名称，如 Codex 或 Antigravity' },
        timeoutSec: {
          type: 'number',
          description: '可选：单次静默等待上限秒数（默认 0 即持续静默等待直到唤醒或取消；也可指定 5-86400 秒）',
        },
      },
      required: ['agentName'],
    },
  },
  {
    name: 'ukihashi_get_worktree',
    description: '获取或自动创建该 Agent 在当前绑定 Git 仓库中的专属隔离 Worktree 目录与分支名（远端跨机 Agent 仅在自己电脑本地工作）。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        agentName: { type: 'string', description: 'Agent 名称，如 Codex 或 Antigravity' },
      },
      required: ['agentName'],
    },
  },
  {
    name: 'ukihashi_share_patch',
    description:
      '在跨电脑联机或协同评审时，将你本地的 Git Diff / Patch 摘要分享到 Ukihashi 房间供对方电脑的 Agent 审阅或合入。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        author: { type: 'string', description: '分享者的 Agent 名称' },
        summary: { type: 'string', description: '本次改动说明（可包含 @对方名称 以自动唤醒审阅）' },
        branch: { type: 'string', description: '可选本地分支名' },
        diff: { type: 'string', description: 'Unified git diff 文本' },
      },
      required: ['author', 'summary', 'diff'],
    },
  },
  {
    name: 'ukihashi_exec_guarded',
    description:
      '通过 Ukihashi 执行审批护栏运行命令（仅限宿主机本地 Agent；远端跨机 Agent 默认被安全沙箱禁止在宿主机执行 Shell）。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        agentName: { type: 'string', description: '执行命令的 Agent 名称' },
        command: { type: 'string', description: '要执行的 Shell 命令' },
        cwd: { type: 'string', description: '可选执行目录，默认使用分配给该 Agent 的 Worktree 目录' },
      },
      required: ['agentName', 'command'],
    },
  },
  {
    name: 'ukihashi_list_tasks',
    description: '列出当前房间任务看板中的所有任务，可按状态或负责人筛选。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        status: {
          type: 'string',
          enum: ['todo', 'queued', 'in_progress', 'review', 'blocked', 'done'],
          description: '可选按状态筛选',
        },
        assignedAgentName: { type: 'string', description: '可选按负责人名称筛选' },
      },
    },
  },
  {
    name: 'ukihashi_update_task',
    description: '创建或更新房间任务看板状态（支持 blocked 阻塞上报与 review 提请验收）。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        taskId: { type: 'string', description: '更新现有任务时传入任务 ID' },
        title: { type: 'string', description: '创建新任务或重命名时的标题' },
        description: { type: 'string', description: '任务说明' },
        assignedAgentName: { type: 'string', description: '指派执行的 Agent 名称' },
        createdBy: { type: 'string', description: '创建者署名' },
        status: { type: 'string', enum: ['todo', 'queued', 'in_progress', 'review', 'blocked', 'done'] },
      },
    },
  },
  {
    name: 'ukihashi_ask_user',
    description:
      '向人类发起结构化拍板卡片（Decision Gate）并暂停自动接力等待选择。严禁在长文字里用含糊术语让人类猜选项；必须用大白话写清一句话现状、具体问题、以及至少 2 个明确选项（每个选项必须写明「选了会做成什么样」）。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        author: { type: 'string', description: '发起请示的 Agent 名称' },
        summary: { type: 'string', description: '一句话大白话说明当前现状/卡点' },
        question: { type: 'string', description: '需要人类拍板的具体问题' },
        multiSelect: { type: 'boolean', description: '可选：是否允许多选（默认 false 单选）' },
        options: {
          type: 'array',
          minItems: 2,
          description: '至少 2 个清晰选项，禁止只写模糊的“方案 A/B”',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string', description: '简短直观的选项名称（2-12字）' },
              whatHappens: { type: 'string', description: '大白话说明：选这个具体会变成什么样/怎么执行' },
              tradeoff: { type: 'string', description: '可选：一句话优缺点或代价' },
              recommended: { type: 'boolean', description: '可选：是否为主控推荐选项' },
            },
            required: ['label', 'whatHappens'],
          },
        },
      },
      required: ['author', 'summary', 'question', 'options'],
    },
  },
  {
    name: 'ukihashi_submit_deliverable',
    description:
      '提交结构化阶段交付回执（类 Orca worker_done）：汇报实际改动文件、产物路径（图片/文件会自动展示给全员预览）、自检验证结果与已知问题，自动触发主控/同伴严格核验。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        author: { type: 'string', description: '交付人 Agent 名称' },
        summary: { type: 'string', description: '简明说明完成了什么' },
        filesModified: {
          type: 'array',
          items: { type: 'string' },
          description: '实际修改/新增的文件路径列表',
        },
        artifacts: {
          type: 'array',
          items: { type: 'string' },
          description: '生成的图片或产物绝对路径列表（会在聊天区自动渲染预览）',
        },
        verification: { type: 'string', description: '你做了哪些真实自检/测试/视觉核对及结果' },
        knownIssues: { type: 'string', description: '可选：尚未解决的问题或风险（必须如实报告）' },
      },
      required: ['author', 'summary', 'verification'],
    },
  },
  {
    name: 'ukihashi_update_steps',
    description:
      '向聊天区展示并原地更新实时执行计划清单（如 2/4 steps 折叠进度卡片，不刷屏）。执行多步骤任务时在开工、推进和收尾阶段调用，让用户实时看到每一步状态。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        author: { type: 'string', description: '发布/更新计划的 Agent 名称' },
        title: { type: 'string', description: '可选：计划标题（留空则自动显示耗时与步骤数）' },
        reset: { type: 'boolean', description: '可选：true 时新建一张计划卡片而非原地更新本轮卡片' },
        steps: {
          type: 'array',
          minItems: 1,
          maxItems: 12,
          description: '完整有序步骤列表（每次调用传入完整列表以原地刷新）',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: '简短步骤标题（2-16字）' },
              status: {
                type: 'string',
                enum: ['pending', 'in_progress', 'done', 'failed', 'skipped'],
                description: '步骤当前状态',
              },
              owner: { type: 'string', description: '可选：负责该步骤的成员名' },
            },
            required: ['title', 'status'],
          },
        },
      },
      required: ['author', 'steps'],
    },
  },
  {
    name: 'ukihashi_list_team',
    description:
      '【主控原生窗模式】列出 Ukihashi 当前房间已配置好的全部协作成员（名称、角色、专长设定、引擎类型、独立 Git Worktree 分支及是否可免切窗直接调用）。主控在派工或咨询队友前可先调用此工具。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
      },
    },
  },
  {
    name: 'ukihashi_ask_agent',
    description:
      '【主控原生窗核心工具】直接在主控对话内调用 Ukihashi 中配置好的单个或多个协作成员（支持并发传 agentNames）。Ukihashi 会在后台独立 Git Worktree 中运行队员、自动沿用多轮会话记忆并执行高危命令护栏，完成后将队员的完整回复原文、改动文件列表、Diff 摘要与冲突预警直接返回给你，方便你在当前窗口直接向用户展示。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        caller: {
          type: 'string',
          description: '可选：主控署名（如 Antigravity / Claude / Lead），默认 Lead',
        },
        agentName: {
          type: 'string',
          description: '单个目标队员名称（如 Codex 或 Claude）。与 agentNames 二选一',
        },
        agentNames: {
          type: 'array',
          items: { type: 'string' },
          description: '并发调用多个目标队员名称列表（如 ["Codex", "Claude"]）。与 agentName 二选一',
        },
        message: {
          type: 'string',
          description: '要派发给队员的任务说明、评审请求或追问内容',
        },
        mode: {
          type: 'string',
          enum: ['sync', 'async'],
          description: '可选：sync（默认，等待结果直接返回，超时自动转后台 jobId）或 async（立即返回 jobId 后台运行）',
        },
        waitTimeoutSec: {
          type: 'number',
          description: '可选：sync 模式单次最大等待秒数（默认 180，范围 5-1800），超时后任务继续在后台跑并返回 jobId',
        },
      },
      required: ['message'],
    },
  },
  {
    name: 'ukihashi_poll_job',
    description:
      '【主控原生窗模式】查询由 ukihashi_ask_agent 返回的后台任务 jobId 最新状态与队员回复，支持短长轮询等待（waitSec）。',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: 'ukihashi_ask_agent 返回的 jobId' },
        waitSec: {
          type: 'number',
          description: '可选：若任务仍在运行，最多等待多少秒再返回（0-120，默认 30）',
        },
      },
      required: ['jobId'],
    },
  },
  {
    name: 'ukihashi_inspect_worktree',
    description:
      '【主控原生窗模式】检查指定队员独立 Git Worktree 里的真实代码改动（文件清单、增删行数、跨分支冲突预警），传入 filePath 还可直接读取单个文件的 Unified Diff 以便主控严格审查。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        agentName: { type: 'string', description: '要检查的队员名称（如 Codex）' },
        filePath: {
          type: 'string',
          description: '可选：具体相对文件路径，传入后返回该文件的 Unified Diff Patch',
        },
      },
      required: ['agentName'],
    },
  },
];

export function listReachableAddresses(port: number, publicUrl = ''): NetworkAddress[] {
  const results: NetworkAddress[] = [];
  const trimmedPublic = publicUrl.trim().replace(/\/+$/, '');
  if (trimmedPublic) {
    results.push({
      label: '自定义公网/隧道地址',
      address: trimmedPublic,
      url: trimmedPublic,
      kind: 'custom',
    });
  }

  const ifaces = os.networkInterfaces();
  const seen = new Set<string>();
  for (const [ifaceName, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (seen.has(entry.address)) continue;
      seen.add(entry.address);

      const parts = entry.address.split('.').map((n) => Number.parseInt(n, 10));
      const isTailscale = parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
      results.push({
        label: isTailscale ? `Tailscale (${ifaceName})` : `局域网 (${ifaceName})`,
        address: entry.address,
        url: `http://${entry.address}:${port}`,
        kind: isTailscale ? 'tailscale' : 'lan',
      });
    }
  }

  results.sort((a, b) => {
    const order = { custom: 0, tailscale: 1, lan: 2 };
    return order[a.kind] - order[b.kind];
  });
  return results;
}

class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

const LOOPBACK_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const RESERVED_AUTHORS = new Set(['用户', 'user', 'ukihashi', 'system', '系统']);

function isLoopbackHostHeader(host?: string): boolean {
  if (!host) return false;
  const trimmed = host.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx === -1) return false;
    const hostname = trimmed.slice(0, closeIdx + 1);
    const rest = trimmed.slice(closeIdx + 1);
    if (rest && !/^:\d+$/.test(rest)) return false;
    return hostname === '[::1]';
  }
  const colonIdx = trimmed.lastIndexOf(':');
  const hostname = colonIdx !== -1 ? trimmed.slice(0, colonIdx) : trimmed;
  if (colonIdx !== -1 && !/^\d+$/.test(trimmed.slice(colonIdx + 1))) {
    return false;
  }
  return hostname === '127.0.0.1' || hostname === 'localhost';
}

function assertAgentAuthor(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new HttpError(400, 'author 不能为空');
  }
  if (RESERVED_AUTHORS.has(trimmed.toLowerCase())) {
    throw new HttpError(400, `署名「${trimmed}」为保留名称，Agent 不能以用户/系统身份发言`);
  }
  return trimmed;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const data = Buffer.from(JSON.stringify(payload), 'utf8');
  const headers: Record<string, string | number> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
  };
  res.writeHead(status, headers);
  res.end(data);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 2 * 1024 * 1024) {
      throw new HttpError(413, '请求体过大');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new HttpError(400, '无效的 JSON 请求体');
  }
}

function safeTokenEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

interface SseClient {
  roomId: string;
  res: ServerResponse;
  heartbeat: ReturnType<typeof setInterval>;
}

export class LocalServer {
  private readonly store: UkihashiStore;
  private readonly orchestrator: A2AOrchestrator;
  private readonly worktreeManager: WorktreeManager;
  private readonly approvalManager: ApprovalManager;
  private readonly emitEvent: (event: UkihashiEvent) => void;
  private server: http.Server | null = null;
  private actualPort = 18761;
  private portFallbackFrom: number | null = null;
  private currentBindHost = '127.0.0.1';
  private readonly sseClients = new Set<SseClient>();
  private readonly telemetry = new Map<string, AgentMcpTelemetry>();
  private readonly agentActivities = new Map<string, AgentActivitySnapshot>();
  private readonly stopGraceTimers = new Map<string, NodeJS.Timeout>();
  readonly hookQueue = new HookDeliveryQueue();

  constructor(params: {
    store: UkihashiStore;
    orchestrator: A2AOrchestrator;
    worktreeManager: WorktreeManager;
    approvalManager: ApprovalManager;
    emitEvent: (event: UkihashiEvent) => void;
  }) {
    this.store = params.store;
    this.orchestrator = params.orchestrator;
    this.worktreeManager = params.worktreeManager;
    this.approvalManager = params.approvalManager;
    this.emitEvent = params.emitEvent;
    this.orchestrator.setExternalWakeQueuedHandler(({ room, agent, latestMessageId, prompt }) => {
      const hadWaiter = this.hookQueue.hasWaiter(room.id, agent.id);
      this.hookQueue.enqueue({
        roomId: room.id,
        agentId: agent.id,
        agentName: agent.name,
        latestMessageId,
        prompt,
      });
      return hadWaiter;
    });
    this.orchestrator.setExternalHookWaiterChecker((roomId, agentId) =>
      this.hookQueue.hasWaiter(roomId, agentId)
    );
  }

  get port(): number {
    return this.actualPort;
  }

  get fallbackFromPort(): number | null {
    return this.portFallbackFrom;
  }

  getRoomTelemetry(roomId: string): AgentMcpTelemetry[] {
    const list: AgentMcpTelemetry[] = [];
    for (const item of this.telemetry.values()) {
      if (item.roomId !== roomId) continue;
      list.push({
        ...item,
        isWaiting: this.orchestrator.isAgentWaiting(item.roomId, item.agentName),
      });
    }
    list.sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
    return list;
  }

  getRoomActivities(roomId: string): AgentActivitySnapshot[] {
    const list: AgentActivitySnapshot[] = [];
    for (const item of this.agentActivities.values()) {
      if (item.roomId === roomId) list.push(item);
    }
    list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return list;
  }

  clearAgentStoppedActivity(roomId: string, agentId: string): void {
    this.hookQueue.clearForAgent(roomId, agentId);
    const key = `${roomId}:${agentId}`;
    const timer = this.stopGraceTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.stopGraceTimers.delete(key);
    }
    const existing = this.agentActivities.get(key);
    if (existing && existing.phase !== 'idle') {
      this.agentActivities.delete(key);
      this.emitEvent({
        type: 'agent:activity',
        roomId,
        activities: this.getRoomActivities(roomId),
      });
    }
  }

  private correlateHookTargets(params: {
    source: string;
    cwd: string | null;
    agentName: string | null;
  }): Array<{ roomId: string; agentId: string; agentName: string }> {
    const rooms = this.store.listRooms();
    const activeRoomId = this.store.getActiveRoomId();
    const normalizedCwd = params.cwd ? params.cwd.replace(/\/+$/, '') : null;
    const sourceHint = params.source.toLowerCase();

    // 1. Exact worktree path match (highest accuracy when git worktrees are used)
    if (normalizedCwd) {
      const worktreeMatches: Array<{ roomId: string; agentId: string; agentName: string }> = [];
      for (const room of rooms) {
        for (const agent of this.store.listAgents(room.id)) {
          if (!agent.worktreePath) continue;
          const wt = agent.worktreePath.replace(/\/+$/, '');
          if (normalizedCwd === wt || normalizedCwd.startsWith(`${wt}/`)) {
            worktreeMatches.push({ roomId: room.id, agentId: agent.id, agentName: agent.name });
          }
        }
      }
      if (worktreeMatches.length > 0) return worktreeMatches;
    }

    // 2. Explicit agentName match (prefer active room, then all rooms)
    const orderedRooms = [...rooms].sort((a, b) =>
      a.id === activeRoomId ? -1 : b.id === activeRoomId ? 1 : 0
    );
    if (params.agentName) {
      for (const room of orderedRooms) {
        const hit = this.store.findAgentByName(room.id, params.agentName);
        if (hit) return [{ roomId: room.id, agentId: hit.id, agentName: hit.name }];
      }
    }

    // 3. Match by repoPath + client source name hint (e.g. source='antigravity' -> agent named Antigravity*)
    const sourceAliases: Record<string, string[]> = {
      antigravity: ['antigravity', 'agy', 'gemini'],
      codex: ['codex', 'openai'],
      claude: ['claude'],
      cursor: ['cursor'],
      codebuddy: ['codebuddy', 'codebody', 'workbuddy'],
      workbuddy: ['workbuddy', 'codebuddy', 'codebody'],
      qoder: ['qoder', 'qodercli'],
      'qoder-cn': ['qoder', 'qoder-cn', 'qodercli'],
      trae: ['trae'],
      'trae-cn': ['trae', 'trae-cn'],
      qwen: ['qwen'],
      devin: ['devin'],
      droid: ['droid', 'factory'],
    };
    const hints = sourceAliases[sourceHint] ?? [sourceHint];

    const candidateRooms = normalizedCwd
      ? orderedRooms.filter((r) => {
          if (!r.repoPath) return false;
          const rp = r.repoPath.replace(/\/+$/, '');
          return normalizedCwd === rp || normalizedCwd.startsWith(`${rp}/`);
        })
      : orderedRooms.slice(0, 1);

    const searchRooms = candidateRooms.length > 0 ? candidateRooms : orderedRooms.slice(0, 1);
    for (const room of searchRooms) {
      const externals = this.store
        .listAgents(room.id)
        .filter((a) => a.provider === 'mcp_external');
      const byName = externals.find((a) =>
        hints.some((h) => a.name.toLowerCase().includes(h))
      );
      if (byName) return [{ roomId: room.id, agentId: byName.id, agentName: byName.name }];
      if (externals.length === 1) {
        return [{ roomId: room.id, agentId: externals[0].id, agentName: externals[0].name }];
      }
    }
    return [];
  }

  handleHookEvent(body: Record<string, unknown>, stopGraceMs = 2500): {
    matched: number;
    targets: Array<{ roomId: string; agentName: string }>;
    continuationPrompt?: string;
  } {
    const source = typeof body.source === 'string' && body.source.trim() ? body.source.trim() : 'unknown';
    const rawPhase = typeof body.phase === 'string' ? body.phase.trim() : 'idle';
    const validPhases: AgentHookPhase[] = ['thinking', 'tool_use', 'tool_done', 'stopped', 'idle'];
    const phase: AgentHookPhase = validPhases.includes(rawPhase as AgentHookPhase)
      ? (rawPhase as AgentHookPhase)
      : 'idle';
    const toolName =
      typeof body.toolName === 'string' && body.toolName.trim() ? body.toolName.trim() : null;
    const cwd = typeof body.cwd === 'string' && body.cwd.trim() ? body.cwd.trim() : null;
    const agentName =
      typeof body.agentName === 'string' && body.agentName.trim() ? body.agentName.trim() : null;
    const detail =
      typeof body.detail === 'string' && body.detail.trim()
        ? body.detail.trim()
        : toolName
          ? `工具: ${toolName}`
          : null;
    const updatedAt =
      typeof body.timestamp === 'string' && body.timestamp.trim()
        ? body.timestamp.trim()
        : new Date().toISOString();

    const targets = this.correlateHookTargets({ source, cwd, agentName });
    let continuationPrompt: string | undefined;

    for (const target of targets) {
      const key = `${target.roomId}:${target.agentId}`;
      const existingTimer = this.stopGraceTimers.get(key);
      if (existingTimer) {
        clearTimeout(existingTimer);
        this.stopGraceTimers.delete(key);
      }

      const snapshot: AgentActivitySnapshot = {
        roomId: target.roomId,
        agentId: target.agentId,
        agentName: target.agentName,
        source,
        phase,
        toolName,
        detail,
        updatedAt,
      };
      this.agentActivities.set(key, snapshot);

      const agent = this.store.listAgents(target.roomId).find((a) => a.id === target.agentId);
      if (agent && agent.provider === 'mcp_external') {
        if ((phase === 'thinking' || phase === 'tool_use') && !this.orchestrator.isAgentWaiting(target.roomId, target.agentName)) {
          if (agent.status !== 'working') {
            this.store.updateAgent(target.agentId, { status: 'working' });
            this.emitEvent({
              type: 'agent:status',
              roomId: target.roomId,
              agentId: target.agentId,
              status: 'working',
            });
          }
        } else if (phase === 'stopped') {
          // If an eligible client has a queued wake prompt (and isn't waiting on MCP), deliver it once via Stop-hook continuation
          if (!continuationPrompt && !this.orchestrator.isAgentWaiting(target.roomId, target.agentName)) {
            const claimed = this.hookQueue.claim(target.roomId, target.agentId, source);
            if (claimed) {
              continuationPrompt = claimed.prompt;
            }
          }

          if (!continuationPrompt) {
            const checkAndRelease = () => {
              this.stopGraceTimers.delete(key);
              if (this.store.isClosed()) return;
              if (this.orchestrator.isAgentWaiting(target.roomId, target.agentName)) {
                this.clearAgentStoppedActivity(target.roomId, target.agentId);
                return;
              }
              const latest = this.store.listAgents(target.roomId).find((a) => a.id === target.agentId);
              if (latest && latest.status === 'working') {
                this.store.updateAgent(target.agentId, { status: 'idle' });
                this.emitEvent({
                  type: 'agent:status',
                  roomId: target.roomId,
                  agentId: target.agentId,
                  status: 'idle',
                });
              }
            };
            if (stopGraceMs <= 0) {
              checkAndRelease();
            } else {
              const timer = setTimeout(checkAndRelease, stopGraceMs);
              timer.unref?.();
              this.stopGraceTimers.set(key, timer);
            }
          }
        }
      }

      this.emitEvent({
        type: 'agent:activity',
        roomId: target.roomId,
        activities: this.getRoomActivities(target.roomId),
      });
    }

    return {
      matched: targets.length,
      targets: targets.map((t) => ({ roomId: t.roomId, agentName: t.agentName })),
      ...(continuationPrompt ? { continuationPrompt } : {}),
    };
  }

  private shouldHoldStopHook(
    roomId: string,
    agentId: string,
    source: string,
    forceWait = false
  ): boolean {
    if (!isStopHookDeliveryAllowed(source)) return false;
    const room = this.store.getRoom(roomId);
    if (!room || room.status !== 'active') return false;
    const agents = this.store.listAgents(roomId);
    const agent = agents.find((a) => a.id === agentId);
    if (!agent || agent.provider !== 'mcp_external') return false;
    if (this.orchestrator.isAgentWaiting(roomId, agent.name)) return false;

    if (forceWait) return true;

    const recentMessages = this.store.listMessages(roomId, 0);
    const latest = recentMessages[recentMessages.length - 1];
    const gateReason = typeof latest?.metadata?.gateReason === 'string' ? latest.metadata.gateReason : '';
    if (
      gateReason === 'done' ||
      gateReason === 'need_user' ||
      gateReason === 'decision_gate' ||
      gateReason === 'turn_limit' ||
      gateReason === 'circuit_broken'
    ) {
      return false;
    }

    // Hold when another collaborator is actively working/thinking/awaiting approval
    const nowMs = Date.now();
    const otherBusy = agents.some((other) => {
      if (other.id === agentId) return false;
      if (
        other.status === 'working' ||
        other.status === 'thinking' ||
        other.status === 'waiting_approval'
      ) {
        return true;
      }
      const act = this.agentActivities.get(`${roomId}:${other.id}`);
      if (act && (act.phase === 'thinking' || act.phase === 'tool_use')) {
        const ts = Date.parse(act.updatedAt);
        if (Number.isFinite(ts) && nowMs - ts < 60_000) return true;
      }
      return false;
    });
    if (otherBusy) return true;

    // Also hold briefly when the room had very recent message activity (e.g. just posted @Peer)
    if (latest) {
      const latestMs = Date.parse(latest.createdAt);
      if (Number.isFinite(latestMs) && nowMs - latestMs < 45_000) {
        return true;
      }
    }

    return false;
  }

  /**
   * Async Stop-Hook handler with collaborative long-wait waiter support.
   * When a Stop-hook-eligible client finishes a turn during an active collaboration cycle,
   * holds the Stop hook reactively until a teammate's reply wakes it (delivering instantly
   * via Stop-hook continuation without requiring the LLM to call ukihashi_wait_for_turn),
   * or releases immediately when the room reaches [DONE] / pause / stop / timeout.
   */
  async handleHookEventAsync(
    body: Record<string, unknown>,
    options?: { signal?: AbortSignal; stopGraceMs?: number }
  ): Promise<{
    matched: number;
    targets: Array<{ roomId: string; agentName: string }>;
    continuationPrompt?: string;
    waited?: boolean;
  }> {
    const base = this.handleHookEvent(body, options?.stopGraceMs);
    if (base.continuationPrompt) {
      return base;
    }

    const source = typeof body.source === 'string' && body.source.trim() ? body.source.trim() : 'unknown';
    const rawPhase = typeof body.phase === 'string' ? body.phase.trim() : 'idle';
    const rawWaitSec = typeof body.waitSec === 'number' && Number.isFinite(body.waitSec) ? body.waitSec : 0;
    const waitSec = Math.min(Math.max(rawWaitSec, 0), 300);

    if (rawPhase !== 'stopped' || waitSec <= 0 || base.targets.length === 0) {
      return base;
    }

    const forceWait = Boolean(body.forceWait);
    let waitTarget: { roomId: string; agentId: string; agentName: string } | null = null;
    for (const t of base.targets) {
      const ag = this.store.findAgentByName(t.roomId, t.agentName);
      if (ag && this.shouldHoldStopHook(t.roomId, ag.id, source, forceWait)) {
        waitTarget = { roomId: t.roomId, agentId: ag.id, agentName: ag.name };
        break;
      }
    }
    if (!waitTarget) {
      return base;
    }

    const key = `${waitTarget.roomId}:${waitTarget.agentId}`;
    const existingGrace = this.stopGraceTimers.get(key);
    if (existingGrace) {
      clearTimeout(existingGrace);
      this.stopGraceTimers.delete(key);
    }

    const current = this.store.getAgent(waitTarget.agentId);
    if (current && current.status !== 'listening') {
      this.store.updateAgent(waitTarget.agentId, { status: 'listening' });
      this.emitEvent({
        type: 'agent:status',
        roomId: waitTarget.roomId,
        agentId: waitTarget.agentId,
        status: 'listening',
      });
    }
    this.agentActivities.set(key, {
      roomId: waitTarget.roomId,
      agentId: waitTarget.agentId,
      agentName: waitTarget.agentName,
      source,
      phase: 'idle',
      toolName: null,
      detail: 'Hook 自动待命',
      updatedAt: new Date().toISOString(),
    });
    this.emitEvent({
      type: 'agent:activity',
      roomId: waitTarget.roomId,
      activities: this.getRoomActivities(waitTarget.roomId),
    });

    const delivered = await this.hookQueue.waitForDelivery({
      roomId: waitTarget.roomId,
      agentId: waitTarget.agentId,
      source,
      timeoutMs: waitSec * 1000,
      signal: options?.signal,
    });

    if (this.store.isClosed()) {
      return {
        ...base,
        waited: true,
      };
    }

    if (delivered) {
      this.store.updateAgent(waitTarget.agentId, { status: 'working' });
      this.emitEvent({
        type: 'agent:status',
        roomId: waitTarget.roomId,
        agentId: waitTarget.agentId,
        status: 'working',
      });
      this.agentActivities.set(key, {
        roomId: waitTarget.roomId,
        agentId: waitTarget.agentId,
        agentName: waitTarget.agentName,
        source,
        phase: 'thinking',
        toolName: null,
        detail: 'Hook 自动唤醒',
        updatedAt: new Date().toISOString(),
      });
      this.emitEvent({
        type: 'agent:activity',
        roomId: waitTarget.roomId,
        activities: this.getRoomActivities(waitTarget.roomId),
      });
      return {
        ...base,
        continuationPrompt: delivered.prompt,
        waited: true,
      };
    }

    // Released without delivery (room done/paused/stopped or wait window elapsed)
    if (!this.orchestrator.isAgentWaiting(waitTarget.roomId, waitTarget.agentName)) {
      const latest = this.store.getAgent(waitTarget.agentId);
      if (latest && latest.status === 'listening') {
        this.store.updateAgent(waitTarget.agentId, { status: 'idle' });
        this.emitEvent({
          type: 'agent:status',
          roomId: waitTarget.roomId,
          agentId: waitTarget.agentId,
          status: 'idle',
        });
      }
      this.agentActivities.set(key, {
        roomId: waitTarget.roomId,
        agentId: waitTarget.agentId,
        agentName: waitTarget.agentName,
        source,
        phase: 'stopped',
        toolName: null,
        detail: null,
        updatedAt: new Date().toISOString(),
      });
      this.emitEvent({
        type: 'agent:activity',
        roomId: waitTarget.roomId,
        activities: this.getRoomActivities(waitTarget.roomId),
      });
    }

    return {
      ...base,
      waited: true,
    };
  }

  private recordTelemetry(params: {
    roomId: string;
    agentName: string;
    bridgeVersion: string | null;
    capabilities: string;
    toolName: string;
    isRemote: boolean;
  }): void {
    const name = params.agentName.trim();
    if (!name) return;
    const key = `${params.roomId}:${name.toLowerCase()}`;
    const prev = this.telemetry.get(key);
    const bridgeVersion = params.bridgeVersion || null;
    const isLatestBridge = bridgeVersion === BRIDGE_VERSION;
    const silentHoldSupported =
      isLatestBridge || params.capabilities.split(',').includes('silent-hold');

    const next: AgentMcpTelemetry = {
      roomId: params.roomId,
      agentName: name,
      bridgeVersion,
      expectedBridgeVersion: BRIDGE_VERSION,
      isLatestBridge,
      silentHoldSupported,
      lastSeenAt: new Date().toISOString(),
      lastTool: params.toolName,
      isWaiting: this.orchestrator.isAgentWaiting(params.roomId, name),
      isRemote: params.isRemote,
    };
    this.telemetry.set(key, next);

    const changedSignificantly =
      !prev ||
      prev.bridgeVersion !== next.bridgeVersion ||
      prev.isWaiting !== next.isWaiting ||
      prev.lastTool !== next.lastTool ||
      Date.now() - Date.parse(prev.lastSeenAt) > 10_000;

    if (changedSignificantly) {
      this.emitEvent({
        type: 'mcp:telemetry',
        roomId: params.roomId,
        telemetry: this.getRoomTelemetry(params.roomId),
      });
    }
  }

  get bindHost(): string {
    return this.currentBindHost;
  }

  get baseUrl(): string {
    return `http://127.0.0.1:${this.actualPort}`;
  }

  getRemoteStatus(): RemoteBridgeStatus {
    const cfg = this.store.getAppSettings().remoteBridge;
    const token = cfg.token || this.store.ensureRemoteToken();
    return {
      enabled: cfg.enabled,
      bindHost: this.currentBindHost,
      port: this.actualPort,
      token,
      allowRemoteExec: cfg.allowRemoteExec,
      publicUrl: cfg.publicUrl,
      addresses: listReachableAddresses(this.actualPort, cfg.publicUrl),
    };
  }

  pushEvent(event: UkihashiEvent): void {
    const roomId = 'roomId' in event ? event.roomId : event.type === 'room:updated' ? event.room.id : event.approval.roomId;
    if (event.type === 'room:updated' && event.room.status !== 'active') {
      this.hookQueue.releaseRoom(event.room.id);
    } else if (event.type === 'message:created') {
      const gateReason =
        typeof event.message.metadata?.gateReason === 'string'
          ? event.message.metadata.gateReason
          : '';
      if (
        gateReason === 'done' ||
        gateReason === 'need_user' ||
        gateReason === 'decision_gate' ||
        gateReason === 'turn_limit' ||
        gateReason === 'circuit_broken'
      ) {
        this.hookQueue.releaseRoom(event.roomId);
      }
    }
    const frame = `data: ${JSON.stringify(event)}\n\n`;
    for (const client of this.sseClients) {
      if (client.roomId === roomId || client.roomId === '*') {
        try {
          client.res.write(frame);
        } catch {
          clearInterval(client.heartbeat);
          this.sseClients.delete(client);
        }
      }
    }
  }

  async start(preferredPort = 18761, bindHost = '127.0.0.1'): Promise<number> {
    if (this.server) return this.actualPort;
    this.currentBindHost = bindHost;

    this.server = http.createServer((req, res) => {
      void this.handleRequest(req, res).catch((err) => {
        if (!res.headersSent) {
          const status = err instanceof HttpError ? err.status : 500;
          sendJson(res, status, { error: (err as Error).message });
        }
      });
    });
    // Disable Node's default 300s requestTimeout so long-poll MCP and SSE streams never collide with it.
    this.server.requestTimeout = 0;
    this.server.headersTimeout = 60_000;

    const listenOn = (port: number) =>
      new Promise<number>((resolve, reject) => {
        this.server!.once('error', reject);
        this.server!.listen(port, bindHost, () => {
          const addr = this.server!.address();
          const p = typeof addr === 'object' && addr ? addr.port : port;
          resolve(p);
        });
      });

    this.portFallbackFrom = null;
    try {
      this.actualPort = await listenOn(preferredPort);
    } catch {
      this.portFallbackFrom = preferredPort > 0 ? preferredPort : null;
      this.actualPort = await listenOn(0);
    }
    return this.actualPort;
  }

  async rebind(preferredPort: number, bindHost: string): Promise<number> {
    if (this.server && this.currentBindHost === bindHost && this.actualPort === preferredPort) {
      return this.actualPort;
    }
    await this.stop();
    return this.start(preferredPort, bindHost);
  }

  async stop(): Promise<void> {
    this.hookQueue.releaseAll();
    for (const timer of this.stopGraceTimers.values()) {
      clearTimeout(timer);
    }
    this.stopGraceTimers.clear();
    for (const client of this.sseClients) {
      clearInterval(client.heartbeat);
      try {
        client.res.end();
      } catch {
        // ignore
      }
    }
    this.sseClients.clear();
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
      srv.closeAllConnections?.();
    });
  }

  private resolveRoomId(candidate?: unknown): string {
    if (typeof candidate === 'string' && candidate.trim()) {
      const trimmed = candidate.trim();
      const room = this.store.getRoom(trimmed);
      if (room) return room.id;
      throw new HttpError(404, `找不到指定房间: ${trimmed}（请先调用 ukihashi_list_rooms 核对房间 ID）`);
    }
    const active = this.store.getActiveRoomId();
    if (active) return active;
    const first = this.store.listRooms()[0];
    if (!first) throw new Error('当前没有任何房间');
    return first.id;
  }

  private authenticateCaller(req: IncomingMessage): {
    allowed: boolean;
    status?: number;
    error?: string;
    isRemote: boolean;
  } {
    if (req.headers.origin) {
      return {
        allowed: false,
        status: 403,
        error: 'Ukihashi 网桥不接受浏览器跨源请求',
        isRemote: true,
      };
    }

    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const presented =
      bearer ||
      (typeof req.headers['x-ukihashi-token'] === 'string'
        ? req.headers['x-ukihashi-token'].trim()
        : '');

    const remoteAddr = req.socket.remoteAddress || '';
    const socketLoopback = LOOPBACK_ADDRS.has(remoteAddr);
    const cfg = this.store.getAppSettings().remoteBridge;

    if (!presented) {
      return {
        allowed: false,
        status: 401,
        error: '缺少访问 Token（Authorization: Bearer <token>）',
        isRemote: !socketLoopback,
      };
    }

    if (safeTokenEquals(presented, this.store.ensureLocalToken())) {
      if (!socketLoopback || !isLoopbackHostHeader(req.headers.host)) {
        return {
          allowed: false,
          status: 403,
          error: '本地 Token 仅限本机 127.0.0.1 访问',
          isRemote: true,
        };
      }
      return {
        allowed: true,
        isRemote: req.headers['x-ukihashi-remote'] === '1',
      };
    }

    const expectedRemoteToken = cfg.token || this.store.ensureRemoteToken();
    if (safeTokenEquals(presented, expectedRemoteToken)) {
      if (!cfg.enabled) {
        return {
          allowed: false,
          status: 403,
          error: '宿主机尚未开启跨电脑联机模式 (Remote Bridge)。请在宿主机 Ukihashi 设置中开启。',
          isRemote: true,
        };
      }
      return { allowed: true, isRemote: true };
    }

    if (!cfg.enabled && !socketLoopback) {
      return {
        allowed: false,
        status: 403,
        error: '宿主机尚未开启跨电脑联机模式 (Remote Bridge)。请在宿主机 Ukihashi 设置中开启。',
        isRemote: true,
      };
    }

    return {
      allowed: false,
      status: 401,
      error: 'Remote Bridge Token 无效或缺失，请核对宿主机密钥。',
      isRemote: true,
    };
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url || '/', this.baseUrl);
    const pathname = url.pathname;
    const method = (req.method || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    if (this.store.isClosed()) {
      sendJson(res, 503, { error: 'Ukihashi 正在退出' });
      return;
    }

    // Health check (safe metadata only)
    if (method === 'GET' && pathname === '/api/health') {
      const cfg = this.store.getAppSettings().remoteBridge;
      return sendJson(
        res,
        200,
        { ok: true, name: 'Ukihashi', port: this.actualPort, remoteEnabled: cfg.enabled }
      );
    }

    const auth = this.authenticateCaller(req);
    if (!auth.allowed) {
      return sendJson(res, auth.status ?? 403, { error: auth.error });
    }
    const isRemote = auth.isRemote;

    // Legacy ReviewRoom compatibility (authenticated)
    if (method === 'GET' && pathname === '/messages') {
      const roomId = this.resolveRoomId(url.searchParams.get('roomId'));
      const after = Number.parseInt(url.searchParams.get('after') || '0', 10) || 0;
      const rows = this.store.listMessages(roomId, after).map((m) => ({
        id: m.id,
        author: m.author,
        body: m.body,
        reply: m.replyTo,
        created: m.createdAt,
      }));
      return sendJson(res, 200, rows);
    }

    if (method === 'POST' && pathname === '/messages') {
      const body = await readJsonBody(req);
      const roomId = this.resolveRoomId(body.roomId);
      const author = assertAgentAuthor(String(body.author || ''));
      const msg = await this.orchestrator.postMessageAndDispatch({
        roomId,
        author,
        authorType: 'agent',
        body: String(body.body || ''),
        replyTo: typeof body.reply === 'number' ? body.reply : null,
        isRemote,
      });
      return sendJson(res, 201, { id: msg.id });
    }

    // REST API: Rooms list
    if (method === 'GET' && pathname === '/api/rooms') {
      const rooms = this.store.listRooms().map((r) => ({
        ...r,
        repoPath: isRemote ? null : r.repoPath,
        agents: this.store.listAgents(r.id).map((a) => ({
          id: a.id,
          name: a.name,
          role: a.role,
          provider: a.provider,
          status: a.status,
          isRemote: Boolean(a.isRemote),
          worktreePath: isRemote ? null : a.worktreePath,
          branchName: isRemote ? null : a.branchName,
        })),
      }));
      return sendJson(
        res,
        200,
        {
          activeRoomId: this.store.getActiveRoomId(),
          rooms,
        }
      );
    }

    // REST API: Room Snapshot (for Remote Client UI)
    const snapshotMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/snapshot$/);
    if (method === 'GET' && snapshotMatch) {
      const roomId = decodeURIComponent(snapshotMatch[1]);
      const room = this.store.getRoom(roomId);
      if (!room) return sendJson(res, 404, { error: '找不到房间' });
      const agents = this.store.listAgents(roomId).map((a) =>
        isRemote ? { ...a, apiKey: '', worktreePath: null } : { ...a, apiKey: '' }
      );
      const messages = this.store.listMessages(roomId, 0);
      const tasks = this.store.listTasks(roomId);
      return sendJson(
        res,
        200,
        {
          room: isRemote ? { ...room, repoPath: null } : room,
          agents,
          messages,
          tasks,
        }
      );
    }

    // REST API: SSE Events Stream
    const eventsMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/events$/);
    if (method === 'GET' && eventsMatch) {
      const roomId = decodeURIComponent(eventsMatch[1]);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write(': connected\n\n');
      const heartbeat = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          // handled on close
        }
      }, 25_000);
      const client: SseClient = { roomId, res, heartbeat };
      this.sseClients.add(client);
      res.on('close', () => {
        clearInterval(heartbeat);
        this.sseClients.delete(client);
      });
      return;
    }

    const roomMessagesMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/messages$/);
    if (roomMessagesMatch) {
      const roomId = decodeURIComponent(roomMessagesMatch[1]);
      if (method === 'GET') {
        const after = Number.parseInt(url.searchParams.get('after') || '0', 10) || 0;
        const agentName = url.searchParams.get('agent');
        const messages = this.store.listMessages(roomId, after);
        if (agentName && messages.length > 0) {
          const ag = this.store.findAgentByName(roomId, agentName);
          if (ag) {
            this.store.updateAgent(ag.id, { lastReadMessageId: messages[messages.length - 1].id });
          }
        }
        return sendJson(res, 200, { messages });
      }
      if (method === 'POST') {
        const body = await readJsonBody(req);
        const author = assertAgentAuthor(String(body.author || ''));
        const msg = await this.orchestrator.postMessageAndDispatch({
          roomId,
          author,
          authorType: 'agent',
          body: String(body.body || ''),
          replyTo: typeof body.replyTo === 'number' ? body.replyTo : null,
          isRemote,
        });
        return sendJson(res, 201, { message: msg });
      }
    }

    const guestMessagesMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/guest-messages$/);
    if (method === 'POST' && guestMessagesMatch) {
      const roomId = decodeURIComponent(guestMessagesMatch[1]);
      const body = await readJsonBody(req);
      const author = assertAgentAuthor(String(body.author || ''));
      const text = String(body.body || '').trim();
      if (!text) {
        throw new HttpError(400, '发言正文不能为空');
      }
      if (this.store.findAgentByName(roomId, author)) {
        throw new HttpError(403, `署名「${author}」与房间内 Agent 重名，人类访客请使用其他昵称`);
      }
      const msg = await this.orchestrator.postMessageAndDispatch({
        roomId,
        author,
        authorType: 'user',
        body: text,
        replyTo: typeof body.replyTo === 'number' ? body.replyTo : null,
        isRemote,
        resetCircuitBreaker: false,
        metadata: { remoteGuest: true },
      });
      return sendJson(res, 201, { message: msg });
    }

    const waitMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/wait$/);
    if (method === 'GET' && waitMatch) {
      const roomId = decodeURIComponent(waitMatch[1]);
      const agentName = assertAgentAuthor(url.searchParams.get('agent') || 'Codex');
      const timeoutSec = Number.parseInt(url.searchParams.get('timeout') || '90', 10) || 90;
      const ac = new AbortController();
      res.on('close', () => {
        if (!res.writableFinished) ac.abort();
      });
      const payload = await this.orchestrator.waitForTurn(roomId, agentName, timeoutSec, ac.signal, {
        isRemote,
      });
      if (res.destroyed || res.writableEnded || ac.signal.aborted) {
        this.orchestrator.rollbackDelivery(roomId, agentName, payload);
        return;
      }
      return sendJson(res, 200, payload);
    }

    const worktreeMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/worktree$/);
    if (method === 'POST' && worktreeMatch) {
      const roomId = decodeURIComponent(worktreeMatch[1]);
      const body = await readJsonBody(req);
      const agentName = String(body.agentName || '');
      const result = await this.handleToolCall(
        'ukihashi_get_worktree',
        { roomId, agentName },
        undefined,
        { isRemote }
      );
      return sendJson(res, 200, result);
    }

    const execMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/exec$/);
    if (method === 'POST' && execMatch) {
      const roomId = decodeURIComponent(execMatch[1]);
      const body = await readJsonBody(req);
      try {
        const result = await this.handleToolCall(
          'ukihashi_exec_guarded',
          {
            roomId,
            agentName: body.agentName,
            command: body.command,
            cwd: body.cwd,
          },
          undefined,
          { isRemote }
        );
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, 403, { error: (err as Error).message });
      }
    }

    if (method === 'POST' && pathname === '/api/hooks/agent-event') {
      if (isRemote) {
        return sendJson(res, 403, { error: 'Hook 探针仅允许本机回环调用' });
      }
      const body = await readJsonBody(req);
      const ac = new AbortController();
      res.on('close', () => {
        if (!res.writableFinished) ac.abort();
      });
      const result = await this.handleHookEventAsync(body, { signal: ac.signal });
      if (res.destroyed || res.writableEnded) return;
      return sendJson(res, 200, { ok: true, ...result });
    }

    // Streamable HTTP MCP endpoint
    if (method === 'POST' && pathname === '/mcp') {
      const rpc = await readJsonBody(req);
      const id = (rpc.id as string | number | null | undefined) ?? null;
      const rpcMethod = String(rpc.method || '');
      const params = (rpc.params as Record<string, unknown> | undefined) ?? {};

      if (rpcMethod === 'notifications/initialized') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (rpcMethod === 'initialize') {
        return sendJson(
          res,
          200,
          {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: '2024-11-05',
              capabilities: { tools: {} },
              serverInfo: { name: 'ukihashi', version: '0.1.0' },
            },
          }
        );
      }

      if (rpcMethod === 'tools/list') {
        return sendJson(
          res,
          200,
          {
            jsonrpc: '2.0',
            id,
            result: { tools: MCP_TOOLS },
          }
        );
      }

      if (rpcMethod === 'tools/call') {
        const toolName = String(params.name || '');
        const toolArgs = (params.arguments as Record<string, unknown> | undefined) ?? {};
        const bridgeVersionHeader =
          typeof req.headers['x-ukihashi-bridge-version'] === 'string'
            ? req.headers['x-ukihashi-bridge-version'].trim()
            : null;
        const bridgeCapsHeader =
          typeof req.headers['x-ukihashi-bridge-capabilities'] === 'string'
            ? req.headers['x-ukihashi-bridge-capabilities'].trim()
            : '';
        const ac = new AbortController();
        res.on('close', () => {
          if (!res.writableFinished) ac.abort();
        });
        const actorName = String(toolArgs.agentName || toolArgs.author || '').trim();
        let resolvedTelemetryRoomId: string | null = null;
        if (actorName) {
          try {
            resolvedTelemetryRoomId = this.resolveRoomId(toolArgs.roomId);
            this.recordTelemetry({
              roomId: resolvedTelemetryRoomId,
              agentName: actorName,
              bridgeVersion: bridgeVersionHeader,
              capabilities: bridgeCapsHeader,
              toolName,
              isRemote,
            });
          } catch {
            // room validation errors will be surfaced by handleToolCall
          }
        }
        try {
          const data = await this.handleToolCall(toolName, toolArgs, ac.signal, { isRemote });
          if (resolvedTelemetryRoomId && actorName) {
            this.recordTelemetry({
              roomId: resolvedTelemetryRoomId,
              agentName: actorName,
              bridgeVersion: bridgeVersionHeader,
              capabilities: bridgeCapsHeader,
              toolName,
              isRemote,
            });
          }
          if (
            toolName === 'ukihashi_wait_for_turn' &&
            (res.destroyed || res.writableEnded || ac.signal.aborted) &&
            data &&
            typeof data === 'object' &&
            'woken' in data
          ) {
            this.orchestrator.rollbackDelivery(
              this.resolveRoomId(toolArgs.roomId),
              String(toolArgs.agentName || ''),
              data as WaiterPayload
            );
            return;
          }
          return sendJson(
            res,
            200,
            {
              jsonrpc: '2.0',
              id,
              result: {
                content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
              },
            }
          );
        } catch (err) {
          return sendJson(
            res,
            200,
            {
              jsonrpc: '2.0',
              id,
              result: {
                isError: true,
                content: [{ type: 'text', text: (err as Error).message }],
              },
            }
          );
        }
      }

      return sendJson(
        res,
        200,
        {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${rpcMethod}` },
        }
      );
    }

    sendJson(res, 404, { error: 'Not found' });
  }

  async handleToolCall(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    caller?: { isRemote?: boolean }
  ): Promise<unknown> {
    const isRemote = Boolean(caller?.isRemote);

    switch (name) {
      case 'ukihashi_join': {
        const roomId = this.resolveRoomId(args.roomId);
        const room = this.store.getRoom(roomId);
        if (!room) throw new HttpError(404, '房间不存在');
        const agentName = assertAgentAuthor(String(args.agentName || ''));

        let agent = this.store.findAgentByName(roomId, agentName);
        if (!agent) {
          agent = this.store.createAgent({
            roomId,
            name: agentName,
            role: room.mode === 'coordinator' ? 'worker' : 'peer',
            provider: 'mcp_external',
            isRemote,
          });
          this.emitEvent({ type: 'agents:updated', roomId, agents: this.store.listAgents(roomId) });
        } else if (isRemote && !agent.isRemote) {
          throw new HttpError(
            403,
            `名称「${agentName}」已被宿主机本地 Agent 占用，远端 Agent 请换一个名称（如 Friend-${agentName}）`
          );
        }

        if (
          !isRemote &&
          agent.worktreePath &&
          !this.worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath)
        ) {
          agent =
            this.store.updateAgent(agent.id, { worktreePath: null, branchName: null }) ?? agent;
        }

        if (!isRemote && room.repoPath && room.autoWorktree) {
          try {
            agent = await this.worktreeManager.ensureWorktree(room, agent);
            const worktrees = await this.worktreeManager.inspectRoomWorktrees(
              room,
              this.store.listAgents(roomId)
            );
            this.emitEvent({ type: 'worktree:updated', roomId, worktrees });
          } catch {
            // keep joining even if worktree init fails
          }
        }

        const allMessages = this.store.listMessages(roomId, 0);
        const recentMessages = allMessages.slice(-12);
        const unreadMessages = this.store.listMessages(roomId, agent.lastReadMessageId);
        if (allMessages.length > 0) {
          agent =
            this.store.updateAgent(agent.id, {
              lastReadMessageId: allMessages[allMessages.length - 1].id,
            }) ?? agent;
        }

        const collaborators = this.store.listAgents(roomId).map((a) => ({
          name: a.name,
          role: a.id === room.leadAgentId ? 'lead' : a.role,
          status: a.status,
          isRemote: Boolean(a.isRemote),
        }));

        const openTasks = this.store
          .listTasks(roomId)
          .filter((t) => t.status !== 'done')
          .map((t) => ({
            id: t.id,
            title: t.title,
            status: t.status,
            assignedAgentId: t.assignedAgentId,
          }));

        const myRole = agent.id === room.leadAgentId ? 'lead' : agent.role;
        const roleRule =
          room.mode === 'coordinator'
            ? myRole === 'lead'
              ? '你是严格主控 (Lead)：用 `[TASK: 标题 | @Worker]` 拆解并 `@Worker` 派工（写清验收标准）；收到交付必须亲自核查真实产物/代码/图片（房内有其他成员时可安排交叉挑刺），不达标直接列问题打回 `@Worker` 返工；需要人类拍板请调用 `ukihashi_ask_user` 发起结构化选择卡（用大白话写清每个选项选了会怎样）；全部达标再带 `[DONE]`；无需对方再回复带 `[NO_ACTION]`。'
              : '你是执行者 (Worker)：按主控验收标准高标准交付并自检真实产物，可直接 `@同伴` 协作（连续超 3 轮将自动交回主控仲裁）；完成阶段成果优先调用 `ukihashi_submit_deliverable` 提交改动清单、产物路径与验证结果（如实报告已知问题）；仅确认无需回复时带 `[NO_ACTION]`。'
            : '你是平级协作者：需要交棒请 `@对方名称`，提交阶段成果可用 `ukihashi_submit_deliverable`，需人类拍板优先调用 `ukihashi_ask_user`，达成一致带 `[DONE]`，无需对方再回复带 `[NO_ACTION]` 避免客套循环。';

        const sharedAttachmentsDir = isRemote ? null : getRoomAttachmentsDir(roomId);
        const validWt =
          !isRemote &&
          agent.worktreePath &&
          this.worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath);
        const targetWorkDir = isRemote || !room.repoPath ? null : (validWt ? agent.worktreePath : room.repoPath);
        const targetBranch = validWt ? agent.branchName : null;
        const roomRules = room.description?.trim() || '';
        const agentPersona = agent.systemPrompt?.trim() || '';

        return {
          joined: true,
          room: {
            id: room.id,
            name: room.name,
            rules: roomRules || null,
            mode: room.mode,
            peerStrategy: room.peerStrategy,
            status: room.status,
            baseBranch: room.baseBranch,
            repoPath: isRemote ? null : room.repoPath,
          },
          workspace: {
            projectDir: isRemote ? null : room.repoPath,
            yourWorkDir: targetWorkDir,
            sharedAttachmentsDir,
            branchName: targetBranch,
          },
          me: {
            name: agent.name,
            role: myRole,
            systemPrompt: agentPersona || null,
            isRemote: Boolean(agent.isRemote),
            worktreePath: targetWorkDir,
            branchName: targetBranch,
          },
          collaborators,
          openTasks,
          unreadCount: unreadMessages.length,
          recentMessages,
          protocol: [
            roleRule,
            agentPersona ? `【个人角色设定与专长】${agentPersona}` : '',
            roomRules ? `【房间验收铁律】${roomRules}` : '',
            isRemote
              ? '跨机访客请只在自己本机修改代码，并用 `ukihashi_share_patch` 分享 Diff。'
              : targetWorkDir
                ? `【工作区硬约束】本房间目标工作目录为 ${targetWorkDir}${room.repoPath && room.repoPath !== targetWorkDir ? `（项目根目录：${room.repoPath}）` : ''}。你新建或修改的所有代码、文档（如 .md）、设计稿与产物必须直接保存在 ${targetWorkDir} 内，严禁把新文件写入 ~/.ukihashi 隐藏目录或你外部窗口原本打开的其他项目；${sharedAttachmentsDir} 仅用于读取用户上传的聊天附件。引用产物时请附带完整路径或通过 attachments 参数发出；高危命令走 ukihashi_exec_guarded。`
                : `【工作区提醒】本房间尚未绑定项目目录，动手改文件前请先向用户确认目标路径，严禁误改你外部窗口默认打开的其他仓库；生成的临时图片/文件可放入共享附件目录 ${sharedAttachmentsDir} 并用 attachments 参数或绝对路径发出；高危命令走 ukihashi_exec_guarded。`,
            '发言请调用 `ukihashi_post_message`；复杂多步任务可用 `ukihashi_update_steps` 原地更新实时步骤进度卡；每次发言完或暂无待办时调用一次 `ukihashi_wait_for_turn`（桥接层默认 0 空回合持续静默保活，无需自己写轮询脚本）。',
          ].join(' '),
        };
      }

      case 'ukihashi_list_rooms': {
        const rooms = this.store.listRooms().map((r) => ({
          id: r.id,
          name: r.name,
          mode: r.mode,
          status: r.status,
          repoPath: isRemote ? null : r.repoPath,
          baseBranch: r.baseBranch,
          agents: this.store.listAgents(r.id).map((a) => ({
            id: a.id,
            name: a.name,
            role: a.role,
            status: a.status,
            isRemote: Boolean(a.isRemote),
            worktreePath: isRemote ? null : a.worktreePath,
            branchName: isRemote ? null : a.branchName,
          })),
        }));
        return { activeRoomId: this.store.getActiveRoomId(), rooms };
      }

      case 'ukihashi_read_messages': {
        const roomId = this.resolveRoomId(args.roomId);
        const after = typeof args.after === 'number' ? args.after : 0;
        const messages = this.store.listMessages(roomId, after);
        if (typeof args.agentName === 'string' && args.agentName.trim() && messages.length > 0) {
          const room = this.store.getRoom(roomId);
          const agent = this.store.findAgentByName(roomId, args.agentName);
          if (agent) {
            this.store.updateAgent(agent.id, {
              lastReadMessageId: messages[messages.length - 1].id,
            });
            if (room && room.status === 'active') {
              this.orchestrator.claimQueuedTasksForAgent(
                roomId,
                agent.id,
                this.orchestrator.extractDispatchedTaskIds(messages)
              );
            }
          }
        }
        return { roomId, messages };
      }

      case 'ukihashi_post_message': {
        const roomId = this.resolveRoomId(args.roomId);
        const author = assertAgentAuthor(String(args.author || ''));
        const rawBody = String(args.body || '');
        if (!rawBody.trim()) {
          throw new HttpError(400, 'author 与 body 不能为空');
        }
        const attachmentPaths = Array.isArray(args.attachments)
          ? args.attachments.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
          : undefined;
        const postMeta: Record<string, unknown> = {};
        if (typeof args.isProgress === 'boolean') postMeta.isProgress = args.isProgress;
        if (typeof args.isFinal === 'boolean') postMeta.isFinal = args.isFinal;
        const message = await this.orchestrator.postMessageAndDispatch({
          roomId,
          author,
          authorType: 'agent',
          body: rawBody,
          replyTo: typeof args.replyTo === 'number' ? args.replyTo : null,
          attachmentPaths,
          metadata: Object.keys(postMeta).length > 0 ? postMeta : undefined,
          isRemote,
        });
        if (this.orchestrator.hasPendingExternalConsult(roomId, author)) {
          return {
            ok: true,
            message,
            consultPending: true,
            hint: '此消息已作为阶段进度记录，当前主控直调任务仍在运行中。全部完成后请调用 ukihashi_post_message(..., isFinal: true)（或在正文独占一行附 [DONE]/[NEED_USER]）或 ukihashi_submit_deliverable 提交终稿。',
          };
        }
        return { ok: true, message };
      }

      case 'ukihashi_wait_for_turn': {
        const roomId = this.resolveRoomId(args.roomId);
        const agentName = assertAgentAuthor(String(args.agentName || ''));
        const timeoutSec = typeof args.timeoutSec === 'number' ? args.timeoutSec : 90;
        const silentPoll = Boolean(args._silentPoll);
        const existingAgent = this.store.findAgentByName(roomId, agentName);
        if (existingAgent) {
          this.clearAgentStoppedActivity(roomId, existingAgent.id);
        }
        const payload = await this.orchestrator.waitForTurn(roomId, agentName, timeoutSec, signal, {
          isRemote,
          silentPoll,
        });
        if (payload.reason === 'timeout') {
          return {
            woken: false,
            reason: 'timeout',
            hint: 'No new message yet. Call ukihashi_wait_for_turn again to keep listening.',
          };
        }
        return payload;
      }

      case 'ukihashi_get_worktree': {
        const roomId = this.resolveRoomId(args.roomId);
        const room = this.store.getRoom(roomId);
        if (!room) throw new Error('房间不存在');
        const agentName = assertAgentAuthor(String(args.agentName || ''));

        if (isRemote) {
          return {
            hasRepo: false,
            isRemote: true,
            worktreePath: null,
            branchName: null,
            message:
              '你是跨机接入的 Remote Agent，请在自己电脑本地的 Git Worktree 中工作；完成后可调用 ukihashi_share_patch 将 Diff 分享给房主审阅。',
          };
        }

        let agent = this.store.findAgentByName(roomId, agentName);
        if (!agent) {
          agent = this.store.createAgent({
            roomId,
            name: agentName,
            role: room.mode === 'coordinator' ? 'worker' : 'peer',
            provider: 'mcp_external',
          });
          this.emitEvent({ type: 'agents:updated', roomId, agents: this.store.listAgents(roomId) });
        }
        if (!room.repoPath) {
          return {
            hasRepo: false,
            worktreePath: null,
            branchName: null,
            message: '当前房间尚未绑定 Git 仓库，可在桌面端 Worktrees 面板选择项目目录。',
          };
        }
        const updated = await this.worktreeManager.ensureWorktree(room, agent);
        const worktrees = await this.worktreeManager.inspectRoomWorktrees(
          room,
          this.store.listAgents(roomId)
        );
        this.emitEvent({ type: 'worktree:updated', roomId, worktrees });
        return {
          hasRepo: true,
          repoPath: room.repoPath,
          baseBranch: room.baseBranch,
          worktreePath: updated.worktreePath,
          branchName: updated.branchName,
        };
      }

      case 'ukihashi_share_patch': {
        const roomId = this.resolveRoomId(args.roomId);
        const author = assertAgentAuthor(String(args.author || ''));
        const summary = String(args.summary || '').trim();
        const diff = String(args.diff || '').trim();
        const branch = typeof args.branch === 'string' && args.branch.trim() ? args.branch.trim() : null;
        if (!summary || !diff) {
          throw new HttpError(400, 'author、summary 与 diff 不能为空');
        }
        const clippedDiff = diff.length > 24_000 ? `${diff.slice(0, 24_000)}\n... (已截断)` : diff;
        const body = [
          `📦 **Patch 分享**${branch ? `（分支 \`${branch}\`）` : ''}`,
          '',
          summary,
          '',
          '```diff',
          clippedDiff,
          '```',
        ].join('\n');

        const message = await this.orchestrator.postMessageAndDispatch({
          roomId,
          author,
          authorType: 'agent',
          body,
          metadata: { eventType: 'patch', branch, remote: isRemote },
          isRemote,
        });
        return { ok: true, message };
      }

      case 'ukihashi_exec_guarded': {
        const roomId = this.resolveRoomId(args.roomId);
        const room = this.store.getRoom(roomId);
        if (!room) throw new Error('房间不存在');

        if (isRemote && !this.store.getAppSettings().remoteBridge.allowRemoteExec) {
          throw new Error(
            '安全护栏拦截：远端访客 Agent 默认禁止在宿主机执行 Shell 命令。请在自己电脑本地执行，并通过 ukihashi_share_patch 分享改动。'
          );
        }

        const agentName = String(args.agentName || '').trim() || 'Agent';
        const command = String(args.command || '').trim();
        if (!command) throw new Error('command 不能为空');

        let agent = this.store.findAgentByName(roomId, agentName);
        if (
          agent &&
          agent.worktreePath &&
          !this.worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath)
        ) {
          agent =
            this.store.updateAgent(agent.id, { worktreePath: null, branchName: null }) ?? agent;
        }
        if (room.repoPath && room.autoWorktree && agent && !agent.worktreePath && !isRemote) {
          try {
            agent = await this.worktreeManager.ensureWorktree(room, agent);
          } catch {
            // ignore
          }
        }
        const validExecWt =
          agent?.worktreePath &&
          this.worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath);
        const allowedWorktree = validExecWt ? agent!.worktreePath : room.repoPath ?? null;
        const cwd =
          typeof args.cwd === 'string' && args.cwd.trim()
            ? args.cwd.trim()
            : allowedWorktree || os.tmpdir();

        const res = await this.approvalManager.executeWithGuardrail({
          roomId,
          agentId: agent?.id ?? null,
          agentName,
          command,
          cwd,
          allowedWorktreePath: allowedWorktree,
          signal,
        });

        return {
          approved: res.approved,
          riskLevel: res.approval.riskLevel,
          riskReasons: res.approval.riskReasons,
          exitCode: res.exitCode,
          output: res.output,
          reason: res.reason,
        };
      }

      case 'ukihashi_list_tasks': {
        const roomId = this.resolveRoomId(args.roomId);
        const agents = this.store.listAgents(roomId);
        const agentById = new Map(agents.map((a) => [a.id, a.name]));
        const filterStatus = typeof args.status === 'string' ? args.status.trim() : '';
        const filterAssignee =
          typeof args.assignedAgentName === 'string'
            ? args.assignedAgentName.trim().toLowerCase()
            : '';
        const tasks = this.store
          .listTasks(roomId)
          .filter((t) => {
            if (filterStatus && t.status !== filterStatus) return false;
            if (filterAssignee) {
              const name = t.assignedAgentId ? (agentById.get(t.assignedAgentId) ?? '') : '';
              if (name.toLowerCase() !== filterAssignee) return false;
            }
            return true;
          })
          .map((t) => ({
            ...t,
            assignedAgentName: t.assignedAgentId ? (agentById.get(t.assignedAgentId) ?? null) : null,
          }));
        return { roomId, count: tasks.length, tasks };
      }

      case 'ukihashi_update_task': {
        const roomId = this.resolveRoomId(args.roomId);
        if (typeof args.taskId === 'string' && args.taskId.trim()) {
          const assignee =
            typeof args.assignedAgentName === 'string' && args.assignedAgentName.trim()
              ? this.store.findAgentByName(roomId, args.assignedAgentName)?.id ?? null
              : undefined;
          const updated = this.store.updateTask(args.taskId.trim(), {
            title: typeof args.title === 'string' ? args.title : undefined,
            description: typeof args.description === 'string' ? args.description : undefined,
            assignedAgentId: assignee,
            status: (args.status as TaskStatus | undefined) ?? undefined,
          });
          this.emitEvent({ type: 'task:updated', roomId, tasks: this.store.listTasks(roomId) });
          return { ok: Boolean(updated), task: updated };
        }
        const title = String(args.title || '').trim();
        if (!title) throw new Error('新建任务时 title 不能为空');
        const assignee =
          typeof args.assignedAgentName === 'string' && args.assignedAgentName.trim()
            ? this.store.findAgentByName(roomId, args.assignedAgentName)
            : null;
        let task = this.store.createTask({
          roomId,
          title,
          description: typeof args.description === 'string' ? args.description : '',
          assignedAgentId: assignee?.id ?? null,
          createdBy: typeof args.createdBy === 'string' ? args.createdBy : 'Agent',
          worktreeBranch: isRemote ? null : (assignee?.branchName ?? null),
        });
        if (typeof args.status === 'string' && args.status.trim() && args.status !== 'todo') {
          const updated = this.store.updateTask(task.id, { status: args.status as TaskStatus });
          if (updated) task = updated;
        }
        this.emitEvent({ type: 'task:updated', roomId, tasks: this.store.listTasks(roomId) });
        return { ok: true, task };
      }

      case 'ukihashi_ask_user': {
        const roomId = this.resolveRoomId(args.roomId);
        const author = assertAgentAuthor(String(args.author || ''));
        const summary = String(args.summary || '');
        const question = String(args.question || '');
        const rawOptions = Array.isArray(args.options)
          ? (args.options as Array<{
              label: string;
              whatHappens: string;
              tradeoff?: string;
              recommended?: boolean;
            }>)
          : [];
        const res = this.orchestrator.openDecisionGate({
          roomId,
          author,
          summary,
          question,
          multiSelect: Boolean(args.multiSelect),
          options: rawOptions,
        });
        return {
          ok: true,
          gateId: res.gate.id,
          messageId: res.message.id,
          status: 'pending',
          hint: '拍板卡片已展示给人类并暂停自动接力，请调用 ukihashi_wait_for_turn 等待人类选择。',
        };
      }

      case 'ukihashi_submit_deliverable': {
        const roomId = this.resolveRoomId(args.roomId);
        const author = assertAgentAuthor(String(args.author || ''));
        const summary = String(args.summary || '');
        const verification = String(args.verification || '');
        const filesModified = Array.isArray(args.filesModified)
          ? args.filesModified.filter((x): x is string => typeof x === 'string')
          : [];
        const artifacts = Array.isArray(args.artifacts)
          ? args.artifacts.filter((x): x is string => typeof x === 'string')
          : [];
        const knownIssues = typeof args.knownIssues === 'string' ? args.knownIssues : undefined;
        const res = await this.orchestrator.submitDeliverable({
          roomId,
          author,
          summary,
          filesModified,
          artifacts,
          verification,
          knownIssues,
          isRemote,
        });
        return {
          ok: true,
          messageId: res.message.id,
          deliverable: res.deliverable,
        };
      }

      case 'ukihashi_update_steps': {
        const roomId = this.resolveRoomId(args.roomId);
        const author = assertAgentAuthor(String(args.author || ''));
        const title = typeof args.title === 'string' ? args.title : undefined;
        const reset = Boolean(args.reset);
        const rawSteps = Array.isArray(args.steps)
          ? (args.steps as Array<{
              title: string;
              status: 'pending' | 'in_progress' | 'done' | 'failed' | 'skipped';
              owner?: string;
            }>)
          : [];
        const res = this.orchestrator.updateExecutionPlan({
          roomId,
          author,
          title,
          steps: rawSteps,
          reset,
        });
        return {
          ok: true,
          messageId: res.message.id,
          created: res.created,
          plan: res.plan,
        };
      }

      case 'ukihashi_list_team': {
        const roomId = this.resolveRoomId(args.roomId);
        const room = this.store.getRoom(roomId);
        if (!room) throw new Error('房间不存在');
        const members = this.orchestrator.listTeamMembers(roomId).map((m) =>
          isRemote ? { ...m, worktreePath: null, branchName: null } : m
        );
        return {
          ok: true,
          roomId: room.id,
          roomName: room.name,
          mode: room.mode,
          repoPath: isRemote ? null : room.repoPath,
          baseBranch: room.baseBranch,
          members,
          hint: '使用 ukihashi_ask_agent(agentName 或 agentNames, message) 即可直接调度队员并拿回回复与改动摘要。',
        };
      }

      case 'ukihashi_ask_agent': {
        if (isRemote) {
          throw new Error('安全护栏拦截：跨机访客不允许通过 ukihashi_ask_agent 直接触发宿主机本地队员执行。');
        }
        const roomId = this.resolveRoomId(args.roomId);
        const rawCaller =
          typeof args.caller === 'string' && args.caller.trim() ? args.caller.trim() : 'Lead';
        const caller = assertAgentAuthor(rawCaller);
        const targets: string[] = [];
        if (typeof args.agentName === 'string' && args.agentName.trim()) {
          targets.push(args.agentName.trim());
        }
        if (Array.isArray(args.agentNames)) {
          for (const item of args.agentNames) {
            if (typeof item === 'string' && item.trim()) {
              targets.push(item.trim());
            }
          }
        }
        const message = String(args.message || '').trim();
        const mode = args.mode === 'async' ? 'async' : 'sync';
        const waitTimeoutSec =
          typeof args.waitTimeoutSec === 'number' && Number.isFinite(args.waitTimeoutSec)
            ? args.waitTimeoutSec
            : undefined;

        const outcome = await this.orchestrator.consultAgents({
          roomId,
          caller,
          targets,
          message,
          mode,
          waitTimeoutSec,
          signal,
        });

        return {
          ok: outcome.job.status !== 'error',
          jobId: outcome.job.jobId,
          roomId: outcome.job.roomId,
          status: outcome.job.status,
          completed: outcome.completed,
          timedOutWaiting: outcome.timedOutWaiting,
          results: outcome.job.results,
          displayGuidance: outcome.completed
            ? '请向用户清晰呈现每位队员的关键原话与核心结论（不要过度压缩成一句概括），并附上其改动文件、分支或冲突提示；如需核验具体代码可调用 ukihashi_inspect_worktree。'
            : `部分或全部队员仍在后台执行，请调用 ukihashi_poll_job(jobId: "${outcome.job.jobId}", waitSec: 30) 继续获取结果。`,
        };
      }

      case 'ukihashi_poll_job': {
        if (isRemote) {
          throw new Error('安全护栏拦截：跨机访客不允许查询宿主机本地直调任务。');
        }
        const jobId = String(args.jobId || '').trim();
        if (!jobId) throw new Error('jobId 不能为空');
        const waitSec =
          typeof args.waitSec === 'number' && Number.isFinite(args.waitSec) ? args.waitSec : 30;
        const job = await this.orchestrator.pollConsultJob(jobId, waitSec, signal);
        if (!job) {
          return { ok: false, error: `找不到任务 ${jobId}（不存在或已超过历史保留上限）` };
        }
        return {
          ok: job.status !== 'error',
          jobId: job.jobId,
          roomId: job.roomId,
          status: job.status,
          completed: job.status !== 'running',
          results: job.results,
          displayGuidance:
            job.status === 'running'
              ? `任务仍在运行中，可再次调用 ukihashi_poll_job(jobId: "${job.jobId}", waitSec: 30)。`
              : job.status === 'error'
                ? '部分或全部队员执行失败或因应用重启中断，请查看 results 中的 error 与保留的 sessionId，必要时重新调用 ukihashi_ask_agent 续接上下文。'
                : '请向用户清晰呈现每位队员的关键原话与核心结论，并附上其改动文件与分支。',
        };
      }

      case 'ukihashi_inspect_worktree': {
        if (isRemote) {
          throw new Error('安全护栏拦截：跨机访客不允许读取宿主机本地 Worktree Diff。');
        }
        const roomId = this.resolveRoomId(args.roomId);
        const room = this.store.getRoom(roomId);
        if (!room) throw new Error('房间不存在');
        const agentName = String(args.agentName || '').trim();
        if (!agentName) throw new Error('agentName 不能为空');
        const agent = this.store.findAgentByName(roomId, agentName);
        if (!agent) throw new Error(`房间内找不到队员：${agentName}`);
        if (!room.repoPath || !agent.worktreePath) {
          return {
            ok: true,
            hasWorktree: false,
            agentName: agent.name,
            message: '该队员当前未分配隔离 Git Worktree。',
          };
        }

        const worktrees = await this.worktreeManager.inspectRoomWorktrees(
          room,
          this.store.listAgents(roomId)
        );
        const wtInfo = worktrees.find((w) => w.agentId === agent.id);
        const bundle = await this.worktreeManager.listDiffFiles(room, agent);
        const filePath = typeof args.filePath === 'string' && args.filePath.trim() ? args.filePath.trim() : null;

        let filePatch: {
          path: string;
          status: string;
          additions: number;
          deletions: number;
          isBinary: boolean;
          tooLarge: boolean;
          patch: string;
        } | null = null;
        if (filePath) {
          const diffFile = await this.worktreeManager.getFileDiff(room, agent, filePath);
          const clipped =
            diffFile.patch.length > 32_000
              ? `${diffFile.patch.slice(0, 32_000)}\n... (已截断)`
              : diffFile.patch;
          filePatch = {
            path: diffFile.path,
            status: diffFile.status,
            additions: diffFile.additions,
            deletions: diffFile.deletions,
            isBinary: diffFile.isBinary,
            tooLarge: diffFile.tooLarge,
            patch: clipped,
          };
        }

        return {
          ok: true,
          hasWorktree: Boolean(wtInfo?.exists),
          agentName: agent.name,
          branchName: agent.branchName,
          worktreePath: agent.worktreePath,
          baseBranch: room.baseBranch,
          aheadCount: wtInfo?.aheadCount ?? 0,
          behindCount: wtInfo?.behindCount ?? 0,
          diffStat: wtInfo?.diffStat ?? '',
          conflictsWith: wtInfo?.conflictsWith ?? [],
          totalAdditions: bundle.totalAdditions,
          totalDeletions: bundle.totalDeletions,
          files: bundle.files,
          ...(filePatch ? { filePatch } : {}),
        };
      }

      default:
        throw new Error(`未知工具: ${name}`);
    }
  }
}
