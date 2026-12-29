[CmdletBinding(DefaultParameterSetName = 'Install')]
param(
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'Pinpeck'),
    [Parameter(ParameterSetName = 'Install')][string]$Archive,
    [Parameter(ParameterSetName = 'Rollback', Mandatory)][switch]$Rollback,
    [ValidateSet('On','Off')][string]$AutoStart,
    [ValidateSet('On','Off')][string]$NativeHost,
    [ValidateNotNullOrEmpty()][string]$StartupDir,
    [switch]$NoLaunch
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Get-PinpeckText([string]$English, [string]$Russian) {
    if ($env:PINPECK_LANGUAGE -eq 'ru') { return $Russian }
    return $English
}

# The packager pins these values together so a new release cannot change an in-flight download.
$version = '@VERSION@'
$expected = '@SHA256@'
$hashes = '@HASHES@'.Split(',')
$asset = 'Pinpeck-win-x64.zip'
$url = "https://github.com/@REPOSITORY@/releases/download/v$version/$asset"
if ($expected -notmatch '^[0-9A-F]{64}$') { throw (Get-PinpeckText 'Use install.ps1 from the Windows release.' 'Используйте install.ps1 из выпуска для Windows.') }
if (-not [Environment]::Is64BitOperatingSystem -or $env:OS -ne 'Windows_NT') {
    throw (Get-PinpeckText 'Pinpeck requires Windows x64.' 'Для Pinpeck нужна Windows x64.')
}

function Assert-PinpeckDirectory([string]$Directory) {
    $item = Get-Item -LiteralPath $Directory -Force
    if (-not $item.PSIsContainer -or $item.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
        throw (Get-PinpeckText "Expected a local directory, not a link: $Directory" "Путь должен указывать на локальную папку без ссылки. Проверьте $Directory")
    }
}

function Get-PinpeckDigest([string]$Directory) {
    Assert-PinpeckDirectory $Directory
    $marker = Join-Path $Directory 'pinpeck.sha256'
    if (-not [IO.File]::Exists($marker) -or [IO.File]::ReadAllText($marker) -notmatch '^[0-9a-f]{64}$') {
        throw (Get-PinpeckText "This folder is not managed by Pinpeck: $Directory" "Pinpeck не управляет папкой $Directory")
    }
    return [IO.File]::ReadAllText($marker)
}

function Test-PinpeckPackage([string]$Directory, [string[]]$Entries) {
    foreach ($entry in $Entries) {
        $hash, $file = $entry -split '  ', 2
        $path = Join-Path $Directory $file
        if (-not [IO.File]::Exists($path) -or (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $hash) { return $false }
    }
    return $true
}

# A copy is checked against its own list because another release may ship different files.
function Test-PinpeckCopy([string]$Directory) {
    $record = Join-Path $Directory 'files.sha256'
    $recorded = [IO.File]::Exists($record)
    $entries = @(if ($recorded) { [IO.File]::ReadAllLines($record) })
    foreach ($file in 'node.exe', 'server.mjs', 'extension/manifest.json') {
        if ($recorded) {
            if (-not ($entries -match "^[0-9A-F]{64}  $([regex]::Escape($file))$")) { return $false }
        } else {
            # Releases before files.sha256 can only be checked for presence.
            $path = Join-Path $Directory $file
            if (-not [IO.File]::Exists($path) -or [IO.FileInfo]::new($path).Length -eq 0) { return $false }
        }
    }
    return (Test-PinpeckPackage $Directory $entries)
}

function Get-PinpeckCopies([string]$Prefix) {
    Get-ChildItem -LiteralPath $base -Directory -Filter "$Prefix-*" |
        Where-Object Name -Match "^$Prefix-\d{21}$" | Sort-Object Name -Descending | ForEach-Object FullName
}

function Find-PinpeckCopy([string[]]$Copies) {
    foreach ($copy in $Copies) {
        $valid = $false
        try {
            [void](Get-PinpeckDigest $copy)
            $valid = Test-PinpeckCopy $copy
        } catch { Write-Verbose "$_" }
        if ($valid) { return $copy }
        Write-Warning (Get-PinpeckText "Skipped a damaged or unrecognized copy: $copy" "Пропущена повреждённая или посторонняя копия: $copy")
    }
}

# Recursive Directory.Delete fails on a nested junction in Windows PowerShell. Links are deleted, never followed.
function Remove-PinpeckTree([string]$Directory) {
    foreach ($item in [IO.DirectoryInfo]::new($Directory).GetFileSystemInfos()) {
        if ($item.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint) -or $item -isnot [IO.DirectoryInfo]) { $item.Delete() }
        else { Remove-PinpeckTree $item.FullName }
    }
    [IO.Directory]::Delete($Directory)
}

