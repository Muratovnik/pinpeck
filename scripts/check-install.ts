import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { join, relative } from 'node:path'
import { checkCopies, checkNotes } from '#scripts/check-copies.ts'
import { checkExtension } from '#scripts/check-extension.ts'
import { root, windowsPowerShellEnv } from '#scripts/paths.ts'

const tmp = join(root, 'tmp')
mkdirSync(tmp, { recursive: true })
assert.equal(realpathSync(tmp), tmp)
const work = mkdtempSync(join(tmp, 'pinpeck-install-'))
const installer = join(root, 'release', 'install.ps1')
const location = join(work, "Pinpeck O'Brien & $test")
const startup = join(work, 'Startup')
const shortcut = join(startup, 'Pinpeck.lnk')
const current = join(location, 'current')
const marker = join(current, 'pinpeck.sha256')
const installed = () => readFileSync(marker, 'utf8')
const children = () => readdirSync(location).filter((name) => name.startsWith('backup-'))
const parameters = (options: string[], script: string, base: string) => [
  '-NoProfile',
  '-File',
  script,
  ...(script === installer ? ['-InstallDir', base] : []),
  '-StartupDir',
  startup,
  '-NoLaunch',
  ...options,
]
const context = () => ({
  cwd: work,
  env: { ...windowsPowerShellEnv(), PINPECK_LANGUAGE: 'en', INSTALLER: installer },
  windowsHide: true,
})
const execute = (options: string[], script: string, base: string, shell: string) => {
  const result = spawnSync(shell, parameters(options, script, base), {
    ...context(),
    encoding: 'utf8',
    timeout: 30000,
  })
  if (result.error) throw result.error
  return result
}
const run = (options: string[], failure?: RegExp, script = installer) => {
  const result = execute(options, script, location, 'powershell.exe')
  if (failure) {
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, failure)
  } else assert.equal(result.status, 0, result.stderr)
  return result.stdout
}

const installerIn =
  (base: string, shell = 'powershell.exe') =>
  (options: string[], fails = false) => {
    const { status, stdout, stderr } = execute(options, installer, base, shell)
    assert.equal(status !== 0, fails, stdout + stderr)
    return stdout + stderr
  }

/** The next run finishes a first installation that was stopped while it filled the folder. */
const checkInterrupted = async () => {
  const base = join(work, 'interrupted')
  const manifest = join(base, 'current', 'extension', 'manifest.json')
  const child = spawn('powershell.exe', parameters([], installer, base), { ...context(), stdio: 'ignore' })
  const stopped = once(child, 'exit')
  while (!existsSync(join(base, 'current')) && child.exitCode === null)
    await new Promise((resolve) => setImmediate(resolve))
  child.kill()
  await stopped
  assert.ok(!existsSync(manifest))
  installerIn(base)([])
  assert.ok(existsSync(manifest))
  assert.ok(!readdirSync(base).some((name) => /^(staging|download)-/.test(name)))
}

const checkRepeatablePackage = () => {
  const output = join(work, 'rebuilt')
  const file = join(root, 'tmp', 'server', 'server.mjs')
  utimesSync(file, new Date(), new Date())
  execFileSync(
    'powershell.exe',
    ['-NoProfile', '-File', join(root, 'scripts', 'package.ps1'), '-OutputDir', output],
    { env: windowsPowerShellEnv(), windowsHide: true, timeout: 60000 },
  )
  const archive = 'Pinpeck-win-x64.zip'
  assert.ok(readFileSync(join(output, archive)).equals(readFileSync(join(root, 'release', archive))))
}

