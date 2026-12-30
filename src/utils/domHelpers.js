import { isMac } from "./platform";

// Pure DOM utility functions for the block editor.

/**
 * Walk up DOM from a node to find the nearest ancestor with [data-block-id].
 * @param {Node} node - Starting DOM node
 * @param {HTMLElement} editorEl - The editor container element
 * @param {Array} blocks - Current blocks array
 * @param {Object} blockRefs - Map of blockId → DOM element
 * @returns {{ el, blockIndex, blockId } | null}
 */
export function getBlockFromNode(node, editorEl, blocks, blockRefs) {
  let el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  while (el && el !== editorEl) {
    if (el.dataset?.blockId) {
      const blockId = el.dataset.blockId;
      if (!blocks) return null;
      const blockIndex = blocks.findIndex((b) => b.id === blockId);
      if (blockIndex === -1) return null;
      return { el: blockRefs[blockId], blockIndex, blockId };
    }
    el = el.parentElement;
  }
  return null;
}

/**
 * The field that owns `node`'s text when it is not the editor's own block
 * text: a table cell, a callout's title or body (each its own
 * `contenteditable`). Such a field commits itself on `input`; read back as
 * the whole block, its text would be written wrong or not at all.
 * @param {Node} node
 * @returns {HTMLElement | null}
 */
export function ownFieldOf(node) {
  const at = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  const field = at?.closest?.('[contenteditable="true"]');
  return field && !field.hasAttribute("data-editor") ? field : null;
}

/**
 * Remove child nodes from editor that don't have a data-block-id attribute.
 */
export function cleanOrphanNodes(editorEl) {
  if (!editorEl) return;
  for (const child of Array.from(editorEl.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE && child.dataset?.blockId) continue;
    editorEl.removeChild(child);
  }
}

/**
 * Find the nearest block to the current cursor position.
 */
export function findNearestBlock(sel, blocks, blockRefs) {
  if (!blocks || blocks.length === 0) return null;
  const range = sel.getRangeAt(0);
  const cursorRect = range.getBoundingClientRect();
  if (cursorRect.top === 0 && cursorRect.bottom === 0) {
    const lastIdx = blocks.length - 1;
    return { blockIndex: lastIdx, blockId: blocks[lastIdx].id };
  }
  let closestIdx = blocks.length - 1;
  let closestDist = Infinity;
  for (let i = 0; i < blocks.length; i++) {
    // Only a block that can hold a caret is a landing spot; a divider is in the
    // ref map for the gutter grip, not for the caret.
    if (!isEditableBlock(blocks[i])) continue;
    const el = blockRefs[blocks[i].id];
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    const blockCenter = (rect.top + rect.bottom) / 2;
    const dist = Math.abs(cursorRect.top - blockCenter);
    if (dist < closestDist) {
      closestDist = dist;
      closestIdx = i;
    }
  }
  return { blockIndex: closestIdx, blockId: blocks[closestIdx].id };
}

/**
 * What a single-line contentEditable field (the note title) says. An emptied
 * field keeps a `<br>` for the caret, which `innerText` reads as "\n"; taken
 * literally that became a title of "\n" and a file called `_.md`. Trailing
 * line breaks are the field's, not the title's. Falls back to `textContent`
 * where `innerText` is not implemented (jsdom).
 */
export function titleFieldText(el) {
  const raw = typeof el.innerText === "string" ? el.innerText : (el.textContent ?? "");
  return raw.replace(/\n+$/, "");
}

/**
 * An inline formula (`$x^2$`): one sealed element holding its source on
 * `data-math`, whatever KaTeX draws inside it. The caret arithmetic counts it
 * as one character and never looks inside.
 */
export const INLINE_MATH_CLASS = "inline-math";
/** Whether `node` is an inline formula's element. */
export const isMathAtom = (node) =>
  node?.nodeType === Node.ELEMENT_NODE && node.classList.contains(INLINE_MATH_CLASS);
/**
 * A backslash escape (`\*`): one sealed element showing the symbol alone,
 * read back with its backslash (`nodeToMarkdown`). A formula's caret rules,
 * none of its panel.
 */
export const ESCAPE_CLASS = "md-escape";
/** Whether `node` is a sealed inline element: a formula, an escape or a footnote reference, one character each. */
export const isSealedAtom = (node) =>
  node?.nodeType === Node.ELEMENT_NODE &&
  (node.classList.contains(INLINE_MATH_CLASS) ||
    node.classList.contains(ESCAPE_CLASS) ||
    node.classList.contains(FOOTNOTE_ATOM_CLASS));
/** A footnote reference (`utils/footnotes` FOOTNOTE_REF_CLASS): sealed, its number drawn over it. */
const FOOTNOTE_ATOM_CLASS = "md-fn-ref";
const SEALED_SELECTOR = `.${INLINE_MATH_CLASS}, .${ESCAPE_CLASS}, .${FOOTNOTE_ATOM_CLASS}`;
/**
 * A TreeWalker filter that leaves out what a sealed element holds: Find and
 * the search tint read the text, a formula's text is its source, not KaTeX's
 * glyphs, and an escape's symbol is not text Replace may edit (its backslash
 * would be left on whatever replaced it).
 */
