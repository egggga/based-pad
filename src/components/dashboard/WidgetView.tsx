import { useEffect, useRef } from 'react';
import type { WidgetConfig, WidgetDefinition, WidgetValue, BarValue } from '../../lib/dashboard';
import type { RoutePoint, Telemetry, TelemetrySample } from '../../types';
import type { WidgetCopy } from '../../lib/i18n';
import { convertValue, unitLabel } from '../../lib/units';

export type Copy = WidgetCopy;

interface WidgetViewProps {
  config: WidgetConfig;
  definition: WidgetDefinition;
  data: Telemetry | null;
  samples: TelemetrySample[];
  route: RoutePoint[];
  copy: Copy;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function hasValue(value: WidgetValue): boolean {
  return value !== null && value !== undefined && value !== '';
}

function formatValue(value: WidgetValue, digits = 1): string {
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(digits);
  if (typeof value === 'boolean') return value ? 'YES' : 'NO';
  return String(value);
}

function Sparkline({ values }: { values: number[] }) {
  const data = values.slice(-40);
  if (data.length < 2) return <div className="widget-spark-empty" />;
  const max = Math.max(...data);
  const min = Math.min(...data);
  const span = max - min || 1;
  const points = data
    .map((value, index) => {
      const x = (index / (data.length - 1)) * 100;
      const y = 24 - ((value - min) / span) * 20;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg className="widget-sparkline" viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Gauge({
  value,
  min,
  max,
  label,
}: {
  value: number | null;
  min: number;
  max: number;
  label?: string;
}) {
  const ratio = value === null ? 0 : clamp((value - min) / (max - min || 1), 0, 1);
  const angle = -90 + ratio * 180;
  return (
    <div className="widget-gauge">
      <svg viewBox="0 0 100 58" aria-hidden="true">
        <path d="M 10 50 A 40 40 0 0 1 90 50" className="gauge-track" />
        <path
          d="M 10 50 A 40 40 0 0 1 90 50"
          className="gauge-fill"
          pathLength={100}
          strokeDasharray={`${ratio * 100} 100`}
        />
        <line
          x1="50"
          y1="50"
          x2={50 + 30 * Math.cos((angle * Math.PI) / 180)}
          y2={50 + 30 * Math.sin((angle * Math.PI) / 180)}
          className="gauge-needle"
        />
        <circle cx="50" cy="50" r="3" className="gauge-hub" />
      </svg>
      <div className="gauge-value">{value === null ? '—' : formatValue(value)}</div>
      {label && <div className="gauge-label">{label}</div>}
    </div>
  );
}

function BarRow({ item, max }: { item: BarValue; max: number }) {
  const ratio = item.value === null ? 0 : clamp(Math.abs(item.value) / max, 0, 1);
  return (
    <div className="widget-bar-row">
      <span className="bar-label">{item.label}</span>
      <div className="bar-track">
        <div className="bar-fill" style={{ width: `${ratio * 100}%` }} />
      </div>
      <span className="bar-value">{item.value === null ? '—' : formatValue(item.value)}</span>
    </div>
  );
}

const WIDTH = 600;
const HEIGHT = 150;
const COLS = 24;
const ROWS = 8;

function mix(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function heatColor(score: number): string {
  const green: [number, number, number] = [125, 255, 92];
  const cyan: [number, number, number] = [0, 229, 255];
  const magenta: [number, number, number] = [255, 79, 216];
  const from = score < 0.5 ? green : cyan;
  const to = score < 0.5 ? cyan : magenta;
  const t = score < 0.5 ? score * 2 : (score - 0.5) * 2;
  return `rgb(${mix(from[0], to[0], t)}, ${mix(from[1], to[1], t)}, ${mix(from[2], to[2], t)})`;
}

function Heatmap({ samples, copy }: { samples: TelemetrySample[]; copy: Copy }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const data = samples.slice(-120).filter(s => s.data.pitch !== null && s.data.roll !== null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || data.length < 2) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = '#0d1017';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const cells: number[][] = Array.from({ length: ROWS }, () => Array<number>(COLS).fill(0));
    data.forEach((sample, index) => {
      const pitch = sample.data.pitch ?? 0;
      const roll = sample.data.roll ?? 0;
      const col = Math.min(COLS - 1, Math.floor((index / data.length) * COLS));
      const row = Math.min(ROWS - 1, Math.max(0, Math.floor(((roll + 60) / 120) * ROWS)));
      const deviation = Math.abs(pitch) + Math.abs(roll) * 0.5;
      cells[row]![col] = Math.max(cells[row]![col] ?? 0, Math.min(1, deviation / 45));
    });

    const cellWidth = WIDTH / COLS;
    const cellHeight = HEIGHT / ROWS;
    for (let row = 0; row < ROWS; row += 1) {
      for (let col = 0; col < COLS; col += 1) {
        const score = cells[row]![col] ?? 0;
        ctx.fillStyle = score > 0 ? heatColor(score) : 'rgba(255,255,255,0.035)';
        ctx.globalAlpha = score > 0 ? 0.35 + score * 0.65 : 1;
        ctx.fillRect(col * cellWidth + 1, row * cellHeight + 1, cellWidth - 2, cellHeight - 2);
      }
    }
    ctx.globalAlpha = 1;
  }, [data]);

  if (data.length < 2) return null;
  return (
    <div className="widget-heatmap">
      <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} aria-label={copy.kinds.stability} />
      <div className="heatmap-legend">
        <span>{copy.stable}</span>
        <div className="heatmap-gradient" />
        <span>{copy.unstable}</span>
      </div>
    </div>
  );
}

function HorizonCube({ data, copy }: { data: Telemetry | null; copy: Copy }) {
  const pitch = data?.pitch ?? null;
  const roll = data?.roll ?? null;
  if (pitch === null || roll === null) return null;
  return (
    <div className="horizon-widget">
      <div className="horizon-scene">
        <div
          className="horizon-cube"
          style={{
            transform: `rotateX(${clamp(pitch, -70, 70).toFixed(1)}deg) rotateY(${clamp(roll, -70, 70).toFixed(1)}deg)`,
          }}
        >
          <div className="horizon-face horizon-front"><span>F</span></div>
          <div className="horizon-face horizon-back"><span>B</span></div>
          <div className="horizon-face horizon-left"><span>L</span></div>
          <div className="horizon-face horizon-right"><span>R</span></div>
          <div className="horizon-face horizon-top"><span>U</span></div>
          <div className="horizon-face horizon-bottom"><span>D</span></div>
        </div>
        <div className="horizon-crosshair" aria-hidden="true" />
      </div>
      <div className="horizon-readout">
        <div><span>{copy.kinds.pitch}</span><strong>{pitch.toFixed(1)}°</strong></div>
        <div><span>{copy.kinds.roll}</span><strong>{roll.toFixed(1)}°</strong></div>
      </div>
    </div>
  );
}

function RouteCanvas({ points, copy }: { points: RoutePoint[]; copy: Copy }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hasData = points.length >= 2;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !hasData) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = 600;
    const height = 220;
    const padding = 22;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#0d1017';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let x = padding; x < width; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = padding; y < height; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = Math.max(maxX - minX, 1);
    const spanY = Math.max(maxY - minY, 1);
    const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY);
    const offsetX = (width - spanX * scale) / 2;
    const offsetY = (height - spanY * scale) / 2;
    const projected = points.map(point => ({
      x: offsetX + (point.x - minX) * scale,
      y: height - (offsetY + (point.y - minY) * scale),
    }));

