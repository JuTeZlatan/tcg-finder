# Compile l'APK Android depuis la copie C:\tcgb (le chemin « Desktop\App TCG » est trop long pour le code natif).
# Usage : powershell -File scripts\build-apk.ps1 [-Full] [-Store [-Version 1.0.1]]
#   -Full : régénère le projet Android (à faire après l'ajout d'un module natif) ; sinon compilation rapide (~1-2 min).
#   -Icons : refait les planches d'icônes intégrées (sinon, refaites seulement si elles ont plus de 7 jours).
#   -Store : version pour le Play Store (fichier .aab signé avec la vraie clé, dans play-store\), au lieu de l'APK d'essai.
#            Le numéro de version (android.versionCode dans app.json) augmente tout seul : Google refuse deux fois le même.
#   -Version : nouvelle version affichée aux utilisateurs (ex. 1.1.0) ; sinon inchangée.
param([switch]$Full, [switch]$Icons, [switch]$Store, [string]$Version)
$ErrorActionPreference = 'Stop'
$src = Split-Path $PSScriptRoot -Parent
$dst = 'C:\tcgb'
$env:ANDROID_HOME = 'C:\Android\Sdk'

# Play Store : clé de signature (gardée hors du projet) et numéro de version.
if ($Store) {
  $keyDir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'TCG Finder - cle Play Store'
  $keyFile = "$keyDir\signature.properties"
  if (-not (Test-Path $keyFile)) { throw "Clé de signature introuvable : $keyFile" }
  $key = ConvertFrom-StringData (Get-Content $keyFile -Raw)
  $utf8 = New-Object Text.UTF8Encoding $false
  $app = [IO.File]::ReadAllText("$src\app.json", $utf8)
  if ($Version) { $app = $app -replace '("version": ")[^"]+', "`${1}$Version" }
  $name = [regex]::Match($app, '"version": "([^"]+)"').Groups[1].Value
  $number = [int][regex]::Match($app, '"versionCode": (\d+)').Groups[1].Value
  # Numéro déjà utilisé par un fichier compilé auparavant : le suivant.
  while (Get-ChildItem "$src\play-store\*-$number.aab" -ErrorAction SilentlyContinue) { $number++ }
  $app = $app -replace '"versionCode": \d+', "`"versionCode`": $number"
  [IO.File]::WriteAllText("$src\app.json", $app, $utf8)
}

# Icônes des personnages et logos des extensions intégrés à l'appli (affichage instantané) : scripts/make-icons.mjs.
$index = "$src\src\generated\icons.js"
# Planche effacée (nettoyeur de disque…) : tout est refait.
$lost = (Test-Path $index) -and [bool]([regex]::Matches((Get-Content $index -Raw), 'assets/icons/[\w-]+\.webp') | Where-Object { -not (Test-Path "$src\$($_.Value)") })
if ($Icons -or $lost -or -not (Test-Path $index) -or ((Get-Date) - (Get-Item $index).LastWriteTime).TotalDays -gt 7) {
  Push-Location $src
  node --import ./scripts/node-app/register.mjs scripts/make-icons.mjs
  $iconsCode = $LASTEXITCODE
  Pop-Location
  if ($iconsCode -ne 0) { exit $iconsCode }
}

if ($Full -or -not (Test-Path "$dst\android")) {
  # Seulement les dossiers du projet : le reste de C:\tcgb (outils, essais) n'est ni copié ni effacé.
  foreach ($d in 'node_modules', 'src', 'assets', 'modules', 'plugins') { robocopy "$src\$d" "$dst\$d" /MIR /MT:16 /NFL /NDL /NJH /NJS /NP | Out-Null }
  Copy-Item "$src\app.json", "$src\package.json", "$src\package-lock.json", "$src\metro.config.js", "$src\google-services.json", "$src\.env" $dst -Force
  Push-Location $dst
  npx expo prebuild --platform android --clean
  Pop-Location
} else {
  # Rapide : seulement le code et les données, en gardant les caches de compilation.
  foreach ($d in 'src', 'assets', 'modules', 'plugins') { robocopy "$src\$d" "$dst\$d" /MIR /NFL /NDL /NJH /NJS /NP | Out-Null }
  Copy-Item "$src\app.json", "$src\package.json", "$src\metro.config.js", "$src\.env" $dst -Force
  # Gradle ne surveille pas assets/data : on force la régénération du bundle JS + ressources.
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue `
    "$dst\android\app\build\generated\assets\react", `
    "$dst\android\app\build\generated\res\react"
  # Play Store : numéro de version et signature reportés dans le projet Android (sans le refaire entièrement).
  if ($Store) {
    Push-Location $dst
    $env:CI = '1'
    npx expo prebuild --platform android --no-install
    $prebuild = $LASTEXITCODE
    Remove-Item Env:CI
    Pop-Location
    if ($prebuild -ne 0) { exit $prebuild }
  }
}

# CMake 3.31.6 : son ninja gère les chemins longs (le 3.22.1 par défaut échoue).
# Réécrit à chaque compilation : un `expo prebuild` peut effacer ce fichier.
Set-Content -Path "$dst\android\local.properties" -Encoding ascii -Value "sdk.dir=C\:\\Android\\Sdk`ncmake.dir=C\:\\Android\\Sdk\\cmake\\3.31.6"

# Mémoire de Gradle : avec les nombreux modules, R8 dépasse les 512 Mo de « Metaspace » par défaut et Gradle se bloque.
$props = "$dst\android\gradle.properties"
(Get-Content $props) -replace '^org\.gradle\.jvmargs=.*', 'org.gradle.jvmargs=-Xmx4096m -XX:MaxMetaspaceSize=1536m' | Set-Content $props -Encoding ascii

$t = Get-Date
Push-Location "$dst\android"
if ($Store) {
  # Mots de passe donnés à Gradle par l'environnement (jamais écrits dans le projet ni dans la commande).
  $env:ORG_GRADLE_PROJECT_TCGF_STORE_FILE = "$keyDir\$($key.storeFile)"
  $env:ORG_GRADLE_PROJECT_TCGF_STORE_PASSWORD = $key.storePassword
  $env:ORG_GRADLE_PROJECT_TCGF_KEY_ALIAS = $key.keyAlias
  $env:ORG_GRADLE_PROJECT_TCGF_KEY_PASSWORD = $key.keyPassword
  # Tous les téléphones, 32 bits compris : Google n'envoie à chacun que sa part.
  .\gradlew.bat bundleRelease '-PreactNativeArchitectures=arm64-v8a,armeabi-v7a,x86_64'
  $code = $LASTEXITCODE
  Get-ChildItem Env:ORG_GRADLE_PROJECT_TCGF_* | Remove-Item
  Pop-Location
  if ($code -ne 0) { exit $code }
  $out = "$src\play-store\TCG-Finder-$name-$number.aab"
  New-Item -ItemType Directory -Force "$src\play-store" | Out-Null
  Copy-Item "$dst\android\app\build\outputs\bundle\release\app-release.aab" $out -Force
  "Version Play Store prête en $([math]::Round(((Get-Date) - $t).TotalMinutes, 1)) min : $out"
  exit 0
}
# arm64 : téléphones ; x86_64 : émulateur. (Les vieux téléphones 32 bits ne sont pas couverts.)
.\gradlew.bat assembleRelease '-PreactNativeArchitectures=arm64-v8a,x86_64'
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { exit $code }
Copy-Item "$dst\android\app\build\outputs\apk\release\app-release.apk" "$src\TCG-Finder.apk" -Force
"APK prête en $([math]::Round(((Get-Date) - $t).TotalMinutes, 1)) min : $src\TCG-Finder.apk"
