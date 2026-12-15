/*!
 * liquid-glass.js — 液态玻璃折射渲染器
 *
 * 在支持 `backdrop-filter: url(#filter)` 的环境（目前仅 Chromium 系）中，
 * 为悬浮控件生成一张「位移贴图」并以 SVG 滤镜做真实的背景折射：
 *   1. 以解析的圆角矩形距离场求出每个像素到边缘的深度与法线；
 *   2. 把边缘带（8–24px）视为四分之一圆弧曲面，按 Snell 定律（n = 1.5）
 *      计算光线偏折，中心保持平坦、不位移；
 *   3. 位移量按控件尺寸封顶，可叠加极轻的色散（R/G/B 三个通道位移量略有差异）；
 *   4. 边缘一像素高光随指针位置移动。
 * 不支持的环境降级为磨砂（blur + 表面染色），由 CSS 负责。
 *
 * 光学思路参考（均为 MIT，保留署名）：
 *   - rdev/liquid-glass-react  https://github.com/rdev/liquid-glass-react/tree/ac48eab18d1f7f444ae30002d240cae29c863a21
 *   - 9und30/glassy-liquid     https://github.com/9und30/glassy-liquid/tree/2361eb1f03979703db988180028ccc6d5fc23fe5
 *   - shuding/liquid-glass     https://github.com/shuding/liquid-glass/tree/a2d2e847f793430e3409a52927af815a23f4d372
 */
