import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, ArrowLeft, Circle, Download, Gauge, Square as SquareIcon } from 'lucide-react';
import { api, dialogs } from '../lib/tauri';
import { telemetryToCsv } from '../lib/telemetryCsv';
import { labels } from '../lib/i18n';
import type { Lang } from '../lib/i18n';
import Dashboard from './Dashboard';
import type { RoutePoint, Telemetry, TelemetrySample } from '../types';

interface RaceProps {
  lang: Lang;
  telemetryEnabled: boolean;
  telemetry: Telemetry | null;
  onGetTelemetry: () => Promise<Telemetry | null>;
  onNavigateBack: () => void;
  onLog: (msg: string) => void;
}

export default function Race({
  lang, telemetryEnabled, telemetry, onGetTelemetry, onNavigateBack, onLog,
}: RaceProps) {
  const t = labels[lang].race;
  const [recording, setRecording] = useState(false);
  const [samples, setSamples] = useState<TelemetrySample[]>([]);
  const [route, setRoute] = useState<RoutePoint[]>([]);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef(0);
  const lastPollRef = useRef(0);

  const stopPolling = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  useEffect(() => {
    if (!telemetryEnabled) {
      stopPolling();
      setRecording(false);
      setSamples([]);
      setRoute([]);
    }
  }, [telemetryEnabled, stopPolling]);

  const stopRecording = useCallback(() => {
    stopPolling();
    setRecording(false);
    onLog(t.logStopped);
  }, [stopPolling, onLog, t]);

  const startRecording = async () => {
    if (!telemetryEnabled) return;
    setRecording(true);
    setSamples([]);
    setRoute([]);
    startTimeRef.current = Date.now();
    lastPollRef.current = Date.now();
    onLog(t.logStarted);

    const poll = async () => {
      const data = await onGetTelemetry();
      if (!data) return;

      const now = Date.now();
      const elapsed = ((now - startTimeRef.current) / 1000).toFixed(1);
      setSamples(prev => [...prev.slice(-499), { time: `${elapsed}s`, data }]);

      const heading = data.heading;
      const speed = data.drive?.speed ?? data.speed;
      if (heading !== null && speed !== null) {
        const dt = Math.min(2, Math.max(0, (now - lastPollRef.current) / 1000));
        const distance = Math.max(0, speed) * dt;
        const radians = (heading * Math.PI) / 180;
        setRoute(prev => {
          const last = prev[prev.length - 1] ?? { x: 0, y: 0 };
          return [
            ...prev.slice(-399),
            {
              x: last.x + distance * Math.sin(radians),
              y: last.y + distance * Math.cos(radians),
            },
          ];
        });
      }
      lastPollRef.current = now;
    };

    await poll();
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = setInterval(() => void poll(), 500);
  };

  const saveLog = async () => {
    if (samples.length === 0) return;
    const csv = telemetryToCsv(samples, lang);
    try {
      const chosen = await dialogs.pickTextSave(`telemetry_${Date.now()}.csv`);
      if (!chosen) return;
      const path = await api.writeTextFile(chosen, csv);
      onLog(t.logSaved(path));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes('отменено') && !message.includes('cancelled')) {
        onLog(`${t.saveError}: ${message}`);
      }
    }
  };

  const sourceLabel = telemetry ? t.sourceHub : t.noData;

  return (
    <div id="race-view" className="view active">
      <header className="app-header">
        <button
          className="btn-back"
          onClick={() => {
            stopRecording();
            onNavigateBack();
          }}
          aria-label={t.backToMenu}
        >
          <ArrowLeft size={15} /> {t.back}
        </button>
        <div className="header-identity">
          <h1><Gauge size={17} /> {t.raceMode}</h1>
          <span className={`source-badge ${telemetry ? 'live' : ''}`}>
            <Activity size={12} /> {sourceLabel}
          </span>
        </div>
        <div className="header-actions">
          <button
            className={`btn ${recording ? 'btn-red' : 'btn-green'}`}
            onClick={recording ? stopRecording : () => void startRecording()}
            disabled={!telemetryEnabled}
            title={telemetryEnabled ? undefined : t.gateNote}
          >
            {recording ? <SquareIcon size={13} fill="currentColor" /> : <Circle size={13} fill="currentColor" />}
            {recording ? t.stop : t.start}
          </button>
          <button className="btn btn-sm btn-accent" onClick={() => void saveLog()} disabled={samples.length === 0}>
            <Download size={14} /> {t.saveLog}
          </button>
        </div>
      </header>

      {!telemetryEnabled && (
        <div className="demo-banner gate-banner">
          {t.gateNote} <code>AppData().write_json(...)</code>
        </div>
      )}
      {telemetryEnabled && !telemetry && (
        <div className="demo-banner">{t.waitingForTelemetry}</div>
      )}

      <div className="race-layout">
        <Dashboard lang={lang} telemetry={telemetry} samples={samples} route={route} />

        {samples.length > 0 && (
          <div className={`record-status ${recording ? 'active' : ''}`}>
            <span className="record-dot" />
            <span>
              {recording
                ? t.recording(samples.length, parseFloat(samples[samples.length - 1]?.time ?? '0') || 0)
                : t.recorded(samples.length)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
