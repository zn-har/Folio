import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const localPython = fileURLToPath(new URL(process.platform === 'win32'
  ? '../.venv/Scripts/python.exe' : '../.venv/bin/python', import.meta.url))
const python = process.env.FOLIO_PYTHON || (existsSync(localPython) ? localPython : 'python')
const dev = process.argv[2] === 'dev'
const apiPort = process.env.FOLIO_API_PORT || '8000'
const port = dev ? apiPort : process.env.PORT || '3000'
const host = dev ? '127.0.0.1' : process.env.HOST || '127.0.0.1'
const children = []
let stopping = false

function stop(code) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) child.kill()
}

function run(command, args, env = {}) {
  const child = spawn(command, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } })
  children.push(child)
  child.on('error', error => {
    console.error(error.message)
    stop(1)
  })
  child.on('exit', (code, signal) => stop(code ?? (signal ? 1 : 0)))
}

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

run(python, ['-m', 'uvicorn', 'backend.main:app', '--host', host, '--port', port,
  ...(dev ? ['--reload', '--reload-dir', 'backend'] : [])], dev ? { FOLIO_ENV: 'development' } : {})

if (dev) run(process.execPath, [fileURLToPath(new URL('../node_modules/nuxt/bin/nuxt.mjs', import.meta.url)), 'dev'], { FOLIO_API_PORT: apiPort })
