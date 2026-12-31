[CmdletBinding()]
param(
    [string]$KspRoot = "",
    [string]$SaveName = "",
    [string]$DataDirectory = ""
)

$ErrorActionPreference = "Stop"

try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false) } catch {}
$Api = "http://127.0.0.1:8787"

function Stop-Test([string]$Message) {
    Write-Host ""
    Write-Host "ECHEC DU TEST KSP REEL : $Message" -ForegroundColor Red
    exit 1
}

function Full-Path([string]$Path) {
    return [System.IO.Path]::GetFullPath($Path).TrimEnd('\')
}

function Get-Api([string]$Path) {
    return Invoke-RestMethod -Method Get -Uri ($Api + $Path) -TimeoutSec 10
}

Write-Host "DTK Enterprise - validation sur le vrai Kerbal Space Program" -ForegroundColor Cyan
Write-Host "Ce script est en lecture seule : il ne modifie ni KSP, ni sauvegarde, ni configuration DTK."

# Retrouver le dossier de données de l'installation DTK existante.
if ([string]::IsNullOrWhiteSpace($DataDirectory)) {
    $candidates = @(
        (Join-Path $env:APPDATA "DTK Enterprise\donnees"),
        (Join-Path $env:APPDATA "dtk-enterprise\donnees")
    )
    $DataDirectory = $candidates | Where-Object { Test-Path (Join-Path $_ "ksp_choice.json") } | Select-Object -First 1
}
if ([string]::IsNullOrWhiteSpace($DataDirectory)) {
    Stop-Test "Impossible de trouver ksp_choice.json. Passe -DataDirectory avec le dossier 'donnees' de DTK."
}

$choiceFile = Join-Path $DataDirectory "ksp_choice.json"
if (-not (Test-Path $choiceFile)) {
    Stop-Test "Fichier de sélection KSP absent : $choiceFile"
}
try {
    $choice = Get-Content -LiteralPath $choiceFile -Raw | ConvertFrom-Json
} catch {
    Stop-Test "ksp_choice.json est illisible : $($_.Exception.Message)"
}

if ($SaveName -in @("Nom exact de ta sauvegarde", "Nom exact de votre sauvegarde")) { $SaveName = "" }
if ([string]::IsNullOrWhiteSpace($SaveName)) { $SaveName = [string]$choice.save }
if ([string]::IsNullOrWhiteSpace($SaveName)) {
    Stop-Test "Aucune sauvegarde n'est sélectionnée dans DTK. Sélectionne ta vraie partie dans DTK, puis relance ce test."
}
if (-not [string]::IsNullOrWhiteSpace([string]$choice.save) -and $choice.save -ne $SaveName) {
    Stop-Test "DTK suit '$($choice.save)' mais tu as demandé '$SaveName'. Sélectionne la même sauvegarde dans DTK."
}

# Exiger un vrai processus KSP_x64.exe et récupérer son chemin réel.
$gameProcesses = @(Get-CimInstance Win32_Process -Filter "Name='KSP_x64.exe'" | Where-Object { $_.ExecutablePath })
if ($gameProcesses.Count -eq 0) {
    Stop-Test "KSP_x64.exe n'est pas lancé. Ouvre le vrai KSP et charge ta sauvegarde avant le test."
}
if ($gameProcesses.Count -gt 1) {
    Stop-Test "Plusieurs processus KSP_x64.exe sont ouverts. Garde une seule instance du jeu pendant le test."
}
$runningExe = Full-Path $gameProcesses[0].ExecutablePath
$runningRoot = Full-Path (Split-Path -Parent $runningExe)
if ([string]::IsNullOrWhiteSpace($KspRoot)) {
    $KspRoot = if ($choice.root) { [string]$choice.root } else { $runningRoot }
}
if (-not (Test-Path $KspRoot)) { Stop-Test "Dossier KSP introuvable : $KspRoot" }
$KspRoot = Full-Path (Resolve-Path -LiteralPath $KspRoot).Path

if ($runningRoot -ine $KspRoot) {
    Stop-Test "Le jeu lancé vient de '$runningRoot', mais DTK/test cible '$KspRoot'."
}
if ($runningExe -ine (Full-Path (Join-Path $KspRoot "KSP_x64.exe"))) {
    Stop-Test "Le processus actif n'est pas le KSP_x64.exe de l'installation indiquée."
}
foreach ($required in @(
    (Join-Path $KspRoot "GameData\Squad"),
    (Join-Path $KspRoot "saves\$SaveName\persistent.sfs")
)) {
    if (-not (Test-Path $required)) { Stop-Test "Fichier ou dossier KSP réel absent : $required" }
}

# Exiger l'application installée, pas la version de développement.
$dtkProcesses = @(Get-CimInstance Win32_Process -Filter "Name='DTK Enterprise.exe'" | Where-Object { $_.ExecutablePath })
if ($dtkProcesses.Count -eq 0) {
    Stop-Test "DTK Enterprise.exe n'est pas lancé. Ouvre l'application installée 0.10.0."
}
$dtkExe = Full-Path $dtkProcesses[0].ExecutablePath
$packagedDll = Join-Path (Split-Path -Parent $dtkExe) "resources\mod-ksp\mod\DTKEnterprise.dll"
$installedDll = Join-Path $KspRoot "GameData\DTKEnterprise\DTKEnterprise.dll"
$packagedVersionFile = Join-Path (Split-Path -Parent $dtkExe) "resources\mod-ksp\mod\DTKEnterprise.version"
$installedVersionFile = Join-Path $KspRoot "GameData\DTKEnterprise\DTKEnterprise.version"

if (-not (Test-Path $packagedDll)) { Stop-Test "DLL du paquet DTK introuvable : $packagedDll" }
if (-not (Test-Path $installedDll)) { Stop-Test "Mod DTK absent du vrai GameData : $installedDll" }
if (-not (Test-Path $packagedVersionFile) -or -not (Test-Path $installedVersionFile)) {
    Stop-Test "Fichier DTKEnterprise.version absent du paquet ou du vrai GameData."
}

$packagedHash = (Get-FileHash -LiteralPath $packagedDll -Algorithm SHA256).Hash.ToLowerInvariant()
$installedHash = (Get-FileHash -LiteralPath $installedDll -Algorithm SHA256).Hash.ToLowerInvariant()
if ($packagedHash -ne $installedHash) {
    Stop-Test "La DLL du vrai GameData ne correspond pas à celle de DTK. Ferme KSP, ouvre DTK pour synchroniser le mod, puis relance KSP."
}

$versionObject = Get-Content -LiteralPath $packagedVersionFile -Raw | ConvertFrom-Json
$v = $versionObject.VERSION
$major = [string]$v.MAJOR
$minor = [string]$v.MINOR
$patch = [string]$v.PATCH
if ([string]::IsNullOrWhiteSpace($major) -or [string]::IsNullOrWhiteSpace($minor) -or [string]::IsNullOrWhiteSpace($patch)) {
    Stop-Test "Version du mod embarquée illisible."
}
$expectedVersion = "$major.$minor.$patch"
$installedVersion = Get-Content -LiteralPath $installedVersionFile -Raw | ConvertFrom-Json
$iv = $installedVersion.VERSION
$gameVersion = "$($iv.MAJOR).$($iv.MINOR).$($iv.PATCH)"
if ($gameVersion -ne $expectedVersion) {
    Stop-Test "Le vrai GameData contient le mod $gameVersion ; DTK embarque $expectedVersion."
}

# Les appels API ci-dessous sont uniquement des GET : aucun réglage et aucune sauvegarde n'est écrit.
try {
    $status = Get-Api "/api/status"
    $saves = Get-Api "/api/ksp/saves"
    $mod = Get-Api "/api/mod"
    $snapshot = Get-Api "/api/ksp"
} catch {
    Stop-Test "DTK ne répond pas sur le port 8787 : $($_.Exception.Message)"
}

if (-not $status.app) { Stop-Test "Le serveur interrogé n'est pas l'application DTK installée." }
if ([string]::IsNullOrWhiteSpace([string]$saves.root)) { Stop-Test "Le pont n'annonce aucun dossier KSP réel : $($saves.error)" }
if (-not $status.game.running) { Stop-Test "DTK ne confirme pas que KSP tourne." }
if (-not $saves.bridge) { Stop-Test "Le pont Python ne publie pas les données du vrai KSP." }
if ((Full-Path $saves.root) -ine $KspRoot) {
    Stop-Test "Le pont lit '$($saves.root)' au lieu de l'installation réellement lancée '$KspRoot'."
}
if (-not ($saves.saves | Where-Object { $_.name -eq $SaveName })) {
    Stop-Test "Le pont ne trouve pas la sauvegarde réelle '$SaveName' dans KSP."
}
if (-not $status.ksp) { Stop-Test "Aucune lecture récente de persistent.sfs n'est remontée à DTK." }
if (-not $status.live -or -not $snapshot.data.live.available) {
    $reason = [string]$snapshot.data.live.reason
    if (-not $reason) { $reason = "kRPC ne fournit pas de télémétrie active." }
    Stop-Test "Le vrai jeu n'est pas connecté en direct via kRPC : $reason"
}
if (-not $status.mod -or -not $mod.ready) {
    Stop-Test "Le vrai mod DTK ne répond pas avec la version attendue : $($mod.note)"
}
if ($status.link.missing -or $status.link.unlinked -or -not [string]::IsNullOrWhiteSpace([string]$status.link.open)) {
    Stop-Test "La sauvegarde ouverte dans KSP ne correspond pas à celle sélectionnée dans DTK : $($status.link | ConvertTo-Json -Compress)"
}
if ($snapshot.data.save_name -ne $SaveName -or -not $snapshot.data.save) {
    Stop-Test "DTK ne restitue pas les données parsées de la sauvegarde '$SaveName'."
}
if ($mod.state.folder -and $mod.state.folder -ine $SaveName) {
    Stop-Test "Le mod natif annonce la partie '$($mod.state.folder)' au lieu de '$SaveName'."
}

Write-Host ""
Write-Host "VALIDATION REELLE REUSSIE" -ForegroundColor Green
Write-Host "Application : $dtkExe"
Write-Host "KSP réel    : $KspRoot"
Write-Host "Sauvegarde  : $SaveName"
Write-Host "Titre       : $((($saves.saves | Where-Object { $_.name -eq $SaveName } | Select-Object -First 1).title))"
Write-Host "Mode        : $((($saves.saves | Where-Object { $_.name -eq $SaveName } | Select-Object -First 1).mode))"
Write-Host "Mod DTK     : $expectedVersion, DLL SHA-256 identique au paquet"
Write-Host "Bridge      : connecté"
Write-Host "kRPC        : connecté au vrai jeu"
Write-Host "Partie      : liée correctement à DTK"
if ($null -ne $snapshot.data.save.funds) { Write-Host "Fonds       : $($snapshot.data.save.funds)" }
if ($null -ne $snapshot.data.save.science) { Write-Host "Science     : $($snapshot.data.save.science)" }
if ($null -ne $snapshot.data.save.reputation) { Write-Host "Réputation  : $($snapshot.data.save.reputation)" }
if ($snapshot.data.live.vessel) { Write-Host "Vaisseau    : $($snapshot.data.live.vessel)" }
if ($snapshot.data.live.body) { Write-Host "Astre       : $($snapshot.data.live.body)" }
if ($null -ne $snapshot.data.live.altitude_m) { Write-Host "Altitude    : $($snapshot.data.live.altitude_m) m" }
Write-Host ""
Write-Host "Aucune écriture n'a été faite par ce script." -ForegroundColor Green
