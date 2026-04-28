param(
  [ValidateSet("win", "mac", "all")]
  [string]$Platform = "win",
  [switch]$SkipDesktopBuild,
  [switch]$CleanDist
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$desktopDir = Join-Path $repoRoot "apps\desktop"
$distDir = Join-Path $desktopDir "dist"
$releaseDir = Join-Path $repoRoot "release\installers"

$isWindows = $env:OS -eq "Windows_NT"
$isMac = [System.Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([System.Runtime.InteropServices.OSPlatform]::OSX)

function Invoke-CommandChecked {
  param(
    [Parameter(Mandatory = $true)]
    [scriptblock]$Command,
    [Parameter(Mandatory = $true)]
    [string]$FailureMessage
  )

  & $Command
  if ($LASTEXITCODE -ne 0) {
    throw $FailureMessage
  }
}

function Assert-PlatformSupported {
  param(
    [Parameter(Mandatory = $true)]
    [string]$RequestedPlatform
  )

  switch ($RequestedPlatform) {
    "win" {
      if (-not $isWindows) {
        throw "El instalador de Windows debe generarse desde Windows."
      }
    }
    "mac" {
      if (-not $isMac) {
        throw "El instalador de macOS solo puede generarse desde macOS. Desde esta maquina no es posible crear el .dmg."
      }
    }
  }
}

function Copy-ArtifactSet {
  param(
    [Parameter(Mandatory = $true)]
    [string]$PlatformName,
    [Parameter(Mandatory = $true)]
    [System.IO.FileInfo]$Artifact
  )

  $targetDir = Join-Path $releaseDir $PlatformName
  New-Item -ItemType Directory -Force -Path $targetDir | Out-Null

  $copiedMain = Join-Path $targetDir $Artifact.Name
  Copy-Item $Artifact.FullName $copiedMain -Force

  $blockMapPath = "$($Artifact.FullName).blockmap"
  if (Test-Path $blockMapPath) {
    Copy-Item $blockMapPath (Join-Path $targetDir ([System.IO.Path]::GetFileName($blockMapPath))) -Force
  }

  return $copiedMain
}

function Resolve-RceditBinary {
  $candidate = Join-Path $repoRoot "node_modules\.pnpm\electron-winstaller@5.4.0\node_modules\electron-winstaller\vendor\rcedit.exe"
  if (Test-Path $candidate) {
    return $candidate
  }

  $fallback = Get-ChildItem -Path (Join-Path $repoRoot "node_modules\.pnpm") -Recurse -Filter "rcedit.exe" -ErrorAction SilentlyContinue |
    Select-Object -First 1

  if ($fallback) {
    return $fallback.FullName
  }

  throw "No encontre rcedit.exe para parchear el icono del ejecutable de Windows."
}

function Build-WindowsInstaller {
  if (-not $isWindows) {
    throw "El instalador de Windows debe generarse desde Windows."
  }

  $builder = Join-Path $desktopDir "node_modules\.bin\electron-builder.cmd"
  if (-not (Test-Path $builder)) {
    throw "No encontre electron-builder en $builder"
  }

  $rcedit = Resolve-RceditBinary
  $unpackedDir = Join-Path $distDir "win-unpacked"
  $exePath = Join-Path $unpackedDir "Standly.exe"
  $iconPath = Join-Path $desktopDir "build-resources\icon.ico"

  Push-Location $desktopDir
  try {
    & $builder --win dir --publish never | Out-Host
    if ($LASTEXITCODE -ne 0) {
      throw "electron-builder no pudo generar win-unpacked."
    }

    if (-not (Test-Path $exePath)) {
      throw "No se encontro el ejecutable empaquetado en $exePath"
    }

    & $rcedit $exePath --set-icon $iconPath
    if ($LASTEXITCODE -ne 0) {
      throw "No se pudo aplicar el icono de Standly al ejecutable empaquetado."
    }

    & $builder --win msi --prepackaged $unpackedDir --publish never | Out-Host
    $builderExitCode = $LASTEXITCODE
  } finally {
    Pop-Location
  }

  $installer = Get-ChildItem $distDir -Filter "*.msi" -File |
    Where-Object { $_.Length -gt 1MB } |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1

  if (-not $installer) {
    throw "electron-builder termino sin dejar un instalador .msi utilizable."
  }

  if ($builderExitCode -ne 0) {
    Write-Warning "electron-builder devolvio codigo $builderExitCode, pero el instalador se genero. Se continuara usando el artefacto producido."
  }

  return Copy-ArtifactSet -PlatformName "windows" -Artifact $installer
}

function Build-MacInstaller {
  if (-not $isMac) {
    throw "El instalador de macOS solo puede generarse desde macOS. Desde esta maquina no es posible crear el .dmg."
  }

  $builder = Join-Path $desktopDir "node_modules/.bin/electron-builder"
  if (-not (Test-Path $builder)) {
    throw "No encontre electron-builder en $builder"
  }

  Push-Location $desktopDir
  try {
    & $builder --mac dmg --publish never | Out-Host
    if ($LASTEXITCODE -ne 0) {
      throw "electron-builder no pudo generar el instalador de macOS."
    }
  } finally {
    Pop-Location
  }

  $installer = Get-ChildItem $distDir -Filter "*.dmg" -File |
    Where-Object { $_.Length -gt 1MB } |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1

  if (-not $installer) {
    throw "No se encontro el .dmg generado."
  }

  return Copy-ArtifactSet -PlatformName "macos" -Artifact $installer
}

if ($CleanDist -and (Test-Path $distDir)) {
  Remove-Item $distDir -Recurse -Force
}

Assert-PlatformSupported -RequestedPlatform $Platform

if (-not $SkipDesktopBuild) {
  Push-Location $repoRoot
  try {
    Invoke-CommandChecked -Command { pnpm --filter @standly/desktop build } -FailureMessage "No se pudo compilar el desktop."
  } finally {
    Pop-Location
  }
}

New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null

$results = @()

switch ($Platform) {
  "win" {
    $results += [pscustomobject]@{
      Platform = "windows"
      Artifact = Build-WindowsInstaller
    }
  }
  "mac" {
    $results += [pscustomobject]@{
      Platform = "macos"
      Artifact = Build-MacInstaller
    }
  }
  "all" {
    $results += [pscustomobject]@{
      Platform = "windows"
      Artifact = Build-WindowsInstaller
    }
    if ($isMac) {
      $results += [pscustomobject]@{
        Platform = "macos"
        Artifact = Build-MacInstaller
      }
    } else {
      Write-Warning "Se omitio macOS porque este equipo no corre macOS."
    }
  }
}

$results | Format-Table -AutoSize
