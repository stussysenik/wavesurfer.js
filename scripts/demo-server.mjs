import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'

const host = '127.0.0.1'
const port = Number(process.env.PORT ?? 4173)
const root = process.cwd()
const entryPath = '/examples/basic.html'

const contentTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.wasm', 'application/wasm'],
])

function resolveRequestPath(urlPathname) {
  const requestedPath = urlPathname === '/' ? entryPath : decodeURIComponent(urlPathname)
  const safePath = normalize(requestedPath).replace(/^(\.\.[/\\])+/, '')
  const absolutePath = resolve(root, `.${safePath}`)

  if (!absolutePath.startsWith(root)) {
    return null
  }

  return absolutePath
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', `http://${host}:${port}`)

    if (url.pathname === '/') {
      response.writeHead(302, { Location: entryPath })
      response.end()
      return
    }

    const filePath = resolveRequestPath(url.pathname)

    if (!filePath) {
      response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('Forbidden')
      return
    }

    let fileStat = await stat(filePath)
    let resolvedFilePath = filePath

    if (fileStat.isDirectory()) {
      resolvedFilePath = join(filePath, 'index.html')
      fileStat = await stat(resolvedFilePath)
    }

    response.writeHead(200, {
      'Content-Length': fileStat.size,
      'Content-Type': contentTypes.get(extname(resolvedFilePath)) ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    })

    createReadStream(resolvedFilePath).pipe(response)
  } catch (error) {
    const statusCode = error?.code === 'ENOENT' ? 404 : 500
    response.writeHead(statusCode, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end(statusCode === 404 ? 'Not found' : 'Internal server error')
  }
})

server.listen(port, host, () => {
  console.log(`wavesurfer-zig demo server running at http://${host}:${port}${entryPath}`)
  console.log(`Root route redirects to ${entryPath}`)
  console.log('Press Ctrl+C to stop.')
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0))
  })
}
