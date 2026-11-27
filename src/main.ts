import "./styles.css";
import { invoke } from "@tauri-apps/api/core";
import { Cube, initSolver, solve } from 'rubik-solver';

declare var monaco: any;
declare var require: any;

// ==========================================
// 1. ПЕРЕВОДЫ (все строки локализованы)
// ==========================================
const translations: any = {
    ru: {
        menu_workspace: "Режим программирования", menu_workspace_desc: "Пиши код, подключай хабы и смотри телеметрию.",
        menu_race: "Режим гонки", menu_race_desc: "Запусти заезд, запиши лог и проанализируй результаты.",
        menu_client: "Режим клиента", menu_client_desc: "Загрузи готовый .mpy файл и запусти его на хабе.",
        menu_cube: "Кубик Рубика", menu_cube_desc: "Генератор решений для робота-сборщика.",
        menu_online: "Режим онлайн", menu_online_desc: "Подключись к серверу и управляй кодом удалённо.",
        online_login_title: "Режим онлайн", online_login_desc: "Введите ваш ID клиента и пароль для подключения к серверу.",
        online_login_btn: "Войти", online_disconnect: "Выйти", online_refresh: "🔄 Обновить код", online_run: "▶ Запустить на хабе",
        online_status_connected: "Подключено", online_status_disconnected: "Отключено", online_status_error: "Ошибка",
        online_log_connected: "Подключено к серверу", online_log_login_failed: "Ошибка входа: неверный ID или пароль",
        online_log_code_updated: "Код обновлён", online_log_uploading: "Загрузка на хаб...",
        online_log_upload_success: "Успешно загружено на хаб", online_log_upload_error: "Ошибка загрузки",
        cube_solve: "🧠 Решить",
        cube_input_label: "Введите скрамбл (ваш кубик)", cube_moves_label: "Минимальное число ходов до сборки", cube_solution_label: "Решение для робота (Kociemba)",
        cube_btn_copy: "📋 Скопировать массив для Python", cube_tip_label: "Совет", cube_tip_text: "Введи скрамбл своего физического кубика. Нажми «Решить», скопируй массив и вставь его в код Pybricks, чтобы робот собрал кубик.",
        not_connected: "НЕ ПОДКЛЮЧЕН", terminal: "Терминал", select_hub: "Выберите хаб", select_hub_type: "Выберите тип хаба",
        scanning: "Сканирование...", simulate: "Симулировать хаб", cancel: "Отмена", settings: "Настройки", theme: "Тема",
        dark: "Темная (Обычная)", egggga: "egggga (Neon)", light: "Светлая", language: "Язык", save_close: "Сохранить",
        new_file: "Новый файл", create: "Создать", dash_dashboard: "Панель", dash_realtime: "Реальное время",
        dash_data: "Данные", dash_live: "Онлайн", dash_speed: "Скорость", dash_keyperf: "Ключевые метрики",
        dash_overview: "Обзор (Ток мотора)", dash_activity: "Активность", race_title: "🏁 Режим гонки",
        race_widgets: "⚙️ Виджеты", race_3d_map: "🌐 3D Карта", race_record_start: "● Начать запись",
        race_record_stop: "■ Остановить запись", race_save_log: "💾 Сохранить лог", race_log_title: "Live Telemetry Log",
        race_col_time: "Время", race_col_speed: "Скорость", race_col_volt: "Напряжение", race_col_curr: "Ток",
        race_voltage: "VOLTAGE (V)", race_current: "CURRENT (mA)", race_speed_label: "Скорость (мм/с)",
        race_voltage_label: "Напряжение (В)", race_current_label: "Ток (мА)", race_battery_label: "Остаток батареи (мин)",
        widget_horizon: "🌐 Авиагоризонт", widget_heatmap: "🕸️ Тепловая карта", widget_odometry: "🗺️ Карта маршрута",
        widget_motors: "📊 Моторы (A, B, C, D)", widget_attitude: "🌐 Авиагоризонт (3D)", widget_stability: "🕸️ Стабильность",
        widget_tilt_status: "Статус наклона:", widget_motors_telemetry: "📊 Телеметрия моторов (Нагрузка / Угол)",
        client_load_title: "Загрузка программы", client_load_desc: "Выберите зашифрованный файл .mpy.",
        client_btn_load: "📂 Выбрать .mpy файл", client_ready: "✓ Готов", client_status_loading: "Загрузка...",
        client_status_running: "Выполняется...", map_3d_title: "🌐 3D Odometry Map",
        cube_pitch: "ТАНГАЖ", cube_roll: "КРЕН", tilt_stable: "Стабильно", tilt_warning: "Предупреждение", tilt_danger: "Опасно!", connect: "Подключить", no_data: "НЕТ ДАННЫХ",
        firmware_title: "Управление прошивкой", firmware_desc: "Установите Pybricks или восстановите оригинальную прошивку LEGO. Убедитесь, что хаб подключен по USB.",
        firmware_install: "Установить Pybricks", firmware_backup: "Сделать резервную копию", firmware_restore: "Восстановить LEGO прошивку",
        firmware_backup_saved: "Резервная копия сохранена", firmware_flash_success: "Прошивка Pybricks успешно установлена", firmware_restore_success: "Оригинальная прошивка восстановлена",
    },
    en: {
        menu_workspace: "Programming Mode", menu_workspace_desc: "Write code, connect hubs and view telemetry.",
        menu_race: "Race Mode", menu_race_desc: "Start a run, record a log and analyze results.",
        menu_client: "Client Mode", menu_client_desc: "Load a compiled .mpy file and run it on the hub.",
        menu_cube: "Rubik's Cube", menu_cube_desc: "Solution generator for cube solving robots.",
        cube_solve: "🧠 Solve",
        cube_input_label: "Enter scramble (your cube)", cube_moves_label: "Minimum moves to solve", cube_solution_label: "Solution for robot (Kociemba)",
        cube_btn_copy: "📋 Copy Python array", cube_tip_label: "Tip", cube_tip_text: "Enter your physical cube's scramble. Click 'Solve', copy the array, and paste it into your Pybricks code so the robot can solve it.",
        not_connected: "NOT CONNECTED", terminal: "Terminal", select_hub: "Select a Hub", select_hub_type: "Select Hub Type",
        scanning: "Scanning...", simulate: "Simulate Hub", cancel: "Cancel", settings: "Settings", theme: "Theme",
        dark: "Dark (Standard)", egggga: "egggga (Neon)", light: "Light", language: "Language", save_close: "Save & Close",
        new_file: "New File", create: "Create", dash_dashboard: "Dashboard", dash_realtime: "Realtime",
        dash_data: "Data", dash_live: "Live", dash_speed: "Speed", dash_keyperf: "Key Performance",
        dash_overview: "Overview (Motor Current)", dash_activity: "Activity", race_title: "🏁 Race Mode",
        race_widgets: "⚙️ Widgets", race_3d_map: "🌐 3D Map", race_record_start: "● Start Recording",
        race_record_stop: "■ Stop Recording", race_save_log: "💾 Save Log", race_log_title: "Live Telemetry Log",
        race_col_time: "Time", race_col_speed: "Speed", race_col_volt: "Voltage", race_col_curr: "Current",
        race_voltage: "VOLTAGE (V)", race_current: "CURRENT (mA)", race_speed_label: "SPEED (mm/s)",
        race_voltage_label: "VOLTAGE (V)", race_current_label: "CURRENT (mA)", race_battery_label: "BATTERY LEFT (MIN)",
        widget_horizon: "🌐 Horizon", widget_heatmap: "🕸️ Heatmap", widget_odometry: "🗺️ Route Map",
        widget_motors: "📊 Motors (A, B, C, D)", widget_attitude: "🌐 Attitude (3D)", widget_stability: "🕸️ Stability Map",
        widget_tilt_status: "Tilt Status:", widget_motors_telemetry: "📊 Motor Telemetry (Load / Angle)",
        client_load_title: "Program Loader", client_load_desc: "Select a compiled .mpy file.",
        client_btn_load: "📂 Choose .mpy file", client_ready: "✓ Ready", client_status_loading: "Uploading...",
        client_status_running: "Running...", map_3d_title: "🌐 3D Odometry Map",
        cube_pitch: "PITCH", cube_roll: "ROLL", tilt_stable: "Stable", tilt_warning: "Warning", tilt_danger: "Danger!", connect: "Connect", no_data: "NO DATA",
        firmware_title: "Firmware Management", firmware_desc: "Install Pybricks or restore original LEGO firmware. Make sure hub is connected via USB.",
        firmware_install: "Install Pybricks", firmware_backup: "Backup Firmware", firmware_restore: "Restore LEGO Firmware",
        firmware_backup_saved: "Backup saved", firmware_flash_success: "Pybricks flashed successfully", firmware_restore_success: "Original firmware restored",
    },
    es: {
        menu_workspace: "Modo Programación", menu_workspace_desc: "Escribe código, conecta hubs y mira la telemetría.",
        menu_race: "Modo Carrera", menu_race_desc: "Inicia una carrera, graba un registro y analiza los resultados.",
        menu_client: "Modo Cliente", menu_client_desc: "Carga un archivo .mpy compilado y ejecútalo en el hub.",
        menu_cube: "Cubo de Rubik", menu_cube_desc: "Generador de soluciones para robots.",
        cube_solve: "🧠 Resolver",
        cube_input_label: "Introduce el scramble (tu cubo)", cube_moves_label: "Movimientos mínimos para resolver", cube_solution_label: "Solución para el robot (Kociemba)",
        cube_btn_copy: "📋 Copiar array de Python", cube_tip_label: "Consejo", cube_tip_text: "Introduce el scramble de tu cubo físico. Haz clic en 'Resolver', copia el array y pégalo en tu código de Pybricks para que el robot lo resuelva.",
        not_connected: "NO CONECTADO", terminal: "Terminal", select_hub: "Seleccionar Hub", select_hub_type: "Seleccionar tipo de Hub",
        scanning: "Escaneando...", simulate: "Simular Hub", cancel: "Cancelar", settings: "Ajustes", theme: "Tema",
        dark: "Oscuro (Estándar)", egggga: "egggga (Neón)", light: "Claro", language: "Idioma", save_close: "Guardar y Cerrar",
        new_file: "Nuevo Archivo", create: "Crear", dash_dashboard: "Panel", dash_realtime: "Tiempo real",
        dash_data: "Datos", dash_live: "En vivo", dash_speed: "Velocidad", dash_keyperf: "Rendimiento clave",
        dash_overview: "Resumen (Corriente)", dash_activity: "Actividad", race_title: "🏁 Modo Carrera",
        race_widgets: "⚙️ Widgets", race_3d_map: "🌐 Mapa 3D", race_record_start: "● Iniciar grabación",
        race_record_stop: "■ Detener grabación", race_save_log: "💾 Guardar registro", race_log_title: "Registro de telemetría",
        race_col_time: "Tiempo", race_col_speed: "Velocidad", race_col_volt: "Voltaje", race_col_curr: "Corriente",
        race_voltage: "VOLTAJE (V)", race_current: "CORRIENTE (mA)", race_speed_label: "VELOCIDAD (mm/s)",
        race_voltage_label: "VOLTAJE (V)", race_current_label: "CORRIENTE (mA)", race_battery_label: "BATERÍA (MIN)",
        widget_horizon: "🌐 Horizonte", widget_heatmap: "🕸️ Mapa de calor", widget_odometry: "🗺️ Mapa de ruta",
        widget_motors: "📊 Motores (A, B, C, D)", widget_attitude: "🌐 Actitud (3D)", widget_stability: "🕸️ Estabilidad",
        widget_tilt_status: "Inclinación:", widget_motors_telemetry: "📊 Telemetría de motores",
        client_load_title: "Cargador de programas", client_load_desc: "Selecciona un archivo .mpy compilado.",
        client_btn_load: "📂 Elegir archivo .mpy", client_ready: "✓ Listo", client_status_loading: "Cargando...",
        client_status_running: "Ejecutando...", map_3d_title: "🌐 Mapa de odometría 3D",
        cube_pitch: "CABECEO", cube_roll: "ALABEO", tilt_stable: "Estable", tilt_warning: "Advertencia", tilt_danger: "¡Peligro!", connect: "Conectar", no_data: "SIN DATOS",
        firmware_title: "Gestión de firmware", firmware_desc: "Instale Pybricks o restaure el firmware original de LEGO. Asegúrese de que el hub esté conectado por USB.",
        firmware_install: "Instalar Pybricks", firmware_backup: "Copia de seguridad", firmware_restore: "Restaurar firmware LEGO",
        firmware_backup_saved: "Copia guardada", firmware_flash_success: "Pybricks instalado correctamente", firmware_restore_success: "Firmware original restaurado",
    },
    fr: {
        menu_workspace: "Mode Programmation", menu_workspace_desc: "Écrivez du code, connectez des hubs et consultez la télémétrie.",
        menu_race: "Mode Course", menu_race_desc: "Lancez une course, enregistrez un journal et analysez les résultats.",
        menu_client: "Mode Client", menu_client_desc: "Chargez un fichier .mpy compilé et exécutez-le sur le hub.",
        menu_cube: "Cube de Rubik", menu_cube_desc: "Générateur de solutions pour robots.",
        cube_solve: "🧠 Résoudre",
        cube_input_label: "Entrez le mélange (votre cube)", cube_moves_label: "Mouvements minimums", cube_solution_label: "Solution pour le robot (Kociemba)",
        cube_btn_copy: "📋 Copier le tableau Python", cube_tip_label: "Conseil", cube_tip_text: "Entrez le mélange de votre cube physique. Cliquez sur 'Résoudre', copiez le tableau et collez-le dans votre code Pybricks pour que le robot le résolve.",
        not_connected: "NON CONNECTÉ", terminal: "Terminal", select_hub: "Sélectionner un Hub", select_hub_type: "Sélectionner le type de Hub",
        scanning: "Scan en cours...", simulate: "Simuler le Hub", cancel: "Annuler", settings: "Paramètres", theme: "Thème",
        dark: "Sombre (Standard)", egggga: "egggga (Néon)", light: "Clair", language: "Langue", save_close: "Enregistrer",
        new_file: "Nouveau fichier", create: "Créer", dash_dashboard: "Tableau de bord", dash_realtime: "Temps réel",
        dash_data: "Données", dash_live: "En direct", dash_speed: "Vitesse", dash_keyperf: "Performances clés",
        dash_overview: "Aperçu (Courant)", dash_activity: "Activité", race_title: "🏁 Mode Course",
        race_widgets: "⚙️ Widgets", race_3d_map: "🌐 Carte 3D", race_record_start: "● Démarrer",
        race_record_stop: "■ Arrêter", race_save_log: "💾 Enregistrer le journal", race_log_title: "Journal de télémétrie",
        race_col_time: "Temps", race_col_speed: "Vitesse", race_col_volt: "Tension", race_col_curr: "Courant",
        race_voltage: "TENSION (V)", race_current: "COURANT (mA)", race_speed_label: "VITESSE (mm/s)",
        race_voltage_label: "TENSION (V)", race_current_label: "COURANT (mA)", race_battery_label: "BATTERIE (MIN)",
        widget_horizon: "🌐 Horizon", widget_heatmap: "🕸️ Carte thermique", widget_odometry: "🗺️ Carte de l'itinéraire",
        widget_motors: "📊 Moteurs (A, B, C, D)", widget_attitude: "🌐 Attitude (3D)", widget_stability: "🕸️ Stabilité",
        widget_tilt_status: "Inclinaison :", widget_motors_telemetry: "📊 Télémétrie des moteurs",
        client_load_title: "Chargeur de programme", client_load_desc: "Sélectionnez un fichier .mpy compilé.",
        client_btn_load: "📂 Choisir un fichier .mpy", client_ready: "✓ Prêt", client_status_loading: "Chargement...",
        client_status_running: "Exécution...", map_3d_title: "🌐 Carte d'odométrie 3D",
        cube_pitch: "TANGAGE", cube_roll: "ROULIS", tilt_stable: "Stable", tilt_warning: "Avertissement", tilt_danger: "Danger !", connect: "Connecter", no_data: "AUCUNE DONNÉE",
        firmware_title: "Gestion du firmware", firmware_desc: "Installez Pybricks ou restaurez le firmware LEGO d'origine. Assurez-vous que le hub est connecté en USB.",
        firmware_install: "Installer Pybricks", firmware_backup: "Sauvegarder le firmware", firmware_restore: "Restaurer le firmware LEGO",
        firmware_backup_saved: "Sauvegarde effectuée", firmware_flash_success: "Pybricks flashé avec succès", firmware_restore_success: "Firmware d'origine restauré",
    },
    zh: {
        menu_workspace: "编程模式", menu_workspace_desc: "编写代码，连接集线器并查看遥测数据。",
        menu_race: "竞赛模式", menu_race_desc: "开始比赛，记录日志并分析结果。",
        menu_client: "客户端模式", menu_client_desc: "加载已编译的 .mpy 文件并在集线器上运行。",
        menu_cube: "魔方", menu_cube_desc: "魔方机器人的解决方案生成器。",
        cube_solve: "🧠 复原",
        cube_input_label: "输入打乱公式（你的魔方）", cube_moves_label: "复原最少步数", cube_solution_label: "机器人解决方案 (Kociemba)",
        cube_btn_copy: "📋 复制 Python 数组", cube_tip_label: "提示", cube_tip_text: "输入物理魔方的打乱公式。点击“复原”，复制数组并粘贴到 Pybricks 代码中，让机器人来复原它。",
        not_connected: "未连接", terminal: "终端", select_hub: "选择集线器", select_hub_type: "选择集线器类型",
        scanning: "扫描中...", simulate: "模拟集线器", cancel: "取消", settings: "设置", theme: "主题",
        dark: "深色（标准）", egggga: "egggga（霓虹）", light: "浅色", language: "语言", save_close: "保存并关闭",
        new_file: "新建文件", create: "创建", dash_dashboard: "仪表板", dash_realtime: "实时",
        dash_data: "数据", dash_live: "在线", dash_speed: "速度", dash_keyperf: "关键性能",
        dash_overview: "概览（电流）", dash_activity: "活动", race_title: "🏁 竞赛模式",
        race_widgets: "⚙️ 小部件", race_3d_map: "🌐 3D 地图", race_record_start: "● 开始记录",
        race_record_stop: "■ 停止记录", race_save_log: "💾 保存日志", race_log_title: "实时遥测日志",
        race_col_time: "时间", race_col_speed: "速度", race_col_volt: "电压", race_col_curr: "电流",
        race_voltage: "电压 (V)", race_current: "电流 (mA)", race_speed_label: "速度 (mm/s)",
        race_voltage_label: "电压 (V)", race_current_label: "电流 (mA)", race_battery_label: "剩余电量 (分钟)",
        widget_horizon: "🌐 地平仪", widget_heatmap: "🕸️ 热力图", widget_odometry: "🗺️ 路线图",
        widget_motors: "📊 电机 (A, B, C, D)", widget_attitude: "🌐 姿态 (3D)", widget_stability: "🕸️ 稳定性",
        widget_tilt_status: "倾斜状态：", widget_motors_telemetry: "📊 电机遥测",
        client_load_title: "程序加载器", client_load_desc: "选择已编译的 .mpy 文件。",
        client_btn_load: "📂 选择 .mpy 文件", client_ready: "✓ 就绪", client_status_loading: "加载中...",
        client_status_running: "运行中...", map_3d_title: "🌐 3D 里程计地图",
        cube_pitch: "俯仰", cube_roll: "横滚", tilt_stable: "稳定", tilt_warning: "警告", tilt_danger: "危险！", connect: "连接", no_data: "无数据",
        firmware_title: "固件管理", firmware_desc: "安装 Pybricks 或恢复原始 LEGO 固件。确保通过 USB 连接集线器。",
        firmware_install: "安装 Pybricks", firmware_backup: "备份固件", firmware_restore: "恢复 LEGO 固件",
        firmware_backup_saved: "备份已保存", firmware_flash_success: "Pybricks 刷写成功", firmware_restore_success: "原始固件已恢复",
    }
};

