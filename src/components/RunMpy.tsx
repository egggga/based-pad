import { useState } from 'react';
import {
  ArrowLeft,
  Boxes,
  FileUp,
  Info,
  Play,
  ShieldAlert,
  ShieldCheck,
  Square,
} from 'lucide-react';
import { labels } from '../lib/i18n';
import type { Lang } from '../lib/i18n';
import type { MpyInfo, MpyRunResult } from '../types';

interface RunMpyProps {
  lang: Lang;
  connected: boolean;
  hubType: string;
  consoleMsgs: string[];
  onNavigateBack: () => void;
  onLog: (msg: string) => void;
  onPickFile: () => Promise<string | null>;
  onInspect: (path: string) => Promise<MpyInfo>;
  onRun: (path: string) => Promise<MpyRunResult>;
  onStop: () => Promise<void>;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function RunMpy({
  lang,
  connected,
  hubType,
  consoleMsgs,
  onNavigateBack,
  onLog,
  onPickFile,
  onInspect,
  onRun,
  onStop,
}: RunMpyProps) {
  const t = labels[lang].mpy;
  const [path, setPath] = useState<string | null>(null);
  const [info, setInfo] = useState<MpyInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);

  const pick = async () => {
    setBusy(true);
    setError(null);
    try {
      const chosen = await onPickFile();
      if (!chosen) return;
      setInfo(await onInspect(chosen));
      setPath(chosen);
      setStarted(false);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(`${t.inspectError}: ${message}`);
      setInfo(null);
      setPath(null);
    } finally {
      setBusy(false);
    }
  };

  const run = async () => {
    if (!path) return;
    setBusy(true);
    setError(null);
    try {
      const result = await onRun(path);
      setInfo(result.info);
      onLog(result.message);
      setStarted(true);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(`${t.runError}: ${message}`);
      setStarted(false);
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    setBusy(true);
    try {
      await onStop();
      setStarted(false);
    } finally {
      setBusy(false);
    }
  };

  const fileName = path?.split(/[\\/]/).pop() ?? '';
  const recent = consoleMsgs.slice(-5).reverse();

  return (
    <div id="mpy-view" className="view active">
      <header className="app-header">
        <button className="btn-back" onClick={onNavigateBack} aria-label={t.backToMenu}>
          <ArrowLeft size={15} /> {t.back}
        </button>
        <div className="header-identity">
          <h1><FileUp size={17} /> {t.title}</h1>
          <span className={`source-badge ${connected ? 'live' : ''}`}>
            <span className="badge-dot" />
            {connected ? t.hubReady(hubType) : t.noHub}
          </span>
        </div>
      </header>

      <div className="mpy-layout">
        <section className="mpy-main panel-card">
          <p className="mpy-subtitle">{t.subtitle}</p>

          <div className={`mpy-dropzone ${path ? 'has-file' : ''}`}>
            <span className="mpy-drop-icon"><FileUp size={28} /></span>
            <strong>{fileName || t.choose}</strong>
            <span className="mpy-drop-hint">
              {path ? (info ? `${formatSize(info.size)} · ${info.format}` : '') : '.mpy · MPY v6'}
            </span>
            <button className="btn btn-cyan" onClick={() => void pick()} disabled={busy}>
              <FileUp size={14} /> {path ? t.change : t.choose}
            </button>
          </div>

          {error && <div className="mpy-error"><ShieldAlert size={14} /> {error}</div>}

          {info && (
            <div className="mpy-file-info">
              <div className="mpy-info-row">
                <span>{t.format}</span>
                <strong>{info.format}</strong>
              </div>
              <div className="mpy-info-row">
                <span>{t.abi}</span>
                <strong>v{info.abi}</strong>
              </div>
              <div className="mpy-info-row">
                <span>{t.size}</span>
                <strong>{formatSize(info.size)}</strong>
              </div>
              <div className="mpy-info-row">
                <span>{t.modules}</span>
                <strong>{info.modules.join(', ')}</strong>
              </div>
              <div className={`mpy-appdata ${info.appDataHint ? 'ok' : 'muted'}`}>
                {info.appDataHint ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
                {info.appDataHint ? t.appDataYes : t.appDataNo}
              </div>
            </div>
          )}

          <div className="mpy-actions">
            <button
              className="btn btn-green"
              onClick={() => void run()}
              disabled={!path || !connected || busy}
            >
              <Play size={14} /> {t.run}
            </button>
            <button className="btn btn-red" onClick={() => void stop()} disabled={!connected || busy}>
              <Square size={13} /> {t.stop}
            </button>
            {started && <span className="mpy-started">{t.running}</span>}
          </div>
        </section>

        <aside className="mpy-side">
          <section className="panel-card mpy-notice">
            <h2><Info size={14} /> {t.noticeTitle}</h2>
            <p>{t.notice}</p>
          </section>
          <section className="panel-card mpy-log">
            <h2><Boxes size={14} /> {t.logTitle}</h2>
            {recent.length ? (
              <ul>{recent.map((line, index) => <li key={index}>{line}</li>)}</ul>
            ) : (
              <p className="mpy-log-empty">{t.logEmpty}</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
