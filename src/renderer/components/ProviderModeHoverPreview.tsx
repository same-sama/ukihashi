import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AppWindow, KeyRound, Play, Terminal, X } from 'lucide-react';
import { useT } from '../i18n';
import { creationMessages } from '../i18n/messages/creation';

export type ProviderDemoMode = 'cli' | 'mcp' | 'api';

export const PROVIDER_GUIDE_SEEN_KEY = 'ukihashi:provider-mode-guide-seen';

export function readProviderGuideSeen(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(PROVIDER_GUIDE_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markProviderGuideSeen(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PROVIDER_GUIDE_SEEN_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}

/** Crisp macOS-style miniature mouse pointer arrow rendered inside SVG demos */
const MiniCursor: React.FC<{ className: string }> = ({ className }) => (
  <g className={className} style={{ pointerEvents: 'none' }}>
    <path
      d="M 0 0 L 0 11.5 L 2.9 8.9 L 5.1 13.2 L 6.9 12.2 L 4.7 8 L 8.5 8 Z"
      fill="var(--ag-text)"
      stroke="var(--ag-canvas)"
      strokeWidth={1.15}
      strokeLinejoin="round"
    />
  </g>
);

/**
 * Mode 1: Managed CLI — auto-detect local CLI -> click Add -> silently spawns & replies locally.
 */
const CliOperationDemo: React.FC = () => {
  const { t } = useT(creationMessages);
  const uid = React.useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 280 148"
      className="block h-[148px] w-[280px] select-none"
      role="img"
      aria-label={t('providerDemo.cliHeader')}
    >
      <defs>
        <pattern id={`${uid}-grid`} width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="0.7" fill="var(--ag-text)" opacity="0.08" />
        </pattern>
        <clipPath id={`${uid}-cmd-clip`}>
          <rect x="158" y="37" width="96" height="18" className="ukihashi-demo-cli-cmd-reveal" />
        </clipPath>
      </defs>

      <rect width="280" height="148" rx="9" fill="var(--ag-surface)" />
      <rect width="280" height="148" rx="9" fill={`url(#${uid}-grid)`} />

      {/* Bridge wire between local picker and managed room */}
      <line
        x1="133"
        y1="56"
        x2="147"
        y2="56"
        stroke="var(--ag-border-strong)"
        strokeWidth="1.2"
        strokeDasharray="2.5 2"
      />
      <circle cx="133" cy="56" r="2.6" fill="#10b981" className="ukihashi-demo-cli-packet" />

      {/* Left Mini Panel: Local CLI Discovery & Picker */}
      <g>
        <rect
          x="10"
          y="12"
          width="123"
          height="124"
          rx="8"
          fill="var(--ag-canvas)"
          stroke="var(--ag-border-strong)"
          strokeWidth="1"
        />
        {/* Header bar */}
        <line x1="10" y1="30" x2="133" y2="30" stroke="var(--ag-border)" strokeWidth="1" />
        <circle cx="19" cy="21" r="2.6" fill="#10b981" className="ukihashi-demo-pulse-dot" />
        <text
          x="26"
          y="23.8"
          fill="var(--ag-text-secondary)"
          fontSize="7.4"
          fontWeight="600"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          {t('providerDemo.cliDetected')}
        </text>

        {/* Row 1: Claude CLI (targeted & clicked) */}
        <g>
          <rect
            x="16"
            y="38"
            width="111"
            height="34"
            rx="6"
            fill="var(--ag-surface)"
            stroke="var(--ag-border)"
            strokeWidth="1"
          />
          <rect
            x="16"
            y="38"
            width="111"
            height="34"
            rx="6"
            fill="none"
            stroke="#10b981"
            strokeWidth="1.2"
            className="ukihashi-demo-cli-row-active"
          />
          <circle cx="26" cy="55" r="5.5" fill="#d97706" opacity="0.16" />
          <circle cx="26" cy="55" r="2.5" fill="#d97706" />
          <text
            x="35"
            y="53"
            fill="var(--ag-text)"
            fontSize="8.2"
            fontWeight="650"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            Claude
          </text>
          <text
            x="35"
            y="63"
            fill="var(--ag-text-muted)"
            fontSize="6.4"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            CLI · ready
          </text>

          {/* Add button -> flips to Managed badge */}
          <g className="ukihashi-demo-cli-btn-idle">
            <rect
              x="92"
              y="47"
              width="30"
              height="16"
              rx="4.5"
              fill="var(--ag-primary-bg)"
            />
            <text
              x="107"
              y="57.4"
              textAnchor="middle"
              fill="var(--ag-primary-text)"
              fontSize="6.6"
              fontWeight="650"
              fontFamily="system-ui, -apple-system, sans-serif"
            >
              + {t('providerDemo.cliAdd')}
            </text>
          </g>
          <g className="ukihashi-demo-cli-btn-done">
            <rect x="88" y="47" width="34" height="16" rx="4.5" fill="#10b981" />
            <text
              x="105"
              y="57.4"
              textAnchor="middle"
              fill="#ffffff"
              fontSize="6.4"
              fontWeight="700"
              fontFamily="system-ui, -apple-system, sans-serif"
            >
              ✓ {t('providerDemo.cliAdded')}
            </text>
          </g>
        </g>

        {/* Row 2: Codex App Server */}
        <g opacity="0.72">
          <rect
            x="16"
            y="79"
            width="111"
            height="30"
            rx="6"
            fill="var(--ag-surface)"
            stroke="var(--ag-border)"
            strokeWidth="1"
          />
          <circle cx="26" cy="94" r="5" fill="#10b981" opacity="0.16" />
          <circle cx="26" cy="94" r="2.3" fill="#10b981" />
          <text
            x="35"
            y="92.5"
            fill="var(--ag-text)"
            fontSize="8"
            fontWeight="600"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            Codex
          </text>
          <text
            x="35"
            y="102"
            fill="var(--ag-text-muted)"
            fontSize="6.2"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            App Server
          </text>
          <rect
            x="96"
            y="87"
            width="25"
            height="14"
            rx="4"
            fill="var(--ag-canvas)"
            stroke="var(--ag-border-strong)"
            strokeWidth="0.9"
          />
          <text
            x="108.5"
            y="96.2"
            textAnchor="middle"
            fill="var(--ag-text-secondary)"
            fontSize="6.2"
            fontWeight="600"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            + {t('providerDemo.cliAdd')}
          </text>
        </g>

        {/* Bottom protocol tags */}
        <text
          x="17"
          y="126"
          fill="var(--ag-text-muted)"
          fontSize="6.2"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          CLI · ACP · App Server
        </text>
      </g>

      {/* Right Mini Window: Ukihashi Auto-Spawned Runtime + Room Stream */}
      <g>
        <rect
          x="147"
          y="12"
          width="123"
          height="124"
          rx="8"
          fill="var(--ag-canvas)"
          stroke="var(--ag-border-strong)"
          strokeWidth="1"
        />
        <line x1="147" y1="30" x2="270" y2="30" stroke="var(--ag-border)" strokeWidth="1" />
        <circle cx="156" cy="21" r="2.2" fill="#ff5f57" />
        <circle cx="163" cy="21" r="2.2" fill="#febc2e" />
        <circle cx="170" cy="21" r="2.2" fill="#28c840" />
        <text
          x="178"
          y="23.5"
          fill="var(--ag-text-secondary)"
          fontSize="7.2"
          fontWeight="600"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          Ukihashi
        </text>

        {/* Managed local process strip */}
        <rect x="154" y="36" width="109" height="27" rx="5.5" fill="#18181b" />
        <g clipPath={`url(#${uid}-cmd-clip)`}>
          <text
            x="160"
            y="47.5"
            fill="#a1a1aa"
            fontSize="6.4"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            $ claude --acp
          </text>
        </g>
        <g className="ukihashi-demo-cli-status">
          <circle cx="162" cy="56.5" r="2.1" fill="#10b981" />
          <text
            x="167.5"
            y="58.7"
            fill="#34d399"
            fontSize="6.2"
            fontWeight="600"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            {t('providerDemo.cliRunning')}
          </text>
        </g>

        {/* Room live chat stream */}
        <rect
          x="198"
          y="71"
          width="64"
          height="14"
          rx="5"
          fill="var(--ag-subtle)"
          stroke="var(--ag-border)"
          strokeWidth="0.8"
        />
        <rect x="205" y="76.5" width="44" height="3" rx="1.5" fill="var(--ag-text-muted)" opacity="0.55" />

        {/* Streaming reply card from managed CLI */}
        <g className="ukihashi-demo-cli-reply">
          <rect
            x="154"
            y="91"
            width="96"
            height="36"
            rx="6"
            fill="var(--ag-surface)"
            stroke="#10b981"
            strokeOpacity="0.45"
            strokeWidth="1"
          />
          <circle cx="163" cy="100" r="2.4" fill="#d97706" />
          <text
            x="169"
            y="102.3"
            fill="var(--ag-text)"
            fontSize="6.8"
            fontWeight="650"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            Claude
          </text>
          <rect
            x="161"
            y="108"
            width="78"
            height="3.2"
            rx="1.6"
            fill="var(--ag-text-secondary)"
            opacity="0.45"
            className="ukihashi-demo-cli-line-1"
          />
          <rect
            x="161"
            y="115"
            width="58"
            height="3.2"
            rx="1.6"
            fill="var(--ag-text-muted)"
            opacity="0.45"
            className="ukihashi-demo-cli-line-2"
          />
        </g>
      </g>

      {/* Click ripple & pointer cursor */}
      <circle
        cx="107"
        cy="55"
        r="7"
        fill="none"
        stroke="#10b981"
        strokeWidth="1.5"
        className="ukihashi-demo-cli-ripple"
      />
      <MiniCursor className="ukihashi-demo-cli-cursor" />
    </svg>
  );
};

/**
 * Mode 2: Desktop / External GUI Window —
 * Copy 1-line command in Ukihashi -> open New Chat in GUI app -> Cmd+V paste & send -> live online bridge!
 */
const GuiOperationDemo: React.FC = () => {
  const { t } = useT(creationMessages);
  const uid = React.useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 280 148"
      className="block h-[148px] w-[280px] select-none"
      role="img"
      aria-label={t('providerDemo.guiHeader')}
    >
      <defs>
        <pattern id={`${uid}-grid`} width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="0.7" fill="var(--ag-text)" opacity="0.08" />
        </pattern>
      </defs>

      <rect width="280" height="148" rx="9" fill="var(--ag-surface)" />
      <rect width="280" height="148" rx="9" fill={`url(#${uid}-grid)`} />

      {/* Bridge return wire from GUI app back to Ukihashi */}
      <line
        x1="118"
        y1="108"
        x2="136"
        y2="108"
        stroke="var(--ag-border-strong)"
        strokeWidth="1.2"
        strokeDasharray="2.5 2"
      />
      <circle cx="136" cy="108" r="2.6" fill="#10b981" className="ukihashi-demo-gui-sync-dot" />

      {/* Left Mini Window: Ukihashi Copy Prompt + Live Status */}
      <g>
        <rect
          x="10"
          y="12"
          width="108"
          height="124"
          rx="8"
          fill="var(--ag-canvas)"
          stroke="var(--ag-border-strong)"
          strokeWidth="1"
        />
        <line x1="10" y1="29" x2="118" y2="29" stroke="var(--ag-border)" strokeWidth="1" />
        <circle cx="18" cy="20.5" r="2" fill="#ff5f57" />
        <circle cx="24.5" cy="20.5" r="2" fill="#febc2e" />
        <circle cx="31" cy="20.5" r="2" fill="#28c840" />
        <text
          x="39"
          y="23"
          fill="var(--ag-text-secondary)"
          fontSize="7"
          fontWeight="600"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          Ukihashi
        </text>

        {/* 1-line command snippet card */}
        <rect
          x="16"
          y="35"
          width="96"
          height="46"
          rx="6"
          fill="var(--ag-surface)"
          stroke="var(--ag-border)"
          strokeWidth="0.95"
        />
        <rect x="22" y="42" width="66" height="3.2" rx="1.6" fill="var(--ag-text-secondary)" opacity="0.55" />
        <rect x="22" y="49" width="48" height="3.2" rx="1.6" fill="var(--ag-text-muted)" opacity="0.5" />

        {/* Copy button -> flips to emerald Copied */}
        <g className="ukihashi-demo-gui-copy-idle">
          <rect x="64" y="60" width="43" height="15" rx="4.5" fill="var(--ag-primary-bg)" />
          <text
            x="85.5"
            y="69.8"
            textAnchor="middle"
            fill="var(--ag-primary-text)"
            fontSize="6.4"
            fontWeight="650"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            {t('providerDemo.guiCopy')}
          </text>
        </g>
        <g className="ukihashi-demo-gui-copy-done">
          <rect x="64" y="60" width="43" height="15" rx="4.5" fill="#10b981" />
          <text
            x="85.5"
            y="69.8"
            textAnchor="middle"
            fill="#ffffff"
            fontSize="6.4"
            fontWeight="700"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            ✓ {t('providerDemo.guiCopied')}
          </text>
        </g>

        {/* Bottom live bridge slot */}
        <rect
          x="16"
          y="90"
          width="96"
          height="36"
          rx="6"
          fill="var(--ag-surface)"
          stroke="var(--ag-border)"
          strokeWidth="0.95"
        />
        <rect
          x="16"
          y="90"
          width="96"
          height="36"
          rx="6"
          fill="none"
          stroke="#10b981"
          strokeWidth="1.25"
          className="ukihashi-demo-gui-connected-ring"
        />
        <g className="ukihashi-demo-gui-status-wait">
          <circle cx="26" cy="108" r="2.6" fill="var(--ag-text-muted)" opacity="0.55" />
          <text
            x="33"
            y="110.5"
            fill="var(--ag-text-muted)"
            fontSize="7"
            fontWeight="500"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            {t('providerDemo.guiWaiting')}
          </text>
        </g>
        <g className="ukihashi-demo-gui-status-live">
          <circle cx="26" cy="108" r="2.8" fill="#10b981" />
          <text
            x="33"
            y="110.5"
            fill="#10b981"
            fontSize="7.2"
            fontWeight="700"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            {t('providerDemo.guiConnected')}
          </text>
        </g>
      </g>

      {/* Right Mini Window: External Desktop GUI App (Cursor / Antigravity / Claude Desktop) */}
      <g>
        <rect
          x="136"
          y="12"
          width="134"
          height="124"
          rx="8"
          fill="var(--ag-canvas)"
          stroke="var(--ag-border-strong)"
          strokeWidth="1"
        />
        <line x1="136" y1="29" x2="270" y2="29" stroke="var(--ag-border)" strokeWidth="1" />
        <circle cx="144" cy="20.5" r="2" fill="#ff5f57" />
        <circle cx="150.5" cy="20.5" r="2" fill="#febc2e" />
        <circle cx="157" cy="20.5" r="2" fill="#28c840" />
        <text
          x="165"
          y="23"
          fill="var(--ag-text-secondary)"
          fontSize="7"
          fontWeight="600"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          GUI App
        </text>

        {/* GUI Sidebar with "+ New Chat" */}
        <line x1="175" y1="29" x2="175" y2="136" stroke="var(--ag-border)" strokeWidth="1" />
        <rect
          x="140"
          y="34"
          width="31"
          height="14"
          rx="4"
          fill="var(--ag-subtle)"
          stroke="var(--ag-border-strong)"
          strokeWidth="0.85"
          className="ukihashi-demo-gui-newchat-btn"
        />
        <text
          x="155.5"
          y="43.2"
          textAnchor="middle"
          fill="var(--ag-text)"
          fontSize="5.8"
          fontWeight="650"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          + {t('providerDemo.guiNewChat')}
        </text>
        {/* Previous chat list bars + newly spawned session highlight */}
        <rect
          x="141"
          y="54"
          width="29"
          height="9"
          rx="3"
          fill="#3b82f6"
          opacity="0.16"
          className="ukihashi-demo-gui-session-new"
        />
        <rect x="144" y="57.2" width="19" height="2.5" rx="1.2" fill="#3b82f6" className="ukihashi-demo-gui-session-new" />
        <rect x="142" y="68" width="24" height="2.6" rx="1.3" fill="var(--ag-text-muted)" opacity="0.3" />
        <rect x="142" y="75" width="20" height="2.6" rx="1.3" fill="var(--ag-text-muted)" opacity="0.22" />

        {/* Fresh empty state sparkle when New Chat opens */}
        <g className="ukihashi-demo-gui-fresh-canvas">
          <rect x="197" y="54" width="48" height="3.2" rx="1.6" fill="var(--ag-text-muted)" opacity="0.22" />
          <rect x="206" y="61" width="30" height="2.8" rx="1.4" fill="var(--ag-text-muted)" opacity="0.16" />
        </g>

        {/* Pasted & sent user bubble in the new GUI session */}
        <g className="ukihashi-demo-gui-sent-bubble">
          <rect x="180" y="38" width="85" height="22" rx="6" fill="var(--ag-primary-bg)" />
          <text
            x="185"
            y="48"
            fill="var(--ag-primary-text)"
            fontSize="5.4"
            fontWeight="600"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            {t('providerDemo.guiJoinSnippet')}
          </text>
          <rect x="185" y="52.5" width="42" height="2.2" rx="1.1" fill="var(--ag-primary-text)" opacity="0.55" />
        </g>

        {/* Assistant response joining the Ukihashi room */}
        <g className="ukihashi-demo-gui-reply-bubble">
          <rect
            x="180"
            y="66"
            width="82"
            height="28"
            rx="6"
            fill="var(--ag-surface)"
            stroke="#10b981"
            strokeOpacity="0.5"
            strokeWidth="0.95"
          />
          <rect x="186" y="72" width="60" height="10" rx="3.5" fill="#10b981" opacity="0.15" />
          <text
            x="190"
            y="79.2"
            fill="#10b981"
            fontSize="5.9"
            fontWeight="700"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            ✓ ukihashi_join
          </text>
          <rect x="186" y="86" width="54" height="2.6" rx="1.3" fill="var(--ag-text-muted)" opacity="0.45" />
        </g>

        {/* GUI Chat Composer Box */}
        <rect
          x="180"
          y="108"
          width="84"
          height="21"
          rx="6"
          fill="var(--ag-surface)"
          stroke="var(--ag-border-strong)"
          strokeWidth="0.95"
        />
        <rect
          x="180"
          y="108"
          width="84"
          height="21"
          rx="6"
          fill="none"
          stroke="#3b82f6"
          strokeWidth="1.2"
          className="ukihashi-demo-gui-input-focus"
        />
        {/* Pasted text preview inside composer right before Send */}
        <g className="ukihashi-demo-gui-pasted-text">
          <rect x="186" y="114.5" width="54" height="3" rx="1.5" fill="var(--ag-text)" opacity="0.72" />
          <rect x="186" y="120" width="34" height="2.4" rx="1.2" fill="var(--ag-text-muted)" opacity="0.55" />
        </g>
        {/* Send circle button */}
        <circle cx="255" cy="118.5" r="5.8" fill="var(--ag-primary-bg)" className="ukihashi-demo-gui-send-btn" />
        <path
          d="M 255 121 L 255 116 M 252.8 118.2 L 255 116 L 257.2 118.2"
          fill="none"
          stroke="var(--ag-primary-text)"
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Crisp Cmd+V keycap badge popping above input when pasting */}
        <g className="ukihashi-demo-gui-cmdv" transform="translate(216, 97)">
          <rect
            x="-13"
            y="-7.5"
            width="26"
            height="14"
            rx="4"
            fill="var(--ag-elevated)"
            stroke="var(--ag-border-strong)"
            strokeWidth="1"
          />
          <text
            x="0"
            y="2.1"
            textAnchor="middle"
            fill="var(--ag-text)"
            fontSize="7"
            fontWeight="700"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            ⌘V
          </text>
        </g>
      </g>

      {/* Flying clipboard pill carrying command from Ukihashi -> GUI */}
      <g className="ukihashi-demo-gui-clip-fly">
        <rect x="-15" y="-7" width="30" height="14" rx="4.5" fill="#3b82f6" />
        <text
          x="0"
          y="2.3"
          textAnchor="middle"
          fill="#ffffff"
          fontSize="6.6"
          fontWeight="700"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          ⌘C
        </text>
      </g>

      {/* Click ripples (Copy, New Chat, Send) + Sleek Pointer Cursor */}
      <circle cx="85.5" cy="67.5" r="7" fill="none" stroke="#10b981" strokeWidth="1.4" className="ukihashi-demo-gui-ripple-1" />
      <circle cx="155.5" cy="41" r="6.5" fill="none" stroke="#3b82f6" strokeWidth="1.4" className="ukihashi-demo-gui-ripple-2" />
      <circle cx="255" cy="118.5" r="7" fill="none" stroke="#3b82f6" strokeWidth="1.4" className="ukihashi-demo-gui-ripple-3" />
      <MiniCursor className="ukihashi-demo-gui-cursor" />
    </svg>
  );
};

