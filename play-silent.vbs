' DTK Enterprise — demarre le serveur + le pont KSP SANS aucune fenetre CMD visible.
' Double-clique ce fichier pour lancer : tout tourne en arriere-plan, le site s'ouvre tout seul.
' La toute premiere fois, il lance play.bat, qui installe ce qu'il faut.
' Pour tout arreter proprement : double-clique stop.vbs
Option Explicit
Dim sh, fso, base
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
base = fso.GetParentFolderName(WScript.ScriptFullName)

If Not fso.FolderExists(base & "\server\node_modules") Then
  sh.Run """" & base & "\play.bat""", 1, False
  WScript.Quit
End If

' 0 = fenetre CACHEE, False = ne pas attendre la fin.
' Serveur Node :
sh.Run "cmd /c cd /d """ & base & "\server"" && node server.js", 0, False
WScript.Sleep 2000

' Pont KSP (si Python present) :
sh.Run "cmd /c cd /d """ & base & "\ksp-bridge"" && python bridge.py serve", 0, False
WScript.Sleep 900

' Ouvre le site dans le navigateur par defaut :
sh.Run "http://localhost:8787", 1, False
