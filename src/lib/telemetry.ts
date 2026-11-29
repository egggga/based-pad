import type { DriveTelemetry, MotorTelemetry, Telemetry, Vec3 } from '../types';

type Raw = Record<string, unknown>;

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function pickNumber(raw: Raw, keys: string[]): number | null {
  for (const key of keys) {
    const value = finite(raw[key]);
    if (value !== null) return value;
  }
  return null;
}

function asRecord(value: unknown): Raw | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Raw)
    : null;
}

function asVec3(value: unknown): Vec3 | null {
  if (Array.isArray(value) && value.length >= 3) {
    const x = finite(value[0]);
    const y = finite(value[1]);
    const z = finite(value[2]);
    return x !== null && y !== null && z !== null ? { x, y, z } : null;
  }
  const obj = asRecord(value);
  if (!obj) return null;
  const x = finite(obj.x);
  const y = finite(obj.y);
  const z = finite(obj.z);
  return x !== null && y !== null && z !== null ? { x, y, z } : null;
}

function readMotors(raw: Raw): Record<string, MotorTelemetry> {
  const container = asRecord(raw.motors) ?? {};
  const motors: Record<string, MotorTelemetry> = {};

  for (const port of ['A', 'B', 'C', 'D', 'E', 'F']) {
    const direct =
      container[port] ??
      container[port.toLowerCase()] ??
      raw[`motor${port}`] ??
      raw[`motor_${port.toLowerCase()}`];
    if (direct === undefined || direct === null) continue;

    const obj = asRecord(direct);
    if (!obj) {
      const angle = finite(direct);
      if (angle !== null) motors[port] = { angle };
      continue;
    }

    const motor: MotorTelemetry = {};
    const speed = pickNumber(obj, ['speed', 'speedDegS', 'speed_dps']);
    const angle = pickNumber(obj, ['angle', 'angleDeg', 'angle_deg']);
    const load = pickNumber(obj, ['load', 'loadMnM', 'load_mNm', 'torque']);
    if (speed !== null) motor.speed = speed;
    if (angle !== null) motor.angle = angle;
    if (load !== null) motor.load = load;
    if (typeof obj.stalled === 'boolean') motor.stalled = obj.stalled;
    if (Object.keys(motor).length > 0) motors[port] = motor;
  }

  return motors;
}

function readDrive(raw: Raw): DriveTelemetry | null {
  const container = asRecord(raw.drive) ?? raw;
  const drive: DriveTelemetry = {};
  const distance = pickNumber(container, ['distance', 'distanceMm', 'driveDistance']);
  const speed = pickNumber(container, ['speed', 'driveSpeed', 'drive_speed']);
  const angle = pickNumber(container, ['angle', 'driveAngle', 'drive_angle']);
  const turnRate = pickNumber(container, ['turnRate', 'turn_rate', 'turnRateDegS']);
  if (distance !== null) drive.distance = distance;
  if (speed !== null) drive.speed = speed;
  if (angle !== null) drive.angle = angle;
  if (turnRate !== null) drive.turnRate = turnRate;
  return Object.keys(drive).length > 0 ? drive : null;
}

/** Приводит прозрачный JSON от хаба к единой модели телеметрии. */
export function normalizeTelemetry(raw: Raw | null | undefined): Telemetry | null {
  if (!raw) return null;

  const tilt = asRecord(raw.tilt);
  const tiltArray = Array.isArray(raw.tilt) ? raw.tilt : null;
  const pitch =
    pickNumber(raw, ['pitch', 'pitchDeg']) ??
    (tiltArray ? finite(tiltArray[0]) : null) ??
    (tilt ? pickNumber(tilt, ['pitch', 'x']) : null);
  const roll =
    pickNumber(raw, ['roll', 'rollDeg']) ??
    (tiltArray ? finite(tiltArray[1]) : null) ??
    (tilt ? pickNumber(tilt, ['roll', 'y']) : null);

  const voltage = pickNumber(raw, [
    'voltageMv',
    'voltage_mv',
    'batteryVoltageMv',
    'batteryVoltage',
    'voltage',
  ]);
  const voltageMv =
    voltage !== null && voltage > 0 && voltage < 30 ? Math.round(voltage * 1000) : voltage;

  const batteryRaw = pickNumber(raw, ['battery', 'batteryPercent', 'battery_percent']);
  const battery =
    batteryRaw !== null && batteryRaw >= 0 && batteryRaw <= 1
      ? Math.round(batteryRaw * 100)
      : batteryRaw;

  const resetReason =
    pickNumber(raw, ['resetReason', 'reset_reason']) ??
    null;

  return {
    source: 'hub',
    receivedAt: Date.now(),
    voltageMv,
    currentMa: pickNumber(raw, ['currentMa', 'current_ma', 'current']),
    speed: pickNumber(raw, ['speed', 'driveSpeed', 'drive_speed']),
    battery,
    pitch,
    roll,
    heading: pickNumber(raw, ['heading', 'yaw', 'headingDeg']),
    acceleration:
      asVec3(raw.acceleration) ??
      asVec3(raw.accel) ??
      asVec3(raw.imuAcceleration),
    angularVelocity:
      asVec3(raw.angularVelocity) ??
      asVec3(raw.angular_velocity) ??
      asVec3(raw.gyro),
    rotation:
      asVec3(raw.rotation) ??
      asVec3(raw.imuRotation) ??
      null,
    stationary: typeof raw.stationary === 'boolean' ? raw.stationary : null,
    hubName:
      typeof raw.name === 'string'
        ? raw.name
        : typeof raw.hubName === 'string'
          ? raw.hubName
          : null,
    resetReason,
    color: typeof raw.color === 'string' ? raw.color : null,
    reflection: pickNumber(raw, ['reflection', 'reflectedLight', 'reflected']),
    colorHsv: asVec3(raw.hsv) ?? asVec3(raw.colorHsv),
    ultrasonicMm: pickNumber(raw, ['ultrasonic', 'ultrasonicMm', 'distanceMm', 'sonicDistance']),
    forceN: pickNumber(raw, ['force', 'forceN']),
    forcePressed: typeof raw.forcePressed === 'boolean' ? raw.forcePressed : null,
    forceTouched: typeof raw.forceTouched === 'boolean' ? raw.forceTouched : null,
    forceDistanceMm: pickNumber(raw, ['forceDistance', 'forceDistanceMm']),
    motors: readMotors(raw),
    drive: readDrive(raw),
    raw,
  };
}

export const hasTelemetryValues = (data: Telemetry | null): boolean =>
  data !== null &&
  [
    data.voltageMv,
    data.currentMa,
    data.speed,
    data.battery,
    data.pitch,
    data.roll,
    data.heading,
  ].some(value => value !== null) ||
  (data !== null &&
    (data.acceleration !== null ||
      data.angularVelocity !== null ||
      data.rotation !== null ||
      data.color !== null ||
      data.reflection !== null ||
      data.ultrasonicMm !== null ||
      data.forceN !== null ||
      Object.keys(data.motors).length > 0 ||
      data.drive !== null));
