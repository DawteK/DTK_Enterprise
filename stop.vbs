' DTK Enterprise — arrete proprement le serveur et le pont, SANS fenetre.
' Ne tue QUE les processus DTK (server.js et bridge.py), pas tes autres node/python.
Option Explicit
Dim sh
Set sh = CreateObject("WScript.Shell")
sh.Run "powershell -NoProfile -WindowStyle Hidden -Command ""Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'server\.js' -or $_.CommandLine -match 'bridge\.py serve' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }""", 0, False
