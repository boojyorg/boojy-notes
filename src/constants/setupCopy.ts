import { isElectronMac, isPhone } from "../utils/platform";

/** First run's words: the desktop's dialog and the phone's pages share all but the device's name. */
export const WELCOME_TITLE = "Welcome to Boojy Notes";
export const SETUP_INTRO = "Your notes are ordinary files you own.";
/** What the desktop calls the device, as the phone says "this phone". */
export const THIS_COMPUTER = isElectronMac ? "this Mac" : "this computer";
/** The device the app is on, as it is named in a sentence. */
export const THIS_DEVICE = isPhone ? "this phone" : THIS_COMPUTER;
export const USE_LOCALLY_DETAIL = "No account needed";
export const USE_DROPBOX = "Sync with Dropbox";
export const USE_DROPBOX_DETAIL = "Same notes on every device";
/** Under it where the folder syncs already (a reinstall, or the welcome shown again). */
export const DROPBOX_ALREADY_ON = "Already on for this folder";
export const NOTES_FOLDER_TITLE = "Notes folder";
