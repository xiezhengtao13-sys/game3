/* ============================================================
 * Civ VI / VII 级程序化 PBR 纹理、环境贴图与 GLSL 着色器库 (gfx_textures.js)
 * 零外部贴图依赖，100% 运行时生成高分辨率手绘风漫反射/法线/粗糙度贴图与着色器
 * ============================================================ */
(function () {
  const Gfx = (G.gfx = {});

  /* ---------------- 确定性快速伪随机与噪声 ---------------- */
  function hash2(x, y, s) {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function configureTex(canvas, repeatX, repeatY, isColor) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    tex.anisotropy = 8;
    if (isColor) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  /* ---------------- 1. 巨墙石砌纹理（漫反射 + 凹凸法线） ---------------- */
  function createMasonryTextures(palette, seed) {
    const W = 512, H = 512;
    const cDiff = makeCanvas(W, H);
    const ctx = cDiff.getContext('2d');
    const cBump = makeCanvas(W, H);
    const bCtx = cBump.getContext('2d');

    // 底色砂浆
    ctx.fillStyle = palette.mortar;
    ctx.fillRect(0, 0, W, H);
    bCtx.fillStyle = '#383838';
    bCtx.fillRect(0, 0, W, H);

    const rows = 14;
    const rowH = H / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      const cols = 6 + (r % 2);
      const offset = (r % 2) * (W / cols) * 0.5;
      for (let c = -1; c <= cols; c++) {
        const bw = W / cols;
        const x = c * bw + offset;
        const j = hash2(c + 17, r + 31, seed);
        const j2 = hash2(c + 53, r + 7, seed + 5);
        const shade = (j - 0.5) * 28;
        const cr = Math.min(255, Math.max(0, palette.base[0] + shade + (j2 - 0.5) * 10));
        const cg = Math.min(255, Math.max(0, palette.base[1] + shade + (j2 - 0.5) * 8));
        const cb = Math.min(255, Math.max(0, palette.base[2] + shade * 0.9));

        const pad = 2.2;
        ctx.fillStyle = `rgb(${cr | 0},${cg | 0},${cb | 0})`;
        ctx.fillRect(x + pad, y + pad, bw - pad * 2, rowH - pad * 2);

        // 顶部受光倒角 & 底部微暗阴影
        ctx.fillStyle = `rgba(255,248,232,${(0.12 + j * 0.08).toFixed(2)})`;
        ctx.fillRect(x + pad, y + pad, bw - pad * 2, 3);
        ctx.fillStyle = 'rgba(18,14,10,0.22)';
        ctx.fillRect(x + pad, y + rowH - pad - 3, bw - pad * 2, 3);

        // 凹凸高度
        const bv = (165 + (j - 0.5) * 65) | 0;
        bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bCtx.fillRect(x + pad, y + pad, bw - pad * 2, rowH - pad * 2);
      }
    }

    // 岁月雨水垂痕、风化斑驳与底部青苔
    for (let i = 0; i < 65; i++) {
      const sx = hash2(i, 1, seed + 9) * W;
      const sy = hash2(i, 2, seed + 9) * H * 0.7;
      const sh = 40 + hash2(i, 3, seed + 9) * 180;
      const sw = 3 + hash2(i, 4, seed + 9) * 12;
      const g = ctx.createLinearGradient(0, sy, 0, sy + sh);
      g.addColorStop(0, 'rgba(32,26,20,0.16)');
      g.addColorStop(1, 'rgba(32,26,20,0)');
      ctx.fillStyle = g;
      ctx.fillRect(sx, sy, sw, sh);
    }

    if (palette.moss > 0) {
      const mg = ctx.createLinearGradient(0, H * 0.68, 0, H);
      mg.addColorStop(0, 'rgba(54,78,44,0)');
      mg.addColorStop(1, `rgba(48,72,38,${palette.moss})`);
      ctx.fillStyle = mg;
      ctx.fillRect(0, H * 0.68, W, H * 0.32);
    }

    if (palette.scorch) {
      for (let i = 0; i < 24; i++) {
        const cx = hash2(i, 10, seed) * W;
        const cy = hash2(i, 20, seed) * H;
        const rad = 24 + hash2(i, 30, seed) * 60;
        const sg = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
        sg.addColorStop(0, 'rgba(20,10,8,0.55)');
        sg.addColorStop(0.5, 'rgba(95,35,18,0.28)');
        sg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sg;
        ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
      }
    }

    // 顶部经典建筑檐口腰线
    ctx.fillStyle = 'rgba(255,244,218,0.22)';
    ctx.fillRect(0, 0, W, 14);
    ctx.fillStyle = 'rgba(20,15,10,0.34)';
    ctx.fillRect(0, 14, W, 6);

    return {
      map: configureTex(cDiff, 1, 1, true),
      bumpMap: configureTex(cBump, 1, 1, false),
    };
  }

  /* ---------------- 2. 屋瓦与中世纪半木建筑立面纹理 ---------------- */
  function createRoofTexture(baseRgb, accentRgb, seed) {
    const W = 256, H = 256;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    ctx.fillStyle = `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`;
    ctx.fillRect(0, 0, W, H);

    const rows = 16, cols = 16;
    const rw = W / cols, rh = H / rows;
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < cols; k++) {
        const n = hash2(k, r, seed);
        const mix = n * 0.45;
        const cr = (baseRgb[0] * (1 - mix) + accentRgb[0] * mix + (n - 0.5) * 26) | 0;
        const cg = (baseRgb[1] * (1 - mix) + accentRgb[1] * mix + (n - 0.5) * 20) | 0;
        const cb = (baseRgb[2] * (1 - mix) + accentRgb[2] * mix + (n - 0.5) * 16) | 0;
        const x = k * rw + (r % 2) * (rw * 0.5);
        const y = r * rh;
        ctx.fillStyle = `rgb(${Math.max(0, Math.min(255, cr))},${Math.max(0, Math.min(255, cg))},${Math.max(0, Math.min(255, cb))})`;
        ctx.fillRect(x, y, rw - 1, rh - 1.5);
        ctx.fillStyle = 'rgba(15,8,4,0.26)';
        ctx.fillRect(x, y + rh - 2.5, rw, 2.5);
      }
    }
    return configureTex(c, 2, 2, true);
  }

  function createTimberFacadeTexture(glowWindows) {
    const W = 256, H = 256;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    // 暖色抹灰石墙底
    ctx.fillStyle = '#ddd0b8';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 400; i++) {
      const x = hash2(i, 1, 88) * W, y = hash2(i, 2, 88) * H;
      ctx.fillStyle = i % 2 ? 'rgba(150,130,104,0.14)' : 'rgba(255,248,234,0.12)';
      ctx.fillRect(x, y, 8, 6);
    }
    // 深橡木半木框架
    ctx.fillStyle = '#4a3525';
    for (let r = 0; r <= 3; r++) ctx.fillRect(0, r * 82, W, 9);
    for (let k = 0; k <= 4; k++) ctx.fillRect(k * 64 - 4, 0, 8, H);
    // 石质基座
    ctx.fillStyle = '#8b8174';
    ctx.fillRect(0, H - 46, W, 46);
    // 窗户
    for (let r = 0; r < 2; r++) {
      for (let k = 0; k < 4; k++) {
        const wx = k * 64 + 18;
        const wy = r * 82 + 24;
        ctx.fillStyle = '#2d2017';
        ctx.fillRect(wx - 2, wy - 2, 28, 36);
        ctx.fillStyle = glowWindows ? '#ffcf78' : '#3d4c5c';
        ctx.fillRect(wx, wy, 24, 32);
        // 窗格十字
        ctx.fillStyle = '#3b291c';
        ctx.fillRect(wx + 11, wy, 2, 32);
        ctx.fillRect(wx, wy + 15, 24, 2);
      }
    }
    return configureTex(c, 1, 1, true);
  }

  /* ---------------- 3. 文明6/7风地表微细节纹理（草地/麦田/崖岩/石板） ---------------- */
  function createTerrainDetailPack() {
    // 1) 麦田与草原笔触细节贴图 (R=草地笔触, G=麦田犁沟, B=石板/城砖, A=岩层纹路)
    const S = 512;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const d = img.data;

    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = x / S, v = y / S;
        // 周期平滑噪声，确保无缝平铺
        const n1 = Math.sin(u * Math.PI * 8) * Math.cos(v * Math.PI * 8) * 0.5 + 0.5;
        const n2 = Math.sin((u + v * 0.5) * Math.PI * 24) * 0.5 + 0.5;
        const hFine = hash2(x >> 1, y >> 1, 101);
        const hMed = hash2(x >> 3, y >> 3, 202);

        // R: 手绘草地肌理（柔和油画笔触）
        const grass = 0.78 + 0.14 * n1 + 0.10 * hMed + 0.06 * hFine;

        // G: 文明式农田麦垄条纹 + 拼布田埂
        const patchX = Math.floor(u * 4);
        const patchY = Math.floor(v * 4);
        const rotFlag = (patchX + patchY) % 2;
        const furrowCoord = rotFlag ? u : v;
        const furrow = 0.80 + 0.20 * Math.sin(furrowCoord * Math.PI * 64);
        const edgeX = Math.abs((u * 4) % 1 - 0.5);
        const edgeY = Math.abs((v * 4) % 1 - 0.5);
        const hedge = (edgeX > 0.46 || edgeY > 0.46) ? 0.66 : 1.0;
        const farm = furrow * hedge * (0.92 + 0.08 * hMed);

        // B: 城镇石板铺装肌理
        const cobX = (u * 24) % 1;
        const cobY = (v * 24) % 1;
        const cobEdge = (cobX < 0.09 || cobY < 0.09) ? 0.68 : 1.0;
        const cobble = cobEdge * (0.86 + 0.14 * hash2(Math.floor(u * 24), Math.floor(v * 24), 303));

        // A: 陡崖岩层水平层理纹路
        const strata = 0.72 + 0.18 * Math.sin(v * Math.PI * 32 + n1 * 2.2) + 0.12 * n2 + 0.08 * hFine;

        const idx = (y * S + x) * 4;
        d[idx] = Math.min(255, Math.max(0, (grass * 255) | 0));
        d[idx + 1] = Math.min(255, Math.max(0, (farm * 255) | 0));
        d[idx + 2] = Math.min(255, Math.max(0, (cobble * 255) | 0));
        d[idx + 3] = Math.min(255, Math.max(0, (strata * 255) | 0));
      }
    }
    ctx.putImageData(img, 0, 0);
    return configureTex(c, 1, 1, false);
  }

  /* ---------------- 4. 柔和粒子贴图（云烟 / 辉光） ---------------- */
  function createSoftSprite(isGlow) {
    const S = 128;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    const cx = S * 0.5, cy = S * 0.5;
    if (isGlow) {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, cx);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.28, 'rgba(255,244,215,0.62)');
      g.addColorStop(0.65, 'rgba(255,215,150,0.18)');
      g.addColorStop(1, 'rgba(255,200,120,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    } else {
      // 多瓣柔云烟雾
      const puffs = [
        [0, 0, 0.44, 0.55],
        [-0.18, 0.08, 0.34, 0.42],
        [0.20, 0.05, 0.32, 0.40],
        [0.02, -0.16, 0.32, 0.38],
        [-0.08, 0.18, 0.28, 0.32],
      ];
      puffs.forEach(([ox, oy, rad, op]) => {
        const px = cx + ox * S, py = cy + oy * S, r = rad * S;
        const g = ctx.createRadialGradient(px, py, 0, px, py, r);
        g.addColorStop(0, `rgba(255,255,255,${op})`);
        g.addColorStop(0.55, `rgba(235,232,226,${op * 0.45})`);
        g.addColorStop(1, 'rgba(220,218,212,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, S, S);
      });
    }
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  /* ---------------- 5. PBR 环境光反射贴图（PMREM 烘焙） ---------------- */
  Gfx.createEnvMap = function (renderer, preset) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new THREE.Scene();

    const skyGeo = new THREE.SphereGeometry(50, 24, 16);
    const topCol = preset === 'dusk' ? new THREE.Color(0x162442) : preset === 'noon' ? new THREE.Color(0x3a7fd5) : new THREE.Color(0x2d588a);
    const horCol = preset === 'dusk' ? new THREE.Color(0x9e5038) : preset === 'noon' ? new THREE.Color(0xd2e8f8) : new THREE.Color(0xf2b56e);
    const botCol = preset === 'dusk' ? new THREE.Color(0x181512) : new THREE.Color(0x4b4234);

    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uTop: { value: topCol },
        uHor: { value: horCol },
        uBot: { value: botCol },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: `
        varying vec3 vDir;
        uniform vec3 uTop, uHor, uBot;
        void main() {
          float y = vDir.y;
          vec3 col = y >= 0.0 ? mix(uHor, uTop, pow(y, 0.55)) : mix(uHor, uBot, pow(-y, 0.45));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(skyGeo, skyMat));

    // 太阳高光圆盘用于金属屋顶和玻璃温室的镜面高光反射
    const sunDot = new THREE.Mesh(
      new THREE.SphereGeometry(4.5, 12, 12),
      new THREE.MeshBasicMaterial({ color: preset === 'dusk' ? 0xff9854 : 0xfff2cc })
    );
    sunDot.position.set(28, preset === 'noon' ? 36 : 18, 22);
    envScene.add(sunDot);

    const rt = pmrem.fromScene(envScene, 0.04);
    pmrem.dispose();
    skyGeo.dispose();
    skyMat.dispose();
    return rt.texture;
  };

  /* ---------------- 6. 大气散射与卷云天空穹顶（GLSL） ---------------- */
  Gfx.createSkyDome = function () {
    const geo = new THREE.SphereGeometry(2800, 36, 20);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(0x1f4570) },
        uMidColor: { value: new THREE.Color(0x6d93ad) },
        uHorizonColor: { value: new THREE.Color(0xe6b47a) },
        uGroundColor: { value: new THREE.Color(0x28211b) },
        uSunDir: { value: new THREE.Vector3(0.58, 0.36, 0.48).normalize() },
        uSunColor: { value: new THREE.Color(0xffe1a8) },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vWorldDir;
        uniform vec3 uTopColor, uMidColor, uHorizonColor, uGroundColor, uSunDir, uSunColor;
        uniform float uTime;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = p * 2.05 + vec2(17.1, 9.3);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;
          vec3 col;
          if (h >= 0.0) {
            float t1 = smoothstep(0.0, 0.24, h);
            float t2 = smoothstep(0.18, 0.78, h);
            col = mix(uHorizonColor, uMidColor, t1);
            col = mix(col, uTopColor, t2);
          } else {
            col = mix(uHorizonColor, uGroundColor, smoothstep(0.0, 0.22, -h));
          }

          // 米氏太阳辉光与日轮
          float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
          col += uSunColor * pow(sunAmt, 10.0) * 0.42;
          col += uSunColor * pow(sunAmt, 140.0) * 0.95;

          // 高空油画感丝绸卷云
          if (h > 0.02) {
            vec2 uv = dir.xz / (h + 0.22) * 1.45 + vec2(uTime * 0.008, -uTime * 0.004);
            float c1 = fbm(uv);
            float c2 = fbm(uv * 2.1 - vec2(uTime * 0.012, 0.0));
            float cloud = smoothstep(0.46, 0.80, c1 * 0.72 + c2 * 0.28) * smoothstep(0.02, 0.16, h) * (1.0 - smoothstep(0.55, 0.92, h));
            vec3 cloudCol = mix(uMidColor * 1.25, uSunColor * 1.05, 0.45 + 0.55 * pow(sunAmt, 2.0));
            col = mix(col, cloudCol, cloud * 0.48);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -10;
    return mesh;
  };

  /* ---------------- 7. 文明7级流动反光水域着色器（平滑有机河岸与镜湖） ---------------- */
  Gfx.createWaterMaterial = function (waterMaskTex, ext) {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uWaterMask: { value: waterMaskTex },
        uExt: { value: ext || 660 },
        uSunDir: { value: new THREE.Vector3(0.58, 0.46, 0.44).normalize() },
        uSunColor: { value: new THREE.Color(0xffe7b8) },
        uShallowColor: { value: new THREE.Color(0x2e8f9e) },
        uDeepColor: { value: new THREE.Color(0x133e62) },
        uSkyColor: { value: new THREE.Color(0x7fa9c4) },
        uFogColor: { value: new THREE.Color(0xc99c6e) },
        uFogDensity: { value: 0.00032 },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vWorldPos;
        uniform float uTime;
        uniform sampler2D uWaterMask;
        uniform float uExt;
        uniform vec3 uSunDir, uSunColor, uShallowColor, uDeepColor, uSkyColor, uFogColor;
        uniform float uFogDensity;

        float wave(vec2 p) {
          float w1 = sin(p.x * 0.36 + uTime * 1.45) * cos(p.y * 0.32 - uTime * 1.1);
          float w2 = sin((p.x * 0.62 - p.y * 0.54) + uTime * 2.05) * 0.5;
          float w3 = cos((p.x * 1.15 + p.y * 0.90) - uTime * 2.55) * 0.25;
          return (w1 + w2 + w3) * 0.35;
        }

        void main() {
          vec2 uv = vec2((vWorldPos.x + uExt) / (2.0 * uExt), 1.0 - (vWorldPos.z + uExt) / (2.0 * uExt));
          float mask = texture2D(uWaterMask, uv).r;
          if (mask < 0.04) discard;

          float depth = smoothstep(0.06, 0.78, mask);
          vec2 p = vWorldPos.xz;
          float e = 0.65;
          float w0 = wave(p);
          float wx = wave(p + vec2(e, 0.0));
          float wz = wave(p + vec2(0.0, e));
          vec3 N = normalize(vec3((w0 - wx) * 0.58, 1.0, (w0 - wz) * 0.58));

          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunDir);
          vec3 H = normalize(L + V);

          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
          vec3 baseWater = mix(uShallowColor, uDeepColor, depth);
          vec3 col = mix(baseWater * (0.90 + 0.18 * w0), uSkyColor, clamp(fresnel * 0.64 + 0.06, 0.0, 0.74));

          // 太阳碎金波光高光
          float spec = pow(max(dot(N, H), 0.0), 96.0);
          float sparkle = pow(max(dot(N, H), 0.0), 20.0) * 0.14;
          col += uSunColor * (spec * 1.25 + sparkle);

          // 岸边柔和白沫涟漪
          float shore = 1.0 - smoothstep(0.06, 0.34, mask);
          float ripple = smoothstep(0.2, 0.75, sin(mask * 26.0 - uTime * 2.4 + w0 * 4.5) * 0.5 + 0.5);
          col = mix(col, vec3(0.90, 0.96, 0.98), shore * ripple * 0.42);

          // 匹配场景指数雾
          float dist = length(cameraPosition - vWorldPos);
          float fogF = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
          col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));

          float alpha = smoothstep(0.04, 0.24, mask) * 0.92;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
  };

  /* ---------------- 8. 统一生成并缓存全套材质纹理 ---------------- */
  Gfx.createLibrary = function () {
    if (Gfx._lib) return Gfx._lib;

    const wallSina = createMasonryTextures({ base: [212, 203, 184], mortar: '#8f8472', moss: 0.06 }, 11);
    const wallRose = createMasonryTextures({ base: [186, 177, 160], mortar: '#756b5d', moss: 0.14 }, 23);
    const wallMaria = createMasonryTextures({ base: [164, 155, 140], mortar: '#5f574b', moss: 0.24 }, 37);
    const wallBreached = createMasonryTextures({ base: [108, 86, 76], mortar: '#32221c', moss: 0.04, scorch: true }, 51);

    const roofTerracotta = createRoofTexture([178, 76, 52], [134, 48, 34], 61);
    const roofSlate = createRoofTexture([78, 92, 112], [52, 64, 80], 73);
    const roofGold = createRoofTexture([218, 174, 82], [176, 130, 46], 83);
    const roofGreen = createRoofTexture([74, 126, 98], [52, 92, 72], 97);

    const timberDay = createTimberFacadeTexture(false);
    const timberDusk = createTimberFacadeTexture(true);
    const terrainDetail = createTerrainDetailPack();
    const smokeSprite = createSoftSprite(false);
    const glowSprite = createSoftSprite(true);

    Gfx._lib = {
      wallSina,
      wallRose,
      wallMaria,
      wallBreached,
      roofTerracotta,
      roofSlate,
      roofGold,
      roofGreen,
      timberDay,
      timberDusk,
      terrainDetail,
      smokeSprite,
      glowSprite,
    };
    return Gfx._lib;
  };
})();
