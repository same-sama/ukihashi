import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ApprovalRequest, PolicyConfig, RiskLevel, UkihashiEvent } from '../../shared/types';
import type { UkihashiStore } from '../db/store';

export interface PolicyEvaluation {
  riskLevel: RiskLevel;
  reasons: string[];
  requiresApproval: boolean;
}

export interface GuardedExecResult {
  approved: boolean;
  approval: ApprovalRequest;
  exitCode: number | null;
  output: string;
  reason?: string;
}

const CRITICAL_RULES: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\brm\b[^\n;|&]*\s(?:-[a-zA-Z]*[rR][a-zA-Z]*|--recursive)\b/i, reason: '包含递归删除命令 (rm -r / rm -rf / --recursive)' },
  { pattern: /\brm\s+-[a-zA-Z]*r[a-zA-Z]*\s+\/(\s|$)/i, reason: '尝试递归删除根目录' },
  { pattern: /\b(?:mkfs(?:\.[a-z0-9]+)?\b|dd\b[^\n;|&]*\s(?:if=|of=)|diskutil\s+eraseDisk\b)/i, reason: '包含磁盘格式化/覆写高危指令' },
  { pattern: /\bgit\s+push\b[^\n]*(?:--force(?:-with-lease|-if-includes)?|\s-[a-zA-Z]*f(?:\s|$)|--mirror\b|--delete\b)/i, reason: '包含 Git 强制推送/镜像/删远程分支 (git push --force)' },
  { pattern: /\bgit\s+push\b[^\n]*\s[+:]\S/i, reason: '包含 Git 强制推送或删除 refspec (+branch / :branch)' },
  { pattern: /\bgit\s+push\b[^\n]*\s(?:main|master)\b/i, reason: '尝试直接向主分支 (main/master) 推送' },
  { pattern: /\bgit\s+branch\b[^\n]*(?:\s-[a-zA-Z]*[fDM](?=\s|$|\S)|\s--force\b)/, reason: '包含 Git 分支强制改写或强删 (git branch -f / -D / -M)' },
  { pattern: /\bgit\s+reset\s+--hard\b/i, reason: '包含破坏性重置 (git reset --hard)' },
  { pattern: /\bgit\s+clean\b[^\n]*\s-[a-zA-Z]*f/i, reason: '包含强制清理未跟踪文件 (git clean -f)' },
  { pattern: /\bgit\s+(?:filter-branch|filter-repo|update-ref)\b/i, reason: '包含 Git 历史或引用直接改写指令' },
  { pattern: /\bgit\s+(?:reflog\s+expire|gc\b[^\n]*--prune)\b/i, reason: '包含不可逆 Git 历史回收指令' },
  { pattern: /\b(drop\s+table|drop\s+database|truncate\s+table)\b/i, reason: '包含不可逆数据库删表/删库指令' },
  { pattern: /\bdelete\s+from\s+[a-zA-Z0-9_."`]+\s*(;|$)/i, reason: '包含无 WHERE 条件的整表 DELETE 语句' },
  { pattern: /\bsudo\s+/i, reason: '尝试使用 sudo 提权执行' },
  { pattern: /\bchmod\s+777\b/i, reason: '尝试放开全员可写权限 (chmod 777)' },
  { pattern: /\b(curl|wget)\b[^\n]*\|\s*(sh|bash|zsh)\b/i, reason: '从远端拉取脚本并直接管道执行' },
  { pattern: /\b(base64|openssl)\b[^\n]*(-d|--decode|enc\s+-d)\b[^\n]*\|\s*(sh|bash|zsh|python3?|node|perl|ruby)\b/i, reason: '解码后管道执行隐藏脚本' },
];

const HIGH_RULES: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\bgit\s+push\b/i, reason: '向远程仓库推送代码' },
  { pattern: /\bgit\s+branch\b[^\n]*(?:\s-[a-zA-Z]*[dmcCu](?=\s|$)|\s--(?:delete|move|copy|set-upstream-to|unset-upstream|edit-description)\b)/, reason: '修改或删除 Git 分支' },
  { pattern: /\bgit\s+tag\b[^\n]*(?:\s-[a-zA-Z]*[df](?:\s|$)|\s--(?:delete|force)\b)/i, reason: '删除或强制覆盖 Git 标签' },
  { pattern: /\bgit\s+worktree\s+(?:remove|prune)\b/i, reason: '移除或清理 Git Worktree' },
  { pattern: /\bgit\s+config\b/i, reason: '修改或读取 Git 配置' },
  { pattern: /\bgit\s+rebase\b/i, reason: '执行 Git 变基重写历史' },
  { pattern: /\bgit\s+(checkout|restore)\b[^\n]*(\s--\s|\s\.\s*$|\s--worktree\b)/i, reason: '丢弃工作区未提交修改 (git checkout/restore)' },
  { pattern: /\bgit\s+stash\s+(drop|clear)\b/i, reason: '不可逆清理 Git Stash' },
  { pattern: /\b(ssh|scp|sftp|nc|ncat)\b/i, reason: '建立外部网络连接或远程访问' },
  { pattern: /\b(npm|pnpm|yarn)\s+publish\b/i, reason: '向包仓库发布制品' },
  { pattern: /\b(kill\s+-9|killall|pkill)\b/i, reason: '强制终止系统进程' },
  { pattern: /\bpython3?\b[^\n]*\s(?:-[a-zA-Z]*c|--command\b)/i, reason: '通过 Python 解释器执行内联代码' },
  { pattern: /\bperl\b[^\n]*\s(?:-[a-zA-Z]*[eEM])/i, reason: '通过 Perl 解释器执行内联代码' },
  { pattern: /\bruby\b[^\n]*\s(?:-[a-zA-Z]*e|--eval\b)/i, reason: '通过 Ruby 解释器执行内联代码' },
  { pattern: /\bphp\b[^\n]*\s(?:-[a-zA-Z]*r|--run\b)/i, reason: '通过 PHP 解释器执行内联代码' },
  { pattern: /\b(node|deno|bun)\b[^\n]*\s(?:-[a-zA-Z]*[epr]|--eval\b|--print\b|--require\b|--import\b)/i, reason: '通过 JS/TS 运行时执行内联或预加载代码' },
  { pattern: /\b(bash|sh|zsh|dash|ksh|fish)\b[^\n]*\s-[a-zA-Z]*c/i, reason: '嵌套 Shell 执行 (sh -c)' },
  { pattern: /\b[gnm]?awk\b[^\n]*(?:\bsystem\s*\(|\bgetline\b)/i, reason: '通过 awk 执行外部命令' },
  { pattern: /\|\s*(sh|bash|zsh|dash|ksh|python3?|node|perl|ruby|php)\b/i, reason: '将输出管道给解释器执行' },
  { pattern: /\b(eval|source|xargs|osascript)\b/i, reason: '动态执行 / 批量执行命令' },
  { pattern: /\bfind\b[^\n]*\s(-delete|-exec|-execdir|-ok|-okdir|-fprint|-fprint0|-fprintf|-fls)\b/i, reason: 'find 删除或执行子命令' },
];

