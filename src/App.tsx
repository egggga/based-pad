import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import MainMenu from './components/MainMenu';
import Workspace from './components/Workspace';
import Race from './components/Race';
import RunMpy from './components/RunMpy';
import Settings from './components/Settings';
import FirmwareWizard from './components/FirmwareWizard';
import CommandPalette from './components/CommandPalette';
import Diagnostics from './components/Diagnostics';
import { api, dialogs, setDialogLang } from './lib/tauri';
import { applySettings, loadSettings, saveSettings } from './lib/settings';
import { labels, localizeBackendMessage } from './lib/i18n';
import { normalizeTelemetry } from './lib/telemetry';
import { loadProject, makeFile, saveProject } from './lib/project';
import type {
  AppSettings,
  ConnectMode,
  ConnectReport,
  HubDetails,
  HubFile,
  HubInfo,
  ScanMode,
  ScanReport,
  SupportEvent,
  Telemetry,
  Toast,
  ToastType,
  View,
} from './types';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function App() {
  const [view, setView] = useState<View>('main');
  const [firmwareWizardOpen, setFirmwareWizardOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [connected, setConnected] = useState(false);
  const [hubType, setHubType] = useState('');
  const [hubDetails, setHubDetails] = useState<HubDetails | null>(null);
  const [files, setFiles] = useState<HubFile[]>(loadProject);
  const [activeFile, setActiveFile] = useState<number | null>(() => (files.length ? 0 : null));
  const [consoleMsgs, setConsoleMsgs] = useState<string[]>([]);
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [telemetryEnabled, setTelemetryEnabled] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [supportEvents, setSupportEvents] = useState<SupportEvent[]>([]);
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const t = labels[settings.lang];
  const telemetryErrorLogged = useRef(false);
  const hubsRef = useRef<HubInfo[]>([]);

  useEffect(() => {
    applySettings(settings);
    setDialogLang(settings.lang);
    saveSettings(settings);
  }, [settings]);

  useEffect(() => saveProject(files), [files]);

  const log = useCallback((msg: string) => {
    const text = localizeBackendMessage(msg, settings.lang);
    setConsoleMsgs(prev => [...prev.slice(-300), `[${new Date().toLocaleTimeString()}] ${text}`]);
  }, [settings.lang]);

  const toast = useCallback((msg: string, type: ToastType = 'info') => {
    const text = localizeBackendMessage(msg, settings.lang);
    const id = Date.now() + Math.random();
    setToasts(prev => [...prev, { id, msg: text, type }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 4000);
  }, [settings.lang]);

  // В бандл поддержки попадают только служебные коды, никогда не текст программ.
  const supportEvent = useCallback((code: string, detail?: string) => {
    setSupportEvents(prev => [
      ...prev.slice(-99),
      { time: new Date().toISOString(), code, ...(detail ? { detail } : {}) },
    ]);
  }, []);

  const emptyScanReport = useCallback(
    (mode: ScanMode): ScanReport => ({
      mode,
      adapter: 'unknown',
      elapsedMs: 0,
      rawCount: 0,
      acceptedCount: 0,
      hubs: [],
      rejected: [],
    }),
    []
  );

  const scanHubs = useCallback(
    async (mode: ScanMode): Promise<ScanReport> => {
      try {
        const report = await api.scanHubs(mode);
        hubsRef.current = report.hubs;
        log(t.app.hubFound(report.hubs.length));
        log(
          `[scan] mode=${report.mode} adapter=${report.adapter} raw=${report.rawCount} accepted=${report.acceptedCount} elapsed=${report.elapsedMs}ms`
        );
        for (const hub of report.hubs) {
          log(
            `[scan] ${hub.id} name="${hub.name}" rssi=${hub.rssi ?? 'n/a'} services=${hub.services.join(',') || '-'} accepted=${hub.accepted} reason="${hub.reason}"`
          );
        }
        for (const rejected of report.rejected) {
          log(`[scan:reject] ${rejected.address} name="${rejected.name}" reason="${rejected.reason}"`);
        }
        supportEvent(
          'scan.done',
          `mode=${report.mode} raw=${report.rawCount} accepted=${report.acceptedCount}`
        );
        return report;
      } catch (error) {
        const message = errorMessage(error);
        log(t.app.scanError(message));
        toast(t.app.scanError(message), 'error');
        return emptyScanReport(mode);
      }
    },
    [emptyScanReport, log, supportEvent, toast, t]
  );

  const connectHub = useCallback(
    async (id: string, mode: ConnectMode): Promise<ConnectReport | null> => {
      try {
        const report =
          mode === 'address' ? await api.connectHubAddress(id) : await api.connectHub(id, mode);
        for (const item of report.steps) {
          log(
            `[connect:${report.mode}] attempt=${item.attempt} stage=${item.stage} ${item.ok ? 'ok' : 'fail'} ${item.detail}`
          );
        }
        supportEvent(
          report.ok ? 'hub.connected' : 'hub.connectFailed',
          `mode=${report.mode} steps=${report.steps.map(item => `${item.stage}:${item.ok ? 1 : 0}`).join(',')}`
        );
        if (!report.ok || report.error) {
          const message = report.error ?? t.workspace.connectFailed;
          log(t.app.connectError(message));
          toast(t.app.connectError(message), 'error');
          return report;
        }

        const details = await api.hubDetails();
        const name = details.name || hubsRef.current.find(hub => hub.id === id)?.name || id;
        setConnected(true);
        setHubType(details.hubType);
        setHubDetails(details);
        log(
          `${t.app.connected(name)} (${details.hubType}), ${t.workspace.firmware.toLowerCase()} ${details.firmware}, ${t.workspace.protocol.toLowerCase()} ${details.protocol}`
        );
        toast(t.app.connected(details.hubType), 'success');
        return report;
      } catch (error) {
        const message = errorMessage(error);
        log(t.app.connectError(message));
        toast(t.app.connectError(message), 'error');
        return null;
      }
    },
    [log, supportEvent, toast, t]
  );

  const disconnectHub = useCallback(async () => {
    try {
      await api.disconnectHub();
      setConnected(false);
      setHubType('');
      setHubDetails(null);
      setTelemetry(null);
      setTelemetryEnabled(false);
      supportEvent('hub.disconnected');
      log(t.app.disconnected);
      toast(t.app.disconnected, 'info');
    } catch (error) {
      const message = errorMessage(error);
      log(t.app.disconnectError(message));
      toast(t.app.disconnectError(message), 'error');
    }
  }, [log, supportEvent, toast, t]);

  const compileCode = useCallback(async (code: string) => {
    try {
      const result = await api.compileCode(code);
      supportEvent('code.checked');
      log(result);
      toast(t.app.codeChecked, 'success');
      return result;
    } catch (error) {
      const message = errorMessage(error);
      log(t.app.compileError(message));
      toast(t.app.compileError(message), 'error');
      throw error;
    }
  }, [log, supportEvent, toast, t]);

  const hasTelemetryCode = (code: string) =>
    /\bAppData\b/.test(code) && /\.(write_json|write_bytes|configure)\s*\(/.test(code);

  const uploadCode = useCallback(async (code: string) => {
    try {
      const hasAppData = hasTelemetryCode(code);
      if (hubDetails && !hubDetails.hasRepl) {
        const result = await api.runPythonCode(code);
        setTelemetryEnabled(hasAppData);
        supportEvent('code.uploaded.mpy', hasAppData ? 'telemetry' : 'no-telemetry');
        if (!hasAppData) setTelemetry(null);
        log(result.message);
        log(hasAppData ? t.app.telemetryOn : t.app.telemetryOff);
        toast(t.app.codeSent, 'success');
        return;
      }
      const result = await api.uploadCode(code);
      setTelemetryEnabled(hasAppData);
      supportEvent('code.uploaded', hasAppData ? 'telemetry' : 'no-telemetry');
      if (!hasAppData) setTelemetry(null);
      log(result);
      log(hasAppData ? t.app.telemetryOn : t.app.telemetryOff);
      toast(t.app.codeSent, 'success');
    } catch (error) {
      const message = errorMessage(error);
      log(t.app.uploadError(message));
      toast(t.app.uploadError(message), 'error');
      throw error;
    }
  }, [hubDetails, log, supportEvent, toast, t]);

  const pickMpyFile = useCallback(async () => {
    try {
      return await dialogs.pickMpyFile();
    } catch (error) {
      const message = errorMessage(error);
      if (!message.includes('отменён') && !message.includes('cancelled')) {
        toast(t.app.firmwareError(message), 'error');
      }
      return null;
    }
  }, [toast, t]);

  const inspectMpyFile = useCallback(
    async (path: string) => {
      try {
        return await api.inspectMpyFile(path);
      } catch (error) {
        throw new Error(errorMessage(error));
      }
    },
    []
  );

  const runMpyFile = useCallback(
    async (path: string) => {
      try {
        const result = await api.runMpyFile(path);
        supportEvent('mpy.run', String(result.info.size));
        // В скомпилированном файле нет исходников: используем эвристику по байткоду.
        setTelemetryEnabled(result.info.appDataHint);
        setTelemetry(null);
        log(result.message);
        log(result.info.appDataHint ? t.app.telemetryOn : t.app.telemetryOff);
        toast(t.app.codeSent, 'success');
        return result;
      } catch (error) {
        const message = errorMessage(error);
        log(t.app.uploadError(message));
        toast(t.app.uploadError(message), 'error');
        throw error;
      }
    },
    [log, supportEvent, toast, t]
  );

  const stopProgram = useCallback(async () => {
    try {
      const result = await api.stopProgram();
      supportEvent('program.stopped');
      log(result);
      setTelemetryEnabled(false);
      setTelemetry(null);
      toast(t.app.programStopped, 'info');
    } catch (error) {
      const message = errorMessage(error);
      log(t.app.stopError(message));
      toast(t.app.stopError(message), 'error');
    }
  }, [log, supportEvent, toast, t]);

  const getTelemetry = useCallback(async (): Promise<Telemetry | null> => {
    if (!telemetryEnabled) return null;
    try {
      const data = normalizeTelemetry(await api.getTelemetry());
      telemetryErrorLogged.current = false;
      setTelemetry(data);
      return data;
    } catch (error) {
      if (!telemetryErrorLogged.current) {
        log(t.app.telemetryError(errorMessage(error)));
        telemetryErrorLogged.current = true;
      }
      return null;
    }
  }, [log, t, telemetryEnabled]);

  const createFile = useCallback((name: string) => {
    const file = makeFile(name);
    if (files.some(existing => existing.name.toLowerCase() === file.name.toLowerCase())) {
      toast(t.app.fileExists(file.name), 'error');
      return;
    }
    setFiles(prev => [...prev, file]);
    setActiveFile(files.length);
    log(t.app.fileCreated(file.name));
    toast(t.app.fileCreated(file.name), 'success');
  }, [files, log, toast, t]);

  const importFiles = useCallback(async () => {
    try {
      const paths = await dialogs.pickPythonFiles();
      if (!paths || paths.length === 0) return;
      const opened = await api.readPythonFiles(paths);
      const byPath = new Map(files.map(file => [file.path || file.id, file]));
      opened.forEach(file => byPath.set(file.path || file.id, file));
      const merged = [...byPath.values()];
      setFiles(merged);
      if (opened.length) {
        const firstNew = merged.findIndex(file =>
          opened.some(imported => imported.path === file.path)
        );
        if (firstNew >= 0) setActiveFile(firstNew);
      }
      log(t.app.filesImported(opened.length));
      toast(t.app.filesImported(opened.length), 'success');
    } catch (error) {
      const message = errorMessage(error);
      if (!message.includes('отменён') && !message.includes('cancelled')) {
        log(t.app.openError(message));
        toast(t.app.openError(message), 'error');
      }
    }
  }, [files, log, toast, t]);

  const saveFile = useCallback(async (index: number, saveAs = false) => {
    const file = files[index];
    if (!file) return;
    try {
      let path = file.path;
      if (!path || saveAs) {
        const chosen = await dialogs.pickPythonSave(file.name);
        if (!chosen) return;
        path = chosen;
      }
      await api.writePythonFile(path, file.content);
      setFiles(prev => prev.map((item, i) => (i === index ? { ...item, path } : item)));
      log(t.app.saved(path));
      toast(t.app.saved(file.name), 'success');
    } catch (error) {
      const message = errorMessage(error);
      log(t.app.saveError(message));
      toast(t.app.saveError(message), 'error');
    }
  }, [files, log, toast, t]);

  const deleteFile = useCallback((index: number) => {
    const file = files[index];
    if (!file) return;
    setFiles(prev => prev.filter((_, i) => i !== index));
    setActiveFile(current => {
      if (current === index) return files.length > 1 ? Math.min(index, files.length - 2) : null;
      if (current !== null && current > index) return current - 1;
      return current;
    });
    log(t.app.fileClosed(file.name));
  }, [files, log, t]);

  const renameFile = useCallback((index: number, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const finalName = trimmed.toLowerCase().endsWith('.py') ? trimmed : `${trimmed}.py`;
    if (files.some((file, i) => i !== index && file.name.toLowerCase() === finalName.toLowerCase())) {
      toast(t.app.fileExists(finalName), 'error');
      return;
    }
    setFiles(prev => prev.map((file, i) => (i === index ? { ...file, name: finalName } : file)));
    log(t.app.fileRenamed(finalName));
  }, [files, log, toast, t]);

  const updateContent = useCallback((index: number, content: string) => {
    setFiles(prev => prev.map((file, i) => (i === index ? { ...file, content } : file)));
  }, []);

  const replCommand = useCallback(async (code: string) => {
    try {
      return await api.replCommand(code);
    } catch (error) {
      throw new Error(errorMessage(error));
    }
  }, []);

  const clearConsole = useCallback(() => setConsoleMsgs([]), []);
  const navigate = useCallback((next: View) => setView(next), []);

  const firmwareDone = useCallback(
    (message: string) => {
      supportEvent('firmware.done');
      log(message);
      toast(message, 'success');
    },
    [log, supportEvent, toast]
  );

  const firmwareError = useCallback(
    (message: string) => {
      supportEvent('firmware.error');
      toast(t.app.firmwareError(message), 'error');
    },
    [supportEvent, toast, t]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(true);
      }
    };
    // Capture-фаза: Monaco на Windows использует Ctrl+K как префикс своих команд
    // и может остановить событие раньше, чем оно дойдёт до bubble-слушателя.
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const openDiagnostics = useCallback(() => {
    supportEvent('diagnostics.opened');
    navigate('diagnostics');
  }, [navigate, supportEvent]);

  const toggleTheme = useCallback(() => {
    const next = settings.theme === 'dark' ? 'light' : settings.theme === 'light' ? 'egggga' : 'dark';
    setSettings(prev => ({ ...prev, theme: next }));
    supportEvent('theme.changed', next);
  }, [settings.theme, supportEvent]);

  const toggleLang = useCallback(() => {
    setSettings(prev => ({ ...prev, lang: prev.lang === 'ru' ? 'en' : 'ru' }));
    supportEvent('language.changed');
  }, [supportEvent]);

  return (
    <div className="app">
      <div className="toast-container">
        {toasts.map(t => (
          <div key={t.id} className={`toast toast-${t.type}`}>
            <span className="toast-icon">
              {t.type === 'success' && <CheckCircle2 size={16} />}
              {t.type === 'error' && <AlertCircle size={16} />}
              {t.type === 'info' && <Info size={16} />}
            </span>
            <span>{t.msg}</span>
          </div>
        ))}
      </div>

      {view === 'main' && (
        <MainMenu
          onNavigate={navigate}
          onOpenPalette={() => setPaletteOpen(true)}
          connected={connected}
          hubType={localizeBackendMessage(hubType, settings.lang)}
          hubDetails={hubDetails}
          lang={settings.lang}
        />
      )}
      {view === 'workspace' && (
        <Workspace
          lang={settings.lang}
          theme={settings.theme}
          connected={connected}
          hubType={localizeBackendMessage(hubType, settings.lang)}
          hubDetails={hubDetails}
          files={files}
          activeFile={activeFile}
          consoleMsgs={consoleMsgs}
          onClearConsole={clearConsole}
          onActiveFileChange={setActiveFile}
          onNavigateBack={() => navigate('main')}
          onLog={log}
          onScanHubs={scanHubs}
          onConnectHub={connectHub}
          onDisconnectHub={disconnectHub}
          onCompileCode={compileCode}
          onUploadCode={uploadCode}
          onStopProgram={stopProgram}
          onCreateFile={createFile}
          onImportFiles={importFiles}
          onSaveFile={saveFile}
          onDeleteFile={deleteFile}
          onRenameFile={renameFile}
          onUpdateContent={updateContent}
          onReplCommand={replCommand}
        />
      )}
      {view === 'race' && (
        <Race
          lang={settings.lang}
          telemetryEnabled={telemetryEnabled}
          telemetry={telemetry}
          onGetTelemetry={getTelemetry}
          onNavigateBack={() => navigate('main')}
          onLog={log}
        />
      )}
      {view === 'mpy' && (
        <RunMpy
          lang={settings.lang}
          connected={connected}
          hubType={localizeBackendMessage(hubType, settings.lang)}
          consoleMsgs={consoleMsgs}
          onNavigateBack={() => navigate('main')}
          onLog={log}
          onPickFile={pickMpyFile}
          onInspect={inspectMpyFile}
          onRun={runMpyFile}
          onStop={stopProgram}
        />
      )}
      {view === 'settings' && (
        <Settings
          settings={settings}
          onSettingsChange={setSettings}
          onNavigateBack={() => navigate('main')}
          onOpenFirmwareWizard={() => setFirmwareWizardOpen(true)}
          onOpenDiagnostics={openDiagnostics}
          onLog={log}
        />
      )}
      {view === 'diagnostics' && (
        <Diagnostics
          lang={settings.lang}
          events={supportEvents}
          onNavigateBack={() => navigate('main')}
          onLog={log}
        />
      )}
      {firmwareWizardOpen && (
        <FirmwareWizard
          lang={settings.lang}
          onClose={() => setFirmwareWizardOpen(false)}
          onDone={firmwareDone}
          onError={firmwareError}
        />
      )}
      {paletteOpen && (
        <CommandPalette
          lang={settings.lang}
          onClose={() => setPaletteOpen(false)}
          onNavigate={navigate}
          onOpenFirmwareWizard={() => setFirmwareWizardOpen(true)}
          onOpenDiagnostics={openDiagnostics}
          onToggleTheme={toggleTheme}
          onToggleLang={toggleLang}
        />
      )}
    </div>
  );
}
