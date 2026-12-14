# UCM HomePage

UCM 团队资源导航主页：悬浮玻璃底栏 + 搜索 + 收藏/全部切换 + 资源卡片网格。
前端为无构建步骤的静态页面，后端是一个极薄的 Express 服务，负责把修改持久化到 JSON 文件并提供 REST API。

界面采用 [StyleKit 液态玻璃](https://www.stylekit.top/zh/styles/liquid-glass) 风格。主导航与收藏切换悬浮在海绿色流线上，首屏动画演示 KV 缓存在显存、主机内存与 SSD 间的传输。资源卡片与正文保留实色底面。

## 功能

- **收藏 / 全部** 两个范围切换（默认收藏），卡片上可直接收藏
- **实时搜索**：名称、描述、地址匹配，关键词高亮，`/` 或 `Ctrl/Cmd + K` 聚焦
- **资源管理**：模态面板内增删改查、收藏、导出配置
- **排序**：编辑模式下拖拽卡片，或聚焦卡片后按 `Alt + ←/→`
- **深浅色主题**：偏好保存到 localStorage
- **图标**：Emoji、预置服务图标、自定义上传；格式支持 SVG / PNG / JPG / GIF / WebP / ICO / AVIF（上传单文件 ≤ 256KB）
- **液态玻璃**：Chromium 下为真实的背景折射，其他浏览器自动降级为磨砂
- **响应式**：桌面到 320px 窄屏均无横向溢出

## 快速开始

```bash
npm install
npm start          # http://localhost:3000
```

需要 Node.js ≥ 18。首次启动时没有数据文件，服务会用 `data/resources.example.json` 初始化。

## 数据与安全

- **真实数据不入库**：`data/resources.json`（内网地址、凭据）已在 `.gitignore` 中，仓库只提交脱敏示例 `data/resources.example.json`。
- **图标不入库**：`data/icons/`（预置服务图标与上传的自定义图标）属于运行时数据，由部署时的数据卷提供；缺失时卡片自动回退到 Emoji。
- **K8s 只提交示例**：`k8s/all-in-one.example.yaml` 用 `__IMAGE__` / `__INGRESS_HOST__` / `__DATA_PATH__` 占位，真实清单由 `k8s/deploy.sh` 渲染且不入库。
- **镜像不含真实数据**：`.dockerignore` 只放行示例文件，其余数据由卷挂载提供。
- **门禁会检查**：`npm run check:repo` 扫描被跟踪文件，出现真实数据、图标、渲染清单、内网域名或已知凭据即失败。

## 目录结构

```
src/                     前端（无构建步骤）
  index.html             页面结构 + 全部 JS 逻辑
  styles.css             液态玻璃设计系统（令牌 / 组件 / 降级外观）
  liquid-glass.js        背景折射渲染器（SVG 位移滤镜）
  scene.svg              首页 KV 缓存跨请求复用动画，每 12.5 秒自动循环
server.js                Express 后端（静态托管 + REST API + JSON 持久化）
data/                    运行时数据目录（整体不入库，除示例文件）
  resources.example.json 脱敏示例（入库）
  resources.json         真实数据（不入库，运行时生成）
  icons/services/        服务图标（不入库，放到数据卷即可）
scripts/                 冒烟测试、仓库卫生检查
k8s/
  all-in-one.example.yaml K8s 清单示例（占位符，入库）
  deploy.sh              渲染 k8s/all-in-one.yaml 并部署（渲染结果不入库）
.github/workflows/       CI / 发版 / Pages
```

## API

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/resources` | 获取全部资源 |
| POST | `/api/resources` | 添加资源 |
| PUT | `/api/resources/reorder` | 批量保存顺序（`{ "ids": [...] }`） |
| PUT | `/api/resources/:id` | 更新资源 |
| DELETE | `/api/resources/:id` | 删除资源 |
| POST / DELETE | `/api/resources/:id/star` | 收藏 / 取消收藏 |
| POST / DELETE | `/api/resources/:id/icon` | 上传 / 删除自定义图标（SVG / PNG / JPG / GIF / WebP / ICO / AVIF，≤ 256KB） |
| GET | `/api/service-icons` | 预置服务图标文件名列表（带扩展名） |
| GET | `/api/resources/export` | 导出 config.js |
| GET | `/health` | 健康检查 |

资源字段：`id`、`order`、`name`、`description`、`iconType`（`emoji` / `service` / `custom`）、`icon`、`emoji`、`url`、`starred`。

- `service` 类型的 `icon` 可写图标名（`github`，按 `.svg` 兜底）或带扩展名的文件名（`logo.png`）。
- 上传的自定义图标保存在 `data/icons/custom-<id>.<扩展名>`，换格式或删除资源时旧文件会被清理。

## 部署

### Docker

```bash
docker compose up -d      # 数据挂载到 ./data
# 或
./build.sh
```

### Kubernetes

仓库只提供示例清单，部署时由脚本按参数渲染：

```bash
cd k8s && ./deploy.sh \
  --image ghcr.io/ucm-system/ucm-homepage --tag 1.0.0 \
  --host homepage.example.com --data /data/ucm-homepage
```

- 渲染出的 `k8s/all-in-one.yaml` 不入库；若它已存在，脚本会直接使用它并忽略上述参数。
- `--build` 可在部署前本地构建并推送镜像；`--delete` 删除部署；`./deploy.sh --help` 查看全部参数。
- 数据卷（`--data`）里需要放 `resources.json` 与 `icons/services/`，没有图标时卡片回退到 Emoji。

### GitHub Container Registry

推送 `v*` 标签后由 Actions 构建并推送：

```bash
git tag v1.0.0 && git push origin v1.0.0
# → ghcr.io/ucm-system/ucm-homepage:1.0.0 / 1.0 / latest
```

## CI / CD

| 工作流 | 触发 | 内容 |
|--------|------|------|
| [CI](.github/workflows/ci.yml) | push 到 `main`、PR、手动 | 语法检查 → 仓库卫生检查 → 冒烟测试 → 镜像可构建性 |
| [Release](.github/workflows/release.yml) | `v*` 标签 | 构建并推送镜像到 GHCR，创建 GitHub Release |
| [Pages](.github/workflows/pages.yml) | `main` 上前端/示例数据变更 | 组装 `dist/` 并部署到 GitHub Pages（仓库无图标，卡片用 Emoji） |

Pages 上没有后端：构建时会注入 `<meta name="ucm-static-data">`，页面在接口不可用时回退到示例数据，并隐藏管理入口与收藏按钮（静态预览模式）。

本地运行门禁：

```bash
npm run check:repo
npm run test:smoke
```

## 设计系统

样式令牌定义在 `src/styles.css` 的 `:root` 与 `[data-theme="dark"]` 中：

- 颜色：纸面 `#F3F2ED`、墨色 `#202929`、场景 `#25414A`、薄雾 `#E4EFEB`、高光 `#FFFFFF`、焦点 `#557B79`
- 表面：清透玻璃 `rgba(16,44,49,.18)`、着色玻璃 `rgba(239,245,242,.86)`、实色内容 `#FCFCFA`
- 圆角：按钮/导航/搜索/分段控件 `999px`、卡片 `24px`、菜单与面板 `28px`
- 版式：最大宽度 `1120px`、区块间距 `88px`、卡片内边距 `24px`
- 控件按下时用 `110ms` 缩放至 0.96，松开后用 `420ms` 回弹。控件响应系统的“减少动态效果”和“减少透明度”设置。
- 首页缓存动画在开启“减少动态效果”时也会自动循环，打印时暂停。

## 许可

[MIT](LICENSE)