let currentLang: string = localStorage.getItem("app_lang") || "ru";
let currentTheme: string = localStorage.getItem("app_theme") || "dark";

function bind(id: string, event: string, handler: any) {
    const el = document.getElementById(id);
    if (el) el.addEventListener(event, handler);
}

function showModal(id: string) { document.getElementById(id)?.classList.add("show"); }
function hideModal(id: string) { document.getElementById(id)?.classList.remove("show"); }
// @ts-ignore - used dynamically
function hideAllModals() { document.querySelectorAll(".modal.show").forEach((m) => m.classList.remove("show")); }

// ==========================================
// 2. ФАЙЛЫ
// ==========================================
let openFiles: string[] = ["main.py"];
let activeFile = "main.py";

let fileContents: any = JSON.parse(localStorage.getItem("pybricks_files") || "null") || {
    "main.py": "from pybricks.hubs import TechnicHub\nfrom pybricks.tools import wait\n\nhub = TechnicHub()\n\nwhile True:\n    print(hub.battery.voltage())\n    wait(100)"
};

function saveToDisk() { localStorage.setItem("pybricks_files", JSON.stringify(fileContents)); }

// ==========================================
// 3. РЕДАКТОР
// ==========================================
let editor: any;
require.config({ paths: { vs: "https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.45.0/min/vs" } });

