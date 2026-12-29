# EOP 2.0 · Web 接入契约

彼界 Beyrealm 创作协议的官网入口为 <https://beyrealm.com/eop>。可直接阅读 <https://beyrealm.com/eop.md>。工具包版本 0.1.8，运行时协议仍为 `"protocol": "2.0"`。

## 游戏题材

在 `world.json` 顶层可用一个可选的 `category` 字符串表示主要玩法。不要以引擎、作者名或游戏编号代替题材。选项如下。

| 题材 | 值 | 题材 | 值 | 题材 | 值 |
|---|---|---|---|---|---|
| 冒险 | adventure | 恐怖 | horror | 赛车 | racing |
| 解谜 | puzzle | 动作 | action | 射击 | shooter |
| 策略 | strategy | 生存 | survival | 模拟 | simulation |
| 体育 | sports | 休闲 | casual | 社交 | social |
| 探索 | exploration | 艺术 | art | 其他 | other |

例如解谜作品可填 `"category": "puzzle"`。未填写时，工具包会先检查标题，再检查简介。只在有明确匹配时向 ZIP 副本写入一个建议。多个匹配或不确定时保留原样。作者可以在官网改选题材，客户端和官网以作品实际发布的题材为准。未提供题材的老包仍可使用。题材不会改变人数、联网模式、网页游玩授权或审核状态。

## 把现有游戏做成支持手机的版本

**给 AI 的一句话**（同意在官网开放单人模式时复制）

> 请按彼界 EOP 2.0 把游戏做成支持手机的版本。我同意登录玩家在官网单人游玩。请在副本适配触控和屏幕方向，保留桌面操作与联机，按需要接入跨端存档，验完一整局后交付 ZIP 和未测项，不上传。

收到「做成支持手机的版本」时，从下面的步骤开始。触屏适配和预览可以先做。作者明确同意后再新增网页入口声明。送审和发布由作者另行决定。

