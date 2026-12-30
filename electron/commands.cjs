// Replacements for the Rust commands in src-tauri/src/lib.rs
const fsp = require("node:fs/promises"), path = require("node:path");
const { spawn, execFile } = require("node:child_process");
const running = new Map();
const assetUrl = (p) => "asset://localhost/" + encodeURIComponent(p);
const get = (url) => fetch(url, { signal: AbortSignal.timeout(10000), headers: { "User-Agent": "Mozilla/5.0 Selah/1.0" } });
const duration = (file) => new Promise((done) => execFile("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], (err, out) => done(err ? 0 : Number(out) || 0)));

module.exports = {
  ensure_dir: async ({ path: p }, { check }) => { await fsp.mkdir(check(p), { recursive: true }); },
  move_to_trash: ({ path: p }, { check, shell }) => shell.trashItem(check(p)),
  open_new_window: ({ vault }, { createWindow }) => createWindow(vault),
  serve_video_url: ({ path: p }, { check }) => assetUrl(check(p)),
  read_clipboard_uri_list: (_a, { clipboard }) => clipboard.readBuffer("text/uri-list").toString(),
  read_clipboard_image_png: (_a, { clipboard }) => { const i = clipboard.readImage(); return i.isEmpty() ? null : [...i.toPNG()]; },
  fetch_bible_verse: async ({ reference }) => {
    const r = await get(`https://bible-api.com/${encodeURIComponent(reference.trim())}?translation=kjv`);
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Lookup failed");
    return { reference: j.reference, text: j.text.trim(), translation_name: j.translation_name };
  },
  fetch_link_metadata: async ({ url }) => {
    if (!/^https?:/i.test(url)) throw new Error("Only web links");
    const html = await (await get(url)).text();
    const meta = (key) => {
      const tag = (html.match(/<meta[^>]*>/gi) || []).find((t) => new RegExp(`(property|name)=["']${key}["']`, "i").test(t));
      return tag?.match(/content=("([^"]*)"|'([^']*)')/i)?.slice(2).find(Boolean)?.replace(/&amp;/g, "&") || null;
    };
    const abs = (u) => (u ? new URL(u, url).href : null);
    return { title: meta("og:title") || html.match(/<title[^>]*>([^<]*)/i)?.[1] || null, description: meta("og:description") || meta("description"), image: abs(meta("og:image")), favicon: abs("/favicon.ico") };
  },
  cancel_video_transcode: ({ output }) => { const c = running.get(output); c?.kill("SIGKILL"); return !!c; },
  convert_to_webm: async ({ input, output }, { check, sender }) => {
    check(input); check(output);
    await fsp.mkdir(path.dirname(output), { recursive: true });
    const tmp = output + ".tmp", total = await duration(input);
    const args = ["-nostdin", "-loglevel", "error", "-progress", "pipe:1", "-i", input, "-map", "0:v:0", "-map", "0:a:0?", "-pix_fmt", "yuv420p", "-c:v", "libvpx", "-b:v", "2M", "-deadline", "realtime", "-cpu-used", "8", "-threads", "4", "-c:a", "libvorbis", "-q:a", "4", "-shortest", "-f", "webm", "-cues_to_front", "1", "-y", tmp];
    const child = spawn("ffmpeg", args);
    running.set(output, child);
    let err = "";
    child.stderr.on("data", (d) => { err = (err + d).slice(-500); });
    child.stdout.on("data", (d) => {
      const at = String(d).match(/out_time_us=(\d+)/), speed = Number(String(d).match(/speed=\s*([\d.]+)/)?.[1]);
      if (at && total && !sender.isDestroyed()) sender.send("proxy-progress", { output, percent: Math.min(99, (at[1] / 1e6 / total) * 99), eta_sec: speed ? Math.round((total - at[1] / 1e6) / speed) : -1 });
    });
    try {
      await new Promise((ok, fail) => { child.on("error", fail); child.on("close", (code) => (code === 0 ? ok() : fail(new Error("ffmpeg: " + (err || "cancelled"))))); });
      await fsp.rename(tmp, output);
    } finally { running.delete(output); await fsp.rm(tmp, { force: true }); }
  },
};
