import { useId } from 'react';
import { Image as ImageIcon, Sparkles } from 'lucide-react';
import type { ArrowMode, PreviewCard, Projet, Side, WireStyle } from './types';
import { getStickerById, PROJECT_THEMES } from './stickers';

interface ProjectPreviewProps {
  project: Projet;
  className?: string;
}

function getAnchor(card: PreviewCard, side: Side) {
  switch (side) {
    case 'n':
      return { x: card.x, y: card.y - card.height / 2 };
    case 's':
      return { x: card.x, y: card.y + card.height / 2 };
    case 'w':
      return { x: card.x - card.width / 2, y: card.y };
    case 'e':
      return { x: card.x + card.width / 2, y: card.y };
  }
}

function getControl(side: Side, dist: number) {
  switch (side) {
    case 'n':
      return { dx: 0, dy: -dist };
    case 's':
      return { dx: 0, dy: dist };
    case 'w':
      return { dx: -dist, dy: 0 };
    case 'e':
      return { dx: dist, dy: 0 };
  }
}

function buildPreviewWirePath(
  start: { x: number; y: number },
  end: { x: number; y: number },
  fromSide: Side,
  toSide: Side,
  style: WireStyle,
): string {
  if (style === 'straight' || style === 'dashed') {
    return `M ${start.x} ${start.y} L ${end.x} ${end.y}`;
  }
  const dist = Math.max(30, Math.min(140, Math.hypot(end.x - start.x, end.y - start.y) * 0.45));
  const c1 = getControl(fromSide, dist);
  const c2 = getControl(toSide, dist);
  return `M ${start.x} ${start.y} C ${start.x + c1.dx} ${start.y + c1.dy}, ${end.x + c2.dx} ${end.y + c2.dy}, ${end.x} ${end.y}`;
}

