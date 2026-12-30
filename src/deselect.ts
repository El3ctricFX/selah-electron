// Clicking away from a selected picture, embed or card (or pressing Escape) deselects it.
const KEEP = "button, input, textarea, select, a, [role=menu], [role=dialog], .fixed, .bn-toolbar, .bn-side-menu, .mantine-Popover-dropdown, .mantine-Menu-dropdown";

function deselect(target: Element | null) {
  document.querySelectorAll<any>(".ProseMirror").forEach((dom) => {
    const editor = dom.editor; // tiptap puts itself on its element
    const selection = editor?.state.selection;
    if (!selection?.node) return; // only whole-block selections; text is left alone
    if (target) {
      // Clicks on a block's own content belong to the editor. Its empty margins count as "away".
      const content = target.closest(".bn-block-content");
      if (content && content !== target && dom.contains(content)) return;
    }
    const { doc, tr } = editor.state;
    const Selection = selection.constructor;
    let next = Selection.findFrom(doc.resolve(selection.to), 1, true) ?? Selection.findFrom(doc.resolve(selection.from), -1, true);
    if (!next) {
      // The note is only this block, so add an empty line for the cursor to go to.
      const after = doc.resolve(selection.to).after();
      tr.insert(after, editor.state.schema.nodes.blockContainer.createAndFill());
      next = Selection.findFrom(tr.doc.resolve(after), 1, true);
    }
    if (next) editor.view.dispatch(tr.setSelection(next));
    dom.blur();
  });
}

document.addEventListener("mousedown", (e) => {
  const target = e.target as Element;
  if (e.button === 0 && !target.closest(KEEP)) deselect(target);
}, true);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") deselect(null);
});
