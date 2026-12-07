; Étapes ajoutées à l'installateur SARK MAGELAN
; Depuis la 1.1, l'appli est installée en dossier (resources\app) et non plus en archive :
; on supprime l'ancienne archive app.asar si elle est restée, sinon Windows relancerait l'ancienne version.
!macro customInstall
  Delete "$INSTDIR\resources\app.asar"
  RMDir /r "$INSTDIR\resources\app.asar.unpacked"
!macroend
