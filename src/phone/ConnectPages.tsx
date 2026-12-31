import ChooseSyncFolder from "./ChooseSyncFolder";
import ConfirmConnect from "./ConfirmConnect";
import type { PhoneStorage } from "./usePhoneStorage";
import type { Sync } from "../hooks/useSyncStatus";

/** A connect's questions as they come, over whichever page began it: Settings, or a first run's own. */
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
