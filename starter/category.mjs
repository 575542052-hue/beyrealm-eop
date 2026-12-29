// Optional, language-neutral listing hints. Never inspect a person's name,
// the world ID, URLs, code or filenames to decide a category.
const signals = {
  adventure:/冒险|冒險|探险|探險|\badventure\b/,
  horror:/恐怖|惊悚|驚悚|\bhorror\b/,
  racing:/赛车|賽車|竞速|競速|卡丁车|拉力赛|越野车|\b(?:racing|racer|karting|rally race)\b/,
  puzzle:/解谜|解謎|益智|密室逃脱|点亮九盏灯|\bpuzzles?\b/,
  action:/动作游戏|動作遊戲|格斗|格鬥|横版闯关|跑酷|\b(?:action game|platformer|parkour)\b/,
  shooter:/射击|射擊|枪战|槍戰|\bshooter\b/,
  strategy:/策略|塔防|战棋|戰棋|\b(?:strategy|tower defen[cs]e)\b/,
  survival:/生存|求生|\bsurvival\b/,
  simulation:/模拟器|模拟经营|模擬經營|模拟驾驶|模拟游戏|\bsimulat(?:ion|or)\b/,
  sports:/体育|體育|足球|篮球|網球|网球|羽毛球|\b(?:sports?|soccer|tennis|basketball)\b/,
  casual:/休闲|休閒|三消|消除游戏|\bcasual\b/,
  social:/社交|派对游戏|派對遊戲|\b(?:social|party game)\b/,
  exploration:/自由探索|风景探索|風景探索|探索游戏|\bexploration\b/,
  art:/涂鸦|绘画|藝術遊戲|艺术游戏|\b(?:art game|painting|drawing)\b/,
  other:null,
}
export const categoryKeys = Object.freeze(Object.keys(signals))

export function suggestCategory(manifest) {
  if(Object.hasOwn(manifest,'category'))return categoryKeys.includes(manifest.category)?manifest.category:null
  for(const field of [manifest.name,manifest.description]){
    if(typeof field!=='string')continue
    const value=field.normalize('NFKC').toLowerCase()
    const matches=categoryKeys.filter(key=>signals[key]?.test(value))
    if(matches.length)return matches.length===1?matches[0]:null
  }
  return null
}

// Editing only the in-memory copy keeps the source directory untouched.
// Preserve unrelated fields and number precision. The caller verifies the
// finished bytes again against every normal export limit before packaging.
export function labelExport(files,manifest) {
  const category=suggestCategory(manifest)
  if(!category)return {note:'未识别单一题材。可在 world.json 填写 category，或在官网投稿时选择。'}
  if(Object.hasOwn(manifest,'category'))return {note:'游戏题材 · '+category+'（作者填写，可在投稿时修改）'}
  const source=files.get('world.json')
  const end=source.lastIndexOf(125)
  const json=Buffer.concat([source.subarray(0,end),Buffer.from(',"category":"'+category+'"'),source.subarray(end)])
  if(json.length>65536)return {note:'清单已接近 64 KiB，保留原件。建议在投稿时选择题材 '+category+'。'}
  return {json,note:'自动推荐题材 · '+category+'。打包时写入 ZIP，原目录不变，可在投稿时修改。'}
}