/**
 * Mode 3: Model API — paste API Key -> choose Model -> click Connect -> instant HTTPS streaming!
 */
const ApiOperationDemo: React.FC = () => {
  const { t } = useT(creationMessages);
  const uid = React.useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 280 148"
      className="block h-[148px] w-[280px] select-none"
      role="img"
      aria-label={t('providerDemo.apiHeader')}
    >
      <defs>
        <pattern id={`${uid}-grid`} width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="0.7" fill="var(--ag-text)" opacity="0.08" />
        </pattern>
        <clipPath id={`${uid}-key-clip`}>
          <rect x="22" y="42" width="106" height="16" className="ukihashi-demo-api-key-reveal" />
        </clipPath>
      </defs>

      <rect width="280" height="148" rx="9" fill="var(--ag-surface)" />
      <rect width="280" height="148" rx="9" fill={`url(#${uid}-grid)`} />

      {/* Bidirectional HTTPS wire */}
      <line
        x1="143"
        y1="74"
        x2="159"
        y2="74"
        stroke="var(--ag-border-strong)"
        strokeWidth="1.2"
        strokeDasharray="2.5 2"
      />
      <circle cx="143" cy="74" r="2.6" fill="#3b82f6" className="ukihashi-demo-api-pkt-out" />
      <circle cx="159" cy="74" r="2.6" fill="#10b981" className="ukihashi-demo-api-pkt-in" />

      {/* Left Mini Card: API Key + Model Selector */}
      <g>
        <rect
          x="10"
          y="12"
          width="133"
          height="124"
          rx="8"
          fill="var(--ag-canvas)"
          stroke="var(--ag-border-strong)"
          strokeWidth="1"
        />
        <line x1="10" y1="29" x2="143" y2="29" stroke="var(--ag-border)" strokeWidth="1" />
        <text
          x="18"
          y="23"
          fill="var(--ag-text-secondary)"
          fontSize="7.2"
          fontWeight="650"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          Model API
        </text>
        <text
          x="134"
          y="23"
          textAnchor="end"
          fill="var(--ag-text-muted)"
          fontSize="6.2"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          HTTPS
        </text>

        {/* Field 1: API Key */}
        <text
          x="18"
          y="40"
          fill="var(--ag-text-muted)"
          fontSize="6.4"
          fontWeight="600"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          API Key
        </text>
        <rect
          x="18"
          y="43"
          width="117"
          height="19"
          rx="5"
          fill="var(--ag-surface)"
          stroke="var(--ag-border-strong)"
          strokeWidth="0.95"
        />
        <rect
          x="18"
          y="43"
          width="117"
          height="19"
          rx="5"
          fill="none"
          stroke="#3b82f6"
          strokeWidth="1.2"
          className="ukihashi-demo-api-key-focus"
        />
        <g clipPath={`url(#${uid}-key-clip)`}>
          <text
            x="24"
            y="55"
            fill="var(--ag-text)"
            fontSize="7.2"
            fontWeight="600"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            sk-proj-••••••••••
          </text>
        </g>

        {/* Field 2: Model selector */}
        <text
          x="18"
          y="73"
          fill="var(--ag-text-muted)"
          fontSize="6.4"
          fontWeight="600"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          Model
        </text>
        <rect
          x="18"
          y="76"
          width="117"
          height="19"
          rx="5"
          fill="var(--ag-surface)"
          stroke="var(--ag-border-strong)"
          strokeWidth="0.95"
        />
        <rect
          x="18"
          y="76"
          width="117"
          height="19"
          rx="5"
          fill="none"
          stroke="#3b82f6"
          strokeWidth="1.2"
          className="ukihashi-demo-api-model-focus"
        />
        <text
          x="24"
          y="88"
          fill="var(--ag-text)"
          fontSize="7.2"
          fontWeight="600"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          gpt-5 / gemini-2.5
        </text>
        <path
          d="M 124 84 L 127 87 L 130 84"
          fill="none"
          stroke="var(--ag-text-muted)"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Save & Connect Button */}
        <g className="ukihashi-demo-api-btn-idle">
          <rect x="18" y="105" width="117" height="20" rx="5.5" fill="var(--ag-primary-bg)" />
          <text
            x="76.5"
            y="117.5"
            textAnchor="middle"
            fill="var(--ag-primary-text)"
            fontSize="7.2"
            fontWeight="650"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            {t('providerDemo.apiSave')}
          </text>
        </g>
        <g className="ukihashi-demo-api-btn-done">
          <rect x="18" y="105" width="117" height="20" rx="5.5" fill="#10b981" />
          <text
            x="76.5"
            y="117.5"
            textAnchor="middle"
            fill="#ffffff"
            fontSize="7.2"
            fontWeight="700"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            ✓ {t('providerDemo.apiConnected')}
          </text>
        </g>
      </g>

      {/* Right Mini Card: Cloud API Handshake & Token Stream */}
      <g>
        <rect
          x="159"
          y="12"
          width="111"
          height="124"
          rx="8"
          fill="var(--ag-canvas)"
          stroke="var(--ag-border-strong)"
          strokeWidth="1"
        />
        {/* Endpoint badge */}
        <rect
          x="166"
          y="20"
          width="97"
          height="24"
          rx="5.5"
          fill="var(--ag-surface)"
          stroke="var(--ag-border)"
          strokeWidth="0.95"
        />
        <rect
          x="166"
          y="20"
          width="97"
          height="24"
          rx="5.5"
          fill="none"
          stroke="#10b981"
          strokeWidth="1.2"
          className="ukihashi-demo-api-ok-ring"
        />
        <circle cx="176" cy="32" r="2.6" fill="#10b981" className="ukihashi-demo-api-ok-ring" />
        <text
          x="183"
          y="34.5"
          fill="var(--ag-text)"
          fontSize="7.1"
          fontWeight="650"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          200 OK · Stream
        </text>

        {/* Live streamed response card */}
        <g className="ukihashi-demo-api-stream">
          <rect
            x="166"
            y="53"
            width="97"
            height="73"
            rx="6"
            fill="var(--ag-surface)"
            stroke="var(--ag-border)"
            strokeWidth="0.95"
          />
          <rect x="173" y="62" width="38" height="4" rx="2" fill="#3b82f6" opacity="0.55" />
          <rect
            x="173"
            y="73"
            width="80"
            height="3.4"
            rx="1.7"
            fill="var(--ag-text-secondary)"
            opacity="0.5"
            className="ukihashi-demo-api-line-1"
          />
          <rect
            x="173"
            y="82"
            width="68"
            height="3.4"
            rx="1.7"
            fill="var(--ag-text-secondary)"
            opacity="0.45"
            className="ukihashi-demo-api-line-2"
          />
          <rect
            x="173"
            y="91"
            width="74"
            height="3.4"
            rx="1.7"
            fill="var(--ag-text-muted)"
            opacity="0.45"
            className="ukihashi-demo-api-line-3"
          />
          <rect
            x="173"
            y="100"
            width="46"
            height="3.4"
            rx="1.7"
            fill="var(--ag-text-muted)"
            opacity="0.4"
            className="ukihashi-demo-api-line-4"
          />
          {/* Live token pill */}
          <rect x="173" y="111" width="44" height="9" rx="4.5" fill="#10b981" opacity="0.16" />
          <text
            x="195"
            y="117.6"
            textAnchor="middle"
            fill="#10b981"
            fontSize="5.8"
            fontWeight="700"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            ● streaming
          </text>
        </g>
      </g>

      <circle cx="76.5" cy="115" r="7.5" fill="none" stroke="#10b981" strokeWidth="1.4" className="ukihashi-demo-api-ripple" />
      <MiniCursor className="ukihashi-demo-api-cursor" />
    </svg>
  );
};