require(["vs/editor/editor.main"], function () {
    editor = monaco.editor.create(document.getElementById("editor-container")!, {
        value: fileContents[activeFile],
        language: "python",
        theme: currentTheme === "light" ? "vs" : "vs-dark",
        automaticLayout: true,
        fontSize: 14,
        fontFamily: "JetBrains Mono, Consolas, monospace",
        minimap: { enabled: false }
    });

    editor.onDidChangeModelContent(() => {
        fileContents[activeFile] = editor.getValue();
        saveToDisk();
    });
    renderSidebar();
    renderTabs();
});

function renderSidebar() {
    const list = document.getElementById("file-list")!;
    list.innerHTML = "";
    Object.keys(fileContents).forEach((filename) => {
        const div = document.createElement("div");
        div.className = `file-item ${filename === activeFile ? "active" : ""}`;
        div.textContent = filename;
        div.onclick = () => openFile(filename);
        list.appendChild(div);
    });
}

function renderTabs() {
    const tabs = document.getElementById("tabs")!;
    tabs.innerHTML = "";
    openFiles.forEach((filename) => {
        const tab = document.createElement("div");
        tab.className = `tab ${filename === activeFile ? "active" : ""}`;
        tab.innerHTML = `<span class="tab-name">${filename}</span><span class="tab-close">×</span>`;
        tab.onclick = (e) => {
            if ((e.target as HTMLElement).classList.contains("tab-close")) closeFile(filename);
            else switchFile(filename);
        };
        tabs.appendChild(tab);
    });
}

function openFile(filename: string) {
    if (!openFiles.includes(filename)) openFiles.push(filename);
    switchFile(filename);
}

function switchFile(filename: string) {
    activeFile = filename;
    if (editor) editor.setValue(fileContents[filename] || "");
    renderSidebar();
    renderTabs();
}

function closeFile(filename: string) {
    openFiles = openFiles.filter((f) => f !== filename);
    if (activeFile === filename) {
        activeFile = openFiles.length > 0 ? openFiles[openFiles.length - 1] : "";
        if (editor) editor.setValue(activeFile ? fileContents[activeFile] : "");
    }
    renderSidebar();
    renderTabs();
}

