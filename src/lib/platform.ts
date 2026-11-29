/** На Mac горячая клавиша использует ⌘, на Windows/Linux — Ctrl. */
export const isMac =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent);

export const paletteShortcut = isMac ? '⌘K' : 'Ctrl+K';
export const paletteShortcutHint = isMac ? '⌘ + K' : 'Ctrl + K';
