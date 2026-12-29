# Installe le paquet du Store comme Windows le ferait (mode développeur, sans signature), l'ouvre et vérifie l'essentiel.
$ErrorActionPreference = "Stop"
$k = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock"; New-Item $k -Force | Out-Null
Set-ItemProperty $k AllowDevelopmentWithoutDevLicense 1 -Type DWord
$kit = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\makeappx.exe" | Select-Object -Last 1 -ExpandProperty FullName
$dir = "$env:RUNNER_TEMP\paquet"
& $kit unpack /o /p (Get-ChildItem app\dist-store\*.appx).FullName /d $dir | Select-Object -Last 1
if ($LASTEXITCODE) { throw "paquet illisible" }
Add-AppxPackage -Register "$dir\AppxManifest.xml"
$p = Get-AppxPackage DTK.*; "$($p.PackageFullName)"
if ($p.Version -match "^0\.") { throw "le Store refuse une version qui commence par 0" }
Start-Process "shell:AppsFolder\$($p.PackageFamilyName)!DTKEnterprise"
function Attendre($quoi, $test) { for ($i = 0; $i -lt 60; $i++) { try { if (& $test) { "✓ $quoi"; return } } catch {}; Start-Sleep 1 }; throw "jamais arrivé : $quoi" }
$u = "http://127.0.0.1:8787"
Attendre "l'application s'ouvre, clés protégées" { $s = Invoke-RestMethod "$u/api/status"; $s.app -and $s.vault }
Attendre "le lien avec KSP démarre" { (Invoke-RestMethod "$u/api/status").bridge }
if ((Invoke-RestMethod "$u/api/maj").version) { throw "les mises à jour doivent venir du Store seulement" }
"✓ pas de mise à jour hors du Store"
Get-Process "DTK Enterprise" | Stop-Process -Force