export const outsideAtoms = {
  acceptNode: (node) =>
    node.parentElement?.closest(SEALED_SELECTOR)
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT,
};
/** Whether `node` sits inside a sealed element, where nothing is a character of the text. */
const inAtom = (node) => !!node.parentElement?.closest(SEALED_SELECTOR);

/**
 * The caret anchor: a `<span class="caret-anchor">` holding one zero-width
 * space, placed just after a link (or a completed tag) for the caret to rest
 * on. Chromium canonicalises a caret at the edge of an inline element to
 * *inside* it, so text typed after a rendered `[[wikilink]]` or `<a>` went into
 * the link and rewrote its alias; a boundary between a link and a following
 * text node is canonicalised the same way. A zero-width space is the one
 * anchor Chromium honours, and the element around it is what tells the
 * scaffolding from note text: a file's own U+200B is content and is kept,
 * the anchor's is dropped by the DOM→Markdown walker and the sanitiser,
 * ignored by the caret arithmetic here, and wiped by the next repaint from
 * state. Text typed on the anchor lands inside the span, which the walkers
 * read as prose.
 */
export const CARET_ANCHOR = "\u200B";
export const CARET_ANCHOR_CLASS = "caret-anchor";
const ANCHOR_RE = /\u200B/g;
const LINK_SELECTOR = "a, .wikilink";

/** A fresh anchor element, its zero-width space inside. */
export function makeCaretAnchor() {
  const span = document.createElement("span");
  span.className = CARET_ANCHOR_CLASS;
  span.appendChild(document.createTextNode(CARET_ANCHOR));
  return span;
}

/** Whether `node` is a caret anchor element. */
const isCaretAnchor = (node) =>
  node?.nodeType === Node.ELEMENT_NODE && node.classList.contains(CARET_ANCHOR_CLASS);

/** Whether `textNode` sits inside a caret anchor, where its U+200B is scaffolding. */
const inAnchor = (textNode) => !!textNode.parentElement?.closest(`.${CARET_ANCHOR_CLASS}`);

/** A text node's characters as the block's text counts them. */
const visibleText = (textNode) =>
  inAnchor(textNode) ? textNode.data.replace(ANCHOR_RE, "") : textNode.data;

/**
 * A link's own text: what `[text](url)` holds between the brackets, the
 * decorative ↗ icon left out. A ↗ typed into the text is text.
 */
export function linkText(link) {
  let s = "";
  for (const n of link.childNodes)
    if (!(n.nodeType === Node.ELEMENT_NODE && n.classList.contains("external-link-icon")))
      s += n.textContent;
  return s;
}

const isIcon = (textNode) => textNode.parentElement?.classList?.contains("external-link-icon");

/**
 * A block's final <br> is Chromium's way of keeping an empty last line
 * visible (or an artifact after a delete); it stands for no character. Every
 * other <br> is a soft break and counts as the "\n" in the block's text.
 */
const isTrailingBr = (br, el) => br === el.lastChild;

const isBr = (node) => node.nodeType === Node.ELEMENT_NODE && node.nodeName === "BR";

/**
 * How many caret positions a block holds: its text (icons and caret anchors
 * aside) plus one per soft-break <br>. This is the length of the block's
 * Markdown text, which is what the caret arithmetic is measured in.
 */
export function caretLength(el) {
  if (!el) return 0;
  let n = 0;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node;
  while ((node = walker.nextNode())) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!isIcon(node) && !inAtom(node)) n += visibleText(node).length;
    } else if ((isBr(node) && !isTrailingBr(node, el)) || isSealedAtom(node)) {
      n++;
    }
  }
  return n;
}

/**
 * A repaint puts a line's text back as plain spaces, and HTML hides a plain
 * space at the end of a line: the caret then sits after nothing, and the next
 * keystroke joins the word before it (`w01w02`). Chromium types that space as
 * U+00A0 so it shows. After a repaint, the one space just before the caret,
 * at the end of its line, is put back the way Chromium typed it; nothing
 * else is touched, so no line holds a character typing could not have put
 * there. The read-back turns it into the plain space it is
 * (`settleTypedSpaces`). Returns whether it changed the line.
 */
export function showSpaceBeforeCaret(el) {
  const sel = window.getSelection();
  if (!sel?.isCollapsed || !el.contains(sel.anchorNode)) return false;
  const node = sel.anchorNode;
  const offset = sel.anchorOffset;
  if (node.nodeType !== Node.TEXT_NODE || node.data[offset - 1] !== " ") return false;
  if (offset < node.data.length) return false;
  // The line ends here: nothing but a line break, or the block's end, follows.
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  walker.currentNode = node;
  let next;
  while ((next = walker.nextNode())) {
    if (isBr(next)) break;
    if (next.nodeType === Node.TEXT_NODE && next.data !== "" && !inAnchor(next)) return false;
  }
  node.data = `${node.data.slice(0, offset - 1)}\u00a0`;
  sel.collapse(node, offset);
  return true;
}

