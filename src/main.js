const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_SETTINGS = {
  opacity: 0.78,
  pinned: true,
  pollSeconds: 30,
  groupMode: "application",
  graphMode: "bars",
};

let mainWindow;
let tray;
let settingsPath;
let settings = { ...DEFAULT_SETTINGS };
let isQuitting = false;

function applyWindowSettings() {
  if (!mainWindow) return;
  const pinned = Boolean(settings.pinned);

  mainWindow.setOpacity(1);
  mainWindow.setAlwaysOnTop(pinned, "normal");

  if (mainWindow.isVisible()) {
    mainWindow.show();
    mainWindow.moveTop();
  }
}

function readSettings() {
  try {
    settingsPath = path.join(app.getPath("userData"), "settings.json");
    settings = {
      ...DEFAULT_SETTINGS,
      ...JSON.parse(fs.readFileSync(settingsPath, "utf8")),
    };
  } catch {
    settings = { ...DEFAULT_SETTINGS };
  }
}

function writeSettings(nextSettings) {
  settings = { ...settings, ...nextSettings };
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));

  if (mainWindow) {
    applyWindowSettings();
    mainWindow.webContents.send("settings:changed", settings);
  }
}

function createTrayIcon() {
  const svg = encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32">
      <rect width="32" height="32" rx="7" fill="#151515"/>
      <path d="M8 22V10h4v12H8zm6 0V6h4v16h-4zm6 0v-8h4v8h-4z" fill="#e8f0ff"/>
    </svg>
  `);
  return nativeImage.createFromDataURL(`data:image/svg+xml,${svg}`);
}

function updateTrayMenu() {
  tray.setContextMenu(Menu.buildFromTemplate([
    {
      label: mainWindow?.isVisible() ? "Hide Overlay" : "Show Overlay",
      click: () => {
        if (!mainWindow) return;
        if (mainWindow.isVisible()) mainWindow.hide();
        else mainWindow.show();
        updateTrayMenu();
      },
    },
    {
      label: "Pinned Above Windows",
      type: "checkbox",
      checked: Boolean(settings.pinned),
      click: (item) => writeSettings({ pinned: item.checked }),
    },
    { type: "separator" },
    {
      label: "Quit",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 360,
    height: 360,
    minWidth: 280,
    minHeight: 280,
    maxWidth: 520,
    maxHeight: 520,
    x: 24,
    y: 48,
    frame: false,
    transparent: true,
    resizable: true,
    skipTaskbar: true,
    alwaysOnTop: Boolean(settings.pinned),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setAspectRatio(1);
  applyWindowSettings();
  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.on("show", updateTrayMenu);
  mainWindow.on("hide", updateTrayMenu);
  mainWindow.on("close", (event) => {
    if (isQuitting) return;
    event.preventDefault();
    mainWindow.hide();
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  readSettings();
  tray = new Tray(createTrayIcon());
  tray.setToolTip("Daily Record Overlay");
  tray.on("click", () => {
    if (!mainWindow) return;
    mainWindow.isVisible() ? mainWindow.hide() : mainWindow.show();
  });

  createWindow();
  updateTrayMenu();
});

app.on("window-all-closed", () => {});

app.on("before-quit", () => {
  isQuitting = true;
});

ipcMain.handle("settings:get", () => settings);
ipcMain.handle("settings:set", (_event, nextSettings) => {
  writeSettings(nextSettings);
  updateTrayMenu();
  return settings;
});
ipcMain.handle("window:hide", () => {
  mainWindow?.hide();
  updateTrayMenu();
});
