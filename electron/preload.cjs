const { contextBridge, ipcRenderer, webUtils, webFrame } = require("electron");
const arg = process.argv.find((a) => a.startsWith("--vault="));
if (arg) contextBridge.exposeInMainWorld("__SELAH_INITIAL_VAULT__", decodeURIComponent(arg.slice(8)));
contextBridge.exposeInMainWorld("electron", {
  call: (name, ...args) => ipcRenderer.invoke("call", name, args),
  on: (channel, fn) => {
    const h = (_e, payload) => fn(payload);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  },
  zoom: (f) => webFrame.setZoomFactor(f),
  pathsOf: (files) => {
    const paths = [...files].map((f) => webUtils.getPathForFile(f)).filter(Boolean);
    ipcRenderer.send("dropped", paths);
    return paths;
  },
});
