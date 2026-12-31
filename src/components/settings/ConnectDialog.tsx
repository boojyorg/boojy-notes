import { type ReactNode, useEffect, useRef } from "react";
import { useTheme } from "../../hooks/useTheme";
import type { Sync } from "../../hooks/useSyncStatus";
import { displayPath } from "../../utils/storageLocations";
import { BOTH_WAYS, CHECK_INBOX, CONNECT, SyncPlaces, useFirstSync } from "./ConnectParts";
import { BackInTitle, DialogShell } from "./DialogShell";
import { FolderChoices } from "./FolderChoices";
import { SmallButton } from "./SettingsPrimitives";
import { SETUP_PADDING, SETUP_WIDTH, StepHead, stepText } from "./setupParts";

type Confirming = NonNullable<Sync["confirming"]>;

/** The step's button, and under it what pressing it brings. */
function Confirm({ plan, answer, here }: Confirming & { here: string }) {
  const { theme } = useTheme();
  const text = stepText(theme);
  const { looked, means } = useFirstSync(plan);
  return (
    <>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "center",
          gap: "6px 12px",
          fontSize: 14,
          lineHeight: "20px",
          color: theme.TEXT.primary,
        }}
      >
        <span style={{ minWidth: 0, fontWeight: 500, overflowWrap: "anywhere" }}>
          {plan.account ?? "Email not verified yet."}
        </span>
        <SmallButton aria-label="Change Dropbox account" onClick={() => answer("other-account")}>
          Change
        </SmallButton>
      </div>
      {!plan.account && <p style={{ ...text, marginTop: 6 }}>{CHECK_INBOX}</p>}
      <div style={{ display: "flex", justifyContent: "center", marginTop: 20 }}>
        <SyncPlaces here={displayPath(here)} folder={plan.folder} />
      </div>
      <p role="status" style={{ ...text, margin: means ? "20px 0" : "20px 0 0" }}>
        {means}
      </p>
      <SmallButton
        kind={looked ? "strong" : "disabled"}
        aria-describedby="connect-hint"
        onClick={() => answer("connect")}
      >
        {CONNECT}
      </SmallButton>
      <p id="connect-hint" style={{ ...text, fontSize: 13, lineHeight: "18px", marginTop: 12 }}>
        {BOTH_WAYS}
      </p>
    </>
  );
}

/**
 * A Dropbox connect on the desktop, from the browser opening until it is
 * answered: the phone's steps in one dialog. It stands in for setup or
 * Settings, whichever began it, which is there again if it is left by Back
 * (and Escape) or fails. × leaves setup or Settings too (`onClose`).
 */
export default function ConnectDialog({
  sync: { choosing, confirming, leaveConnect, openPage },
  notesDir,
  onAgree,
  onClose,
}: {
  sync: Sync;
  /** The open storage location's folder. */
  notesDir: string;
  /** What must be done before the connect is agreed to. */
  onAgree?: () => Promise<void>;
  onClose: () => void;
}) {
  const text = stepText(useTheme().theme);
  const headRef = useRef<HTMLHeadingElement>(null);
  /** The folder was chosen, so the browser has done its part: what is next comes by itself. */
  const chosen = useRef(false);
  if (choosing) chosen.current = true;
  const step = choosing ? "folder" : confirming ? "confirm" : "waiting";
  // Each step takes its button with it. The heading is read out, and a stray
  // Enter on it starts nothing.
  const was = useRef(step);
  useEffect(() => {
    if (was.current === step) return;
    was.current = step;
    headRef.current?.focus({ preventScroll: true });
  }, [step]);

  const steps: Record<typeof step, () => ReactNode> = {
    waiting: () =>
      chosen.current ? (
        <p role="status" style={text}>
          Checking your Dropbox…
        </p>
      ) : (
        <>
          <p role="status" style={text}>
            Finish signing in in your browser. This will carry on by itself.
          </p>
          <SmallButton style={{ marginTop: 18 }} onClick={openPage}>
            Open the page again
          </SmallButton>
        </>
      ),
    folder: () =>
      choosing && (
        <div style={{ textAlign: "left" }}>
          <FolderChoices
            folders={choosing.folders}
            taken={choosing.taken}
            account={choosing.account}
            onAnswer={choosing.answer}
          />
        </div>
      ),
    confirm: () => {
      if (!confirming) return null;
      // Another account begins again, at the browser.
      const answer: Confirming["answer"] = async (given) => {
        chosen.current = false;
        if (given === "connect") await onAgree?.();
        confirming.answer(given);
      };
      return <Confirm plan={confirming.plan} answer={answer} here={notesDir} />;
    },
  };
  return (
    <DialogShell
      label="Connect to Dropbox"
      title={<BackInTitle onBack={leaveConnect} />}
      onClose={onClose}
      onEscape={leaveConnect}
      width={SETUP_WIDTH}
      padding={SETUP_PADDING}
      headerGap={0}
      paneProps={{ "data-testid": "connect-dialog", "data-step": step }}
    >
      <StepHead ref={headRef}>{choosing ? "Dropbox folder" : "Connect to Dropbox"}</StepHead>
      <div key={step} style={{ textAlign: "center" }}>
        {steps[step]()}
      </div>
    </DialogShell>
  );
}
