import { FolderChoices } from "../components/settings/FolderChoices";
import { useModalEscape } from "../hooks/useModalEscape";
import { useTheme } from "../hooks/useTheme";
import { PAGE_PADDING, PageHead } from "./pageParts";

/**
 * A connect's first question, over Settings or a first run's page: which folder in the Dropbox's
 * Boojy Notes these notes sync with. All of it is an action of its own, apart
 * from the folders: in a row like theirs it read as one more folder's name.
 * A press is the answer; Back (and Escape)
 * connects nothing. Asked only when Dropbox holds folders there;
 * `ConfirmConnect` always follows.
 */
export default function ChooseSyncFolder({
  folders,
  taken,
  account,
  onAnswer,
}: {
  folders: string[];
  /** The Dropbox folders this phone's other locations sync with: shown, never offered. */
  taken: string[];
  account: string | null;
  onAnswer: (folder: string | null) => void;
}) {
  const { theme } = useTheme();
  useModalEscape(true, () => onAnswer(null));
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Dropbox folder"
      data-testid="choose-sync-folder"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        gap: 10,
        padding: PAGE_PADDING,
        background: theme.BG.standard,
        overflowY: "auto",
      }}
    >
      <PageHead title="Dropbox folder" onBack={() => onAnswer(null)} />
      <FolderChoices folders={folders} taken={taken} account={account} onAnswer={onAnswer} />
    </div>
  );
}
