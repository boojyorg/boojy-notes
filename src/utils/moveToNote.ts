/**
 * Move to new note: what the two notes hold once a run of blocks has left one
 * for the other, or why it stays.
 *
 * The rule is that **a move changes where text is, never what it says**. Text
 * that means something only beside the text it would leave (a footnote and its
 * reference, a link to a heading, a picture under a list item) is not
 * rewritten to cope: the move is refused, in words, and nothing changes. The
 * one exception is any moved note's: in another folder, a path to a note is
 * written from there (`blocksFollow`). What is left is proved by reading both
 * files back (`readsBack`).
 *
 * Pure: nothing here touches the disk or note state. `useMoveToNewNote` calls
 * it with the name asked for, and again with the name the file got.
 */
import type { Block, Note, NoteData } from "../types/notes";
import { LIST_TYPES } from "./blockKinds";
import { inFootnoteGroup, indentedInFile } from "./blockRun";
import { isIdAlone, trailingBlockId } from "./blockTarget";
import { refLabels } from "./footnoteTarget";
import type { OtherFile } from "../types/global";
import { fileForTarget } from "./fileView";
import { stripMarkdownFormatting } from "./inlineFormatting";
import {
  type BlockLink,
  type BlockPlace,
  blocksFollow,
  blockLinks,
  linksFollow,
  pathLinkTo,
} from "./linkRewrite";
import { applyEol, blocksToMarkdown, markdownToBlocks } from "./markdown";
import { genBlockId } from "./storage";
import { vaultLinkForms } from "./vaultLinkTarget";
import { vaultNotes } from "./vaultNotes";
import { BREAKS_WIKILINK, linkTargetFor, wikilinkStatus } from "./wikilinkTarget";

/** The longest title suggested from a line of text; a heading is taken whole. */
const TITLE_LENGTH = 60;

const isHeading = (b: Block) => /^h[1-6]$/.test(b.type);
const isBlank = (b: Block | undefined) => b?.type === "p" && !(b.text || "").trim();
const isList = (b: Block | undefined) => !!b && LIST_TYPES.has(b.type);

/** A block's words, wherever its kind keeps them. */
function wordsOf(b: Block): string {
  const k = b as Block & { title?: string; rows?: string[][] };
  if (b.type === "table") return (k.rows?.[0] ?? []).join(" ");
  return [k.title, b.text].find((t) => t?.trim()) ?? "";
}

/** The name offered for a note made of `blocks`: its heading, or its first line cut at a word. */
export function suggestedTitle(blocks: readonly Block[]): string {
  const first = blocks.find((b) => !isBlank(b) && b.type !== "spacer" && wordsOf(b).trim());
  if (!first) return "";
  const lines = wordsOf(first)
    .split("\n")
    .map((l) => stripMarkdownFormatting(l).replace(/\s+/g, " ").trim());
  const line = lines.find(Boolean) ?? "";
  if (isHeading(first) || line.length <= TITLE_LENGTH) return line;
  const cut = line.slice(0, TITLE_LENGTH + 1);
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : [...line].slice(0, TITLE_LENGTH).join("")).replace(
    /[\s.,;:–—-]+$/,
    "",
  );
}

/** A note's file as `write-note` writes it. */
export const fileText = (note: Note): string =>
  applyEol(blocksToMarkdown(note.content?.blocks ?? []), note.content?.eol);

/** The place a run takes in `blocks`, or null when a block has gone or one now stands among them. */
export function runOf(
  blocks: readonly Block[] | undefined,
  ids: readonly string[],
): { from: number; to: number } | null {
  const from = blocks?.findIndex((b) => b.id === ids[0]) ?? -1;
  if (!blocks || from < 0 || !ids.every((id, i) => blocks[from + i]?.id === id)) return null;
  return { from, to: from + ids.length - 1 };
}

// ── Why a run stays ─────────────────────────────────────────────────────────

