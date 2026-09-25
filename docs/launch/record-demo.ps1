# Records a window (default: Roblox Studio) and turns it into a sped-up GIF for the README / DevForum.
#
#   .\record-demo.ps1 -Out demo.gif                 # record until you press q in this console
#   .\record-demo.ps1 -Out demo.gif -Seconds 180 -Speed 6
#
# Keep the recorded window in front and unobstructed: gdigrab copies what is on screen.
# Writes <Out>.mp4 (full-quality recording) next to the GIF. GitHub and DevForum both display GIFs up to ~10 MB.
param(
  [Parameter(Mandatory)] [string]$Out,
  [string]$WindowTitle,          # default: the first open Roblox Studio window
  [int]$Seconds = 0,             # 0 = until you press q
  [double]$Speed = 6,            # playback speed-up for the GIF
  [int]$Width = 960,
  [int]$Fps = 12
)
$ErrorActionPreference = 'Stop'

if (-not $WindowTitle) {
  $studio = Get-Process RobloxStudioBeta -ErrorAction SilentlyContinue | Where-Object MainWindowTitle | Select-Object -First 1
  if (-not $studio) { throw 'No Roblox Studio window found. Open Studio or pass -WindowTitle.' }
  $WindowTitle = $studio.MainWindowTitle
}

$mp4 = [IO.Path]::ChangeExtension($Out, '.mp4')
$duration = if ($Seconds -gt 0) { @('-t', $Seconds) } else { @() }

Write-Host "Recording '$WindowTitle' -> $mp4  (press q to stop)"
# Even width/height are required by libx264.
ffmpeg -hide_banner -loglevel error -y -f gdigrab -framerate 30 -i "title=$WindowTitle" @duration `
  -vf 'crop=trunc(iw/2)*2:trunc(ih/2)*2' -c:v libx264 -preset ultrafast -crf 18 -pix_fmt yuv420p $mp4
if ($LASTEXITCODE) { throw "ffmpeg recording failed ($LASTEXITCODE)" }

Write-Host "Encoding GIF at ${Speed}x, $Width px, $Fps fps -> $Out"
$filter = "setpts=PTS/$Speed,fps=$Fps,scale=${Width}:-1:flags=lanczos,split[a][b];" +
          "[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle"
ffmpeg -hide_banner -loglevel error -y -i $mp4 -filter_complex $filter $Out
if ($LASTEXITCODE) { throw "ffmpeg GIF encode failed ($LASTEXITCODE)" }

$mb = (Get-Item $Out).Length / 1MB
Write-Host ('{0}: {1:N1} MB' -f $Out, $mb)
if ($mb -gt 10) { Write-Warning 'Over 10 MB. Re-run with a higher -Speed, a lower -Width, or a lower -Fps.' }
