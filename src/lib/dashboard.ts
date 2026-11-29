import type { MotorTelemetry, Telemetry } from '../types';
import {
  DEFAULT_UNIT,
  isDistanceUnit,
  isSpeedUnit,
  type UnitChoice,
  type UnitKind,
} from './units';

export type WidgetKind =
  | 'speed'
  | 'voltage'
  | 'current'
  | 'battery'
  | 'horizon'
  | 'pitch'
  | 'roll'
  | 'heading'
  | 'acceleration'
  | 'angularVelocity'
  | 'rotation'
  | 'stationary'
  | 'motorSpeed'
  | 'motorAngle'
  | 'motorLoad'
  | 'motorStalled'
  | 'motorTable'
  | 'driveDistance'
  | 'driveAngle'
  | 'driveTurnRate'
  | 'color'
  | 'colorHsv'
  | 'reflection'
  | 'ultrasonic'
  | 'force'
  | 'forceState'
  | 'hubName'
  | 'resetReason'
  | 'route'
  | 'stability';

export type WidgetVariant =
  | 'number'
  | 'sparkline'
  | 'gauge'
  | 'bar'
  | 'vector'
  | 'horizon3d'
  | 'heatmap'
  | 'routeMap'
  | 'bars'
  | 'gauges'
  | 'grid'
  | 'status'
  | 'text'
  | 'motorTable';

export type WidgetGroup = 'drive' | 'imu' | 'motor' | 'sensor' | 'system' | 'composite';

export type MotorPort = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
export type Axis = 'x' | 'y' | 'z';

export interface WidgetConfig {
  id: string;
  kind: WidgetKind;
  variant: WidgetVariant;
  /** Ширина в колонках 12-колоночной сетки (2–12). */
  span: number;
  /** Высота в рядах сетки (1–3). */
  height: number;
  axis?: Axis;
  port?: MotorPort | 'all';
  unitChoice?: UnitChoice;
}

export type WidgetValue = number | string | boolean | null;

export interface BarValue {
  label: string;
  value: number | null;
}

export interface WidgetDefinition {
  group: WidgetGroup;
  variants: WidgetVariant[];
  defaultVariant: WidgetVariant;
  unit: string;
  unitKind?: UnitKind;
  range?: [number, number];
  read: (data: Telemetry, config: WidgetConfig) => WidgetValue;
  bars?: (data: Telemetry, config: WidgetConfig) => BarValue[];
}

const PORTS: MotorPort[] = ['A', 'B', 'C', 'D', 'E', 'F'];

function axisValue(
  data: Telemetry,
  config: WidgetConfig,
  pick: (data: Telemetry) => { x: number; y: number; z: number } | null
): number | null {
  const vector = pick(data);
  if (!vector) return null;
  return vector[config.axis ?? 'x'];
}

function motorField(
  data: Telemetry,
  config: WidgetConfig,
  field: keyof MotorTelemetry
): number | null {
  const port = config.port ?? 'all';
  if (port !== 'all') {
    const value = data.motors[port]?.[field];
    return typeof value === 'number' ? value : null;
  }
  const values = PORTS.map(p => data.motors[p]?.[field]).filter(
    (value): value is number => typeof value === 'number'
  );
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + Math.abs(value), 0) / values.length;
}

function motorBars(
  data: Telemetry,
  field: 'speed' | 'angle' | 'load'
): BarValue[] {
  return PORTS.map(port => ({
    label: port,
    value: typeof data.motors[port]?.[field] === 'number' ? data.motors[port]![field]! : null,
  }));
}

function vectorBars(
  data: Telemetry,
  pick: (data: Telemetry) => { x: number; y: number; z: number } | null
): BarValue[] {
  const vector = pick(data);
  return (['x', 'y', 'z'] as const).map(axis => ({
    label: axis.toUpperCase(),
    value: vector ? vector[axis] : null,
  }));
}

const RESET_REASONS: Record<number, string> = {
  0: 'normal',
  1: 'reboot',
  2: 'watchdog',
};

