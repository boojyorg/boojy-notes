import { useEffect, useLayoutEffect } from "react";
import {
  caretIntoTextRoot,
  selectionIntoTextRoots,
  caretOutOfLinkEnd,
  caretOutOfLinkStart,
  caretOutOfTagEnd,
  cleanOrphanNodes,
  cssZoom,
  getBlockFromNode,
  ownedField,
  placeCaret,
  showSpaceBeforeCaret,
} from "../utils/domHelpers";
import { inlineFieldFor } from "../utils/inlineFormatCommands";
import { TAG_CHAR_RE } from "../utils/tags";

/** How long a keyboard selection must rest before the toolbar shows over it. */
export const TOOLBAR_REST_MS = 300;

/**
 * Editor focus/caret UX. Three effects, no return value:
 *   1. selectionchange / mouseup → position the floating formatting toolbar over a
 *      finished selection (mouse-up for a pointer selection, a short rest for a
 *      keyboard one); clears it at once when the selection collapses or leaves the editor.
 *   2. beforeinput → a caret Chromium left at the end of a link's text (End, a click,
 *      ArrowRight) is moved onto the anchor after the link before the text lands, so
 *      typing continues as prose rather than rewriting the link's alias; one left at the
 *      start of a link's text (Home on a block that opens with a link) is moved onto the
 *      anchor before it, the same way. A space or punctuation typed at the end of a
 *      `#tag` leaves its pill the same way (a letter stays: the tag is growing). A caret
 *      resting in a list row beside its marker, outside the text, is put into the text. Only
 *      insertions outside an IME composition; caret movement and deletion are never touched.
 *   3. a layout effect that, when a focus target is queued (focusBlockId/focusCursorPos),
 *      places the caret in that block, re-asserts it after the next frame if the DOM
 *      moved, and scrolls the block into view if it landed near the bottom. A block
 *      with no text root (a code block, callout or table) has its own first field
 *      focused instead (`ownedField`), so the block the slash menu made owns the
 *      next keystroke.
 *
 * The layout effect intentionally has no dependency array (runs every render).
 */
