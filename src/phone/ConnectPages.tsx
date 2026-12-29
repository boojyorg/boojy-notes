import ChooseSyncFolder from "./ChooseSyncFolder";
import ConfirmConnect from "./ConfirmConnect";
import type { PhoneStorage } from "./usePhoneStorage";
import type { PhoneSync } from "./useSyncStatus";

/** A connect's questions as they come, over whichever page began it: Settings, or a first run's own. */
export default function ConnectPages({
  sync: { choosing, confirming },
  storage,
}: {
  sync: PhoneSync;
  storage: PhoneStorage;
}) {
  if (choosing) {
    const others = storage.locations.filter((l) => !l.open && l.dropbox !== null);
    return (
      <ChooseSyncFolder
        folders={choosing.folders}
        taken={others.map((l) => l.dropbox as string)}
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
