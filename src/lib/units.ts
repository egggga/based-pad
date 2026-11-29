export type SpeedUnit = 'kmh' | 'ms' | 'mms';
export type DistanceUnit = 'm' | 'cm' | 'km' | 'mm';
export type UnitChoice = SpeedUnit | DistanceUnit;
export type UnitKind = 'speed' | 'distance';

export const SPEED_UNITS: SpeedUnit[] = ['kmh', 'ms', 'mms'];
export const DISTANCE_UNITS: DistanceUnit[] = ['m', 'cm', 'km', 'mm'];

export function isSpeedUnit(value: unknown): value is SpeedUnit {
  return value === 'kmh' || value === 'ms' || value === 'mms';
}

export function isDistanceUnit(value: unknown): value is DistanceUnit {
  return value === 'mm' || value === 'cm' || value === 'm' || value === 'km';
}

/** Базовые единицы в модели телеметрии: мм/с для скорости и мм для расстояния. */
export function convertValue(
  value: number | null,
  kind: UnitKind | undefined,
  unit: UnitChoice | undefined
): number | null {
  if (value === null) return null;
  if (kind === 'speed') {
    if (unit === 'ms') return value / 1000;
    if (unit === 'kmh') return (value / 1000) * 3.6;
    return value;
  }
  if (kind === 'distance') {
    if (unit === 'cm') return value / 10;
    if (unit === 'm') return value / 1000;
    if (unit === 'km') return value / 1_000_000;
    return value;
  }
  return value;
}

export function unitLabel(kind: UnitKind | undefined, unit: UnitChoice | undefined): string {
  if (kind === 'speed') {
    if (unit === 'ms') return 'м/с';
    if (unit === 'kmh') return 'км/ч';
    return 'мм/с';
  }
  if (kind === 'distance') {
    if (unit === 'cm') return 'см';
    if (unit === 'm') return 'м';
    if (unit === 'km') return 'км';
    return 'мм';
  }
  return '';
}

export const DEFAULT_UNIT: Record<UnitKind, UnitChoice> = {
  speed: 'kmh',
  distance: 'm',
};
