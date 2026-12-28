// Optional display data. Preserve the submitted bytes, including fields we
// do not interpret. Never forward arbitrary manifest properties to the lobby.
const limits = {name:40, description:160, controls:60, soloHint:60}
const record = value => value && typeof value === 'object' && !Array.isArray(value)
const valid = (value,max) => typeof value === 'string' && value && value.trim() === value &&
  [...value].length <= max && !/[\u0000-\u001f\u007f]/u.test(value)

export function previewLocales(manifest, notes) {
  const {defaultLocale, locales} = manifest
  if (defaultLocale === undefined && locales === undefined) return
  if (!['zh-CN','en'].includes(defaultLocale)) {
    notes.push('双语资料需在 defaultLocale 标明顶层语言 zh-CN 或 en。当前仅预览顶层资料。')
    return
  }
  const other = defaultLocale === 'en' ? 'zh-CN' : 'en'
  const source = record(locales) && locales[other]
  if (!record(source)) {
    if (locales !== undefined) notes.push('未找到 locales.'+other+' 翻译对象，当前仅预览顶层资料。')
    return
  }
  const base = {}, translated = {}, missing = new Set()
  function translate(value, limit, fallback, label) {
    if (valid(value,limit)) return value
    missing.add(label)
    return fallback
  }
  for (const [key,max] of Object.entries(limits)) {
    if (manifest[key] === undefined) continue
    base[key] = manifest[key]
    translated[key] = translate(source[key],max,base[key],key)
  }
  if (manifest.hints) {
    base.hints = {...manifest.hints}
    translated.hints = {}
    for (const key of Object.keys(base.hints))
      translated.hints[key] = translate(record(source.hints) && source.hints[key],60,base.hints[key],'hints')
  }
  if (missing.size)
    notes.push('locales.'+other+' 中 '+[...missing].join('、')+' 的缺失或无效文案将回退到顶层。请核对长度与首尾空白。')
  return {[defaultLocale]:base, [other]:translated}
}
