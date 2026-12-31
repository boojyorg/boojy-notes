import { type RefObject, useEffect, useRef, useState } from "react";
import { version } from "../../../package.json";
import { TOUCH } from "../../constants/layout";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { useModalEscape } from "../../hooks/useModalEscape";
import { useTheme } from "../../hooks/useTheme";
import type { SyncStatus } from "../../sync/syncStatus";
import { fontWeight } from "../../tokens/typography";
import { deviceName } from "../../utils/conflictCopy";
import { isPhone } from "../../utils/platform";
import { syncReport } from "../../utils/syncWords";
import { atScale } from "../../utils/uiScale";
import { CloseIcon } from "../Icons";
import { dialogSurface, SCRIM, SmallButton } from "./SettingsPrimitives";
import { ROW_FONT } from "./rows";

/** How long the button says it has copied. */
const COPIED_MS = 2000;

/** What to send whoever helps with sync: how it stands, and nothing of the notes (`syncReport`). */
function CopySyncDetails({ status }: { status: SyncStatus }) {
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => setSaid(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [said]);
  const copy = async () => {
    const system = isPhone ? `Android, ${deviceName()}` : deviceName();
    try {
      await navigator.clipboard.writeText(syncReport(status, { version, system }));
      setSaid("Copied");
    } catch {
      setSaid("Couldn't copy");
    }
  };
  return (
    <div style={{ marginTop: 16 }}>
      <SmallButton
        style={isPhone ? { height: TOUCH, fontSize: ROW_FONT - 1 } : undefined}
        onClick={copy}
      >
        <span role="status">{said ?? "Copy sync details"}</span>
      </SmallButton>
      <p style={{ margin: "8px 0 0", fontSize: ROW_FONT - 1, color: useTheme().theme.TEXT.muted }}>
        For asking for help. It has no note names, text or email.
      </p>
    </div>
  );
}

/**
 * What is known of a storage location, whole, in a small dialog over Settings:
 * for reading and copying only, so an open and a closed one alike. Long paths and
 * addresses wrap and are never cut. Escape (Android's Back), its × and a press
 * outside close it; the page under it leaves Escape alone meanwhile.
 */
export default function LocationDetails({
  facts,
  status,
  onClose,
}: {
  facts: [string, string][];
  /** The open location's sync, for its details to be copied; without it, or a Dropbox, there are none. */
  status?: SyncStatus;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const { TEXT } = theme;
  const ref = useRef<HTMLDivElement>(null);
  const title = "Location details";
  useFocusTrap(ref as RefObject<HTMLElement>, true, "container");
  useModalEscape(true, onClose);
  return (
    <div
      role="presentation"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 2,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: SCRIM,
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-testid="location-details"
        className="motion-pop motion-from-center"
        onClick={(e) => e.stopPropagation()}
        style={{
          ...dialogSurface(theme),
          boxSizing: "border-box",
          width: 360,
          maxWidth: atScale("100vw - 32px"),
          maxHeight: atScale("100vh - 64px"),
          overflowY: "auto",
          padding: "14px 20px 20px",
          color: TEXT.primary,
          fontSize: ROW_FONT,
          lineHeight: 1.45,
          outline: "none",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            margin: "0 -8px 6px 0",
          }}
        >
          <h2 style={{ margin: 0, fontSize: ROW_FONT + 1, fontWeight: fontWeight.semibold }}>
            {title}
          </h2>
          <button
            type="button"
            className="settings-value press"
            aria-label="Close details"
            onClick={onClose}
            style={{
              width: isPhone ? TOUCH : 32,
              height: isPhone ? TOUCH : 32,
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 0,
              border: "none",
              borderRadius: 8,
              background: "transparent",
              color: TEXT.secondary,
              cursor: "pointer",
            }}
          >
            <CloseIcon />
          </button>
        </div>
        <dl style={{ margin: 0 }}>
          {facts.map(([name, value]) => (
            <div key={name} style={{ marginTop: 10, overflowWrap: "anywhere" }}>
              <dt style={{ fontSize: ROW_FONT - 1, color: TEXT.muted }}>{name}</dt>
              <dd style={{ margin: 0, userSelect: "text", WebkitUserSelect: "text" }}>{value}</dd>
            </div>
          ))}
        </dl>
        {status && status.state !== "off" && <CopySyncDetails status={status} />}
      </div>
    </div>
  );
}
