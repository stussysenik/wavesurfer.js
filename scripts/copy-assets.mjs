import { cpSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const source = resolve(root, '../build/wavesurfer_core.wasm')
const target = resolve(root, '../dist/core/wavesurfer_core.wasm')

mkdirSync(dirname(target), { recursive: true })
cpSync(source, target)