/** The link (`<a>` or wikilink span) inside `el` that `node` sits in, if any. */
function enclosingLink(node, el) {
  const link = (node.nodeType === Node.TEXT_NODE ? node.parentElement : node)?.closest(
    LINK_SELECTOR,
  );
  return link && link !== el && el.contains(link) ? link : null;
}

/** Whether `textNode` is the last real text (icons aside) inside `link`. */
function isLastTextIn(link, textNode) {
  const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
  let last = null;
  let n;
  while ((n = walker.nextNode())) if (!isIcon(n)) last = n;
  return last === textNode;
}

/** Whether `textNode` is the first real text (icons aside) inside `link`. */
function isFirstTextIn(link, textNode) {
  const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) if (!isIcon(n)) return n === textNode;
  return false;
}

/**
 * The link a caret at offset 0 of `el` would land inside: the one holding
 * the block's first character. An empty anchor before it is scaffolding and
 * does not count; text typed on one does, and is prose outside any link.
 */
function leadingLink(el) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    if (isIcon(n) || (inAnchor(n) && visibleText(n).length === 0)) continue;
    return enclosingLink(n, el);
  }
  return null;
}

/**
 * Move `range` to just after `link`, on a caret anchor: reusing one already
 * there, else inserting one. A caret placed here stays outside the link.
 */
function anchorAfterLink(range, link) {
  let anchor = link.nextSibling;
  if (!isCaretAnchor(anchor)) {
    anchor = makeCaretAnchor();
    link.after(anchor);
  }
  range.setStart(anchorSpace(anchor), 1);
}

/**
 * The mirror at the link's start: move `range` to just before `link`, on a
 * caret anchor. Chromium canonicalises a caret at offset 0 of a block's
 * first text node to inside the link that holds it, where a typed character
 * became the alias's first; after the anchor's zero-width space it stays put.
 */
function anchorBeforeLink(range, link) {
  let anchor = link.previousSibling;
  if (!isCaretAnchor(anchor)) {
    anchor = makeCaretAnchor();
    link.before(anchor);
  }
  range.setStart(anchorSpace(anchor), 1);
}

/** The anchor's zero-width-space text node, put back if it was deleted out from under the span. */
function anchorSpace(anchor) {
  let text = anchor.firstChild;
  if (text?.nodeType !== Node.TEXT_NODE || !text.data.startsWith(CARET_ANCHOR)) {
    text = document.createTextNode(CARET_ANCHOR);
    anchor.prepend(text);
  }
  return text;
}

/** Raw index in an anchor's `data` of the `visible`-th character, its U+200B not counted. */
function rawIndex(data, visible) {
  let seen = 0;
  for (let i = 0; i < data.length; i++) {
    if (seen === visible) return i;
    if (data[i] !== CARET_ANCHOR) seen++;
  }
  return data.length;
}

/**
 * Character offset of the caret inside `el`, counted the way `placeCaret`
 * counts (text nodes in document order, decorative link icons and caret
 * anchors skipped), or -1 when the selection is collapsed somewhere else or
 * absent. `placeCaret(el, getCaretOffset(el))` is the identity, which is what
 * lets a block repaint its innerHTML without losing the caret.
 */
export function getCaretOffset(el) {
  if (!el) return -1;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return -1;
  return caretOffsetAt(el, sel.anchorNode, sel.anchorOffset);
}

/** `getCaretOffset` for any point (`node`, `offset`) inside `el`, not just the caret. */
export function caretOffsetAt(el, node, offset) {
  if (!el || !node || !el.contains(node)) return -1;
  try {
    const range = document.createRange();
    range.setStart(el, 0);
    range.setEnd(node, offset);
    let pos = range.toString().length;
    // placeCaret never counts the ↗ inside external links; neither do we.
    for (const icon of el.querySelectorAll(".external-link-icon")) {
      if (range.intersectsNode(icon)) pos -= icon.textContent.length;
    }
    // Nor an anchor's zero-width space that lies before the caret.
    for (const anchor of el.querySelectorAll(`.${CARET_ANCHOR_CLASS}`)) {
      for (const text of anchor.childNodes) {
        if (text.nodeType !== Node.TEXT_NODE) continue;
        for (let i = 0; i < text.data.length; i++) {
          if (text.data[i] === CARET_ANCHOR && range.comparePoint(text, i + 1) <= 0) pos--;
        }
      }
    }
    // A sealed element before the caret is one character, whatever it draws.
    for (const atom of el.querySelectorAll(SEALED_SELECTOR)) {
      if (range.comparePoint(atom, atom.childNodes.length) === 0)
        pos += 1 - atom.textContent.length;
    }
    // A soft-break <br> before the caret is one character of the text.
    for (const br of el.querySelectorAll("br")) {
      if (!isTrailingBr(br, el) && range.comparePoint(br, 0) <= 0) pos++;
    }
    return Math.max(0, pos);
  } catch {
    return -1;
  }
}

