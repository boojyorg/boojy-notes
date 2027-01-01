import ChooseSyncFolder from "./ChooseSyncFolder";
import ConfirmConnect from "./ConfirmConnect";
import type { PhoneStorage } from "./usePhoneStorage";
import type { Sync } from "../hooks/useSyncStatus";

/** A connect's questions as they come, over the page that waits for Dropbox. */
export default function ConnectPages({
  sync: { choosing, confirming },
  storage,
}: {
  sync: Sync;
  storage: PhoneStorage;
}) {
  if (choosing) {
    return (
      <ChooseSyncFolder
        folders={choosing.folders}
        taken={choosing.taken}
        account={choosing.account}
        onAnswer={choosing.answer}
      />
    );
  }
  if (!confirming) return null;
  return (
    <ConfirmConnect
      plan={confirming.plan}
      phone={storage.notesFolder}
      onAnswer={confirming.answer}
    />
  );
}