function Remove-PinpeckDirectory([string]$Directory) {
    Assert-PinpeckDirectory $Directory
    if ([IO.Path]::GetDirectoryName($Directory) -ne [IO.Path]::GetDirectoryName($current)) { throw "Unexpected path: $Directory" }
    Remove-PinpeckTree $Directory
}

function New-PinpeckPath { Join-Path $base ('staging-' + [guid]::NewGuid().ToString('N')) }

# Paths of the files of a version. Links are never followed.
function Get-PinpeckFiles([string]$Directory, [string]$Prefix = '') {
    foreach ($item in [IO.DirectoryInfo]::new($Directory).GetFileSystemInfos()) {
        if ($item.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) { throw "Unexpected link: $($item.FullName)" }
        if ($item -is [IO.DirectoryInfo]) { Get-PinpeckFiles $item.FullName "$Prefix$($item.Name)\" }
        else { "$Prefix$($item.Name)" }
    }
}

# An antivirus scan can hold a file for a moment, and Windows then refuses to move it.
function Move-PinpeckFile([string]$From, [string]$To) {
    for ($attempt = 1; ; $attempt++) {
        try { [IO.File]::Move($From, $To); return }
        catch {
            if ($attempt -eq 40) { throw (Get-PinpeckText "Another program is using $From. Close it and run the installer again. $($_.Exception.Message)" "Файл $From использует другая программа. Закройте её и запустите установщик снова. $($_.Exception.Message)") }
            Start-Sleep -Milliseconds 250
        }
    }
}

# Windows refuses to move a folder that a running program started in or an open Explorer window
# shows, but lets the files in it move, a running node.exe included. The marker goes last: an
# interrupted switch leaves the old one, and the next run of the installer starts over.
function Move-PinpeckFiles([string]$From, [string]$To) {
    $marker = 'pinpeck.sha256'
    $moved = [Collections.Generic.List[string]]::new()
    try {
        [void][IO.Directory]::CreateDirectory($To)
        # Chrome reads the version from the manifest, so it leaves first and arrives after the rest.
        # From native.cmd the next run tells how this version was connected, so it is away the least.
        $files = @(Get-PinpeckFiles $From) -ne $marker
        $rest = @($files) -ne 'extension\manifest.json' -ne 'native.cmd'
        $files = @(@($files) -eq 'extension\manifest.json') + $rest + @(@($files) -eq 'native.cmd')
        if ($To -eq $current) { [array]::Reverse($files) }
        foreach ($file in $files) {
            $target = Join-Path $To $file
            [void][IO.Directory]::CreateDirectory((Split-Path -Parent $target))
            Move-PinpeckFile (Join-Path $From $file) $target
            $moved.Add($file)
        }
        [IO.File]::Copy((Join-Path $From $marker), (Join-Path $To $marker), $true)
    } catch {
        $problem = $_
        # A file that cannot return stays where it is and does not keep the others from it.
        foreach ($file in $moved) {
            try { Move-PinpeckFile (Join-Path $To $file) (Join-Path $From $file) }
            catch { Write-Warning "$_" }
        }
        throw $problem
    }
}

# Keep one previous version and return its path.
function Remove-PinpeckOldCopies {
    $copies = @(Get-PinpeckCopies 'backup')
    $keep = Find-PinpeckCopy $copies
    # Deletion is final, so the kept copy must first prove itself by its own checksums.
    if (-not $keep -or -not [IO.File]::Exists((Join-Path $keep 'files.sha256'))) { return $keep }
    foreach ($copy in $copies) {
        if ($copy -eq $keep) { continue }
        try {
            [void](Get-PinpeckDigest $copy)
            # Windows refuses to delete a running program, so a copy in use stays whole.
            [IO.File]::Delete((Join-Path $copy 'node.exe'))
            [IO.Directory]::Move($copy, ($copy -replace 'backup-(\d{21})$', 'removed-$1'))
            [IO.File]::Delete("$copy.startup")
        } catch {
            Write-Warning (Get-PinpeckText "Old copy left in place: $copy. $($_.Exception.Message)" "Старая копия оставлена: $copy. $($_.Exception.Message)")
        }
    }
    foreach ($copy in Get-PinpeckCopies 'removed') {
        try { Remove-PinpeckDirectory $copy }
        catch {
            Write-Warning (Get-PinpeckText "Could not delete $copy. $($_.Exception.Message)" "Не удалось удалить $copy. $($_.Exception.Message)")
        }
    }
    return $keep
}

function Write-PinpeckFile([string]$Destination, [string]$Content) {
    $temporary = Join-Path $base "$nonce.tmp"
    try {
        [IO.File]::WriteAllText($temporary, $Content)
        [IO.File]::Move($temporary, $Destination)
    } finally { [IO.File]::Delete($temporary) }
}

function Set-PinpeckNativeHost([string]$Mode, [bool]$Native, [switch]$ValidateOnly) {
    if (-not $Mode) { return }
    $name = 'com.pinpeck.local'
    $key = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$name"
    $manifest = Join-Path $base "$name.json"
    $registered = Test-Path -LiteralPath $key
    if ($registered) {
        $entry = Get-Item -LiteralPath $key
        if ($entry.GetValue('') -ne $manifest -or $entry.ValueCount -ne 1 -or $entry.SubKeyCount) {
            throw (Get-PinpeckText "Unmanaged native host: $key" "Посторонняя регистрация приложения Chrome: $key")
        }
    }
    if ($Mode -eq 'Off' -and -not $registered) { return }
    if ($Mode -eq 'On' -and -not $Native) {
        throw (Get-PinpeckText 'This release has no native host.' 'В этой версии нет приложения для Chrome.')
    }
    # Chromium GenerateIdForPath hashes Windows UTF-16 bytes with an uppercase drive letter.
    $path = $extension
    if ($path -match '^[a-z]:') { $path = $path.Substring(0,1).ToUpperInvariant() + $path.Substring(1) }
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $bytes = $sha.ComputeHash([Text.Encoding]::Unicode.GetBytes($path)) }
    finally { $sha.Dispose() }
    $id = -join $(foreach ($byte in $bytes[0..15]) {
        [char](97 + ($byte -shr 4))
        [char](97 + ($byte -band 15))
    })
    $json = [ordered]@{
        name = $name
        description = 'Pinpeck'
        path = $launcher
        type = 'stdio'
        allowed_origins = @("chrome-extension://$id/")
    } | ConvertTo-Json -Compress
    $exists = Test-Path -LiteralPath $manifest
    if ($exists) {
        if ((Get-Item -LiteralPath $manifest -Force).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint) -or
            (([IO.File]::ReadAllText($manifest) | ConvertFrom-Json | ConvertTo-Json -Compress) -cne $json)) {
            throw (Get-PinpeckText "Unmanaged native manifest: $manifest" "Посторонний манифест приложения Chrome: $manifest")
        }
    }
    if ($ValidateOnly) { return }
    if ($Mode -eq 'Off') {
        Remove-Item -LiteralPath $key
        return
    }
    if (-not $exists) { Write-PinpeckFile $manifest $json }
    if (-not $registered) {
        $parent = Split-Path -Parent $key
        if (-not (Test-Path -LiteralPath $parent)) { [void](New-Item -Path $parent -Force) }
        [void](New-Item -Path $key -ItemType String -Value $manifest)
    }
}

