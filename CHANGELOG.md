# Changelog

## Unreleased

### Features

- **Move blocks to a new note** — On the computer, select one or more blocks, open the menu on their grip and choose "Move to new note…". Give the note a name (its heading or first line is offered) and press Enter: the blocks move to a new note in the same folder, and a link to it takes their place. To put it somewhere else, click the folder's name first and pick another. Undo puts them back and removes the new note, unless it has changed since. If a move would break a footnote, a picture or a link, the app says so and leaves everything where it is.
- **Act on several notes and folders at once** — ⌘-click (Ctrl on Windows and Linux) or ⇧-click now selects folders as well as notes in the sidebar. Right-click any of them, or press its ···, to put them all in a new folder, move them or delete them, or drag them together into a folder. A folder and a note inside it can both be selected; the folder then goes whole, with the note in it. Each action, and the label under the pointer as you drag, says how many it is about ("3 notes", "2 folders", or "4 items" for both), and Delete says how many notes the folders hold before anything goes. One selected row keeps its usual menu.
- **Folder icons and colours** — Right-click a folder, or hold it on the phone, and choose "Icon and colour" to give it one of 24 icons and eight colours. Each choice applies at once, and only the icon is coloured. The first colour and the first icon put the ordinary folder back. The choices are kept in the storage location itself (a small file, `.boojy/folders.json`), so they follow a folder you rename or move in the app and sync between the Mac and the phone with your notes.
- **Pin several notes at once** — Select notes in the sidebar with ⌘-click or ⇧-click (Ctrl on Windows and Linux), right-click, and choose Pin. Notes already pinned keep their place and the others join after them. When every note you selected is pinned, the menu says Unpin and takes them all out together.
- **A shorter welcome, with a choice** — A first start, on the computer and on Android, now says briefly what the app is and offers two choices: use it on this device, with no account, or "Sync with Dropbox". On the computer the notes folder is named underneath, with "Change" beside it, and Back, or Escape, returns to the choices. On Android you choose the notes folder, then sign in and confirm; then you are on Home while the notes sync; leaving the sign-in also opens Home, with your notes on the phone alone. On the computer, × goes on without Dropbox. The app follows your system's light or dark setting, which you can change in Settings.
- **Dropbox sync on the computer, with or without Dropbox's app** — Boojy Notes on Mac, Windows and Linux can now sign in to Dropbox and sync by itself, as the Android app does, so you can set up your computer and phone in either order. Choose "Sync with Dropbox" at the first start, or "Add location → Dropbox" in Settings → Locations: your browser opens, you sign in (the app shows which Dropbox account it is), and one screen shows which folder on the computer goes with which in Dropbox, and what will be copied, before anything is. If Dropbox's own app already keeps a Boojy Notes folder on the computer, that is offered first, and one press uses it. The location's menu says when it last synced; if sync needs you, a mark appears beside the location's name. Notes sync while Boojy Notes is open, and the last changes are sent as you quit. "Location details" has "Copy sync details" for asking for help, with no note names, text or email. Removing a location, or disconnecting it, leaves your notes on the computer and in Dropbox.

- **The note's name, large at the top of the page** — On the computer, a note now shows its name in large type above its text. It scrolls with the note, and you can edit it there or in the toolbar, where it stays beside its folders; both change as you type. It is still the file's name and never becomes part of the note's Markdown. A new note starts with the cursor in the large name, as does the first note after the welcome; press Enter to go on to the text.
- **The note's name, large on the phone too** — On Android, a note now shows its name in large type above its text, whole however long it is. It scrolls away with the note; the row at the top always keeps the note's folders and its name on one line, shortening the outer folders first. Edit the name in either place and both change. A new note starts in the large name, and the keyboard's Next key goes on to the text. An unnamed note asks for its name with a grey "New note"; its file is still called "Untitled".
- **New notes are called "New note"** — On the computer, a note you haven't named is called "New note", then "New note 2", "New note 3" and so on, counted separately in each folder, instead of "Untitled" and "Untitled-2". The toolbar and the sidebar show that name in full. The page shows a grey "New note", without the number, until you type a name of your own; writing in the note leaves it as it is. Notes and files you already have keep their names. "Type / for blocks" now shows only once the cursor is on the empty first line.

### Fixes

- **A click into a new note stays there** — Clicking into the text straight after New note could send the cursor back to the name, so the rest of the line became the note's name. Undo in the sidebar's rename field could also bring back an edit from another note's name. Neither changes the name now.
- **The "/" menu never covers what you type** — In a short window, or at a large interface size, the menu could open over the line you were typing on. It now stays above or below it, and scrolls when there isn't room for every row.
- **⇧-click selects from the open note** — With a note open, ⇧-clicking another in the sidebar sometimes opened that one instead of selecting the notes between. It happened after you clicked in the note, closed a menu or a selection, or moved the mouse a little during a click. The selection now starts from the last row you clicked or, failing that, from the open note.
- **The menu key acts on the note it is pressed on** — With several notes selected in the sidebar, ⇧F10 (or the Menu key) on a note outside the selection, or on a pinned one, opened the selection's menu, so Move and Delete took the selected notes instead. It now opens that note's own menu and lets the selection go, as a right-click does.

- **Looking at a deleted note can't change another one** — While a note from Recently Deleted was on screen, the ··· menu, the menu bar and the shortcuts still acted on the note open behind it, so Pin, Delete or Undo changed a note you weren't looking at, and a file dropped there went into it. Now they leave it alone, and the ··· is not shown until you close or restore the deleted note.
- **Version history never acts on text that wasn't saved** — If a note couldn't be saved (a full or read-only disk, say), ⌘S still said "Save point", and Version History could restore an older version over your unsaved words. Now each says why it can't yet, your edits stay in the note, and it works again once they are saved. A restore also stops if a copy of the note as it is can't be kept first.

### Improvements

- **Settings is simpler, and easier to find** — Settings is now a row of its own at the bottom of the sidebar, under Recently Deleted; clicking the Notes wordmark no longer opens it, and ⌘, still does. Inside, each setting is one line with its value beside it, and Theme is a small menu. Your storage locations have a page of their own (Locations), where a click switches, the ··· menu holds everything else, and "Location details" shows the full path. Updates, with Automatic updates, is a menu in the bottom corner. Long names and large interface sizes wrap instead of being cut.
- **A location you add opens straight away** — "Add location" in Settings → Locations used to add the folder to the list and leave you to switch. It now switches to it once your open notes are saved. If they can't be, the folder is still added and the app stays where it is and says so.
- **A second version of a note says which device it is from** — When a note is changed in two places at once, both versions are kept, as before, but yours is now called "Shopping list (Mac version)" or "(Windows version)" and, on Android, takes the phone's name: "Shopping list (Pixel 8a version)". It used to say "(conflicted copy 2026-12-30)". Copies you already have keep their names.
- **What "saved" means with Dropbox on a computer** — Settings → Locations now says that notes in a folder another app syncs are saved on this computer, and that the sync service's own app shows when they have synced.

### Android (in testing)

