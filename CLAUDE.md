# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概述

UCM (Unified Cache Management) 团队资源导航主页。采用 StyleKit「液态玻璃」设计风格，统一镜像架构部署。

**核心特性：**
- **导航式布局**：悬浮玻璃底栏（导航 + 搜索）→ 场景区（收藏 / 全部切换）→ 实色卡片网格
- **深色/浅色主题**：支持一键切换，偏好自动保存到 localStorage
- **实时搜索**：支持按名称、描述、URL 搜索，快捷键 `/` 或 `Ctrl/Cmd + K` 聚焦
- **收藏 / 全部**：仅保留两个范围切换（分类能力已移除），卡片上可直接收藏
- **模态框管理**：资源增删改查通过模态框操作，体验更流畅
- **服务器端持久化**：所有修改保存到 `data/resources.json`，多用户实时共享
- **拖拽排序**：编辑模式下支持卡片拖拽排序，或聚焦卡片后按 `Alt + ←/→`
- **Emoji 图标**：简洁直观的资源图标系统

## 项目结构

```
HomePage/
├── src/
│   ├── index.html          # 主页面（HTML + 全部 JS 逻辑）
│   ├── styles.css          # 液态玻璃设计系统（令牌 + 组件 + 降级外观）
│   ├── liquid-glass.js     # 背景折射渲染器（SVG 位移滤镜，Chromium 专用）
│   ├── scene.svg           # 场景背景：等高线 + 网格（供玻璃折射）
│   └── UCM.png             # Logo
├── k8s/
│   ├── all-in-one.example.yaml # K8s 清单示例（占位符，入库）
│   └── deploy.sh           # 渲染 k8s/all-in-one.yaml（不入库）并部署
├── scripts/
│   ├── smoke-test.js       # 冒烟测试（门禁用，临时数据目录起真实服务）
│   └── check-repo.js       # 仓库卫生检查（真实数据 / 图标 / 渲染清单 / 内网地址 / 凭据不得入库）
├── .github/workflows/      # ci.yml（门禁）、release.yml（发版打镜像）、pages.yml（静态部署）
├── server.js               # Express.js 后端（REST API + 静态文件托管）
├── package.json            # 依赖配置
├── Dockerfile              # 统一镜像（前端 + 后端）
├── docker-compose.yml      # Docker Compose 配置
├── .dockerignore           # Docker 构建忽略规则（真实数据与图标不进镜像）
├── start.sh / start.bat    # 本地开发脚本
├── build.sh                # Docker 构建部署脚本
├── data/                   # 数据持久化目录（整体不入库）
│   ├── resources.example.json  # 脱敏示例（入库，首次启动时用于初始化）
│   ├── resources.json          # 真实数据（不入库，运行时生成）
│   └── icons/services/         # 服务图标（不入库，由数据卷提供）
├── CLAUDE.md               # 本文件
└── README.md               # 项目文档
```

## 开发工作流

### 本地开发

```bash
npm install
npm start
# 访问 http://localhost:3000
# 或使用 npm run dev（热重载）

# 门禁（本地与 CI 相同）
npm run check:repo   # 仓库卫生检查
npm run test:smoke   # 冒烟测试
```

### 资源管理方式

1. **页面可视化管理**：点击导航栏右侧编辑按钮 -> 模态框中操作
2. **API 调用**：POST/PUT/DELETE `/api/resources`
3. **直接编辑文件**：修改 `data/resources.json` 后重启

### 数据与仓库约定（重要）

- 仓库为**公开仓库**（`ucm-system/ucm-homepage`）：`data/resources.json`、`data/icons/`（含上传图标）与渲染后的 `k8s/all-in-one.yaml` **不得入库**；仓库只提交脱敏示例 `data/resources.example.json` 与 `k8s/all-in-one.example.yaml`。
- 镜像同理：`.dockerignore` 只放行示例文件；图标由部署时的数据卷提供，缺失时卡片回退到 Emoji。
- 改动涉及数据、图标或 K8s 清单时，务必跑一次 `npm run check:repo`。

### K8s 部署

```bash
# 由示例清单渲染 k8s/all-in-one.yaml（不入库）并部署
cd k8s && ./deploy.sh --image ghcr.io/ucm-system/ucm-homepage --tag 1.0.0 \
                       --host homepage.example.com --data /data/ucm-homepage

# 删除部署
cd k8s && ./deploy.sh --delete
```

## 资源数据结构

```javascript
{
  id: 1,
  order: 0,
  name: "Grafana",
  description: "开源监控和可视化平台",
  iconType: "service",   // emoji | service | custom
  icon: "grafana",       // service：图标名（按 .svg 兜底）或带扩展名的文件名，如 logo.png
  emoji: "📊",
  url: "https://...",
  starred: true
}
```

> 分类（`category`）能力已移除：写入时服务端会丢弃该字段，存量数据中的 `category` 已清除。
>
> 服务端不再内置默认数据：没有 `data/resources.json` 时用 `data/resources.example.json` 初始化。

> 图标格式：预置服务图标与自定义上传均支持 SVG / PNG / JPG / GIF / WebP / ICO / AVIF。
> 上传文件保存在 `data/icons/custom-<id>.<扩展名>`（≤ 256KB），换格式或删除资源时自动清理旧文件。

## 设计系统

**样式定义在 `src/styles.css` 的 `:root` CSS 变量中。** 规范来源：StyleKit `liquid-glass`。

