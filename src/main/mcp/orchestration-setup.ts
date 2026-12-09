import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  McpClientConfigStatus,
  OrchestrationClientCoverage,
  OrchestrationClientOverallStatus,
  OrchestrationCoverageSummary,
  OrchestrationInstallItemResult,
} from '../../shared/types';
import {
  getStableMcpPaths,
  inspectAllMcpClients,
  inspectAntigravityMcpStatus,
  installAntigravityMcpConfig,
  installMcpClientConfig,
  MCP_CLIENT_REGISTRY,
  syncStableMcpBridge,
} from './config-installer';
import {
  HOOK_CLIENT_REGISTRY,
  inspectAllHookClients,
  installHookClient,
  syncStableHookProbe,
} from './hook-installer';
import { isStopHookDeliveryAllowed } from './hook-queue';

const HOOK_ONLY_DETECT_PATHS: Record<string, (homeDir: string) => string[]> = {
  devin: (home) => [path.join(home, '.config', 'devin')],
};

function computeOverallStatus(
  mcpStatus: McpClientConfigStatus | null,
  hookStatus: McpClientConfigStatus | null
): OrchestrationClientOverallStatus {
  const statuses = [mcpStatus, hookStatus].filter(
    (s): s is McpClientConfigStatus => s !== null
  );
  if (statuses.length === 0) return 'missing';
  if (statuses.every((s) => s === 'configured')) return 'ready';
  if (statuses.every((s) => s === 'missing')) return 'missing';
  if (statuses.every((s) => s !== 'missing') && statuses.some((s) => s === 'outdated')) {
    return 'outdated';
  }
  return 'partial';
}

function pathExistsSafe(p: string): boolean {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

/**
 * Produces a unified orchestration coverage view merging MCP bridge configs and native
 * lifecycle Hook probes across all supported GUI & CLI agent clients.
 */
export function inspectOrchestrationCoverage(params: {
  stableBridgePath: string;
  localToken: string;
  homeDir?: string;
}): OrchestrationCoverageSummary {
  const homeDir = params.homeDir ?? os.homedir();
  const mcpList = inspectAllMcpClients({
    stableBridgePath: params.stableBridgePath,
    localToken: params.localToken,
    homeDir,
  });
  const hookList = inspectAllHookClients(homeDir);

  const mcpById = new Map(mcpList.map((m) => [m.id, m]));
  const hookById = new Map(hookList.map((h) => [h.id, h]));

  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const spec of MCP_CLIENT_REGISTRY) {
    if (!seen.has(spec.id)) {
      seen.add(spec.id);
      orderedIds.push(spec.id);
    }
  }
  for (const spec of HOOK_CLIENT_REGISTRY) {
    if (!seen.has(spec.id)) {
      seen.add(spec.id);
      orderedIds.push(spec.id);
    }
  }

  const stablePaths = getStableMcpPaths(homeDir);
  const allClients: OrchestrationClientCoverage[] = orderedIds.map((id) => {
    const mcp = mcpById.get(id) ?? null;
    const hook = hookById.get(id) ?? null;
    let mcpStatus = mcp ? mcp.status : null;
    if (
      id === 'antigravity' &&
      mcpStatus === 'configured' &&
      pathExistsSafe(stablePaths.legacyAntigravityConfigPath)
    ) {
      const legacyStatus = inspectAntigravityMcpStatus({
        configPath: stablePaths.legacyAntigravityConfigPath,
        stableBridgePath: params.stableBridgePath,
        localToken: params.localToken,
      });
      if (legacyStatus !== 'configured') {
        mcpStatus = 'outdated';
      }
    }
    const hookStatus = hook ? hook.status : null;
    const extraDetect = HOOK_ONLY_DETECT_PATHS[id]?.(homeDir) ?? [];
    const detected = Boolean(
      mcp?.detected ||
        (hook && hook.status !== 'missing') ||
        extraDetect.some(pathExistsSafe)
    );

    return {
      id,
      label: mcp?.label ?? hook?.label ?? id,
      detected,
      supportsMcp: mcp !== null,
      supportsHook: hook !== null,
      mcpStatus,
      hookStatus,
      mcpConfigPath: mcp?.configPath ?? null,
      hookConfigPath: hook?.configPath ?? null,
      overallStatus: computeOverallStatus(mcpStatus, hookStatus),
      stopHookDelivery: isStopHookDeliveryAllowed(id),
    };
  });

  // Keep curated order within detected and undetected groups, placing detected first.
  const clients = [
    ...allClients.filter((c) => c.detected),
    ...allClients.filter((c) => !c.detected),
  ];

  const detectedClients = clients.filter((c) => c.detected);
  const detectedCount = detectedClients.length;
  const readyCount = detectedClients.filter((c) => c.overallStatus === 'ready').length;
  const needsActionCount = detectedCount - readyCount;

  let overallStatus: OrchestrationCoverageSummary['overallStatus'];
  if (detectedCount === 0) {
    overallStatus = 'none_detected';
  } else if (readyCount === detectedCount) {
    overallStatus = 'ready';
  } else if (detectedClients.every((c) => c.overallStatus === 'missing')) {
    overallStatus = 'missing';
  } else {
    overallStatus = 'partial';
  }

  return {
    clients,
    detectedCount,
    readyCount,
    needsActionCount,
    overallStatus,
  };
}

