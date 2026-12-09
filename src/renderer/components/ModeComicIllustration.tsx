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

const INK = '#18181b';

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
            ? { filter: 'brightness(0) opacity(0.94)' }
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
            fill="#ffffff"
            stroke={INK}
            strokeWidth={1.7}
          />
          <path
            d="M -1 6 L -4 12 L 5 6 Z"
            fill="#ffffff"
            stroke={INK}
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
          <path d="M -0.5 5.4 L 4.5 5.4" stroke="#ffffff" strokeWidth={2.2} />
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
            <rect x={-5} y={-4} width={11} height={13} rx={2} fill="#ffffff" stroke={INK} strokeWidth={1.5} />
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
    <circle cx={0} cy={-28} r={12.5} fill="#ffffff" fillOpacity={0.65} stroke={INK} strokeWidth={1.8} strokeDasharray="3.2 2.8" />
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
                            fill="#ffffff"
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
              <rect x={-16} y={-11} width={32} height={20} rx={9} fill="#ffffff" stroke={INK} strokeWidth={1.65} />
              <path d="M 2 9 L 5 14 L 8 9 Z" fill="#ffffff" stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
              <line x1={2.5} y1={8.4} x2={7.5} y2={8.4} stroke="#ffffff" strokeWidth={2} />
              <line x1={-8} y1={-3} x2={8} y2={-3} stroke={INK} strokeWidth={1.6} strokeLinecap="round" />
              <line x1={-8} y1={2} x2={3} y2={2} stroke={INK} strokeWidth={1.6} strokeLinecap="round" />
            </g>

            <g className="ukihashi-comic-float-2" transform="translate(140, 38)">
              <rect x={-17} y={-11} width={34} height={20} rx={9.5} fill="#ffffff" stroke={INK} strokeWidth={1.65} />
              <path d="M -3 9 L 0 14 L 3 9 Z" fill="#ffffff" stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
              <line x1={-2.5} y1={8.4} x2={2.5} y2={8.4} stroke="#ffffff" strokeWidth={2} />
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
              <rect x={-16} y={-11} width={32} height={20} rx={9} fill="#ffffff" stroke={INK} strokeWidth={1.65} />
              <path d="M -8 9 L -5 14 L -2 9 Z" fill="#ffffff" stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
              <line x1={-7.5} y1={8.4} x2={-2.5} y2={8.4} stroke="#ffffff" strokeWidth={2} />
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
                fill="#ffffff"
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
              <rect x={-32} y={-14} width={60} height={21} rx={10.5} fill="#ffffff" stroke={INK} strokeWidth={1.7} />
              <path d="M -1 7 L -4 13 L 5 7 Z" fill="#ffffff" stroke={INK} strokeWidth={1.6} strokeLinejoin="round" />
              <path d="M -0.5 6.4 L 4.5 6.4" stroke="#ffffff" strokeWidth={2.2} />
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
              fill="#ffffff"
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
                <circle cx={0} cy={0} r={16} fill="#ffffff" stroke={INK} strokeWidth={1.5} strokeDasharray="3.2 2.6" />
                <ComicBrandBody char={c1} cx={0} cy={0} size={20} />
              </g>
            </g>

            {/* Standby pool candidate C (bottom-right) */}
            <g transform="translate(216, 100)" opacity={0.72}>
              <g className="ukihashi-comic-bob-3">
                <circle cx={0} cy={0} r={14.5} fill="#ffffff" stroke={INK} strokeWidth={1.4} strokeDasharray="3.2 2.6" />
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
                fill="#ffffff"
                stroke={INK}
                strokeWidth={1.7}
              />
              <path d="M -2 7 L -5 13 L 4 7 Z" fill="#ffffff" stroke={INK} strokeWidth={1.6} strokeLinejoin="round" />
              <path d="M -1.5 6.4 L 3.5 6.4" stroke="#ffffff" strokeWidth={2.2} />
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
 * Step-2 Peer Collaboration Guide Comic Panel (same ink-and-paper hand-drawn style):
 * - `mention`: user acts as host, calling out `@` one buddy who pops up while peers wait quietly.
 * - `broadcast`: three models each proudly holding up their own framed painting (方案 A / B / C).
 * - `round_robin`: ordered relay ① → ② → ③ passing a baton in a loop until `[DONE]`.
 */