- **A deleted note says so, with Restore in reach** — Opened from Recently Deleted, a note now shows "This note is deleted" and a Restore button at the foot of the screen, at every interface size. Its ··· holds only Restore, Delete permanently (which asks first) and Close.
- **Home and Settings fit at the largest interface sizes** — Home's search field now just says "Search", and the word is never cut short; on a narrow phone at 200% it shows the magnifier alone. In Settings, Interface size takes a line of its own when there isn't room beside its name, so −, + and Reset are always whole and on the screen, and − and + stay put as Reset comes and goes.
- **Choosing a Dropbox folder is clearer** — When your Dropbox already has folders for Boojy Notes, connecting now offers "Sync everything" first, with "Or sync just one folder" and the folders under it. "Everything in Boojy Notes" used to stand among the folders and looked like one of them. It also shows which Dropbox account you signed in to, and leaves out hidden folders (another app's settings) and attachments.
- **Cancelling in Dropbox is not an error** — Pressing Cancel on Dropbox's own page brought up "Couldn't connect to Dropbox. Please try again." It now says nothing, and a warning from an earlier try goes when you try again. "New folder…" is greyed out when another location already syncs with everything, as no folder could be made.
- **To-dos are easier to tick** — A tap beside the box now ticks it, not only one exactly on it. The box and the text look the same, and a tap on the words still places the cursor.
- **Ticking a to-do no longer opens the keyboard** — Ticking while you read a note could bring the keyboard up, with the cursor at the start of a line you hadn't touched. The keyboard now stays closed; if you are already typing, it stays open and the cursor stays where it was.
- **Settings matches the computer's** — The same rows, with your storage locations on a page of their own. "Add location" offers On this phone or Dropbox, and opens what you add. With Dropbox you go straight on to signing in, then to Home; if you leave it or it fails, the new location stays open on the phone alone.
- **Setting up is clearer** — The welcome, the notes folder and the Dropbox page now share one layout, in light and dark, each with one button and a line saying what it does. Keeping notes inside the app, where uninstalling deletes them, is offered only if no folder was chosen, and asks first.
- **Connecting Dropbox says what will happen to your notes** — The page before you connect now looks at both folders and says only what applies: notes going up to Dropbox, notes coming down to the phone, or the two merging with both versions of a differing note kept. After Connect, the app says that it is connected, and separately when the first sync has finished.
- **A new Dropbox account's email shows once you verify it** — If Dropbox hasn't verified your email address yet, the page before you connect now says so and points you to your inbox. You can still connect, and your address appears at the next sync after you verify it; before, it stayed "Not known yet" until the app was restarted.
- **Home shows the notes you really edited last** — After a first sync, or whenever notes arrived from Dropbox, the cards on Home and "Most recent" went by when each note reached the phone. They now go by when it was last edited, on whichever device, also after a restart. Moving, renaming or restoring a note no longer brings it to the front, and an edit made offline keeps its own time when it syncs. A phone that already syncs puts its order right at the next sync.
- **A large notes folder no longer closes the app at its first sync** — With many pictures or other files in the notes folder (about 58 MB in the case we saw), the app closed by itself as the first sync began. It now reads the folder a little at a time, however large the folder or any one file in it is.
- **A large file no longer stalls the app as it is saved** — A photo or file of tens of megabytes arriving from Dropbox could freeze the screen for a few seconds and run the app short of memory. It is now saved a little at a time, and one cut short is finished as soon as it can be; half a file is never sent to Dropbox.
- **What you type survives losing the notes folder** — If the folder was moved or its permission taken away while you were writing, the app started again to ask for it and your latest words were gone. They are now kept in the app and go back into the note once you choose the folder. If the note changed meanwhile, yours is kept beside it.
- **A save cut short never goes over another folder's note** — If the notes folder was lost in the middle of a save and you then chose a different folder, that save replaced any note of the same name there. It now goes beside it, and a half-finished rename or delete leaves the other folder alone.
- **Sync says what it is doing, and answers when you ask** — "Waiting to sync", "Syncing…", "Can't reach Dropbox" and "Synced" are now told apart. Try again shows at once that it is trying, and says so if the problem is still there; Settings names the menu it is in. "Last synced" no longer counts a sync that missed something you were writing at the time.
- **Answering a large delete shows at once** — After "Put back in Dropbox" the warning goes and the files are counted as they go up. If Dropbox can't be reached, the app says so and asks again. The warning now names the menu that holds the choices, with a button to Settings.
- **You are told when both versions of a note are kept** — A short message names the note, and "Show both" finds them in Search. For a photo or another file, which the app doesn't list, it says which folder it is in. Before, your version changed its name without a word.
- **Empty folders wait with your notes** — While the app asks about a large delete, folders with nothing in them stay on the phone. They go back to Dropbox if you put the notes back.
- **A notice no longer covers the formatting bar** — One that arrives while you write, such as "Your Dropbox is full", now stands above the bar. At large interface sizes its × could be off the screen, so it couldn't be closed; it is now always in reach.
- **A full Dropbox no longer stops everything** — Changes from your other devices still arrive, and your deletions still go through; only sending from the phone waits for space.

## v0.26.0 — 2026-12-26

### Fixes

- **An edit from another device is no longer written over while you type** — If Dropbox, or another app, changed the note you were typing in at just the wrong moment, your next save could go over that change without a word. The surest way to meet it was another note being deleted at the same time. Both versions are now kept: the other device's under the note's own name, yours beside it as a "conflicted copy", as when the app notices the change in time. The same gap is closed for a note opened from outside your storage locations and for notes kept in a folder on Android.
- **A note renamed in another app just as it was saved stays one note** — If a sync app, or you in Finder or File Explorer, renamed a note's file in the instant after Boojy Notes saved it, the app lost track of the file and what you typed next went into a second note. It now follows the file to its new name.
- **Windows: a note no longer takes a string of letters and digits as its name** — If a note's file was deleted or replaced in the instant after a save, the note could stay in the sidebar with a name like "00480000000FFA407F2C5BAD". It now leaves the list, or shows the other version, as it should.
- **Notes deleted while Boojy Notes was closed can be brought back** — A note deleted on your phone, or in another app, while Boojy Notes was closed on the computer used to be gone from the list at the next start, with nothing said. It now appears in Recently Deleted about ten seconds after you open the app, and Restore puts it back with the text it last had here, even if you never edited it on this computer. A note that was only renamed or moved is not listed, and nothing is listed when the whole folder is missing or empty. For this the app keeps a copy of each note's latest text in its own data on your computer, from the first time it opens with this version.
- **The drag grip stands beside the line you point at** — On a busy or slow computer, the grip could show beside the line your pointer had just left, until you moved again.

### Android (in testing)

- **See whose Dropbox your notes sync with** — In Settings, each storage location that syncs now shows the email of its Dropbox account and when it last synced, also for locations that aren't open. For the open one, a problem, a sync under way or no connection is said there instead. "Location details" in the ··· menu has the rest, offline too: the folder in Dropbox, the folder on the phone and the last sync. A connection you made earlier shows its email after the next sync, and disconnecting removes the email and the time.
- **Connecting Dropbox asks before it syncs** — After you sign in, and choose a folder if there is one to choose, the app now shows the account and both folders, and says what connecting does to your notes. Nothing is connected or synced until you press Connect. If the browser signed you in with someone else's account, "Use a different account…" lets you sign in again; Back cancels.
- **Back stays in reach in Settings** — The top line, with the page's name and the back arrow, now stays where it is as you scroll. The same goes for the pages opened from Settings, such as Location details.
- **Settings says at once when Dropbox can't be reached** — If the phone was offline as the app opened, Settings could go up to 15 seconds without saying so.
- **One file Dropbox won't hand over no longer stops the rest** — If Dropbox refused to let the phone download a single file (a restricted or locked one, or a Google Doc left in the folder), sync stopped there each time, so files after it neither arrived nor went up. That file is now left out and named in the warning, sync goes on to the others, and it is asked for again at each sync. If you had also edited that note on the phone, your version is kept and sent to Dropbox as a "conflicted copy"; Dropbox's stays as it was. Failures that may be about more than one file still stop the sync, and are tried again later.
- **Sync says what is wrong in plain words** — If the notes' folder was renamed, moved or deleted in Dropbox, the warning now names the folder and says how to put it right, instead of "path/not_found". A failed sign-in says so and offers to try again; signing in again could fail before without a word. Other failures no longer show Dropbox's error codes. "Synced again", and the time of the last sync, now wait until everything has synced.
- **The phone asks before a large delete too** — If more than half of your synced notes, and at least ten, have gone from the phone or from Dropbox, sync now stops and asks before deleting them from the other side. It says how many notes it is about, deletes none of them while it waits, and goes on syncing the rest. In Settings, the location's menu offers to bring them back or let them go. Notes you move, into an Archive folder for example, are not counted: they move on the other side as before.
- **The phone asks before deleting every note from Dropbox** — If the notes folder on a phone was emptied, or deleted and made again under the same name, while the app was closed, the next sync took that as every note deleted and removed them all from Dropbox. It now leaves Dropbox as it is and says that this phone no longer has the files. In Settings, the location's menu offers "Bring back to this phone" and "Delete from Dropbox". It asks whenever none of the synced notes are left on the phone, so also after you delete the only one yourself. Notes deleted a few at a time still sync as before.
- **Drag notes, folders and pins on Home** — Hold a row until it lifts, then drag it: it rides just above your finger, and the folder under your finger lights up to show where it will go. Rest on a closed folder and it opens, so you can go deeper. While you carry something out of a folder, a "Move to" bar at the top puts it at the top level. Drag a pinned note up or down to change the order, or drag a note into Pinned to pin it; a pinned note dropped on a folder moves there and stays pinned. Near the top or bottom edge the list scrolls. Let go without moving and the row's menu opens, as before; let go where nothing is lit and nothing moves. Notes and folders keep their automatic order.
- **A tap at the end of a code block's first line no longer copies it** — The language and copy buttons are hidden until you tap a code block, but a tap that landed where one of them was about to appear pressed it: the code was copied, or the language list opened, and the cursor was not placed. The first tap now puts the cursor in the code and shows the buttons; the next tap on a button uses it.

## v0.25.0 — 2026-12-25

### Improvements

- **Pinned notes** — Pin a note from its ··· menu, its right-click menu or with ⇧⌘P, and it appears in a Pinned section at the top of the sidebar, a second way to reach it: the note stays where it is in its folder. Click the word Pinned to fold the section away. Two pinned notes with the same name show their folders. The pins are kept in the storage location itself (a small file, `.boojy/pinned.json`), so they follow a note you rename or move and survive a reinstall. Deleting a pinned note unpins it; Undo puts it back, pinned where it was. Pinned and the location's name now scroll with the list, with the location's name staying at the top.
- **Pinned notes keep the order you give them** — Drag a pinned note up or down and the others step aside; it stays where you let go. Drag a note from the list into Pinned and a teal line shows where it will be pinned (hover over a folded Pinned and it opens). A pinned note dragged onto a folder moves the note there and keeps it pinned; letting go just past the last pin does nothing, so an overshoot never moves a note. With the keyboard, Pinned is one Tab stop: ↑ and ↓ walk the pins, Enter opens one, ⇧F10 opens its menu and ⌘⇧↑ / ⌘⇧↓ move it.
- **Pinned notes on the phone, the same as on the Mac** — The Android app now shows the Pinned section on Home, under the recent cards, and a note's menu has Pin and Unpin. The pins sync through Dropbox with the notes, in the order you gave them on the desktop. If you pin on the phone and on the Mac before they have synced, both changes are kept: nothing you pinned is lost and nothing you unpinned comes back. Deleting every note from the Dropbox folder still asks before removing anything from the phone, even though the small pin file is left behind.
- **Dragging in the sidebar moves only where it shows** — A note or folder dragged in the sidebar now goes only into the folder that is lit, or to the top level when the location's name is lit; the empty space under the list lights that name too. Letting go anywhere else (on another note, outside the sidebar) puts it back; it used to move to the top level. A row lights only if the drop would actually move something.
- **A calmer drag** — The destination is the only row filled, in the ordinary grey with no outline (the open note gives up its own grey while you drag), the row you picked up stays in place, faded, and a small label with its name follows just below the pointer so it never covers where you are aiming. Other rows no longer light up or show their buttons while you drag. A cancelled drag slides the label back to where it came from.
- **Folders open as you hover** — Hold a dragged note or folder over a closed folder for half a second and it opens, so you can drop deeper. Folders you only pass over stay shut, and a cancelled drag closes the ones it opened.
- **Smoother scrolling while dragging** — The list scrolls gently when the pointer nears its top or bottom edge, at the same speed on every display, and what is lit keeps up with the list as it moves.
- **Android: recent notes in one row** — Home shows the six notes you edited last as a row of cards you swipe sideways, two in view with the edge of the next, in place of the grid of four. The list under them starts higher.
- **Android: Home's list runs to the bottom of the screen** — The Recently Deleted row at the foot is gone; it is now in Home's ··· menu, above Settings, and opens the same list. New note stays where it was, and the last row scrolls clear of it. Rows are a touch closer together.
- **Android: a notice no longer covers New note** — On Home, notices such as "Dropbox sign-in has expired" now appear above the New note button instead of over it.
- **Calmer code** — `Inline code` and code blocks no longer have an outline. In Dark a code block is now a step lighter than the page, as inline code is, instead of darker, and comments in code are a little brighter to match.
- **Shorter code blocks** — A one-line block is about a third shorter. The language and copy buttons now sit on the first line, at its right, and get out of the way while you type; move the pointer, or tap, to bring them back.

### Fixes

- **Code is never cut off** — A code block showed only part of its code after the window was made narrower, or, on Android, when the app started on a note with a long line of code. It now always shows all of it. Your files were never affected.
- **Code with text over several lines is drawn on the right lines** — In a code block, a JavaScript template string (between backticks) that ran over several lines was drawn with extra line breaks, so the code below it moved down, away from the cursor, and its last lines could be hidden. Your files were never affected.
- **The drag label sits under the pointer at any interface size** — Above 100% it drifted away from the pointer.

## v0.24.0 — 2026-12-21

### Improvements

- **A note that shares its name can be linked** — With `Gamma` at the top of your notes and another `Gamma` in a folder, a link to the first was written `[[Gamma]]`, drawn dashed, and could never be fixed. A plain `[[Name]]` that several notes share now means the one nearest the top, as in Obsidian; the others are linked by their folder, as before. Two namesakes equally deep are still a tie: the link is dashed and a click asks which. Renaming or moving a note now also updates these links.
- **New names can always be linked** — `#`, `^`, `[` and `]` in the name of a new note, folder or attachment are now written `_`, as `|` already was, because a link cannot hold them: `[[C# notes]]` means a heading in a note called `C`. A file that already has such a name keeps it until you edit its name. Search and the link picker no longer offer to create a note under a name they could not keep.
- **Notes with `#`, `^`, `[`, `]` or `|` in their name can be linked** — For a file that already has such a name (made in Finder, or before this version), the link picker now writes a Markdown link, `[C# notes](C%23%20notes.md)`, which works here, in Obsidian and elsewhere. It used to write a link that pointed nowhere.
- **A tag inside a comment is a tag you can see** — `%%todo #later%%` listed `#later` in Search and the tag menu, but the note showed it as plain grey text. It is now drawn as a tag inside the comment, as in Obsidian, and a click on it searches. The rest of a comment is still shown exactly as written. The same goes for a tag inside an inline footnote, `^[see #source]`.

### Fixes

- **Tab and Escape in Search** — Tab used to carry the keyboard out of the search palette to the window behind it, and Escape only closed the palette while its text field had the keyboard, so a click on "Recent" or on empty space left it stuck open. Tab now stays inside, Escape closes it from anywhere, and a click on empty space leaves you typing in the field. The folder menu under a note's path keeps Tab in the same way.
- **The cursor comes back after Search** — Closing Search with Escape left the keyboard nowhere, so you had to click into the note before typing. The cursor now returns to where it was.
- **Shift+Tab in a code block no longer sets up an overwrite** — With no selection, Shift+Tab removed only part of the line's indent and left the line selected, so the next key replaced it; at the start of a line it did nothing. It now removes the indent of the whole line and leaves the cursor in place. Tab and Shift+Tab over a selection that ends at the start of a line leave that line alone.
- **Up and Down move through a long wrapped line of code or a formula** — In a code block, or a formula's source, a line long enough to wrap counted as one row, so Up from its last row jumped out of the block (and closed the formula). The arrows now leave only from the first and last rows you see.
- **AltGr characters type on Windows** — On keyboard layouts that type a backslash with AltGr (German, Spanish, Nordic), the key toggled the sidebar and typed nothing. Not checked on a Windows machine yet.
- **The cursor lands where the edit happened** — After deleting or typing over a selection that ran across two blocks, the cursor sat too far right whenever the first line had bold, a link or a footnote reference before the cut, so the next letters went into the middle of a word. The same happened after pasting several lines that ended in formatted text. It now sits exactly at the join.
- **Pasting a note's text no longer makes a Properties block mid-note** — Text that began with `---`, some lines and `---` (a note copied whole from Obsidian or another editor) was pasted as a Properties block wherever the cursor stood, and that block turned into a divider and plain text the next time the note was opened. Mid-note it is now pasted as that divider and text from the start. Pasted into the empty first line of a note, it is still the note's properties.
- **A Markdown link to a name holding `#` opens its note** — `[text](C%23%20notes.md)` did nothing when clicked.
- **A dragged block no longer takes another item's nested items** — Dropping a block between a list item and the items nested under it made those items the dropped block's own. The drop now lands after them, and the line that shows where it will land says so while you drag. An item dragged from the same level still lands among them. A picture dropped there from Finder follows the same rule.

### Android (in testing)

- **The phone asks before removing every note** — If the Dropbox folder a phone syncs with was deleted, renamed, moved or emptied, the phone took that as every note deleted and moved them all to Recently Deleted. It now leaves them where they are and says that Dropbox no longer has them. In Settings, the location's menu offers "Put back in Dropbox" and "Remove from this phone". Notes deleted a few at a time still go as before, and anything new on the phone keeps syncing meanwhile.
- **The phone shows when it is syncing** — Sync at work showed only inside Home's ··· menu, so notes could change on Home with nothing to say why. Two arrows now turn at the end of the Search field while a sync runs, and end in a tick for a moment. A sync too quick to notice shows nothing, and so does a phone with no Dropbox. A problem is still the dot on the ··· and its menu.
- **The phone opens faster** — Every start read all your notes in full before Home could list them, which took about half of the two seconds before Home appeared with 300 notes. The phone now keeps a private copy of each note's text and reads only the notes that changed since, so Home appears in about 1.3 seconds on a Pixel 8a. A note changed by sync or another app is still read from its file, every note is checked against its file a few seconds after Home appears, and a save still checks the file first. The copy is in the app's own storage and is not synced.
- **The phone's first sync after opening is quicker** — Opening the app read every folder in Recently Deleted and every note in the vault before sync could fetch anything, so a note changed on another device took many seconds to appear. Folders in Recently Deleted are now read once, not at every start, and the app remembers what it knows about each file between starts, so it re-reads only what changed. On a Pixel 8a with 300 notes the first sync went from about 6.5 seconds to under 3.
- **A change made elsewhere reaches the phone sooner after opening** — On opening, the phone checked the Dropbox account, then asked Dropbox what had changed, then read its own files, each waiting for the one before. It now asks Dropbox both questions together and reads its files meanwhile. On a Pixel 8a on Wi-Fi with 34 notes, a change waiting in Dropbox shows about 3 seconds after opening the app, where it took a little over 4, and a sync with nothing to fetch ends at under 2 seconds, where it took over 2.5. Nothing Dropbox says is kept or acted on until the account check has passed, and a note you change during a sync is still never overwritten.
- **The phone's Home opens with its notes** — Opening the app showed a blank page after the launch screen, then Home's top row over an empty list, then the notes. The launch screen now stays until Home is drawn with its notes, so the app appears once, already full, and no later than the notes used to arrive. A very large or slow folder still shows Home first and fills it after.

## v0.23.1 — 2026-11-16

### Fixes

- **A link whose text holds a wikilink or a picture follows a rename** — `[see [[Beta]]](Beta.md)` and `[![cover](cover.png)](Beta.md)` were left pointing at the old name when Beta was renamed or moved. Both are now rewritten like any other link.
- **A rename says when a note's links could not be updated** — If a note's "Before link update" version could not be saved, its links are left as they were, as before. The message used to report success, or say nothing at all; it now says how many notes were left with their old links, and stays until closed.
- **Less work while typing** — Each pause in typing redrew the whole note once more than it needed to, since the Back and Forward arrows were added. Most noticeable in long notes.

### Android (in testing)

- **A save that failed no longer comes back over newer text** — With notes in a folder you picked, a save that failed left a safety copy behind, and the next start wrote it over whatever you had typed since. It could also bring back a note you had renamed or deleted. The copy is now dropped as soon as the note is saved again, renamed or deleted.
- **Choosing the notes folder again never empties Dropbox** — After "Boojy Notes can't reach your notes folder", choosing an empty or different folder made sync treat every note as deleted and remove them all from Dropbox. Sync now starts afresh after that screen: notes missing from the folder are downloaded again, and nothing is deleted.
- **Move to a folder refuses a folder another storage location uses** — A location added since the app was opened was missed, so two locations could end up sharing one folder.

## v0.23.0 — 2026-11-15

### Improvements

- **Links follow a rename or a move** — Rename a note or a folder, or move one, and the links to it in your other notes keep working: `[[Beta]]`, `[[Beta#Intro|alias]]`, `![[Beta]]` and `[text](Beta.md)` are rewritten to the new name. A message says how many links changed, and each note that was rewritten keeps a "Before link update" entry in its version history. Before, those links were left pointing at nothing. Only a rename or move made in the app is followed; one made in Finder or by a sync is not.
- **Underscore emphasis is drawn** — `_italic_` and `__bold__` now show as italic and bold, as they do in Obsidian and most other editors, where they used to show stray underscores. Editing in or beside them leaves the underscores in the file.
- **A Markdown link to a note or file opens it** — `[notes](Folder/Note.md#Heading)` used to do nothing when clicked. It now opens the note, at the heading if it names one, or a PDF or picture in the note's place.
- **A file that isn't a note shows its type** — A PDF or picture in the sidebar now has a small tag at the right (`PDF`, `PNG`) in place of an icon, its name starts on the same column as a note's, and a long name is cut while the tag stays whole.
- **An unnamed note's name is easier to find** — While a note has no name and the cursor is in it, `Untitled` stands on a grey field, where it used to be a very faint label. A named note's name looks as it did.
- **The note starts a little higher** — New note and the note's first line sit closer to the top of the window, and a heading that opens a note no longer makes the block handle jump.
- **Deep folders keep room for their names** — Each level of folders in the sidebar now steps in by less, so a note five folders down still shows most of its name where it used to be cut short. The line beside an open folder's contents now drops from the folder's left edge, a clear step before what is inside it, and no longer shows through the highlight of the row you point at or have open. The folder menu under a note's path steps the same way, and the phone's list a little wider, to suit its taller rows.
- **Hovering "Notes" lights its N** — Resting the pointer anywhere on the Notes wordmark at the top of the sidebar now makes its teal N a little richer and brighter, and leaves the rest of the word as it is. The whole word used to fade instead, which made it look less like something to click. A click anywhere on the word still opens Settings.
- **New app icon** — The icon is now the teal N by itself on its light tile, softly shaded, so it reads at a glance in the Dock, on the taskbar and on the phone's home screen, where the word "Notes" had become too small to read. The N in the sidebar's "Notes" and on the phone's Home has the same shading.

### Fixes

- **Pointing at a note or folder in the sidebar highlights it at once** — The highlight used to fade in and out, so it trailed a little behind the pointer as you moved down the list. On the desktop it now appears and goes immediately.
- **"Notes" lines up with the list under it** — In full screen, and on Windows and Linux, the Notes wordmark at the top of the sidebar sat a little left of New note and the notes below it. Its N now stands on the same line.
- **New folder and Sort no longer touch the first note** — Their highlight, when you point at them, used to meet the top of the first row in the list. The list now starts a little lower.
- **Changing the interface size no longer makes the note jump** — With ⌘+ or ⌘− (or the control in Settings), the note's text used to jump to one side and then slide back to the middle. It now lands in place at once.
- **The window's red, yellow and green buttons stay in line with "Notes" at every interface size** — On a Mac, at any size but 100%, the three buttons stood under the Notes wordmark (smaller sizes) or above and well left of it (larger ones). They now move with the row as you change the size, and the wordmark keeps a steady gap after them that grows a little with the interface.
- **Back and Forward keep up with quick presses** — Back pressed straight after opening a note could be ignored, two quick presses could count as one, and Forward after a quick Back from a heading link could land on the note's top. Each press is now one step, to the place you left.

### Android (in testing)

- **Works without Dropbox** — The app opens straight to its notes; there is no sign-in screen. Dropbox is optional, connected from Settings, and disconnecting leaves your notes on the phone.
- **Your notes can live in a folder you can see** — A new install asks where to keep its notes: a folder on the phone that the Files app and other apps can reach, or inside the app. Notes kept inside the app can be moved to a folder later, from Settings. Changes another app makes in that folder show up without a restart.
- **Storage locations** — As on the desktop, the phone can hold more than one set of notes. Settings lists them, each with where it is and whether it syncs with Dropbox, and is where you switch between them and add, rename or remove one.
- **Settings is a page of its own** — Storage locations, appearance and interface size, on one page reached from Home. The interface size now reads 100% for the size the phone was designed at.
- **Home shows the notes you edited last** — Up to four cards at the top of Home, each with the note's name, its first lines, and its folder and time. New note is a teal button at the foot, and an empty Home says "No notes yet".
- **Connecting Dropbox asks which folder** — If your Dropbox already holds folders of notes, connecting asks which one to sync, or all of them; with none, nothing is asked. A first sync shows a count ("34 of 180 files") and brings notes down before pictures and other files. Settings says where the folder is on a computer.
- **The phone's Home has one top row** — The row under it, with the storage location's name, New folder and Sort, is gone, so a line more of your notes fits. Its controls are in one menu under the ··· at the top right, which replaces the cog: the location's name with how sync is (tap it to sync now, or to sign in again when that is what's wrong; the arrows turn while it works and end in a tick), New folder, the two sort orders, and Settings. A dot on the ··· means sync needs you. The N no longer opens Settings; tapping it takes the list back to its top, and changing storage location is done in Settings alone.
- **The phone moves between Home and a note** — Opening a note now slides it in from the right over Home, and going back sends it out the way it came, quicker. The two screens used to swap in an instant. With Android's Remove animations setting on, they still do.
- **The phone's Home no longer greys the note you last opened** — Its row in the list kept a grey background, which looked like a press that had never let go. Every row on Home now looks the same until you touch one.
- **On the phone, New note leaves nothing behind if you don't type** — Tapping New note and going back without writing anything used to leave an empty note called Untitled in the list. The note is now kept only once it has its first character, in its name or its text.