function Set-PinpeckStartup([string]$AutoStart, [switch]$ValidateOnly) {
    if (-not $AutoStart) { return }
    Assert-PinpeckDirectory $startupFolder
    $path = Join-Path $startupFolder 'Pinpeck.lnk'
    $target = Join-Path ([Environment]::SystemDirectory) 'WindowsPowerShell\v1.0\powershell.exe'
    $directory = [Management.Automation.Language.CodeGeneration]::EscapeSingleQuotedStringContent($current)
    $arguments = "-NoProfile -NonInteractive -WindowStyle Hidden -Command Start-Process -WindowStyle Hidden -FilePath '$directory\node.exe' -WorkingDirectory '$directory' -ArgumentList 'server.mjs serve'"
    $description = 'Pinpeck local server'
    $shell = New-Object -ComObject WScript.Shell
    if (Test-Path -LiteralPath $path) {
        $item = Get-Item -LiteralPath $path -Force
        $link = if (-not $item.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) { $shell.CreateShortcut($path) }
        if (-not $link -or $link.Description -cne $description -or $link.TargetPath -ne $target -or
            $link.WorkingDirectory -ne $current -or $link.Arguments -cne $arguments) {
            throw (Get-PinpeckText "Unmanaged startup shortcut: $path" "Посторонний ярлык автозагрузки: $path")
        }
        if ($AutoStart -eq 'Off' -and -not $ValidateOnly) { [IO.File]::Delete($path) }
    } elseif ($AutoStart -eq 'On' -and -not $ValidateOnly) {
        $temp = Join-Path $startupFolder "Pinpeck-$nonce.lnk"
        try {
            $link = $shell.CreateShortcut($temp)
            $link.Description = $description
            $link.TargetPath = $target
            $link.WorkingDirectory = $current
            $link.Arguments = $arguments
            $link.WindowStyle = 7
            $link.Save()
            [IO.File]::Move($temp, $path)
        } finally {
            if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
        }
    }
}