/**
 * Place cursor at character offset inside a contentEditable element.
 * IMPORTANT: This must be a pure selection operation — no DOM mutations
 * except adding a text node for caret anchoring (empty at the start of an
 * empty element, a CARET_ANCHOR after a link).
 *
 * A position at the very end of a link's text is placed just *after* the
 * link, on an anchor, so that typing there continues as prose; offset 0 of a
 * block that begins with a link is placed just *before* it, the same way.
 * Other inline formatting (bold, italic) keeps the browser's own behaviour:
 * typing at the end of bold text extends the bold, as in every editor.
 */
export function placeCaret(el, pos = 0, { reveal = true } = {}) {
  if (!el?.isConnected) return false;
  let ancestor = el.parentElement;
  while (ancestor && ancestor.contentEditable !== "true") ancestor = ancestor.parentElement;
  // The editor root is one contentEditable spanning the whole note, so taking
  // focus back from a block's own field (a code textarea, a table cell)
  // would scroll the note to the root's top. Take the focus without the scroll, then bring the block the caret is in
  // into view by the least the scroller must move.
  const takesFocus = !!ancestor && document.activeElement !== ancestor;
  if (ancestor) ancestor.focus({ preventScroll: true });
  const range = caretRangeAt(el, pos);
  if (!range) return false;
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  // `reveal: false` keeps the view exactly: Back's caret, whose line is on screen already.
  if (takesFocus && reveal) el.scrollIntoView?.({ block: "nearest" });
  return true;
}

/**
 * A list row, a task and a numbered item are a row around two children: the
 * marker (`contentEditable=false`) and the text root. The row is inside the
 * editor's one contentEditable, so Chromium will rest a caret in the row
 * itself, beside the marker (ArrowLeft from the item's start, a click by the
 * dot), and a character typed there is a text node of the row: drawn beside
 * the dot, never read by the walkers, gone from the file. A
 * caret in a text block's row but outside its root is moved into the root, to
 * its start when it sat before it and its end when after. Returns whether it
 * moved.
 */
export function caretIntoTextRoot(editorEl, blocks, blockRefs) {
  const sel = window.getSelection();
  if (!sel?.rangeCount || !sel.isCollapsed) return false;
  const node = sel.anchorNode;
  const info = node && getBlockFromNode(node, editorEl, blocks, blockRefs);
  const el = info?.el;
  if (!el?.isConnected || el.contains(node) || !isEditableBlock(blocks[info.blockIndex])) {
    return false;
  }
  const around = document.createRange();
  around.selectNode(el);
  const before = around.comparePoint(node, sel.anchorOffset) < 0;
  return placeCaret(el, before ? 0 : caretLength(el));
}

/**
 * A selection's ends into their blocks' text: an end that lies in a list row
 * but outside its text (beside the marker, or past the text's end) moves to
 * that edge of the text, so an edit from it has a text root to be read from.
 * True when the selection moved. Direction is kept.
 */
export function selectionIntoTextRoots(editorEl, blocks, blockRefs) {
  const sel = window.getSelection();
  if (!sel?.rangeCount || sel.isCollapsed) return false;
  const into = (node, offset) => {
    const info = node && getBlockFromNode(node, editorEl, blocks, blockRefs);
    const el = info?.el;
    if (!el?.isConnected || el.contains(node) || !isEditableBlock(blocks[info.blockIndex])) {
      return null;
    }
    const around = document.createRange();
    around.selectNode(el);
    return around.comparePoint(node, offset) < 0 ? [el, 0] : [el, el.childNodes.length];
  };
  const a = into(sel.anchorNode, sel.anchorOffset);
  const f = into(sel.focusNode, sel.focusOffset);
  if (!a && !f) return false;
  const [an, ao] = a ?? [sel.anchorNode, sel.anchorOffset];
  const [fn, fo] = f ?? [sel.focusNode, sel.focusOffset];
  sel.setBaseAndExtent(an, ao, fn, fo);
  return true;
}

/**
 * The rect of a collapsed caret. Chromium reports all zeros for one sitting in
 * an empty text node — an empty paragraph, or one of the editor's own caret
 * anchors — and the arrow keys ask "is the caret on this block's first or last
 * line?" against it, so a zero rect would answer *no* for ever. A caret
 * between two `<br>`s (a blank line in a field) is measured by the `<br>` it
 * stands before, its own line; the block's box would answer "first and last
 * line" at once. Falls back to the node the caret sits in, then to the block,
 * which has exactly one line when it is empty.
 */
export function caretRect(range, el) {
  const rect = range.getBoundingClientRect();
  if (rect.width || rect.height) return rect;
  const [first] = range.getClientRects();
  if (first && (first.width || first.height)) return first;
  const node = range.startContainer;
  const before = node?.nodeType === Node.ELEMENT_NODE ? node.childNodes[range.startOffset] : null;
  if (before?.nodeName === "BR") {
    const line = before.getBoundingClientRect();
    if (line.height) return line;
  }
  const host = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  const box = host?.getBoundingClientRect?.();
  return box && (box.width || box.height) ? box : (el?.getBoundingClientRect?.() ?? rect);
}

/**
 * The collapsed range `placeCaret` would select for character offset `pos`
 * inside `el`, or null when none can be made. Same arithmetic as
 * `caretOffsetAt`, in reverse, so the two round-trip.
 */