## v0.22.0 — 2026-11-09

### Improvements

- **Footnotes** — Footnotes are numbered as in Obsidian's Reading view while you edit: a reference like `[^flour]` shows as `[1]`, numbered in the order footnotes are first referenced, and the arrow keys and copying treat it as one character (copied, it's still `[^flour]`). Backspace after it removes just the closing `]`, so it turns back into `[^flour` to edit; type the `]` again and it's a number again. Each footnote line shows its number, an unused one a dash (its label appears above it when you point at it or put the cursor there), and the footnotes at the end of a note sit under a thin divider. Nothing in the file is renumbered or moved. Rest the pointer on a reference to read its footnote; click it to go there, and ↩ after the footnote brings you back to that reference. Right-click a reference to edit its label. To add one, type `[^`: the next number appears faintly after the cursor, and Enter or Tab puts it in and opens a small panel under it where you write the footnote, without leaving your line (Done adds it at the end of the note; Escape writes nothing). Typing a name of your own, like `[^source]`, opens the same panel, and so does **Format › Insert Footnote** (also in the right-click menu). A reference with no footnote yet (shown in grey) opens it too when you click it, or choose **Write footnote** from its right-click menu. Clicking away, switching notes or quitting keeps what you wrote, and if the line changed meanwhile (another app or a sync edited it), a notice keeps the text for you to copy; `/footnote` on an empty line starts a new footnote. An inline footnote `^[…]` is shown in grey, and a footnote's later paragraphs move, copy and delete with it. **Move footnotes to bottom** (right-click, or **Format › Move Footnotes to Bottom**) gathers every footnote under the note's last line in number order (a footnote that's all that separates two lists stays, so they stay two lists); the note as it was is kept first in its version history as "Before moving footnotes", and one ⌘Z puts it all back.
- **Callouts look and read as they do in Obsidian** — A callout with no title now shows its type as the title, the way Obsidian does (`[!important]` reads Important), without writing anything into the file, and changing a callout's type no longer adds a title you didn't type. `[!failure]`, `[!fail]` and `[!missing]` are a red type of their own. Each type takes Obsidian's colour on a lighter background, and the text inside reads like the rest of the note. The menu for choosing a type is the same menu as everywhere else, each type with its coloured icon.
- **Callouts fold** — A callout written `[!type]-` opens folded, and `[!type]+` opens unfolded, as in Obsidian. The arrow after its title folds and unfolds it (Tab reaches it, and Enter or Space works it); folding never changes the file. A folded callout's text is out of the cursor's way, the arrow keys step over it, and Find opens it to show a match. To make any callout foldable, choose **Make foldable** in its handle's menu (it starts folded); **Always open** takes the fold away. Both undo with ⌘Z.
- **Markdown in a code block is coloured like the Markdown view** — A `markdown` or `md` code block now colours headings, list markers, links and tags as the Markdown view does, and a callout's `[!type]` stands out wherever it really starts a callout.
- **An embed's link is easier to edit** — Click an embed and its link opens underneath with a visible cursor and a Done button; Enter, Done or Escape closes it and leaves the embed picked, so Backspace still removes it. Edit link in the handle's menu opens it from the keyboard, and arrowing onto an embed just picks it.
- **Comments with `%%`** — Text between `%%` and `%%` in a paragraph, list item, heading, quote, table cell or callout shows muted and exactly as typed, as in Obsidian: bold, links and tags inside it do nothing. The closing `%%` greys it as you type, and removing either marker makes it ordinary text again. Search still finds what a comment says.
- **A tag has its own menu** — Right-click a tag (or hold it on the phone) for Search #tag and Edit tag, then Cut and Copy; right-click takes the whole tag. Edit tag selects its name, so typing renames that one tag; while you're editing it, a click places the cursor instead of searching, and Enter jumps past it. A click on a tag still searches.
- **A code block has its own icon** — a boxed `<>` in the `/` menu, Turn into and the code block's menu, so the plain `<>` means inline code only.

### Fixes

- **A pasted `#tag` shows as a tag straight away** — it used to stay plain text until you switched notes and back.
- **A tag with no suggestions no longer swallows your next click.**
- **A one-line code block has no empty line under it** — and code blocks are a little tighter.
- **On Windows, pasting formatted text stays on its line** — copying part of a line (bold, a link, a tag, a footnote) and pasting it into a line, from the keyboard or the right-click menu, used to start a new paragraph on Windows.
- **A callout's handle sits at its top** — level with the top of its box, also when the title is empty (it used to drop to the first line of text), and an embed showing a callout keeps its handle at the embed's own top.
- **Clicking a tag suggestion completes the tag** — it used to just close the list, so only Enter or Tab worked.
- **Dragging lines you selected brings what's nested under them** — selecting text down into a list item and dragging by its handle used to leave the items nested under it behind.
- **The Back arrow lights up after a jump within a note** — after following a link to a heading in the same note, the ← beside the note's name stayed grey, though ⌘[ worked.
- **A note renamed in Finder isn't written again** — after a rename or move outside the app, switching to another app rewrote the file (a sync service then saw a new file), and the next edit to it from another app made a conflicted copy.
- **The text before a big delete is always kept in Version History** — a delete made within an hour of your last edit session could lose that safety version when the session's Autosave was merged.
- **A save on a full disk fails instead of cutting the note short** — it now says it failed and leaves the file as it was.
- **Starting with the notes folder missing works** — on a first run, or with the folder on a drive that isn't connected, closing the window and clicking the Dock icon didn't bring it back, and the app didn't check for updates.
- **Cells copied from a spreadsheet paste as text** — Numbers and Excel put a picture of the cells on the clipboard too, and that picture was pasted (and saved as an attachment) instead of the text.
- **Pasting into a table cell spreads over cells only for tab-separated text** — what spreadsheets copy; a two-line address or a sentence with a comma used to be split on every comma.
- **⌘K puts a note named like a web address first** — typing `Node.js` used to offer "Link to Node.js" above your note of that name, and Enter picked the web link.
- **An embedded note offers no edits it can't make** — inside an embed, a callout's type picker, a code block's language menu and Delete no longer appear.
- **Backspace in a callout of only spaces deletes a space** — it used to jump to the title and leave the spaces.
- **Duplicate doesn't copy a paragraph's `^id`** — two blocks with one ID made a link to it reach the copy.

### Android (in testing)

