import type { AppSettings } from '../types';

const STORAGE_KEY = 'based-pad-settings';

export const defaultSettings: AppSettings = {
  theme: 'dark',
  lang: 'ru',
  zoom: 100,
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultSettings;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      theme: parsed.theme === 'light' || parsed.theme === 'egggga' ? parsed.theme : 'dark',
      lang: parsed.lang === 'en' ? 'en' : 'ru',
      zoom:
        typeof parsed.zoom === 'number' && parsed.zoom >= 50 && parsed.zoom <= 150
          ? parsed.zoom
          : 100,
    };
  } catch {
    return defaultSettings;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Хранилище недоступно — работает только текущая сессия.
  }
}

export function applySettings(settings: AppSettings): void {
  document.body.classList.toggle('light', settings.theme === 'light');
  document.body.classList.toggle('egggga', settings.theme === 'egggga');
  document.documentElement.dataset.theme = settings.theme;
  document.documentElement.style.zoom = `${settings.zoom}%`;
  document.documentElement.lang = settings.lang;
}