function Set-PinpeckIntegration([string]$Backup, [string]$Candidate, [switch]$ValidateOnly) {
    $native = if ($ValidateOnly) { [IO.File]::Exists((Join-Path $Candidate 'native.cmd')) } else { [IO.File]::Exists($launcher) }
    $mode = $NativeHost
    if ($defaultInstall -and -not $mode) {
        $mode = if ($native) { 'On' } else { 'Off' }
    }
    $startup = $AutoStart
    $save = $false
    if (($defaultInstall -or $startupFolder) -and $mode) {
        $source = if ($ValidateOnly) { $current } else { $Backup }
        if ($startupFolder -and $native -and $Backup -and -not [IO.File]::Exists((Join-Path $source 'native.cmd')) -and
            -not [IO.File]::Exists("$Backup.startup")) {
            if (-not $startup) { $startup = 'Off' }
            $save = $true
        } elseif (-not $startup -and -not $native -and $Candidate -and [IO.File]::Exists("$Candidate.startup")) {
            $startup = [IO.File]::ReadAllText("$Candidate.startup")
            if ($startup -cnotin 'On','Off') {
                throw (Get-PinpeckText "Invalid startup state: $Candidate.startup" "Повреждены настройки автозапуска: $Candidate.startup")
            }
        }
    }
    if ($startup -and (-not $startupFolder -or -not (Test-Path -LiteralPath $startupFolder -PathType Container))) {
        throw (Get-PinpeckText 'Startup folder is unavailable. Restore it or specify an existing folder with -StartupDir.' 'Папка автозагрузки недоступна. Восстановите её или укажите существующую папку через -StartupDir.')
    }
    if ($ValidateOnly -or -not $startup) {
        Set-PinpeckStartup $startup -ValidateOnly
        Set-PinpeckNativeHost $mode $native -ValidateOnly:$ValidateOnly
        return
    }
    $existing = Test-Path -LiteralPath (Join-Path $startupFolder 'Pinpeck.lnk')
    $saved = $false
    Set-PinpeckStartup $startup
    try {
        if ($save) {
            $restore = if ($existing) { 'On' } else { 'Off' }
            Write-PinpeckFile "$Backup.startup" $restore
            $saved = $true
        }
        Set-PinpeckNativeHost $mode $native
    } catch {
        if ($saved) { [IO.File]::Delete("$Backup.startup") }
        if ($existing) { Set-PinpeckStartup 'On' } else { Set-PinpeckStartup 'Off' }
        throw
    }
}

