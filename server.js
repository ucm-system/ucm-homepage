const express = require('express');
const fs = require('fs').promises;
const path = require('path');
const cors = require('cors');
const multer = require('multer');

const app = express();
const PORT = process.env.PORT || 3000;
const CONFIG_DIR = process.env.CONFIG_DIR || path.join(__dirname, 'data');
const CONFIG_PATH = path.join(CONFIG_DIR, 'resources.json');
const ICONS_DIR = path.join(CONFIG_DIR, 'icons');

// 支持的图标格式：SVG 与常见位图
const ICON_MIME_EXT = {
  'image/svg+xml': '.svg',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
  'image/avif': '.avif'
};
const ICON_EXTENSIONS = ['.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.avif'];
const ICON_MAX_BYTES = 256 * 1024; // 256KB

function iconExtension(file) {
  const byMime = ICON_MIME_EXT[file.mimetype];
  if (byMime) return byMime;
  const ext = path.extname(file.originalname || '').toLowerCase();
  return ICON_EXTENSIONS.includes(ext) ? ext : null;
}

// 文件上传配置
const storage = multer.diskStorage({
  destination: async (req, file, cb) => {
    try {
      await fs.mkdir(ICONS_DIR, { recursive: true });
      cb(null, ICONS_DIR);
    } catch (err) {
      cb(err);
    }
  },
  filename: (req, file, cb) => {
    const resourceId = req.params.id || 'new';
    const ext = iconExtension(file);
    if (!ext) return cb(new Error('不支持的图标格式'));
    cb(null, `custom-${resourceId}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: ICON_MAX_BYTES },
  fileFilter: (req, file, cb) => {
    if (iconExtension(file)) {
      cb(null, true);
    } else {
      cb(new Error('仅支持 SVG / PNG / JPG / GIF / WebP / ICO / AVIF 格式'), false);
    }
  }
});

// 中间件
app.use(cors());
app.use(express.json());

// 静态文件托管
app.use(express.static('src', {
  maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0,
  etag: true,
  lastModified: true,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
    res.setHeader('Vary', 'Accept-Encoding');
  }
}));

// 托管自定义图标目录（用户上传的图标）
app.use('/api/icons', express.static(ICONS_DIR, {
  maxAge: '7d',
  etag: true,
  lastModified: true
}));

// 托管服务图标目录（预置图标，放入 data/icons/services）
app.use('/icons', express.static(path.join(CONFIG_DIR, 'icons'), {
  maxAge: '7d',
  etag: true,
  lastModified: true
}));

// 确保图标目录存在
async function ensureIconsDir() {
  try {
    await fs.mkdir(path.join(CONFIG_DIR, 'icons', 'services'), { recursive: true });
    await fs.mkdir(ICONS_DIR, { recursive: true });
  } catch (err) {
    // 目录已存在
  }
}

// 初始化时确保目录存在
ensureIconsDir();

// 确保配置目录存在
async function ensureConfigDir() {
  try {
    await fs.access(CONFIG_DIR);
  } catch {
    await fs.mkdir(CONFIG_DIR, { recursive: true });
  }
}

// ========================================
// 内存缓存：避免每次请求都读磁盘
// ========================================
let resourceCache = null;
let cacheMtime = null;

// 首次启动时没有数据文件：用仓库内的脱敏示例初始化
// （data/resources.example.json 不含任何内网地址与凭据，可安全公开）
async function defaultResources() {
  try {
    const raw = await fs.readFile(path.join(__dirname, 'data', 'resources.example.json'), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.resources)) return parsed;
  } catch (error) {
    console.warn('未找到 data/resources.example.json，使用空数据初始化');
  }
  return {
    teamInfo: {
      name: 'UCM Team',
      tagline: 'Unified Cache Management',
      description: '快速访问团队资源'
    },
    resources: []
  };
}

async function readResources() {
  try {
    await ensureConfigDir();
    const stat = await fs.stat(CONFIG_PATH);
    // 仅在文件修改时重新读取
    if (resourceCache && cacheMtime && stat.mtimeMs <= cacheMtime) {
      return resourceCache;
    }
    const data = await fs.readFile(CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(data);
    resourceCache = parsed;
    cacheMtime = stat.mtimeMs;
    return parsed;
  } catch (error) {
    if (resourceCache) return resourceCache;
    const defaults = await defaultResources();
    await writeResources(defaults);
    return defaults;
  }
}

// 分类能力已移除：写入时不再保留 category 字段
function sanitize(data) {
  if (!data || !Array.isArray(data.resources)) return data;
  data.resources = data.resources.map(function (resource) {
    var clean = Object.assign({}, resource);
    delete clean.category;
    return clean;
  });
  return data;
}

// 写入资源配置并更新缓存
async function writeResources(data) {
  await ensureConfigDir();
  data = sanitize(data);
  await fs.writeFile(CONFIG_PATH, JSON.stringify(data, null, 2), 'utf8');
  resourceCache = data;
  cacheMtime = Date.now();
}

// API 路由

// 获取所有资源
app.get('/api/resources', async (req, res) => {
  try {
    const data = await readResources();
    data.resources.sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999));
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: '读取资源配置失败' });
  }
});

// 批量保存顺序（必须在 /api/resources/:id 之前注册）
app.put('/api/resources/reorder', async (req, res) => {
  try {
    const ids = req.body && Array.isArray(req.body.ids) ? req.body.ids.map(Number) : null;
    if (!ids || !ids.length) return res.status(400).json({ error: '缺少 ids' });

    const data = await readResources();
    const pool = new Map(data.resources.map(r => [r.id, r]));
    const ordered = [];
    ids.forEach(id => {
      const resource = pool.get(id);
      if (resource) {
        ordered.push(resource);
        pool.delete(id);
      }
    });
    // 未出现在 ids 中的资源保持原有相对顺序，排在后面
    data.resources.forEach(r => {
      if (pool.has(r.id)) ordered.push(r);
    });
    ordered.forEach((r, index) => { r.order = index; });
    data.resources = ordered;

    await writeResources(data);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: '保存顺序失败' });
  }
});

// 可用的服务图标列表（表单输入辅助，返回带扩展名的文件名）
app.get('/api/service-icons', async (req, res) => {
  try {
    const files = await fs.readdir(path.join(CONFIG_DIR, 'icons', 'services'));
    const services = files
      .filter(name => ICON_EXTENSIONS.includes(path.extname(name).toLowerCase()))
      .sort((a, b) => a.localeCompare(b));
    res.json({ services });
  } catch (error) {
    res.json({ services: [] });
  }
});

// 添加资源
app.post('/api/resources', async (req, res) => {
  try {
    const data = await readResources();
    const newId = Math.max(...data.resources.map(r => r.id), 0) + 1;
    const maxOrder = data.resources.reduce((max, r) => Math.max(max, r.order == null ? -1 : r.order), -1);
    const newResource = { ...req.body, id: newId, order: maxOrder + 1 };
    data.resources.push(newResource);
    await writeResources(data);
    res.json(newResource);
  } catch (error) {
    res.status(500).json({ error: '添加资源失败' });
  }
});

// 更新资源
app.put('/api/resources/:id', async (req, res) => {
  try {
    const data = await readResources();
    const index = data.resources.findIndex(r => r.id === parseInt(req.params.id));
    if (index === -1) return res.status(404).json({ error: '资源不存在' });
    data.resources[index] = { ...data.resources[index], ...req.body, id: parseInt(req.params.id) };
    await writeResources(data);
    res.json(data.resources[index]);
  } catch (error) {
    res.status(500).json({ error: '更新资源失败' });
  }
});

// 删除资源
app.delete('/api/resources/:id', async (req, res) => {
  try {
    const data = await readResources();
    const index = data.resources.findIndex(r => r.id === parseInt(req.params.id));
    if (index === -1) return res.status(404).json({ error: '资源不存在' });

    const [removed] = data.resources.splice(index, 1);
    await writeResources(data);

    // 顺手清掉该资源上传的自定义图标，避免残留文件
    if (removed && removed.iconType === 'custom' && removed.icon) {
      try {
        await fs.unlink(path.join(ICONS_DIR, path.basename(removed.icon)));
      } catch (err) {
        // 文件可能不存在，忽略
      }
    }

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: '删除资源失败' });
  }
});

// ========================================
// 收藏 API
// ========================================

// 获取收藏列表
app.get('/api/starred', async (req, res) => {
  try {
    const data = await readResources();
    const starred = data.resources.filter(r => r.starred === true);
    res.json({ resources: starred });
  } catch (error) {
    res.status(500).json({ error: '获取收藏列表失败' });
  }
});

// 收藏资源
app.post('/api/resources/:id/star', async (req, res) => {
  try {
    const data = await readResources();
    const resource = data.resources.find(r => r.id === parseInt(req.params.id));
    if (!resource) return res.status(404).json({ error: '资源不存在' });
    resource.starred = true;
    await writeResources(data);
    res.json(resource);
  } catch (error) {
    res.status(500).json({ error: '收藏失败' });
  }
});

// 取消收藏
app.delete('/api/resources/:id/star', async (req, res) => {
  try {
    const data = await readResources();
    const resource = data.resources.find(r => r.id === parseInt(req.params.id));
    if (!resource) return res.status(404).json({ error: '资源不存在' });
    resource.starred = false;
    await writeResources(data);
    res.json(resource);
  } catch (error) {
    res.status(500).json({ error: '取消收藏失败' });
  }
});

// ========================================
// 图标上传 API
// ========================================

// 上传自定义图标
app.post('/api/resources/:id/icon', upload.single('icon'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: '未上传文件' });

    const data = await readResources();
    const resource = data.resources.find(r => r.id === parseInt(req.params.id));
    if (!resource) return res.status(404).json({ error: '资源不存在' });

    const icon = req.file.filename;
    // 换了格式时清掉旧文件，避免残留
    if (resource.iconType === 'custom' && resource.icon && resource.icon !== icon) {
      try {
        await fs.unlink(path.join(ICONS_DIR, path.basename(resource.icon)));
      } catch (err) {
        // 旧文件可能不存在，忽略
      }
    }

    // 更新资源图标信息
    resource.iconType = 'custom';
    resource.icon = icon;
    await writeResources(data);

    res.json({
      success: true,
      icon: resource.icon,
      path: `/api/icons/${resource.icon}`
    });
  } catch (error) {
    res.status(500).json({ error: '上传图标失败' });
  }
});

// 删除自定义图标
app.delete('/api/resources/:id/icon', async (req, res) => {
  try {
    const data = await readResources();
    const resource = data.resources.find(r => r.id === parseInt(req.params.id));
    if (!resource) return res.status(404).json({ error: '资源不存在' });

    // 删除图标文件
    if (resource.iconType === 'custom' && resource.icon) {
      const iconPath = path.join(ICONS_DIR, path.basename(resource.icon));
      try {
        await fs.unlink(iconPath);
      } catch (err) {
        // 文件可能不存在，忽略
      }
    }

    // 重置为默认图标
    resource.iconType = 'emoji';
    resource.icon = resource.emoji || '🔗';
    await writeResources(data);

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: '删除图标失败' });
  }
});

// 导出配置
app.get('/api/resources/export', async (req, res) => {
  try {
    const data = await readResources();
    const config = `// 团队资源配置文件\n// 自动生成于 ${new Date().toLocaleString('zh-CN')}\n\nconst teamInfo = ${JSON.stringify(data.teamInfo, null, 2)};\n\n// 资源链接配置\nconst resources = ${JSON.stringify(data.resources, null, 2)};\n`;
    res.setHeader('Content-Type', 'text/javascript');
    res.setHeader('Content-Disposition', 'attachment; filename=config.js');
    res.send(config);
  } catch (error) {
    res.status(500).json({ error: '导出配置失败' });
  }
});

// 健康检查
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// 上传出错（格式不支持、体积超限等）统一返回可读的错误信息
app.use((err, req, res, next) => {
  if (err) {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    const message = err.code === 'LIMIT_FILE_SIZE'
      ? `图标体积不能超过 ${Math.round(ICON_MAX_BYTES / 1024)}KB`
      : (err.message || '图标上传失败');
    return res.status(status).json({ error: message });
  }
  next();
});

app.listen(PORT, () => {
  console.log(`UCM Homepage 服务器运行在 http://localhost:${PORT}`);
  console.log(`配置目录: ${CONFIG_DIR}`);
  console.log(`配置文件: ${CONFIG_PATH}`);
});
