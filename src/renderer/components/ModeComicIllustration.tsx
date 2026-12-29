import React from 'react';
import { useT } from '../i18n';
import { creationMessages } from '../i18n/messages/creation';
import { resolveAgentBrand } from './AgentAvatar';

export interface ComicCharacterSpec {
  id?: string;
  name: string;
  color?: string;
}

const DEFAULT_LEAD: ComicCharacterSpec = {
  id: 'antigravity',
  name: 'Antigravity',
  color: '#3b82f6',
};

const DEFAULT_FOLLOWERS: ComicCharacterSpec[] = [
  { id: 'claude', name: 'Claude', color: '#d97706' },
  { id: 'codex', name: 'Codex', color: '#10b981' },
];

const DEFAULT_PEERS: ComicCharacterSpec[] = [
  { id: 'claude', name: 'Claude', color: '#d97706' },
  { id: 'antigravity', name: 'Antigravity', color: '#3b82f6' },
  { id: 'codex', name: 'Codex', color: '#10b981' },
];

const INK = 'var(--ag-comic-ink)';

function isArchIcon(char: ComicCharacterSpec): boolean {
  const brand = resolveAgentBrand({ id: char.id, name: char.name });
  return brand?.file === 'antigravity';
}

const ComicBrandBody: React.FC<{
  char: ComicCharacterSpec;
  cx: number;
  cy: number;
  size: number;
}> = ({ char, cx, cy, size }) => {
  const brand = resolveAgentBrand({ id: char.id, name: char.name });
  const x = cx - size / 2;
  const y = cy - size / 2;

  if (brand) {
    const src = `./agent-icons/${brand.file}.png`;
    return (
      <image
        href={src}
        x={x}
        y={y}
        width={size}
        height={size}
        preserveAspectRatio="xMidYMid meet"
        style={
          brand.template
            ? { filter: 'brightness(0) invert(var(--ag-comic-invert)) opacity(0.94)' }
            : { filter: 'drop-shadow(0 1px 0 rgba(24,24,27,0.1))' }
        }
      />
    );
  }

  const initial = Array.from(char.name.trim())[0]?.toUpperCase() || 'A';
  return (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r={size * 0.44}
        fill={char.color || '#6366f1'}
        stroke={INK}
        strokeWidth={size > 40 ? 2.6 : 2.1}
      />
      <text
        x={cx}
        y={cy + size * 0.14}
        textAnchor="middle"
        fill="#ffffff"
        fontSize={size * 0.4}
        fontWeight="700"
        fontFamily="system-ui, -apple-system, sans-serif"
      >
        {initial}
      </text>
    </g>
  );
};

/**
 * Big striding Leader figure: brand logo body with crisp black hand-drawn stick arms,
 * walking legs, cute bean shoes, tilted tiny crown, and a small forward pennant flag.
 */
const LeaderWalker: React.FC<{
  char: ComicCharacterSpec;
  x: number;
  groundY: number;
  scale?: number;
  showBubble?: boolean;
}> = ({ char, x, groundY, scale = 1, showBubble = true }) => {
  const { t, locale } = useT(creationMessages);
  const bodySize = 54;
  const bodyCy = -48; // relative to groundY
  const arch = isArchIcon(char);
  const backLegX = arch ? -16 : -7;
  const frontLegX = arch ? 15 : 8;
  const legStartY = arch ? -31 : -32;

  return (
    <g transform={`translate(${x}, ${groundY}) scale(${scale})`}>
      {/* Soft comic puddle shadow */}
      <ellipse cx={2} cy={1} rx={25} ry={4.2} fill={INK} opacity={0.11} />

      {/* Motion dust behind pushing heel */}
      <g className="ukihashi-comic-dust" stroke={INK} strokeWidth={1.6} fill="none" strokeLinecap="round" opacity={0.42}>
        <path d="M -32 -5 C -37 -6 -38 -11 -33 -12" />
        <path d="M -39 -3 L -44 -3" />
      </g>

      <g className="ukihashi-comic-stride-lead">
        {/* Back leg (trailing, pushing off — anchored straight into the icon's silhouette) */}
        <g className="ukihashi-comic-leg-back" style={{ transformOrigin: `${backLegX}px ${legStartY}px` }}>
          <path
            d={`M ${backLegX} ${legStartY} Q ${backLegX - 6} -15 -24 -6`}
            fill="none"
            stroke={INK}
            strokeWidth={3.3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <ellipse cx={-26} cy={-4} rx={5.8} ry={3.1} transform="rotate(24 -26 -4)" fill={INK} />
        </g>

        {/* Front leg (confident stride forward) */}
        <g className="ukihashi-comic-leg-front" style={{ transformOrigin: `${frontLegX}px ${legStartY}px` }}>
          <path
            d={`M ${frontLegX} ${legStartY} Q ${frontLegX + 6} -14 21 -3`}
            fill="none"
            stroke={INK}
            strokeWidth={3.3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <ellipse cx={25.5} cy={-2.5} rx={6.4} ry={3.2} transform="rotate(-10 25.5 -2.5)" fill={INK} />
        </g>

        {/* Back arm (waving / beckoning followers along: "跟上!") */}
        <g className="ukihashi-comic-arm-wave" style={{ transformOrigin: '-12px -47px' }}>
          <path
            d="M -12 -47 Q -29 -42 -36 -55"
            fill="none"
            stroke={INK}
            strokeWidth={3.1}
            strokeLinecap="round"
          />
          <circle cx={-36.5} cy={-56.5} r={3.1} fill={INK} />
          {/* Tiny gesture ticks */}
          <path d="M -42 -62 L -45 -65" stroke={INK} strokeWidth={1.5} strokeLinecap="round" opacity={0.55} />
          <path d="M -35 -65 L -35 -69" stroke={INK} strokeWidth={1.5} strokeLinecap="round" opacity={0.55} />
        </g>

        {/* Front arm tucked behind torso edge, holding little lead pennant flag */}
        <g className="ukihashi-comic-arm-flag" style={{ transformOrigin: '12px -47px' }}>
          <path
            d="M 12 -47 Q 29 -50 36 -60"
            fill="none"
            stroke={INK}
            strokeWidth={3.1}
            strokeLinecap="round"
          />
          {/* Flag pole */}
          <path d="M 35 -54 L 41 -90" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
          {/* Fluttering amber comic flag */}
          <path
            d="M 41 -89 Q 53 -86 60 -82 Q 52 -77 39 -75 Z"
            fill="#f59e0b"
            stroke={INK}
            strokeWidth={1.9}
            strokeLinejoin="round"
          />
          <circle cx={36} cy={-60} r={3.1} fill={INK} />
        </g>

        {/* Real brand icon torso layered cleanly over limb roots */}
        <g transform="rotate(4 0 -48)">
          <ComicBrandBody char={char} cx={0} cy={bodyCy} size={bodySize} />
        </g>

        {/* Tiny tilted ink crown perched on top of the leader */}
        <g transform="translate(2, -79) rotate(8)">
          <path
            d="M -9 4 L -11 -5 L -4 0 L 0 -8 L 4 0 L 11 -5 L 9 4 Z"
            fill="#fbbf24"
            stroke={INK}
            strokeWidth={1.9}
            strokeLinejoin="round"
          />
          <circle cx={0} cy={-9.2} r={1.3} fill={INK} />
        </g>
      </g>

      {/* Playful hand-drawn comic speech bubble */}
      {showBubble && (
        <g transform="translate(-4, -104)">
          <rect
            x={locale === 'zh-CN' ? -28 : -34}
            y={-15}
            width={locale === 'zh-CN' ? 50 : 62}
            height={21}
            rx={10.5}
            fill="var(--ag-canvas)"
            stroke={INK}
            strokeWidth={1.7}
          />
          <path
            d="M -1 6 L -4 12 L 5 6 Z"
            fill="var(--ag-canvas)"
            stroke={INK}
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
          <path d="M -0.5 5.4 L 4.5 5.4" stroke="var(--ag-canvas)" strokeWidth={2.2} />
          <text
            x={-3}
            y={-1}
            textAnchor="middle"
            fill={INK}
            fontSize={locale === 'zh-CN' ? 9.5 : 8.2}
            fontWeight="700"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            {t('comic.leadBubble')}
          </text>
        </g>
      )}
    </g>
  );
};

/**
 * Smaller eager Follower figure trotting behind the Lead with stick arms & legs.
 */
const FollowerWalker: React.FC<{
  char: ComicCharacterSpec;
  x: number;
  groundY: number;
  scale?: number;
  phase: 1 | 2;
  showSpark?: boolean;
  carryNote?: boolean;
}> = ({ char, x, groundY, scale = 1, phase, showSpark = false, carryNote = false }) => {
  const bodySize = 31;
  const bodyCy = -29;
  const arch = isArchIcon(char);
  const backLegX = arch ? -9.5 : -4.5;
  const frontLegX = arch ? 9 : 4.5;
  const legStartY = arch ? -19 : -21;

  return (
    <g transform={`translate(${x}, ${groundY}) scale(${scale})`}>
      <ellipse cx={1} cy={1} rx={14} ry={2.9} fill={INK} opacity={0.1} />

      {phase === 2 && (
        <g className="ukihashi-comic-dust" stroke={INK} strokeWidth={1.4} fill="none" strokeLinecap="round" opacity={0.42}>
          <path d="M -20 -4 C -25 -5 -25 -10 -21 -11 C -22 -14 -18 -15 -16 -13" />
          <path d="M -28 -3 L -33 -3" />
        </g>
      )}

      <g className={phase === 1 ? 'ukihashi-comic-stride-f1' : 'ukihashi-comic-stride-f2'}>
        {/* Back leg */}
        <g className="ukihashi-comic-leg-back" style={{ transformOrigin: `${backLegX}px ${legStartY}px` }}>
          <path
            d={
              phase === 1
                ? `M ${backLegX} ${legStartY} Q ${backLegX - 5} -10 -14 -3`
                : `M ${backLegX} ${legStartY} Q ${backLegX - 6} -11 -16 -5`
            }
            fill="none"
            stroke={INK}
            strokeWidth={2.6}
            strokeLinecap="round"
          />
          <ellipse
            cx={phase === 1 ? -15.5 : -17.5}
            cy={phase === 1 ? -2 : -3.8}
            rx={4.1}
            ry={2.2}
            transform={`rotate(${phase === 1 ? 20 : 28} ${phase === 1 ? -15.5 : -17.5} ${phase === 1 ? -2 : -3.8})`}
            fill={INK}
          />
        </g>

        {/* Front leg */}
        <g className="ukihashi-comic-leg-front" style={{ transformOrigin: `${frontLegX}px ${legStartY}px` }}>
          <path
            d={
              phase === 1
                ? `M ${frontLegX} ${legStartY} Q ${frontLegX + 5} -10 13 -2`
                : `M ${frontLegX} ${legStartY} Q ${frontLegX + 4} -9 14 -2.5`
            }
            fill="none"
            stroke={INK}
            strokeWidth={2.6}
            strokeLinecap="round"
          />
          <ellipse cx={16} cy={-1.8} rx={4.4} ry={2.2} transform="rotate(-10 16 -1.8)" fill={INK} />
        </g>

        {/* Back & front arms anchored inside torso silhouette */}
        <path
          d={phase === 1 ? 'M -6 -28 Q -17 -24 -21 -19' : 'M -6 -29 Q -18 -31 -22 -24'}
          fill="none"
          stroke={INK}
          strokeWidth={2.4}
          strokeLinecap="round"
        />
        <circle cx={phase === 1 ? -21.5 : -22.5} cy={phase === 1 ? -18.5 : -23.5} r={2.2} fill={INK} />

        <path
          d={carryNote ? 'M 6 -28 Q 17 -30 22 -36' : 'M 6 -28 Q 18 -25 22 -32'}
          fill="none"
          stroke={INK}
          strokeWidth={2.4}
          strokeLinecap="round"
        />
        {carryNote && (
          <g transform="translate(21, -45) rotate(12)">
            <rect x={-5} y={-4} width={11} height={13} rx={2} fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.5} />
            <line x1={-2.5} y1={0} x2={3.5} y2={0} stroke={INK} strokeWidth={1.2} strokeLinecap="round" />
            <line x1={-2.5} y1={3.5} x2={2.5} y2={3.5} stroke={INK} strokeWidth={1.2} strokeLinecap="round" />
          </g>
        )}
        <circle cx={22.2} cy={carryNote ? -36.2 : -32.2} r={2.2} fill={INK} />

        {/* Real brand icon torso */}
        <g transform={phase === 1 ? 'rotate(6 0 -29)' : 'rotate(8 0 -29)'}>
          <ComicBrandBody char={char} cx={0} cy={bodyCy} size={bodySize} />
        </g>

        {showSpark && (
          <g stroke={INK} strokeWidth={1.5} strokeLinecap="round" opacity={0.58}>
            <line x1={-7} y1={-49} x2={-10} y2={-53} />
            <line x1={1} y1={-51} x2={1} y2={-56} />
            <line x1={8} y1={-49} x2={11} y2={-53} />
          </g>
        )}
      </g>
    </g>
  );
};

/**
 * Dashed placeholder follower shown in Step 2 compact preview when user selects "只加主控，稍后按需选代理".
 */
const GhostFollower: React.FC<{ x: number; groundY: number; scale?: number }> = ({
  x,
  groundY,
  scale = 1,
}) => (
  <g transform={`translate(${x}, ${groundY}) scale(${scale})`} opacity={0.46}>
    <ellipse cx={0} cy={1} rx={11} ry={2.4} fill={INK} opacity={0.12} />
    <path d="M -4 -14 L -10 -3 M 4 -14 L 10 -3" stroke={INK} strokeWidth={1.9} strokeDasharray="3 2.5" strokeLinecap="round" />
    <path d="M -11 -26 L -18 -21 M 11 -26 L 18 -30" stroke={INK} strokeWidth={1.9} strokeDasharray="3 2.5" strokeLinecap="round" />
    <circle cx={0} cy={-28} r={12.5} fill="var(--ag-canvas)" fillOpacity={0.65} stroke={INK} strokeWidth={1.8} strokeDasharray="3.2 2.8" />
    <path d="M -4 -28 L 4 -28 M 0 -32 L 0 -24" stroke={INK} strokeWidth={1.7} strokeLinecap="round" />
  </g>
);

/**
 * Equal-size Peer character standing on the shared ground line with playful stick arms & legs.
 */
const PeerBuddy: React.FC<{
  char: ComicCharacterSpec;
  x: number;
  groundY: number;
  pose: 'left' | 'center' | 'right';
  scale?: number;
}> = ({ char, x, groundY, pose, scale = 1 }) => {
  const bodySize = 38;
  const bodyCy = -37;
  const arch = isArchIcon(char);
  const leftLegX = arch ? -11.5 : -6;
  const rightLegX = arch ? 11.5 : 6;
  const legStartY = arch ? -24 : -26;
  const animClass =
    pose === 'left'
      ? 'ukihashi-comic-bob-1'
      : pose === 'center'
        ? 'ukihashi-comic-bob-2'
        : 'ukihashi-comic-bob-3';

  return (
    <g transform={`translate(${x}, ${groundY}) scale(${scale})`}>
      <ellipse cx={0} cy={1} rx={17} ry={3.2} fill={INK} opacity={0.11} />

      <g className={animClass}>
        {/* Equal playful standing legs anchored inside each logo's true silhouette */}
        <path
          d={`M ${leftLegX} ${legStartY} Q ${leftLegX - 2} -11 ${arch ? -12.5 : -10} -3`}
          fill="none"
          stroke={INK}
          strokeWidth={2.9}
          strokeLinecap="round"
        />
        <ellipse
          cx={arch ? -15 : pose === 'right' ? -13.5 : -12}
          cy={-2.2}
          rx={4.8}
          ry={2.4}
          fill={INK}
        />

        <path
          d={`M ${rightLegX} ${legStartY} Q ${rightLegX + 2} -11 ${arch ? 12.5 : 10} -3`}
          fill="none"
          stroke={INK}
          strokeWidth={2.9}
          strokeLinecap="round"
        />
        <ellipse
          cx={arch ? 15 : pose === 'left' ? 13.5 : 12}
          cy={-2.2}
          rx={4.8}
          ry={2.4}
          fill={INK}
        />

        {/* Pose-specific expressive stick arms */}
        {pose === 'left' && (
          <>
            {/* Left arm casually on hip */}
            <path
              d="M -9 -37 Q -24 -32 -15 -23"
              fill="none"
              stroke={INK}
              strokeWidth={2.7}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Right arm waving / high-fiving toward center */}
            <path
              d="M 9 -38 Q 25 -43 32 -53"
              fill="none"
              stroke={INK}
              strokeWidth={2.7}
              strokeLinecap="round"
            />
            <circle cx={32.5} cy={-54} r={2.6} fill={INK} />
          </>
        )}

        {pose === 'center' && (
          <>
            {/* Both arms open & reaching out equally to both peers (high-five energy!) */}
            <path
              d="M -9 -38 Q -25 -43 -34 -53"
              fill="none"
              stroke={INK}
              strokeWidth={2.7}
              strokeLinecap="round"
            />
            <circle cx={-34.5} cy={-54} r={2.6} fill={INK} />
            <path
              d="M 9 -38 Q 25 -43 34 -53"
              fill="none"
              stroke={INK}
              strokeWidth={2.7}
              strokeLinecap="round"
            />
            <circle cx={34.5} cy={-54} r={2.6} fill={INK} />
          </>
        )}

        {pose === 'right' && (
          <>
            {/* Left arm reaching up for high-five / greeting center */}
            <path
              d="M -9 -38 Q -25 -43 -32 -53"
              fill="none"
              stroke={INK}
              strokeWidth={2.7}
              strokeLinecap="round"
            />
            <circle cx={-32.5} cy={-54} r={2.6} fill={INK} />
            {/* Right arm giving cheerful wave */}
            <path
              d="M 9 -37 Q 23 -32 27 -41"
              fill="none"
              stroke={INK}
              strokeWidth={2.7}
              strokeLinecap="round"
            />
            <circle cx={27.3} cy={-42} r={2.6} fill={INK} />
          </>
        )}

        {/* Real brand icon torso — all three identical size! */}
        <g transform={pose === 'left' ? 'rotate(3 0 -37)' : pose === 'right' ? 'rotate(-3 0 -37)' : undefined}>
          <ComicBrandBody char={char} cx={0} cy={bodyCy} size={bodySize} />
        </g>
      </g>
    </g>
  );
};

