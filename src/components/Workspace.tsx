import { useEffect, useState } from 'react';
import Editor from '@monaco-editor/react';
import {
  ArrowLeft,
  Bluetooth,
  BluetoothOff,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FilePlus,
  FileUp,
  FolderOpen,
  Info,
  Pencil,
  Play,
  Save,
  Square,
  X,
} from 'lucide-react';
import Terminal from './Terminal';
import { labels } from '../lib/i18n';
import type { Lang } from '../lib/i18n';
import HubGlyph from './HubGlyph';
import TrademarkNotice from './TrademarkNotice';
import '../lib/monaco';
import { monacoTheme } from '../lib/monaco';
import { HUB_TYPES, matchesHubType } from '../lib/hubs';
import type { HubType } from '../lib/hubs';
import type {
  AppTheme,
  ConnectMode,
  ConnectReport,
  HubDetails,
  HubFile,
  HubInfo,
  ScanMode,
  ScanReport,
} from '../types';

interface WorkspaceProps {
  lang: Lang;
  theme: AppTheme;
  connected: boolean;
  hubType: string;
  hubDetails: HubDetails | null;
  files: HubFile[];
  activeFile: number | null;
  consoleMsgs: string[];
  onClearConsole: () => void;
  onActiveFileChange: (idx: number) => void;
  onNavigateBack: () => void;
  onLog: (msg: string) => void;
  onScanHubs: (mode: ScanMode) => Promise<ScanReport>;
  onConnectHub: (id: string, mode: ConnectMode) => Promise<ConnectReport | null>;
  onDisconnectHub: () => Promise<void>;
  onCompileCode: (code: string) => Promise<string>;
  onUploadCode: (code: string) => Promise<void>;
  onStopProgram: () => Promise<void>;
  onCreateFile: (name: string) => void;
  onImportFiles: () => Promise<void>;
  onSaveFile: (index: number, saveAs?: boolean) => Promise<void>;
  onDeleteFile: (index: number) => void;
  onRenameFile: (index: number, name: string) => void;
  onUpdateContent: (index: number, content: string) => void;
  onReplCommand: (code: string) => Promise<string>;
}

function SignalBars({ rssi, unknownLabel }: { rssi: number | null; unknownLabel: string }) {
  const level = rssi === null ? 0 : rssi >= -55 ? 4 : rssi >= -70 ? 3 : rssi >= -85 ? 2 : 1;
  return (
    <span className="signal-bars" title={rssi === null ? unknownLabel : `${rssi} dBm`}>
      {[1, 2, 3, 4].map(bar => (
        <span key={bar} className={bar <= level ? 'filled' : ''} style={{ height: 4 + bar * 3 }} />
      ))}
      {rssi !== null && <small>{rssi} dBm</small>}
    </span>
  );
}

