import {crc32} from 'node:zlib'

// Match the submission form's static image checks without decoding pixels.
// Never change the asset, as the game itself may also reference it.
function png(data) {
  if (data.length<45 || data.toString('hex',0,8)!=='89504e470d0a1a0a' ||
      data.readUInt32BE(8)!==13 || data.toString('latin1',12,16)!=='IHDR') return
  let pixels = false
  for (let p=8; p+12<=data.length;) {
    const n = data.readUInt32BE(p), end = p+8+n, type = data.toString('latin1',p+4,p+8)
    if (end+4>data.length || crc32(data.subarray(p+4,end))!==data.readUInt32BE(end)) return
    if ((p!==8 && type==='IHDR') || ['acTL','fcTL','fdAT'].includes(type)) return
    if (type==='IDAT' && n) pixels = true
    if (type==='IEND') {
      if (pixels && !n && end+4===data.length) return [data.readUInt32BE(16),data.readUInt32BE(20)]
      return
    }
    p = end+4
  }
}

function webp(data) {
  if (data.length<20 || data.toString('latin1',0,4)!=='RIFF' ||
      data.readUInt32LE(4)+8!==data.length || data.toString('latin1',8,12)!=='WEBP') return
  let canvas, frame
  for (let p=12; p<data.length;) {
    if (p+8>data.length) return
    const type = data.toString('latin1',p,p+4), n = data.readUInt32LE(p+4), start = p+8
    p = start+n+(n%2)
    if (p>data.length || type==='ANIM' || type==='ANMF') return
    if (type==='VP8X') {
      if (start!==20 || n!==10 || (data[start]&2)) return
      canvas = [data.readUIntLE(start+4,3)+1,data.readUIntLE(start+7,3)+1]
    } else if (type==='VP8 ') {
      if (frame || n<10 || (data[start]&1) || data.readUIntLE(start+3,3)!==0x2a019d) return
      frame = [data.readUInt16LE(start+6)&0x3fff,data.readUInt16LE(start+8)&0x3fff]
    } else if (type==='VP8L') {
      if (frame || n<5 || data[start]!==0x2f) return
      const info = data.readUInt32LE(start+1)
      if (info>>>29) return
      frame = [(info&0x3fff)+1,((info>>>14)&0x3fff)+1]
    }
  }
  if (frame && (!canvas || canvas.every((n,i)=>n===frame[i]))) return frame
}

const advice = '请在 world.json 同层放小写 cover.png 或 cover.webp 静态图。建议 1280×720（16:9），不超过 2 MiB，最长边不超过 4096 像素。'
const fallback = '支持自动封面的官网会自动生成标题图，可手动更换。旧站请手动上传第一张图。'

export function inspectCover(files,notes) {
  const candidates = ['cover.png','cover.webp'].filter(name=>files.has(name))
  const file = candidates[0] ?? null
  if (!file) {
    notes.add('未提供指定封面。'+fallback+'如需自带封面，'+advice)
    return {status:'missing',file,candidates}
  }
  if (candidates.length>1) notes.add('同时找到两张封面，优先使用 cover.png。即使它异常也不会改用 cover.webp。')
  const data = files.get(file)
  const info = {file,candidates,bytes:data.length}
  function reject(reason,message) {
    notes.add(file+' '+message+'。'+fallback+advice)
    return {status:'fallback',...info,reason}
  }
  if (data.length>2*1024**2) return reject('size','超过 2 MiB')
  const [width,height] = (file==='cover.png' ? png(data) : webp(data)) ?? []
  if (!width || !height) return reject('format','格式不符、已损坏或含动画')
  Object.assign(info,{width,height})
  if (Math.max(width,height)>4096) return reject('dimensions','最长边超过 4096 像素')
  notes.add('封面已就绪 '+file+'（'+width+'×'+height+'）。仅检查文件结构，请在官网确认预览，可手动更换。')
  if (width*9!==height*16) notes.add('封面比例建议为 16:9（1280×720），请检查裁切效果。')
  return {status:'ready',...info}
}
