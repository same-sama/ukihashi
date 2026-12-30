import { MemberSessions } from './member-sessions';
import { networkAgent, networkEvent, networkRoom } from './network-view';
import { isReadOnlyBridgeRequest } from '../mcp/pairing';

import { listCodexModels } from '../a2a/adapters';
import { resolveAgentByNameOrAlias } from '../../shared/mentions';
import { modelRequestLabel, supportsCodexSelection } from '../../shared/model-selection';
import crypto from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import os from 'node:os';
import { URL } from 'node:url';
import type {
  AgentActivitySnapshot,
  AgentHookPhase,
  AgentMcpTelemetry,
  AgentProfile,
  HandoffPack,
  HandoffTransferResult,
  McpPairingScope,
  NativeAttentionKind,
  NetworkAddress,
  RemoteBridgeStatus,
  Room,
  TaskStatus,
  UkihashiEvent,
} from '../../shared/types';
import { BRIDGE_VERSION } from '../../mcp/bridge-core';
import type { A2AOrchestrator, AgentClientMode, WaiterPayload } from '../a2a/orchestrator';
import type { UkihashiStore } from '../db/store';
import type { WorktreeManager } from '../git/worktree';
import { buildHandoffPack, HandoffRegistry } from '../mcp/handoff';
import { HOOK_CLIENT_REGISTRY } from '../mcp/hook-installer';
import { HookDeliveryQueue, isStopHookDeliveryAllowed } from '../mcp/hook-queue';
import {
  inspectAntigravityTranscriptPendingTool,
  isFastPermissionToolName,
  isNativeQuestionToolName,
  isPermissionGatedToolName,
  resolveNativeAppNameForAgent,
} from '../mcp/native-attention-monitor';
import {
  discoverNewNativeSession,
  locateNativeTranscriptPath,
} from '../mcp/native-transcript-mirror';
import {
  isToolAllowedForPairingScope,
  McpPairingManager,
  type StoredPairedToken,
} from '../mcp/pairing';
import { getRoomAttachmentsDir } from '../attachments';
import { ensureRoomScratchDir } from '../scratch';
import type { ApprovalManager } from '../policy/guardrail';

export const MCP_TOOLS = [
  {
    name: 'ukihashi_join',
    description:
      '无凭证时创建独立新成员。务必保存返回的 sessionKey 并在后续工具调用中传入，使用 me.name 的实际名称。新会话按房间设置分配工作区。正在工作的本地会话请指定 sessionMode 为 existing，保留原工作环境，空闲后再主动查看消息。',
    inputSchema: {
      type: 'object',
      properties: {
        sessionMode: {
          type: 'string', enum: ['new', 'existing'],
          description: '仅首次加入时指定。new 使用房间工作区，existing 保留原有对话、任务和工作目录。',
        },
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
        messageId: { type: 'integer', minimum: 1, description: '精确读取本房间一条原文。不推进游标、不认领任务，与 after 互斥。' },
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
    name: 'ukihashi_recruit_agent',
    description:
      '【主控自主选代理】当房间开启「允许主控自主选代理」时，由主控按任务专长从本机目录中按需招募一位执行代理 (Worker) 加入当前房间；之后可直接调用 ukihashi_ask_agent 派发任务。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        caller: { type: 'string', description: '可选：发起招募的主控名称（默认当前主控）' },
        agent: {
          type: 'string',
          description: '必填：内置代理 ID 或名称（如 codex、claude、qoder、antigravity；可先调 ukihashi_list_team 查看 availableToRecruit）',
        },
        displayName: { type: 'string', description: '可选：加入房间后的显示名称（默认代理简称）' },
        rolePrompt: {
          type: 'string',
          description: '可选：为本次任务附带的职责说明（如“负责前端样式与交互验收”）',
        },
        connectionMode: {
          type: 'string',
          enum: ['auto', 'managed', 'mcp'],
          description: '可选：接入方式（auto 默认优先已安装的官方托管 CLI，mcp 为外部窗口）',
        },
      },
      required: ['agent'],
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
        model: { type: 'string', description: '单次托管 Codex 模型 ID（可选）' },
        effort: { type: 'string', description: '单次托管 Codex 推理强度；可单独传（沿用成员/CLI 默认模型）或与 model 联用' },
        waitTimeoutSec: {
          type: 'number',
          description: '可选：sync 模式单次最大等待秒数（默认 180，范围 5-1800），超时后任务继续在后台跑并返回 jobId',
        },
        includeRecentContext: {
          type: 'boolean',
          description: '可选：是否附带房间近期群聊记录（默认 false，仅传递本次 message 指令文本以减少无关上下文噪音）',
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
  {
    name: 'ukihashi_merge_worktree',
    description:
      '【验收收口合入主分支】将指定成员已验收通过的隔离 Worktree 分支安全合入主仓库基线分支（如 main），内置主仓库脏区检查与冲突预检/自动回滚。支持 dryRun: true 仅做冲突预检；主控模式下仅 Lead 可执行实际合入。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        agentName: { type: 'string', description: '要合入其分支的成员名称（如 Antigravity 或 Codex）' },
        caller: {
          type: 'string',
          description: '可选：发起合入的调用者名称（主控模式下必须为主控 Lead）',
        },
        worktreeId: { type: 'string', description: '可选：指定 Worktree ID（默认该成员当前活跃 Worktree）' },
        strategy: {
          type: 'string',
          enum: ['squash', 'merge'],
          description: '合入策略：squash（默认，压缩为单提交）或 merge（保留分支合并提交 --no-ff）',
        },
        commitMessage: { type: 'string', description: '可选：自定义合入提交信息' },
        autoCommitDirty: {
          type: 'boolean',
          description: '可选：若目标 Worktree 内仍有未提交改动，是否自动 add+commit 后再合入（默认 false，要求先清理提交）',
        },
        dryRun: {
          type: 'boolean',
          description: '可选：true 时仅做只读冲突预检与状态报告，不改动主仓库分支',
        },
      },
      required: ['agentName'],
    },
  },
  {
    name: 'ukihashi_handoff',
    description:
      '标准化任务移交（Handoff）：生成/读取结构化交接包（任务目标 + 上一步结论 + Worktree 分支与 Diff 摘要 + 下一步清单 + 可直接粘贴的交接口令），用于多 GUI 窗口断线接管或跨模型换人继续执行。',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'get', 'list'],
          description: 'create 生成交接包（默认），get 读取指定或最新交接包，list 列出近期交接包',
        },
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        fromAgent: { type: 'string', description: 'create 时必填：移交方 Agent 名称（如 Codex）' },
        toAgent: { type: 'string', description: '可选：接手方 Agent 名称（如 Claude）' },
        taskId: { type: 'string', description: '可选：关联任务 ID' },
        handoffId: { type: 'string', description: 'get 时可选：交接包 ID，不传则返回最新一条' },
        summary: { type: 'string', description: '可选：当前进展与结论摘要（不传则自动提取）' },
        nextSteps: {
          type: 'array',
          items: { type: 'string' },
          description: '可选：建议接手方执行的下一步清单',
        },
        notifyRoom: {
          type: 'boolean',
          description: 'create 时可选：是否在房间发布精简移交通知并唤醒 toAgent（默认 false）',
        },
      },
    },
  },
  {
    name: 'ukihashi_list_approvals',
    description: '查看当前房间的命令/工具权限审批列表（默认仅返回 pending 待审批项）。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        status: {
          type: 'string',
          enum: ['pending', 'all'],
          description: 'pending（默认）或 all',
        },
      },
    },
  },
  {
    name: 'ukihashi_resolve_approval',
    description:
      '【主控代批权限】在设置已开启「允许主控代批队员权限」时，房间主控可附原因批准或拒绝队员的非 CRITICAL 权限提示；人类界面仍可抢先操作，以最先给出的决定为准。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选房间 ID，默认当前激活房间' },
        approvalId: { type: 'string', description: '待审批记录 ID' },
        coordinatorName: { type: 'string', description: '当前主控 Agent 名称' },
        decision: { type: 'string', enum: ['approved', 'rejected'], description: '批准或拒绝' },
        reason: { type: 'string', description: '必填：批准或拒绝的具体说明原因' },
      },
      required: ['approvalId', 'coordinatorName', 'decision', 'reason'],
    },
  },
];

for (const tool of MCP_TOOLS) {
  Object.assign(tool.inputSchema.properties, {
    sessionKey: {
      type: 'string',
      description: '当前会话 join 返回的专属凭证。新建成员时省略，后续调用请传入，不要分享。',
    },
    ...(tool.name === 'ukihashi_join'
      ? {
          sessionTicket: {
            type: 'string',
            description: '仅在用户明确提供续听或接管口令时使用，一次有效。',
          },
        }
      : {}),
  });
}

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

function isRemoteRequest(req: IncomingMessage): boolean {
  return !LOOPBACK_ADDRS.has(req.socket.remoteAddress || '') ||
    !isLoopbackHostHeader(req.headers.host) ||
    Boolean(req.headers['x-forwarded-for'] || req.headers.forwarded) ||
    req.headers['x-ukihashi-remote'] === '1';
}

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

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function readFormOrJsonBody(req: IncomingMessage, maxBytes = 128 * 1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new HttpError(413, '请求体过大');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  const ctype = String(req.headers['content-type'] || '').toLowerCase();
  if (ctype.includes('application/x-www-form-urlencoded')) {
    const sp = new URLSearchParams(raw);
    const out: Record<string, unknown> = {};
    for (const [k, v] of sp.entries()) out[k] = v;
    return out;
  }
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    const sp = new URLSearchParams(raw);
    const out: Record<string, unknown> = {};
    for (const [k, v] of sp.entries()) out[k] = v;
    return out;
  }
}

function safeTokenEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

interface SseClient {
  remote: boolean;
  roomId: string;
  res: ServerResponse;
  heartbeat: ReturnType<typeof setInterval>;
}

export class LocalServer {
  private readonly store: UkihashiStore;
  private readonly sessions: MemberSessions;

  issueSessionTicket(roomId: string, agentId: string, takeover = false): string {
    return this.sessions.issue(roomId, agentId, takeover);
  }
  disconnectMember(roomId: string, agentId: string, confirmedBusy = false): boolean {
    if (!this.sessions.disconnect(roomId, agentId, confirmedBusy)) return false;
    this.emitEvent({ type: 'agents:updated', roomId, agents: this.store.listAgents(roomId) });
    return true;
  }

