import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open, save } from '@tauri-apps/plugin-dialog';
import { labels } from './i18n';
import type { Lang } from './i18n';
import type {
  ConnectMode,
  ConnectReport,
  DiagnosticsSnapshot,
  EmbeddedFirmware,
  FirmwareProgress,
  HubDetails,
  HubFile,
  MpyInfo,
  MpyRunResult,
  ScanMode,
  ScanReport,
} from '../types';

let dialogLang: Lang = 'ru';

export function setDialogLang(lang: Lang): void {
  dialogLang = lang;
}

const isTauri = () =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export async function invoke<T>(
  command: string,
  args?: Record<string, unknown>
): Promise<T> {
  if (!isTauri()) {
    throw new Error(dialogText().tauriRequired);
  }
  return tauriInvoke<T>(command, args);
}

const pythonFilter = [{ name: 'Python', extensions: ['py'] }];
const dialogText = () => labels[dialogLang].dialogs;

async function requireTauri(): Promise<void> {
  if (!isTauri()) {
    throw new Error(dialogText().tauriRequired);
  }
}

export const dialogs = {
  async pickPythonFiles(): Promise<string[] | null> {
    await requireTauri();
    const chosen = await open({
      title: dialogText().openPython,
      multiple: true,
      filters: pythonFilter,
    });
    if (!chosen) return null;
    return Array.isArray(chosen) ? chosen : [chosen];
  },

  async pickPythonSave(name: string): Promise<string | null> {
    await requireTauri();
    return save({
      title: dialogText().savePython,
      defaultPath: name,
      filters: pythonFilter,
    });
  },

  async pickTextSave(name: string): Promise<string | null> {
    await requireTauri();
    return save({
      title: dialogText().saveCsv,
      defaultPath: name,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
  },

  async pickMpyFile(): Promise<string | null> {
    await requireTauri();
    const chosen = await open({
      title: dialogText().openMpy,
      multiple: false,
      filters: [{ name: 'Pybricks program', extensions: ['mpy'] }],
    });
    return Array.isArray(chosen) ? chosen[0] ?? null : chosen;
  },

  async pickSave(
    name: string,
    title: string,
    filter: { name: string; extensions: string[] }
  ): Promise<string | null> {
    await requireTauri();
    return save({ title, defaultPath: name, filters: [filter] });
  },

};

export const api = {
  scanHubs: (mode: ScanMode) => invoke<ScanReport>('scan_hubs', { mode }),

  connectHub: (hubId: string, mode: ConnectMode) =>
    invoke<ConnectReport>('connect_hub', { hubId, mode }),

  connectHubAddress: (address: string) =>
    invoke<ConnectReport>('connect_hub_address', { address }),

  hubDetails: () => invoke<HubDetails>('hub_details'),

  disconnectHub: () => invoke<void>('disconnect_hub'),

  compileCode: (code: string) => invoke<string>('compile_code', { code }),

  uploadCode: (code: string) => invoke<string>('upload_code', { code }),

  inspectMpyFile: (path: string) => invoke<MpyInfo>('inspect_mpy_file', { path }),

  runMpyFile: (path: string) => invoke<MpyRunResult>('run_mpy_file', { path }),

  runPythonCode: (code: string) => invoke<MpyRunResult>('run_python_code', { code }),

  stopProgram: () => invoke<string>('stop_program'),

  getTelemetry: () => invoke<Record<string, unknown> | null>('get_telemetry'),

  replCommand: (code: string) => invoke<string>('repl_command', { code }),

  readPythonFiles: (paths: string[]) => invoke<HubFile[]>('read_python_files', { paths }),

  writePythonFile: (path: string, content: string) =>
    invoke<string>('write_python_file', { path, content }),

  writeTextFile: (path: string, content: string) =>
    invoke<string>('write_text_file', { path, content }),

  listEmbeddedFirmware: () => invoke<EmbeddedFirmware[]>('list_embedded_firmware'),

  firmwareLicense: () => invoke<string>('firmware_license'),

  flashEmbeddedFirmware: (key: string) =>
    invoke<string>('flash_embedded_firmware', { key }),

  diagnosticsSnapshot: () => invoke<DiagnosticsSnapshot>('diagnostics_snapshot'),
};

export const events = {
  async onFirmwareProgress(
    handler: (progress: FirmwareProgress) => void
  ): Promise<() => void> {
    return listen<FirmwareProgress>('firmware-progress', event => handler(event.payload));
  },
};
