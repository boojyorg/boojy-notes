; The app's own part of the Windows installer (package.json, nsis.include).
;
; Uninstalling keeps %APPDATA%\boojy-notes, settings and Dropbox sign-in with
; it, so a reinstall looked to the app like any other start and skipped the
; welcome. Here it can be told: an update, or a newer installer run over the
; app, finds the installed copy in the registry; a first install, or one after
; an uninstall (of any version), does not. Then it leaves an empty file the app
; takes away at its next start (settingsManager.js). Nothing is ever deleted.

!macro customInit
  Var /GLOBAL installedBefore
  ReadRegStr $installedBefore HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString
  ${if} $installedBefore == ""
    ReadRegStr $installedBefore HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${endif}
  ${if} $installedBefore == ""
    ReadRegStr $installedBefore HKLM "${UNINSTALL_REGISTRY_KEY}" UninstallString
  ${endif}
  ; The app's own updater never installs afresh, whatever the registry says.
  ${if} ${isUpdated}
    StrCpy $installedBefore "updated"
  ${endif}
  ClearErrors
!macroend

!macro customInstall
  ${if} $installedBefore == ""
    Push $0
    CreateDirectory "$APPDATA\${APP_PACKAGE_NAME}"
    FileOpen $0 "$APPDATA\${APP_PACKAGE_NAME}\fresh-install" w
    FileClose $0
    Pop $0
    ClearErrors
  ${endif}
!macroend