const checkNativeHost = () => {
  const isolated = join(work, 'isolated.ps1')
  // Shadow HKCU in the child process. The filesystem stands in for registry keys and default values.
  writeFileSync(
    isolated,
    String.raw`
param([switch]$NoLaunch, [string]$StartupDir, [switch]$Rollback, [string]$NativeHost, [string]$AutoStart, [switch]$MissingStartup)
$ErrorActionPreference = 'Stop'
$env:LOCALAPPDATA = $PSScriptRoot
Remove-PSDrive HKCU -Force
[void](New-PSDrive HKCU FileSystem $PSScriptRoot)
if ((Get-PSDrive HKCU).Provider.Name -ne 'FileSystem') { throw 'Registry isolation failed' }
Update-TypeData -TypeName System.IO.FileInfo -MemberType ScriptMethod -MemberName GetValue -Value { [IO.File]::ReadAllText($this.FullName) }
Update-TypeData -TypeName System.IO.FileInfo -MemberType NoteProperty -MemberName ValueCount -Value 1
Update-TypeData -TypeName System.IO.FileInfo -MemberType NoteProperty -MemberName SubKeyCount -Value 0
function New-Item($Path, $ItemType, $Value, [switch]$Force) {
    if ($ItemType -eq 'String') {
        Microsoft.PowerShell.Management\New-Item -Path $Path -ItemType File -Value $Value
    } else {
        Microsoft.PowerShell.Management\New-Item -Path $Path -ItemType Directory -Force:$Force
    }
}
if ($MissingStartup) {
    [void]$PSBoundParameters.Remove('MissingStartup')
    [void]$PSBoundParameters.Remove('StartupDir')
    $source = [IO.File]::ReadAllText($env:INSTALLER)
    $lookup = "[Environment]::GetFolderPath('Startup')"
    if (-not $source.Contains($lookup)) { throw 'Startup isolation failed' }
    if (-not $Rollback) { $PSBoundParameters['Archive'] = Join-Path (Split-Path $env:INSTALLER) 'Pinpeck-win-x64.zip' }
    & ([scriptblock]::Create($source.Replace($lookup, "''"))) @PSBoundParameters
} else {
    & $env:INSTALLER @PSBoundParameters
}
`,
  )
  const install = (args: string[] = [], failure?: RegExp) => run(args, failure, isolated)
  const base = join(work, 'Pinpeck')
  const live = join(base, 'current')
  const name = 'com.pinpeck.local'
  const key = join(work, 'Software', 'Google', 'Chrome', 'NativeMessagingHosts', name)
  const host = join(base, name + '.json')
  const missing = /Startup folder is unavailable/
  install(['-MissingStartup', '-AutoStart', 'On'], missing)
  assert.ok(!existsSync(live))
  assert.ok(!existsSync(key))
  install(['-MissingStartup'])
  assert.ok(existsSync(join(live, 'node.exe')))
  assert.equal(readFileSync(key, 'utf8'), host)
  assert.doesNotMatch(install(), /pairing key/)
  assert.ok(!existsSync(shortcut))
  assert.equal(readFileSync(key, 'utf8'), host)
  const id = createHash('sha256')
    .update(join(live, 'extension'), 'utf16le')
    .digest('hex')
    .slice(0, 32)
    .replace(/./g, (digit) => String.fromCharCode(97 + Number.parseInt(digit, 16)))
  assert.deepEqual(JSON.parse(readFileSync(host, 'utf8')), {
    name,
    description: 'Pinpeck',
    path: join(live, 'native.cmd'),
    type: 'stdio',
    allowed_origins: ['chrome-extension://' + id + '/'],
  })
  install(['-NativeHost', 'Off', '-AutoStart', 'On'])
  assert.ok(!existsSync(key))
  assert.ok(existsSync(shortcut))
  install(['-NativeHost', 'On'])
  assert.equal(readFileSync(key, 'utf8'), host)
  assert.ok(existsSync(shortcut))
  const old = '1'.repeat(64)
  writeFileSync(join(live, 'pinpeck.sha256'), old)
  unlinkSync(join(live, 'native.cmd'))
  const record = join(live, 'files.sha256')
  writeFileSync(record, readFileSync(record, 'utf8').replace(/^.*  native\.cmd\r?\n/m, ''))
  writeFileSync(key, 'foreign')
  install([], /Unmanaged native host/)
  assert.ok(!existsSync(join(live, 'native.cmd')))
  assert.ok(existsSync(shortcut))
  assert.equal(readFileSync(key, 'utf8'), 'foreign')
  unlinkSync(key)
  install()
  assert.equal(readFileSync(key, 'utf8'), host)
  assert.ok(!existsSync(shortcut))
  install(['-MissingStartup', '-Rollback'], missing)
  assert.ok(existsSync(join(live, 'native.cmd')))
  assert.equal(readFileSync(key, 'utf8'), host)
  install(['-Rollback'])
  assert.equal(readFileSync(join(live, 'pinpeck.sha256'), 'utf8'), old)
  assert.ok(existsSync(shortcut))
  assert.ok(!existsSync(key))
  const previous = readdirSync(base).find((file) => /^backup-\d{21}$/.test(file))!
  renameSync(live, join(base, 'backup-202601010000000000000'))
  renameSync(join(base, previous), live)
  install()
  assert.ok(!existsSync(shortcut))
  assert.equal(readFileSync(key, 'utf8'), host)
  install(['-AutoStart', 'On'])
  install()
  assert.ok(existsSync(shortcut))
  install(['-AutoStart', 'Off'])
  install(['-Rollback'])
  assert.ok(existsSync(shortcut))
  assert.ok(!existsSync(key))
  unlinkSync(shortcut)
  install()
  install(['-AutoStart', 'On'])
  assert.ok(existsSync(shortcut))
  install(['-Rollback'])
  assert.ok(!existsSync(shortcut))
  assert.ok(!existsSync(key))
}