export function caretRangeAt(el, pos = 0) {
  if (!el) return null;
  try {
    const range = document.createRange();
    if (el.childNodes.length === 0) {
      el.appendChild(document.createTextNode(""));
      range.setStart(el.firstChild, 0);
    } else if (el.childNodes.length === 1 && el.firstChild.nodeName === "BR") {
      range.setStart(el, 0);
    } else if (pos === 0) {
      const link = leadingLink(el);
      if (link) anchorBeforeLink(range, link);
      else if (isSealedAtom(el.firstChild)) range.setStartBefore(el.firstChild);
      else range.setStart(el.firstChild, 0);
    } else {
      let remaining = pos;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      let textNode,
        placed = false;
      while ((textNode = walker.nextNode())) {
        if (textNode.nodeType === Node.ELEMENT_NODE) {
          // A sealed element is one character: the caret goes before or after it, never in.
          if (isSealedAtom(textNode)) {
            if (remaining <= 1) {
              if (remaining === 0) range.setStartBefore(textNode);
              else range.setStartAfter(textNode);
              placed = true;
              break;
            }
            remaining--;
            continue;
          }
          // A soft-break <br> is one character; landing on it puts the caret
          // just after it, at the start of the next line.
          if (isBr(textNode) && !isTrailingBr(textNode, el)) {
            if (remaining <= 1) {
              range.setStartAfter(textNode);
              placed = true;
              break;
            }
            remaining--;
          }
          continue;
        }
        // Skip decorative icon text nodes (↗ inside links) and what a formula draws
        if (isIcon(textNode) || inAtom(textNode)) continue;
        const visibleLength = visibleText(textNode).length;
        if (remaining <= visibleLength) {
          const link = enclosingLink(textNode, el);
          if (remaining === visibleLength && link && isLastTextIn(link, textNode)) {
            anchorAfterLink(range, link);
          } else {
            const raw = inAnchor(textNode) ? rawIndex(textNode.data, remaining) : remaining;
            range.setStart(textNode, raw);
          }
          placed = true;
          break;
        }
        remaining -= visibleLength;
      }
      if (!placed) {
        const last = el.lastChild;
        const link = last?.nodeType === Node.ELEMENT_NODE ? enclosingLink(last, el) : null;
        if (link) {
          anchorAfterLink(range, link);
        } else {
          range.selectNodeContents(el);
          range.collapse(false);
          return range;
        }
      }
    }
    range.collapse(true);
    return range;
  } catch {
    try {
      const range = document.createRange();
      range.setStart(el, 0);
      range.collapse(true);
      return range;
    } catch {
      return null;
    }
  }
}

/**
 * Move a collapsed caret that Chromium has put at the very end of a link's
 * text (End, a click past the link or on its right edge, ArrowRight through
 * it) onto the anchor after the link, the position `placeCaret` would have
 * chosen. Called from the editor's `beforeinput` listener, so it runs only
 * when text is about to be inserted: caret movement, selection, deletion and
 * IME composition are never touched, and a caret anywhere short of the link's
 * last character (alias editing) is left where it is. Returns whether the
 * caret moved. Insertion then lands outside the link, so a typed continuation
 * is prose rather than a rewritten alias.
 */
export function caretOutOfLinkEnd(root) {
  const caret = collapsedTextCaret(root);
  if (!caret || caret.offset !== caret.node.data.length) return false;
  const link = enclosingLink(caret.node, root);
  if (!link || !isLastTextIn(link, caret.node)) return false;
  return selectAnchor(anchorAfterLink, link);
}

/**
 * The mirror of `caretOutOfLinkEnd` at a link's start: a collapsed caret at
 * offset 0 of a link's first text node (Home, or a click at the link's left
 * edge, when the link opens the block) is moved onto the anchor before the
 * link, so the insertion lands in front of it as prose rather than as the
 * first character of its alias. Called from the same `beforeinput` listener,
 * with the same limits: insertions only, a caret anywhere past the link's
 * first character is alias editing and is left alone.
 */
export function caretOutOfLinkStart(root) {
  const caret = collapsedTextCaret(root);
  if (caret?.offset !== 0) return false;
  const link = enclosingLink(caret.node, root);
  if (!link || !isFirstTextIn(link, caret.node)) return false;
  return selectAnchor(anchorBeforeLink, link);
}

/**
 * A tag's pill is a span, and a text-only edit never repaints the block, so a
 * character typed at the end of `#todd` lands inside the span: a letter is
 * the tag growing, which is right, but a space or punctuation would sit in
 * the pill until the next repaint. Called from the same `beforeinput`
 * listener as the link rules, for an insertion that cannot continue a tag:
 * the caret at the end of an `.inline-tag`'s text is moved onto the anchor
 * after it, so the space is prose. Inside the tag, or at its start, nothing
 * moves.
 */
export function caretOutOfTagEnd(root) {
  const caret = collapsedTextCaret(root);
  if (!caret || caret.offset !== caret.node.data.length) return false;
  const tag = caret.node.parentElement?.closest(".inline-tag");
  if (!tag || tag === root || !root.contains(tag) || !isLastTextIn(tag, caret.node)) return false;
  return selectAnchor(anchorAfterLink, tag);
}

