# sync-blender-addon.ps1
# Copy the dev add-on into every detected Blender's scripts/addons folder.
# Run after editing blender/addon/GaxiaRbxTools_Blender.py, then re-enable (or restart) Blender.

$src = Join-Path $PSScriptRoot "blender\addon\GaxiaRbxTools_Blender.py"
if (-not (Test-Path $src)) {
    Write-Host "[ERROR] Source not found: $src" -ForegroundColor Red
    exit 1
}

$root = Join-Path $env:APPDATA "Blender Foundation\Blender"
if (-not (Test-Path $root)) {
    Write-Host "[ERROR] No Blender config dir at $root" -ForegroundColor Red
    exit 1
}

$versions = Get-ChildItem $root -Directory | Select-Object -ExpandProperty Name
$copied = 0
foreach ($v in $versions) {
    $addons = Join-Path $root "$v\scripts\addons"
    if (-not (Test-Path $addons)) { New-Item -ItemType Directory -Force -Path $addons | Out-Null }
    $dst = Join-Path $addons "GaxiaRbxTools_Blender.py"
    Copy-Item -Path $src -Destination $dst -Force
    # The add-on was installed as MultiAI_Blender.py before v7.9.0 and as RobloxMCP_Blender.py before v8.0.0. (rename-sweep: keep)
    foreach ($oldName in @("MultiAI_Blender.py", "RobloxMCP_Blender.py")) { # rename-sweep: keep
        $old = Join-Path $addons $oldName
        if (Test-Path $old) {
            Remove-Item -Path $old -Force
            Write-Host "[OK] Removed the old add-on file $oldName from Blender $v" -ForegroundColor Green
        }
    }
    $size = (Get-Item $dst).Length
    Write-Host "[OK] Synced to Blender $v ($size bytes)" -ForegroundColor Green
    Write-Host "  -> $dst" -ForegroundColor DarkGray
    $copied++
}

if ($copied -eq 0) {
    Write-Host "[WARN] No Blender versions found under $root" -ForegroundColor Yellow
    exit 1
}
Write-Host ""
Write-Host "Next: In each Blender, Edit > Preferences > Add-ons > search 'Gaxia RBX Tools' > enable (once)." -ForegroundColor Yellow
Write-Host "      Already enabled? Disable+enable to reload, or restart Blender." -ForegroundColor Yellow
Write-Host "      Still see 'Multi-AI Blender Bridge' or 'Roblox MCP Blender Bridge' in the list? Disable it and restart Blender (its file is gone)." -ForegroundColor Yellow # rename-sweep: keep
