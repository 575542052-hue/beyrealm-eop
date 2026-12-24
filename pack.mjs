import {lstat, open, readdir, readFile, rm} from 'node:fs/promises'
import {extname, join} from 'node:path'
import {crc32, deflateRawSync} from 'node:zlib'
import {validateManifest, checkExport} from './validate.mjs'
import {isWebAsset, reserved} from './web-assets.mjs'

const MiB = 1024 ** 2

// ZIP32 with flat UTF-8 names, DOS timestamps and raw Deflate. All lengths
// and CRCs are known before opening the destination. No system tools needed.
export function zipWriter() {
  const payload = [], table = []
  let offset = 0, tableSize = 0
  function add(filename, data, date) {
    const name = Buffer.from(filename)
    const compressed = deflateRawSync(data)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0x800, 6)
    header.writeUInt16LE(8, 8)
    header.writeUInt16LE(date.getHours() << 11 | date.getMinutes() << 5 | date.getSeconds() >> 1, 10)
    const year = Math.min(127, Math.max(0, date.getFullYear() - 1980))
    header.writeUInt16LE(year << 9 | (date.getMonth() + 1) << 5 | date.getDate(), 12)
    header.writeUInt32LE(crc32(data), 14)
    header.writeUInt32LE(compressed.length, 18)
    header.writeUInt32LE(data.length, 22)
    header.writeUInt16LE(name.length, 26)
    const record = Buffer.alloc(46)
    record.writeUInt32LE(0x02014b50)
    record.writeUInt16LE(20, 4)
    header.copy(record, 6, 4)
    record.writeUInt32LE(offset, 42)
    payload.push(header, name, compressed)
    table.push(record, name)
    offset += header.length + name.length + compressed.length
    tableSize += record.length + name.length
    if (offset + tableSize + 22 > 64 * MiB) throw Error('ZIP 超过 64 MiB，请缩减导出资源')
  }
  function finish() {
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50)
    end.writeUInt16LE(table.length / 2, 8)
    end.writeUInt16LE(table.length / 2, 10)
    end.writeUInt32LE(tableSize, 12)
    end.writeUInt32LE(offset, 16)
    return [...payload, ...table, end]
  }
  return {add, finish}
}

export async function pack(directory, target) {
  if (extname(target).toLowerCase() !== '.zip') throw Error('输出文件名须以 .zip 结尾')
  const entries = await readdir(directory, {withFileTypes: true})
  const names = entries.filter(f => f.isFile() && isWebAsset(f.name)).map(f => f.name).sort()
  if (names.length > 128) throw Error('最多打包 128 个文件')
  if (new Set(names.map(n => n.toLowerCase())).size !== names.length) throw Error('存在仅大小写不同的同名文件')
  if (!names.includes('world.json')) throw Error('导出目录缺少普通文件 world.json')
  const meta = new Map()
  let bytes = 0
  for (const name of names) {
    const stat = await lstat(join(directory, name))
    if (!stat.isFile()) throw Error(name + ' 必须是普通文件')
    meta.set(name, stat)
    bytes += stat.size
    if (bytes > 128 * MiB) throw Error('导出文件合计超过 128 MiB')
  }
  if (meta.get('world.json').size > 65536) throw Error('world.json 最大为 64 KiB')
  const json = await readFile(join(directory, 'world.json'))
  const manifest = validateManifest(JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(json)))
  if (reserved.test(manifest.id) || manifest.version.length > 48) throw Error('请避免使用 Windows 保留 ID，版本号最多 48 字符')
  for (const required of await checkExport(manifest, directory)) {
    if (!meta.has(required)) throw Error('请检查文件名大小写 ' + required)
  }
  const zip = zipWriter()
  for (const [name, {size, mtime}] of meta) {
    const data = name === 'world.json' ? json : await readFile(join(directory, name))
    if (data.length !== size) throw Error('导出文件已改变，请重新打包')
    if (name === 'index.html') {
      const html = data.subarray(0, 65536).toString('utf8')
      if (!/<head(?:\s[^>]*)?>/i.test(html.replace(/<!--[\s\S]*?-->/g, ''))) throw Error('index.html 前 64 KiB 内需要 <head>')
      if (manifest.engine === 'Godot' && /\bGODOT_THREADS_ENABLED\s*=\s*true\b/.test(html)) throw Error('请导出 Godot 单线程版本')
    }
    if (manifest.engine === 'Godot') {
      if (name === 'index.pck' && !data.subarray(0, 4).equals(Buffer.from('GDPC'))) throw Error('index.pck 文件头无效')
      if (name === 'index.wasm' && !data.subarray(0, 8).equals(Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]))) throw Error('index.wasm 文件头无效')
    }
    zip.add(name, data, mtime)
  }
  const out = await open(target, 'wx')
  try {
    await out.writeFile(zip.finish())
  } catch (error) {
    await out.close()
    await rm(target, {force: true})
    throw error
  }
  await out.close()
  return {manifest, names, bytes}
}

if (import.meta.main) {
  const [dir, file, extra] = process.argv.slice(2)
  try {
    if (!dir || !file || extra) throw Error('用法  node pack.mjs <Web 导出目录> <目标.zip>')
    const {manifest, names} = await pack(dir, file)
    console.log(manifest.name + ' v' + manifest.version + ' · ' + names.length + ' 个文件已打包到 ' + file)
    console.log(names.join('  '))
  } catch (error) {
    console.error(error.code === 'EEXIST' ? '目标已存在，请改用新的 ZIP 文件名' : error.message)
    process.exitCode = 1
  }
}
