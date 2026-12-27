# Opens the review place. The picture is copied into Studio's own content folder first (rbxasset://): it shows on this
# PC only, until it is uploaded. Closes only the window that already has this same file open.
$work = Split-Path $PSScriptRoot -Parent
$place = Join-Path $work "RedDragon.rbxl"
if (-not (Test-Path $place)) { throw "$place is missing: run python make.py all" }
$studio = Get-ChildItem "$env:LOCALAPPDATA\Roblox\Versions\*\RobloxStudioBeta.exe" | Sort-Object LastWriteTime | Select-Object -Last 1
if (-not $studio) { throw "Roblox Studio was not found" }
$to = Join-Path $studio.DirectoryName "content\rig2d"
New-Item -ItemType Directory -Force $to | Out-Null
Copy-Item (Join-Path $work "out\RedDragon.png") $to
$open = Get-Process RobloxStudioBeta -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle.StartsWith($place) }
if ($open) { $open | Stop-Process -Force; Start-Sleep 2; Remove-Item "$place.lock" -ErrorAction SilentlyContinue }
Start-Process $studio.FullName -ArgumentList "`"$place`""