// ==========================================
// 4. МЕНЮ / ПЕРЕКЛЮЧЕНИЕ ЭКРАНОВ
// ==========================================
function switchView(viewId: string) {
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    document.getElementById(viewId)?.classList.add("active");
    if (editor && viewId === "workspace-view") setTimeout(() => editor.layout(), 50);
}

bind("menu-btn-workspace", "click", () => switchView("workspace-view"));
bind("menu-btn-race", "click", () => switchView("race-view"));
bind("menu-btn-client", "click", () => switchView("client-view"));
bind("menu-btn-cube", "click", () => switchView("cube-view"));
bind("menu-btn-online", "click", () => switchView("online-view"));
bind("btn-back-menu", "click", () => switchView("main-menu"));
bind("btn-back-menu-race", "click", () => switchView("main-menu"));
bind("btn-back-menu-client", "click", () => switchView("main-menu"));
bind("btn-back-menu-cube", "click", () => switchView("main-menu"));
bind("btn-back-menu-online", "click", () => switchView("main-menu"));

// ==========================================
// 5. НОВЫЙ ФАЙЛ / ИМПОРТ / ЭКСПОРТ
// ==========================================
bind("btn-new-side", "click", () => showModal("modal-new-file"));
bind("btn-cancel-new", "click", () => hideModal("modal-new-file"));

bind("btn-create-new", "click", () => {
    const input = document.getElementById("new-file-name") as HTMLInputElement;
    let name = input.value.trim();
    if (name && !fileContents[name]) {
        if (!name.endsWith(".py")) name += ".py";
        fileContents[name] = `# ${name}\n`;
        saveToDisk(); openFile(name);
        hideModal("modal-new-file");
        input.value = "";
    }
});

bind("btn-import", "click", () => {
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".py";
    input.onchange = (e: any) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event: any) => {
            fileContents[file.name] = event.target.result;
            saveToDisk(); openFile(file.name);
        };
        reader.readAsText(file);
    };
    input.click();
});

// Скачивание .py через нативный диалог Tauri
bind("btn-export", "click", async () => {
    if (!editor) return;
    try {
        const res = await invoke("save_file_dialog", {
            content: editor.getValue(),
            defaultName: activeFile
        });
        if (res && typeof res === "string" && !res.includes("Отменено")) {
            alert("✅ Файл сохранён:\n" + res);
        }
    } catch (e) {
        alert("Ошибка сохранения: " + e);
    }
});

// Экспорт в формате .mpy (компиляция + сохранение)
bind("btn-export-mpy", "click", async () => {
    if (!editor) return;
    const btn = document.getElementById("btn-export-mpy") as HTMLButtonElement;
    const originalText = btn.textContent;
    btn.textContent = "⏳";
    btn.disabled = true;
    
    try {
        const code = editor.getValue();
        console.log("[EXPORT MPY] Starting export...");
        const res = await invoke("compile_and_save_mpy", {
            code,
            defaultName: activeFile.replace(".py", ".mpy")
        });
        console.log("[EXPORT MPY] Result:", res);
        if (res && typeof res === "string" && !res.includes("Отменено")) {
            alert("✅ Файл .mpy успешно сохранён!\n\n" + res);
        } else if (res && typeof res === "string" && res.includes("Отменено")) {
            console.log("[EXPORT MPY] User cancelled");
        } else {
            console.log("[EXPORT MPY] Unexpected result:", res);
        }
    } catch (e) {
        console.error("[EXPORT MPY] Error:", e);
        alert("Ошибка экспорта .mpy: " + e);
    } finally {
        btn.textContent = originalText;
        btn.disabled = false;
    }
});

// ==========================================
// 6. НАСТРОЙКИ / ЯЗЫК / ТЕМА
// ==========================================
function applyLanguage(lang: string) {
    currentLang = lang;
    localStorage.setItem("app_lang", lang);
    document.querySelectorAll("[data-i18n]").forEach((el) => {
        const key = el.getAttribute("data-i18n");
        if (key && translations[lang] && translations[lang][key]) el.textContent = translations[lang][key];
    });
    updateTerminalBtnText();
    if (isRecording && btnRecord) btnRecord.textContent = translations[lang]["race_record_stop"];
    else if (btnRecord) btnRecord.textContent = translations[lang]["race_record_start"];
}

function applyTheme(theme: string) {
    currentTheme = theme;
    localStorage.setItem("app_theme", theme);
    document.body.className = theme;
    if (typeof monaco !== "undefined") {
        if (theme === "light") monaco.editor.setTheme("vs");
        else monaco.editor.setTheme("vs-dark");
    }
}

bind("btn-settings", "click", () => {
    showModal("modal-settings");
    (document.getElementById("setting-theme") as HTMLSelectElement).value = currentTheme;
    (document.getElementById("setting-lang") as HTMLSelectElement).value = currentLang;
});
bind("btn-settings-client", "click", () => {
    showModal("modal-settings");
    (document.getElementById("setting-theme") as HTMLSelectElement).value = currentTheme;
    (document.getElementById("setting-lang") as HTMLSelectElement).value = currentLang;
});

bind("btn-close-settings", "click", () => {
    const theme = (document.getElementById("setting-theme") as HTMLSelectElement).value;
    const lang = (document.getElementById("setting-lang") as HTMLSelectElement).value;
    applyTheme(theme); applyLanguage(lang); hideModal("modal-settings");
});

// ==========================================
// 7. ПОДКЛЮЧЕНИЕ BT
// ==========================================
const scanList = document.getElementById("scan-list")!;
const scanStatus = document.getElementById("scan-status")!;
const btnRun = document.getElementById("btn-run") as HTMLButtonElement;
const btnStop = document.getElementById("btn-stop") as HTMLButtonElement;
const statusText = document.getElementById("status-text")!;
const clientStatusText = document.getElementById("client-status-text")!;
let isConnected = false;

bind("btn-bluetooth", "click", () => showModal("modal-hub-type"));
bind("btn-bluetooth-client", "click", () => showModal("modal-hub-type"));
bind("btn-close-hub-type", "click", () => hideModal("modal-hub-type"));
bind("btn-cancel-scan", "click", () => hideModal("modal-bluetooth"));

document.querySelectorAll(".hub-card").forEach((card) => {
    card.addEventListener("click", () => {
        const hubName = card.getAttribute("data-hub");
        if (hubName) { hideModal("modal-hub-type"); startScan(hubName); }
    });
});

async function startScan(hubType: string) {
    showModal("modal-bluetooth");
    scanList.innerHTML = "";
    scanStatus.textContent = `${translations[currentLang]["scanning"]} ${hubType}...`;

    try {
        const hubs: string[] = await invoke("scan_hubs");
        scanStatus.textContent = hubs.length > 0 ? "Select device:" : `No ${hubType} found.`;
        hubs.forEach((hubName) => {
            const div = document.createElement("div");
            div.className = "device-item";
            div.innerHTML = `<span>${hubName}</span><span class="text-blue">${translations[currentLang]["connect"]}</span>`;
            div.onclick = () => { hideModal("modal-bluetooth"); connectHub(hubName); };
            scanList.appendChild(div);
        });
    } catch (e: any) { scanStatus.textContent = `Error: ${e}`; }
}

async function connectHub(name: string) {
    try {
        isConnected = true;
        if (statusText) statusText.textContent = name;
        if (clientStatusText) clientStatusText.textContent = name;
        document.getElementById("btn-bluetooth")?.classList.add("active");
        document.getElementById("btn-bluetooth-client")?.classList.add("active");
        if (btnRun) { btnRun.disabled = false; btnRun.classList.add("green", "active"); }
        const clientRunBtn = document.getElementById("btn-client-run") as HTMLButtonElement;
        const mpyInfo = document.getElementById("mpy-file-info");
        if (clientRunBtn && mpyInfo && mpyInfo.style.display === "block") clientRunBtn.disabled = false;

        await invoke("connect_telemetry", { hubName: name });
    } catch (error) { console.error("Connection error:", error); }
}