function Install-Pinpeck {
    $digest = if (Test-Path -LiteralPath $current) { Get-PinpeckDigest $current }
    $copies = @(Get-PinpeckCopies 'backup')
    if ($Rollback) {
        if (-not $copies) { throw (Get-PinpeckText 'No previous version.' 'Предыдущей версии нет.') }
        $candidate = Find-PinpeckCopy $copies
        if (-not $candidate) { throw (Get-PinpeckText "No intact previous version in $base" "В папке $base нет исправной предыдущей версии") }
    } else {
        if ($digest -eq $expected -and (Test-PinpeckPackage $current $hashes)) {
            $legacy = if ($copies -and ($defaultInstall -or $NativeHost) -and
                -not [IO.File]::Exists((Join-Path $copies[0] 'native.cmd'))) {
                [void](Get-PinpeckDigest $copies[0])
                $copies[0]
            }
            Set-PinpeckIntegration $legacy
            if ($copies.Count -gt 1) { [void](Remove-PinpeckOldCopies) }
            Write-Host (Get-PinpeckText "Pinpeck $version is already installed." "Pinpeck $version уже установлен.")
            return
        }
        $zip = if ($Archive) {
            (Get-Item -LiteralPath $Archive).FullName
        } elseif ($PSScriptRoot -and [IO.File]::Exists((Join-Path $PSScriptRoot $asset))) {
            Join-Path $PSScriptRoot $asset
        } else {
            Write-Host (Get-PinpeckText "Downloading Pinpeck $version..." "Загружаю Pinpeck $version…")
            Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $download
            $download
        }
        if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $expected) {
            throw (Get-PinpeckText "SHA256 mismatch: $zip. Use the archive and installer from the same release." "Контрольная сумма SHA-256 файла $zip не совпала. Возьмите архив и установщик из одного выпуска.")
        }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory($zip, $staging)
        # Archive times are constant, but Chrome derives the cache tag of an extension file from its time.
        $now = [DateTime]::UtcNow
        foreach ($file in [IO.Directory]::GetFiles($staging, '*', 'AllDirectories')) { [IO.File]::SetLastWriteTimeUtc($file, $now) }
        [IO.File]::WriteAllText((Join-Path $staging 'pinpeck.sha256'), $expected)
        [IO.File]::WriteAllLines((Join-Path $staging 'files.sha256'), $hashes)
        $candidate = $staging
        if (-not (Test-PinpeckPackage $candidate $hashes)) { throw (Get-PinpeckText "Incomplete Pinpeck package or damaged file: $candidate" "В пакете Pinpeck отсутствуют или повреждены файлы. Проверьте $candidate") }
    }

    # The new version starts to work beside processes of the old one. A release whose service
    # changes the schema of the database has to refuse here while one of them runs.
    $backup = if ($digest) { Join-Path $base ('backup-' + [DateTime]::UtcNow.ToString('yyyyMMddHHmmssfffffff')) }
    Set-PinpeckIntegration $backup $candidate -ValidateOnly
    if ($digest) {
        try { Move-PinpeckFiles $current $backup }
        catch {
            if ([IO.Directory]::Exists($backup) -and -not @(Get-PinpeckFiles $backup)) { Remove-PinpeckDirectory $backup }
            throw
        }
    } else {
        # The folder appears with its marker at once, so the next run recognizes it if this one stops.
        $first = New-PinpeckPath
        [void][IO.Directory]::CreateDirectory($first)
        [IO.File]::Copy((Join-Path $candidate 'pinpeck.sha256'), (Join-Path $first 'pinpeck.sha256'))
        [IO.Directory]::Move($first, $current)
    }
    try {
        Move-PinpeckFiles $candidate $current
        try { Set-PinpeckIntegration $backup $candidate }
        catch {
            Move-PinpeckFiles $current $candidate
            throw
        }
    }
    catch {
        if ($digest) { Move-PinpeckFiles $backup $current; Remove-PinpeckDirectory $backup }
        elseif (-not $Rollback) {
            # Without its marker the folder would be refused as foreign, so it goes as a whole or stays.
            $failed = New-PinpeckPath
            try { [IO.Directory]::Move($current, $failed); Remove-PinpeckDirectory $failed }
            catch { Write-Warning "$_" }
        }
        throw
    }
    if ($Rollback) {
        # Only empty folders and the marker are left there.
        try { Remove-PinpeckDirectory $candidate }
        catch { Write-Warning (Get-PinpeckText "Could not delete $candidate. $($_.Exception.Message)" "Не удалось удалить $candidate. $($_.Exception.Message)") }
    }
    if ($Rollback -and [IO.File]::Exists("$candidate.startup")) { [IO.File]::Delete("$candidate.startup") }
    $saved = if ($Rollback) { $backup } else { Remove-PinpeckOldCopies }
    if ($saved) { Write-Host (Get-PinpeckText "Previous version saved in $saved" "Предыдущая версия сохранена в $saved") }
}