/** The caret just after `tag`, on its anchor: Enter's end to editing a tag (`tagEditing`). */
export function caretAfterTag(tag) {
  return selectAnchor(anchorAfterLink, tag);
}

/** The collapsed caret inside `root`, when it rests in a text node that is not a link's icon. */
function collapsedTextCaret(root) {
  if (!root) return null;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;
  const { anchorNode: node, anchorOffset: offset } = sel;
  if (node?.nodeType !== Node.TEXT_NODE || !root.contains(node) || isIcon(node)) return null;
  return { node, offset };
}

/** Select the anchor `place` makes beside `link`; whether the caret moved. */
function selectAnchor(place, link) {
  try {
    const range = document.createRange();
    place(range, link);
    range.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  } catch {
    return false;
  }
}

/**
 * The CSS zoom in effect on `el`: the factor between the viewport pixels that
 * `getBoundingClientRect()` and `clientX`/`clientY` report and the CSS pixels a
 * `top` or `left` written on `el` is read in. The app's UI scale is `zoom` on
 * `<html>` (SettingsContext), and Chromium 128+ and Firefox 126+ report
 * geometry already multiplied by it, so a distance measured between two rects
 * is divided by this before it becomes a style, or the style is scaled a
 * second time on paint. 1 where the browser has no
 * zoom, jsdom included.
 */
/**
 * Whether a collapsed caret in a text root sits on an empty last line: nothing
 * but line breaks and empty elements before it on its line, and nothing but
 * those after it. The read-back walkers cannot answer this (both drop a
 * root's final `<br>`, so the empty line the caret is on reads as no line at
 * all); the DOM either side of the caret is asked directly.
 */
export function caretOnEmptyLastLine(el, range) {
  const html = (from, to) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    if (from) r.setStart(from.node, from.offset);
    if (to) r.setEnd(to.node, to.offset);
    const div = document.createElement("div");
    div.appendChild(r.cloneContents());
    return div.innerHTML;
  };
  const textOf = (h) => h.replace(/<[^>]*>/g, "").replace(/\u200B/g, "");
  const before = html(null, { node: range.startContainer, offset: range.startOffset });
  const after = html({ node: range.endContainer, offset: range.endOffset }, null);
  const lineBefore = before.split(/<br\s*\/?>/i).pop();
  return textOf(lineBefore) === "" && textOf(after) === "";
}

export function cssZoom(el) {
  const z = el?.currentCSSZoom;
  return typeof z === "number" && z > 0 ? z : 1;
}

/**
 * Auto-scroll a container when pointer is near its edges.
 */
export function runAutoScroll(scrollEl, pointerY) {
  if (!scrollEl) return;
  const rect = scrollEl.getBoundingClientRect();
  const edgeZone = 60,
    maxSpeed = 12;
  if (pointerY < rect.top + edgeZone) {
    const factor = Math.max(0, 1 - (pointerY - rect.top) / edgeZone);
    scrollEl.scrollTop -= maxSpeed * factor;
  } else if (pointerY > rect.bottom - edgeZone) {
    const factor = Math.max(0, 1 - (rect.bottom - pointerY) / edgeZone);
    scrollEl.scrollTop += maxSpeed * factor;
  }
}

/**
 * Swallow the synthetic `click` the browser fires after a pointerup that ended
 * a drag. Without this, releasing a dragged sidebar note over its own row opens
 * it, and releasing a block ghost re-places the caret under the pointer. One
 * shot: the listener removes itself on the first click or after `ttl` ms.
 */
export function suppressNextClick(ttl = 200) {
  const onClick = (e) => {
    e.stopPropagation();
    e.preventDefault();
    window.removeEventListener("click", onClick, true);
  };
  window.addEventListener("click", onClick, true);
  setTimeout(() => window.removeEventListener("click", onClick, true), ttl);
}

/**
 * The field a special block owns, for the caret: a code block's textarea, a
 * callout's title (its first field), a table's first cell. Found by the
 * block's wrapper, because a code block or callout registers no text root in
 * the block ref map, and a table registers its wrapper for the gutter grip
 * only (its fields are its own; see useOwnedField). `edge` is the side the
 * caret arrives from: `"end"` is the field a caret moving *up* into the block
 * should land in, which for a table is the first cell of its last row (the
 * arrows walk the grid; entering from below at the top would skip every row).
 * Every other block has one field to enter. Null for a text block, for a
 * block with no field (divider, image, file, embed) and for a block that is
 * not on screen.
 */
export function ownedField(editorEl, blockId, edge = "start") {
  const wrapper = editorEl?.querySelector?.(`[data-block-id="${blockId}"]`);
  if (wrapper?.getAttribute("contenteditable") !== "false") return null;
  if (edge === "end" && wrapper.dataset.blockType === "table") {
    const rows = wrapper.querySelectorAll("tr");
    const last = rows[rows.length - 1]?.querySelector("[contenteditable='true']");
    if (last) return last;
  }
  return wrapper.querySelector("textarea, [contenteditable='true']");
}

