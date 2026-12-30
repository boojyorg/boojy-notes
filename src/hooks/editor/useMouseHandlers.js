import { useCallback } from "react";
import {
  caretIntoTextRoot,
  selectionIntoTextRoots,
  findNearestBlock,
  isEditableBlock,
  placeCaret,
} from "../../utils/domHelpers";

export function useMouseHandlers({
  noteDataRef,
  activeNoteRef,
  blockRefs,
  editorRef,
  mouseIsDown,
  getBlock,
}) {
  // The rescues below run a frame after the click or focus, and place the
  // caret in the nearest block when the selection landed outside any. By
  // then the click may have opened something that took focus (a tag click
  // opens the search palette), and placing a caret would pull focus straight
  // back into the editor. Focus that has moved to another control is never taken back.
  const focusLeftEditor = () => {
    const active = document.activeElement;
    const editor = editorRef?.current;
    return !!active && active !== document.body && !!editor && !editor.contains(active);
  };

  // A triple-click selects the block the pointer is on, by the app's own hand.
  // Chromium's paragraph granularity ends the selection at the start of the
  // *next* block, and when that block is a list row it lands on the row's
  // non-editable, user-select:none marker (the number, the checkbox), which
  // Chromium's user-select adjustment answers by collapsing the whole
  // selection. Selecting the text root's own contents gives one answer for every block
  // and stops the selection at the row's end instead of the next block's start.
  //
  // A field of its own (a table cell, a callout's title or body) is its own
  // text: the triple-click selects its contents, never the block around it,
  // whose frame is not editable and cannot hold a selection. A native field keeps its own.
  const selectClickedBlock = (e) => {
    if (e?.detail !== 3 || !e.target?.closest) return false;
    if (e.target.closest("textarea, input")) return false;
    const host = e.target.closest('[contenteditable="true"]');
    const editor = editorRef?.current;
    const root = host && host !== editor ? host : getBlock(e.target)?.el;
    if (!root?.isConnected || !root.contains(e.target)) return false;
    const range = document.createRange();
    range.selectNodeContents(root);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  };

  const handleEditorMouseUp = useCallback((e) => {
    const currentNote = activeNoteRef.current;
    mouseIsDown.current = false;
    // An embed's copy is read-only: a press in it keeps its own selection
    // (text to copy) or picks it (EmbedBlock), never a rescued caret.
    if (e?.target?.closest?.("[data-embed]")) return;
    if (selectClickedBlock(e)) return;
    // A press on a wikilink follows it, and a heading link lets the caret go
    // on purpose: a rescue would put one back and scroll the note to it.
    if (e?.target?.closest?.(".wikilink")) return;
    const onBox = !!e?.target?.closest?.(".checkbox-hit");
    requestAnimationFrame(() => {
      if (focusLeftEditor()) return;
      // The phone's tap on a to-do's box leaves the note unfocused while reading
      // (useHoldToGrab): a caret placed now would focus it and open the keyboard.
      if (onBox && !editorRef.current?.contains(document.activeElement)) return;
      const sel = window.getSelection();
      const blocks = noteDataRef.current[currentNote]?.content?.blocks;
      if (sel.rangeCount && !sel.getRangeAt(0).collapsed) {
        // A drag that ended beside a marker ends in the text instead.
        if (blocks) selectionIntoTextRoots(editorRef.current, blocks, blockRefs.current);
        return;
      }
      if (sel.rangeCount) {
        const info = getBlock(sel.anchorNode);
        if (info) {
          // In a block's row is not in its text: a click by a list marker
          // leaves the caret beside the dot, where typing reaches no file.
          if (blocks) caretIntoTextRoot(editorRef.current, blocks, blockRefs.current);
          return;
        }
      }
      if (!blocks || blocks.length === 0) return;
      if (sel.rangeCount) {
        const target = findNearestBlock(sel, blocks, blockRefs.current);
        if (target) {
          const el = blockRefs.current[target.blockId];
          if (el?.isConnected) {
            placeCaret(el, (blocks[target.blockIndex].text || "").length);
            return;
          }
        }
      }
      const first = blocks.find((b) => isEditableBlock(b));
      if (!first) return;
      const el = blockRefs.current[first.id];
      if (el?.isConnected) placeCaret(el, 0);
    });
    // Deps deliberately not exhaustive: all deps are stable refs
  }, []);

  const handleEditorMouseDown = useCallback(() => {
    mouseIsDown.current = true;
    // Deps deliberately not exhaustive: mouseIsDown is a stable ref
  }, []);

  // A press another surface took whole (the box drag) ends its own release,
  // which neither mouse-up handler hears: it lets the button go here.
  const releaseMouse = useCallback(() => {
    mouseIsDown.current = false;
    // Deps deliberately not exhaustive: mouseIsDown is a stable ref
  }, []);

  const handleEditorFocus = useCallback(() => {
    const currentNote = activeNoteRef.current;
    if (mouseIsDown.current) return;
    requestAnimationFrame(() => {
      // A focus already taken back (the phone's hold, its keyboard down) has
      // no caret to rescue: placing one would scroll the note to its top.
      if (!editorRef.current?.contains(document.activeElement)) return;
      const sel = window.getSelection();
      if (sel.rangeCount) {
        const info = getBlock(sel.anchorNode);
        if (info) return;
      }
      const blocks = noteDataRef.current[currentNote]?.content?.blocks;
      if (!blocks || blocks.length === 0) return;
      const first = blocks.find((b) => isEditableBlock(b));
      if (!first) return;
      const el = blockRefs.current[first.id];
      if (el?.isConnected) placeCaret(el, 0);
    });
    // Deps deliberately not exhaustive: all deps are stable refs
  }, []);

  return { handleEditorMouseUp, handleEditorMouseDown, handleEditorFocus, releaseMouse };
}
