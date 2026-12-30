const { app, BrowserWindow, dialog, ipcMain, shell, clipboard, protocol, session } = require("electron");
const fs = require("node:fs"), fsp = fs.promises, path = require("node:path");
const { Readable } = require("node:stream");
const { fileURLToPath } = require("node:url");
const commands = require("./commands.cjs");
const { copiedText } = require("./clipboard.cjs");

protocol.registerSchemesAsPrivileged(["app", "asset"].map((scheme) => ({ scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } })));

// Files are only reachable inside folders/files the person picked or dropped.
const store = () => path.join(app.getPath("userData"), "allowed.json");
let allowed = [];
function allow(paths) {
  allowed = [...new Set([...allowed, ...paths.map((p) => path.resolve(p))])];
  fs.writeFileSync(store(), JSON.stringify(allowed));
}
function check(p) {
  const full = path.resolve(p);
  if (![...allowed, app.getPath("userData")].some((r) => full === r || full.startsWith(r + path.sep)))
    throw new Error("Not allowed: open this folder with 'Open another vault' first: " + full);
  return full;
}

// A file you copied in your file manager can be read (never changed) from anywhere.
async function checkSource(p) {
  const copied = (await copiedText()).split(/\r?\n/).filter((l) => l.startsWith("file://")).map((l) => { try { return fileURLToPath(l.trim()); } catch { return null; } });
  return copied.includes(path.resolve(p)) ? path.resolve(p) : check(p);
}

const api = {
  readTextFile: async (p) => fsp.readFile(await checkSource(p), "utf8"),
  readFile: async (p) => fsp.readFile(await checkSource(p)),
  writeTextFile: (p, data, o) => fsp.writeFile(check(p), data, { flag: o?.append ? "a" : "w" }),
  writeFile: (p, data, o) => fsp.writeFile(check(p), data, { flag: o?.append ? "a" : "w" }),
  mkdir: async (p, o) => { await fsp.mkdir(check(p), { recursive: !!o?.recursive }); },
  remove: (p, o) => (o?.recursive ? fsp.rm(check(p), { recursive: true }) : fsp.lstat(check(p)).then((s) => (s.isDirectory() ? fsp.rmdir(p) : fsp.unlink(p)))),
  rename: (a, b) => fsp.rename(check(a), check(b)),
  copyFile: async (a, b) => fsp.copyFile(await checkSource(a), check(b)),
  exists: async (p) => fsp.access(await checkSource(p)).then(() => true, () => false),
  readDir: async (p) => (await fsp.readdir(check(p), { withFileTypes: true })).map((e) => ({ name: e.name, isDirectory: e.isDirectory(), isFile: e.isFile(), isSymlink: e.isSymbolicLink() })),
  stat: async (p) => { const s = await fsp.stat(await checkSource(p)); return { size: s.size, mtime: s.mtime, atime: s.atime, birthtime: s.birthtime, isFile: s.isFile(), isDirectory: s.isDirectory(), isSymlink: false }; },
  join: (...parts) => path.join(...parts),
  getVersion: () => app.getVersion(),
  openUrl: (u) => { if (!/^(https?|mailto):/i.test(u)) throw new Error("Blocked link"); return shell.openExternal(u); },
  openPath: async (p) => { const err = await shell.openPath(check(p)); if (err) throw new Error(err); },
  revealItemInDir: (p) => shell.showItemInFolder(check(p)),
};

async function pick(win, o = {}) {
  const properties = [o.directory ? "openDirectory" : "openFile", "createDirectory"];
  if (o.multiple) properties.push("multiSelections");
  const r = await dialog.showOpenDialog(win, { title: o.title, defaultPath: o.defaultPath, filters: o.filters, properties });
  if (r.canceled) return null;
  allow(r.filePaths);
  return o.multiple ? r.filePaths : r.filePaths[0];
}

ipcMain.handle("call", async (e, name, args) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (name === "open") return pick(win, args[0]);
  if (name === "save") {
    const r = await dialog.showSaveDialog(win, args[0]);
    if (r.canceled) return null;
    allow([r.filePath]);
    return r.filePath;
  }
  if (name === "watchClose") { win.watchClose = true; return; }
  if (name === "destroy") return win.destroy();
  if (name === "close") return win.close();
  if (name === "setTitle") return win.setTitle(args[0]);
  if (name === "newWindow") return createWindow(args[0]);
  if (Object.hasOwn(api, name)) return api[name](...args);
  if (Object.hasOwn(commands, name)) return commands[name](args[0] || {}, { check, sender: e.sender, shell, clipboard, createWindow });
  throw new Error("Unknown command " + name);
});
ipcMain.on("dropped", (_e, paths) => allow(paths));

const MIME = { html: "text/html", js: "text/javascript", css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska", mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg", wav: "audio/wav", pdf: "application/pdf", woff2: "font/woff2" };

async function serve(file, request, extra = {}) {
  const { size } = await fsp.stat(file);
  const headers = { "Content-Type": MIME[path.extname(file).slice(1).toLowerCase()] || "application/octet-stream", "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "app://selah", ...extra };
  const m = /bytes=(\d*)-(\d*)/.exec(request.headers.get("range") || "");
  let start = 0, end = size - 1, status = 200;
  if (m && (m[1] || m[2])) {
    start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    if (m[1] && m[2]) end = Math.min(end, Number(m[2]));
    if (start > end) return new Response(null, { status: 416 });
    status = 206;
    headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  }
  headers["Content-Length"] = String(end - start + 1);
  return new Response(size ? Readable.toWeb(fs.createReadStream(file, { start, end })) : null, { status, headers });
}

function createWindow(vault) {
  const win = new BrowserWindow({
    width: 1200, height: 800, title: "Selah", autoHideMenuBar: true, backgroundColor: "#2e3440",
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, additionalArguments: vault ? ["--vault=" + encodeURIComponent(vault)] : [] },
  });
  win.on("close", (e) => { if (win.watchClose) { e.preventDefault(); win.webContents.send("close-requested"); } });
  win.webContents.on("did-start-loading", () => { win.watchClose = false; });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadURL("app://selah/index.html");
}

app.whenReady().then(() => {
  // YouTube refuses to play embeds that arrive without a web referrer.
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ["https://www.youtube.com/*", "https://www.youtube-nocookie.com/*"] }, (d, done) => done({ requestHeaders: { ...d.requestHeaders, Referer: d.requestHeaders.Referer || "https://io.github.el3ctricfx.selah/" } }));
  try { allowed = JSON.parse(fs.readFileSync(store(), "utf8")); } catch {}
  const dist = path.join(__dirname, "../dist");
  protocol.handle("app", (req) => {
    const file = path.join(dist, decodeURIComponent(new URL(req.url).pathname));
    if (!file.startsWith(dist + path.sep)) return new Response(null, { status: 403 });
    return serve(file, req, { "Content-Security-Policy": "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; object-src 'none'" }).catch(() => new Response(null, { status: 404 }));
  });
  protocol.handle("asset", async (req) => {
    try { return await serve(check(decodeURIComponent(new URL(req.url).pathname.slice(1))), req); }
    catch { return new Response(null, { status: 404 }); }
  });
  createWindow();
});
app.on("window-all-closed", () => app.quit());