/** Labels of the reference links (`[label]: address`) `blocks` define. */
function linkDefinitions(blocks: readonly Block[]): string[] {
  return blocks.flatMap((b) =>
    b.type === "code" || b.type === "math"
      ? []
      : [...(b.text ?? "").matchAll(/^ {0,3}\[([^\]^][^\]]*)\]:\s*\S/gm)].map((m) => m[1]),
  );
}

const footnotesOf = (blocks: readonly Block[]) => ({
  defined: blocks.flatMap((b) => (b.type === "footnote" ? [b.label] : [])),
  used: refLabels(blocks),
});

/** Why blocks `from`–`to` cannot leave the rest without a change of meaning, or null. */
export function whyNotMovable(blocks: readonly Block[], from: number, to: number): string | null {
  const moved = blocks.slice(from, to + 1);
  const rest = [...blocks.slice(0, from), ...blocks.slice(to + 1)];
  if (moved.every(isBlank)) return "There’s nothing in these blocks to move.";

  const first = moved.find((b) => !isBlank(b)) as Block;
  const next = blocks.slice(to + 1).find((b) => !isBlank(b));
  const nested = Math.min(...moved.filter(isList).map((b) => b.indent || 0));
  const partOfAnother = (b: Block | undefined) => !!b && !isList(b) && indentedInFile(b);
  if (
    inFootnoteGroup(blocks, blocks.indexOf(first)) ||
    partOfAnother(first) ||
    partOfAnother(next) ||
    (isList(first) && (first.indent || 0) > nested)
  ) {
    return "Part of a list item or footnote would be left behind. Select all of it.";
  }
  if (isIdAlone(first) || isIdAlone(next)) {
    return "A block ID (^id) would be parted from the block it names. Select both.";
  }

  const [a, b] = [footnotesOf(moved), footnotesOf(rest)];
  const defined = new Set([...a.defined, ...b.defined]);
  const across = [...a.used, ...a.defined].find(
    (label) => defined.has(label) && (b.used.includes(label) || b.defined.includes(label)),
  );
  if (across !== undefined) {
    return `Footnote [^${across}] would be parted from its reference. Select both.`;
  }

  const uses = (among: readonly Block[], label: string) =>
    blocksToMarkdown(among).toLowerCase().includes(`[${label.toLowerCase()}]`);
  const parted =
    linkDefinitions(moved).find((label) => uses(rest, label)) ??
    linkDefinitions(rest).find((label) => uses(moved, label));
  return parted === undefined
    ? null
    : `The link [${parted}] would be parted from its address. Select both.`;
}

// ── The two notes after the move ────────────────────────────────────────────

/** A block's content as a reader sees it: without ids, or how its line was spelled. */
function meaning(b: Block, deeper = 0): string {
  const {
    id: _id,
    tightAbove: _t,
    looseAbove: _l,
    indent,
    ...rest
  } = b as Block & Record<string, unknown>;
  const kept = Object.entries(rest).filter(
    ([k, v]) => v !== undefined && !/^(indentStr|num|numRaw|marker|gap|lead)$|Source$/.test(k),
  );
  const depth = isList(b) ? ((indent as number) || 0) + deeper : 0;
  return JSON.stringify([depth, kept.sort(([x], [y]) => (x < y ? -1 : 1))]);
}

const read = (blocks: readonly Block[]) =>
  (markdownToBlocks(blocksToMarkdown([...blocks])) as Block[]).filter((b) => !isBlank(b));

/**
 * Whether the two files, read again, hold what the one did: the source with
 * its link replaced by the new note's blocks is the source as it was. It is
 * what catches a `---` that would open the new note as Properties, or a link
 * its neighbour would swallow.
 */
