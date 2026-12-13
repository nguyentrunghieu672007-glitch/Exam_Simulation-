import React, { useMemo, useState } from 'react';
import { Minus, TrendingDown, TrendingUp } from 'lucide-react';

export interface ProgressPoint {
  id: string;
  label: string;
  score: number;
  maxScore: number;
  part1Score?: number;
  part2Score?: number;
  part3Score?: number;
  dateLabel: string;
}

interface ScoreProgressChartProps {
  title: string;
  subtitle?: string;
  points: ProgressPoint[];
}

export const ScoreProgressChart: React.FC<ScoreProgressChartProps> = ({
  title,
  subtitle,
  points,
}) => {
  const [activePointIdx, setActivePointIdx] = useState<number | null>(null);

  const normalizedPoints = useMemo(() => {
    return points.map((p, idx) => {
      const safeMax = p.maxScore > 0 ? p.maxScore : 10;
      const normalized10 = Number(((p.score / safeMax) * 10).toFixed(2));
      return {
        ...p,
        index: idx,
        normalized10: Math.max(0, Math.min(10, normalized10)),
      };
    });
  }, [points]);

  const stats = useMemo(() => {
    if (normalizedPoints.length === 0) {
      return { avg: 0, best: 0, latest: 0, deltaFirst: 0, deltaPrev: 0 };
    }
    const sum = normalizedPoints.reduce((acc, p) => acc + p.normalized10, 0);
    const avg = Number((sum / normalizedPoints.length).toFixed(2));
    const best = Math.max(...normalizedPoints.map((p) => p.normalized10));
    const first = normalizedPoints[0].normalized10;
    const latest = normalizedPoints[normalizedPoints.length - 1].normalized10;
    const prev =
      normalizedPoints.length >= 2
        ? normalizedPoints[normalizedPoints.length - 2].normalized10
        : latest;
    return {
      avg,
      best: Number(best.toFixed(2)),
      latest: Number(latest.toFixed(2)),
      deltaFirst: Number((latest - first).toFixed(2)),
      deltaPrev: Number((latest - prev).toFixed(2)),
    };
  }, [normalizedPoints]);

  if (normalizedPoints.length === 0) {
    return (
      <div className="bg-slate-50 border border-dashed border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
        Chưa có bài nộp nào để vẽ biểu đồ tiến độ điểm.
      </div>
    );
  }

  const width = 720;
  const height = 240;
  const padLeft = 42;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 38;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const coords = normalizedPoints.map((p, i) => {
    const x =
      normalizedPoints.length === 1
        ? padLeft + chartW / 2
        : padLeft + (i / (normalizedPoints.length - 1)) * chartW;
    const y = padTop + chartH - (p.normalized10 / 10) * chartH;
    return { ...p, x, y };
  });

  const polylinePoints = coords.map((c) => `${c.x},${c.y}`).join(' ');
  const areaPath =
    coords.length >= 2
      ? `M ${coords[0].x} ${padTop + chartH} L ${coords
          .map((c) => `${c.x} ${c.y}`)
          .join(' L ')} L ${coords[coords.length - 1].x} ${padTop + chartH} Z`
      : '';

  const highlighted =
    activePointIdx !== null && coords[activePointIdx]
      ? coords[activePointIdx]
      : coords[coords.length - 1];

  const trendState =
    normalizedPoints.length < 2
      ? 'single'
      : stats.deltaFirst > 0.15
        ? 'up'
        : stats.deltaFirst < -0.15
          ? 'down'
          : 'flat';

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <h4 className="text-base font-display font-bold text-slate-900">{title}</h4>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {trendState === 'up' && (
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md tabular-nums">
              <TrendingUp className="w-3.5 h-3.5" />
              Tiến bộ +{stats.deltaFirst} đ so với bài đầu
            </span>
          )}
          {trendState === 'down' && (
            <span className="inline-flex items-center gap-1.5 font-semibold text-red-700 bg-red-50 border border-red-200 px-2.5 py-1 rounded-md tabular-nums">
              <TrendingDown className="w-3.5 h-3.5" />
              Giảm {stats.deltaFirst} đ so với bài đầu
            </span>
          )}
          {trendState === 'flat' && (
            <span className="inline-flex items-center gap-1.5 font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-md tabular-nums">
              <Minus className="w-3.5 h-3.5" />
              Phong độ ổn định ({stats.deltaFirst >= 0 ? `+${stats.deltaFirst}` : stats.deltaFirst} đ)
            </span>
          )}
          {trendState === 'single' && (
            <span className="text-xs text-slate-500">
              Cần từ 2 lần làm đề trở lên để xem đường xu hướng
            </span>
          )}
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-[11px] text-slate-500">Số bài đã làm</div>
          <div className="text-lg font-display font-bold text-slate-900 tabular-nums mt-0.5">
            {normalizedPoints.length}
          </div>
        </div>
        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-[11px] text-slate-500">Điểm trung bình (hệ 10)</div>
          <div className="text-lg font-display font-bold text-slate-900 tabular-nums mt-0.5">
            {stats.avg} đ
          </div>
        </div>
        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-[11px] text-slate-500">Điểm cao nhất</div>
          <div className="text-lg font-display font-bold text-emerald-700 tabular-nums mt-0.5">
            {stats.best} đ
          </div>
        </div>
        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-[11px] text-slate-500">Bài gần nhất</div>
          <div className="text-lg font-display font-bold text-blue-700 tabular-nums mt-0.5">
            {stats.latest} đ
          </div>
        </div>
      </div>

      {/* SVG Line & Area Chart */}
      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[460px] h-56 select-none"
          role="img"
          aria-label={title}
        >
          <defs>
            <linearGradient id="scoreProgressFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1d4ed8" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Y-axis horizontal gridlines (0, 2.5, 5, 7.5, 10) */}
          {[0, 2.5, 5, 7.5, 10].map((tick) => {
            const y = padTop + chartH - (tick / 10) * chartH;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke={tick === 5 ? '#cbd5e1' : '#e2e8f0'}
                  strokeDasharray={tick === 0 ? undefined : '4 4'}
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize={11}
                  fill="#64748b"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Shaded area */}
          {areaPath && <path d={areaPath} fill="url(#scoreProgressFill)" />}

          {/* Trend polyline */}
          {coords.length >= 2 && (
            <polyline
              fill="none"
              stroke="#1d4ed8"
              strokeWidth={2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={polylinePoints}
            />
          )}

          {/* Data points & X-axis labels */}
          {coords.map((pt, i) => {
            const isSelected = highlighted?.id === pt.id;
            const showXLabel =
              coords.length <= 10 ||
              i === 0 ||
              i === coords.length - 1 ||
              i % Math.ceil(coords.length / 8) === 0;

            return (
              <g
                key={pt.id}
                className="cursor-pointer"
                onMouseEnter={() => setActivePointIdx(i)}
                onClick={() => setActivePointIdx(i)}
              >
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isSelected ? 6.5 : 4.5}
                  fill={isSelected ? '#1d4ed8' : '#ffffff'}
                  stroke="#1d4ed8"
                  strokeWidth={2.5}
                />
                <text
                  x={pt.x}
                  y={pt.y - 11}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={isSelected ? '700' : '600'}
                  fill={isSelected ? '#1e3a8a' : '#334155'}
                >
                  {pt.normalized10}
                </text>
                {showXLabel && (
                  <text
                    x={pt.x}
                    y={height - 12}
                    textAnchor="middle"
                    fontSize={10}
                    fill="#64748b"
                  >
                    Lần {i + 1}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Highlighted Point Detail Bar */}
      {highlighted && (
        <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-700 min-w-0">
            <span className="font-semibold text-blue-700">Lần {highlighted.index + 1}</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-slate-900 truncate max-w-[260px]">
              {highlighted.label}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-500">{highlighted.dateLabel}</span>
          </div>
          <div className="flex items-center gap-3 font-mono-code tabular-nums">
            <span className="font-bold text-blue-700">
              {highlighted.score}/{highlighted.maxScore} đ
            </span>
            {typeof highlighted.part1Score === 'number' && (
              <span className="text-slate-500">
                P.I: {highlighted.part1Score} · P.II: {highlighted.part2Score ?? 0} · P.III:{' '}
                {highlighted.part3Score ?? 0}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
