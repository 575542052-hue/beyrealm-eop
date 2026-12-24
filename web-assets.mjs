import {extname} from 'node:path'

export const types = new Map(Object.entries({
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.wasm':'application/wasm', '.pck':'application/octet-stream', '.png':'image/png',
  '.css':'text/css; charset=utf-8', '.webp':'image/webp', '.woff2':'font/woff2',
  '.ogg':'audio/ogg', '.json':'application/json'
}))

export const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i

export function isWebAsset(name) {
  return name.length <= 255 && !reserved.test(name) &&
    types.has(extname(name)) && /^[a-zA-Z0-9][\w.-]*$/.test(name)
}