function readsBack(
  before: readonly Block[],
  source: readonly Block[],
  link: Block,
  moved: readonly Block[],
  depth: number,
): boolean {
  const was = read(before).map((b) => meaning(b));
  const now = read(source);
  // A note that already held this very link has it in two places.
  const places = now.flatMap((b, i) => (b.type === link.type && b.text === link.text ? [i] : []));
  const inside = read(moved).map((b) => meaning(b, depth));
  return places.some((i) => {
    const joined = [
      ...now.slice(0, i).map((b) => meaning(b)),
      ...inside,
      ...now.slice(i + 1).map((b) => meaning(b)),
    ];
    return joined.length === was.length && joined.every((m, k) => m === was[k]);
  });
}

/** Why blocks stay when a path in them would not mean the same from another folder. */
export const LINK_LOST =
  "A link or picture in these blocks wouldn’t work from that folder. Choose another.";

/** A reference link's address that is a path read from the note's folder, which nothing rewrites. */
const definesPath = (blocks: readonly Block[]) =>
  blocks.some(
    (b) =>
      b.type !== "code" &&
      b.type !== "math" &&
      [...(b.text ?? "").matchAll(/^ {0,3}\[[^\]^][^\]]*\]:[ \t]*(\S+)/gm)].some(
        ([, dest]) => !/^<?[/#]/.test(dest) && vaultLinkForms(dest) !== null,
      ),
  );

