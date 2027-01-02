param(
    [string]$KspManaged = ""
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$project = Join-Path $PSScriptRoot "DTKEnterprise.csproj"
$source = Join-Path $PSScriptRoot "src\DTKEnterprise.cs"
$packageDir = Join-Path $root "app\build\mod-ksp"
$builtDll = Join-Path $PSScriptRoot "bin\Release\DTKEnterprise.dll"
$packagedDll = Join-Path $packageDir "DTKEnterprise.dll"
$versionFile = Join-Path $packageDir "DTKEnterprise.version"
$manifestFile = Join-Path $packageDir "DTKEnterprise.build.json"

if ([string]::IsNullOrWhiteSpace($KspManaged)) {
    $default = "C:\Program Files (x86)\Steam\steamapps\common\Kerbal Space Program\KSP_x64_Data\Managed"
    if (Test-Path $default) { $KspManaged = $default }
}
if ([string]::IsNullOrWhiteSpace($KspManaged) -or -not (Test-Path (Join-Path $KspManaged "Assembly-CSharp.dll"))) {
    throw "DLL KSP introuvables. Relance avec -KspManaged 'CHEMIN\KSP_x64_Data\Managed'. Aucun binaire n'a été remplacé."
}
foreach ($name in @("Assembly-CSharp.dll", "UnityEngine.dll", "UnityEngine.CoreModule.dll", "UnityEngine.UI.dll")) {
    if (-not (Test-Path (Join-Path $KspManaged $name))) { throw "Référence KSP manquante : $name" }
}

Write-Host "Compilation DTKEnterprise contre : $KspManaged"
dotnet build $project -c Release "-p:KSPManaged=$KspManaged" --nologo
if ($LASTEXITCODE -ne 0) { throw "Compilation C# échouée (code $LASTEXITCODE)." }
if (-not (Test-Path $builtDll)) { throw "Compilation annoncée réussie, mais DLL absente : $builtDll" }
if (-not (Test-Path $packagedDll)) { throw "La cible MSBuild n'a pas copié la DLL dans app/build/mod-ksp." }

$builtHash = (Get-FileHash $builtDll -Algorithm SHA256).Hash.ToLowerInvariant()
$packageHash = (Get-FileHash $packagedDll -Algorithm SHA256).Hash.ToLowerInvariant()
if ($builtHash -ne $packageHash) { throw "DLL compilée et DLL embarquée différentes : $builtHash / $packageHash" }

$metadata = Get-Content $versionFile -Raw | ConvertFrom-Json
$match = [regex]::Match((Get-Content $source -Raw), 'const\s+string\s+VERSION\s*=\s*"(\d+\.\d+\.\d+)"')
if (-not $match.Success) { throw "Constante VERSION C# introuvable." }
$sourceVersion = $match.Groups[1].Value
$metadataVersion = "$($metadata.VERSION.MAJOR).$($metadata.VERSION.MINOR).$($metadata.VERSION.PATCH)"
if ($sourceVersion -ne $metadataVersion) { throw "Version C# $sourceVersion différente de DTKEnterprise.version $metadataVersion." }

$sourceText = [System.IO.File]::ReadAllText($source).Replace("`r`n", "`n").Replace("`r", "`n")
$projectText = [System.IO.File]::ReadAllText($project).Replace("`r`n", "`n").Replace("`r", "`n")
$combinedText = $sourceText + [char]0 + $projectText + [char]0
$sha = [System.Security.Cryptography.SHA256]::Create()
try {
    $inputHash = ([BitConverter]::ToString($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($combinedText)))).Replace("-", "").ToLowerInvariant()
} finally {
    $sha.Dispose()
}

$manifest = [ordered]@{
    schema = 1
    assembly = "DTKEnterprise"
    version = $sourceVersion
    dllSha256 = $packageHash
    inputSha256 = $inputHash
    targetFramework = "net472"
    builtAtUtc = [DateTime]::UtcNow.ToString("o")
}
New-Item -ItemType Directory -Force -Path $packageDir | Out-Null
$manifest | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 $manifestFile

Write-Host ""
Write-Host "DLL compilée et synchronisée."
Write-Host "Version : $sourceVersion"
Write-Host "SHA-256 DLL : $packageHash"
Write-Host "Manifeste : $manifestFile"
Write-Host "À versionner ensemble :"
Write-Host "  app/build/mod-ksp/DTKEnterprise.dll"
Write-Host "  app/build/mod-ksp/DTKEnterprise.build.json"
