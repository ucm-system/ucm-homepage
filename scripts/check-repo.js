#!/usr/bin/env node
/**
 * 仓库卫生检查（门禁用）：公开仓库不得提交真实资源数据、图标、内网地址与凭据。
 *
 * 规则：
 *   1. 真实数据（data/resources.json）、图标（data/icons/）与渲染后的 K8s 清单不得入库；
 *   2. 被跟踪的文件中不得出现内网域名与已知凭据。
 *
 * 用法：npm run check:repo
 */
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');

const INTERNAL_HOST = /(?:dev|onebox)\.huawei\.com/i;
const CREDENTIAL_MARKERS = [/Harbor12345/, /huawei@123/, /网关令牌/];
const FORBIDDEN_PATHS = [
  /^data\/resources\.json$/,
  /^data\/resources\.json\.bak$/,
  /^data\/icons\//,            // 图标属于运行时数据
  /^k8s\/all-in-one\.yaml$/    // 只提交示例清单
];
const EXEMPT = [/^\.github\//, /^scripts\/check-repo\.js$/];

let tracked;
try {
  tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
} catch (error) {
  console.error('无法读取 git 跟踪文件列表（需要在 git 仓库内运行）：' + error.message);
  process.exit(1);
}

const problems = [];

tracked.forEach(file => {
  FORBIDDEN_PATHS.forEach(pattern => {
    if (pattern.test(file)) problems.push(`${file}：真实数据 / 图标 / 渲染清单不应入库`);
  });

  if (EXEMPT.some(pattern => pattern.test(file))) return;

  let content;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return; // 二进制或无法读取的文件跳过
  }
  if (content.includes('\u0000')) return; // 二进制

  const lines = content.split('\n');
  lines.forEach((line, index) => {
    if (INTERNAL_HOST.test(line)) problems.push(`${file}:${index + 1}：出现内网域名`);
    CREDENTIAL_MARKERS.forEach(marker => {
      if (marker.test(line)) problems.push(`${file}:${index + 1}：疑似凭据（${marker.source}）`);
    });
  });
});

if (problems.length) {
  console.error('仓库卫生检查未通过：');
  problems.forEach(problem => console.error('  - ' + problem));
  process.exit(1);
}

console.log(`仓库卫生检查通过（已扫描 ${tracked.length} 个跟踪文件）`);