export function useEditorFocusUX({
  activeNote,
  editorRef,
  editorScrollRef,
  blockRefs,
  focusBlockId,
  focusCursorPos,
  noteDataRef,
  setToolbarState,
  mouseIsDown,
}) {
  // Selection change → floating toolbar, once the selection is finished. A
  // pointer selection shows on mouse-up: measured on every change, the toolbar
  // would slide about under the pointer. A keyboard selection (Shift+Arrow, Cmd+A) has no
  // "up", so it shows after TOOLBAR_REST_MS with no further change. Hiding is
  // immediate either way: a collapsed selection, or one outside the editor,
  // clears it at once so it never lingers over typing.
  useEffect(() => {
    const measure = () => {
      const sel = window.getSelection();
      if (!sel.rangeCount || sel.isCollapsed) return null;
      if (!editorRef.current) return null;
      const range = sel.getRangeAt(0);
      const startBlock =
        range.startContainer.nodeType === Node.TEXT_NODE
          ? range.startContainer.parentElement
          : range.startContainer;
      if (!editorRef.current.contains(startBlock)) return null;
      const rect = range.getBoundingClientRect();
      const editorRect = editorRef.current.getBoundingClientRect();
      let el = startBlock;
      while (el && el !== editorRef.current) {
        if (el.dataset?.blockId) break;
        el = el.parentElement;
      }
      if (!el || el === editorRef.current) return null;
      // Where the strip may show at all. A text block: always. A block that
      // owns its fields: only inside a field that holds inline Markdown (a
      // table cell, a callout's body), and only while both ends of the
      // selection are in that one field, because a format cannot be applied
      // to a range that leaves it. A callout's title, a code block's body and
      // a selection across two cells therefore show nothing, rather than six
      // glyphs that would do nothing.
      const field = inlineFieldFor(range.startContainer, editorRef.current);
      if (field !== inlineFieldFor(range.endContainer, editorRef.current)) return null;
      if (!field && el.getAttribute("contenteditable") === "false") return null;
      // The distance from the editor's corner to the selection, in the
      // column's own pixels: both rects are already multiplied by the UI
      // scale (CSS zoom on <html>) and a top/left written inside it is
      // multiplied again, so the measurement is divided by the zoom before it
      // becomes a style, as every measured placement is (domHelpers). The
      // 44px lift above the selection is a style already.
      const zoom = cssZoom(editorRef.current);
      return {
        top: (rect.top - editorRect.top) / zoom - 44,
        left: (rect.left - editorRect.left + rect.width / 2) / zoom,
        // In a field the strip is the formats a field can carry, Link apart.
        field: !!field,
      };
    };
    let timer = null;
    // Whether the toolbar is on screen. Once shown it holds its position until
    // it hides: it is a control strip the pointer is heading for, not a label
    // of the selection. Re-measured on every change, a pressed Bold (wider
    // glyphs) would shift the selection's centre and slide the strip under
    // the pointer; a selection extended by
    // keyboard stays under the strip placed over where it began.
    let shown = false;
    const cancel = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const hide = () => {
      cancel();
      shown = false;
      setToolbarState(null);
    };
    const show = () => {
      cancel();
      const next = measure();
      shown = !!next;
      setToolbarState(next);
    };
    const onSelChange = () => {
      // Nothing to show (collapsed, outside the editor): hide at once.
      if (!measure()) {
        hide();
        return;
      }
      if (shown) return;
      cancel();
      // The button is down: the selection is still being made. Mouse-up shows it.
      if (mouseIsDown?.current) return;
      timer = setTimeout(show, TOOLBAR_REST_MS);
    };
    const onMouseUp = (e) => {
      // A drag that ends outside the editor never reaches the editor's own
      // mouse-up handler, so the flag is cleared here as well.
      if (mouseIsDown) mouseIsDown.current = false;
      // A click on the toolbar itself is a format being applied; applyFormat
      // decides what the toolbar does next, not this listener.
      if (e.target?.closest?.('[role="toolbar"]')) return;
      if (shown) return;
      show();
    };
    document.addEventListener("selectionchange", onSelChange);
    document.addEventListener("mouseup", onMouseUp);
    return () => {
      cancel();
      document.removeEventListener("selectionchange", onSelChange);
      document.removeEventListener("mouseup", onMouseUp);
    };
  }, [activeNote]);

  // Typing at the end of a link: move the caret outside first. A native
  // listener, because React's onBeforeInput is synthesised from other events
  // and can fire after the insertion has already happened.
  useEffect(() => {
    const onBeforeInput = (e) => {
      if (e.isComposing || e.defaultPrevented) return;
      const root = editorRef.current;
      // No editor on screen: the Markdown view's field is typing.
      if (!root) return;
      // A selection ending beside a list marker (a keyboard or script made
      // one the mouse-up never saw): its ends go into the text, and the edit
      // is made there, where the input that follows can read it.
      const kind = e.inputType ?? "";
      if (
        (kind.startsWith("delete") || kind === "insertText") &&
        root.contains(e.target) &&
        selectionIntoTextRoots(
          root,
          noteDataRef.current[activeNote]?.content?.blocks ?? [],
          blockRefs.current,
        )
      ) {
        e.preventDefault();
        if (kind === "insertText") document.execCommand("insertText", false, e.data ?? "");
        else document.execCommand("delete");
        return;
      }
      if (!kind.startsWith("insert")) return;
      // A caret beside a list marker, outside the item's text, types into
      // nothing the file will hold: put it in the text first.
      const blocks = noteDataRef.current[activeNote]?.content?.blocks;
      if (blocks) caretIntoTextRoot(root, blocks, blockRefs.current);
      if (caretOutOfLinkEnd(root) || caretOutOfLinkStart(root)) return;
      // A character that cannot continue a tag leaves its pill (a letter grows it).
      if (e.inputType === "insertText" && e.data && !TAG_CHAR_RE.test(e.data))
        caretOutOfTagEnd(root);
    };
    document.addEventListener("beforeinput", onBeforeInput);
    return () => document.removeEventListener("beforeinput", onBeforeInput);
    // Deps deliberately not exhaustive: blockRefs and noteDataRef are stable refs
  }, [editorRef, activeNote]);

  // Focus block layout effect
  useLayoutEffect(() => {
    if (focusBlockId.current) {
      cleanOrphanNodes(editorRef.current);
      const targetId = focusBlockId.current;
      const targetPos = focusCursorPos.current ?? 0;
      focusBlockId.current = null;
      focusCursorPos.current = null;
      // A block whose fields are its own (a code block, a callout, a table)
      // takes focus in its first field; a text block takes the caret at the
      // offset. The field is asked first because a table's root is in the
      // ref map too, for the gutter grip, and a caret placed on that root
      // lands nowhere.
      const focusTarget = () => {
        const field = ownedField(editorRef.current, targetId);
        if (field) {
          field.focus();
          return;
        }
        const el = blockRefs.current[targetId];
        // The block may have just mounted, its line-end space hidden by HTML
        // (the switch to a conflict copy): show it, or the next letter takes
        // its place.
        if (el && placeCaret(el, targetPos)) showSpaceBeforeCaret(el);
      };
      focusTarget();
      requestAnimationFrame(() => {
        const sel = window.getSelection();
        const blocks = noteDataRef.current[activeNote]?.content?.blocks;
        if (
          sel.rangeCount &&
          getBlockFromNode(sel.anchorNode, editorRef.current, blocks, blockRefs.current)
        )
          return;
        focusTarget();
      });
      setTimeout(() => {
        const scrollEl = editorScrollRef.current;
        if (!scrollEl) return;
        const blockEl = blockRefs.current[targetId] ?? ownedField(editorRef.current, targetId);
        if (!blockEl) return;
        const blockRect = blockEl.getBoundingClientRect();
        const scrollRect = scrollEl.getBoundingClientRect();
        if (blockRect.bottom === 0) return;
        const threshold = scrollRect.top + scrollRect.height * 0.8;
        if (blockRect.bottom > threshold) {
          const overshoot = blockRect.bottom - threshold;
          scrollEl.scrollBy({ top: overshoot + 40, behavior: "smooth" });
        }
      }, 50);
    }
  });
}
