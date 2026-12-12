import type { AgentProfile } from './types';

export interface ExtractMentionsOptions {
  /** Optional author name to exclude from extracted mentions (prevents self-mentions). */
  excludeAuthor?: string | null;
}

/**
 * Strips Markdown fenced code blocks (``` / ~~~ of 3+ characters, including nested fences
 * and optional blockquote/list prefixes) and CommonMark inline code spans (`...`, ``...``)
 * so `@name` examples inside code or logs never trigger mentions or wakeups.
 */
export function stripMarkdownCodeForMentions(body: string): string {
  if (!body) return '';
  if (!body.includes('`') && !body.includes('~')) return body;

  const lines = body.split(/\r?\n/);
  const outsideFenceLines: string[] = [];
  let activeFenceChar: '`' | '~' | null = null;
  let activeFenceLen = 0;

  for (const line of lines) {
    // Allow optional blockquote / list markers and leading indentation before fences
    const trimmedForFence = line.replace(/^(?:[ \t]*(?:>|[-*+]|\d+[.)])[ \t]?)*[ \t]*/, '');
    if (activeFenceChar === null) {
      const openMatch = /^(`{3,}|~{3,})(.*)$/.exec(trimmedForFence);
      if (openMatch) {
        const fence = openMatch[1];
        const info = openMatch[2] ?? '';
        // CommonMark: backtick fence info strings cannot contain backticks
        // (e.g. ```inline code``` on a single line is an inline code span, not a fenced block)
        if (fence[0] === '~' || !info.includes('`')) {
          activeFenceChar = fence[0] as '`' | '~';
          activeFenceLen = fence.length;
          outsideFenceLines.push(' ');
          continue;
        }
      }
      outsideFenceLines.push(line);
    } else {
      const closeRe = new RegExp(`^${activeFenceChar}{${activeFenceLen},}[ \\t]*$`);
      if (closeRe.test(trimmedForFence)) {
        activeFenceChar = null;
        activeFenceLen = 0;
      }
      outsideFenceLines.push(' ');
    }
  }

  const withoutFences = outsideFenceLines.join('\n');
  if (!withoutFences.includes('`')) return withoutFences;

  // Strip CommonMark inline code spans: opening run of N backticks matched by an exact run of N backticks.
  let out = '';
  let i = 0;
  const len = withoutFences.length;
  while (i < len) {
    if (withoutFences[i] !== '`') {
      out += withoutFences[i];
      i += 1;
      continue;
    }
    let openEnd = i;
    while (openEnd < len && withoutFences[openEnd] === '`') {
      openEnd += 1;
    }
    const tickCount = openEnd - i;

    let search = openEnd;
    let closeStart = -1;
    while (search < len) {
      if (withoutFences[search] !== '`') {
        search += 1;
        continue;
      }
      let runEnd = search;
      while (runEnd < len && withoutFences[runEnd] === '`') {
        runEnd += 1;
      }
      if (runEnd - search === tickCount) {
        closeStart = search;
        break;
      }
      search = runEnd;
    }

    if (closeStart !== -1) {
      out += ' ';
      i = closeStart + tickCount;
    } else {
      // Unclosed backtick run is literal text per CommonMark
      out += withoutFences.slice(i, openEnd);
      i = openEnd;
    }
  }

  return out;
}

const KNOWN_AGENT_ALIASES: Record<string, string[]> = {
  dsh: ['deepseek harness', 'deepseek'],
  agy: ['antigravity'],
};

function getAgentShortAliases(agent: AgentProfile, allAgents: AgentProfile[]): string[] {
  const nameLow = agent.name.trim().toLowerCase();
  const candidates = new Set<string>();

  const tokens = nameLow.split(/[\s_-]+/).filter(Boolean);
  if (tokens.length > 1 && tokens[0] && tokens[0].length >= 3) {
    candidates.add(tokens[0]);
  }
  for (const [alias, prefixes] of Object.entries(KNOWN_AGENT_ALIASES)) {
    if (prefixes.some((p) => nameLow === p || nameLow.startsWith(`${p} `))) {
      candidates.add(alias);
    }
  }

  // Keep only aliases that uniquely map to THIS agent (no exact collision, no duplicate candidate across agents)
  const unique: string[] = [];
  for (const cand of candidates) {
    if (allAgents.some((other) => other.name.trim().toLowerCase() === cand)) continue;
    const matchCount = allAgents.filter((other) => {
      const otherLow = other.name.trim().toLowerCase();
      if (
        otherLow.startsWith(`${cand} `) ||
        otherLow.startsWith(`${cand}-`) ||
        otherLow.startsWith(`${cand}_`)
      ) {
        return true;
      }
      const otherFirst = otherLow.split(/[\s_-]+/)[0] || '';
      if (cand.length >= 3 && otherFirst === cand) return true;
      const aliasPrefixes = KNOWN_AGENT_ALIASES[cand];
      if (aliasPrefixes && aliasPrefixes.some((p) => otherLow === p || otherLow.startsWith(`${p} `))) {
        return true;
      }
      return false;
    }).length;
    if (matchCount === 1) {
      unique.push(cand);
    }
  }
  return unique;
}

