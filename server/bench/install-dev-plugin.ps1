<#
.SYNOPSIS
  Installs (or removes) a dev copy of this branch's Studio plugin for the route bench.

.DESCRIPTION
  Builds plugin/GaxiaRbxTools.lua from plugin/src and writes it to %LOCALAPPDATA%\Roblox\Plugins\GaxiaRbxTools_PFDev.lua (UTF-8, no BOM) with four
  lines changed, so it runs beside the installed plugin without touching it:
    - SERVER_URL points at localhost:<Port> (the bench's own server, never the shared broker on 8765);
    - AUTH_TOKEN is <Token> (route-bench.mjs reads it back from the installed copy);
    - its toolbar is "Gaxia RBX Tools PF Dev";
    - its session-picker widget id is "MultiAISessionPickerPFDev".
  Each of the four must match exactly once, or nothing is written.
  The copy loads into every open Studio window until it is removed with -Remove.

.EXAMPLE
  .\server\bench\install-dev-plugin.ps1 -Port 8791 -Token 0123abcd...
.EXAMPLE
  .\server\bench\install-dev-plugin.ps1 -Remove
#>
param(
  [int]$Port = 8791,
  [string]$Token = "",
  [switch]$Remove
)
$ErrorActionPreference = "Stop"

$plugins = Join-Path $env:LOCALAPPDATA "Roblox\Plugins"
$dest = Join-Path $plugins "GaxiaRbxTools_PFDev.lua"
# Before v8.0.0 this copy was RobloxMCP_PFDev.lua; drop it so Studio never loads two dev plugins. (rename-sweep: keep)
$oldDest = Join-Path $plugins "RobloxMCP_PFDev.lua" # rename-sweep: keep
if (Test-Path -LiteralPath $oldDest) { Remove-Item -LiteralPath $oldDest -Force; Write-Output "removed old $oldDest" }

if ($Remove) {
  if (Test-Path -LiteralPath $dest) {
    Remove-Item -LiteralPath $dest -Force
    Write-Output "removed $dest"
  } else {
    Write-Output "not installed: $dest"
  }
  exit 0
}

if ($Port -lt 1 -or $Port -gt 65535 -or $Port -eq 8765) {
  throw "install-dev-plugin: -Port must be a free port other than the shared broker's 8765 (got $Port)"
}
if (-not $Token) {
  $bytes = New-Object byte[] 16
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $Token = -join ($bytes | ForEach-Object { $_.ToString("x2") })
}
if ($Token -notmatch '^[A-Za-z0-9_-]+$') {
  throw "install-dev-plugin: -Token may hold only letters, digits, - and _"
}

node (Join-Path $PSScriptRoot "..\..\plugin\build.mjs")
if ($LASTEXITCODE -ne 0) { throw "install-dev-plugin: plugin/build.mjs failed" }
$src = Join-Path $PSScriptRoot "..\..\plugin\GaxiaRbxTools.lua"
$text = [System.IO.File]::ReadAllText((Resolve-Path -LiteralPath $src).Path, [System.Text.Encoding]::UTF8)

# Replace the one match of $pattern (a regex) with $replacement (.NET substitutions: $1 is the first group).
function Set-Once([string]$text, [string]$pattern, [string]$replacement, [string]$what) {
  $re = [regex]::new($pattern, [System.Text.RegularExpressions.RegexOptions]::Multiline)
  $n = $re.Matches($text).Count
  if ($n -ne 1) {
    throw "install-dev-plugin: expected one $what in plugin/GaxiaRbxTools.lua, found $n"
  }
  return $re.Replace($text, $replacement, 1)
}

$text = Set-Once $text ([regex]::Escape('local SERVER_URL = "http://localhost:8765"')) ('local SERVER_URL = "http://localhost:' + $Port + '"') "SERVER_URL line"
$text = Set-Once $text 'local AUTH_TOKEN = "[^"\r\n]*"' ('local AUTH_TOKEN = "' + $Token + '"') "AUTH_TOKEN line"
$text = Set-Once $text ([regex]::Escape('plugin:CreateToolbar("Gaxia RBX Tools")')) 'plugin:CreateToolbar("Gaxia RBX Tools PF Dev")' "Gaxia RBX Tools toolbar"
# The widget id also appears in a comment above it: only the code line (an argument on its own line) counts.
$text = Set-Once $text '^(\s*)"MultiAISessionPicker",' '$1"MultiAISessionPickerPFDev",' "session picker widget id"

if (-not (Test-Path -LiteralPath $plugins)) {
  New-Item -ItemType Directory -Path $plugins | Out-Null
}
[System.IO.File]::WriteAllText($dest, $text, (New-Object System.Text.UTF8Encoding($false)))
Write-Output "installed $dest (port $Port, toolbar Gaxia RBX Tools PF Dev). Studio loads it into every open window; remove it with -Remove."