try {
  mkdirSync(startup)
  checkRepeatablePackage()
  checkNativeHost()
  await checkInterrupted()
  const corrupt = join(work, 'broken.zip')
  writeFileSync(corrupt, 'invalid')
  run(['-Archive', corrupt], /SHA256 mismatch/)
  assert.ok(!existsSync(current))
  assert.deepEqual(readdirSync(startup), [])
  mkdirSync(current)
  run([], /not managed by Pinpeck/)
  assert.deepEqual(readdirSync(current), [])
  rmdirSync(current)
  run([])
  const digest = installed()
  assert.deepEqual(readdirSync(startup), [])
  run(['-AutoStart', 'On'])
  const original = readFileSync(shortcut)
  const server = join(current, 'server.mjs')
  const payload = join(work, 'server.mjs')
  renameSync(server, payload)
  writeFileSync(
    server,
    "import { writeFileSync } from 'node:fs'; writeFileSync('started.json', JSON.stringify(process.argv))",
  )
  execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Invoke-Item -LiteralPath $env:SHORTCUT'], {
    env: { ...windowsPowerShellEnv(), SHORTCUT: shortcut },
    windowsHide: true,
    timeout: 10000,
  })
  const started = join(current, 'started.json')
  for (let i = 0; i < 100 && !existsSync(started); i++) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.deepEqual(JSON.parse(readFileSync(started, 'utf8')), [join(current, 'node.exe'), server, 'serve'])
  unlinkSync(started)
  renameSync(payload, server)
  assert.match(digest, /^[A-F0-9]{64}$/)
  const manifest = JSON.parse(readFileSync(join(current, 'extension', 'manifest.json'), 'utf8'))
  assert.equal(manifest.name, 'Pinpeck')
  assert.ok(!manifest.host_permissions.includes('<all_urls>'))
  assert.equal(manifest.default_locale, 'en')
  const dist = JSON.parse(readFileSync(join(root, 'dist', 'manifest.json'), 'utf8'))
  assert.ok(!dist.permissions.includes('nativeMessaging'))
  assert.deepEqual(manifest, { ...dist, permissions: [...dist.permissions, 'nativeMessaging'] })
  assert.ok(existsSync(join(current, 'native.cmd')))
  assert.ok(!existsSync(join(location, 'com.pinpeck.local.json')))
  const files = (folder: string) =>
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
      .sort()
  const [extension, build] = [join(current, 'extension'), join(root, 'dist')]
  assert.deepEqual(files(extension), files(build))
  for (const file of files(build).filter((name) => name !== 'manifest.json'))
    assert.deepEqual(readFileSync(join(extension, file)), readFileSync(join(build, file)))
  await checkExtension(extension)
  console.log('Verified the installed extension in a browser')
  // PowerShell 5.1 uses the console code page for redirected output by default.
  const repeated = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      '[Console]::OutputEncoding = [Text.Encoding]::UTF8; & $env:INSTALLER -InstallDir $env:LOCATION -StartupDir $env:STARTUP -AutoStart On -NoLaunch',
    ],
    {
      cwd: work,
      windowsHide: true,
      timeout: 30000,
      encoding: 'utf8',
      env: {
        ...windowsPowerShellEnv(),
        PINPECK_LANGUAGE: 'ru',
        INSTALLER: installer,
        LOCATION: location,
        STARTUP: startup,
      },
    },
  )
  assert.match(repeated, /уже установлен/)
  assert.match(repeated, /Загрузить распакованное расширение/)
  assert.deepEqual(children(), [])
  assert.deepEqual(readdirSync(startup), ['Pinpeck.lnk'])
  run(['-Rollback'], /No previous version/)
  // Recover a cutover interrupted between the two directory moves.
  renameSync(current, join(location, 'backup-200001010000000000000'))
  run(['-Rollback'])
  assert.equal(installed(), digest)

  // Simulate an existing release and retain proof of which directory the rollback restored.
  const old = '0'.repeat(64)
  writeFileSync(marker, old)
  unlinkSync(join(current, 'files.sha256'))
  copyFileSync(corrupt, join(current, 'previous-only'))
  const data = join(location, 'user-data')
  writeFileSync(data, 'retained')
  run(['-Archive', corrupt, '-AutoStart', 'Off'], /SHA256 mismatch/)
  assert.deepEqual(readFileSync(shortcut), original)
  assert.equal(installed(), old)
  run([])
  assert.equal(installed(), digest)
  assert.equal(children().length, 1)
  assert.ok(!existsSync(join(current, 'previous-only')))
  run(['-Rollback'])
  assert.equal(installed(), old)
  assert.ok(existsSync(join(current, 'previous-only')))
  assert.deepEqual(readFileSync(shortcut), original)
  run(['-AutoStart', 'Off'])
  assert.equal(installed(), digest)
  assert.deepEqual(readdirSync(startup), [])
  run(['-Rollback'])
  assert.deepEqual(readdirSync(startup), [])
  assert.equal(installed(), old)
  run([])
  assert.equal(installed(), digest)
  assert.equal(readFileSync(data, 'utf8'), 'retained')
  const serverBytes = readFileSync(server)
  for (const damaged of ['', 'invalid']) {
    writeFileSync(server, damaged)
    run([])
    assert.deepEqual(readFileSync(server), serverBytes)
  }
  const worker = join(current, 'extension', 'worker.js')
  unlinkSync(worker)
  run([])
  assert.ok(existsSync(worker))
  assert.deepEqual(readdirSync(startup), [])
  writeFileSync(shortcut, 'foreign')
  run(['-AutoStart', 'On'], /Unmanaged startup shortcut/)
  run(['-AutoStart', 'Off'], /Unmanaged startup shortcut/)
  assert.equal(readFileSync(shortcut, 'utf8'), 'foreign')
  unlinkSync(shortcut)
  run(['-AutoStart', 'On'])
  assert.deepEqual(readdirSync(startup), ['Pinpeck.lnk'])
  assert.ok(existsSync(worker))
  assert.ok(!readdirSync(location).some((name) => /^(staging|download)-/.test(name)))
  console.log(
    'Verified integrity checks, fresh install, login launch, repeat, update, rollback and data retention',
  )

  const cyrillic = 'Папка Pinpeck '
  const shells = ['powershell.exe']
  if (spawnSync('pwsh.exe', ['-NoProfile', '-Command', 'exit 0'], { windowsHide: true }).status === 0) {
    shells.push('pwsh.exe')
  } else console.log('PowerShell 7 not found. The installer was checked in Windows PowerShell only')
  for (const shell of shells) {
    const base = join(work, cyrillic + shell.slice(0, -4))
    await checkCopies(base, installerIn(base, shell))
    console.log('Verified copies, rollback and cleanup in ' + shell)
  }
  const checked = await checkNotes(work, location, installerIn(location))
  console.log(
    checked ? 'Verified notes across rollback' : 'No earlier version in Git history to check notes with',
  )

  const tests = ['service', 'native-host'].map((name) => join(root, 'tests', name + '.test.ts'))
  execFileSync(join(current, 'node.exe'), ['--test', ...tests], {
    cwd: work,
    env: { ...process.env, PINPECK_TEST_INSTALL: current },
    stdio: 'inherit',
    windowsHide: true,
    timeout: 120000,
  })
} finally {
  assert.equal(realpathSync(work), work)
  rmSync(work, { recursive: true, maxRetries: 3 })
}