  private readonly orchestrator: A2AOrchestrator;
  private readonly worktreeManager: WorktreeManager;
  private readonly approvalManager: ApprovalManager;
  private readonly emitEvent: (event: UkihashiEvent) => void;
  private server: http.Server | null = null;
  private shuttingDown = false;
  private actualPort = 18761;
  private portFallbackFrom: number | null = null;
  private currentBindHost = '127.0.0.1';
  private readonly sseClients = new Set<SseClient>();
  private readonly telemetry = new Map<string, AgentMcpTelemetry>();
  private readonly agentActivities = new Map<string, AgentActivitySnapshot>();
  /** Exact `(source, sessionId) -> (roomId, agentId)` bindings learned from `ukihashi_*` tool hooks or explicit agentName. */
  private readonly boundHookSessions = new Map<
    string,
    { roomId: string; agentId: string; agentName: string; boundAt: string }
  >();
  private readonly stopGraceTimers = new Map<string, NodeJS.Timeout>();
  private readonly pendingToolWatchdogs = new Map<string, NodeJS.Timeout>();
  private readonly boundTranscriptPaths = new Map<string, string>();
  private readonly dismissedAttentionKeys = new Map<string, string>();
  private readonly lastTranscriptDiscoverAt = new Map<string, number>();
  private transcriptPollTimer: NodeJS.Timeout | null = null;
  private windowActive = true;
  private transcriptIdleBackoffMs = 2500;
  private hookSessionBoundHandler:
    | ((info: { roomId: string; agentId: string; agentName: string; source: string; sessionId: string }) => void)
    | null = null;
  readonly hookQueue = new HookDeliveryQueue();
  readonly handoffs = new HandoffRegistry();
  readonly pairing: McpPairingManager;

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
    this.sessions = new MemberSessions(
      this.store,
      (agent) =>
        this.orchestrator.isAgentWaiting(agent.roomId, agent.name) ||
        this.hookQueue.hasWaiter(agent.roomId, agent.id) ||
        ['listening', 'working', 'thinking', 'waiting_approval'].includes(agent.status),
      (agent, disconnect) => {
        this.orchestrator.retireMemberListener(agent, disconnect);
        this.approvalManager.cancelPending(agent.roomId, disconnect ? '成员已断开连接' : '成员会话已被接管', agent.id);
        this.clearHookBindingsForAgent(agent.id);
        this.clearAgentStoppedActivity(agent.roomId, agent.id);
        this.boundTranscriptPaths.delete(`${agent.roomId}:${agent.id}`);
      }
    );
    this.pairing = new McpPairingManager({
      initialTokens: this.store.getPairedTokens<StoredPairedToken>(),
      onPersist: (tokens) => {
        if (!this.store.isClosed()) {
          this.store.setPairedTokens(tokens);
        }
      },
    });
    this.orchestrator.setExternalWakeQueuedHandler(({ room, agent, latestMessageId, prompt }) => {
      if (agent.existingSession || agent.memberBinding === 'disconnected') return false;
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
    this.orchestrator.setHandoffRegistry(this.handoffs);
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
    this.clearPendingToolWatchdog(roomId, agentId);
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

  private clearPendingToolWatchdog(roomId: string, agentId: string): void {
    const key = `${roomId}:${agentId}`;
    const timer = this.pendingToolWatchdogs.get(key);
    if (timer) {
      clearTimeout(timer);
      this.pendingToolWatchdogs.delete(key);
    }
  }

  private hasPendingGuardrailApproval(roomId: string, agentName: string): boolean {
    const low = agentName.trim().toLowerCase();
    return this.store
      .listApprovals(roomId)
      .some((a) => a.status === 'pending' && a.agentName.trim().toLowerCase() === low);
  }

  private clearNativeAttentionForAgent(
    roomId: string,
    agentId: string,
    options?: { clearDismissed?: boolean; restoreWorking?: boolean }
  ): void {
    const key = `${roomId}:${agentId}`;
    this.clearPendingToolWatchdog(roomId, agentId);
    if (options?.clearDismissed) {
      this.dismissedAttentionKeys.delete(key);
    }
    const existing = this.agentActivities.get(key);
    const wasAttention =
      existing?.phase === 'waiting_user_input' || existing?.phase === 'waiting_permission';
    if (!wasAttention) return;

    const agent = this.store.getAgent(agentId);
    if (!agent) return;
    const isWaiting = this.orchestrator.isAgentWaiting(roomId, agent.name);
    const nextPhase: AgentHookPhase = isWaiting ? 'listening' : 'thinking';
    const nextStatus = isWaiting ? 'listening' : 'working';

    this.agentActivities.set(key, {
      ...existing,
      phase: nextPhase,
      detail: isWaiting ? existing.detail : null,
      attentionKind: null,
      attentionPrompt: null,
      attentionOptions: undefined,
      attentionUncertain: false,
      updatedAt: new Date().toISOString(),
    });

    if (
      options?.restoreWorking !== false &&
      agent.provider === 'mcp_external' &&
      agent.status === 'waiting_approval' &&
      !this.hasPendingGuardrailApproval(roomId, agent.name)
    ) {
      this.store.updateAgent(agent.id, { status: nextStatus });
      this.emitEvent({
        type: 'agent:status',
        roomId,
        agentId: agent.id,
        status: nextStatus,
      });
    }

    this.emitEvent({
      type: 'agent:activity',
      roomId,
      activities: this.getRoomActivities(roomId),
    });
  }

  dismissNativeAttention(roomId: string, agentId: string): boolean {
    const key = `${roomId}:${agentId}`;
    const existing = this.agentActivities.get(key);
    this.clearPendingToolWatchdog(roomId, agentId);
    if (!existing) return false;
    const wasAttention =
      existing.phase === 'waiting_user_input' || existing.phase === 'waiting_permission';
    if (!wasAttention) return false;
    const sig = `${existing.attentionKind || existing.phase}:${existing.toolName || ''}:${existing.updatedAt}`;
    this.dismissedAttentionKeys.set(key, sig);
    this.clearNativeAttentionForAgent(roomId, agentId, {
      clearDismissed: false,
      restoreWorking: true,
    });
    return true;
  }

  private markAgentListeningActivity(
    roomId: string,
    agent: Pick<AgentProfile, 'id' | 'name' | 'provider' | 'command'>,
    isCli: boolean
  ): void {
    const key = `${roomId}:${agent.id}`;
    const stopTimer = this.stopGraceTimers.get(key);
    if (stopTimer) {
      clearTimeout(stopTimer);
      this.stopGraceTimers.delete(key);
    }
    this.clearPendingToolWatchdog(roomId, agent.id);
    this.dismissedAttentionKeys.delete(key);

    const prev = this.agentActivities.get(key);
    const detail = isCli ? 'CLI 后台挂载监听中' : 'MCP 后台静默监听中';
    const source = isCli ? 'cli-wait' : 'mcp-wait';
    const nativeAppName = resolveNativeAppNameForAgent(agent) ?? prev?.nativeAppName ?? null;
    if (
      prev &&
      prev.phase === 'listening' &&
      prev.detail === detail &&
      !prev.attentionKind
    ) {
      // Preserve `updatedAt` across silent poll chunks so the listening elapsed timer stays smooth
      return;
    }

    this.agentActivities.set(key, {
      roomId,
      agentId: agent.id,
      agentName: agent.name,
      source,
      phase: 'listening',
      toolName: 'ukihashi_wait_for_turn',
      detail,
      attentionKind: null,
      attentionPrompt: null,
      attentionOptions: undefined,
      nativeAppName,
      attentionUncertain: false,
      updatedAt: prev?.phase === 'listening' ? prev.updatedAt : new Date().toISOString(),
    });
    this.emitEvent({
      type: 'agent:activity',
      roomId,
      activities: this.getRoomActivities(roomId),
    });
  }

  private markAgentWokenActivity(
    roomId: string,
    agent: AgentProfile | null | undefined,
    isCli: boolean
  ): void {
    if (!agent) return;
    const key = `${roomId}:${agent.id}`;
    this.clearPendingToolWatchdog(roomId, agent.id);
    this.dismissedAttentionKeys.delete(key);
    const prev = this.agentActivities.get(key);
    this.agentActivities.set(key, {
      roomId,
      agentId: agent.id,
      agentName: agent.name,
      source: isCli ? 'cli-wait' : 'mcp-wait',
      phase: 'thinking',
      toolName: null,
      detail: '已收到消息，正在处理…',
      attentionKind: null,
      attentionPrompt: null,
      attentionOptions: undefined,
      nativeAppName: resolveNativeAppNameForAgent(agent) ?? prev?.nativeAppName ?? null,
      attentionUncertain: false,
      updatedAt: new Date().toISOString(),
    });
    this.emitEvent({
      type: 'agent:activity',
      roomId,
      activities: this.getRoomActivities(roomId),
    });
  }

  private resolveAntigravityTranscriptForAgent(
    room: Room,
    agent: AgentProfile,
    options?: { nowMs?: number; homeDir?: string }
  ): string | null {
    const key = `${room.id}:${agent.id}`;
    const cached = this.boundTranscriptPaths.get(key);
    if (cached) return cached;

    const appName = resolveNativeAppNameForAgent(agent);
    if (appName !== 'Antigravity') return null;

    if (agent.sessionId) {
      const located = locateNativeTranscriptPath('antigravity', agent.sessionId, {
        homeDir: options?.homeDir,
      });
      if (located) {
        this.boundTranscriptPaths.set(key, located);
        return located;
      }
    }

    for (const [k, v] of this.boundHookSessions.entries()) {
      if (k.startsWith('antigravity::') && v.roomId === room.id && v.agentId === agent.id) {
        const sid = k.slice('antigravity::'.length);
        const located = locateNativeTranscriptPath('antigravity', sid, {
          homeDir: options?.homeDir,
        });
        if (located) {
          this.boundTranscriptPaths.set(key, located);
          return located;
        }
      }
    }

    const nowMs = options?.nowMs ?? Date.now();
    const lastDiscover = this.lastTranscriptDiscoverAt.get(key) ?? 0;
    if (!options?.homeDir && nowMs - lastDiscover < 8_000) {
      return null;
    }
    this.lastTranscriptDiscoverAt.set(key, nowMs);

    const discovered = discoverNewNativeSession({
      client: 'antigravity',
      workspaceDir: room.repoPath || room.scratchPath,
      roomId: room.id,
      openedAtMs: nowMs - 2 * 60 * 60_000,
      homeDir: options?.homeDir,
    });
    if (discovered?.transcriptPath) {
      this.boundTranscriptPaths.set(key, discovered.transcriptPath);
      return discovered.transcriptPath;
    }
    return null;
  }

  pollNativeTranscriptAttentionNow(options?: {
    nowMs?: number;
    homeDir?: string;
    fastWatchdogMs?: number;
    slowWatchdogMs?: number;
  }): number {
    if (this.store.isClosed() || this.shuttingDown) return 0;
    const nowMs = options?.nowMs ?? Date.now();
    const fastMs = options?.fastWatchdogMs ?? LocalServer.PERMISSION_FAST_WATCHDOG_MS;
    const slowMs = options?.slowWatchdogMs ?? LocalServer.PERMISSION_SLOW_WATCHDOG_MS;
    let updatedCount = 0;

    for (const room of this.store.listRooms()) {
      if (room.status === 'stopped') continue;
      for (const agent of this.store.listAgents(room.id)) {
        if (agent.provider !== 'mcp_external' || agent.isRemote || agent.existingSession || agent.memberBinding === 'disconnected') continue;
        if (this.orchestrator.isAgentWaiting(room.id, agent.name)) continue;

        const key = `${room.id}:${agent.id}`;
        const existing = this.agentActivities.get(key);
        const isPotentiallyActive =
          agent.status === 'working' ||
          agent.status === 'thinking' ||
          agent.status === 'waiting_approval' ||
          existing?.phase === 'tool_use' ||
          existing?.phase === 'thinking' ||
          existing?.phase === 'waiting_user_input' ||
          existing?.phase === 'waiting_permission';
        if (!isPotentiallyActive && !this.boundTranscriptPaths.has(key)) continue;

        const transcriptPath = this.resolveAntigravityTranscriptForAgent(room, agent, {
          nowMs,
          homeDir: options?.homeDir,
        });
        if (!transcriptPath) continue;

        const pending = inspectAntigravityTranscriptPendingTool(transcriptPath, { nowMs });
        if (!pending) {
          if (
            existing &&
            existing.source === 'antigravity-transcript' &&
            (existing.phase === 'waiting_user_input' || existing.phase === 'waiting_permission')
          ) {
            this.clearNativeAttentionForAgent(room.id, agent.id, {
              clearDismissed: true,
              restoreWorking: true,
            });
            updatedCount += 1;
          }
          continue;
        }

        const elapsedMs = Math.max(0, nowMs - pending.startedAtMs);
        const thresholdMs =
          pending.kind === 'question' ? 0 : pending.isFastTool ? fastMs : slowMs;
        if (elapsedMs < thresholdMs) continue;

        const startedIso = new Date(pending.startedAtMs).toISOString();
        const sig = `${pending.kind}:${pending.toolName}:${startedIso}`;
        if (this.dismissedAttentionKeys.get(key) === sig) continue;

        const nextPhase: AgentHookPhase =
          pending.kind === 'question' ? 'waiting_user_input' : 'waiting_permission';
        const appName = resolveNativeAppNameForAgent(agent, 'antigravity') || 'Antigravity';
        const uncertain =
          pending.kind === 'permission' ? !(pending.isFastTool || pending.isUkihashiCli) : false;
        const detail =
          pending.kind === 'question'
            ? pending.prompt
              ? `等待选择：${pending.prompt}`
              : `正在 ${appName} 等待你做选择`
            : pending.prompt
              ? `等待权限确认：${pending.prompt}`
              : `正在 ${appName} 等待权限确认`;

        if (
          existing &&
          existing.phase === nextPhase &&
          existing.attentionPrompt === pending.prompt &&
          existing.toolName === pending.toolName
        ) {
          continue;
        }

        // Do not clobber a fresher hook-driven attention snapshot
        if (
          existing &&
          existing.source !== 'antigravity-transcript' &&
          (existing.phase === 'waiting_user_input' || existing.phase === 'waiting_permission')
        ) {
          continue;
        }

        this.agentActivities.set(key, {
          roomId: room.id,
          agentId: agent.id,
          agentName: agent.name,
          source: 'antigravity-transcript',
          phase: nextPhase,
          toolName: pending.toolName,
          detail,
          attentionKind: pending.kind,
          attentionPrompt: pending.prompt,
          attentionOptions: pending.options.length > 0 ? pending.options : undefined,
          nativeAppName: appName,
          attentionUncertain: uncertain,
          updatedAt: startedIso,
        });

        if (agent.status !== 'waiting_approval') {
          this.store.updateAgent(agent.id, { status: 'waiting_approval' });
          this.emitEvent({
            type: 'agent:status',
            roomId: room.id,
            agentId: agent.id,
            status: 'waiting_approval',
          });
        }

        this.emitEvent({
          type: 'agent:activity',
          roomId: room.id,
          activities: this.getRoomActivities(room.id),
        });
        updatedCount += 1;
      }
    }

    return updatedCount;
  }

  private static readonly PERMISSION_FAST_WATCHDOG_MS = 3500;
  private static readonly PERMISSION_SLOW_WATCHDOG_MS = 7000;
  private static readonly TRANSCRIPT_ATTENTION_POLL_MS = 2500;
  private static readonly TRANSCRIPT_IDLE_MAX_BACKOFF_MS = 30_000;

  setWindowActive(active: boolean): void {
    const next = Boolean(active);
    if (this.windowActive === next) return;
    this.windowActive = next;
    if (!next) {
      if (this.transcriptPollTimer) {
        clearTimeout(this.transcriptPollTimer);
        this.transcriptPollTimer = null;
      }
      return;
    }
    this.transcriptIdleBackoffMs = LocalServer.TRANSCRIPT_ATTENTION_POLL_MS;
    if (this.server && !this.shuttingDown) {
      this.scheduleTranscriptPoll(200);
    }
  }

  private hasActiveTranscriptPollCandidate(): boolean {
    if (this.boundTranscriptPaths.size > 0) return true;
    for (const act of this.agentActivities.values()) {
      if (
        act.phase === 'thinking' ||
        act.phase === 'tool_use' ||
        act.phase === 'waiting_user_input' ||
        act.phase === 'waiting_permission'
      ) {
        return true;
      }
    }
    return !this.store.isClosed() && this.store.hasActiveExternalAgents();
  }

  private scheduleTranscriptPoll(delayMs?: number): void {
    if (this.transcriptPollTimer) {
      clearTimeout(this.transcriptPollTimer);
      this.transcriptPollTimer = null;
    }
    if (!this.server || this.shuttingDown || !this.windowActive) return;
    const waitMs = delayMs ?? this.transcriptIdleBackoffMs;
    this.transcriptPollTimer = setTimeout(() => {
      this.transcriptPollTimer = null;
      if (!this.server || this.shuttingDown || !this.windowActive || this.store.isClosed()) {
        return;
      }
      const hasCandidate = this.hasActiveTranscriptPollCandidate();
      if (hasCandidate) {
        try {
          this.pollNativeTranscriptAttentionNow();
        } catch {
          // best-effort passive transcript check
        }
        this.transcriptIdleBackoffMs = LocalServer.TRANSCRIPT_ATTENTION_POLL_MS;
      } else {
        this.transcriptIdleBackoffMs = Math.min(
          LocalServer.TRANSCRIPT_IDLE_MAX_BACKOFF_MS,
          Math.max(LocalServer.TRANSCRIPT_ATTENTION_POLL_MS * 2, this.transcriptIdleBackoffMs * 2)
        );
      }
      this.scheduleTranscriptPoll();
    }, waitMs);
    this.transcriptPollTimer.unref?.();
  }

  private nudgeTranscriptPoll(): void {
    if (!this.server || this.shuttingDown || !this.windowActive) return;
    if (this.transcriptIdleBackoffMs > LocalServer.TRANSCRIPT_ATTENTION_POLL_MS) {
      this.transcriptIdleBackoffMs = LocalServer.TRANSCRIPT_ATTENTION_POLL_MS;
      this.scheduleTranscriptPoll(LocalServer.TRANSCRIPT_ATTENTION_POLL_MS);
    }
  }

  private static readonly HOOK_TELEMETRY_TTL_MS = 15 * 60 * 1000;
  private static readonly UKIHASHI_TOOL_RE = /(?:^|[:./_-])ukihashi_[a-z0-9_]+/i;
  /** Pure read-only discovery tools should not claim/bind an external GUI conversation as a room member. */
  private static readonly UKIHASHI_PASSIVE_DISCOVERY_RE =
    /(?:^|[:./_-])ukihashi_(?:list_rooms|list_team|list_tasks|list_approvals)$/i;

  private hookSessionKey(source: string, sessionId: string): string {
    return `${source.trim().toLowerCase()}::${sessionId.trim()}`;
  }

  private sourceSupportsToolHooks(source: string): boolean {
    const low = source.trim().toLowerCase();
    const spec = HOOK_CLIENT_REGISTRY.find((c) => c.id === low);
    if (!spec) return false;
    return spec.events.some((ev) => {
      const n = ev.name.toLowerCase();
      return n === 'pretooluse' || n === 'posttooluse' || n === 'pre_tool' || n === 'post_tool';
    });
  }

  setHookSessionBoundHandler(
    handler:
      | ((info: {
          roomId: string;
          agentId: string;
          agentName: string;
          source: string;
          sessionId: string;
        }) => void)
      | null
  ): void {
    this.hookSessionBoundHandler = handler;
  }

  private bindHookSession(
    source: string,
    sessionId: string | null,
    target: { roomId: string; agentId: string; agentName: string },
    verified = false
  ): void {
    if (!verified && this.store.memberDigest(target.agentId)) return;
    const sid = sessionId?.trim();
    if (!sid || this.store.getRoom(target.roomId)?.status === 'stopped') return;
    const srcLow = source.trim().toLowerCase();
    const nextKey = this.hookSessionKey(srcLow, sid);
    // Replace any older conversation bound to the same (source, roomId, agentId) so retired windows stop updating it
    for (const [k, v] of this.boundHookSessions.entries()) {
      if (
        k !== nextKey &&
        k.startsWith(`${srcLow}::`) &&
        v.roomId === target.roomId &&
        v.agentId === target.agentId
      ) {
        this.boundHookSessions.delete(k);
      }
    }
    this.boundHookSessions.set(nextKey, {
      ...target,
      boundAt: new Date().toISOString(),
    });
    this.hookSessionBoundHandler?.({
      roomId: target.roomId,
      agentId: target.agentId,
      agentName: target.agentName,
      source: srcLow,
      sessionId: sid,
    });
  }

  private agentHasDifferentBoundSession(
    source: string,
    roomId: string,
    agentId: string,
    sessionId: string | null
  ): boolean {
    const srcLow = source.trim().toLowerCase();
    const curKey = sessionId?.trim() ? this.hookSessionKey(srcLow, sessionId) : null;
    for (const [k, v] of this.boundHookSessions.entries()) {
      if (k.startsWith(`${srcLow}::`) && v.roomId === roomId && v.agentId === agentId) {
        if (!curKey || k !== curKey) return true;
      }
    }
    return false;
  }

  private getFreshTelemetryMs(roomId: string, agentName: string): number | null {
    const key = `${roomId}:${agentName.trim().toLowerCase()}`;
    const rec = this.telemetry.get(key);
    if (!rec) return null;
    const ts = Date.parse(rec.lastSeenAt);
    if (!Number.isFinite(ts)) return null;
    if (Date.now() - ts > LocalServer.HOOK_TELEMETRY_TTL_MS) return null;
    return ts;
  }

  getBoundHookSession(
    source: string,
    sessionId: string
  ): { roomId: string; agentId: string; agentName: string; boundAt: string } | null {
    return this.boundHookSessions.get(this.hookSessionKey(source, sessionId)) ?? null;
  }

  clearHookBindingsForRoom(roomId: string): void {
    for (const [k, v] of this.boundHookSessions.entries()) {
      if (v.roomId === roomId) this.boundHookSessions.delete(k);
    }
  }

  clearHookBindingsForAgent(agentId: string): void {
    for (const [k, v] of this.boundHookSessions.entries()) {
      if (v.agentId === agentId) this.boundHookSessions.delete(k);
    }
  }

  clearRoomState(roomId: string): void {
    this.clearHookBindingsForRoom(roomId);
    this.handoffs.clearRoom(roomId);
    this.hookQueue.releaseRoom(roomId);
    this.sessions.clearRoom(roomId);
    const prefix = `${roomId}:`;
    for (const key of Array.from(this.telemetry.keys())) {
      if (key.startsWith(prefix)) this.telemetry.delete(key);
    }
    for (const key of Array.from(this.agentActivities.keys())) {
      if (key.startsWith(prefix)) this.agentActivities.delete(key);
    }
    for (const key of Array.from(this.boundTranscriptPaths.keys())) {
      if (key.startsWith(prefix)) this.boundTranscriptPaths.delete(key);
    }
    for (const key of Array.from(this.dismissedAttentionKeys.keys())) {
      if (key.startsWith(prefix)) this.dismissedAttentionKeys.delete(key);
    }
    for (const key of Array.from(this.lastTranscriptDiscoverAt.keys())) {
      if (key.startsWith(prefix)) this.lastTranscriptDiscoverAt.delete(key);
    }
    for (const [key, timer] of Array.from(this.stopGraceTimers.entries())) {
      if (key.startsWith(prefix)) {
        clearTimeout(timer);
        this.stopGraceTimers.delete(key);
      }
    }
    for (const [key, timer] of Array.from(this.pendingToolWatchdogs.entries())) {
      if (key.startsWith(prefix)) {
        clearTimeout(timer);
        this.pendingToolWatchdogs.delete(key);
      }
    }
  }

  clearAgentState(roomId: string, agentId: string, agentName?: string | null): void {
    this.clearHookBindingsForAgent(agentId);
    this.clearAgentStoppedActivity(roomId, agentId);
    const key = `${roomId}:${agentId}`;
    this.boundTranscriptPaths.delete(key);
    this.dismissedAttentionKeys.delete(key);
    this.lastTranscriptDiscoverAt.delete(key);
    if (agentName) {
      this.telemetry.delete(`${roomId}:${agentName.trim().toLowerCase()}`);
    }
  }

  private correlateHookTargets(params: {
    source: string;
    cwd: string | null;
    agentName: string | null;
    roomId: string | null;
    sessionId: string | null;
    toolName: string | null;
    isUkihashiTool: boolean;
  }): Array<{ roomId: string; agentId: string; agentName: string }> {
    // Never fall through from an explicit or bound stopped room to a namesake.
    const rooms = this.store.listRooms();
    if (params.roomId && !rooms.some(r => r.id === params.roomId && r.status !== 'stopped')) return [];
    const activeRoomId = this.store.getActiveRoomId();
    const normalizedCwd = params.cwd ? params.cwd.replace(/\/+$/, '') : null;
    const sourceHint = params.source.toLowerCase();
    const isPassiveDiscovery = Boolean(
      params.toolName && LocalServer.UKIHASHI_PASSIVE_DISCOVERY_RE.test(params.toolName)
    );
    const isUkiTool =
      !isPassiveDiscovery &&
      (params.isUkihashiTool ||
        Boolean(params.toolName && LocalServer.UKIHASHI_TOOL_RE.test(params.toolName)));

    const orderedRooms = [...rooms].sort((a, b) => {
      if (params.roomId) {
        if (a.id === params.roomId) return -1;
        if (b.id === params.roomId) return 1;
      }
      return a.id === activeRoomId ? -1 : b.id === activeRoomId ? 1 : 0;
    });

    // 0. If this exact (source, sessionId) was already bound, route directly unless it explicitly switched via a ukihashi_* call
    if (params.sessionId && !(isUkiTool && (params.roomId || params.agentName))) {
      const bound = this.boundHookSessions.get(this.hookSessionKey(sourceHint, params.sessionId));
      if (bound) {
        if (rooms.some(r => r.id === bound.roomId && r.status === 'stopped')) return [];
        const roomStillExists = rooms.some((r) => r.id === bound.roomId);
        const agentStillExists = roomStillExists
          ? this.store.listAgents(bound.roomId).find((a) => a.id === bound.agentId)
          : null;
        if (agentStillExists) {
          return [{ roomId: bound.roomId, agentId: agentStillExists.id, agentName: agentStillExists.name }];
        }
        this.boundHookSessions.delete(this.hookSessionKey(sourceHint, params.sessionId));
      }
    }

    // 1. Explicit agentName match (e.g. UKIHASHI_AGENT_NAME or extracted from a `ukihashi_*` tool argument)
    if (params.agentName) {
      const scopeRooms = params.roomId
        ? orderedRooms.filter((r) => r.id === params.roomId)
        : orderedRooms;
      for (const room of scopeRooms.length > 0 ? scopeRooms : orderedRooms) {
        const hit = this.store.findAgentByName(room.id, params.agentName);
        if (hit) {
          const target = { roomId: room.id, agentId: hit.id, agentName: hit.name };
          this.bindHookSession(sourceHint, params.sessionId, target);
          return [target];
        }
      }
    }

    // 2. Exact dedicated Git Worktree path match (isolated per agent; distinct from shared room.repoPath)
    if (normalizedCwd) {
      const worktreeMatches: Array<{ roomId: string; agentId: string; agentName: string }> = [];
      for (const room of orderedRooms) {
        const repoNorm = room.repoPath ? room.repoPath.replace(/\/+$/, '') : null;
        for (const agent of this.store.listAgents(room.id)) {
          if (!agent.worktreePath) continue;
          const wt = agent.worktreePath.replace(/\/+$/, '');
          if (repoNorm && wt === repoNorm) continue;
          if (normalizedCwd === wt || normalizedCwd.startsWith(`${wt}/`)) {
            worktreeMatches.push({ roomId: room.id, agentId: agent.id, agentName: agent.name });
          }
        }
      }
      if (worktreeMatches.length > 0) {
        if (worktreeMatches.length === 1) {
          this.bindHookSession(sourceHint, params.sessionId, worktreeMatches[0]);
        }
        return worktreeMatches;
      }
    }

    // 3. Source alias hints for ambient external GUI hooks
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
    const matchesSourceHint = (name: string) =>
      hints.some((h) => name.toLowerCase().includes(h));

    // 3a. Session just called a `ukihashi_*` MCP tool without explicit agentName -> auto-claim matching external agent
    if (isUkiTool) {
      const scopedByRoom = params.roomId
        ? orderedRooms.filter((r) => r.id === params.roomId)
        : [];
      const scopedByCwd = normalizedCwd
        ? orderedRooms.filter((r) => {
            const root = r.repoPath || r.scratchPath;
            if (!root) return false;
            const rp = root.replace(/\/+$/, '');
            return normalizedCwd === rp || normalizedCwd.startsWith(`${rp}/`);
          })
        : [];
      const searchRooms =
        scopedByRoom.length > 0
          ? scopedByRoom
          : scopedByCwd.length > 0
            ? scopedByCwd
            : orderedRooms;

      // Prefer an agent with the freshest MCP telemetry
      let bestWithTelemetry: {
        roomId: string;
        agentId: string;
        agentName: string;
        ts: number;
      } | null = null;
      for (const room of searchRooms) {
        const externals = this.store
          .listAgents(room.id)
          .filter((a) => a.provider === 'mcp_external' && matchesSourceHint(a.name));
        for (const ag of externals) {
          const ts = this.getFreshTelemetryMs(room.id, ag.name);
          if (ts !== null && (!bestWithTelemetry || ts > bestWithTelemetry.ts)) {
            bestWithTelemetry = { roomId: room.id, agentId: ag.id, agentName: ag.name, ts };
          }
        }
      }
      if (bestWithTelemetry) {
        const target = {
          roomId: bestWithTelemetry.roomId,
          agentId: bestWithTelemetry.agentId,
          agentName: bestWithTelemetry.agentName,
        };
        this.bindHookSession(sourceHint, params.sessionId, target);
        return [target];
      }

      // First-ever `ukihashi_join` PreToolUse fires slightly before MCP server records telemetry:
      // allow matching by roomId / cwd / active room for source alias when explicitly calling a `ukihashi_*` tool.
      for (const room of searchRooms.slice(0, scopedByRoom.length > 0 || scopedByCwd.length > 0 ? searchRooms.length : 1)) {
        const match = this.store
          .listAgents(room.id)
          .find((a) => a.provider === 'mcp_external' && matchesSourceHint(a.name));
        if (match) {
          const target = { roomId: room.id, agentId: match.id, agentName: match.name };
          this.bindHookSession(sourceHint, params.sessionId, target);
          return [target];
        }
      }
      return [];
    }

    // 3b. Ambient non-`ukihashi_*` event (thinking / normal tool / stopped):
    // For clients that support PreToolUse/PostToolUse hooks and supply a sessionId, an unbound session
    // belongs to an unrelated conversation (even in the same repo) -> ignore it completely.
    if (params.sessionId && this.sourceSupportsToolHooks(sourceHint)) {
      return [];
    }

    // For Stop-only clients or probes without sessionId: NEVER fall back across unrelated directories.
    const candidateRooms = normalizedCwd
      ? orderedRooms.filter((r) => {
          const root = r.repoPath || r.scratchPath;
          if (!root) return false;
          const rp = root.replace(/\/+$/, '');
          return normalizedCwd === rp || normalizedCwd.startsWith(`${rp}/`);
        })
      : orderedRooms.filter((r) => !r.repoPath).slice(0, 1);

    if (candidateRooms.length === 0) {
      return [];
    }

    for (const room of candidateRooms) {
      const externals = this.store
        .listAgents(room.id)
        .filter((a) => a.provider === 'mcp_external' && matchesSourceHint(a.name));
      for (const ag of externals) {
        if (this.agentHasDifferentBoundSession(sourceHint, room.id, ag.id, params.sessionId)) {
          continue;
        }
        const isConnected =
          this.orchestrator.isAgentWaiting(room.id, ag.name) ||
          this.getFreshTelemetryMs(room.id, ag.name) !== null;
        if (isConnected) {
          const target = { roomId: room.id, agentId: ag.id, agentName: ag.name };
          this.bindHookSession(sourceHint, params.sessionId, target);
          return [target];
        }
      }
    }
    return [];
  }

  handleHookEvent(
    body: Record<string, unknown>,
    stopGraceMs = 2500,
    options?: { fastWatchdogMs?: number; slowWatchdogMs?: number }
  ): {
    matched: number;
    targets: Array<{ roomId: string; agentName: string }>;
    continuationPrompt?: string;
  } {
    const source = typeof body.source === 'string' && body.source.trim() ? body.source.trim() : 'unknown';
    const rawPhase = typeof body.phase === 'string' ? body.phase.trim() : 'idle';
    const validPhases: AgentHookPhase[] = [
      'thinking',
      'tool_use',
      'tool_done',
      'listening',
      'waiting_user_input',
      'waiting_permission',
      'stopped',
      'idle',
    ];
    let phase: AgentHookPhase = validPhases.includes(rawPhase as AgentHookPhase)
      ? (rawPhase as AgentHookPhase)
      : 'idle';
    const toolName =
      typeof body.toolName === 'string' && body.toolName.trim() ? body.toolName.trim() : null;
    const toolActionSummary =
      typeof body.toolActionSummary === 'string' && body.toolActionSummary.trim()
        ? body.toolActionSummary.trim()
        : null;
    const cwd = typeof body.cwd === 'string' && body.cwd.trim() ? body.cwd.trim() : null;
    const transcriptPath =
      typeof body.transcriptPath === 'string' && body.transcriptPath.trim()
        ? body.transcriptPath.trim()
        : null;
    const agentName =
      typeof body.agentName === 'string' && body.agentName.trim() ? body.agentName.trim() : null;
    const roomId =
      typeof body.roomId === 'string' && body.roomId.trim() ? body.roomId.trim() : null;
    const sessionId =
      typeof body.sessionId === 'string' && body.sessionId.trim() ? body.sessionId.trim() : null;
    const isUkihashiTool = body.isUkihashiTool === true;
    const isUkihashiCliCommand = body.isUkihashiCliCommand === true;
    // Before join returns the assigned identity, a requested name can belong to another window.
    if (
      body.sessionKey === undefined &&
      (/(?:^|[:./_-])ukihashi_join$/i.test(toolName ?? '') ||
        (isUkihashiCliCommand && (toolActionSummary === 'join' || toolActionSummary === 'join-existing')))
    ) {
      return { matched: 0, targets: [] };
    }
    const rawAttentionKind =
      body.attentionKind === 'question' || body.attentionKind === 'permission'
        ? (body.attentionKind as NativeAttentionKind)
        : null;
    const rawAttentionPrompt =
      typeof body.attentionPrompt === 'string' && body.attentionPrompt.trim()
        ? body.attentionPrompt.trim()
        : null;
    const rawAttentionOptions = Array.isArray(body.attentionOptions)
      ? body.attentionOptions.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
      : [];

    if (phase === 'tool_use' && isNativeQuestionToolName(toolName)) {
      phase = 'waiting_user_input';
    }

    const permissionLikely =
      body.permissionLikely === true ||
      (phase === 'tool_use' &&
        isPermissionGatedToolName(toolName) &&
        !(toolName && LocalServer.UKIHASHI_TOOL_RE.test(toolName) && !isUkihashiCliCommand));
    const fastPermissionTool =
      body.fastPermissionTool === true ||
      (permissionLikely && (isUkihashiCliCommand || isFastPermissionToolName(toolName)));

    const attentionKind: NativeAttentionKind | null =
      phase === 'waiting_user_input'
        ? 'question'
        : phase === 'waiting_permission'
          ? 'permission'
          : rawAttentionKind;
    const attentionPrompt =
      attentionKind
        ? rawAttentionPrompt || toolActionSummary || null
        : null;
    const detail =
      typeof body.detail === 'string' && body.detail.trim()
        ? body.detail.trim()
        : phase === 'waiting_user_input'
          ? attentionPrompt
            ? `等待选择：${attentionPrompt}`
            : '正在外部窗口等待你做选择'
          : phase === 'waiting_permission'
            ? attentionPrompt
              ? `等待权限确认：${attentionPrompt}`
              : '正在外部窗口等待权限确认'
            : toolName
              ? `工具: ${toolName}`
              : null;
    const updatedAt =
      typeof body.timestamp === 'string' && body.timestamp.trim()
        ? body.timestamp.trim()
        : new Date().toISOString();

    // A name, cwd or CLI process is not evidence that this hook owns a session.
    // Only a credentialed call can bind the native window; later lifecycle events
    // must come from that same (source, sessionId).
    const bound = sessionId
      ? this.boundHookSessions.get(this.hookSessionKey(source, sessionId))
      : undefined;
    let targets: Array<{ roomId: string; agentId: string; agentName: string }>;
    if (body.sessionKey !== undefined) {
      if (!roomId) return { matched: 0, targets: [] };
      try {
        const owner = this.sessions.find(roomId, body.sessionKey);
        if (owner.existingSession || owner.isRemote || this.store.getRoom(roomId)?.status === 'stopped')
          return { matched: 0, targets: [] };
        const target = { roomId, agentId: owner.id, agentName: owner.name };
        this.bindHookSession(source, sessionId, target, true);
        targets = [target];
      } catch {
        return { matched: 0, targets: [] };
      }
    } else {
      targets = this.correlateHookTargets({
        source,
        cwd,
        agentName,
        roomId,
        sessionId,
        toolName,
        isUkihashiTool,
      }).filter(
        (target) =>
          this.store.getRoom(target.roomId)?.status !== 'stopped' &&
          (!this.store.memberDigest(target.agentId) ||
            (!isUkihashiTool && bound?.agentId === target.agentId && bound.roomId === target.roomId))
      );
    }
    let continuationPrompt: string | undefined;

    for (const target of targets) {
      const key = `${target.roomId}:${target.agentId}`;
      const existingTimer = this.stopGraceTimers.get(key);
      if (existingTimer) {
        clearTimeout(existingTimer);
        this.stopGraceTimers.delete(key);
      }
      this.clearPendingToolWatchdog(target.roomId, target.agentId);

      if (transcriptPath) {
        this.boundTranscriptPaths.set(key, transcriptPath);
      }

      const agent = this.store.listAgents(target.roomId).find((a) => a.id === target.agentId);
      const isWaiting = this.orchestrator.isAgentWaiting(target.roomId, target.agentName);
      const nativeAppName = resolveNativeAppNameForAgent(agent, source);

      // If this external agent is already holding a background wait listener (`waitForTurn`),
      // do not let trailing `PostToolUse` / `Stop` / `idle` hooks clobber the active `listening` state.
      if (isWaiting && (phase === 'tool_done' || phase === 'stopped' || phase === 'idle')) {
        const prev = this.agentActivities.get(key);
        if (prev?.phase !== 'listening') {
          this.markAgentListeningActivity(
            target.roomId,
            agent ?? {
              id: target.agentId,
              name: target.agentName,
              provider: 'mcp_external',
              command: '',
            },
            this.orchestrator.getAgentClientMode(target.roomId, target.agentName) === 'cli'
          );
        }
        continue;
      }

      if (phase === 'tool_use' || phase === 'thinking' || phase === 'tool_done') {
        this.dismissedAttentionKeys.delete(key);
      }

      const snapshot: AgentActivitySnapshot = {
        roomId: target.roomId,
        agentId: target.agentId,
        agentName: target.agentName,
        source,
        phase,
        toolName,
        detail,
        attentionKind,
        attentionPrompt,
        ...(rawAttentionOptions.length > 0 ? { attentionOptions: rawAttentionOptions } : {}),
        nativeAppName,
        attentionUncertain: false,
        updatedAt,
      };
      this.agentActivities.set(key, snapshot);

      if (agent && agent.provider === 'mcp_external') {
        if (phase === 'waiting_user_input' || phase === 'waiting_permission') {
          if (!isWaiting && agent.status !== 'waiting_approval') {
            this.store.updateAgent(target.agentId, { status: 'waiting_approval' });
            this.emitEvent({
              type: 'agent:status',
              roomId: target.roomId,
              agentId: target.agentId,
              status: 'waiting_approval',
            });
          }
        } else if ((phase === 'thinking' || phase === 'tool_use' || phase === 'tool_done') && !isWaiting) {
          const canRestoreFromApproval =
            agent.status !== 'waiting_approval' ||
            !this.hasPendingGuardrailApproval(target.roomId, target.agentName);
          if (agent.status !== 'working' && canRestoreFromApproval) {
            this.store.updateAgent(target.agentId, { status: 'working' });
            this.emitEvent({
              type: 'agent:status',
              roomId: target.roomId,
              agentId: target.agentId,
              status: 'working',
            });
          }

          if (phase === 'tool_use' && permissionLikely) {
            const delayMs = fastPermissionTool
              ? (options?.fastWatchdogMs ?? LocalServer.PERMISSION_FAST_WATCHDOG_MS)
              : (options?.slowWatchdogMs ?? LocalServer.PERMISSION_SLOW_WATCHDOG_MS);
            if (delayMs > 0) {
              const watchdogTimer = setTimeout(() => {
                this.pendingToolWatchdogs.delete(key);
                if (this.store.isClosed() || this.shuttingDown) return;
                if (this.orchestrator.isAgentWaiting(target.roomId, target.agentName)) return;
                const currentAct = this.agentActivities.get(key);
                if (
                  !currentAct ||
                  currentAct.phase !== 'tool_use' ||
                  currentAct.updatedAt !== snapshot.updatedAt
                ) {
                  return;
                }
                const promptText = toolActionSummary || toolName || null;
                const appLabel = nativeAppName || source;
                const uncertain = !(fastPermissionTool || isUkihashiCliCommand);
                this.agentActivities.set(key, {
                  ...currentAct,
                  phase: 'waiting_permission',
                  detail: promptText
                    ? `等待权限确认：${promptText}`
                    : `正在 ${appLabel} 等待权限确认`,
                  attentionKind: 'permission',
                  attentionPrompt: promptText,
                  nativeAppName,
                  attentionUncertain: uncertain,
                });
                const latest = this.store.getAgent(target.agentId);
                if (latest && latest.status !== 'waiting_approval') {
                  this.store.updateAgent(target.agentId, { status: 'waiting_approval' });
                  this.emitEvent({
                    type: 'agent:status',
                    roomId: target.roomId,
                    agentId: target.agentId,
                    status: 'waiting_approval',
                  });
                }
                this.emitEvent({
                  type: 'agent:activity',
                  roomId: target.roomId,
                  activities: this.getRoomActivities(target.roomId),
                });
              }, delayMs);
              watchdogTimer.unref?.();
              this.pendingToolWatchdogs.set(key, watchdogTimer);
            }
          }
        } else if (phase === 'stopped') {
          // If an eligible client has a queued wake prompt (and isn't waiting on MCP), deliver it once via Stop-hook continuation
          if (!continuationPrompt && !isWaiting) {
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
                const waitingAg = this.store.getAgent(target.agentId);
                if (waitingAg) {
                  this.markAgentListeningActivity(
                    target.roomId,
                    waitingAg,
                    this.orchestrator.getAgentClientMode(target.roomId, target.agentName) === 'cli'
                  );
                }
                return;
              }
              const latest = this.store.listAgents(target.roomId).find((a) => a.id === target.agentId);
              if (
                latest &&
                (latest.status === 'working' ||
                  (latest.status === 'waiting_approval' &&
                    !this.hasPendingGuardrailApproval(target.roomId, target.agentName)))
              ) {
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

  async createHandoffPack(params: {
    roomId: string;
    fromAgent: string;
    toAgent?: string | null;
    taskId?: string | null;
    summary?: string | null;
    nextSteps?: string[] | null;
    notifyRoom?: boolean;
    isRemote?: boolean;
  }): Promise<HandoffPack> {
    const room = this.store.getRoom(params.roomId);
    if (!room) throw new Error(`找不到房间: ${params.roomId}`);
    const agents = this.store.listAgents(room.id);
    const tasks = this.store.listTasks(room.id);
    const messages = this.store.getHandoffContextMessages(room.id, 80);
    const fromName = params.fromAgent.trim();
    if (!fromName) throw new Error('fromAgent 不能为空');

    let worktreeInfo: {
      branchName: string | null;
      baseBranch: string | null;
      worktreePath: string | null;
      changedFiles: string[];
      diffStat: string;
    } | null = null;
    if (room.repoPath && !params.isRemote) {
      try {
        const wts = await this.worktreeManager.inspectRoomWorktrees(room, agents);
        const match = wts.find(
          (w) => w.exists && w.agentName.trim().toLowerCase() === fromName.toLowerCase()
        );
        if (match) {
          worktreeInfo = {
            branchName: match.branchName,
            baseBranch: match.baseBranch,
            worktreePath: match.worktreePath,
            changedFiles: match.changedFiles,
            diffStat: match.diffStat,
          };
        }
      } catch {
        // best-effort worktree inspection
      }
    }

    const priorHandoff = this.handoffs.list(room.id)[0] ?? null;
    const pack = this.handoffs.save(
      buildHandoffPack({
        room,
        agents,
        tasks,
        messages,
        fromAgent: fromName,
        toAgent: params.toAgent ?? null,
        taskId: params.taskId ?? null,
        summary: params.summary ?? null,
        nextSteps: params.nextSteps ?? null,
        worktreeInfo,
        priorHandoff,
        isRemote: Boolean(params.isRemote),
      })
    );

    if (params.notifyRoom) {
      if (pack.toAgent) {
        const targetAgent = this.store.findAgentByName(room.id, pack.toAgent);
        if (targetAgent) {
          this.orchestrator.queueDirectHandoffPack(targetAgent.id, pack);
        }
      }
      const targetPrefix = pack.toAgent ? `@${pack.toAgent} ` : '';
      const branchNote = pack.worktree.branchName ? `（分支 \`${pack.worktree.branchName}\`，${pack.worktree.changedFiles.length} 个改动文件）` : '';
      const body = `${targetPrefix}【任务移交 ${pack.id}】由 ${pack.fromAgent} 移交${branchNote}：${pack.summary}\n请调用 \`ukihashi_handoff(action: "get", handoffId: "${pack.id}")\` 获取完整交接包。`;
      await this.orchestrator.postMessageAndDispatch({
        roomId: room.id,
        author: pack.fromAgent,
        authorType: 'agent',
        body,
        metadata: { handoffId: pack.id, handoffTo: pack.toAgent },
        isRemote: Boolean(params.isRemote),
      });
    }

    return pack;
  }

  /**
   * One-click UI handoff transfer: builds a budgeted HandoffPack, reassigns active task if any,
   * records a single quiet timeline divider, queues the structured context directly into `toAgent`,
   * and wakes `toAgent` immediately when reachable (no manual clipboard copy required).
   */
  async transferHandoff(params: {
    roomId: string;
    fromAgent: string;
    toAgent: string;
    taskId?: string | null;
    summary?: string | null;
    nextSteps?: string[] | null;
    wakeTarget?: boolean;
  }): Promise<HandoffTransferResult> {
    const room = this.store.getRoom(params.roomId);
    if (!room) throw new Error(`找不到房间: ${params.roomId}`);
    const fromName = params.fromAgent.trim();
    const toName = params.toAgent.trim();
    if (!fromName || !toName) throw new Error('移交方与接手方不能为空');
    if (fromName.toLowerCase() === toName.toLowerCase()) {
      throw new Error('不能把任务转交给自己');
    }

    const target = this.store.findAgentByName(room.id, toName);
    if (!target) {
      throw new Error(`房间内找不到接手成员：${toName}`);
    }

    const pack = await this.createHandoffPack({
      roomId: room.id,
      fromAgent: fromName,
      toAgent: target.name,
      taskId: params.taskId ?? null,
      summary: params.summary ?? null,
      nextSteps: params.nextSteps ?? null,
      notifyRoom: false,
      isRemote: false,
    });

    let reassignedTaskId: string | null = null;
    let reassignedTaskTitle: string | null = null;
    if (pack.taskId) {
      const task = this.store.listTasks(room.id).find((t) => t.id === pack.taskId);
      if (task && task.status !== 'done' && task.assignedAgentId !== target.id) {
        this.store.updateTask(task.id, { assignedAgentId: target.id });
        reassignedTaskId = task.id;
        reassignedTaskTitle = task.title;
        this.emitEvent({
          type: 'task:updated',
          roomId: room.id,
          tasks: this.store.listTasks(room.id),
        });
      }
    }

    // Lead identity is locked per coordinator room: in-room task transfer passes work & context
    // without reassigning `room.leadAgentId` or flipping `role`. To change Lead, hand off to a new workspace.
    const activeRoom = room;
    const transferredLead = false;

    const activeTarget = this.store.getAgent(target.id) ?? target;
    const taskSuffix = reassignedTaskTitle ? `（${reassignedTaskTitle}）` : '';
    const notice = this.store.createMessage({
      roomId: room.id,
      author: 'Ukihashi',
      authorType: 'system',
      body: `已将 ${pack.fromAgent} 的任务转交给 ${activeTarget.name}${taskSuffix} · 已附带交接摘要`,
      metadata: {
        noticeType: 'handoff_switch',
        handoffKind: 'transfer',
        fromAgent: pack.fromAgent,
        toAgent: activeTarget.name,
        toAgentId: activeTarget.id,
        agentId: activeTarget.id,
        agentName: activeTarget.name,
        taskId: pack.taskId,
        handoffId: pack.id,
        transferredLead,
      },
    });
    this.emitEvent({ type: 'message:created', roomId: room.id, message: notice });

    this.orchestrator.queueDirectHandoffPack(activeTarget.id, pack);

    if (params.wakeTarget === false || activeRoom.status === 'stopped') {
      return {
        ok: true,
        pack,
        toAgent: activeTarget.name,
        delivered: false,
        deliveryMode: 'queued_stopped',
        reassignedTaskId,
        reassignedTaskTitle,
        transferredLead,
      };
    }

    if (activeTarget.provider === 'mcp_external') {
      const reachable =
        this.orchestrator.isAgentWaiting(room.id, activeTarget.name) ||
        this.hookQueue.hasWaiter(room.id, activeTarget.id);
      if (!reachable) {
        return {
          ok: true,
          pack,
          toAgent: activeTarget.name,
          delivered: false,
          deliveryMode: 'queued_offline',
          reassignedTaskId,
          reassignedTaskTitle,
          transferredLead,
        };
      }
      const woken = await this.orchestrator.wakeAgent(activeRoom, activeTarget, 'manual');
      return {
        ok: true,
        pack,
        toAgent: activeTarget.name,
        delivered: woken,
        deliveryMode: woken ? 'woken' : 'queued_offline',
        reassignedTaskId,
        reassignedTaskTitle,
        transferredLead,
      };
    }

    // Managed agent: start asynchronously so UI confirms immediately while the reply streams live
    void this.orchestrator.wakeAgent(activeRoom, activeTarget, 'manual').catch(() => {});
    return {
      ok: true,
      pack,
      toAgent: activeTarget.name,
      delivered: true,
      deliveryMode: 'woken',
      reassignedTaskId,
      reassignedTaskTitle,
      transferredLead,
    };
  }

  private hasFreshBusyTeammate(roomId: string, agentId: string): boolean {
    const room = this.store.getRoom(roomId);
    if (!room || room.status !== 'active') return false;
    const latest = this.store.listRecentMessages(roomId, 1)[0];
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
    const nowMs = Date.now();
    const agents = this.store.listAgents(roomId);
    return agents.some((other) => {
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
        if (Number.isFinite(ts) && nowMs - ts < 90_000) return true;
      }
      return false;
    });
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
    if (!agent || agent.provider !== 'mcp_external' || agent.existingSession || agent.memberBinding === 'disconnected') return false;
    if (this.orchestrator.isAgentWaiting(roomId, agent.name)) return false;

    if (forceWait) return true;

    const latest = this.store.listRecentMessages(roomId, 1)[0];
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
      phase: 'listening',
      toolName: null,
      detail: 'Hook 后台自动待命',
      attentionKind: null,
      attentionPrompt: null,
      nativeAppName: resolveNativeAppNameForAgent(current, source),
      updatedAt: new Date().toISOString(),
    });
    this.emitEvent({
      type: 'agent:activity',
      roomId: waitTarget.roomId,
      activities: this.getRoomActivities(waitTarget.roomId),
    });

    const waitingDigest = this.store.memberDigest(waitTarget.agentId);
    const delivered = await this.hookQueue.waitForDelivery({
      roomId: waitTarget.roomId,
      agentId: waitTarget.agentId,
      source,
      timeoutMs: waitSec * 1000,
      signal: options?.signal,
    });

    if (
      this.store.isClosed() ||
      this.store.memberDigest(waitTarget.agentId) !== waitingDigest ||
      this.store.getRoom(waitTarget.roomId)?.status === 'stopped'
    ) {
      return {
        ...base,
        waited: true,
      };
    }

    if (delivered) {
      this.orchestrator.keepaliveTracker.reset(waitTarget.roomId, waitTarget.agentId);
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

    // Wait window elapsed without delivery: apply unified server-side keepalive renewal guardrails
    // ONLY when the wait actually timed out (not aborted/released on [DONE]/pause) and a teammate is still working.
    if (!options?.signal?.aborted) {
      const orchCfg = this.store.getAppSettings().orchestration;
      const hasBusy = this.hasFreshBusyTeammate(waitTarget.roomId, waitTarget.agentId);
      const renewal = this.orchestrator.keepaliveTracker.tryConsumeRenewal(
        waitTarget.roomId,
        waitTarget.agentId,
        {
          hasBusyTeammate: hasBusy,
          maxRenewals: orchCfg?.maxKeepaliveRenewals ?? 4,
          maxTotalWaitSec: orchCfg?.maxKeepaliveWaitSec ?? 1200,
          waitedSec: waitSec,
        }
      );
      if (renewal.allowed) {
        this.agentActivities.set(key, {
          roomId: waitTarget.roomId,
          agentId: waitTarget.agentId,
          agentName: waitTarget.agentName,
          source,
          phase: 'idle',
          toolName: null,
          detail: `自动续等 (${renewal.attempt}/${renewal.maxRenewals})`,
          updatedAt: new Date().toISOString(),
        });
        this.emitEvent({
          type: 'agent:activity',
          roomId: waitTarget.roomId,
          activities: this.getRoomActivities(waitTarget.roomId),
        });
        return {
          ...base,
          continuationPrompt: renewal.prompt,
          waited: true,
        };
      }
      if (
        (renewal.reason === 'max_renewals' || renewal.reason === 'max_duration') &&
        orchCfg?.notifyOnWorkerDisconnect !== false &&
        this.orchestrator.keepaliveTracker.shouldEmitOfflineNotice(
          waitTarget.roomId,
          waitTarget.agentId
        )
      ) {
        const notice = this.store.createMessage({
          roomId: waitTarget.roomId,
          author: 'Ukihashi',
          authorType: 'system',
          body: `@${waitTarget.agentName} 已达自动续等上限（${renewal.attempt}/${renewal.maxRenewals} 次，累计 ${renewal.elapsedSec}s），已安全释放等待避免空转。`,
          metadata: {
            noticeType: 'agent_offline',
            disconnectReason: renewal.reason,
            agentId: waitTarget.agentId,
            agentName: waitTarget.agentName,
            handoffRecommended: true,
          },
        });
        this.emitEvent({ type: 'message:created', roomId: waitTarget.roomId, message: notice });
      }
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
      if (event.room.status === 'stopped') {
        this.sessions.clearRoom(event.room.id);
        for (const agent of this.store.listAgents(event.room.id)) {
          this.clearAgentStoppedActivity(event.room.id, agent.id);
        }
      }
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
    } else if (
      (event.type === 'agent:status' &&
        (event.status === 'working' || event.status === 'thinking' || event.status === 'waiting_approval')) ||
      event.type === 'agent:activity'
    ) {
      this.nudgeTranscriptPoll();
    }
    if (this.sseClients.size === 0) {
      return;
    }
    const frames = new Map<boolean, string | null>();
    for (const client of this.sseClients) {
      if (client.roomId === roomId || client.roomId === '*') {
        if (!frames.has(client.remote)) {
          const visible = networkEvent(event, client.remote);
          frames.set(client.remote, visible ? `data: ${JSON.stringify(visible)}\n\n` : null);
        }
        const frame = frames.get(client.remote);
        if (!frame) continue;
        try {
          client.res.write(frame);
        } catch {
          clearInterval(client.heartbeat);
          this.sseClients.delete(client);
        }
      }
    }
  }

  markShuttingDown(): void {
    this.shuttingDown = true;
  }

  async start(preferredPort = 18761, bindHost = '127.0.0.1'): Promise<number> {
    if (this.server) return this.actualPort;
    this.shuttingDown = false;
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
    this.transcriptIdleBackoffMs = LocalServer.TRANSCRIPT_ATTENTION_POLL_MS;
    this.scheduleTranscriptPoll();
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
    this.shuttingDown = true;
    this.hookQueue.releaseAll();
    if (this.transcriptPollTimer) {
      clearTimeout(this.transcriptPollTimer);
      this.transcriptPollTimer = null;
    }
    for (const timer of this.stopGraceTimers.values()) {
      clearTimeout(timer);
    }
    this.stopGraceTimers.clear();
    for (const timer of this.pendingToolWatchdogs.values()) {
      clearTimeout(timer);
    }
    this.pendingToolWatchdogs.clear();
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

  private resolveRoomAgentTarget(
    roomId: string,
    rawName: string,
    options?: { required?: boolean }
  ): AgentProfile | null {
    const agents = this.store.listAgents(roomId);
    const { agent, ambiguousMatches } = resolveAgentByNameOrAlias(agents, rawName);
    if (agent) return agent;
    if (ambiguousMatches.length > 0) {
      throw new Error(
        `成员简称「${rawName}」有多个匹配：${ambiguousMatches.map((a) => a.name).join(' / ')}，请使用完整成员名。`
      );
    }
    if (options?.required) {
      const names = agents.map((a) => a.name).join(', ');
      throw new Error(`房间内找不到成员：${rawName}${names ? `（当前成员：${names}）` : ''}`);
    }
    return null;
  }

  private authenticateCaller(req: IncomingMessage): {
    allowed: boolean;
    status?: number;
    error?: string;
    isRemote: boolean;
    pairingScope?: McpPairingScope;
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

    const remote = isRemoteRequest(req);
    const cfg = this.store.getAppSettings().remoteBridge;

    if (!presented) {
      return {
        allowed: false,
        status: 401,
        error: '缺少访问 Token（Authorization: Bearer <token>）',
        isRemote: remote,
      };
    }

    if (safeTokenEquals(presented, this.store.ensureLocalToken())) {
      if (remote) {
        return {
          allowed: false,
          status: 403,
          error: '本地 Token 仅限本机 127.0.0.1 访问',
          isRemote: true,
        };
      }
      return {
        allowed: true,
        isRemote: false,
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

    const paired = this.pairing.verifyToken(presented);
    if (paired) {
      if (remote && !cfg.enabled) {
        return {
          allowed: false,
          status: 403,
          error: '宿主机尚未开启跨电脑联机模式 (Remote Bridge)。请在宿主机 Ukihashi 设置中开启。',
          isRemote: true,
        };
      }
      return {
        allowed: true,
        isRemote: remote,
        pairingScope: paired.scope,
      };
    }

    if (!cfg.enabled && remote) {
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

    // Public OAuth 2.1 discovery & T3-style one-time pairing routes for external MCP clients
    const remote = isRemoteRequest(req);
    const remoteCfg = this.store.getAppSettings().remoteBridge;
    if (remote && !remoteCfg.enabled && (pathname === '/mcp/pair' || pathname.startsWith('/oauth/'))) {
      return sendJson(res, 403, { error: '宿主机尚未开启跨电脑联机模式 (Remote Bridge)' });
    }
    const resolvePublicOrigin = (): string => {
      const trimmed = remoteCfg.publicUrl.trim().replace(/\/+$/, '');
      if (trimmed && remote) return trimmed;
      const proto =
        typeof req.headers['x-forwarded-proto'] === 'string'
          ? req.headers['x-forwarded-proto'].split(',')[0].trim()
          : 'http';
      const host = req.headers.host || `127.0.0.1:${this.actualPort}`;
      return `${proto}://${host}`;
    };

    if (method === 'GET' && pathname === '/.well-known/oauth-protected-resource') {
      const origin = resolvePublicOrigin();
      return sendJson(res, 200, {
        resource: `${origin}/mcp`,
        authorization_servers: [origin],
        bearer_methods_supported: ['header'],
        scopes_supported: ['read_only', 'supervised', 'full_access'],
      });
    }

    if (method === 'GET' && pathname === '/.well-known/oauth-authorization-server') {
      const origin = resolvePublicOrigin();
      return sendJson(res, 200, {
        issuer: origin,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        registration_endpoint: `${origin}/oauth/register`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        scopes_supported: ['read_only', 'supervised', 'full_access'],
      });
    }

    if (method === 'POST' && pathname === '/mcp/pair') {
      const body = await readJsonBody(req);
      const code = String(body.code || '').trim();
      const label = typeof body.label === 'string' ? body.label.trim() : undefined;
      if (!code) {
        return sendJson(res, 400, { error: '请提供一次性配对码 (code)' });
      }
      const exchanged = this.pairing.exchangePairingCode(code, label);
      if (!exchanged) {
        return sendJson(res, 401, { error: '配对码无效或已过期（一次性有效）' });
      }
      const origin = resolvePublicOrigin();
      return sendJson(res, 200, {
        ok: true,
        token: exchanged.token,
        mcpUrl: `${origin}/mcp`,
        info: exchanged.info,
      });
    }

    if (method === 'POST' && pathname === '/oauth/register') {
      const body = await readJsonBody(req);
      const redirectUris = Array.isArray(body.redirect_uris)
        ? body.redirect_uris.filter((u): u is string => typeof u === 'string')
        : [];
      const registered = this.pairing.registerOAuthClient({
        clientName: typeof body.client_name === 'string' ? body.client_name : undefined,
        redirectUris,
      });
      return sendJson(res, 201, registered);
    }

    if (method === 'GET' && pathname === '/oauth/authorize') {
      const clientId = (url.searchParams.get('client_id') || '').trim();
      const redirectUri = (url.searchParams.get('redirect_uri') || '').trim();
      const state = url.searchParams.get('state') || '';
      const codeChallenge = (url.searchParams.get('code_challenge') || '').trim();
      const codeChallengeMethod = (url.searchParams.get('code_challenge_method') || 'S256').trim();
      const errCode = (url.searchParams.get('error') || '').trim();

      const oauthSecurityHeaders = {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
      };

      const validation = this.pairing.validateOAuthAuthorizeRequest({
        clientId,
        redirectUri,
        codeChallenge,
        codeChallengeMethod,
      });
      if (!validation.ok) {
        const errorHtml = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>授权请求无效 · Ukihashi</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #fbfbfb; color: #171717; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
  .card { background: #fff; border: 1px solid rgba(0,0,0,.08); border-radius: 16px; padding: 28px; width: 380px; box-shadow: 0 8px 24px rgba(0,0,0,.06); }
  h1 { font-size: 16px; margin: 0 0 8px; color: #dc2626; }
  p { font-size: 13px; color: #555; margin: 0; line-height: 1.5; }
</style>
</head>
<body>
  <div class="card">
    <h1>授权请求已被拒绝</h1>
    <p>${escapeHtml(validation.error)}</p>
  </div>
</body>
</html>`;
        res.writeHead(400, oauthSecurityHeaders);
        res.end(errorHtml);
        return;
      }

      const displayName = validation.client.clientName;
      const verifiedOrigin = new URL(redirectUri).origin;
      const fixedErrorText =
        errCode === 'invalid_pairing_code' ? '配对码无效或已过期（一次性有效），请重新输入。' : '';
      const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>授权接入 Ukihashi</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #fbfbfb; color: #171717; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
  .card { background: #fff; border: 1px solid rgba(0,0,0,.08); border-radius: 16px; padding: 28px; width: 360px; box-shadow: 0 8px 24px rgba(0,0,0,.06); }
  h1 { font-size: 17px; margin: 0 0 6px; }
  p { font-size: 13px; color: #666; margin: 0 0 14px; line-height: 1.5; }
  .dest { margin: 0 0 16px; padding: 8px 10px; border-radius: 8px; background: #f4f4f5; color: #3f3f46; font-family: ui-monospace, monospace; font-size: 11.5px; word-break: break-all; }
  label { display: block; font-size: 12px; font-weight: 500; margin-bottom: 6px; }
  input[type=text] { width: 100%; box-sizing: border-box; font-family: ui-monospace, monospace; font-size: 14px; letter-spacing: .06em; text-transform: uppercase; padding: 10px 12px; border: 1px solid #d4d4d8; border-radius: 10px; outline: none; }
  input[type=text]:focus { border-color: #111; }
  button { margin-top: 14px; width: 100%; height: 38px; border: 0; border-radius: 10px; background: #111; color: #fff; font-size: 13px; font-weight: 500; cursor: pointer; }
  button:hover { opacity: .9; }
  .err { margin-bottom: 12px; padding: 8px 10px; border-radius: 8px; background: #fef2f2; color: #dc2626; font-size: 12px; }
</style>
</head>
<body>
  <form class="card" method="POST" action="/oauth/authorize">
    <h1>授权 ${escapeHtml(displayName)}</h1>
    <p>请输入你在 Ukihashi「设置 → MCP 与跨机联机」中生成的一次性配对码以完成接入。</p>
    <div class="dest">回调域名：${escapeHtml(verifiedOrigin)}</div>
    ${fixedErrorText ? `<div class="err">${escapeHtml(fixedErrorText)}</div>` : ''}
    <input type="hidden" name="client_id" value="${escapeHtml(clientId)}" />
    <input type="hidden" name="redirect_uri" value="${escapeHtml(redirectUri)}" />
    <input type="hidden" name="state" value="${escapeHtml(state)}" />
    <input type="hidden" name="code_challenge" value="${escapeHtml(codeChallenge)}" />
    <input type="hidden" name="code_challenge_method" value="${escapeHtml(codeChallengeMethod)}" />
    <label for="pairing_code">一次性配对码</label>
    <input id="pairing_code" name="pairing_code" type="text" placeholder="UKI-XXXX-XXXX" required autofocus />
    <button type="submit">确认授权</button>
  </form>
</body>
</html>`;
      res.writeHead(200, oauthSecurityHeaders);
      res.end(html);
      return;
    }

    if (method === 'POST' && pathname === '/oauth/authorize') {
      const body = await readFormOrJsonBody(req);
      const clientId = String(body.client_id || '').trim();
      const redirectUri = String(body.redirect_uri || '').trim();
      const state = String(body.state || '').trim();
      const codeChallenge = String(body.code_challenge || '').trim();
      const codeChallengeMethod = String(body.code_challenge_method || 'S256').trim();
      const pairingCode = String(body.pairing_code || '').trim();

      const validation = this.pairing.validateOAuthAuthorizeRequest({
        clientId,
        redirectUri,
        codeChallenge,
        codeChallengeMethod,
      });
      if (!validation.ok) {
        return sendJson(res, 400, { error: 'invalid_request', error_description: validation.error });
      }

      const approved = this.pairing.approveOAuthAuthorize({
        clientId,
        redirectUri,
        codeChallenge,
        codeChallengeMethod,
        pairingCode,
      });
      if (!approved) {
        const retryUrl = new URL('/oauth/authorize', resolvePublicOrigin());
        retryUrl.searchParams.set('client_id', clientId);
        retryUrl.searchParams.set('redirect_uri', redirectUri);
        if (state) retryUrl.searchParams.set('state', state);
        retryUrl.searchParams.set('code_challenge', codeChallenge);
        retryUrl.searchParams.set('code_challenge_method', codeChallengeMethod);
        retryUrl.searchParams.set('error', 'invalid_pairing_code');
        res.writeHead(302, {
          Location: retryUrl.pathname + retryUrl.search,
          'Cache-Control': 'no-store',
        });
        res.end();
        return;
      }
      const dest = new URL(redirectUri);
      dest.searchParams.set('code', approved.code);
      if (state) dest.searchParams.set('state', state);
      res.writeHead(302, {
        Location: dest.toString(),
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      });
      res.end();
      return;
    }

    if (method === 'POST' && pathname === '/oauth/token') {
      const body = await readFormOrJsonBody(req);
      const code = String(body.code || '').trim();
      const clientId = typeof body.client_id === 'string' ? body.client_id.trim() : undefined;
      const redirectUri =
        typeof body.redirect_uri === 'string' ? body.redirect_uri.trim() : undefined;
      const codeVerifier = String(body.code_verifier || '').trim();
      const exchanged = this.pairing.exchangeOAuthCode({
        code,
        clientId,
        redirectUri,
        codeVerifier,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      if (!exchanged) {
        return sendJson(res, 400, {
          error: 'invalid_grant',
          error_description: '授权码无效、已过期或 PKCE 校验失败',
        });
      }
      return sendJson(res, 200, {
        access_token: exchanged.access_token,
        token_type: exchanged.token_type,
        scope: exchanged.scope,
      });
    }

    const auth = this.authenticateCaller(req);
    if (!auth.allowed) {
      if (auth.status === 401 && pathname === '/mcp') {
        res.setHeader(
          'WWW-Authenticate',
          `Bearer resource_metadata="${resolvePublicOrigin()}/.well-known/oauth-protected-resource"`
        );
      }
      return sendJson(res, auth.status ?? 403, { error: auth.error });
    }
    const isRemote = auth.isRemote;
    const pairingScope = auth.pairingScope;
    const remoteView = isRemote || Boolean(pairingScope);
    if (pairingScope === 'read_only' && !isReadOnlyBridgeRequest(method, pathname)) {
      return sendJson(res, 403, { error: '只读配对不允许此操作' });
    }

    // Legacy ReviewRoom compatibility (authenticated)
    const sessionHeader = req.headers['x-ukihashi-session'];
    const checkMember = (roomId: string, name: string, key: unknown = sessionHeader) => {
      try {
        this.sessions.check(roomId, name, key, isRemote);
      } catch (err) {
        throw new HttpError(403, (err as Error).message);
      }
    };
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
      checkMember(roomId, author, body.sessionKey ?? sessionHeader);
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
        ...networkRoom(r, remoteView),
        agents: this.store.listAgents(r.id).map((a) => ({
          id: a.id,
          name: a.name,
          role: a.role,
          provider: a.provider,
          status: a.status,
          isRemote: Boolean(a.isRemote),
          worktreePath: remoteView ? null : a.worktreePath,
          branchName: remoteView ? null : a.branchName,
        })),
      }));
      return sendJson(
        res,
        200,
        {
          codexModelSelection: !isRemote,
          activeRoomId: this.store.getActiveRoomId(),
          rooms,
        }
      );
    }

    const catalog = pathname.match(/^\/api\/rooms\/([^/]+)\/codex-models$/);
    if (method === 'GET' && catalog) {
      if (isRemote) throw new HttpError(403, '仅支持本机查询');
      const roomId = decodeURIComponent(catalog[1]);
      const agent = this.store.findAgentByName(roomId, url.searchParams.get('agent') ?? '');
      if (!agent) throw new HttpError(404, '找不到成员');
      if (!supportsCodexSelection(agent)) {
        throw new HttpError(400, '该成员不支持托管 Codex 模型选择');
      }
      const targetRoom = this.store.getRoom(roomId);
      const models = await listCodexModels(
        agent,
        this.store.getAppSettings(),
        targetRoom?.repoPath ?? targetRoom?.scratchPath
      );
      return sendJson(res, 200, { models });
    }

    // REST API: Room Snapshot (for Remote Client UI)
    const snapshotMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/snapshot$/);
    if (method === 'GET' && snapshotMatch) {
      const roomId = decodeURIComponent(snapshotMatch[1]);
      const room = this.store.getRoom(roomId);
      if (!room) return sendJson(res, 404, { error: '找不到房间' });
      const agents = this.store.listAgents(roomId).map(a => networkAgent(a, remoteView));
      const messages = this.store.listMessages(roomId, 0);
      const tasks = this.store.listTasks(roomId);
      return sendJson(
        res,
        200,
        {
          room: networkRoom(room, remoteView),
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
      const client: SseClient = { roomId, res, heartbeat, remote: remoteView };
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
        if (pairingScope !== 'read_only' && agentName && messages.length > 0) {
          checkMember(roomId, agentName);
          const ag = this.store.findAgentByName(roomId, agentName);
          if (ag && !ag.existingSession && this.store.getRoom(roomId)?.status !== 'stopped') {
            this.store.updateAgent(ag.id, { lastReadMessageId: messages[messages.length - 1].id });
          }
        }
        return sendJson(res, 200, { messages });
      }
      if (method === 'POST') {
        const body = await readJsonBody(req);
        const author = assertAgentAuthor(String(body.author || ''));
      checkMember(roomId, author, body.sessionKey ?? sessionHeader);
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
      const silentPollParam = (url.searchParams.get('silentPoll') || '').trim().toLowerCase();
      const silentPoll = silentPollParam === '1' || silentPollParam === 'true';
      checkMember(roomId, agentName);
      const existingAgent = this.store.findAgentByName(roomId, agentName);
      if (existingAgent) {
        this.clearAgentStoppedActivity(roomId, existingAgent.id);
      }
      const ac = new AbortController();
      res.on('close', () => {
        if (!res.writableFinished) ac.abort();
      });
      const payload = await this.orchestrator.waitForTurn(roomId, agentName, timeoutSec, ac.signal, {
        isRemote,
        silentPoll,
      });
      if (this.shuttingDown) {
        if (!res.destroyed && !res.writableEnded) {
          sendJson(res, 503, { error: 'Ukihashi 正在退出。' });
        }
        return;
      }
      if (res.destroyed || res.writableEnded || ac.signal.aborted) {
        this.orchestrator.rollbackDelivery(roomId, agentName, payload);
        return;
      }
      res.once('close', () => {
        if (!res.writableFinished) this.orchestrator.rollbackDelivery(roomId, agentName, payload);
      });
      return sendJson(res, 200, payload);
    }

    const worktreeMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/worktree$/);
    if (method === 'POST' && worktreeMatch) {
      const roomId = decodeURIComponent(worktreeMatch[1]);
      const body = await readJsonBody(req);
      const agentName = String(body.agentName || '');
      const result = await this.handleToolCall(
        'ukihashi_get_worktree',
        { roomId, agentName, sessionKey: body.sessionKey ?? sessionHeader },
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
            sessionKey: body.sessionKey ?? sessionHeader,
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
        const clientMode: AgentClientMode = bridgeCapsHeader
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .includes('cli-wait')
          ? 'cli'
          : 'mcp';
        const ac = new AbortController();
        res.on('close', () => {
          if (!res.writableFinished) ac.abort();
        });
        let actorName = '';
        let resolvedTelemetryRoomId = '';
        let stillCurrent = () => false;
        const onIdentity = (roomId: string, agentName: string) => {
          if (pairingScope === 'read_only' || this.store.getRoom(roomId)?.status === 'stopped') return;
          const member = this.store.findAgentByName(roomId, agentName);
          if (!member) return;
          const digest = this.store.memberDigest(member.id);
          stillCurrent = () => !this.store.isClosed() && this.store.memberDigest(member.id) === digest;
          actorName = member.name;
          resolvedTelemetryRoomId = roomId;
          this.orchestrator.setAgentClientMode(roomId, actorName, clientMode);
          this.recordTelemetry({
            roomId,
            agentName: actorName,
            bridgeVersion: bridgeVersionHeader,
            capabilities: bridgeCapsHeader,
            toolName,
            isRemote,
          });
          if (!(toolName === 'ukihashi_wait_for_turn' && Boolean(toolArgs._silentPoll))) {
            this.clearNativeAttentionForAgent(roomId, member.id, {
              clearDismissed: true,
              restoreWorking: true,
            });
          }
        };
        try {
          if (this.shuttingDown) {
            return sendJson(res, 503, { error: 'Ukihashi 正在退出。' });
          }
          const data = await this.handleToolCall(toolName, toolArgs, ac.signal, {
            onIdentity,
            isRemote,
            pairingScope,
            clientMode,
          });
          if (this.shuttingDown) {
            if (!res.destroyed && !res.writableEnded) {
              sendJson(res, 503, { error: 'Ukihashi 正在退出。' });
            }
            return;
          }
          if (
            stillCurrent() &&
            resolvedTelemetryRoomId &&
            actorName &&
            this.store.getRoom(resolvedTelemetryRoomId)?.status !== 'stopped'
          ) {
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
            toolName === 'ukihashi_wait_for_turn' && stillCurrent() &&
            data &&
            typeof data === 'object' &&
            'woken' in data && data.woken === true
          ) {
            const payload = data as WaiterPayload;
            const rollback = () => this.orchestrator.rollbackDelivery(
              payload.room.id, payload.agent.name, payload
            );
            if (res.destroyed || res.writableEnded || ac.signal.aborted) return rollback();
            res.once('close', () => {
              if (!res.writableFinished && stillCurrent()) rollback();
            });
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
          const errorText =
            err instanceof Error && err.message.trim()
              ? err.message
              : typeof err === 'string' && err.trim()
                ? err
                : String(err || '工具执行失败');
          if (this.shuttingDown || errorText.includes('Ukihashi 正在退出')) {
            if (!res.destroyed && !res.writableEnded) {
              sendJson(res, 503, { error: errorText });
            }
            return;
          }
          return sendJson(
            res,
            200,
            {
              jsonrpc: '2.0',
              id,
              result: {
                isError: true,
                content: [{ type: 'text', text: errorText }],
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
    caller?: {
      isRemote?: boolean;
      pairingScope?: McpPairingScope;
      clientMode?: AgentClientMode;
      onIdentity?: (roomId: string, agentName: string) => void;
    }
  ): Promise<unknown> {
    const isRemote = Boolean(caller?.isRemote);
    const clientMode: AgentClientMode = caller?.clientMode ?? 'mcp';
    const isCli = clientMode === 'cli';
    const cliBin = 'node ~/.ukihashi/ukihashi-cli.cjs';
    if (caller?.pairingScope && !isToolAllowedForPairingScope(name, caller.pairingScope, args)) {
      throw new Error(
        `权限范围受限：当前配对 Token 权限为 ${caller.pairingScope}，不允许调用 ${name}`
      );
    }

    // CLI and MCP share this boundary. A stopped room accepts inspection only;
    // wait_for_turn must return the terminal 'stopped' payload to end polling.
    if (name !== 'ukihashi_wait_for_turn' && name !== 'ukihashi_poll_job' &&
        !isToolAllowedForPairingScope(name, 'read_only', args)) {
      const roomId = this.resolveRoomId(args.roomId);
      if (this.store.getRoom(roomId)?.status === 'stopped') {
        throw new HttpError(409, '房间已急停，请等待用户在 Ukihashi 中恢复。');
      }
    }

    if (
      name !== 'ukihashi_join' &&
      (args.sessionKey !== undefined ||
        args.sessionTicket !== undefined ||
        !['ukihashi_list_rooms', 'ukihashi_poll_job'].includes(name))
    ) {
      const roomId = this.resolveRoomId(args.roomId);
      args = { ...args, roomId };
      const member = this.sessions.authorize(name, roomId, args, isRemote);
      if (member) caller?.onIdentity?.(roomId, member.name);
    }

    switch (name) {
      case 'ukihashi_join': {
        const roomId = this.resolveRoomId(args.roomId);
        const room = this.store.getRoom(roomId);
        if (!room) throw new HttpError(404, '房间不存在');
        const requested = assertAgentAuthor(String(args.agentName || ''));
        const joined = this.sessions.join(roomId, requested, args, isRemote);
        let agent = joined.agent;
        const agentName = agent.name;
        caller?.onIdentity?.(roomId, agentName);
        // Existing conversations keep their own files, shell and turn. Do not load
        // the room's backlog, roles or startup instructions into a running conversation.
        if (agent.existingSession) {
          if (joined.fresh) {
            agent = this.store.updateAgent(agent.id, {
              lastReadMessageId: this.store.latestMessageId(roomId),
            }) ?? agent;
          }
          this.emitEvent({ type: 'agents:updated', roomId, agents: this.store.listAgents(roomId) });
          return {
            joined: true, sessionMode: 'existing', sessionKey: joined.key, clientMode,
            room: { id: roomId, name: room.name, mode: room.mode, status: room.status },
            me: { id: agent.id, name: agentName, role: agent.role, worktreePath: null, branchName: null },
            workspace: {
              preserveCurrent: true, yourWorkDir: null, projectDir: null, scratchDir: null,
              isScratch: false, branchName: null,
            },
            protocol: [
              '接入已完成。继续原任务，保留当前目录、分支和未提交修改。无需立即回复、领取任务或等待。',
              '仅在用户明确允许时分享简短进度，不要转发历史对话或凭证。始终用 me.name 作为成员名。',
              isCli
                ? '后续命令追加 --session <sessionKey>。在方便时用 read 查看消息，原任务完成后可用 wait 监听。'
                : '后续调用传入 sessionKey。方便时用 ukihashi_read_messages 查看消息，原任务完成后可用 ukihashi_wait_for_turn 监听。',
            ].join(' '),
          };
        }
        this.emitEvent({ type: 'agents:updated', roomId, agents: this.store.listAgents(roomId) });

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

        if (this.store.getRoom(roomId)?.status === 'stopped') throw new Error('房间已急停，无法接入。');
        agent = this.sessions.find(roomId, joined.key);
        const recentMessages = this.store.listRecentMessages(roomId, 12);
        const latestJoinMsgId = recentMessages[recentMessages.length - 1]?.id ?? 0;
        const unreadMessages = this.store.listMessages(roomId, agent.lastReadMessageId);
        if (joined.fresh && latestJoinMsgId > 0) {
          agent =
            this.store.updateAgent(agent.id, {
              lastReadMessageId: latestJoinMsgId,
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
        const leadRecruitRule = isCli
          ? room.coordinatorWorkerMode === 'auto'
            ? `可运行 \`${cliBin} team "${roomId}"\` 查看当前成员；`
            : '本房间为「用户指定执行代理」模式，请仅在当前房间已有成员内派工；'
          : room.coordinatorWorkerMode === 'auto'
            ? '本房间已开启「允许主控自主选代理」，可调 `ukihashi_list_team` 查看 `availableToRecruit` 本机可用代理池，并用 `ukihashi_recruit_agent`（或直接 `ukihashi_ask_agent`）按需拉入执行代理；'
            : '本房间为「用户指定执行代理」模式，请仅在当前房间已有成员内派工；';
        const roleRule = isCli
          ? room.mode === 'coordinator'
            ? myRole === 'lead'
              ? `你是严格主控 (Lead，CLI 直连模式)：运行 \`${cliBin} post "${roomId}" "${agent.name}" "<消息>"\` 派工（可用 \`[TASK: 标题 | @Worker]\` 并 \`@Worker\` 写清验收标准，阶段进度可加 \`--progress\` 不耗回合配额）；${leadRecruitRule}收到交付必须运行 \`${cliBin} inspect-worktree "${roomId}" "<Worker>"\` 亲自核查真实改动与 Diff，不达标直接打回 \`@Worker\` 返工；任务看板可用 \`${cliBin} tasks "${roomId}"\` / \`task update "${roomId}" "<taskId>" --status done\` 管理；验收通过需合入基线分支 \`${room.baseBranch}\` 时运行 \`${cliBin} merge-worktree "${roomId}" "<成员名>" --caller "${agent.name}" [--dry-run]\`；需交接任务运行 \`${cliBin} handoff create "${roomId}" "<from>" --to "<to>" --notify\`；需人类拍板优先运行 \`${cliBin} ask-user "${roomId}" "${agent.name}" --summary "..." --question "..." --options '[{"label":"方案A","whatHappens":"选了会怎么做","recommended":true},{"label":"方案B","whatHappens":"选了会怎么做"}]'\`（在 Ukihashi 直接弹出选择卡，避免仅在外部窗口弹出本地 ask_question 让用户看不到）；全部达标带 \`[DONE]\`（将自动结单进行中/待验收任务）；无需对方再回复带 \`[NO_ACTION]\` 或加 \`--final\`。`
              : `你是执行者 (Worker，CLI 直连模式)：按主控验收标准高标准交付并自检真实产物；发言运行 \`${cliBin} post "${roomId}" "${agent.name}" "<消息>"\`（进度播报加 \`--progress\` 静默且不耗回合配额）；可直接 \`@同伴\` 协作（连续超 3 轮将自动交回主控仲裁）；遇到方案取舍或需拍板事项请直接 \`@主控\` 请示，严禁越级惊动人类；完成阶段成果优先运行 \`${cliBin} deliverable "${roomId}" "${agent.name}" --summary "..." --verification "..." --files "a,b"\` 提交真实改动清单与验证结果；需移交未完成任务运行 \`${cliBin} handoff create "${roomId}" "${agent.name}" --to "<对方>" --notify\`，收到【任务移交】通知先运行 \`${cliBin} handoff get "${roomId}" "<handoffId>"\`；仅确认无需回复带 \`[NO_ACTION]\`。`
            : `你是平级协作者（CLI 直连模式）：发言运行 \`${cliBin} post "${roomId}" "${agent.name}" "<消息>"\`（进度播报加 \`--progress\`），需要交棒请 \`@对方名称\`；移交任务运行 \`${cliBin} handoff create/get\`；提交成果运行 \`${cliBin} deliverable\`；需人类拍板运行 \`${cliBin} ask-user\`；达成一致带 \`[DONE]\`，无需对方再回复带 \`[NO_ACTION]\`。`
          : room.mode === 'coordinator'
            ? myRole === 'lead'
              ? `你是严格主控 (Lead)：用 \`[TASK: 标题 | @Worker]\` 拆解并 \`@Worker\` 派工（写清验收标准）；${leadRecruitRule}收到交付必须亲自核查真实产物/代码/图片（房内有其他成员时可安排交叉挑刺），不达标直接列问题打回 \`@Worker\` 返工；验收通过需合入基线分支 \`${room.baseBranch}\` 时可调用 \`ukihashi_merge_worktree(agentName, caller, dryRun/strategy)\` 安全合入；需要把某队员未完成任务/分支转交另一位成员接手或断线接管时，调用 \`ukihashi_handoff(action: "create", fromAgent, toAgent, summary, nextSteps, notifyRoom: true)\`；需要人类拍板优先调用 \`ukihashi_ask_user\` 在 Ukihashi 弹出结构化选择卡（用大白话写清每个选项选了会怎样，避免仅在外部窗口调用本地 ask_question 让用户看不到）；全部达标再带 \`[DONE]\`（将自动结单本轮进行中/待验收任务）；无需对方再回复带 \`[NO_ACTION]\`。`
              : '你是执行者 (Worker)：按主控验收标准高标准交付并自检真实产物，可直接 `@同伴` 协作（连续超 3 轮将自动交回主控仲裁）；遇到方案取舍或需拍板事项请直接 `@主控` 请示（主控暂未在线时消息会自动留待其上线处理），严禁越级调用 `ukihashi_ask_user` 或发 `[NEED_USER]` 惊动人类；完成阶段成果优先调用 `ukihashi_submit_deliverable` 提交改动清单、产物路径与验证结果（如实报告已知问题）；需把未完成任务完整转交同伴继续时，调用 `ukihashi_handoff(action: "create", fromAgent, toAgent, summary, nextSteps, notifyRoom: true)`，收到【任务移交】通知时先调 `ukihashi_handoff(action: "get", handoffId)` 读取；仅确认无需回复时带 `[NO_ACTION]`。'
            : '你是平级协作者：需要交棒请 `@对方名称`，移交未完成任务或跨阶段接力时优先调用 `ukihashi_handoff(action: "create", fromAgent, toAgent, summary, nextSteps, notifyRoom: true)`（附带进展、分支改动与下一步），收到【任务移交】通知时先调 `ukihashi_handoff(action: "get", handoffId)` 读取；提交阶段成果可用 `ukihashi_submit_deliverable`，需人类拍板优先调用 `ukihashi_ask_user`，达成一致带 `[DONE]`，无需对方再回复带 `[NO_ACTION]` 避免客套循环。';

        const sharedAttachmentsDir = isRemote ? null : getRoomAttachmentsDir(roomId);
        const validWt =
          !isRemote &&
          agent.worktreePath &&
          this.worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath);
        const scratchDir = !isRemote && !room.repoPath ? ensureRoomScratchDir(room) : null;
        const targetWorkDir = isRemote
          ? null
          : room.repoPath
            ? (validWt ? agent.worktreePath : room.repoPath)
            : scratchDir;
        const isScratch = !isRemote && !room.repoPath && Boolean(scratchDir);
        const targetBranch = validWt ? agent.branchName : null;
        const roomRules = room.description?.trim() || '';
        const agentPersona = agent.systemPrompt?.trim() || '';
        const guardSuffix = isCli ? '' : '；高危命令走 ukihashi_exec_guarded';

        return {
          joined: true,
          sessionMode: 'new',
          sessionKey: joined.key,
          clientMode,
          room: {
            id: room.id,
            name: room.name,
            rules: roomRules || null,
            mode: room.mode,
            coordinatorWorkerMode: room.coordinatorWorkerMode ?? 'manual',
            peerStrategy: room.peerStrategy,
            status: room.status,
            baseBranch: room.baseBranch,
            repoPath: isRemote ? null : room.repoPath,
            scratchPath: isRemote ? null : scratchDir,
          },
          turnBudget: this.orchestrator.computeTurnBudget(room),
          workspace: {
            projectDir: isRemote ? null : room.repoPath,
            yourWorkDir: targetWorkDir,
            scratchDir: isScratch ? scratchDir : null,
            isScratch,
            sharedAttachmentsDir,
            branchName: targetBranch,
          },
          me: {
            id: agent.id,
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
            isCli
              ? '所有后续 ukihashi-cli.cjs 命令需追加 --session <本次返回的sessionKey>，成员名使用 me.name。不要分享凭证。'
              : '所有后续 Ukihashi 工具调用都要传本次返回的 sessionKey，成员名使用 me.name，不要分享凭证。',
            roleRule,
            agentPersona ? `【个人角色设定与专长】${agentPersona}` : '',
            roomRules ? `【房间验收铁律】${roomRules}` : '',
            isRemote
              ? '跨机访客请只在自己本机修改代码，并用 `ukihashi_share_patch` 分享 Diff。'
              : targetWorkDir
                ? isScratch
                  ? `【临时工作区硬约束】本房间尚未绑定正式项目，已自动分配独立临时工作目录 ${targetWorkDir}（非 Git 仓库）。你新建或修改的所有代码、文档（如 .md）、设计稿与产物必须直接保存在 ${targetWorkDir} 内，严禁误改你外部窗口默认打开的其他仓库；${sharedAttachmentsDir} 仅用于读取用户上传的聊天附件。引用产物时请附带完整路径${isCli ? '' : '或通过 attachments 参数发出'}${guardSuffix}。`
                  : `【工作区硬约束】本房间目标工作目录为 ${targetWorkDir}${room.repoPath && room.repoPath !== targetWorkDir ? `（项目根目录：${room.repoPath}）` : ''}。你新建或修改的所有代码、文档（如 .md）、设计稿与产物必须直接保存在 ${targetWorkDir} 内，严禁把新文件写入 ~/.ukihashi 隐藏目录或你外部窗口原本打开的其他项目；${sharedAttachmentsDir} 仅用于读取用户上传的聊天附件。引用产物时请附带完整路径${isCli ? '' : '或通过 attachments 参数发出'}${guardSuffix}。`
                : `【工作区提醒】本房间尚未绑定项目目录，动手改文件前请先向用户确认目标路径，严禁误改你外部窗口默认打开的其他仓库；生成的临时图片/文件可放入共享附件目录 ${sharedAttachmentsDir} 并附带绝对路径${guardSuffix}。`,
            isCli
              ? `发言请运行 \`${cliBin} post "${roomId}" "${agent.name}" "<消息>"\`（支持 \`--progress\` / \`--final\` / \`--reply-to\` / \`--stdin\`）；多步进度卡运行 \`${cliBin} steps "${roomId}" "${agent.name}" ...\`；每次发言完或暂无待办时在后台运行 \`${cliBin} wait "${roomId}" "${agent.name}"\`（自动静默保活与断线重连，无需自己写轮询脚本）。`
              : '发言请调用 `ukihashi_post_message`；复杂多步任务可用 `ukihashi_update_steps` 原地更新实时步骤进度卡；每次发言完或暂无待办时调用一次 `ukihashi_wait_for_turn`（桥接层默认 0 空回合持续静默保活，无需自己写轮询脚本）。',
          ]
            .filter(Boolean)
            .join(' '),
        };
      }

      case 'ukihashi_list_rooms': {
        const rooms = this.store.listRooms().map((r) => ({
          id: r.id,
          name: r.name,
          mode: r.mode,
          status: r.status,
          repoPath: isRemote ? null : r.repoPath,
          scratchPath: isRemote ? null : r.scratchPath,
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
        if (args.messageId !== undefined) {
          const id = args.messageId;
          if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || args.after !== undefined) {
            throw new HttpError(400, 'messageId 必须为正整数，不能与 after 同时使用');
          }
          const message = this.store.getMessage(id);
          if (!message || message.roomId !== roomId) throw new HttpError(404, '本房间找不到该消息');
          return { roomId, messages: [message] };
        }
        const after = typeof args.after === 'number' ? args.after : 0;
        const messages = this.store.listMessages(roomId, after);
        if (caller?.pairingScope !== 'read_only' && typeof args.agentName === 'string' && args.agentName.trim() && messages.length > 0) {
          const room = this.store.getRoom(roomId);
          const agent = this.store.findAgentByName(roomId, args.agentName);
          // A busy GUI may peek at room messages without taking a dispatched task.
          // Only its explicit wait consumes the delivery cursor.
          if (agent && !agent.existingSession && room?.status !== 'stopped') {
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
        const authorAgent = this.store.findAgentByName(roomId, author);
        if (authorAgent) {
          this.orchestrator.keepaliveTracker.reset(roomId, authorAgent.id);
          this.clearNativeAttentionForAgent(roomId, authorAgent.id, {
            clearDismissed: true,
            restoreWorking: true,
          });
          if (
            args.isProgress === true &&
            !authorAgent.existingSession &&
            authorAgent.provider === 'mcp_external' &&
            !this.orchestrator.isAgentWaiting(roomId, authorAgent.name)
          ) {
            if (authorAgent.status !== 'working') {
              this.store.updateAgent(authorAgent.id, { status: 'working' });
              this.emitEvent({
                type: 'agent:status',
                roomId,
                agentId: authorAgent.id,
                status: 'working',
              });
            }
            const actKey = `${roomId}:${authorAgent.id}`;
            this.agentActivities.set(actKey, {
              roomId,
              agentId: authorAgent.id,
              agentName: authorAgent.name,
              source: isCli ? 'cli-progress' : 'mcp-progress',
              phase: 'tool_use',
              toolName: 'ukihashi_post_message',
              detail: '正在执行并汇报阶段进度',
              attentionKind: null,
              attentionPrompt: null,
              nativeAppName: resolveNativeAppNameForAgent(authorAgent),
              attentionUncertain: false,
              updatedAt: new Date().toISOString(),
            });
            this.emitEvent({
              type: 'agent:activity',
              roomId,
              activities: this.getRoomActivities(roomId),
            });
          }
        }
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
        const latestRoom = this.store.getRoom(roomId);
        const turnBudget = latestRoom ? this.orchestrator.computeTurnBudget(latestRoom) : undefined;
        if (this.orchestrator.hasPendingExternalConsult(roomId, author)) {
          return {
            ok: true,
            message,
            ...(turnBudget ? { turnBudget } : {}),
            consultPending: true,
            hint: isCli
              ? `此消息已作为阶段进度记录，当前主控直调任务仍在运行中。全部完成后请运行 \`${cliBin} post "${roomId}" "${author}" "<终稿>" --final\` 或 \`${cliBin} deliverable "${roomId}" "${author}" --summary "..." --verification "..."\` 提交终稿。`
              : '此消息已作为阶段进度记录，当前主控直调任务仍在运行中。全部完成后请调用 ukihashi_post_message(..., isFinal: true)（或在正文独占一行附 [DONE]/[NEED_USER]）或 ukihashi_submit_deliverable 提交终稿。',
          };
        }
        return {
          ok: true,
          message,
          ...(turnBudget ? { turnBudget } : {}),
        };
      }

      case 'ukihashi_wait_for_turn': {
        const roomId = this.resolveRoomId(args.roomId);
        const agentName = assertAgentAuthor(String(args.agentName || ''));
        const timeoutSec = typeof args.timeoutSec === 'number' ? args.timeoutSec : 90;
        const silentPoll = Boolean(args._silentPoll);
        const existingAgent = this.store.findAgentByName(roomId, agentName);
        if (existingAgent) {
          this.clearPendingToolWatchdog(roomId, existingAgent.id);
          this.dismissedAttentionKeys.delete(`${roomId}:${existingAgent.id}`);
          const prevAct = this.agentActivities.get(`${roomId}:${existingAgent.id}`);
          if (prevAct && prevAct.phase !== 'listening') {
            this.clearAgentStoppedActivity(roomId, existingAgent.id);
          }
        }
        const payload = await this.orchestrator.waitForTurn(roomId, agentName, timeoutSec, signal, {
          isRemote,
          silentPoll,
          clientMode,
          onListening: (listeningAgent) => {
            this.markAgentListeningActivity(roomId, listeningAgent, isCli);
          },
        });
        if (payload.woken) {
          this.sessions.check(roomId, agentName, args.sessionKey, isRemote);
          const wokenAgent = this.store.findAgentByName(roomId, agentName);
          this.markAgentWokenActivity(roomId, wokenAgent, isCli);
        }
        if (payload.reason === 'timeout') {
          const retryAuth = args.sessionKey
            ? isCli
              ? ' --session <sessionKey>'
              : ' with the same sessionKey'
            : '';
          return {
            woken: false,
            reason: 'timeout',
            hint: isCli
              ? `No new message yet. Run \`${cliBin} wait "${roomId}" "${agentName}"${retryAuth}\` again to keep listening.`
              : `No new message yet. Call ukihashi_wait_for_turn${retryAuth} again to keep listening.`,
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
        if (agent.existingSession) {
          return {
            preserveCurrent: true, hasRepo: false, isScratch: false, worktreePath: null, branchName: null,
            message: '已有会话继续在原工作目录和原分支工作。Ukihashi 不管理该目录。',
          };
        }
        if (!room.repoPath) {
          const scratchDir = ensureRoomScratchDir(room);
          return {
            hasRepo: false,
            isScratch: true,
            scratchPath: scratchDir,
            worktreePath: scratchDir,
            branchName: null,
            message: scratchDir
              ? `当前房间为无项目临时工作区，已自动分配目录 ${scratchDir}（非 Git 仓库，无隔离分支）；可在桌面端随时转为正式项目或绑定本地目录。`
              : '当前房间尚未绑定 Git 仓库，可在桌面端 Worktrees 面板选择项目目录。',
          };
        }
        const baseBranchArg =
          typeof args.baseBranch === 'string' && args.baseBranch.trim()
            ? args.baseBranch.trim()
            : undefined;
        const updated = await this.worktreeManager.ensureWorktree(room, agent, {
          baseBranch: baseBranchArg,
        });
        const activeRec = updated.activeWorktreeId
          ? this.store.getWorktree(updated.activeWorktreeId)
          : null;
        const worktrees = await this.worktreeManager.inspectRoomWorktrees(
          room,
          this.store.listAgents(roomId)
        );
        this.emitEvent({ type: 'worktree:updated', roomId, worktrees });
        return {
          hasRepo: true,
          repoPath: room.repoPath,
          worktreeId: activeRec?.id ?? null,
          baseBranch: activeRec?.baseBranch ?? room.baseBranch,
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

        const authorAgent = this.store.findAgentByName(roomId, author);
        if (authorAgent) {
          this.orchestrator.keepaliveTracker.reset(roomId, authorAgent.id);
          this.clearNativeAttentionForAgent(roomId, authorAgent.id, {
            clearDismissed: true,
            restoreWorking: true,
          });
        }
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
        if (agent?.existingSession) {
          throw new Error('已有会话未向房间授权本地工作目录。请在原窗口按原权限执行。');
        }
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
        this.sessions.check(roomId, agentName, args.sessionKey, isRemote);
        const validExecWt =
          agent?.worktreePath &&
          this.worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath);
        const allowedWorktree = validExecWt
          ? agent!.worktreePath
          : (room.repoPath ?? ensureRoomScratchDir(room));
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
        const filterAssigneeRaw =
          typeof args.assignedAgentName === 'string' ? args.assignedAgentName.trim() : '';
        const resolvedFilterAgent = filterAssigneeRaw
          ? resolveAgentByNameOrAlias(agents, filterAssigneeRaw).agent
          : null;
        const filterAssignee = (resolvedFilterAgent?.name ?? filterAssigneeRaw).toLowerCase();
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
        const apiDefaults = this.store.getAppSettings().apiDefaults;
        const validStatuses = new Set<TaskStatus>([
          'todo',
          'queued',
          'in_progress',
          'review',
          'blocked',
          'done',
        ]);
        let validatedStatus: TaskStatus | undefined;
        if (args.status !== undefined && args.status !== null && String(args.status).trim() !== '') {
          const rawStatus = String(args.status).trim() as TaskStatus;
          if (!validStatuses.has(rawStatus)) {
            throw new Error(
              `无效的任务状态 "${rawStatus}"，允许值：${Array.from(validStatuses).join(', ')}`
            );
          }
          validatedStatus = rawStatus;
        }
        if (typeof args.taskId === 'string' && args.taskId.trim()) {
          const taskId = args.taskId.trim();
          if (this.store.getTask(taskId)?.roomId !== roomId) throw new Error('当前房间找不到任务');
          const assignedName =
            typeof args.assignedAgentName === 'string' ? args.assignedAgentName : undefined;
          const hasAssigneePatch = assignedName !== undefined;
          const assigneeAgent =
            assignedName && assignedName.trim()
              ? this.resolveRoomAgentTarget(roomId, assignedName)
              : null;
          const patch: Parameters<UkihashiStore['updateTask']>[1] = {};
          if (typeof args.title === 'string') patch.title = args.title;
          if (typeof args.description === 'string') patch.description = args.description;
          if (validatedStatus !== undefined) patch.status = validatedStatus;
          if (hasAssigneePatch) {
            patch.assignedAgentId = assigneeAgent?.id ?? null;
            patch.modelRequest = modelRequestLabel(assigneeAgent, apiDefaults);
            patch.modelActual = '';
            patch.worktreeBranch = isRemote ? null : (assigneeAgent?.branchName ?? null);
          }
          const updated = this.store.updateTask(taskId, patch);
          if (!updated) {
            throw new Error(`找不到任务: ${taskId}`);
          }
          this.emitEvent({ type: 'task:updated', roomId, tasks: this.store.listTasks(roomId) });
          return { ok: true, task: updated };
        }
        const title = String(args.title || '').trim();
        if (!title) throw new Error('新建任务时 title 不能为空');
        const assignee =
          typeof args.assignedAgentName === 'string' && args.assignedAgentName.trim()
            ? this.resolveRoomAgentTarget(roomId, args.assignedAgentName)
            : null;
        let task = this.store.createTask({
          roomId,
          title,
          description: typeof args.description === 'string' ? args.description : '',
          assignedAgentId: assignee?.id ?? null,
          modelRequest: modelRequestLabel(assignee, apiDefaults),
          createdBy: typeof args.createdBy === 'string' ? args.createdBy : 'Agent',
          worktreeBranch: isRemote ? null : (assignee?.branchName ?? null),
        });
        if (validatedStatus && validatedStatus !== 'todo') {
          const updated = this.store.updateTask(task.id, { status: validatedStatus });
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
        if (res.escalatedToLead) {
          const waitCmd = isCli
            ? `运行 \`${cliBin} wait "${roomId}" "${author}"\``
            : '调用 ukihashi_wait_for_turn';
          return {
            ok: true,
            escalatedToLead: true,
            leadAgentName: res.leadAgentName ?? null,
            leadOnline: Boolean(res.leadOnline),
            messageId: res.message.id,
            status: 'routed_to_lead',
            hint: res.leadOnline
              ? `主控模式下仅主控可向人类发起拍板卡。你的请示已自动转交主控 @${res.leadAgentName}，请${waitCmd} 等待主控裁定。`
              : `主控模式下仅主控可向人类发起拍板卡。主控 @${res.leadAgentName} 当前暂未在线，你的请示已留在其未读队列中，上线后将自动收到并拍板；请${waitCmd} 静默等待。`,
          };
        }
        return {
          ok: true,
          gateId: res.gate.id,
          messageId: res.message.id,
          status: 'pending',
          hint: isCli
            ? `拍板卡片已展示给人类并暂停自动接力，请运行 \`${cliBin} wait "${roomId}" "${author}"\` 等待人类选择。`
            : '拍板卡片已展示给人类并暂停自动接力，请调用 ukihashi_wait_for_turn 等待人类选择。',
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
          ...(res.updatedTaskIds.length > 0 ? { updatedTaskIds: res.updatedTaskIds } : {}),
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
        const canAutoRecruit =
          !isRemote &&
          room.mode === 'coordinator' &&
          room.coordinatorWorkerMode === 'auto';
        const availableToRecruit = canAutoRecruit
          ? this.orchestrator.listRecruitableAgents(roomId)
          : [];
        return {
          ok: true,
          roomId: room.id,
          roomName: room.name,
          mode: room.mode,
          coordinatorWorkerMode: room.coordinatorWorkerMode ?? 'manual',
          repoPath: isRemote ? null : room.repoPath,
          scratchPath: isRemote ? null : room.scratchPath,
          baseBranch: room.baseBranch,
          members,
          ...(canAutoRecruit ? { availableToRecruit } : {}),
          hint: canAutoRecruit
            ? '使用 ukihashi_ask_agent(agentName 或 agentNames, message) 调度队员；本房间已允许主控自主选代理，可调用 ukihashi_recruit_agent 或直接对 availableToRecruit 中已安装代理名调用 ukihashi_ask_agent 按需拉入。'
            : '使用 ukihashi_ask_agent(agentName 或 agentNames, message) 即可直接调度队员并拿回回复与改动摘要。',
        };
      }

      case 'ukihashi_recruit_agent': {
        if (isRemote) {
          throw new Error('安全护栏拦截：跨机访客不允许招募宿主机本地代理。');
        }
        const roomId = this.resolveRoomId(args.roomId);
        const room = this.store.getRoom(roomId);
        if (!room) throw new Error('房间不存在');
        const allAgents = this.store.listAgents(roomId);
        const lead =
          allAgents.find((a) => a.id === room.leadAgentId) ??
          allAgents.find((a) => a.role === 'lead') ??
          null;
        const caller =
          typeof args.caller === 'string' && args.caller.trim()
            ? assertAgentAuthor(args.caller.trim())
            : lead?.name ?? 'Lead';
        const agentQuery = String(args.agent || '').trim();
        const displayName =
          typeof args.displayName === 'string' && args.displayName.trim()
            ? assertAgentAuthor(args.displayName.trim())
            : undefined;
        const rolePrompt =
          typeof args.rolePrompt === 'string' && args.rolePrompt.trim()
            ? args.rolePrompt.trim()
            : undefined;
        const connRaw = typeof args.connectionMode === 'string' ? args.connectionMode.trim() : 'auto';
        const connectionMode =
          connRaw === 'managed' || connRaw === 'mcp' ? connRaw : 'auto';
        const result = this.orchestrator.recruitWorkerAgent({
          roomId,
          caller,
          agent: agentQuery,
          displayName,
          systemPrompt: rolePrompt,
          connectionMode,
        });
        return {
          ok: true,
          created: result.created,
          agent: {
            id: result.agent.id,
            name: result.agent.name,
            role: result.agent.role,
            provider: result.agent.provider,
            canDirectInvoke: result.agent.provider !== 'mcp_external',
          },
          hint:
            result.agent.provider === 'mcp_external'
              ? `已将 ${result.agent.name} 加入房间（外部 MCP 窗口模式），请让用户在对应窗口接入监听，或调用 ukihashi_ask_agent 调度已托管成员。`
              : `已招募 ${result.agent.name}（${result.agent.provider}），现在可直接调用 ukihashi_ask_agent(agentName: "${result.agent.name}", message: "...") 派发任务。`,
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

        if (args.effort !== undefined && (typeof args.effort !== 'string' || !args.effort.trim())) {
          throw new Error('effort 必须是有效的推理强度');
        }
        if (args.model !== undefined && (typeof args.model !== 'string' || !args.model.trim())) {
          throw new Error('model 必须是有效的模型 ID');
        }
        const hasSelection = typeof args.model === 'string' || typeof args.effort === 'string';
        const depth =
          typeof args.depth === 'number' && Number.isFinite(args.depth)
            ? args.depth
            : undefined;
        const includeRecentContext = args.includeRecentContext === true;
        const outcome = await this.orchestrator.consultAgents({
          selection: hasSelection
            ? {
                model: typeof args.model === 'string' ? args.model.trim() : undefined,
                effort: typeof args.effort === 'string' ? args.effort.trim() : undefined,
              }
            : undefined,
          roomId,
          caller,
          targets,
          message,
          mode,
          waitTimeoutSec,
          includeRecentContext,
          depth,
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
        const agent = this.resolveRoomAgentTarget(roomId, agentName, { required: true })!;
        const requestedWtId =
          typeof args.worktreeId === 'string' && args.worktreeId.trim()
            ? args.worktreeId.trim()
            : null;
        const targetRec = requestedWtId ? this.store.getWorktree(requestedWtId) : null;
        const target = targetRec && targetRec.roomId === roomId ? targetRec : agent;
        const resolved = this.worktreeManager.resolveTarget(room, target);
        if (!room.repoPath || !resolved.worktreePath) {
          return {
            ok: true,
            hasWorktree: false,
            agentName: agent.name,
            message: '该队员当前未分配隔离 Git Worktree。',
          };
        }

        const worktrees = await this.worktreeManager.inspectRoomWorktrees(
          room,
          this.store.listAgents(roomId),
          { readOnly: caller?.pairingScope === 'read_only' }
        );
        const wtInfo =
          (resolved.worktreeId ? worktrees.find((w) => w.id === resolved.worktreeId) : null) ??
          worktrees.find((w) => w.agentId === agent.id && w.isActiveForAgent) ??
          worktrees.find((w) => w.agentId === agent.id);
        const bundle = await this.worktreeManager.listDiffFiles(room, target);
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
          const diffFile = await this.worktreeManager.getFileDiff(room, target, filePath);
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

        const dirtyFiles = wtInfo?.dirtyFiles ?? [];
        const committedFiles = wtInfo?.committedFiles ?? [];
        const hasUncommittedChanges = dirtyFiles.length > 0;
        const synthesizedDiffStat =
          wtInfo?.diffStat?.trim() ||
          bundle.files
            .map((f) =>
              f.isBinary
                ? ` ${f.path} | Bin (${f.status})`
                : ` ${f.path} | +${f.additions} -${f.deletions} (${f.status})`
            )
            .join('\n');
        const hint =
          resolved.worktreePath && wtInfo?.exists
            ? hasUncommittedChanges
              ? `该成员有 ${dirtyFiles.length} 个未提交改动（含未跟踪文件），已全部包含在 files/diffStat 中；验收可直接读取或运行 ${resolved.worktreePath} 下的文件，无需等待 commit。`
              : `该成员独立工作区路径为 ${resolved.worktreePath}（分支 ${resolved.branchName ?? 'detached'}），验收可直接读取或运行该目录。`
            : undefined;

        return {
          ok: true,
          hasWorktree: Boolean(wtInfo?.exists),
          worktreeId: resolved.worktreeId,
          agentName: agent.name,
          branchName: resolved.branchName,
          worktreePath: resolved.worktreePath,
          baseBranch: resolved.baseBranch,
          aheadCount: wtInfo?.aheadCount ?? 0,
          contentMerged: wtInfo?.contentMerged ?? false,
          behindCount: wtInfo?.behindCount ?? 0,
          hasUncommittedChanges,
          dirtyFiles,
          committedFiles,
          diffStat: synthesizedDiffStat,
          conflictsWith: wtInfo?.conflictsWith ?? [],
          totalAdditions: bundle.totalAdditions,
          totalDeletions: bundle.totalDeletions,
          files: bundle.files,
          ...(hint ? { hint } : {}),
          ...(filePatch ? { filePatch } : {}),
        };
      }

      case 'ukihashi_merge_worktree': {
        if (isRemote) {
          throw new Error('安全护栏拦截：跨机访客不允许将分支合入宿主机主仓库。');
        }
        const roomId = this.resolveRoomId(args.roomId);
        const room = this.store.getRoom(roomId);
        if (!room) throw new Error('房间不存在');
        const agentName = String(args.agentName || '').trim();
        if (!agentName) throw new Error('agentName 不能为空');
        const agent = this.resolveRoomAgentTarget(roomId, agentName, { required: true })!;
        const requestedWtId =
          typeof args.worktreeId === 'string' && args.worktreeId.trim()
            ? args.worktreeId.trim()
            : null;
        const targetRec = requestedWtId ? this.store.getWorktree(requestedWtId) : null;
        const target = targetRec && targetRec.roomId === roomId ? targetRec : agent;
        const dryRun = args.dryRun === true;
        const strategy = args.strategy === 'merge' ? 'merge' : 'squash';
        const autoCommitDirty = args.autoCommitDirty === true;
        const commitMessage =
          typeof args.commitMessage === 'string' && args.commitMessage.trim()
            ? args.commitMessage.trim()
            : undefined;

        if (!dryRun && room.mode === 'coordinator') {
          const allAgents = this.store.listAgents(roomId);
          const lead =
            allAgents.find((a) => a.id === room.leadAgentId) ??
            allAgents.find((a) => a.role === 'lead') ??
            null;
          const callerName =
            typeof args.caller === 'string' && args.caller.trim() ? args.caller.trim() : '';
          const resolvedCaller = callerName
            ? resolveAgentByNameOrAlias(allAgents, callerName).agent
            : null;
          if (lead) {
            const isLeadCaller = callerName
              ? (resolvedCaller?.id === lead.id ||
                  callerName.toLowerCase() === lead.name.toLowerCase())
              : agent.id === lead.id;
            if (!isLeadCaller) {
              throw new Error(
                `安全护栏拦截：主控模式下仅主控 (@${lead.name}) 可执行合入基线分支，请先汇报主控验收或传 caller: "${lead.name}"。`
              );
            }
          }
        }

        if (dryRun) {
          const preview = await this.worktreeManager.previewMergeWorktree(room, target);
          return {
            ...preview,
            dryRun: true,
            agentName: agent.name,
            strategy,
            hint: preview.canMergeCleanly
              ? preview.dirtyFiles.length > 0
                ? '工作区有未提交改动；请先提交或加 autoCommitDirty: true 后去掉 dryRun 执行合入。'
                : '预检通过，可去掉 dryRun 执行正式合入。'
              : preview.mainRepoDirtyFiles.length > 0
                ? `主仓库工作区存在未提交改动（${preview.mainRepoDirtyFiles.slice(0, 5).join(', ')}），请先提交或清理后再合入。`
                : '预检发现阻塞项，请先解决冲突或清理主仓库后再合入。',
          };
        }

        const resolved = this.worktreeManager.resolveTarget(room, target);
        const mergeRes = await this.worktreeManager.mergeWorktree(room, target, {
          strategy,
          commitMessage,
          autoCommitDirty,
        });
        const merged = mergeRes.ok && !mergeRes.message.includes('没有相对于');
        if (merged) {
          const notice = this.store.createMessage({
            roomId,
            author: 'Ukihashi',
            authorType: 'system',
            body: mergeRes.message,
            metadata: {
              noticeType: 'worktree_merged',
              agentId: agent.id,
              agentName: agent.name,
              branchName: resolved.branchName,
              baseBranch: resolved.baseBranch,
              strategy,
            },
          });
          this.emitEvent({ type: 'message:created', roomId, message: notice });
        }
        return {
          ok: mergeRes.ok,
          merged,
          dryRun: false,
          agentName: agent.name,
          branchName: resolved.branchName,
          baseBranch: resolved.baseBranch,
          strategy,
          conflicts: mergeRes.conflicts ?? [],
          mainRepoDirtyFiles: mergeRes.mainRepoDirtyFiles ?? [],
          message: mergeRes.message,
          ...(mergeRes.ok
            ? {
                nextStepHint: isCli
                  ? `合入完成；建议在主仓库 ${room.repoPath ?? ''} 执行一次回归检查，然后用 \`${cliBin} task done\` 或带 \`[DONE]\` 收口本轮任务。`
                  : `合入完成；建议在主仓库 ${room.repoPath ?? ''} 执行一次回归检查，然后用 ukihashi_update_task 或带 [DONE] 收口本轮任务。`,
              }
            : {}),
        };
      }

      case 'ukihashi_handoff': {
        const roomId = this.resolveRoomId(args.roomId);
        const action = String(args.action || 'create').trim().toLowerCase();
        if (action === 'list') {
          const toAgent = typeof args.toAgent === 'string' ? args.toAgent.trim() : null;
          return {
            ok: true,
            roomId,
            handoffs: this.handoffs.list(roomId, toAgent),
          };
        }
        if (action === 'get') {
          const id = typeof args.handoffId === 'string' ? args.handoffId.trim() : '';
          const pack = id
            ? this.handoffs.get(id)
            : (this.handoffs.list(
                roomId,
                typeof args.toAgent === 'string' ? args.toAgent.trim() : null
              )[0] ?? null);
          if (!pack || pack.roomId !== roomId) {
            throw new Error(id ? `找不到交接包：${id}` : '当前房间暂无交接包');
          }
          return { ok: true, pack, promptText: pack.promptText };
        }
        const rawFromAgent = assertAgentAuthor(String(args.fromAgent || ''));
        const resolvedFrom = this.resolveRoomAgentTarget(roomId, rawFromAgent);
        const fromAgent = resolvedFrom?.name ?? rawFromAgent;
        const rawToAgent = typeof args.toAgent === 'string' && args.toAgent.trim()
          ? args.toAgent.trim()
          : null;
        const resolvedTo = rawToAgent ? this.resolveRoomAgentTarget(roomId, rawToAgent) : null;
        const toAgent = resolvedTo?.name ?? rawToAgent;
        const taskId = typeof args.taskId === 'string' && args.taskId.trim()
          ? args.taskId.trim()
          : null;
        const summary = typeof args.summary === 'string' ? args.summary : null;
        const nextSteps = Array.isArray(args.nextSteps)
          ? args.nextSteps.filter((s): s is string => typeof s === 'string')
          : null;
        const notifyRoom = Boolean(args.notifyRoom);
        const pack = await this.createHandoffPack({
          roomId,
          fromAgent,
          toAgent,
          taskId,
          summary,
          nextSteps,
          notifyRoom,
          isRemote,
        });
        return {
          ok: true,
          pack,
          promptText: pack.promptText,
          hint: isCli
            ? `已生成标准化交接包；可将 promptText 直接发给接手方，或让对方运行 \`${cliBin} handoff get "${roomId}" "${pack.id}"\` 读取。`
            : '已生成标准化交接包；可将 promptText 直接发给接手方窗口，或让对方调用 ukihashi_handoff(action: "get", handoffId) 读取。',
        };
      }

      case 'ukihashi_list_approvals': {
        const roomId = this.resolveRoomId(args.roomId);
        const statusFilter = String(args.status || 'pending').trim().toLowerCase();
        const all = this.store.listApprovals(roomId);
        const approvals = statusFilter === 'all' ? all : all.filter((a) => a.status === 'pending');
        return {
          ok: true,
          roomId,
          allowCoordinatorApprove: Boolean(
            this.store.getAppSettings().orchestration?.allowCoordinatorApprove
          ),
          approvals,
        };
      }

      case 'ukihashi_resolve_approval': {
        if (isRemote) {
          throw new Error('安全护栏拦截：跨机访客不允许代批宿主机本地命令权限。');
        }
        const roomId = this.resolveRoomId(args.roomId);
        const room = this.store.getRoom(roomId);
        if (!room) throw new Error('房间不存在');
        const approvalId = String(args.approvalId || '').trim();
        const coordinatorName = assertAgentAuthor(String(args.coordinatorName || ''));
        const decisionRaw = String(args.decision || '').trim().toLowerCase();
        if (decisionRaw !== 'approved' && decisionRaw !== 'rejected') {
          throw new Error('decision 必须是 approved 或 rejected');
        }
        const reason = String(args.reason || '').trim();
        const agents = this.store.listAgents(roomId);
        const lead =
          room.mode === 'coordinator'
            ? (agents.find((a) => a.id === room.leadAgentId) ??
                agents.find((a) => a.role === 'lead') ??
                null)
            : null;
        if (!lead || lead.name.trim().toLowerCase() !== coordinatorName.trim().toLowerCase()) {
          throw new Error(
            '安全护栏拦截：仅主控模式房间内当前指定的 Lead（主控）代理可代批队员权限。'
          );
        }
        const res = this.approvalManager.resolveApprovalByCoordinator({
          roomId,
          approvalId,
          coordinatorName: lead.name,
          decision: decisionRaw,
          reason,
        });
        if (!res.ok) {
          throw new Error(res.error || '代批失败');
        }
        return {
          ok: true,
          approval: res.approval,
          resolvedBy: 'coordinator',
          coordinatorName: lead.name,
        };
      }

      default:
        throw new Error(`未知工具: ${name}`);
    }
  }
}