/**
 * Whether the block keeps its own field: a code block's textarea, a callout's
 * title and body, a table's cells. The editor never gives one of these a
 * caret of its own — the field takes focus instead (`focusOwnedField`) — and
 * every key pressed inside it belongs to the field, not to the editor root the
 * event bubbles through.
 */
export function hasOwnField(b) {
  return b?.type === "code" || b?.type === "callout" || b?.type === "table";
}

/**
 * Focus a block's own field at one of its edges, without scrolling the note:
 * the arrows walk into a code block or a table this way, arriving at its start
 * from above and its end from below.
 */
export function focusOwnedField(editorEl, blockId, edge = "start") {
  const field = ownedField(editorEl, blockId, edge);
  if (!field) return false;
  field.focus({ preventScroll: true });
  if (field.tagName === "TEXTAREA") {
    const at = edge === "end" ? field.value.length : 0;
    field.selectionStart = field.selectionEnd = at;
  }
  field.scrollIntoView?.({ block: "nearest" });
  return true;
}

/**
 * Check if a block type is editable (has text content).
 */
export function isEditableBlock(b) {
  return (
    b.type !== "spacer" &&
    b.type !== "image" &&
    b.type !== "file" &&
    b.type !== "embed" &&
    b.type !== "code" &&
    b.type !== "math" &&
    b.type !== "table" &&
    b.type !== "callout" &&
    b.type !== "frontmatter"
  );
}

/**
 * A block that is addressed as a whole: selected, a tinted band appears
 * around it, Backspace or Delete removes it, Enter opens a paragraph under it,
 * and a Backspace or forward Delete arriving from a neighbour selects it
 * rather than stepping over it. Dividers and images (a click selects them,
 * the arrows stop on them) and tables (Escape from a cell selects; the arrows
 * walk through the cells instead of stopping, see `ownedField`), and a
 * formula (Enter opens its source, `MathBlock`). Code,
 * callout, file and embed blocks own their focus or carry their own controls
 * and are skipped.
 */
export function isSelectableBlock(b) {
  return (
    b.type === "spacer" ||
    b.type === "image" ||
    b.type === "table" ||
    b.type === "math" ||
    b.type === "embed"
  );
}

/**
 * The note's name is drawn in two fields: in the chrome row and, `data-title`, at
 * the top of the page.
 */
export const nameFields = () => document.querySelectorAll("[data-note-name]");
/** Whether the caret is in the note's name, whichever field it is in. */
export const nameHasCaret = () => !!document.activeElement?.matches("[data-note-name]");

/** The name to go to without moving the page: its own, or the row's once that has scrolled away. */
export function nameInView() {
  const page = document.querySelector("[data-title]");
  const row = document.querySelector('[data-note-name="path"]');
  if (!page || !row || page === row) return page;
  const under = page.getBoundingClientRect().bottom <= row.getBoundingClientRect().bottom;
  return under ? row : page;
}

/**
 * The note's name field, focused with the caret at its end: where ArrowUp goes
 * from the note's first line, in either view, the page following it there.
 */
export function focusTitleEnd(title = document.querySelector("[data-title]")) {
  if (!(title instanceof HTMLElement)) return;
  title.focus({ preventScroll: true });
  title.scrollIntoView?.({ block: "nearest" });
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(title);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

/**
 * Into the sidebar from anywhere (⌃⌘S, View → Go to Sidebar): the open note's
 * row when it is showing (where you are, as VS Code's explorer), else the
 * tree's one Tab stop, else New note when the vault holds no rows. False if
 * none is showing yet (the sidebar is still inert on its way in).
 */
export function focusSidebar() {
  const target =
    document.querySelector('[role="tree"] [aria-selected="true"][data-tree-key]') ??
    document.querySelector('[role="tree"] [tabindex="0"]') ??
    document.querySelector(".sidebar-action-row");
  if (!(target instanceof HTMLElement) || target.closest("[inert]")) return false;
  target.focus({ preventScroll: false });
  return target === document.activeElement;
}

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex], [contenteditable="true"]';

/**
 * Tab out of the note (Tab in a paragraph): the open note's row in the
 * sidebar, where the arrows choose another, Enter opens it and Escape comes
 * back (the next control in DOM order was the header's ···, a dead end); with
 * the sidebar hidden, the button that shows it, never the sidebar shown
 * unasked. Shift+Tab is the control before the editor, the note's name,
 * taking the caret at its end. Failing those, the next or previous Tab stop
 * outside the note, wrapping: nothing inside it is a stop on the way out (a
 * code block or a cell would take the key and trap it again).
 * @param {1 | -1} dir
 */