export default function Workspace({
  lang, theme, connected, hubType, hubDetails, files, activeFile, consoleMsgs, onClearConsole,
  onActiveFileChange, onNavigateBack, onLog,
  onScanHubs, onConnectHub, onDisconnectHub,
  onCompileCode, onUploadCode, onStopProgram,
  onCreateFile, onImportFiles, onSaveFile, onDeleteFile,
  onRenameFile, onUpdateContent, onReplCommand,
}: WorkspaceProps) {
  const [showConnect, setShowConnect] = useState(false);
  const [scanStep, setScanStep] = useState<'type' | 'device'>('type');
  const [selectedType, setSelectedType] = useState<HubType | null>(null);
  const [scanning, setScanning] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [scanMode, setScanMode] = useState<ScanMode>('strict');
  const [connectMode, setConnectMode] = useState<ConnectMode>('normal');
  const [lastScan, setLastScan] = useState<ScanReport | null>(null);
  const [scanResults, setScanResults] = useState<HubInfo[]>([]);
  const [addressInput, setAddressInput] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState('main.py');
  const [terminalCollapsed, setTerminalCollapsed] = useState(false);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [statusOpen, setStatusOpen] = useState(false);

  const t = labels[lang].workspace;
  const term = labels[lang].terminal;
  const active = activeFile !== null ? files[activeFile] : null;

  const handleExecute = async (code: string): Promise<string> => {
    try {
      return await onReplCommand(code);
    } catch (error) {
      return `${term.replError}: ${error instanceof Error ? error.message : String(error)}`;
    }
  };

  const openConnect = () => {
    setShowConnect(true);
    setScanStep('type');
    setSelectedType(null);
    setScanResults([]);
    setLastScan(null);
    setScanning(false);
    setConnecting(false);
    setStatusOpen(false);
  };

  const runScan = async (mode: ScanMode, hubName?: string) => {
    setScanMode(mode);
    setScanning(true);
    setScanResults([]);
    onLog(t.logSearching(hubName ?? selectedType?.name ?? t.connectTitle));
    const report = await onScanHubs(mode);
    setLastScan(report);
    setScanResults(report.hubs);
    setScanning(false);
  };

  const selectType = async (type: HubType) => {
    setSelectedType(type);
    setScanStep('device');
    await runScan('strict', type.name);
  };

  const connect = async (id: string, mode: ConnectMode) => {
    setConnecting(true);
    const report = await onConnectHub(id, mode);
    setConnecting(false);
    if (report?.ok) {
      setShowConnect(false);
      setScanStep('type');
      setSelectedType(null);
    }
  };

  const handleCreate = () => {
    onCreateFile(newName);
    setShowNew(false);
    setNewName('main.py');
  };

  const startRename = (index: number) => {
    setRenaming(index);
    setRenameValue(files[index]?.name ?? '');
  };

  const commitRename = () => {
    if (renaming !== null) onRenameFile(renaming, renameValue);
    setRenaming(null);
  };

  const handleCheck = async () => {
    if (!active) return;
    try {
      await onCompileCode(active.content);
    } catch {
      // Ошибка уже показана тостом и в консоли.
    }
  };

  const handleRun = async () => {
    if (!active) return;
    if (!connected) {
      onLog(t.logNoHubSyntax);
      return;
    }
    if (hubDetails && !hubDetails.hasRepl) {
      onLog(t.replUnsupported);
      return;
    }
    onLog(t.logRun(active.name));
    try {
      await onCompileCode(active.content);
      await onUploadCode(active.content);
    } catch {
      // Ошибка уже показана тостом и в консоли.
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      const target = event.target as HTMLElement | null;
      const inField = !!target?.closest('input, textarea, [contenteditable="true"]');

      if (event.key === 'Escape') {
        setShowConnect(false);
        setShowNew(false);
        setStatusOpen(false);
        setRenaming(null);
      } else if (mod && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (activeFile !== null) void onSaveFile(activeFile);
      } else if (mod && event.key === 'Enter' && !inField) {
        event.preventDefault();
        void handleRun();
      } else if (mod && event.key === '`') {
        event.preventDefault();
        setTerminalCollapsed(prev => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeFile, connected, onSaveFile, handleRun, t]);

  // Строгий скан уже вернул только хабы с сервисом Pybricks. Дополнительная
  // фильтрация по выбранному типу скрывала найденные хабы, если имя в
  // advertisement не содержало ключевое слово выбранного типа. Показываем
  // все принятые хабы, а совпадающий тип поднимаем в начало списка.
  const visibleHubs =
    scanMode === 'strict' && selectedType
      ? [...scanResults].sort(
          (a, b) =>
            Number(matchesHubType(b.name, b.hubType, selectedType)) -
            Number(matchesHubType(a.name, a.hubType, selectedType))
        )
      : scanResults;

  return (
    <div id="workspace-view" className="view active">
      <header className="app-header">
        <button className="btn-back" onClick={onNavigateBack} aria-label={t.backToMenu}>
          <ArrowLeft size={15} /> {t.back}
        </button>

        <div className="header-identity">
          <h1>based-pad-betaV3.06</h1>
          <span className="header-subtitle">{t.programming}</span>
        </div>

        <div className="header-right">
          <div className="hub-status-wrap">
            <button
              type="button"
              className={`hub-status-pill ${connected ? 'connected' : ''}`}
              onClick={() => setStatusOpen(prev => !prev)}
              aria-expanded={statusOpen}
            >
              <Bluetooth size={14} />
              <span>{connected ? hubType : t.hubNotConnected}</span>
              <Info size={12} className="pill-info" />
            </button>
            {statusOpen && (
              <div className="hub-status-popover">
                {connected && hubDetails ? (
                  <>
                    <div className="popover-title">{hubDetails.name}</div>
                    <dl>
                      <div><dt>{t.type}</dt><dd>{hubDetails.hubType}</dd></div>
                      <div><dt>{t.firmware}</dt><dd>{hubDetails.firmware}</dd></div>
                      <div><dt>{t.protocol}</dt><dd>{hubDetails.protocol}</dd></div>
                      <div>
                        <dt>{t.replCapability}</dt>
                        <dd>{hubDetails.hasRepl ? t.yes : t.no}</dd>
                      </div>
                    </dl>
                  </>
                ) : (
                  <p className="popover-empty">{t.statusEmpty}</p>
                )}
              </div>
            )}
          </div>

          <div className="header-actions">
            <button
              className={`btn btn-sm ${connected ? '' : 'btn-accent'}`}
              onClick={connected ? () => void onDisconnectHub() : openConnect}
            >
              {connected ? <BluetoothOff size={14} /> : <Bluetooth size={14} />}
              {connected ? t.disconnect : t.connect}
            </button>
            <button
              className="btn btn-green btn-sm"
              onClick={() => void handleRun()}
              disabled={!connected || !active || (!!hubDetails && !hubDetails.hasRepl)}
              title={
                connected && hubDetails && !hubDetails.hasRepl
                  ? t.runTooltipNoRepl
                  : connected
                    ? t.runTooltip
                    : t.runTooltipNoHub
              }
            >
              <Play size={14} fill="currentColor" /> {t.run}
            </button>
            <button
              className="btn btn-red btn-sm"
              onClick={() => void onStopProgram()}
              disabled={!connected}
              title={t.stopTooltip}
            >
              <Square size={13} fill="currentColor" /> {t.stop}
            </button>
          </div>
        </div>
      </header>

      <div className="workspace-toolbar">
        <button className="btn btn-sm btn-purple" onClick={() => setShowNew(true)}>
          <FilePlus size={14} /> {t.newFile}
        </button>
        <button className="btn btn-sm btn-accent" onClick={() => void onImportFiles()}>
          <FileUp size={14} /> {t.importPy}
        </button>
        <div className="btn-group">
          <button
            className="btn btn-sm"
            onClick={() => activeFile !== null && void onSaveFile(activeFile)}
            disabled={activeFile === null}
            title={t.saveTooltip}
          >
            <Save size={14} /> {t.save}
          </button>
          <button
            className="btn btn-sm btn-split"
            onClick={() => activeFile !== null && void onSaveFile(activeFile, true)}
            disabled={activeFile === null}
            title={t.saveAsTooltip}
            aria-label={t.saveAsTooltip}
          >
            <ChevronDown size={13} />
          </button>
        </div>
        <span className="toolbar-divider" />
        <button className="btn btn-sm btn-cyan" onClick={() => void handleCheck()} disabled={!active}>
          <CheckCircle2 size={14} /> {t.check}
        </button>
        <span className="toolbar-hint">{t.autosave}</span>
      </div>

      <div className="workspace-layout">
        <aside className="sidebar">
          <div className="sidebar-header">
            <span className="sidebar-title"><FolderOpen size={13} /> {t.filesProject}</span>
          </div>
          <div className="file-list">
            {files.length === 0 && <div className="file-item muted">{t.noFiles}</div>}
            {files.map((file, index) => (
              <div key={file.id} className={`file-row ${index === activeFile ? 'active' : ''}`}>
                {renaming === index ? (
                  <input
                    className="file-rename"
                    value={renameValue}
                    autoFocus
                    onChange={event => setRenameValue(event.target.value)}
                    onBlur={commitRename}
                    onKeyDown={event => {
                      if (event.key === 'Enter') commitRename();
                      if (event.key === 'Escape') setRenaming(null);
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className="file-item"
                    onClick={() => onActiveFileChange(index)}
                    onDoubleClick={() => startRename(index)}
                    title={t.doubleClickRename}
                  >
                    <FileCode2 size={13} className="file-icon" />
                    <span>{file.name}</span>
                  </button>
                )}
                <div className="file-row-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    title={t.rename}
                    aria-label={t.rename}
                    onClick={() => startRename(index)}
                  >
                    <Pencil size={12} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title={t.close}
                    aria-label={t.closeFile}
                    onClick={() => onDeleteFile(index)}
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="sidebar-footer muted sidebar-hint">{t.sidebarHint}</div>
        </aside>

        <div className="editor-area">
          <div className="editor-breadcrumbs">
            <span>{t.project}</span>
            <ChevronRight size={11} className="breadcrumb-sep" />
            <strong>{active?.name ?? '—'}</strong>
          </div>
          <div className="tabs">
            {files.map((file, index) => (
              <div
                key={file.id}
                className={`tab ${index === activeFile ? 'active' : ''}`}
                onClick={() => onActiveFileChange(index)}
              >
                <FileCode2 size={12} />
                <span>{file.name}</span>
                <button
                  type="button"
                  className="tab-close"
                  onClick={event => {
                    event.stopPropagation();
                    onDeleteFile(index);
                  }}
                  aria-label={`${t.close} ${file.name}`}
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
          <div id="editor-container">
            {active ? (
              <Editor
                height="100%"
                theme={monacoTheme(theme)}
                path={active.path || active.id}
                language="python"
                value={active.content}
                onChange={value => {
                  if (activeFile === null) return;
                  onUpdateContent(activeFile, value || '');
                }}
                options={{
                  fontSize: 14,
                  lineHeight: 21,
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                  automaticLayout: true,
                  smoothScrolling: true,
                  renderLineHighlight: 'all',
                  padding: { top: 12 },
                }}
              />
            ) : (
              <div className="editor-empty-state">
                <div className="empty-icon"><FileCode2 size={34} /></div>
                <h2>{t.emptyTitle}</h2>
                <p>{t.emptyText}</p>
                <div className="empty-actions">
                  <button className="btn btn-green" onClick={() => setShowNew(true)}>
                    <FilePlus size={14} /> {t.newFile}
                  </button>
                  <button className="btn btn-accent" onClick={() => void onImportFiles()}>
                    <FileUp size={14} /> {t.importPy}
                  </button>
                  <button className="btn btn-cyan" onClick={openConnect}>
                    <Bluetooth size={14} /> {t.connectHub}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <Terminal
          lang={lang}
          connected={connected}
          consoleMsgs={consoleMsgs}
          onLog={onLog}
          onExecute={handleExecute}
          onClearConsole={onClearConsole}
          replSupported={connected && hubDetails ? hubDetails.hasRepl : true}
          collapsed={terminalCollapsed}
          onToggle={() => setTerminalCollapsed(prev => !prev)}
        />
      </div>

      {showNew && (
        <div className="modal show" onClick={() => setShowNew(false)}>
          <div className="modal-content" onClick={event => event.stopPropagation()}>
            <div className="modal-header">
              <h2>{t.newFileTitle}</h2>
              <button className="modal-close" onClick={() => setShowNew(false)} aria-label={t.closeModal}>
                <X size={20} />
              </button>
            </div>
            <label className="field-label" htmlFor="new-file-name">{t.fileName}</label>
            <input
              id="new-file-name"
              className="field-input"
              value={newName}
              autoFocus
              onChange={event => setNewName(event.target.value)}
              onKeyDown={event => event.key === 'Enter' && handleCreate()}
            />
            <p className="field-hint">{t.fileNameHint}</p>
            <div className="modal-footer">
              <button className="btn" onClick={() => setShowNew(false)}>{t.cancel}</button>
              <button className="btn btn-green" onClick={handleCreate}>{t.create}</button>
            </div>
          </div>
        </div>
      )}

      {showConnect && (
        <div className="modal show" onClick={() => setShowConnect(false)}>
          <div className="modal-content modal-wide" onClick={event => event.stopPropagation()}>
            <div className="modal-header">
              <h2>{t.connectTitle}</h2>
              <button className="modal-close" onClick={() => setShowConnect(false)} aria-label={t.closeModal}>
                <X size={20} />
              </button>
            </div>

            <div className="hub-stepper">
              <span className={scanStep === 'type' ? 'active' : 'done'}>{t.step1}</span>
              <span className="step-line" />
              <span className={scanStep === 'device' ? 'active' : ''}>{t.step2}</span>
            </div>

            {scanStep === 'type' ? (
              <div className="hub-type-grid">
                {HUB_TYPES.map(type => (
                  <button
                    key={type.id}
                    type="button"
                    className="hub-type-card"
                    onClick={() => void selectType(type)}
                  >
                    <span className="hub-type-icon"><HubGlyph id={type.id} size={38} /></span>
                    <span className="hub-type-text">
                      <strong>{type.name}</strong>
                      {type.noteKey && <small>{t.hubNotes[type.noteKey]}</small>}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <>
                <button className="btn btn-sm modal-back" onClick={() => setScanStep('type')}>
                  <ArrowLeft size={13} /> {t.backToTypes}
                </button>
                <div className="device-step-title">
                  <HubGlyph id={selectedType?.id ?? ''} size={28} />
                  <span>{selectedType?.name}</span>
                </div>
                <div className="scan-mode-row" role="group" aria-label={t.scanModeLabel}>
                  <button
                    type="button"
                    className={`mode-btn ${scanMode === 'strict' ? 'active' : ''}`}
                    onClick={() => void runScan('strict')}
                    disabled={scanning || connecting}
                  >
                    {t.scanStrict}
                  </button>
                  <button
                    type="button"
                    className={`mode-btn ${scanMode === 'wide' ? 'active' : ''}`}
                    onClick={() => void runScan('wide')}
                    disabled={scanning || connecting}
                  >
                    {t.scanWide}
                  </button>
                </div>
                <div id="scan-status">
                  {connecting ? t.connecting : scanning ? t.searching : t.found(visibleHubs.length)}
                </div>
                {lastScan && !scanning && (
                  <div className="scan-summary">
                    {t.scanSummary(lastScan.rawCount, lastScan.acceptedCount, lastScan.adapter)}
                  </div>
                )}
                <div className="connect-mode-row" role="group" aria-label={t.connectModeLabel}>
                  <span>{t.connectModeLabel}</span>
                  <button
                    type="button"
                    className={`mode-btn ${connectMode === 'normal' ? 'active' : ''}`}
                    onClick={() => setConnectMode('normal')}
                    disabled={scanning || connecting}
                  >
                    {t.connectNormal}
                  </button>
                  <button
                    type="button"
                    className={`mode-btn ${connectMode === 'aggressive' ? 'active' : ''}`}
                    onClick={() => setConnectMode('aggressive')}
                    disabled={scanning || connecting}
                  >
                    {t.connectAggressive}
                  </button>
                </div>
                <div id="scan-list">
                  {visibleHubs.map(hub => (
                    <button
                      key={hub.id}
                      type="button"
                      className="scan-item hub-scan-item"
                      onClick={() => void connect(hub.id, connectMode)}
                      disabled={scanning || connecting}
                    >
                      <span>
                        <strong>{hub.name}</strong>
                        <small>{hub.hubType}</small>
                        {scanMode === 'wide' && (
                          <small>
                            {hub.accepted ? t.accepted : t.rejected}: {hub.reason}
                          </small>
                        )}
                        {scanMode === 'wide' && (
                          <small>{hub.services.join(', ') || t.noServices}</small>
                        )}
                      </span>
                      <span className="hub-rssi">
                        <SignalBars rssi={hub.rssi} unknownLabel={t.rssiUnknown} />
                        <span className="connect-link">
                          {connecting ? t.connectingShort : t.connectLink}
                        </span>
                      </span>
                    </button>
                  ))}
                  {scanning && <div className="scan-empty">{t.searchingShort}</div>}
                  {!scanning && visibleHubs.length === 0 && (
                    <div className="scan-empty">{t.noDevices}</div>
                  )}
                </div>
                <div className="address-connect">
                  <label htmlFor="hub-address">{t.addressTitle}</label>
                  <input
                    id="hub-address"
                    value={addressInput}
                    onChange={event => setAddressInput(event.target.value)}
                    placeholder="AA:BB:CC:DD:EE:FF"
                    spellCheck={false}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!addressInput.trim() || scanning || connecting}
                    onClick={() => void connect(addressInput.trim(), 'address')}
                  >
                    {t.connectByAddress}
                  </button>
                </div>
              </>
            )}

            <div className="modal-note">{t.discoveryNote}</div>
            <TrademarkNotice lang={lang} compact />
          </div>
        </div>
      )}
    </div>
  );
}
