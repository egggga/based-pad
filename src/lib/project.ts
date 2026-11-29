import type { HubFile } from '../types';

// Отдельный ключ для беты: старые локальные проекты не загружаются в собранной версии.
const STORAGE_KEY = 'based-pad-project-betav305';

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function makeFile(name: string, content = ''): HubFile {
  const trimmed = name.trim() || 'main.py';
  const finalName = trimmed.toLowerCase().endsWith('.py') ? trimmed : `${trimmed}.py`;
  return { id: newId(), name: finalName, path: '', content };
}

export function loadProject(): HubFile[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as HubFile[];
      if (Array.isArray(parsed)) {
        return parsed
          .filter(file => file && typeof file.id === 'string' && typeof file.name === 'string')
          .map(file => ({
            id: file.id,
            name: file.name,
            path: typeof file.path === 'string' ? file.path : '',
            content: typeof file.content === 'string' ? file.content : '',
          }));
      }
    }
  } catch {
    // Битое хранилище — начнём с пустого файла.
  }
  // Бета поставляется с пустым проектом: файлы создаёт только пользователь.
  return [];
}

export function saveProject(files: HubFile[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(files));
  } catch {
    // Хранилище недоступно — файлы сохраняются только в текущей сессии.
  }
}