// ==========================================
// 8. КЛИЕНТСКИЙ РЕЖИМ
// ==========================================
let loadedMpyPath = "";

bind("btn-load-mpy", "click", async () => {
    try {
        const path = (await invoke("open_mpy_dialog")) as string;
        if (path) {
            loadedMpyPath = path;
            document.getElementById("mpy-filename")!.textContent = path.split(/[\\/]/).pop() || "program.mpy";
            document.getElementById("mpy-file-info")!.style.display = "block";
            const clientRunBtn = document.getElementById("btn-client-run") as HTMLButtonElement;
            if (isConnected) clientRunBtn.disabled = false;
        }
    } catch (e) { if (e !== "Отменено") alert("Ошибка загрузки: " + e); }
});

bind("btn-client-telemetry", "click", () => {
    const loader = document.getElementById("client-loader-panel")!, tel = document.getElementById("client-telemetry-panel")!;
    if (loader.style.display === "none") { loader.style.display = "block"; tel.style.display = "none"; } 
    else { loader.style.display = "none"; tel.style.display = "block"; }
});

bind("btn-client-run", "click", async () => {
    if (!loadedMpyPath) return alert("Сначала выберите .mpy файл!");
    const runBtn = document.getElementById("btn-client-run") as HTMLButtonElement, status = document.getElementById("client-status-text")!;
    runBtn.disabled = true; status.textContent = translations[currentLang]["client_status_loading"]; status.style.color = "var(--color-blue)";
    try {
        await invoke("upload_mpy_file", { path: loadedMpyPath });
        status.textContent = translations[currentLang]["client_status_running"]; status.style.color = "var(--color-green)";
    } catch (e: any) { status.textContent = `Ошибка: ${e}`; status.style.color = "var(--color-red)"; } 
    finally { runBtn.disabled = false; }
});

// ==========================================
// 9. ТЕРМИНАЛ И ЗАПУСК
// ==========================================
const bottomPanel = document.getElementById("bottom-panel")!, consoleOut = document.getElementById("console-output")!, btnToggleConsole = document.getElementById("btn-toggle-console")!;
function updateTerminalBtnText() { if (!bottomPanel || !btnToggleConsole) return; btnToggleConsole.textContent = `${translations[currentLang]["terminal"]} ${bottomPanel.classList.contains("open") ? "⌄" : "⌃"}`; }
bind("btn-toggle-console", "click", () => { bottomPanel.classList.toggle("open"); updateTerminalBtnText(); });

function logConsole(msg: string, type: "info" | "success" | "error" = "info") {
    if (!consoleOut) return;
    const color = type === "error" ? "var(--color-red)" : type === "success" ? "var(--color-green)" : "var(--text-main)";
    consoleOut.innerHTML += `<div style="color: ${color}; margin-bottom: 4px;">${msg}</div>`;
    consoleOut.scrollTop = consoleOut.scrollHeight;
}

bind("btn-run", "click", async () => {
    if (!isConnected || !editor) return;
    btnRun.disabled = true; btnRun.classList.remove("active"); btnStop.disabled = false; btnStop.classList.add("red", "active");
    bottomPanel.classList.add("open"); updateTerminalBtnText(); logConsole("> Compiling...", "info");
    try {
        await invoke("compile_code", { code: editor.getValue() });
        logConsole("[OK] Compilation successful.", "success");
        logConsole("> Uploading to Hub...", "info");
        await invoke("upload_code");
        logConsole("[OK] Program is running.", "success");
    } catch (e: any) {
        logConsole(`[ERROR] ${e}`, "error");
        btnRun.disabled = false; btnRun.classList.add("active"); btnStop.disabled = true; btnStop.classList.remove("active");
    }
});

bind("btn-stop", "click", () => {
    logConsole("[STOP] User stopped the program.", "error");
    btnStop.disabled = true; btnStop.classList.remove("active"); btnRun.disabled = false; btnRun.classList.add("active");
});

// ==========================================
// 10. ЗУМ
// ==========================================
let uiZoom = parseFloat(localStorage.getItem("ui_zoom") || "1");
function applyZoom() { uiZoom = Math.min(1.6, Math.max(0.7, uiZoom)); (document.documentElement as HTMLElement).style.zoom = uiZoom.toString(); if (editor) editor.updateOptions({ fontSize: Math.round(14 * uiZoom) }); localStorage.setItem("ui_zoom", uiZoom.toString()); }
window.addEventListener("keydown", (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); uiZoom += 0.1; applyZoom(); }
    if (mod && e.key === "-") { e.preventDefault(); uiZoom -= 0.1; applyZoom(); }
    if (mod && e.key === "0") { e.preventDefault(); uiZoom = 1; applyZoom(); }
});
applyZoom();

// ==========================================
// 11. ТЕЛЕМЕТРИЯ И ВИДЖЕТЫ
// ==========================================
let isRecording = false, raceLog: any[] = [], currentVoltage = 8.0, odoX = 0, odoY = 0, odoPath: { x: number; y: number }[] = [];
const raceSpeedEl = document.getElementById("race-speed"), raceVoltageEl = document.getElementById("race-voltage"), raceCurrentEl = document.getElementById("race-current"), raceBatteryEl = document.getElementById("race-battery-time"), raceLogList = document.getElementById("race-log-list");
const btnRecord = document.getElementById("btn-record") as HTMLButtonElement, btnSaveLog = document.getElementById("btn-save-log") as HTMLButtonElement;
const canvas = document.getElementById("odo-canvas") as HTMLCanvasElement; let ctx = canvas ? canvas.getContext("2d") : null;
const canvas3d = document.getElementById("map-3d-canvas") as HTMLCanvasElement; let ctx3d = canvas3d ? canvas3d.getContext("2d") : null;

bind("btn-toggle-widgets", "click", () => { const panel = document.getElementById("widgets-panel")!; panel.style.display = panel.style.display === "none" ? "grid" : "none"; });

function toggleWidget(checkboxId: string, widgetId: string) {
    const chk = document.getElementById(checkboxId) as HTMLInputElement; const wg = document.getElementById(widgetId);
    if (chk && wg) { chk.addEventListener("change", () => { if (chk.checked) wg.classList.remove("hidden"); else wg.classList.add("hidden"); }); }
}
toggleWidget("toggle-horizon", "widget-horizon"); toggleWidget("toggle-heatmap", "widget-heatmap"); toggleWidget("toggle-odometry", "widget-odometry"); toggleWidget("toggle-motors", "widget-motors");

bind("btn-record", "click", () => {
    isRecording = !isRecording;
    if (isRecording && btnRecord) {
        raceLog = [];
        if (raceLogList) raceLogList.innerHTML = `<div class="log-row log-header"><span>${translations[currentLang]["race_col_time"]}</span><span>${translations[currentLang]["race_col_speed"]}</span><span>${translations[currentLang]["race_col_volt"]}</span><span>${translations[currentLang]["race_col_curr"]}</span></div>`;
        btnRecord.textContent = translations[currentLang]["race_record_stop"]; btnRecord.style.background = "var(--color-red)"; btnRecord.style.color = "white"; if (btnSaveLog) btnSaveLog.disabled = true;
    } else if (btnRecord) {
        btnRecord.textContent = translations[currentLang]["race_record_start"]; btnRecord.style.background = "var(--color-green)"; btnRecord.style.color = "black"; if (btnSaveLog) btnSaveLog.disabled = raceLog.length === 0;
    }
});

bind("btn-save-log", "click", async () => {
    if (raceLog.length === 0) return;
    let csv = "Timestamp,Speed(mm/s),Voltage(mV),Current(mA)\n";
    raceLog.forEach((row) => { csv += `${row.time},${row.speed},${row.voltage},${row.current}\n`; });
    try { const res = await invoke("save_file_dialog", { content: csv, defaultName: `race_log.csv` }); alert(res); } catch (e) { if (e !== "Отменено") alert("Ошибка: " + e); }
});

