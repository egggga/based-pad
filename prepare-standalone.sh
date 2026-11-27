#!/bin/bash

# Скрипт для подготовки standalone приложения
# Включает Python и pybricksdev в установщик

set -e

echo "🔧 Подготовка standalone приложения..."

# Создаём папки
mkdir -p src-tauri/python
mkdir -p src-tauri/pybricksdev

# Скачиваем Python для Windows (если ещё не скачан)
if [ ! -f src-tauri/python/python-3.11.9-amd64.exe ]; then
    echo "📥 Скачивание Python для Windows..."
    curl -L -o src-tauri/python/python-3.11.9-amd64.exe "https://www.python.org/ftp/python/3.11.9/python-3.11.9-amd64.exe"
fi

# Копируем pybricksdev в папку приложения
echo "📦 Копирование pybricksdev..."
PYBRICKSDEV_PATH=$(pip show pybricksdev 2>/dev/null | grep Location | cut -d' ' -f2)
if [ -n "$PYBRICKSDEV_PATH" ]; then
    cp -r "$PYBRICKSDEV_PATH/pybricksdev" src-tauri/pybricksdev/
    echo "✅ pybricksdev скопирован из: $PYBRICKSDEV_PATH"
else
    echo "⚠️ pybricksdev не найден через pip"
fi

# Создаём .gitignore для папок с бинарниками
cat > src-tauri/python/.gitkeep << 'EOF'
# Папка для Python
EOF

cat > src-tauri/pybricksdev/.gitkeep << 'EOF'
# Папка для pybricksdev
EOF

echo "✅ Подготовка завершена!"
echo ""
echo "Теперь можно собрать приложение:"
echo "  npm run tauri build"
echo ""
echo "В установщик будут включены:"
echo "  - Python 3.11.9 (Windows)"
echo "  - pybricksdev"
