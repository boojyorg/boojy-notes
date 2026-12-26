import { type RefObject, useRef } from "react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useModalEscape } from "../hooks/useModalEscape";
import { useTheme } from "../hooks/useTheme";
import { NAV_BAR_H, STATUS_BAR_H } from "../utils/uiScale";
import { PageHead, rowStyle } from "./pageParts";
import { type ConnectAnswer, type ConnectPlan, syncFolderPath } from "./syncFolder";

/**
 * A connect's last word, over Settings, asked every time: whose Dropbox was
 * signed in to (the browser may have answered with another person's), which
 * two folders will sync, and what that does. Nothing is kept or synced until
 * Connect; Back (and Escape) connects nothing.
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
  const { TEXT, BG } = theme;
  const pageRef = useRef<HTMLDivElement>(null);
  const cancel = () => onAnswer(null);
  // The page takes the focus, not Connect: a stray Enter must not start a sync.
  useFocusTrap(pageRef as RefObject<HTMLElement>, true, "container");
  useModalEscape(true, cancel);
  const facts = [
    ["Dropbox account", plan.account ?? "Dropbox has no verified email address for this account"],
    ["Dropbox folder", syncFolderPath(plan.folder)],
    ["Notes on this phone", phone ?? "Inside the app"],
  ];
  const button = { ...rowStyle(theme), justifyContent: "center", padding: "10px 16px" };
  const note = { margin: "0 2px", fontSize: 14, lineHeight: "20px" };

  return (
    <div
      ref={pageRef}
      role="dialog"
      aria-modal="true"
      aria-label="Connect to Dropbox"
      aria-describedby="connect-means"
      tabIndex={-1}
      data-testid="confirm-connect"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        padding: `${STATUS_BAR_H} 20px calc(${NAV_BAR_H} + 16px)`,
        background: BG.standard,
        color: TEXT.primary,
        overflowY: "auto",
        outline: "none",
      }}
    >
      <PageHead title="Connect to Dropbox" onBack={cancel} />
      <dl
        style={{
          margin: "0 0 20px",
          flexShrink: 0,
          border: `1px solid ${BG.divider}`,
          borderRadius: 14,
          background: BG.editor,
        }}
      >
        {facts.map(([name, value], i) => (
          <div
            key={name}
            style={{
              padding: "12px 16px",
              borderTop: i ? `1px solid ${BG.divider}` : undefined,
              overflowWrap: "anywhere",
            }}
          >
            <dt style={{ fontSize: 14, lineHeight: "20px", color: TEXT.muted }}>{name}</dt>
            <dd style={{ margin: 0 }}>{value}</dd>
          </div>
        ))}
      </dl>
      <div id="connect-means" style={{ color: TEXT.secondary, marginBottom: 28 }}>
        <p style={note}>
          The two folders will be combined: what is in only one is copied to the other, and a note
          that differs is kept twice.
        </p>
        <p style={{ ...note, marginTop: 10 }}>
          After that, changes go both ways. A note you delete in one is deleted from the other.
        </p>
        <p style={{ ...note, marginTop: 10 }}>Nothing is synced until you press Connect.</p>
      </div>
      <button
        type="button"
        className="press"
        onClick={() => onAnswer("connect")}
        style={{ ...button, marginBottom: 10, flexShrink: 0, fontWeight: 600 }}
      >
        Connect
      </button>
      <button
        type="button"
        className="press"
        onClick={() => onAnswer("other-account")}
        style={{ ...button, flexShrink: 0 }}
      >
        Use a different account…
      </button>
    </div>
  );
}
