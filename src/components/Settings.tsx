import {
  ArrowLeft,
  Languages,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  Settings as SettingsIcon,
  Sparkles,
  Sun,
  Wrench,
} from 'lucide-react';
import TrademarkNotice from './TrademarkNotice';
import type { AppSettings } from '../types';

interface SettingsProps {
  settings: AppSettings;
  onSettingsChange: (settings: AppSettings) => void;
  onNavigateBack: () => void;
  onOpenFirmwareWizard: () => void;
  onOpenDiagnostics: () => void;
  onLog: (msg: string) => void;
}

const copy = {
  ru: {
    settings: 'Настройки',
    back: 'Назад',
    theme: 'Тема',
    dark: 'Тёмная',
    light: 'Светлая',
    egggga: 'egggga',
    themeHint: 'egggga — неоновая тема: магента, циан и ярко-зелёный.',
    themeLog: (name: string) => `Тема: ${name}`,
    languageLog: (name: string) => `Язык: ${name}`,
    zoomOut: 'Уменьшить',
    zoomIn: 'Увеличить',
    trademarkTitle: 'О товарных знаках',
    language: 'Язык',
    zoom: 'Масштаб интерфейса',
    reset: 'Сброс',
    firmware: 'Прошивка',
    flash: 'Установить Pybricks',
    note: 'Официальные прошивки Pybricks v4.1.3 уже встроены в приложение. Скачивание не требуется.',
    diagnostics: 'Диагностика',
    diagnosticsText: 'Сведения о версиях и отчёт поддержки без исходного кода',
    logDiagnostics: 'Открыта диагностика',
  },
  en: {
    settings: 'Settings',
    back: 'Back',
    theme: 'Theme',
    dark: 'Dark',
    light: 'Light',
    egggga: 'egggga',
    themeHint: 'egggga is a neon theme: magenta, cyan and bright green.',
    themeLog: (name: string) => `Theme: ${name}`,
    languageLog: (name: string) => `Language: ${name}`,
    zoomOut: 'Zoom out',
    zoomIn: 'Zoom in',
    trademarkTitle: 'Trademarks',
    language: 'Language',
    zoom: 'Interface scale',
    reset: 'Reset',
    firmware: 'Firmware',
    flash: 'Install Pybricks',
    note: 'Official Pybricks v4.1.3 firmware is bundled with the app. No download required.',
    diagnostics: 'Diagnostics',
    diagnosticsText: 'Version details and a support report without source code',
    logDiagnostics: 'Diagnostics opened',
  },
};

export default function Settings({
  settings, onSettingsChange, onNavigateBack, onOpenFirmwareWizard, onOpenDiagnostics, onLog,
}: SettingsProps) {
  const t = copy[settings.lang];

  const update = (patch: Partial<AppSettings>) => {
    onSettingsChange({ ...settings, ...patch });
  };

  return (
    <div id="settings-view" className="view active">
      <header className="app-header">
        <button type="button" className="btn-back" onClick={onNavigateBack}>
          <ArrowLeft size={15} /> {t.back}
        </button>
        <div className="header-identity">
          <h1><SettingsIcon size={17} /> {t.settings}</h1>
        </div>
      </header>

      <div className="settings-container">
        <div className="settings-group">
          <h3>{t.theme}</h3>
          <div className="theme-switch">
            {(['dark', 'light', 'egggga'] as const).map(theme => (
              <button
                key={theme}
                type="button"
                className={`btn ${settings.theme === theme ? 'btn-green' : theme === 'egggga' ? 'btn-purple' : theme === 'light' ? 'btn-cyan' : ''}`}
                aria-pressed={settings.theme === theme}
                aria-label={t[theme]}
                onClick={() => {
                  update({ theme });
                  onLog(t.themeLog(t[theme]));
                }}
              >
                {theme === 'dark' ? <Moon size={14} /> : theme === 'light' ? <Sun size={14} /> : <Sparkles size={14} />}
                {t[theme]}
              </button>
            ))}
          </div>
          <p className="settings-note">{t.themeHint}</p>
        </div>

        <div className="settings-group">
          <h3>{t.language}</h3>
          <div className="lang-switch">
            <span className="lang-switch-icon"><Languages size={15} /></span>
            {(['ru', 'en'] as const).map(lang => (
              <button
                key={lang}
                type="button"
                className={`btn ${settings.lang === lang ? 'btn-green' : ''}`}
                aria-pressed={settings.lang === lang}
                title={lang === 'ru' ? 'Русский' : 'English'}
                onClick={() => {
                  update({ lang });
                  onLog(t.languageLog(lang === 'ru' ? 'Русский' : 'English'));
                }}
              >
                {lang.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="settings-group">
          <h3>{t.zoom}</h3>
          <div className="zoom-controls">
            <button className="btn btn-sm" onClick={() => update({ zoom: Math.max(50, settings.zoom - 10) })} aria-label={t.zoomOut}>
              <Minus size={14} />
            </button>
            <span>{settings.zoom}%</span>
            <button className="btn btn-sm" onClick={() => update({ zoom: Math.min(150, settings.zoom + 10) })} aria-label={t.zoomIn}>
              <Plus size={14} />
            </button>
            <button className="btn btn-sm" onClick={() => update({ zoom: 100 })}>
              <RotateCcw size={13} /> {t.reset}
            </button>
          </div>
        </div>

        <div className="settings-group">
          <h3>{t.firmware}</h3>
          <div className="firmware-actions">
            <button className="btn btn-accent" onClick={onOpenFirmwareWizard}>
              <Wrench size={14} /> {t.flash}
            </button>
          </div>
          <p className="settings-note">{t.note}</p>
        </div>

        <div className="settings-group">
          <h3>{t.trademarkTitle}</h3>
          <TrademarkNotice lang={settings.lang} />
        </div>

        <div className="settings-group">
          <h3>{t.diagnostics}</h3>
          <button
            type="button"
            className="btn"
            onClick={() => {
              onLog(t.logDiagnostics);
              onOpenDiagnostics();
            }}
          >
            {t.diagnostics}
          </button>
          <p className="settings-note">{t.diagnosticsText}</p>
        </div>
      </div>
    </div>
  );
}