(function (global) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var XLINK_NS = 'http://www.w3.org/1999/xlink';

  var IOR = 1.5;              // 玻璃折射率
  var MAX_DISPLACEMENT = 24;  // 位移上限（CSS px），再按控件尺寸收紧
  var MAX_BEZEL = 24;         // 曲面边带上限（CSS px）
  var MAP_SCALE = 2;          // 位移贴图相对 CSS px 的倍率（对齐高分屏）

  var uid = 0;
  var svgRoot = null;
  var registry = [];

  /* ----------------------------------------
     能力检测
     ---------------------------------------- */
  function isChromium() {
    var brands = navigator.userAgentData && navigator.userAgentData.brands;
    if (brands && brands.length) {
      return brands.some(function (b) { return /Chromium|Google Chrome|Microsoft Edge/i.test(b.brand); });
    }
    var ua = navigator.userAgent;
    return /Chrome\/|Chromium\/|Edg\//.test(ua) && !/Firefox\//.test(ua);
  }

  var transparencyQuery = null;
  try {
    transparencyQuery = global.matchMedia('(prefers-reduced-transparency: reduce)');
  } catch (e) { /* 忽略 */ }

  function reducedTransparency() {
    return !!(transparencyQuery && transparencyQuery.matches);
  }

  function detectRefraction() {
    if (!global.CSS || !CSS.supports) return false;
    if (!CSS.supports('backdrop-filter', 'url(#lg-probe)')) return false;
    if (!isChromium()) return false;
    return true;
  }

  var supported = detectRefraction();

  /* ----------------------------------------
     光学
     ---------------------------------------- */

  // e ∈ [0,1]：0 = 平坦中心，1 = 曲面最外缘。
  // 曲面法线与竖直方向夹角 φ 满足 sinφ = e，折射后偏折角为 φ - φ'。
  function deviation(e) {
    var s = e < 0 ? 0 : (e > 1 ? 1 : e);
    return Math.tan(Math.asin(s) - Math.asin(s / IOR));
  }

  var MAX_DEVIATION = deviation(1);

  /**
   * 生成位移贴图：R = x 方向位移，G = y 方向位移，128 为中性（不位移）。
   * 采样点向内偏移 —— 背景在玻璃边缘被向外推，中心保持平静。
   */
  function buildDisplacementMap(width, height, radius, bezel) {
    var w = Math.max(2, Math.round(width * MAP_SCALE));
    var h = Math.max(2, Math.round(height * MAP_SCALE));
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    var image = ctx.createImageData(w, h);
    var data = image.data;

    var hw = width / 2;
    var hh = height / 2;
    var r = Math.max(0, Math.min(radius, hw, hh));
    var band = Math.max(1, Math.min(bezel, hw, hh));

    for (var y = 0; y < h; y++) {
      var py = (y + 0.5) / MAP_SCALE - hh;
      var ay = Math.abs(py);
      var sy = py < 0 ? -1 : 1;
      for (var x = 0; x < w; x++) {
        var px = (x + 0.5) / MAP_SCALE - hw;
        var ax = Math.abs(px);
        var sx = px < 0 ? -1 : 1;
        var i = (y * w + x) * 4;

        // 圆角矩形距离场 + 解析法线
        var qx = ax - (hw - r);
        var qy = ay - (hh - r);
        var sd, nx, ny;
        if (qx > 0 && qy > 0) {
          var len = Math.sqrt(qx * qx + qy * qy) || 1;
          sd = len - r;
          nx = (qx / len) * sx;
          ny = (qy / len) * sy;
        } else if (qx > qy) {
          sd = qx - r;
          nx = sx;
          ny = 0;
        } else {
          sd = qy - r;
          nx = 0;
          ny = sy;
        }

        var depth = -sd;                      // > 0 表示在形状内部
        var m = 0;
        if (depth > 0 && depth < band) {
          m = deviation(1 - depth / band) / MAX_DEVIATION;
        }

        data[i] = Math.round(128 - 127 * m * nx);
        data[i + 1] = Math.round(128 - 127 * m * ny);
        data[i + 2] = 128;
        data[i + 3] = 255;
      }
    }

    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png');
  }

  /* ----------------------------------------
     SVG 滤镜
     ---------------------------------------- */
  function ensureSvgRoot() {
    if (svgRoot && svgRoot.isConnected) return svgRoot;
    svgRoot = document.createElementNS(SVG_NS, 'svg');
    svgRoot.setAttribute('aria-hidden', 'true');
    svgRoot.setAttribute('focusable', 'false');
    svgRoot.setAttribute('width', '0');
    svgRoot.setAttribute('height', '0');
    svgRoot.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    document.body.appendChild(svgRoot);
    return svgRoot;
  }

  function createFilter(id) {
    var root = ensureSvgRoot();
    var filter = document.createElementNS(SVG_NS, 'filter');
    filter.setAttribute('id', id);
    filter.setAttribute('x', '0');
    filter.setAttribute('y', '0');
    filter.setAttribute('width', '100%');
    filter.setAttribute('height', '100%');
    filter.setAttribute('filterUnits', 'objectBoundingBox');
    filter.setAttribute('primitiveUnits', 'userSpaceOnUse');
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    root.appendChild(filter);
    return filter;
  }

  function svgEl(name) {
    return document.createElementNS(SVG_NS, name);
  }

  function setHref(node, url) {
    node.setAttribute('href', url);
    node.setAttributeNS(XLINK_NS, 'xlink:href', url);
  }

  /* ----------------------------------------
     单个玻璃控件
     ---------------------------------------- */
  function GlassElement(el, options) {
    this.el = el;
    this.opts = Object.assign({
      radius: 999,          // 圆角（CSS px），999 = 胶囊
      bezel: 12,            // 曲面边带宽度
      strength: 1,          // 位移强度系数
      dispersion: 0,        // 色散量，0 = 关闭
      blur: 1.5,            // 折射路径上的轻微柔化
      saturate: 1.12,
      frostedBlur: 14,      // 降级磨砂
      frostedSaturate: 1.3
    }, options || {});

    this.id = 'lg-' + (++uid);
    this.mode = 'frosted';
    this.filter = null;
    this.mapUrl = '';
    this.width = 0;
    this.height = 0;

    var self = this;
    this.onPointerMove = function (e) {
      var rect = el.getBoundingClientRect();
      el.style.setProperty('--lg-x', (e.clientX - rect.left).toFixed(1) + 'px');
      el.style.setProperty('--lg-y', (e.clientY - rect.top).toFixed(1) + 'px');
    };
    this.onPointerLeave = function () {
      el.style.removeProperty('--lg-x');
      el.style.removeProperty('--lg-y');
    };

    if (global.ResizeObserver) {
      this.observer = new ResizeObserver(function () { self.measure(true); });
      this.observer.observe(el);
    } else {
      global.addEventListener('resize', function () { self.measure(true); });
    }
  }

  GlassElement.prototype.measure = function (force) {
    var w = this.el.offsetWidth;
    var h = this.el.offsetHeight;
    if (!w || !h) return false;
    if (!force && w === this.width && h === this.height) return false;
    this.width = w;
    this.height = h;
    this.bezel = Math.max(2, Math.min(this.opts.bezel, MAX_BEZEL, Math.min(w, h) / 2));
    this.maxDisplacement = Math.min(this.bezel * 0.6, MAX_DISPLACEMENT) * this.opts.strength;
    if (this.mode === 'refract') this.renderFilter();
    return true;
  };

  GlassElement.prototype.renderFilter = function () {
    if (!supported || reducedTransparency()) return;
    var w = this.width;
    var h = this.height;
    if (!w || !h) return;

    var radius = Math.min(this.opts.radius, w / 2, h / 2);
    this.mapUrl = buildDisplacementMap(w, h, radius, this.bezel);

    if (!this.filter) this.filter = createFilter(this.id);
    while (this.filter.firstChild) this.filter.removeChild(this.filter.firstChild);

    var map = svgEl('feImage');
    setHref(map, this.mapUrl);
    map.setAttribute('x', '0');
    map.setAttribute('y', '0');
    map.setAttribute('width', String(w));
    map.setAttribute('height', String(h));
    map.setAttribute('preserveAspectRatio', 'none');
    map.setAttribute('result', 'map');
    this.filter.appendChild(map);

    var scale = this.maxDisplacement * 2;   // feDisplacementMap: 位移 = scale × (通道值 - 0.5)
    var dispersion = this.opts.dispersion;

    if (dispersion > 0) {
      var channels = [
        { name: 'r', scale: scale * (1 - dispersion), matrix: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0' },
        { name: 'g', scale: scale, matrix: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0' },
        { name: 'b', scale: scale * (1 + dispersion), matrix: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0' }
      ];
      channels.forEach(function (ch) {
        var displace = svgEl('feDisplacementMap');
        displace.setAttribute('in', 'SourceGraphic');
        displace.setAttribute('in2', 'map');
        displace.setAttribute('scale', ch.scale.toFixed(2));
        displace.setAttribute('xChannelSelector', 'R');
        displace.setAttribute('yChannelSelector', 'G');
        displace.setAttribute('result', 'd-' + ch.name);
        this.filter.appendChild(displace);

        var isolate = svgEl('feColorMatrix');
        isolate.setAttribute('in', 'd-' + ch.name);
        isolate.setAttribute('type', 'matrix');
        isolate.setAttribute('values', ch.matrix);
        isolate.setAttribute('result', 'c-' + ch.name);
        this.filter.appendChild(isolate);
      }, this);

      var blendRG = svgEl('feBlend');
      blendRG.setAttribute('in', 'c-r');
      blendRG.setAttribute('in2', 'c-g');
      blendRG.setAttribute('mode', 'screen');
      blendRG.setAttribute('result', 'c-rg');
      this.filter.appendChild(blendRG);

      var blendRGB = svgEl('feBlend');
      blendRGB.setAttribute('in', 'c-rg');
      blendRGB.setAttribute('in2', 'c-b');
      blendRGB.setAttribute('mode', 'screen');
      this.filter.appendChild(blendRGB);
    } else {
      var single = svgEl('feDisplacementMap');
      single.setAttribute('in', 'SourceGraphic');
      single.setAttribute('in2', 'map');
      single.setAttribute('scale', scale.toFixed(2));
      single.setAttribute('xChannelSelector', 'R');
      single.setAttribute('yChannelSelector', 'G');
      this.filter.appendChild(single);
    }

    this.applyBackdrop();
  };

  GlassElement.prototype.applyBackdrop = function () {
    var el = this.el;
    var value;
    var mode = reducedTransparency() ? 'off' : this.mode;   // 减少透明度：退回不透明表面
    if (mode === 'refract' && supported && this.filter) {
      value = 'url(#' + this.id + ') blur(' + this.opts.blur + 'px) saturate(' + this.opts.saturate + ')';
    } else if (mode === 'off') {
      value = 'none';
    } else {
      value = 'blur(' + this.opts.frostedBlur + 'px) saturate(' + this.opts.frostedSaturate + ')';
    }
    el.style.backdropFilter = value;
    el.style.webkitBackdropFilter = value;
    el.setAttribute('data-glass', mode === 'refract' && supported ? 'refract' : mode);
  };

  GlassElement.prototype.setMode = function (mode) {
    if (mode === 'refract' && !supported) mode = 'frosted';
    if (this.mode === mode) return;
    this.mode = mode;
    if (mode === 'refract' && !reducedTransparency()) {
      if (!this.measure(false)) this.renderFilter();
    } else {
      this.applyBackdrop();
    }
  };

  GlassElement.prototype.attach = function () {
    var el = this.el;
    el.classList.add('glass');
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerleave', this.onPointerLeave);
    this.measure(true);
    if (supported) {
      this.setMode('refract');
    } else {
      this.setMode('frosted');
    }
    this.applyBackdrop();   // 降级路径同样写入状态与内联样式
    return this;
  };

  GlassElement.prototype.detach = function () {
    var el = this.el;
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerleave', this.onPointerLeave);
    if (this.observer) this.observer.disconnect();
    if (this.filter && this.filter.parentNode) this.filter.parentNode.removeChild(this.filter);
    el.style.backdropFilter = '';
    el.style.webkitBackdropFilter = '';
    el.removeAttribute('data-glass');
    this.filter = null;
  };

  /* ----------------------------------------
     公共接口
     ---------------------------------------- */
  var LiquidGlass = {
    /** 当前环境是否支持真实折射 */
    supported: supported,
    /** 是否启用折射（可用于同一位置的清透 / 磨砂对比） */
    enabled: true,

    attach: function (el, options) {
      if (!el) return null;
      for (var i = 0; i < registry.length; i++) {
        if (registry[i].el === el) return registry[i];
      }
      var item = new GlassElement(el, options).attach();
      registry.push(item);
      if (!LiquidGlass.enabled) item.setMode('frosted');
      return item;
    },

    setMode: function (el, mode) {
      for (var i = 0; i < registry.length; i++) {
        if (registry[i].el === el) registry[i].setMode(mode);
      }
    },

    /** 切换全部控件的清透 / 磨砂外观（验收对比用） */
    setEnabled: function (enabled) {
      LiquidGlass.enabled = !!enabled;
      registry.forEach(function (item) {
        item.setMode(LiquidGlass.enabled ? 'refract' : 'frosted');
      });
    },

    /** 尺寸变化后重新生成位移贴图 */
    refresh: function () {
      registry.forEach(function (item) { item.measure(true); });
    },

    items: registry
  };

  global.LiquidGlass = LiquidGlass;

  // 「减少透明度」偏好可在运行时变化：重新应用全部控件
  if (transparencyQuery && transparencyQuery.addEventListener) {
    transparencyQuery.addEventListener('change', function () {
      registry.forEach(function (item) {
        // 保留滚动位置决定的模式。透明度恢复后按当前控件尺寸重建折射。
        if (!reducedTransparency() && item.mode === 'refract') {
          item.measure(true);
        } else {
          item.applyBackdrop();
        }
      });
    });
  }
})(window);
