/* ============================================================
 * 三墙 3D 城邦微缩景观与网格交互引擎 (map.js) — 高性能加速版
 *
 * 核心性能优化：
 * 1. 顶点网格一次性批量投影（Float32Array 缓存 3,721 个网格顶点屏幕坐标，零重复计算、零 GC 分配）。
 * 2. 地块静态光照色值预烘焙 + 视角旋转角量化排序缓存（平移/缩放时 0 排序开销）。
 * 3. 单一路径合并描边（Batch Stroke）：将数千次独立 ctx.stroke() 合并为单次批量提交。
 * 4. 3D 方盒与棱柱背面剔除 + 预计算正余弦查找表（消除每帧数万次 Math.cos/sin 与数组 sort）。
 * 5. 视锥体屏幕裁剪（Frustum Culling）：屏幕外地块与 3D 建筑直接跳过。
 * 6. 智能自适应帧率：拖拽/旋转/缩放时满帧 60FPS 丝滑响应，静止阅读时自动降频节能。
 * ============================================================ */
(function () {
  const U = G.util;
  const D = G.data;
  const E = G.engine;
  const T = G.terrain;
  const GEO = G.geo;
  const M = (G.map = {});

  const WALL_R = GEO.WALL_R;
  const WALL_H = GEO.WALL_H;
  const WALL_THICK = GEO.WALL_THICK;
  const BASTION_CFG = GEO.BASTION_CFG;
  const DEG = Math.PI / 180;

  const groundY = (r) => GEO.groundY(r);
  const bastionCurvePoint = (ring, midA, u, rOffset) => GEO.bastionCurvePoint(ring, midA, u, rOffset);

  /* ======================= 预计算正余弦表（消除圆柱/棱柱动态三角函数开销） ======================= */
  const UNIT_CIRCLE = {};
  [4, 5, 6, 7, 8, 10, 12, 14, 16].forEach((n) => {
    const cos = new Float32Array(n);
    const sin = new Float32Array(n);
    const nx = new Float32Array(n);
    const nz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      cos[i] = Math.cos(a);
      sin[i] = Math.sin(a);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      nx[i] = (cos[i] + cos[j]) * 0.5;
      nz[i] = (sin[i] + sin[j]) * 0.5;
    }
    UNIT_CIRCLE[n] = { cos, sin, nx, nz };
  });

  /* ======================= 3D 相机参数 ======================= */
  M.cam = {
    yaw: 0.0,
    pitch: 0.78,
    zoom: 1.06,
    panX: 0,
    panY: groundY(44),
    panZ: 44,
    tYaw: 0.0,
    tPitch: 0.78,
    tZoom: 1.06,
    tx: 0,
    ty: groundY(44),
    tz: 44,
    fov: 1080,
    dist: 1760,
  };

  M.invertOrbit = false;
  M.showScaleOverlay = true;
  M.showGrid = true;
  M.dragMode = 'pan';
  M.hover = null;
  M.hoverTileId = null;
  M.keys = {};
  M.hudButtons = [];

  let canvas, ctx, W = 800, H = 600, dpr = 1;
  let animTime = 0;
  let lastDrawStamp = 0;
  let needsRedraw = true;
  let pointerDown = false;
  let dragButton = 0;
  let dragMoved = false;
  let lastX = 0, lastY = 0;

  // 当前帧相机预计算矩阵分量
  let camCosY = 1, camSinY = 0, camCosP = 0.71, camSinP = 0.70;
  let camFovZoom = 1080, halfW = 400, halfH = 300;
  let camPanX = 0, camPanY = 0, camPanZ = 0, camDist = 1760;

  // 网格顶点屏幕坐标缓存（121x121 = 14,641 顶点）
  let vSX = null;
  let vSY = null;
  let vScale = null;
  const colorBuckets = new Map();

  // 预生成的主墙与瓮城几何段缓存
  let wallGeomCache = null;

  function syncCameraTrig() {
    const c = M.cam;
    camCosY = Math.cos(c.yaw);
    camSinY = Math.sin(c.yaw);
    camCosP = Math.cos(c.pitch);
    camSinP = Math.sin(c.pitch);
    camFovZoom = c.fov * c.zoom;
    halfW = W * 0.5;
    halfH = H * 0.5;
    camPanX = c.panX;
    camPanY = c.panY;
    camPanZ = c.panZ;
    camDist = c.dist;
  }

  /* ======================= 粒子系统（仅限南部突出部沦陷区） ======================= */
  const particles = [];
  const clouds = [];

  function initParticles() {
    particles.length = 0;
    const bCfg = BASTION_CFG[3];
    const bCenterR = WALL_R[3] + bCfg.outLen * 0.52;
    for (let i = 0; i < 32; i++) {
      const ang = (90 + (Math.random() - 0.5) * 8) * DEG;
      const r = bCenterR + (Math.random() - 0.5) * bCfg.outLen * 0.85;
      particles.push({
        x: Math.cos(ang) * r,
        z: Math.sin(ang) * r,
        y: Math.random() * 68,
        vy: 0.22 + Math.random() * 0.22,
        vx: (Math.random() - 0.5) * 0.08,
        vz: (Math.random() - 0.5) * 0.08,
        size: 3.0 + Math.random() * 4.5,
        ember: Math.random() < 0.4,
        phase: Math.random() * Math.PI * 2,
      });
    }
    clouds.length = 0;
    for (let i = 0; i < 6; i++) {
      clouds.push({
        ang: (i / 6) * Math.PI * 2 + Math.random() * 0.4,
        r: 180 + Math.random() * 360,
        y: 68 + Math.random() * 20,
        size: 32 + Math.random() * 24,
        speed: 0.00025 + Math.random() * 0.0002,
      });
    }
  }

  /* ======================= 严格正交 3D 透视投影（零三角函数开销） ======================= */
  function project(x, y, z) {
    const dx = x - camPanX;
    const dy = y - camPanY;
    const dz = z - camPanZ;

    const rx = dx * camCosY - dz * camSinY;
    const rz = dx * camSinY + dz * camCosY;

    const cy = dy * camCosP - rz * camSinP;
    const towardCam = dy * camSinP + rz * camCosP;

    const depth = camDist - towardCam > 220 ? camDist - towardCam : 220;
    const scale = camFovZoom / depth;
    return {
      x: halfW + rx * scale,
      y: halfH - cy * scale,
      depth,
      scale,
      rz,
    };
  }

  function rayPlane(sx, sy, planeY) {
    syncCameraTrig();
    const dy = (planeY != null ? planeY : camPanY) - camPanY;
    const nx = (sx - halfW) / camFovZoom;
    const ny = (halfH - sy) / camFovZoom;

    const denom = camSinP - ny * camCosP;
    if (Math.abs(denom) < 1e-4) {
      return { x: camPanX, z: camPanZ, r: Math.hypot(camPanX, camPanZ), deg: 0 };
    }
    const rz = (dy * (camCosP + ny * camSinP) - ny * camDist) / denom;
    const depth = Math.max(220, camDist - dy * camSinP - rz * camCosP);
    const rx = nx * depth;

    const wx = camPanX + rx * camCosY + rz * camSinY;
    const wz = camPanZ - rx * camSinY + rz * camCosY;
    const r = Math.hypot(wx, wz);
    const deg = ((Math.atan2(wz, wx) / DEG) + 360) % 360;
    return { x: wx, z: wz, r, deg };
  }

  // 右键旋转与滚轮缩放的鼠标 3D 锚点（Pivot-at-Cursor）
  let isOrbitDragging = false;
  let orbitScreenX = 0, orbitScreenY = 0;
  let orbitWorldX = 0, orbitWorldY = 0, orbitWorldZ = 0;

  function rayGround(sx, sy) {
    let estY = M.cam.panY;
    let g = rayPlane(sx, sy, estY);
    for (let iter = 0; iter < 4; iter++) {
      const h = T && T.ready ? T.heightAt(g.x, g.z) : groundY(g.r);
      estY = iter === 0 ? h : estY * 0.35 + h * 0.65;
      g = rayPlane(sx, sy, estY);
    }
    g.y = estY;
    return g;
  }
  M.project = function (x, y, z) {
    syncCameraTrig();
    return project(x, y, z);
  };
  M.rayGround = rayGround;

  /**
   * 给定屏幕锚点 (sx, sy) 及其锁定的 3D 世界坐标 (wx, wy, wz)，
   * 在当前相机 (yaw, pitch, zoom) 下反算相机焦点 (panX, panY, panZ)，
   * 确保旋转或缩放时鼠标指向的 3D 地块在屏幕原位置纹丝不动。
   */
  function lockWorldPointAtScreen(wx, wy, wz, sx, sy, immediate) {
    const c = M.cam;
    const fovZoom = c.fov * c.tZoom;
    const nx = (sx - W * 0.5) / fovZoom;
    const ny = (H * 0.5 - sy) / fovZoom;
    const cosY = Math.cos(c.tYaw), sinY = Math.sin(c.tYaw);
    const cosP = Math.cos(c.tPitch), sinP = Math.sin(c.tPitch);
    const denom = Math.max(0.08, sinP - ny * cosP);
    const rz = (-ny * c.dist) / denom;
    const depth = Math.max(220, c.dist - rz * cosP);
    const rx = nx * depth;
    const offX = rx * cosY + rz * sinY;
    const offZ = -rx * sinY + rz * cosY;

    c.tx = U.clamp(wx - offX, -980, 980);
    c.tz = U.clamp(wz - offZ, -980, 980);
    c.ty = wy;
    if (immediate) {
      c.yaw = c.tYaw;
      c.pitch = c.tPitch;
      c.zoom = c.tZoom;
      c.panX = c.tx;
      c.panZ = c.tz;
      c.panY = c.ty;
    }
    needsRedraw = true;
  }
  M.lockWorldPointAtScreen = lockWorldPointAtScreen;

  /* ======================= 色彩与光照工具 ======================= */
  function rgb(r, g, b, a) {
    r = r < 0 ? 0 : r > 255 ? 255 : (r + 0.5) | 0;
    g = g < 0 ? 0 : g > 255 ? 255 : (g + 0.5) | 0;
    b = b < 0 ? 0 : b > 255 ? 255 : (b + 0.5) | 0;
    return a == null ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`;
  }
  function shade(col, f, a) {
    return rgb(col[0] * f, col[1] * f, col[2] * f, a);
  }
  const LIGHT = { x: -0.48, y: 0.72, z: 0.48 };
  function lightFactor(nx, ny, nz) {
    const len = Math.hypot(nx, ny, nz) || 1;
    const dot = (nx * LIGHT.x + ny * LIGHT.y + nz * LIGHT.z) / len;
    return 0.58 + 0.48 * Math.max(-0.45, dot);
  }

  /* ======================= 相机焦点与视角预设 ======================= */
  function setTargetPos(tx, tz, immediate) {
    const c = M.cam;
    c.tx = U.clamp(tx, -660, 660);
    c.tz = U.clamp(tz, -660, 660);
    c.ty = T && T.ready ? T.heightAt(c.tx, c.tz) : groundY(Math.hypot(c.tx, c.tz));
    if (immediate) {
      c.panX = c.tx;
      c.panZ = c.tz;
      c.panY = c.ty;
    }
    needsRedraw = true;
  }

  M.setCameraPreset = function (preset) {
    const c = M.cam;
    switch (preset) {
      case 'iso':
        c.tYaw = 0.0;
        c.tPitch = 0.78;
        c.tZoom = 1.06;
        setTargetPos(0, 44);
        break;
      case 'south':
        c.tYaw = 0.0;
        c.tPitch = 0.62;
        c.tZoom = 1.85;
        setTargetPos(0, WALL_R[3] + 12);
        break;
      case 'palace':
        c.tYaw = 0.25;
        c.tPitch = 0.64;
        c.tZoom = 2.15;
        setTargetPos(0, 0);
        break;
      case 'forest':
        c.tYaw = -0.55;
        c.tPitch = 0.62;
        c.tZoom = 1.92;
        setTargetPos(Math.cos(216 * DEG) * 480, Math.sin(216 * DEG) * 480);
        break;
      case 'low':
        c.tPitch = 0.48;
        c.tZoom = Math.max(c.tZoom, 1.55);
        break;
      case 'top':
        c.tYaw = 0.0;
        c.tPitch = 1.34;
        c.tZoom = 0.96;
        setTargetPos(0, 0);
        break;
      default:
        M.resetView();
    }
    needsRedraw = true;
  };

  M.resetView = function () {
    M.setCameraPreset('iso');
  };

  M.focusDistrict = function (id, customZoom) {
    T.ensure();
    const center = T.districtCenter(id);
    setTargetPos(center.x, center.z);
    if (customZoom) {
      M.cam.tZoom = customZoom > 10 ? 1.75 : customZoom;
    } else {
      M.cam.tZoom = id === 'palace' ? 2.05 : 1.72;
    }
    if (M.cam.tPitch > 1.15) M.cam.tPitch = 0.72;
    needsRedraw = true;
  };

  M.focusTile = function (tileId, zoomLevel) {
    T.ensure();
    const tile = T.tiles[tileId];
    if (!tile) return;
    setTargetPos(tile.x, tile.z);
    if (zoomLevel) M.cam.tZoom = zoomLevel;
    else if (M.cam.tZoom < 1.65) M.cam.tZoom = 1.85;
    needsRedraw = true;
  };

  M.focusPrologue = function (stageIdx) {
    const waypoints = [
      { x: 0, z: WALL_R[3] + 20, zoom: 1.82, pitch: 0.64 },
      { x: 0, z: WALL_R[2] + 20, zoom: 1.85, pitch: 0.66 },
      { x: -190, z: 290, zoom: 1.68, pitch: 0.70 },
      { x: 0, z: WALL_R[1] + 16, zoom: 1.88, pitch: 0.66 },
      { x: 0, z: 0, zoom: 2.05, pitch: 0.62 },
    ];
    const wp = waypoints[U.clamp(stageIdx || 0, 0, waypoints.length - 1)];
    setTargetPos(wp.x, wp.z);
    M.cam.tZoom = wp.zoom;
    M.cam.tPitch = wp.pitch;
    M.cam.tYaw = 0;
    needsRedraw = true;
  };

  M.toggleInvertOrbit = function () {
    M.invertOrbit = !M.invertOrbit;
    const btn = document.getElementById('btn-cam-invert');
    if (btn) btn.classList.toggle('active', M.invertOrbit);
    return M.invertOrbit;
  };

  M.toggleScaleOverlay = function () {
    M.showScaleOverlay = !M.showScaleOverlay;
    const btn = document.getElementById('btn-cam-scale');
    if (btn) btn.classList.toggle('active', M.showScaleOverlay);
    needsRedraw = true;
    return M.showScaleOverlay;
  };

  M.toggleGrid = function () {
    M.showGrid = !M.showGrid;
    const btn = document.getElementById('btn-cam-grid');
    if (btn) btn.classList.toggle('active', M.showGrid);
    needsRedraw = true;
    return M.showGrid;
  };

  M.toggleDragMode = function () {
    M.dragMode = M.dragMode === 'pan' ? 'orbit' : 'pan';
    const btn = document.getElementById('btn-cam-dragmode');
    if (btn) {
      btn.textContent = M.dragMode === 'pan' ? '🖐 左键平移' : '🔄 左键旋转';
      btn.classList.toggle('active', M.dragMode === 'orbit');
    }
    return M.dragMode;
  };

  /* ======================= 初始化与事件绑定 ======================= */
  M.init = function (canvasEl) {
    canvas = canvasEl;
    if (!canvas) return;
    ctx = canvas.getContext('2d', { alpha: false });
    T.ensure();
    initParticles();
    M.resize();

    window.addEventListener('resize', () => {
      M.resize();
      needsRedraw = true;
    });

    document.querySelectorAll('[data-cam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.getAttribute('data-cam');
        M.setCameraPreset(preset);
      });
    });

    const invBtn = document.getElementById('btn-cam-invert');
    if (invBtn) invBtn.addEventListener('click', () => M.toggleInvertOrbit());

    const scaleBtn = document.getElementById('btn-cam-scale');
    if (scaleBtn) {
      scaleBtn.classList.toggle('active', M.showScaleOverlay);
      scaleBtn.addEventListener('click', () => M.toggleScaleOverlay());
    }

    const gridBtn = document.getElementById('btn-cam-grid');
    if (gridBtn) {
      gridBtn.classList.toggle('active', M.showGrid);
      gridBtn.addEventListener('click', () => M.toggleGrid());
    }

    const dragBtn = document.getElementById('btn-cam-dragmode');
    if (dragBtn) {
      dragBtn.textContent = M.dragMode === 'pan' ? '🖐 左键平移' : '🔄 左键旋转';
      dragBtn.addEventListener('click', () => M.toggleDragMode());
    }

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('mousedown', (e) => {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (e.button === 0) {
        for (let i = 0; i < M.hudButtons.length; i++) {
          const b = M.hudButtons[i];
          if (b.r != null && Math.hypot(sx - b.x, sy - b.y) <= b.r) {
            b.action();
            needsRedraw = true;
            return;
          }
          if (b.w != null && sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) {
            b.action();
            needsRedraw = true;
            return;
          }
        }
      }

      pointerDown = true;
      dragButton = e.button;
      dragMoved = false;
      lastX = e.clientX;
      lastY = e.clientY;

      // 捕获鼠标点击处的 3D 世界坐标与屏幕位置，作为右键旋转的旋转中心（Pivot-at-Cursor）
      orbitScreenX = sx;
      orbitScreenY = sy;
      const gHit = rayGround(sx, sy);
      orbitWorldX = U.clamp(gHit.x, -660, 660);
      orbitWorldZ = U.clamp(gHit.z, -660, 660);
      orbitWorldY = gHit.y != null ? gHit.y : (T && T.ready ? T.heightAt(orbitWorldX, orbitWorldZ) : groundY(gHit.r));
      isOrbitDragging =
        dragButton === 2 ||
        e.shiftKey ||
        M.keys[' '] ||
        (dragButton === 0 && M.dragMode === 'orbit');
    });

    window.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (!pointerDown) {
        if (sx >= 0 && sy >= 0 && sx <= W && sy <= H) {
          updateHover(sx, sy);
        }
        return;
      }

      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.hypot(dx, dy) > 3) dragMoved = true;
      lastX = e.clientX;
      lastY = e.clientY;

      const wantOrbit =
        dragButton === 2 ||
        e.shiftKey ||
        M.keys[' '] ||
        (dragButton === 0 && M.dragMode === 'orbit');
      isOrbitDragging = wantOrbit;

      if (wantOrbit) {
        const dir = M.invertOrbit ? -1 : 1;
        M.cam.tYaw -= dx * 0.0065 * dir;
        M.cam.tPitch = U.clamp(M.cam.tPitch + dy * 0.0052 * dir, 0.38, 1.38);
        // 围绕鼠标按下时的 3D 地面点旋转，使旋转中心严格固定在鼠标位置！
        lockWorldPointAtScreen(orbitWorldX, orbitWorldY, orbitWorldZ, orbitScreenX, orbitScreenY, true);
      } else {
        const c = M.cam;
        const worldPerPixel = c.dist / (c.fov * c.zoom);
        const cosY = Math.cos(c.yaw), sinY = Math.sin(c.yaw);
        const sinP = Math.max(0.35, Math.sin(c.pitch));
        const rx = -dx * worldPerPixel;
        const rz = (-dy * worldPerPixel) / sinP;
        const ntx = c.tx + rx * cosY + rz * sinY;
        const ntz = c.tz - rx * sinY + rz * cosY;
        setTargetPos(ntx, ntz, true);
      }
      needsRedraw = true;
    });

    window.addEventListener('mouseup', (e) => {
      if (!pointerDown) return;
      const wasMoved = dragMoved;
      const btn = dragButton;
      pointerDown = false;
      dragMoved = false;
      isOrbitDragging = false;
      needsRedraw = true;

      if (!wasMoved && btn === 0) {
        const rect = canvas.getBoundingClientRect();
        handleClick(e.clientX - rect.left, e.clientY - rect.top);
      }
    });

    canvas.addEventListener('dblclick', (e) => {
      const rect = canvas.getBoundingClientRect();
      const hit = pickAt(e.clientX - rect.left, e.clientY - rect.top);
      if (hit && hit.kind === 'tile') {
        if (G.ui && G.ui.selectTile) G.ui.selectTile(hit.tile.id, true);
        M.focusTile(hit.tile.id, Math.max(M.cam.tZoom * 1.28, 1.95));
      }
    });

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      const oldZoom = M.cam.tZoom;
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const newZoom = U.clamp(oldZoom * factor, 0.48, 3.85);
      if (Math.abs(newZoom - oldZoom) < 1e-4) return;

      const hit = rayGround(sx, sy);
      M.cam.tZoom = newZoom;

      if (hit && hit.r < 720) {
        lockWorldPointAtScreen(hit.x, hit.y, hit.z, sx, sy, false);
      } else if (newZoom < 1.05) {
        setTargetPos(M.cam.tx * 0.82, M.cam.tz * 0.82);
      }
      needsRedraw = true;
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      M.keys[k] = true;
      if (k === 'g') {
        M.toggleGrid();
      } else if (k === 'home' || k === '0') {
        M.resetView();
      } else if (k === '=' || k === '+') {
        M.cam.tZoom = U.clamp(M.cam.tZoom * 1.15, 0.48, 3.85);
      } else if (k === '-' || k === '_') {
        M.cam.tZoom = U.clamp(M.cam.tZoom / 1.15, 0.48, 3.85);
      }
      needsRedraw = true;
    });

    window.addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      M.keys[k] = false;
    });

    requestAnimationFrame(loop);
  };

  M.resize = function () {
    if (!canvas) return;
    const holder = canvas.parentElement;
    // 限制 dpr 上限为 1.5，在高分屏上减少 44% 像素填充开销同时保持清晰锐利
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = holder.clientWidth || 720;
    H = holder.clientHeight || 560;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    M.cam.fov = Math.min(W, H) * 1.56;
    needsRedraw = true;
  };

  /* ======================= 拾取判定（网格地块 + 遗址） ======================= */
  function pickAt(sx, sy) {
    if (sx < 0 || sy < 0 || sx > W || sy > H) return null;
    const s = G.state;
    if (!s) return null;
    syncCameraTrig();

    for (const id in D.sites) {
      if (!s.sites[id] || !s.sites[id].known) continue;
      const site = D.sites[id];
      const rad = site.angle * DEG;
      const r = WALL_R[3] + 76;
      const p = project(Math.cos(rad) * r, 3, Math.sin(rad) * r);
      if (Math.hypot(sx - p.x, sy - p.y) < 20) {
        return { kind: 'site', id };
      }
    }

    const g = rayGround(sx, sy);
    const tile = T.tileAt(g.x, g.z);
    if (tile) {
      return { kind: 'tile', tile, id: tile.owner };
    }
    return null;
  }
  M.pickAtScreen = pickAt;

  function updateHover(sx, sy) {
    for (let i = 0; i < M.hudButtons.length; i++) {
      const b = M.hudButtons[i];
      if (b.r != null && Math.hypot(sx - b.x, sy - b.y) <= b.r) {
        if (M.hoverTileId != null) { M.hover = null; M.hoverTileId = null; needsRedraw = true; }
        if (canvas) canvas.style.cursor = 'pointer';
        return;
      }
      if (b.w != null && sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) {
        if (M.hoverTileId != null) { M.hover = null; M.hoverTileId = null; needsRedraw = true; }
        if (canvas) canvas.style.cursor = 'pointer';
        return;
      }
    }

    const prevTileId = M.hoverTileId;
    const prevSiteId = M.hover && M.hover.kind === 'site' ? M.hover.id : null;
    const hit = pickAt(sx, sy);
    M.hover = hit;
    M.hoverTileId = hit && hit.kind === 'tile' ? hit.tile.id : null;
    const newSiteId = hit && hit.kind === 'site' ? hit.id : null;

    if (M.hoverTileId !== prevTileId || newSiteId !== prevSiteId) {
      needsRedraw = true;
    }
    if (canvas) {
      canvas.style.cursor = hit ? 'pointer' : M.dragMode === 'pan' ? 'grab' : 'move';
    }
  }

  function handleClick(sx, sy) {
    const hit = pickAt(sx, sy);
    if (!hit) return;
    if (hit.kind === 'tile') {
      if (G.ui && G.ui.selectTile) {
        G.ui.selectTile(hit.tile.id);
      } else if (G.ui && G.ui.selectDistrict) {
        G.ui.selectDistrict(hit.tile.owner);
      }
    } else if (hit.kind === 'site') {
      G.ui.switchTab('council');
    }
    needsRedraw = true;
  }

  /* ======================= 高性能 3D 几何体绘制基元（零数组 sort、零冗余描边） ======================= */
  function fillQuad2D(x0, y0, x1, y1, x2, y2, x3, y3, fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.closePath();
    ctx.fill();
  }

  function fillTri2D(x0, y0, x1, y1, x2, y2, fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.closePath();
    ctx.fill();
  }

  /**
   * 极速 3D 长方体绘制：
   * 利用对向面互斥原理，只投影并绘制朝向相机的 1~2 个可见立面 + 顶面/屋顶，零数组排序、零描边开销！
   */
  function drawBox3D(cx, baseY, cz, w, h, d, rotY, baseCol, roofCol, roofH) {
    const cos = Math.cos(rotY), sin = Math.sin(rotY);
    const hw = w * 0.5, hd = d * 0.5;
    const x0 = cx + (-hw * cos - -hd * sin), z0 = cz + (-hw * sin + -hd * cos);
    const x1 = cx + (hw * cos - -hd * sin),  z1 = cz + (hw * sin + -hd * cos);
    const x2 = cx + (hw * cos - hd * sin),   z2 = cz + (hw * sin + hd * cos);
    const x3 = cx + (-hw * cos - hd * sin),  z3 = cz + (-hw * sin + hd * cos);

    const b0 = project(x0, baseY, z0);
    // 视锥体快速剔除
    if (b0.x < -80 || b0.x > W + 80 || b0.y < -80 || b0.y > H + 80) return;

    const b1 = project(x1, baseY, z1);
    const b2 = project(x2, baseY, z2);
    const b3 = project(x3, baseY, z3);

    const topY = baseY + h;
    const t0 = project(x0, topY, z0);
    const t1 = project(x1, topY, z1);
    const t2 = project(x2, topY, z2);
    const t3 = project(x3, topY, z3);

    const toCamX = camSinY;
    const toCamZ = camCosY;

    // 对向面组 A: 面01 (法线 -sin, -cos) 与 面23 (法线 sin, cos) 必有一面朝向相机
    const dot23 = sin * toCamX + cos * toCamZ;
    if (dot23 >= 0) {
      const lf = lightFactor(sin, 0.18, cos);
      fillQuad2D(b2.x, b2.y, b3.x, b3.y, t3.x, t3.y, t2.x, t2.y, shade(baseCol, lf));
    } else {
      const lf = lightFactor(-sin, 0.18, -cos);
      fillQuad2D(b0.x, b0.y, b1.x, b1.y, t1.x, t1.y, t0.x, t0.y, shade(baseCol, lf));
    }

    // 对向面组 B: 面12 (法线 cos, sin) 与 面30 (法线 -cos, -sin) 必有一面朝向相机
    const dot12 = cos * toCamX + sin * toCamZ;
    if (dot12 >= 0) {
      const lf = lightFactor(cos, 0.18, sin);
      fillQuad2D(b1.x, b1.y, b2.x, b2.y, t2.x, t2.y, t1.x, t1.y, shade(baseCol, lf));
    } else {
      const lf = lightFactor(-cos, 0.18, -sin);
      fillQuad2D(b3.x, b3.y, b0.x, b0.y, t0.x, t0.y, t3.x, t3.y, shade(baseCol, lf));
    }

    if (roofH && roofH > 0) {
      const ap = project(cx, topY + roofH, cz);
      const rCol = roofCol || [155, 68, 48];
      // 先画背向屋面，再画朝向相机屋面，严格保证尖顶遮挡正确
      if (dot23 >= 0) {
        fillTri2D(t0.x, t0.y, t1.x, t1.y, ap.x, ap.y, shade(rCol, lightFactor(-sin, 0.55, -cos)));
        if (dot12 >= 0) {
          fillTri2D(t3.x, t3.y, t0.x, t0.y, ap.x, ap.y, shade(rCol, lightFactor(-cos, 0.55, -sin)));
          fillTri2D(t1.x, t1.y, t2.x, t2.y, ap.x, ap.y, shade(rCol, lightFactor(cos, 0.55, sin)));
        } else {
          fillTri2D(t1.x, t1.y, t2.x, t2.y, ap.x, ap.y, shade(rCol, lightFactor(cos, 0.55, sin)));
          fillTri2D(t3.x, t3.y, t0.x, t0.y, ap.x, ap.y, shade(rCol, lightFactor(-cos, 0.55, -sin)));
        }
        fillTri2D(t2.x, t2.y, t3.x, t3.y, ap.x, ap.y, shade(rCol, lightFactor(sin, 0.55, cos)));
      } else {
        fillTri2D(t2.x, t2.y, t3.x, t3.y, ap.x, ap.y, shade(rCol, lightFactor(sin, 0.55, cos)));
        if (dot12 >= 0) {
          fillTri2D(t3.x, t3.y, t0.x, t0.y, ap.x, ap.y, shade(rCol, lightFactor(-cos, 0.55, -sin)));
          fillTri2D(t1.x, t1.y, t2.x, t2.y, ap.x, ap.y, shade(rCol, lightFactor(cos, 0.55, sin)));
        } else {
          fillTri2D(t1.x, t1.y, t2.x, t2.y, ap.x, ap.y, shade(rCol, lightFactor(cos, 0.55, sin)));
          fillTri2D(t3.x, t3.y, t0.x, t0.y, ap.x, ap.y, shade(rCol, lightFactor(-cos, 0.55, -sin)));
        }
        fillTri2D(t0.x, t0.y, t1.x, t1.y, ap.x, ap.y, shade(rCol, lightFactor(-sin, 0.55, -cos)));
      }
    } else {
      const rCol = roofCol || baseCol;
      fillQuad2D(t0.x, t0.y, t1.x, t1.y, t2.x, t2.y, t3.x, t3.y, shade(rCol, 1.12));
    }
  }

  /**
   * 极速 3D 圆柱/棱锥绘制（使用预计算查表 UNIT_CIRCLE + 正面过滤，消除 Math.cos/sin 与 sort）
   */
  const _cylBotX = new Float32Array(16);
  const _cylBotY = new Float32Array(16);
  const _cylTopX = new Float32Array(16);
  const _cylTopY = new Float32Array(16);

  function drawCylinder3D(cx, baseY, cz, rTop, rBot, h, segs, col, capCol) {
    const pCenter = project(cx, baseY, cz);
    if (pCenter.x < -80 || pCenter.x > W + 80 || pCenter.y < -80 || pCenter.y > H + 80) return;

    const uc = UNIT_CIRCLE[segs] || UNIT_CIRCLE[6];
    const n = uc.cos.length;
    const topY = baseY + h;

    for (let i = 0; i < n; i++) {
      const ca = uc.cos[i], sa = uc.sin[i];
      const pb = project(cx + ca * rBot, baseY, cz + sa * rBot);
      const pt = project(cx + ca * rTop, topY, cz + sa * rTop);
      _cylBotX[i] = pb.x;
      _cylBotY[i] = pb.y;
      _cylTopX[i] = pt.x;
      _cylTopY[i] = pt.y;
    }

    const toCamX = camSinY;
    const toCamZ = camCosY;

    // 第一遍：仅当顶盖极小（尖锥）时先画微弱侧面，否则直接只画朝向相机的正侧面 (dot >= -0.15)
    for (let i = 0; i < n; i++) {
      const dot = uc.nx[i] * toCamX + uc.nz[i] * toCamZ;
      if (dot < -0.15) continue;
      const j = (i + 1) % n;
      const lf = lightFactor(uc.nx[i], 0.22, uc.nz[i]);
      fillQuad2D(
        _cylBotX[i], _cylBotY[i],
        _cylBotX[j], _cylBotY[j],
        _cylTopX[j], _cylTopY[j],
        _cylTopX[i], _cylTopY[i],
        shade(col, lf)
      );
    }

    if (rTop > 0.25) {
      ctx.fillStyle = shade(capCol || col, 1.15);
      ctx.beginPath();
      ctx.moveTo(_cylTopX[0], _cylTopY[0]);
      for (let i = 1; i < n; i++) ctx.lineTo(_cylTopX[i], _cylTopY[i]);
      ctx.closePath();
      ctx.fill();
    }
  }

  /* ======================= 1. 墙外荒原与大气背景（32段高速绘制） ======================= */
  function drawWasteland() {
    ctx.fillStyle = '#0e0c0a';
    ctx.fillRect(0, 0, W, H);

    const segs = 32;
    const rOut = WALL_R[4];
    const rIn = WALL_R[3] - 4;
    const yIn = groundY(rIn);
    const yOut = groundY(rOut);

    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const am = (a0 + a1) * 0.5;
      const p0 = project(Math.cos(a0) * rIn, yIn, Math.sin(a0) * rIn);
      const p1 = project(Math.cos(a1) * rIn, yIn, Math.sin(a1) * rIn);
      const p2 = project(Math.cos(a1) * rOut, yOut, Math.sin(a1) * rOut);
      const p3 = project(Math.cos(a0) * rOut, yOut, Math.sin(a0) * rOut);

      const isSouth = Math.sin(am) > 0.7;
      const col = isSouth ? [44, 28, 22] : [34, 29, 24];
      const lf = lightFactor(Math.cos(am) * 0.25, 0.88, Math.sin(am) * 0.25);
      fillQuad2D(p0.x, p0.y, p1.x, p1.y, p2.x, p2.y, p3.x, p3.y, shade(col, lf));
    }
  }

  /* ======================= 2. 墙内3D网格地形（顶点批量投影 + 深度分带同色桶合并 + 断崖岩层线） ======================= */
  const activeBuckets = [];

  function bakeTileColors(tile) {
    const tDef = D.terrainTypes[tile.type] || D.terrainTypes.plains;
    const rgbArr = tDef.rgb || [107, 142, 68];
    let r = rgbArr[0], g = rgbArr[1], b = rgbArr[2];

    switch (tile.subType) {
      case 'vineyard': r -= 14; g -= 18; b += 18; break;
      case 'frost_tuber': r -= 16; g += 6; b -= 6; break;
      case 'glow_fungi': r -= 12; g += 10; b += 26; break;
      case 'apiary_meadow': r += 16; g += 12; b -= 8; break;
      case 'geothermal_spring': r -= 6; g += 18; b += 16; break;
      case 'underground_shaft': r -= 24; g -= 18; b -= 8; break;
      default: break;
    }

    const vh = T.vh;
    const stride = T.N + 1;
    const i = tile.i, j = tile.j;
    const y00 = vh[j * stride + i];
    const y10 = vh[j * stride + (i + 1)];
    const y11 = vh[(j + 1) * stride + (i + 1)];
    const y01 = vh[(j + 1) * stride + i];

    // 真实3D高低差岩层与海拔色阶表现：断崖露岩、高山雪线、深谷水影
    const slope = tile.slope || 0;
    if (slope > 3.8 && !['road', 'bridge', 'city', 'capital', 'wall', 'river', 'lake'].includes(tile.type)) {
      const rockMix = Math.min(0.48, (slope - 3.8) * 0.055);
      r = r * (1 - rockMix) + 96 * rockMix;
      g = g * (1 - rockMix) + 88 * rockMix;
      b = b * (1 - rockMix) + 78 * rockMix;
    }
    if (tile.type === 'mountain' && tile.y > 42) {
      const snowMix = Math.min(0.55, (tile.y - 42) * 0.032);
      r = r * (1 - snowMix) + 198 * snowMix;
      g = g * (1 - snowMix) + 204 * snowMix;
      b = b * (1 - snowMix) + 214 * snowMix;
    }

    // 量化为 3 档自然色阶微差 + 20 档3D坡面法线光照，兼顾强烈立体起伏感与同色合批速度
    const vStep = ((i * 7 + j * 13) % 3) - 1;
    const v = vStep * 4.2;
    const baseCol = [r + v, g + v, b + v * 0.8];

    const nx = (y00 - y10 + y01 - y11) * 0.56;
    const nz = (y00 - y01 + y10 - y11) * 0.56;
    const rawLf = U.clamp(lightFactor(nx, 0.92, nz), 0.44, 1.24);
    const lf = Math.round(rawLf * 20) / 20;

    tile._cachedType = tile.type;
    tile._baseCol = baseCol;
    tile._lf = lf;
    tile._fillNormal = shade(baseCol, lf);
    tile._fillHover = shade(baseCol, lf * 1.15);
    tile._fillSelect = shade(baseCol, lf * 1.25);

    if (tile.bastion === 'greyport') {
      const fCol = [r * 0.42 + 64 + v, g * 0.30 + 16 + v, b * 0.28 + 14 + v * 0.8];
      tile._fillFallen = shade(fCol, lf);
      tile._fillFallenHover = shade(fCol, lf * 1.15);
      tile._fillFallenSelect = shade(fCol, lf * 1.25);
    }
  }

  function updateVertexProjectionBuffer() {
    const NV = T.NV;
    const total = NV * NV;
    if (!vSX || vSX.length !== total) {
      vSX = new Float32Array(total);
      vSY = new Float32Array(total);
      vScale = new Float32Array(total);
    }
    const vh = T.vh;
    const cell = GEO.CELL;
    const ext = GEO.EXT;

    for (let j = 0; j < NV; j++) {
      const z = -ext + j * cell;
      const dz = z - camPanZ;
      const dzSinY = dz * camSinY;
      const dzCosY = dz * camCosY;
      const rowOff = j * NV;
      for (let i = 0; i < NV; i++) {
        const idx = rowOff + i;
        const dx = -ext + i * cell - camPanX;
        const dy = vh[idx] - camPanY;

        const rx = dx * camCosY - dzSinY;
        const rz = dx * camSinY + dzCosY;

        const cy = dy * camCosP - rz * camSinP;
        const towardCam = dy * camSinP + rz * camCosP;
        const depth = camDist - towardCam > 220 ? camDist - towardCam : 220;
        const sc = camFovZoom / depth;

        vSX[idx] = halfW + rx * sc;
        vSY[idx] = halfH - cy * sc;
        vScale[idx] = sc;
      }
    }
  }

  function flushColorBuckets(stride) {
    for (let bIdx = 0; bIdx < activeBuckets.length; bIdx++) {
      const bucket = activeBuckets[bIdx];
      const indices = bucket.list;
      if (indices.length === 0) continue;
      ctx.fillStyle = bucket.fill;
      ctx.beginPath();
      for (let m = 0; m < indices.length; m++) {
        const i00 = indices[m];
        const i10 = i00 + 1;
        const i11 = i00 + stride + 1;
        const i01 = i00 + stride;
        ctx.moveTo(vSX[i00], vSY[i00]);
        ctx.lineTo(vSX[i10], vSY[i10]);
        ctx.lineTo(vSX[i11], vSY[i11]);
        ctx.lineTo(vSX[i01], vSY[i01]);
        ctx.closePath();
      }
      ctx.fill();
      indices.length = 0;
    }
    activeBuckets.length = 0;
  }

  let octantOrders = null;
  let cliffTileList = null;

  function ensureTerrainRenderCaches() {
    if (octantOrders) return;
    const N = T.N;
    const grid = T.grid;
    const tiles = T.tiles;
    octantOrders = new Array(8);
    for (let oct = 0; oct < 8; oct++) {
      const stepI = (oct & 1) ? 1 : -1;
      const startI = (oct & 1) ? 0 : N - 1;
      const stepJ = (oct & 2) ? 1 : -1;
      const startJ = (oct & 2) ? 0 : N - 1;
      const zMajor = !!(oct & 4);
      const arr = new Int32Array(tiles.length);
      let ptr = 0;
      for (let outer = 0; outer < N; outer++) {
        for (let inner = 0; inner < N; inner++) {
          const i = zMajor ? startI + inner * stepI : startI + outer * stepI;
          const j = zMajor ? startJ + outer * stepJ : startJ + inner * stepJ;
          const tid = grid[j * N + i];
          if (tid >= 0) arr[ptr++] = tid;
        }
      }
      octantOrders[oct] = arr;
    }
    cliffTileList = tiles.filter((t) => t.slope >= 4.2);
  }

  function drawTerrainGrid() {
    T.ensure();
    ensureTerrainRenderCaches();
    updateVertexProjectionBuffer();

    const s = G.state;
    const gp = s ? E.district('greyport') : null;
    const southFallen = !!(gp && gp.fallen);
    const selTileId = G.ui ? G.ui.selectedTileId : null;
    const hovTileId = M.hoverTileId;

    const stride = T.NV;
    const tiles = T.tiles;
    const showGridLines = M.showGrid && !pointerDown;
    const zoom = M.cam.zoom;

    // 8 象限预计算零排序画家遍历（Precomputed Octant Back-to-Front Order）：
    // 直接按当前相机朝向象限从远到近遍历 9,416 个有效网格，跳过墙外空白格与动态排序开销
    const oct =
      (camSinY >= 0 ? 1 : 0) |
      (camCosY >= 0 ? 2 : 0) |
      (Math.abs(camCosY) >= Math.abs(camSinY) ? 4 : 0);
    const order = octantOrders[oct];
    const len = order.length;
    const midSplit = M.cam.pitch < 0.72 ? (len >> 1) : -1;

    for (let idx = 0; idx < len; idx++) {
      const tile = tiles[order[idx]];
      const i00 = tile.j * stride + tile.i;
      const i10 = i00 + 1;
      const i11 = i00 + stride + 1;
      const i01 = i00 + stride;

      const x0 = vSX[i00], y0 = vSY[i00];
      const x1 = vSX[i10], y1 = vSY[i10];
      const x2 = vSX[i11], y2 = vSY[i11];
      const x3 = vSX[i01], y3 = vSY[i01];

      // 视锥体屏幕边界快速剔除
      const minX = x0 < x1 ? (x0 < x2 ? (x0 < x3 ? x0 : x3) : (x2 < x3 ? x2 : x3)) : (x1 < x2 ? (x1 < x3 ? x1 : x3) : (x2 < x3 ? x2 : x3));
      if (minX > W + 10) { tile._vis = false; continue; }
      const maxX = x0 > x1 ? (x0 > x2 ? (x0 > x3 ? x0 : x3) : (x2 > x3 ? x2 : x3)) : (x1 > x2 ? (x1 > x3 ? x1 : x3) : (x2 > x3 ? x2 : x3));
      if (maxX < -10) { tile._vis = false; continue; }
      const minY = y0 < y1 ? (y0 < y2 ? (y0 < y3 ? y0 : y3) : (y2 < y3 ? y2 : y3)) : (y1 < y2 ? (y1 < y3 ? y1 : y3) : (y2 < y3 ? y2 : y3));
      if (minY > H + 10) { tile._vis = false; continue; }
      const maxY = y0 > y1 ? (y0 > y2 ? (y0 > y3 ? y0 : y3) : (y2 > y3 ? y2 : y3)) : (y1 > y2 ? (y1 > y3 ? y1 : y3) : (y2 > y3 ? y2 : y3));
      if (maxY < -10) { tile._vis = false; continue; }

      tile._vis = true;
      tile._cx = (x0 + x1 + x2 + x3) * 0.25;
      tile._cy = (y0 + y1 + y2 + y3) * 0.25;
      tile._sc = vScale[i00];

      if (tile._cachedType !== tile.type) {
        bakeTileColors(tile);
      }

      const isFallen = southFallen && tile.bastion === 'greyport';
      let fillStr;
      if (tile.id === selTileId) {
        fillStr = isFallen ? tile._fillFallenSelect : tile._fillSelect;
      } else if (tile.id === hovTileId) {
        fillStr = isFallen ? tile._fillFallenHover : tile._fillHover;
      } else {
        fillStr = isFallen ? tile._fillFallen : tile._fillNormal;
      }

      let bucket = colorBuckets.get(fillStr);
      if (!bucket) {
        bucket = { fill: fillStr, list: [] };
        colorBuckets.set(fillStr, bucket);
      }
      if (bucket.list.length === 0) {
        activeBuckets.push(bucket);
      }
      bucket.list.push(i00);

      if (idx === midSplit) {
        flushColorBuckets(stride);
      }
    }
    flushColorBuckets(stride);

    // 单次批量绘制 3D 断崖/阶地岩层等高棱线，强化台地断层、崇山岩阶与深切河谷的立体边缘
    if (zoom > 0.55 && cliffTileList.length > 0) {
      ctx.strokeStyle = 'rgba(26, 20, 15, 0.34)';
      ctx.lineWidth = zoom > 1.2 ? 1.1 : 0.75;
      ctx.beginPath();
      for (let k = 0; k < cliffTileList.length; k++) {
        const tile = cliffTileList[k];
        if (!tile._vis) continue;
        const i00 = tile.j * stride + tile.i;
        const i10 = i00 + 1;
        const i11 = i00 + stride + 1;
        ctx.moveTo(vSX[i00], vSY[i00]);
        ctx.lineTo(vSX[i10], vSY[i10]);
        ctx.lineTo(vSX[i11], vSY[i11]);
      }
      ctx.stroke();
    }

    // 单次批量绘制网格线（仅绘制可见地块的两条邻边）
    if (showGridLines && zoom > 0.72) {
      ctx.strokeStyle = 'rgba(18, 15, 12, 0.18)';
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      for (let k = 0; k < tiles.length; k++) {
        const tile = tiles[k];
        if (!tile._vis) continue;
        const i00 = tile.j * stride + tile.i;
        const i10 = i00 + 1;
        const i01 = i00 + stride;
        ctx.moveTo(vSX[i10], vSY[i10]);
        ctx.lineTo(vSX[i00], vSY[i00]);
        ctx.lineTo(vSX[i01], vSY[i01]);
      }
      ctx.stroke();
    }

    // 悬停框与选中框高亮
    if (hovTileId != null && hovTileId !== selTileId && T.tiles[hovTileId]) {
      drawTileFrameFast(T.tiles[hovTileId], 'rgba(240, 210, 140, 0.88)', 1.8);
    }
    if (selTileId != null && T.tiles[selTileId]) {
      drawTileFrameFast(T.tiles[selTileId], 'rgba(255, 200, 92, 0.98)', 2.5);
    }
  }

  function drawTileFrameFast(tile, strokeColor, lineWidth) {
    const stride = T.NV;
    const i00 = tile.j * stride + tile.i;
    const i10 = i00 + 1;
    const i11 = i00 + stride + 1;
    const i01 = i00 + stride;
    ctx.fillStyle = 'rgba(255, 205, 95, 0.16)';
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(vSX[i00], vSY[i00] - 2);
    ctx.lineTo(vSX[i10], vSY[i10] - 2);
    ctx.lineTo(vSX[i11], vSY[i11] - 2);
    ctx.lineTo(vSX[i01], vSY[i01] - 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  /* ======================= 3. 三道50m主城墙与12座外凸瓮城（几何缓存 + 背面剔除） ======================= */
  function ensureWallGeometry() {
    if (wallGeomCache) return wallGeomCache;
    const mainRings = [];
    const totalSegs = 90;
    [1, 2, 3].forEach((ring) => {
      const rMid = WALL_R[ring];
      const rIn = rMid - WALL_THICK * 0.5;
      const rOut = rMid + WALL_THICK * 0.5;
      const baseY = groundY(rMid);
      const stoneCol = ring === 1 ? [168, 160, 146] : ring === 2 ? [148, 140, 126] : [136, 126, 112];

      for (let sIdx = 0; sIdx < totalSegs; sIdx++) {
        const deg0 = (sIdx / totalSegs) * 360;
        const deg1 = ((sIdx + 1) / totalSegs) * 360;
        const degMid = (deg0 + deg1) * 0.5;
        const a0 = deg0 * DEG, a1 = deg1 * DEG, am = degMid * DEG;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        const cm = Math.cos(am), sm = Math.sin(am);

        let isInnerGate = false;
        for (const bDeg of [0, 90, 180, 270]) {
          const diff = Math.abs((((degMid - bDeg) % 360) + 540) % 360 - 180);
          if (diff < 2.2) isInnerGate = true;
        }
        const isSouthGate = ring === 3 && isInnerGate && Math.abs(degMid - 90) < 3.0;
        const ownerId = GEO.ownerAt(cm * (rMid - 12), sm * (rMid - 12));

        mainRings.push({
          ring, sIdx, c0, s0, c1, s1, cm, sm,
          rMid, rIn, rOut, baseY, stoneCol,
          isInnerGate, isSouthGate, ownerId,
          mx: cm * rMid, mz: sm * rMid,
        });
      }
    });

    const bastionSegs = [];
    const bSegCount = 16;
    [1, 2, 3].forEach((ring) => {
      const baseY = groundY(WALL_R[ring]);
      const thick = WALL_THICK * 0.82;
      [0, 90, 180, 270].forEach((bDeg) => {
        const isSouthMaria = ring === 3 && bDeg === 90;
        for (let k = 0; k < bSegCount; k++) {
          const u0 = -1 + (2 * k) / bSegCount;
          const u1 = -1 + (2 * (k + 1)) / bSegCount;
          const um = (u0 + u1) * 0.5;
          const isOuterGate = Math.abs(um) < 0.14;
          const p0 = bastionCurvePoint(ring, bDeg * DEG, u0, -thick * 0.4);
          const p1 = bastionCurvePoint(ring, bDeg * DEG, u1, -thick * 0.4);
          const q0 = bastionCurvePoint(ring, bDeg * DEG, u0, thick * 0.6);
          const q1 = bastionCurvePoint(ring, bDeg * DEG, u1, thick * 0.6);

          const dx = p1.x - p0.x, dz = p1.z - p0.z;
          const len = Math.hypot(dx, dz) || 1;
          const nx = dz / len, nz = -dx / len;

          bastionSegs.push({
            ring, bDeg, isSouthMaria, isOuterGate,
            p0, p1, q0, q1, baseY, nx, nz,
            mx: (p0.x + q1.x) * 0.5,
            mz: (p0.z + q1.z) * 0.5,
          });
        }
      });
    });

    wallGeomCache = { mainRings, bastionSegs };
    return wallGeomCache;
  }

  function collectWallRenderItems(items) {
    const s = G.state;
    const gp = s ? E.district('greyport') : null;
    const southBastionFallen = !!(gp && gp.fallen);
    const geom = ensureWallGeometry();

    // 1) 主城墙段
    for (let i = 0; i < geom.mainRings.length; i++) {
      const seg = geom.mainRings[i];
      const isBreached = seg.isSouthGate && southBastionFallen;
      const wState = s && s.walls[seg.ownerId] ? s.walls[seg.ownerId] : { integrity: 100 };
      const wallH = isBreached
        ? WALL_H * 0.22
        : WALL_H * (0.76 + 0.24 * (wState.integrity / 100));

      const pMid = project(seg.mx, seg.baseY + wallH * 0.5, seg.mz);
      if (pMid.x < -80 || pMid.x > W + 80 || pMid.y < -80 || pMid.y > H + 80) continue;

      const stoneCol = isBreached ? [86, 62, 52] : seg.stoneCol;
      const topCol = isBreached ? [110, 72, 58] : seg.isInnerGate ? [192, 168, 118] : [182, 174, 158];

      items.push({
        depth: pMid.depth,
        draw: () => drawWallArcSegmentFast(seg, wallH, stoneCol, topCol, isBreached),
      });
    }

    // 2) 12 座突出部瓮城围墙段
    for (let i = 0; i < geom.bastionSegs.length; i++) {
      const seg = geom.bastionSegs[i];
      const isFallenBastion = seg.isSouthMaria && southBastionFallen;
      const isBreachedOuter = isFallenBastion && seg.isOuterGate;
      const wallH = isBreachedOuter ? WALL_H * 0.20 : isFallenBastion ? WALL_H * 0.84 : WALL_H * 0.96;

      const pm = project(seg.mx, seg.baseY + wallH * 0.5, seg.mz);
      if (pm.x < -80 || pm.x > W + 80 || pm.y < -80 || pm.y > H + 80) continue;

      const stoneCol = isBreachedOuter ? [95, 58, 48] : isFallenBastion ? [116, 86, 76] : [156, 146, 132];
      const topCol = isBreachedOuter ? [120, 72, 56] : seg.isOuterGate ? [205, 175, 118] : isFallenBastion ? [132, 96, 84] : [188, 178, 160];

      items.push({
        depth: pm.depth,
        draw: () => drawBastionWallQuadFast(seg, wallH, stoneCol, topCol, !isBreachedOuter && seg.isOuterGate),
      });
    }
  }

  /** 主城墙弧段快速绘制：只画朝向相机的可见立面 + 顶面 */
  function drawWallArcSegmentFast(seg, h, stoneCol, topCol, isBreached) {
    const { c0, s0, c1, s1, cm, sm, rIn, rOut, baseY } = seg;
    const topY = baseY + h;

    const tIn0 = project(c0 * rIn, topY, s0 * rIn);
    const tIn1 = project(c1 * rIn, topY, s1 * rIn);
    const tOut1 = project(c1 * rOut, topY, s1 * rOut);
    const tOut0 = project(c0 * rOut, topY, s0 * rOut);

    const dotOut = cm * camSinY + sm * camCosY;
    if (dotOut >= 0) {
      const bOut1 = project(c1 * rOut, baseY, s1 * rOut);
      const bOut0 = project(c0 * rOut, baseY, s0 * rOut);
      const lfOut = lightFactor(cm, 0.15, sm);
      fillQuad2D(bOut1.x, bOut1.y, bOut0.x, bOut0.y, tOut0.x, tOut0.y, tOut1.x, tOut1.y, shade(stoneCol, lfOut));
    } else {
      const bIn0 = project(c0 * rIn, baseY, s0 * rIn);
      const bIn1 = project(c1 * rIn, baseY, s1 * rIn);
      const lfIn = lightFactor(-cm, 0.12, -sm);
      fillQuad2D(bIn0.x, bIn0.y, bIn1.x, bIn1.y, tIn1.x, tIn1.y, tIn0.x, tIn0.y, shade(stoneCol, lfIn));
    }

    fillQuad2D(tIn0.x, tIn0.y, tIn1.x, tIn1.y, tOut1.x, tOut1.y, tOut0.x, tOut0.y, shade(topCol, 1.06));

    if (!isBreached && seg.isInnerGate) {
      const gp = project(cm * rOut, baseY + h * 0.25, sm * rOut);
      ctx.fillStyle = '#15100c';
      ctx.beginPath();
      ctx.arc(gp.x, gp.y, Math.max(2.5, 4.8 * gp.scale), Math.PI, 0);
      ctx.fill();
    }
  }

  /** 突出部瓮城墙段快速绘制 */
  function drawBastionWallQuadFast(seg, h, stoneCol, topCol, showGateArch) {
    const { p0, p1, q0, q1, baseY, nx, nz } = seg;
    const topY = baseY + h;

    const t0 = project(p0.x, topY, p0.z);
    const t1 = project(p1.x, topY, p1.z);
    const t2 = project(q1.x, topY, q1.z);
    const t3 = project(q0.x, topY, q0.z);

    const dotOut = nx * camSinY + nz * camCosY;
    if (dotOut >= 0) {
      const b2 = project(q1.x, baseY, q1.z);
      const b3 = project(q0.x, baseY, q0.z);
      fillQuad2D(b2.x, b2.y, b3.x, b3.y, t3.x, t3.y, t2.x, t2.y, shade(stoneCol, lightFactor(nx, 0.18, nz)));
    } else {
      const b0 = project(p0.x, baseY, p0.z);
      const b1 = project(p1.x, baseY, p1.z);
      fillQuad2D(b0.x, b0.y, b1.x, b1.y, t1.x, t1.y, t0.x, t0.y, shade(stoneCol, lightFactor(-nx, 0.15, -nz)));
    }

    fillQuad2D(t0.x, t0.y, t1.x, t1.y, t2.x, t2.y, t3.x, t3.y, shade(topCol, 1.08));

    if (showGateArch) {
      const gp = project((q0.x + q1.x) * 0.5, baseY + h * 0.28, (q0.z + q1.z) * 0.5);
      ctx.fillStyle = '#140f0c';
      ctx.beginPath();
      ctx.arc(gp.x, gp.y, Math.max(2.8, 5.2 * gp.scale), Math.PI, 0);
      ctx.fill();
    }
  }

  /* ======================= 4. 网格地块3D微缩生态景观与玩家建筑（含视锥体裁剪与空间采样） ======================= */
  function collectTilePropsAndBuildings(items) {
    T.ensure();
    const s = G.state;
    if (!s) return;
    const gp = E.district('greyport');
    const southFallen = !!(gp && gp.fallen);

    // 1) 王都中心米特拉斯圣殿（位于 r=0 原点高地，2倍宏伟尺度）
    const y0 = groundY(0);
    const pPalace = project(0, y0 + 24, 0);
    if (pPalace.x > -120 && pPalace.x < W + 120 && pPalace.y > -120 && pPalace.y < H + 120) {
      items.push({
        depth: pPalace.depth,
        draw: () => {
          drawCylinder3D(0, y0, 0, 32, 36, 8, 12, [128, 114, 92], [156, 140, 114]);
          drawCylinder3D(0, y0 + 8, 0, 21, 24, 16, 10, [158, 142, 116], [186, 166, 132]);
          drawCylinder3D(0, y0 + 24, 0, 7.5, 18, 13, 8, [198, 162, 88], [235, 198, 115]);
          drawCylinder3D(0, y0 + 37, 0, 0.6, 3.5, 15, 6, [235, 198, 112], [250, 224, 150]);
        },
      });
    }

    // 2) 建立 tileId -> 玩家建筑 映射
    const buildingByTile = {};
    s.districts.forEach((d) => {
      if (d.fallen) return;
      d.buildings.forEach((b) => {
        const def = D.buildings[b.type];
        if (!def || def.onWall) return;
        if (b.tileId != null) {
          buildingByTile[b.tileId] = { b, d, def };
        }
      });
    });

    // 3) 遍历当前帧在视锥体内的可见地块（120×120 高密度网格下采用棋盘格空间采样，保证精致疏密与 60FPS 帧率）
    for (let k = 0; k < T.tiles.length; k++) {
      const tile = T.tiles[k];
      if (tile._vis === false) continue;

      const surfY = tile.y != null ? tile.y : groundY(tile.r) + tile.e;
      const isFallenTile = southFallen && tile.bastion === 'greyport';
      const bEntry = buildingByTile[tile.id];

      if (bEntry && !isFallenTile) {
        const p = project(tile.x, surfY + 4, tile.z);
        items.push({
          depth: p.depth,
          draw: () => drawBuildingModel(tile.x, surfY, tile.z, tile.deg * DEG, bEntry.b.type, bEntry.b.left > 0),
        });
        continue;
      }

      // 120×120 高精度网格空间锚点采样：避免相邻细格 3D 模型互相穿插遮挡，同时保持 60FPS 极速渲染
      const isAnchor = (tile.i & 1) === 0 && (tile.j & 1) === 0;
      const isHalfAnchor = ((tile.i + tile.j) & 1) === 0;

      switch (tile.type) {
        case 'giantforest': {
          if (isAnchor || (isHalfAnchor && tile.variant > 0.55)) {
            const p = project(tile.x, surfY + 10, tile.z);
            items.push({ depth: p.depth, draw: () => drawGiantForestTile(tile, surfY) });
          }
          break;
        }
        case 'forest': {
          if (isAnchor && (tile.variant > 0.45 || tile.subType === 'glow_fungi')) {
            const p = project(tile.x, surfY + 3.5, tile.z);
            items.push({ depth: p.depth, draw: () => drawForestTile(tile, surfY) });
          }
          break;
        }
        case 'mountain': {
          if (isAnchor || (isHalfAnchor && tile.variant > 0.65)) {
            const p = project(tile.x, surfY + 6, tile.z);
            items.push({ depth: p.depth, draw: () => drawMountainPeakTile(tile, surfY) });
          }
          break;
        }
        case 'hill': {
          if (isAnchor && (tile.subType === 'wind_belfry' || tile.variant > 0.52)) {
            const p = project(tile.x, surfY + 4, tile.z);
            items.push({ depth: p.depth, draw: () => drawHillTile3D(tile, surfY) });
          }
          break;
        }
        case 'crystal': {
          if (isAnchor || (isHalfAnchor && tile.variant > 0.58)) {
            const p = project(tile.x, surfY + 5, tile.z);
            items.push({ depth: p.depth, draw: () => drawCrystalCluster3D(tile, surfY) });
          }
          break;
        }
        case 'ruins': {
          if (isAnchor || (isHalfAnchor && tile.variant > 0.58)) {
            const p = project(tile.x, surfY + 5, tile.z);
            items.push({ depth: p.depth, draw: () => drawRuinsTile3D(tile, surfY) });
          }
          break;
        }
        case 'crater': {
          if (isAnchor || (isHalfAnchor && tile.variant > 0.58)) {
            const p = project(tile.x, surfY + 5, tile.z);
            items.push({ depth: p.depth, draw: () => drawCraterTile3D(tile, surfY) });
          }
          break;
        }
        case 'farm': {
          if (isAnchor && ((tile.subType === 'windmill' && tile.variant > 0.68) || (tile.subType === 'vineyard' && tile.variant > 0.72))) {
            const p = project(tile.x, surfY + 4, tile.z);
            items.push({ depth: p.depth, draw: () => drawFarmFeature3D(tile, surfY) });
          }
          break;
        }
        case 'plains': {
          if (
            isAnchor &&
            ((tile.subType === 'aqueduct' && tile.variant > 0.58) ||
              (tile.subType === 'megalith' && tile.variant > 0.68) ||
              (tile.subType === 'warhorse_stud' && tile.variant > 0.74))
          ) {
            const p = project(tile.x, surfY + 3.5, tile.z);
            items.push({ depth: p.depth, draw: () => drawPlainsFeature3D(tile, surfY) });
          }
          break;
        }
        case 'river':
        case 'lake': {
          if (
            isAnchor &&
            (tile.subType === 'wall_sluice' ||
              tile.subType === 'sunken_belfry' ||
              (tile.subType === 'waterwheel_mill' && tile.variant > 0.62) ||
              (tile.subType === 'barge_canal' && tile.variant > 0.68) ||
              (tile.subType === 'geothermal_spring' && tile.variant > 0.62))
          ) {
            const p = project(tile.x, surfY + 3, tile.z);
            items.push({ depth: p.depth, draw: () => drawWaterFeature3D(tile, surfY) });
          }
          break;
        }
        case 'wall': {
          if (isAnchor && tile.subType === 'steam_lift' && tile.variant > 0.76) {
            const p = project(tile.x, surfY + 8, tile.z);
            items.push({ depth: p.depth, draw: () => drawWallSteamLift3D(tile, surfY) });
          }
          break;
        }
        case 'city':
        case 'town':
        case 'capital': {
          if ((tile.type !== 'capital' || tile.r > 38) && (isAnchor || (isHalfAnchor && tile.variant > 0.64))) {
            const p = project(tile.x, surfY + 3.5, tile.z);
            items.push({ depth: p.depth, draw: () => drawUrbanClusterTile(tile, surfY, isFallenTile) });
          }
          break;
        }
        case 'bridge': {
          if (isHalfAnchor) {
            const p = project(tile.x, surfY + 1.5, tile.z);
            items.push({ depth: p.depth, draw: () => drawBridgeTile(tile, surfY) });
          }
          break;
        }
        default:
          break;
      }
    }

    // 4) 四条王立十字干道上的动态装甲蒸汽军需列车
    [0, 90, 180, 270].forEach((degDir, idx) => {
      const a = degDir * DEG;
      const tPhase = (animTime * 0.12 + idx * 0.25) % 1;
      const pingPong = tPhase < 0.5 ? tPhase * 2 : (1 - tPhase) * 2;
      const rTrain = 96 + pingPong * (WALL_R[2] - 116);
      const tx = Math.cos(a) * rTrain;
      const tz = Math.sin(a) * rTrain;
      const ty = T.heightAt ? T.heightAt(tx, tz) : groundY(rTrain);
      const pT = project(tx, ty + 2, tz);
      if (pT.x < -40 || pT.x > W + 40 || pT.y < -40 || pT.y > H + 40) return;
      items.push({
        depth: pT.depth,
        draw: () => {
          drawBox3D(tx, ty + 0.2, tz, 6.2, 2.8, 2.8, a, [52, 58, 66], [185, 148, 72], 0.5);
          const puffP = project(tx, ty + 4.4 + Math.sin(animTime * 6 + idx) * 0.8, tz);
          ctx.fillStyle = 'rgba(235, 235, 240, 0.55)';
          ctx.beginPath();
          ctx.arc(puffP.x, puffP.y, Math.max(1.8, 3.2 * puffP.scale), 0, Math.PI * 2);
          ctx.fill();
        },
      });
    });

    // 5) 城墙顶部防御建筑（弩炮塔、瞭望塔、母息共鸣塔）
    s.districts.forEach((d) => {
      if (d.fallen || d.ring < 1) return;
      const rWall = WALL_R[d.ring];
      const wY = groundY(rWall) + WALL_H;
      const wallBuildings = d.buildings.filter((b) => D.buildings[b.type] && D.buildings[b.type].onWall);
      wallBuildings.forEach((b, idx) => {
        let wx, wz, rot;
        if (d.isBastion) {
          const u = ((idx + 1) / (wallBuildings.length + 1) - 0.5) * 1.2;
          const pt = bastionCurvePoint(d.ring, d.bastionAngle * DEG, u, 0);
          wx = pt.x; wz = pt.z; rot = d.bastionAngle * DEG;
        } else {
          const span = E.sectorSpan(d.ring, d.idx);
          const ang = (span[0] + (span[1] - span[0]) * ((idx + 1) / (wallBuildings.length + 1))) * DEG;
          wx = Math.cos(ang) * rWall;
          wz = Math.sin(ang) * rWall;
          rot = ang;
        }
        const p = project(wx, wY + 5, wz);
        if (p.x < -60 || p.x > W + 60 || p.y < -60 || p.y > H + 60) return;
        items.push({
          depth: p.depth,
          draw: () => drawBuildingModel(wx, wY, wz, rot, b.type, b.left > 0),
        });
      });
    });
  }

  /** 80m 巨大树之森：参天巨木 + 树冠悬索平台 / 根系太古琥珀 */
  function drawGiantForestTile(tile, surfY) {
    const sc = 1.0 + tile.variant * 0.2;
    const trunkH = 14.5 * sc;
    drawCylinder3D(tile.x, surfY, tile.z, 0.85 * sc, 1.45 * sc, trunkH, 5, [74, 52, 36], [62, 44, 30]);
    drawCylinder3D(tile.x, surfY + trunkH - 1.5, tile.z, 0.5, 4.8 * sc, 6.5 * sc, 6, [24, 66, 36], [36, 88, 48]);
    drawCylinder3D(tile.x, surfY + trunkH + 3.0 * sc, tile.z, 0.3, 3.3 * sc, 4.8 * sc, 6, [32, 82, 44], [46, 104, 58]);

    if (tile.subType === 'canopy_fort') {
      drawBox3D(tile.x + 1.8, surfY + 10.5, tile.z, 4.4, 1.2, 3.8, tile.variant, [138, 102, 62], [178, 142, 84], 0);
    } else if (tile.subType === 'amber_root') {
      drawCylinder3D(tile.x + 1.8, surfY, tile.z - 1.2, 0.5, 1.7, 3.0, 5, [225, 158, 38], [250, 205, 88]);
    }
  }

  /** 普通林地：黑松林簇 / 荧光巨菌 / 伐木场木垛 */
  function drawForestTile(tile, surfY) {
    const ox = (tile.variant - 0.5) * 2.6;
    const oz = (((tile.variant * 7) % 1) - 0.5) * 2.6;
    const tx = tile.x + ox, tz = tile.z + oz;
    drawCylinder3D(tx, surfY, tz, 0.35, 0.65, 2.0, 4, [80, 56, 38], [68, 48, 32]);
    drawCylinder3D(tx, surfY + 1.6, tz, 0.25, 2.4, 4.8, 5, [40, 78, 42], [54, 98, 54]);

    if (tile.subType === 'glow_fungi') {
      drawCylinder3D(tile.x - 1.5, surfY, tile.z + 1.1, 1.3, 0.45, 1.9, 5, [58, 168, 196], [110, 235, 250]);
    }
  }

  /** 崇山矿脉：雪顶岩峰 + 赤焰高炉 / 云巅观星台 */
  function drawMountainPeakTile(tile, surfY) {
    const h = 6.5 + tile.variant * 5.0;
    const r = 4.2 + tile.variant * 1.4;
    drawCylinder3D(tile.x, surfY - 0.5, tile.z, 0.8, r, h, 5, [104, 98, 92], [218, 222, 228]);
    if (tile.subType === 'iron_furnace') {
      drawCylinder3D(tile.x + 2.2, surfY, tile.z + 1.5, 0.9, 1.3, 4.8, 5, [68, 58, 54], [235, 95, 42]);
    } else if (tile.subType === 'snow_observatory') {
      drawCylinder3D(tile.x, surfY + h - 0.6, tile.z, 1.2, 1.5, 2.2, 6, [188, 162, 98], [235, 205, 125]);
    }
  }

  /** 风铃丘陵：悬崖风铃修院 / 白石阶梯矿场 */
  function drawHillTile3D(tile, surfY) {
    if (tile.subType === 'wind_belfry') {
      drawBox3D(tile.x, surfY, tile.z, 3.2, 4.5, 3.0, tile.variant, [212, 206, 194], [198, 164, 82], 2.2);
    } else {
      drawCylinder3D(tile.x, surfY - 0.3, tile.z, 1.4, 3.4, 3.6, 5, [132, 120, 92], [154, 142, 108]);
    }
  }

  /** 💎 冰爆石气脉晶洞：发光幽蓝晶柱群 */
  function drawCrystalCluster3D(tile, surfY) {
    const glowP = project(tile.x, surfY + 2.5, tile.z);
    const rad = Math.max(4, 8.5 * glowP.scale);
    ctx.fillStyle = 'rgba(90, 235, 255, 0.28)';
    ctx.beginPath();
    ctx.arc(glowP.x, glowP.y, rad, 0, Math.PI * 2);
    ctx.fill();

    const colMain = tile.subType === 'prism_geode' ? [118, 195, 245] : [64, 210, 238];
    const colCap = [185, 250, 255];
    drawCylinder3D(tile.x, surfY, tile.z, 0.35, 1.9, 6.8 + tile.variant * 2.0, 5, colMain, colCap);
    drawCylinder3D(tile.x - 1.8, surfY, tile.z + 1.1, 0.25, 1.2, 4.2, 4, [48, 178, 215], colCap);
  }

  /** 🏛 墙前先民遗迹：黑曜方尖碑 / 沉没石拱禁书库 */
  function drawRuinsTile3D(tile, surfY) {
    if (tile.subType === 'prewall_obelisk') {
      drawBox3D(tile.x, surfY, tile.z, 3.8, 1.2, 3.8, 0.2, [138, 128, 148], [162, 150, 174], 0);
      drawCylinder3D(tile.x, surfY + 1.2, tile.z, 0.35, 1.45, 8.2, 4, [76, 68, 92], [218, 186, 112]);
    } else {
      drawBox3D(tile.x, surfY, tile.z, 4.8, 3.2, 4.2, tile.variant, [142, 132, 152], [116, 98, 136], 1.4);
    }
  }

  /** 🦴 远古王虫骸骨陨坑：五十米森白肋骨拱门 / 琥珀信息素晶坑 */
  function drawCraterTile3D(tile, surfY) {
    const boneCol = [224, 214, 196];
    const boneCap = [242, 234, 218];
    drawBox3D(tile.x - 1.9, surfY, tile.z - 1.2, 0.9, 4.6, 0.8, 0.35, boneCol, boneCap, 0.9);
    drawBox3D(tile.x + 1.9, surfY, tile.z - 1.2, 0.9, 4.6, 0.8, -0.35, boneCol, boneCap, 0.9);
    drawBox3D(tile.x - 1.9, surfY, tile.z + 1.2, 0.9, 4.2, 0.8, 0.35, boneCol, boneCap, 0.9);
    drawBox3D(tile.x + 1.9, surfY, tile.z + 1.2, 0.9, 4.2, 0.8, -0.35, boneCol, boneCap, 0.9);
    if (tile.subType === 'chitin_crater') {
      drawCylinder3D(tile.x, surfY, tile.z, 0.5, 1.8, 3.2, 5, [196, 118, 168], [245, 178, 210]);
    }
  }

  /** 🌾 农田特色微景观：动态旋转四叶大风车 / 紫藤葡萄庄园 */
  function drawFarmFeature3D(tile, surfY) {
    if (tile.subType === 'windmill') {
      drawCylinder3D(tile.x, surfY, tile.z, 1.1, 1.8, 5.6, 5, [178, 164, 140], [148, 72, 48]);
      const hubP = project(tile.x, surfY + 4.6, tile.z);
      const bladeLen = Math.max(3.5, 6.2 * hubP.scale);
      ctx.strokeStyle = '#f5ecd8';
      ctx.lineWidth = Math.max(1.2, 1.8 * hubP.scale);
      ctx.beginPath();
      for (let b = 0; b < 4; b++) {
        const ang = animTime * 1.6 + tile.id + (b * Math.PI) / 2;
        ctx.moveTo(hubP.x, hubP.y);
        ctx.lineTo(hubP.x + Math.cos(ang) * bladeLen, hubP.y + Math.sin(ang) * bladeLen);
      }
      ctx.stroke();
    } else if (tile.subType === 'vineyard') {
      drawBox3D(tile.x - 1.2, surfY, tile.z, 3.4, 3.2, 2.8, tile.variant, [186, 172, 148], [136, 58, 82], 1.6);
    }
  }

  /** 🌿 原野牧场微景观：罗马双层引水高架渠 / 先民巨石阵 / 战马牧场 */
  function drawPlainsFeature3D(tile, surfY) {
    if (tile.subType === 'aqueduct') {
      const rot = tile.deg * DEG;
      drawBox3D(tile.x, surfY, tile.z, 8.6, 3.6, 2.2, rot, [172, 164, 148], [74, 148, 196], 0);
    } else if (tile.subType === 'megalith') {
      drawCylinder3D(tile.x - 1.8, surfY, tile.z, 0.5, 0.7, 3.6, 4, [142, 138, 132], [168, 164, 156]);
      drawCylinder3D(tile.x + 1.8, surfY, tile.z, 0.5, 0.7, 3.6, 4, [142, 138, 132], [168, 164, 156]);
    } else if (tile.subType === 'warhorse_stud') {
      drawBox3D(tile.x, surfY, tile.z, 3.8, 2.6, 3.0, tile.variant, [148, 108, 68], [162, 82, 52], 1.4);
    }
  }

  /** 💧 水道与镜湖微景观 */
  function drawWaterFeature3D(tile, surfY) {
    if (tile.subType === 'wall_sluice') {
      drawBox3D(tile.x, surfY, tile.z, 6.2, 4.2, 3.2, tile.deg * DEG, [98, 104, 112], [136, 142, 150], 0);
    } else if (tile.subType === 'sunken_belfry') {
      drawBox3D(tile.x, surfY, tile.z, 2.6, 4.8, 2.6, 0.4, [146, 154, 162], [86, 128, 152], 2.8);
    } else if (tile.subType === 'waterwheel_mill') {
      drawBox3D(tile.x - 1.2, surfY + 0.3, tile.z, 3.0, 2.8, 2.6, tile.variant, [138, 104, 68], [148, 68, 48], 1.4);
    } else if (tile.subType === 'barge_canal') {
      const drift = Math.sin(animTime * 1.2 + tile.id) * 1.2;
      drawBox3D(tile.x + drift, surfY + 0.2, tile.z, 3.8, 1.1, 1.8, tile.deg * DEG, [122, 84, 52], [238, 232, 218], 2.0);
    } else if (tile.subType === 'geothermal_spring') {
      const mistP = project(tile.x, surfY + 2.2, tile.z);
      ctx.fillStyle = 'rgba(225, 245, 255, 0.30)';
      ctx.beginPath();
      ctx.arc(mistP.x, mistP.y, Math.max(3, 6.0 * mistP.scale), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** 🛗 50米巨墙垂直蒸汽升降塔 */
  function drawWallSteamLift3D(tile, surfY) {
    drawBox3D(tile.x, surfY, tile.z, 3.2, WALL_H * 0.92, 3.2, tile.deg * DEG, [88, 84, 78], [198, 162, 88], 1.2);
  }

  /** 🏙 王都 / 城壁都市 / 腹地村镇 / 灰港虫茧 3D 建筑群 */
  function drawUrbanClusterTile(tile, surfY, isFallen) {
    if (isFallen) {
      drawBox3D(tile.x - 1.2, surfY, tile.z, 3.0, 2.2, 2.6, tile.variant, [72, 54, 48], [58, 34, 30], 0.4);
      if (tile.subType === 'hive_spire') {
        drawCylinder3D(tile.x + 1.4, surfY, tile.z + 0.8, 0.5, 2.0, 5.6, 5, [186, 68, 42], [245, 162, 54]);
      }
      return;
    }

    if (tile.subType === 'underground_shaft') {
      drawCylinder3D(tile.x, surfY, tile.z, 2.5, 2.7, 1.4, 6, [64, 68, 74], [72, 215, 210]);
      return;
    }
    if (tile.subType === 'royal_conservatory') {
      drawCylinder3D(tile.x, surfY, tile.z, 2.2, 3.4, 4.6, 6, [145, 205, 195], [195, 240, 235]);
      return;
    }
    if (tile.subType === 'clock_plaza') {
      drawBox3D(tile.x, surfY, tile.z, 2.2, 8.2, 2.2, 0, [168, 152, 128], [218, 178, 82], 2.4);
      return;
    }
    if (tile.subType === 'refugee_brazier') {
      drawCylinder3D(tile.x, surfY, tile.z, 1.1, 1.6, 5.0, 5, [72, 64, 60], [245, 128, 48]);
      return;
    }

    const isCity = tile.type === 'city' || tile.type === 'capital';
    const wallCol = isCity ? [178, 164, 142] : [156, 142, 122];
    const roofCol = tile.type === 'capital' ? [184, 142, 68] : [162, 72, 52];
    const h1 = isCity ? 4.4 + tile.variant * 2.0 : 3.2 + tile.variant * 1.2;
    drawBox3D(tile.x, surfY, tile.z, 3.6, h1, 3.0, tile.variant * 1.5, wallCol, roofCol, 1.6);
  }

  /** 石拱桥 3D 桥面 */
  function drawBridgeTile(tile, surfY) {
    drawBox3D(tile.x, surfY + 0.2, tile.z, 7.5, 1.6, 4.2, tile.deg * DEG, [162, 150, 132], [186, 174, 152], 0);
  }

  /** 玩家建造的专属3D建筑模型 */
  function drawBuildingModel(x, y, z, rot, type, underConstruction) {
    if (underConstruction) {
      drawBox3D(x, y, z, 5.2, 4.2, 5.2, rot, [125, 102, 68], [155, 128, 84], 0);
      return;
    }
    switch (type) {
      case 'farm':
        drawBox3D(x - 1.4, y, z, 4.2, 3.8, 3.6, rot, [168, 142, 98], [152, 72, 46], 2.0);
        drawCylinder3D(x + 2.0, y, z + 1.0, 1.1, 1.5, 5.6, 5, [182, 168, 142], [140, 68, 46]);
        break;
      case 'greenhouse':
        drawBox3D(x, y, z, 6.2, 4.2, 4.8, rot, [138, 188, 182], [178, 232, 225], 1.8);
        break;
      case 'fishery':
        drawBox3D(x, y + 0.4, z, 5.4, 3.2, 4.0, rot, [138, 116, 88], [76, 118, 148], 1.8);
        break;
      case 'lumber':
        drawBox3D(x, y, z, 5.6, 3.6, 4.4, rot, [128, 94, 58], [96, 66, 38], 1.8);
        break;
      case 'quarry':
        drawBox3D(x, y, z, 6.0, 4.6, 5.0, rot, [126, 122, 116], [96, 92, 88], 1.2);
        break;
      case 'workshop':
        drawBox3D(x, y, z, 6.4, 5.2, 5.2, rot, [128, 108, 92], [88, 68, 56], 2.0);
        drawCylinder3D(x + 1.8, y + 5.0, z - 1.2, 0.85, 1.05, 5.5, 5, [72, 66, 62], [46, 42, 40]);
        break;
      case 'housing':
        drawBox3D(x, y, z, 5.4, 4.8, 4.2, rot, [166, 152, 132], [158, 72, 52], 2.0);
        break;
      case 'market':
        drawBox3D(x, y, z, 6.6, 3.8, 5.6, rot, [188, 162, 118], [186, 82, 54], 1.8);
        break;
      case 'tavern':
        drawBox3D(x, y, z, 5.6, 4.8, 4.8, rot, [156, 122, 86], [138, 62, 48], 2.4);
        break;
      case 'shrine':
        drawCylinder3D(x, y, z, 2.8, 3.4, 6.6, 6, [176, 166, 148], [206, 172, 98]);
        break;
      case 'cathedral':
        drawBox3D(x, y, z, 7.2, 7.6, 5.8, rot, [188, 178, 162], [212, 176, 98], 4.2);
        break;
      case 'manor':
        drawBox3D(x, y, z, 7.0, 5.8, 5.8, rot, [178, 164, 144], [128, 68, 92], 2.8);
        break;
      case 'barracks':
        drawBox3D(x, y, z, 6.8, 5.2, 5.6, rot, [122, 116, 110], [146, 54, 48], 1.6);
        break;
      case 'clinic':
      case 'hospital':
        drawBox3D(x, y, z, 6.0, 4.8, 5.0, rot, [192, 188, 180], [92, 146, 116], 1.8);
        break;
      case 'academy':
        drawCylinder3D(x, y, z, 3.6, 4.0, 6.8, 8, [152, 146, 138], [98, 136, 168]);
        break;
      case 'tower':
        drawCylinder3D(x, y, z, 2.1, 2.6, 6.5, 5, [118, 112, 104], [86, 78, 70]);
        break;
      case 'watchtower':
        drawCylinder3D(x, y, z, 1.6, 2.1, 9.5, 5, [138, 126, 108], [176, 142, 78]);
        break;
      case 'beacon':
        drawCylinder3D(x, y, z, 2.2, 3.2, 12.0, 6, [166, 148, 116], [110, 215, 225]);
        break;
      default:
        drawBox3D(x, y, z, 5.0, 4.5, 5.0, rot, [154, 144, 130], [142, 78, 58], 1.8);
    }
  }

  /* ======================= 5. 南部突出部专属硝烟粒子与云层 ======================= */
  function drawAtmosphereAndSmoke() {
    const s = G.state;
    const gp = s ? E.district('greyport') : null;
    const southFallen = !!(gp && gp.fallen);

    if (southFallen) {
      const bCfg = BASTION_CFG[3];
      const bCenterR = WALL_R[3] + bCfg.outLen * 0.52;
      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        pt.y += pt.vy;
        pt.x += pt.vx;
        pt.z += pt.vz;
        if (pt.y > 70) {
          pt.y = 2;
          const ang = (90 + (Math.random() - 0.5) * 8) * DEG;
          const r = bCenterR + (Math.random() - 0.5) * bCfg.outLen * 0.85;
          pt.x = Math.cos(ang) * r;
          pt.z = Math.sin(ang) * r;
        }
        const proj = project(pt.x, pt.y, pt.z);
        if (proj.x < 0 || proj.x > W || proj.y < 0 || proj.y > H) continue;
        const alpha = Math.max(0, 1 - pt.y / 70);
        ctx.fillStyle = pt.ember
          ? `rgba(255, 160, 48, ${(alpha * 0.85).toFixed(2)})`
          : `rgba(28, 22, 20, ${(alpha * 0.42).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, Math.max(1.5, pt.size * (pt.ember ? 0.45 : 1.35) * proj.scale), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.fillStyle = 'rgba(235, 228, 215, 0.06)';
    for (let i = 0; i < clouds.length; i++) {
      const cl = clouds[i];
      cl.ang += cl.speed;
      const p = project(Math.cos(cl.ang) * cl.r, cl.y, Math.sin(cl.ang) * cl.r);
      if (p.x < -80 || p.x > W + 80 || p.y < -80 || p.y > H + 80) continue;
      const rad = cl.size * p.scale;
      if (rad < 4) continue;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rad * 1.4, rad * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /* ======================= 6. 标签、3D罗盘与画布快捷控制面板 ======================= */
  function drawOverlayLabels() {
    const s = G.state;
    if (!s) return;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 1) 虫潮来袭红色脉冲3D箭头
    const tide = s.swarm.tide;
    if (tide && tide.targets) {
      const pulse = 0.65 + 0.35 * Math.sin(animTime * 4.5);
      tide.targets.forEach((tg) => {
        if (!tg.seen) return;
        const span = E.sectorSpan(3, tg.dir);
        const ang = ((span[0] + span[1]) * 0.5) * DEG;
        const rStart = WALL_R[3] + 92;
        const rEnd = WALL_R[3] + 28;
        const p1 = project(Math.cos(ang) * rStart, 24, Math.sin(ang) * rStart);
        const p2 = project(Math.cos(ang) * rEnd, WALL_H + 8, Math.sin(ang) * rEnd);

        ctx.strokeStyle = `rgba(235, 65, 52, ${pulse.toFixed(2)})`;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        ctx.fillStyle = '#ff6b5b';
        ctx.font = 'bold 12px "Microsoft YaHei", sans-serif';
        ctx.fillText(`⚠️ 虫潮 ${tg.strength}`, p1.x, p1.y - 12);
      });
    }

    // 2) 墙外远征遗址图标
    for (const id in D.sites) {
      const st = s.sites[id];
      if (!st || !st.known) continue;
      const site = D.sites[id];
      const rad = site.angle * DEG;
      const r = WALL_R[3] + 76;
      const p = project(Math.cos(rad) * r, 8, Math.sin(rad) * r);
      if (p.x < 10 || p.x > W - 10 || p.y < 10 || p.y > H - 10) continue;
      const isHov = M.hover && M.hover.kind === 'site' && M.hover.id === id;

      ctx.fillStyle = st.explored ? 'rgba(90, 82, 72, 0.85)' : isHov ? '#ffd166' : '#e0a84b';
      ctx.beginPath();
      ctx.arc(p.x, p.y, isHov ? 9 : 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '11px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = st.explored ? '#8c8275' : '#f4d58d';
      ctx.fillText(`🧭 ${site.name}`, p.x, p.y + 15);
    }

    // 3) 王都、12座突出区瓮城及主要地标铭牌
    const selDistrictId = G.ui ? G.ui.selectedDistrict : null;
    s.districts.forEach((d) => {
      const isHighlightBastion = d.isBastion || d.ring === 0 || d.hasGiantForest;
      const isSel = d.id === selDistrictId;
      if (!isHighlightBastion && !isSel && M.cam.zoom < 1.28) return;

      const center = T.districtCenter(d.id);
      const cR = Math.hypot(center.x, center.z);
      const elev = (d.ring === 0 ? 48 : d.isBastion ? 18 : 12) + groundY(cR);
      const p = project(center.x, elev, center.z);
      if (p.x < 30 || p.x > W - 30 || p.y < 24 || p.y > H - 30) return;

      const isSouthFallenBastion = d.id === 'greyport' && d.fallen;
      const shortName = d.name.includes('·') ? d.name.split('·')[1] : d.name;
      const title = isSouthFallenBastion ? `🔥 ${shortName}【沦陷区】` : d.isBastion ? `🛡️ ${shortName}` : shortName;

      ctx.font = `${isSel || isSouthFallenBastion ? 'bold 12px' : '11px'} "Microsoft YaHei", sans-serif`;
      const tw = ctx.measureText(title).width + 14;
      const th = 20;

      ctx.fillStyle = isSouthFallenBastion
        ? 'rgba(78, 18, 16, 0.88)'
        : isSel
        ? 'rgba(54, 42, 22, 0.92)'
        : 'rgba(18, 16, 14, 0.76)';
      ctx.fillRect(p.x - tw * 0.5, p.y - th * 0.5, tw, th);

      ctx.strokeStyle = isSouthFallenBastion
        ? '#ff5a4f'
        : isSel
        ? '#f3c668'
        : d.isBastion
        ? 'rgba(215, 175, 105, 0.55)'
        : 'rgba(160, 145, 120, 0.35)';
      ctx.lineWidth = isSel || isSouthFallenBastion ? 1.5 : 0.9;
      ctx.strokeRect(p.x - tw * 0.5, p.y - th * 0.5, tw, th);

      ctx.fillStyle = isSouthFallenBastion ? '#ffb3ad' : isSel ? '#ffe29a' : '#e8dec8';
      ctx.fillText(title, p.x, p.y + 0.5);
    });

    if (M.showScaleOverlay) {
      drawWallScaleMarkers();
    }
    drawInteractiveCompassAndPod();
    drawHoverTileHUD();
  }

  function drawWallScaleMarkers() {
    const specs = [
      { ring: 1, text: 'Wall Sina · 半径 250 km（19.6万 km²）', col: '#e8c97a' },
      { ring: 2, text: 'Wall Rose · 半径 380 km（25.7万 km²）', col: '#d4b483' },
      { ring: 3, text: 'Wall Maria · 半径 480 km（27.0万 km²）', col: '#c89b7b' },
    ];
    ctx.textAlign = 'left';
    ctx.font = 'bold 11px "Microsoft YaHei", sans-serif';
    specs.forEach((sp) => {
      const r = WALL_R[sp.ring];
      const ang = -55 * DEG - M.cam.yaw;
      const p = project(Math.cos(ang) * r, groundY(r) + WALL_H + 5, Math.sin(ang) * r);
      if (p.x < 20 || p.x > W - 180 || p.y < 20 || p.y > H - 40) return;
      ctx.fillStyle = 'rgba(12, 10, 9, 0.76)';
      const w = ctx.measureText(sp.text).width + 12;
      ctx.fillRect(p.x - 4, p.y - 9, w, 18);
      ctx.fillStyle = sp.col;
      ctx.fillText(sp.text, p.x + 2, p.y + 1);
    });
  }

  function drawInteractiveCompassAndPod() {
    M.hudButtons.length = 0;
    const cx = W - 52;
    const cy = 50;
    const r = 34;

    ctx.save();
    ctx.fillStyle = 'rgba(16, 14, 12, 0.88)';
    ctx.strokeStyle = 'rgba(212, 175, 102, 0.6)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    M.hudButtons.push({
      x: cx,
      y: cy,
      r: 12,
      action: () => {
        M.cam.tPitch = M.cam.tPitch > 1.1 ? 0.76 : 1.34;
        needsRedraw = true;
      },
    });
    ctx.fillStyle = 'rgba(212, 175, 102, 0.25)';
    ctx.beginPath();
    ctx.arc(cx, cy, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f5deb3';
    ctx.font = 'bold 9px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(M.cam.pitch > 1.1 ? '俯视' : '3D', cx, cy);

    const dirs = [
      { label: '北', worldAng: -Math.PI * 0.5, targetYaw: 0, col: '#ff7b6b' },
      { label: '东', worldAng: 0, targetYaw: -Math.PI * 0.5, col: '#d8ccb8' },
      { label: '南', worldAng: Math.PI * 0.5, targetYaw: Math.PI, col: '#f3c668' },
      { label: '西', worldAng: Math.PI, targetYaw: Math.PI * 0.5, col: '#d8ccb8' },
    ];
    dirs.forEach((d) => {
      const screenAng = d.worldAng + M.cam.yaw;
      const dx = cx + Math.cos(screenAng) * (r - 10);
      const dy = cy + Math.sin(screenAng) * (r - 10);
      M.hudButtons.push({
        x: dx,
        y: dy,
        r: 9,
        action: () => {
          M.cam.tYaw = d.targetYaw;
          needsRedraw = true;
        },
      });
      ctx.fillStyle = d.col;
      ctx.font = 'bold 10px "Microsoft YaHei", sans-serif';
      ctx.fillText(d.label, dx, dy);
    });

    const podBtns = [
      { label: '＋放大', x: W - 92, y: 94, w: 38, h: 22, act: () => { M.cam.tZoom = U.clamp(M.cam.tZoom * 1.18, 0.48, 3.85); needsRedraw = true; } },
      { label: '－缩小', x: W - 50, y: 94, w: 38, h: 22, act: () => { M.cam.tZoom = U.clamp(M.cam.tZoom / 1.18, 0.48, 3.85); needsRedraw = true; } },
      { label: '↺左旋', x: W - 92, y: 120, w: 38, h: 22, act: () => { M.cam.tYaw += 0.35; needsRedraw = true; } },
      { label: '↻右旋', x: W - 50, y: 120, w: 38, h: 22, act: () => { M.cam.tYaw -= 0.35; needsRedraw = true; } },
      { label: '📐俯仰', x: W - 92, y: 146, w: 38, h: 22, act: () => { M.cam.tPitch = M.cam.tPitch > 0.95 ? 0.52 : M.cam.tPitch + 0.28; needsRedraw = true; } },
      { label: '🎯复位', x: W - 50, y: 146, w: 38, h: 22, act: () => { M.resetView(); needsRedraw = true; } },
    ];
    ctx.font = '10px "Microsoft YaHei", sans-serif';
    podBtns.forEach((b) => {
      M.hudButtons.push({ x: b.x, y: b.y, w: b.w, h: b.h, action: b.act });
      ctx.fillStyle = 'rgba(18, 15, 12, 0.86)';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = 'rgba(212, 175, 102, 0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#e8dec8';
      ctx.fillText(b.label, b.x + b.w * 0.5, b.y + b.h * 0.5 + 0.5);
    });

    // 右键以鼠标位置为中心旋转时：实时绘制 3D 鼠标锚点陀螺准星
    if (isOrbitDragging && pointerDown) {
      const px = orbitScreenX, py = orbitScreenY;
      ctx.strokeStyle = 'rgba(245, 208, 125, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, 12, 0, Math.PI * 2);
      ctx.moveTo(px - 18, py);
      ctx.lineTo(px - 6, py);
      ctx.moveTo(px + 6, py);
      ctx.lineTo(px + 18, py);
      ctx.moveTo(px, py - 18);
      ctx.lineTo(px, py - 6);
      ctx.moveTo(px, py + 6);
      ctx.lineTo(px, py + 18);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 215, 128, 0.92)';
      ctx.beginPath();
      ctx.arc(px, py, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /** 左下角实时网格地块全息探测浮层 */
  function drawHoverTileHUD() {
    T.ensure();
    const tid = M.hoverTileId != null ? M.hoverTileId : G.ui ? G.ui.selectedTileId : null;
    if (tid == null || !T.tiles[tid]) return;
    const tile = T.tiles[tid];
    const tDef = D.terrainTypes[tile.type] || D.terrainTypes.plains;
    const bInfo = E.buildingAtTile ? E.buildingAtTile(tile.id) : null;
    const d = E.district(tile.owner);
    const isSouthFallen = tile.bastion === 'greyport' && d && d.fallen;

    const x = 14, y = H - 78;
    const w = 445, h = 64;
    ctx.save();
    ctx.fillStyle = 'rgba(14, 12, 10, 0.90)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = isSouthFallen ? '#e05347' : 'rgba(212, 175, 102, 0.65)';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(x, y, w, h);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 12px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#f5d996';
    const bText = bInfo
      ? ` · 🏛【${D.buildings[bInfo.building.type].name}${bInfo.building.left > 0 ? '(建)' : ''}】`
      : '';
    const actText = tile.action && !tile.actionDone ? ' · ⚡可执行指令' : '';
    ctx.fillText(
      `${tDef.icon} ${tile.title || tDef.name} [${tile.i},${tile.j}]${isSouthFallen ? ' 🔥沦陷' : ''}${bText}${actText}`,
      x + 10,
      y + 16
    );

    ctx.font = '11px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#e0c389';
    const syn = T.evaluateSynergy ? T.evaluateSynergy(tile, bInfo ? bInfo.building.type : null) : { tags: [] };
    const synLine = syn.tags.length ? syn.tags.slice(0, 2).join(' | ') : (tile.badge || tDef.name);
    ctx.fillText(`✦ ${tile.badge || tDef.name}  —  ${synLine}`, x + 10, y + 35);

    ctx.fillStyle = '#b9afa0';
    const realDistKm = Math.round((tile.r / WALL_R[3]) * 480);
    const surfY = tile.y != null ? tile.y : groundY(tile.r) + tile.e;
    const elevM = Math.round(surfY * 14 + 120);
    const slope = tile.slope || 0;
    const reliefTag =
      tile.type === 'mountain' || surfY > 42
        ? '崇山绝壁'
        : tile.type === 'river' || tile.type === 'lake' || tile.type === 'crater' || tile.type === 'crystal'
        ? '深切峡谷'
        : slope > 4.2
        ? '断崖阶地'
        : tile.ring === 0
        ? '王冠高台'
        : tile.ring === 1
        ? '希娜高地'
        : tile.ring === 2
        ? '罗塞台地'
        : '玛利亚盆地';
    ctx.fillText(
      `距王都 ${realDistKm} km · 海拔 ${elevM}m (${reliefTag}) · 辖区：${d ? d.name : ''}`,
      x + 10,
      y + 52
    );
    ctx.restore();
  }

  /* ======================= 主渲染循环与自适应帧率控制 ======================= */
  function updateCameraControls() {
    const c = M.cam;
    const panSpd = 7.5 / c.zoom;
    const rightX = camCosY, rightZ = -camSinY;
    const fwdX = camSinY, fwdZ = camCosY;

    let movedTarget = false;
    if (M.keys['w'] || M.keys['arrowup']) {
      c.tx -= fwdX * panSpd;
      c.tz -= fwdZ * panSpd;
      movedTarget = true;
    }
    if (M.keys['s'] || M.keys['arrowdown']) {
      c.tx += fwdX * panSpd;
      c.tz += fwdZ * panSpd;
      movedTarget = true;
    }
    if (M.keys['a'] || M.keys['arrowleft']) {
      c.tx -= rightX * panSpd;
      c.tz -= rightZ * panSpd;
      movedTarget = true;
    }
    if (M.keys['d'] || M.keys['arrowright']) {
      c.tx += rightX * panSpd;
      c.tz += rightZ * panSpd;
      movedTarget = true;
    }
    if (movedTarget) {
      setTargetPos(c.tx, c.tz);
    }

    if (M.keys['q']) { c.tYaw += 0.025; needsRedraw = true; }
    if (M.keys['e']) { c.tYaw -= 0.025; needsRedraw = true; }
    if (M.keys['r']) { c.tPitch = U.clamp(c.tPitch - 0.018, 0.38, 1.38); needsRedraw = true; }
    if (M.keys['f']) { c.tPitch = U.clamp(c.tPitch + 0.018, 0.38, 1.38); needsRedraw = true; }

    const lerp = 0.24;
    const dyaw = c.tYaw - c.yaw;
    const dpitch = c.tPitch - c.pitch;
    const dzoom = c.tZoom - c.zoom;
    const dx = c.tx - c.panX;
    const dy = c.ty - c.panY;
    const dz = c.tz - c.panZ;

    const camMoving =
      Math.abs(dyaw) > 1e-3 ||
      Math.abs(dpitch) > 1e-3 ||
      Math.abs(dzoom) > 1e-3 ||
      Math.abs(dx) > 0.08 ||
      Math.abs(dy) > 0.08 ||
      Math.abs(dz) > 0.08;

    if (camMoving) {
      c.yaw += dyaw * lerp;
      c.pitch += dpitch * lerp;
      c.zoom += dzoom * lerp;
      c.panX += dx * lerp;
      c.panY += dy * lerp;
      c.panZ += dz * lerp;
      needsRedraw = true;
    } else {
      c.yaw = c.tYaw;
      c.pitch = c.tPitch;
      c.zoom = c.tZoom;
      c.panX = c.tx;
      c.panY = c.ty;
      c.panZ = c.tz;
    }

    return camMoving;
  }

  function loop(now) {
    const camMoving = updateCameraControls();
    // 相机运动或拖拽时 60FPS 满帧响应；相机静止时每 85ms (~12FPS) 刷新一次微风车/列车/硝烟动画，大幅降低 CPU/GPU 负载
    const elapsed = (now || 0) - lastDrawStamp;
    if (needsRedraw || camMoving || pointerDown || elapsed > 85) {
      animTime += Math.min(0.05, Math.max(0.016, elapsed * 0.001 || 0.016));
      lastDrawStamp = now || 0;
      needsRedraw = false;
      M.draw();
    }
    requestAnimationFrame(loop);
  }

  M.draw = function () {
    if (!ctx || !G.state) return;
    syncCameraTrig();

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. 墙外荒原与背景
    drawWasteland();

    // 2. 墙内3D地形网格（顶点批量投影 + 预烘焙色值）
    drawTerrainGrid();

    // 3. 收集所有可见3D墙段、突出区瓮城、3D微缩地物与玩家建筑，按真实3D深度由远及近排序绘制
    const renderItems = [];
    collectWallRenderItems(renderItems);
    collectTilePropsAndBuildings(renderItems);
    renderItems.sort((a, b) => b.depth - a.depth);
    for (let i = 0; i < renderItems.length; i++) {
      renderItems[i].draw();
    }

    // 4. 南部突出部专属硝烟粒子与高空薄云
    drawAtmosphereAndSmoke();

    // 5. 标签、虫潮预警、3D罗盘+控制舱与左下角地块全息探针
    drawOverlayLabels();

    ctx.restore();
  };
})();