const DEFAULT_POOL: ComicCharacterSpec[] = [
  { id: 'claude', name: 'Claude', color: '#d97706' },
  { id: 'codex', name: 'Codex', color: '#10b981' },
  { id: 'qoder', name: 'Qoder', color: '#6366f1' },
];

export const ModeComicStage: React.FC<{
  mode: 'coordinator' | 'peer';
  active?: boolean;
  compact?: boolean;
  lead?: ComicCharacterSpec | null;
  followers?: ComicCharacterSpec[];
  soloLead?: boolean;
  autoRecruit?: boolean;
  candidates?: ComicCharacterSpec[];
  peers?: ComicCharacterSpec[];
  className?: string;
}> = ({
  mode,
  active = false,
  compact = false,
  lead,
  followers,
  soloLead = false,
  autoRecruit = false,
  candidates,
  peers,
  className = '',
}) => {
  const { t } = useT(creationMessages);
  const patternId = React.useId();

  if (compact) {
    const resolvedLead = lead ?? DEFAULT_LEAD;
    const resolvedFollowers =
      followers && followers.length > 0 ? followers.slice(0, 3) : [];
    const resolvedPeers =
      peers && peers.length > 0 ? peers.slice(0, 4) : [];

    return (
      <div
        className={`ukihashi-comic-panel relative overflow-hidden rounded-xl border border-black/10 dark:border-white/10 ${
          active ? 'ukihashi-comic-active' : ''
        } ${className}`}
      >
        <svg
          viewBox="0 0 280 76"
          className="block h-[66px] w-full select-none"
          role="img"
          aria-label={mode === 'coordinator' ? t('comic.compactCoordAria') : t('comic.compactPeerAria')}
        >
          <defs>
            <pattern id={patternId} width="12" height="12" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="0.85" fill={INK} opacity="0.065" />
            </pattern>
          </defs>
          <rect width="280" height="76" fill="var(--ag-comic-paper)" />
          <rect width="280" height="76" fill={`url(#${patternId})`} />
          <path
            d="M 14 66 Q 140 64 266 66"
            fill="none"
            stroke={INK}
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity="0.28"
          />

          {mode === 'coordinator' ? (
            <>
              <LeaderWalker char={resolvedLead} x={212} groundY={65} scale={0.62} showBubble={false} />
              {autoRecruit ? (
                <>
                  {/* Dashed scouting beam from Leader toward candidate pool */}
                  <path
                    d="M 180 34 Q 146 18 118 30"
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth={1.6}
                    strokeDasharray="3.5 3"
                    strokeLinecap="round"
                    className="ukihashi-comic-dash"
                  />
                  <path
                    d="M 180 38 Q 126 30 70 36"
                    fill="none"
                    stroke={INK}
                    strokeWidth={1.2}
                    strokeDasharray="3 3.5"
                    strokeLinecap="round"
                    opacity={0.32}
                    className="ukihashi-comic-dash"
                  />
                  {(candidates && candidates.length > 0 ? candidates : DEFAULT_POOL)
                    .slice(0, 3)
                    .map((cand, idx) => {
                      const xs = [138, 94, 50];
                      const ys = [41, 44, 41];
                      const cx = xs[idx] ?? 50;
                      const cy = ys[idx] ?? 42;
                      return (
                        <g
                          key={`pool-${cand.id ?? cand.name}-${idx}`}
                          className={idx === 0 ? 'ukihashi-comic-bob-1' : idx === 1 ? 'ukihashi-comic-bob-2' : 'ukihashi-comic-bob-3'}
                          opacity={idx === 0 ? 0.95 : 0.68}
                        >
                          <ellipse cx={cx} cy={65} rx={11} ry={2.2} fill={INK} opacity={0.09} />
                          <circle
                            cx={cx}
                            cy={cy}
                            r={14.5}
                            fill="var(--ag-canvas)"
                            fillOpacity={idx === 0 ? 0.92 : 0.72}
                            stroke={idx === 0 ? '#f59e0b' : INK}
                            strokeWidth={idx === 0 ? 1.8 : 1.4}
                            strokeDasharray={idx === 0 ? undefined : '3 2.5'}
                          />
                          <ComicBrandBody char={cand} cx={cx} cy={cy} size={18} />
                          {idx === 0 && (
                            <g stroke="#f59e0b" strokeWidth={1.5} strokeLinecap="round">
                              <line x1={cx - 8} y1={cy - 18} x2={cx - 11} y2={cy - 21} />
                              <line x1={cx} y1={cy - 19} x2={cx} y2={cy - 23} />
                              <line x1={cx + 8} y1={cy - 18} x2={cx + 11} y2={cy - 21} />
                            </g>
                          )}
                        </g>
                      );
                    })}
                </>
              ) : soloLead || resolvedFollowers.length === 0 ? (
                <>
                  <GhostFollower x={136} groundY={65} scale={0.74} />
                  <GhostFollower x={82} groundY={65} scale={0.74} />
                </>
              ) : (
                resolvedFollowers.map((fw, idx) => {
                  const positions =
                    resolvedFollowers.length === 1
                      ? [136]
                      : resolvedFollowers.length === 2
                        ? [144, 92]
                        : [152, 106, 60];
                  return (
                    <FollowerWalker
                      key={`${fw.id ?? fw.name}-${idx}`}
                      char={fw}
                      x={positions[idx] ?? 70}
                      groundY={65}
                      scale={0.76}
                      phase={idx % 2 === 0 ? 1 : 2}
                      carryNote={idx === 0}
                    />
                  );
                })
              )}
              {followers && followers.length > 3 && (
                <text
                  x={28}
                  y={52}
                  textAnchor="middle"
                  fill={INK}
                  opacity={0.58}
                  fontSize={10}
                  fontWeight="700"
                  fontFamily="system-ui, -apple-system, sans-serif"
                >
                  +{followers.length - 3}
                </text>
              )}
            </>
          ) : resolvedPeers.length === 0 ? (
            <>
              <GhostFollower x={100} groundY={65} scale={0.84} />
              <GhostFollower x={180} groundY={65} scale={0.84} />
            </>
          ) : (
            <>
              {resolvedPeers.length >= 2 && (
                <path
                  d={
                    resolvedPeers.length === 2
                      ? 'M 105 22 Q 140 9 175 22'
                      : 'M 76 22 Q 140 6 204 22'
                  }
                  fill="none"
                  stroke={INK}
                  strokeWidth={1.4}
                  strokeDasharray="3.5 3"
                  strokeLinecap="round"
                  opacity={0.35}
                  className="ukihashi-comic-dash"
                />
              )}
              {resolvedPeers.map((member, idx) => {
                const count = resolvedPeers.length;
                const xs =
                  count === 1
                    ? [140]
                    : count === 2
                      ? [100, 180]
                      : count === 3
                        ? [76, 140, 204]
                        : [56, 112, 168, 224];
                const pose: 'left' | 'center' | 'right' =
                  count === 1
                    ? 'center'
                    : idx === 0
                      ? 'left'
                      : idx === count - 1
                        ? 'right'
                        : 'center';
                return (
                  <PeerBuddy
                    key={`${member.id ?? member.name}-${idx}`}
                    char={member}
                    x={xs[idx] ?? 140}
                    groundY={65}
                    pose={pose}
                    scale={count === 4 ? 0.64 : 0.72}
                  />
                );
              })}
              {peers && peers.length > 4 && (
                <text
                  x={260}
                  y={52}
                  textAnchor="middle"
                  fill={INK}
                  opacity={0.58}
                  fontSize={10}
                  fontWeight="700"
                  fontFamily="system-ui, -apple-system, sans-serif"
                >
                  +{peers.length - 4}
                </text>
              )}
            </>
          )}
        </svg>
      </div>
    );
  }

  // Full Step-1 hero comic panel
  const heroLead = lead ?? DEFAULT_LEAD;
  const heroFollowers = followers && followers.length > 0 ? followers : DEFAULT_FOLLOWERS;
  const heroPeers = peers && peers.length > 0 ? peers : DEFAULT_PEERS;

  return (
    <div
      className={`ukihashi-comic-panel relative overflow-hidden rounded-xl border border-black/10 dark:border-white/[0.12] ${
        active ? 'ukihashi-comic-active' : ''
      } ${className}`}
    >
      <svg
        viewBox="0 0 280 154"
        className="block h-[146px] w-full select-none"
        role="img"
        aria-label={
          mode === 'coordinator'
            ? t('comic.heroCoordAria')
            : t('comic.heroPeerAria')
        }
      >
        <defs>
          <pattern id={patternId} width="14" height="14" patternUnits="userSpaceOnUse">
            <circle cx="2.5" cy="2.5" r="0.95" fill={INK} opacity="0.065" />
          </pattern>
        </defs>

        {/* Warm editorial comic paper backdrop */}
        <rect width="280" height="154" fill="var(--ag-comic-paper)" />
        <rect width="280" height="154" fill={`url(#${patternId})`} />

        {/* Soft hand-drawn comic frame inner hairline */}
        <rect
          x="6"
          y="6"
          width="268"
          height="142"
          rx="8"
          fill="none"
          stroke={INK}
          strokeWidth="1"
          opacity="0.1"
        />

        {/* Subtle hand-drawn ground line */}
        <path
          d="M 18 132 Q 140 128 262 132"
          fill="none"
          stroke={INK}
          strokeWidth="1.9"
          strokeLinecap="round"
          opacity="0.34"
        />
        <path
          d="M 38 136 L 52 136 M 130 135.5 L 154 135.5 M 224 136.5 L 238 136.5"
          stroke={INK}
          strokeWidth="1.3"
          strokeLinecap="round"
          opacity="0.18"
        />

        {mode === 'coordinator' ? (
          <>
            {/* Faint forward trail dashes connecting followers to leader */}
            <path
              d="M 28 118 Q 108 112 162 115"
              fill="none"
              stroke={INK}
              strokeWidth="1.3"
              strokeDasharray="3 5"
              strokeLinecap="round"
              opacity="0.16"
            />
            {/* Two tiny comic sky clouds / speed ticks */}
            <path
              d="M 28 34 L 46 34 M 34 40 L 44 40"
              stroke={INK}
              strokeWidth="1.5"
              strokeLinecap="round"
              opacity="0.2"
            />

            {/* Smaller followers happily marching behind big Antigravity */}
            <FollowerWalker
              char={heroFollowers[1] ?? DEFAULT_FOLLOWERS[1]}
              x={58}
              groundY={131}
              phase={2}
            />
            <FollowerWalker
              char={heroFollowers[0] ?? DEFAULT_FOLLOWERS[0]}
              x={116}
              groundY={131}
              phase={1}
              showSpark
              carryNote
            />

            {/* Big Leader leading the squad */}
            <LeaderWalker char={heroLead} x={196} groundY={131} showBubble />
          </>
        ) : (
          <>
            {/* Dashed bi-directional collaboration arcs connecting all three equals */}
            <g className="ukihashi-comic-dash" fill="none" stroke={INK} strokeWidth="1.55" strokeDasharray="4 3.5" strokeLinecap="round" opacity="0.38">
              <path d="M 80 56 Q 104 37 122 48" />
              <path d="M 158 48 Q 176 37 200 56" />
              <path d="M 74 44 Q 140 16 206 44" opacity="0.55" />
            </g>

            {/* Little high-five comic sparks where hands meet! */}
            <g stroke="#f59e0b" strokeWidth="1.8" strokeLinecap="round" opacity="0.85">
              <line x1="100" y1="71" x2="100" y2="65" />
              <line x1="95" y1="74" x2="91" y2="70" />
              <line x1="105" y1="74" x2="109" y2="70" />

              <line x1="180" y1="71" x2="180" y2="65" />
              <line x1="175" y1="74" x2="171" y2="70" />
              <line x1="185" y1="74" x2="189" y2="70" />
            </g>

            {/* Crisp miniature speech bubbles above the three equal peers */}
            <g className="ukihashi-comic-float-1" transform="translate(56, 46)">
              <rect x={-16} y={-11} width={32} height={20} rx={9} fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.65} />
              <path d="M 2 9 L 5 14 L 8 9 Z" fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
              <line x1={2.5} y1={8.4} x2={7.5} y2={8.4} stroke="var(--ag-canvas)" strokeWidth={2} />
              <line x1={-8} y1={-3} x2={8} y2={-3} stroke={INK} strokeWidth={1.6} strokeLinecap="round" />
              <line x1={-8} y1={2} x2={3} y2={2} stroke={INK} strokeWidth={1.6} strokeLinecap="round" />
            </g>

            <g className="ukihashi-comic-float-2" transform="translate(140, 38)">
              <rect x={-17} y={-11} width={34} height={20} rx={9.5} fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.65} />
              <path d="M -3 9 L 0 14 L 3 9 Z" fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
              <line x1={-2.5} y1={8.4} x2={2.5} y2={8.4} stroke="var(--ag-canvas)" strokeWidth={2} />
              <text
                x={0}
                y={2.5}
                textAnchor="middle"
                fill={INK}
                fontSize={11}
                fontWeight="800"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                @
              </text>
            </g>

            <g className="ukihashi-comic-float-3" transform="translate(224, 46)">
              <rect x={-16} y={-11} width={32} height={20} rx={9} fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.65} />
              <path d="M -8 9 L -5 14 L -2 9 Z" fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
              <line x1={-7.5} y1={8.4} x2={-2.5} y2={8.4} stroke="var(--ag-canvas)" strokeWidth={2} />
              <path
                d="M -5 -1 L -1 3 L 6 -5"
                fill="none"
                stroke="#10b981"
                strokeWidth={2.1}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>

            {/* Three EQUAL-size peer buddies standing shoulder-to-shoulder */}
            <PeerBuddy char={heroPeers[0] ?? DEFAULT_PEERS[0]} x={64} groundY={131} pose="left" />
            <PeerBuddy char={heroPeers[1] ?? DEFAULT_PEERS[1]} x={140} groundY={131} pose="center" />
            <PeerBuddy char={heroPeers[2] ?? DEFAULT_PEERS[2]} x={216} groundY={131} pose="right" />
          </>
        )}
      </svg>
    </div>
  );
};

