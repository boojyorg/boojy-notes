import { type RefObject, useRef } from "react";
import { Z } from "../constants/zIndex";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useModalEscape } from "../hooks/useModalEscape";
import { useTheme } from "../hooks/useTheme";
import ConnectPages from "./ConnectPages";
import { PAGE_PADDING } from "./pageParts";
import { DropboxGlyph } from "../components/settings/setupParts";
import { Step } from "./stepParts";
import type { PhoneStorage } from "./usePhoneStorage";
import type { Sync } from "../hooks/useSyncStatus";

/**
 * A connect until it is answered: it stands over the page that began it (Home,
 * on a first run from the app's first frame, or Settings) while the browser
 * signs in and Dropbox says who that is, and the questions come over it on the
 * same frame. Answered, left or failed, it goes and that page is there. Back
 * while it waits leaves the notes on the phone alone.
 */
export default function FirstConnect({ sync, storage }: { sync: Sync; storage: PhoneStorage }) {
  const { theme } = useTheme();
  const pageRef = useRef<HTMLDivElement>(null);
  const asking = !!(sync.choosing || sync.confirming);
  useFocusTrap(pageRef as RefObject<HTMLElement>, true, "container");
  useModalEscape(!asking, sync.leaveConnect);
  return (
    <div
      ref={pageRef}
      role="dialog"
      aria-modal="true"
      aria-label="Waiting for Dropbox"
      tabIndex={-1}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: Z.SETTINGS_INNER,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        padding: PAGE_PADDING,
        background: theme.BG.standard,
        color: theme.TEXT.primary,
        fontSize: 16,
        lineHeight: "24px",
        overflowY: "auto",
        outline: "none",
      }}
    >
      {asking ? (
        <ConnectPages sync={sync} storage={storage} />
      ) : (
        <Step
          mark={<DropboxGlyph size={48} />}
          title="Connect to Dropbox"
          onBack={sync.leaveConnect}
        >
          <p role="status" style={{ margin: "10px 0 0", color: theme.TEXT.secondary }}>
            Waiting for Dropbox…
          </p>
        </Step>
      )}
    </div>
  );
}
