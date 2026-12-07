# Builds build\PriceChangeExplainerExtended-Setup-<version>.exe on Windows.
# Bundles the Node.js runtime found on this machine (node.exe), the production build, the prompts, the sample data and the launcher.
# Run from the repository root:  powershell -ExecutionPolicy Bypass -File installer\build.ps1
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
Push-Location src
npm ci
npm run build
Pop-Location
$bundle = "build\bundle"
if (Test-Path $bundle) { Remove-Item $bundle -Recurse -Force }
New-Item -ItemType Directory -Force $bundle | Out-Null
Copy-Item (Get-Command node).Source "$bundle\node.exe"
Copy-Item src\.output "$bundle\.output" -Recurse
Copy-Item src\prompts "$bundle\prompts" -Recurse
Copy-Item sample_data "$bundle\sample_data" -Recurse
Copy-Item installer\launcher.mjs "$bundle\launcher.mjs"
Copy-Item LICENSE "$bundle\LICENSE.txt"
$leaks = Get-ChildItem $bundle -Recurse -File | Where-Object { $_.Name -in @('.env', 'settings.json') -or $_.Extension -eq '.sqlite' }
if ($leaks) { throw "Files that must not ship: $($leaks.FullName -join ', ')" }
$iscc = @("$env:LOCALAPPDATA\Programs\Inno Setup 7\ISCC.exe", "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
  "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw "Inno Setup (ISCC.exe) not found. Install it from https://jrsoftware.org/isdl.php" }
& $iscc installer\setup.iss
if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed" }
Write-Host "Installer: build\PriceChangeExplainerExtended-Setup-*.exe"
