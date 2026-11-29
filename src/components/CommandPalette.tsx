import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Command, FileCode2, Gauge, Languages, MoonStar, Settings as SettingsIcon, Wrench, Activity } from 'lucide-react';
import type { Lang } from '../lib/i18n';
import type { View } from '../types';

interface CommandPaletteProps {
  lang: Lang;
  onClose: () => void;
  onNavigate: (view: View) => void;
  onOpenFirmwareWizard: () => void;
  onOpenDiagnostics: () => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
}

interface CommandItem {
  id: string;
  label: string;
  hint: string;
  icon: typeof Command;
  run: () => void;
}

const copy = {
  ru: {
    label: 'Палитра команд',
    placeholder: 'Найти команду...',
    empty: 'Команды не найдены',
    hintOpen: 'Открыть',
    workspace: 'Программирование',
    race: 'Режим гонки',
    mpy: 'Запуск .mpy',
    settings: 'Настройки',
    diagnostics: 'Диагностика и поддержка',
    firmware: 'Установить прошивку Pybricks',
    theme: 'Переключить тему',
    language: 'Переключить язык',
  },
  en: {
    label: 'Command palette',
    placeholder: 'Find a command...',
    empty: 'No commands found',
    hintOpen: 'Open',
    workspace: 'Programming',
    race: 'Race mode',
    mpy: 'Run .mpy',
    settings: 'Settings',
    diagnostics: 'Diagnostics and support',
    firmware: 'Install Pybricks firmware',
    theme: 'Switch theme',
    language: 'Switch language',
  },
};

export default function CommandPalette({
  lang,
  onClose,
  onNavigate,
  onOpenFirmwareWizard,
  onOpenDiagnostics,
  onToggleTheme,
  onToggleLang,
}: CommandPaletteProps) {
  const t = copy[lang];
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const commands = useMemo<CommandItem[]>(() => {
    const go = (view: View) => () => {
      onNavigate(view);
      onClose();
    };
    return [
      { id: 'workspace', label: t.workspace, hint: t.hintOpen, icon: FileCode2, run: go('workspace') },
      { id: 'race', label: t.race, hint: t.hintOpen, icon: Gauge, run: go('race') },
      { id: 'mpy', label: t.mpy, hint: t.hintOpen, icon: FileCode2, run: go('mpy') },
      { id: 'settings', label: t.settings, hint: t.hintOpen, icon: SettingsIcon, run: go('settings') },
      {
        id: 'diagnostics',
        label: t.diagnostics,
        hint: t.hintOpen,
        icon: Activity,
        run: () => { onOpenDiagnostics(); onClose(); },
      },
      {
        id: 'firmware',
        label: t.firmware,
        hint: t.hintOpen,
        icon: Wrench,
        run: () => { onOpenFirmwareWizard(); onClose(); },
      },
      {
        id: 'theme',
        label: t.theme,
        hint: '',
        icon: MoonStar,
        run: () => { onToggleTheme(); onClose(); },
      },
      {
        id: 'language',
        label: t.language,
        hint: '',
        icon: Languages,
        run: () => { onToggleLang(); onClose(); },
      },
    ];
  }, [onClose, onNavigate, onOpenDiagnostics, onOpenFirmwareWizard, onToggleLang, onToggleTheme, t]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return commands;
    return commands.filter(command => command.label.toLowerCase().includes(needle));
  }, [commands, query]);

  const select = (command: CommandItem | undefined) => {
    if (!command) return;
    setQuery('');
    command.run();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive(current => (filtered.length ? (current + 1) % filtered.length : 0));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(current => (filtered.length ? (current - 1 + filtered.length) % filtered.length : 0));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      select(filtered[active]);
    }
  };

  return (
    <div
      className="palette-overlay"
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="palette" role="dialog" aria-modal="true" aria-label={t.label}>
        <div className="palette-search">
          <Command size={16} aria-hidden="true" />
          {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
          <input
            ref={inputRef}
            type="text"
            value={query}
            autoFocus
            aria-label={t.label}
            aria-controls="palette-results"
            placeholder={t.placeholder}
            onChange={event => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        <div id="palette-results" className="palette-list" role="listbox" aria-label={t.label}>
          {filtered.length === 0 && <p className="palette-empty">{t.empty}</p>}
          {filtered.map((command, index) => {
            const Icon = command.icon;
            return (
              <button
                key={command.id}
                type="button"
                role="option"
                aria-selected={index === active}
                className={`palette-item ${index === active ? 'active' : ''}`}
                onMouseEnter={() => setActive(index)}
                onClick={() => select(command)}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{command.label}</span>
                {command.hint && <small>{command.hint}</small>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
