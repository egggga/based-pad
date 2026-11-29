import type { Lang } from './i18n';
import type { TelemetrySample } from '../types';

const PORTS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
const AXES = ['x', 'y', 'z'] as const;

/** Стабильный порядок колонок: сначала основные показатели, потом детали. */
const PREFERRED_COLUMNS = [
  'time',
  'speed',
  'voltageMv',
  'currentMa',
  'battery',
  'pitch',
  'roll',
  'heading',
  ...AXES.map(axis => `acceleration.${axis}`),
  ...AXES.map(axis => `angularVelocity.${axis}`),
  ...AXES.map(axis => `rotation.${axis}`),
  'stationary',
  'hubName',
  'resetReason',
  'color',
  'reflection',
  ...AXES.map(axis => `colorHsv.${axis}`),
  'ultrasonicMm',
  'forceN',
  'forcePressed',
  'forceTouched',
  'forceDistanceMm',
  ...PORTS.flatMap(port => [`motor${port}.speed`, `motor${port}.angle`, `motor${port}.load`, `motor${port}.stalled`]),
  'drive.distance',
  'drive.speed',
  'drive.angle',
  'drive.turnRate',
  'raw',
];

type Row = Record<string, string>;

function flatten(sample: TelemetrySample): Row {
  const data = sample.data;
  const row: Row = { time: sample.time };
  const set = (key: string, value: unknown) => {
    if (value !== null && value !== undefined) row[key] = String(value);
  };

  set('speed', data.drive?.speed ?? data.speed);
  set('voltageMv', data.voltageMv);
  set('currentMa', data.currentMa);
  set('battery', data.battery);
  set('pitch', data.pitch);
  set('roll', data.roll);
  set('heading', data.heading);

  const vectors = {
    acceleration: data.acceleration,
    angularVelocity: data.angularVelocity,
    rotation: data.rotation,
    colorHsv: data.colorHsv,
  };
  for (const [name, vector] of Object.entries(vectors)) {
    for (const axis of AXES) set(`${name}.${axis}`, vector?.[axis] ?? null);
  }

  set('stationary', data.stationary);
  set('hubName', data.hubName);
  set('resetReason', data.resetReason);
  set('color', data.color);
  set('reflection', data.reflection);
  set('ultrasonicMm', data.ultrasonicMm);
  set('forceN', data.forceN);
  set('forcePressed', data.forcePressed);
  set('forceTouched', data.forceTouched);
  set('forceDistanceMm', data.forceDistanceMm);

  for (const port of PORTS) {
    const motor = data.motors[port];
    if (!motor) continue;
    set(`motor${port}.speed`, motor.speed);
    set(`motor${port}.angle`, motor.angle);
    set(`motor${port}.load`, motor.load);
    set(`motor${port}.stalled`, motor.stalled);
  }

  if (data.drive) {
    set('drive.distance', data.drive.distance);
    set('drive.speed', data.drive.speed);
    set('drive.angle', data.drive.angle);
    set('drive.turnRate', data.drive.turnRate);
  }

  // Исходный JSON сохраняется всегда: даже незнакомые хабу поля не теряются.
  set('raw', JSON.stringify(data.raw));
  return row;
}