- **字体**：系统字体栈（`--font-sans`），字重 400 / 500 / 600
- **颜色**：纸面 `#F3F2ED`、墨色 `#202929`、场景 `#25414A`、薄雾 `#E4EFEB`、高光 `#FFFFFF`、焦点 `#557B79`
- **表面**：清透玻璃 `rgba(255,255,255,.12)`、着色玻璃 `rgba(239,245,242,.86)`、实色内容 `#FCFCFA`
- **圆角**：按钮/导航/搜索/分段控件 `999px`、卡片 `24px`、菜单与面板 `28px`
- **版式**：最大宽度 `1120px`、区块间距 `88px`、卡片内边距 `24px`、元素间距 `16px`
- **动效**：按下 `110ms` 压缩到 0.96，松开 `420ms` 弹性回弹；尊重 `prefers-reduced-motion` / `prefers-reduced-transparency`
- **玻璃只用于悬浮控件**：卡片与正文保持实色；底栏滚出场景后切换为着色玻璃 + 墨色标签

## 核心文件说明

### `server.js` - Express.js 后端

- 静态文件托管 `express.static('src')`
- REST API：`GET/POST/PUT/DELETE /api/resources`
- JSON 文件持久化到 `data/resources.json`（写入时丢弃 `category`）
- 健康检查 `GET /health`
- 配置导出 `GET /api/resources/export`

### `src/index.html` - 前端主页面

- 页面结构：悬浮玻璃底栏 → 场景区（标题 + 收藏/全部分段控件）→ 资源网格 → Footer
- 管理面板使用实色模态面板（`modal-sheet`），确认与提示使用着色玻璃
- 搜索支持 `/`、`Ctrl/Cmd + K` 聚焦，`Escape` 清空；模态框内 `Tab` 焦点环绕
- 加载骨架屏、空状态、错误状态（可重试）均已补齐

### `src/liquid-glass.js` - 折射渲染器

- 按控件尺寸生成位移贴图（圆角矩形距离场 + Snell 折射，n = 1.5），以 `backdrop-filter: url(#filter)` 渲染
- 仅 Chromium 启用实时折射；其他环境降级为磨砂（`data-glass="frosted"`），减少透明度时为 `off`
- `LiquidGlass.setEnabled(false)` 可在同一位置对比清透 / 磨砂效果

### `k8s/all-in-one.example.yaml` - K8s 清单示例

- 包含 Namespace、Deployment、Service、Ingress
- 镜像、Ingress 域名、数据 hostPath 用 `__IMAGE__` / `__INGRESS_HOST__` / `__DATA_PATH__` 占位
- `k8s/deploy.sh` 按参数渲染出 `k8s/all-in-one.yaml`（不入库）后 `kubectl apply`；该文件已存在时直接使用
- 数据卷里需要 `resources.json` 与 `icons/services/`，图标缺失时前端回退到 Emoji
- 健康检查：livenessProbe + readinessProbe
- 资源限制：128-256Mi 内存，50-200m CPU

### `Dockerfile` - 统一镜像

- 基于 `node:18-alpine`
- 构建时安装依赖（`npm ci --production`）
- 健康检查使用 `curl`
- 自动设置时区为 `Asia/Shanghai`

## API 端点

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/resources` | 获取所有资源 |
| POST | `/api/resources` | 添加资源 |
| PUT | `/api/resources/reorder` | 批量保存顺序（body: `{ ids: [...] }`） |
| PUT | `/api/resources/:id` | 更新资源 |
| DELETE | `/api/resources/:id` | 删除资源 |
| POST/DELETE | `/api/resources/:id/star` | 收藏 / 取消收藏 |
| POST/DELETE | `/api/resources/:id/icon` | 上传 / 删除自定义图标（SVG / PNG / JPG / GIF / WebP / ICO / AVIF） |
| GET | `/api/service-icons` | 可用的服务图标文件名列表（带扩展名） |
| GET | `/api/resources/export` | 导出 config.js |
| GET | `/health` | 健康检查 |

## CI / CD

| 工作流 | 触发 | 内容 |
|--------|------|------|
| `.github/workflows/ci.yml` | push 到 `main`、PR、手动 | `node --check` → `npm run check:repo` → `npm run test:smoke` → `docker build` |
| `.github/workflows/release.yml` | `v*` 标签 | 构建并推送 `ghcr.io/ucm-system/ucm-homepage`，创建 GitHub Release |
| `.github/workflows/pages.yml` | `main` 上前端/示例数据变更 | 组装 `dist/`（含 `resources.json` 与图标）并部署 GitHub Pages |

- Pages 上没有后端：构建时注入 `<meta name="ucm-static-data" content="./resources.json">`，页面回退到示例数据并进入静态预览模式（隐藏管理入口与收藏按钮）。
- 修改前端或数据后，Pages 会自动重新部署；发布镜像只需推送 `v*` 标签。

## 常见任务

### 添加新资源
点击底栏右侧管理按钮 → 填写表单 → 提交。或通过 API POST。

### 修改主题颜色
编辑 `src/styles.css` 中 `:root` 和 `[data-theme="dark"]` 的 CSS 变量。

### 修改 K8s 域名 / 镜像地址
改 `k8s/all-in-one.example.yaml` 的占位符默认值，或部署时传 `--host` / `--image` / `--tag` / `--data`。

### 备份数据
```bash
# Docker
cp data/resources.json data/resources.json.backup

# K8s（从宿主机）
cp /data/ucm-homepage/resources.json backup.json

# 通过 API
curl http://localhost:3000/api/resources/export -o config.js
```