- **A Footnote key** — More blocks, on the bar above the keyboard, has Footnote where Diagram was: it puts the next number at the cursor and opens the panel to write the footnote (typing `[^` is two keyboard layers away). `/diagram` still makes a diagram.

## v0.21.0 — 2026-11-05

### Improvements

- **Your note's properties, as rows you can edit** — The block at the top of a note between `---` lines (what Obsidian calls properties) now shows as a quiet Properties section instead of a grey box of YAML: one row per property, with a small icon for its type (text, list, number, checkbox, date, date and time, tags). Click a name to rename it, a value to edit it, or the icon to change its type or remove it; lists and tags are edited one item at a time. **Add property**, `/properties`, or typing `---` on a note's first line adds one, offering the names your other notes use. Each change rewrites only that property's own text, so the rest of the file, comments included, stays exactly as written, and one ⌘Z undoes it. Properties the rows can't read safely open as YAML instead, never changed behind your back. The section folds, and each note remembers whether it's folded.
- **Tags in properties count as tags** — A note tagged only in its properties (`tags: [demo]`, as Obsidian writes it) now shows under `#demo` in Search, the tag filter and the tag suggestions.
- **Embedded notes look like the real thing** — `![[Markdown Guide#Quotes]]`, `![[#^first-block]]` and `![[Note]]` now show the embedded section, paragraph or note exactly as it looks in its own note (real headings, code blocks, quotes, tables, pictures and maths), whole rather than the first few lines, set apart by a thin grey line. You can select and copy text in it, and links inside it go where they go in the original. An arrow in the corner opens the original (its tooltip says where). The content can't be edited here: try, and the arrow tells you where to edit it. Click an embed to pick it and its link opens underneath, where you can change it and watch the embed update as you type; arrows stop on an embed, and Backspace below one picks it before removing it.
- **Links to a heading take you to it** — Clicking a link like `[[Markdown Guide#Tables]]` opens the note scrolled to its Tables heading, with that whole section briefly tinted, and `[[#Callouts]]` does the same within the note you're in. Headings are found the way Obsidian finds them, so bold or punctuation in a heading, or a different case in the link, doesn't matter, and `[[Guide#Second#Widths]]` reaches a heading that shares its name with another. Back and Forward (⌘[ ⌘]) step across these jumps, even inside one note. A heading that isn't there opens the note at its top (or, in the note you're in, leaves you where you are) and says so. These links now read as Obsidian shows them, Markdown Guide > Tables and Callouts, and the file keeps exactly what you wrote.
- **Links to a paragraph take you to it** — A paragraph, heading or list item can carry an ID at its end, like `^first-block`, as in Obsidian, and `[[#^first-block]]` (or `[[Note#^first-block]]` from another note) now jumps to it and briefly tints it. An ID on a line of its own after a list, quote or table links to the whole of it. Back returns to where you were, and an ID that isn't there says so. The ID itself is drawn in quiet grey, and the file keeps exactly what you wrote.
- **Select blocks by drawing a box** — Press in the empty space left of the note, in the strip just left of a block, or in a gap between blocks, and drag: a box follows the pointer and selects every block it touches, ready to delete, copy or cut together. The page scrolls when you hold the box near its top or bottom, and Escape cancels. A drag that starts in the text, or just right of a line, still selects text, and pressing Escape then turns that selection into whole blocks.
- **A wider line and quieter bold** — The note column fits about 95 characters a line instead of 88, closer to Obsidian and Notion, with a little more space between paragraphs. Bold is now semibold, so it picks out a phrase without being the loudest thing on the page, and code blocks have the same space below their code as above it.
- **Rounder tag pills** — `#tags` are fully rounded pills with more room around the text, and in the light theme their teal is stronger, while staying easy to read.

### Fixes

- **A Boojy Notes built on your own Mac can update itself** — Check for Updates now works in a build made outside Boojy's release pipeline; before, it had nowhere to look.
- **A fence shown inside a Markdown code block draws cleanly** — A code block in Markdown that shows another fence no longer draws a stray grey box around part of it, and its colours line up with the text.
- **Tag pills sit centred on their line** — They sat half a pixel low, in the note and in Properties alike.
- **Dragging several blocks no longer jumps, and a nested item's handle sits beside it** — With a few blocks selected, dragging from any of their handles now lifts them exactly where they are, instead of jumping down to the handle you grabbed; this works the same with a hold on the phone. A nested list item's handle now stands in line under the bullet, number or box of the item it's nested in, the deeper ones further in, so it's clear which item it moves. In a long numbered list the handle no longer covers a number like `100.`.
- **The block menu acts on everything selected** — Opening a block's menu from its handle (a click, a right-click, or a hold on the phone) on blocks you've already selected now applies Turn into, Duplicate, Copy and Delete to all of them, not just the one you clicked. The same goes for the lines a text selection runs through: select a few bullets' text, click a handle and choose To-do list, and they all become to-dos, with one Undo turning them back. A selected list item still brings the items nested under it.

## v0.20.0 — 2026-11-01

### Improvements

- **Code between backticks shows exactly what you typed** — Anything inside `` ` `` marks now reads literally, in paragraphs, table cells and callouts, as Obsidian shows it: `` `**bold**` `` shows the stars, `` `[[Note]]` `` is no link. Backtick runs follow the Markdown standard, so ``` `` `code` `` ``` shows its inner backticks. A code span you don't touch keeps its exact spelling in the file, an edited one changes only what you changed, and spaces inside code are no longer squeezed together. Bold, italic and the other formats don't apply inside code; ⌘E still turns it off.
- **Spelling on a Mac respects your languages** — A word is underlined only when every language in your Mac's language list rejects it, so a short English item in a mixed note, or a Spanish word in an English sentence, is no longer marked wrong, and a misspelling no longer slips through by being read as another language. Right-click suggestions come from the sentence's own language first.
- **Quieter marks, one link colour** — A ticked to-do's line through is half as strong, so the words stay readable; `~~struck~~` text keeps its full line. Links to notes now have a solid underline, like web links, in the same teal; the ↗ beside a web link is easier to see and sits next to the last letter. A dashed grey underline now means only a link to a note that doesn't exist.
- **Formatting typed in a table or callout converts at once** — Typing the closing `**`, `*`, `~~`, `==` or `` ` `` in a table cell or a callout turns the text bold, italic and so on straight away, as it does in a paragraph.
- **The Markdown view is easier to scan** — Show Markdown now colours a note by what each part is, the way a code editor does but in Boojy's own calm palette: a heading's `#` in teal with the words in bold, list and to-do markers in plum, links, wikilinks and tags in teal as they are in the formatted view, quotes in a softer grey, and code inside a fence in its language's colours. Each computer's own monospace font is used (SF Mono on a Mac, Cascadia Mono on Windows), with the lines a little closer together. Code comments in the light theme, and in the code blocks' own colours, are now dark enough to read comfortably.
- **Backslash escapes look like what they mean** — A line such as `\*not italic\*` now shows as plain stars around the words, the way Obsidian and other Markdown apps show it, while the file keeps its backslashes. Each escaped symbol behaves as one character: the arrow keys step over it, Backspace removes it whole, and typing `\` then a symbol makes one. This covers every punctuation mark, so a line you typed as `- not a list` inside a paragraph also reads back without the backslash Boojy saves in front of it.
- **Back and Forward return you to your place** — Going back or forward to a note (← →, ⌘[ ⌘]) puts you where you were: the same part of the page, and the text cursor too if it was on screen, so you can keep typing. Each visit keeps its own place. Opening a note from the sidebar, Search or a link works as before. A note you'd left in the Markdown view opens at the top.
- **Shortcuts line up in Turn into** — In a block's Turn into menu, and the table's alignment menu, the tick beside the current choice has its own space, so the shortcuts stand in one straight column. Numbered list now comes before Bullet list there and in Format → List, so the shortcuts read in order, ⌘7 then ⌘8.
- **More code languages** — Code blocks now offer C#, C++, Java, LaTeX, Markdown and R, coloured as you type. Short names work too: a block marked `md`, `tex`, `cs` or `c++` reads as its language, and the file keeps the word you typed. The menu shows about ten at a time and scrolls, opening at the block's current language. A block with no language now reads "Plain text".
- **Quieter menus** — The tick beside the chosen item in a menu is now the text colour instead of teal.
- **Code block toolbar** — The language name uses the app's normal font, and hovering it says "Change language".
- **A narrower slash menu** — The menu that opens when you type `/` is a little narrower, so it covers less of the note.

### Fixes

- **Formatting ends with its text** — Deleting all of some bold (or italic, code…) text and typing on no longer makes the new words bold too, on screen or in the file. Deleting part of it, or typing over a selection, keeps the formatting as before. ⌘B right after deleting bold text now turns bold on rather than off.
- **Every undo changes something** — After typing, pausing and pressing Enter, one ⌘Z could seem to do nothing. Enter splitting a line and Backspace joining two are now one undo step each.
- **Retyping deleted code is plain text** — Deleting a code span's text and typing on no longer shows the new words in the code look.
- **Edited table rows line up** — In a table lined up but for one long row, a row you edit is padded to the columns like its neighbours. A plainly written table stays plain.
- **The Markdown view keeps your place** — Scrolled down a note and switched to Show Markdown, the view could jump to the top of the note instead of staying where you were. It happened when a code block or a heading was at the top of the window. Now the same part of the note stays where it was, both ways.
- **Menus that scroll stay still under the pointer** — In the code block's language menu, moving the pointer onto a row half hidden at the top or bottom no longer slides the list. The arrow keys still scroll it to follow the highlight.
- **Two names for one file** — When a note's file also had a second name (a hard link) and another app deleted one name, Boojy could take the other note for the deleted one moved, and write its text there. Notes are now told apart exactly.
- **The grip beside a code block** — The grip for moving a code block or diagram now sits level with its language and copy buttons at the top of the box, not beside the first line of code lower down.

## v0.19.0 — 2026-10-30

### Features

- **Open Markdown files from Finder** — Boojy Notes appears in Finder's Open With menu for `.md` files, and you can make it the default (select a file, Get Info, Open with, Change All). A note in one of your storage locations opens as if you'd clicked it in the sidebar; if it's in another location, Boojy switches there first, saving anything you'd typed. On Windows and Linux, a file given to the app opens the same way.
- **Edit a Markdown file from anywhere** — A `.md` file outside your storage locations, such as one in Downloads, opens on its own and is edited in place. The top row shows its folder, renaming it renames the file in that folder, and a change made in another app shows up; if you were typing at the time, both versions are kept. It isn't listed in the sidebar, search, tags or links, and Version History isn't kept for it. Pictures can't be added to it yet.
- **Back and Forward** — Two arrows at the left of the note's top row step through the notes and files you've opened, as ⌘[ and ⌘] do. An arrow fades when there's nowhere to go.
- **⌘Enter ticks a to-do** — With the cursor in a to-do, ⌘Enter (Ctrl+Enter on Windows and Linux) ticks it, and pressing it again unticks it. With several lines selected, their to-dos go one way together. Format → Check Off does the same.
- **Each note keeps its own Markdown view** — Showing a note as Markdown (⌘/) now applies to that note only, and is remembered through a restart. Other notes still open formatted.
- **Words and when edited** — A note's ··· menu ends with its word count and when it was last edited, such as "1,632 words · Edited 12 min ago".
- **Cut, Copy and Paste in every field** — Search, the note's name, a rename and Settings' fields now have the right-click menu the note has. So does the Markdown view.
- **An update that's ready says so** — When a new version has downloaded, a notice offers Restart. Your edits are saved first.

### Improvements

- **Pictures and files are found where Obsidian finds them** — A picture or file in a note is looked for as Obsidian looks: the path as written, the note's own folder, then anywhere in the storage location by name. Notes brought over from Obsidian show their pictures instead of "Not found". The Markdown is never changed.
- **An outside edit keeps your place** — When another app or an AI tool edits the note you have open, the note updates in place and your cursor stays where it was. Before, the note was rebuilt and your next keystroke started a new paragraph at the end.
- **A note deleted outside the app can be restored** — A note another app deletes goes to Recently Deleted for 30 days. If it was the note you had open, it stays on screen, read-only, with a notice and Restore.
- **Tables wrap at words** — A narrow table no longer breaks words in half, short columns such as codes and numbers stay on one line, and the header row has a faint grey background.
- **Calmer buttons** — Every button is now bordered and neutral, with the main action in bold and Delete in red text, never filled with teal or red. In menus, Delete turns red only while it's highlighted.
- **Note embeds find their note** — `![[Folder/Note]]` now finds the note, a name two notes share says so instead of guessing, and an embed shows the note's latest text. A file block opens its file in the note's place, and its menu adds Open in Default App.
- **Pictures appear at once** — Reopening a note draws its pictures straight away, so the text no longer jumps as they load.
- **Full screen** — The title in full screen's top strip is centred, and the menu bar's menus and dialogs follow the app's Light or Dark theme instead of the Mac's.
- **A 24-hour clock shows 09:05** — Times in Version History and the ··· menu use two digits for the hour on a 24-hour clock, as the Mac's clock does.

### Bug Fixes

- On Android, Home’s menu fits at large interface sizes. Scroll to reach Settings on a short screen.

- **A keystroke is never lost when a note changes outside** — If a note changed on disk while you were typing, a keystroke typed at the moment the editor moved into the conflicted copy could be lost. It's now kept.
- **Typing through an outside rename** — If another app renamed the note you were typing in, a save could make the file again under its old name, leaving two files. Your typing now carries on into the renamed file.
- **Typing never damages a link or a code block** — Typing in a block could rewrite formatting inside a link's address (an `*` in a URL), or break a code block inside a quote or callout. Neither happens now.
- **Selections made with Shift+↓** — A selection made with Shift+↓ from the start of a line also counted the next line, so ⌘1 made three headings from two lines and Tab indented one item too many. Commands now act only on the lines the selection holds.
- **Back works from the first note** — After the app started, ⌘[ only worked once you'd opened a third note. It now works from the second.
- **No stray focus rings** — Closing Settings with Escape, or Shift-clicking a row, no longer shows a focus ring on something you didn't reach with the keyboard.
- **Smaller fixes** — Renaming a version in Version History: Escape now cancels and Enter saves once. Copy image, Show in Finder and Open act on the picture shown, wherever it's stored. A conflicted copy made just after midnight is named with the right day. The slash menu opens on its line at every interface size. ArrowUp on an empty line in a callout goes to the line above.

### Android (in testing)

- **Pictures found as on the computer** — The phone looks for a note's pictures and files the same way the computer now does.
- **Holding a row selects nothing** — Holding a note or folder on Home no longer selects its name.

## v0.18.0 — 2026-10-24

### Features

- **Maths blocks** — A `$$` block draws its formula where it sits, the way Obsidian and GitHub write it. Click it, or press Enter when it's selected, and its LaTeX opens in a panel underneath; the formula redraws as you type. Enter adds a line, and Shift+Enter, Esc, Done or a click away finishes. Make one with `$$` then Space or Enter, or `/maths`. If the LaTeX has a mistake, the last formula that worked stays, faded, with the reason underneath. A file's own spelling of a formula, such as `$$x$$` on one line, is kept until you change it.
- **Maths in a sentence** — `$x^2$` in a line of text draws as a formula as soon as you type the closing `$`, like `**bold**`. Prices stay text: `costs $5 and $10` is never a formula. The formula acts as one character: the arrows step over it, Backspace deletes it whole and ⌘Z brings it back. Click it to edit its LaTeX in a panel underneath. The file keeps `$x^2$` exactly as you wrote it.
- **A menu for LaTeX commands** — Typing `\` in a formula opens a short list of about 60 common commands, each with the symbol it draws and a plain word. It narrows as you type, by the command (`\fr` finds `\frac`) or by the word (`\fraction`, `\root`). Enter or Tab puts the command in with the cursor inside its first `{}`, and one ⌘Z takes it back out. Any other command still works when typed in full.
- **Mermaid diagrams** — A ```` ```mermaid ```` code block is drawn as a diagram, in Boojy's quiet style: flat rounded boxes, thin lines, small arrowheads. Click the drawing, or the `</>` button that appears when you point at it, and its code opens above the drawing, which redraws a moment after you stop typing; Shift+Enter or Esc finishes. A wide diagram shrinks to fit the page, down to about two thirds of its size, then scrolls sideways. Make one with ```` ```mermaid ```` then Space, or `/diagram`, or pick Mermaid in any code block's language menu. The file holds the code block exactly as written; the drawing is never saved, so other apps see the same diagram.
- **Diagrams full size** — Pointing at a diagram shows View full size (⤢), which opens it as large as the window allows, the way a picture's View full size does. Esc, ✕ or a click outside closes it.

