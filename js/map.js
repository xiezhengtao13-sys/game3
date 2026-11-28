/* ============================================================
 * 《三墙之下：灰烬王座》 Civ VI / VII 级 WebGL2 PBR 3D 世界引擎 (map.js)
 *
 * 视觉架构：
 * 1. Three.js PBR + ACES 电影级色调映射 + 动态跟随焦点 PCFSoftShadowMap 实时阴影
 * 2. 连续 3D 地形网格 + GLSL 多生物群落笔触混合（麦田犁沟/石板街/断崖岩层/雪线/云影/战网格/选中金框）
 * 3. 自定义 GLSL 流动反光水域（浅碧→深蓝水深吸收、日照碎金波光、动态岸边白沫）
 * 4. 瑞利/米氏大气散射天空穹顶 + 丝绸卷云 + 远山剪影 + 三套昼夜氛围（黄金暮光 / 晴空盛昼 / 烬夜烽火）
 * 5. 石砌高光法线贴图三道 50m 巨墙 + 垛口/扶壁/24座双塔瓮城门楼 + 希干希纳双门破口废墟与体积硝烟
 * 6. InstancedMesh 批量绘制数千棵多层次松林、80m 参天巨树之森、雪顶山峰与红瓦半木城壁都市
 * 7. 20 种玩家建筑专属多部件 3D 微缩景观 + 旋转风车 + 蒸汽列车 + 河道白帆 + 冰爆晶洞 + 虫骸肋骨 + 清晰 HTML 世界铭牌
 * ============================================================ */
