!define MDTHUMB "{5ED168BC-CA0C-4576-90F5-66CEF109A4C7}"
!define MDKEY "Software\Classes\.mdft\ShellEx\{E357FCCD-A995-4576-B01F-234630154E96}"
!macro customInstall
  SetRegView 64
  WriteRegStr SHCTX "Software\Classes\CLSID\${MDTHUMB}" "" "MonuDraft design thumbnail"
  WriteRegStr SHCTX "Software\Classes\CLSID\${MDTHUMB}\InprocServer32" "" "$INSTDIR\resources\MonuThumbnail.dll"
  WriteRegStr SHCTX "Software\Classes\CLSID\${MDTHUMB}\InprocServer32" "ThreadingModel" "Apartment"
  WriteRegStr SHCTX "${MDKEY}" "" "${MDTHUMB}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
!macro customUnInstall
  SetRegView 64
  ReadRegStr $R8 SHCTX "${MDKEY}" ""
  StrCmp $R8 "${MDTHUMB}" 0 +2
  DeleteRegKey SHCTX "${MDKEY}"
  DeleteRegKey SHCTX "Software\Classes\CLSID\${MDTHUMB}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
