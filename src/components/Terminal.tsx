import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { labels } from '../lib/i18n';
import type { Lang } from '../lib/i18n';
import {
  ArrowDownToLine,
  ChevronDown,
  ChevronUp,
  Copy,
  ScrollText,
  TerminalSquare,
  Trash2,
} from 'lucide-react';

interface TerminalProps {
  lang: Lang;
  connected: boolean;
  consoleMsgs: string[];
  onLog: (msg: string) => void;
  onExecute: (code: string) => Promise<string>;
  onClearConsole: () => void;
  replSupported?: boolean;
  collapsed?: boolean;
  onToggle?: () => void;
}

type OutputLineType = 'output' | 'input' | 'error' | 'info' | 'success' | 'warn' | 'system';
type TerminalTab = 'repl' | 'app';

interface OutputLine {
  id: number;
  text: string;
  type: OutputLineType;
  time: string;
}

const timeNow = () => new Date().toLocaleTimeString([], { hour12: false });

function classifyLog(text: string): OutputLineType {
  if (/ошиб|error|fail|failed|не удалось|exception/i.test(text)) return 'error';
  if (/⚠|предупрежд|warn/i.test(text)) return 'warn';
  if (/подключено|сохранён|создан|готов|успех|импортирован|connected|saved|created|ready|success/i.test(text)) return 'success';
  return 'system';
}

export default function Terminal({
  lang,
  connected,
  consoleMsgs,
  onLog,
  onExecute,
  onClearConsole,
  replSupported = true,
  collapsed = false,
  onToggle,
}: TerminalProps) {
  const [inputValue, setInputValue] = useState('');
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [lines, setLines] = useState<OutputLine[]>([]);
  const [activeTab, setActiveTab] = useState<TerminalTab>('repl');
  const [autoScroll, setAutoScroll] = useState(true);
  const t = labels[lang].terminal;
  const outputRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lineIdRef = useRef(0);
  const replDisabled = !replSupported;

  useEffect(() => {
    if (replDisabled) setActiveTab('app');
  }, [replDisabled]);

  const appLines = useMemo<OutputLine[]>(
    () =>
      consoleMsgs.map((msg, i) => ({
        id: -i - 1,
        text: msg,
        type: classifyLog(msg),
        time: '',
      })),
    [consoleMsgs]
  );

  const visibleLines = activeTab === 'repl' ? lines : appLines;

  useEffect(() => {
    if (autoScroll && outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [visibleLines, autoScroll]);

  const addLine = useCallback((text: string, type: OutputLineType) => {
    setLines(prev => [...prev.slice(-300), { id: ++lineIdRef.current, text, type, time: timeNow() }]);
  }, []);

  const handleExecute = useCallback(async () => {
    const code = inputValue.trim();
    if (!code) return;

    addLine(`>>> ${code}`, 'input');
    setInputValue('');
    setCommandHistory(prev => [...prev, code]);
    setHistoryIndex(-1);

    if (!connected) {
      const message = t.notConnected;
      addLine(message, 'error');
      onLog(`${t.replError}: ${message}`);
      return;
    }

    try {
      const result = await onExecute(code);
      if (result) addLine(result, 'output');
    } catch (error) {
      addLine(error instanceof Error ? error.message : String(error), 'error');
    }
  }, [inputValue, connected, onExecute, addLine, onLog, t]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        void handleExecute();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (commandHistory.length === 0) return;
        const next = historyIndex === -1
          ? commandHistory.length - 1
          : Math.max(0, historyIndex - 1);
        setHistoryIndex(next);
        const command = commandHistory[next];
        if (command !== undefined) setInputValue(command);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (historyIndex === -1) return;
        const next = historyIndex + 1;
        if (next >= commandHistory.length) {
          setHistoryIndex(-1);
          setInputValue('');
        } else {
          setHistoryIndex(next);
          const command = commandHistory[next];
          if (command !== undefined) setInputValue(command);
        }
      }
    },
    [handleExecute, commandHistory, historyIndex]
  );

  const handleClear = useCallback(() => {
    if (activeTab === 'repl') setLines([]);
    else onClearConsole();
  }, [activeTab, onClearConsole]);

  const handleCopy = useCallback(async () => {
    const text = visibleLines.map(line => line.text).join('\n');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Буфер недоступен — это не критично для работы терминала.
    }
  }, [visibleLines]);

  const toggleCollapsed = useCallback(() => {
    if (collapsed) window.setTimeout(() => inputRef.current?.focus(), 100);
    else inputRef.current?.blur();
    onToggle?.();
  }, [collapsed, onToggle]);

  const lineClass = (type: OutputLineType) => `terminal-output-line terminal-${type}`;

  return (
    <div className={`terminal-panel ${collapsed ? 'terminal-collapsed' : 'terminal-open'}`}>
      <div className="terminal-header">
        {collapsed ? (
          <span className="terminal-header-label">{t.title}</span>
        ) : (
          <div className="terminal-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'repl'}
              className={`terminal-tab ${activeTab === 'repl' ? 'active' : ''}`}
              disabled={replDisabled}
              title={replDisabled ? t.replUnsupported : undefined}
              onClick={() => setActiveTab('repl')}
            >
              <TerminalSquare size={13} /> {t.repl}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'app'}
              className={`terminal-tab ${activeTab === 'app' ? 'active' : ''}`}
              onClick={() => setActiveTab('app')}
            >
              <ScrollText size={13} /> {t.appLog}
            </button>
          </div>
        )}

        <div className="terminal-actions">
          {!collapsed && (
            <>
              <button
                className="icon-btn"
                onClick={() => void handleCopy()}
                title={t.copy}
                aria-label={t.copy}
              >
                <Copy size={14} />
              </button>
              <button
                className={`icon-btn ${autoScroll ? 'active' : ''}`}
                onClick={() => setAutoScroll(prev => !prev)}
                title={autoScroll ? t.autoScrollOn : t.autoScrollOff}
                aria-label={autoScroll ? t.autoScrollOn : t.autoScrollOff}
              >
                <ArrowDownToLine size={14} />
              </button>
              <button className="icon-btn" onClick={handleClear} title={t.clear} aria-label={t.clear}>
                <Trash2 size={14} />
              </button>
            </>
          )}
          <button
            className="icon-btn"
            onClick={toggleCollapsed}
            title={collapsed ? t.expand : t.collapse}
            aria-label={collapsed ? t.expandLabel : t.collapseLabel}
          >
            {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          <div className="terminal-output" ref={outputRef}>
            {replDisabled && (
              <div className="terminal-output-line terminal-info">{t.replUnsupported}</div>
            )}
            {visibleLines.length === 0 && (
              <div className="terminal-output-line terminal-info">
                {activeTab === 'repl' ? t.replReady : t.appLogEmpty}
              </div>
            )}
            {visibleLines.map(line => (
              <div key={line.id} className={lineClass(line.type)}>
                {line.time && <span className="terminal-time">{line.time}</span>}
                <span>{line.text}</span>
              </div>
            ))}
          </div>

          {activeTab === 'repl' && (
            <div className="terminal-input-line">
              <span className="terminal-prompt">{'>>>'}</span>
              <input
                ref={inputRef}
                className="terminal-input"
                type="text"
                value={inputValue}
                onChange={event => setInputValue(event.target.value)}
                onKeyDown={handleKeyDown}
                disabled={!connected}
                placeholder={connected ? t.placeholderConnected : t.placeholderDisconnected}
                autoComplete="off"
                spellCheck={false}
                aria-label={t.commandLabel}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