### Improvements

- **One toolbar on every code block** — Pointing at a code block shows one small toolbar at its top right: the language, then copy. The code's first line now starts below it, so the toolbar never covers your code.

### Bug Fixes

- **A security update** — Electron, which Boojy Notes is built on, moves to 44.9.3 for a security fix about a compromised certificate authority.

### Android (in testing)

- **Maths and diagrams on the phone** — The More row above the keyboard now has Maths and Diagram, beside Table, Quote, Code block and Divider.

## v0.17.0 — 2026-10-21

### Improvements

- **Buttons light up clearly** — Pointing at Search, the sidebar toggle, the ··· and the other small buttons now shows the same grey as a selected note, instead of a grey so faint it was hard to see on the sidebar. The ··· stays lit while its menu is open.
- **Lists line up** — Bullets, to-dos and numbered items now share one column for their markers: a bullet sits in line with a to-do's tick box, every kind of item starts its text at the same place, and a nested item's marker sits under its parent's text.
- **A thin line between the sidebar and the note** — The sidebar now ends in a 1px line instead of a grey strip. Pointing at it or dragging it thickens it slightly, and while you drag, nothing else in the window lights up under the pointer. Scrollbars are a little easier to see, and the note's scrollbar starts below the top row instead of running behind the ··· button.
- **⌘ and a number turns a line into any kind** — ⌘1 to ⌘6 make it Heading 1 to 6, ⌘7 a numbered list, ⌘8 a bullet list, ⌘9 a to-do list, and ⌘0 plain text again (Ctrl on Windows and Linux). The key sets the kind rather than switching it on and off, so pressing ⌘2 on a Heading 2 leaves it alone. The keys are shown beside each item in the Format menu, where Headings 4 to 6 now sit under More Headings, and in a block's Turn into menu, where they work while the menu is open. **Actual Size, which resets the app's size, moves to ⇧⌘0** (Ctrl+Shift+0), since ⌘0 is now Text.

### Bug Fixes

- **Bullet points are round** — At an interface size other than 100%, and on the phone, a bullet's dot could come out a pixel narrower than it was tall, so it looked slightly squashed; a nested item's ring too. Both are now drawn as true circles at every size.
- **A misspelled word no longer cuts off its last letter** — The red dotted line under a misspelled word could slice the top off a letter leaning into the next character, such as the y in "boojy.", where the full stop tucks under it. The line is now drawn beneath the text rather than into it, so every letter stays whole. It looks the same as before.
- **Moving a list item with ⌘⇧↑ or ⌘⇧↓ brings its nested items** — Moving an item with the keyboard took only its own line: the items nested under it stayed behind and ended up under whichever item took its place. The item now moves with everything nested under it, past the next item and its nested items too, so every item keeps its parent, as dragging with the grip already did. A nested item moves among the items beside it; Tab and Shift+Tab still change its level. The cursor stays where it was in the text, and one ⌘Z undoes the move.

### Android (in testing)

The phone app isn't available to download yet; these are for the testing build.

- **Hold a block to move it** — On the phone, keeping a finger still on a paragraph, heading or list item picks it up: move it to drag it elsewhere in the note, or let go to open its menu (Turn into, Copy, Duplicate, Delete). Scrolling, tapping and double-tapping work as before.
- **A calmer bar above the keyboard** — The row of formatting buttons above the phone's keyboard is simpler, a list row appears while the cursor is in a list, and holding a button explains what it does instead of acting.
- **Boojy's own icon** — The Android app shows the Boojy Notes icon on the home screen and while it opens, instead of a placeholder.
- **Steadier syncing** — A file Dropbox won't take no longer stops the rest from syncing, renames that only change capitals sync both ways, and typing is saved when the app leaves the screen.
- **Taps on the phone feel like the rest of the app** — A tap shows a soft rounded grey under your finger that fades as you lift it, instead of Android's blue box, and nothing stays grey after the tap.
- **Pictures show on the phone** — Every picture in a note showed "Not found" on the phone, though it had synced: the phone didn't know where to load it from. Pictures now show as they do on the computer, at the width you set, and open full size. Home also stops listing the `attachments` folder, as the computer already did.
- **Scrolling on the phone no longer stops working** — Very occasionally, after holding a finger on a block, the note stopped scrolling until the app was restarted: the app missed the finger lifting and went on treating every later touch as part of the hold. A new touch now ends a hold whose finger has already gone.
- **Notes appear sooner when the phone app opens** — Your folders and notes took over three seconds to show after the app opened; they now show in about one. The phone was reading your notes in about 150 small steps, one after another; it now reads several at a time and skips steps it didn't need. Syncing after the app opens is about twice as fast for the same reason.

## v0.16.0 — 2026-10-17

### Bug Fixes

- **Bold and italic typed as you go stay bold in other apps** — Turning bold on with ⌘B and then typing a space before the word saved `** word**`, which Obsidian and other Markdown apps show as plain stars rather than bold. Turning bold off just after a space did the same at the other end (`**word **`). The space now goes outside the bold, so the file says `**word**`. Italic too.
- **A space at the end of a line no longer goes missing** — If a note was renamed outside Boojy Notes while you typed in it (by Dropbox, say, or in Finder), the space you had just typed could vanish, joining the next word to the last. It now stays.
- **Renaming a note in a Dropbox folder keeps its Dropbox history** — Renaming or moving a note without changing its words now just renames its file. Before, Boojy Notes also wrote the same text again, which Dropbox took for a new file: the note lost its version history in Dropbox, and other devices saw a new note and a deleted one instead of a rename.
- **A note brought back from Recently Deleted stays as it came back** — A restored note was written again about two seconds later, which a sync app could take for an edit. It now comes back exactly as it was and is left alone.
- **Escape still closes Recently Deleted after a restore** — Restoring a note, or deleting one for good, from the Recently Deleted list removed the button that had the keyboard's attention, so Escape stopped reaching the list. The list now keeps it, and Escape closes it.

### Improvements

- **Boojy Notes is in Beta** — From v0.15.0 the desktop app is complete enough for ordinary daily use, on macOS, Windows and Linux. What's next: the same notes on your phone, which now works in testing with a vault kept in Dropbox. The phone app isn't available to download yet.

## v0.15.0 — 2026-10-07

### Features

- **PDFs and pictures open inside Boojy Notes** — Click a PDF or a picture in the sidebar, in Search, or in a link, and it opens where a note would, instead of in Preview. A PDF's pages scroll on a light grey ground; ← and →, Page Up and Page Down, or Space step one page at a time, and the page number at the top right shows where you are — click it, type another and press Enter to go there. The zoom figure beside it opens a small menu: − and + (the − and + keys too) zoom in steps and leave the menu open, a click on the percentage between them lets you type a size, as in Settings, and then come Fit Width, Fit Page and Actual Size. A pinch or ⌘-scroll zooms as well; ⌘+ and ⌘− still change the app's size. Each file remembers its zoom and the page you left it on. You can select a slide's words and copy them into a note; right-click them for Copy as Quote, which copies them as a Markdown quote ending with a link to their page, so your note keeps the way back. The button left of the zoom slides in a column with every page small, the one you are on ringed, and a click goes to that page; it tucks itself away when the window is narrow. In the ··· menu, Copy Link to This Page puts `[[Lecture 3.pdf#page=12]]` on the clipboard, and clicking that link in a note opens the PDF at page 12, as Obsidian's links do. ⌘[ and ⌘] flip between the PDF and your notes and land back on the same page. Link Page in the note you came from (⌥⌘L, or the ··· menu, or File in the menu bar) puts the page's link where your cursor was in that note and takes you back there to keep writing. A picture fits the window and a click on it shows its real size; a file the app can't show, such as slides or a Word document, gets a card with Open in Default App and Show in Finder. The ··· menu also has Open in Default App, Show in Finder, Copy Path and Delete, and right-clicking a file in the sidebar now says Open in Default App.

### Improvements

- **Privacy, a click away** — Settings now links to the privacy policy at boojy.org/privacy, which says what Boojy Notes talks to: GitHub to check for updates, Google for spelling word lists on Windows and Linux, and the websites a note's pictures come from. Nothing is sent to Boojy.

### Bug Fixes

- **A crash mid-rename can't leave two copies of a note** — Renaming or moving a note now moves its file first and writes the new text into it, so the note is always exactly one file. Before, a crash at the wrong moment could leave the old and new file side by side, or give the note a new identity, cutting it off from its version history. And if the app ever stops halfway through a save, the next time the folder opens Boojy Notes looks for the half-saved copy: if it might hold your latest words, it appears as a note named `… (recovered 2026-10-07)` beside the original, so nothing is lost silently.
- **Obsidian's picture sizes and callout spacing survive an edit** — A picture linked with a `#` part and a size, as Obsidian's own help writes them (`![[screenshot.png#interface|300]]`), showed as a file card and lost its size the first time you edited the note, so Obsidian then drew it full size. It now shows as the picture it is and keeps its size. A callout's first line keeps its spacing (a space after `[!tip]`, two before the title), a callout indented by a space stays one callout, and a video or other file embedded with a size keeps it. Checked against every note in Obsidian's help vault, in every language: all 6,387 now save back unchanged.
- **No error box when the note list can't be saved** — If the app couldn't save its own record of which file is which note (a full disk, for instance), a "JavaScript error" box appeared. It now tries again with the next change, and the legacy copy of that record inside an old vault is kept until the new one is safely saved.
- **A note put back from the Trash always comes back** — Deleting a note and putting it back from the Finder's Trash straight away, while the Mac was busy, could leave the note missing from the sidebar even though its file was back in the folder. It now reappears however quickly you put it back.
- **A size typed in Settings after Escape now applies** — In Settings → Interface size, pressing Escape while typing a size, then typing another, ignored the second one until you tried a third time. It now applies the first time.
- **A space typed in a callout's title or a table cell stays** — Since v0.14.0, pausing for a moment after typing a space in a callout's title or a table cell made the space vanish, so the next word joined the last (`Heads up` became `Headsup`). The space now stays, however long you pause.

## v0.14.0 — 2026-10-06

### Improvements

- **The menu strip on Windows and Linux works like a menu bar** — With File open, moving the mouse across to Edit, Format or View now opens that menu, as in any Windows app. Before, the first menu stayed open, and its name stayed highlighted, until you clicked again.

### Bug Fixes

