import { isPhone } from "./platform";

/** A name a file and a link can hold, short enough for `MAX_NAME_BYTES`' allowance. */
const SHORT_NAME = /^[A-Za-z0-9 .+-]{1,18}$/;

/**
 * What a person calls this device: the phone's model from the browser's own
 * description of itself (`Android 17; Pixel 8a Build/…`), or the kind of
 * computer. Never the device's own name, which can hold its owner's. A model
 * that is only a code (`CPH2581`) says nothing to anyone.
 */
export function deviceName(
  agent = typeof navigator === "undefined" ? "" : navigator.userAgent,
  phone = isPhone,
): string {
  if (phone) {
    const model = /Android[^;)]*; *([^;)]+?) *(?:Build\/|[;)])/.exec(agent)?.[1] ?? "";
    if (/\bSM-/.test(model)) return "Samsung";
    return SHORT_NAME.test(model) && /[a-z]/.test(model) ? model : "Phone";
  }
  if (agent.includes("Macintosh")) return "Mac";
  if (agent.includes("Windows")) return "Windows";
  return agent.includes("Linux") ? "Linux" : "other";
}

/** `Pixel 8a version`: what this device's copies have in their names, for Search and messages. */
export const versionOf = (device = deviceName()) => `${device} version`;

/**
 * The name this device's version of a note is kept under when the file changed
 * elsewhere too: `Shopping list (Pixel 8a version)`. A note already called that
 * keeps its name, so whoever writes the copy finds it taken and adds a number.
 */
export function conflictCopyTitle(title: string | undefined, device?: string) {
  const ending = ` (${versionOf(device)})`;
  return title?.endsWith(ending) ? title : `${title || "Untitled"}${ending}`;
}
