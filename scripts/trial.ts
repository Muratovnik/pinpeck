import { cli } from '#src/service/cli.ts'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync } from 'node:fs'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { browserPath, forgetWorker } from '#scripts/chromium.ts'
import { root, service as serviceFile } from '#scripts/paths.ts'

const browser = browserPath()
const extension = realpathSync(resolve(root, 'dist'))
const verify = process.argv.includes('--check')
const profile = resolve(root, verify ? 'tmp/launch-check' : '.private/chromium')
if (!existsSync(resolve(extension, 'manifest.json'))) throw Error(cli.build)
if (verify) {
  console.log(cli.ready, browser, extension)
} else {
  mkdirSync(profile, { recursive: true })
  if (realpathSync(profile) !== profile) throw Error(cli.profile)
  forgetWorker(profile)
  const service = spawn(process.execPath, [serviceFile, 'serve'], {
    stdio: ['ignore', 'pipe', 'inherit'],
    windowsHide: true,
  })
  try {
    const launch = await Promise.race([
      once(service.stdout, 'data'),
      once(service, 'exit').then(() => {
        throw Error(cli.server)
      }),
    ])
    console.log(String(launch[0]).trim())
    console.log(cli.pair)
    console.log(cli.start)
    const app = spawn(
      browser,
      [
        '--user-data-dir=' + profile,
        '--disable-extensions-except=' + extension,
        '--load-extension=' + extension,
        '--no-default-browser-check',
        '--no-first-run',
        '--disable-sync',
        '--new-window',
        'chrome://extensions/shortcuts',
      ],
      { stdio: 'ignore' },
    )
    await once(app, 'exit')
  } finally {
    if (service.exitCode === null) service.kill()
  }
}