/**
 * Step-2 Coordinator Delegation Comic Panel (exact same ink-and-paper hand-drawn style as ModeComicStage):
 * - `manual`: user checks off specific teammates (emerald ✓ badges + checklist) beside the crowned Lead.
 * - `auto`: crowned Lead dynamically summons/picks agents on demand from the local agent pool.
 */
export const DelegationComicStage: React.FC<{
  workerMode: 'manual' | 'auto';
  active?: boolean;
  lead?: ComicCharacterSpec | null;
  candidates?: ComicCharacterSpec[];
  className?: string;
}> = ({ workerMode, active = false, lead, candidates, className = '' }) => {
  const { t, locale } = useT(creationMessages);
  const patternId = React.useId();
  const heroLead = lead ?? DEFAULT_LEAD;
  const pool = (candidates && candidates.length > 0 ? candidates : DEFAULT_POOL).slice(0, 3);
  const c0 = pool[0] ?? DEFAULT_POOL[0];
  const c1 = pool[1] ?? DEFAULT_POOL[1];
  const c2 = pool[2] ?? DEFAULT_POOL[2];

  return (
    <div
      className={`ukihashi-comic-panel relative overflow-hidden rounded-xl border border-black/10 dark:border-white/[0.12] ${
        active ? 'ukihashi-comic-active' : ''
      } ${className}`}
    >
      <svg
        viewBox="0 0 280 154"
        className="block h-[146px] w-full select-none"
        role="img"
        aria-label={
          workerMode === 'manual'
            ? t('comic.delegationManualAria')
            : t('comic.delegationAutoAria')
        }
      >
        <defs>
          <pattern id={patternId} width="14" height="14" patternUnits="userSpaceOnUse">
            <circle cx="2.5" cy="2.5" r="0.95" fill={INK} opacity="0.065" />
          </pattern>
        </defs>

        {/* Warm editorial comic paper backdrop */}
        <rect width="280" height="154" fill="var(--ag-comic-paper)" />
        <rect width="280" height="154" fill={`url(#${patternId})`} />

        {/* Soft hand-drawn comic frame inner hairline */}
        <rect
          x="6"
          y="6"
          width="268"
          height="142"
          rx="8"
          fill="none"
          stroke={INK}
          strokeWidth="1"
          opacity="0.1"
        />

        {/* Subtle hand-drawn ground line */}
        <path
          d="M 18 132 Q 140 128 262 132"
          fill="none"
          stroke={INK}
          strokeWidth="1.9"
          strokeLinecap="round"
          opacity="0.34"
        />
        <path
          d="M 36 136 L 52 136 M 126 135.5 L 154 135.5 M 222 136.5 L 240 136.5"
          stroke={INK}
          strokeWidth="1.3"
          strokeLinecap="round"
          opacity="0.18"
        />

        {workerMode === 'manual' ? (
          <>
            {/* Cute miniature human checklist card hovering above the chosen squad */}
            <g className="ukihashi-comic-float-1" transform="translate(86, 36)">
              <rect
                x={-34}
                y={-18}
                width={68}
                height={34}
                rx={7}
                fill="var(--ag-canvas)"
                stroke={INK}
                strokeWidth={1.7}
              />
              {/* Clipboard clip */}
              <rect x={-10} y={-22} width={20} height={7} rx={3} fill="#e4e4e7" stroke={INK} strokeWidth={1.4} />
              {/* Row 1 checked */}
              <rect x={-25} y={-9} width={8.5} height={8.5} rx={2} fill="#10b981" stroke={INK} strokeWidth={1.2} />
              <path d="M -23 -4.6 L -21 -2.7 L -18 -6.6" fill="none" stroke="#ffffff" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
              <line x1={-12} y1={-4.8} x2={23} y2={-4.8} stroke={INK} strokeWidth={1.8} strokeLinecap="round" opacity={0.78} />
              {/* Row 2 checked */}
              <rect x={-25} y={3.5} width={8.5} height={8.5} rx={2} fill="#10b981" stroke={INK} strokeWidth={1.2} />
              <path d="M -23 7.9 L -21 9.8 L -18 5.9" fill="none" stroke="#ffffff" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
              <line x1={-12} y1={7.8} x2={16} y2={7.8} stroke={INK} strokeWidth={1.8} strokeLinecap="round" opacity={0.78} />
            </g>

            {/* Subtle dashed selection links from checklist down to the two picked workers */}
            <g stroke="#10b981" strokeWidth={1.5} strokeDasharray="3 3" strokeLinecap="round" opacity={0.55}>
              <path d="M 68 54 Q 60 66 57 73" fill="none" />
              <path d="M 104 54 Q 112 66 116 73" fill="none" />
            </g>

            {/* Checked follower 1 & 2 standing neatly in line */}
            <FollowerWalker char={c1} x={56} groundY={131} phase={2} />
            <g transform="translate(56, 76)">
              <circle cx={0} cy={0} r={8.5} fill="#10b981" stroke={INK} strokeWidth={1.5} />
              <path d="M -3.5 0.2 L -0.9 2.9 L 3.8 -2.7" fill="none" stroke="#ffffff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            </g>

            <FollowerWalker char={c0} x={118} groundY={131} phase={1} carryNote />
            <g transform="translate(118, 76)">
              <circle cx={0} cy={0} r={8.5} fill="#10b981" stroke={INK} strokeWidth={1.5} />
              <path d="M -3.5 0.2 L -0.9 2.9 L 3.8 -2.7" fill="none" stroke="#ffffff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            </g>

            {/* Crowned Leader waving with custom speech bubble */}
            <LeaderWalker char={heroLead} x={202} groundY={131} scale={0.95} showBubble={false} />
            <g transform="translate(198, 29)">
              <rect x={-32} y={-14} width={60} height={21} rx={10.5} fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.7} />
              <path d="M -1 7 L -4 13 L 5 7 Z" fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.6} strokeLinejoin="round" />
              <path d="M -0.5 6.4 L 4.5 6.4" stroke="var(--ag-canvas)" strokeWidth={2.2} />
              <text
                x={-2}
                y={0}
                textAnchor="middle"
                fill={INK}
                fontSize={locale === 'zh-CN' ? 9.2 : 8.6}
                fontWeight="700"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                {t('comic.delegationManualBubble')}
              </text>
            </g>
          </>
        ) : (
          <>
            {/* Dashed candidate agent pool enclosure on the right */}
            <rect
              x={146}
              y={24}
              width={114}
              height={94}
              rx={16}
              fill="var(--ag-canvas)"
              fillOpacity={0.48}
              stroke={INK}
              strokeWidth={1.5}
              strokeDasharray="4.5 3.5"
              opacity={0.45}
            />
            <text
              x={203}
              y={38}
              textAnchor="middle"
              fill={INK}
              opacity={0.48}
              fontSize={locale === 'ja-JP' ? 7.6 : 8.2}
              fontWeight="700"
              fontFamily="system-ui, -apple-system, sans-serif"
            >
              {t('comic.delegationPoolLabel')}
            </text>

            {/* Playful amber summoning arcs radiating from Leader to candidate pool */}
            <g className="ukihashi-comic-dash" fill="none" strokeLinecap="round">
              <path d="M 105 70 Q 134 48 164 60" stroke="#f59e0b" strokeWidth={2} strokeDasharray="4 3" />
              <path d="M 108 78 Q 146 76 196 86" stroke={INK} strokeWidth={1.35} strokeDasharray="3.5 3.5" opacity={0.32} />
              <path d="M 104 66 Q 158 34 222 58" stroke={INK} strokeWidth={1.35} strokeDasharray="3.5 3.5" opacity={0.28} />
            </g>

            {/* Standby pool candidate B (top-right) */}
            <g transform="translate(232, 66)" opacity={0.78}>
              <g className="ukihashi-comic-bob-2">
                <circle cx={0} cy={0} r={16} fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.5} strokeDasharray="3.2 2.6" />
                <ComicBrandBody char={c1} cx={0} cy={0} size={20} />
              </g>
            </g>

            {/* Standby pool candidate C (bottom-right) */}
            <g transform="translate(216, 100)" opacity={0.72}>
              <g className="ukihashi-comic-bob-3">
                <circle cx={0} cy={0} r={14.5} fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.4} strokeDasharray="3.2 2.6" />
                <ComicBrandBody char={c2} cx={0} cy={0} size={18} />
              </g>
            </g>

            {/* Highlighted summoned candidate A popping out with golden halo & sparkles */}
            <g transform="translate(174, 73)">
              <g className="ukihashi-comic-bob-1">
                <circle cx={0} cy={0} r={20} fill="#fef3c7" stroke="#f59e0b" strokeWidth={2.1} />
                <ComicBrandBody char={c0} cx={0} cy={0} size={25} />
                <g stroke="#f59e0b" strokeWidth={1.8} strokeLinecap="round">
                  <line x1={-15} y1={-18} x2={-19} y2={-22} />
                  <line x1={0} y1={-24} x2={0} y2={-29} />
                  <line x1={15} y1={-18} x2={19} y2={-22} />
                </g>
                {/* Tiny badge */}
                <rect x={-16} y={13} width={32} height={12} rx={6} fill="#f59e0b" stroke={INK} strokeWidth={1.2} />
                <text
                  x={0}
                  y={21.5}
                  textAnchor="middle"
                  fill={INK}
                  fontSize={7.4}
                  fontWeight="800"
                  fontFamily="system-ui, -apple-system, sans-serif"
                >
                  {t('comic.delegationSummonBadge')}
                </text>
              </g>
            </g>

            {/* Big Crowned Leader facing right toward the pool with scouting wand */}
            <g transform="translate(68, 131) scale(0.95)">
              <ellipse cx={2} cy={1} rx={24} ry={4} fill={INK} opacity={0.11} />
              <g className="ukihashi-comic-stride-lead">
                {/* Back & front legs */}
                <path d="M -10 -31 Q -16 -15 -21 -5" fill="none" stroke={INK} strokeWidth={3.2} strokeLinecap="round" />
                <ellipse cx={-23} cy={-3.5} rx={5.6} ry={3} transform="rotate(18 -23 -3.5)" fill={INK} />
                <path d="M 10 -31 Q 15 -14 19 -3" fill="none" stroke={INK} strokeWidth={3.2} strokeLinecap="round" />
                <ellipse cx={23} cy={-2.2} rx={6} ry={3} transform="rotate(-8 23 -2.2)" fill={INK} />

                {/* Left arm on hip */}
                <path d="M -13 -47 Q -30 -40 -21 -30" fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />

                {/* Right arm raising amber scouting / summon star-wand */}
                <g className="ukihashi-comic-arm-flag" style={{ transformOrigin: '12px -48px' }}>
                  <path d="M 12 -48 Q 27 -52 35 -61" fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round" />
                  <path d="M 34 -59 L 47 -76" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
                  {/* Tiny comic 4-point star at wand tip */}
                  <path
                    d="M 48 -84 L 50.5 -78.5 L 56 -76 L 50.5 -73.5 L 48 -68 L 45.5 -73.5 L 40 -76 L 45.5 -78.5 Z"
                    fill="#fbbf24"
                    stroke={INK}
                    strokeWidth={1.5}
                    strokeLinejoin="round"
                  />
                  <circle cx={35} cy={-61} r={3} fill={INK} />
                </g>

                {/* Brand icon body */}
                <g transform="rotate(4 0 -48)">
                  <ComicBrandBody char={heroLead} cx={0} cy={-48} size={52} />
                </g>

                {/* Crown */}
                <g transform="translate(2, -78) rotate(8)">
                  <path
                    d="M -9 4 L -11 -5 L -4 0 L 0 -8 L 4 0 L 11 -5 L 9 4 Z"
                    fill="#fbbf24"
                    stroke={INK}
                    strokeWidth={1.9}
                    strokeLinejoin="round"
                  />
                  <circle cx={0} cy={-9.2} r={1.3} fill={INK} />
                </g>
              </g>
            </g>

            {/* Speech bubble above Leader */}
            <g transform="translate(70, 29)">
              <rect
                x={locale === 'zh-CN' ? -30 : -33}
                y={-14}
                width={locale === 'zh-CN' ? 60 : 66}
                height={21}
                rx={10.5}
                fill="var(--ag-canvas)"
                stroke={INK}
                strokeWidth={1.7}
              />
              <path d="M -2 7 L -5 13 L 4 7 Z" fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.6} strokeLinejoin="round" />
              <path d="M -1.5 6.4 L 3.5 6.4" stroke="var(--ag-canvas)" strokeWidth={2.2} />
              <text
                x={0}
                y={0}
                textAnchor="middle"
                fill={INK}
                fontSize={locale === 'zh-CN' ? 9.2 : 8.2}
                fontWeight="700"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                {t('comic.delegationAutoBubble')}
              </text>
            </g>
          </>
        )}
      </svg>
    </div>
  );
};

