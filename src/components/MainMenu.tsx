import { Bluetooth, Code2, Command, FileUp, Gauge, Settings as SettingsIcon } from 'lucide-react';
import TrademarkNotice from './TrademarkNotice';
import { labels } from '../lib/i18n';
import type { Lang } from '../lib/i18n';
import type { HubDetails, View } from '../types';
import { paletteShortcut, paletteShortcutHint } from '../lib/platform';

interface MainMenuProps {
  onNavigate: (view: View) => void;
  onOpenPalette: () => void;
  connected: boolean;
  hubType: string;
  hubDetails?: HubDetails | null;
  lang?: Lang;
}

const copy = {
  ru: {
    codeTitle: 'Режим программирования',
    codeText: 'Пиши код, подключай хабы и отправляй программы',
    raceTitle: 'Режим гонки',
    raceText: 'Записывай телеметрию и сохраняй результаты',
    mpyTitle: 'Запуск .mpy',
    mpyText: 'Запускай готовые программы из скомпилированных файлов',
    settingsTitle: 'Настройки',
    settingsText: 'Тема, язык, масштаб и прошивка',
    palette: `Команды (${paletteShortcutHint})`,
  },
  en: {
    codeTitle: 'Programming',
    codeText: 'Write code, connect hubs and run programs',
    raceTitle: 'Race mode',
    raceText: 'Record telemetry and save results',
    mpyTitle: 'Run .mpy',
    mpyText: 'Run ready-made programs from compiled files',
    settingsTitle: 'Settings',
    settingsText: 'Theme, language, scale and firmware',
    palette: `Commands (${paletteShortcutHint})`,
  },
};

export default function MainMenu({
  onNavigate,
  onOpenPalette,
  connected,
  hubType,
  hubDetails,
  lang = 'ru',
}: MainMenuProps) {
  const t = copy[lang];
  const common = labels[lang].workspace;

  return (
    <div id="main-menu" className="view active">
      <header>
        <div className="brand-mark">BP</div>
        <h1>based-pad-betaV3.09</h1>
        <button
          type="button"
          className="btn btn-sm menu-palette-button"
          onClick={onOpenPalette}
          aria-label={t.palette}
          title={t.palette}
        >
          <Command size={14} /> {paletteShortcut}
        </button>
        {connected && (
          <div className="main-hub-status">
            <Bluetooth size={14} />
            <span>{hubType}</span>
            {hubDetails && (
              <small>
                {hubDetails.name} · {common.firmware.toLowerCase()} {hubDetails.firmware} · {common.protocol.toLowerCase()} {hubDetails.protocol}
              </small>
            )}
          </div>
        )}
      </header>

      <main className="menu-grid">
        <button type="button" className="menu-card" onClick={() => onNavigate('workspace')}>
          <span className="card-icon"><Code2 size={30} /></span>
          <h2>{t.codeTitle}</h2>
          <p>{t.codeText}</p>
        </button>
        <button type="button" className="menu-card" onClick={() => onNavigate('race')}>
          <span className="card-icon"><Gauge size={30} /></span>
          <h2>{t.raceTitle}</h2>
          <p>{t.raceText}</p>
        </button>
        <button type="button" className="menu-card" onClick={() => onNavigate('mpy')}>
          <span className="card-icon"><FileUp size={30} /></span>
          <h2>{t.mpyTitle}</h2>
          <p>{t.mpyText}</p>
        </button>
        <button type="button" className="menu-card" onClick={() => onNavigate('settings')}>
          <span className="card-icon"><SettingsIcon size={30} /></span>
          <h2>{t.settingsTitle}</h2>
          <p>{t.settingsText}</p>
        </button>
      </main>

      <TrademarkNotice lang={lang} compact />
    </div>
  );
}