export const ProviderModeDemoCard: React.FC<{ mode: ProviderDemoMode }> = ({ mode }) => {
  const { t } = useT(creationMessages);
  const headerKey =
    mode === 'cli'
      ? 'providerDemo.cliHeader'
      : mode === 'mcp'
        ? 'providerDemo.guiHeader'
        : 'providerDemo.apiHeader';
  const stepsKey =
    mode === 'cli'
      ? 'providerDemo.cliSteps'
      : mode === 'mcp'
        ? 'providerDemo.guiSteps'
        : 'providerDemo.apiSteps';

  return (
    <div className="ukihashi-floating w-[300px] overflow-hidden rounded-2xl border border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] p-2.5 text-[var(--ag-text)]">
      <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-semibold tracking-tight text-[var(--ag-text)]">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
          <span className="truncate">{t(headerKey)}</span>
        </span>
      </div>
      <div className="overflow-hidden rounded-[10px] border border-[var(--ag-border)] bg-[var(--ag-surface)]">
        {mode === 'cli' ? (
          <CliOperationDemo />
        ) : mode === 'mcp' ? (
          <GuiOperationDemo />
        ) : (
          <ApiOperationDemo />
        )}
      </div>
      <p className="mt-2 px-0.5 text-[10.5px] leading-relaxed text-[var(--ag-text-secondary)]">
        {t(stepsKey)}
      </p>
    </div>
  );
};

