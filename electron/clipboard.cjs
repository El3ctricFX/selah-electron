// Electron's clipboard API changed between versions, so handle both the old and new one.
const { clipboard } = require("electron");

async function copiedText() {
  let text = "";
  if (clipboard.readBuffer) text = clipboard.readBuffer("text/uri-list").toString();
  else for (const item of await clipboard.read()) {
    if (item.types.includes("text/uri-list")) text = await (await item.getType("text/uri-list")).text();
  }
  return text || (await clipboard.readText());
}

async function copiedPng() {
  if (clipboard.readImage) {
    const image = clipboard.readImage();
    return image.isEmpty() ? null : [...image.toPNG()];
  }
  for (const item of await clipboard.read()) {
    if (item.types.includes("image/png")) return [...new Uint8Array(await (await item.getType("image/png")).arrayBuffer())];
  }
  return null;
}

module.exports = { copiedText, copiedPng };
