# based-pad

## Стек

- Tauri 2 + React 19 + Vite 6 + TypeScript.
- Фронтенд: `src/` (React-компоненты в `src/components/`).
- Rust-часть: `src-tauri/src/`, конфигурация — `src-tauri/tauri.conf.json`.
- Управление зависимостями: npm (`package-lock.json` не редактировать вручную).

## Команды

- `npm run dev` — запуск Vite dev-сервера.
- `npm run build` — проверка типов (`tsc`) и production-сборка. Запускать после изменений в TS/TSX.
- `npm run typecheck` — только проверка типов без сборки.
- `npm run test:rust` — юнит-тесты Rust-бэкенда.
- `npm run tauri` — команды Tauri (например, `npm run tauri dev`, `npm run tauri build`).

## Правила

- Не редактировать вручную сгенерированные каталоги: `dist/`, `src-tauri/target/`, `src-tauri/gen/`, `node_modules/`.
- Не менять `src-tauri/gen/schemas` напрямую — это генерируемые файлы Tauri.
- После изменений в Rust проверять сборку через `cargo check` в `src-tauri/` (или `npm run tauri build`).
- Изменения в `tauri.conf.json` и `src-tauri/capabilities/` могут влиять на права приложения — проверять их особенно внимательно.
- Коммитить только осмысленные исходники, без артефактов сборки.
