// src/Bookmark.tsx
import { createReactBlockSpec } from "@blocknote/react";
import { Selection } from "@tiptap/pm/state";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Bookmark as BookmarkIcon,
  ExternalLink,
  Play as PlayIcon,
  Trash2,
  Copy,
} from "lucide-react";
import { getEmbedInfo } from "./embeds";
import { fetchEnrichedMetadata, humanizeUrlTitle } from "./linkMeta";
import { useNoteMode } from "./useNoteMode";
import { useModal } from "./Modal";

export const createBookmark = createReactBlockSpec(
  {
    type: "bookmark",
    propSchema: {
      url: { default: "" },
      title: { default: "" },
      description: { default: "" },
      icon: { default: "" },
      image: { default: "" },
      mode: { default: "bookmark" },
      meta: { default: "" },
    },
    content: "none",
  },
  {
    render: (props) => {
      const live = props.editor.getBlock(props.block.id) ?? props.block;
      const url = (live.props.url as string) || "";
      const title = (live.props.title as string) || url;
      const description = (live.props.description as string) || "";
      const icon = (live.props.icon as string) || "";
      const image = (live.props.image as string) || "";
      const meta = (live.props.meta as string) || "";
      const mode = ((live.props.mode as string) || "bookmark") as
      | "bookmark"
      | "embed";

      const [iconError, setIconError] = useState(false);
      const [imageError, setImageError] = useState(false);


      const { mode: noteMode } = useNoteMode();
      const isEdit = noteMode === "edit";
      const { modal, confirmAsync } = useModal();

      const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
      const ctxMenuRef = useRef<HTMLDivElement>(null);

      useEffect(() => {
        if (!ctxMenu) return;
        const onDown = (e: MouseEvent) => {
          if (ctxMenuRef.current?.contains(e.target as Node)) return;
          setCtxMenu(null);
        };
        const onKey = (e: KeyboardEvent) => {
          if (e.key === "Escape") setCtxMenu(null);
        };
          document.addEventListener("mousedown", onDown);
          document.addEventListener("keydown", onKey);
          return () => {
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey);
          };
      }, [ctxMenu]);

      const handleContextMenu = (e: React.MouseEvent) => {
        if (!isEdit) return;
        e.preventDefault();
        e.stopPropagation();
        const W = 240;
        const H = 180;
        setCtxMenu({
          x: Math.min(e.clientX, window.innerWidth - W - 8),
                   y: Math.min(e.clientY, window.innerHeight - H - 8),
        });
      };

      const openInBrowser = () => {
        setCtxMenu(null);
        if (url) openUrl(url).catch(console.error);
      };

        const copyBookmarkUrl = async () => {
          setCtxMenu(null);
          try {
            await navigator.clipboard.writeText(url);
          } catch (err) {
            console.error("[bookmark] copy failed:", err);
          }
        };

        const deleteBlock = async () => {
          setCtxMenu(null);
          const ok = await confirmAsync(
            `Delete "${title || hostname || url || "this bookmark"}"?`
          );
          if (!ok) return;
          try {
            props.editor.removeBlocks([props.block.id]);
          } catch (err) {
            console.error("[bookmark] removeBlocks failed:", err);
          }
        };

        const embed = getEmbedInfo(url);
        const canReliablyEmbed = !!embed && embed.reliable;
        // Only render the iframe if the provider is actually reliable. If a
        // note was saved with mode="embed" on a YouTube link, we fall back to
        // the bookmark card instead of showing a broken player.
        const showingEmbed = mode === "embed" && canReliablyEmbed;

        // A card with no details yet (saved as an embed, or the lookup failed) looks them up.
        useEffect(() => {
          if (showingEmbed || !isEdit || !url || image || description) return;
          let cancelled = false;
          fetchEnrichedMetadata(url).then((m) => {
            const found = m.image || m.description || (m.title !== title && m.title !== humanizeUrlTitle(url));
            if (cancelled || !found) return;
            props.editor.updateBlock(props.block.id, {
              props: { title: m.title || title, description: m.description, icon: m.icon, image: m.image, meta: m.meta },
            });
          }).catch((e) => console.warn("[bookmark] lookup failed:", e));
          return () => { cancelled = true; };
        }, [url, showingEmbed, isEdit]);

        let hostname = "";
        try {
          hostname = new URL(url).hostname.replace(/^www\./, "");
        } catch {}

        const setMode = (next: "bookmark" | "embed") => {
          try {
            props.editor.updateBlock(props.block.id, { props: { mode: next } });
          } catch (e) {
            console.error("[bookmark] setMode failed:", e);
            return;
          }
          // if the card ended up selected, move the selection to nearby text
          setTimeout(() => {
            const view = (props.editor as any)._tiptapEditor?.view;
            if (!view) return;
            const { selection, doc, tr } = view.state;
            if (selection.node) {
              const near =
              Selection.findFrom(doc.resolve(selection.to), 1, true) ??
              Selection.findFrom(doc.resolve(selection.from), -1, true);
              if (near) view.dispatch(tr.setSelection(near));
            }
            view.dom.blur();
          }, 0);
        };


        // keeps the editor from selecting the block when a button is pressed
        const stopSelect = (e: React.MouseEvent) => {
          e.preventDefault();
          e.stopPropagation();
        };

        const ctxMenuPortal = ctxMenu
        ? createPortal(
          <div
          ref={ctxMenuRef}
          className="fixed z-[600] bg-[#1e2327] border border-[#2a3136] rounded-md shadow-2xl py-1 w-56"
          style={{ top: ctxMenu.y, left: ctxMenu.x }}
          onMouseDown={(e) => { if (e.button === 2) { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); } }}
          onContextMenu={(e) => e.preventDefault()}
          >
          <div
          className="px-3 pt-1.5 pb-1 text-[10px] uppercase tracking-wider text-gray-500 truncate"
          title={url}
          >
          {title || hostname || "Bookmark"}
          </div>
          <button
          type="button"
          onClick={openInBrowser}
          className="w-full text-left px-3 py-1.5 text-sm text-gray-200 hover:bg-[#2a3136] flex items-center gap-2"
          >
          <ExternalLink size={13} /> <span>Open in browser</span>
          </button>
          <button
          type="button"
          onClick={copyBookmarkUrl}
          className="w-full text-left px-3 py-1.5 text-sm text-gray-200 hover:bg-[#2a3136] flex items-center gap-2"
          >
          <Copy size={13} /> <span>Copy URL</span>
          </button>
          {canReliablyEmbed && (
            <button
            type="button"
            onClick={() => {
              setCtxMenu(null);
              setMode(showingEmbed ? "bookmark" : "embed");
            }}
            className="w-full text-left px-3 py-1.5 text-sm text-gray-200 hover:bg-[#2a3136] flex items-center gap-2 border-t border-[#2a3136]"
            >
            <PlayIcon size={13} />
            <span>{showingEmbed ? "Show as bookmark" : "Embed"}</span>
            </button>
          )}
          <button
          type="button"
          onClick={deleteBlock}
          className="w-full text-left px-3 py-1.5 text-sm text-red-400 hover:bg-[#2a3136] flex items-center gap-2 border-t border-[#2a3136]"
          >
          <Trash2 size={13} /> <span>Delete bookmark</span>
          </button>
          </div>,
          document.body
        )
        : null;

        const openExternal = (e: React.MouseEvent) => {
          e.preventDefault();
          e.stopPropagation();
          if (url) openUrl(url).catch(console.error);
        };

          // ---------- EMBED MODE ----------
          if (showingEmbed && embed) {
            const accent = embed.label.toLowerCase().includes("youtube") ? "#ff0033" : "#8b5cf6";
            const bodyStyle: React.CSSProperties = embed.height
            ? { height: `${embed.height}px` }
            : { aspectRatio: `${embed.aspectRatio}` };

            return (
              <>
              <div
              className="my-2 w-full"
              contentEditable={false}
              onMouseDown={(e) => { if (e.button === 2) { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); } }}
              onContextMenu={handleContextMenu}
              >
              <div className="rounded-md overflow-hidden border border-[#2a3136] bg-[#0f1315] group">
              <div
              className="flex items-center gap-2 px-2.5 py-1.5 bg-[#161a1d] border-b border-[#2a3136]"
              style={{ backgroundImage: `linear-gradient(to right, ${accent}26, transparent 60%)` }}
              >
              {icon && !iconError && (
                <img
                src={icon}
                alt=""
                className="w-3.5 h-3.5 rounded-sm flex-shrink-0"
                onError={() => setIconError(true)}
                />
              )}
              <span className="text-xs text-gray-300 truncate flex-1 min-w-0">
              {title || hostname || url}
              </span>
              <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setMode("bookmark");
              }}
              className="opacity-0 group-hover:opacity-100 text-gray-500 hover:text-gray-200 p-0.5 transition-opacity"
              title="Show as bookmark card"
              onMouseDown={stopSelect}
              >
              <BookmarkIcon size={12} />
              </button>
              <button
              onClick={openExternal}
              className="opacity-0 group-hover:opacity-100 text-gray-500 hover:text-gray-200 p-0.5 transition-opacity"
              title="Open in browser"
              >
              <ExternalLink size={12} />
              </button>
              <span
              className="flex-shrink-0 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] uppercase tracking-wider font-semibold"
              style={{
                backgroundColor: `${accent}22`,
                color: accent,
                border: `1px solid ${accent}55`,
              }}
              >
              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: accent }} />
              {embed.label}
              </span>
              </div>

              <div className="w-full bg-black" style={bodyStyle}>
              <iframe
              src={embed.src}
              className="w-full h-full border-0 block"
              allow={embed.allow}
              allowFullScreen
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              />
              </div>
              </div>
              </div>
              {ctxMenuPortal}
              {modal}
              </>
            );
          }

          // ---------- BOOKMARK MODE ----------
          return (
            <>
            <div
            className="my-2 w-full flex group relative"
            contentEditable={false}
            onMouseDown={(e) => { if (e.button === 2) { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); } }}
            onContextMenu={handleContextMenu}
            >
            <div
            onClick={openExternal}
            className="flex-1 flex border border-[#2a3136] rounded-md overflow-hidden bg-[#161a1d] hover:bg-[#1a1e21] cursor-pointer transition-colors"
            title={url}
            >
            <div className="flex-1 p-3 min-w-0 flex flex-col justify-center">
            <div className="text-sm text-gray-100 font-medium truncate">
            {title || url || "Untitled link"}
            </div>
            {meta && (
              <div className="text-[11px] text-gray-500 mt-0.5 tabular-nums">
              {meta}
              </div>
            )}
            {description && (
              <div className="text-xs text-gray-400 mt-1 leading-relaxed line-clamp-3">
              {description}
              </div>
            )}
            <div className="flex items-center gap-1.5 mt-2 text-[11px] text-gray-500 min-w-0">
            {icon && !iconError && (
              <img
              src={icon}
              alt=""
              className="w-3.5 h-3.5 rounded-sm flex-shrink-0"
              onError={() => setIconError(true)}
              />
            )}
            <span className="truncate">{hostname || url}</span>
            </div>
            </div>

            {image && !imageError && (
              <div className="w-40 flex-shrink-0 bg-[#0f1315]">
              <img
              src={image}
              alt=""
              className="w-full h-full object-cover"
              style={{ margin: 0 }}
              onError={() => setImageError(true)}
              />
              </div>
            )}
            </div>

            {canReliablyEmbed && (
              <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setMode("embed");
              }}
              className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 px-2 py-1 rounded-md bg-[#1e2327] border border-[#2a3136] text-gray-400 hover:text-gray-100 transition-all flex items-center gap-1 text-[11px]"
              title={`Embed with ${embed?.label}`}
              onMouseDown={stopSelect}
              >
              <PlayIcon size={11} />
              <span>Embed</span>
              </button>
            )}
            </div>
            {ctxMenuPortal}
            {modal}
            </>
          );
    },
  }
);