(function () {
  const U = G.util;
  const D = G.data;
  const E = G.engine;
  const T = G.terrain;
  const GEO = G.geo;
  const Gfx = G.gfx;
  const M = (G.map = {});

  const WALL_R = GEO.WALL_R;
  const WALL_H = GEO.WALL_H;
  const WALL_THICK = GEO.WALL_THICK;
  const BASTION_CFG = GEO.BASTION_CFG;
  const DEG = Math.PI / 180;

  /* ---------------- 公开状态与配置（兼容 ui.js / prologue.js / engine.js） ---------------- */
  M.selected = null;
  M.hover = null;
  M.hoverTileId = null;
  M.showGrid = false;          // 默认关闭网格线以展现纯净文明7式地景（按 G 或按钮可随时开启）
  M.showScaleOverlay = true;
  M.dragMode = 'pan';
  M.invertOrbit = false;
  M.timeOfDay = 'golden';      // 'golden' | 'noon' | 'dusk'
  M.keys = {};

  // 相机 Rig：yaw=0 表示位于正南(-X)望向正北(+X)，因此：上=北(0°)，右=东(90°)，下=南(180°灰港)，左=西(270°巨树林)
  M.cam = {
    yaw: 0.0,
    pitch: 0.68,
    dist: 1080,
    tx: -35,
    ty: 18,
    tz: 0,
    tYaw: 0.0,
    tPitch: 0.68,
    tDist: 1080,
    targetX: -35,
    targetY: 18,
    targetZ: 0,
    // 兼容旧代码读取 zoom
    get zoom() { return 1080 / Math.max(180, this.dist); },
    set zoom(v) { this.dist = U.clamp(1080 / Math.max(0.25, v), 190, 2150); },
    get tZoom() { return 1080 / Math.max(180, this.tDist); },
    set tZoom(v) { this.tDist = U.clamp(1080 / Math.max(0.25, v), 190, 2150); },
  };

  /* ---------------- 内部引擎引用 ---------------- */
  let canvas, holder, overlayEl, compassEl, probeEl;
  let renderer, scene, camera, sunLight, hemiLight, fillLight, envMap;
  let skyDome, waterMesh, terrainMesh, wastelandMesh;
  let terrainUniforms = null;
  let waterUniforms = null;
  let wallGroup, propGroup, dynamicGroup, animGroup, fxGroup;
  let lib = null;
  let W = 800, H = 600;
  let animTime = 0;
  let lastStamp = 0;
  let lastStateSig = '';
  let lastProbeKey = '';
  let lastOverlayRender = 0;

  // 动态元素列表（供逐帧动画）
  const windmills = [];
  const trains = [];
  const barges = [];
  const beaconRings = [];
  const clouds = [];
  const smokeParticles = [];
  const emberParticles = [];
  const torchLights = [];
  const swarmArcs = [];
  let palaceFlag = null;
  let prologueArcGroup = null;
  let urbanWindowMat = null;
  let urbanWallMat = null;
  let terrainColorTex = null;
  let terrainSplatTex = null;

  // 鼠标拖拽交互状态
  let pointerDown = false;
  let dragButton = 0;
  let dragMoved = false;
  let lastX = 0, lastY = 0;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const tmpVec3 = new THREE.Vector3();
  const tmpMat4 = new THREE.Matrix4();
  const tmpQuat = new THREE.Quaternion();
  const tmpPos = new THREE.Vector3();
  const tmpScale = new THREE.Vector3();
  const tmpColor = new THREE.Color();
  const upVec = new THREE.Vector3(0, 1, 0);

  /* ---------------- 昼夜光影预设（类似《文明6》时刻光照切换） ---------------- */
  const TOD_PRESETS = {
    golden: {
      name: '黄金暮光',
      sunPos: [560, 380, 420],
      sunCol: 0xffe0a6,
      sunInt: 1.85,
      hemiSky: 0x6ea4d4,
      hemiGnd: 0x453624,
      hemiInt: 0.64,
      fillCol: 0x678cb8,
      fillInt: 0.28,
      fogCol: 0xb68a62,
      fogDens: 0.00028,
      skyTop: 0x1a3e6b,
      skyMid: 0x648aa6,
      skyHor: 0xdfad72,
      skyGnd: 0x241d17,
      waterShallow: 0x2d8f9e,
      waterDeep: 0x133e62,
      waterSky: 0x86aec8,
      exposure: 0.96,
      windowEmissive: 0.24,
      torchInt: 1.0,
    },
    noon: {
      name: '晴空盛昼',
      sunPos: [380, 720, 310],
      sunCol: 0xfff6e4,
      sunInt: 1.98,
      hemiSky: 0x8bc4f0,
      hemiGnd: 0x524c3e,
      hemiInt: 0.76,
      fillCol: 0x88b4dc,
      fillInt: 0.32,
      fogCol: 0xa6c4d8,
      fogDens: 0.00022,
      skyTop: 0x2060b0,
      skyMid: 0x74b0dc,
      skyHor: 0xd2e4f0,
      skyGnd: 0x323029,
      waterShallow: 0x289fb0,
      waterDeep: 0x124c78,
      waterSky: 0x94c2e2,
      exposure: 0.95,
      windowEmissive: 0.0,
      torchInt: 0.2,
    },
    dusk: {
      name: '烬夜烽火',
      sunPos: [-420, 220, 480],
      sunCol: 0xff8c4c,
      sunInt: 1.28,
      hemiSky: 0x324b7a,
      hemiGnd: 0x221916,
      hemiInt: 0.56,
      fillCol: 0x436296,
      fillInt: 0.42,
      fogCol: 0x2c2633,
      fogDens: 0.00036,
      skyTop: 0x0a142a,
      skyMid: 0x243658,
      skyHor: 0xa6563c,
      skyGnd: 0x120f10,
      waterShallow: 0x20546e,
      waterDeep: 0x0b223b,
      waterSky: 0x456185,
      exposure: 1.06,
      windowEmissive: 1.18,
      torchInt: 2.5,
    },
  };

  /* ======================= 1. 相机控制与视角预设 ======================= */
  function clampTarget(x, z) {
    const r = Math.hypot(x, z);
    if (r > 720) {
      const sc = 720 / r;
      x *= sc;
      z *= sc;
    }
    const y = T && T.ready ? Math.max(-4, T.heightAt(x, z)) : GEO.groundY(Math.hypot(x, z));
    return { x, y, z };
  }

  function setTargetPos(tx, tz, immediate) {
    const cl = clampTarget(tx, tz);
    M.cam.targetX = cl.x;
    M.cam.targetY = cl.y;
    M.cam.targetZ = cl.z;
    if (immediate) {
      M.cam.tx = cl.x;
      M.cam.ty = cl.y;
      M.cam.tz = cl.z;
    }
  }

  function applyCameraTransform() {
    if (!camera) return;
    const c = M.cam;
    const cosP = Math.cos(c.pitch);
    const sinP = Math.sin(c.pitch);
    const cosY = Math.cos(c.yaw);
    const sinY = Math.sin(c.yaw);

    camera.position.set(
      c.tx - cosY * cosP * c.dist,
      c.ty + sinP * c.dist,
      c.tz - sinY * cosP * c.dist
    );
    camera.lookAt(c.tx, c.ty + 6, c.tz);

    // 同步动态太阳阴影视锥（跟随焦点，拉近时自动收窄获取极清建筑/树木阴影）
    if (sunLight) {
      const p = TOD_PRESETS[M.timeOfDay] || TOD_PRESETS.golden;
      const fx = U.clamp(c.tx, -540, 540);
      const fz = U.clamp(c.tz, -540, 540);
      const span = U.clamp(c.dist * 0.72, 230, 740);
      const snap = (span * 2) / 2048;
      const sx = Math.round(fx / snap) * snap;
      const sz = Math.round(fz / snap) * snap;

      sunLight.target.position.set(sx, 12, sz);
      sunLight.position.set(sx + p.sunPos[0], 12 + p.sunPos[1], sz + p.sunPos[2]);
      const sc = sunLight.shadow.camera;
      if (Math.abs(sc.right - span) > 2) {
        sc.left = -span;
        sc.right = span;
        sc.top = span;
        sc.bottom = -span;
        sc.updateProjectionMatrix();
      }
      sunLight.target.updateMatrixWorld();
    }
  }

  M.setCameraPreset = function (preset) {
    const c = M.cam;
    switch (preset) {
      case 'iso':
        c.tYaw = 0.0;
        c.tPitch = 0.68;
        c.tDist = 1120;
        setTargetPos(-55, 0);
        break;
      case 'south':
        // 聚焦唯一沦陷区：南突出部·希干希纳灰港城（180° = -X 方向）
        c.tYaw = 0.08;
        c.tPitch = 0.56;
        c.tDist = 420;
        setTargetPos(-(WALL_R[3] + 22), 0);
        break;
      case 'palace':
        c.tYaw = 0.35;
        c.tPitch = 0.54;
        c.tDist = 320;
        setTargetPos(0, 0);
        break;
      case 'forest': {
        // 80m 巨大树之森 (deg = 216°)
        const a = 216 * DEG;
        c.tYaw = -0.35;
        c.tPitch = 0.54;
        c.tDist = 410;
        setTargetPos(Math.cos(a) * 480, Math.sin(a) * 480);
        break;
      }
      case 'low':
        c.tPitch = 0.36;
        c.tDist = Math.min(c.tDist, 520);
        break;
      case 'top':
        c.tYaw = 0.0;
        c.tPitch = 1.38;
        c.tDist = 1320;
        setTargetPos(0, 0);
        break;
      default:
        c.tYaw = 0.0;
        c.tPitch = 0.68;
        c.tDist = 1120;
        setTargetPos(-55, 0);
    }
  };

  M.resetView = function () { M.setCameraPreset('iso'); };

  M.focusDistrict = function (id, customZoom) {
    T.ensure();
    const center = T.districtCenter(id);
    setTargetPos(center.x, center.z);
    if (customZoom && customZoom > 10) {
      M.cam.tDist = 450;
    } else if (customZoom && customZoom > 0) {
      M.cam.tDist = U.clamp(1080 / customZoom, 220, 1200);
    } else {
      M.cam.tDist = id === 'palace' ? 340 : 460;
    }
    if (M.cam.tPitch > 1.12) M.cam.tPitch = 0.64;
  };

  M.focusTile = function (tileId, zoomLevel) {
    T.ensure();
    const tile = T.tiles[tileId];
    if (!tile) return;
    setTargetPos(tile.x, tile.z);
    if (zoomLevel) M.cam.tDist = U.clamp(1080 / zoomLevel, 210, 950);
    else if (M.cam.tDist > 520) M.cam.tDist = 410;
  };

  M.focusPrologue = function (stageIdx) {
    // 真实地理路线：希干希纳灰港(-592,0) → 托洛斯特石阶(-424,0) → 乌托邦/中环 → 艾尔米哈王冠门(-256,0) → 王都(0,0)
    const waypoints = [
      { x: -(WALL_R[3] + 18), z: 0, dist: 450, pitch: 0.56, yaw: 0.06 },
      { x: -(WALL_R[2] + 14), z: 0, dist: 440, pitch: 0.58, yaw: 0.04 },
      { x: 180, z: 240, dist: 560, pitch: 0.62, yaw: -0.25 },
      { x: -(WALL_R[1] + 10), z: 0, dist: 420, pitch: 0.58, yaw: 0.05 },
      { x: 0, z: 0, dist: 350, pitch: 0.55, yaw: 0.25 },
    ];
    const wp = waypoints[U.clamp(stageIdx || 0, 0, waypoints.length - 1)];
    setTargetPos(wp.x, wp.z);
    M.cam.tDist = wp.dist;
    M.cam.tPitch = wp.pitch;
    M.cam.tYaw = wp.yaw;
  };

  M.toggleGrid = function () {
    M.showGrid = !M.showGrid;
    if (terrainUniforms) terrainUniforms.uGridAlpha.value = M.showGrid ? 0.32 : 0.0;
    if (G.ui && G.ui.renderMapFooter) G.ui.renderMapFooter();
    return M.showGrid;
  };

  M.toggleScaleOverlay = function () {
    M.showScaleOverlay = !M.showScaleOverlay;
    if (G.ui && G.ui.renderMapFooter) G.ui.renderMapFooter();
    return M.showScaleOverlay;
  };

  M.toggleInvertOrbit = function () {
    M.invertOrbit = !M.invertOrbit;
    if (G.ui && G.ui.renderMapFooter) G.ui.renderMapFooter();
    return M.invertOrbit;
  };

  M.setDragMode = function (mode) {
    M.dragMode = mode === 'orbit' ? 'orbit' : 'pan';
    if (G.ui && G.ui.renderMapFooter) G.ui.renderMapFooter();
    return M.dragMode;
  };
  M.toggleDragMode = function () {
    return M.setDragMode(M.dragMode === 'pan' ? 'orbit' : 'pan');
  };

  M.setTimeOfDay = function (mode) {
    if (!TOD_PRESETS[mode]) return;
    M.timeOfDay = mode;
    const p = TOD_PRESETS[mode];
    if (renderer) renderer.toneMappingExposure = p.exposure;
    if (sunLight) {
      sunLight.color.setHex(p.sunCol);
      sunLight.intensity = p.sunInt;
    }
    if (hemiLight) {
      hemiLight.color.setHex(p.hemiSky);
      hemiLight.groundColor.setHex(p.hemiGnd);
      hemiLight.intensity = p.hemiInt;
    }
    if (fillLight) {
      fillLight.color.setHex(p.fillCol);
      fillLight.intensity = p.fillInt;
    }
    if (scene && scene.fog) {
      scene.fog.color.setHex(p.fogCol);
      scene.fog.density = p.fogDens;
    }
    if (skyDome) {
      const su = skyDome.material.uniforms;
      su.uTopColor.value.setHex(p.skyTop);
      su.uMidColor.value.setHex(p.skyMid);
      su.uHorizonColor.value.setHex(p.skyHor);
      su.uGroundColor.value.setHex(p.skyGnd);
      su.uSunColor.value.setHex(p.sunCol);
      su.uSunDir.value.set(p.sunPos[0], p.sunPos[1], p.sunPos[2]).normalize();
    }
    if (waterUniforms) {
      waterUniforms.uSunDir.value.set(p.sunPos[0], p.sunPos[1], p.sunPos[2]).normalize();
      waterUniforms.uSunColor.value.setHex(p.sunCol);
      waterUniforms.uShallowColor.value.setHex(p.waterShallow);
      waterUniforms.uDeepColor.value.setHex(p.waterDeep);
      waterUniforms.uSkyColor.value.setHex(p.waterSky);
      waterUniforms.uFogColor.value.setHex(p.fogCol);
      waterUniforms.uFogDensity.value = p.fogDens;
    }
    if (urbanWallMat && lib) {
      urbanWallMat.map = mode === 'dusk' ? lib.timberDusk : lib.timberDay;
      urbanWallMat.emissive.setHex(mode === 'dusk' ? 0x3b2610 : 0x160f08);
      urbanWallMat.emissiveIntensity = p.windowEmissive;
      urbanWallMat.needsUpdate = true;
    }
    torchLights.forEach((l) => { l.intensity = (l.userData.baseInt || 1.2) * p.torchInt; });
    if (renderer && scene) {
      if (envMap) envMap.dispose();
      envMap = Gfx.createEnvMap(renderer, mode);
      scene.environment = envMap;
    }
    if (G.ui && G.ui.renderMapFooter) G.ui.renderMapFooter();
  };

  /* ======================= 2. 地形色彩/生态权重贴图烘焙 ======================= */
  function bakeTerrainMaps() {
    const S = 512;
    const cCol = document.createElement('canvas');
    cCol.width = S; cCol.height = S;
    const ctxC = cCol.getContext('2d');

    const cSpl = document.createElement('canvas');
    cSpl.width = S; cSpl.height = S;
    const ctxS = cSpl.getContext('2d');

    const s = G.state;
    const gp = s ? E.district('greyport') : null;
    const southFallen = !!(gp && gp.fallen);

    // 底层暖沃草甸底色
    ctxC.fillStyle = '#5e823d';
    ctxC.fillRect(0, 0, S, S);
    ctxS.fillStyle = 'rgb(0,0,0)';
    ctxS.fillRect(0, 0, S, S);

    const N = T.N;
    const step = S / N;

    // 柔和文明7风自然地表色彩字典（饱和而温润的油画水彩调）
    const BIOME_PALETTE = {
      plains:      [104, 142, 66],
      farm:        [188, 162, 68],
      forest:      [54, 92, 46],
      giantforest: [34, 72, 40],
      hill:        [136, 128, 86],
      mountain:    [122, 118, 112],
      crystal:     [46, 148, 168],
      ruins:       [122, 112, 134],
      crater:      [126, 94, 74],
      river:       [58, 92, 96],
      lake:        [44, 78, 88],
      capital:     [188, 170, 138],
      city:        [168, 150, 126],
      town:        [152, 134, 108],
      road:        [182, 168, 140],
      bridge:      [176, 160, 134],
      wall:        [124, 116, 104],
    };

    // 先画有机自然生态（加轻微柔化以彻底消除锯齿方格边界）
    const cRaw = document.createElement('canvas');
    cRaw.width = S; cRaw.height = S;
    const rCtx = cRaw.getContext('2d');
    rCtx.fillStyle = '#4e6c34';
    rCtx.fillRect(0, 0, S, S);

    const cSplRaw = document.createElement('canvas');
    cSplRaw.width = S; cSplRaw.height = S;
    const srCtx = cSplRaw.getContext('2d');
    srCtx.fillStyle = 'rgb(0,0,0)';
    srCtx.fillRect(0, 0, S, S);

    for (let k = 0; k < T.tiles.length; k++) {
      const tile = T.tiles[k];
      const base = BIOME_PALETTE[tile.type] || BIOME_PALETTE.plains;
      let r = base[0], g = base[1], b = base[2];

      if (tile.subType === 'vineyard') { r -= 16; g -= 22; b += 18; }
      else if (tile.subType === 'apiary_meadow') { r += 20; g += 14; b -= 12; }
      else if (tile.subType === 'glow_fungi') { r -= 8; g += 20; b += 34; }
      else if (tile.subType === 'frost_tuber') { r -= 18; g += 4; b -= 4; }

      // 细微自然手绘笔触色差
      const v = (tile.variant - 0.5) * 16;
      r = U.clamp(r + v, 0, 255);
      g = U.clamp(g + v, 0, 255);
      b = U.clamp(b + v * 0.7, 0, 255);

      const isFallen = southFallen && tile.bastion === 'greyport';
      if (isFallen) {
        r = 68 + v * 0.4;
        g = 42 + v * 0.25;
        b = 36 + v * 0.25;
      }

      const px = tile.i * step;
      const py = tile.j * step;
      rCtx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
      rCtx.fillRect(px - 0.6, py - 0.6, step + 1.2, step + 1.2);

      // Splat 通道：R=麦田纹理, G=城镇/道路石板, B=焦土/余烬或晶洞辉光
      const wFarm = tile.type === 'farm' ? 255 : 0;
      const wUrban = ['capital', 'city', 'town', 'road', 'bridge', 'wall'].includes(tile.type) ? 255 : 0;
      const wFx = isFallen ? 255 : tile.type === 'crystal' ? 128 : 0;
      srCtx.fillStyle = `rgb(${wFarm},${wUrban},${wFx})`;
      srCtx.fillRect(px - 0.5, py - 0.5, step + 1.0, step + 1.0);
    }

    // 柔化有机生物群落边界 -> 呈现出文明6/7自然过渡的写意大地
    ctxC.filter = 'blur(2.4px)';
    ctxC.drawImage(cRaw, 0, 0);
    ctxC.filter = 'none';

    ctxS.filter = 'blur(1.8px)';
    ctxS.drawImage(cSplRaw, 0, 0);
    ctxS.filter = 'none';

    // 清晰叠画王立驰道、桥梁与瓮城中心广场石板（保持道路干练锐利）
    for (let k = 0; k < T.tiles.length; k++) {
      const tile = T.tiles[k];
      if (tile.type !== 'road' && tile.type !== 'bridge') continue;
      const isFallen = southFallen && tile.bastion === 'greyport';
      const px = tile.i * step;
      const py = tile.j * step;
      ctxC.fillStyle = isFallen ? 'rgb(88,64,54)' : tile.type === 'bridge' ? 'rgb(190,176,148)' : 'rgb(196,182,150)';
      ctxC.fillRect(px + 0.3, py + 0.3, step - 0.6, step - 0.6);
      ctxS.fillStyle = 'rgb(0,255,0)';
      ctxS.fillRect(px, py, step, step);
    }

    if (!terrainColorTex) {
      terrainColorTex = new THREE.CanvasTexture(cCol);
      terrainColorTex.encoding = THREE.sRGBEncoding;
      terrainColorTex.minFilter = THREE.LinearMipmapLinearFilter;
      terrainColorTex.magFilter = THREE.LinearFilter;
      terrainColorTex.anisotropy = 8;
    } else {
      terrainColorTex.image = cCol;
    }
    terrainColorTex.needsUpdate = true;

    if (!terrainSplatTex) {
      terrainSplatTex = new THREE.CanvasTexture(cSpl);
      terrainSplatTex.minFilter = THREE.LinearFilter;
      terrainSplatTex.magFilter = THREE.LinearFilter;
    } else {
      terrainSplatTex.image = cSpl;
    }
    terrainSplatTex.needsUpdate = true;
  }

  /* ======================= 3. 墙内连续 PBR 3D 地形网格 ======================= */
  function buildInnerTerrain() {
    const N = T.N;
    const NV = T.NV;
    const CELL = GEO.CELL;
    const EXT = GEO.EXT;

    bakeTerrainMaps();

    const positions = new Float32Array(NV * NV * 3);
    const uvs = new Float32Array(NV * NV * 2);
    const vh = T.vh;

    for (let j = 0; j < NV; j++) {
      const z = -EXT + j * CELL;
      const v = 1 - j / N; // CanvasTexture flipY = true，所以 j=0 对应 v=1
      for (let i = 0; i < NV; i++) {
        const idx = j * NV + i;
        const x = -EXT + i * CELL;
        positions[idx * 3] = x;
        positions[idx * 3 + 1] = vh[idx];
        positions[idx * 3 + 2] = z;
        uvs[idx * 2] = i / N;
        uvs[idx * 2 + 1] = v;
      }
    }

    // 仅生成有效墙内 + 突出部 + 周边过渡带三角形
    const indices = [];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const cx = -EXT + (i + 0.5) * CELL;
        const cz = -EXT + (j + 0.5) * CELL;
        const r = Math.hypot(cx, cz);
        const hasTile = T.grid[j * N + i] >= 0;
        if (!hasTile && r > WALL_R[3] + 18) continue;

        const a = j * NV + i;
        const b = a + 1;
        const c = a + NV;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    terrainUniforms = {
      uDetailTex: { value: lib.terrainDetail },
      uSplatTex: { value: terrainSplatTex },
      uTime: { value: 0 },
      uGridAlpha: { value: M.showGrid ? 0.32 : 0.0 },
      uSelTile: { value: new THREE.Vector2(-9999, -9999) },
      uHovTile: { value: new THREE.Vector2(-9999, -9999) },
      uCellSize: { value: CELL },
      uExt: { value: EXT },
    };

    const mat = new THREE.MeshStandardMaterial({
      map: terrainColorTex,
      roughness: 0.88,
      metalness: 0.02,
    });

    mat.onBeforeCompile = function (shader) {
      Object.assign(shader.uniforms, terrainUniforms);

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vWPos;
           varying vec3 vWNrm;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec4 _twp = modelMatrix * vec4(transformed, 1.0);
           vWPos = _twp.xyz;
           vWNrm = normalize(mat3(modelMatrix) * objectNormal);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vWPos;
           varying vec3 vWNrm;
           uniform sampler2D uDetailTex;
           uniform sampler2D uSplatTex;
           uniform float uTime;
           uniform float uGridAlpha;
           uniform vec2 uSelTile;
           uniform vec2 uHovTile;
           uniform float uCellSize;
           uniform float uExt;

           float tHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
           float tNoise(vec2 p) {
             vec2 i = floor(p), f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), u.x), mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x), u.y);
           }`
        )
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
             // 轻微自然噪波扰动 UV，使不同地貌边界如油画笔触般自然交融
             vec2 warp = vec2(tNoise(vWPos.xz * 0.045) - 0.5, tNoise(vWPos.xz * 0.045 + 19.3) - 0.5) * 0.0055;
             vec4 splat = texture2D(uSplatTex, vUv);
             vec2 finalUv = mix(vUv + warp, vUv, clamp(splat.g * 1.2, 0.0, 1.0));
             vec4 sampledDiffuseColor = texture2D(map, finalUv);
             diffuseColor *= sampledDiffuseColor;
           #endif`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           vec4 spl = texture2D(uSplatTex, vUv);
           vec4 det = texture2D(uDetailTex, vWPos.xz * 0.028);
           vec4 detFine = texture2D(uDetailTex, vWPos.xz * 0.095);

           // 1) 按生物群落叠加高精细节纹理（草原笔触 / 麦田垄沟 / 石板街面）
           float grassTex = mix(0.84, 1.15, det.r * 0.65 + detFine.r * 0.35);
           float farmTex  = mix(0.76, 1.20, det.g * 0.72 + detFine.g * 0.28);
           float urbanTex = mix(0.82, 1.14, det.b * 0.60 + detFine.b * 0.40);
           float microMul = mix(grassTex, farmTex, spl.r);
           microMul = mix(microMul, urbanTex, spl.g);
           diffuseColor.rgb *= microMul;

           // 2) 真实 3D 陡坡断崖露岩与层理（像文明6/7的阶梯山体与峡谷）
           float slope = 1.0 - clamp(vWNrm.y, 0.0, 1.0);
           float cliffMask = smoothstep(0.14, 0.42, slope) * (1.0 - spl.g * 0.7);
           vec3 cliffCol = vec3(0.24, 0.21, 0.18) * mix(0.72, 1.28, det.a * 0.6 + detFine.a * 0.4);
           diffuseColor.rgb = mix(diffuseColor.rgb, cliffCol, cliffMask * 0.85);

           // 3) 高海拔雪线与冰川高光
           float snowMask = smoothstep(38.0, 54.0, vWPos.y) * smoothstep(0.36, 0.78, vWNrm.y) * step(96.0, length(vWPos.xz));
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.84, 0.89), snowMask * 0.82);

           // 4) 三道巨墙根部环境光遮蔽暗影带（让50m巨墙厚重扎根大地）
           float rad = length(vWPos.xz);
           float wAO = 1.0;
           wAO *= mix(0.65, 1.0, smoothstep(4.5, 16.0, abs(rad - 256.0)));
           wAO *= mix(0.65, 1.0, smoothstep(4.5, 16.0, abs(rad - 424.0)));
           wAO *= mix(0.65, 1.0, smoothstep(4.5, 16.0, abs(rad - 592.0)));
           diffuseColor.rgb *= wAO;

           // 5) 柔和漂移云影（文明6/7活生生的世界感）
           float cl1 = tNoise(vWPos.xz * 0.0042 + vec2(uTime * 0.025, uTime * 0.014));
           float cl2 = tNoise(vWPos.xz * 0.0085 - vec2(uTime * 0.015, 0.0));
           float cloudShadow = smoothstep(0.54, 0.82, cl1 * 0.65 + cl2 * 0.35);
           diffuseColor.rgb *= (1.0 - cloudShadow * 0.20);

           // 6) 可选抗锯齿战术网格线
           if (uGridAlpha > 0.001) {
             vec2 gUV = fract((vWPos.xz + uExt) / uCellSize);
             vec2 gDist = min(gUV, 1.0 - gUV);
             float camD = length(cameraPosition - vWPos);
             float gw = clamp(camD * 0.000048, 0.014, 0.055);
             float line = 1.0 - smoothstep(0.0, gw, min(gDist.x, gDist.y));
             float fadeD = 1.0 - smoothstep(900.0, 1750.0, camD);
             diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.85, 0.62), line * uGridAlpha * fadeD);
           }`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           vec4 splE = texture2D(uSplatTex, vUv);
           // 希干希纳沦陷区余烬焦裂脉络
           if (splE.b > 0.72) {
             float crack = smoothstep(0.66, 0.84, tNoise(vWPos.xz * 0.14 + vec2(0.0, uTime * 0.15)));
             float pulse = 0.65 + 0.35 * sin(uTime * 2.6 + vWPos.x * 0.1);
             totalEmissiveRadiance += vec3(1.15, 0.28, 0.06) * crack * pulse * (splE.b - 0.7) * 3.0;
           } else if (splE.b > 0.32 && splE.b < 0.68) {
             // 冰爆晶洞幽蓝微光
             float gPulse = 0.7 + 0.3 * sin(uTime * 2.0 + vWPos.z * 0.08);
             totalEmissiveRadiance += vec3(0.08, 0.55, 0.72) * gPulse * 0.42;
           }

           // 悬停地块与当前选中地块的贴地黄铜金框高亮
           vec2 dHov = abs(vWPos.xz - uHovTile) / (uCellSize * 0.5);
           float mHov = max(dHov.x, dHov.y);
           if (mHov < 1.02) {
             float rim = smoothstep(0.76, 0.94, mHov);
             totalEmissiveRadiance += vec3(0.75, 0.58, 0.24) * (0.14 + rim * 0.75);
           }
           vec2 dSel = abs(vWPos.xz - uSelTile) / (uCellSize * 0.5);
           float mSel = max(dSel.x, dSel.y);
           if (mSel < 1.05) {
             float sPulse = 0.78 + 0.22 * sin(uTime * 4.0);
             float sRim = smoothstep(0.70, 0.92, mSel);
             totalEmissiveRadiance += vec3(1.15, 0.82, 0.28) * (0.18 + sRim * 1.15) * sPulse;
           }`
        );
    };

    terrainMesh = new THREE.Mesh(geo, mat);
    terrainMesh.receiveShadow = true;
    terrainMesh.name = 'innerTerrain';
    scene.add(terrainMesh);
  }

  /* ======================= 4. 墙外荒原、南部主虫巢与远景群山 ======================= */
  function buildOuterWasteland() {
    const segsA = 128;
    const rings = 24;
    const rMin = WALL_R[3] - 4;
    const rMax = 2150;

    const verts = [];
    const colors = [];
    const indices = [];

    for (let ir = 0; ir <= rings; ir++) {
      const t = ir / rings;
      const r = rMin + (rMax - rMin) * Math.pow(t, 1.38);
      for (let ia = 0; ia <= segsA; ia++) {
        const a = (ia / segsA) * Math.PI * 2;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;

        // 南部主虫巢 (180°, -X 方向, r ≈ 725)
        const dNest = Math.hypot(x + 725, z);
        const nestBowl = -20 * Math.exp(-(dNest * dNest) / (74 * 74));
        const nestRim = 16 * Math.exp(-Math.pow((dNest - 80) / 26, 2));

        // 荒原丘壑 + 远方环抱地平线的宏伟山脊剪影
        const n1 = GEO.fbm(x * 0.0045, z * 0.0045, 71);
        const n2 = GEO.fbm(x * 0.014, z * 0.014, 83);
        const horizonRim = Math.pow(U.clamp((r - 1020) / 880, 0, 1), 1.6) * (120 + 165 * n1);
        const wastelandRoll = (n1 - 0.45) * 34 * U.clamp((r - rMin) / 140, 0, 1) + (n2 - 0.5) * 16 * t;

        const y = -6.5 + wastelandRoll + nestBowl + nestRim + horizonRim;
        verts.push(x, y, z);

        // 沉郁粗粝的墙外焦土荒原色阶（避免发白，突出墙内绿洲与墙外末日荒野的鲜明对比！）
        const southT = Math.exp(-(dNest * dNest) / (200 * 200));
        let cr = 0.095 + n2 * 0.055 + southT * 0.085;
        let cg = 0.082 + n2 * 0.042 - southT * 0.032;
        let cb = 0.064 + n1 * 0.035 - southT * 0.025;
        // 外围草莽微微带一点枯橄榄绿
        const grassBand = (1 - southT) * Math.exp(-Math.pow((r - 680) / 180, 2));
        cg += grassBand * 0.032;
        if (y > 95) {
          const sn = U.clamp((y - 95) / 95, 0, 0.55);
          cr = cr * (1 - sn) + 0.46 * sn;
          cg = cg * (1 - sn) + 0.48 * sn;
          cb = cb * (1 - sn) + 0.52 * sn;
        }
        colors.push(cr, cg, cb);
      }
    }

    const row = segsA + 1;
    for (let ir = 0; ir < rings; ir++) {
      for (let ia = 0; ia < segsA; ia++) {
        const a = ir * row + ia;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.02,
      flatShading: true,
    });

    wastelandMesh = new THREE.Mesh(geo, mat);
    wastelandMesh.receiveShadow = true;
    scene.add(wastelandMesh);

    // 南部主虫巢暗红菌毯核心微光（克制深邃，不过曝）
    const nestGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: lib.glowSprite,
        color: 0xa62614,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    nestGlow.position.set(-725, 0, 0);
    nestGlow.scale.set(92, 92, 1);
    scene.add(nestGlow);
  }

  /* ======================= 5. 平滑有机流动反光水域（解析河道曲线 + 羽化镜湖） ======================= */
  function createSmoothWaterMaskTexture() {
    const S = 512;
    const EXT = GEO.EXT;
    const toPx = (v) => ((v + EXT) / (2 * EXT)) * S;
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, S, S);

    // 1) 四条辐射大河：用平滑曲线路径绘制，彻底消除方格锯齿！
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const riverDegAt = (rv, r) => rv.base + 8 * Math.sin(r * 0.014 + rv.k * 1.7) + 4 * Math.sin(r * 0.034 + rv.k * 0.9);
    (T.rivers || []).forEach((rv) => {
      // 外圈柔和浅滩 + 内圈深河槽双层描边
      [
        { w: 12.5, col: 'rgba(130,130,130,0.9)', blur: 3.0 },
        { w: 6.8, col: 'rgba(255,255,255,1.0)', blur: 1.5 },
      ].forEach((pass) => {
        ctx.save();
        ctx.filter = `blur(${pass.blur}px)`;
        ctx.strokeStyle = pass.col;
        ctx.lineWidth = pass.w;
        ctx.beginPath();
        let started = false;
        for (let r = 92; r <= WALL_R[3] + 2; r += 8) {
          const a = riverDegAt(rv, r) * DEG;
          const px = toPx(Math.cos(a) * r);
          const py = toPx(Math.sin(a) * r);
          if (!started) { ctx.moveTo(px, py); started = true; }
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      });
    });

    // 2) 四座有机地热镜湖：自然起伏岸线 + 柔和浅水渐变
    (T.lakes || []).forEach((lk) => {
      ctx.save();
      ctx.filter = 'blur(3.2px)';
      ctx.beginPath();
      const segs = 40;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const wx = lk.x + Math.cos(a) * lk.rad;
        const wz = lk.z + Math.sin(a) * lk.rad;
        const wob = 0.82 + 0.40 * GEO.fbm(wx * 0.045, wz * 0.045, 17);
        const px = toPx(lk.x + Math.cos(a) * lk.rad * wob);
        const py = toPx(lk.z + Math.sin(a) * lk.rad * wob);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      const g = ctx.createRadialGradient(toPx(lk.x), toPx(lk.z), 2, toPx(lk.x), toPx(lk.z), (lk.rad / (2 * EXT)) * S * 1.15);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.65, 'rgba(215,215,215,0.95)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.restore();
    });

    const tex = new THREE.CanvasTexture(c);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  function buildWaterSurface() {
    const N = T.N;
    const NV = T.NV;
    const CELL = GEO.CELL;
    const EXT = GEO.EXT;

    const waterMaskTex = createSmoothWaterMaskTexture();

    // 构建覆盖水域带（含周边 2 格余量）的连续高程水面，由平滑 uWaterMaskTex 精确裁剪柔滑河岸！
    const waterCell = new Uint8Array(N * N);
    for (let k = 0; k < T.tiles.length; k++) {
      const t = T.tiles[k];
      if (t.type === 'river' || t.type === 'lake' || t.type === 'bridge') {
        for (let dj = -2; dj <= 2; dj++) {
          for (let di = -2; di <= 2; di++) {
            const ni = t.i + di, nj = t.j + dj;
            if (ni >= 0 && nj >= 0 && ni < N && nj < N) {
              waterCell[nj * N + ni] = 1;
            }
          }
        }
      }
    }

    const positions = new Float32Array(NV * NV * 3);
    for (let j = 0; j < NV; j++) {
      const z = -EXT + j * CELL;
      for (let i = 0; i < NV; i++) {
        const idx = j * NV + i;
        const x = -EXT + i * CELL;
        const r = Math.hypot(x, z);
        const surfY = GEO.groundY(r) - 1.9;
        positions[idx * 3] = x;
        positions[idx * 3 + 1] = surfY;
        positions[idx * 3 + 2] = z;
      }
    }

    const indices = [];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        if (!waterCell[j * N + i]) continue;
        const a = j * NV + i;
        const b = a + 1;
        const c = a + NV;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);

    const mat = Gfx.createWaterMaterial(waterMaskTex, EXT);
    waterUniforms = mat.uniforms;
    waterMesh = new THREE.Mesh(geo, mat);
    waterMesh.renderOrder = 2;
    scene.add(waterMesh);
  }

  /* ======================= 6. 建筑级三道 50m 巨墙 + 12 座双塔瓮城 ======================= */
  /** 构造沿曲线拉伸的带准确 UV 贴图石墙网格 */
  function buildExtrudedWallRibbon(ptsInner, ptsOuter, yBot, yTop, uvScaleU) {
    const n = ptsInner.length - 1;
    const pos = [];
    const uv = [];
    const idx = [];
    let vCount = 0;
    const h = Math.max(1, yTop - yBot);
    const uvV = h / 32;

    function pushQuad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, u0, u1, v0, v1) {
      pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      idx.push(vCount, vCount + 1, vCount + 2, vCount, vCount + 2, vCount + 3);
      vCount += 4;
    }

    let distAcc = 0;
    for (let i = 0; i < n; i++) {
      const p0 = ptsInner[i], p1 = ptsInner[i + 1];
      const q0 = ptsOuter[i], q1 = ptsOuter[i + 1];
      const segLen = Math.hypot(q1.x - q0.x, q1.z - q0.z);
      const u0 = distAcc * uvScaleU;
      const u1 = (distAcc + segLen) * uvScaleU;
      distAcc += segLen;

      // 外立面
      pushQuad(q0.x, yBot, q0.z, q1.x, yBot, q1.z, q1.x, yTop, q1.z, q0.x, yTop, q0.z, u0, u1, 0, uvV);
      // 内立面
      pushQuad(p1.x, yBot, p1.z, p0.x, yBot, p0.z, p0.x, yTop, p0.z, p1.x, yTop, p1.z, u0, u1, 0, uvV);
      // 顶面马道
      pushQuad(p0.x, yTop, p0.z, p1.x, yTop, p1.z, q1.x, yTop, q1.z, q0.x, yTop, q0.z, u0, u1, 0, 0.35);
    }

    // 端头封口
    if (n > 0) {
      const p0 = ptsInner[0], q0 = ptsOuter[0];
      const pn = ptsInner[n], qn = ptsOuter[n];
      pushQuad(p0.x, yBot, p0.z, q0.x, yBot, q0.z, q0.x, yTop, q0.z, p0.x, yTop, p0.z, 0, 0.35, 0, uvV);
      pushQuad(qn.x, yBot, qn.z, pn.x, yBot, pn.z, pn.x, yTop, pn.z, qn.x, yTop, qn.z, 0, 0.35, 0, uvV);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  /** 双塔瓮城门楼（24座：12内门 + 12外门）或破损残垣 */
  function buildGatehouse(x, y, z, angleRad, stoneMat, roofMat, breached) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = -angleRad + Math.PI * 0.5;

    if (breached) {
      // 希干希纳被超大型甲虫撞碎的双门残垣 + 滚落巨石 + 炽红裂痕
      const ruinMat = new THREE.MeshStandardMaterial({
        map: lib.wallBreached.map,
        bumpMap: lib.wallBreached.bumpMap,
        bumpScale: 1.2,
        roughness: 0.95,
      });
      const leftJagged = new THREE.Mesh(new THREE.BoxGeometry(9, 22, 13), ruinMat);
      leftJagged.position.set(-13, 11, 0);
      leftJagged.rotation.z = 0.09;
      leftJagged.castShadow = true;
      leftJagged.receiveShadow = true;
      g.add(leftJagged);

      const rightJagged = new THREE.Mesh(new THREE.BoxGeometry(9, 18, 13), ruinMat);
      rightJagged.position.set(13, 9, 0);
      rightJagged.rotation.z = -0.11;
      rightJagged.castShadow = true;
      rightJagged.receiveShadow = true;
      g.add(rightJagged);

      const boulderGeo = new THREE.DodecahedronGeometry(3.6, 0);
      for (let i = 0; i < 12; i++) {
        const b = new THREE.Mesh(boulderGeo, ruinMat);
        b.position.set(
          (GEO.hash2(i, 1, 901) - 0.5) * 26,
          1.2 + GEO.hash2(i, 2, 901) * 2.5,
          (GEO.hash2(i, 3, 901) - 0.5) * 24
        );
        const sc = 0.55 + GEO.hash2(i, 4, 901) * 1.15;
        b.scale.set(sc * 1.2, sc * 0.72, sc);
        b.rotation.set(i * 0.7, i * 1.3, i * 0.4);
        b.castShadow = true;
        b.receiveShadow = true;
        g.add(b);
      }
      return g;
    }

    const brassMat = new THREE.MeshStandardMaterial({ color: 0xc99c4c, metalness: 0.72, roughness: 0.32 });
    const darkArchMat = new THREE.MeshStandardMaterial({ color: 0x161210, roughness: 0.95 });

    // 左右两座威严方形角楼
    [-10.5, 10.5].forEach((ox) => {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(8.5, WALL_H + 10, 12.5), stoneMat);
      tower.position.set(ox, (WALL_H + 10) * 0.5 - 3, 0);
      tower.castShadow = true;
      tower.receiveShadow = true;
      g.add(tower);

      const roof = new THREE.Mesh(new THREE.ConeGeometry(7.2, 8.8, 4), roofMat);
      roof.position.set(ox, WALL_H + 11.2, 0);
      roof.rotation.y = Math.PI * 0.25;
      roof.castShadow = true;
      g.add(roof);

      const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.4, 3.6, 6), brassMat);
      finial.position.set(ox, WALL_H + 16.5, 0);
      g.add(finial);
    });

    // 上跨过街城楼门楣与盾徽
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(15, 18, 11.4), stoneMat);
    lintel.position.set(0, WALL_H - 6.5, 0);
    lintel.castShadow = true;
    lintel.receiveShadow = true;
    g.add(lintel);

    // 深邃拱形闸门洞口
    const portal = new THREE.Mesh(new THREE.BoxGeometry(8.6, 17, 12.2), darkArchMat);
    portal.position.set(0, 7.5, 0);
    g.add(portal);

    // 精钢闸门格栅横梁 + 镀金城徽
    const crest = new THREE.Mesh(new THREE.BoxGeometry(4.2, 5.2, 12.4), brassMat);
    crest.position.set(0, WALL_H - 9, 0);
    g.add(crest);

    // 城门双侧火盆暖光
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
    [-6.0, 6.0].forEach((ox) => {
      const orb = new THREE.Mesh(new THREE.SphereGeometry(1.1, 6, 6), flameMat);
      orb.position.set(ox, WALL_H + 2.5, 6.4);
      g.add(orb);
    });

    return g;
  }

  function buildThreeWalls() {
    if (wallGroup) {
      scene.remove(wallGroup);
      wallGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    wallGroup = new THREE.Group();
    scene.add(wallGroup);

    const s = G.state;
    const gp = s ? E.district('greyport') : null;
    const southFallen = !!(gp && gp.fallen);

    const wallMats = {
      1: new THREE.MeshStandardMaterial({ map: lib.wallSina.map, bumpMap: lib.wallSina.bumpMap, bumpScale: 0.9, roughness: 0.78, metalness: 0.05 }),
      2: new THREE.MeshStandardMaterial({ map: lib.wallRose.map, bumpMap: lib.wallRose.bumpMap, bumpScale: 1.05, roughness: 0.84, metalness: 0.04 }),
      3: new THREE.MeshStandardMaterial({ map: lib.wallMaria.map, bumpMap: lib.wallMaria.bumpMap, bumpScale: 1.2, roughness: 0.88, metalness: 0.03 }),
    };
    const breachedMat = new THREE.MeshStandardMaterial({
      map: lib.wallBreached.map, bumpMap: lib.wallBreached.bumpMap, bumpScale: 1.35, roughness: 0.95,
    });
    const gateRoofMat = new THREE.MeshStandardMaterial({ map: lib.roofSlate, roughness: 0.65, metalness: 0.14 });
    const merlonMat = new THREE.MeshStandardMaterial({ color: 0xcbc2b0, roughness: 0.82 });
    const buttressMat = new THREE.MeshStandardMaterial({ color: 0xa49b8c, roughness: 0.88 });

    const merlonMatrices = [];
    const buttressMatrices = [];
    const turretMatrices = [];

    // 1) 三道主城墙圆环
    [1, 2, 3].forEach((ring) => {
      const rMid = WALL_R[ring];
      const rIn = rMid - WALL_THICK * 0.54;
      const rOut = rMid + WALL_THICK * 0.54;
      const baseY = GEO.groundY(rMid);
      const yBot = baseY - 12;
      const yTop = baseY + WALL_H;
      const segs = 128;

      // 按是否跳过南门破口切分弧段
      const ptsIn = [], ptsOut = [];
      const flushArc = (pi, po, matUse) => {
        if (pi.length < 2) return;
        const geo = buildExtrudedWallRibbon(pi, po, yBot, yTop, 1 / 40);
        const m = new THREE.Mesh(geo, matUse);
        m.castShadow = true;
        m.receiveShadow = true;
        wallGroup.add(m);
      };

      for (let i = 0; i <= segs; i++) {
        const deg = (i / segs) * 360;
        const a = deg * DEG;
        const c = Math.cos(a), sn = Math.sin(a);
        const inSouthBreach = ring === 3 && southFallen && Math.abs(GEO.angDiffDeg(deg, 180)) < 3.0;
        if (inSouthBreach) {
          flushArc(ptsIn, ptsOut, wallMats[ring]);
          ptsIn.length = 0;
          ptsOut.length = 0;
          continue;
        }
        ptsIn.push({ x: c * rIn, z: sn * rIn });
        ptsOut.push({ x: c * rOut, z: sn * rOut });
      }
      flushArc(ptsIn, ptsOut, wallMats[ring]);

      // 主城墙垛口、扶壁与巡逻角楼（InstancedMesh 数据采集）
      const mCount = ring === 1 ? 84 : ring === 2 ? 128 : 168;
      for (let i = 0; i < mCount; i++) {
        const deg = (i / mCount) * 360;
        if (ring === 3 && southFallen && Math.abs(GEO.angDiffDeg(deg, 180)) < 4.5) continue;
        if ([0, 90, 180, 270].some((b) => Math.abs(GEO.angDiffDeg(deg, b)) < 2.4)) continue;
        const a = deg * DEG;
        const c = Math.cos(a), sn = Math.sin(a);
        tmpQuat.setFromAxisAngle(upVec, -a);

        // 外缘垛口齿
        tmpPos.set(c * (rOut - 0.8), yTop + 1.4, sn * (rOut - 0.8));
        tmpScale.set(1.6, 2.8, 4.4);
        tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
        merlonMatrices.push(tmpMat4.clone());

        // 每隔 3 齿加一道宏伟的垂直扶壁立柱
        if (i % 3 === 0) {
          tmpPos.set(c * (rOut + 1.5), baseY + WALL_H * 0.44, sn * (rOut + 1.5));
          tmpScale.set(3.2, WALL_H * 0.92, 3.2);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          buttressMatrices.push(tmpMat4.clone());
        }
        // 每隔 12 齿设一座凸出瞭望箭台
        if (i % 12 === 6) {
          tmpPos.set(c * (rOut + 2.8), baseY + WALL_H * 0.56, sn * (rOut + 2.8));
          tmpScale.set(6.2, WALL_H + 5.5, 6.2);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          turretMatrices.push(tmpMat4.clone());
        }
      }

      // 四方内门门楼
      [0, 90, 180, 270].forEach((bDeg) => {
        const a = bDeg * DEG;
        const isBreachedInner = ring === 3 && bDeg === 180 && southFallen;
        const gh = buildGatehouse(
          Math.cos(a) * rMid, baseY, Math.sin(a) * rMid, a,
          wallMats[ring], gateRoofMat, isBreachedInner
        );
        wallGroup.add(gh);
      });
    });

    // 2) 12 座诱饵型突出部 U 形瓮城 + 外门双塔门楼
    [1, 2, 3].forEach((ring) => {
      const baseY = GEO.groundY(WALL_R[ring]);
      const yBot = baseY - 12;
      const thick = WALL_THICK * 0.88;
      [0, 90, 180, 270].forEach((bDeg) => {
        const isSouthMaria = ring === 3 && bDeg === 180;
        const isFallenB = isSouthMaria && southFallen;
        const yTop = baseY + (isFallenB ? WALL_H * 0.88 : WALL_H * 0.96);
        const matUse = isFallenB ? breachedMat : wallMats[ring];
        const midA = bDeg * DEG;
        const bSegs = 22;

        const pIn = [], pOut = [];
        const flushB = () => {
          if (pIn.length < 2) return;
          const geo = buildExtrudedWallRibbon(pIn, pOut, yBot, yTop, 1 / 36);
          const m = new THREE.Mesh(geo, matUse);
          m.castShadow = true;
          m.receiveShadow = true;
          wallGroup.add(m);
          pIn.length = 0;
          pOut.length = 0;
        };

        for (let k = 0; k <= bSegs; k++) {
          const u = -1 + (2 * k) / bSegs;
          if (isFallenB && Math.abs(u) < 0.16) {
            flushB();
            continue;
          }
          pIn.push(GEO.bastionCurvePoint(ring, midA, u, -thick * 0.48));
          pOut.push(GEO.bastionCurvePoint(ring, midA, u, thick * 0.52));
        }
        flushB();

        // 瓮城最前端外门门楼
        const outerPt = GEO.bastionCurvePoint(ring, midA, 0, 0);
        const ghOut = buildGatehouse(outerPt.x, baseY, outerPt.z, midA, matUse, gateRoofMat, isFallenB);
        wallGroup.add(ghOut);
      });
    });

    // 批量提交 InstancedMesh（零 DrawCall 爆炸）
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    function addInstancedBoxes(matrices, mat, castShad) {
      if (!matrices.length) return;
      const im = new THREE.InstancedMesh(boxGeo, mat, matrices.length);
      matrices.forEach((m, i) => im.setMatrixAt(i, m));
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = !!castShad;
      im.receiveShadow = true;
      wallGroup.add(im);
    }
    addInstancedBoxes(merlonMatrices, merlonMat, false);
    addInstancedBoxes(buttressMatrices, buttressMat, true);
    addInstancedBoxes(turretMatrices, wallMats[2], true);
  }

  /* ======================= 7. 英雄级地标：王都米特拉斯·金色穹顶圣殿 ======================= */
  function buildMitrasCitadel(parent) {
    const y0 = GEO.groundY(0);
    const g = new THREE.Group();
    g.position.set(0, y0 - 1, 0);

    const marbleMat = new THREE.MeshStandardMaterial({
      color: 0xd0c1a5,
      map: lib.wallSina.map,
      bumpMap: lib.wallSina.bumpMap,
      bumpScale: 0.45,
      roughness: 0.68,
      metalness: 0.06,
    });
    const stonePlinthMat = new THREE.MeshStandardMaterial({
      color: 0xb8a98e,
      map: lib.wallRose.map,
      bumpMap: lib.wallRose.bumpMap,
      bumpScale: 0.75,
      roughness: 0.78,
      metalness: 0.04,
    });
    const goldMat = new THREE.MeshStandardMaterial({ map: lib.roofGold, color: 0xeec05e, roughness: 0.30, metalness: 0.76 });
    const slateMat = new THREE.MeshStandardMaterial({ map: lib.roofSlate, roughness: 0.58, metalness: 0.16 });
    const flagMat = new THREE.MeshStandardMaterial({ color: 0xb82c22, roughness: 0.68, side: THREE.DoubleSide });

    // 三级阶梯圆形圣山高台
    const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(36, 42, 7.5, 24), stonePlinthMat);
    tier1.position.y = 3.75;
    tier1.castShadow = true; tier1.receiveShadow = true;
    g.add(tier1);

    const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(26, 30, 8, 20), marbleMat);
    tier2.position.y = 11.2;
    tier2.castShadow = true; tier2.receiveShadow = true;
    g.add(tier2);

    // 环绕 16 根神殿白石列柱
    const colGeo = new THREE.CylinderGeometry(0.95, 1.15, 13.5, 8);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const col = new THREE.Mesh(colGeo, marbleMat);
      col.position.set(Math.cos(a) * 23.5, 14.5, Math.sin(a) * 23.5);
      col.castShadow = true;
      g.add(col);
    }

    // 宫殿圆鼓大厅
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(19.5, 21.5, 15, 20), marbleMat);
    drum.position.y = 22.5;
    drum.castShadow = true; drum.receiveShadow = true;
    g.add(drum);

    // 镀金肋骨大穹顶（文明奇迹级质感）
    const dome = new THREE.Mesh(new THREE.SphereGeometry(19.2, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.54), goldMat);
    dome.position.y = 29.2;
    dome.castShadow = true;
    g.add(dome);

    // 穹顶冠冕小亭与尖塔
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.6, 8, 10), marbleMat);
    lantern.position.y = 49.5;
    lantern.castShadow = true;
    g.add(lantern);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(4.2, 13, 10), goldMat);
    spire.position.y = 59.5;
    spire.castShadow = true;
    g.add(spire);

    // 四隅对称哥特钟楼尖塔
    for (let i = 0; i < 4; i++) {
      const a = (i * 0.5 + 0.25) * Math.PI;
      const sx = Math.cos(a) * 27.5, sz = Math.sin(a) * 27.5;
      const st = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.2, 24, 8), marbleMat);
      st.position.set(sx, 20, sz);
      st.castShadow = true;
      g.add(st);
      const sr = new THREE.Mesh(new THREE.ConeGeometry(3.4, 9.5, 8), slateMat);
      sr.position.set(sx, 36.5, sz);
      sr.castShadow = true;
      g.add(sr);
    }

    // 四向皇家台阶引道
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI * 0.5;
      const stair = new THREE.Mesh(new THREE.BoxGeometry(10, 4.5, 14), marbleMat);
      stair.position.set(Math.cos(a) * 38, 2.2, Math.sin(a) * 38);
      stair.rotation.y = -a + Math.PI * 0.5;
      stair.receiveShadow = true;
      g.add(stair);
    }

    // 王宫顶端迎风飘扬的起义红旗
    const flagGeo = new THREE.PlaneGeometry(9.5, 5.2, 6, 1);
    palaceFlag = new THREE.Mesh(flagGeo, flagMat);
    palaceFlag.position.set(5.2, 63.5, 0);
    g.add(palaceFlag);

    // 王都暖金点光源（烬夜模式耀眼夺目）
    const pLight = new THREE.PointLight(0xffcb78, 1.4, 180, 1.8);
    pLight.position.set(0, 52, 0);
    pLight.userData.baseInt = 1.4;
    torchLights.push(pLight);
    g.add(pLight);

    parent.add(g);
  }

  /* ======================= 8. 数千处 Instanced 生态景观与城镇建筑 ======================= */
  function buildWorldProps() {
    if (propGroup) {
      scene.remove(propGroup);
      propGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    propGroup = new THREE.Group();
    scene.add(propGroup);
    windmills.length = 0;

    buildMitrasCitadel(propGroup);

    const s = G.state;
    const gp = s ? E.district('greyport') : null;
    const southFallen = !!(gp && gp.fallen);

    // 收集各类 InstancedMesh 矩阵与颜色
    const pineTrunks = [], pineTier1 = [], pineTier2 = [], pineTier3 = [], pineColors = [];
    const giantTrunks = [], giantCan1 = [], giantCan2 = [], giantPlatforms = [], giantAmbers = [];
    const mtnBodies = [], mtnCaps = [];
    const urbanBodies = [], urbanRoofs = [], urbanRoofCols = [];
    const fallenRuins = [], hiveSpires = [];
    const crystalShards = [], obelisks = [], ribArches = [], aqueducts = [], bridges = [], steamLifts = [];

    const buildingTiles = new Set();
    if (s) {
      s.districts.forEach((d) => {
        if (d.fallen) return;
        d.buildings.forEach((b) => { if (b.tileId != null) buildingTiles.add(b.tileId); });
      });
    }

    for (let k = 0; k < T.tiles.length; k++) {
      const tile = T.tiles[k];
      if (buildingTiles.has(tile.id)) continue;

      const surfY = tile.y != null ? tile.y : GEO.groundY(tile.r);
      const isFallen = southFallen && tile.bastion === 'greyport';
      const isAnchor = (tile.i & 1) === 0 && (tile.j & 1) === 0;
      const isHalf = ((tile.i + tile.j) & 1) === 0;

      // 1) 繁茂多层次黑松森林（每格丛生 2~3 棵错落松树，彻底告别孤零零圆锥）
      if (tile.type === 'forest') {
        const count = isAnchor ? 3 : (tile.variant > 0.42 ? 2 : 1);
        for (let t = 0; t < count; t++) {
          const h1 = GEO.hash2(tile.i * 5 + t, tile.j * 7 + t, 41);
          const h2 = GEO.hash2(tile.i * 11 + t, tile.j * 3 + t, 59);
          const ox = (h1 - 0.5) * 9.5;
          const oz = (h2 - 0.5) * 9.5;
          const tx = tile.x + ox, tz = tile.z + oz;
          const ty = T.heightAt(tx, tz) - 0.3;
          const sc = 0.72 + h1 * 0.65;
          tmpQuat.setFromAxisAngle(upVec, h2 * Math.PI * 2);

          tmpPos.set(tx, ty + 1.4 * sc, tz);
          tmpScale.set(0.55 * sc, 2.8 * sc, 0.55 * sc);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          pineTrunks.push(tmpMat4.clone());

          tmpPos.set(tx, ty + 3.6 * sc, tz);
          tmpScale.set(2.55 * sc, 3.6 * sc, 2.55 * sc);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          pineTier1.push(tmpMat4.clone());

          tmpPos.set(tx, ty + 5.7 * sc, tz);
          tmpScale.set(1.95 * sc, 3.2 * sc, 1.95 * sc);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          pineTier2.push(tmpMat4.clone());

          tmpPos.set(tx, ty + 7.5 * sc, tz);
          tmpScale.set(1.25 * sc, 2.5 * sc, 1.25 * sc);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          pineTier3.push(tmpMat4.clone());

          // 文明风手绘翠绿至深松绿自然色阶
          const c = new THREE.Color().setHSL(0.28 + (h1 - 0.5) * 0.06, 0.38 + h2 * 0.14, 0.22 + h1 * 0.11);
          pineColors.push(c);
        }
      }

      // 2) 80m 参天巨大树之森（高达 52~64，直观俯瞰 36 单位高的 50m 玛利亚之墙！）
      else if (tile.type === 'giantforest' && (isAnchor || (isHalf && tile.variant > 0.45))) {
        const sc = 0.92 + tile.variant * 0.34;
        const trunkH = 38 * sc;
        const tx = tile.x + (tile.variant - 0.5) * 3.5;
        const tz = tile.z + (((tile.variant * 13) % 1) - 0.5) * 3.5;
        const ty = T.heightAt(tx, tz) - 1.2;
        tmpQuat.setFromAxisAngle(upVec, tile.variant * Math.PI * 2);

        tmpPos.set(tx, ty + trunkH * 0.5, tz);
        tmpScale.set(2.5 * sc, trunkH, 2.5 * sc);
        tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
        giantTrunks.push(tmpMat4.clone());

        tmpPos.set(tx, ty + trunkH + 1.5 * sc, tz);
        tmpScale.set(14.5 * sc, 7.6 * sc, 13.8 * sc);
        tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
        giantCan1.push(tmpMat4.clone());

        tmpPos.set(tx + (tile.variant - 0.5) * 2.5, ty + trunkH + 7.2 * sc, tz - (tile.variant - 0.5) * 2.5);
        tmpScale.set(9.8 * sc, 6.2 * sc, 9.5 * sc);
        tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
        giantCan2.push(tmpMat4.clone());

        if (tile.subType === 'canopy_fort') {
          tmpPos.set(tx + 3.2, ty + trunkH * 0.65, tz);
          tmpScale.set(7.2, 1.4, 6.2);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          giantPlatforms.push(tmpMat4.clone());
        } else if (tile.subType === 'amber_root') {
          tmpPos.set(tx + 3.0, ty + 2.5, tz - 1.8);
          tmpScale.set(2.4, 4.8, 2.4);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          giantAmbers.push(tmpMat4.clone());
        }
      }

      // 3) 粗粝花岗岩崇山峰峦（与3D山地网格自然融合，仅最高峰尖覆盖淡霜雪顶）
      else if (tile.type === 'mountain' && (isAnchor || (isHalf && tile.variant > 0.58))) {
        const h = 11 + tile.variant * 12;
        const r = 9.5 + tile.variant * 5.2;
        tmpQuat.setFromAxisAngle(upVec, tile.variant * Math.PI * 2);
        tmpPos.set(tile.x, surfY + h * 0.25 - 3.0, tile.z);
        tmpScale.set(r, h, r * 0.86);
        tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
        mtnBodies.push(tmpMat4.clone());

        if (surfY > 26 || tile.variant > 0.68) {
          tmpPos.set(tile.x, surfY + h * 0.61 - 2.3, tile.z);
          tmpScale.set(r * 0.34, h * 0.26, r * 0.32);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          mtnCaps.push(tmpMat4.clone());
        }
      }

      // 4) 城壁都市（12座瓮城）、王都外环与腹地村镇 -> 高密度欧式红瓦半木建筑群
      else if (['city', 'town', 'capital'].includes(tile.type)) {
        if (tile.type === 'capital' && tile.r < 44) continue;
        if (isFallen) {
          if (isHalf) {
            tmpQuat.setFromAxisAngle(upVec, tile.variant * 3.14);
            tmpPos.set(tile.x, surfY + 1.6, tile.z);
            tmpScale.set(5.2, 3.2 + tile.variant * 2.2, 4.2);
            tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
            fallenRuins.push(tmpMat4.clone());

            if (tile.subType === 'hive_spire' && isAnchor) {
              tmpPos.set(tile.x + 1.5, surfY + 4.8, tile.z - 1.2);
              tmpScale.set(2.4, 9.6, 2.4);
              tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
              hiveSpires.push(tmpMat4.clone());
            }
          }
          continue;
        }

        const dense = tile.type === 'city' || tile.type === 'capital';
        const cnt = dense ? (isHalf ? 2 : 1) : (isAnchor ? 2 : 0);
        for (let b = 0; b < cnt; b++) {
          const h1 = GEO.hash2(tile.i * 3 + b, tile.j * 9 + b, 77);
          const h2 = GEO.hash2(tile.i * 7 + b, tile.j * 5 + b, 89);
          const ox = cnt > 1 ? (b === 0 ? -2.4 : 2.4) + (h1 - 0.5) * 1.6 : (h1 - 0.5) * 3.0;
          const oz = cnt > 1 ? (b === 0 ? -1.8 : 2.1) + (h2 - 0.5) * 1.6 : (h2 - 0.5) * 3.0;
          const bx = tile.x + ox, bz = tile.z + oz;
          const by = T.heightAt(bx, bz) - 0.4;
          const bw = 3.2 + h1 * 2.4;
          const bd = 2.8 + h2 * 2.0;
          const bh = dense ? 4.2 + h1 * 4.2 : 3.0 + h1 * 2.4;
          const rh = 2.4 + h2 * 1.6;
          const rot = tile.deg * DEG + (b % 2) * (Math.PI * 0.5) + (h1 - 0.5) * 0.25;
          tmpQuat.setFromAxisAngle(upVec, rot);

          tmpPos.set(bx, by + bh * 0.5, bz);
          tmpScale.set(bw, bh, bd);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          urbanBodies.push(tmpMat4.clone());

          tmpPos.set(bx, by + bh + rh * 0.5 - 0.1, bz);
          tmpScale.set(bw * 1.12, rh, bd * 1.12);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          urbanRoofs.push(tmpMat4.clone());

          // 屋顶色调：王都偏金铜/皇家蓝，瓮城偏文明欧式暖赤陶红瓦
          const rc = tile.type === 'capital'
            ? (h2 > 0.45 ? new THREE.Color(0xc99c46) : new THREE.Color(0x526d8a))
            : (h2 > 0.72 ? new THREE.Color(0x63788f) : new THREE.Color().setHSL(0.03 + (h1 - 0.5) * 0.03, 0.58, 0.42 + h2 * 0.10));
          urbanRoofCols.push(rc);
        }
      }

      // 5) 冰爆石晶洞：璀璨幽蓝多面发光晶簇
      else if (tile.type === 'crystal' && (isAnchor || (isHalf && tile.variant > 0.55))) {
        for (let c = 0; c < 3; c++) {
          const ang = c * 2.1 + tile.variant * 5;
          const dist = c === 0 ? 0 : 2.5;
          const h = c === 0 ? 10.5 + tile.variant * 4.0 : 5.5 + c * 1.6;
          tmpQuat.setFromEuler(new THREE.Euler((c - 1) * 0.22, ang, (c % 2 ? 0.18 : -0.18)));
          tmpPos.set(tile.x + Math.cos(ang) * dist, surfY + h * 0.42, tile.z + Math.sin(ang) * dist);
          tmpScale.set(1.6 + (c === 0 ? 0.8 : 0), h, 1.6 + (c === 0 ? 0.8 : 0));
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          crystalShards.push(tmpMat4.clone());
        }
      }

      // 6) 先民遗迹：黑曜方尖碑
      else if (tile.type === 'ruins' && isAnchor) {
        tmpQuat.setFromAxisAngle(upVec, tile.variant * Math.PI);
        tmpPos.set(tile.x, surfY + 6.5, tile.z);
        tmpScale.set(2.8, 13.5, 2.8);
        tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
        obelisks.push(tmpMat4.clone());
      }

      // 7) 远古王虫骸骨坑：森白弧形巨肋骨拱门
      else if (tile.type === 'crater' && isAnchor) {
        for (let r = 0; r < 3; r++) {
          const off = (r - 1) * 3.4;
          tmpQuat.setFromEuler(new THREE.Euler(0, tile.deg * DEG, 0));
          tmpPos.set(tile.x + Math.cos(tile.deg * DEG) * off, surfY + 1.5, tile.z + Math.sin(tile.deg * DEG) * off);
          tmpScale.set(1.0, 1.15 - Math.abs(r - 1) * 0.15, 1.0);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          ribArches.push(tmpMat4.clone());
        }
      }

      // 8) 农田动态旋转大风车
      else if (tile.type === 'farm' && isAnchor && tile.subType === 'windmill' && tile.variant > 0.64) {
        const wm = createWindmillModel(tile.x, surfY, tile.z, tile.variant * Math.PI * 2);
        propGroup.add(wm.group);
        windmills.push(wm);
      }

      // 9) 罗马双层引水高架渠
      else if (tile.type === 'plains' && isAnchor && tile.subType === 'aqueduct' && tile.variant > 0.56) {
        tmpQuat.setFromAxisAngle(upVec, -tile.deg * DEG);
        tmpPos.set(tile.x, surfY + 3.2, tile.z);
        tmpScale.set(11.5, 6.4, 2.8);
        tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
        aqueducts.push(tmpMat4.clone());
      }

      // 10) 跨河石拱桥
      else if (tile.type === 'bridge' && isHalf) {
        tmpQuat.setFromAxisAngle(upVec, -tile.deg * DEG);
        tmpPos.set(tile.x, surfY + 1.2, tile.z);
        tmpScale.set(11.5, 3.2, 6.5);
        tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
        bridges.push(tmpMat4.clone());
      }

      // 11) 50m 巨墙垂直蒸汽升降塔
      else if (tile.type === 'wall' && isAnchor && tile.subType === 'steam_lift' && tile.variant > 0.78) {
        tmpQuat.setFromAxisAngle(upVec, -tile.deg * DEG);
        tmpPos.set(tile.x, surfY + WALL_H * 0.45, tile.z);
        tmpScale.set(4.2, WALL_H * 0.92, 4.2);
        tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
        steamLifts.push(tmpMat4.clone());
      }
    }

    // ---- 实例化提交（超低 DrawCall，极速 60FPS） ----
    function emitInstanced(geo, mat, mats, cols, castShad, recvShad) {
      if (!mats.length) return null;
      const im = new THREE.InstancedMesh(geo, mat, mats.length);
      for (let i = 0; i < mats.length; i++) {
        im.setMatrixAt(i, mats[i]);
        if (cols && cols[i]) im.setColorAt(i, cols[i]);
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = !!castShad;
      im.receiveShadow = !!recvShad;
      propGroup.add(im);
      return im;
    }

    // 松林（深翠三层树冠 + 树干）
    emitInstanced(new THREE.CylinderGeometry(0.45, 0.7, 1, 5), new THREE.MeshStandardMaterial({ color: 0x4c341f, roughness: 0.94 }), pineTrunks, null, false, false);
    const pineMat1 = new THREE.MeshStandardMaterial({ color: 0x8eb87e, roughness: 0.88, flatShading: true });
    const pineMat2 = new THREE.MeshStandardMaterial({ color: 0xa4cc92, roughness: 0.85, flatShading: true });
    const pineMat3 = new THREE.MeshStandardMaterial({ color: 0xbadfa4, roughness: 0.82, flatShading: true });
    const coneGeo = new THREE.ConeGeometry(1, 1, 6);
    emitInstanced(coneGeo, pineMat1, pineTier1, pineColors, true, true);
    emitInstanced(coneGeo, pineMat2, pineTier2, pineColors, true, true);
    emitInstanced(coneGeo, pineMat3, pineTier3, pineColors, false, true);

    // 80m 参天巨树之森（沉郁红杉巨干 + 深翡翠巨冠）
    emitInstanced(new THREE.CylinderGeometry(0.55, 1.0, 1, 7), new THREE.MeshStandardMaterial({ color: 0x472c1a, roughness: 0.95 }), giantTrunks, null, true, true);
    emitInstanced(new THREE.DodecahedronGeometry(0.74, 1), new THREE.MeshStandardMaterial({ color: 0x1a4422, roughness: 0.88, flatShading: true }), giantCan1, null, true, true);
    emitInstanced(new THREE.DodecahedronGeometry(0.72, 1), new THREE.MeshStandardMaterial({ color: 0x265c2d, roughness: 0.84, flatShading: true }), giantCan2, null, true, true);
    emitInstanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x8c6438, roughness: 0.88 }), giantPlatforms, null, true, true);
    emitInstanced(new THREE.OctahedronGeometry(0.7, 0), new THREE.MeshStandardMaterial({ color: 0xffb833, emissive: 0x804200, roughness: 0.25, metalness: 0.2 }), giantAmbers, null, false, false);

    // 粗粝花岗岩崇山 + 霜雪峰尖
    const cragGeo = new THREE.ConeGeometry(1, 1, 7);
    const cragPos = cragGeo.attributes.position;
    for (let i = 0; i < cragPos.count; i++) {
      const py = cragPos.getY(i);
      if (py < 0.45) {
        const px = cragPos.getX(i), pz = cragPos.getZ(i);
        const jitter = 0.82 + 0.34 * GEO.hash2(Math.round(px * 10), Math.round(pz * 10), 19);
        cragPos.setX(i, px * jitter);
        cragPos.setZ(i, pz * jitter);
      }
    }
    cragGeo.computeVertexNormals();
    emitInstanced(cragGeo, new THREE.MeshStandardMaterial({ color: 0x4f4a43, roughness: 0.95, flatShading: true }), mtnBodies, null, true, true);
    emitInstanced(cragGeo, new THREE.MeshStandardMaterial({ color: 0xd4dbe2, roughness: 0.78, flatShading: true }), mtnCaps, null, false, true);

    // 城壁都市半木房屋 + 欧式赤陶红瓦屋顶
    urbanWallMat = new THREE.MeshStandardMaterial({
      map: M.timeOfDay === 'dusk' ? lib.timberDusk : lib.timberDay,
      roughness: 0.80,
      emissive: new THREE.Color(M.timeOfDay === 'dusk' ? 0x3b2610 : 0x160f08),
      emissiveIntensity: (TOD_PRESETS[M.timeOfDay] || TOD_PRESETS.golden).windowEmissive,
    });
    const urbanRoofMat = new THREE.MeshStandardMaterial({ map: lib.roofTerracotta, roughness: 0.70 });
    emitInstanced(new THREE.BoxGeometry(1, 1, 1), urbanWallMat, urbanBodies, null, true, true);
    const pyrGeo = new THREE.ConeGeometry(0.75, 1, 4);
    pyrGeo.rotateY(Math.PI * 0.25);
    emitInstanced(pyrGeo, urbanRoofMat, urbanRoofs, urbanRoofCols, true, true);

    // 沦陷区废墟与虫巢尖塔
    emitInstanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x45322c, roughness: 0.96 }), fallenRuins, null, true, true);
    emitInstanced(new THREE.ConeGeometry(0.8, 1, 5), new THREE.MeshStandardMaterial({ color: 0x7d2618, emissive: 0x99260a, emissiveIntensity: 0.65, roughness: 0.6 }), hiveSpires, null, true, false);

    // 冰爆晶簇
    emitInstanced(
      new THREE.OctahedronGeometry(0.7, 0),
      new THREE.MeshStandardMaterial({ color: 0x70ecff, emissive: 0x1ea8cc, emissiveIntensity: 0.85, roughness: 0.16, metalness: 0.25, transparent: true, opacity: 0.9 }),
      crystalShards, null, false, false
    );

    // 先民方尖碑 + 王虫巨肋骨 + 罗马引水渠 + 石拱桥 + 蒸汽升降台
    emitInstanced(new THREE.CylinderGeometry(0.22, 0.72, 1, 4), new THREE.MeshStandardMaterial({ color: 0x4d465e, roughness: 0.45, metalness: 0.35 }), obelisks, null, true, true);
    emitInstanced(new THREE.TorusGeometry(4.4, 0.58, 6, 12, Math.PI), new THREE.MeshStandardMaterial({ color: 0xe6dac4, roughness: 0.76 }), ribArches, null, true, true);
    emitInstanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ map: lib.wallSina.map, roughness: 0.82 }), aqueducts, null, true, true);
    emitInstanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ map: lib.wallRose.map, roughness: 0.84 }), bridges, null, true, true);
    emitInstanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x5c5852, roughness: 0.65, metalness: 0.42 }), steamLifts, null, true, true);
  }

  function createWindmillModel(x, y, z, rotY) {
    const group = new THREE.Group();
    group.position.set(x, y - 0.3, z);
    group.rotation.y = rotY;
    const tower = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4, 2.3, 8.2, 7),
      new THREE.MeshStandardMaterial({ color: 0xdfd2b8, roughness: 0.82 })
    );
    tower.position.y = 4.1;
    tower.castShadow = true;
    group.add(tower);

    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(1.85, 2.5, 7),
      new THREE.MeshStandardMaterial({ map: lib.roofTerracotta, roughness: 0.72 })
    );
    cap.position.y = 9.4;
    group.add(cap);

    const rotor = new THREE.Group();
    rotor.position.set(0, 7.2, 1.75);
    const sailMat = new THREE.MeshStandardMaterial({ color: 0xf7efe0, roughness: 0.75, side: THREE.DoubleSide });
    const sparMat = new THREE.MeshStandardMaterial({ color: 0x5a3e28, roughness: 0.88 });
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 2;
      const spar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 5.4, 0.2), sparMat);
      spar.position.y = 2.7;
      arm.add(spar);
      const sail = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 4.1), sailMat);
      sail.position.set(0.72, 3.1, 0.05);
      arm.add(sail);
      rotor.add(arm);
    }
    group.add(rotor);
    return { group, rotor, phase: x * 0.1 + z * 0.1 };
  }

  /* ======================= 9. 玩家建造的 20 种专属 Civ 微缩建筑模型 ======================= */
  function createPlayerBuildingMesh(type, underConstruction) {
    const g = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: 0xd9cdb8, roughness: 0.78 });
    const darkStone = new THREE.MeshStandardMaterial({ color: 0x7a756e, roughness: 0.86 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x8b6239, roughness: 0.86 });
    const terra = new THREE.MeshStandardMaterial({ map: lib.roofTerracotta, roughness: 0.68 });
    const slate = new THREE.MeshStandardMaterial({ map: lib.roofSlate, roughness: 0.62, metalness: 0.14 });
    const gold = new THREE.MeshStandardMaterial({ map: lib.roofGold, color: 0xf2ca6c, roughness: 0.30, metalness: 0.72 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x8be2dc, emissive: 0x164a46, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.84 });

    if (underConstruction) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(7.5, 2.2, 7.5), wood);
      base.position.y = 1.1; base.castShadow = true;
      g.add(base);
      const crane = new THREE.Mesh(new THREE.BoxGeometry(0.7, 9.5, 0.7), wood);
      crane.position.set(2.2, 4.75, 2.2); crane.rotation.z = 0.18;
      g.add(crane);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.5, 0.5), wood);
      beam.position.set(0.2, 8.8, 2.2);
      g.add(beam);
      return g;
    }

    const addBox = (w, h, d, x, y, z, mat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
      g.add(m); return m;
    };
    const addCone = (r, h, seg, x, y, z, mat, rotY) => {
      const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat);
      m.position.set(x, y, z); if (rotY) m.rotation.y = rotY;
      m.castShadow = true; g.add(m); return m;
    };
    const addCyl = (rt, rb, h, seg, x, y, z, mat) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
      m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
      g.add(m); return m;
    };

    switch (type) {
      case 'farm': {
        addBox(5.2, 4.2, 4.4, -1.6, 2.1, 0, stone);
        addCone(3.8, 2.8, 4, -1.6, 5.6, 0, terra, Math.PI * 0.25);
        addCyl(1.5, 1.8, 7.2, 8, 2.8, 3.6, 1.4, stone);
        addCone(1.9, 2.2, 8, 2.8, 8.3, 1.4, terra);
        break;
      }
      case 'greenhouse': {
        addBox(8.6, 2.0, 6.2, 0, 1.0, 0, stone);
        const dome = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.0, 8.2, 12, 1, false, 0, Math.PI), glass);
        dome.rotation.z = Math.PI * 0.5;
        dome.position.set(0, 2.0, 0);
        g.add(dome);
        break;
      }
      case 'workshop': {
        addBox(8.2, 5.4, 6.4, -0.5, 2.7, 0, new THREE.MeshStandardMaterial({ color: 0x9c6d56, roughness: 0.85 }));
        addCone(5.6, 2.6, 4, -0.5, 6.7, 0, slate, Math.PI * 0.25);
        addCyl(0.85, 1.25, 11.5, 8, 3.1, 5.75, -1.8, darkStone);
        addCyl(0.70, 1.05, 9.2, 8, 3.1, 4.6, 1.4, darkStone);
        break;
      }
      case 'market': {
        addBox(6.8, 4.2, 5.4, 0, 2.1, -0.8, stone);
        addCone(4.8, 2.6, 4, 0, 5.5, -0.8, terra, Math.PI * 0.25);
        // 色彩斑斓的集市遮阳棚
        addBox(2.8, 2.0, 2.2, -2.5, 1.0, 3.2, new THREE.MeshStandardMaterial({ color: 0xd9563b, roughness: 0.8 }));
        addBox(2.8, 2.0, 2.2, 2.2, 1.0, 3.2, new THREE.MeshStandardMaterial({ color: 0xe2b24c, roughness: 0.8 }));
        break;
      }
      case 'cathedral': {
        addBox(9.2, 7.6, 6.4, 0, 3.8, 0, stone);
        addCone(6.0, 4.6, 4, 0, 9.9, 0, slate, Math.PI * 0.25);
        addCyl(1.6, 2.0, 15.0, 8, -3.4, 7.5, 0, stone);
        addCone(2.2, 7.2, 8, -3.4, 18.6, 0, gold);
        break;
      }
      case 'shrine': {
        addCyl(3.4, 4.2, 2.4, 8, 0, 1.2, 0, stone);
        addCyl(2.2, 2.6, 6.8, 8, 0, 5.6, 0, stone);
        addCone(3.0, 4.8, 8, 0, 11.4, 0, gold);
        break;
      }
      case 'academy':
      case 'archive': {
        addBox(8.2, 5.2, 6.8, 0, 2.6, 0, stone);
        const obs = new THREE.Mesh(new THREE.SphereGeometry(3.3, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), slate);
        obs.position.set(0, 5.2, 0); obs.castShadow = true;
        g.add(obs);
        const brassRing = new THREE.Mesh(new THREE.TorusGeometry(3.3, 0.24, 6, 16), gold);
        brassRing.rotation.x = Math.PI * 0.5; brassRing.position.y = 5.3;
        g.add(brassRing);
        break;
      }
      case 'manor': {
        addBox(8.8, 5.8, 5.2, 0, 2.9, 0, stone);
        addCone(6.0, 3.4, 4, 0, 7.5, 0, new THREE.MeshStandardMaterial({ color: 0x6f3c58, roughness: 0.62 }), Math.PI * 0.25);
        addBox(2.6, 4.4, 3.6, -4.4, 2.2, 1.4, stone);
        addBox(2.6, 4.4, 3.6, 4.4, 2.2, 1.4, stone);
        break;
      }
      case 'barracks': {
        addBox(8.2, 5.6, 7.0, 0, 2.8, 0, darkStone);
        [-3.6, 3.6].forEach((ox) => {
          addBox(2.2, 8.2, 2.2, ox, 4.1, 3.0, darkStone);
          addCone(1.7, 2.6, 4, ox, 9.5, 3.0, terra, Math.PI * 0.25);
        });
        addBox(0.3, 5.5, 2.8, 0, 8.2, 0, new THREE.MeshStandardMaterial({ color: 0xc9352b, roughness: 0.7 }));
        break;
      }
      case 'clinic': {
        addBox(7.8, 4.8, 5.8, 0, 2.4, 0, new THREE.MeshStandardMaterial({ color: 0xedeae2, roughness: 0.7 }));
        addCone(5.4, 2.8, 4, 0, 6.2, 0, new THREE.MeshStandardMaterial({ map: lib.roofGreen, roughness: 0.65 }), Math.PI * 0.25);
        break;
      }
      case 'housing': {
        addBox(5.2, 6.2, 4.2, -1.8, 3.1, 0, stone);
        addCone(3.8, 2.5, 4, -1.8, 7.45, 0, terra, Math.PI * 0.25);
        addBox(4.2, 4.8, 3.8, 2.4, 2.4, 1.0, stone);
        addCone(3.1, 2.2, 4, 2.4, 5.9, 1.0, terra, Math.PI * 0.25);
        break;
      }
      case 'quarry': {
        addBox(7.2, 3.2, 6.0, 0, 1.6, 0, darkStone);
        addBox(4.5, 2.8, 3.8, -1.2, 4.2, -0.6, stone);
        addBox(0.6, 8.5, 0.6, 2.8, 4.2, 1.6, wood);
        break;
      }
      case 'lumber': {
        addBox(6.8, 3.6, 5.0, -0.8, 1.8, 0, wood);
        addCone(4.8, 2.4, 4, -0.8, 4.8, 0, terra, Math.PI * 0.25);
        addCyl(0.7, 0.7, 4.8, 6, 3.0, 0.7, 1.2, wood).rotation.z = Math.PI * 0.5;
        break;
      }
      case 'fishery': {
        addBox(6.2, 3.4, 4.6, 0, 2.2, -1.0, wood);
        addCone(4.4, 2.2, 4, 0, 5.0, -1.0, slate, Math.PI * 0.25);
        addBox(2.2, 0.6, 5.5, 0, 0.9, 3.0, wood);
        break;
      }
      case 'tower': {
        // 50m 墙顶轨道重炮炮台
        addCyl(2.8, 3.6, 5.6, 8, 0, 2.8, 0, darkStone);
        const barrel = addCyl(0.45, 0.65, 6.2, 8, 2.6, 6.2, 0, new THREE.MeshStandardMaterial({ color: 0x3b3d42, metalness: 0.75, roughness: 0.32 }));
        barrel.rotation.z = -Math.PI * 0.42;
        break;
      }
      case 'watchtower': {
        addCyl(1.8, 2.6, 11.5, 6, 0, 5.75, 0, wood);
        addBox(4.4, 2.2, 4.4, 0, 12.0, 0, wood);
        addCone(3.4, 3.2, 4, 0, 14.7, 0, slate, Math.PI * 0.25);
        break;
      }
      case 'beacon': {
        // 母息共鸣塔（真结局核心奇迹：发光晶体塔 + 悬浮旋转能量环！）
        addCyl(2.4, 3.8, 13.5, 8, 0, 6.75, 0, stone);
        const core = new THREE.Mesh(
          new THREE.OctahedronGeometry(2.6, 0),
          new THREE.MeshStandardMaterial({ color: 0x8cfaff, emissive: 0x22d6ee, emissiveIntensity: 1.4, roughness: 0.15 })
        );
        core.position.y = 16.5;
        g.add(core);
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(4.4, 0.35, 8, 24),
          new THREE.MeshStandardMaterial({ color: 0x9efaff, emissive: 0x38e5ff, emissiveIntensity: 1.1, metalness: 0.4, roughness: 0.2 })
        );
        ring.position.y = 16.5;
        g.add(ring);
        beaconRings.push(ring);
        break;
      }
      default: {
        addBox(6.0, 4.6, 5.2, 0, 2.3, 0, stone);
        addCone(4.2, 2.6, 4, 0, 5.9, 0, terra, Math.PI * 0.25);
      }
    }
    return g;
  }

  /* ======================= 10. 玩家建筑 / 虫潮脉冲弧 / 序章进军光轨动态更新 ======================= */
  M.rebuildDynamicState = function () {
    const s = G.state;
    if (!s || !scene) return;

    if (dynamicGroup) {
      scene.remove(dynamicGroup);
      dynamicGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);
    beaconRings.length = 0;
    swarmArcs.length = 0;

    // 1) 所有已建及在建的玩家设施
    s.districts.forEach((d) => {
      if (d.fallen) return;
      const wallBuildings = [];
      d.buildings.forEach((b) => {
        const def = D.buildings[b.type];
        if (!def) return;
        if (def.onWall) {
          wallBuildings.push(b);
          return;
        }
        if (b.tileId == null || !T.tiles[b.tileId]) return;
        const tile = T.tiles[b.tileId];
        const mesh = createPlayerBuildingMesh(b.type, b.left > 0);
        const sy = tile.y != null ? tile.y : GEO.groundY(tile.r);
        mesh.position.set(tile.x, sy - 0.3, tile.z);
        mesh.rotation.y = -tile.deg * DEG;
        dynamicGroup.add(mesh);
      });

      // 墙顶防御设施（炮台 / 瞭望塔 / 母息共鸣塔）
      if (d.ring >= 1 && wallBuildings.length) {
        const rWall = WALL_R[d.ring];
        const wY = GEO.groundY(rWall) + WALL_H;
        wallBuildings.forEach((b, idx) => {
          let wx, wz, rot;
          if (d.isBastion) {
            const u = ((idx + 1) / (wallBuildings.length + 1) - 0.5) * 1.15;
            const pt = GEO.bastionCurvePoint(d.ring, d.bastionAngle * DEG, u, 0);
            wx = pt.x; wz = pt.z; rot = d.bastionAngle * DEG;
          } else {
            const span = E.sectorSpan(d.ring, d.idx);
            const ang = (span[0] + (span[1] - span[0]) * ((idx + 1) / (wallBuildings.length + 1))) * DEG;
            wx = Math.cos(ang) * rWall;
            wz = Math.sin(ang) * rWall;
            rot = ang;
          }
          const mesh = createPlayerBuildingMesh(b.type, b.left > 0);
          mesh.position.set(wx, wY, wz);
          mesh.rotation.y = -rot;
          dynamicGroup.add(mesh);
        });
      }
    });

    // 2) 墙外已发现远征遗址 3D 金铜地标柱
    const siteMat = new THREE.MeshStandardMaterial({ color: 0xf0be62, emissive: 0x704810, metalness: 0.7, roughness: 0.3 });
    const siteDoneMat = new THREE.MeshStandardMaterial({ color: 0x787066, roughness: 0.85 });
    for (const id in D.sites) {
      const st = s.sites[id];
      if (!st || !st.known) continue;
      const site = D.sites[id];
      const ang = (site.idx * 45) * DEG;
      const r = WALL_R[3] + 108;
      const sx = Math.cos(ang) * r, sz = Math.sin(ang) * r;
      const pillar = new THREE.Mesh(new THREE.OctahedronGeometry(5.5, 0), st.explored ? siteDoneMat : siteMat);
      pillar.position.set(sx, 12, sz);
      pillar.scale.set(1, 2.0, 1);
      dynamicGroup.add(pillar);
    }

    // 3) 虫潮已侦测来袭方向的 3D 腥红进攻光弧
    const tide = s.swarm && s.swarm.tide;
    if (tide && tide.targets) {
      tide.targets.forEach((tg) => {
        if (!tg.seen) return;
        const ang = (tg.dir * 45) * DEG;
        const rStart = WALL_R[3] + 145;
        const rEnd = WALL_R[3] + 22;
        const p0 = new THREE.Vector3(Math.cos(ang) * rStart, 18, Math.sin(ang) * rStart);
        const pm = new THREE.Vector3(Math.cos(ang) * ((rStart + rEnd) * 0.5), 76, Math.sin(ang) * ((rStart + rEnd) * 0.5));
        const p1 = new THREE.Vector3(Math.cos(ang) * rEnd, WALL_H + 14, Math.sin(ang) * rEnd);
        const curve = new THREE.QuadraticBezierCurve3(p0, pm, p1);
        const tubeGeo = new THREE.TubeGeometry(curve, 24, 2.4, 8, false);
        const tubeMat = new THREE.MeshBasicMaterial({ color: 0xff4238, transparent: true, opacity: 0.82 });
        const mesh = new THREE.Mesh(tubeGeo, tubeMat);
        dynamicGroup.add(mesh);
        swarmArcs.push(mesh);
      });
    }

    // 4) 序章模式：高亮自南部灰港一路北伐王都的金色进军弧线
    if (G.ui && G.ui.isPrologue && G.ui.isPrologue()) {
      const stage = (G.prologueState && G.prologueState.stage) || 1;
      const pts = [
        new THREE.Vector3(-(WALL_R[3] + 20), 22, 0),
        new THREE.Vector3(-(WALL_R[2] + 18), 32, 0),
        new THREE.Vector3(20, 44, 240),
        new THREE.Vector3(-(WALL_R[1] + 14), 48, 0),
        new THREE.Vector3(0, 68, 0),
      ];
      for (let i = 0; i < Math.min(stage, pts.length - 1); i++) {
        const a = pts[i], b = pts[i + 1];
        const mid = a.clone().lerp(b, 0.5);
        mid.y += 42;
        const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
        const tGeo = new THREE.TubeGeometry(curve, 24, 2.1, 8, false);
        const isCurrent = i === stage - 1;
        const tMat = new THREE.MeshBasicMaterial({
          color: isCurrent ? 0xffcf5a : 0xd49b3c,
          transparent: true,
          opacity: isCurrent ? 0.92 : 0.45,
        });
        dynamicGroup.add(new THREE.Mesh(tGeo, tMat));
      }
    }
  };

  /* ======================= 11. 动态生活元素：蒸汽列车、白帆驳船、高空云层、灰港硝烟 ======================= */
  function buildLivingWorldFX() {
    animGroup = new THREE.Group();
    scene.add(animGroup);

    // 1) 四条王立十字干道装甲蒸汽列车
    const locoMat = new THREE.MeshStandardMaterial({ color: 0x353b42, metalness: 0.65, roughness: 0.35 });
    const brassTrim = new THREE.MeshStandardMaterial({ color: 0xd9a84e, metalness: 0.78, roughness: 0.28 });
    [0, 90, 180, 270].forEach((deg, idx) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(8.5, 3.2, 3.2), locoMat);
      body.position.y = 1.6; body.castShadow = true;
      g.add(body);
      const boiler = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 4.8, 8), brassTrim);
      boiler.rotation.z = Math.PI * 0.5; boiler.position.set(1.8, 2.5, 0);
      g.add(boiler);
      const puff = new THREE.Sprite(new THREE.SpriteMaterial({ map: lib.smokeSprite, color: 0xf4f2ee, transparent: true, opacity: 0.62, depthWrite: false }));
      puff.position.set(3.2, 5.8, 0);
      puff.scale.set(6, 6, 1);
      g.add(puff);
      animGroup.add(g);
      trains.push({ group: g, puff, deg, idx });
    });

    // 2) 四条辐射大河白帆驳船
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x6b4528, roughness: 0.85 });
    const sailMat = new THREE.MeshStandardMaterial({ color: 0xf6eedb, roughness: 0.72, side: THREE.DoubleSide });
    [30, 120, 210, 300].forEach((baseDeg, idx) => {
      const g = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.1, 2.2), hullMat);
      hull.position.y = 0.4;
      g.add(hull);
      const sail = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 4.4), sailMat);
      sail.position.set(0, 3.2, 0);
      g.add(sail);
      animGroup.add(g);
      barges.push({ group: g, baseDeg, idx });
    });

    // 3) 漂移高空柔云
    for (let i = 0; i < 14; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: lib.smokeSprite,
        color: 0xfff8ee,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      }));
      const r = 180 + GEO.hash2(i, 1, 505) * 650;
      const ang = (i / 14) * Math.PI * 2;
      const y = 148 + GEO.hash2(i, 2, 505) * 48;
      const sz = 110 + GEO.hash2(i, 3, 505) * 95;
      sp.scale.set(sz * 1.5, sz * 0.75, 1);
      animGroup.add(sp);
      clouds.push({ sprite: sp, r, ang, y, speed: 0.008 + GEO.hash2(i, 4, 505) * 0.008 });
    }

    // 4) 南部沦陷区（希干希纳灰港，180° = -X）专属体积浓烟与升腾火星
    fxGroup = new THREE.Group();
    scene.add(fxGroup);

    const bCenterR = WALL_R[3] + BASTION_CFG[3].outLen * 0.5;
    for (let i = 0; i < 36; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: lib.smokeSprite,
        color: i % 3 === 0 ? 0x3b2c26 : 0x221b18,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      }));
      fxGroup.add(sp);
      smokeParticles.push({
        sprite: sp,
        x: -bCenterR + (Math.random() - 0.5) * 58,
        z: (Math.random() - 0.5) * 64,
        y: Math.random() * 92,
        vy: 12 + Math.random() * 14,
        baseScale: 20 + Math.random() * 24,
      });
    }

    for (let i = 0; i < 42; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: lib.glowSprite,
        color: i % 2 ? 0xff9436 : 0xff5a28,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      fxGroup.add(sp);
      emberParticles.push({
        sprite: sp,
        x: -bCenterR + (Math.random() - 0.5) * 62,
        z: (Math.random() - 0.5) * 66,
        y: Math.random() * 84,
        vy: 18 + Math.random() * 22,
        phase: Math.random() * Math.PI * 2,
      });
    }

    // 灰港沦陷火光点光源
    const fireLight = new THREE.PointLight(0xff5a22, 2.2, 210, 1.6);
    fireLight.position.set(-bCenterR, 24, 0);
    fireLight.userData.baseInt = 2.2;
    torchLights.push(fireLight);
    fxGroup.add(fireLight);
  }

  /* ======================= 12. 射线拾取与鼠标/键盘控制 ======================= */
  function raycastGround(sx, sy) {
    if (!camera || !terrainMesh) return null;
    ndc.x = (sx / W) * 2 - 1;
    ndc.y = -(sy / H) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(terrainMesh, false);
    if (hits.length > 0) return hits[0].point;
    // 回退到水平面求交
    const plane = new THREE.Plane(upVec, -M.cam.ty);
    const pt = new THREE.Vector3();
    return raycaster.ray.intersectPlane(plane, pt) ? pt : null;
  }

  function pickAt(sx, sy) {
    const pt = raycastGround(sx, sy);
    if (!pt) return null;
    const tile = T.tileAt(pt.x, pt.z);
    if (tile) return { kind: 'tile', tile, id: tile.owner, point: pt };
    return null;
  }
  M.pickAtScreen = pickAt;

  function updateHover(sx, sy) {
    const hit = pickAt(sx, sy);
    const prev = M.hoverTileId;
    M.hover = hit;
    M.hoverTileId = hit && hit.kind === 'tile' ? hit.tile.id : null;
    if (terrainUniforms) {
      if (hit && hit.tile) terrainUniforms.uHovTile.value.set(hit.tile.x, hit.tile.z);
      else terrainUniforms.uHovTile.value.set(-9999, -9999);
    }
    if (canvas) {
      canvas.style.cursor = hit ? 'pointer' : M.dragMode === 'pan' ? 'grab' : 'move';
    }
    if (prev !== M.hoverTileId) renderTileProbe();
  }

  function handleClick(sx, sy) {
    const hit = pickAt(sx, sy);
    if (!hit) return;
    if (hit.kind === 'tile') {
      if (G.ui && G.ui.selectTile) G.ui.selectTile(hit.tile.id);
      else if (G.ui && G.ui.selectDistrict) G.ui.selectDistrict(hit.tile.owner);
    }
  }

  function bindInteractions() {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('mousedown', (e) => {
      pointerDown = true;
      dragButton = e.button;
      dragMoved = false;
      lastX = e.clientX;
      lastY = e.clientY;
    });

    window.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (!pointerDown) {
        if (sx >= 0 && sy >= 0 && sx <= W && sy <= H) updateHover(sx, sy);
        return;
      }

      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.hypot(dx, dy) > 3) dragMoved = true;
      lastX = e.clientX;
      lastY = e.clientY;

      const wantOrbit =
        dragButton === 2 || e.shiftKey || M.keys[' '] || (dragButton === 0 && M.dragMode === 'orbit');

      if (wantOrbit) {
        const dir = M.invertOrbit ? -1 : 1;
        M.cam.tYaw += dx * 0.0062 * dir;
        M.cam.tPitch = U.clamp(M.cam.tPitch + dy * 0.0052 * dir, 0.28, 1.42);
      } else {
        const speed = M.cam.dist * 0.00145;
        const cosY = Math.cos(M.cam.yaw), sinY = Math.sin(M.cam.yaw);
        const rightX = -sinY, rightZ = cosY;
        const fwdX = cosY, fwdZ = sinY;
        const ntx = M.cam.targetX - dx * rightX * speed + dy * fwdX * speed;
        const ntz = M.cam.targetZ - dx * rightZ * speed + dy * fwdZ * speed;
        setTargetPos(ntx, ntz, false);
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (!pointerDown) return;
      const wasMoved = dragMoved;
      const btn = dragButton;
      pointerDown = false;
      dragMoved = false;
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
        M.focusTile(hit.tile.id, Math.max(M.cam.tZoom * 1.32, 2.2));
      }
    });

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const anchor = raycastGround(sx, sy);

      const oldDist = M.cam.tDist;
      const factor = e.deltaY < 0 ? 0.86 : 1 / 0.86;
      const newDist = U.clamp(oldDist * factor, 195, 2050);
      M.cam.tDist = newDist;

      // 朝鼠标指向的地面点平滑拉近
      if (anchor && e.deltaY < 0) {
        const pull = 1 - newDist / oldDist;
        setTargetPos(
          M.cam.targetX + (anchor.x - M.cam.targetX) * pull * 0.65,
          M.cam.targetZ + (anchor.z - M.cam.targetZ) * pull * 0.65,
          false
        );
      }
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      M.keys[k] = true;
      if (k === 'g') M.toggleGrid();
      else if (k === 'home' || k === '0') M.resetView();
      else if (k === '=' || k === '+') M.cam.tDist = U.clamp(M.cam.tDist * 0.86, 195, 2050);
      else if (k === '-' || k === '_') M.cam.tDist = U.clamp(M.cam.tDist / 0.86, 195, 2050);
    });
    window.addEventListener('keyup', (e) => { M.keys[e.key.toLowerCase()] = false; });
  }

  /* ======================= 13. 清晰锐利 HTML/CSS 3D 投影世界铭牌、黄铜罗盘与探针 ======================= */
  function buildCompassHUD() {
    if (!compassEl) return;
    compassEl.innerHTML = `
      <div class="compass-rose" id="compass-rose">
        <div class="compass-ring" id="compass-ring">
          <button class="c-dir c-n" data-yaw="0" title="朝向北方 (希娜/罗塞/玛利亚北门)">北</button>
          <button class="c-dir c-e" data-yaw="${Math.PI * 0.5}" title="朝向东方">东</button>
          <button class="c-dir c-s" data-yaw="${Math.PI}" title="朝向南方 (灰港沦陷区)">南</button>
          <button class="c-dir c-w" data-yaw="${-Math.PI * 0.5}" title="朝向西方 (巨树之森)">西</button>
        </div>
        <button class="compass-center" id="compass-pitch-btn" title="切换 3D 透视 / 战术俯视">3D</button>
      </div>
      <div class="cam-pod-grid">
        <button class="pod-btn" id="pod-zin" title="放大">＋</button>
        <button class="pod-btn" id="pod-zout" title="缩小">－</button>
        <button class="pod-btn" id="pod-rotl" title="左旋视角">↺</button>
        <button class="pod-btn" id="pod-rotr" title="右旋视角">↻</button>
        <button class="pod-btn" id="pod-pitch" title="切换俯仰角">∠</button>
        <button class="pod-btn" id="pod-reset" title="复位全景">⌖</button>
      </div>
    `;
    compassEl.querySelectorAll('.c-dir').forEach((btn) => {
      btn.onclick = () => { M.cam.tYaw = parseFloat(btn.getAttribute('data-yaw')); };
    });
    document.getElementById('compass-pitch-btn').onclick = () => {
      M.cam.tPitch = M.cam.tPitch > 1.12 ? 0.68 : 1.38;
    };
    document.getElementById('pod-zin').onclick = () => { M.cam.tDist = U.clamp(M.cam.tDist * 0.84, 195, 2050); };
    document.getElementById('pod-zout').onclick = () => { M.cam.tDist = U.clamp(M.cam.tDist / 0.84, 195, 2050); };
    document.getElementById('pod-rotl').onclick = () => { M.cam.tYaw -= 0.42; };
    document.getElementById('pod-rotr').onclick = () => { M.cam.tYaw += 0.42; };
    document.getElementById('pod-pitch').onclick = () => { M.cam.tPitch = M.cam.tPitch > 0.92 ? 0.44 : M.cam.tPitch + 0.30; };
    document.getElementById('pod-reset').onclick = () => M.resetView();
  }

  function projectToScreen(x, y, z) {
    tmpVec3.set(x, y, z).project(camera);
    if (tmpVec3.z > 1) return null;
    const sx = (tmpVec3.x * 0.5 + 0.5) * W;
    const sy = (-tmpVec3.y * 0.5 + 0.5) * H;
    if (sx < -60 || sx > W + 60 || sy < -30 || sy > H + 30) return null;
    return { x: sx, y: sy };
  }

  const overlayNodes = new Map();

  function upsertOverlayNode(key, tag, cls, inner, onClick, px, py) {
    let el = overlayNodes.get(key);
    if (!el) {
      el = document.createElement(tag);
      if (onClick) el.onclick = onClick;
      overlayEl.appendChild(el);
      overlayNodes.set(key, el);
    }
    if (el.className !== cls) el.className = cls;
    if (el._lastInner !== inner) {
      el.innerHTML = inner;
      el._lastInner = inner;
    }
    el.style.display = '';
    el.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) translate(-50%,-50%)`;
    el._seen = true;
  }

  function updateOverlayLabels() {
    if (!overlayEl || !G.state || !camera) return;
    const s = G.state;
    const ringEl = document.getElementById('compass-ring');
    if (ringEl) {
      ringEl.style.transform = `rotate(${(M.cam.yaw * 180) / Math.PI}deg)`;
    }
    const pitchBtn = document.getElementById('compass-pitch-btn');
    if (pitchBtn) pitchBtn.textContent = M.cam.pitch > 1.12 ? '俯' : '3D';

    overlayNodes.forEach((el) => { el._seen = false; });

    const selDist = G.ui ? G.ui.selectedDistrict : null;

    // 1) 王都与主要突出部瓮城铭牌（Civ VII 式黄铜徽章城标）
    s.districts.forEach((d) => {
      const important = d.ring === 0 || d.isBastion || d.hasGiantForest;
      const isSel = d.id === selDist;
      if (!important && !isSel && M.cam.dist > 820) return;

      const center = T.districtCenter(d.id);
      const r = Math.hypot(center.x, center.z);
      const elev = GEO.groundY(r) + (d.ring === 0 ? 64 : d.isBastion ? 44 : 24);
      const p = projectToScreen(center.x, elev, center.z);
      if (!p) return;

      const isFallen = d.id === 'greyport' && d.fallen;
      const shortName = d.name.includes('·') ? d.name.split('·')[1] : d.name;
      const w = s.walls[d.id];
      const pct = w ? Math.round(w.integrity) : null;
      const barHtml = pct != null && !isFallen && d.ring === 3
        ? `<span class="wb-bar"><i style="width:${pct}%"></i></span>`
        : '';

      const cls = `world-banner ${isFallen ? 'fallen' : d.ring === 0 ? 'capital' : isSel ? 'selected' : d.isBastion ? 'bastion' : 'minor'}`;
      const icon = isFallen ? '🔥' : d.ring === 0 ? '👑' : d.isBastion ? '🛡' : d.hasGiantForest ? '🌳' : '🏘';
      const inner = `<span class="wb-ico">${icon}</span><span class="wb-txt">${shortName}${isFallen ? ' · 沦陷' : ''}</span>${barHtml}`;
      upsertOverlayNode(
        `d:${d.id}`, 'button', cls, inner,
        (ev) => { ev.stopPropagation(); if (G.ui && G.ui.selectDistrict) G.ui.selectDistrict(d.id, true); },
        p.x, p.y
      );
    });

    // 2) 墙外已探明远征遗址
    for (const id in D.sites) {
      const st = s.sites[id];
      if (!st || !st.known) continue;
      const site = D.sites[id];
      const ang = (site.idx * 45) * DEG;
      const r = WALL_R[3] + 108;
      const p = projectToScreen(Math.cos(ang) * r, 26, Math.sin(ang) * r);
      if (!p) continue;
      upsertOverlayNode(
        `s:${id}`, 'button', `world-site ${st.explored ? 'done' : ''}`, `<span>${site.icon} ${site.name}</span>`,
        (ev) => { ev.stopPropagation(); if (G.ui && G.ui.switchTab) G.ui.switchTab('council'); },
        p.x, p.y
      );
    }

    // 3) 虫潮来袭红色警报标签
    const tide = s.swarm && s.swarm.tide;
    if (tide && tide.targets) {
      tide.targets.forEach((tg, idx) => {
        if (!tg.seen) return;
        const ang = (tg.dir * 45) * DEG;
        const r = WALL_R[3] + 128;
        const p = projectToScreen(Math.cos(ang) * r, 46, Math.sin(ang) * r);
        if (!p) return;
        upsertOverlayNode(`t:${idx}`, 'div', 'world-swarm-tag', `⚠️ 虫潮 · 强度 ${tg.strength}`, null, p.x, p.y);
      });
    }

    // 4) 三墙地理标尺悬浮标注
    if (M.showScaleOverlay) {
      [
        { ring: 1, label: '希娜之墙 · 250 km' },
        { ring: 2, label: '罗塞之墙 · 380 km' },
        { ring: 3, label: '玛利亚之墙 · 480 km' },
      ].forEach((sp) => {
        const ang = 42 * DEG + M.cam.yaw;
        const r = WALL_R[sp.ring];
        const p = projectToScreen(Math.cos(ang) * r, GEO.groundY(r) + WALL_H + 8, Math.sin(ang) * r);
        if (!p) return;
        upsertOverlayNode(`sc:${sp.ring}`, 'div', 'world-scale-tag', sp.label, null, p.x, p.y);
      });
    }

    overlayNodes.forEach((el) => {
      if (!el._seen) el.style.display = 'none';
    });
  }

  function renderTileProbe() {
    if (!probeEl || !G.state) return;
    const tid = M.hoverTileId != null ? M.hoverTileId : G.ui ? G.ui.selectedTileId : null;
    if (tid == null || !T.tiles[tid]) {
      probeEl.classList.add('hidden');
      return;
    }
    const tile = T.tiles[tid];
    const bInfo = E.buildingAtTile ? E.buildingAtTile(tile.id) : null;
    const key = `${tile.id}:${bInfo ? bInfo.building.type + bInfo.building.left : ''}:${tile.actionDone ? 1 : 0}`;
    if (key === lastProbeKey) return;
    lastProbeKey = key;

    probeEl.classList.remove('hidden');
    const tDef = D.terrainTypes[tile.type] || D.terrainTypes.plains;
    const d = E.district(tile.owner);
    const isFallen = tile.bastion === 'greyport' && d && d.fallen;
    const syn = T.evaluateSynergy ? T.evaluateSynergy(tile, bInfo ? bInfo.building.type : null) : { tags: [] };
    const realDistKm = Math.round((tile.r / WALL_R[3]) * 480);
    const elevM = Math.round((tile.y || 0) * 14 + 120);

    probeEl.classList.toggle('fallen', !!isFallen);
    probeEl.innerHTML = `
      <div class="probe-top">
        <span class="probe-title">${tDef.icon} ${tile.title || tDef.name}</span>
        ${isFallen ? '<span class="probe-badge bad">🔥 沦陷</span>' : ''}
        ${bInfo ? `<span class="probe-badge bldg">🏛 ${D.buildings[bInfo.building.type].name}${bInfo.building.left > 0 ? '(建)' : ''}</span>` : ''}
        ${tile.action && !tile.actionDone ? '<span class="probe-badge act">⚡ 可探索</span>' : ''}
      </div>
      <div class="probe-mid">${tile.badge || tDef.name}${syn.tags.length ? ' · ' + syn.tags.slice(0, 2).join(' | ') : ''}</div>
      <div class="probe-bot">距王都 ${realDistKm} km · 海拔 ${elevM}m · 辖区：${d ? d.name : ''}</div>
    `;
  }

  /* ======================= 14. 状态同步检测与主渲染循环 ======================= */
  function computeStateSignature() {
    const s = G.state;
    if (!s) return '';
    const gp = E.district('greyport');
    const bSig = s.districts.map((d) => (d.fallen ? 'F' : '') + d.buildings.map((b) => b.type + b.left + (b.tileId || '')).join(',')).join('|');
    const tSig = s.swarm && s.swarm.tide ? s.swarm.tide.targets.map((t) => (t.seen ? t.dir : '')).join('') : '';
    const pSig = G.ui && G.ui.isPrologue && G.ui.isPrologue() ? 'P' + (G.prologueState.stage || 1) : 'M';
    const modCount = s.tileMods ? Object.keys(s.tileMods).length : 0;
    return `${gp && gp.fallen ? 1 : 0}:${bSig}:${tSig}:${pSig}:${modCount}`;
  }

  function updateCameraControls(dt) {
    const c = M.cam;
    const panSpd = c.dist * 0.72 * dt;
    const cosY = Math.cos(c.yaw), sinY = Math.sin(c.yaw);
    const fwdX = cosY, fwdZ = sinY;
    const rightX = -sinY, rightZ = cosY;

    let moved = false;
    let ntx = c.targetX, ntz = c.targetZ;
    if (M.keys['w'] || M.keys['arrowup'])    { ntx += fwdX * panSpd; ntz += fwdZ * panSpd; moved = true; }
    if (M.keys['s'] || M.keys['arrowdown'])  { ntx -= fwdX * panSpd; ntz -= fwdZ * panSpd; moved = true; }
    if (M.keys['d'] || M.keys['arrowright']) { ntx += rightX * panSpd; ntz += rightZ * panSpd; moved = true; }
    if (M.keys['a'] || M.keys['arrowleft'])  { ntx -= rightX * panSpd; ntz -= rightZ * panSpd; moved = true; }
    if (moved) setTargetPos(ntx, ntz, false);

    if (M.keys['q']) c.tYaw -= 1.45 * dt;
    if (M.keys['e']) c.tYaw += 1.45 * dt;
    if (M.keys['r']) c.tPitch = U.clamp(c.tPitch - 1.1 * dt, 0.28, 1.42);
    if (M.keys['f']) c.tPitch = U.clamp(c.tPitch + 1.1 * dt, 0.28, 1.42);

    const k = 1 - Math.exp(-9.5 * dt);
    c.yaw += (c.tYaw - c.yaw) * k;
    c.pitch += (c.tPitch - c.pitch) * k;
    c.dist += (c.tDist - c.dist) * k;
    c.tx += (c.targetX - c.tx) * k;
    c.ty += (c.targetY - c.ty) * k;
    c.tz += (c.targetZ - c.tz) * k;
  }

  function updateWorldAnimations(dt) {
    if (terrainUniforms) terrainUniforms.uTime.value = animTime;
    if (waterUniforms) waterUniforms.uTime.value = animTime;
    if (skyDome) skyDome.material.uniforms.uTime.value = animTime;

    // 选中地块高亮同步
    if (terrainUniforms) {
      const selId = G.ui ? G.ui.selectedTileId : null;
      const selT = selId != null ? T.tiles[selId] : null;
      if (selT) terrainUniforms.uSelTile.value.set(selT.x, selT.z);
      else terrainUniforms.uSelTile.value.set(-9999, -9999);
    }

    // 农田大风车转叶
    for (let i = 0; i < windmills.length; i++) {
      windmills[i].rotor.rotation.z = -animTime * 1.45 + windmills[i].phase;
    }

    // 母息共鸣塔悬浮旋转光环
    for (let i = 0; i < beaconRings.length; i++) {
      beaconRings[i].rotation.x = animTime * 1.3 + i;
      beaconRings[i].rotation.y = animTime * 1.8;
    }

    // 虫潮进攻光弧脉动
    for (let i = 0; i < swarmArcs.length; i++) {
      swarmArcs[i].material.opacity = 0.52 + 0.38 * Math.sin(animTime * 4.2 + i);
    }

    // 王宫飘旗起伏
    if (palaceFlag) {
      const posAttr = palaceFlag.geometry.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const px = posAttr.getX(i);
        const factor = (px + 4.75) / 9.5;
        posAttr.setZ(i, Math.sin(animTime * 5.2 - px * 0.7) * 0.85 * factor);
      }
      posAttr.needsUpdate = true;
    }

    // 装甲蒸汽列车沿王立干道往返
    for (let i = 0; i < trains.length; i++) {
      const tr = trains[i];
      const phase = (animTime * 0.055 + tr.idx * 0.25) % 1;
      const ping = phase < 0.5 ? phase * 2 : (1 - phase) * 2;
      const r = 92 + ping * (WALL_R[2] - 115);
      const a = tr.deg * DEG;
      const tx = Math.cos(a) * r, tz = Math.sin(a) * r;
      const ty = T.heightAt(tx, tz);
      tr.group.position.set(tx, ty + 0.1, tz);
      tr.group.rotation.y = -a + (phase < 0.5 ? 0 : Math.PI);
      tr.puff.position.y = 5.4 + Math.sin(animTime * 7 + tr.idx) * 1.0;
      const pSc = 4.5 + ((animTime * 2.2 + tr.idx) % 1) * 4.2;
      tr.puff.scale.set(pSc, pSc, 1);
    }

    // 辐射大河白帆驳船顺流航行
    for (let i = 0; i < barges.length; i++) {
      const bg = barges[i];
      const phase = (animTime * 0.032 + bg.idx * 0.27) % 1;
      const r = 115 + phase * (WALL_R[3] - 140);
      const deg = bg.baseDeg + 8 * Math.sin(r * 0.014 + bg.idx * 1.7) + 4 * Math.sin(r * 0.034 + bg.idx * 0.9);
      const a = deg * DEG;
      const bx = Math.cos(a) * r, bz = Math.sin(a) * r;
      bg.group.position.set(bx, GEO.groundY(r) - 1.95, bz);
      bg.group.rotation.y = -a;
    }

    // 高空云层缓行
    for (let i = 0; i < clouds.length; i++) {
      const cl = clouds[i];
      cl.ang += cl.speed * dt;
      cl.sprite.position.set(Math.cos(cl.ang) * cl.r, cl.y, Math.sin(cl.ang) * cl.r);
    }

    // 南部希干希纳灰港硝烟与火星
    const gp = G.state ? E.district('greyport') : null;
    const southFallen = !!(gp && gp.fallen);
    if (fxGroup) fxGroup.visible = southFallen;
    if (southFallen) {
      const bCenterR = WALL_R[3] + BASTION_CFG[3].outLen * 0.5;
      for (let i = 0; i < smokeParticles.length; i++) {
        const sp = smokeParticles[i];
        sp.y += sp.vy * dt;
        sp.x += 2.6 * dt;
        if (sp.y > 96) {
          sp.y = 2;
          sp.x = -bCenterR + (Math.random() - 0.5) * 56;
          sp.z = (Math.random() - 0.5) * 60;
        }
        sp.sprite.position.set(sp.x, sp.y, sp.z);
        const life = sp.y / 96;
        const sc = sp.baseScale * (0.65 + life * 1.45);
        sp.sprite.scale.set(sc, sc * 0.85, 1);
        sp.sprite.material.opacity = Math.sin(life * Math.PI) * 0.46;
      }
      for (let i = 0; i < emberParticles.length; i++) {
        const ep = emberParticles[i];
        ep.y += ep.vy * dt;
        if (ep.y > 86) {
          ep.y = 2;
          ep.x = -bCenterR + (Math.random() - 0.5) * 58;
          ep.z = (Math.random() - 0.5) * 62;
        }
        const sway = Math.sin(animTime * 3.5 + ep.phase) * 3.2;
        ep.sprite.position.set(ep.x + sway, ep.y, ep.z + Math.cos(animTime * 2.8 + ep.phase) * 2.5);
        const life = 1 - ep.y / 86;
        const sc = 3.2 + life * 4.5;
        ep.sprite.scale.set(sc, sc, 1);
        ep.sprite.material.opacity = life * 0.9;
      }
    }
  }

  function loop(now) {
    const dt = Math.min(0.05, Math.max(0.004, ((now || 0) - lastStamp) * 0.001 || 0.016));
    lastStamp = now || 0;
    animTime += dt;

    // 检测游戏数据是否变动（新建建筑、收复灰港、地块改造、推进序章等）
    const sig = computeStateSignature();
    if (sig && sig !== lastStateSig) {
      const prevFallen = lastStateSig.split(':')[0];
      const currFallen = sig.split(':')[0];
      const prevMods = lastStateSig.split(':')[4];
      const currMods = sig.split(':')[4];
      lastStateSig = sig;
      if (prevFallen !== '' && (prevFallen !== currFallen || prevMods !== currMods)) {
        bakeTerrainMaps();
        buildThreeWalls();
        buildWorldProps();
      }
      M.rebuildDynamicState();
    }

    updateCameraControls(dt);
    applyCameraTransform();
    updateWorldAnimations(dt);

    if (renderer && scene && camera) {
      renderer.render(scene, camera);
    }

    // 每 ~45ms 更新一次 HTML 世界城标投影（平滑且省 DOM 开销）
    if ((now || 0) - lastOverlayRender > 42) {
      lastOverlayRender = now || 0;
      updateOverlayLabels();
      renderTileProbe();
    }

    requestAnimationFrame(loop);
  }

  /* ======================= 15. 初始化与缩放 ======================= */
  M.resize = function () {
    if (!canvas || !holder || !renderer || !camera) return;
    W = holder.clientWidth || 720;
    H = holder.clientHeight || 560;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
  };

  M.draw = function () {
    if (!renderer || !scene || !camera) return;
    const sig = computeStateSignature();
    if (sig && sig !== lastStateSig) {
      lastStateSig = sig;
      bakeTerrainMaps();
      buildThreeWalls();
      buildWorldProps();
      M.rebuildDynamicState();
    }
    applyCameraTransform();
    renderer.render(scene, camera);
    updateOverlayLabels();
    renderTileProbe();
  };

  M.init = function (canvasEl) {
    canvas = canvasEl;
    if (!canvas || typeof THREE === 'undefined') return;
    holder = document.getElementById('canvas-holder') || canvas.parentElement;
    overlayEl = document.getElementById('map-overlay');
    compassEl = document.getElementById('map-hud-compass');
    probeEl = document.getElementById('map-tile-probe');

    T.ensure();
    lib = Gfx.createLibrary();

    // 1) WebGL2 PBR 渲染器 + ACES 电影色调映射 + PCFSoftShadowMap
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = TOD_PRESETS.golden.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // 2) 场景与大气指数雾
    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(TOD_PRESETS.golden.fogCol, TOD_PRESETS.golden.fogDens);

    camera = new THREE.PerspectiveCamera(40, 1.3, 12, 4600);

    // 3) 黄金三点光影 + 实时方向光阴影
    sunLight = new THREE.DirectionalLight(TOD_PRESETS.golden.sunCol, TOD_PRESETS.golden.sunInt);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 60;
    sunLight.shadow.camera.far = 2200;
    sunLight.shadow.bias = -0.00055;
    sunLight.shadow.normalBias = 0.75;
    scene.add(sunLight);
    scene.add(sunLight.target);

    hemiLight = new THREE.HemisphereLight(TOD_PRESETS.golden.hemiSky, TOD_PRESETS.golden.hemiGnd, TOD_PRESETS.golden.hemiInt);
    scene.add(hemiLight);

    fillLight = new THREE.DirectionalLight(TOD_PRESETS.golden.fillCol, TOD_PRESETS.golden.fillInt);
    fillLight.position.set(-460, 240, -380);
    scene.add(fillLight);

    // 4) 天空穹顶 + PMREM 环境反射贴图
    skyDome = Gfx.createSkyDome();
    scene.add(skyDome);
    envMap = Gfx.createEnvMap(renderer, M.timeOfDay);
    scene.environment = envMap;

    // 5) 构建完整三墙 3D 世界
    buildInnerTerrain();
    buildOuterWasteland();
    buildWaterSurface();
    buildThreeWalls();
    buildWorldProps();
    buildLivingWorldFX();
    M.rebuildDynamicState();
    lastStateSig = computeStateSignature();

    buildCompassHUD();
    M.resize();
    bindInteractions();
    window.addEventListener('resize', () => M.resize());

    // 应用初始相机位置与氛围
    M.setTimeOfDay(M.timeOfDay);
    applyCameraTransform();
    requestAnimationFrame(loop);
  };
})();
