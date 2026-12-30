// Replacements for the Rust commands in src-tauri/src/lib.rs
const fsp = require("node:fs/promises"), path = require("node:path");
const { spawn, execFile } = require("node:child_process");
const running = new Map();
const trash = require("./trash.cjs");
const linkMetadata = require("./links.cjs");
const { copiedText, copiedPng } = require("./clipboard.cjs");
const assetUrl = (p) => "asset://localhost/" + encodeURIComponent(p);
const get = (url) => fetch(url, { signal: AbortSignal.timeout(10000), headers: { "User-Agent": "Mozilla/5.0 Selah/1.0" } });
const duration = (file) => new Promise((done) => execFile("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], (err, out) => done(err ? 0 : Number(out) || 0)));

module.exports = {
  ensure_dir: async ({ path: p }, { check }) => { await fsp.mkdir(check(p), { recursive: true }); },
  move_to_trash: ({ path: p }, { check, shell }) => trash(shell, check(p)),
  open_new_window: ({ vault }, { createWindow }) => createWindow(vault),
  serve_video_url: ({ path: p }, { check }) => assetUrl(check(p)),
  read_clipboard_uri_list: () => copiedText(),
  read_clipboard_image_png: () => copiedPng(),
  fetch_bible_verse: async ({ reference }) => {
    const ref = reference.trim();
    if (!ref) throw new Error("Empty reference");
    const r = await get(`https://bible-api.com/${encodeURIComponent(ref)}?translation=kjv`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error || `Lookup failed (HTTP ${r.status})`);
    // One "number text" line per verse; the source has printed line breaks inside verses.
    const flat = (t) => (t || "").split(/\s+/).filter(Boolean).join(" ");
    const text = Array.isArray(j.verses) ? j.verses.map((v) => `${v.verse} ${flat(v.text)}`).join("\n") : flat(j.text);
    if (!text.trim()) throw new Error(`No text returned for '${ref}'`);
    return { reference: j.reference || ref, text, translation_name: j.translation_name || "King James Version" };
  },
  fetch_link_metadata: ({ url }) => linkMetadata(url),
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
