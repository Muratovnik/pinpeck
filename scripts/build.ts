import { build, defaultClientConditions, type Plugin } from 'vite'
import { Resvg } from '@resvg/resvg-js'
import { root } from '#scripts/paths.ts'
import { fileURLToPath } from 'node:url'
import { panel, font, surface, controls } from '#src/ui/controls.ts'
import { copyFile, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { resolve } from 'node:path'

const checking = process.argv.includes('--check')
const [checkPort, modelPort] = process.argv.slice(process.argv.indexOf('--check') + 1)
const port = checking ? Number(checkPort || 43317) : 43317
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid loopback port')
const outdir = resolve(root, checking ? 'tmp/browser' : 'dist')
const { version } = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
// The package takes every file of this folder, so none may stay from an earlier build.
await rm(outdir, { recursive: true, force: true })
await mkdir(outdir, { recursive: true })
const mark = await readFile(fileURLToPath(import.meta.resolve('#assets/pinpeck.svg')))
const icons: Record<number, string> = {}
for (const size of [16, 32, 48, 128]) {
  const image = new Resvg(mark, { fitTo: { mode: 'width', value: size } })
  icons[size] = `icon-${size}.png`
  await writeFile(resolve(outdir, icons[size]), image.render().asPng())
}
const messages = {
  en: {
    description:
      'Select elements, annotate screenshots and share precise feedback with a local coding assistant.',
    action: 'Pinpeck — annotate this page',
    openNotes: 'Pinpeck · Open notes on this site: $1',
    annotate: 'Open the editor',
    freeze: 'Freeze the current view',
    interact: 'Switch between selection and page interaction',
    unavailable: 'Pinpeck could not open here. Try a regular web page.',
  },
  ru: {
    description: 'Пометки на макете, снимки экрана и задачи для локального агента.',
    action: 'Pinpeck — отметить на странице',
    openNotes: 'Pinpeck · Открытых заметок на сайте: $1',
    annotate: 'Открыть редактор',
    freeze: 'Зафиксировать текущий экран',
    interact: 'Переключить выделение и работу со страницей',
    unavailable: 'Pinpeck не удалось открыть. Попробуйте обычную веб-страницу.',
  },
}
for (const [language, catalog] of Object.entries(messages)) {
  const dir = resolve(outdir, '_locales', language)
  await mkdir(dir, { recursive: true })
  const entries = Object.entries(catalog).map(([key, message]) => [key, { message }])
  await writeFile(resolve(dir, 'messages.json'), JSON.stringify(Object.fromEntries(entries), null, 2))
}
const manifest: chrome.runtime.ManifestV3 = {
  manifest_version: 3,
  devtools_page: 'devtools.html',
  name: checking ? 'Pinpeck · Test' : 'Pinpeck',
  version,
  icons,
  default_locale: 'en',
  description: '__MSG_description__',
  minimum_chrome_version: '141',
  action: { default_title: '__MSG_action__', default_icon: icons },
  permissions: ['activeTab', 'scripting', 'alarms', 'offscreen', 'sidePanel', 'storage', 'unlimitedStorage'],
  host_permissions: ['http://127.0.0.1/*', 'http://localhost/*'],
  // The model of the speech runs as WebAssembly, and its threads need an isolated document.
  content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
  cross_origin_embedder_policy: { value: 'require-corp' },
  cross_origin_opener_policy: { value: 'same-origin' },
  background: { service_worker: 'worker.js' },
  content_scripts: [
    { js: ['main.js'], matches: ['http://127.0.0.1/*', 'http://localhost/*'], run_at: 'document_idle' },
  ],
  commands: {
    annotate: { suggested_key: { default: 'Alt+Shift+Q' }, description: '__MSG_annotate__' },
    freeze: { suggested_key: { default: 'Alt+Shift+F' }, description: '__MSG_freeze__' },
    interact: { suggested_key: { default: 'Alt+Shift+E' }, description: '__MSG_interact__' },
  },
}
// Classic extension scripts cannot import shared chunks. Keep each entry self-contained.
const entries = {
  main: '#src/editor/main.ts',
  devtools: '#src/bridge/devtools.ts',
  worker: '#src/bridge/worker.ts',
  panel: '#src/bridge/panel.ts',
  microphone: '#src/voice/microphone.ts',
  recorder: '#src/voice/host.ts',
  speech: '#src/speech/worker.ts',
  figma: '#src/figma/index.ts',
}
// The scenarios need neither 250 MB of the model nor a real voice. They name the port of their own.
const standIns =
  checking && modelPort
    ? ['engine', 'model'].map((name) => ({
        find: `#src/speech/${name}.ts`,
        replacement: resolve(root, 'scripts/stand-ins', name + '.ts'),
      }))
    : []
const sink = fileURLToPath(import.meta.resolve('#src/figma/sink.ts'))
/**
 * The exporter puts every font of the page into the drawing of every icon, and its plugin offers no way
 * to turn that off. Figma takes fonts by name, and a page with many icons grew to hundreds of megabytes.
 */
const fontsByName: Plugin = {
  name: 'fonts-by-name',
  transform(code, id) {
    if (!id.endsWith('snapdom-vector.mjs')) return
    const pieces = code.split('.embedFonts!==!1')
    if (pieces.length !== 2) throw Error('The exporter embeds fonts in another way now')
    return { code: pieces.join('.embedFonts===!0'), map: null }
  },
}
const notices = new Map<string, string>()
/** Some npm packages name their license without its text. The text is then kept in this repository. */
async function missingLicense(name: string) {
  try {
    return await readFile(resolve(root, 'assets/licenses', name + '.txt'), 'utf8')
  } catch (cause) {
    throw Error(`No license text for ${name}. Add it to assets/licenses.`, { cause })
  }
}
for (const [name, id] of Object.entries(entries)) {
  const result = await build({
    root,
    configFile: false,
    envDir: false,
    publicDir: false,
    plugins: name === 'figma' ? [fontsByName] : [],
    resolve: {
      alias: standIns,
      // The runtime then loads its own module, which starts the threads.
      conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions],
    },
    define: {
      ...(checking && { __PINPECK_MODEL__: String(Number(modelPort) || 0) }),
      __PINPECK_TEST__: String(checking),
      __PINPECK_PORT__: String(port),
      __PINPECK_VERSION__: JSON.stringify(version),
    },
    build: {
      lib: {
        entry: fileURLToPath(import.meta.resolve(id)),
        formats: [name === 'speech' ? 'es' : 'iife'],
        name: 'Pinpeck',
        fileName: () => name + '.js',
      },
      target: 'chrome141',
      minify: !checking,
      write: false,
      license: { fileName: 'licenses.json' },
      rolldownOptions: {
        transform: {
          inject:
            name === 'figma'
              ? { 'navigator.clipboard': [sink, 'clipboard'], ClipboardItem: [sink, 'ClipboardItem'] }
              : undefined,
        },
      },
    },
  })
  if (!Array.isArray(result) || result.length !== 1) throw Error('Expected one extension bundle')
  const { output } = result[0]
  const [script, licenses] = output
  if (
    output.length !== 2 ||
    script.type !== 'chunk' ||
    script.imports.length ||
    script.dynamicImports.length ||
    licenses.type !== 'asset' ||
    licenses.fileName !== 'licenses.json'
  )
    throw Error('Unexpected Vite output: ' + name)
  await writeFile(resolve(outdir, script.fileName), script.code)
  for (const { name, version, text = await missingLicense(name) } of JSON.parse(String(licenses.source))) {
    const source = `Source: https://www.npmjs.com/package/${name}/v/${version}`
    notices.set(name + ' ' + version, source + '\n\n' + text)
  }
}
for (const kind of ['mjs', 'wasm']) {
  const file = 'ort-wasm-simd-threaded.' + kind
  await copyFile(fileURLToPath(import.meta.resolve('onnxruntime-web/' + file)), resolve(outdir, file))
}
await writeFile(
  resolve(outdir, 'ThirdParty.txt'),
  [...notices]
    .sort()
    .map(([name, text]) => name + '\n' + text)
    .join('\n\n'),
)
await writeFile(resolve(outdir, 'manifest.json'), JSON.stringify(manifest, null, 2))
await writeFile(
  resolve(outdir, 'devtools.html'),
  `<!doctype html>
<html><meta charset="utf-8"><title>Pinpeck</title>
<style>body{${surface}margin:0;padding:12px}${controls}
button.primary{max-width:100%;height:auto;min-height:32px;white-space:normal;overflow-wrap:anywhere}
[role=status]{margin-top:8px;color:var(--label)}</style>
<body><button class="primary" hidden></button><div role="status"></div><script src="devtools.js"></script></body></html>`,
)
await writeFile(
  resolve(outdir, 'panel.html'),
  `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Pinpeck</title><style>body{margin:0;background:${panel};color:#eee;font:13px/1.45 ${font}}</style>
<body><script src="panel.js"></script></body></html>`,
)

await writeFile(
  resolve(outdir, 'recorder.html'),
  '<!doctype html><meta charset="utf-8"><script src="recorder.js"></script>',
)
await writeFile(
  resolve(outdir, 'microphone.html'),
  `<!doctype html>
<html><meta charset="utf-8"><title>Pinpeck</title>
<style>body{${surface}margin:0;padding:18px}${controls}
h1{font-size:18px;margin:0}p{margin:0;color:var(--label)}.row{justify-content:flex-end}</style>
<body class="stack"><div class="brand"><img class="logo" src="icon-32.png" alt="">Pinpeck</div>
<h1 id="title"></h1><p role="status"></p><select aria-labelledby="title" hidden></select>
<div class="row"><button class="outline"></button><button class="primary" hidden></button></div><script src="microphone.js"></script></body></html>`,
)
