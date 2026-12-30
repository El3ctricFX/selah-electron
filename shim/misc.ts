const call = (name: string) => (...args: any[]): Promise<any> => (window as any).electron.call(name, ...args);
export const join = call("join"), open = call("open"), save = call("save"), getVersion = call("getVersion"),
  openUrl = call("openUrl"), openPath = call("openPath"), revealItemInDir = call("revealItemInDir");
export type UnlistenFn = () => void;
export async function listen<T>(channel: string, fn: (e: { payload: T }) => void): Promise<UnlistenFn> {
  return (window as any).electron.on(channel, (payload: T) => fn({ payload }));
}
export const getCurrentWebview = () => ({ setZoom: async (f: number) => (window as any).electron.zoom(f) });
export class WebviewWindow {
  constructor(_label: string, _options?: unknown) { call("newWindow")(); }
  async once(_event: string, _fn: unknown) {}
}

const closers = new Set<(e: { preventDefault(): void }) => unknown>();
let watching = false;
export const getCurrentWindow = () => ({
  close: call("close"), destroy: call("destroy"), setTitle: call("setTitle"),
  async onCloseRequested(fn: (e: { preventDefault(): void }) => unknown) {
    closers.add(fn);
    if (!watching) {
      watching = true;
      (window as any).electron.on("close-requested", async () => {
        let stop = false;
        for (const f of [...closers]) await f({ preventDefault: () => { stop = true; } });
        if (!stop) call("destroy")();
      });
    }
    await call("watchClose")();
    return () => { closers.delete(fn); };
  },
  async onDragDropEvent(fn: (e: { payload: any }) => void) {
    const send = (type: string, ev: DragEvent, paths: string[]) =>
      fn({ payload: { type, paths, position: { x: ev.clientX * devicePixelRatio, y: ev.clientY * devicePixelRatio } } });
    const isFile = (ev: DragEvent) => ev.dataTransfer?.types.includes("Files");
    // Keep file drags away from the editor, or it draws its own drop bar that lingers.
    const over = (ev: DragEvent) => { if (isFile(ev)) { ev.preventDefault(); ev.stopPropagation(); send("over", ev, []); } };
    const leave = (ev: DragEvent) => { if (!ev.relatedTarget) send("leave", ev, []); };
    const drop = (ev: DragEvent) => {
      if (!isFile(ev)) return;
      ev.preventDefault(); ev.stopPropagation();
      send("drop", ev, (window as any).electron.pathsOf(Array.from(ev.dataTransfer!.files)));
    };
    window.addEventListener("dragenter", over, true);
    window.addEventListener("dragover", over, true);
    window.addEventListener("dragleave", leave, true);
    window.addEventListener("drop", drop, true);
    return () => {
      window.removeEventListener("dragenter", over, true);
      window.removeEventListener("dragover", over, true);
      window.removeEventListener("dragleave", leave, true);
      window.removeEventListener("drop", drop, true);
    };
  },
});
