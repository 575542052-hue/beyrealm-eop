// A single trusted local export, served from an origin separate from the lobby.
// Snapshot approved files before listening. Requests never become disk paths.
import {once} from 'node:events'
import {createServer} from 'node:http'
import {lstat, readFile} from 'node:fs/promises'
import {extname, join} from 'node:path'

const host = '127.0.0.1'
const worldPolicy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; object-src 'none'; frame-src 'none'; connect-src 'self'; base-uri 'none'; form-action 'none'"

async function listen(files) {
  const server = createServer((req, res) => {
    if (!server.listening || req.headers.host !== host + ':' + server.address().port) {
      res.writeHead(403).end()
      return
    }
    if (!['HEAD', 'GET'].includes(req.method)) {
      res.writeHead(405, {Allow:'GET, HEAD'}).end()
      return
    }
    const file = files.get(req.url.split('?')[0])
    if (!file) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, {
      'Content-Type':file.mime,
      'X-Content-Type-Options':'nosniff',
      'Cache-Control':'no-store',
      'Referrer-Policy':'origin',
      'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=()',
      'Content-Security-Policy':server.policy,
    })
    res.end(file.data)
  })
  server.policy = "default-src 'none'; frame-ancestors 'none'"
  server.listen(0, host)
  await once(server, 'listening')
  server.origin = 'http://' + host + ':' + server.address().port
  return server
}

export async function startPreview(directory, {bridge, types, manifest, names}) {
  if (manifest.protocol !== '2.0' || manifest.minPlayers !== 1 || manifest.entry !== 'index.html')
    throw Error('本机模拟大厅需要支持单人的 EOP 2.0 Web 作品')
  if (names.length > 128 || !(await lstat(directory)).isDirectory()) throw Error('请检查作品目录和文件数量')
  const world = new Map(), lobby = new Map()
  let bytes = 0
  for (const name of names) {
    const mime = types.get(extname(name))
    if (!mime || !/^[A-Za-z0-9][\w.-]*$/.test(name)) throw Error('预览需要平铺的 Web 资源')
    const path = join(directory, name)
    const file = await lstat(path)
    bytes += file.size
    if (!file.isFile() || bytes > 128 * 1024 ** 2) throw Error('预览资源无效或过大')
    const data = await readFile(path)
    if (data.length !== file.size) throw Error('预览时文件发生变化，请重试')
    world.set('/' + name, {mime, data})
  }
  const entry = world.get('/index.html')
  const html = entry?.data.toString('utf8') || ''
  const connected = html.replace(/<head\b[^>]*>/i, tag => tag + '<script src="/__eop.js"></script>')
  if (html === connected) throw Error('游戏入口需要 HTML head')
  entry.data = Buffer.from(connected)
  world.set('/', entry)
  world.set('/__eop.js', {mime:types.get('.js'), data:await readFile(bridge)})

  for (const name of ['index.html', 'lobby.css', 'lobby.js']) {
    const data = await readFile(new URL('./simulator/' + name, import.meta.url))
    lobby.set('/' + name, {mime:types.get(extname(name)), data})
  }
  lobby.set('/', lobby.get('/index.html'))
  const servers = []
  const close = () => Promise.all(servers.splice(0).map(server => new Promise(resolve => {
    server.close(resolve)
    server.closeAllConnections()
  })))
  try {
    const game = await listen(world)
    servers.push(game)
    const {name, description, version} = manifest
    lobby.set('/session.json', {mime:types.get('.json'), data:JSON.stringify({
      name, description, version, origin:game.origin, lateJoin:manifest.capabilities?.lateJoin === true,
    })})
    const page = await listen(lobby)
    servers.push(page)
    page.policy = "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; frame-src " + game.origin
    game.policy = worldPolicy + '; frame-ancestors ' + page.origin
    return {url:page.origin + '/', close}
  } catch (error) {
    await close()
    throw error
  }
}