export default function ProjectPreview({ project, className = 'w-full h-full' }: ProjectPreviewProps) {
  const uid = useId().replace(/:/g, '');
  const cards = project.preview_cards ?? [];
  const wires = project.preview_wires ?? [];

  const themeMeta = PROJECT_THEMES.find((t) => t.value === project.theme);
  const isDarkTheme = themeMeta?.group === 'dark';

  const bgColor = project.background_color || (isDarkTheme ? '#1e293b' : '#f9fafb');
  const defaultCardFill = isDarkTheme ? '#334155' : '#ffffff';
  const defaultCardBorder = isDarkTheme ? '#475569' : '#cbd5e1';
  const defaultTextColor = isDarkTheme ? '#f1f5f9' : '#1f2937';
  const defaultWireColor = project.wire_color || (isDarkTheme ? '#818cf8' : '#4f46e5');
  const defaultWireStyle: WireStyle = project.wire_style || 'curved';
  const pattern = project.background_pattern || 'dots';
  const patternColor = isDarkTheme ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.14)';

  if (cards.length === 0) {
    return (
      <div
        style={{ backgroundColor: bgColor }}
        className={`${className} relative flex items-center justify-center overflow-hidden`}
      >
        {pattern === 'dots' && (
          <div
            className="absolute inset-0 opacity-60"
            style={{
              backgroundImage: `radial-gradient(${patternColor} 1px, transparent 1px)`,
              backgroundSize: '14px 14px',
            }}
          />
        )}
        {pattern === 'grid' && (
          <div
            className="absolute inset-0 opacity-60"
            style={{
              backgroundImage: `linear-gradient(to right, ${patternColor} 1px, transparent 1px), linear-gradient(to bottom, ${patternColor} 1px, transparent 1px)`,
              backgroundSize: '14px 14px',
            }}
          />
        )}
        <div className="relative z-10 flex flex-col items-center gap-1 opacity-40">
          <Sparkles className={`w-6 h-6 ${isDarkTheme ? 'text-slate-300' : 'text-indigo-400'}`} />
        </div>
      </div>
    );
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of cards) {
    minX = Math.min(minX, c.x - c.width / 2);
    maxX = Math.max(maxX, c.x + c.width / 2);
    minY = Math.min(minY, c.y - c.height / 2);
    maxY = Math.max(maxY, c.y + c.height / 2);
  }

  const contentW = Math.max(160, maxX - minX);
  const contentH = Math.max(120, maxY - minY);
  const padX = Math.max(56, contentW * 0.16);
  const padY = Math.max(48, contentH * 0.18);
  const vx = minX - padX;
  const vy = minY - padY;
  const vw = contentW + padX * 2;
  const vh = contentH + padY * 2;

  const cardsById = new globalThis.Map(cards.map((c) => [c.id, c]));
  const sortedCards = [...cards].sort((a, b) => a.index - b.index);
  const patternStep = Math.max(20, Math.round(Math.max(vw, vh) / 26));

  return (
    <svg
      viewBox={`${vx} ${vy} ${vw} ${vh}`}
      preserveAspectRatio="xMidYMid slice"
      className={`${className} block select-none`}
      style={{ backgroundColor: bgColor }}
    >
      <defs>
        {pattern === 'dots' && (
          <pattern
            id={`pat-${uid}`}
            width={patternStep}
            height={patternStep}
            patternUnits="userSpaceOnUse"
          >
            <circle cx={patternStep / 2} cy={patternStep / 2} r={Math.max(1.2, patternStep * 0.06)} fill={patternColor} />
          </pattern>
        )}
        {pattern === 'grid' && (
          <pattern
            id={`pat-${uid}`}
            width={patternStep}
            height={patternStep}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${patternStep} 0 L 0 0 0 ${patternStep}`}
              fill="none"
              stroke={patternColor}
              strokeWidth={Math.max(1, patternStep * 0.04)}
            />
          </pattern>
        )}
        <marker
          id={`arr-end-${uid}`}
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="5"
          markerHeight="5"
          orient="auto"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill={defaultWireColor} />
        </marker>
        <marker
          id={`arr-start-${uid}`}
          viewBox="0 0 10 10"
          refX="1.5"
          refY="5"
          markerWidth="5"
          markerHeight="5"
          orient="auto"
        >
          <path d="M 10 1 L 0 5 L 10 9 z" fill={defaultWireColor} />
        </marker>
      </defs>

      <rect x={vx} y={vy} width={vw} height={vh} fill={bgColor} />
      {pattern !== 'none' && <rect x={vx} y={vy} width={vw} height={vh} fill={`url(#pat-${uid})`} />}

      {/* Frames (arrière-plan) */}
      {sortedCards
        .filter((c) => c.card_type === 'frame')
        .map((c) => (
          <g key={`frame-${c.id}`}>
            <rect
              x={c.x - c.width / 2}
              y={c.y - c.height / 2}
              width={c.width}
              height={c.height}
              rx={16}
              fill={c.background_color || '#94a3b8'}
              fillOpacity={0.18}
              stroke={c.border_color || '#64748b'}
              strokeWidth={2.5}
              strokeDasharray="10 6"
            />
            {(c.text || '').trim() && (
              <text
                x={c.x - c.width / 2 + 14}
                y={c.y - c.height / 2 + 20}
                dominantBaseline="central"
                fontFamily="ui-sans-serif, system-ui, sans-serif"
                fontSize={15}
                fontWeight={700}
                fill={c.text_color || defaultTextColor}
              >
                {(c.text || '').trim().slice(0, 40)}
              </text>
            )}
          </g>
        ))}

      {/* Wires */}
      {wires.map((w) => {
        const fromCard = cardsById.get(w.fromId);
        const toCard = cardsById.get(w.toId);
        if (!fromCard || !toCard) return null;
        const start = getAnchor(fromCard, w.fromSide);
        const end = getAnchor(toCard, w.toSide);
        const style: WireStyle = (w.style || defaultWireStyle) as WireStyle;
        const arrowMode: ArrowMode = w.arrow_mode || 'end';
        const d = buildPreviewWirePath(start, end, w.fromSide, w.toSide, style);
        const strokeColor = w.color || defaultWireColor;
        return (
          <path
            key={w.id}
            d={d}
            fill="none"
            stroke={strokeColor}
            strokeWidth={3.5}
            strokeLinecap="round"
            strokeDasharray={style === 'dashed' ? '9 7' : undefined}
            markerEnd={
              arrowMode === 'end' || arrowMode === 'both' ? `url(#arr-end-${uid})` : undefined
            }
            markerStart={arrowMode === 'both' ? `url(#arr-start-${uid})` : undefined}
          />
        );
      })}

      {/* Cards */}
      {sortedCards.filter((c) => c.card_type !== 'frame').map((c) => {
        const left = c.x - c.width / 2;
        const top = c.y - c.height / 2;
        const radius = Math.min(c.border_radius ?? 12, Math.min(c.width, c.height) / 2);

        if (c.card_type === 'sticker') {
          const sticker = getStickerById(c.sticker_name);
          if (!sticker) return null;
          const Icon = sticker.icon;
          const size = Math.max(20, Math.min(c.width, c.height) * 0.8);
          return (
            <g key={c.id} transform={`translate(${c.x - size / 2}, ${c.y - size / 2})`}>
              <Icon
                width={size}
                height={size}
                color={c.background_color || sticker.defaultColor}
                strokeWidth={2}
              />
            </g>
          );
        }

        const fill = c.background_color || defaultCardFill;
        const stroke = c.border_color || defaultCardBorder;
        const textColor = c.text_color || defaultTextColor;
        const rawText = (c.text || '').trim();
        const shortText = rawText.length > 22 ? `${rawText.slice(0, 21)}…` : rawText;
        const isImageCard = c.card_type === 'image' || c.card_type === 'image_text';

        return (
          <g key={c.id}>
            {c.shape === 'diamond' ? (
              <polygon
                points={`${c.x},${top} ${left + c.width},${c.y} ${c.x},${top + c.height} ${left},${c.y}`}
                fill={fill}
                stroke={stroke}
                strokeWidth={2.5}
                strokeLinejoin="round"
              />
            ) : c.shape === 'circle' ? (
              <ellipse
                cx={c.x}
                cy={c.y}
                rx={c.width / 2}
                ry={c.height / 2}
                fill={fill}
                stroke={stroke}
                strokeWidth={2.5}
              />
            ) : (
              <rect
                x={left}
                y={top}
                width={c.width}
                height={c.height}
                rx={c.shape === 'pill' ? Math.min(c.width, c.height) / 2 : radius}
                fill={fill}
                stroke={stroke}
                strokeWidth={2.5}
              />
            )}
            {isImageCard && (
              <g transform={`translate(${c.x - 14}, ${c.y - (c.card_type === 'image_text' ? 22 : 14)})`}>
                <ImageIcon width={28} height={28} color={textColor} opacity={0.45} />
              </g>
            )}
            {shortText && c.card_type !== 'image' && (
              <text
                x={c.x}
                y={c.card_type === 'image_text' ? top + c.height * 0.78 : c.y}
                textAnchor="middle"
                dominantBaseline="central"
                fontFamily="ui-sans-serif, system-ui, sans-serif"
                fontSize={Math.max(11, Math.min(18, c.width / 10))}
                fontWeight={600}
                fill={textColor}
              >
                {shortText}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