$base = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($InstallDir)
[void][IO.Directory]::CreateDirectory($base)
Assert-PinpeckDirectory $base
$current = Join-Path $base 'current'
$launcher = Join-Path $current 'native.cmd'
$extension = Join-Path $current 'extension'
$defaultInstall = -not $PSBoundParameters.ContainsKey('InstallDir')
$nonce = [guid]::NewGuid().ToString('N')
$staging = Join-Path $base "staging-$nonce"
$download = Join-Path $base "download-$nonce.zip"
$lock = [IO.File]::Open((Join-Path $base 'install.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try {
    $startupFolder = if ($StartupDir) { $StartupDir } elseif ($AutoStart -or $defaultInstall) {
        [Environment]::GetFolderPath('Startup')
    }
    # The lock is ours, so these belong to a run that was interrupted.
    $stale = Get-ChildItem -LiteralPath $base | Where-Object Name -Match '^(staging-[0-9a-f]{32}|download-[0-9a-f]{32}\.zip)$'
    foreach ($item in $stale) {
        try { if ($item.PSIsContainer) { Remove-PinpeckDirectory $item.FullName } else { $item.Delete() } }
        catch { Write-Warning "$_" }
    }
    Install-Pinpeck
} finally {
    $lock.Dispose()
    if ([IO.File]::Exists($download)) { Remove-Item -LiteralPath $download }
    if ([IO.Directory]::Exists($staging)) {
        Remove-PinpeckDirectory $staging
    }
}
Write-Host "Pinpeck: $current"
if ($AutoStart) {
    Write-Host (Get-PinpeckText "Start at sign-in: $AutoStart. Change with -AutoStart On or -AutoStart Off." "Автозапуск при входе: $AutoStart. Для изменения используйте -AutoStart On или -AutoStart Off.")
}
Write-Host (Get-PinpeckText "Chrome: chrome://extensions > Developer mode > Load unpacked > $extension" "Chrome: chrome://extensions > Режим разработчика > Загрузить распакованное расширение > $extension")
$native = [IO.File]::Exists($launcher)
if ($native) {
    Write-Host (Get-PinpeckText 'After an update, close the Pinpeck editors. The extension then reloads itself within about a minute.' 'После обновления закройте редакторы Pinpeck. Примерно через минуту расширение перезагрузится само.')
} else {
    Write-Host (Get-PinpeckText 'After an update, reload the extension. Paste the pairing key in Pinpeck settings on first use.' 'После обновления перезагрузите расширение. При первом запуске вставьте ключ подключения в настройки Pinpeck.')
}
if (-not $NoLaunch) {
    Invoke-Item -LiteralPath $extension
    if ($native -and $AutoStart -ne 'On') { return }
    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    if ($listeners | Where-Object { $_.Port -eq 43317 -and $_.Address.ToString() -in '127.0.0.1','0.0.0.0','::' }) {
        Write-Warning (Get-PinpeckText 'Port 43317 is in use. If Pinpeck is running, keep its window open. No server was started.' 'Порт 43317 занят. Если Pinpeck уже работает, оставьте его окно открытым. Новый сервер не запущен.')
        return
    }
    & (Join-Path $current 'node.exe') (Join-Path $current 'server.mjs') serve
    if ($LASTEXITCODE -and $LASTEXITCODE -ne -1073741510) {
        throw (Get-PinpeckText "Pinpeck server exited with code $LASTEXITCODE. See the server output above." "Сервер Pinpeck завершился с кодом $LASTEXITCODE. Подробности в сообщениях выше.")
    }
}
