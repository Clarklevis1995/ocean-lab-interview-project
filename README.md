# 多租户证书管理台服务端

本目录已实现 Fastify API、SQLite 持久化、造数和服务端测试。前端仍待实现，U1–U4 未验收。请在项目根目录执行命令。使用 Node.js 24.14+ 和 npm，本机验证版本为 Node.js 26.13.1、npm 11.20.0。

## 快速验证

```sh
./scripts/quick-test.sh
```

脚本在依赖缺失时按锁文件执行 npm ci，首次安装需要网络或完整缓存。快速测试使用独立临时数据库和 Fastify 请求注入，无需预先启动服务、开放端口或生成样例库。任一断言失败均以非零状态退出。

```sh
./scripts/quick-test.sh --full
```

全量模式追加真实 HTTP 压测，自动造数、启动两个独立的 Fastify 实例、检查数据并关闭服务。需要允许 127.0.0.1 两个临时端口。测试结束后自动清理临时数据库，正常运行不会写入 data/。安装依赖后也可分别执行 `npm test`、`npm run test:load` 或 `npm run test:coverage`。覆盖率命令只统计快速测试。

## 一键生成原始数据

| 命令 | 默认文件 | 初始数据 |
| --- | --- | --- |
| `npm run seed` | `data/demo.sqlite` | 两个租户、两名管理员、三门课程、七条报名、两张证书和对应审计 |
| `npm run seed:load` | `data/load.sqlite` | East 100,000 张证书，West 一张也含 LOAD 的对照证书 |

两个命令只依赖 Node 内置模块。整套初始化在同一事务中提交。重复执行时输出 `created:false` 和当前数量，保留已有业务修改。同一文件禁止混用两种数据集。要重新获得一份原始数据，可用 `npm run seed -- --db data/another.sqlite` 指定新文件。压测库同样支持 `-- --db`。

## 一条命令启动 API

```sh
npm ci --ignore-scripts --no-audit --no-fund && npm start
```

启动时自动初始化演示库。默认监听 http://127.0.0.1:3000 。指定 `DATASET=load npm start` 可检查压测库。可选环境变量 `PORT` 和 `DB_PATH` 分别指定端口和对应数据集的文件路径。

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

## 适用范围

本地检查覆盖上述数据规模、并发突发和指定故障。SQLite 写事务串行执行，超长批次会占用对应服务实例的主线程。尚未验证长期持续负载、磁盘耗尽或强制断电。针对单机演示，未接入生产身份验证。前端和浏览器交互检查另行完成。

## 2026 年 12 月 12 日本机复验

macOS arm64，Node.js 26.13.1，SQLite 3.54.1。26 项快速测试与 1 项综合压测通过。两次十万行导出分别用时 264 ms、182 ms，哈希一致。首轮列表在导出开始后 156 ms 返回。128 个并发写请求用时 183 ms，数据库完整性、外键和业务对账均通过。以上为一次本机记录，耗时随环境波动。

- [原始测试输出、耗时和文件哈希](verification/full-test.txt)
- [快速测试覆盖率](verification/coverage.txt)