interface FloatingCoords {
  left: number;
  top: number;
  placement: 'top' | 'bottom';
  arrowLeft: number;
}

const POPOVER_W = 300;
const POPOVER_H = 212;

/**
 * Wraps any mode trigger element so hovering or focusing it floats a non-blocking
 * portal popover showing the short animated UI operation demo for that mode.
 */
export const ProviderModeHoverTrigger: React.FC<{
  mode: ProviderDemoMode;
  openDelayMs?: number;
  disabled?: boolean;
  previewOnFocus?: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ mode, openDelayMs = 110, disabled = false, previewOnFocus = true, className = '', children }) => {
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<FloatingCoords | null>(null);

  const computeCoords = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 10;

    const anchorCenterX = rect.left + rect.width / 2;
    const rawLeft = anchorCenterX - POPOVER_W / 2;
    const left = Math.max(margin, Math.min(vw - POPOVER_W - margin, rawLeft));
    const arrowLeft = Math.max(20, Math.min(POPOVER_W - 20, anchorCenterX - left));

    const fitsAbove = rect.top >= POPOVER_H + gap + margin;
    const placement: 'top' | 'bottom' = fitsAbove || rect.bottom + POPOVER_H + gap > vh ? 'top' : 'bottom';
    const top =
      placement === 'top'
        ? Math.max(margin, rect.top - POPOVER_H - gap)
        : Math.min(vh - POPOVER_H - margin, rect.bottom + gap);

    setCoords({ left, top, placement, arrowLeft });
  }, []);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleOpen = () => {
    if (disabled) return;
    clearTimer();
    if (openDelayMs <= 0) {
      computeCoords();
      setOpen(true);
      return;
    }
    timerRef.current = window.setTimeout(() => {
      computeCoords();
      setOpen(true);
    }, openDelayMs);
  };

  const handleClose = () => {
    clearTimer();
    setOpen(false);
  };

  useLayoutEffect(() => {
    if (!open) return;
    computeCoords();
    const onReflow = () => computeCoords();
    window.addEventListener('scroll', onReflow, true);
    window.addEventListener('resize', onReflow);
    return () => {
      window.removeEventListener('scroll', onReflow, true);
      window.removeEventListener('resize', onReflow);
    };
  }, [open, computeCoords]);

  useEffect(() => () => clearTimer(), []);

  return (
    <div
      ref={triggerRef}
      onMouseEnter={handleOpen}
      onMouseLeave={handleClose}
      onFocus={previewOnFocus ? handleOpen : undefined}
      onClickCapture={handleClose}
      onBlur={handleClose}
      className={className}
    >
      {children}
      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              left: `${coords.left}px`,
              top: `${coords.top}px`,
              zIndex: 70,
            }}
            className="ukihashi-popover pointer-events-none"
          >
            <div className="relative">
              <ProviderModeDemoCard mode={mode} />
              <span
                aria-hidden="true"
                style={{ left: `${coords.arrowLeft}px` }}
                className={`absolute h-2.5 w-2.5 -translate-x-1/2 rotate-45 border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] ${
                  coords.placement === 'top'
                    ? '-bottom-[5px] border-b border-r'
                    : '-top-[5px] border-l border-t'
                }`}
              />
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

