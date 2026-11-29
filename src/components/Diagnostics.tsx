import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Download, RefreshCw, ShieldCheck, ShieldX } from 'lucide-react';
import { api, dialogs } from '../lib/tauri';
import type { Lang } from '../lib/i18n';
import type { DiagnosticsSnapshot, SupportEvent } from '../types';

interface DiagnosticsProps {
  lang: Lang;
  events: SupportEvent[];
  onNavigateBack: () => void;
  onLog: (msg: string) => void;
}

const copy = {
  ru: {
    title: 'Диагностика',
    back: 'Назад',
    refresh: 'Обновить',
    loading: 'Сбор сведений...',
    loadError: 'Не удалось собрать диагностику',
    appVersion: 'Версия приложения',
    webview: 'Движок WebView',
    os: 'Операционная система',
    firmware: 'Встроенные прошивки',
    firmwareVersion: 'Версия прошивок',
    checksums: 'Проверено файлов',
    integrityOk: 'Целостность подтверждена',
    integrityBad: 'Есть повреждённые файлы',
    firmwareError: 'Индекс прошивок недоступен',
    unknown: 'неизвестно',
    events: 'События',
    eventsEmpty: 'Событий пока нет',
    export: 'Экспорт бандла поддержки',
    exporting: 'Экспорт...',
    exportError: 'Не удалось сохранить бандл',
    exportDone: 'Бандл поддержки сохранён',
    saveTitle: 'Сохранить бандл поддержки',
    noteTitle: 'Что внутри бандла',
    note: 'Версии, состояние прошивок и служебные события. Исходный код ваших программ не включается.',
    noCode: 'USER SOURCE CODE IS NOT INCLUDED',
    bundleTitle: 'based-pad support bundle',
    bundleEvents: 'Events (safe service events only)',
    bundleNoEvents: 'no events recorded',
  },
  en: {
    title: 'Diagnostics',
    back: 'Back',
    refresh: 'Refresh',
    loading: 'Collecting information...',
    loadError: 'Could not collect diagnostics',
    appVersion: 'App version',
    webview: 'WebView engine',
    os: 'Operating system',
    firmware: 'Bundled firmware',
    firmwareVersion: 'Firmware version',
    checksums: 'Files verified',
    integrityOk: 'Integrity confirmed',
    integrityBad: 'Some files are damaged',
    firmwareError: 'Firmware index is unavailable',
    unknown: 'unknown',
    events: 'Events',
    eventsEmpty: 'No events yet',
    export: 'Export support bundle',
    exporting: 'Exporting...',
    exportError: 'Could not save the bundle',
    exportDone: 'Support bundle saved',
    saveTitle: 'Save support bundle',
    noteTitle: 'What is inside',
    note: 'Versions, firmware status and service events. Your program source code is never included.',
    noCode: 'USER SOURCE CODE IS NOT INCLUDED',
    bundleTitle: 'based-pad support bundle',
    bundleEvents: 'Events (safe service events only)',
    bundleNoEvents: 'no events recorded',
  },
};

function buildBundle(t: (typeof copy)['ru'], snapshot: DiagnosticsSnapshot | null, events: SupportEvent[]): string {
  const lines = [
    t.bundleTitle,
    `generated: ${new Date().toISOString()}`,
    `app: ${snapshot?.appVersion ?? t.unknown}`,
    `webview: ${snapshot?.webviewVersion ?? t.unknown}`,
    `os: ${snapshot?.os ?? t.unknown} (${snapshot?.arch ?? t.unknown})`,
    `firmware version: ${snapshot?.firmware?.version ?? t.unknown}`,
    `firmware checksums: ${snapshot?.firmware ? `${snapshot.firmware.filesOk}/${snapshot.firmware.filesChecked}` : t.unknown}`,
    `firmware index ok: ${snapshot?.firmware?.indexOk ?? false}`,
    snapshot?.firmwareError ? `firmware error: ${snapshot.firmwareError}` : '',
    '',
    t.noCode,
    '',
    t.bundleEvents,
    ...(events.length
      ? events.map(event => `${event.time}  ${event.code}${event.detail ? `  ${event.detail}` : ''}`)
      : [t.bundleNoEvents]),
    '',
  ];
  return lines.filter(line => line !== '').join('\n');
}