1. **保留原作。** 找到启动入口、原有存档、按键和获胜条件，先玩一局记录对照。在新副本构建单层 Web 导出。已有 EOP 2.0 的作品继续使用原 ID，提升三段版本号，保留原握手和已审核 ZIP。0.1 作品迁移握手与消息。未接入的单人静态网页才考虑 `inspect`、`adapt`。不能只给原生程序增加清单。
2. **做出可完成的单人玩法。** 同时支持 1 至 N 人时保留桌面人数和组队逻辑。网页只给一个席位，按 `start.session.players.length` 选择玩法。需要两人拉杆时可为单人加延时门，合作计分则调整为一人可达的目标。禁止伪造第二名玩家或仅改人数。具体字段见[网页单人与云存档](#网页单人与云存档)。
3. **用手指操作。** 每个关键操作提供触屏入口，保留键盘和鼠标。按钮建议至少 44 × 44 CSS 像素。画布按显示尺寸换算坐标，拖动时跟踪每个 `pointerId`，只在操作区按需设 `touch-action`。处理松手、`pointercancel`、失焦、切后台和宿主暂停。恢复时不沿用旧输入。
4. **适配视口。** 在 `<head>` 放 `<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">`。随窗口尺寸重新布局，考虑 `100dvh` 和 `env(safe-area-inset-bottom)` 等安全区。方向变化保留本局。旧作依赖本地存储或动态资源时，验证在沙箱中是否可用，避免浏览器拒绝访问后卡在启动画面。

### 手机验收清单

- [ ] 用 `node eop.mjs check <目录> --json` 核对声明，再用 `node eop.mjs preview <可信目录> --mobile` 单席开局。窄屏、横屏和竖屏都检查。仅适配一个方向时给出可读的旋转提示，保证能退出。
- [ ] 只用手指完成开局、玩法、菜单、暂停恢复、失败或胜利、重试、退出和再次进入。检查地址栏变化、刘海、底部手势区、按住时切后台再回来，以及文字输入时的软键盘。不能靠悬停、快捷键或右键完成必需动作。
- [ ] 有存档时，保存后退出并重进，复核进度、旧档升级、断线及两台设备先后写入冲突。使用独立测试账号，核对官网和桌面双向读取。没有存档服务时仍能游玩。
- [ ] 回到桌面试键鼠和原有独立模式。一至多人作品用 `node eop.mjs preview <可信目录> --players 2` 验证独立双席、同步、聊天暂停、失败回厅、重进和原有补位。
- [ ] `node eop.mjs pack <目录> <新文件.zip> --json` 后核对文件，分别记录静态检查、Chrome 触摸模拟、真实手机型号与浏览器、桌面和真实联机结果。未测的项目如实写明。只交给作者。

## 网页单人与云存档

在 `world.json` 顶层合并以下片段。示例的作品桌面支持一至三人，网页只开单人。单人专用作品填 `maxPlayers: 1`。

```json
{
  "protocol": "2.0",
  "minPlayers": 1,
  "maxPlayers": 3,
  "webPlay": {"solo": true, "touch": true, "orientation": "any", "cloudSave": true}
}
```

- `webPlay` 可省略。新增该字段表示作者同意登录玩家在官网单人游玩。只允许 EOP 2.0、`minPlayers` 为 1。四项都要写，不能放进 `capabilities`。保留桌面实际人数和可选的 `lateJoin`，网页可协商关闭补位。
- `solo` 必须为 `true`。`touch` 只在全程可以触屏操作时填 `true`。`orientation` 从 `any`（两个方向均可）、`portrait`（竖屏）、`landscape`（横屏）选择。`cloudSave` 只在实现云存档后填 `true`。声明不会让旧作自动获得这些功能。
- 在工具包中运行 `node eop.mjs init ../lights my-lights --web` 生成带云存档的单人示例。`node eop.mjs init ../garden my-garden --multi --web` 展示一至三人的同一个包，可以单人点亮全部花灯，组队时每人控制自己的灯，不依赖云存档。参见[九盏灯接线](starter/plain/play.js)和[信号花园](starter/garden/game.js)。

### 接入云存档

在工具包根目录执行 `node eop.mjs cloud ../my-game/eop-cloud.js`。在副本的游戏脚本前加载 `<script defer src="./eop-cloud.js"></script>`，游戏脚本也用 `defer`。此助手随游戏入包，不替换宿主桥，不调用第二次 `connect`。手动接桥时仅在单人 `start` 回调调用下面的 `resume()`。自动单人适配器则在 `beyrealm:start` 调用它。用自己的界面和函数替换示例中的提示、读写进度和输入检测。

```js
let revision, saving = false
async function resume() {
  const slot = await window.BeyrealmCloud.loadSave()
  if (!slot.ok || hasLocalChanges()) return showNotice('本局继续玩，暂不写入云端')
  if (slot.data !== null) {
    if (!isValidProgress(slot.data)) return showNotice('无法读取旧存档，已保留')
    restoreProgress(slot.data)
  }
  revision = slot.revision
}
async function saveProgress() {
  if (saving || revision === undefined) return
  saving = true
  const slot = await window.BeyrealmCloud.saveGame(currentProgress(), revision)
  saving = false
  if (slot.ok) {
    revision = slot.revision
    return showNotice('已保存')
  }
  if (slot.error === 'conflict') {
    revision = undefined
    return showNotice('另一台设备已更新，重进可读档')
  }
  showNotice('保存失败，请稍后重试')
}
```

同账号、同作品共享一个存档。读写成功均得到 `{ok:true,revision,data}`。初始为空，`revision` 为 0，`data` 为 null。写入传上次读写成功的非负整数版本及 UTF-8 JSON 编码不超过 16 KiB 的对象，成功后使用返回的新版本。建议在对象里单独写存档格式版本，校验数值范围并兼容旧档。避免逐帧写入，保留明确的「已保存」反馈。退出前等待保存完成。

失败得到 `{ok:false,error}`。`conflict` 表示远端已有新版本，不能自动覆盖。`invalid` 需检查格式，`limit` 检查大小和频率，`unauthorized` 由玩家在宿主处理登录或权限，`unavailable` 表示服务暂不可用或旧宿主超时。收到多人名单或手动退出时调用 `BeyrealmCloud.close()` 停止等待。请勿向游戏索取账号凭据、将数据发给队友、把旧站本地存档直接上传或用真实玩家数据做测试。

## 聊天、回厅和游戏焦点

按键由宿主决定。作品根据宿主的暂停和恢复通知切换输入，不要监听聊天快捷键来推断聊天状态。

| 运行环境 | 游戏获得焦点后 |
| --- | --- |
| Windows 桌面 0.29 候选版 | 默认 F10 打开彼界菜单、Ctrl+Enter 聊天、Ctrl+Shift+Q 回厅，均可改键。未聊天时单按 Enter、Esc 留给作品。按当前宿主提示操作。 |
| Windows 桌面 0.24.5 候选版 | Ctrl+Enter 打开聊天，组队时优先队聊。输入框中 Enter 发送、Esc 收起。Ctrl+Esc 回厅，若系统占用可用 Ctrl+Shift+Q。未聊天时单按 Enter、Esc 留给作品。 |
| 工具包模拟大厅 | Enter 打开模拟聊天，输入框中 Enter 或 Esc 恢复游戏，不发送消息。新模板中按 Esc 开关游戏设置。未声明 `data-eop-menu` 的旧作品仍按 Esc 回模拟大厅。 |
| 网页大厅和旧版桌面 | 旧桥会截获 Enter 请求聊天、Esc 请求回厅。部分旧宿主的社区作品不开放聊天。以实际宿主提示为准。 |
| 直接打开导出页 | 新模板按 Esc 或点 ☰ 打开设置，确认后可重新开始。已有作品保留原按键和退出流程。 |

桌面候选版在游戏内编辑文本或使用输入法组字时不接管上述组合键。避免将关键操作只绑在 Enter 或 Esc 上，并提供能点击的退出按钮。主画布可设 `id="canvas" tabindex="0"`，方便桥在开始和恢复后交还焦点。

Windows 桌面 0.29 候选版的组队游戏可在菜单开启[桌面联机诊断](README.md#桌面联机诊断)。实时输入助手已在队员收到成功执行回执后发出本页 `beyrealm:input-sample` 事件，不要重复上报。面板只采纳 `event` 为 `applied`、`ms` 为 0 到 60000 之间有限数值的动作耗时。仅收到传输回执、播放预演、动作被拒或超时均不能当作成功执行。诊断可选，未上报时仍可正常游玩。

## 游戏设置接入

四种 `init` 模板都保留了 ☰ 按钮和单按 Esc 开关设置的操作。菜单提供继续、操作说明、语言切换（接入语言助手时）和确认回厅。独立试玩时最后一项改为确认重开。聊天和彼界菜单优先。宿主若截获 Esc，请点 ☰，不要抢占 F10 或改写通信桥。

`adapt` 不会添加菜单。旧作可沿用已有界面。想用同款菜单时，在工具包目录运行 `node eop.mjs menu ../my-game/eop-menu.js`，将新文件写到游戏副本。在入口中用 `<script defer src="./eop-menu.js" data-eop-menu></script>` 加载，放在语言助手之后、游戏脚本之前，后者同样用 `defer`。标记 `data-eop-menu` 写在菜单脚本标签上，让本机预览把游戏内的 Esc 留给作品。它不会更改真实宿主的快捷键。

页面中放 `<span id="eop-menu-slot"></span>`。在游戏脚本中接入一次，示例变量和函数换成本作已有的开局、输入和退出流程。

```js
let menuOpen = false
window.EopMenu.mount({
  canOpen: () => started && !hostPaused,
  onChange(open) {
    menuOpen = open
    clearLocalInput()
  },
  onFinish: () => window.Beyrealm ? finishGame() : restartGame(),
  help: ['用方向键驾驶，收集星星。', 'Steer with the arrow keys to collect stars.'],
  team: true
})
```

- 收到 `suspend` 先更新 `hostPaused`，为真时调用 `window.EopMenu.close()`。开始、暂停和恢复后调用 `window.EopMenu.refresh()` 刷新按钮。检查输入时同时判断菜单、宿主和手动暂停状态，收起菜单不能解除另外两种暂停。多人继续同步和处理队友操作。
- `team: true` 提醒回厅可能结束全队本局，单人省略。确认后菜单先关闭，再调用 `onFinish`。`finishGame()` 做清理并调用已有的 `Beyrealm.finish()` 或 `BeyrealmSolo.finish()`，`restartGame()` 在独立模式重开。验收时先取消一次，核对进度仍在，再确认回厅并重新进入。

## 中英文资料与游戏界面

四种 `init` 模板默认支持中文和英文。资料和游戏内文字分开维护。已有作品可单独采用其中一项，也可保留原语言。无需新增 `capabilities` 或更改 EOP 2.0 握手。

**游戏资料**写在 `world.json`。下面是可合并的片段，保留本作的 ID、版本、人数和其余必填字段。

```json
{
  "defaultLocale": "zh-CN",
  "name": "纸船拾星",
  "description": "两人合作收集十颗星星。",
  "controls": "方向键驾驶",
  "locales": {
    "en": {
      "name": "Paper Boats",
      "description": "Collect ten stars together.",
      "controls": "Steer with the arrow keys"
    }
  }
}
```

- `defaultLocale` 标明顶层资料语言。英文为主时填 `"en"`，中文译文放入 `locales` 的 `"zh-CN"` 项。当前官网和旧宿主仍读顶层，请保留完整的默认资料。
- 可为顶层已有的 `name`、`description`、`controls`、`soloHint` 和 `hints` 提供译文。只翻译文字，保留阶段键。名称最多 40 个字符，简介 160 个，操作和每条提示 60 个。缺译时按字段回退到顶层。`check` 和 `pack` 不要求双语。声明了双语时，查看 `--json` 输出的 `notes` 并在本机 `preview` 核对两种语言。

**游戏内界面**由作品绘制。`init` 生成的 `eop-language.js` 按浏览器偏好选首个支持的语言，中文地区变体用 `zh-CN`，英文变体用 `en`，都不匹配时用中文。目前大厅不传语言。保留一个 `<span id="eop-language-slot"></span>` 显示切换按钮，或用 `window.EopI18n.set('en')` 切换本页。

已有游戏想用同一套切换按钮，可在工具包目录运行 `node eop.mjs language ../my-game/eop-language.js`，把新文件放进作品副本。先加载 `<script defer src="eop-language.js"></script>`，再加载同样带 `defer` 的游戏脚本。添加上面的按钮位置，并为本作编写译文。`adapt` 不自动添加语言脚本。

纯文本元素可写 `<button data-en="Restart">重玩</button>`。`aria-label` 的英文放在 `data-en-aria`。下面的示例用于在本地游戏脚本中重绘动态文字。计数变化时也要调用 `renderScore()`。

```js
const score = document.getElementById('score')
function renderScore() {
  score.textContent = window.EopI18n.lang === 'en' ? 'Stars ' + stars : '星星 ' + stars
}
window.addEventListener('eop-languagechange', renderScore)
renderScore()
```

示例用作品已有的 `stars` 计数和 `#score` 元素。切换语言只更新当前玩家的显示，保留进度、存档键和同步值。昵称和聊天原样按纯文本显示。用两席分别选中文和英文复测同一局。

## 单人静态作品

`adapt` 只读取独立导出目录，写到另一个全新目录。它保留玩法文件，新增 `world.json`、`eop-solo.js`，在入口 head 开头加载单人适配器。大厅会在它之前注入通信桥。审核资源摘要包含注入后的入口和桥脚本。不要把 `browser.js` 或 `__eop.js` 打进作品，也不要改写已审核的 ZIP。直接打开作品时没有宿主，适配器会直接退出。

自动接入限制输入，无法猜出哪个函数负责计时、积分、网络或存档。AI 应当改造副本的启动入口。以下示例中 `launchGame` 和控制方法须替换成原游戏的实际函数。注意在真实 start 前不启动计时。

```js
const solo = window.BeyrealmSolo
if (!solo) launchGame()
else {
  let game
  function tryStart() {
    if (game || !solo.active) return
    game = launchGame()
    game.setExitHandler(() => solo.finish())
  }
  function pause(event) {
    if (!game) return tryStart()
    game.clearInput()
    game.setHostPaused(event.detail)
  }
  function cleanup() {
    window.removeEventListener('beyrealm:start', tryStart)
    window.removeEventListener('beyrealm:suspend', pause)
    window.removeEventListener('beyrealm:finish', cleanup)
    window.removeEventListener('pagehide', cleanup)
    game?.destroy()
  }
  window.addEventListener('beyrealm:start', tryStart, {once:true})
  window.addEventListener('beyrealm:suspend', pause)
  window.addEventListener('beyrealm:finish', cleanup, {once:true})
  window.addEventListener('pagehide', cleanup, {once:true})
  tryStart()
}
```

- 在 DOM 和资源就绪后执行示例，`launchGame()` 同步返回游戏实例。若此时已开始但正在聊天，`BeyrealmSolo.active` 为 false，等恢复通知再启动。独立运行保留原游戏的启动、暂停和退出逻辑。
- `beyrealm:suspend` 的 `event.detail` 为布尔值。true 时清空按键、触点及持续动作，屏蔽本地操作。false 时只解除宿主暂停，保持玩家手动暂停。示例中的 `setHostPaused` 由作品实现。恢复时重置帧时间基准，避免移动或计时跳跃。失焦和触点取消时也要清理输入。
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
| suspend | 在 `receive(message)` 里读取 `message.value`。true 时清空按键、触点和持续移动，禁止本地操作。false 时清空残留输入，只解除宿主暂停。 |
| send(data) 和 state | 每条状态为 UTF-8 编码至多 1,024 字节的 JSON 对象。按实际 sender 认定来源，校验值域，限频。不能据此认定成绩可信。 |
| roster | 仅实际支持补位时，清单设置 capabilities.lateJoin 为 true，连接 optional 填入 lateJoin。合并追加的名单，老玩家保留进度，补发一份现有状态。 |
| finish() | 玩家主动结束，通知宿主返回，清理计时器和输入。已开始的队伍可能一起离场，需给清晰提示。 |

多人聊天只暂停本地操作。照常处理 `state`、`roster` 和必要的状态同步，让桥继续保活。按住方向键切入聊天，在聊天中松开，确认角色停止且仍看得到队友操作。关闭聊天后角色应保持静止，重新按键才移动。

协商失败请明确报错并结束，不要偷偷切换到独立模式。不得向其他玩家发送账号凭据、照片、模型或大体积数据。

## 第一席裁决与动作确认

适合队员按按钮、开门、提交准备等低频操作。每席一次只等待一个结果。用 `node eop.mjs init ../bells bell-crew --host` 生成可玩的「晨钟接力」。[示例游戏逻辑](starter/host/game.js)展示了第一席计数、队员收到回执和全队定时对齐的完整过程。模板源码需经 init 配齐脚本后运行。

- 每局 `start` 新建一次。房主是名单第一个 ID，读取 `actions.hostId` 和 `actions.isHost`。每条 `state` 和 `roster` 都交给 `actions.receive(message)`。返回 true 表示已识别助手消息，其他消息仍走原逻辑。补位沿用同一实例，房主定时发完整进度，队员只采纳房主发出的有效结果。
- 这是作品内的约定。助手通过 `Beyrealm.send` 广播，保留 `hostAction` 字段。逻辑上只有第一席处理请求，其他人也会收到原文。单条包含助手字段在内最多 1,024 字节。传小型 JSON 对象，勿传秘密、凭据、地址或大型存档。保持 `world.json` 的 2.0 版本。无需操作网络线路。
- 回调必须同步裁决。依据桥给的 `sender`、本局规则和当前进度验证请求。应用后返回 true，明确拒绝返回 false。第一席也可 `submit`，本地裁决不计算网络用时。涉及付费、排名或可信奖励要另做服务端验证。
- `submit` 返回 Promise。只有 `status === 'applied'` 表示房主已确认应用，`rejected` 表示拒绝。队员收到裁决时的 `elapsedMs` 从提交算到收到裁决，包含排队、重试、执行与回程，与网络往返分开看。超时时该字段只记录已等多久。桥返回 true 只表示本地接收。房主仍须另外同步最终状态。
- 首次发出后等待 800、1600、3200 毫秒，最多共发三次，同一请求始终用原序号。房主只保留每席最近一次裁决，重复包按原决定回复，过旧序号丢弃。超过约 5.6 秒显示 `timeout`，裁决异常等情况显示 `unknown`。两者都可能已经生效，应先核对全队进度，勿自动用新序号重发。后续新动作可能先抵达，旧动作不保证执行。
- `busy`、`invalid`、`unsent` 分别表示上一动作未完成、输入不合规或首次发送未被桥接受。退出调用 `close()` 停止重试，等待中的调用以 `closed` 结束。助手只在当前游戏会话内去重，不提供房主迁移或跨局恢复。连续移动等高频数据按下面的快照方式处理。

## 连续状态限频示例

用于可被新值完整替代的位置或朝向快照。先在可信副本中用 `nettest` 测基线。若出现积压，可在工具包目录运行 `node eop.mjs pacing ../my-team/snapshots.js`。它只写新文件，不会改游戏入口、发送消息或替你选择频率。用普通脚本 `<script src="snapshots.js"></script>` 在游戏代码之前加载。

```js
// 在 start 后每局创建一次。readPose 是游戏自己的函数，返回当前完整位置快照。
const updatePose = createSnapshotSender(readPose, data => Beyrealm.send(data), 250)
// 在已有更新循环中每帧调用，直到退出。不要另起补发循环。
function syncPose() {
  if (updatePose() === false) showSyncError() // 游戏自行提供提示，检查消息结构、大小和会话
}
```

示例每隔至少 250 毫秒读取并发送一次当下状态。长帧后只发送最新一份。未到时间返回 `undefined`，发送时返回 `send` 的结果。`true` 只表示本地桥接受，不代表队友已处理。每局用同一个单调时钟。先按玩法试间隔，再以相同场景复测，避免用固定低频牺牲正常网络下的操作响应。

不要把增量、技能、停止输入、购买、结算等必须保留的操作交给这个函数。按玩法设计独立的事件编号、确认、超时和去重。用发送者的本机时钟记录输入序号与发出时间，裁决席处理后回传已应用序号，发送者收到回执时算差值。确认包含转发、等待、处理和回程。只有双方的服务器往返、帧间隔和游戏确认对照起来，才能进一步定位问题。

## 已有多人游戏接入示例

以 2–5 人合作破盾为例，固定名单，每席每局能施放一次脉冲，两次有效脉冲即可破盾。位置只用于画面，旧坐标可替换。脉冲单独请求，房主验证并结算。每局的最终进度来自房主定期广播的完整快照。

在工具包根目录运行以下命令。`../my-team` 是已有的游戏副本，两个脚本名须未占用。让入口先加载 `actions.js`、`snapshots.js`，再加载游戏逻辑。复用已有的 EOP 2.0 连接。线路由宿主处理，作品无需获取 IP 或另建连接。

```sh
node eop.mjs actions ../my-team/actions.js
node eop.mjs pacing ../my-team/snapshots.js
```

```js
function joinBattle(session, game) {
  const ids = session.players.map(p => p.id)
  const me = ids.indexOf(session.selfId)
  const seen = ids.map(() => 0)
  let used = ids.map(() => 0), frame = 0, paused = false, closed = false
  let status = 'ready'
  const total = flags => flags.reduce((a, b) => a + b, 0)
  const send = data => Beyrealm.send(data)
  const actions = createHostActions(session, send, (sender, body) => {
    const i = ids.indexOf(sender)
    if (i < 0 || used[i] || total(used) >= 2) return false
    if (body.skill !== 'pulse' || Object.keys(body).length !== 1) return false
    used[i] = 1 // 只有房主能决定本次扣除和进度
    return true
  })
  const tick = createSnapshotSender(() => {
    const {x, y} = game.position()
    const pose = {kind:'pose', frame:++frame, x, y}
    if (actions.isHost) pose.used = used.slice()
    return pose
  }, send, 250)
  const valid = v => Number.isFinite(v) && v >= 0 && v <= 1
  return {
    tick() { if (!closed) return tick() },
    get won() { return total(used) === 2 },
    get status() { return used[me] ? 'applied' : status },
    async cast() {
      if (closed || paused || used[me] || total(used) >= 2) return
      if (['waiting','applied','timeout','unknown'].includes(status)) return
      status = 'waiting'
      const result = await actions.submit({skill:'pulse'})
      if (!closed) status = result.status
      return result
    },
    receive(message) {
      if (closed || actions.receive(message)) return
      if (message.type === 'suspend') {
        paused = message.value
        game.clearInput()
        game.setHostPaused(paused)
      }
      const {sender, data} = message
      if (message.type !== 'state' || data.kind !== 'pose') return
      const i = ids.indexOf(sender)
      if (i < 0 || i === me || !Number.isSafeInteger(data.frame) || data.frame <= seen[i]) return
      if (!valid(data.x) || !valid(data.y)) return
      seen[i] = data.frame
      game.showPeer(sender, data.x, data.y)
      const next = data.used
      if (sender === actions.hostId && Array.isArray(next) && next.length === ids.length &&
          next.every((n, j) => n === 1 || (n === 0 && used[j] === 0)) && total(next) <= 2) {
        used = next.slice()
      }
    },
    close() { closed = true; actions.close() }
  }
}
```

- 在 `start` 中调用 `battle = joinBattle(message.session, game)`，之后将消息交给 `battle.receive(message)`，保留原作其他消息处理。`game` 由原作提供，`position()` 读 0–1 范围的归一化坐标，`showPeer` 绘制队友，`clearInput` 清输入，`setHostPaused` 只切换本地操作。失焦也清输入。这个例子不声明补位。
- 有效按键调用 `battle.cast()`，从 `battle.status` 读取状态。`timeout` 或 `unknown` 时显示「未确认，正在核对全队进度」，锁住该技能。房主快照随后证明本席已用时，状态自动恢复为 `applied`。进度未变化不能证明请求失败，切勿换号重发。可重复释放的技能须另存每席动作序号和裁决，按序号核对。
- 在更新循环中调用 `battle.tick()`，聊天和结果页也继续收发。只有 `battle.won` 才展示通关，重复快照不能重复发奖。回厅和 `pagehide` 调用 `battle.close()`。双席用 `--profile long` 验收，队员只按一次，即使发生重试也应只消耗一次技能。房主再按一次，两边应都显示通关。

## 实时输入与执行确认

位置可替代时选 `pacing`，低频单项请求可选 `actions`。若移动转向和关键动作的**先后次序**影响判定，可选 `realtime`。每条输入只走一种路径。助手不改变 EOP 2.0 的连接方式，也不负责物理、伤害、排名、传输选路或掉线续战。

### 接入现有游戏

在工具包目录运行 `node eop.mjs realtime ../my-team/realtime.js`。在已有作品副本内先加载普通脚本 `realtime.js`，再加载游戏代码。复用现有 `Beyrealm.connect`，每局 `start` 后创建一次实例。适用固定名单 1–5 人，模板示范 1–3 人。不要声明补位。全队版本和消息格式须一致。通过队内广播发送，队友都能看到数据，勿传私密内容。

下例只列接线位置。`game` 是你自己的规则与显示层，需自行实现对应函数。可运行的完整接法见[潮汐拾光](starter/realtime/game.js)。

```js
const inputs = createRealtimeInputs(session, data => Beyrealm.send(data),
  (sender, command, seq) => {
    // 仅在第一席的逻辑步运行。以桥给出的 sender 找到对应角色。
    if (command.kind === 'move') {
      game.setDirection(sender, command.x, command.y)
      return true
    }
    const action = command.body
    if (!game.canUse(sender, action)) return false
    game.executeNow(sender, action, seq) // 同步校验并完成本次动作的权威变化
    game.markSnapshotDirty()
    return true
  }, {onResult: result => game.showResult(result)})

// 在实际操作事件中调用。只给成功入队的动作显示等待态。
function use() {
  const seq = inputs.act({action:'use'})
  if (seq === false) game.showUnavailable()
  else game.showPending(seq)
}
function update() {
  inputs.step() // 聊天时仍执行。每个逻辑步调用一次，无固定帧率要求。
  if (inputs.isHost) game.publishIfDue()
}
function forward(message) {
  if (message.type === 'suspend') game.clearInputAndPause(message.value)
  if (!inputs.receive(message)) game.handleOtherMessages(message, inputs.hostId)
}
```

1. 移动变化用 `inputs.move(x, y)`，每个分量须为 −1 到 1 的有限数。返回正序号表示成功入队，重复方向、暂停、队满等返回 `false`。分别保存「当前按键方向」与「已入队方向」。不一致时在后续逻辑步重试当前方向，勿重放积存的按键。松手、失焦、隐藏页面时清空按键、触点及待发方向，调用 `inputs.stop()`。处理 `suspend` 时照常转交给助手，它会停步并阻止新输入，恢复后只认新操作。
2. `act(body)` 只收不超过 128 个 UTF-8 字节的 JSON 对象。按键或触屏事件可立即尝试发送。助手给每席的移动和动作统一编号，保留最多六项未确认输入，留出急停位置。含历史的每条状态仍不超过 1,024 字节。队满会拒绝新动作，向玩家说明，勿自动换号补发。房主每席每步最多执行一次方向变化和紧随其后的一项动作。不会以收到包的先后顺序跳过缺失序号。
3. 先核对发送者、阶段、参数、距离、冷却与资源，再执行。`apply` 必须同步，真正生效后才返回 `true`。不得把排入下一帧或播放特效当作生效。`false` 表示明确拒绝，异常或非布尔结果为 `unknown`。若动作只是发射弹体，命中和伤害还需等后续权威状态。移动超时保护会调用序号 0 的中立方向，须能幂等归零。连续失败最多尝试三次并记录 `stopErrors`，游戏仍需兜底。
4. 同一动作重试保留原序号，房主按人按序去重。默认首次重试门槛为 210 ms，开启自适应后可缩短。新输入也可捎带旧命令，急停可更早。拥堵时减少额外发送。队员通过 `stats().level` 读取 0–3 档，房主读取近三秒的最高有效档。约 1.5 秒没有有效移动更新，房主执行安全停止。时间来自单调时钟。参数为示例取舍，需按作品操作密度复测。
5. `onResult({seq,kind,status,attempts,elapsedMs})` 仅反馈本席，`kind` 为 `move` 或 `action`。`applied` 表示房主已执行，`rejected` 为拒绝。`unknown` 需核实实际结果。队首等满六秒后，当前窗口所有待确认命令都以 `timeout` 通知，`stats().stalled` 为真，停止新提交。待确认的动作可能已经执行，先对齐最终状态或退出重进，不要同局重建助手。退出清理定时器、事件并调用 `inputs.close()`。
6. 预演只移动自己的显示副本。结算变化后房主应尽早合并发送一次受限频的完整快照，继续定期补发。接收端只采纳本局房主发出的合法新版本，避免旧状态回退。队员即使先拿到 `applied` 也不能猜灯数、物品、伤害或奖励。

`stats()` 区分 `actions`、`missed`、`applied`、`rejected`、`unresolved`、`retries` 和 `timeouts`。`pending` 包括移动和动作。`p50Ms` 和 `p95Ms` 是最近最多 128 次成功队员动作从调用到收到房主执行确认的原始耗时。助手向本页发出仅含事件类别、序号和计时的 `beyrealm:input-sample` 供本机测试，未增加跨席消息类型。模拟结果、游戏界面数值与网络往返分开记录。

### 两项可选的联机优化

[潮汐拾光](starter/realtime/game.js) 在 `start` 里打开了以下两个选项。它们互相独立，不改握手、清单、宿主桥或队内消息格式。已有游戏不必迁移。

**低延迟时丢一次包却要等很久**　在 `createRealtimeInputs` 最后一个参数里加 `adaptiveRetry:true`，保留已有的 `onResult`。只统计从首次发出到房主执行回执的耗时，每份回执最多取一个没重传过的已执行输入。累计四份后按近期均值和波动把首次重试门槛限定在 120–210 ms。没有新样本满五秒或定时重试后重新学习，拥堵时回到原有退让。急停和新输入捎带仍走原规则。线路突然变慢时可能多发一次，设为 `false` 即可关闭。

**大家都没动，房主还一直发相同位置**　模板内 `publisher(send,{idleRefreshMs:1000})` 只对灯数和所有船的取整坐标做比较。变更后仍按普通频率补发至少 1.5 秒，再降到约每秒一份完整快照。位置改变就恢复普通频率，点灯仍优先发。连续丢失多份快照时可能多等一轮，设为 `0` 关闭。迁移时比较本作所有需要同步的字段，排除单纯递增的序号。不要用这条规则过滤动作、回执、保活或首次同步。

在工具包根目录跑 `node tests/realtime-lab.mjs --json` 看 `retryLab`，再跑 `node tests/tide-lab.mjs --json` 看 `refresh`。前者比较第五次动作的确认耗时和发包次数，后者比较完整快照次数和连续丢包后的真实计分显示。两者均使用本机虚拟时钟。

设计参考了 KCP 和 RFC 6298 的重试计时思路，以及 Colyseus 和 Mirror 的状态变化检测。这里用游戏执行确认来选择等待时间，保留整份状态兜底，不依赖外部服务或第三方运行库。

- KCP 的确认时间估算 <https://github.com/skywind3000/kcp/blob/master/ikcp.c>
- RFC 6298 第 2、3 节 <https://www.rfc-editor.org/rfc/rfc6298.html>
- Colyseus 的状态同步 <https://docs.colyseus.io/state>
- Mirror 的状态变化检测 <https://mirror-networking.gitbook.io/docs/manual/guides/synchronization>

### 短暂积压、位置衔接与动作诊断

以下选项按需使用，不改变 EOP 2.0 接入要求。`createRealtimeInputs` 的两个新选项默认关闭。「潮汐拾光」的 `game.js` 展示了如何在原有选项旁开启它们。

```js
const inputs = createRealtimeInputs(session, send, apply, {
  onResult, adaptiveRetry:true, quickRecovery:true, timing:true
})
```

**偶发积压后，操作仍然慢一阵**　`quickRecovery` 保留原来的限频。此前有两次快速、单次发送且清空队列的成功确认，最近一次距今不足 5 秒，才考虑加快恢复。在首次轻度退让后 1.8 秒内，还要有两轮新输入各自在 170 毫秒内一次成功并清空队列。积压的旧回执不能代替新输入。持续拥堵或进入更高退让档时沿用原策略。它缩短的是恢复等待，无法补回最初的停顿，恢复后可能多发消息。用 `node tests/realtime-lab.mjs --json` 的 `recoveryLab` 对照确认数、恢复后的 `postP95Ms` 和总广播数。

**其他人的位置一跳一跳**　先比较实际位置发送间隔和画面如何填补这个间隔。例如两次快照相隔 264 毫秒，只花 120 毫秒移到新坐标，剩下的时间可能一直停着。不要把示例的 250 毫秒当成动作游戏的推荐频率。

「潮汐拾光」是定速、无障碍的小船。房主在移动快照里附上已生效的方向 `dir`，低压时变向或停止可提前发送，距上次发送至少 80 毫秒。点灯仍优先发送。队员的 `remoteView` 先衔接连续小位移，默认缓冲 120 毫秒，之后按已知方向短暂推算显示位置。自收包起 285 毫秒后停止向前推算。`blendMs:0` 可关闭远端衔接。队员自己松键时，先等停步快照，避免立刻退回过期的移动坐标。缺少方向的旧快照仍可使用。`dir` 只属于这个示例。

预测只改变画面。丢失转向消息时可能短暂冲过头，下一份快照按房主位置纠正。涉及碰撞、急转或瞬移时另定规则，不能把推算用于命中、奖励或确认。在 `node tests/tide-lab.mjs --json` 的 `continuous`、`motion` 中同时看匀速停顿、回拉、停稳耗时和包量。

**动作确认慢在哪里**　两端开启 `timing` 后，房主只在首份执行回执空间足够时捎带可选的 `timing` 字段，不为诊断另外发包。结果列表照旧。队员对一次发送成功且明细有效的动作，在 `onResult` 和本页观测事件中附带同一份 `timing`。不传两台电脑的绝对时间。

| 字段 | 从哪里计到哪里 |
| --- | --- |
| `sendWaitMs` | 队员提交到首次尝试发送 |
| `hostApplyMs` | 房主收到到实际执行完成，含等待逻辑步 |
| `replyWaitMs` | 执行完成到房主尝试发出回执 |
| `remainingMs` | 总确认减去前三段，含双向传输、宿主转交、调度和取整误差 |

未提供分段时不要补零，也不要把不同动作的最慢值相减。可按[三席对照步骤](README.md#只有一个队员偶尔卡住)检查积压、执行和实际画面。切换线路及传输补发由宿主处理，作品不另建连接。

## 作品封面

约定属于投稿工具，不新增运行时消息或清单字段。`world.json` 旁可放一张静态 `cover.png` 或 `cover.webp`，优先 PNG。若两张都在，首选图无效时按缺图处理。建议横版 1280 × 720，最大 2 MiB，最长边 4096 像素。该文件和其他素材一起计入资源数量、字节数及版本校验。旧 ZIP 可不带封面。改图重打包时用同一世界 ID 和新版本号。

## 清单及内测限制

`world.json` 使用 UTF-8，文件不超过 64 KiB。见 [示例](v2-example/world.json)，示例的内置 ID 不能直接投稿。为新作分配独立 ID 并在后续版本保持不变。

- 协议字符串 2.0，运行类型 web，根入口 index.html。小写英文、数字、词间短横线组成 ID，最长 48 位。三段整数版本号，禁止前导零，最长 32 字符。版本号与协议号独立。
- 名称和引擎各 1–40 个字符，描述 1–160 个字符，不能带首尾空白或控制字符。人数范围 1–40，当前预览平台最多 5 人起步。写实际能力，平台席位须另外核验。
- 最多 128 个同层文件，计入清单、桥和注入内容时总资源上限 48 MiB，ZIP 上限 64 MiB。入口前 64 KiB 内须有真实 head。接受 [文件格式表](web-assets.mjs) 的小写扩展名，文件名以英文字母或数字开头，后续限字母、数字、下划线、点和短横线。
- 不用绝对路径、跨站 API 或 CDN。内测环境会限制外部连接、嵌套页面、摄像头、麦克风等能力。请把动态加载也放入验收。静态预检的提示仅供排查，平台会独立复查真实上传的字节。