    ctx.beginPath();
    projected.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();

    const first = projected[0]!;
    const last = projected[projected.length - 1]!;
    ctx.fillStyle = '#7dff5c';
    ctx.beginPath();
    ctx.arc(first.x, first.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff4fd8';
    ctx.beginPath();
    ctx.arc(last.x, last.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '11px sans-serif';
    ctx.fillText(copy.start, first.x + 8, first.y - 8);
    ctx.fillText(copy.finish, last.x + 8, last.y - 8);
  }, [points, hasData, copy.start, copy.finish]);

  if (!hasData) return null;
  return <canvas ref={canvasRef} width={600} height={220} className="route-canvas" aria-label={copy.kinds.route} />;
}

export default function WidgetView({
  config, definition, data, samples, route, copy,
}: WidgetViewProps) {
  const toDisplayNumber = (raw: number) =>
    convertValue(raw, definition.unitKind, config.unitChoice) ?? raw;
  const toDisplay = (raw: number | null): number | null =>
    raw === null ? null : toDisplayNumber(raw);
  const rawValue = definition.read(data ?? EMPTY_TELEMETRY, config);
  const value = typeof rawValue === 'number' ? toDisplay(rawValue) : rawValue;
  const bars = definition.bars?.(data ?? EMPTY_TELEMETRY, config) ?? [];
  const history = samples
    .map(sample => definition.read(sample.data, config))
    .filter((item): item is number => typeof item === 'number')
    .map(item => toDisplayNumber(item));
  const [min, max]: [number, number] = definition.range
    ? [toDisplayNumber(definition.range[0]), toDisplayNumber(definition.range[1])]
    : [0, Math.max(100, ...history)];
  const displayUnit = definition.unitKind
    ? unitLabel(definition.unitKind, config.unitChoice)
    : config.kind === 'colorHsv'
      ? config.axis === 'x' ? '°' : '%'
      : definition.unit;
  const empty = <div className="widget-empty">{copy.noData}</div>;

  switch (config.variant) {
    case 'number':
      return hasValue(value) ? (
        <div className="widget-number">
          <strong>{formatValue(value)}</strong>
          {displayUnit && <span>{displayUnit}</span>}
        </div>
      ) : empty;
    case 'sparkline':
      return hasValue(value) ? (
        <div className="widget-spark">
          <div className="widget-number compact">
            <strong>{formatValue(value)}</strong>
            {displayUnit && <span>{displayUnit}</span>}
          </div>
          <Sparkline values={history} />
        </div>
      ) : empty;
    case 'gauge':
      return typeof value === 'number' ? <Gauge value={value} min={min} max={max} /> : empty;
    case 'bar':
      return typeof value === 'number' ? (
        <BarRow item={{ label: displayUnit, value }} max={Math.max(Math.abs(min), Math.abs(max), 1)} />
      ) : empty;
    case 'vector':
      return bars.some(item => item.value !== null) ? (
        <div className="widget-bars">{bars.map((item, index) => <BarRow key={index} item={item} max={Math.max(Math.abs(min), Math.abs(max), 1)} />)}</div>
      ) : empty;
    case 'horizon3d':
      return data?.pitch !== null && data?.roll !== null && data ? <HorizonCube data={data} copy={copy} /> : empty;
    case 'heatmap':
      return samples.some(sample => sample.data.pitch !== null && sample.data.roll !== null) ? (
        <Heatmap samples={samples} copy={copy} />
      ) : empty;
    case 'routeMap':
      return route.length >= 2 ? <RouteCanvas points={route} copy={copy} /> : empty;
    case 'bars':
      return bars.some(item => item.value !== null) ? (
        <div className="widget-bars">{bars.map((item, index) => <BarRow key={index} item={item} max={Math.max(Math.abs(min), Math.abs(max), 1)} />)}</div>
      ) : empty;
    case 'gauges':
      return bars.some(item => item.value !== null) ? (
        <div className="widget-gauges">
          {bars.map((item, index) => (
            <div key={index} className="widget-gauge-cell">
              <Gauge value={item.value} min={min} max={max} label={item.label} />
            </div>
          ))}
        </div>
      ) : empty;
    case 'grid':
      return bars.some(item => item.value !== null) ? (
        <div className="widget-grid-table">
          {bars.map((item, index) => (
            <div key={index} className="widget-grid-cell">
              <span>{item.label}</span>
              <strong>{item.value === null ? '—' : formatValue(item.value)}</strong>
            </div>
          ))}
        </div>
      ) : empty;
    case 'status':
      return hasValue(value) ? (
        <div className={`widget-status ${value === true || value === 'yes' || value === 'normal' || value === 'reboot' ? 'ok' : ''}`}>
          {formatValue(value)}
        </div>
      ) : empty;
    case 'text':
      return hasValue(value) ? <div className="widget-text">{formatValue(value)}</div> : empty;
    case 'motorTable': {
      const ports: string[] =
        config.port && config.port !== 'all'
          ? [config.port]
          : ['A', 'B', 'C', 'D', 'E', 'F'];
      const rows = ports.filter(port => data?.motors[port] !== undefined);
      if (!rows.length) return empty;
      return (
        <div className="widget-motor-table">
          <div className="motor-table-row motor-table-head">
            <span>{copy.port}</span>
            <span>{copy.kinds.motorSpeed}</span>
            <span>{copy.kinds.motorAngle}</span>
            <span>{copy.kinds.motorLoad}</span>
            <span>{copy.kinds.motorStalled}</span>
          </div>
          {rows.map(port => {
            const motor = data!.motors[port]!;
            return (
              <div key={port} className="motor-table-row">
                <strong>{port}</strong>
                <span>{motor.speed === undefined ? '—' : formatValue(motor.speed)}</span>
                <span>{motor.angle === undefined ? '—' : formatValue(motor.angle)}</span>
                <span>{motor.load === undefined ? '—' : formatValue(motor.load)}</span>
                <span className={motor.stalled ? 'motor-stalled' : ''}>
                  {motor.stalled === undefined ? '—' : formatValue(motor.stalled)}
                </span>
              </div>
            );
          })}
        </div>
      );
    }
    default:
      return empty;
  }
}

const EMPTY_TELEMETRY: Telemetry = {
  source: 'hub',
  receivedAt: 0,
  voltageMv: null,
  currentMa: null,
  speed: null,
  battery: null,
  pitch: null,
  roll: null,
  heading: null,
  acceleration: null,
  angularVelocity: null,
  rotation: null,
  stationary: null,
  hubName: null,
  resetReason: null,
  color: null,
  reflection: null,
  colorHsv: null,
  ultrasonicMm: null,
  forceN: null,
  forcePressed: null,
  forceTouched: null,
  forceDistanceMm: null,
  motors: {},
  drive: null,
  raw: {},
};
