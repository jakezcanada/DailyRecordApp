const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("dailyRecord", {
  getSettings: () => ipcRenderer.invoke("settings:get"),
  setSettings: (settings) => ipcRenderer.invoke("settings:set", settings),
  hideWindow: () => ipcRenderer.invoke("window:hide"),
  onSettingsChanged: (callback) => {
    const listener = (_event, settings) => callback(settings);
    ipcRenderer.on("settings:changed", listener);
    return () => ipcRenderer.removeListener("settings:changed", listener);
  },
});