export const PeerStrategyComicStage: React.FC<{
  strategy: 'mention' | 'broadcast' | 'round_robin';
  active?: boolean;
  peers?: ComicCharacterSpec[];
  className?: string;
}> = ({ strategy, active = false, peers, className = '' }) => {
  const { t, locale } = useT(creationMessages);
  const patternId = React.useId();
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
                fill="#ffffff"
                stroke={INK}
                strokeWidth={1.65}
              />
              <path d="M -3.5 9 L 0 15 L 3.5 9 Z" fill="#ffffff" stroke={INK} strokeWidth={1.45} strokeLinejoin="round" />
              <line x1={-3} y1={8.4} x2={3} y2={8.4} stroke="#ffffff" strokeWidth={2.2} />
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
                <rect x={-13} y={-8} width={26} height={14} rx={7} fill="#ffffff" stroke={INK} strokeWidth={1.2} />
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
            <g transform="translate(115, 20)">
              <rect x={-25} y={-8.5} width={50} height={16} rx={8} fill="#ffffff" stroke={INK} strokeWidth={1.45} />
              <text
                x={0}
                y={2.5}
                textAnchor="middle"
                fill={INK}
                fontSize={locale === 'zh-CN' ? 8.5 : 8.1}
                fontWeight="800"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                {t('comic.peerBroadcastBubble')}
              </text>
            </g>
            <g className="ukihashi-comic-dash" fill="none" stroke={INK} strokeWidth={1.35} strokeDasharray="3 3" strokeLinecap="round" opacity={0.42}>
              <path d="M 98 26 Q 66 30 46 38" />
              <path d="M 115 28 L 115 37" />
              <path d="M 132 26 Q 164 30 184 38" />
            </g>

            {/* Buddy A (left): proudly holding a framed warm sunset & hills painting */}
            <g>
              <ellipse cx={46} cy={123} rx={12.5} ry={2.4} fill={INK} opacity={0.11} />
              <g className="ukihashi-comic-bob-1">
                {renderMiniLegs(46, 122, isArchIcon(trio[0]))}
                <ComicBrandBody char={trio[0]} cx={46} cy={97} size={25} />
                {/* Stick arms reaching up to hold canvas frame */}
                <path d="M 36 93 Q 23 82 25 69" fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
                <path d="M 56 93 Q 69 82 67 69" fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
                {/* Painting canvas A */}
                <g transform="translate(46, 61) rotate(-3)">
                  <rect x={-21} y={-16} width={42} height={31} rx={3.5} fill="#ffffff" stroke={INK} strokeWidth={1.7} />
                  <rect x={-17.5} y={-12.5} width={35} height={24} rx={1.5} fill="#fffbeb" />
                  <circle cx={-8} cy={-4} r={4.6} fill="#fbbf24" />
                  <path d="M -17.5 11.5 Q -6 -1 4 7 Q 11 1 17.5 11.5 Z" fill="#f59e0b" opacity={0.85} />
                  <circle cx={15} cy={-11} r={5.5} fill="#fef3c7" stroke={INK} strokeWidth={1.1} />
                  <text x={15} y={-8.4} textAnchor="middle" fill={INK} fontSize={6.8} fontWeight="800">A</text>
                </g>
                <circle cx={25.5} cy={67} r={2.2} fill={INK} />
                <circle cx={66.5} cy={65} r={2.2} fill={INK} />
              </g>
            </g>

            {/* Buddy B (center): holding a framed blue arch-bridge sketch */}
            <g>
              <ellipse cx={115} cy={123} rx={12.5} ry={2.4} fill={INK} opacity={0.11} />
              <g className="ukihashi-comic-bob-2">
                {renderMiniLegs(115, 122, isArchIcon(trio[1]))}
                <ComicBrandBody char={trio[1]} cx={115} cy={97} size={25} />
                <path d="M 105 93 Q 92 81 94 67" fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
                <path d="M 125 93 Q 138 81 136 67" fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
                {/* Painting canvas B */}
                <g transform="translate(115, 59)">
                  <rect x={-21} y={-16} width={42} height={31} rx={3.5} fill="#ffffff" stroke={INK} strokeWidth={1.7} />
                  <rect x={-17.5} y={-12.5} width={35} height={24} rx={1.5} fill="#eff6ff" />
                  {/* Blue bridge arch drawing */}
                  <path d="M -14 5 Q 0 -10 14 5" fill="none" stroke="#3b82f6" strokeWidth={2.6} strokeLinecap="round" />
                  <line x1={-15} y1={5} x2={15} y2={5} stroke="#2563eb" strokeWidth={1.7} strokeLinecap="round" />
                  <path d="M -11 9 Q -4 7.5 3 9 Q 9 10.5 13 9" fill="none" stroke="#60a5fa" strokeWidth={1.2} strokeLinecap="round" />
                  <circle cx={15} cy={-11} r={5.5} fill="#dbeafe" stroke={INK} strokeWidth={1.1} />
                  <text x={15} y={-8.4} textAnchor="middle" fill={INK} fontSize={6.8} fontWeight="800">B</text>
                </g>
                <circle cx={94} cy={65} r={2.2} fill={INK} />
                <circle cx={136} cy={65} r={2.2} fill={INK} />
              </g>
            </g>

            {/* Buddy C (right): holding a framed emerald chart/wireframe sketch */}
            <g>
              <ellipse cx={184} cy={123} rx={12.5} ry={2.4} fill={INK} opacity={0.11} />
              <g className="ukihashi-comic-bob-3">
                {renderMiniLegs(184, 122, isArchIcon(trio[2]))}
                <ComicBrandBody char={trio[2]} cx={184} cy={97} size={25} />
                <path d="M 174 93 Q 161 82 163 69" fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
                <path d="M 194 93 Q 207 82 205 69" fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
                {/* Painting canvas C */}
                <g transform="translate(184, 61) rotate(3)">
                  <rect x={-21} y={-16} width={42} height={31} rx={3.5} fill="#ffffff" stroke={INK} strokeWidth={1.7} />
                  <rect x={-17.5} y={-12.5} width={35} height={24} rx={1.5} fill="#ecfdf5" />
                  <rect x={-13} y={0} width={6} height={9} rx={1.2} fill="#34d399" />
                  <rect x={-4} y={-5} width={6} height={14} rx={1.2} fill="#10b981" />
                  <rect x={5} y={-9} width={6} height={18} rx={1.2} fill="#059669" />
                  <path d="M -11 -3 L -1 -8 L 8 -11" fill="none" stroke={INK} strokeWidth={1.2} strokeLinecap="round" opacity={0.55} />
                  <circle cx={15} cy={-11} r={5.5} fill="#d1fae5" stroke={INK} strokeWidth={1.1} />
                  <text x={15} y={-8.4} textAnchor="middle" fill={INK} fontSize={6.8} fontWeight="800">C</text>
                </g>
                <circle cx={163.5} cy={65} r={2.2} fill={INK} />
                <circle cx={204.5} cy={67} r={2.2} fill={INK} />
              </g>
            </g>
          </>
        )}

        {strategy === 'round_robin' && (
          <>
            {/* Top loop-back dashed return arc (3 -> 1) with `[DONE] 停` pill */}
            <path
              d="M 184 57 C 184 22, 46 22, 46 57"
              fill="none"
              stroke={INK}
              strokeWidth={1.35}
              strokeDasharray="3.5 3.5"
              strokeLinecap="round"
              opacity={0.34}
              className="ukihashi-comic-dash"
            />
            <path d="M 42.5 53 L 46 59 L 49.5 53" fill="none" stroke={INK} strokeWidth={1.35} strokeLinecap="round" strokeLinejoin="round" opacity={0.42} />
            <g transform="translate(115, 29)">
              <rect
                x={locale === 'zh-CN' ? -29 : -33}
                y={-8.5}
                width={locale === 'zh-CN' ? 58 : 66}
                height={16}
                rx={8}
                fill="#ffffff"
                stroke={INK}
                strokeWidth={1.35}
              />
              <text
                x={0}
                y={2.4}
                textAnchor="middle"
                fill={INK}
                fontSize={locale === 'zh-CN' ? 7.8 : 7.3}
                fontWeight="700"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                {t('comic.peerRoundRobinDone')}
              </text>
            </g>

            {/* Forward relay arcs: 1 -> 2 (active amber) & 2 -> 3 */}
            <g className="ukihashi-comic-dash" fill="none" strokeLinecap="round">
              <path d="M 62 72 Q 80 56 97 70" stroke="#f59e0b" strokeWidth={2} strokeDasharray="3.5 2.5" />
              <path d="M 133 70 Q 150 56 168 72" stroke={INK} strokeWidth={1.5} strokeDasharray="3.5 3" opacity={0.42} />
            </g>
            <path d="M 93 66 L 98 70.5 L 92.5 73" fill="none" stroke="#f59e0b" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
            <path d="M 164 68 L 169 72.5 L 163.5 75" fill="none" stroke={INK} strokeWidth={1.45} strokeLinecap="round" strokeLinejoin="round" opacity={0.45} />

            {/* Buddy 1 passing amber relay baton forward */}
            <g>
              <ellipse cx={46} cy={123} rx={12.5} ry={2.4} fill={INK} opacity={0.11} />
              <g className="ukihashi-comic-bob-1">
                {renderMiniLegs(46, 122, isArchIcon(trio[0]))}
                <path d="M 38 94 Q 30 99 33 106" fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
                <path d="M 55 92 Q 68 89 76 84" fill="none" stroke={INK} strokeWidth={2.3} strokeLinecap="round" />
                <ComicBrandBody char={trio[0]} cx={46} cy={93} size={28} />
                <circle cx={76} cy={84} r={2.2} fill={INK} />
              </g>
              <circle cx={46} cy={131.5} r={6.5} fill="#f59e0b" stroke={INK} strokeWidth={1.2} />
              <text x={46} y={134.2} textAnchor="middle" fill={INK} fontSize={7.8} fontWeight="800">1</text>
            </g>

            {/* Glowing amber relay baton mid-handoff between 1 & 2 */}
            <g className="ukihashi-comic-float-1" transform="translate(80, 82) rotate(-22)">
              <rect x={-9} y={-3.4} width={18} height={6.8} rx={3.4} fill="#fbbf24" stroke={INK} strokeWidth={1.4} />
              <line x1={-3} y1={-3} x2={-3} y2={3} stroke="#ffffff" strokeWidth={1.4} />
            </g>

            {/* Buddy 2 reaching out to receive baton and continue to 3 */}
            <g>
              <ellipse cx={115} cy={123} rx={12.5} ry={2.4} fill={INK} opacity={0.11} />
              <g className="ukihashi-comic-bob-2">
                {renderMiniLegs(115, 122, isArchIcon(trio[1]))}
                <path d="M 106 92 Q 94 89 87 84" fill="none" stroke={INK} strokeWidth={2.3} strokeLinecap="round" />
                <circle cx={87} cy={84} r={2.2} fill={INK} />
                <path d="M 124 93 Q 134 96 139 91" fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
                <circle cx={139.5} cy={90.5} r={2.1} fill={INK} />
                <ComicBrandBody char={trio[1]} cx={115} cy={93} size={28} />
              </g>
              <circle cx={115} cy={131.5} r={6.5} fill="#ffffff" stroke={INK} strokeWidth={1.2} />
              <text x={115} y={134.2} textAnchor="middle" fill={INK} fontSize={7.8} fontWeight="800">2</text>
            </g>

            {/* Buddy 3 ready at the next station */}
            <g>
              <ellipse cx={184} cy={123} rx={12.5} ry={2.4} fill={INK} opacity={0.11} />
              <g className="ukihashi-comic-bob-3">
                {renderMiniLegs(184, 122, isArchIcon(trio[2]))}
                <path d="M 175 93 Q 166 96 161 91" fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
                <circle cx={160.5} cy={90.5} r={2.1} fill={INK} />
                <path d="M 193 93 Q 202 88 205 81" fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
                <circle cx={205.3} cy={80.2} r={2.1} fill={INK} />
                <ComicBrandBody char={trio[2]} cx={184} cy={93} size={28} />
              </g>
              <circle cx={184} cy={131.5} r={6.5} fill="#ffffff" stroke={INK} strokeWidth={1.2} />
              <text x={184} y={134.2} textAnchor="middle" fill={INK} fontSize={7.8} fontWeight="800">3</text>
            </g>
          </>
        )}
      </svg>
    </div>
  );
};