export function focusBeyondNote(dir) {
  if (dir === 1) {
    if (focusSidebar()) return;
    const toggle = [...document.querySelectorAll("[data-sidebar-toggle]")].find(
      (el) => !el.closest("[inert]"),
    );
    if (toggle instanceof HTMLElement) {
      toggle.focus({ preventScroll: true });
      if (toggle === document.activeElement) return;
    }
  }
  const editor = document.querySelector("[data-editor]");
  if (!(editor instanceof HTMLElement)) return;
  const stops = [...document.querySelectorAll(TABBABLE)].filter(
    (el) =>
      el instanceof HTMLElement &&
      // An editable with no tabindex is a Tab stop though Chromium reports -1.
      (el.tabIndex >= 0 ||
        (el.getAttribute("contenteditable") === "true" && !el.hasAttribute("tabindex"))) &&
      !editor.contains(el) &&
      // The skip link is the page's first stop, for arriving, not a place to land.
      !el.matches(".skip-link") &&
      !el.closest("[inert]") &&
      el.getClientRects().length > 0,
  );
  if (stops.length === 0) return;
  const after = stops.filter(
    (el) => editor.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
  const before = stops.filter(
    (el) => editor.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING,
  );
  const target = dir === 1 ? (after[0] ?? stops[0]) : (before.at(-1) ?? stops.at(-1));
  if (target.matches("[data-title]")) focusTitleEnd(nameInView());
  else target.focus({ preventScroll: true });
}

/**
 * Back to the note from outside it (Escape in the sidebar tree): the
 * Markdown view's field, else the editor where the caret was, else the name.
 * The caret is the document's selection, which a press on a sidebar row
 * leaves in place, so focusing the editor puts it back where it was.
 */
export function focusNote() {
  const source = document.querySelector(".source-field");
  if (source instanceof HTMLElement) {
    source.focus({ preventScroll: true });
    return;
  }
  const editor = document.querySelector("[data-editor]");
  const anchor = window.getSelection()?.anchorNode;
  if (editor instanceof HTMLElement && anchor && editor.contains(anchor)) {
    editor.focus({ preventScroll: true });
    return;
  }
  focusTitleEnd(nameInView());
}

/**
 * The nearest block in `step`'s direction that `stops` accepts, or -1.
 *
 * Deletion and the arrows want different answers, which is why this takes the
 * rule rather than holding one. **Backspace merges text**, so it may only land
 * where text can go: a code block in its path is stepped over. **The arrows
 * only move the caret**, so they land on a block that keeps a field of its own
 * and walk into it.
 */
export function landing(blocks, index, step, stops) {
  let i = index + step;
  while (i >= 0 && i < blocks.length && !stops(blocks[i])) i += step;
  return i >= 0 && i < blocks.length ? i : -1;
}

/** Text or a whole-block neighbour: where a merge or a removal may land. */
const takesText = (b) => isEditableBlock(b) || isSelectableBlock(b);
/** The same, plus the blocks the arrows can walk into. */
const takesCaret = (b) => takesText(b) || hasOwnField(b);

export function landingBefore(blocks, index) {
  return landing(blocks, index, -1, takesText);
}

/** Where ArrowUp lands: a code block or callout above is entered, not skipped. */
export function caretLandingBefore(blocks, index) {
  return landing(blocks, index, -1, takesCaret);
}

/** Where ArrowDown lands. */
export function caretLandingAfter(blocks, index) {
  return landing(blocks, index, 1, takesCaret);
}

/**
 * Option+Up/Down on a Mac, Ctrl+Up/Down elsewhere (Word's keys): block by
 * block, to a block's start. Shift is the browser's selection, never this.
 */
export function isBlockJump(e) {
  if (e.shiftKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return false;
  return isMac ? e.altKey && !e.metaKey && !e.ctrlKey : e.ctrlKey && !e.altKey && !e.metaKey;
}

/** Air kept between a revealed caret and the note's top or foot. */
const REVEAL_MARGIN = 24;

/**
 * Scroll the note by the least it must so `rect` (viewport coordinates) is
 * on screen, clear of the sticky path band at the top. A rect taller than
 * the view shows its top. Rects arrive multiplied by the UI scale; the
 * scroll offset is in CSS pixels, so the step is divided by it.
 * @param {{ top: number, bottom: number }} rect
 */
export function revealInNote(rect) {
  const scroller = document.querySelector(".editor-scroll");
  if (!(scroller instanceof HTMLElement)) return;
  const view = scroller.getBoundingClientRect();
  const band = scroller.querySelector('[data-testid="note-path-row"]');
  const top = (band ? band.getBoundingClientRect().bottom : view.top) + REVEAL_MARGIN;
  const bottom = view.bottom - REVEAL_MARGIN;
  const zoom = cssZoom(scroller) || 1;
  if (rect.top < top) scroller.scrollTop -= (top - rect.top) / zoom;
  else if (rect.bottom > bottom) {
    scroller.scrollTop += Math.min(rect.bottom - bottom, rect.top - top) / zoom;
  }
}

/**
 * The caret's line on screen (⌥↑/↓): placed by code, it is never scrolled to on its own.
 * With `cover`, what has just taken the foot of the note, only a line now under it.
 * @param {{ top: number, bottom: number }} [cover]
 */
export function revealCaret(cover) {
  const sel = window.getSelection();
  if (!sel?.rangeCount) return;
  const range = sel.getRangeAt(0);
  const node = range.startContainer;
  const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  if (!el) return;
  const line = caretRect(range, el);
  if (cover && (line.bottom <= cover.top || line.top >= cover.bottom)) return;
  revealInNote(line);
}