export interface InstallOrchestrationBundleParams {
  clientIds?: string[];
  includeMcp?: boolean;
  includeHook?: boolean;
  force?: boolean;
  sourceMcpScriptPath: string;
  sourceHookScriptPath: string;
  port: number;
  token: string;
  homeDir?: string;
}

export interface InstallOrchestrationBundleOutput {
  ok: boolean;
  message: string;
  installedCount: number;
  skippedCount: number;
  failedCount: number;
  results: OrchestrationInstallItemResult[];
  coverage: OrchestrationCoverageSummary;
}

/**
 * Installs or upgrades Ukihashi MCP bridge + native Hook probe for the requested clients
 * (or all detected clients that are missing/outdated when `clientIds` is omitted).
 * Errors are isolated per client so one malformed config never blocks the rest.
 */
export function installOrchestrationBundle(
  params: InstallOrchestrationBundleParams
): InstallOrchestrationBundleOutput {
  const homeDir = params.homeDir ?? os.homedir();
  const includeMcp = params.includeMcp !== false;
  const includeHook = params.includeHook !== false;
  const force = Boolean(params.force);

  const synced = syncStableMcpBridge(
    params.sourceMcpScriptPath,
    { port: params.port, token: params.token },
    homeDir
  );
  if (includeHook) {
    syncStableHookProbe(params.sourceHookScriptPath, homeDir);
  }

  const before = inspectOrchestrationCoverage({
    stableBridgePath: synced.stableBridgePath,
    localToken: params.token,
    homeDir,
  });
  const byId = new Map(before.clients.map((c) => [c.id, c]));

  const explicitIds = Array.isArray(params.clientIds)
    ? Array.from(new Set(params.clientIds.map((id) => id.trim()).filter(Boolean)))
    : [];

  const targets: OrchestrationClientCoverage[] =
    explicitIds.length > 0
      ? explicitIds.map((id) => byId.get(id)).filter((c): c is OrchestrationClientCoverage => Boolean(c))
      : before.clients.filter((c) => c.detected && (force || c.overallStatus !== 'ready'));

  const results: OrchestrationInstallItemResult[] = [];
  const installedLabels: string[] = [];
  const backedUpFiles = new Set<string>();
  let installedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  // Report unknown explicit client IDs transparently.
  for (const id of explicitIds) {
    if (!byId.has(id)) {
      failedCount += 1;
      results.push({
        clientId: id,
        label: id,
        ok: false,
        mcp: { ok: false, message: `未知客户端：${id}` },
      });
    }
  }

  const stablePaths = getStableMcpPaths(homeDir);

  for (const target of targets) {
    const item: OrchestrationInstallItemResult = {
      clientId: target.id,
      label: target.label,
      ok: true,
    };
    let didWrite = false;

    if (includeMcp && target.supportsMcp) {
      const legacyAgyPath =
        target.id === 'antigravity' ? stablePaths.legacyAntigravityConfigPath : null;
      const legacyAgyExists = Boolean(legacyAgyPath && pathExistsSafe(legacyAgyPath));
      const primaryAgyStatus =
        target.id === 'antigravity'
          ? inspectAntigravityMcpStatus({
              configPath: stablePaths.antigravityConfigPath,
              stableBridgePath: synced.stableBridgePath,
              localToken: params.token,
            })
          : target.mcpStatus;
      const legacyAgyNeedsSync = Boolean(
        legacyAgyExists &&
          legacyAgyPath &&
          (force ||
            inspectAntigravityMcpStatus({
              configPath: legacyAgyPath,
              stableBridgePath: synced.stableBridgePath,
              localToken: params.token,
            }) !== 'configured')
      );
      const primaryNeedsWrite = Boolean(force || primaryAgyStatus !== 'configured');

      if (!primaryNeedsWrite && !legacyAgyNeedsSync) {
        item.mcp = { ok: true, skipped: true, message: 'MCP 已是最新' };
      } else {
        try {
          let primaryOk = true;
          let primaryUpgraded = false;
          let primaryMessage = '';
          let primaryWritten = false;

          if (primaryNeedsWrite) {
            const resolvedMcpPath = target.mcpConfigPath ? path.resolve(target.mcpConfigPath) : null;
            const mcpRes = installMcpClientConfig({
              clientId: target.id,
              scriptPath: synced.stableBridgePath,
              port: params.port,
              token: params.token,
              homeDir,
              skipBackup: Boolean(resolvedMcpPath && backedUpFiles.has(resolvedMcpPath)),
            });
            primaryOk = mcpRes.ok;
            primaryUpgraded = mcpRes.upgraded;
            primaryMessage = mcpRes.message;
            if (mcpRes.ok) {
              didWrite = true;
              primaryWritten = true;
              if (resolvedMcpPath) backedUpFiles.add(resolvedMcpPath);
            }
          }

          if (primaryOk && legacyAgyNeedsSync && legacyAgyPath) {
            const resolvedLegacyPath = path.resolve(legacyAgyPath);
            const legacyRes = installAntigravityMcpConfig({
              configPath: legacyAgyPath,
              scriptPath: synced.stableBridgePath,
              port: params.port,
              token: params.token,
              skipBackup: backedUpFiles.has(resolvedLegacyPath),
            });
            if (legacyRes.ok) {
              didWrite = true;
              backedUpFiles.add(resolvedLegacyPath);
              item.mcp = {
                ok: true,
                upgraded: primaryWritten ? primaryUpgraded : legacyRes.upgraded,
                message: primaryWritten
                  ? primaryMessage
                  : `已同步旧版配置：${legacyRes.message}`,
              };
            } else {
              item.ok = false;
              item.mcp = {
                ok: false,
                upgraded: primaryUpgraded,
                message: primaryWritten
                  ? `主配置已更新，但旧版配置同步失败：${legacyRes.message}`
                  : `旧版配置同步失败：${legacyRes.message}`,
              };
            }
          } else {
            item.mcp = {
              ok: primaryOk,
              upgraded: primaryUpgraded,
              message: primaryMessage,
            };
            if (!primaryOk) {
              item.ok = false;
            }
          }
        } catch (err) {
          item.ok = false;
          item.mcp = { ok: false, message: (err as Error).message };
        }
      }
    }

    if (includeHook && target.supportsHook) {
      const sharesFailedMcpFile =
        Boolean(target.mcpConfigPath && target.hookConfigPath) &&
        path.resolve(target.mcpConfigPath!) === path.resolve(target.hookConfigPath!) &&
        item.mcp?.ok === false;

      if (sharesFailedMcpFile) {
        item.hook = { ok: false, skipped: true, message: '因同一配置文件解析失败，已跳过 Hook 写入' };
      } else if (!force && target.hookStatus === 'configured') {
        item.hook = { ok: true, skipped: true, message: 'Hook 已是最新' };
      } else {
        try {
          const resolvedHookPath = target.hookConfigPath ? path.resolve(target.hookConfigPath) : null;
          const hookRes = installHookClient(target.id, homeDir, {
            skipBackup: Boolean(resolvedHookPath && backedUpFiles.has(resolvedHookPath)),
          });
          item.hook = { ok: hookRes.ok, message: hookRes.message };
          if (hookRes.ok) {
            didWrite = true;
            if (resolvedHookPath) backedUpFiles.add(resolvedHookPath);
          } else {
            item.ok = false;
          }
        } catch (err) {
          item.ok = false;
          item.hook = { ok: false, message: (err as Error).message };
        }
      }
    }

    if (!item.ok) {
      failedCount += 1;
    } else if (didWrite) {
      installedCount += 1;
      installedLabels.push(item.label);
    } else {
      skippedCount += 1;
    }
    results.push(item);
  }

  const coverage = inspectOrchestrationCoverage({
    stableBridgePath: synced.stableBridgePath,
    localToken: params.token,
    homeDir,
  });

  let message: string;
  if (explicitIds.length === 0 && targets.length === 0) {
    message =
      coverage.detectedCount === 0
        ? '未检测到已安装的客户端，可在下方展开全部手动安装'
        : '所有已检测客户端均已就绪';
  } else if (failedCount === 0 && installedCount > 0) {
    if (installedCount === 1) {
      message = `已为 ${installedLabels[0] ?? '客户端'} 完成编排安装`;
    } else {
      message = `已为 ${installedCount} 个客户端完成编排安装`;
    }
  } else if (failedCount === 0 && installedCount === 0) {
    message = '所选客户端均已是最新状态';
  } else {
    const failedLabels = results
      .filter((r) => !r.ok)
      .map((r) => r.label)
      .join('、');
    message =
      installedCount > 0
        ? `已安装 ${installedCount} 个，${failedCount} 个失败（${failedLabels}）`
        : `安装失败（${failedLabels}）`;
  }

  return {
    ok: failedCount === 0,
    message,
    installedCount,
    skippedCount,
    failedCount,
    results,
    coverage,
  };
}