export const WIDGETS: Record<WidgetKind, WidgetDefinition> = {
  speed: {
    group: 'drive',
    variants: ['number', 'sparkline', 'gauge', 'bar'],
    defaultVariant: 'number',
    unitKind: 'speed',
    unit: 'мм/с',
    range: [0, 1000],
    read: data => data.drive?.speed ?? data.speed,
  },
  voltage: {
    group: 'drive',
    variants: ['number', 'sparkline', 'gauge', 'bar'],
    defaultVariant: 'number',
    unit: 'V',
    range: [6000, 9000],
    read: data =>
      data.voltageMv === null ? null : Math.round((data.voltageMv / 1000) * 100) / 100,
  },
  current: {
    group: 'drive',
    variants: ['number', 'sparkline', 'gauge', 'bar'],
    defaultVariant: 'number',
    unit: 'mA',
    range: [0, 3000],
    read: data => data.currentMa,
  },
  battery: {
    group: 'drive',
    variants: ['number', 'gauge', 'bar'],
    defaultVariant: 'gauge',
    unit: '%',
    range: [0, 100],
    read: data => data.battery,
  },
  horizon: {
    group: 'composite',
    variants: ['horizon3d', 'heatmap', 'number', 'sparkline'],
    defaultVariant: 'horizon3d',
    unit: '°',
    read: data => data.pitch,
  },
  pitch: {
    group: 'imu',
    variants: ['number', 'sparkline', 'gauge', 'horizon3d', 'heatmap'],
    defaultVariant: 'number',
    unit: '°',
    range: [-90, 90],
    read: data => data.pitch,
  },
  roll: {
    group: 'imu',
    variants: ['number', 'sparkline', 'gauge', 'horizon3d', 'heatmap'],
    defaultVariant: 'number',
    unit: '°',
    range: [-90, 90],
    read: data => data.roll,
  },
  heading: {
    group: 'imu',
    variants: ['number', 'sparkline', 'gauge', 'bar'],
    defaultVariant: 'gauge',
    unit: '°',
    range: [0, 360],
    read: data => data.heading,
  },
  acceleration: {
    group: 'imu',
    variants: ['vector', 'number', 'sparkline'],
    defaultVariant: 'vector',
    unit: 'mm/s²',
    read: (data, config) => axisValue(data, config, item => item.acceleration),
    bars: data => vectorBars(data, item => item.acceleration),
  },
  angularVelocity: {
    group: 'imu',
    variants: ['vector', 'number', 'sparkline'],
    defaultVariant: 'vector',
    unit: '°/s',
    read: (data, config) => axisValue(data, config, item => item.angularVelocity),
    bars: data => vectorBars(data, item => item.angularVelocity),
  },
  rotation: {
    group: 'imu',
    variants: ['vector', 'number', 'sparkline'],
    defaultVariant: 'vector',
    unit: '°',
    read: (data, config) => axisValue(data, config, item => item.rotation),
    bars: data => vectorBars(data, item => item.rotation),
  },
  stationary: {
    group: 'imu',
    variants: ['status', 'text'],
    defaultVariant: 'status',
    unit: '',
    read: data => data.stationary,
  },
  motorSpeed: {
    group: 'motor',
    variants: ['bars', 'gauges', 'grid', 'number', 'sparkline'],
    defaultVariant: 'bars',
    unit: '°/s',
    read: (data, config) => motorField(data, config, 'speed'),
    bars: data => motorBars(data, 'speed'),
  },
  motorAngle: {
    group: 'motor',
    variants: ['bars', 'gauges', 'grid', 'number', 'sparkline'],
    defaultVariant: 'bars',
    unit: '°',
    read: (data, config) => motorField(data, config, 'angle'),
    bars: data => motorBars(data, 'angle'),
  },
  motorLoad: {
    group: 'motor',
    variants: ['bars', 'gauges', 'grid', 'number', 'sparkline'],
    defaultVariant: 'bars',
    unit: 'mNm',
    read: (data, config) => motorField(data, config, 'load'),
    bars: data => motorBars(data, 'load'),
  },
  motorStalled: {
    group: 'motor',
    variants: ['grid', 'status'],
    defaultVariant: 'grid',
    unit: '',
    read: data => PORTS.some(port => data.motors[port]?.stalled === true),
    bars: data =>
      PORTS.map(port => ({
        label: port,
        value: data.motors[port]?.stalled === undefined ? null : data.motors[port]?.stalled ? 1 : 0,
      })),
  },
  motorTable: {
    group: 'motor',
    variants: ['motorTable', 'grid'],
    defaultVariant: 'motorTable',
    unit: '',
    read: data => (data.motors.A?.load !== undefined ? data.motors.A.load : null),
    bars: data =>
      PORTS.map(port => ({
        label: port,
        value: data.motors[port]?.load ?? null,
      })),
  },
  driveDistance: {
    group: 'drive',
    variants: ['number', 'sparkline', 'gauge', 'bar'],
    defaultVariant: 'number',
    unitKind: 'distance',
    unit: 'мм',
    read: data => data.drive?.distance ?? null,
  },
  driveAngle: {
    group: 'drive',
    variants: ['number', 'sparkline', 'gauge', 'bar'],
    defaultVariant: 'number',
    unit: '°',
    read: data => data.drive?.angle ?? null,
  },
  driveTurnRate: {
    group: 'drive',
    variants: ['number', 'sparkline', 'gauge', 'bar'],
    defaultVariant: 'number',
    unit: '°/s',
    read: data => data.drive?.turnRate ?? null,
  },
  color: {
    group: 'sensor',
    variants: ['text', 'status'],
    defaultVariant: 'text',
    unit: '',
    read: data => data.color,
  },
  colorHsv: {
    group: 'sensor',
    variants: ['vector', 'number', 'sparkline'],
    defaultVariant: 'vector',
    unit: '° / %',
    read: (data, config) => axisValue(data, config, item => item.colorHsv),
    bars: data => vectorBars(data, item => item.colorHsv),
  },
  reflection: {
    group: 'sensor',
    variants: ['number', 'gauge', 'bar', 'sparkline'],
    defaultVariant: 'number',
    unit: '%',
    range: [0, 100],
    read: data => data.reflection,
  },
  ultrasonic: {
    group: 'sensor',
    variants: ['number', 'gauge', 'sparkline'],
    defaultVariant: 'number',
    unit: 'mm',
    range: [0, 2500],
    read: data => data.ultrasonicMm,
  },
  force: {
    group: 'sensor',
    variants: ['number', 'gauge', 'sparkline'],
    defaultVariant: 'number',
    unit: 'N',
    range: [0, 100],
    read: data => data.forceN,
  },
  forceState: {
    group: 'sensor',
    variants: ['status', 'grid'],
    defaultVariant: 'status',
    unit: '',
    read: data => data.forcePressed,
    bars: data => [
      { label: 'P', value: data.forcePressed === null ? null : data.forcePressed ? 1 : 0 },
      { label: 'T', value: data.forceTouched === null ? null : data.forceTouched ? 1 : 0 },
    ],
  },
  hubName: {
    group: 'system',
    variants: ['text', 'status'],
    defaultVariant: 'text',
    unit: '',
    read: data => data.hubName,
  },
  resetReason: {
    group: 'system',
    variants: ['text', 'status'],
    defaultVariant: 'text',
    unit: '',
    read: data => (data.resetReason === null ? null : RESET_REASONS[data.resetReason] ?? String(data.resetReason)),
  },
  route: {
    group: 'composite',
    variants: ['routeMap', 'sparkline'],
    defaultVariant: 'routeMap',
    unitKind: 'speed',
    unit: 'мм/с',
    read: data => data.drive?.speed ?? data.speed,
  },
  stability: {
    group: 'composite',
    variants: ['heatmap', 'sparkline', 'number'],
    defaultVariant: 'heatmap',
    unit: '°',
    read: data => data.pitch,
  },
};