const GUIDE_MODES: ReadonlyArray<{
  id: ProviderDemoMode;
  icon: React.ComponentType<{ className?: string }>;
  titleKey: 'providerGuide.cliTitle' | 'providerGuide.guiTitle' | 'providerGuide.apiTitle';
  subKey: 'providerGuide.cliSub' | 'providerGuide.guiSub' | 'providerGuide.apiSub';
}> = [
  {
    id: 'cli',
    icon: Terminal,
    titleKey: 'providerGuide.cliTitle',
    subKey: 'providerGuide.cliSub',
  },
  {
    id: 'mcp',
    icon: AppWindow,
    titleKey: 'providerGuide.guiTitle',
    subKey: 'providerGuide.guiSub',
  },
  {
    id: 'api',
    icon: KeyRound,
    titleKey: 'providerGuide.apiTitle',
    subKey: 'providerGuide.apiSub',
  },
];

/**
 * Compact first-time guide strip shown on CreateRoomWizard Step 3 ("配房间与 Provider")
 * with 3 hoverable provider connection mode tiles that reveal crisp UI operation animations.
 */
export const Step3ProviderModeGuide: React.FC<{
  onDismiss: () => void;
}> = ({ onDismiss }) => {
  const { t } = useT(creationMessages);

  return (
    <div className="rounded-xl border border-[var(--ag-border)] bg-[var(--ag-surface)] p-2.5">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Play className="h-3 w-3 shrink-0 text-[var(--ag-text-secondary)]" />
          <span className="truncate text-[11px] font-semibold text-[var(--ag-text)]">
            {t('providerGuide.title')}
          </span>
          <span className="hidden rounded-full bg-[var(--ag-subtle)] px-1.5 py-px text-[9.5px] font-medium text-[var(--ag-text-muted)] sm:inline-block">
            {t('providerGuide.hoverHint')}
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex h-5 shrink-0 items-center gap-0.5 rounded-md px-1.5 text-[10px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
        >
          <span>{t('providerGuide.dismiss')}</span>
          <X className="h-2.5 w-2.5" />
        </button>
      </div>

      <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
        {GUIDE_MODES.map((item) => {
          const Icon = item.icon;
          return (
            <ProviderModeHoverTrigger key={item.id} mode={item.id} openDelayMs={70}>
              <div
                tabIndex={0}
                className="group flex cursor-default items-start gap-2 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-2 transition hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)] focus-visible:border-[var(--ag-text)] focus-visible:outline-none"
              >
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[var(--ag-subtle)] text-[var(--ag-text-secondary)] transition group-hover:bg-[var(--ag-primary-bg)] group-hover:text-[var(--ag-primary-text)]">
                  <Icon className="h-3 w-3" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-semibold text-[var(--ag-text)]">
                    {t(item.titleKey)}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-[var(--ag-text-muted)]">
                    {t(item.subKey)}
                  </div>
                </div>
              </div>
            </ProviderModeHoverTrigger>
          );
        })}
      </div>
    </div>
  );
};