function escapeCsv(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const SIMPLE_LABELS: Record<string, { ru: string; en: string }> = {
  time: { ru: 'Время, с', en: 'Time, s' },
  speed: { ru: 'Скорость модели, мм/с', en: 'Model speed, mm/s' },
  voltageMv: { ru: 'Напряжение, мВ', en: 'Voltage, mV' },
  currentMa: { ru: 'Ток, мА', en: 'Current, mA' },
  battery: { ru: 'Батарея, %', en: 'Battery, %' },
  pitch: { ru: 'Тангаж, °', en: 'Pitch, °' },
  roll: { ru: 'Крен, °', en: 'Roll, °' },
  heading: { ru: 'Курс, °', en: 'Heading, °' },
  stationary: { ru: 'Покой', en: 'Stationary' },
  hubName: { ru: 'Имя хаба', en: 'Hub name' },
  resetReason: { ru: 'Причина перезапуска', en: 'Reset reason' },
  color: { ru: 'Цвет', en: 'Color' },
  reflection: { ru: 'Отражение, %', en: 'Reflection, %' },
  ultrasonicMm: { ru: 'Ультразвук, мм', en: 'Ultrasonic, mm' },
  forceN: { ru: 'Усилие, Н', en: 'Force, N' },
  forcePressed: { ru: 'Нажатие', en: 'Pressed' },
  forceTouched: { ru: 'Касание', en: 'Touched' },
  forceDistanceMm: { ru: 'Расстояние датчика силы, мм', en: 'Force sensor distance, mm' },
  raw: { ru: 'Исходный JSON', en: 'Raw JSON' },
};

const VECTORS: Record<string, { name: { ru: string; en: string }; unit: string }> = {
  acceleration: { name: { ru: 'Ускорение', en: 'Acceleration' }, unit: 'мм/с²' },
  angularVelocity: { name: { ru: 'Угловая скорость', en: 'Angular velocity' }, unit: '°/с' },
  rotation: { name: { ru: 'Поворот', en: 'Rotation' }, unit: '°' },
  colorHsv: { name: { ru: 'Цвет HSV', en: 'Color HSV' }, unit: '' },
};

const MOTOR_FIELDS: Record<string, { ru: string; en: string; unit: string }> = {
  speed: { ru: 'скорость', en: 'speed', unit: '°/с' },
  angle: { ru: 'угол', en: 'angle', unit: '°' },
  load: { ru: 'нагрузка', en: 'load', unit: 'мНм' },
  stalled: { ru: 'срыв', en: 'stall', unit: '' },
};

const DRIVE_FIELDS: Record<string, { ru: string; en: string; unit: string }> = {
  distance: { ru: 'Расстояние привода', en: 'Drive distance', unit: 'мм' },
  speed: { ru: 'Скорость привода', en: 'Drive speed', unit: 'мм/с' },
  angle: { ru: 'Угол привода', en: 'Drive angle', unit: '°' },
  turnRate: { ru: 'Скорость поворота', en: 'Turn rate', unit: '°/с' },
};

/** Локализованная подпись колонки; неизвестные поля остаются латинскими ключами. */
function columnLabel(key: string, lang: Lang): string {
  const pick = (pair: { ru: string; en: string }) => pair[lang];
  if (SIMPLE_LABELS[key]) return pick(SIMPLE_LABELS[key]!);

  const vectorMatch = /^(acceleration|angularVelocity|rotation|colorHsv)\.([xyz])$/.exec(key);
  if (vectorMatch) {
    const vector = VECTORS[vectorMatch[1]!]!;
    const axis = vectorMatch[2]!.toUpperCase();
    const unit = vector.unit ? `, ${vector.unit}` : '';
    return `${pick(vector.name)} ${axis}${unit}`;
  }

  const motorMatch = /^motor([A-F])\.(speed|angle|load|stalled)$/.exec(key);
  if (motorMatch) {
    const field = MOTOR_FIELDS[motorMatch[2]!]!;
    const unit = field.unit ? `, ${field.unit}` : '';
    return `${lang === 'ru' ? 'Мотор' : 'Motor'} ${motorMatch[1]}: ${pick(field)}${unit}`;
  }

  const driveMatch = /^drive\.(distance|speed|angle|turnRate)$/.exec(key);
  if (driveMatch) {
    const field = DRIVE_FIELDS[driveMatch[1]!]!;
    return `${pick(field)}, ${field.unit}`;
  }

  return key;
}

/** CSV со всеми показателями, которые реально присутствовали в записи. */
export function telemetryToCsv(samples: TelemetrySample[], lang: Lang): string {
  const rows = samples.map(flatten);
  const present = new Set(rows.flatMap(row => Object.keys(row)));
  const extras = [...present].filter(key => !PREFERRED_COLUMNS.includes(key)).sort();
  const columns = [
    ...PREFERRED_COLUMNS.filter(key => present.has(key)),
    ...extras,
  ];

  return [
    columns.map(column => escapeCsv(columnLabel(column, lang))).join(','),
    ...rows.map(row => columns.map(column => escapeCsv(row[column] ?? '')).join(',')),
  ].join('\n');
}
