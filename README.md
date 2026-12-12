# Banksia Learning 多租户证书管理台

**简体中文** · [English](README.en.md) · [产品需求](PRD.md) · [浏览器验收](verification/browser.md)

管理员可以按租户查询证书、为整门课程批量发证、撤销证书和导出 CSV。**一个命令即可启动前端、后端和数据库**，无需单独安装 SQLite 或启动数据库服务。

## 一键启动

准备 **Node.js 24.14.0 或更高版本**和 **npm**。首次安装需要网络或完整的 npm 缓存。以下命令使用 macOS、Linux 或 WSL 的 shell。已在仓库根目录时直接运行最后一行。

```sh
git clone https://github.com/Clarklevis1995/ocean-lab-interview-project.git
cd ocean-lab-interview-project
./scripts/start.sh
```

看到 `Server listening` 后打开 **[http://127.0.0.1:3000](http://127.0.0.1:3000)**。首次进入时，Alice 在 East 看到 `E-001`。从右上角切换到 Bob，West 仅显示 `W-001`。按 `Ctrl+C` 停止服务。

如果出现 `EADDRINUSE`，换个端口启动并打开 [http://127.0.0.1:3200](http://127.0.0.1:3200)。

```sh
PORT=3200 ./scripts/start.sh
```

| 组件 | 启动脚本自动完成的工作 |
| --- | --- |
| 前端 | `npm ci` 按锁文件安装依赖，`npm run build` 检查 TypeScript 并用 Vite 将 React 应用构建到 `dist/`。 |
| 数据库 | Node.js 内置 SQLite 创建 `data/demo.sqlite`、表及初始数据。重启保留发证、撤销及审计记录。 |
| 后端 | Fastify 在同一个端口提供前端静态文件和 `/api` 接口。浏览器只需打开一个地址。 |

构建后可用 `npm start` 快速重启。使用自定义端口或数据库时，重启也要传入相同的环境变量。前端代码或依赖变更后，重新运行 `./scripts/start.sh`。

## 一键生成原始数据

默认启动已包含演示数据。若只想生成数据库，在项目根目录任选一条命令即可。造数命令只用 Node.js 内置模块，可在启动服务前执行。

| 用途 | 命令 | 默认文件 | 初始数据 |
| --- | --- | --- | --- |
| 基础演示 | `npm run seed` | `data/demo.sqlite` | 2 个租户、2 名管理员、3 门课程、7 条报名和 2 张证书 |
| 分页与撤销验收 | `npm run seed:review` | `data/review.sqlite` | East 21 张，含 1 张已撤销证书，West 1 张 |
| 批量导出压测 | `npm run seed:load` | `data/load.sqlite` | East 100,000 张，West 1 张含 LOAD 的对照证书 |

### 切换数据集

以下两条启动命令任选其一。首次运行验收库命令前，先执行一次 `npm run seed:review`。压测库首次启动会自动生成数据。

```sh
DB_PATH=data/review.sqlite PORT=3100 ./scripts/start.sh
```

```sh
DATASET=load PORT=3200 ./scripts/start.sh
```

分别打开 [分页验收页](http://127.0.0.1:3100) 或 [压测数据页](http://127.0.0.1:3200)。在压测库中以 Alice 搜索 `LOAD` 应有 100,000 条结果。

### 保留已有数据

重复执行演示或压测造数命令时，`created: false` 表示复用原库。两种模式不能共用同一个文件。验收库脚本遇到已有文件会退出。若需从零演示，给新库取一个未用过的文件名即可。

```sh
npm run seed -- --db data/fresh.sqlite
DB_PATH=data/fresh.sqlite ./scripts/start.sh
```

压测造数也支持 `-- --db`。自定义验收库使用 `DB_PATH=data/review2.sqlite npm run seed:review`，启动时传入相同的 `DB_PATH`。

## 前后端分开开发

需要前端热更新时，先在终端一运行以下命令。Fastify 使用默认 3000 端口并自动打开演示库。

```sh
npm ci --no-fund --no-audit --ignore-scripts
npm start
```

在终端二运行 `npm run dev`，打开 Vite 输出的地址。Vite 将 `/api` 代理到 `http://127.0.0.1:3000`。若修改后端端口，请同步更新 [Vite 配置](vite.config.js)。页面参照 [Banksia Learning 设计稿](https://www.figma.com/design/knZkKMZzZFeK0WsjgEf2Qd/?node-id=0-1)，按 PRD 每页显示 20 条，支持可选 CSV 状态列和撤销确认。

## 快速验证

```sh
./scripts/quick-test.sh
```

脚本在依赖缺失时按锁文件执行 npm ci，首次安装需要网络或完整缓存。快速测试使用独立临时数据库和 Fastify 请求注入，无需预先启动服务、开放端口或生成样例库。任一断言失败均以非零状态退出。

```sh
./scripts/quick-test.sh --full
```

全量模式追加真实 HTTP 压测，自动造数、启动两个独立的 Fastify 实例、检查数据并关闭服务。需要允许 127.0.0.1 两个临时端口。测试结束后自动清理临时数据库，正常运行不会写入 data/。安装依赖后也可分别执行 `npm test`、`npm run test:load` 或 `npm run test:coverage`。覆盖率命令只统计快速测试。

## API 调用示例

保持服务运行，在另一终端执行。若使用其他端口，请同步修改 `base`。

请求头 `X-Actor` 可取 `alice@east.test` 或 `bob@west.test`。仅供本地演示，身份由客户端选择。以下示例会写入演示库，重复请求同一键返回同一批次结果。

```sh
base=http://127.0.0.1:3000/api
actor='X-Actor: alice@east.test'
curl -sS -H "$actor" "$base/courses/E1/enrollments"
curl -sS -H "$actor" -H 'Idempotency-Key: demo-1' -H 'Content-Type: application/json' \
  -d '{"courseId":"E1"}' "$base/issuances"
curl -sS -H "$actor" "$base/certificates?sort=learnerName&dir=asc"
curl -sS -H "$actor" "$base/certificates.csv?q=Chen&includeStatus=true"
```

## 验收复现

运行完整脚本可重现下表所有场景。快速测试中标注的场景也可单独运行，例如 `node --test --test-name-pattern=A4 test/*.test.js`。A6 的默认压测库由脚本临时创建，两个实例各自使用独立的 SQLite 连接和事件循环。

| 场景 | 操作与判定 |
| --- | --- |
| A1 | Bob 指定 East，查询列表、导出、详情、名册，尝试发证和撤销。只能读取 West，跨租户资源返回 404，表计数不变。 |
| A2 | 同键同正文并发提交，并关闭服务再启动重放。批次、序列号、结果完全相同，每个实际签发只有一个 ISSUE。 |
| A3 | 首次成功后，同键更换课程或额外字段须返回 409。原始结果仍可重放。 |
| A4 | 初始 E1 签发 1、跳过 2。另加一名合格学员，在其审计写入时注入故障。仅该人回滚，故障解除后新键只补签该人。模拟批次结果写入失败时整批回滚。 |
| A5 | 对相同 UTC 时间 2026-01-10T13:30:00Z 检查 East 本地 01-11 00:30、West 本地 01-10 21:30。检查冬夏偏移、回拨重复小时、同日期排序、CSV 日期。 |
| A6 | 见下方。运行 `npm run test:load`，任何漏行、错序、重复、串租户、超时或审计异常都导致测试失败。 |
| A7 | 并发撤销同一 ID 十次，核对仅一次状态变化和一条 REVOKE。再次批量发证跳过已撤销者，默认导出四列，附加状态列时显示 REVOKED。 |

## 十万行与并发写入的核对方法

1. Alice 搜索 LOAD，按姓名升序导出两次。对每次 HTTP 请求从发起到接收完毕计时，每次小于 60 秒。第一份收到首块后并发请求同一实例的列表，须在下载结束前收到正确总数及分页数据。
2. 预期数据独立于查询生成。对 0 至 99,999 的序号 i，姓名为 User 加三位补零的 i 取模 100，证书为 LOAD- 加六位补零的 i。课程为 Safety 101，本地日期为 2026-01-11。按姓名组、再按序号遍历，逐行校验四列，并比较两次 SHA-256。改搜 User00，按姓名降序须有 10,000 条，同名仍按 ID 升序。
3. 在另一次带状态的导出启动后，向两个实例发出 128 个并发写请求。12 次同键请求为 E2 中 5,000 名合格学员发证，16 次不同键请求竞争 E1 的两个合格名额，100 次撤销命中 25 张不同证书。压测库与演示库初始报名状态有差异，压测库的初始 East 证书均属于 EL 课程。
4. 正在导出的快照仍应全部有效，新查已撤销证书应显示 REVOKED。逐人比对 E2 的返回值与落库记录。期末两租户合计 105,003 张证书、105,003 条 ISSUE 和 25 条 REVOKE。执行 SQLite 完整性及外键检查，核对业务唯一性、报名完成情况、批次计数、证书与审计一一对应。
5. 再向两实例发送 32 个交错请求，覆盖原键原文重放、原键换课、原键更改字段及跨租户调用。要求原始结果保持不变，冲突返回 409、跨租户返回 404。不得新增批次、证书或审计。

## 管理员端到端验收

详见 [浏览器复验记录](verification/browser.md)。常规流程使用独立验收库。执行 `node scripts/rehearse.js` 可以在 [故障演练页](http://127.0.0.1:3101) 复测错误恢复。它只修改临时数据库，按 Ctrl+C 退出后清理。启动前需要已完成前端构建。

- 首次请求列表和 CSV 分别失败一次，点击重试后恢复。搜索 slow 会延迟三秒，此时可切换至空库 West。
- 第一次提交发证时，演练服务在事务已提交后替换返回结果。刷新并重新打开发证面板，使用 Retry original batch，核对原序列号与原批次的逐人结果。重试键只保留在当前标签页的会话存储，按管理员隔离。
- 本地模拟身份通过请求头传入，实际部署前必须替换身份来源。PRD 为开发前的评审基线，功能交付与验证进度以当前 README 和 verification 目录为准。

## 适用范围

本地检查覆盖上述数据规模、并发突发和指定故障。SQLite 写事务串行执行，超长批次会占用对应服务实例的主线程。尚未验证长期持续负载、磁盘耗尽或强制断电。针对单机演示，未接入生产身份验证。浏览器验证覆盖桌面画板与默认窄窗口，未覆盖全部终端或浏览器版本。

## 2026 年 12 月 12 日本机复验

macOS arm64，Node.js 26.13.1，SQLite 3.54.1。30 项快速测试与 1 项综合压测通过。两次十万行导出分别用时 266 ms、191 ms，哈希一致。首轮列表在导出开始后 157 ms 返回。128 个并发写请求用时 194 ms，另测 32 个并发重放及冲突请求。数据库完整性、外键和业务对账均通过。以上为一次本机记录，耗时随环境波动。

- [原始测试输出、耗时和文件哈希](verification/full-test.txt)
- [快速测试覆盖率](verification/coverage.txt)