export default function Diagnostics({ lang, events, onNavigateBack, onLog }: DiagnosticsProps) {
  const t = copy[lang];
  const [snapshot, setSnapshot] = useState<DiagnosticsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setSnapshot(await api.diagnosticsSnapshot());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const exportBundle = useCallback(async () => {
    setExporting(true);
    try {
      const path = await dialogs.pickSave('based-pad-support.txt', t.saveTitle, {
        name: 'Text',
        extensions: ['txt'],
      });
      if (!path) return;
      await api.writeTextFile(path, buildBundle(t, snapshot, events));
      onLog(t.exportDone);
    } catch (err) {
      onLog(`${t.exportError}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExporting(false);
    }
  }, [events, onLog, snapshot, t]);

  const firmware = snapshot?.firmware;
  const firmwareOk = !!firmware && firmware.indexOk && firmware.filesOk === firmware.filesChecked;

  return (
    <div id="diagnostics-view" className="view active">
      <header className="app-header">
        <button type="button" className="btn-back" onClick={onNavigateBack}>
          <ArrowLeft size={15} /> {t.back}
        </button>
        <div className="header-identity">
          <h1>{t.title}</h1>
        </div>
        <button type="button" className="btn btn-sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} /> {t.refresh}
        </button>
      </header>

      <div className="settings-container">
        {loading && <p className="settings-note">{t.loading}</p>}
        {error && <p className="diagnostics-error">{t.loadError}: {error}</p>}

        {snapshot && (
          <>
            <section className="settings-group" aria-label={t.appVersion}>
              <h3>{t.appVersion}</h3>
              <dl className="diagnostics-grid">
                <dt>{t.appVersion}</dt><dd>{snapshot.appVersion}</dd>
                <dt>{t.webview}</dt><dd>{snapshot.webviewVersion}</dd>
                <dt>{t.os}</dt><dd>{snapshot.os} / {snapshot.arch}</dd>
              </dl>
            </section>

            <section className="settings-group" aria-label={t.firmware}>
              <h3>{t.firmware}</h3>
              <div className={`diagnostics-status ${firmwareOk ? 'ok' : 'bad'}`}>
                {firmwareOk ? <ShieldCheck size={16} /> : <ShieldX size={16} />}
                <span>
                  {firmwareOk ? t.integrityOk : t.integrityBad}
                  {firmware && ` · ${firmware.filesOk}/${firmware.filesChecked}`}
                </span>
              </div>
              {firmware ? (
                <dl className="diagnostics-grid">
                  <dt>{t.firmwareVersion}</dt><dd>{firmware.version}</dd>
                  <dt>{t.checksums}</dt><dd>{firmware.filesOk}/{firmware.filesChecked}</dd>
                </dl>
              ) : (
                <p className="diagnostics-error">{t.firmwareError}: {snapshot.firmwareError}</p>
              )}
            </section>
          </>
        )}

        <section className="settings-group" aria-label={t.events}>
          <h3>{t.events}</h3>
          {events.length ? (
            <ul className="diagnostics-events">
              {[...events].reverse().slice(0, 20).map((event, index) => (
                <li key={`${event.time}-${index}`}>
                  <span className="diagnostics-event-time">{event.time}</span>
                  <span>{event.code}</span>
                  {event.detail && <span className="diagnostics-event-detail">{event.detail}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="settings-note">{t.eventsEmpty}</p>
          )}
        </section>

        <section className="settings-group" aria-label={t.noteTitle}>
          <h3>{t.noteTitle}</h3>
          <p className="settings-note">{t.note}</p>
          <button type="button" className="btn btn-accent" onClick={() => void exportBundle()} disabled={exporting}>
            <Download size={14} /> {exporting ? t.exporting : t.export}
          </button>
        </section>
      </div>
    </div>
  );
}
