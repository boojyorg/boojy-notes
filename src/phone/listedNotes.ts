/** A Markdown file, whichever way its ending is written. */
export const isNote = (rel: string) => rel.toLowerCase().endsWith(".md");
/** Under the attachment store, which the desktop lists neither as a folder nor for its notes. */
export const inAttachments = (rel: string) => rel.split("/").includes("attachments");
/** What Home lists and Search finds on the phone, which has no row for any other file. */
export const isListed = (rel: string) => isNote(rel) && !inAttachments(rel);
