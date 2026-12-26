# Beyrealm EOP · Web 创作者工具包

**EOP 2.0 · 创作者工具包 0.1.3**　新增「潮汐拾光」实时输入模板、已执行动作的原始确认分位数和独立丢包测试。运行 `node eop.mjs --help` 核对本机版本支持的命令。

下载并解压后，打开 [start.html](start.html)。选择「实时输入」或「房主裁决」分别复制模板命令和 AI 指令。已有多人游戏可直接看[实时输入接线](EOP-2.md#实时输入与执行确认)或[低频技能结算示例](EOP-2.md#已有多人游戏接入示例)。传输线路由宿主负责，游戏无需获取队友 IP。工具包不承诺特定线路或延迟。

## 把这段话发给 AI

> 先读我提供的本机工具包里的 README.md、AGENTS.md 和 EOP-2.md。没有本机副本时参考 https://github.com/575542052-hue/beyrealm-eop 并核对可用命令。在新目录做一款可独立运行、可从彼界大厅进入和返回的 Web 游戏。我的玩法是「在这里写你的想法」。使用工具包检查、修复、试玩并打包。用可信测试场景截一张横版实机图，命名为 cover.png，与 world.json 放在同一层。交付游戏 ZIP、封面预览，分开列出静态检查、本机预览和真实联机的结果。没做的注明原因。

已有作品可以把玩法描述换成「把我的现有游戏适配到彼界，在副本中保留玩法和存档」。AI 若无法读取链接，先用 GitHub 的 **Code → Download ZIP** 下载工具包，解压后再告诉它本机路径。

## 选游戏时能看到什么

```text
my-game.zip
├── world.json
├── index.html
├── game.js
└── cover.png
```

- 用实际玩法截图或自己有权使用的画面。推荐 **1280 × 720、16∶9**，单张不超过 2 MiB，宽和高均不超过 4096 像素。只放一张，文件名全小写，支持 `cover.png` 或 `cover.webp`。若同时存在，优先读取 PNG。不要把 JPG 只改扩展名，也不要在清单里添加外链。
- 运行 `node eop.mjs check <作品目录> --json`，查看 `cover` 和 `notes`。静态检查不代替图片解码和人工预览。封面计入原有文件数与体积上限，旧作没有封面也能打包。
- 在官网创作者中心选**游戏 ZIP**。支持自动封面的站点会预填图片，缺少可用封面时会生成标题图。提交前请核对，可改用自己上传的图片。若站点还没升级，手动把封面放在第一张。审核并开放分发后，玩家就能在客户端选游戏时看到它。

## 我已经有游戏

1. 下载并解压整个工具包，双击 [start.html](start.html)。默认选中「适配已有游戏」。写下最想保留的玩法，点击「复制 AI 指令」。页面完全离线，只生成文字。
2. 在能读写本机文件的 AI 编程工具中打开游戏项目，告诉它解压后的工具包路径。粘贴指令，并附上启动方法、希望保留的操作和一段能重复的验收步骤。请使用专用测试存档。
3. 让 AI 交付新目录、`world.json`、ZIP 和验收记录。对比原版和副本，再决定是否送审。工具不会替你上传、授权或过审。

只想快速试试？打开 [九盏灯](starter/plain/index.html) 就能玩原作。依次点击四个角可通关。它没有彼界代码，可以拿来当第一份接入练习。

### 最短适配演练

需要 Node.js 24.18 或兼容的 24.x，无需安装额外依赖。打开工具包根目录的终端。下列命令依次检查原作、生成新副本、检查副本、启动模拟大厅。

```sh
node eop.mjs inspect starter/plain
node eop.mjs adapt starter/plain ../lantern-copy tiny-switch
node eop.mjs check ../lantern-copy
node eop.mjs preview ../lantern-copy
```

打开终端显示的本机地址。等「已就绪」后开始，点一盏灯，打开模拟聊天并恢复，试着用游戏里的「返回大厅」。按 Ctrl+C 停止服务。修改作品后请重新开预览。

把 `../lantern-copy/world.json` 的名称、引擎、版本、简介改成作品真实信息，按实际情况保留人数。新作用未占用的世界 ID，更新同一作品时保持 ID 并提高版本号。示例 ID 只用于本机。然后执行下列命令。

```sh
node eop.mjs pack ../lantern-copy ../tiny-switch.zip
```

重复演练时换一个新目录和新 ZIP 名。源文件不会被覆盖。路径有空格请加双引号。检查、转换、打包不会执行原作脚本。预览会在浏览器中运行游戏，**只预览可信作品**。

## 从零开始

指令页选「从零创作」。也可运行其中一条命令，再让 AI 在生成的新目录改成你的游戏。

```sh
node eop.mjs init ../my-game my-game
node eop.mjs init ../my-team my-team --multi
```

第一条生成单人解谜模板，第二条生成 1–3 人的协作点灯示例。已有多人游戏需按 [接入指南](EOP-2.md) 自行映射状态。

### 移动、转向和实时动作

用「潮汐拾光」体验一至三人合作点灯。各自驾驶一艘小船，让未点亮的星灯进入虚线圈，点亮六盏即通关。选固定阵容，不能中途补位。用下列命令生成含助手的完整目录，直接打开生成目录的 `index.html` 也可单人试玩。

```sh
node eop.mjs init ../tide tide-lights --realtime
node eop.mjs check ../tide
node eop.mjs preview ../tide --players 2 --profile loss
```

1. 两席开始后，第 2 席按空格或点「点灯」。丢包档会丢掉首份携带动作的输入。观察窗口中的重试、确认和灯数，确保只点亮一盏。距离太远时房主会拒绝。
2. 用方向键、WASD 或屏幕方向按钮移动。快速换向再松手，检查两边最终停在同处。移动时打开模拟聊天或切出窗口，恢复后须重新按键。房主聊天时队员仍可点灯。
3. 改用 `--profile long` 再开一局。自身小船可以先动，灯数要等到房主执行并返回有效快照才变化。回执和快照可能先后到达。退出重进检查进度清零。

已有项目可在新副本中运行 `node eop.mjs realtime ../my-team/realtime.js`。参考[模板实现](starter/realtime/game.js)。只有需要同时保持方向与动作顺序的项目才采用这条路径。旧的 `--multi` 和 `--host` 都能继续使用。

### 实时输入怎样复测

前两条只用 Node。后两条还需下文的 Chrome 和 Playwright。测试计划留在工具包内，不打入游戏。

```sh
node tests/realtime-lab.mjs --json
node tests/tide-lab.mjs --json
node tests/realtime.play.mjs
node eop.mjs nettest ../tide --auto --players 3 --profile loss --scenario tests/realtime.net.json --seconds 6 --json
```

- `realtime-lab` 在虚拟时钟里用相同操作对照定时收发和实时输入，检查抖动、连续丢包、排队、乱序重复、房主停顿、长往返和回包全失。`periodic` 是合成参照。`phases` 另测三席 33 个按键时刻，分别丢首个输入或首份回执。`tide-lab` 单独量化真实模板的执行确认和灯数呈现。仍需真人异地验收。
- 在自己的操作计划中加 `"expectRealtime":true`，让队员至少执行一次有效动作。`runs[].seats[].realtime` 来自助手的本机观测。`requested` 是已受理数，`missed` 是未入队数，`retries` 是动作额外发送尝试数，另列 `applied`、`rejected` 和 `unconfirmed`。未确认包含 `pending`、`timeout` 及 `unknown`。房主本地动作没有联机读数。
- `firstAttemptP95Ms` 是受理到首次尝试发出的等待。`p50Ms`、`p95Ms`、`maxMs` 从队员调用 `act` 到收到房主已执行回执，采用成功原始样本的最近秩，无成功样本时为 `null`。它们包含处理与排队，不代表纯网络往返、画面呈现或后续伤害。`ack` 仍是对界面文字的定时采样。
- 先看有效样本数和未确认数，再比较相同动作的 P95、状态包数及字节量。丢包时有些动作的 P95 会更慢。只按一次不能判断长尾。极端延迟时队列可能拒绝新输入，不能只展示成功的部分。

### 想让房主确认队员操作

用「晨钟接力」体验第一席计数、队员等待确认、所有人共享进度。支持 1–3 席。请先用 `init --host` 生成带助手脚本的完整目录，再开始试玩。直接打开 `starter/host/index.html` 会缺少生成的脚本。已有游戏可在新副本单独生成[动作助手](EOP-2.md)。它沿用 EOP 2.0 的队内广播，所有队友均可见消息。

```sh
node eop.mjs init ../bells bell-crew --host
node eop.mjs preview ../bells --players 2 --profile wan
```

让队员敲钟，查看确认用时和两边的计数。房主开启模拟聊天，队员仍应能敲钟。补入第三席应能看到原进度，回厅重进后从零开始。切换到 `long` 档，单程人为等待约两秒，队员一次点击通常会发送三次请求，房主只增加一次计数。这里显示的是游戏处理后收到确认的时间。

有 Chrome 和 Playwright 时，可用以下命令单独复测示例。第二条需 `playwright-core` 或 `PLAYWRIGHT_PATH`，会自行生成临时副本。首条采样与第二条逐项验证分开看。

```sh
node eop.mjs nettest ../bells --auto --players 3 --scenario tests/bell-crew.net.json --seconds 6 --json
node tests/bell-crew.play.mjs
```

### 怎样看关键动作的结果

默认文字报告会列出各队员的关键动作数、确认执行、拒绝、重试、未确认和首发至回执峰值。去掉上面命令末尾的 `--json` 即可阅读。例如队员只敲一次，出现「确认执行 1、重试 2、未确认 0」表示共发了三次请求，收到一个明确的执行结果。还要检查房主和各席的实际计数是否只增加一次。

- 使用 `actions` 助手并在操作计划最外层加 `"expectHostActions":true`，可在整轮都没观察到队员请求时得到 `ACTION_UNOBSERVED`。房主自己操作不经过网络。自定义协议仍可用下文的 `meter` 读取界面。
- JSON 查看 `runs[].seats[].hostActions`。没有观察到请求时为 `null`。`requested` 按队员和动作序号计一次，`retries` 单独计，`applied` 和 `rejected` 是房主明确执行和拒绝的数量。`ACTION_RETRY` 提醒检查去重，`ACTION_REJECTED` 提醒核对玩法条件。
- `unconfirmed` 包括采样结束时尚无回执、结果未知 `unknown` 和到达时已等至少 5.6 秒的 `late`。出现 `ACTION_UNCONFIRMED` 时，先延长观察并核对房主的最终状态，勿直接按新序号再执行。即使操作已生效，回执也可能还在途中。
- `maxReplyMs` 从模拟大厅收到队员首发算到它向该席转交第一份匹配的房主回执，含排队、处理和回程。`ack.maxMs` 来自游戏界面。两者都不能直接当作纯网络往返时间。模拟器不读取结算账本，不能证明游戏已处理回执。

## 在一台电脑上试多人游戏

用上一步生成的可信示例，在工具包根目录运行以下命令。

```sh
node eop.mjs check ../my-team --json
node eop.mjs preview ../my-team --players 2
```

打开终端里的地址。每席各用一个浏览器来源、临时玩家 ID 和独立的游戏画面。等两席就绪，点击「2 席一起开始」。窄屏可上下滚动。

1. 第一席点亮自己的灯，确认第二席看到的是第一盏。每席的「发、收」只统计状态消息，仍要核对实际画面。
2. 在第一席按 Enter 或点「模拟聊天」。第一席应不能操作。第二席点亮自己的灯，第一席仍应看到变化。模拟文字不会发送。回到第一席输入框按 Enter 或 Esc，确认能重新开关灯。
3. 留一盏灯亮着，点「加入第 3 席」。原有进度应保留，新人能看到旧灯，也能点亮自己的灯。作品应主动同步已有状态，模拟大厅不会替它恢复进度。
4. 任一席点游戏内返回按钮或在游戏里按 Esc，整队回到模拟大厅。重新体验时检查新一局是否正常。按 Ctrl+C 关闭服务。

省略 `--players` 时按 `minPlayers` 启动。可选人数从清单下限到 `maxPlayers`，最多 5 席。单席保留原预览。至少两席起步、清单与握手都支持 `lateJoin` 且有空位时才可补位。预览只用启动时的文件，修改后请重启。在预览命令末尾加 `--json` 可读取 `url`、起步人数 `players` 和本次可达人数 `capacity`。

**快捷键有宿主差异。** Windows 桌面 0.24.5 候选版在游戏中用 Ctrl+Enter 聊天、Ctrl+Esc 回厅，备用 Ctrl+Shift+Q。网页和旧宿主可能拦截单键或不开放聊天。按[暂停事件](EOP-2.md)处理本地输入。模拟大厅不接入账号或中继，仍须用真实客户端验收联机、网络中断和回程。

## 让 AI 自动复测网络

> 按本机工具包的 AGENTS.md 做多人游戏。请在导出目录外保存可重放的选角、准备、按键和确认读数计划。用相同人数和操作跑四档 nettest，找出积压在哪一席，在游戏副本中修复并复测。保留关键操作，列出正常和弱网条件下各自的代价。没有实际联机证据时请标明未测。

只对你信任的作品运行。手动预览不需要额外依赖。自动测试需要 Chrome 和支持 `routeWebSocket` 的 Playwright。可在工具包目录安装 `npm install --no-save playwright-core`，或把 `PLAYWRIGHT_PATH` 指向本机已有的 Playwright 包目录。运行环境和测试计划都留在作品 ZIP 外。

```sh
node eop.mjs preview ../my-team --players 2 --profile queue
node eop.mjs nettest ../my-team --auto --players 2 --seconds 10
node eop.mjs nettest ../my-team --auto --players 2 --scenario ../route.json --json
```

第二条启动新浏览器，自动逐档开局。也可用 `--profile wan` 只跑一档。默认取清单允许的最少多人席数，支持 2–5 席。默认开局后采样 10 秒，可指定 3–60 秒，动作执行更久时等动作结束。需要选人或点准备的游戏请用第三条。下面的 `route.json` 适用于点灯模板。

```json
{
  "setup": [{"wait":"#light"}],
  "actions": [{"seat":1,"click":"#light"},{"seat":2,"key":"Space","holdMs":100}]
}
```

先执行 `setup`，再开始统计并顺序执行 `actions`。每组最多 32 步，计划最多 16 KiB。`wait` 等待可见，`click` 点击首个匹配元素，两者默认逐席执行，支持 `#id` 或 `.class`。选不同角色可用 `{"click":".card","bySeat":true}` 让第 N 席点第 N 项。按键须指定 `seat`，可用小写字母、数字、`Space` 或 `ArrowUp` 等方向键，`holdMs` 为 0–5000 毫秒。先检查按键在游戏中确实有效。

若队员界面有「确认 320 ms」，在计划最外层增加 `"meter":{"selector":"#linkStats","prefix":"确认","fromSeat":2}`，换成游戏实际的元素和标签。每 250 毫秒读取一次可见文字中的整数毫秒值，记录有效样本数、中位数和峰值。显示值可能经过平滑或重复采到。没有读数时 `ack` 为空，不代表零延迟。

| 档位 | 每次单程模拟 | 用途 |
| --- | --- | --- |
| local | 无额外等待 | 检查本机开销和操作计划 |
| wan | 90 ± 12 ms | 与本机对照，观察延迟和抖动 |
| queue | 同 wan，每席每秒最多发出 5 条状态 | 人为限制容量，检查旧消息是否积压。5 条只用于压力测试 |
| long | 2,000 ± 12 ms | 一来一回约 4 秒，检查等待提示、恢复和重复操作 |
| loss | 90 ± 12 ms，另行指定 | 每个发送席丢弃首份包含实时动作的输入及每第 11 条状态，`dropped` 统计被丢弃的广播 |

省略 `--profile` 时继续运行前四档。各发送席单独按顺序转发状态，同一条发给所有当时在场的队友。握手和宿主控制走本机。每席最多保留 256 条在途状态，超出时中止该档。`loss` 只按固定规则丢弃游戏状态，没有模拟完整的跨设备传输或真实中继。

`--json` 放最后。`scope` 为 `simulation`，`ok` 表示采样是否完成。失败退出码为 1。逐档看 `runs[].findings` 和 `seats`。`NO_TRAFFIC`、`ACK_UNOBSERVED` 时先修计划。`peakDirectedHz` 是一秒滑窗内按队友数展开的状态峰值。`initialPending` 和 `pending` 是采样开始和结束时的在途量。`receivedInWindow` 只计采样期间发出并送达的消息。`maxQueueMs` 是模拟容量限制带来的额外计划等待峰值。`frameGapP95Ms` 反映浏览器动画帧间隔。`ack.maxMs` 是界面确认峰值。以上数值不能直接推出服务器延迟、丢包或战斗结果是否一致。

如有 `QUEUE_PRESSURE`，先定位发送席，再用[连续状态限频示例](EOP-2.md)优化。务必用原计划重跑，核对普通网络的手感、技能次数和最终状态。实际联机时同步记录队长和队员的服务器往返、游戏确认、帧率与时间段，再换队长对照。只记录数字和版本，不收集聊天、账号或状态内容。

## 哪些作品适用

| 原作 | 接入方式 |
| --- | --- |
| 单人 HTML、CSS、JS 网页，资源同层 | 使用 `adapt` 生成独立副本。在宿主中提供开始前输入限制、聊天暂停输入和回程。直接打开副本时仍走原玩法。 |
| 有动画循环、倒计时、存档或在线功能 | 还要让 AI 处理开始时机、暂停、状态清理和网络依赖。原站存档不会自动出现在另一个来源。 |
| 有构建步骤或多层资源目录 | 先在副本中构建单层、相对路径的导出目录。修复动态资源和模块引用。不要把整个工程交给打包器。 |
| 已接入 EOP 或真实多人游戏 | 复用当前桥或手动迁移。对照 [信号花园](v2-example/game.js) 处理身份、玩家就绪和同步。 |
| 只有原生安装包、原生插件或需要私有后台 | 本版没有直接转换路径。评估能否获得源码及 Web 导出，再决定是否需要专用适配器。 |

当前没有提供排行榜服务、角色模型下载、通用直连、UE 原生启动或一键公网发布。不要为它们虚构接口。

## 检查与送审

- `inspect` 检查现有导出结构，`check` 校验接入后的清单、文件及部分资源引用。`pack` 同样先做检查，只写新 ZIP。静态扫描无法完整分析脚本动态加载、运行逻辑、资产授权或安全性。
- `check` 和 `pack` 末尾加 `--json` 时，标准输出给出一份 JSON。保留 `ok`、`command`、失败时的 `message` 和原有成功字段。`scope` 为 `static`。成功时 `issues` 为空，封面等非阻塞提示看 `notes`。失败退出码为 1，按 `issues[].code` 判断问题，结合 `message` 和 `fix` 修复，能定位时还会给出 `file`、`field`。按阶段报告，修复后请重跑。
- 例如 `MANIFEST_FIELD` 指向 `world.json` 的 `version` 时，核对三段整数和前导零。`RESOURCE_MISSING` 指向引用资源的文件，核对同层文件名和大小写。`OUTPUT_EXISTS` 表示目标已存在，请换新文件名，保留旧 ZIP。
- 工具包与作品 ZIP 分开。手工复核 ZIP 全部文件，移除密钥、账号、存档、调试数据和无权发布的内容。由作者登录官网确认作品资料、可见范围及分发授权，另一位审核员隔离试玩。获准分发后，按 M 打开游戏库，核对封面、下载、游玩和回程。游戏码由支持该功能的官网分配，与世界 ID 分开。
- [AI 工作指引](AGENTS.md) · [接入规范和暂停示例](EOP-2.md) · [原作验收步骤](starter/REQUIREMENTS.md)

开发者回归可在工具包根目录运行 `npm test` 或 `node --test tests/*.test.mjs`，需要允许使用本机回环端口和临时目录。
