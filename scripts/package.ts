import { build } from 'vite'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { root, service, windowsPowerShellEnv } from '#scripts/paths.ts'

// Keep the runtime independent of the checkout and its node_modules.
await build({
  root,
  configFile: false,
  envDir: false,
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    ssr: service,
    target: 'node24',
    outDir: join(root, 'tmp/server'),
    emptyOutDir: false,
    license: { fileName: 'ThirdParty.txt' },
    rolldownOptions: { output: { entryFileNames: 'server.mjs', codeSplitting: false } },
  },
})

// Only the installed extension has a registered native host. The standalone
// development build and the trial profile use the explicitly started HTTP server.
const manifest = JSON.parse(readFileSync(join(root, 'dist/manifest.json'), 'utf8'))
manifest.permissions.push('nativeMessaging')
writeFileSync(join(root, 'tmp/server/manifest.json'), JSON.stringify(manifest, null, 2))

execFileSync(
  'powershell.exe',
  ['-NoProfile', '-File', join(import.meta.dirname, 'package.ps1'), ...process.argv.slice(2)],
  {
    env: windowsPowerShellEnv(),
    stdio: 'inherit',
    windowsHide: true,
  },
)
