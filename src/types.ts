export type View = 'main' | 'workspace' | 'race' | 'mpy' | 'settings' | 'diagnostics';

/** Сведения, безопасные для отправки в support-бандле: без исходного кода. */
export interface SupportEvent {
  time: string;
  code: string;
  detail?: string;
}

export interface FirmwareIntegrity {
  version: string;
  indexOk: boolean;
  filesChecked: number;
  filesOk: number;
}

export interface DiagnosticsSnapshot {
  appVersion: string;
  webviewVersion: string;
  os: string;
  arch: string;
  firmware: FirmwareIntegrity | null;
  firmwareError: string | null;
}
export type AppTheme = 'dark' | 'light' | 'egggga';
export type Lang = 'ru' | 'en';

/** Сведения о скомпилированной программе, которые сообщает Rust-бэкенд. */
export interface MpyInfo {
  size: number;
  format: string;
  abi: number;
  modules: string[];
  appDataHint: boolean;
}

export interface MpyRunResult {
  message: string;
  info: MpyInfo;
}

export interface HubFile {
  id: string;
  name: string;
  path: string;
  content: string;
}

export type ScanMode = 'strict' | 'wide';
export type ConnectMode = 'normal' | 'aggressive' | 'address';

export interface HubInfo {
  id: string;
  name: string;
  hubType: string;
  hubTypeId: string;
  rssi: number | null;
  services: string[];
  hasPybricksService: boolean;
  accepted: boolean;
  reason: string;
}

export interface ScanRejection {
  address: string;
  name: string;
  reason: string;
}

export interface ScanReport {
  mode: ScanMode;
  adapter: string;
  elapsedMs: number;
  rawCount: number;
  acceptedCount: number;
  hubs: HubInfo[];
  rejected: ScanRejection[];
}

export interface ConnectStep {
  stage: string;
  attempt: number;
  ok: boolean;
  detail: string;
}

export interface ConnectReport {
  ok: boolean;
  mode: ConnectMode;
  hubId: string;
  steps: ConnectStep[];
  error: string | null;
}

export interface HubDetails {
  name: string;
  hubType: string;
  protocol: string;
  firmware: string;
  hasRepl: boolean;
  numSlots: number;
}

/** Одна встроенная в приложение официальная прошивка Pybricks v4.1.3. */
export interface EmbeddedFirmware {
  key: string;
  label: string;
  version: string;
  method: string;
  deviceId: number;
  variants: string[];
  supported: boolean;
  sha256: string;
  fileName: string;
}

export interface FirmwareProgress {
  stage: string;
  percent: number;
  message: string;
}

export interface AppSettings {
  theme: AppTheme;
  lang: Lang;
  zoom: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface MotorTelemetry {
  speed?: number;
  angle?: number;
  load?: number;
  stalled?: boolean;
}

export interface DriveTelemetry {
  distance?: number;
  speed?: number;
  angle?: number;
  turnRate?: number;
}

/** Приведённые к единому виду данные, которые реально прислал хаб. */
export interface Telemetry {
  source: 'hub';
  receivedAt: number;
  voltageMv: number | null;
  currentMa: number | null;
  speed: number | null;
  battery: number | null;
  pitch: number | null;
  roll: number | null;
  heading: number | null;
  acceleration: Vec3 | null;
  angularVelocity: Vec3 | null;
  rotation: Vec3 | null;
  stationary: boolean | null;
  hubName: string | null;
  resetReason: number | null;
  color: string | null;
  reflection: number | null;
  colorHsv: Vec3 | null;
  ultrasonicMm: number | null;
  forceN: number | null;
  forcePressed: boolean | null;
  forceTouched: boolean | null;
  forceDistanceMm: number | null;
  motors: Record<string, MotorTelemetry>;
  drive: DriveTelemetry | null;
  raw: Record<string, unknown>;
}

export interface TelemetrySample {
  time: string;
  data: Telemetry;
}

export interface RoutePoint {
  x: number;
  y: number;
}

export type ToastType = 'info' | 'success' | 'error';

export interface Toast {
  id: number;
  msg: string;
  type: ToastType;
}
