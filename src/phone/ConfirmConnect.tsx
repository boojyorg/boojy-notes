import { type RefObject, useEffect, useRef, useState } from "react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useModalEscape } from "../hooks/useModalEscape";
import { useTheme } from "../hooks/useTheme";
import { PhoneIcon } from "../components/Icons";
import { DropboxGlyph } from "../components/settings/setupParts";
import { PAGE_PADDING } from "./pageParts";
import { Chosen, Step, StepButton } from "./stepParts";
import {
  type ConnectAnswer,
  type ConnectPlan,
  type FolderContents,
  syncFolderPath,
} from "../sync/syncFolder";

/**
 * What the first sync will do to these two folders, or null when they are both
 * empty and it does nothing; where one is unknown, what is true of any two.
 */
export function firstSyncMeans({ phone, dropbox }: FolderContents) {
  if (phone === false && dropbox === false) return null;
  if (phone && dropbox === false) {
    return "The notes on this phone, and any files with them, will be copied to Dropbox.";
  }
  if (phone === false && dropbox) {
    return "The notes in the Dropbox folder, and any files with them, will be copied to this phone.";
  }
  return "Different versions are kept when notes merge.";
}

/** One of the two folders that will sync: whose it is, over where it is. */
function Place({ icon, side, path }: { icon: React.ReactNode; side: string; path: string }) {
  const { TEXT, ACCENT } = useTheme().theme;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
      <span style={{ display: "flex", flexShrink: 0, color: ACCENT.text }}>{icon}</span>
      <span style={{ minWidth: 0 }}>
        <span
          style={{ display: "block", fontSize: 14, lineHeight: 20 / 14, color: TEXT.secondary }}
        >
          {side}
        </span>{" "}
        <span
          style={{ display: "block", lineHeight: 1.5, fontWeight: 500, overflowWrap: "anywhere" }}
        >
          {path}
        </span>
      </span>
    </div>
  );
}

/**
 * A connect's last word, over Settings or a first run's page, asked every time: whose Dropbox was
 * signed in to (the browser may have answered with another person's), which
 * two folders will sync, and what that does, by what is in them. That deletions
 * sync too is always said. Connect waits until the folders have been looked at. Nothing is kept or synced until Connect; Back (and
 * Escape) connects nothing.
 */
export default function ConfirmConnect({
  plan,
  phone,
  onAnswer,
}: {
  plan: ConnectPlan;
  /** The folder the notes are in on the phone; null inside the app. */
  phone: string | null;
  onAnswer: (answer: ConnectAnswer) => void;
}) {
  const { theme } = useTheme();
  const { TEXT, BG, ACCENT } = theme;
  const pageRef = useRef<HTMLDivElement>(null);
  const cancel = () => onAnswer(null);
  const [contents, setContents] = useState<FolderContents | null>(null);
  useEffect(() => {
    let gone = false;
    setContents(null);
    plan.contents.then((found) => !gone && setContents(found));
    return () => {
      gone = true;
    };
  }, [plan]);
  // The page takes the focus, not Connect: a stray Enter must not start a sync.
  useFocusTrap(pageRef as RefObject<HTMLElement>, true, "container");
  useModalEscape(true, cancel);
  const means = contents ? firstSyncMeans(contents) : "Checking what is in the two folders…";

  return (
    <div
      ref={pageRef}
      role="dialog"
      aria-modal="true"
      aria-label="Connect to Dropbox"
      aria-describedby="connect-email connect-means step-hint"
      tabIndex={-1}
      data-testid="confirm-connect"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        padding: PAGE_PADDING,
        background: BG.standard,
        color: TEXT.primary,
        overflowY: "auto",
        outline: "none",
      }}
    >
      <Step mark={<DropboxGlyph size={48} />} title="Connect to Dropbox" onBack={cancel}>
        <Chosen
          value={plan.account ?? "Email not verified yet."}
          change="Change Dropbox account"
          onChange={() => onAnswer("other-account")}
        />
        {!plan.account && (
          <p
            id="connect-email"
            style={{
              margin: 0,
              fontSize: 14,
              lineHeight: 20 / 14,
              textWrap: "balance",
              color: TEXT.secondary,
            }}
          >
            Check your inbox for Dropbox's message.
          </p>
        )}
        <div style={{ marginTop: 14, maxWidth: "100%", textAlign: "left" }}>
          <Place
            icon={<PhoneIcon size={24} />}
            side="On this phone"
            path={phone ?? "Inside the app"}
          />
          {/* The two are joined: a line from one glyph to the other. */}
          <div
            aria-hidden="true"
            style={{ width: 2, height: 18, margin: "-3px 0 -3px 11px", background: ACCENT.primary }}
          />
          <Place
            icon={<DropboxGlyph size={24} />}
            side="In Dropbox"
            path={syncFolderPath(plan.folder).replace(/^Dropbox\//, "")}
          />
        </div>
        <p
          id="connect-means"
          role="status"
          style={{
            margin: `${means ? 22 : 0}px 0 24px`,
            fontSize: 14,
            lineHeight: 20 / 14,
            textWrap: "balance",
            color: TEXT.secondary,
          }}
        >
          {means}
        </p>
        <StepButton
          disabled={!contents}
          onClick={() => onAnswer("connect")}
          hint="Changes and deletions sync both ways."
        >
          Connect and sync
        </StepButton>
      </Step>
    </div>
  );
}
