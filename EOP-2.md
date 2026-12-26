# EOP 2.0 · Web 接入契约

## 聊天、回厅和游戏焦点

按键由宿主决定。作品根据宿主的暂停和恢复通知切换输入，不要监听聊天快捷键来推断聊天状态。

| 运行环境 | 游戏获得焦点后 |
| --- | --- |
| Windows 桌面 0.24.5 候选版 | Ctrl+Enter 打开聊天，组队时优先队聊。输入框中 Enter 发送、Esc 收起。Ctrl+Esc 回厅，若系统占用可用 Ctrl+Shift+Q。未聊天时单按 Enter、Esc 留给作品。 |
| 工具包模拟大厅 | Enter 打开模拟聊天，输入框中 Enter 或 Esc 恢复游戏，不发送消息。游戏中按 Esc 回模拟大厅。 |
| 网页大厅和旧版桌面 | 旧桥会截获 Enter 请求聊天、Esc 请求回厅。部分旧宿主的社区作品不开放聊天。以实际宿主提示为准。 |
| 直接打开导出页 | 没有宿主，保留原游戏按键和退出流程。 |

桌面候选版在游戏内编辑文本或使用输入法组字时不接管上述组合键。避免将关键操作只绑在 Enter 或 Esc 上，并提供能点击的退出按钮。主画布可设 `id="canvas" tabindex="0"`，方便桥在开始和恢复后交还焦点。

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

## 作品封面

约定属于投稿工具，不新增运行时消息或清单字段。`world.json` 旁可放一张静态 `cover.png` 或 `cover.webp`，优先 PNG。若两张都在，首选图无效时按缺图处理。建议横版 1280 × 720，最大 2 MiB，最长边 4096 像素。该文件和其他素材一起计入资源数量、字节数及版本校验。旧 ZIP 可不带封面。改图重打包时用同一世界 ID 和新版本号。

## 清单及内测限制

`world.json` 使用 UTF-8，文件不超过 64 KiB。见 [示例](v2-example/world.json)，示例的内置 ID 不能直接投稿。为新作分配独立 ID 并在后续版本保持不变。

- 协议字符串 2.0，运行类型 web，根入口 index.html。小写英文、数字、词间短横线组成 ID，最长 48 位。三段整数版本号，禁止前导零，最长 32 字符。版本号与协议号独立。
- 名称和引擎各 1–40 个字符，描述 1–160 个字符，不能带首尾空白或控制字符。人数范围 1–40，当前预览平台最多 5 人起步。写实际能力，平台席位须另外核验。
- 最多 128 个同层文件，计入清单、桥和注入内容时总资源上限 48 MiB，ZIP 上限 64 MiB。入口前 64 KiB 内须有真实 head。接受 [文件格式表](web-assets.mjs) 的小写扩展名，文件名以英文字母或数字开头，后续限字母、数字、下划线、点和短横线。
- 不用绝对路径、跨站 API 或 CDN。内测环境会限制外部连接、嵌套页面、摄像头、麦克风等能力。请把动态加载也放入验收。静态预检的提示仅供排查，平台会独立复查真实上传的字节。
