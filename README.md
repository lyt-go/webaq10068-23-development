# 脚本拦截看板

登记跨域脚本拦截规则，核对启用前后的请求过滤及安全风险处置。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 拦截规则 | `filtr` | 拦截规则 | 规则名称、匹配模式、生效范围 |
| 跨域白名单 | `domain` | 跨域白名单 | 域名、通配范围、协议限制 |
| 脚本标签 | `script` | 脚本标签 | 标签来源、脚本摘要、哈希校验 |
| CSP策略 | `csp` | CSP策略 | 策略名称、允许来源、报告端点 |
| 违规事件 | `violation` | 违规事件 | 受侵资源、违规类型、发生时刻 |
| 注入检测 | `inject` | 注入检测 | 检测规则、目标元素、检测时刻 |
| 沙箱隔离 | `sandbox` | 沙箱隔离 | 隔离标识、宿主页面、隔离等级 |
| 内嵌框架 | `iframe` | 内嵌框架 | 框架来源、权限声明、嵌套深度 |
| Cookie策略 | `cookie` | Cookie策略 | 站点范围、跨站行为、安全标记 |
| 重定向链 | `redirect` | 重定向链 | 起始URL、跳转次数、最终目标 |
| 表单提交 | `form` | 表单提交 | 表单编号、提交目标、字段加密 |
| 存储审计 | `storage` | 存储审计 | 存储类型、键名列表、数据体积 |
| Worker审查 | `worker` | Worker审查 | Worker脚本、消息端口、终止条件 |
| eval追踪 | `eval` | eval追踪 | 调用来源、参数预览、异常处理 |
| 导航策略 | `nav` | 导航策略 | 目标URL、打开方式、来源验证 |
| 协议检查 | `protoc` | 协议检查 | 请求URL、协议版本、证书链 |
| 资源哈希 | `hash` | 资源哈希 | 资源路径、算法名称、哈希数值 |
| 污点汇集 | `sink` | 污点汇集 | 汇点路径、来源分支、流经标记 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `script-guard-desk:entries` 这一项，或调用 `resetModule(模块)`。

---

## 现场简报 / 综合公告：段落复用权限（独立多页功能）

仓库根目录的 `desk.html`、`brief.html`、`announce.html`、`notice.html` 与
`bulletin.js`、`bulletin-api.js`、`shared/bulletin-model.ts`、
`server/bulletin-plugin.ts` 构成一套独立于 Vue 看板的本机简报系统，
由同一个 Vite 进程提供页面与同源数据 API（dev 与 `vite preview` 均挂载）。

### 页面与地址

| 入口 | 地址 | 作用 |
| --- | --- | --- |
| 原编辑台（现场简报编辑台） | `/desk.html` | 管理多份本机简报（源稿 A/B…）：标题、逐段正文（仅允许 `P/EM/STRONG/BR` 获准格式）、编辑备注；保存源稿；查看每段许可状态；打开各源稿独立地址 |
| 源稿独立公告地址 | `/brief.html?id=A`（兼容 `?source=`、`?briefing=` 与别名 `/briefing.html?id=A`） | 始终渲染该源稿完整原版内容；撤回复用许可不影响本页 |
| 新版编辑台（综合公告编辑台） | `/announce.html`（别名 `/announcement.html`、`/compose.html`、`/comprehensive.html`、`/bulletin-edit.html`） | 「段落复用许可」逐段授予/撤回；从多份本机简报的**已获准**段落选入综合公告；编写并保存自写提醒；实时预览按当前许可过滤 |
| 综合公告对外页 | `/notice.html`（别名 `/bulletin.html`、`/public-notice.html`） | 拉取公开响应并渲染；复用段落带 `data-source-id` 与可见「来源：源稿 X」标记，自写提醒带「自写提醒」标记 |

### 数据与公开响应契约

- 服务端状态文件默认 `frontend/.runtime/bulletin-store.json`（可用环境变量
  `BULLETIN_STORE_FILE` 改路径），首次启动用 `shared/bulletin-model.ts` 的
  示例场景播种；`POST /api/reset` 可随时恢复种子。
- `GET /api/announcement`（以及别名 `GET /announcement.json`）返回**对外实际收到**
  的公开载荷：`{ title, published, updatedAt, blocks[], filteredOut }`。
  源稿引用只在对应段落 `reuseAllowed === true` 时出现，块内带
  `sourceId / sourceLabel / marker（「来源：源稿 X」）/ paragraphId / text / html / format`；
  自写提醒无条件保留；编辑备注 `notes` 永不进入该载荷与对外页面。
  响应带 `Cache-Control: no-store`。
- 其余接口：`GET /api/state`、`GET /api/briefings`、`GET /api/briefings/:id`、
  `PUT /api/briefings/:id`（保存内容/备注，**保留**既有许可）、
  `POST /api/permissions`（许可唯一写入口 `{sourceId, paragraphId, allowed}`）、
  `PUT /api/announcement`（整单保存公告文档；源稿块只是指针）、
  `POST /api/announcement/reminders`（追加自写提醒）。
- 浏览器侧 `bulletin-api.js` 优先使用上述 API；若页面被纯静态服务器托管导致
  `/api` 不可用，会自动回退到 localStorage（键 `bulletin-reuse-store-v1`）中的
  同构状态与同一套过滤计算，页面功能保持可用。

### 内置对照场景（A / B 同文路况提示）

种子含两份本机简报：源稿 A（`id=A`）与源稿 B（`id=B`），各有一段**完全同文**的
路况提示（段落 id 均为 `tip-road`，初始均 `reuseAllowed=true`）。已发布的综合公告
依次引用 `A/tip-road`、`B/tip-road`，另有一条自写提醒。

交叠测试的不变量：在新版编辑台撤回 A 段许可，同时让一个更早打开的
`/announce.html` 旧标签保存一条新提醒（旧标签持有的公告文档可能仍含 A 引用）；
由于公开载荷在读取时按最新许可实时过滤、且内容保存不会改写许可，处理后
`/api/announcement` 与 `/notice.html` 的实际 DOM 都不再包含归属于 A 的段落，
B 的同文段落与新提醒仍在；`/brief.html?id=A` 与 `/desk.html` 中 A 的原版内容
仍可独立查看与保存。验证脚本按此流程覆盖了 dev、preview 与纯静态回退三种模式
（关缓存刷新后分别核对网络响应 JSON、`window.__PUBLIC_ANNOUNCEMENT_DATA__`、
内嵌 `#announcement-data` JSON 与渲染 DOM 的 A/B 标记）。

