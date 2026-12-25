import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = dirname(import.meta.dirname)
export const service = fileURLToPath(import.meta.resolve('#src/service/main.ts'))

// Windows PowerShell must discover its own modules, even when a script runs inside PowerShell 7.
// A wrapper may have changed the letter case of the name, which Windows ignores and a copy of
// `process.env` does not.
export const windowsPowerShellEnv = () =>
  Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== 'psmodulepath'))
