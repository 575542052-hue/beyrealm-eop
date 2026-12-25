# EOP 2.0 · Web 接入契约

## 单人静态作品

`adapt` 只读取独立导出目录，写到另一个全新目录。它保留玩法文件，新增 `world.json`、`eop-solo.js`，在入口 head 开头加载单人适配器。大厅会再在它之前注入 `browser.js`。直接打开作品时没有宿主，适配器会直接退出。不要把 `browser.js` 手动打进作品。

自动接入限制输入，无法猜出哪个函数负责计时、积分、网络或存档。AI 应当改造副本的启动入口。以下示例中 `launchGame` 和控制方法须替换成原游戏的实际函数。注意在真实 start 前不启动计时。

```js
const solo = window.BeyrealmSolo
function startGame() {
  const game = launchGame()
  if (!solo) return
  function pause(event) {
    game.clearInput()
    game.setPaused(event.detail)
  }
  window.addEventListener('beyrealm:suspend', pause)
  const cleanup = () => {
    window.removeEventListener('beyrealm:suspend', pause)
    game.destroy()
  }
  window.addEventListener('beyrealm:finish', cleanup, {once:true})
  game.setExitHandler(() => solo.finish())
}
if (!solo || solo.active) startGame()
else window.addEventListener('beyrealm:start', startGame, {once:true})
```

- 入口脚本需在 DOM 可用时启动。保留原游戏独立运行的启动、暂停和退出逻辑。异步资源晚于 start 才可用时，也请读取 `active`，必要时在聊天结束后继续。暂停恢复时重置帧时间基准，避免移动或计时跳跃。检测失焦、触点取消并清理按键。
- `beyrealm:suspend` 的 `event.detail` 为布尔值。true 表示聊天占用输入。游戏自身暂停和宿主输入暂停应各自记账。聊天室关闭时不要意外取消原作的手动暂停。
- 退出可使用附带的 `#eop-return`。自带退出按钮时可在 DOMContentLoaded 后隐藏它，并调用 `BeyrealmSolo.finish()`。也要处理 pagehide 清理，退出路径重复调用应无副作用。
- 浏览器按来源管理本地数据。不要假定存档跨端存在。只使用测试存档验证，勿在退出时覆盖原站数据。

## 手动接桥和多人作品

不要叠加两个适配器。已用单人适配器的副本升级到多人时，移除该脚本及引用，按 [完整示范](v2-example/game.js) 自己处理会话。直接打开时走独立模式，存在宿主时只调用一次。

```js
const host = window.Beyrealm
if (!host) startStandalone()
else if (!host.connect({versions:['2.0'],optional:[]}, receive)) showError()
```

| 事件或接口 | 作品职责 |
| --- | --- |
| welcome | 协商完成，桥自动发 ready 并保活，等待玩家个人确认。 |
| start | 用 session.selfId 匹配 session.players 中的 id。昵称仅用文本显示，同名玩家也应互相区分。只按本局使用临时身份。 |
| suspend | 根据 value 暂停或恢复本地操作，继续处理必要的会话消息。回车和 Esc 由宿主使用。 |
| send(data) 和 state | 每条状态为 UTF-8 编码至多 1,024 字节的 JSON 对象。按实际 sender 认定来源，校验值域，限频。不能据此认定成绩可信。 |
| roster | 仅实际支持补位时，清单设置 capabilities.lateJoin 为 true，连接 optional 填入 lateJoin。合并追加的名单，老玩家保留进度，补发一份现有状态。 |
| finish() | 玩家主动结束，通知宿主返回，清理计时器和输入。已开始的队伍可能一起离场，需给清晰提示。 |

协商失败请明确报错并结束，不要偷偷切换到独立模式。不得向其他玩家发送账号凭据、照片、模型或大体积数据。

## 作品封面

约定属于投稿工具，不新增运行时消息或清单字段。`world.json` 旁可放一张静态 `cover.png` 或 `cover.webp`，优先 PNG。若两张都在，首选图无效时按缺图处理。建议横版 1280 × 720，最大 2 MiB，最长边 4096 像素。该文件和其他素材一起计入资源数量、字节数及版本校验。旧 ZIP 可不带封面。改图重打包时用同一世界 ID 和新版本号。

## 清单及内测限制

`world.json` 使用 UTF-8，文件不超过 64 KiB。见 [示例](v2-example/world.json)，示例的内置 ID 不能直接投稿。为新作分配独立 ID 并在后续版本保持不变。

- 协议字符串 2.0，运行类型 web，根入口 index.html。小写英文、数字、词间短横线组成 ID，最长 48 位。三段整数版本号，禁止前导零，最长 32 字符。版本号与协议号独立。
- 名称和引擎各 1–40 个字符，描述 1–160 个字符，不能带首尾空白或控制字符。人数范围 1–40，当前预览平台最多 5 人起步。写实际能力，平台席位须另外核验。
- 最多 128 个同层文件，计入清单、桥和注入内容时总资源上限 48 MiB，ZIP 上限 64 MiB。入口前 64 KiB 内须有真实 head。接受 [文件格式表](web-assets.mjs) 的小写扩展名，文件名以英文字母或数字开头，后续限字母、数字、下划线、点和短横线。
- 不用绝对路径、跨站 API 或 CDN。内测环境会限制外部连接、嵌套页面、摄像头、麦克风等能力。请把动态加载也放入验收。静态预检的提示仅供排查，平台会独立复查真实上传的字节。