- **Spaces you type are plain spaces in the file** — A space typed at the end of a line, a second space in a row, or a space right after a link could reach the file as an invisible non-breaking space, which Obsidian and other apps then kept. They are now saved as ordinary spaces, in notes and in note names. A non-breaking space your file already had is left as it was, and code blocks are never changed.
- **Links with odd characters, and lines of stars, survive an edit** — A link to a note whose name holds `*`, a backtick or a `#tag` (`[[My *great* note]]`, `[[Notes #todo]]`) had that markup drawn inside the link, and the first edit of its paragraph wrote HTML into the file. A web address with an unclosed bracket before a `#` got a tag drawn into the link itself. A line of stars (`******`) was drawn as nothing at all and an edit deleted it. All three now show and save as written; a tag inside a link is the link's text, not a tag.
- **A line right under a table is a row of it** — Text written directly under a table, with no blank line between, is one more row of the table in Obsidian and on GitHub. Boojy Notes showed it as a paragraph and its first save added a blank line, changing what the file meant in every other app. It now shows as a row, and the file is left as it was.
- **A picture tucked under a list item stays there** — A picture, file or note embed indented under a list item (with a tab or spaces, which Obsidian reads as part of that item) lost its indent on the first save, so in Obsidian it dropped out of the list and split the list in two. The indent is now kept. A picture you move or copy somewhere else is written without it, as the app writes any picture.
- **Spaces and quote marks stay as you left them** — Saving a note no longer trimmed spaces at the end of list items, to-dos and picture lines, turned a tab after a list number into a space, added a space after a bare `>` in a quote, or lowercased a callout's type (`[!WARNING]` stays in capitals). None of these change how the note looks; they only changed the file, which mattered to anyone comparing it in another app or in git.
- **Notes keep a few more of their own spellings** — Saving a note no longer quietly rewrote these: an uppercase `- [X]` (it stays until you tick or untick the box, which writes `[x]` as Obsidian does), a divider written with spaces before or after its `---`, frontmatter whose closing `---` has spaces after it, empty frontmatter (`---` straight over `---`), and a link written as `[[Note|Note]]`. A note that starts with a `---` that nothing closes is now read as a divider followed by the note, as Obsidian reads it, instead of the whole note turning into frontmatter. A `---` indented by four spaces or a tab is text, not a divider. A file with mixed line endings is still saved in its dominant style; the Markdown spec now says so.
- **Spelling on Windows** — On Windows, misspelled words were never underlined and right-click offered no suggestions, because Windows checks spelling itself and the app could not ask it about single words. Windows now draws its own red underline (it appears a moment after the note is clicked into), and right-clicking an underlined word offers Windows' suggestions and Add to dictionary above Cut, Copy and Paste, in every language Windows has installed.
- **Bold and italic hug the word** — Making a word bold after double-clicking it on Windows (which also selects the space after it), or after a drag that took in a space, wrote `**word **` to the file, which Obsidian and other Markdown apps don't show as bold. The spaces at the edges of a selection now stay outside the formatting, for bold, italic, strikethrough, highlight and code.
- **Names that work on Windows** — A note, folder or attachment called `CON`, `NUL`, `AUX` or another name Windows keeps for itself couldn't be saved there, so the app now adds a `_` (`CON_`), on every computer, since a notes folder can move between them. A folder name ending in a dot loses the dot, which Windows would drop anyway. A pasted picture whose name had an odd ending (`photo.P?NG`) failed to save; its ending is now cleaned up. Names already on disk are never changed.
- **Saving on Windows rides out a busy file** — Antivirus, search indexing or OneDrive can hold a note for a moment just after it is saved, and the next save failed with a warning. The app now tries again for up to about half a second first. A save that still can't land leaves no stray temporary file behind.
- **OneDrive, Google Drive and iCloud folders on Windows** show the cloud icon in the storage list, as they do on a Mac.
- **A note the app can't read is shown, and never changed** — A note saved in an older text format (Windows-1252 or UTF-16, from an old Windows editor) opened with odd symbols in place of its accented letters, and the first save wrote those symbols over the file for good. A note that couldn't be read at all, or one folder that couldn't be opened, made notes quietly disappear from the sidebar. Such a note is now listed greyed, with a small mark; opening it says why it can't be shown, with Open in Default App, Show in Finder (Show in folder on Windows and Linux) and Try again. Its file is never written; renaming or moving it moves the file as it is. A note larger than 10 MB is listed the same way.

## v0.13.1 — 2026-10-04

### Bug Fixes

- **Turn into fits on screen** — Opening a block's Turn into list near the bottom of the window left its last row (Quote) cut off by the window's edge. The list now moves up far enough to show every kind.
- **⌥↑ and ⌥↓ keep the cursor in view** — Jumping from block to block past the bottom or top of the window left the cursor out of sight. The note now scrolls just enough to keep it on screen, clear of the bar at the top, and a picture the jump selects comes into view the same way.

## v0.13.0 — 2026-10-04

### Features

- **Back and Forward through your notes** — ⌘[ goes back to the note you had open before, and ⌘] goes forward again, as in a browser or Finder (Alt+← and Alt+→ on Windows and Linux). View → Back and View → Forward do the same, and are greyed out when there is nowhere to go. Opening a different note after going back starts a new path from there, a note you have deleted since is skipped, and switching storage location starts the list afresh.
- **Jump from block to block** — ⌥↓ moves the cursor to the start of the next block and ⌥↑ to the start of the one above (Ctrl+↓ and Ctrl+↑ on Windows and Linux), however long the paragraph, its line breaks included. ⌥↑ from the middle of a block goes to its own start first. It walks into tables and code blocks at their start, stops on pictures and dividers, and steps on from a selected picture just as from text.
- **Look at a deleted note before you restore it** — Click a note in Recently Deleted and it shows in the note's place, read-only, so you can see what it holds; nothing goes back into your notes folder yet. A teal button with a bin at the top right opens Restore note, which puts it back and opens it, Delete permanently, which asks first, and Close, which takes you back to the note you had open (as Escape does). Typing in it asks whether to restore it first.
- **Drag a picture by the picture** — Press on a picture and drag it to move it up or down the note, as the grip beside it does. A click still just selects it, its corner dots still resize it, and a double-click still opens it full size. While it moves, you carry the picture alone, without its outline or dots.

### Improvements

