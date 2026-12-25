[CmdletBinding()]
param(
    [string]$Repository = 'Muratovnik/pinpeck',
    [string]$OutputDir
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($Repository -notmatch '^[a-zA-Z0-9-]+/[a-zA-Z0-9_.-]+$') { throw 'Expected owner/repository.' }
$root = Split-Path -Parent $PSScriptRoot
$release = if (-not $OutputDir) { Join-Path $root 'release' } else {
    $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDir)
}
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$signature = Get-AuthenticodeSignature -LiteralPath $node
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '^CN=OpenJS Foundation,') {
    throw 'Packaging requires an official signed Windows build of Node.js.'
}
if ((& $node -p "process.arch + ':' + process.versions.node.split('.')[0]") -ne 'x64:24') {
    throw 'Packaging requires Node.js 24 for Windows x64.'
}
$manifestPath = Join-Path $root 'tmp/server/manifest.json'
$manifest = Get-Content -Raw -Encoding UTF8 -LiteralPath $manifestPath | ConvertFrom-Json
if ($manifest.name -cne 'Pinpeck' -or $manifest.host_permissions -contains '<all_urls>' -or
    $manifest.permissions -notcontains 'nativeMessaging' -or
    $manifest.version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a production extension build.' }

# Include only the extension payload and its companion runtime. Never ship a profile or checkout.
$files = [ordered]@{
    'node.exe' = $node
    'Node-LICENSE.txt' = Join-Path (Split-Path -Parent $node) 'LICENSE'
    'server.mjs' = Join-Path $root 'tmp/server/server.mjs'
    'ThirdParty.txt' = Join-Path $root 'tmp/server/ThirdParty.txt'
    'Pinpeck.cmd' = Join-Path $PSScriptRoot 'start.cmd'
    'native.cmd' = Join-Path $PSScriptRoot 'native.cmd'
    'extension/manifest.json' = $manifestPath
}
# The build empties this folder first, so all of it belongs to the extension.
$dist = Join-Path $root 'dist'
$built = [IO.Directory]::GetFiles($dist, '*', 'AllDirectories')
[Array]::Sort($built, [StringComparer]::Ordinal)
foreach ($path in $built) {
    $file = $path.Substring($dist.Length + 1).Replace('\', '/')
    if ($file -cne 'manifest.json') { $files["extension/$file"] = $path }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
if ((Test-Path -LiteralPath $release) -and (Get-Item -LiteralPath $release).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
    throw 'The output directory must not be a link.'
}
[void][IO.Directory]::CreateDirectory($release)
$archive = Join-Path $release 'Pinpeck-win-x64.zip'
$temporary = Join-Path $release ([IO.Path]::GetRandomFileName())
try {
    $zip = [IO.Compression.ZipFile]::Open($temporary, 'Create')
    try {
        # A constant time and order give the same checksum for the same files.
        foreach ($entry in $files.GetEnumerator()) {
            $item = $zip.CreateEntry($entry.Key, 'Fastest')
            $item.LastWriteTime = [DateTimeOffset]::new(2000, 1, 1, 0, 0, 0, [TimeSpan]::Zero)
            $source = [IO.File]::OpenRead($entry.Value)
            try {
                $target = $item.Open()
                try { $source.CopyTo($target) } finally { $target.Dispose() }
            } finally { $source.Dispose() }
        }
    } finally { $zip.Dispose() }
    Move-Item -LiteralPath $temporary -Destination $archive -Force
} finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
}
$sha = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
$source = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'install.ps1'))
$installer = Join-Path $release 'install.ps1'
$version = $manifest.version
$source = $source.Replace('@REPOSITORY@', $Repository).Replace('@VERSION@', $version).Replace('@SHA256@', $sha)
$hashes = foreach ($file in $files.Keys) {
    "$((Get-FileHash -LiteralPath $files[$file] -Algorithm SHA256).Hash)  $file"
}
$source = $source.Replace('@HASHES@', ($hashes -join ','))
[IO.File]::WriteAllText($installer, $source, [Text.UTF8Encoding]::new($true))
Write-Host "Release v$version ready in $release"
Write-Host "Pinpeck-win-x64.zip  SHA256 $sha"
Write-Host "install.ps1           SHA256 $((Get-FileHash -LiteralPath $installer).Hash)"
