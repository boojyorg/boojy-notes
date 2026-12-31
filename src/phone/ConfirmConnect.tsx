import { type RefObject, useRef } from "react";
import {
  BOTH_WAYS,
  CHECK_INBOX,
  CONNECT,
  SyncPlaces,
  useFirstSync,
} from "../components/settings/ConnectParts";
import { DropboxGlyph } from "../components/settings/setupParts";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useModalEscape } from "../hooks/useModalEscape";
import { useTheme } from "../hooks/useTheme";
import type { ConnectAnswer, ConnectPlan } from "../sync/syncFolder";
import { PAGE_PADDING } from "./pageParts";
import { Chosen, Step, StepButton } from "./stepParts";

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
  const { TEXT, BG } = theme;
  const pageRef = useRef<HTMLDivElement>(null);
  const cancel = () => onAnswer(null);
  const { looked, means } = useFirstSync(plan);
  // The page takes the focus, not Connect: a stray Enter must not start a sync.
  useFocusTrap(pageRef as RefObject<HTMLElement>, true, "container");
  useModalEscape(true, cancel);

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
            {CHECK_INBOX}
          </p>
        )}
        <div style={{ marginTop: 14, maxWidth: "100%" }}>
          <SyncPlaces here={phone ?? "Inside the app"} folder={plan.folder} />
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
        <StepButton disabled={!looked} onClick={() => onAnswer("connect")} hint={BOTH_WAYS}>
          {CONNECT}
        </StepButton>
      </Step>
    </div>
  );
}