- **Storage locations in Settings, redone** — Each storage location is one tidy row: a folder or cloud icon, its name, the whole path to it (shortened in the middle when long, so you always see where it lives and the folder's own name), and a tick on the one you are in. Click a row to switch to it. Point at a row and a ··· appears, with Switch to, Rename…, Show in Finder and Remove from list…; anything that can't work on that row is left out. Rename changes the name only in Boojy Notes, so the folder on disk, and any other app that uses it, keeps its own name; clear the name to get the folder's back. A location that has gone keeps its path, marked Not found. Locations are listed A to Z here, in the sidebar's menu and under ⌘O.
- **Tab leaves the note for the sidebar** — Tab in a paragraph now goes to the note you're in, in the sidebar, instead of the ··· button at the top right. From there the arrows choose another note, Enter opens it and Escape comes back to where you were writing. With the sidebar hidden, Tab goes to the button that shows it. Shift+Tab still goes to the note's name, and Tab in a list still indents.
- **Clearer Version History and Recently Deleted** — The restore and delete icons on a row no longer get a box when you point at them; they simply darken, as the ··· in the sidebar does. Each has the app's own label with its key: Restore version ↵, Delete version ⌫, Restore note ↵ and Delete permanently ⌫. Recently Deleted's delete is now a bin, as in Version History, and both lists say you can click a row to view it.
- **A selected missing picture shows it** — A picture whose file can't be found now wears the teal outline when it's selected, so moving onto it with the keyboard visibly lands.

### Bug Fixes

- **Tooltips over menus and Settings** — A tooltip on something inside a menu, a list or Settings was drawn underneath it, so it could not be seen. Tooltips now always appear on top.
- **Menus inside Settings work** — The Spelling language menu (Windows and Linux) opened underneath the Settings window, so it could not be used. It now opens on top, and pressing Escape in it closes the menu, not Settings.
- **Removing the storage location you're in is safe** — If switching away failed for any reason, the location was still removed. It now stays put.

## v0.12.0 — 2026-10-03

### Features

- **Search finds folders** — Type part of a folder's name in Search (⌘P) and the folder shows up as a row, with its folder icon. Press Enter on it and it becomes a grey chip in the search box: everything you type then searches only that folder and the folders inside it, and with nothing typed you see its notes, newest first. Each note's place is shown from inside the folder, so the folder's own name isn't repeated on every row. A folder chip and a tag chip can be on together. Backspace in the empty box turns the chip back into the folder's name. When a note's name matches as well as a folder's does, the note stays first, so Enter still opens it.
- **Search finds your other files** — PDFs, pictures, spreadsheets and any other file kept beside your notes now show up in Search by name, with the same icon the sidebar gives them; typing `pdf` lists your PDFs. Enter opens the file in its own app, as clicking it in the sidebar does. Pictures you pasted into notes, which live in the attachments folder, are left out so they don't crowd every search.
- **Spelling suggestions** — Misspelled words are underlined as soon as a note opens, with no click and no wait, and never inside code, tags or links. Right-click a word with a red underline and the menu starts with up to three suggestions, then Add to dictionary, above Cut, Copy and Paste. Choosing a suggestion swaps the word, and ⌘Z swaps it back. Add to dictionary teaches the word to your computer's own spellchecker (on a Mac, every app learns it), and its message offers Undo. On a Mac the suggestions come in the language of the paragraph you're in, so English and Spanish notes each get their own. On Windows and Linux, where the first launch downloads the language's dictionary, a note that opened before it arrived is checked again the moment it does.
- **Spelling in Settings** — A new Spelling section turns checking on or off at once. On Windows and Linux you tick every language you write in; on a Mac the language comes from your Mac, and the button opens its Keyboard settings.
- **Make a note from Search** — When nothing matches what you typed, Search offers one row, Create "…", and Enter on it makes a note with that name and opens it. With a folder chip on, the note goes into that folder.

### Improvements

- **The words you searched for light up** — Opening a note from a match in its text now tints just the matched words, in teal, for a moment before fading, instead of tinting the whole paragraph. Your note's text is never changed. With Reduce Motion on, the tint simply goes after a moment.
- **Nested tags and exact phrases in Search** — Choosing `#uni` in Search now also finds notes tagged `#uni/lectures` or `#uni/exams`, as Obsidian does, and `#uni` is offered even when no note uses it on its own. Put words in double quotes, like `"exam notes"`, to find only notes where they appear together and in that order; a line break between them still counts.
- **Resize a picture by its corners** — Click a picture and a thin teal outline appears round it, with a white dot on each corner. Drag any dot to make the picture bigger or smaller; it always keeps its shape, and lands on its own size when you drag close to it. Double-click a dot to put it back to its own size. The white pill that used to appear on the picture's right edge whenever you pointed at it is gone, so pointing at a picture now shows only the small bar at its top right. When a picture is part of several selected blocks it is tinted like the others, with no dots, since one drag can't resize them all.

- **Search is ready sooner in a big vault** — When a storage location opens, the app reads every note once so Search can answer at once. That now takes about a third of the time and far less memory: for 2,000 notes, about a quarter of a second instead of three quarters. What Search finds is unchanged.
- **Every menu is the same menu** — Sort, storage locations, right-click, the block grip, tables, code, pictures and files now share one menu: one shadow, one icon spacing, icons in the row's own ink, and a tick in teal wherever an item is on. At an interface size other than 100%, the Sort, storage-location and table menus now open where you clicked rather than a little off. A file's right-click reads Open file, Show in Finder (Show in folder on Windows and Linux), Copy file path and Delete, and Escape closes a code block's menu.

### Removed

- **The touch layout** — A separate phone-and-tablet layout (its own top bar, formatting toolbar, floating New button, bottom-sheet menu and a search field in the sidebar) had been switched off since 24 September, so every device already got the desktop layout. Its code is now gone, about 1,900 lines nobody was running. Nothing changes on screen. A phone layout will be designed fresh when the web build gets one.

### Bug Fixes

- **Backspace under an embedded note no longer loses words** — Backspace at the very start of a paragraph just below an embedded note (`![[Note]]`) merged the paragraph into the embed, and its words were gone from the file at the next save. Backspace now steps past the embed to the text above, as it does past a code block.
- **A callout's hints show when it's empty** — A new callout's body never showed "Type callout content…", and its title's hint went for good once you cleared it. Both now show whenever the field is empty.
- **Sort chooses only what you point at** — Moving the pointer off the Sort menu left the last row lit, so Enter chose it. Leaving the menu now clears it.
- **No stray highlight in the sidebar** — With the pointer resting on one note while the selection moved elsewhere (with the arrow keys, say), the note under the pointer could keep its grey pill. Now only the rows you point at or have selected wear one.
- **"Type / for commands…" leaves once you write below it** — With the first line of a note left empty and your writing on the lines below, the grey hint kept showing on that empty first line. It now shows only while the whole note is one empty line.
- **Opening the app twice brings back the window you have** — Launching Boojy Notes while it was already running (clicking it twice in the Start menu, say) started a second copy with its own window, and both saved to the same notes. Now the second launch closes at once and the window you already had comes to the front, restored if it was minimised. On a Mac where you had closed the window but left the app running, a new one opens.

## v0.11.0 — 2026-09-29

### Features

- **Things move now, a little** — Menus, pickers, dialogs, tooltips and Settings used to snap in and out. Now they fade in, growing slightly from where they open, and leave a touch faster than they arrived, so a menu feels answered rather than animated. Toasts rise into place at the bottom of the note. Ticking a to-do fills the box and then draws the tick; unticking fades it away. A pressed button shades, and a button that is only an icon dips its icon a little. Drop a block you have dragged and it glides into its new place while the blocks it passed slide over, so you can see where it went; a drag that moves nothing sends the block back home. ⌘⇧↑ and ⌘⇧↓ glide the same way, and first-run setup arrives like Settings. All of it is quick, a fifth of a second at most, and nothing about typing changes. With Reduce Motion turned on in your Mac's settings, nothing moves, as before.

### Improvements

- **Tab indents several bullets at once** — Selecting a few list items and pressing Tab used to do nothing, so each had to be indented on its own. Now Tab moves every selected item in a level and Shift+Tab moves them out, whether you selected their words or selected them whole with the grip. The selection stays, so another Tab moves them again, and ⌘Z undoes one press at a time. If the first item has nothing above it to nest under, nothing moves, so the list never gets jumbled.
- **Tab on a bullet brings its sub-bullets along** — With just the cursor on a bullet that had items under it, Tab moved that bullet alone and left its sub-bullets behind as its neighbours. The bullet now moves with everything under it, as it already did when dragged by its grip.

### Bug Fixes

- **The formatting toolbar works on a note's first line** — Selecting words on the first line puts the toolbar up in the row at the top of the window, the row you drag the window by. Most of the toolbar took a click as a window drag, so only its bottom edge worked. Every part of it clicks now, and the rest of the row still moves the window.
- **Inline code turns off instead of doubling up** — With a line selected into the start of the next one (Shift+↓, or a drag just past the end), pressing Inline code a second time wrapped the words in another code box instead of removing it: two boxes on screen, and ``` ``Bugs`` ``` in the file. It now turns on and off like Bold and Italic.

## v0.10.0 — 2026-09-27

### Features

- **Windows and Linux get a window of their own** — On Windows the app used to stack three rows at the top: the system's title bar, a menu bar, and the app's own row. Now there are two. A slim strip across the top holds File, Edit, Format and View, with the usual minimise, maximise and close buttons at the right and no title text, and under it sits the same row as on the Mac. The strip takes the sidebar's grey above the sidebar and the note's white above the note, so hiding the sidebar turns the top white; drag the window by the strip's empty space. The line between the sidebar and the note now runs right to the top, so you can widen the sidebar from there too. The File menu is shorter: Check for Updates and the website link are in Settings, and Open Recent is gone on every platform (Switch Storage Location does the same). Linux gets the same window.
- **A Linux version** — Boojy Notes now comes for Linux as an AppImage, which runs on most distributions and updates itself, and as a `.deb` for Ubuntu and Debian, each for Intel and ARM computers (ARM includes Ubuntu running in a virtual machine on an Apple Mac). On Windows and Linux the app icon now fills its square like the icons around it, with the word Notes a little larger, instead of sitting small inside a margin meant for the Mac's Dock.
- **Notes kept in iCloud (or Dropbox) until you open them** — When iCloud Drive removes a note's download to save space, or Dropbox keeps it online only, the note still shows in the sidebar, its name greyed with a small cloud beside it. Opening your notes no longer downloads every one of them: a note downloads only when you open it, with a quiet "Downloading from iCloud…" in its place for a moment. If the download fails you are told, with Try again. Renaming or moving a note that isn't downloaded yet fetches its text first, so it can never be saved empty.
- **Recently Deleted** — A note you delete now waits for 30 days in Recently Deleted, a row pinned at the bottom of the sidebar (also File → Recently Deleted…). Open it for a short list, each note shown by its folder and name; point at one to put it back or delete it for good. Put back returns it to the folder it was in, making the folder again if it has gone, with its version history intact. Deleting for good asks first, because it is the one delete that cannot be undone. The note that says a note was deleted now has Undo. The file still goes to the Trash too, as before.
- **Your notes now keep their past, and ⌘S makes a save point** — The app now quietly keeps earlier versions of every note. When you finish working on a note (you open another one, close the window, or leave it for half an hour) it keeps the note as you left it, and a break of less than an hour doesn't add another. It also keeps the text from just before anything risky: deleting a large piece of a note, Replace All, or a change arriving from Dropbox, iCloud or another app. The first time you edit a note, the way it was before is kept too. Press ⌘S (or File → Save Point) and the note as it is now becomes a save point: a small note at the bottom says Save point, and clicking its words, or pressing ⌘S again, lets you give it a name such as Submitted v1. Pressing ⌘S when nothing has changed says so instead of saving again. Save points are kept for good; the automatic ones are thinned to one a day after a month. A deleted note's last version is kept for 30 days. All of this lives in the app's own data, never in your notes folder, and a note renamed in Finder while the app was closed keeps its history. Choose Version History from the note's ··· menu (or press ⌥⌘S) and the menu turns into a list of the note's past: your save points with a teal dot, the automatic ones with a grey ring, each with when it was. Press ↓ and ↑ and the note shows each version as it was, read-only; a small teal time at the top right says you are looking back, and clicking its × (or pressing Escape) brings you back to now. Clicking elsewhere hides the list but keeps the version on screen, and the time brings the list back. Press Enter, or the restore arrow on a row, to bring a version back: what the note held just before is kept as Before restore, and Undo in the note that appears (or ⌘Z) takes it back. F2, or double-click, names a version; Backspace, or the bin on a row, deletes one, with Undo. Typing into an old version asks whether you want to go back to now or restore it. The switch at the top of the list turns history off for that note, and asks whether to keep or delete what was saved.
- **Keep notes in more than one place, and switch between them** — The word above your notes list is now the name of your notes folder, so it still says Notes if you kept the usual folder and says University if that is what your folder is called. Click it, or press ⌘O, and a menu lists every storage location you have added, with a tick on the one you are in; choose another and the app switches to it straight away. Nothing moves between them. A location in iCloud Drive, Dropbox or Google Drive has a cloud next to its name, and one that has gone (an unplugged drive, a folder you moved) stays in the list, greyed out and marked Not found, and is never created again. Manage storage locations… at the bottom of the menu takes you to Settings, where Storage locations lists them one to a row: each folder's name and where it lives, which you click to show it in Finder, with Active in teal on the one you are in. Point at another and Use switches to it. The × that appears when you point at a row takes it off the list after asking, and removing the one you are in switches you to another first; the folder and its notes always stay where they are. Add folder… adds one without switching to it. File → Switch Storage Location… does the same from the menu bar.
- **PDFs and other files show in the sidebar** — A folder now shows everything in it, not only your notes: a PDF, slides or a picture sits after the notes, with a small icon for its kind and its extension in grey, so `reading-list.pdf` is never mistaken for a note called reading-list. Click one to open it in its own app, such as Preview or Keynote, or right-click for Open, Show in Finder and Delete, which moves it to the Trash. The folder where the app keeps the pictures and files you paste into notes can be shown too, as an Attachments row with a paperclip at the bottom of the list, so you can find a large screenshot or tidy up. Both are in the menu under the location's name: Show other files is on to begin with and Show attachments is off, and each location remembers its own choice. Files you add in Finder appear when you come back to the app.

- **See and edit a note as its Markdown** — Choose Show Markdown from the note's ··· menu, from View in the menu bar, or press ⌘/, and the note turns into its file, exactly as it is saved on disk: `## Heading`, `- [ ] task`, `**bold**`, frontmatter and all, in a monospace font with the Markdown symbols in grey so the words still lead. You can edit it there like any text; each burst of typing saves as it would in the normal view, and ⌘Z undoes it. While it is on, a small teal `</>` button sits next to the ··· at the top right: it is the one sign you are in this view, and clicking it takes you back. So do ⌘/ again and Show Formatted, which is what the menu item says while the view is on. Switching back and forth never changes a byte of the file by itself. Your cursor stays in the same line, on the same character when the line has no formatting, and a note you were reading at its top stays at its top. The view stays on as you move between notes and is off again the next time the app opens.

### Improvements

- **Copy a whole note in one go, and a tidier ··· menu** — Copy in a note's ··· menu, ⇧⌘C, or File → Copy Note puts the whole note on the clipboard as its Markdown, exactly as the file holds it. Paste it into a code editor or a chat and you get the Markdown; paste it into Mail, Pages or Google Docs and the headings, lists and bold come through as formatting. The ··· menu is now in groups: Rename, Copy, Duplicate (⇧⌘D) and Move to…; then Version History and Show Markdown; then Settings (⌘,); and Delete on its own at the bottom, where it is hardest to hit by accident. Copy has a clipboard icon, so it no longer looks like Duplicate, and says "Copied to clipboard". Duplicating a note says so ("Duplicated Plan") and opens the copy with its name selected, so typing renames it; leave it as it is and the copy is named like any other clash, Plan-2, instead of "Plan (copy)".
- **The sidebar's scrollbar covers only your notes** — The scrollbar in the sidebar used to run from the very top of the window, beside the Notes wordmark and New note, which never move. Now only the list of folders and notes scrolls, so its scrollbar starts under the row with your notes folder's name and ends above Recently Deleted. Dragging a note or folder onto that row still moves it to the top level.
- **The note sits in the middle** — The writing column used to hug the left of the window, with all the spare room on the right and the note's name centred above it, so the two never lined up. It is now centred under the name, and stays the same width whether the sidebar is showing or not, so hiding the sidebar no longer re-wraps your text; it just slides to the middle. A line is capped by characters rather than pixels, so it holds the same words at any interface size: on a big screen, ⌘+ makes the note larger and it still wraps the same way. As the window narrows, the empty margins go first, then the gaps beside the text. Resizing the window no longer makes the note trail behind it.
- **A menu on every line's grip: Turn into, Copy, Duplicate, Delete** — Clicking the grip beside a line now opens a small menu beside it, as well as selecting the line; the grip stays showing, pressed, until you click elsewhere, and the menu opens into the margin so it never covers the line it acts on. At the top it says what the line is (Text, Heading 2, Bullet list, or "3 blocks" when you have selected several). Turn into opens a list to the side (Text, Heading 1 to 3, Bullet list, Numbered list, To-do list and Quote, with a tick on the current one), and choosing one changes every selected line, keeping its words. Duplicate (⌘D) puts a copy right underneath and selects it; Copy (⌘C) and Delete (⌫) do what they say. Right-clicking the grip opens the same menu, and from the keyboard, press Escape to select the line you are on and Shift+F10 to open it. ⌘D also works while you are typing, copying the line you are on (with any items nested under it), and it is in the menu bar under Edit → Duplicate Block. Typing `/text` turns a heading or list item back into plain text. In the menu bar, Format → Bulleted List and Checklist are now called Bullet List and To-do List, the same names the `/` menu uses, and they change every selected line when lines are selected. With a line selected, Shift-clicking another line now selects everything in between, as in Notion.
- **Select a whole block, bullet and all** — Click the grip that appears to the left of a line and the whole line is selected, its bullet or number included, with a teal tint across the row; pointing at the grip greys it and says what it does ("Drag to move", "Click to select"). Selected text in a note now wears the same teal, so selected looks the same whichever way you selected; it is lighter than a highlight, so the two never look alike. Clicking in the space between the grip and a line's content selects the line too, without the menu, as in Notion: a bullet's dot or a list's number, just left of a paragraph's or heading's first letter, or left of a to-do's box (the box itself still ticks). Selecting a list item takes the items nested under it too. Shift-click another grip, or press Shift+↓ and Shift+↑, to select more lines. With lines selected, ⌘C copies them as whole blocks, so they paste as a list rather than loose text; Backspace deletes them in one go (⌘Z brings them back); Enter starts a new line below; Escape, or the arrow keys, puts you back in the text; typing a letter carries on writing. Pressing Escape while typing selects the line you are on, so it all works without the mouse. Dragging a list item by its grip now brings its nested items with it, instead of leaving them behind, and the faded copy that follows the pointer shows the bullets and the nesting.
- **Typing `- ` before a line's text makes it a bullet** — The shortcuts for bullets, numbered lists, tasks, quotes and headings used to work only on an empty line. Typed at the start of a line that already had words, the `- ` stayed as plain text: it looked like a bullet with no dot, and the file got a backslash (`\- `) you never typed. Now `- `, `1. `, `[] `, `> ` or `## ` typed at the start of a line turns that line into the list item, task, quote or heading, keeping its words. Press ⌘Z straight after if you really wanted the dash as text.
- **A missing picture or file says so, and you can find it** — When a note links to a picture or file that isn't in your notes folder any more (moved, renamed, or not synced yet), it now shows as a quiet card with the file's name and "Not found", instead of a dashed box with a raw path, or a file card that opened nothing. Click it (or choose Find it… from its ··· menu) to pick the file wherever it went: it is copied into your attachments under the name the note already uses, so the note itself doesn't change. Remove takes the block out, and Undo brings it back.
- **Saving keeps what Finder knows about a note** — Saving a note used to drop its Finder tags and reset its created date, because each save writes a fresh file and swaps it in. A save now carries the tags, the created date and the file's other details across, including when you rename the note. A note that is a symlink stays a symlink: the save goes to the file it points to.
- **Large notes folders stay light** — The app used to keep every note in your folder open while it ran, one file each, to notice changes made elsewhere. With a few hundred notes that came close to the limit macOS sets on open files, where saving could start failing, and it stopped iCloud from moving notes you have not opened in a while off your Mac. It now watches the whole folder as one, holding nothing open, whether the folder has thirty notes or thousands. Changes made in other apps, by Dropbox or iCloud, or in Finder still appear straight away.
- **Messages sit in the middle** — The small notes at the bottom of the screen (a note deleted, a save point made, a save that failed) now appear centred under the note, in line with the note and its name at the top, instead of at the left edge. They still never cover the sidebar.
- **Notes kept in Dropbox behave** — A storage location inside Dropbox now works the way you would hope. A version of a note that arrives from another computer shows up in the open note at once, without a stray conflicted copy and without losing what you are typing in another note. A conflicted copy Dropbox makes is shown as its own note beside the original, which stays as it was. Forty notes arriving at once all appear, and none is written back. The invisible Icon file Finder and Dropbox put in some folders no longer shows up in the sidebar, and the temporary file each save uses for a split second is now named so that Dropbox never uploads it to your other devices.
- **Tab no longer traps you in a note** — Pressing Tab in a paragraph, heading or quote did nothing, so with only a keyboard there was no way out of the note. Tab now moves on to the note's ··· menu at the top right, and Shift+Tab goes back to the note's name, as in any text box. The Skip to content link that keyboard users meet first when the app opens is now a small chip at the top of the window instead of a blue browser link over the wordmark. In a list Tab still indents, in a table it still moves between cells, and in a code block it still indents the line.
- **Move a table's rows and columns from the keyboard** — With the cursor in a cell, ⌘⇧↑ and ⌘⇧↓ move its row up and down (the same keys that move a paragraph), and ⌥⇧⌘← and ⌥⇧⌘→ move its column left and right. The cursor goes with the cell, and ⌘Z puts it back. ⌘⇧← and ⌘⇧→ still select to the start or end of the cell's text.
- **Every menu answers the keyboard the same way** — The arrow keys now go round from the last item to the first (and back) in every menu, including the `/` menu, the tag suggestions and the callout type list, which used to stop at the ends; they skip items that are greyed out. Home and End jump to the first and last item, and in the menus that open from a right-click, the ··· buttons, Sort and a code block's language, typing a letter jumps to the next item starting with it. Enter chooses, Escape closes. A screen reader now reads the `/` menu, the callout type list and Search's results as lists and says which item is highlighted; the callout's type button says what it is.
- **The sidebar works from the keyboard** — Press ⌃⌘S (View → Go to Sidebar) from anywhere to move into the list of notes and folders, landing on the note you have open and showing the sidebar first if it is hidden, and Escape to go back to your note. There, the arrow keys move up and down the list, → opens a folder and steps into it, ← closes it or goes up to its folder, and Home and End jump to the top and bottom; typing a letter jumps to the next name that starts with it. Enter opens a note, F2 renames the note or folder, ⌘⌫ deletes it (with the usual confirmation where there is one) and Shift+F10 opens its menu. After a rename you stay on the row, and after a delete you land on the row below. Tab now treats the whole list as one stop instead of stepping through every row, and a screen reader says where you are in it, such as "2 of 5, level 2".
- **You can always see where the keyboard is** — Moving through the app with Tab showed a faint, see-through teal ring on most controls and none at all on notes and folders in the sidebar, so you couldn't tell where you were. Every control now shows a clear 2px ring when you reach it from the keyboard, in a deeper teal that stands out on the light and dark backgrounds alike, and a note or folder in the sidebar shows it just inside its rounded row. Clicking with the mouse still shows no ring.
- **Grey and red text are easier to read** — The lightest grey text (hints, dates, the word count) and the red of Delete and error messages were a little too faint to meet the usual readability standard on some backgrounds, most of all on a highlighted menu row. Both are a step stronger in Light and Dark, and a yellow warning icon in Light is a shade deeper so it shows on white. In Dark, the red button of a delete confirmation now has dark text, which reads better on it than white did. If your Mac is set to reduce motion, switching between Light and Dark now changes at once instead of fading.
- **Tables line up in the file** — A table you make is now written with its columns lined up, so it reads as a table in the Markdown view, in Obsidian's source mode and in any text editor, not as a run of pipes. It stays lined up as you edit: a change that fits the columns rewrites only its own row, and one that makes a column wider re-pads the table. Columns never shrink by themselves, so the file changes no more than it has to. Chinese, Japanese and Korean text and emoji line up too. A table already in your notes keeps the way it was written; right-click in it and choose Tidy table to line it up (⌘Z undoes it). Tidy table only appears while a table isn't lined up.
- **Tables have grips for moving and arranging rows and columns** — Point at a table's first column and a small grip appears on the row's left edge; point at a header cell and one appears on the column's top edge, as in Notion. The middle of the table stays clear while you type. Drag a grip to move the row or column: a slightly see-through copy follows the pointer with a teal outline, so you can see what it is passing over, the space it left stays empty, and a teal line shows where it will land. It moves one place once it is halfway over its neighbour, and nothing changes until you let go (Escape puts it back, ⌘Z undoes a move). The header row has a grip too: move another row to the top and it becomes the header. Click a grip to select the row or column and open its menu, just under the grip: Insert, Duplicate and Delete, and for a column, Align left, Align centre and Align right. Inserting a row or column puts your cursor straight into it, ready to type. You can also align the column you are typing in with ⇧⌘L, ⇧⌘E and ⇧⌘R, or from Format → Align in the menu bar. The old invisible strips and their press-and-hold are gone. Right-clicking text in a table now gives you the same Cut, Copy and Paste menu as everywhere else in a note, with Delete table at the bottom; it used to open a menu of row and column commands instead, which now live on the grips. Right-clicking a grip opens its menu, as clicking it does. Your file keeps its lines as written: a moved row is the same line in a new place, and a new alignment changes only the `| --- |` line under the header, keeping how the other columns were written; setting a column back gives the file back its original line.
- **Notes breathe the same whatever wrote them** — A blank line in a note used to show as an empty row, so a note from Obsidian, which puts a blank line around nearly every heading, list and code block, came out with doubled gaps: as much space under a heading as above it, and big holes around tables. Now one blank line between two blocks is just the gap between them, and the spacing comes from the kind of block instead: plenty of room above a heading, a little below it so it sits with the text it heads (tuned side by side with Obsidian and Notion), a steady gap between paragraphs, and room around code blocks and tables. A note written in Obsidian and one written here look alike. Pressing Enter on an empty line still gives you a visible empty row, and extra blank lines in a file still show. No file is rewritten: a note keeps its blank lines, or lack of them, exactly as they were, and only the parts you edit are written the new way, with a blank line between blocks as Obsidian and other editors expect. A paragraph typed right after a quote is now written with a blank line too, so other apps no longer fold it into the quote.

### Bug Fixes

- **Deleting a list item's text no longer brings it back** — Selecting a bullet's words by dragging backwards over its dot, then pressing Backspace, emptied the line on screen but not in the file; a second Backspace then joined the old words onto the line above (a heading could turn into "Bugshave bug…"). A drag that ends beside a list's dot now ends at its text, so the delete is saved and the next Backspace just turns the empty bullet into a plain line.
- **Markdown copied from Cursor or VS Code pastes as Markdown** — Copying a Markdown file's text from a code editor and pasting it into a note turned its headings into bold text reading `**# Title**`, because the editor's bold colouring of heading lines was taken for real bold. A copy from a code editor now pastes as the text it is, so `# Title` becomes a heading. Bold and italics pasted from Google Docs still come through.

- **A note deleted in Finder right after you typed in it stays deleted** — If a note was deleted outside the app (Finder, a sync client) within a moment of being saved, the app could treat that save as failed, try again, and bring the file back. The save now counts as done, and the note leaves the sidebar.
- **"Type / for commands…" no longer shows behind your first line** — In a note whose first paragraph had exactly one line break (Shift+Enter), the faint placeholder was drawn over the words. It now shows only while the first line is truly empty.
- **The menu bar no longer flickers as you move through a table** — Each arrow key that moved the cursor to another table cell made the menu bar at the top of the screen redraw twice, a visible flicker. It now stays still.
- **Triple-clicking in a table cell or a callout selects its text** — A triple-click inside a table cell, or in a callout's title or body, tried to select the whole table or callout, which the app cannot hold as a selection, so nothing looked selected and typing or formatting went wrong. It now selects the text of the cell or field you clicked in, ready to type over or format.
- **Pasting a long text into a note's name no longer breaks it** — Pasting a few paragraphs into the name at the top of a note made the whole text the name: a wall of text across the top of the window, and a file name too long for the Mac to save, so the note failed to save and kept retrying. A paste into the name now takes just the first line, and a name that is still too long for a file is cut to fit, so the note always saves.
- **The folder and note name at the top no longer shift** — The path above the note moved a few pixels sideways whenever a note grew long enough to scroll, or got short enough to stop, because the scrollbar arriving narrowed the page. The space for the scrollbar is now always kept, so the path stays exactly centred and still.

> **v0.9.1 and earlier are highlights only.** Every entry in full is in
> [the changelog as it stood at v0.25.0](https://github.com/boojyorg/boojy-notes/blob/v0.25.0/CHANGELOG.md).

## v0.9.1 — 2026-09-24

- Sidebar notes and folders drag as soon as you move; Shift-click selects every note between.
- Right-click on text gives Cut, Copy and Paste.
- Images come in at a sensible size, with quieter controls; several at once arrive in order.
- Backspace at the start of a heading or list turns it back into plain text.
- Pasting several lines from a web page keeps their formatting.

## v0.9.0 — 2026-09-20

- Search opens on recent notes and says why each result matched.
- Tags are pills, and clicking one searches for exactly that tag.
- Move to… moves a note or folder without dragging it.
- Every block shortcut works the same way: type the marker, press space.
- Interface size is in Settings; bold and italic work inside tables and callouts.

## v0.8.0 — 2026-09-17

- The note's name and folder sit centred in the top row; click a folder to browse from it.
- Settings and first launch redesigned; Dark is a quieter grey, with one teal in both modes.
- The sidebar stays beside the note at every width and slides as one piece.
- Updates can install on macOS.
- A save never writes over an edit made outside the app; undo changes only the open note.
- Removed: the overlay sidebar.

## v0.7.0 — 2026-09-11

- The first published release since v0.5.0, holding v0.6.0 and v0.6.1 too.
- The macOS build is signed and notarised, and the installer is half the size.
- Tables, callouts and code blocks are real editable blocks; all six heading levels work.
- A note renamed or moved outside the app stays the same note.
- Outside edits are no longer silently overwritten.
- An edit across two blocks can no longer corrupt the note.

## v0.6.1 — 2026-09-05 (daily-driver build; published as part of v0.7.0)

- New application icon; the theme picker reads Light / Dark / System.
- The caret no longer jumps to the top of the note mid-typing.
- Dividers can be selected and deleted.
- Removed: the star field, onboarding hints, the font-size preference, import and the backlinks panel.

## v0.6.0 — 2026-09-05 (daily-driver build; published as part of v0.7.0)

- Search is a palette, and the sidebar is one tree over real folders.
- Blocks follow Markdown's structure, not its lines; Shift+Enter is a line break.
- A note's title is its filename.
- Blocks move by a handle; deleting on the desktop uses the system Trash.
- Removed: cloud sync and sign-in, tabs and split view, PDF and DOCX export, Recently Deleted,
  and manual ordering.

## v0.5.0 — 2026-06-12

- Markdown became the source of truth: opening a note never rewrites it.
- Saves survive a crash or power loss, and quitting keeps your last keystrokes.
- The desktop app is local-only unless you opt in to sync.
- Blocks can be moved with the keyboard.

## v0.4.0 — 2026-05-29

- An open note updates when sync changes it, and declining the first cloud sync sticks.
- Link addresses are safely escaped; renaming a nested folder works.
- Removed: the terminal panel.

## v0.3.0 — 2026-05-28

- Syntax highlighting, callouts and toasts follow the theme.
- Removed: the native mobile apps and AI chat.
- pnpm replaced npm, and Biome replaced ESLint and Prettier.

## v0.2.0 (2026-04-05)

- The mobile layout was overhauled, and its back button fixed.

## v0.1.9 (2026-03-25)

- Clickable tags, with autocomplete and search.
- Images resize on hover and can be written as Markdown.
- Fixed a sync race, and pasting that lost focus.

## v0.1.8 (2026-03-24)

- Stronger checks on imported files, the terminal and stored data.
- Better screen-reader labels and keyboard focus.
- DOCX export covers every block type.

## v0.1.7 (2026-03-20)

- Interface scale setting, with zoom shortcuts.
- Several lines indent at once in a code block.
- Fixed two path traversal holes, and offline edits lost in a crash.

## v0.1.6 (2026-03-19)

- AI chat panel with several providers, and Tab to indent blocks.
- Toast notifications, and a crash screen instead of a blank window.
- Much faster typing in long notes.
- First browser tests, run in CI.

## v0.1.5 — 2026-03-16

- Android and iOS support through Capacitor.
- Copy and paste keeps paragraphs and block types in the browser.

## v0.1.4 — 2026-03-16

- First mobile layout.
- Copying several blocks no longer pastes them as one.

## v0.1.3 — 2026-03-12

- Automatic updates, and installers built for each platform.

## v0.1.2 — 2026-03-11

- Split view with drag and drop, and an installable web app.
- The first sync asks before uploading; sync pulls before it pushes.

## v0.1.1 — 2026-03-09

- The first releases: the block editor, Markdown files on disk, and the Electron app.
- Obsidian-compatible links, callouts, tables, code blocks and frontmatter.
- Find in note, images, PDF and DOCX export, spell check, and Light and Dark themes.
- Cloud sync with conflict handling.
