# sync-plugin.ps1
# Build the plugin from plugin/src and copy it to Roblox Studio's plugin folder.
# Run after editing plugin/src, then reload the plugin in Studio.

# plugin/GaxiaRbxTools.lua is built, so an edit to plugin/src reaches Studio only through a build.
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] node is not on PATH; it builds the plugin (plugin/build.mjs)" -ForegroundColor Red
    exit 1
}
node (Join-Path $PSScriptRoot "plugin\build.mjs")
if ($LASTEXITCODE -ne 0) { exit 1 }

$src = Join-Path $PSScriptRoot "plugin\GaxiaRbxTools.lua"
$dst = Join-Path $env:LOCALAPPDATA "Roblox\Plugins\GaxiaRbxTools.lua"

if (-not (Test-Path $src)) {
    Write-Host "[ERROR] Source not found: $src" -ForegroundColor Red
    exit 1
}

# Resolve the outer token to bake into the plugin's AUTH_TOKEN.
# Mirrors the broker's OUTER_TOKEN precedence (server.mjs / loadOrMintMachineToken):
#   explicit ROBLOX_MCP_TOKEN env > (ROBLOX_MCP_ALLOW_TOKENLESS=1 ? "" : machine-token file) > "".
$token = $env:ROBLOX_MCP_TOKEN
if ([string]::IsNullOrEmpty($token)) {
    if ($env:ROBLOX_MCP_ALLOW_TOKENLESS -eq "1") {
        # Operator opted out of machine-token auth - the broker's loadOrMintMachineToken
        # returns "" under this flag, so bake an empty AUTH_TOKEN to match (no auth).
        $token = ""
    } else {
        $tokenFile = Join-Path $env:LOCALAPPDATA "Roblox-MCP\broker-token"
        if (Test-Path $tokenFile) {
            $token = (Get-Content -Path $tokenFile -Raw).Trim()
        }
    }
}
if ([string]::IsNullOrEmpty($token)) { $token = "" }

# Read source as UTF-8 EXPLICITLY. Windows PowerShell 5.1's `Get-Content`
# without -Encoding decodes BOM-less files as ANSI (CP1252): every UTF-8
# multi-byte char (em-dash, check mark, box drawing) became mojibake ("â€")
# that was then re-encoded as UTF-8 into the installed plugin - which is what
# Studio's Output/dock displayed. .NET ReadAllText with UTF8Encoding decodes
# BOM-less UTF-8 correctly (and still strips a BOM if one ever appears).
$content = [System.IO.File]::ReadAllText($src, (New-Object System.Text.UTF8Encoding($false)))
$escaped = $token.Replace('\', '\\').Replace('"', '\"')
$content = $content -replace '(?m)^(local AUTH_TOKEN = ")[^"]*(")', "local AUTH_TOKEN = `"$escaped`""

# Guard: the plugin source must stay pure ASCII. Non-ASCII in the source is one
# encoding accident away from mojibake in Studio (this exact bug shipped once).
# The plugin now uses ASCII equivalents everywhere (- | * + ! [GREEN] ...), so
# anything slipping back in is a mistake - fail loudly instead of installing it.
$nonAscii = [regex]::Matches($content, "[^\x00-\x7F]")
if ($nonAscii.Count -gt 0) {
    Write-Host "[ERROR] Source has $($nonAscii.Count) non-ASCII char(s) - the plugin must stay ASCII (mojibake guard). Fix plugin/src first." -ForegroundColor Red
    exit 1
}
# Write UTF-8 WITHOUT a BOM. PowerShell 5.1's `Set-Content -Encoding utf8` prepends a
# UTF-8 BOM (EF BB BF), which Luau rejects at parse time ("got Unicode character U+feff")
# so the plugin fails to load. .NET's UTF8Encoding($false) emits no BOM.
[System.IO.File]::WriteAllText($dst, $content, (New-Object System.Text.UTF8Encoding($false)))

# Guard: never ship a BOM again (this script has regressed on output encoding before).
$head = [System.IO.File]::ReadAllBytes($dst)
if ($head.Length -ge 3 -and $head[0] -eq 0xEF -and $head[1] -eq 0xBB -and $head[2] -eq 0xBF) {
    Write-Host "[ERROR] Output has a UTF-8 BOM - Luau will reject it. Aborting." -ForegroundColor Red
    exit 1
}

$size = (Get-Item $dst).Length
Write-Host "[OK] Synced plugin ($size bytes)" -ForegroundColor Green
Write-Host "     $src" -ForegroundColor DarkGray
Write-Host "  -> $dst" -ForegroundColor DarkGray

# The plugin was installed as MultiAIPlugin.lua before v7.9.0 and as RobloxMCP.lua before v8.0.0. (rename-sweep: keep)
# Remove those copies, or Studio would load two plugins that both poll the broker.
foreach ($oldName in @("MultiAIPlugin.lua", "RobloxMCP.lua")) { # rename-sweep: keep
    $old = Join-Path $env:LOCALAPPDATA "Roblox\Plugins\$oldName"
    if (Test-Path $old) {
        Remove-Item -Path $old -Force
        Write-Host "[OK] Removed the old plugin file $oldName" -ForegroundColor Green
    }
}

if ($token -ne "") {
    Write-Host "[OK] Baked AUTH_TOKEN into plugin (machine-token auth ENABLED)" -ForegroundColor Green
} else {
    Write-Host "[WARN] No token found - plugin installed WITHOUT auth (start the broker once, then re-run to bake the machine token)" -ForegroundColor Yellow
}
Write-Host ""
Write-Host "Next: In Roblox Studio, click Plugins tab -> right-click GaxiaRbxTools -> Reload" -ForegroundColor Yellow
