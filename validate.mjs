import {readFile, lstat} from 'node:fs/promises'
import {resolve, join} from 'node:path'

/** Validate metadata without opening or running the game. */
export function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new TypeError('world.json 必须是一个对象')
  }
  const errors = []
  function check(field, condition, reason) {
    if (!condition) errors.push(field + ' ' + reason)
  }
  function text(field, limit, value = manifest[field]) {
    const valid = typeof value === 'string' && value.length > 0 &&
      value === value.trim() && [...value].length <= limit && !/[\u0000-\u001f\u007f]/u.test(value)
    check(field, valid, '须为 1–' + limit + ' 个可见字符，首尾不能有空白')
  }
  const {protocol, id, version, runtime, entry, minPlayers, maxPlayers} = manifest
  check('protocol', protocol === '0.1' || protocol === '2.0', '须为字符串 "0.1" 或 "2.0"')
  if (Object.hasOwn(manifest, 'webPlay')) {
    const w = manifest.webPlay
    check('webPlay', protocol === '2.0' && minPlayers === 1 && !!w &&
      typeof w === 'object' && !Array.isArray(w) && Object.keys(w).length === 4 &&
      ['solo','touch','orientation','cloudSave'].every(key => Object.hasOwn(w,key)) &&
      w.solo === true && typeof w.touch === 'boolean' && typeof w.cloudSave === 'boolean' &&
      ['any','landscape','portrait'].includes(w.orientation),
      '只供 EOP 2.0、minPlayers 为 1 的作品。仅填写 solo 为 true、touch 和 cloudSave 为布尔值、orientation 为 any、landscape 或 portrait')
  }
  if (manifest.capabilities !== undefined) {
    const c = manifest.capabilities
    check('capabilities', protocol === '2.0' && !!c && typeof c === 'object' && !Array.isArray(c) &&
      Object.keys(c).every(key => key === 'lateJoin' && typeof c[key] === 'boolean'),
      '仅 EOP 2.0 支持，lateJoin 必须为布尔值')
  }
  check('id', typeof id === 'string' && id.length <= 48 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id),
    '只允许小写字母、数字及词间短横线，最多 48 个字符')
  check('version', typeof version === 'string' && /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version),
    '须为三段非负整数，例如 1.0.0')
  text('name', 40)
  text('engine', 40)
  text('description', 160)
  for(const field of ['soloHint','controls']) if(manifest[field]!==undefined)text(field,60)
  if (manifest.hints !== undefined) {
    const hints = manifest.hints
    if (hints && typeof hints === 'object' && !Array.isArray(hints)) {
      check('hints', Object.keys(hints).length <= 32, '最多 32 条')
      for (const [key, value] of Object.entries(hints)) {
        check('hints', /^[a-z][a-z0-9_-]{0,31}$/.test(key), '阶段名须以小写字母开头，最多 32 位')
        text('hints.' + key, 60, value)
      }
    } else errors.push('hints 须为阶段名到短提示的映射')
  }
  check('runtime', runtime === 'web', '当前只支持 web')
  check('entry', entry === 'index.html', '当前只支持根目录下的 index.html')
  check('minPlayers', Number.isInteger(minPlayers) && minPlayers >= 1 && minPlayers <= 40,
    '须为 1–40 的整数')
  check('maxPlayers', Number.isInteger(maxPlayers) && maxPlayers >= minPlayers && maxPlayers <= 40,
    '须为不小于 minPlayers 且不超过 40 的整数')
  if (errors.length) throw new TypeError(errors.join('\n'))
  return manifest
}

// Checks the default, single-threaded Godot Web export layout. No author code is executed.
export async function checkExport(manifest, directory) {
  validateManifest(manifest)
  const files = [manifest.entry]
  if (manifest.engine === 'Godot') files.push('index.js', 'index.pck', 'index.wasm')
  for (const file of files) {
    const meta = await lstat(join(directory, file))
    if (!meta.isFile() || !meta.size) throw new Error(file + ' 必须是非空普通文件')
  }
  return files
}

if (import.meta.main) {
  const [file, directory, extra] = process.argv.slice(2)
  try {
    if (!file || extra) throw new Error('用法  node protocol/validate.mjs <world.json> [Web 导出目录]')
    const source = await readFile(resolve(file), 'utf8')
    const manifest = validateManifest(JSON.parse(source.replace(/^\uFEFF/, '')))
    if (directory) await checkExport(manifest, resolve(directory))
    console.log(manifest.id + ' v' + manifest.version + ' · EOP ' + manifest.protocol +
      (directory ? ' · 清单与导出文件检查通过' : ' · 清单检查通过'))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
