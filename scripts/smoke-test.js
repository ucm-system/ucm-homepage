#!/usr/bin/env node
/**
 * 冒烟测试（门禁用）：在临时数据目录里启动真实服务，
 * 校验静态资源、REST API、收藏、排序、图标上传等关键链路。
 *
 * 用法：npm run test:smoke
 */
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ucm-homepage-smoke-'));

// 向系统申请一个空闲端口，避免与本机其他服务冲突
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

// 模拟挂载的数据卷：图标属于运行时数据（仓库不入库），本地有才拷进去
const ICONS_DIR = path.join(ROOT, 'data', 'icons', 'services');
const HAS_ICONS = fs.existsSync(ICONS_DIR) && fs.readdirSync(ICONS_DIR).some(name => name.endsWith('.svg'));
if (HAS_ICONS) {
  fs.cpSync(ICONS_DIR, path.join(CONFIG_DIR, 'icons', 'services'), { recursive: true });
}

const failures = [];
let checks = 0;
let BASE = '';

function check(name, condition, detail) {
  checks++;
  if (condition) {
    console.log(`  ✓ ${name}`);
  } else {
    failures.push(`${name}${detail ? ' — ' + detail : ''}`);
    console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`);
  }
}

async function get(pathname) {
  const response = await fetch(BASE + pathname);
  const contentType = response.headers.get('content-type') || '';
  const body = contentType.includes('application/json') ? await response.json() : await response.text();
  return { status: response.status, body, headers: response.headers };
}

async function send(method, pathname, payload) {
  const response = await fetch(BASE + pathname, {
    method,
    headers: payload ? { 'Content-Type': 'application/json' } : undefined,
    body: payload ? JSON.stringify(payload) : undefined
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : {} };
}

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch(BASE + '/health');
      if (response.ok) return true;
    } catch (error) { /* 还没起来 */ }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  return false;
}

async function main() {
  const PORT = await freePort();
  BASE = `http://127.0.0.1:${PORT}`;
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { PORT: String(PORT), CONFIG_DIR }),
    stdio: 'pipe'
  });
  let serverLog = '';
  child.stdout.on('data', chunk => { serverLog += chunk; });
  child.stderr.on('data', chunk => { serverLog += chunk; });

  try {
    console.log(`启动服务（PORT=${PORT}, CONFIG_DIR=${CONFIG_DIR}）`);
    if (!await waitForServer()) {
      console.error('服务未能在 10 秒内就绪\n' + serverLog);
      process.exitCode = 1;
      return;
    }

    console.log('\n静态资源');
    const health = await get('/health');
    check('GET /health', health.status === 200 && health.body.status === 'ok');
    const index = await get('/');
    check('GET / 返回页面', index.status === 200 && index.body.includes('liquid-glass.js'));
    const scene = index.body.match(/<object\b[^>]*\bdata="(scene\.svg(?:\?[^"]*)?)"/);
    check('首页嵌入 KV 动画', !!scene);
    if (scene) {
      const svg = await get('/' + scene[1]);
      check('首页 KV 动画每 12.5 秒自动循环，打印时暂停',
        svg.status === 200 && svg.headers.get('content-type')?.includes('image/svg+xml') &&
        svg.body.includes('@keyframes') && svg.body.includes('animation-duration: 12.5s') &&
        svg.body.includes('animation-iteration-count: infinite') &&
        /@media print\s*\{[^}]*animation-play-state:\s*paused/.test(svg.body) &&
        !svg.body.includes('prefers-reduced-motion'));
    }
    for (const asset of ['/styles.css', '/liquid-glass.js', '/UCM.png']) {
      const response = await get(asset);
      check(`GET ${asset}`, response.status === 200);
    }

    console.log('\n数据接口');
    const list = await get('/api/resources');
    const resources = list.body.resources || [];
    check('GET /api/resources 返回资源', list.status === 200 && resources.length > 0);
    check('资源不含 category 字段', resources.every(r => !('category' in r)));
    check('包含 teamInfo', !!list.body.teamInfo);
    const icons = await get('/api/service-icons');
    check('GET /api/service-icons', icons.status === 200 && Array.isArray(icons.body.services));
    if (HAS_ICONS) {
      check('图标列表包含 github.svg', (icons.body.services || []).includes('github.svg'));
      const icon = await get('/icons/services/github.svg');
      check('GET /icons/services/github.svg', icon.status === 200);
    } else {
      console.log('  - 本地没有 data/icons/services，跳过图标检查（图标不入库，属运行时数据）');
    }
    const exported = await get('/api/resources/export');
    check('GET /api/resources/export', exported.status === 200 && /attachment/.test(exported.headers.get('content-disposition') || ''));

    console.log('\n增删改查');
    const created = await send('POST', '/api/resources', {
      name: 'Smoke 测试资源',
      url: 'https://example.com/smoke',
      description: '冒烟测试创建，稍后删除',
      iconType: 'emoji',
      icon: '🧪',
      emoji: '🧪'
    });
    const id = created.body.id;
    check('POST /api/resources', created.status === 200 && !!id, JSON.stringify(created.body));
    check('新资源带 order（排在末尾）', created.body.order === resources.length, 'order=' + created.body.order);

    const updated = await send('PUT', `/api/resources/${id}`, { name: 'Smoke 测试资源（已改名）' });
    check('PUT /api/resources/:id', updated.status === 200 && updated.body.name === 'Smoke 测试资源（已改名）');

    const starred = await send('POST', `/api/resources/${id}/star`);
    check('POST /api/resources/:id/star', starred.status === 200 && starred.body.starred === true);
    const unstarred = await send('DELETE', `/api/resources/${id}/star`);
    check('DELETE /api/resources/:id/star', unstarred.status === 200 && unstarred.body.starred === false);

    console.log('\n图标上传');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="3"/></svg>';
    const form = new FormData();
    form.append('icon', new Blob([svg], { type: 'image/svg+xml' }), 'icon.svg');
    const upload = await fetch(`${BASE}/api/resources/${id}/icon`, { method: 'POST', body: form });
    const uploadBody = await upload.json();
    check('POST /api/resources/:id/icon（SVG）', upload.status === 200 && uploadBody.success === true);
    check('SVG 图标文件名带 .svg', /\.svg$/.test(uploadBody.icon || ''), uploadBody.icon);
    const uploaded = await get(`/api/icons/${uploadBody.icon}`);
    check('GET /api/icons/:file', uploaded.status === 200);

    // 位图：1x1 PNG，换格式后旧文件应被清掉
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const pngForm = new FormData();
    pngForm.append('icon', new Blob([png], { type: 'image/png' }), 'icon.png');
    const pngUpload = await fetch(`${BASE}/api/resources/${id}/icon`, { method: 'POST', body: pngForm });
    const pngBody = await pngUpload.json();
    check('POST /api/resources/:id/icon（PNG）', pngUpload.status === 200 && pngBody.success === true);
    check('PNG 图标文件名带 .png', /\.png$/.test(pngBody.icon || ''), pngBody.icon);
    const pngFile = await get(`/api/icons/${pngBody.icon}`);
    check('GET /api/icons/:file（PNG）', pngFile.status === 200);
    const oldSvg = await get(`/api/icons/${uploadBody.icon}`);
    check('换格式后旧 SVG 已清理', oldSvg.status === 404, 'HTTP ' + oldSvg.status);

    // 不支持的格式应被拒绝
    const badForm = new FormData();
    badForm.append('icon', new Blob(['hello'], { type: 'text/plain' }), 'note.txt');
    const badUpload = await fetch(`${BASE}/api/resources/${id}/icon`, { method: 'POST', body: badForm });
    const badBody = await badUpload.json();
    check('拒绝不支持的格式', badUpload.status === 400 && !!badBody.error, JSON.stringify(badBody));

    console.log('\n排序与删除');
    const ids = resources.map(r => r.id).concat([id]).reverse();
    const reordered = await send('PUT', '/api/resources/reorder', { ids });
    check('PUT /api/resources/reorder', reordered.status === 200 && reordered.body.success === true);
    const afterReorder = await get('/api/resources');
    check('排序已持久化', afterReorder.body.resources[0].id === id, JSON.stringify(afterReorder.body.resources.map(r => r.id)));

    const removed = await send('DELETE', `/api/resources/${id}`);
    check('DELETE /api/resources/:id', removed.status === 200 && removed.body.success === true);
    const afterDelete = await get('/api/resources');
    check('删除后列表不含该资源', !afterDelete.body.resources.some(r => r.id === id));
    const orphan = await get(`/api/icons/${pngBody.icon}`);
    check('删除资源后自定义图标文件已清理', orphan.status === 404, 'HTTP ' + orphan.status);
  } catch (error) {
    failures.push('测试过程异常：' + error.message);
    console.error(error);
  } finally {
    child.kill();
    fs.rmSync(CONFIG_DIR, { recursive: true, force: true });
  }

  console.log(`\n${checks - failures.length}/${checks} 项通过`);
  if (failures.length) {
    console.error('失败项：\n  - ' + failures.join('\n  - '));
    process.exitCode = 1;
  }
}

main();
