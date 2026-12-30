// Electron's trash call fails on some Linux setups, so fall back to writing the
// standard (freedesktop.org) trash folder ourselves. Nothing is deleted unless it
// is safely in the trash first.
const fsp = require("node:fs/promises"), path = require("node:path"), os = require("node:os");

const stamp = () => {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
};

async function homeTrash(source) {
  const root = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local/share"), "Trash");
  const files = path.join(root, "files"), info = path.join(root, "info");
  await fsp.mkdir(files, { recursive: true, mode: 0o700 });
  await fsp.mkdir(info, { recursive: true, mode: 0o700 });
  await fsp.lstat(source);

  const { name, ext } = path.parse(source);
  for (let n = 1; ; n++) {
    const id = n === 1 ? name + ext : `${name} ${n}${ext}`;
    const note = path.join(info, id + ".trashinfo"), target = path.join(files, id);
    if (await fsp.lstat(target).then(() => true, () => false)) continue;
    const where = source.split("/").map(encodeURIComponent).join("/");
    try {
      await fsp.writeFile(note, `[Trash Info]\nPath=${where}\nDeletionDate=${stamp()}\n`, { flag: "wx" });
    } catch (e) {
      if (e.code === "EEXIST") continue;
      throw e;
    }
    try {
      await fsp.rename(source, target);
    } catch (e) {
      // EXDEV: the vault is on a different drive, so copy first and then remove.
      try {
        if (e.code !== "EXDEV") throw e;
        await fsp.cp(source, target, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
      } catch (failed) {
        await fsp.rm(target, { recursive: true, force: true });
        await fsp.rm(note, { force: true });
        throw failed;
      }
      await fsp.rm(source, { recursive: true });
    }
    return;
  }
}

module.exports = async function trash(shell, file) {
  try {
    await shell.trashItem(file);
  } catch (e) {
    if (process.platform !== "linux") throw e;
    console.warn("System trash failed, using the fallback:", file, e.message);
    await homeTrash(file);
  }
};