export const WIDGET_KINDS = Object.keys(WIDGETS) as WidgetKind[];

export const WIDGET_GROUPS: WidgetGroup[] = [
  'drive',
  'imu',
  'motor',
  'sensor',
  'system',
  'composite',
];

export const DEFAULT_WIDGETS: WidgetConfig[] = [
  { id: 'w-speed', kind: 'speed', variant: 'number', span: 3, height: 1, unitChoice: 'kmh' },
  { id: 'w-voltage', kind: 'voltage', variant: 'number', span: 3, height: 1 },
  { id: 'w-current', kind: 'current', variant: 'number', span: 3, height: 1 },
  { id: 'w-battery', kind: 'battery', variant: 'gauge', span: 3, height: 1 },
  { id: 'w-horizon', kind: 'horizon', variant: 'horizon3d', span: 4, height: 2 },
  { id: 'w-stability', kind: 'stability', variant: 'heatmap', span: 4, height: 2 },
  { id: 'w-route', kind: 'route', variant: 'routeMap', span: 4, height: 2 },
  { id: 'w-motors', kind: 'motorLoad', variant: 'bars', span: 12, height: 2, port: 'all' },
];

const STORAGE_KEY = 'based-pad-dashboard-v1';

const clamp = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback;

/** Восстанавливает раскладку, отбрасывая неизвестные или повреждённые записи. */
export function loadWidgets(): WidgetConfig[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_WIDGETS.map(widget => ({ ...widget }));
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_WIDGETS.map(widget => ({ ...widget }));
    const seen = new Set<string>();
    const widgets: WidgetConfig[] = [];
    for (const item of parsed) {
      if (item === null || typeof item !== 'object') continue;
      const candidate = item as Partial<WidgetConfig>;
      if (
        typeof candidate.kind !== 'string' ||
        !(candidate.kind in WIDGETS) ||
        typeof candidate.variant !== 'string'
      ) {
        continue;
      }
      const kind = candidate.kind as WidgetKind;
      const definition = WIDGETS[kind];
      const variant = definition.variants.includes(candidate.variant as WidgetVariant)
        ? (candidate.variant as WidgetVariant)
        : definition.defaultVariant;
      const id =
        typeof candidate.id === 'string' && candidate.id && !seen.has(candidate.id)
          ? candidate.id
          : `${kind}-${Math.random().toString(36).slice(2, 9)}`;
      seen.add(id);
      widgets.push({
        id,
        kind,
        variant,
        span: clamp(candidate.span, 2, 12, definition.defaultVariant === 'horizon3d' ? 4 : 3),
        height: clamp(candidate.height, 1, 3, 1),
        axis: candidate.axis === 'x' || candidate.axis === 'y' || candidate.axis === 'z' ? candidate.axis : undefined,
        port:
          candidate.port === 'A' ||
          candidate.port === 'B' ||
          candidate.port === 'C' ||
          candidate.port === 'D' ||
          candidate.port === 'E' ||
          candidate.port === 'F' ||
          candidate.port === 'all'
            ? candidate.port
            : 'all',
        unitChoice:
          definition.unitKind === 'speed' && isSpeedUnit(candidate.unitChoice)
            ? candidate.unitChoice
            : definition.unitKind === 'distance' && isDistanceUnit(candidate.unitChoice)
              ? candidate.unitChoice
              : definition.unitKind
                ? DEFAULT_UNIT[definition.unitKind]
                : undefined,
      });
    }
    return widgets.length ? widgets : DEFAULT_WIDGETS.map(widget => ({ ...widget }));
  } catch {
    return DEFAULT_WIDGETS.map(widget => ({ ...widget }));
  }
}

export function saveWidgets(widgets: WidgetConfig[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(widgets));
  } catch {
    // localStorage может быть недоступен — панель продолжает работать в памяти.
  }
}

export function makeWidget(kind: WidgetKind): WidgetConfig {
  const definition = WIDGETS[kind];
  return {
    id: `${kind}-${Math.random().toString(36).slice(2, 9)}`,
    kind,
    variant: definition.defaultVariant,
    span: kind === 'horizon' || kind === 'route' || kind === 'stability' ? 4 : 3,
    height: kind === 'horizon' || kind === 'route' || kind === 'stability' ? 2 : 1,
    port: definition.group === 'motor' ? 'all' : undefined,
    axis: definition.variants.includes('vector') ? 'x' : undefined,
    unitChoice: definition.unitKind ? DEFAULT_UNIT[definition.unitKind] : undefined,
  };
}