const MEDIUM_RULES: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\b(npm|pnpm|yarn|pip|pip3|brew)\s+(install|add|uninstall|remove)\b/i, reason: '安装或卸载依赖包' },
  { pattern: /\b(curl|wget|fetch)\b/i, reason: '发起外部网络请求' },
  { pattern: /\b(mv|cp|rm|chmod|chown|mkdir|touch)\b/i, reason: '文件系统写操作' },
  { pattern: /(^|[^>])>(?!>)|>>/, reason: '包含文件输出重定向' },
];

const SHELL_CHAIN_RE = /[;&|`$<>\n\r(){}\\]/;
const SAFE_ARG_DENY_RE =
  /(\s--output\b|\s--pre\b|\s--ext-diff\b|\s--textconv\b|\s-o\s|\s--exec\b|\s-delete\b|\s-exec\b|\s-execdir\b|\s-ok\b|\s-okdir\b|\s-fprint)/i;

const DANGEROUS_GIT_CONFIG_KEY_RE =
  /^(?:core\.(?:sshcommand|fsmonitor|hookspath|pager|editor|askpass)|credential\.|alias\.|diff\.external|filter\.[^=]+\.(?:clean|smudge|process)|uploadpack\.|receivepack\.|http\..*proxy|protocol\.)/i;

const EXACT_ONLY_SAFE_PREFIXES = new Set(['pwd', 'node -v', 'python3 --version']);

const READ_ONLY_GIT_BRANCH_FLAGS = new Set([
  '-a',
  '--all',
  '-r',
  '--remotes',
  '-v',
  '-vv',
  '--verbose',
  '-l',
  '--list',
  '--show-current',
  '--merged',
  '--no-merged',
  '--contains',
  '--no-contains',
  '--points-at',
  '--color',
  '--no-color',
  '--column',
  '--no-column',
  '--abbrev',
  '--no-abbrev',
  '-i',
  '--ignore-case',
]);

const READ_ONLY_GIT_BRANCH_VALUE_FLAGS = new Set([
  '--sort',
  '--format',
  '--color',
  '--column',
  '--abbrev',
  '--contains',
  '--no-contains',
  '--merged',
  '--no-merged',
  '--points-at',
]);

// Keep adjacent quoted and unquoted fragments together, including -c"key=value".
function shellWords(command: string) {
  const tokens: string[] = [];
  let word = '', quote = '', glob = false;
  for (const char of command) {
    if (quote) {
      if (char === quote) quote = '';
      else word += char;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (/\s/.test(char)) {
      if (word) tokens.push(word);
      word = '';
    } else {
      if ('*?['.includes(char)) glob = true;
      word += char;
    }
  }
  if (word) tokens.push(word);
  return { tokens, glob };
}

interface ParsedGitCommand {
  normalizedCommand: string;
  subcommand: string | null;
  subcommandArgs: string[];
  globalDirPaths: string[];
  dangerousConfigKeys: string[];
  unsafeOption?: string;
}

/**
 * Strip leading Git global flags (`git -C <dir> -c k=v --no-pager <subcommand> ...`)
 * so `git -C . push --force` or `git --no-pager branch -f main HEAD~20` cannot bypass
 * subcommand rules. Also extracts `-C` / `--git-dir` / `--work-tree` paths and `-c`
 * config injections for explicit inspection.
 */
function parseGitCommand(command: string): ParsedGitCommand | null {
  const tokens = shellWords(command).tokens;
  if (tokens.length === 0) return null;

  let idx = 0;
  // Skip trivial command wrappers (`command git ...`, `env git ...`)
  while (idx < tokens.length && (tokens[idx] === 'command' || tokens[idx] === 'env')) {
    idx += 1;
    while (idx < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[idx])) {
      idx += 1;
    }
  }
  if (idx >= tokens.length) return null;

  const bin = path.basename(tokens[idx]).toLowerCase();
  if (bin !== 'git') return null;
  idx += 1;

  const globalDirPaths: string[] = [];
  const dangerousConfigKeys: string[] = [];
  let unsafeOption: string | undefined;

  const checkConfigEntry = (rawEntry: string) => {
    const key = rawEntry.split('=')[0]?.trim() ?? '';
    if (DANGEROUS_GIT_CONFIG_KEY_RE.test(key)) {
      dangerousConfigKeys.push(key);
    }
  };

  while (idx < tokens.length) {
    const tok = tokens[idx];
    if (!tok.startsWith('-')) break;

    if (tok === '-C') {
      const next = tokens[idx + 1];
      if (next !== undefined) {
        globalDirPaths.push(next);
        idx += 2;
        continue;
      }
      idx += 1;
      continue;
    }
    if (tok.startsWith('-C') && tok.length > 2) {
      globalDirPaths.push(tok.slice(2));
      idx += 1;
      continue;
    }
    if (tok === '-c' || tok === '--config-env') {
      const next = tokens[idx + 1];
      if (next !== undefined) {
        checkConfigEntry(next);
        idx += 2;
        continue;
      }
      idx += 1;
      continue;
    }
    if (tok.startsWith('-c') && tok.length > 2) {
      checkConfigEntry(tok.slice(2));
      idx += 1;
      continue;
    }
    if (tok.startsWith('--config-env=')) {
      checkConfigEntry(tok.slice('--config-env='.length));
      idx += 1;
      continue;
    }
    if (tok === '--git-dir' || tok === '--work-tree') {
      const next = tokens[idx + 1];
      if (next !== undefined) {
        globalDirPaths.push(next);
        idx += 2;
        continue;
      }
      idx += 1;
      continue;
    }
    if (tok.startsWith('--git-dir=') || tok.startsWith('--work-tree=')) {
      globalDirPaths.push(tok.slice(tok.indexOf('=') + 1));
      idx += 1;
      continue;
    }
    if (tok === '--namespace' || tok === '--super-prefix') {
      idx += tokens[idx + 1] !== undefined ? 2 : 1;
      continue;
    }
    if (
      tok === '--no-pager' ||
      tok === '-p' ||
      tok === '--paginate' ||
      tok === '--bare' ||
      tok === '--no-replace-objects' ||
      tok === '--literal-pathspecs' ||
      tok === '--glob-pathspecs' ||
      tok === '--noglob-pathspecs' ||
      tok === '--icase-pathspecs' ||
      tok === '--no-optional-locks' ||
      tok.startsWith('--namespace=') ||
      tok.startsWith('--super-prefix=')
    ) {
      idx += 1;
      continue;
    }
    // Unknown options (including --exec-path) can redirect execution.
    unsafeOption = tok;
    break;
  }

  const subcommand = idx < tokens.length ? tokens[idx] : null;
  const subcommandArgs = idx < tokens.length ? tokens.slice(idx + 1) : [];
  const normalizedCommand = subcommand
    ? ['git', subcommand, ...subcommandArgs].join(' ')
    : command.trim();

  return {
    normalizedCommand,
    subcommand,
    subcommandArgs,
    globalDirPaths,
    dangerousConfigKeys,
    unsafeOption,
  };
}

const READ_ONLY_GIT_BRANCH_OPTIONAL_VALUE_FLAGS = new Set([
  '--merged',
  '--no-merged',
  '--contains',
  '--no-contains',
  '--points-at',
]);

function isReadOnlyGitBranchArgs(args: string[]): boolean {
  let i = 0;
  let sawListFlag = false;
  while (i < args.length) {
    const arg = args[i];
    if (arg === '--') {
      // Positional pattern args only allowed after `--list`
      return sawListFlag;
    }
    if (arg.startsWith('-')) {
      const eqIdx = arg.indexOf('=');
      if (eqIdx !== -1) {
        const flag = arg.slice(0, eqIdx);
        if (
          !READ_ONLY_GIT_BRANCH_VALUE_FLAGS.has(flag) &&
          !READ_ONLY_GIT_BRANCH_OPTIONAL_VALUE_FLAGS.has(flag)
        ) {
          return false;
        }
        i += 1;
        continue;
      }
      if (arg === '-l' || arg === '--list') {
        sawListFlag = true;
        i += 1;
        continue;
      }
      if (READ_ONLY_GIT_BRANCH_OPTIONAL_VALUE_FLAGS.has(arg)) {
        i += args[i + 1] && !args[i + 1].startsWith('-') ? 2 : 1;
        continue;
      }
      if (READ_ONLY_GIT_BRANCH_FLAGS.has(arg)) {
        i += 1;
        continue;
      }
      if (READ_ONLY_GIT_BRANCH_VALUE_FLAGS.has(arg)) {
        i += 2;
        continue;
      }
      return false;
    }
    // Positional args without `--list` create a new branch (e.g. `git branch foo`)
    if (!sawListFlag) return false;
    i += 1;
  }
  return true;
}

function isInsideDirectory(targetPath: string, baseDir: string): boolean {
  const resolvedBase = fs.existsSync(baseDir) ? fs.realpathSync(baseDir) : path.resolve(baseDir);
  const resolvedTarget = fs.existsSync(targetPath)
    ? fs.realpathSync(targetPath)
    : path.resolve(targetPath);
  const rel = path.relative(resolvedBase, resolvedTarget);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function findEscapingPaths(tokens: string[], cwd: string, allowedWorktreePath: string): string[] {
  const escaped: string[] = [];
  for (const token of tokens) {
    const candidate = path.isAbsolute(token)
      ? token
      : token.replace(/^(?:-[a-zA-Z]+|[^=]*=)(?=\/|[a-zA-Z]:[\\/])/, '');
    if (candidate === '/dev/null') continue;
    const absolute = path.isAbsolute(candidate);
    const resolved = absolute ? candidate : path.resolve(cwd, candidate);
    // Existing relative arguments may be symlinks pointing outside the room.
    if ((absolute || fs.existsSync(resolved)) && !isInsideDirectory(resolved, allowedWorktreePath)) {
      escaped.push(candidate);
    }
  }
  return escaped;
}

const RISK_RANK: Record<RiskLevel, number> = { low: 0, medium: 1, high: 2, critical: 3 };

function maxRisk(a: RiskLevel, b: RiskLevel): RiskLevel {
  return RISK_RANK[a] >= RISK_RANK[b] ? a : b;
}

/**
 * T3 Code-inspired permission ceiling: a delegated subagent can NEVER exceed
 * its parent/coordinator's effective policy permissions.
 */
export function clampSubagentPolicy(
  workerPolicy: PolicyConfig,
  parentPolicy: PolicyConfig
): PolicyConfig {
  const parentSafeSet = new Set(
    parentPolicy.safeCommandPrefixes.map((p) => p.trim().toLowerCase()).filter(Boolean)
  );
  const clampedSafe = workerPolicy.safeCommandPrefixes.filter((p) =>
    parentSafeSet.has(p.trim().toLowerCase())
  );
  const mergedBlocked = Array.from(
    new Set([
      ...parentPolicy.blockedPatterns.map((p) => p.trim()).filter(Boolean),
      ...workerPolicy.blockedPatterns.map((p) => p.trim()).filter(Boolean),
    ])
  );

  return {
    autoApproveLow: workerPolicy.autoApproveLow && parentPolicy.autoApproveLow,
    autoApproveMedium: workerPolicy.autoApproveMedium && parentPolicy.autoApproveMedium,
    enforceWorktreeBoundary:
      workerPolicy.enforceWorktreeBoundary || parentPolicy.enforceWorktreeBoundary,
    safeCommandPrefixes: clampedSafe,
    blockedPatterns: mergedBlocked,
    approvalTimeoutMs: Math.min(workerPolicy.approvalTimeoutMs, parentPolicy.approvalTimeoutMs),
    commandTimeoutMs: Math.min(workerPolicy.commandTimeoutMs, parentPolicy.commandTimeoutMs),
  };
}

export function evaluateCommandPolicy(
  command: string,
  cwd: string,
  allowedWorktreePath: string | null,
  policy: PolicyConfig
): PolicyEvaluation {
  const trimmed = command.trim();
  const reasons: string[] = [];
  let level: RiskLevel = 'medium';

  if (!trimmed) {
    return {
      riskLevel: 'critical',
      reasons: ['空命令被拦截'],
      requiresApproval: true,
    };
  }

  const segments = trimmed
    .split(/(?:&&|\|\||[;|\n\r])/)
    .map((s) => s.trim())
    .filter(Boolean);
  const parsedGitList = segments
    .map((seg) => parseGitCommand(seg))
    .filter((item): item is ParsedGitCommand => item !== null);
  const parsedGit = parsedGitList[0] ?? null;

  const candidateTargetSet = new Set<string>([trimmed]);
  for (const item of parsedGitList) {
    candidateTargetSet.add(item.normalizedCommand);
    if (item.unsafeOption) {
      level = 'critical';
      reasons.push('不受信任的 Git 全局参数 ' + item.unsafeOption);
    }
  }
  const candidateTargets = Array.from(candidateTargetSet);

  const dangerousConfigKeys = Array.from(
    new Set(parsedGitList.flatMap((item) => item.dangerousConfigKeys))
  );
  if (dangerousConfigKeys.length > 0) {
    level = maxRisk(level, 'critical');
    reasons.push(
      `包含高危 Git 配置注入 (-c ${dangerousConfigKeys.join(', ')})`
    );
  }

  for (const custom of policy.blockedPatterns) {
    if (!custom.trim()) continue;
    try {
      const re = new RegExp(custom, 'i');
      if (candidateTargets.some((t) => re.test(t))) {
        level = maxRisk(level, 'critical');
        reasons.push(`命中自定义拦截规则: ${custom}`);
      }
    } catch {
      const lowerCustom = custom.toLowerCase();
      if (candidateTargets.some((t) => t.toLowerCase().includes(lowerCustom))) {
        level = maxRisk(level, 'critical');
        reasons.push(`命中自定义拦截关键字: ${custom}`);
      }
    }
  }

  for (const rule of CRITICAL_RULES) {
    if (candidateTargets.some((t) => rule.pattern.test(t))) {
      level = maxRisk(level, 'critical');
      reasons.push(rule.reason);
    }
  }

  for (const rule of HIGH_RULES) {
    if (candidateTargets.some((t) => rule.pattern.test(t))) {
      level = maxRisk(level, 'high');
      reasons.push(rule.reason);
    }
  }

  if (policy.enforceWorktreeBoundary && allowedWorktreePath) {
    if (!isInsideDirectory(cwd, allowedWorktreePath)) {
      level = maxRisk(level, 'high');
      reasons.push(`执行目录 (${cwd}) 超出分配的 Worktree (${allowedWorktreePath})`);
    }
    const globalDirPaths = parsedGitList.flatMap((item) => item.globalDirPaths);
    if (globalDirPaths.length > 0) {
      for (const gitDirArg of globalDirPaths) {
        const resolvedArg = path.resolve(cwd, gitDirArg);
        if (!isInsideDirectory(resolvedArg, allowedWorktreePath)) {
          level = maxRisk(level, 'high');
          reasons.push(`Git 路径参数 (${gitDirArg}) 超出分配的 Worktree (${allowedWorktreePath})`);
        }
      }
    }
    if (/(?:^|[\s="'(:])\.\.(?:\/|[\s"')]|$)|\.\.\//.test(trimmed)) {
      level = maxRisk(level, 'high');
      reasons.push('命令中包含上级目录跳转 (..)，可能越出 Worktree 边界');
    }
    const { tokens, glob } = shellWords(trimmed);
    if (glob) {
      level = maxRisk(level, 'high');
      reasons.push('未引用的通配符可能展开到 Worktree 之外');
    }
    if (tokens.some((t) => /(?:^|[=:]|^-[A-Za-z]+)~[A-Za-z0-9._-]*/.test(t)) || /\$\{?HOME\}?/.test(trimmed)) {
      level = maxRisk(level, 'high');
      reasons.push('命令引用了用户主目录 (~ 或 $HOME)，可能越出 Worktree 边界');
    }
    const escaped = findEscapingPaths(tokens, cwd, allowedWorktreePath);
    if (escaped.length > 0) {
      level = maxRisk(level, 'high');
      reasons.push(`命令引用了 Worktree 之外的路径: ${escaped.join(', ')}`);
    }
  }

  if (RISK_RANK[level] < RISK_RANK.high) {
    let matchedMedium = false;
    for (const rule of MEDIUM_RULES) {
      if (candidateTargets.some((t) => rule.pattern.test(t))) {
        matchedMedium = true;
        reasons.push(rule.reason);
      }
    }

    const isSafePrefix = policy.safeCommandPrefixes.some((prefix) => {
      const p = prefix.trim();
      if (!p) return false;
      if (EXACT_ONLY_SAFE_PREFIXES.has(p.toLowerCase())) {
        return trimmed === p;
      }
      return trimmed === p || trimmed.startsWith(p + ' ');
    });

    const gitBranchSafe =
      !parsedGit ||
      parsedGit.subcommand?.toLowerCase() !== 'branch' ||
      isReadOnlyGitBranchArgs(parsedGit.subcommandArgs);

    if (
      !matchedMedium &&
      isSafePrefix &&
      gitBranchSafe &&
      !SHELL_CHAIN_RE.test(trimmed) &&
      !SAFE_ARG_DENY_RE.test(' ' + trimmed) &&
      !/\bfind\b[^\n]*(-delete|-exec|-execdir|-ok|-okdir)\b/i.test(trimmed)
    ) {
      level = 'low';
      reasons.push('命中只读/安全命令白名单');
    } else if (reasons.length === 0) {
      level = 'medium';
      reasons.push('未在只读白名单内的常规命令');
    }
  }

  const requiresApproval =
    level === 'critical' ||
    level === 'high' ||
    (level === 'medium' && !policy.autoApproveMedium) ||
    (level === 'low' && !policy.autoApproveLow);

  return {
    riskLevel: level,
    reasons,
    requiresApproval,
  };
}

const ALLOWED_ENV_KEYS = new Set([
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'TERM',
  'TMPDIR',
  'TZ',
]);

export function buildSandboxedEnv(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    UKIHASHI_GUARDED: '1',
  };
  for (const [key, val] of Object.entries(source)) {
    if (val === undefined) continue;
    if (ALLOWED_ENV_KEYS.has(key) || key.startsWith('LC_')) {
      env[key] = val;
    }
  }
  return env;
}

function killProcessTree(proc: ReturnType<typeof spawn>, signal: NodeJS.Signals): void {
  if (proc.pid && process.platform !== 'win32') {
    try {
      process.kill(-proc.pid, signal);
      return;
    } catch {
      // fall back to direct child kill
    }
  }
  try {
    proc.kill(signal);
  } catch {
    // already exited
  }
}

function buildShellExecEnv(): NodeJS.ProcessEnv {
  const env = buildSandboxedEnv();
  if (process.platform === 'win32') {
    env.SystemRoot = process.env.SystemRoot;
    env.PATH = process.env.PATH;
    return env;
  }
  const basePath = env.PATH || '';
  const parts = new Set(basePath.split(path.delimiter).filter(Boolean));
  for (const extra of ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']) {
    parts.add(extra);
  }
  env.PATH = Array.from(parts).join(path.delimiter);
  return env;
}

export function guardedShell(command: string, platform = process.platform, exists = fs.existsSync) {
  if (platform === 'win32') {
    const root = process.env.SystemRoot || 'C:\\Windows';
    return { bin: path.win32.join(root, 'System32', 'cmd.exe'), args: ['/d', '/s', '/c', command] };
  }
  return exists('/bin/zsh')
    ? { bin: '/bin/zsh', args: ['-f', '-c', command] }
    : { bin: '/bin/sh', args: ['-c', command] };
}

function runShellCommand(
  command: string,
  cwd: string,
  timeoutMs: number,
  options?: {
    signal?: AbortSignal;
    onSpawn?: (proc: ReturnType<typeof spawn>) => void;
    onExit?: () => void;
  }
): Promise<{ exitCode: number; output: string }> {
  return new Promise((resolve) => {
    const { bin, args } = guardedShell(command);
    const proc = spawn(bin, args, {
      cwd,
      env: buildShellExecEnv(),
      detached: process.platform !== 'win32',
    });
    options?.onSpawn?.(proc);
    const chunks: string[] = [];
    let totalLen = 0;
    const maxLen = 64_000;

    const append = (buf: Buffer) => {
      if (totalLen >= maxLen) return;
      const text = buf.toString('utf8');
      chunks.push(text);
      totalLen += text.length;
    };

    proc.stdout.on('data', append);
    proc.stderr.on('data', append);

    const terminate = (reason: string) => {
      killProcessTree(proc, 'SIGTERM');
      setTimeout(() => killProcessTree(proc, 'SIGKILL'), 1500);
      chunks.push(reason);
    };

    const onAbort = () => {
      terminate('\n[Ukihashi Guardrail] 命令已被中止。');
    };
    if (options?.signal?.aborted) {
      onAbort();
    } else {
      options?.signal?.addEventListener('abort', onAbort, { once: true });
    }

    const timer = setTimeout(() => {
      terminate(`\n[Ukihashi Guardrail] 命令执行超过 ${Math.round(timeoutMs / 1000)}s 已自动终止。`);
    }, timeoutMs);

    proc.on('close', (code) => {
      clearTimeout(timer);
      options?.signal?.removeEventListener('abort', onAbort);
      options?.onExit?.();
      resolve({
        exitCode: code ?? 1,
        output: chunks.join('').slice(0, maxLen),
      });
    });

    proc.on('error', (err) => {
      clearTimeout(timer);
      options?.signal?.removeEventListener('abort', onAbort);
      options?.onExit?.();
      resolve({
        exitCode: 1,
        output: `执行失败: ${err.message}`,
      });
    });
  });
}

interface PendingWaiter {
  resolve: (result: { approved: boolean; editedCommand?: string; note?: string; expired?: boolean }) => void;
}

// Codex renders its launcher as a shell string. Only peel one literal wrapper
// when the inner command has no quoting, expansion, redirects or chaining.
function codexCommand(raw: string): string {
  const match = /^\/bin\/(?:zsh|bash|sh) -l?c '([\w./@:= -]+)'$/.exec(raw.trim());
  return match?.[1] ?? raw;
}

interface PermissionContext {
  roomId: string;
  agentId: string | null;
  command: string;
  cwd: string;
  allowedWorktreePath: string | null;
}

export class ApprovalManager {
  private readonly store: UkihashiStore;
  private readonly emitEvent: (event: UkihashiEvent) => void;
  private readonly pendingWaiters = new Map<string, PendingWaiter>();
  private readonly runningProcs = new Map<string, Set<ReturnType<typeof spawn>>>();

  constructor(store: UkihashiStore, emitEvent: (event: UkihashiEvent) => void) {
    this.store = store;
    this.emitEvent = emitEvent;
  }

  private trackProc(roomId: string, proc: ReturnType<typeof spawn>): () => void {
    let set = this.runningProcs.get(roomId);
    if (!set) {
      set = new Set();
      this.runningProcs.set(roomId, set);
    }
    set.add(proc);
    return () => {
      set?.delete(proc);
      if (set && set.size === 0) {
        this.runningProcs.delete(roomId);
      }
    };
  }

  async executeWithGuardrail(params: PermissionContext & {
    changes?: import('../turn-changes').TurnChanges;
    agentName: string;
    actionType?: string;
    signal?: AbortSignal;
  }): Promise<GuardedExecResult> {
    if (this.store.getRoom(params.roomId)?.status === 'stopped') {
      throw new Error('房间已急停，不能执行命令或申请权限。');
    }
    const policy = this.store.getPolicyConfig();
    if (params.signal?.aborted) throw new Error('调用方已中止');
    const evaluation = evaluateCommandPolicy(params.command, params.cwd, params.allowedWorktreePath, policy);

    if (!evaluation.requiresApproval) {
      const record = this.store.createApproval({
        roomId: params.roomId,
        agentId: params.agentId,
        agentName: params.agentName,
        command: params.command,
        cwd: params.cwd,
        actionType: params.actionType ?? 'shell',
        riskLevel: evaluation.riskLevel,
        riskReasons: evaluation.reasons,
        status: 'executing',
      });
      this.emitEvent({ type: 'approval:created', approval: record });
      let untrack = () => {};
      const captureEdit = params.changes?.shell(params.command, params.cwd);
      const res = await runShellCommand(params.command, params.cwd, policy.commandTimeoutMs, {
        signal: params.signal,
        onSpawn: (proc) => {
          untrack = this.trackProc(params.roomId, proc);
        },
        onExit: () => untrack(),
      });
      if (res.exitCode === 0) captureEdit?.();
      const updated = this.store.updateApproval(record.id, {
        status: 'approved',
        output: res.output,
        exitCode: res.exitCode,
        resolvedAt: new Date().toISOString(),
      })!;
      this.emitEvent({ type: 'approval:updated', approval: updated });
      return {
        approved: true,
        approval: updated,
        exitCode: res.exitCode,
        output: res.output,
      };
    }

    const pending = this.store.createApproval({
      roomId: params.roomId,
      agentId: params.agentId,
      agentName: params.agentName,
      command: params.command,
      cwd: params.cwd,
      actionType: params.actionType ?? 'shell',
      riskLevel: evaluation.riskLevel,
      riskReasons: evaluation.reasons,
      status: 'pending',
    });

    if (params.agentId) {
      this.store.updateAgent(params.agentId, { status: 'waiting_approval' });
      this.emitEvent({
        type: 'agent:status',
        roomId: params.roomId,
        agentId: params.agentId,
        status: 'waiting_approval',
      });
    }

    this.emitEvent({ type: 'approval:created', approval: pending });

    const timeoutMs = policy.approvalTimeoutMs > 0 ? policy.approvalTimeoutMs : 0;
    const decision = await new Promise<{
      approved: boolean;
      editedCommand?: string;
      note?: string;
      expired?: boolean;
    }>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (d: {
        approved: boolean;
        editedCommand?: string;
        note?: string;
        expired?: boolean;
      }) => {
        if (timer) clearTimeout(timer);
        params.signal?.removeEventListener('abort', onAbort);
        this.pendingWaiters.delete(pending.id);
        resolve(d);
      };
      const onAbort = () => {
        finish({
          approved: false,
          expired: true,
          note: '调用方已断开连接，待审批命令已自动取消',
        });
      };
      if (params.signal?.aborted) {
        onAbort();
        return;
      }
      params.signal?.addEventListener('abort', onAbort, { once: true });
      this.pendingWaiters.set(pending.id, { resolve: finish });
      if (timeoutMs) {
        timer = setTimeout(() => {
          finish({
            approved: false,
            expired: true,
            note: `审批超时（${Math.round(timeoutMs / 1000)}s 未处理），已自动拒绝`,
          });
        }, timeoutMs);
      }
    });

    if (params.agentId) {
      const currentAgent = this.store.getAgent(params.agentId);
      const nextStatus = decision.approved ? 'working' : 'idle';
      if (currentAgent && currentAgent.status === 'waiting_approval') {
        this.store.updateAgent(params.agentId, { status: nextStatus });
        this.emitEvent({
          type: 'agent:status',
          roomId: params.roomId,
          agentId: params.agentId,
          status: nextStatus,
        });
      }
    }

    if (!decision.approved) {
      const updated = this.store.updateApproval(pending.id, {
        status: decision.expired ? 'expired' : 'rejected',
        decisionNote: decision.note ?? '用户拒绝执行该命令',
        resolvedAt: new Date().toISOString(),
      })!;
      this.emitEvent({ type: 'approval:updated', approval: updated });
      return {
        approved: false,
        approval: updated,
        exitCode: null,
        output: '',
        reason: updated.decisionNote ?? '被人工审批护栏拒绝',
      };
    }

    const commandToRun = decision.editedCommand?.trim() || params.command;
    const executing = this.store.updateApproval(pending.id, {
      command: commandToRun,
      status: 'executing',
      decisionNote: decision.note ?? null,
    });
    if (executing) {
      this.emitEvent({ type: 'approval:updated', approval: executing });
    }

    let untrack = () => {};
    const captureEdit = params.changes?.shell(commandToRun, params.cwd);
    const execRes = await runShellCommand(commandToRun, params.cwd, policy.commandTimeoutMs, {
      signal: params.signal,
      onSpawn: (proc) => {
        untrack = this.trackProc(params.roomId, proc);
      },
      onExit: () => untrack(),
    });
    if (execRes.exitCode === 0) captureEdit?.();
    const updated = this.store.updateApproval(pending.id, {
      command: commandToRun,
      status: 'approved',
      decisionNote: decision.note ?? null,
      output: execRes.output,
      exitCode: execRes.exitCode,
      resolvedAt: new Date().toISOString(),
    })!;
    this.emitEvent({ type: 'approval:updated', approval: updated });

    return {
      approved: true,
      approval: updated,
      exitCode: execRes.exitCode,
      output: execRes.output,
    };
  }

  // Native agents already decided to ask. Risk labels are informational only.
  async requestPermissionDecision(params: PermissionContext & {
    agentName: string;
    signal?: AbortSignal;
  }): Promise<{ approved: boolean; approval: ApprovalRequest; reason?: string }> {
    if (this.store.getRoom(params.roomId)?.status === 'stopped') {
      throw new Error('房间已急停，不能执行命令或申请权限。');
    }
    const policy = this.store.getPolicyConfig();
    if (params.signal?.aborted) throw new Error('调用方已中止');
    const evaluation = evaluateCommandPolicy(codexCommand(params.command), params.cwd, params.allowedWorktreePath, policy);
    const pending = this.store.createApproval({
      roomId: params.roomId,
      agentId: params.agentId,
      agentName: params.agentName,
      command: params.command,
      cwd: params.cwd,
      actionType: 'acp_tool',
      riskLevel: evaluation.riskLevel,
      riskReasons: evaluation.reasons,
      status: 'pending',
    });

    if (params.agentId) {
      this.store.updateAgent(params.agentId, { status: 'waiting_approval' });
      this.emitEvent({
        type: 'agent:status',
        roomId: params.roomId,
        agentId: params.agentId,
        status: 'waiting_approval',
      });
    }

    this.emitEvent({ type: 'approval:created', approval: pending });

    const decision = await new Promise<{
      approved: boolean;
      editedCommand?: string;
      note?: string;
      expired?: boolean;
    }>((resolve) => {
      const finish = (d: {
        approved: boolean;
        editedCommand?: string;
        note?: string;
        expired?: boolean;
      }) => {
        params.signal?.removeEventListener('abort', onAbort);
        this.pendingWaiters.delete(pending.id);
        resolve(d);
      };
      const onAbort = () => {
        finish({
          approved: false,
          expired: true,
          note: '调用方已中止，审批自动取消',
        });
      };
      if (params.signal?.aborted) {
        onAbort();
        return;
      }
      params.signal?.addEventListener('abort', onAbort, { once: true });
      this.pendingWaiters.set(pending.id, { resolve: finish });
    });

    if (params.agentId) {
      const currentAgent = this.store.getAgent(params.agentId);
      const nextStatus = decision.approved ? 'working' : 'idle';
      if (currentAgent && currentAgent.status === 'waiting_approval') {
        this.store.updateAgent(params.agentId, { status: nextStatus });
        this.emitEvent({
          type: 'agent:status',
          roomId: params.roomId,
          agentId: params.agentId,
          status: nextStatus,
        });
      }
    }

    const finalStatus = decision.approved ? 'approved' : (decision.expired ? 'expired' : 'rejected');
    const updated = this.store.updateApproval(pending.id, {
      status: finalStatus,
      decisionNote: decision.note ?? (decision.approved ? '已允许本次原生请求' : '已拒绝本次原生请求'),
      resolvedAt: new Date().toISOString(),
    })!;
    this.emitEvent({ type: 'approval:updated', approval: updated });

    return {
      approved: decision.approved,
      approval: updated,
      reason: decision.approved ? undefined : (updated.decisionNote ?? '被拒绝'),
    };
  }

  resolveApproval(
    approvalId: string,
    decision: 'approved' | 'rejected',
    options?: { note?: string; editedCommand?: string }
  ): ApprovalRequest | null {
    const existing = this.store.getApproval(approvalId);
    if (!existing) return null;

    const waiter = this.pendingWaiters.get(approvalId);
    if (waiter) {
      this.pendingWaiters.delete(approvalId);
      const nextStatus = decision === 'approved' ? 'executing' : 'rejected';
      const immediate = this.store.updateApproval(approvalId, {
        command: existing.actionType === 'acp_tool' ? existing.command : options?.editedCommand?.trim() || existing.command,
        status: nextStatus,
        decisionNote: options?.note ?? (decision === 'rejected' ? '用户拒绝执行该命令' : null),
        resolvedAt: decision === 'rejected' ? new Date().toISOString() : null,
      });
      if (immediate) {
        this.emitEvent({ type: 'approval:updated', approval: immediate });
      }
      waiter.resolve({
        approved: decision === 'approved',
        note: options?.note,
        editedCommand: options?.editedCommand,
      });
      return immediate ?? this.store.getApproval(approvalId);
    }

    // First-decision-wins: never overwrite an already-resolved approval from a racing caller.
    if (existing.status !== 'pending') {
      return existing;
    }

    const updated = this.store.updateApproval(approvalId, {
      status: decision,
      decisionNote: options?.note ?? null,
      resolvedAt: new Date().toISOString(),
    });
    if (updated) {
      this.emitEvent({ type: 'approval:updated', approval: updated });
    }
    return updated;
  }

  /**
   * Orca-inspired coordinator proxy approval with first-decision-wins semantics:
   * - Requires `orchestration.allowCoordinatorApprove` to be enabled (human still sees the card)
   * - Requires an explicit `reason`
   * - Forbids self-approval (`coordinatorName === approval.agentName`)
   * - Forbids coordinator approving `critical` commands (rejecting is always allowed)
   */
  resolveApprovalByCoordinator(params: {
    roomId: string;
    approvalId: string;
    coordinatorName: string;
    decision: 'approved' | 'rejected';
    reason: string;
  }): {
    ok: boolean;
    alreadyResolved?: boolean;
    approval: ApprovalRequest | null;
    error?: string;
  } {
    const settings = this.store.getAppSettings();
    if (!settings.orchestration?.allowCoordinatorApprove) {
      return {
        ok: false,
        approval: null,
        error: '未开启「允许主控代批队员权限」（可在「设置 → 编排」中开启）',
      };
    }

    const reason = params.reason.trim();
    if (!reason) {
      return {
        ok: false,
        approval: null,
        error: '主控代批必须填写说明原因 (reason)',
      };
    }

    const existing = this.store.getApproval(params.approvalId);
    if (!existing || existing.roomId !== params.roomId) {
      return {
        ok: false,
        approval: null,
        error: `找不到待审批记录: ${params.approvalId}`,
      };
    }

    if (existing.status !== 'pending') {
      return {
        ok: false,
        alreadyResolved: true,
        approval: existing,
        error: `该审批已处理（当前状态：${existing.status}），以最先给出的决定为准`,
      };
    }

    if (existing.actionType === 'acp_tool') {
      return { ok: false, approval: existing, error: '原生确认请求需由用户处理。' };
    }

    const coordinator = this.store.findAgentByName(params.roomId, params.coordinatorName);
    const room = this.store.getRoom(params.roomId);
    const requester = existing.agentId ? this.store.getAgent(existing.agentId) : null;
    if (!coordinator || room?.mode !== 'coordinator' ||
        (room.leadAgentId ? room.leadAgentId !== coordinator.id : coordinator.role !== 'lead') ||
        requester?.roomId !== room.id) {
      return { ok: false, approval: existing, error: '安全护栏拦截：代批双方必须为本房间的主控和已注册成员' };
    }
    if (requester.id === coordinator.id ||
        existing.agentName.trim().toLowerCase() === params.coordinatorName.trim().toLowerCase()) {
      return {
        ok: false,
        approval: existing,
        error: '安全护栏拦截：主控不能代批自己发起的命令请求',
      };
    }

    if (params.decision === 'approved' && existing.riskLevel === 'critical') {
      return {
        ok: false,
        approval: existing,
        error: '安全护栏拦截：CRITICAL 极高危命令仅允许人类手动批准（主控可执行拒绝）',
      };
    }

    const verb = params.decision === 'approved' ? '允许' : '拒绝';
    const note = `[主控 ${params.coordinatorName.trim()} 代批${verb}] ${reason}`;
    const resolved = this.resolveApproval(params.approvalId, params.decision, { note });
    return {
      ok: true,
      approval: resolved,
    };
  }

  expireOrphanedApprovals(reason = '应用重启前未处理的审批已失效'): number {
    let count = 0;
    const now = new Date().toISOString();
    for (const room of this.store.listRooms()) {
      for (const appr of this.store.listApprovals(room.id)) {
        if ((appr.status !== 'pending' && appr.status !== 'executing') || this.pendingWaiters.has(appr.id)) {
          continue;
        }
        const updated = this.store.updateApproval(appr.id, {
          status: 'expired',
          decisionNote: reason,
          resolvedAt: now,
        });
        if (updated) {
          this.emitEvent({ type: 'approval:updated', approval: updated });
          count += 1;
        }
      }
    }
    return count;
  }

  cancelPending(roomId: string, reason: string, agentId?: string): void {
    const approvals = this.store.listApprovals(roomId);
    for (const appr of approvals) {
      if (appr.status !== 'pending' || (agentId && appr.agentId !== agentId)) continue;
      const waiter = this.pendingWaiters.get(appr.id);
      if (waiter) {
        this.pendingWaiters.delete(appr.id);
        waiter.resolve({ approved: false, note: reason });
      } else {
        const updated = this.store.updateApproval(appr.id, {
          status: 'expired',
          decisionNote: reason,
          resolvedAt: new Date().toISOString(),
        });
        if (updated) {
          this.emitEvent({ type: 'approval:updated', approval: updated });
        }
      }
    }

  }

  cancelAllForRoom(roomId: string, reason = '房间已触发急停，待审批请求已自动取消'): void {
    this.cancelPending(roomId, reason);
    const procs = this.runningProcs.get(roomId);
    if (procs) {
      for (const proc of procs) {
        killProcessTree(proc, 'SIGTERM');
        setTimeout(() => killProcessTree(proc, 'SIGKILL'), 1000);
      }
      this.runningProcs.delete(roomId);
    }
  }
}