/** A heading whose words are all a file name holds: nothing is lost with the line. */
const plainHeading = (b: Block, title: string) =>
  isHeading(b) &&
  b.text === title &&
  !(b as { headingSource?: unknown }).headingSource &&
  !/[\\*_`~=$%<>&^#|[\]{}]/.test(title) &&
  !trailingBlockId(title);

/** The link to `id` for the note in `folder`: `[[Name]]`, or a Markdown link for a name none can hold. */
function linkTo(id: string, folder: string | null, notes: NoteData, files: OtherFile[]) {
  const target = linkTargetFor(id, notes);
  const status = wikilinkStatus(target, notes);
  if (
    !BREAKS_WIKILINK.test(target) &&
    status.kind === "note" &&
    status.id === id &&
    !fileForTarget(target, files)
  ) {
    return `[[${target}]]`;
  }
  const dest = pathLinkTo(id, folder, notes);
  return dest ? `[${notes[id].title.replace(/[\\[\]]/g, "\\$&")}](${dest})` : null;
}

export interface MoveRequest {
  noteData: NoteData;
  /** The note the blocks are in. */
  noteId: string;
  /** The blocks, in order. */
  ids: readonly string[];
  /** The new note's id and name. */
  newId: string;
  title: string;
  /** The folder the new note goes in, null for the root; the source's unless given. */
  folder?: string | null;
  /** The link's block. */
  linkId: string;
  otherFiles: OtherFile[];
}

export interface MovePlan {
  /** The new note, whole. */
  note: Note;
  /** The source's blocks, the link in the run's place. */
  blocks: Block[];
  /** The link as it is written. */
  link: string;
}

export function planMove(request: MoveRequest): MovePlan | { why: string } {
  const { noteData, noteId, ids, newId, title, linkId, otherFiles } = request;
  const source = noteData[noteId];
  const before = source?.content?.blocks;
  const run = runOf(before, ids);
  if (!before || !run) return { why: "These blocks changed. Select them again." };
  const refused = whyNotMovable(before, run.from, run.to);
  if (refused) return { why: refused };

  let moved = before.slice(run.from, run.to + 1);
  while (isBlank(moved[0])) moved = moved.slice(1);
  while (isBlank(moved[moved.length - 1])) moved = moved.slice(0, -1);
  const lead = moved[0];
  const depth = isList(lead) ? moved[0].indent || 0 : 0;
  moved = moved.map((b) =>
    isList(b) && depth ? { ...b, indent: (b.indent || 0) - depth, indentStr: undefined } : b,
  );

  const from = source.folder ?? null;
  const folder = request.folder === undefined ? from : request.folder;
  const noteOf = (blocks: Block[]): Note => {
    const { tightAbove: _t, looseAbove: _l, ...first } = blocks[0];
    return {
      id: newId,
      title,
      folder,
      content: {
        title,
        blocks: [first as Block, ...blocks.slice(1)],
        ...(source.content.eol ? { eol: source.content.eol } : null),
      },
    };
  };

  // The link stands as what it replaces: an item among items, else a paragraph.
  const prev = before[run.from - 1];
  const next = before[run.to + 1];
  const inList =
    isList(lead) && (isList(prev) || (isList(moved[moved.length - 1]) && isList(next)));
  const named = { ...noteData, [newId]: noteOf(moved) };
  const link = linkTo(newId, from, named, otherFiles);
  if (!link) return { why: "A link can’t hold this name. Choose another." };
  const { tightAbove, looseAbove, num, numRaw, marker, indentStr } = lead;
  const linkBlock = (
    inList
      ? {
          id: linkId,
          type: lead.type === "numbered" ? "numbered" : "bullet",
          text: link,
          ...(depth ? { indent: depth } : null),
          ...(indentStr !== undefined ? { indentStr } : null),
          ...(tightAbove ? { tightAbove } : null),
          ...(looseAbove ? { looseAbove } : null),
          ...(marker !== undefined && lead.type !== "checkbox" ? { marker } : null),
          ...(lead.type === "numbered" && num !== undefined ? { num } : null),
          ...(lead.type === "numbered" && numRaw !== undefined ? { numRaw } : null),
        }
      : { id: linkId, type: "p", text: link }
  ) as Block;
  const after = before.slice(run.to + 1);
  // Under a paragraph a line with no blank one between is more of the paragraph.
  if (!inList && after[0]?.tightAbove) {
    const { tightAbove: _t, ...loose } = after[0];
    after[0] = loose as Block;
  }
  const blocks = [...before.slice(0, run.from), linkBlock, ...after];
  if (!readsBack(before, blocks, linkBlock, noteOf(moved).content.blocks, depth)) {
    return { why: "These blocks would read differently in a note of their own." };
  }

  // Links the new name would take from the note they mean now.
  if (linksFollow(noteData, named).links > 0) {
    return { why: "Links to another note with this name would lead here. Choose another." };
  }
  if (folder !== from) {
    const followed = definesPath(moved) ? null : blocksFollow(moved, from, folder, noteData, named);
    if (!followed) return { why: LINK_LOST };
    moved = followed;
  }
  // Links to a heading or a ^block, in every note, still land on it.
  const left = new Set(ids);
  const now = ({ note, block }: BlockPlace) =>
    `${note === noteId && left.has(block) ? newId : note} ${block}`;
  const say = ({ from, to }: BlockLink) => `${now(from)} ${from.turn} ${now(to)}`;
  const landed = blockLinks(vaultNotes(noteData)).map(say);
  const holds = (note: Note) => {
    const after = {
      ...noteData,
      [noteId]: { ...source, content: { ...source.content, blocks } },
      [newId]: note,
    };
    const land = new Set(blockLinks(after).map(say));
    return landed.every((link) => land.has(link));
  };
  let note = noteOf(moved);
  if (!holds(note)) {
    return { why: "A link to one of these headings or blocks would stop working." };
  }
  // The heading is the name now, said once: only if the name says all of it.
  if (moved.slice(1).some((b) => !isBlank(b)) && plainHeading(moved[0], title)) {
    const body = moved.slice(1);
    while (isBlank(body[0])) body.shift();
    const without = noteOf(body);
    const same =
      read(without.content.blocks)
        .map((b) => meaning(b))
        .join() ===
      read(moved)
        .slice(1)
        .map((b) => meaning(b))
        .join();
    if (same && holds(without)) note = without;
  }
  // Ids of its own: the undo puts the old ones back in the source.
  note.content.blocks = note.content.blocks.map((b) => ({ ...b, id: genBlockId() }));
  return { note, blocks, link };
}
