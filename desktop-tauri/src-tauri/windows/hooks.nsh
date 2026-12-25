; The app was called InterviewMeet. The installer keeps one copy per name, so without this an update
; would leave the old app, with its old shortcuts, beside the new one. The old uninstaller does not
; touch the sign-in or settings, which live under the app's id and stay the same.
!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $R8 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\InterviewMeet" "UninstallString"
  StrCpy $R9 "$LOCALAPPDATA\InterviewMeet"
  ${If} $R8 != ""
  ${AndIf} ${FileExists} "$R9\uninstall.exe"
    DetailPrint "Removing the old InterviewMeet app"
    ExecWait '"$R9\uninstall.exe" /S _?=$R9'
    Delete "$R9\uninstall.exe"
    RMDir "$R9"
  ${EndIf}
!macroend
