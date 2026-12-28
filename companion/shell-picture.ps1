# Reads one picture for companion/shell.mjs. Its own process, so that a network folder that
# doesn't answer or a broken picture holds up nothing else.
# The first line on stdout is JSON: { problem } (elevated, missing, too big, not a picture) or
# { type, bytes, width, height, smaller }. After it comes the picture, in base64: the file as
# it is, or a smaller copy when it has more than MaxBytes or a side longer than MaxSide.
param([string]$Path, [int]$MaxBytes, [int]$MaxSide, [int]$MaxFileBytes)
$ErrorActionPreference = 'Stop'
function Send-Problem([string]$Problem) {
    [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ problem = $Problem }))
    exit 0
}
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
if ((New-Object Security.Principal.WindowsPrincipal $identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Send-Problem 'elevated' }
if (-not [IO.File]::Exists($Path)) { Send-Problem 'missing' }
if ((New-Object IO.FileInfo $Path).Length -gt $MaxFileBytes) { Send-Problem 'too big' }
$bytes = [IO.File]::ReadAllBytes($Path)
$head = [Text.Encoding]::GetEncoding(28591).GetString($bytes, 0, [Math]::Min(12, $bytes.Length))
$type = ''
if ($head.StartsWith("$([char]0x89)PNG", 'Ordinal')) { $type = 'image/png' }
elseif ($head.StartsWith("$([char]0xFF)$([char]0xD8)$([char]0xFF)", 'Ordinal')) { $type = 'image/jpeg' }
elseif ($head.StartsWith('GIF8', 'Ordinal')) { $type = 'image/gif' }
elseif ($head -cmatch '^RIFF[\s\S]{4}WEBP$') { $type = 'image/webp' }
$info = @{ type = $type; bytes = $bytes.Length; smaller = $false }
if ($type -eq 'image/webp') { # Windows' own drawing can't read it
    if ($bytes.Length -gt $MaxBytes) { Send-Problem 'too big' }
} else {
    Add-Type -AssemblyName System.Drawing
    try { $picture = [Drawing.Image]::FromStream((New-Object IO.MemoryStream (, $bytes))) } catch { Send-Problem 'not a picture' }
    $info.width = $picture.Width
    $info.height = $picture.Height
    $longest = [Math]::Max($picture.Width, $picture.Height)
    if (-not $type -or $bytes.Length -gt $MaxBytes -or $longest -gt $MaxSide) {
        $scale = [Math]::Min(1.0, $MaxSide / $longest) # 1.0: with 1 it counts in whole numbers
        $copy = New-Object Drawing.Bitmap ([Math]::Max(1, [int]($picture.Width * $scale))), ([Math]::Max(1, [int]($picture.Height * $scale))), ([Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $canvas = [Drawing.Graphics]::FromImage($copy)
        $canvas.Clear([Drawing.Color]::White) # behind what is see-through: JPEG has no such thing
        $canvas.InterpolationMode = 'HighQualityBicubic'
        $canvas.PixelOffsetMode = 'HighQuality'
        $canvas.DrawImage($picture, (New-Object Drawing.Rectangle 0, 0, $copy.Width, $copy.Height))
        $jpeg = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq 'image/jpeg'
        $options = New-Object Drawing.Imaging.EncoderParameters 1
        $options.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality), ([long]85)
        $out = New-Object IO.MemoryStream
        $copy.Save($out, $jpeg, $options)
        $bytes = $out.ToArray()
        $info.type = 'image/jpeg'
        $info.smaller = $true
        $info.shown_width = $copy.Width
        $info.shown_height = $copy.Height
    }
}
[Console]::Out.WriteLine((ConvertTo-Json -Compress $info))
[Console]::Out.WriteLine([Convert]::ToBase64String($bytes))