/**
 * Miniature Renaissance-era Abstract / Cubist Mona Lisa artwork (0..60 × 0..80)
 * held by Claude in the Broadcast comic panel.
 */
const MonaLisaRenaissanceAbstract: React.FC<{ uid: string }> = ({ uid }) => {
  const bgId = `${uid}-claude-bg`;
  const skinLightId = `${uid}-claude-sk1`;
  const skinWarmId = `${uid}-claude-sk2`;
  return (
    <g>
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#dfc078" />
          <stop offset="52%" stopColor="#b99c5d" />
          <stop offset="100%" stopColor="#6b7a5c" />
        </linearGradient>
        <linearGradient id={skinLightId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fce4ad" />
          <stop offset="100%" stopColor="#e4ab5a" />
        </linearGradient>
        <linearGradient id={skinWarmId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#df8547" />
          <stop offset="100%" stopColor="#b5592b" />
        </linearGradient>
      </defs>

      {/* Fragmented Renaissance Tuscan oil landscape backdrop */}
      <rect width="60" height="80" fill={`url(#${bgId})`} />
      <polygon points="0,0 33,0 24,22 0,27" fill="#e7ca84" opacity="0.72" />
      <polygon points="33,0 60,0 60,26 40,19" fill="#889b7e" opacity="0.68" />
      {/* Abstracted Tuscan hills & winding ochre river */}
      <polygon points="0,27 19,20 25,40 0,44" fill="#5b6845" />
      <polygon points="37,24 60,18 60,42 36,39" fill="#4c6861" />
      <polygon points="0,42 20,37 16,52 0,54" fill="#d89245" opacity="0.82" />
      <polygon points="41,38 60,34 60,51 42,50" fill="#c68943" opacity="0.76" />
      {/* Tiny geometric Renaissance arched stone bridge */}
      <path d="M 43 45 Q 50 38.5 57 45" fill="none" stroke="#2c1d12" strokeWidth="1.2" opacity="0.65" />
      {/* Subtle Renaissance golden-ratio perspective construction lines */}
      <g stroke="#fff3c4" strokeWidth="0.45" opacity="0.34">
        <line x1="0" y1="26" x2="60" y2="26" />
        <line x1="30" y1="0" x2="30" y2="80" />
        <line x1="10" y1="0" x2="54" y2="52" />
      </g>

      {/* Dark umber Renaissance hair & veil shattered into angular cubist facets */}
      <polygon points="15,24 22,8.5 38,8.5 46,23 48,47 38,48 13,47" fill="#2b1710" stroke="#18100c" strokeWidth="1.1" strokeLinejoin="round" />
      <polygon points="15,24 21,11 27,13 19,39 13,45" fill="#572e1a" />
      <polygon points="37,9.5 46,23 48,45 39,40 41,19" fill="#6b3820" />
      <polygon points="21,11 30.5,7.5 39,11 34,15 24,15" fill="#432214" />

      {/* Cubist split-plane neck & warm Renaissance décolletage */}
      <polygon points="24,36 37,36 42,50 18,50" fill="#e5b36b" stroke="#23160f" strokeWidth="0.9" />
      <polygon points="31,37 37,37 42,50 30,49" fill="#c77a3f" />

      {/* Iconic Picasso-meets-Da-Vinci faceted face (dual color plane split!) */}
      {/* Left sunlit Renaissance ochre plane */}
      <polygon points="19,17 31,13 30,39 21,35 18,26" fill={`url(#${skinLightId})`} stroke="#23160f" strokeWidth="1.05" strokeLinejoin="round" />
      {/* Right shifted burnt-terracotta Cubist plane */}
      <polygon points="31,13 42,18 41,33 30,39 29,25" fill={`url(#${skinWarmId})`} stroke="#23160f" strokeWidth="1.05" strokeLinejoin="round" />
      {/* Cheek & brow geometric highlight facets */}
      <polygon points="20,18 29,15 28,22 20,23" fill="#fff0c2" opacity="0.62" />
      <polygon points="32,26 40,24 38,32 31,35" fill="#e99d5e" opacity="0.7" />

      {/* Left eye (front-facing almond, slightly lower) */}
      <polygon points="20.5,24.8 24.8,22.8 28.5,24.8 24.6,26.8" fill="#fffaf0" stroke="#1e130c" strokeWidth="0.95" />
      <circle cx="24.5" cy="24.8" r="1.45" fill="#1e130c" />
      <circle cx="23.9" cy="24.2" r="0.45" fill="var(--ag-canvas)" />
      <path d="M 20 21.5 L 28.5 21.2" stroke="#2c1810" strokeWidth="1.05" strokeLinecap="round" />

      {/* Right eye (Picasso-style offset higher & profile-tilted!) */}
      <polygon points="32.2,21.8 36.6,19.7 40.3,21.9 36.2,23.9" fill="#fff6e0" stroke="#1e130c" strokeWidth="0.95" />
      <circle cx="35.8" cy="21.8" r="1.5" fill="#1e130c" />
      <circle cx="35.2" cy="21.2" r="0.45" fill="var(--ag-canvas)" />
      <path d="M 32 18.6 L 40.2 19.6" stroke="#2c1810" strokeWidth="1.05" strokeLinecap="round" />

      {/* Bold angular Cubist nose bridge dividing the face */}
      <polygon points="30.5,16 32.8,28.5 26.8,29.5 28.8,21" fill="#f3be72" stroke="#1e130c" strokeWidth="0.95" strokeLinejoin="round" />
      <polygon points="30.5,16 33.4,28.5 30.2,29.2" fill="#9c4822" opacity="0.75" />

      {/* Enigmatic split Mona Lisa smile */}
      <path d="M 24.8 32.8 Q 30.2 35.6 35.4 32.2" fill="none" stroke="#23140d" strokeWidth="1.35" strokeLinecap="round" />
      <polygon points="26.5,33.4 30.2,35.4 33.8,33.1 30.1,33.8" fill="#b4432a" opacity="0.82" />

      {/* Abstracted dark olive Renaissance gown with sweeping faceted drapery */}
      <polygon points="5,80 11,50 22,47 39,47 50,51 56,80" fill="#22271b" stroke="#161410" strokeWidth="1.1" />
      {/* Pleated Renaissance bodice facets */}
      <polygon points="15,49 32,48 27,63 12,60" fill="#3c452e" stroke="#161410" strokeWidth="0.85" />
      <polygon points="19,50 28,49.5 25,60 17,59" fill="#525d3f" opacity="0.72" />
      {/* Sweeping geometric Renaissance shoulder mantle (flowing diagonal triangles) */}
      <polygon points="36,47 50,51 54,67 34,63" fill="#2e3523" stroke="#161410" strokeWidth="0.9" />
      <polygon points="37,47 47,50 38,61 30,58" fill="#7c6334" stroke="#1e140c" strokeWidth="0.8" opacity="0.88" />
      <polygon points="41,51 50,54 45,63 36,61" fill="#564526" opacity="0.82" />
      {/* Warm ochre Renaissance sleeves */}
      <polygon points="4,72 13,59 19,65 11,76" fill="#c9893d" stroke="#1e140c" strokeWidth="0.9" />
      <polygon points="42,67 54,66 56,77 41,76" fill="#bd7c32" stroke="#1e140c" strokeWidth="0.9" />

      {/* Iconic Mona Lisa folded hands rendered as crisp geometric cubist blocks */}
      <polygon points="16,65 36,63 42,72 30,75 18,72" fill="#f0be74" stroke="#1e130c" strokeWidth="1.05" strokeLinejoin="round" />
      <polygon points="13,71 28,69 27,78 13,77" fill="#d98c4c" stroke="#1e130c" strokeWidth="1.05" strokeLinejoin="round" />
      <line x1="29" y1="67" x2="38" y2="70" stroke="#23160f" strokeWidth="0.85" />
      <line x1="27" y1="70" x2="36" y2="73" stroke="#23160f" strokeWidth="0.85" />
      {/* Dark wooden chair arm */}
      <rect x="18" y="75.5" width="32" height="5" fill="#3a2315" stroke="#18100c" strokeWidth="0.9" />
    </g>
  );
};

/**
 * Miniature 1990s Japanese Cel-Shaded Anime Mona Lisa artwork (0..60 × 0..80)
 * held by Gemini / Antigravity in the Broadcast comic panel.
 */
const MonaLisaJapaneseCel: React.FC<{ uid: string }> = ({ uid }) => {
  const skyId = `${uid}-cel-sky`;
  return (
    <g>
      <defs>
        <linearGradient id={skyId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2aa8f2" />
          <stop offset="56%" stopColor="#bae6fd" />
          <stop offset="100%" stopColor="#fef3c7" />
        </linearGradient>
      </defs>

      {/* Bright retro 90s hand-painted anime cel sky & puffy clouds */}
      <rect width="60" height="80" fill={`url(#${skyId})`} />
      <path d="M -2 23 Q 5 15 12 18.5 Q 17 14 22 20.5 L 22 26.5 L -2 26.5 Z" fill="var(--ag-canvas)" />
      <path d="M -2 24.5 L 22 24.5 L 22 26.5 L -2 26.5 Z" fill="#93c5fd" opacity="0.7" />
      <path d="M 39 20.5 Q 45 13 52 16.5 Q 57 13.5 62 19.5 L 62 25.5 L 39 25.5 Z" fill="var(--ag-canvas)" />
      <path d="M 39 23.5 L 62 23.5 L 62 25.5 L 39 25.5 Z" fill="#93c5fd" opacity="0.7" />

      {/* Ghibli-style green Tuscan hills with crisp two-tone cel shadow */}
      <path d="M 0 38 Q 14 29 29 36.5 Q 45 28 60 35.5 L 60 56 L 0 56 Z" fill="#4ade80" stroke="#15803d" strokeWidth="0.7" />
      <path d="M 0 43.5 Q 17 37.5 31 44.5 Q 47 38.5 60 42.5 L 60 56 L 0 56 Z" fill="#22c55e" />
      {/* Winding aqua river ribbon */}
      <path d="M 2 50 Q 12 45 18 49 M 43 46.5 Q 51 43.5 58 47.5" fill="none" stroke="#67e8f9" strokeWidth="2.3" strokeLinecap="round" />

      {/* Classic 90s anime flowing dark hair silhouette */}
      <path
        d="M 13 28 C 12 13, 19.5 6.5, 30 6.5 C 40.5 6.5, 48 13, 47 28 C 48 37, 50 45, 48.5 52 L 11.5 52 C 10 45, 12 37, 13 28 Z"
        fill="#33233b"
        stroke="#18121f"
        strokeWidth="1.15"
      />
      {/* Hard-edged dark cel hair shadow on right */}
      <path d="M 37.5 9.5 C 44.5 13, 46.5 21, 46.5 32 L 47.5 51 L 38 51 L 40.5 24 Z" fill="#1f1326" />

      {/* Delicate anime neck & collarbone with razor-sharp cel chin shadow */}
      <path d="M 24.5 38.5 L 35.5 38.5 L 38.5 51 L 21.5 51 Z" fill="#ffeedd" stroke="#18121f" strokeWidth="0.9" />
      <path d="M 25 39.2 Q 30 43.2 35 39.2 L 35.8 43 Q 30 45.2 24.2 42.5 Z" fill="#f1bba0" />

      {/* Classic 90s cel-anime face (sleek jawline, delicate chin) */}
      <path
        d="M 18 24 C 18 15, 22.8 11.5, 30 11.5 C 37.2 11.5, 42 15, 42 24 C 42 31.8, 36 39, 30 40 C 24 39, 18 31.8, 18 24 Z"
        fill="#fff0e0"
        stroke="#18121f"
        strokeWidth="1.1"
      />
      {/* Hard-edged flat cel shadow along right cheek & jaw */}
      <path
        d="M 37 14 C 40.5 17, 41.5 22, 41.2 27.5 C 40.5 33, 35.5 38.2, 30 39.4 C 34.4 36.5, 37.6 32, 37.9 25.5 C 38.1 20, 37 16, 35 13.5 Z"
        fill="#f2bfa3"
      />

      {/* Center-parted flowing anime bangs + signature jagged cel-animation glossy sheen! */}
      <path
        d="M 15 27 C 15.5 14.5, 20.8 7.5, 30 7.5 C 39.2 7.5, 44.5 14.5, 45 27 C 42.5 20.5, 38.8 16.5, 31 14.8 L 30 17.5 L 29 14.8 C 21.2 16.5, 17.5 20.5, 15 27 Z"
        fill="#442d4f"
        stroke="#18121f"
        strokeWidth="1.05"
      />
      {/* Classic 90s anime cel zigzag hair highlight band */}
      <path d="M 18.2 16.5 Q 23 11.8 28.5 12.2 L 26.8 14.6 Q 23.2 14.4 19.8 17.5 Z" fill="#f3e8ff" opacity="0.92" />
      <path d="M 31.5 12.2 Q 37 11.8 41.8 16.5 L 40.2 17.5 Q 36.8 14.4 33.2 14.6 Z" fill="#e9d5ff" opacity="0.86" />
      {/* Pointed anime side-lock strands framing cheeks */}
      <path d="M 17.8 20 C 15.8 27, 16.5 35.5, 20.2 41 C 18.4 34.5, 18.6 27, 20 22 Z" fill="#442d4f" stroke="#18121f" strokeWidth="0.85" />
      <path d="M 42.2 20 C 44.2 27, 43.5 35.5, 39.8 41 C 41.6 34.5, 41.4 27, 40 22 Z" fill="#33233b" stroke="#18121f" strokeWidth="0.85" />

      {/* Authentic 90s Japanese Cel Anime Eyes (sleek tapering lashes + glossy multi-tone iris) */}
      <path d="M 20.2 21.2 Q 23.8 19.8 27.2 20.8" fill="none" stroke="#2c1b33" strokeWidth="0.85" strokeLinecap="round" />
      <path d="M 32.8 20.8 Q 36.2 19.8 39.8 21.2" fill="none" stroke="#2c1b33" strokeWidth="0.85" strokeLinecap="round" />
      {/* Delicate eyelid crease lines */}
      <path d="M 21 22.8 Q 24 21.6 27 22.6" fill="none" stroke="#9e6d5d" strokeWidth="0.55" strokeLinecap="round" />
      <path d="M 33 22.6 Q 36 21.6 39 22.8" fill="none" stroke="#9e6d5d" strokeWidth="0.55" strokeLinecap="round" />

      {/* Left anime eye */}
      <path d="M 20.4 26.2 Q 24 22.5 27.6 25.8 Q 27.2 29.4 24 29.6 Q 20.8 29.4 20.4 26.2 Z" fill="var(--ag-canvas)" />
      <ellipse cx="24.2" cy="26.5" rx="2.75" ry="3.1" fill="#5e3a78" />
      <path d="M 21.5 26.3 A 2.75 3.1 0 0 1 26.9 26.3 Z" fill="#261538" />
      <ellipse cx="24.2" cy="28" rx="1.65" ry="1.05" fill="#d8b4fe" />
      <circle cx="24.2" cy="26.5" r="0.95" fill="#140a1f" />
      {/* Winged upper cel eyelash & subtle lower lash */}
      <path d="M 19.3 25.4 Q 23.8 21.8 28 25.3" fill="none" stroke="#18121f" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M 21.8 29.6 Q 24.2 30.1 26.5 29.5" fill="none" stroke="#18121f" strokeWidth="0.7" strokeLinecap="round" />
      {/* Crisp white cel specular highlights */}
      <circle cx="22.6" cy="25.2" r="1.1" fill="var(--ag-canvas)" />
      <circle cx="25.6" cy="28.1" r="0.55" fill="var(--ag-canvas)" />

      {/* Right anime eye */}
      <path d="M 32.4 25.8 Q 36 22.5 39.6 26.2 Q 39.2 29.4 36 29.6 Q 32.8 29.4 32.4 25.8 Z" fill="var(--ag-canvas)" />
      <ellipse cx="35.8" cy="26.5" rx="2.75" ry="3.1" fill="#5e3a78" />
      <path d="M 33.1 26.3 A 2.75 3.1 0 0 1 38.5 26.3 Z" fill="#261538" />
      <ellipse cx="35.8" cy="28" rx="1.65" ry="1.05" fill="#d8b4fe" />
      <circle cx="35.8" cy="26.5" r="0.95" fill="#140a1f" />
      <path d="M 32 25.3 Q 36.2 21.8 40.7 25.4" fill="none" stroke="#18121f" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M 33.5 29.5 Q 35.8 30.1 38.2 29.6" fill="none" stroke="#18121f" strokeWidth="0.7" strokeLinecap="round" />
      <circle cx="34.2" cy="25.2" r="1.1" fill="var(--ag-canvas)" />
      <circle cx="37.2" cy="28.1" r="0.55" fill="var(--ag-canvas)" />

      {/* Delicate anime blush ovals with classic diagonal hatch lines + cute dot nose */}
      <ellipse cx="21.4" cy="31.5" rx="2.4" ry="1.15" fill="#fda4af" opacity="0.72" />
      <ellipse cx="38.6" cy="31.5" rx="2.4" ry="1.15" fill="#fda4af" opacity="0.72" />
      <path d="M 29.8 30.2 L 29.5 31.3" stroke="#bf826a" strokeWidth="0.8" strokeLinecap="round" />
      {/* Enigmatic gentle Mona Lisa anime smile */}
      <path d="M 26.8 34.6 Q 30 36.7 33.4 34.4" fill="none" stroke="#3b1d24" strokeWidth="1.05" strokeLinecap="round" />

      {/* Cel-shaded Renaissance dress & graceful flowing sleeves */}
      <path
        d="M 7 80 L 12 52 Q 19 47.5 22 48.5 L 38 48.5 Q 41 47.5 48 52 L 53 80 Z"
        fill="#3a5345"
        stroke="#18121f"
        strokeWidth="1.15"
      />
      {/* Crisp two-tone cel shadow across right side of gown */}
      <path d="M 34 49 L 48 52 L 53 80 L 31 80 Z" fill="#23342b" />
      {/* Golden-cream neckline trim */}
      <path d="M 21 48.5 Q 30 52.5 39 48.5" fill="none" stroke="#fde68a" strokeWidth="1.5" strokeLinecap="round" />
      {/* Curved cel-shaded golden sleeves */}
      <path d="M 6 75 Q 10 61 19 63.5 Q 18 71 14 76 L 6 77 Z" fill="#eab308" stroke="#18121f" strokeWidth="0.95" />
      <path d="M 41 66.5 Q 49 65 53 71 L 54 76.5 L 40 76.5 Z" fill="#ca8a04" stroke="#18121f" strokeWidth="0.95" />
      {/* Flowing cel-shaded shoulder shawl */}
      <path d="M 38 47.5 Q 48.5 52.5 45.5 66 L 34 62.5 Q 39 54 36 48.5 Z" fill="#4c6b59" stroke="#18121f" strokeWidth="0.95" />

      {/* Graceful cel-shaded Mona Lisa folded hands */}
      <path d="M 16 67.5 Q 27 63.5 39 67.5 Q 41.5 71 36 74 L 22 73 Z" fill="#fff0e0" stroke="#18121f" strokeWidth="1" strokeLinejoin="round" />
      <path d="M 13 73.5 Q 20 69.5 29 72.5 L 26 78 L 14 78 Z" fill="#f2bfa3" stroke="#18121f" strokeWidth="1" strokeLinejoin="round" />
      {/* Wooden armrest */}
      <rect x="18" y="76" width="32" height="4.5" fill="#7c4a2b" stroke="#18121f" strokeWidth="0.9" />

      {/* Retro 90s anime cel 4-point sparkles */}
      <path d="M 9 11.5 L 10.2 14.3 L 13 15.5 L 10.2 16.7 L 9 19.5 L 7.8 16.7 L 5 15.5 L 7.8 14.3 Z" fill="var(--ag-canvas)" stroke="#0284c7" strokeWidth="0.55" />
      <path d="M 52 24.5 L 52.8 26.3 L 54.6 27.1 L 52.8 27.9 L 52 29.7 L 51.2 27.9 L 49.4 27.1 L 51.2 26.3 Z" fill="#fef08a" stroke="#ca8a04" strokeWidth="0.5" />
    </g>
  );
};

/**
 * Step-2 Peer Collaboration Guide Comic Panel (same ink-and-paper hand-drawn style):
 * - `mention`: user acts as host, calling out `@` one buddy who pops up while peers wait quietly.
 * - `broadcast`: three models each proudly holding up their own Mona Lisa (Claude: Renaissance Abstract,
 *   Gemini/Antigravity: Japanese Cel Anime, GPT/Codex: Realistic Oil).
 * - `round_robin`: three models on a factory assembly line tightening screws, sweating profusely, looping until `[DONE]`.
 */
export const PeerStrategyComicStage: React.FC<{
  strategy: 'mention' | 'broadcast' | 'round_robin';
  active?: boolean;
  peers?: ComicCharacterSpec[];
  className?: string;
}> = ({ strategy, active = false, peers, className = '' }) => {
  const { t, locale } = useT(creationMessages);
  const patternId = React.useId();
  const uid = React.useId().replace(/:/g, '');
  const trio = [
    peers?.[0] ?? DEFAULT_PEERS[0],
    peers?.[1] ?? DEFAULT_PEERS[1],
    peers?.[2] ?? DEFAULT_PEERS[2],
  ];

  const renderMiniLegs = (x: number, y: number, arch: boolean) => {
    const lx = arch ? -7.5 : -4;
    const rx = arch ? 7.5 : 4;
    return (
      <>
        <path d={`M ${x + lx} ${y - 16} Q ${x + lx - 1} ${y - 7} ${x - 7} ${y - 2}`} fill="none" stroke={INK} strokeWidth={2.3} strokeLinecap="round" />
        <ellipse cx={x - 8.5} cy={y - 1.5} rx={3.6} ry={1.9} fill={INK} />
        <path d={`M ${x + rx} ${y - 16} Q ${x + rx + 1} ${y - 7} ${x + 7} ${y - 2}`} fill="none" stroke={INK} strokeWidth={2.3} strokeLinecap="round" />
        <ellipse cx={x + 8.5} cy={y - 1.5} rx={3.6} ry={1.9} fill={INK} />
      </>
    );
  };

  /** Reusable comic sweat drop cluster ("满头大汗") placed around a busy factory worker */
  const renderSweatDrops = (x: number, y: number, variant: 0 | 1 | 2) => {
    const dropPath = 'M 0 -4.2 C 2.1 -1.1 2.7 0.7 2.5 2 C 2.2 3.4 1.2 4.1 0 4.1 C -1.2 4.1 -2.2 3.4 -2.5 2 C -2.7 0.7 -2.1 -1.1 0 -4.2 Z';
    return (
      <g className={`ukihashi-comic-sweat-${variant + 1}`}>
        {/* Plump comic sweat drop dripping off left brow */}
        <g transform={`translate(${x - 16.5}, ${y - 11}) rotate(-24) scale(0.96)`}>
          <path d={dropPath} fill="#38bdf8" stroke={INK} strokeWidth={1.15} strokeLinejoin="round" />
          <ellipse cx={-0.7} cy={1.1} rx={0.65} ry={1.15} fill="var(--ag-canvas)" opacity={0.92} />
        </g>
        {/* Flying sweat droplet shooting off upper-right */}
        <g transform={`translate(${x + 15.5}, ${y - 14.5}) rotate(26) scale(0.84)`}>
          <path d={dropPath} fill="#7dd3fc" stroke={INK} strokeWidth={1.2} strokeLinejoin="round" />
          <circle cx={-0.5} cy={0.9} r={0.65} fill="var(--ag-canvas)" opacity={0.92} />
        </g>
        {/* High-flying sweat bead arcing above head */}
        <g transform={`translate(${x - 9.5}, ${y - 20.5}) rotate(-12) scale(0.64)`}>
          <path d={dropPath} fill="#38bdf8" stroke={INK} strokeWidth={1.35} strokeLinejoin="round" />
          <circle cx={-0.4} cy={0.9} r={0.6} fill="var(--ag-canvas)" opacity={0.9} />
        </g>
        {/* Extra tiny sweat bead on right temple */}
        <g transform={`translate(${x + 11}, ${y - 20}) rotate(18) scale(0.56)`}>
          <path d={dropPath} fill="#38bdf8" stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
        </g>
        {/* Tiny manga exertion stress ticks */}
        <g stroke={INK} strokeWidth={1.1} strokeLinecap="round" opacity={0.5}>
          <line x1={x - 13} y1={y - 17} x2={x - 15.5} y2={y - 19.5} />
          <line x1={x + 15} y1={y - 20} x2={x + 17.5} y2={y - 22.5} />
        </g>
      </g>
    );
  };

  /** Hand-drawn comic screwdriver angled cleanly beside the worker onto a conveyor screw */
  const renderScrewdriver = (tipX: number, tipY: number, tiltDeg: number) => (
    <g transform={`translate(${tipX}, ${tipY}) rotate(${tiltDeg})`}>
      {/* Steel blade shaft */}
      <line x1={0} y1={0} x2={0} y2={-11} stroke="#71717a" strokeWidth={2.3} strokeLinecap="round" />
      <line x1={0} y1={0} x2={0} y2={-11} stroke={INK} strokeWidth={1.1} strokeLinecap="round" />
      {/* Metallic ferrule */}
      <rect x={-2.1} y={-12.5} width={4.2} height={2.2} rx={0.7} fill="#d4d4d8" stroke={INK} strokeWidth={1} />
      {/* Chunky industrial amber handle */}
      <rect x={-3.2} y={-22.5} width={6.4} height={10.4} rx={2.5} fill="#f59e0b" stroke={INK} strokeWidth={1.35} />
      <line x1={-1} y1={-20.4} x2={-1} y2={-14.2} stroke="#fef3c7" strokeWidth={1} strokeLinecap="round" opacity={0.85} />
      {/* Comic torque spin arc around the screw tip */}
      <path d="M -5.8 -2.2 A 6.2 3 0 0 1 5.8 -2.2" fill="none" stroke="#f59e0b" strokeWidth={1.3} strokeLinecap="round" />
      <path d="M 4.1 -3.9 L 6.2 -2.1 L 3.8 -0.9" fill="none" stroke="#f59e0b" strokeWidth={1.15} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );

  /** Metallic slotted screw on a conveyor workpiece */
  const renderScrew = (x: number, baseY: number, height: number, activeScrew: boolean) => (
    <g>
      {/* Threaded shaft */}
      <rect x={x - 1.4} y={baseY - height} width={2.8} height={height} fill="#a1a1aa" stroke={INK} strokeWidth={0.95} />
      {height >= 5 && (
        <>
          <line x1={x - 1.3} y1={baseY - height + 2.3} x2={x + 1.3} y2={baseY - height + 3} stroke={INK} strokeWidth={0.75} />
          <line x1={x - 1.3} y1={baseY - height + 4.3} x2={x + 1.3} y2={baseY - height + 5} stroke={INK} strokeWidth={0.75} />
        </>
      )}
      {/* Slotted dome screw head */}
      <path
        d={`M ${x - 3.3} ${baseY - height} A 3.3 2.3 0 0 1 ${x + 3.3} ${baseY - height} Z`}
        fill={activeScrew ? '#fde68a' : '#d4d4d8'}
        stroke={INK}
        strokeWidth={1.05}
      />
      <line x1={x - 1.5} y1={baseY - height - 1} x2={x + 1.5} y2={baseY - height - 1} stroke={INK} strokeWidth={0.85} strokeLinecap="round" />
    </g>
  );

  return (
    <div
      className={`ukihashi-comic-panel relative overflow-hidden rounded-xl border border-black/10 dark:border-white/[0.12] ${
        active ? 'ukihashi-comic-active' : ''
      } ${className}`}
    >
      <svg
        viewBox="0 0 230 144"
        className="block h-[132px] w-full select-none"
        role="img"
        aria-label={
          strategy === 'mention'
            ? t('comic.peerMentionAria')
            : strategy === 'broadcast'
              ? t('comic.peerBroadcastAria')
              : t('comic.peerRoundRobinAria')
        }
      >
        <defs>
          <pattern id={patternId} width="13" height="13" patternUnits="userSpaceOnUse">
            <circle cx="2.2" cy="2.2" r="0.88" fill={INK} opacity="0.065" />
          </pattern>
          <clipPath id={`${uid}-frame-clip`}>
            <rect x={-19.5} y={-26} width={39} height={52} rx={1.2} />
          </clipPath>
        </defs>

        {/* Warm editorial comic paper backdrop */}
        <rect width="230" height="144" fill="var(--ag-comic-paper)" />
        <rect width="230" height="144" fill={`url(#${patternId})`} />

        {/* Inner hairline frame */}
        <rect
          x="5.5"
          y="5.5"
          width="219"
          height="133"
          rx="7.5"
          fill="none"
          stroke={INK}
          strokeWidth="1"
          opacity="0.1"
        />

        {/* Curved ground line */}
        <path
          d="M 16 123 Q 115 120 214 123"
          fill="none"
          stroke={INK}
          strokeWidth="1.75"
          strokeLinecap="round"
          opacity="0.32"
        />
        <path
          d="M 30 127 L 44 127 M 106 126.5 L 124 126.5 M 186 127 L 200 127"
          stroke={INK}
          strokeWidth="1.2"
          strokeLinecap="round"
          opacity="0.17"
        />

        {strategy === 'mention' && (
          <>
            {/* Top callout pill pointing straight at center buddy */}
            <g className="ukihashi-comic-float-2" transform="translate(115, 29)">
              <rect
                x={locale === 'ja-JP' ? -29 : -26}
                y={-12}
                width={locale === 'ja-JP' ? 58 : 52}
                height={21}
                rx={10.5}
                fill="var(--ag-canvas)"
                stroke={INK}
                strokeWidth={1.65}
              />
              <path d="M -3.5 9 L 0 15 L 3.5 9 Z" fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.45} strokeLinejoin="round" />
              <line x1={-3} y1={8.4} x2={3} y2={8.4} stroke="var(--ag-canvas)" strokeWidth={2.2} />
              <text
                x={0}
                y={1.8}
                textAnchor="middle"
                fill={INK}
                fontSize={locale === 'ja-JP' ? 8.8 : 9.6}
                fontWeight="800"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                {t('comic.peerMentionBubble')}
              </text>
            </g>

            {/* Dashed vertical spotlight guide */}
            <path
              d="M 115 47 L 115 58"
              stroke="#f59e0b"
              strokeWidth={1.7}
              strokeDasharray="2.5 2.5"
              strokeLinecap="round"
            />

            {/* Left quiet standby buddy */}
            <g opacity={0.56}>
              <ellipse cx={46} cy={123} rx={12} ry={2.4} fill={INK} opacity={0.12} />
              {renderMiniLegs(46, 122, isArchIcon(trio[0]))}
              <path d="M 38 96 Q 29 102 34 109 M 54 96 Q 63 102 58 109" fill="none" stroke={INK} strokeWidth={2.1} strokeLinecap="round" />
              <ComicBrandBody char={trio[0]} cx={46} cy={95} size={27} />
              <g transform="translate(46, 70)">
                <rect x={-13} y={-8} width={26} height={14} rx={7} fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.2} />
                <circle cx={-4.5} cy={-1} r={1.2} fill={INK} opacity={0.55} />
                <circle cx={0} cy={-1} r={1.2} fill={INK} opacity={0.55} />
                <circle cx={4.5} cy={-1} r={1.2} fill={INK} opacity={0.55} />
              </g>
            </g>

            {/* Right quiet standby buddy */}
            <g opacity={0.56}>
              <ellipse cx={184} cy={123} rx={12} ry={2.4} fill={INK} opacity={0.12} />
              {renderMiniLegs(184, 122, isArchIcon(trio[2]))}
              <path d="M 176 96 Q 167 102 172 109 M 192 96 Q 201 102 196 109" fill="none" stroke={INK} strokeWidth={2.1} strokeLinecap="round" />
              <ComicBrandBody char={trio[2]} cx={184} cy={95} size={27} />
            </g>

            {/* Center spotlighted buddy happily raising hand */}
            <g>
              <ellipse cx={115} cy={123} rx={16} ry={3} fill={INK} opacity={0.14} />
              <g className="ukihashi-comic-bob-2">
                <circle cx={115} cy={88} r={24} fill="#fef3c7" stroke="#f59e0b" strokeWidth={1.6} strokeDasharray="3.5 3" opacity={0.85} />
                {/* Spark ticks */}
                <g stroke="#f59e0b" strokeWidth={1.7} strokeLinecap="round">
                  <line x1={92} y1={66} x2={87} y2={62} />
                  <line x1={138} y1={66} x2={143} y2={62} />
                  <line x1={144} y1={78} x2={150} y2={76} />
                </g>
                {renderMiniLegs(115, 122, isArchIcon(trio[1]))}
                {/* Left arm on hip, right arm enthusiastically raised */}
                <path d="M 105 90 Q 92 94 98 102" fill="none" stroke={INK} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
                <path d="M 125 89 Q 138 82 141 69" fill="none" stroke={INK} strokeWidth={2.5} strokeLinecap="round" />
                <circle cx={141.3} cy={67.8} r={2.4} fill={INK} />
                <ComicBrandBody char={trio[1]} cx={115} cy={89} size={35} />
              </g>
            </g>
          </>
        )}

        {strategy === 'broadcast' && (
          <>
            {/* Top broadcast source fanning out to all three models */}
            <g transform="translate(115, 13.5)">
              <rect x={-24} y={-6.8} width={48} height={13.6} rx={6.8} fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.4} />
              <text
                x={0}
                y={2.4}
                textAnchor="middle"
                fill={INK}
                fontSize={locale === 'zh-CN' ? 8 : 7.6}
                fontWeight="800"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                {t('comic.peerBroadcastBubble')}
              </text>
            </g>
            <g className="ukihashi-comic-dash" fill="none" stroke={INK} strokeWidth={1.25} strokeDasharray="3 2.5" strokeLinecap="round" opacity={0.4}>
              <path d="M 94 17.5 Q 64 20 44 27.5" />
              <path d="M 115 20.5 L 115 26.5" />
              <path d="M 136 17.5 Q 166 20 186 27.5" />
            </g>

            {/* Claude (left): holding Renaissance-era Abstract / Cubist Mona Lisa */}
            <g>
              <ellipse cx={42} cy={123} rx={11.5} ry={2.2} fill={INK} opacity={0.11} />
              <g className="ukihashi-comic-bob-1">
                {renderMiniLegs(42, 122, isArchIcon(trio[0]))}
                <ComicBrandBody char={trio[0]} cx={42} cy={101.5} size={23} />
                {/* Stick arms reaching up to grip the portrait frame */}
                <path d="M 33 98 Q 16 90 19 72" fill="none" stroke={INK} strokeWidth={2.1} strokeLinecap="round" />
                <path d="M 51 98 Q 68 90 65 72" fill="none" stroke={INK} strokeWidth={2.1} strokeLinecap="round" />
                {/* Portrait frame: Claude's Renaissance Abstract Mona Lisa */}
                <g transform="translate(42, 58) rotate(-2.5)">
                  <rect x={-23} y={-29.5} width={46} height={59} rx={3.2} fill="#f5e6c4" stroke={INK} strokeWidth={1.65} />
                  <rect x={-20.3} y={-26.8} width={40.6} height={53.6} rx={1.6} fill="none" stroke="#b48a46" strokeWidth={0.9} />
                  <g clipPath={`url(#${uid}-frame-clip)`}>
                    <g transform="translate(-19.5, -26) scale(0.65)">
                      <MonaLisaRenaissanceAbstract uid={uid} />
                    </g>
                  </g>
                  <rect x={-19.5} y={-26} width={39} height={52} rx={1.2} fill="none" stroke={INK} strokeWidth={0.8} opacity={0.45} />
                </g>
                <circle cx={19.5} cy={71.5} r={2.2} fill={INK} />
                <circle cx={64.5} cy={69.5} r={2.2} fill={INK} />
              </g>
            </g>

            {/* Gemini / Antigravity (center): holding Japanese Cel-Shaded Anime Mona Lisa */}
            <g>
              <ellipse cx={115} cy={123} rx={11.5} ry={2.2} fill={INK} opacity={0.11} />
              <g className="ukihashi-comic-bob-2">
                {renderMiniLegs(115, 122, isArchIcon(trio[1]))}
                <ComicBrandBody char={trio[1]} cx={115} cy={101.5} size={23} />
                <path d="M 106 98 Q 89 89 92 71" fill="none" stroke={INK} strokeWidth={2.1} strokeLinecap="round" />
                <path d="M 124 98 Q 141 89 138 71" fill="none" stroke={INK} strokeWidth={2.1} strokeLinecap="round" />
                {/* Portrait frame: Gemini's Japanese Cel Anime Mona Lisa */}
                <g transform="translate(115, 56.8)">
                  <rect x={-23} y={-29.5} width={46} height={59} rx={3.2} fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.65} />
                  <rect x={-20.3} y={-26.8} width={40.6} height={53.6} rx={1.6} fill="none" stroke="#60a5fa" strokeWidth={0.9} opacity={0.7} />
                  <g clipPath={`url(#${uid}-frame-clip)`}>
                    <g transform="translate(-19.5, -26) scale(0.65)">
                      <MonaLisaJapaneseCel uid={uid} />
                    </g>
                  </g>
                  <rect x={-19.5} y={-26} width={39} height={52} rx={1.2} fill="none" stroke={INK} strokeWidth={0.8} opacity={0.45} />
                </g>
                <circle cx={92} cy={70} r={2.2} fill={INK} />
                <circle cx={138} cy={70} r={2.2} fill={INK} />
              </g>
            </g>

            {/* GPT / Codex (right): holding Realistic Classical Oil Mona Lisa */}
            <g>
              <ellipse cx={188} cy={123} rx={11.5} ry={2.2} fill={INK} opacity={0.11} />
              <g className="ukihashi-comic-bob-3">
                {renderMiniLegs(188, 122, isArchIcon(trio[2]))}
                <ComicBrandBody char={trio[2]} cx={188} cy={101.5} size={23} />
                <path d="M 179 98 Q 162 90 165 72" fill="none" stroke={INK} strokeWidth={2.1} strokeLinecap="round" />
                <path d="M 197 98 Q 214 90 211 72" fill="none" stroke={INK} strokeWidth={2.1} strokeLinecap="round" />
                {/* Portrait frame: GPT's Realistic Oil Mona Lisa */}
                <g transform="translate(188, 58) rotate(2.5)">
                  <rect x={-23} y={-29.5} width={46} height={59} rx={3.2} fill="#ead8b1" stroke={INK} strokeWidth={1.65} />
                  <rect x={-20.3} y={-26.8} width={40.6} height={53.6} rx={1.6} fill="none" stroke="#926b32" strokeWidth={0.95} />
                  <g clipPath={`url(#${uid}-frame-clip)`}>
                    <image
                      href="./comic-art/mona-gpt-realistic.jpg"
                      x={-19.5}
                      y={-26}
                      width={39}
                      height={52}
                      preserveAspectRatio="xMidYMid slice"
                    />
                  </g>
                  <rect x={-19.5} y={-26} width={39} height={52} rx={1.2} fill="none" stroke={INK} strokeWidth={0.8} opacity={0.45} />
                </g>
                <circle cx={165.5} cy={69.5} r={2.2} fill={INK} />
                <circle cx={210.5} cy={71.5} r={2.2} fill={INK} />
              </g>
            </g>
          </>
        )}

        {strategy === 'round_robin' && (
          <>
            {/* Subtle hand-drawn factory pendant lamps in upper corners */}
            <g opacity={0.78}>
              <line x1={25} y1={6} x2={25} y2={14.5} stroke={INK} strokeWidth={1.2} />
              <path d="M 18 19.5 L 22 14 L 28 14 L 32 19.5 Z" fill="#d4d4d8" stroke={INK} strokeWidth={1.2} strokeLinejoin="round" />
              <circle cx={25} cy={20.3} r={2} fill="#fbbf24" stroke={INK} strokeWidth={0.8} />
              <polygon points="18,20.5 32,20.5 39,34 11,34" fill="#fef3c7" opacity={0.34} />

              <line x1={205} y1={6} x2={205} y2={14.5} stroke={INK} strokeWidth={1.2} />
              <path d="M 198 19.5 L 202 14 L 208 14 L 212 19.5 Z" fill="#d4d4d8" stroke={INK} strokeWidth={1.2} strokeLinejoin="round" />
              <circle cx={205} cy={20.3} r={2} fill="#fbbf24" stroke={INK} strokeWidth={0.8} />
              <polygon points="198,20.5 212,20.5 219,34 191,34" fill="#fef3c7" opacity={0.34} />
            </g>

            {/* Top loop-back dashed return arc (3 -> 1) with `[DONE] 停` pill */}
            <path
              d="M 178 40 C 178 15, 39 15, 39 40"
              fill="none"
              stroke={INK}
              strokeWidth={1.3}
              strokeDasharray="3.5 3"
              strokeLinecap="round"
              opacity={0.34}
              className="ukihashi-comic-dash"
            />
            <path d="M 36 36.5 L 39 41.5 L 42 36.5" fill="none" stroke={INK} strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" opacity={0.42} />
            <g transform="translate(115, 19)">
              <rect
                x={locale === 'zh-CN' ? -28 : -32}
                y={-7.5}
                width={locale === 'zh-CN' ? 56 : 64}
                height={15}
                rx={7.5}
                fill="var(--ag-canvas)"
                stroke={INK}
                strokeWidth={1.3}
              />
              <text
                x={0}
                y={2.4}
                textAnchor="middle"
                fill={INK}
                fontSize={locale === 'zh-CN' ? 7.6 : 7.1}
                fontWeight="700"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                {t('comic.peerRoundRobinDone')}
              </text>
            </g>

            {/* Workers' legs standing behind the conveyor belt on the factory floor */}
            {([39, 107, 175] as const).map((wx, idx) => (
              <g key={`factory-legs-${idx}`}>
                <ellipse cx={wx} cy={123} rx={11} ry={2.2} fill={INK} opacity={0.11} />
                {renderMiniLegs(wx, 122, isArchIcon(trio[idx]))}
              </g>
            ))}

            {/* Three models standing unobstructed to the left of each screw, leaning in to tighten screws & sweating buckets */}
            {([
              { x: 39, idx: 0 as const, bobClass: 'ukihashi-comic-work-1', tipX: 60.5, tipY: 81.5, tilt: 14 },
              { x: 107, idx: 1 as const, bobClass: 'ukihashi-comic-work-2', tipX: 128.5, tipY: 81.5, tilt: 14 },
              { x: 175, idx: 2 as const, bobClass: 'ukihashi-comic-work-3', tipX: 196.5, tipY: 81.5, tilt: 14 },
            ]).map(({ x, idx, bobClass, tipX, tipY, tilt }) => (
              <g key={`factory-worker-${idx}`} className={bobClass}>
                {/* Sweating profusely ("满头大汗") */}
                {renderSweatDrops(x, 69, idx)}

                {/* Left arm reaching down to steady the assembly box on the conveyor */}
                <path
                  d={`M ${x - 7} 74 Q ${x - 13} 83 ${x - 3} 88`}
                  fill="none"
                  stroke={INK}
                  strokeWidth={2.15}
                  strokeLinecap="round"
                />
                <circle cx={x - 2.5} cy={88.2} r={1.9} fill={INK} />

                {/* Unobstructed brand logo torso leaning eagerly toward the screw */}
                <g transform={`rotate(7 ${x} 69)`}>
                  <ComicBrandBody char={trio[idx]} cx={x} cy={69} size={25} />
                </g>

                {/* Right arm reaching cleanly across to grip the amber screwdriver handle */}
                <path
                  d={`M ${x + 9} 68 Q ${x + 17} 63 ${tipX + 3.5} ${tipY - 17}`}
                  fill="none"
                  stroke={INK}
                  strokeWidth={2.25}
                  strokeLinecap="round"
                />

                {/* Screwdriver angled cleanly in open space beside the worker (zero logo overlap!) */}
                {renderScrewdriver(tipX, tipY, tilt)}

                {/* Grip hand resting cleanly on the screwdriver handle */}
                <circle cx={tipX + 4} cy={tipY - 17} r={2.25} fill={INK} />
              </g>
            ))}

            {/* Assembly workpieces riding on top of the conveyor belt (1 -> 2 -> 3 screws driven progressively) */}
            {/* Station 1 workpiece: 1st screw being driven */}
            <g>
              <rect x={37} y={88} width={29} height={10} rx={2} fill="#f4f4f5" stroke={INK} strokeWidth={1.45} />
              <line x1={40.5} y1={93} x2={62.5} y2={93} stroke={INK} strokeWidth={0.9} opacity={0.25} />
              {renderScrew(60.5, 88, 6.5, true)}
            </g>

            {/* Flow chevron 1 -> 2 */}
            <path d="M 73.5 91 L 78 93.5 L 73.5 96" fill="none" stroke="#f59e0b" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
            <path d="M 79.5 91 L 84 93.5 L 79.5 96" fill="none" stroke="#f59e0b" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" opacity={0.55} />

            {/* Station 2 workpiece: 1st screw seated, 2nd screw being driven */}
            <g>
              <rect x={105} y={88} width={29} height={10} rx={2} fill="#f4f4f5" stroke={INK} strokeWidth={1.45} />
              <line x1={108.5} y1={93} x2={130.5} y2={93} stroke={INK} strokeWidth={0.9} opacity={0.25} />
              {renderScrew(117, 88, 2.2, false)}
              {renderScrew(128.5, 88, 6.5, true)}
            </g>

            {/* Flow chevron 2 -> 3 */}
            <path d="M 141.5 91 L 146 93.5 L 141.5 96" fill="none" stroke={INK} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" opacity={0.55} />
            <path d="M 147.5 91 L 152 93.5 L 147.5 96" fill="none" stroke={INK} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" opacity={0.32} />

            {/* Station 3 workpiece: 2 screws seated, 3rd final screw being tightened */}
            <g>
              <rect x={173} y={88} width={30} height={10} rx={2} fill="#f4f4f5" stroke={INK} strokeWidth={1.45} />
              <line x1={176.5} y1={93} x2={199.5} y2={93} stroke={INK} strokeWidth={0.9} opacity={0.25} />
              {renderScrew(181, 88, 2.2, false)}
              {renderScrew(188.5, 88, 2.2, false)}
              {renderScrew(196.5, 88, 6.5, true)}
            </g>

            {/* Factory conveyor belt support legs (cleanly clear of worker legs) */}
            <g stroke={INK} strokeWidth={2.1} strokeLinecap="round">
              <line x1={21} y1={111} x2={18.5} y2={122} />
              <line x1={209} y1={111} x2={211.5} y2={122} />
              <line x1={77} y1={111} x2={77} y2={121.5} opacity={0.6} />
              <line x1={145} y1={111} x2={145} y2={121.5} opacity={0.6} />
            </g>

            {/* Factory Conveyor Belt (rounded industrial track with rollers & animated belt tread) */}
            <rect x={14} y={98} width={202} height={13} rx={6.5} fill="#e4e4e7" stroke={INK} strokeWidth={1.75} />
            {/* Moving conveyor belt top tread dashes */}
            <line
              x1={22}
              y1={100.2}
              x2={208}
              y2={100.2}
              stroke={INK}
              strokeWidth={1.55}
              strokeDasharray="4.5 4.5"
              strokeLinecap="round"
              opacity={0.55}
              className="ukihashi-comic-belt"
            />
            {/* Mechanical conveyor rollers */}
            {[23, 53.5, 84, 115, 146, 176.5, 207].map((rx) => (
              <g key={`roller-${rx}`} transform={`translate(${rx}, 105.5)`}>
                <circle cx={0} cy={0} r={3.5} fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.2} />
                <circle cx={0} cy={0} r={1.1} fill={INK} />
              </g>
            ))}

            {/* Sequential station badges 1 -> 2 -> 3 along bottom */}
            <g>
              <circle cx={46} cy={131.5} r={6.5} fill="#f59e0b" stroke={INK} strokeWidth={1.2} />
              <text x={46} y={134.2} textAnchor="middle" fill={INK} fontSize={7.8} fontWeight="800">1</text>

              <circle cx={115} cy={131.5} r={6.5} fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.2} />
              <text x={115} y={134.2} textAnchor="middle" fill={INK} fontSize={7.8} fontWeight="800">2</text>

              <circle cx={184} cy={131.5} r={6.5} fill="var(--ag-canvas)" stroke={INK} strokeWidth={1.2} />
              <text x={184} y={134.2} textAnchor="middle" fill={INK} fontSize={7.8} fontWeight="800">3</text>
            </g>
          </>
        )}
      </svg>
    </div>
  );
};