function drawOdometry() {
    if (!ctx || !canvas) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.beginPath(); ctx.strokeStyle = "rgba(0, 243, 255, 0.5)"; ctx.lineWidth = 2;
    odoPath.forEach((p, i) => { const px = canvas.width / 2 + p.x, py = canvas.height / 2 - p.y; if (i === 0) ctx!.moveTo(px, py); else ctx!.lineTo(px, py); });
    ctx.stroke();
    if (odoPath.length > 0) { const last = odoPath[odoPath.length - 1]; const px = canvas.width / 2 + last.x, py = canvas.height / 2 - last.y; ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fillStyle = "#39ff14"; ctx.fill(); }
}

bind("btn-show-3d", "click", () => { showModal("modal-3d-map"); draw3DMap(odoPath); });
bind("btn-close-3d-map", "click", () => hideModal("modal-3d-map"));

function draw3DMap(path: { x: number; y: number }[]) {
    if (!ctx3d || !canvas3d) return;
    ctx3d.clearRect(0, 0, canvas3d.width, canvas3d.height);
    const originX = canvas3d.width / 2, originY = canvas3d.height / 2 + 100, scale = 2;
    ctx3d.strokeStyle = "rgba(255,255,255,0.1)"; ctx3d.lineWidth = 1;
    for (let i = -10; i <= 10; i++) {
        ctx3d.beginPath(); ctx3d.moveTo(originX + i * 40, originY); ctx3d.lineTo(originX + i * 40 - 200, originY - 100); ctx3d.stroke();
        ctx3d.beginPath(); ctx3d.moveTo(originX - i * 40, originY); ctx3d.lineTo(originX - i * 40 + 200, originY - 100); ctx3d.stroke();
    }
    if (path.length < 2) return;
    const project = (p: { x: number; y: number }) => ({ x: originX + ((p.x - p.y) * Math.cos(Math.PI / 6)) * scale, y: originY + ((p.x + p.y) * Math.sin(Math.PI / 6)) * scale });
    ctx3d.beginPath(); ctx3d.strokeStyle = "var(--color-blue)"; ctx3d.shadowBlur = 10; ctx3d.shadowColor = "var(--color-blue)"; ctx3d.lineWidth = 3;
    path.forEach((p, i) => { const proj = project(p); if (i === 0) ctx3d!.moveTo(proj.x, proj.y); else ctx3d!.lineTo(proj.x, proj.y); });
    ctx3d.stroke(); ctx3d.shadowBlur = 0;
    const start = project(path[0]), end = project(path[path.length - 1]);
    ctx3d.beginPath(); ctx3d.arc(start.x, start.y, 5, 0, Math.PI * 2); ctx3d.fillStyle = "#10b981"; ctx3d.fill();
    ctx3d.beginPath(); ctx3d.arc(end.x, end.y, 6, 0, Math.PI * 2); ctx3d.fillStyle = "#ef4444"; ctx3d.fill();
}

setInterval(async () => {
    const isTelOpen = document.getElementById("telemetry-view")?.style.display !== "none" && document.getElementById("workspace-view")?.classList.contains("active");
    const isRaceOpen = document.getElementById("race-view")?.classList.contains("active");
    const isClientOpen = document.getElementById("client-view")?.classList.contains("active") && document.getElementById("client-telemetry-panel")?.style.display === "block";
    if (!isTelOpen && !isRaceOpen && !isClientOpen) return;

    try {
        const data: any = await invoke("get_telemetry");

        if (!data) {
            const noData = translations[currentLang]?.["no_data"] || "NO DATA";
            if (isTelOpen) {
                const telVoltage = document.getElementById("tel-voltage"); const telSpeed = document.getElementById("tel-speed");
                if (telVoltage) telVoltage.textContent = noData; if (telSpeed) telSpeed.textContent = noData;
            }
            if (isRaceOpen) {
                if (raceSpeedEl) raceSpeedEl.textContent = noData; if (raceVoltageEl) raceVoltageEl.textContent = noData; if (raceCurrentEl) raceCurrentEl.textContent = noData;
            }
            if (isClientOpen) {
                const s = document.getElementById("client-tel-speed"), v = document.getElementById("client-tel-volt"), c = document.getElementById("client-tel-curr");
                if (s) s.textContent = noData; if (v) v.textContent = noData; if (c) c.textContent = noData;
            }
            return;
        }

        if (isTelOpen) {
            const telVoltage = document.getElementById("tel-voltage"), telSpeed = document.getElementById("tel-speed");
            if (telVoltage) telVoltage.textContent = (data.voltage / 1000).toFixed(1) + "V";
            if (telSpeed) telSpeed.textContent = data.speed.toString();
        }

        if (isRaceOpen) {
            currentVoltage = data.voltage / 1000;
            if (raceSpeedEl) raceSpeedEl.textContent = data.speed.toString();
            if (raceVoltageEl) raceVoltageEl.textContent = currentVoltage.toFixed(1);
            if (raceCurrentEl) raceCurrentEl.textContent = data.current.toString();
            if (raceBatteryEl) { const estimatedMinutes = data.current > 0 ? Math.floor((1000 / data.current) * 60 * (currentVoltage / 9.9)) : 0; raceBatteryEl.textContent = estimatedMinutes > 0 ? estimatedMinutes.toString() : "0"; }

            const cube = document.getElementById("3d-cube"), hc = document.getElementById("heatmap-circle"), hcText = document.getElementById("val-tilt-status");
            if (cube) cube.style.transform = `rotateX(${data.pitch}deg) rotateY(${data.roll}deg)`;
            const valPitch = document.getElementById("val-pitch"), valRoll = document.getElementById("val-roll");
            if (valPitch) valPitch.textContent = data.pitch.toFixed(1) + "°"; if (valRoll) valRoll.textContent = data.roll.toFixed(1) + "°";

            const tiltMagnitude = Math.sqrt(data.pitch * data.pitch + data.roll * data.roll);
            if (hc && hcText) {
                if (tiltMagnitude < 10) { hc.style.borderColor = "var(--color-green)"; hc.style.background = "rgba(16, 185, 129, 0.2)"; hcText.textContent = translations[currentLang]?.["tilt_stable"] || "Stable"; hcText.style.color = "var(--color-green)"; }
                else if (tiltMagnitude < 25) { hc.style.borderColor = "var(--color-blue)"; hc.style.background = "rgba(0, 120, 212, 0.2)"; hcText.textContent = translations[currentLang]?.["tilt_warning"] || "Warning"; hcText.style.color = "var(--color-blue)"; }
                else { hc.style.borderColor = "var(--color-red)"; hc.style.background = "rgba(239, 68, 68, 0.2)"; hcText.textContent = translations[currentLang]?.["tilt_danger"] || "Danger!"; hcText.style.color = "var(--color-red)"; }
            }

            if (data.motors) {
                ["a", "b", "c", "d"].forEach((p, i) => {
                    const m = data.motors[i] || { load: 0, angle: 0 };
                    const loadEl = document.getElementById(`motor-${p}-load`), angleEl = document.getElementById(`motor-${p}-angle`);
                    if (loadEl) loadEl.textContent = m.load + "%"; if (angleEl) angleEl.textContent = m.angle + "°";
                });
            }

            if (data.speed > 0) {
                const angle = (Date.now() / 1000) % (Math.PI * 2); odoX = Math.cos(angle) * 50; odoY = Math.sin(angle) * 50;
                odoPath.push({ x: odoX, y: odoY }); if (odoPath.length > 200) odoPath.shift(); drawOdometry();
            }

            if (isRecording && raceLogList) {
                const time = new Date().toLocaleTimeString(currentLang === "zh" ? "zh-CN" : currentLang === "ru" ? "ru-RU" : currentLang === "es" ? "es-ES" : currentLang === "fr" ? "fr-FR" : "en-US", { hour12: false });
                const logEntry = { time, speed: data.speed, voltage: data.voltage, current: data.current }; raceLog.push(logEntry);
                const row = document.createElement("div"); row.className = "log-row";
                row.innerHTML = `<span>${time}</span><span>${data.speed}</span><span>${(data.voltage / 1000).toFixed(2)}V</span><span>${data.current}mA</span>`;
                raceLogList.appendChild(row); raceLogList.scrollTop = raceLogList.scrollHeight;
            }
        }

        if (isClientOpen) {
            const s = document.getElementById("client-tel-speed"), v = document.getElementById("client-tel-volt"), c = document.getElementById("client-tel-curr");
            if (s) s.textContent = data.speed.toString(); if (v) v.textContent = (data.voltage / 1000).toFixed(1); if (c) c.textContent = data.current.toString();
        }
    } catch (e) { /* ignore */ }
}, 1000);