/**
 * Resolves a member name or unambiguous short alias (e.g. `DeepSeek` / `dsh` -> `DeepSeek Harness`)
 * against the room's registered agents. Exact case-insensitive match always takes precedence;
 * returns `agent: null` with `ambiguousMatches` when multiple agents share the same prefix.
 */
export function resolveAgentByNameOrAlias(
  agents: AgentProfile[],
  rawName: string
): { agent: AgentProfile | null; ambiguousMatches: AgentProfile[] } {
  const needle = rawName.trim().replace(/^@+/, '').trim();
  if (!needle) return { agent: null, ambiguousMatches: [] };
  const low = needle.toLowerCase();

  const exact = agents.find((a) => a.name.trim().toLowerCase() === low);
  if (exact) return { agent: exact, ambiguousMatches: [] };

  if (low.length < 2) return { agent: null, ambiguousMatches: [] };

  const aliasTargets = KNOWN_AGENT_ALIASES[low];
  const matches = agents.filter((a) => {
    const nameLow = a.name.trim().toLowerCase();
    if (aliasTargets && aliasTargets.some((t) => nameLow === t || nameLow.startsWith(`${t} `))) {
      return true;
    }
    if (
      nameLow.startsWith(`${low} `) ||
      nameLow.startsWith(`${low}-`) ||
      nameLow.startsWith(`${low}_`)
    ) {
      return true;
    }
    const firstToken = nameLow.split(/[\s_-]+/)[0] || '';
    if (low.length >= 3 && firstToken === low) {
      return true;
    }
    return false;
  });

  if (matches.length === 1) {
    return { agent: matches[0], ambiguousMatches: [] };
  }
  return { agent: null, ambiguousMatches: matches };
}

export function extractMentions(
  body: string,
  agents: AgentProfile[],
  options?: ExtractMentionsOptions
): string[] {
  const cleaned = stripMarkdownCodeForMentions(body);
  const excludedLow = options?.excludeAuthor?.trim().toLowerCase() || '';
  const found: string[] = [];
  const seen = new Set<string>();

  const matchesTerm = (term: string): boolean => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(
      `(^|[\\s(（【"'：:*_~]|\\b)@${escaped}(?=$|[\\s,，。.!！?？)）】"':：*_~])`,
      'gi'
    );
    // A mention of "@Codex 2" belongs only to the longest matching member.
    for (const match of cleaned.matchAll(re)) {
      const start = match.index! + match[1].length + 1;
      const longer = agents.some(({ name }) => {
        if (name.length <= term.length) return false;
        const end = start + name.length;
        return (
          cleaned.slice(start, end).toLowerCase() === name.toLowerCase() &&
          (end === cleaned.length || /[\s,，。.!！?？)）】"':：*_~]/.test(cleaned[end]))
        );
      });
      if (!longer) return true;
    }
    return false;
  };

  for (const agent of agents) {
    if (excludedLow && agent.name.trim().toLowerCase() === excludedLow) {
      continue;
    }
    if (matchesTerm(agent.name)) {
      found.push(agent.name);
      seen.add(agent.name.toLowerCase());
    }
  }

  for (const agent of agents) {
    if (excludedLow && agent.name.trim().toLowerCase() === excludedLow) {
      continue;
    }
    if (seen.has(agent.name.toLowerCase())) continue;
    const aliases = getAgentShortAliases(agent, agents);
    if (aliases.some((alias) => matchesTerm(alias))) {
      found.push(agent.name);
      seen.add(agent.name.toLowerCase());
    }
  }

  return found;
}
