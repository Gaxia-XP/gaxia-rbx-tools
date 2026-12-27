# Opens the review place. Particles can't draw an EditableImage, so the pictures and the sounds made here are copied
# into Studio's own content folder first (rbxasset://): they show on this PC only, until they are uploaded.
# Closes only the window that already has this same file open (its unsaved changes are lost; the place is built from files).
$work = Split-Path $PSScriptRoot -Parent
$place = Join-Path $work "IceDragon.rbxl"
if (-not (Test-Path $place)) { throw "$place is missing: run python make.py place" }
$studio = Get-ChildItem "$env:LOCALAPPDATA\Roblox\Versions\*\RobloxStudioBeta.exe" | Sort-Object LastWriteTime | Select-Object -Last 1
if (-not $studio) { throw "Roblox Studio was not found" }
$content = Join-Path $studio.DirectoryName "content"
foreach ($pair in @(@("sfx\*.ogg", "sounds"), @("tex\*.png", "textures"))) {
	$to = Join-Path $content "$($pair[1])\icedragon"
	New-Item -ItemType Directory -Force $to | Out-Null
	Copy-Item (Join-Path $work $pair[0]) $to
}
$open = Get-Process RobloxStudioBeta -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle.StartsWith($place) }
if ($open) { $open | Stop-Process -Force; Start-Sleep 2; Remove-Item "$place.lock" -ErrorAction SilentlyContinue }
Start-Process $studio.FullName -ArgumentList "`"$place`""