bind("btn-telemetry", "click", () => {
    const mainArea = document.getElementById("main-area")!, telArea = document.getElementById("telemetry-view")!;
    if (telArea.style.display === "none") { mainArea.style.display = "none"; telArea.style.display = "block"; } 
    else { mainArea.style.display = "flex"; telArea.style.display = "none"; }
});

// ==========================================
// 14. КУБИК РУБИКА (Управление и 3D)
// ==========================================
let threeCubeScene: any, threeCubeCamera: any, threeCubeRenderer: any, threeCubeGroup: any;
let threeCubeInitialized = false;

async function initCube3D() {
    if (threeCubeInitialized) return;
    const container = document.getElementById('cube-3d-container');
    if (!container) return;

    try {
        // @ts-ignore
        const THREE: any = await import(/* @vite-ignore */ "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js");
        // @ts-ignore
        const { OrbitControls } = await import(/* @vite-ignore */ "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/controls/OrbitControls.js");

        threeCubeScene = new THREE.Scene();
        threeCubeScene.background = null;

        const w = container.clientWidth || 600;
        const h = container.clientHeight || 500;
        threeCubeCamera = new THREE.PerspectiveCamera(45, w / h, 0.1, 1000);
        threeCubeCamera.position.set(5, 5, 5);
        threeCubeCamera.lookAt(0, 0, 0);

        threeCubeRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        threeCubeRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        threeCubeRenderer.setSize(w, h);
        threeCubeRenderer.setClearColor(0x000000, 0);
        container.appendChild(threeCubeRenderer.domElement);

        // Управление камерой (мышка + стрелки)
        const controls = new OrbitControls(threeCubeCamera, threeCubeRenderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.05;
        controls.autoRotate = true;
        controls.autoRotateSpeed = 1.0;
        controls.listenToKeyEvents(window); // Включает управление стрелками

        const ambient = new THREE.AmbientLight(0xffffff, 0.7);
        threeCubeScene.add(ambient);
        const dir1 = new THREE.DirectionalLight(0xffffff, 1);
        dir1.position.set(5, 10, 7);
        threeCubeScene.add(dir1);
        const dir2 = new THREE.DirectionalLight(0xb026ff, 0.5);
        dir2.position.set(-5, -3, -7);
        threeCubeScene.add(dir2);

        threeCubeGroup = new THREE.Group();
        const size = 1;
        const gap = 0.05;
        const colors = [0xff3b30, 0x34c759, 0x007aff, 0xffcc00, 0xffffff, 0xff9500];

        for (let x = -1; x <= 1; x++) {
            for (let y = -1; y <= 1; y++) {
                for (let z = -1; z <= 1; z++) {
                    const geometry = new THREE.BoxGeometry(size, size, size);
                    const materials = colors.map(c => new THREE.MeshStandardMaterial({
                        color: c, metalness: 0.2, roughness: 0.4, emissive: c, emissiveIntensity: 0.15
                    }));
                    const cube = new THREE.Mesh(geometry, materials);
                    cube.position.set(x * (size + gap), y * (size + gap), z * (size + gap));
                    threeCubeGroup.add(cube);
                }
            }
        }
        threeCubeScene.add(threeCubeGroup);

        threeCubeInitialized = true;
        animateCube3D(controls);
    } catch (e) {
        console.error('Cube 3D init failed', e);
    }
}

function animateCube3D(controls: any) {
    if (!threeCubeInitialized) return;
    requestAnimationFrame(() => animateCube3D(controls));

    const container = document.getElementById('cube-3d-container');
    if (!container) return;

    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w > 0 && h > 0) {
        threeCubeRenderer.setSize(w, h);
        threeCubeCamera.aspect = w / h;
        threeCubeCamera.updateProjectionMatrix();
    }

    if (controls) controls.update();
    threeCubeRenderer.render(threeCubeScene, threeCubeCamera);
}

bind("menu-btn-cube", "click", () => {
    switchView("cube-view");
    setTimeout(() => initCube3D(), 100);
});

// Инициализация решателя (один раз)
let cubeSolverInitialized = false;
function ensureCubeSolver() {
    if (!cubeSolverInitialized) {
        initSolver();
        cubeSolverInitialized = true;
    }
}

// Генерация решения и копирование
bind("btn-cube-solve", "click", () => {
    const btn = document.getElementById("btn-cube-solve") as HTMLButtonElement;
    const input = (document.getElementById("cube-input") as HTMLInputElement).value.trim().toUpperCase();
    
    if (!input) {
        alert("Введите скрамбл!");
        return;
    }

    const originalText = btn.textContent;
    btn.textContent = "Расчет...";
    
    setTimeout(() => {
        try {
            ensureCubeSolver();
            
            // Применяем введенный скрамбл к виртуальному кубику
            const cube = new Cube().move(input);
            const solution = solve(cube);

            if (solution) {
                const movesCount = solution.split(' ').length;
                
                const movesEl = document.getElementById('cube-moves-count');
                if (movesEl) movesEl.textContent = movesCount.toString();

                const solText = document.getElementById('cube-solution-text');
                if (solText) solText.textContent = solution;

                // Делаем кнопку копирования видимой/активной
                const copyBtn = document.getElementById("btn-cube-copy") as HTMLButtonElement;
                if (copyBtn) {
                    copyBtn.onclick = () => {
                        // Форматируем в массив Python: ["R", "U", "R'", "U'"]
                        const arrString = JSON.stringify(solution.split(' '));
                        navigator.clipboard.writeText(arrString);
                        alert("Массив скопирован в буфер обмена!");
                    };
                }
            } else {
                alert("Не удалось найти решение (возможно, введены неверные символы).");
            }
        } catch (err: any) {
            console.error(err);
            alert("Ошибка при расчете: " + err.message);
        } finally {
            btn.textContent = originalText;
        }
    }, 50); // Даем UI обновиться
});

// ==========================================
// 15. УПРАВЛЕНИЕ ПРОШИВКОЙ
// ==========================================
bind("btn-open-firmware", "click", () => showModal("modal-firmware"));
bind("btn-close-firmware", "click", () => hideModal("modal-firmware"));

bind("btn-flash-pybricks", "click", async () => {
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".zip";
    fileInput.onchange = async (e: any) => {
        const file = e.target.files[0];
        if (!file) return;
        const path = (file as any).path;
        try {
            await invoke("flash_pybricks_firmware", { path });
            alert(translations[currentLang]["firmware_flash_success"]);
        } catch (err: any) {
            alert(`Ошибка прошивки: ${err}`);
        }
    };
    fileInput.click();
});

bind("btn-backup-firmware", "click", async () => {
    try {
        const path = await invoke("backup_firmware") as string;
        alert(`${translations[currentLang]["firmware_backup_saved"]}: ${path}`);
    } catch (e: any) {
        alert(`Ошибка резервного копирования: ${e}`);
    }
});

bind("btn-restore-firmware", "click", async () => {
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".bin";
    fileInput.onchange = async (e: any) => {
        const file = e.target.files[0];
        if (!file) return;
        const path = (file as any).path;
        try {
            await invoke("restore_firmware", { path });
            alert(translations[currentLang]["firmware_restore_success"]);
        } catch (err: any) {
            alert(`Ошибка восстановления: ${err}`);
        }
    };
    fileInput.click();
});

// ==========================================
// 15. РЕЖИМ ОНЛАЙН
// ==========================================
let onlineToken: string | null = null;
let onlineClientId: string | null = null;
const SERVER_URL = "http://localhost:8000"; // Встроенный сервер

function addOnlineLog(message: string, type: "info" | "success" | "error" = "info") {
    const log = document.getElementById("online-log");
    if (!log) return;
    const color = type === "error" ? "var(--color-red)" : type === "success" ? "var(--color-green)" : "var(--text-main)";
    const time = new Date().toLocaleTimeString();
    log.innerHTML += `<div style="color: ${color}; margin-bottom: 4px;">[${time}] ${message}</div>`;
    log.scrollTop = log.scrollHeight;
}

bind("btn-online-login", "click", async () => {
    const clientId = (document.getElementById("online-client-id") as HTMLInputElement).value.trim();
    const password = (document.getElementById("online-password") as HTMLInputElement).value.trim();
    
    if (!clientId || !password) {
        alert("Введите ID клиента и пароль");
        return;
    }
    
    try {
        // Проверяем что сервер доступен
        const healthCheck = await fetch(`${SERVER_URL}/health`, { signal: AbortSignal.timeout(3000) });
        if (!healthCheck.ok) {
            alert("Сервер не доступен. Убедитесь что приложение запущено.");
            return;
        }
        
        const response = await fetch(`${SERVER_URL}/api/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ client_id: clientId, password })
        });
        
        const data = await response.json();
        
        if (data.success) {
            onlineToken = data.token;
            onlineClientId = clientId;
            
            // Показываем панель клиента
            document.getElementById("online-login-panel")!.style.display = "none";
            document.getElementById("online-client-panel")!.style.display = "block";
            document.getElementById("online-client-name")!.textContent = clientId;
            document.getElementById("online-status")!.textContent = "Подключено";
            document.getElementById("online-status")!.style.color = "var(--color-green)";
            
            addOnlineLog(translations[currentLang]["online_log_connected"], "success");
        } else {
            alert(data.message || translations[currentLang]["online_log_login_failed"]);
        }
    } catch (e: any) {
        if (e.name === "TimeoutError") {
            alert("Сервер не отвечает. Проверьте что приложение запущено.");
        } else {
            alert("Ошибка подключения к серверу: " + e.message);
        }
    }
});

bind("btn-online-disconnect", "click", () => {
    onlineToken = null;
    onlineClientId = null;
    
    document.getElementById("online-login-panel")!.style.display = "block";
    document.getElementById("online-client-panel")!.style.display = "none";
    document.getElementById("online-status")!.textContent = "Не подключен";
    document.getElementById("online-status")!.style.color = "var(--text-dim)";
    
    // Очищаем поля
    (document.getElementById("online-client-id") as HTMLInputElement).value = "";
    (document.getElementById("online-password") as HTMLInputElement).value = "";
});

bind("btn-online-refresh", "click", async () => {
    if (!onlineToken || !onlineClientId) return;
    
    try {
        const response = await fetch(`${SERVER_URL}/api/code/${onlineClientId}`, {
            headers: { "Authorization": `Bearer ${onlineToken}` }
        });
        
        if (response.ok) {
            const data = await response.json();
            document.getElementById("online-client-version")!.textContent = `Версия: ${data.version}`;
            document.getElementById("online-last-update")!.textContent = new Date(data.created_at).toLocaleString();
            addOnlineLog(`${translations[currentLang]["online_log_code_updated"]}: ${data.version}`, "success");
        } else {
            addOnlineLog("Не удалось получить код", "error");
        }
    } catch (e: any) {
        addOnlineLog(`Ошибка: ${e.message}`, "error");
    }
});

bind("btn-online-run", "click", async () => {
    if (!onlineToken || !onlineClientId) return;
    if (!isConnected) {
        alert("Сначала подключите хаб!");
        return;
    }
    
    addOnlineLog(translations[currentLang]["online_log_uploading"], "info");
    
    try {
        // Получаем код с сервера
        const response = await fetch(`${SERVER_URL}/api/code/${onlineClientId}`, {
            headers: { "Authorization": `Bearer ${onlineToken}` }
        });
        
        if (!response.ok) throw new Error("Не удалось получить код");
        
        const data = await response.json();
        
        // Обновляем редактор
        if (editor) {
            editor.setValue(data.python_code);
            fileContents["main.py"] = data.python_code;
            saveToDisk();
        }
        
        // Компилируем и загружаем
        await invoke("compile_code", { code: data.python_code });
        addOnlineLog("[OK] Compilation successful.", "success");
        addOnlineLog("> Uploading to Hub...", "info");
        await invoke("upload_code");
        addOnlineLog(translations[currentLang]["online_log_upload_success"], "success");
    } catch (e: any) {
        addOnlineLog(`${translations[currentLang]["online_log_upload_error"]}: ${e}`, "error");
    }
});

bind("btn-online-settings", "click", () => {
    // Можно добавить настройки сервера
    alert("Настройки сервера:\nURL: " + SERVER_URL);
});

bind("btn-admin-panel", "click", () => {
    document.getElementById("online-login-panel")!.style.display = "none";
    document.getElementById("online-client-panel")!.style.display = "none";
    document.getElementById("admin-panel")!.style.display = "block";
    loadClientsList();
});

bind("btn-admin-back", "click", () => {
    document.getElementById("admin-panel")!.style.display = "none";
    document.getElementById("online-login-panel")!.style.display = "block";
});

async function loadClientsList() {
    const list = document.getElementById("admin-clients-list")!;
    list.innerHTML = '<div style="color: var(--text-dim);">Загрузка...</div>';
    
    try {
        const response = await fetch(`${SERVER_URL}/api/admin/clients`);
        if (response.ok) {
            const clients = await response.json();
            list.innerHTML = clients.map((c: any) => `
                <div style="padding: 10px; border-bottom: 1px solid var(--border-color);">
                    <div style="font-weight: bold; color: var(--text-bright);">${c.name || c.id}</div>
                    <div style="font-size: 12px; color: var(--text-dim); font-family: var(--font-mono);">ID: ${c.id}</div>
                </div>
            `).join("");
        } else {
            list.innerHTML = '<div style="color: var(--color-red);">Ошибка загрузки</div>';
        }
    } catch (e: any) {
        list.innerHTML = `<div style="color: var(--color-red);">Ошибка: ${e.message}</div>`;
    }
}

bind("btn-create-client", "click", async () => {
    const name = (document.getElementById("admin-client-name") as HTMLInputElement).value.trim();
    
    try {
        const response = await fetch(`${SERVER_URL}/api/admin/create-client`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: name || undefined })
        });
        
        const data = await response.json();
        if (data.success) {
            alert(`Клиент создан!\n\nID: ${data.client_id}\nПароль: ${data.password}\n\nСохраните эти данные!`);
            loadClientsList();
        } else {
            alert("Ошибка: " + data.message);
        }
    } catch (e: any) {
        alert("Ошибка: " + e.message);
    }
});

bind("btn-publish-code", "click", async () => {
    const clientId = (document.getElementById("admin-client-id") as HTMLInputElement).value.trim();
    const version = (document.getElementById("admin-version") as HTMLInputElement).value.trim();
    const code = (document.getElementById("admin-code") as HTMLTextAreaElement).value;
    
    if (!clientId || !version || !code) {
        alert("Заполните все поля!");
        return;
    }
    
    try {
        const response = await fetch(`${SERVER_URL}/api/admin/publish`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ client_id: clientId, version, python_code: code })
        });
        
        const data = await response.json();
        alert(data.message);
    } catch (e: any) {
        alert("Ошибка: " + e.message);
    }
});

// ==========================================
// 16. ИНИЦИАЛИЗАЦИЯ
// ==========================================
applyTheme(currentTheme);
applyLanguage(currentLang);