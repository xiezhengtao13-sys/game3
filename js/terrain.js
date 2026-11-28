/* ============================================================
 * 三墙世界几何与 3D 网格地形系统（基于《进击的巨人》公开设定比例）
 *
 * 1) 三道主墙同心圆（径向压缩以适配 3D 棋盘，真实里程严格按 250 / 380 / 480 km 换算）：
 *    - 王都米特拉斯高地：r = 44
 *    - Wall Sina（希娜之墙 · 250 km）：r = 128
 *    - Wall Rose（罗塞之墙 · 380 km）：r = 212
 *    - Wall Maria（玛利亚之墙 · 480 km）：r = 296
 *    - 墙高 50m（3D 高度 22），墙厚 10m（3D 厚度 4.8），地下基座深 8~10m（3D 深度 5）
 *
 * 2) 12 座突出部（双门瓮城 / 诱饵城壁都市）：
 *    每道主墙正东(0°)、正南(90°)、正西(180°)、正北(270°)各向外伸出一座 U 形瓮城。
 *    外端设外门，后部与主墙交界处设内门。
 *
 * 3) 墙内 2,436 格全息微缩生态网格（无扇区分割线）：
 *    包含 17 种大类地形 + 48 种细分风貌景观（风车麦场、冰爆晶洞、远古虫骸、
 *    先民遗迹、地下街竖井、引水高架渠、树冠索道站、穿墙水闸等），每格皆具独立名称、
 *    风物志、天然产出、邻接加成与可执行探索/改造指令。
 * ============================================================ */
(function () {
  const D = G.data;

  const GEO = (G.geo = {
    WALL_R: [88, 256, 424, 592, 776],
    WALL_REAL_KM: [0, 250, 380, 480],
    WALL_CIRC_KM: [0, 1571, 2388, 3016],
    WALL_AREA_WAN_KM2: [0, 19.63, 25.73, 27.02],
    WALL_H: 36,
    WALL_THICK: 8.6,
    WALL_ROOT_DEPTH: 9.0,
    BASTION_ANGLES: [0, 90, 180, 270],
    BASTION_CFG: {
      1: { outLen: 40, halfSpanRad: 0.135, realLenKm: 5, realWidKm: 2.5 },
      2: { outLen: 46, halfSpanRad: 0.118, realLenKm: 6, realWidKm: 2.8 },
      3: { outLen: 52, halfSpanRad: 0.105, realLenKm: 7, realWidKm: 3.0 },
    },
    CELL: 11,
    EXT: 660,
  });

  const R = GEO.WALL_R;
  GEO.degToRad = (d) => (d * Math.PI) / 180;
  GEO.radToDeg = (r) => (((r * 180) / Math.PI) % 360 + 360) % 360;
  GEO.angDiffDeg = (a, b) => {
    let d = ((a - b) % 360 + 360) % 360;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return d;
  };
  GEO.normRad = (a) => {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  };
  const smooth = (e0, e1, x) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  /** 墙内三环阶梯大陆地势：米特拉斯王冠高台(56) -> 希娜高原(28~22) -> 罗塞中环台地(14~9) -> 玛利亚外环盆地(4~0) */
  GEO.groundY = function (r) {
    if (r <= R[0]) {
      return 44 + Math.cos((r / R[0]) * (Math.PI / 2)) * 12;
    }
    if (r <= R[1]) {
      const cliff = smooth(R[0], R[0] + 18, r);
      const t = (r - R[0]) / (R[1] - R[0]);
      const plat = 28 * (1 - t) + 22 * t;
      return 44 * (1 - cliff) + plat * cliff;
    }
    if (r <= R[2]) {
      const cliff = smooth(R[1], R[1] + 18, r);
      const t = (r - R[1]) / (R[2] - R[1]);
      const plat = 14.5 * (1 - t) + 9.5 * t;
      return 22 * (1 - cliff) + plat * cliff;
    }
    if (r <= R[3]) {
      const cliff = smooth(R[2], R[2] + 18, r);
      const t = (r - R[2]) / (R[3] - R[2]);
      const plat = 4.5 * (1 - t);
      return 9.5 * (1 - cliff) + plat * cliff;
    }
    const outerDrop = smooth(R[3], R[3] + 28, r);
    return -6.5 * outerDrop;
  };

  /** 突出区 U 形马蹄轮廓：u ∈ [-1, 1]，0 为前端外门 */
  GEO.bastionShape = (u) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 4)), 0.62);
  GEO.bastionCurvePoint = function (ring, midA, u, rOffset = 0) {
    const cfg = GEO.BASTION_CFG[ring];
    const r = R[ring] + cfg.outLen * GEO.bastionShape(u) + rOffset;
    const a = midA + u * cfg.halfSpanRad;
    return { r, a, x: Math.cos(a) * r, z: Math.sin(a) * r };
  };

  let bastionDefs = null;
  let ringDefs = null;
  function prepDefs() {
    if (bastionDefs) return;
    bastionDefs = D.districts.filter((d) => d.isBastion && d.bastionAngle != null);
    ringDefs = { 1: [], 2: [], 3: [] };
    D.districts.forEach((d) => { if (d.ring >= 1) ringDefs[d.ring].push(d); });
  }
  GEO.anchorDeg = (def) => (def.bastionAngle != null ? def.bastionAngle : (def.idx * 360) / D.ringCounts[def.ring]);

  /** 某点是否位于某座突出区（瓮城）内部 */
  GEO.bastionAt = function (x, z) {
    prepDefs();
    const r = Math.hypot(x, z);
    const a = Math.atan2(z, x);
    for (const def of bastionDefs) {
      const cfg = GEO.BASTION_CFG[def.ring];
      const u = GEO.normRad(a - GEO.degToRad(def.bastionAngle)) / cfg.halfSpanRad;
      if (Math.abs(u) > 1) continue;
      const rMain = R[def.ring];
      if (r >= rMain - 0.5 && r <= rMain + cfg.outLen * GEO.bastionShape(u)) return def;
    }
    return null;
  };
  GEO.ringOf = (r) => (r <= R[0] ? 0 : r < R[1] ? 1 : r < R[2] ? 2 : 3);

  /** 地块所属的辖区：突出区内归该突出区，其余按所在环与最近的辖区锚点角度 */
  GEO.ownerAt = function (x, z) {
    prepDefs();
    const b = GEO.bastionAt(x, z);
    if (b) return b.id;
    const r = Math.hypot(x, z);
    const ring = GEO.ringOf(r);
    if (ring === 0) return 'palace';
    const deg = GEO.radToDeg(Math.atan2(z, x));
    let best = null;
    let bestD = 999;
    ringDefs[ring].forEach((def) => {
      const dd = Math.abs(GEO.angDiffDeg(deg, GEO.anchorDeg(def)));
      if (dd < bestD) { bestD = dd; best = def; }
    });
    return best ? best.id : 'palace';
  };

  /* ======================= 17 种地块大类（含 UI 色值与 3D 渲染 RGB） ======================= */
  D.terrainTypes = {
    capital: {
      name: '王都城区', icon: '👑', color: '#c4a668', rgb: [196, 166, 104], buildable: true,
      desc: '米特拉斯高地上的王都街区，大理石官署、王立温室与贵族钟楼层层叠叠，地底深处则是数十万贫民栖身的地下街。',
    },
    city: {
      name: '城壁都市', icon: '🏙', color: '#b09676', rgb: [176, 150, 118], buildable: true,
      desc: '突出部双门瓮城内的高密度红顶街区，遍布立体机动索道锚塔、闸门蒸汽绞盘与炮兵栈桥，以密集人口诱导虫群聚拢歼灭。',
    },
    town: {
      name: '腹地村镇', icon: '🏘', color: '#9c8362', rgb: [156, 131, 98], buildable: true,
      desc: '散布在三墙广阔腹地中的集镇、水锤铁匠铺与难民棚户营，是连接城乡粮道与商路的生命节点。',
    },
    farm: {
      name: '金穗农田', icon: '🌾', color: '#baa840', rgb: [186, 168, 64], buildable: true,
      desc: '金黄起伏的麦浪、巨翼蒸汽风车、贵族葡萄庄园与耐寒霜薯田，维系着墙内 125 万国民的口粮命脉。',
    },
    plains: {
      name: '原野牧场', icon: '🌿', color: '#6b8e44', rgb: [107, 142, 68], buildable: true,
      desc: '开阔丰美的草甸与战马繁育牧场，偶见横跨原野的旧帝国双层引水石渠与蜂蜡花海，可随时开垦或兴建百业。',
    },
    forest: {
      name: '黑松森林', icon: '🌲', color: '#386636', rgb: [56, 102, 54], buildable: true,
      desc: '苍翠幽深的黑松林场、王室禁猎鹿苑与发光菌丝幽谷，提供源源不断的筑城木料与猎物。',
    },
    giantforest: {
      name: '巨大树之森', icon: '🌳', color: '#21522e', rgb: [33, 82, 46], buildable: true,
      desc: '树高逾 80 米的远古参天巨木群，比 50 米城墙更加巍峨！树冠间架设有立体机动悬索台与瓦斯补给站。',
    },
    hill: {
      name: '风铃丘陵', icon: '⛰', color: '#8f8058', rgb: [143, 128, 88], buildable: true,
      desc: '层峦起伏的石灰岩阶梯矿坡、药草梯田与三墙圣教风铃修院，兼具采石与精神抚慰之利。',
    },
    mountain: {
      name: '黑曜崇山', icon: '🏔', color: '#827c74', rgb: [130, 124, 116], buildable: true,
      desc: '高耸险峻的雪顶岩峰与黑曜铁矿脉，崖壁间耸立着采矿竖井架、高炉与远距光学望远镜哨台。',
    },
    crystal: {
      name: '冰爆晶洞', icon: '💎', color: '#3da5bd', rgb: [61, 165, 189], buildable: true,
      desc: '地底高压天然气与矿脉结晶而成的【冰爆石（Iceburst Stone）】发光晶簇！是立体机动装置、蒸汽重炮与恒温温室的奇迹能源。',
    },
    ruins: {
      name: '先民遗迹', icon: '🏛', color: '#947ca8', rgb: [148, 124, 168], buildable: true,
      desc: '百年前造墙纪元之前遗留的神秘方尖碑、发条自动机残骸与地下禁书库，隐藏着初代王抹去人类记忆前的旧世科技。',
    },
    crater: {
      name: '远古虫骸坑', icon: '🦴', color: '#9c6e58', rgb: [156, 110, 88], buildable: true,
      desc: '百年前立墙大战中陨落的五十米级王虫化石巨骸！森白弯曲的几丁质肋骨直插云霄，可拆解高硬度甲壳钢或研究始母信息素。',
    },
    river: {
      name: '辐射水道', icon: '〰', color: '#387ea8', rgb: [56, 126, 168], buildable: true,
      desc: '自米特拉斯中央高地奔涌而下的辐射大河，经三道巨墙底部的双层装甲水闸穿墙而过，帆影与水车络绎不绝。',
    },
    lake: {
      name: '地热镜湖', icon: '💧', color: '#2b6a96', rgb: [43, 106, 150], buildable: true,
      desc: '地底热泉滋养的碧蓝内陆湖泊，严冬亦白雾升腾、鱼虾肥美，湖心可见半沉没的旧世代古钟楼。',
    },
    road: {
      name: '王立驰道', icon: '🛤', color: '#c2b28e', rgb: [194, 178, 142], buildable: false,
      desc: '连接中央王都与十二座瓮城大门的青石大道及装甲蒸汽铁轨线，军需列车与商队日夜疾驰。',
    },
    bridge: {
      name: '巨石拱桥', icon: '🌉', color: '#b09674', rgb: [176, 150, 116], buildable: false,
      desc: '横跨辐射大河的双层巨石拱桥，上层通蒸汽列车与重炮车队，下层设拦河水闸与吊桥。',
    },
    wall: {
      name: '巨墙基座', icon: '🧱', color: '#787064', rgb: [120, 112, 100], buildable: false,
      desc: '高达 50 米、深入地下 10 米的硬质化巨墙基座与垂直蒸汽升降机站。墙顶防御工事可在辖区面板直接兴建。',
    },
  };

  /** 各建筑允许的地块类型（兼容新增奇观地块 crystal / ruins / crater） */
  const BUILD_TERRAIN = {
    throne: ['capital'],
    manor: ['city', 'town', 'plains', 'capital', 'farm'],
    archive: ['city', 'town', 'capital', 'ruins'],
    cathedral: ['city', 'town', 'capital', 'hill'],
    shanty: ['town', 'plains', 'farm', 'city'],
    farm: ['farm', 'plains'],
    greenhouse: ['plains', 'farm', 'town', 'city', 'capital', 'crystal'],
    fishery: ['river', 'lake'],
    quarry: ['mountain', 'hill', 'crystal', 'crater'],
    lumber: ['forest', 'giantforest'],
    workshop: ['city', 'town', 'plains', 'crystal', 'mountain', 'hill'],
    market: ['city', 'town', 'capital', 'plains'],
    academy: ['city', 'town', 'capital', 'ruins', 'crater', 'crystal'],
    shrine: ['city', 'town', 'plains', 'farm', 'hill', 'capital', 'ruins', 'crater'],
    clinic: ['city', 'town', 'plains', 'capital', 'lake'],
    housing: ['city', 'town', 'plains', 'capital'],
    barracks: ['city', 'town', 'plains', 'hill', 'capital', 'crater', 'giantforest'],
  };
  for (const k in D.buildings) {
    if (['tower', 'watchtower', 'beacon'].includes(k)) D.buildings[k].onWall = true;
    else if (BUILD_TERRAIN[k]) D.buildings[k].terrain = BUILD_TERRAIN[k];
  }

  const TOWN_NAMES = {
    bazaar: '吉纳集市镇', harbor: '拉加果河港', eastfield: '东麦田庄',
    riverbend: '河湾庄', southwood: '巨树林营地', shanty: '道帕山麓难民营',
  };

  /* ======================= 48 种细分地块微景观设定库 ======================= */
  const SUB_BIOMES = {
    capital: [
      {
        subType: 'golden_ministry', badge: '🏛 黄金穹顶官署',
        titleSuffix: '王立枢密院街区',
        bonus: { influence: 1, gold: 2 },
        synergyDesc: '兴建【学堂/商会】额外 +3 🪙 银币、+1 科研',
        lore: '白石廊柱与镀金穹顶在米特拉斯高地阳光下熠熠生辉。昔日旧王族的文官在此签发秘密征粮令，如今起义军的传令兵正踩着红毯进出议事大厅。',
      },
      {
        subType: 'underground_shaft', badge: '🕳 地下街通风竖井',
        titleSuffix: '地下街七号升降竖井',
        bonus: { gold: 1, materials: 1 },
        synergyDesc: '可执行【开仓赈济地下街】指令；兴建【诊所/公寓】额外降低不满',
        lore: '巨大的铸铁格栅下方深不见底，幽蓝色的煤气灯火与潮湿的蒸汽从地底百米处的「地下街」涌出。那里曾是王都遗弃数万贫民的暗无天日之所。',
        action: {
          id: 'aid_underground', name: '🕳 开启竖井升降机·吸纳地下街义勇',
          cost: { food: 20 }, reward: { troops: 3, hope: 2, discontent: -2 },
          desc: '花费 20 粮食向地下街输送口粮并开放地面户籍，整编 3 支熟悉暗巷搏杀的精锐义勇兵，希望+2，不满-2。',
        },
      },
      {
        subType: 'royal_conservatory', badge: '🪴 王室恒温玻璃花房',
        titleSuffix: '地热琉璃植物园',
        bonus: { food: 3, gold: 1 },
        synergyDesc: '兴建【蒸汽温室】额外 +4 🌾 粮食',
        lore: '引米特拉斯地脉热泉入铜管，穹顶镶嵌彩绘琉璃，四季盛开着墙外早已灭绝的香草、柑橘与高产作物母株。',
      },
      {
        subType: 'clock_plaza', badge: '🔔 禁卫报时钟楼广场',
        titleSuffix: '百年发条钟楼街',
        bonus: { gold: 2 },
        synergyDesc: '兴建【商会/兵营】额外 +3 🪙 银币',
        lore: '三十五米高的黄铜发条钟楼每隔三小时鸣响一次，钟面上镌刻着「高墙永固·王祚万年」的旧铭文，广场石板下暗藏通往王宫的秘密逃生轨。',
      },
    ],
    city: [
      {
        subType: 'gate_winch', badge: '⚙️ 瓮城千钧闸门绞盘站',
        titleSuffix: '双门蒸汽绞盘高台',
        bonus: { defense: 2, materials: 1 },
        synergyDesc: '所在辖区城墙防御 +2；兴建【工坊/兵营】额外 +2 🪨 建材',
        lore: '碗口粗的精钢锁链穿过多组巨型蒸汽齿轮，连接着突出部沉重的玄铁闸门。一旦外门告警，守军必须在三分钟内落下千钧内门形成绝命瓮城。',
      },
      {
        subType: 'odm_anchors', badge: '🪝 立体机动锚塔街区',
        titleSuffix: '红顶锚桩高密街区',
        bonus: { gold: 2, defense: 1 },
        synergyDesc: '兴建【兵营/公寓】额外 +2 🪙 银币、所在城墙防御 +1',
        lore: '层层叠叠的五层红瓦石屋之间竖立着钢制索道锚桩与高压气瓶补给亭，城墙守卫军可借飞爪在屋脊间高速掠过，居高临下迎击突入瓮城的虫群。',
      },
      {
        subType: 'artillery_viaduct', badge: '💣 驻屯军重炮高架栈桥',
        titleSuffix: '壁侧运弹高架栈桥',
        bonus: { defense: 2 },
        synergyDesc: '所在辖区城墙防御 +2；兴建【工坊】额外 +2 🪨 建材',
        lore: '紧贴五十米巨墙内壁修建的拱形石栈桥，设有倾斜铁轨与滑轮组，能将霰弹炮筒与黑火药箱直接拉上墙顶轨道。',
      },
      {
        subType: 'bazaar_arcade', badge: '⚖ 瓮城拱廊大集市',
        titleSuffix: '诱饵特区免税拱廊',
        bonus: { gold: 3 },
        synergyDesc: '兴建【商会】额外 +4 🪙 银币',
        lore: '旧王政府为诱使平民聚居在最危险的突出部，特许瓮城免征行商税。拱廊下茶馆、当铺、武器行鳞次栉比，繁华背后是对外门震动的日夜提防。',
      },
    ],
    city_fallen: [
      {
        subType: 'hive_spire', badge: '☣ 活性虫茧与甲壳巢柱',
        titleSuffix: '灰港沦陷区·虫茧街口',
        bonus: {},
        synergyDesc: '收复南部突出部后可重建，并回收珍贵虫壳建材',
        lore: '原本热闹的希干希纳灰港街坊已被暗红色的半透明几丁质菌毯包裹，倒塌的钟楼上挂着搏动发光的琥珀色虫卵囊，兵虫在断壁残垣间巡视。',
      },
      {
        subType: 'breached_avenue', badge: '💥 巨虫破城践踏大道',
        titleSuffix: '灰港沦陷区·外门碎石街',
        bonus: {},
        synergyDesc: '收复南部突出部后可重建',
        lore: '超大型王虫撞碎外门时飞溅的十米巨石仍砸在民居屋顶上，地面留有深达两米的灼热足印与来不及撤离的粮车残骸。',
      },
    ],
    town: [
      {
        subType: 'refugee_brazier', badge: '🔥 难民蒸汽火炉营地',
        titleSuffix: '流民暖炉棚户镇',
        bonus: { food: 1, materials: 1 },
        synergyDesc: '兴建【诊所/公寓】额外提升希望',
        lore: '玛利亚之墙失守后内迁的难民围绕一座日夜喷吐白烟的蒸汽供暖塔搭起层层帆布木棚，粥棚的铜锣声与孩童的读书声在寒风中交织。',
      },
      {
        subType: 'water_forge', badge: '⚒ 水锤铁匠集镇',
        titleSuffix: '激流锻造工坊镇',
        bonus: { materials: 2, gold: 1 },
        synergyDesc: '兴建【蒸汽工坊】额外 +3 🪨 建材',
        lore: '借助溪流驱动的巨型木制凸轮轴带动百斤铁锤叮当起落，日夜锻打农具、马蹄铁与守墙锚钩，镇口堆满乌亮的矿渣。',
      },
      {
        subType: 'courier_inn', badge: '🐎 王立驿马换乘镇',
        titleSuffix: '风尘钟塔驿站镇',
        bonus: { gold: 2, food: 1 },
        synergyDesc: '兴建【商会/兵营】额外 +2 🪙 银币',
        lore: '从外墙前线疾驰回王都的传令骑兵在此更换汗血战马。镇中心的木造酒馆里，退伍老兵正指着羊皮地图争论虫潮的动向。',
      },
    ],
    farm: [
      {
        subType: 'windmill', badge: '🌀 巨翼蒸汽风车麦场',
        titleSuffix: '金穗大风车垦区',
        bonus: { food: 3 },
        synergyDesc: '兴建【开垦农田/蒸汽温室】额外 +4 🌾 粮食',
        lore: '二十米高的石砌塔身顶着四片巨大的白帆木翼，随三墙原野的长风缓缓旋转，将金黄饱满的冬小麦磨成雪白面粉，装上运往各道城墙的军粮马车。',
      },
      {
        subType: 'vineyard', badge: '🍇 希娜紫藤葡萄庄园',
        titleSuffix: '向阳坡酿酒庄园',
        bonus: { food: 2, gold: 2 },
        synergyDesc: '兴建【农田/商会】额外 +2 🌾 粮食、+2 🪙 银币',
        lore: '顺缓坡整齐排布的橡木藤架上挂满紫黑晶莹的酿酒葡萄，石砌酒窖里陈酿着曾专供内环贵族享用的琥珀果酒，如今已成为与商会换取军资的硬通货。',
      },
      {
        subType: 'frost_tuber', badge: '🥔 耐寒霜薯战备田',
        titleSuffix: '黑土霜薯高产田',
        bonus: { food: 3 },
        synergyDesc: '冬季不减产；兴建【农田】额外 +3 🌾 粮食',
        lore: '格物学者改良出的深根块茎作物，即便在凛冬霜冻或五十米巨墙遮蔽阳光的阴影带也能顽强结薯，是度过饥荒年的救命口粮。',
      },
      {
        subType: 'silk_hemp', badge: '🦋 军用天蚕与剑麻田',
        titleSuffix: '高强纤维织造庄',
        bonus: { food: 1, materials: 2 },
        synergyDesc: '兴建【农田/工坊】额外 +2 🪨 建材、+2 🌾 粮食',
        lore: '田间栽种着韧性极强的铁叶剑麻与吐丝粗韧的墙内天蚕，其纤维经桐油浸渍后可编织立体机动缓冲绳、军用止血绷带与防雨帐篷。',
      },
    ],
    plains: [
      {
        subType: 'warhorse_stud', badge: '🐎 调查兵团战马牧场',
        titleSuffix: '疾风良驹繁育场',
        bonus: { food: 1, defense: 1 },
        synergyDesc: '兴建【兵营】额外 +1 征兵潜力；可执行【开垦良田】',
        lore: '白桦木围栏内奔腾着体格矫健的栗色墙内战马。这种特育良驹能负重疾驰百里而不惊惧巨虫嘶鸣，是墙外远征与城间驰援的灵魂伙伴。',
        action: {
          id: 'reclaim_farm', name: '🚜 引水开垦为金穗良田',
          cost: { materials: 15 }, transformTo: 'farm', transformSub: 'windmill',
          reward: { food: 10 },
          desc: '投入 15 建材修筑灌溉渠与风车磨坊，将此片原野永久改造为高产【🌾 金穗农田】，并立即收获 10 粮食。',
        },
      },
      {
        subType: 'aqueduct', badge: '🏛 旧帝国双层引水石渠',
        titleSuffix: '古高架引水拱廊',
        bonus: { food: 2, materials: 1 },
        synergyDesc: '视为邻接水源；兴建【农田/温室/公寓】额外 +3 🌾 粮食',
        lore: '横亘在翠绿草原上的双层花岗岩拱券高达十五米，历经百年风雨仍将中央高地的清泉源源不断引向远方城镇，拱石上刻着无人能懂的先民水文符号。',
        action: {
          id: 'reclaim_farm', name: '🚜 引古渠之水开垦良田',
          cost: { materials: 12 }, transformTo: 'farm', transformSub: 'frost_tuber',
          reward: { food: 15 },
          desc: '依托古引水石渠开垦沃土（仅耗 12 建材），永久改造为【🌾 金穗农田】并立即获得 15 粮食。',
        },
      },
      {
        subType: 'megalith', badge: '🗿 先民风化回音巨石阵',
        titleSuffix: '古日晷巨石圆环',
        bonus: { influence: 1, research: 1 },
        synergyDesc: '兴建【祈祷祠/格物学堂】额外 +2 科研、+0.2 希望',
        lore: '七根布满青苔的灰白巨石按星象方位矗立在草原中央。每当墙外地底有巨型虫群迁徙，巨石内部便会发出低沉如鲸歌的次声共鸣。',
      },
      {
        subType: 'apiary_meadow', badge: '🐝 金花蜂蜡草甸',
        titleSuffix: '百花蜂箱牧场',
        bonus: { food: 2, gold: 1 },
        synergyDesc: '兴建【农田/诊所】额外 +2 🌾 粮食、+1 🪙 银币',
        lore: '漫山遍野的金盏花与三叶草间摆放着数百只彩绘木蜂箱。产出的高纯度蜂蜡用于密封火药桶防潮，蜂蜜则是战地医院珍贵的抗菌良药。',
        action: {
          id: 'reclaim_farm', name: '🚜 开垦草甸为良田',
          cost: { materials: 15 }, transformTo: 'farm', transformSub: 'windmill',
          reward: { food: 10 },
          desc: '耗费 15 建材将此片草甸开垦为【🌾 金穗农田】，并立即获得 10 粮食。',
        },
      },
    ],
    forest: [
      {
        subType: 'sawmill_camp', badge: '🪚 蒸汽圆锯伐木营',
        titleSuffix: '黑松滑道伐木场',
        bonus: { materials: 3 },
        synergyDesc: '兴建【伐木场】额外 +3 🪨 建材；可执行【采伐辟地】',
        lore: '挺拔笔直的百年黑松沿木制滑道轰隆滑入溪谷，蒸汽机带动巨型合金圆锯飞旋，空气中弥漫着浓郁的松脂清香。',
        action: {
          id: 'clear_forest', name: '🪓 采伐林木·辟为原野',
          cost: {}, transformTo: 'plains', transformSub: 'apiary_meadow',
          reward: { materials: 28 },
          desc: '组织工程队集中采伐此格林木，立即收获 28 🪨 建材，并将地块转化为开阔可耕的【🌿 原野牧场】。',
        },
      },
      {
        subType: 'glow_fungi', badge: '🍄 荧光菌丝幽谷林',
        titleSuffix: '夜光孢子秘林',
        bonus: { food: 2, research: 1 },
        synergyDesc: '兴建【伐木场/学堂/诊所】额外 +2 🌾 粮食、+2 科研',
        lore: '林下腐殖质受远古虫族信息素孢子影响，生长出伞盖如车轮、在夜间散发幽蓝微光的奇异菌群，既可提炼止痛药剂，也可熬制高热量菌汤。',
      },
      {
        subType: 'royal_deer', badge: '🦌 旧王室禁猎白鹿苑',
        titleSuffix: '古橡木皇家猎苑',
        bonus: { food: 2, gold: 1 },
        synergyDesc: '兴建【伐木场/庄园】额外 +2 🌾 粮食、+2 🪙 银币',
        lore: '昔日挂着「庶民擅入者绞」铁牌的王室私家猎场，古橡树下成群的梅花鹿与野猪悠然觅食，如今已向全体国民与军需官开放。',
        action: {
          id: 'clear_forest', name: '🪓 采伐古木·狩猎开荒',
          cost: {}, transformTo: 'plains', transformSub: 'warhorse_stud',
          reward: { materials: 22, food: 15 },
          desc: '采伐古木并组织围猎，立即获得 22 🪨 建材与 15 🌾 粮食，地块转化为【🌿 原野牧场】。',
        },
      },
    ],
    giantforest: [
      {
        subType: 'canopy_fort', badge: '🌲 80米树冠悬索要塞',
        titleSuffix: '巨木云端索道台',
        bonus: { materials: 3, defense: 3 },
        synergyDesc: '所在辖区城墙防御 +3；兴建【伐木场/兵营】额外 +4 🪨 建材',
        lore: '树干直径逾十米、树冠直插八十米高空的太古巨木群！守军在离地五十米的粗壮横枝间架设了悬空木寨、滑索网与冰爆气瓶库，巨虫根本无法攀爬。',
        action: {
          id: 'fortify_canopy', name: '🪝 扩建树冠立体伏击网',
          cost: { materials: 20 },
          reward: { troops: 2, hope: 2 },
          desc: '耗费 20 建材在八十米树冠层增设钢索吊台与诱捕网，立即整训 2 支立体机动猎兵，希望+2。',
        },
      },
      {
        subType: 'amber_root', badge: '🦋 巨木根系·太古琥珀冢',
        titleSuffix: '龙根琥珀虫化石林',
        bonus: { materials: 2, research: 2, gold: 2 },
        synergyDesc: '兴建【伐木场/学堂】额外 +3 科研、+3 🪙 银币',
        lore: '盘根错节的巨树根系间凝结着数十吨重的金黄色远古松脂琥珀，琥珀中心完好封存着一具展翅达六米的史前王虫幼体标本！',
        action: {
          id: 'extract_amber', name: '🔬 钻探提取太古琥珀样本',
          cost: { gold: 15 },
          reward: { research: 18, materials: 20 },
          desc: '投入 15 银币组织格物学者钻取琥珀核心样本，立即获得 +18 科研进度与 +20 🪨 建材！',
        },
      },
    ],
    hill: [
      {
        subType: 'limestone_step', badge: '🪨 阶梯筑城白石矿坡',
        titleSuffix: '千级白石采石塬',
        bonus: { materials: 3 },
        synergyDesc: '兴建【采石场】额外 +4 🪨 建材',
        lore: '山坡被切割成数十级整齐的白色石灰岩阶梯，蒸汽起重臂吊起数吨重的方形条石，顺着滚木滑道源源不断运往受损的城墙段。',
      },
      {
        subType: 'wind_belfry', badge: '🔔 圣教悬崖风铃修院',
        titleSuffix: '听风崖壁祈祷院',
        bonus: { influence: 1, gold: 1 },
        synergyDesc: '兴建【祈祷祠/大圣堂】额外提升希望并稳定教团好感',
        lore: '建在孤峰峭壁上的白色石砌修道院，檐下悬挂着三百六十枚青铜风铃。守墙教团坚信风铃的清音能安抚沉睡在五十米巨墙内部的「神圣之魂」。',
      },
      {
        subType: 'herb_terrace', badge: '🌿 雲雾药草梯田坡',
        titleSuffix: '向阳百草药山',
        bonus: { food: 2, gold: 1 },
        synergyDesc: '兴建【诊所/祈祷祠】额外降低不满、+2 🌾 粮食',
        lore: '云雾缭绕的丘陵阳坡上开辟出层层石砌梯田，种植着止血金创草、驱虫苦艾与提神薄荷，空气中常年飘散着令人心安的草药清香。',
      },
    ],
    mountain: [
      {
        subType: 'iron_furnace', badge: '🔥 黑曜铁矿竖井与高炉',
        titleSuffix: '赤焰高炉铁矿峰',
        bonus: { materials: 4, gold: 1 },
        synergyDesc: '兴建【采石场/蒸汽工坊】额外 +5 🪨 建材',
        lore: '险峻的黑色玄武岩山体富含高纯度磁铁矿与黑金竹伴生脉。高达二十米的炼铁高炉依山而建，赤红的铁水在夜空中映照出半边天际。',
      },
      {
        subType: 'snow_observatory', badge: '🔭 雪峰远距望远镜台',
        titleSuffix: '云巅黄铜观星哨',
        bonus: { research: 2, defense: 2 },
        synergyDesc: '所在辖区城墙防御 +2；兴建【学堂/采石场】额外 +3 科研',
        lore: '海拔逾千米的皑皑雪峰之巅，架设着口径一米的双筒黄铜折射望远镜，天气晴朗时甚至能越过玛利亚之墙望见远方天际线的虫巢黑烟。',
      },
    ],
    crystal: [
      {
        subType: 'iceburst_cavern', badge: '💎 冰爆石高压气脉主洞',
        titleSuffix: '幽蓝冰爆石晶窟',
        bonus: { materials: 4, gold: 4, research: 2 },
        synergyDesc: '兴建【采石场/蒸汽工坊/温室/学堂】额外 +4 🪨 建材、+4 🪙 银币！',
        lore: '山腹裂谷中裸露出的巨大幽蓝色发光晶柱群！这种仅存于三墙地底的「冰爆石」在常温下即可释放数十倍高压燃气，是人类一切蒸汽工业与立体机动喷射的核心命脉。',
        action: {
          id: 'mine_crystal', name: '💎 高压钢瓶采集冰爆晶簇',
          cost: { materials: 15 },
          reward: { gold: 55, materials: 35, research: 10 },
          desc: '投入 15 建材封装高压气脉，一次性提炼价值 55 🪙 银币的冰爆燃气、35 🪨 高强建材与 10 科研进度！',
        },
      },
      {
        subType: 'prism_geode', badge: '✨ 七彩共生矿脉晶洞',
        titleSuffix: '流光石英气脉坑',
        bonus: { gold: 5, materials: 3 },
        synergyDesc: '兴建【采石场/蒸汽工坊】额外 +5 🪙 银币、+3 🪨 建材！',
        lore: '地热与高压气脉交汇形成的天然巨型晶洞，紫水晶、发光萤石与冰爆矿脉交相辉映，商会行会愿意用整车黄金换取此处的采矿特许权。',
        action: {
          id: 'mine_crystal', name: '💎 勘采共生晶洞宝藏',
          cost: { materials: 15 },
          reward: { gold: 65, materials: 25 },
          desc: '投入 15 建材深入晶洞采掘，立即收获 65 🪙 银币与 25 🪨 建材！',
        },
      },
    ],
    ruins: [
      {
        subType: 'prewall_obelisk', badge: '🏛 先民机械方尖碑遗迹',
        titleSuffix: '旧纪元黑石方尖碑',
        bonus: { research: 4, influence: 1 },
        synergyDesc: '兴建【格物学堂/档案馆/祈祷祠】额外 +5 科研、+1 政令！',
        lore: '半埋在荒草中的八棱黑曜石方尖碑，表面蚀刻着精密的齿轮拓扑图与百年前被抹除的旧纪元编年史，底座下还残留着一台早已停转的黄铜差分机。',
        action: {
          id: 'excavate_ruins', name: '🏛 破译方尖碑与旧世差分机',
          cost: { gold: 20 },
          reward: { research: 25, influence: 2, hope: 2 },
          desc: '拨款 20 银币组织学者发掘破译，立即获得 +25 科研进度、+2 政令点数与 +2 希望！',
        },
      },
      {
        subType: 'sealed_vault', badge: '📜 初代王禁书地下密库',
        titleSuffix: '沉没石拱禁书库',
        bonus: { research: 4, gold: 2 },
        synergyDesc: '兴建【格物学堂】额外 +5 科研、+3 🪙 银币！',
        lore: '百年前拒绝接受记忆篡改的学者们秘密修筑的地下铅封石库，铁门内整齐封存着大灾变前的世界海图、冶金图谱与城墙建造手稿！',
        action: {
          id: 'excavate_ruins', name: '📜 开启铅封密库·抢救旧世典籍',
          cost: { gold: 20 },
          reward: { research: 28, gold: 30 },
          desc: '耗费 20 银币切开铅封石门，立即找回 28 点科研进度与价值 30 银币的旧王室金锭！',
        },
      },
    ],
    crater: [
      {
        subType: 'leviathan_ribs', badge: '🦴 百年前王虫五十米巨骸',
        titleSuffix: '森白王虫肋骨拱门',
        bonus: { materials: 4, research: 3, defense: 2 },
        synergyDesc: '兴建【采石场/学堂/兵营】额外 +4 🪨 建材、+4 科研！',
        lore: '百年前立墙之战中被击杀的超巨型远古王虫遗骸！十二对高达二十五米的森白弧形甲壳肋骨如大教堂穹顶般耸立在大地上，其甲壳硬度堪比精钢。',
        action: {
          id: 'harvest_carapace', name: '🦴 切割王虫硬质化甲壳钢',
          cost: { gold: 15 },
          reward: { materials: 48, research: 15 },
          desc: '耗费 15 银币雇佣重锤工匠用冰爆切割器拆解外层甲壳，立即获得 48 🪨 高强建材与 15 科研进度！',
        },
      },
      {
        subType: 'chitin_crater', badge: '🧪 始母信息素结晶陨坑',
        titleSuffix: '琥珀甲壳结晶坑',
        bonus: { research: 4, materials: 3 },
        synergyDesc: '兴建【学堂/采石场】额外 +5 科研、+3 🪨 建材！',
        lore: '地面呈碗状凹陷的巨大玻璃化陨坑，坑底凝结着散发奇异麝香的紫金色始母信息素结晶，任何普通兵虫靠近此地三里之内皆会陷入混乱退避。',
        action: {
          id: 'harvest_carapace', name: '🧪 提纯始母信息素结晶',
          cost: { gold: 18 },
          reward: { research: 24, materials: 30, hope: 2 },
          desc: '投入 18 银币采集坑底信息素晶核，立即获得 +24 科研进度、+30 🪨 建材，全城希望+2！',
        },
      },
    ],
    river: [
      {
        subType: 'wall_sluice', badge: '🚧 穿墙双层装甲水闸',
        titleSuffix: '巨墙铁栅水闸口',
        bonus: { food: 2, defense: 2 },
        synergyDesc: '兴建【水闸渔港】额外 +3 🌾 粮食、城墙防御 +2',
        lore: '大河穿越五十米高墙基座的咽喉要道！水下浇筑了深入地底十米的巨石暗涵，并设有三道两尺厚的精钢防虫铁栅，防止水生虫族潜入内环。',
      },
      {
        subType: 'waterwheel_mill', badge: '☸ 激流水车谷物磨坊',
        titleSuffix: '双轮水车运河段',
        bonus: { food: 2, materials: 1 },
        synergyDesc: '邻接【农田】额外 +2 🌾 粮食；兴建【水闸渔港】+3 🌾 粮食',
        lore: '湍急的河水推动两岸直径十米的红杉木大水车轰隆旋转，既为沿岸农田提水灌溉，又带动石磨与锯木机日夜不停运转。',
      },
      {
        subType: 'barge_canal', badge: '⛵ 运粮蒸汽驳船航道',
        titleSuffix: '白帆内河航运段',
        bonus: { food: 2, gold: 2 },
        synergyDesc: '兴建【水闸渔港】额外 +2 🌾 粮食、+3 🪙 银币',
        lore: '河面宽阔平缓，满载粮食、煤炭与修墙石料的平底木帆船和明轮蒸汽拖船首尾相接，顺流直达外环各座突出部。',
      },
    ],
    lake: [
      {
        subType: 'geothermal_spring', badge: '♨ 地热白雾温泉渔港',
        titleSuffix: '暖雾温泉镜湖',
        bonus: { food: 4, gold: 1 },
        synergyDesc: '冬季渔获不减；兴建【渔港/诊所】额外 +4 🌾 粮食',
        lore: '受中央高地深层地热滋养，湖水终年温暖如春，凛冬腊月亦升腾起袅袅白雾。湖中盛产肥美的金鳞银鱼，岸边还设有伤兵疗养温泉池。',
      },
      {
        subType: 'sunken_belfry', badge: '⛪ 镜湖沉没旧世钟楼',
        titleSuffix: '水下古圣堂湖区',
        bonus: { food: 2, research: 2 },
        synergyDesc: '兴建【水闸渔港】额外 +3 🌾 粮食、+2 科研',
        lore: '澄澈碧蓝的湖水中央，一座百年前被湖水淹没的哥特式尖顶石钟楼半露出水面。每逢枯水季节，渔民甚至能透过水面看见水下完好的彩绘玻璃窗。',
      },
    ],
    road: [
      {
        subType: 'armored_rail', badge: '🚂 王立装甲蒸汽轨线',
        titleSuffix: '南北主干蒸汽铁道',
        bonus: { gold: 2, defense: 1 },
        synergyDesc: '使相邻地块的【商会/工坊/农田】产出额外 +2 🪙 银币',
        lore: '在宽阔的青石王立大道中央铺设了重型工字钢轨，披挂钢板的蒸汽军需列车喷吐着白烟呼啸而过，可在半日内将王都预备兵送达前线瓮城。',
      },
      {
        subType: 'ring_highway', badge: '🛤 环墙战备石砌驰道',
        titleSuffix: '沿墙快速调兵道',
        bonus: { gold: 1, defense: 1 },
        synergyDesc: '使相邻地块建筑额外 +1 🪙 银币、+1 🪨 建材',
        lore: '以大块方整玄武岩铺就的四车马宽军用驰道，每隔五里设有一座烽火传讯亭与饮马水槽，保障三墙内外的政令与粮草畅通无阻。',
      },
    ],
    bridge: [
      {
        subType: 'grand_viaduct', badge: '🌉 双层跨河巨石拱桥',
        titleSuffix: '三孔巨石要塞桥',
        bonus: { gold: 2, defense: 2 },
        synergyDesc: '使相邻地块建筑额外 +2 🪙 银币',
        lore: '横跨大河的雄伟三孔花岗岩拱桥，上层桥面通行蒸汽列车与重炮车队，下层桥墩内暗设水闸与火药室，战时可随时封锁水道。',
      },
    ],
    wall: [
      {
        subType: 'steam_lift', badge: '🛗 50米巨墙垂直蒸汽升降台',
        titleSuffix: '巨墙配重升降机座',
        bonus: { defense: 2 },
        synergyDesc: '所在城墙段防御稳固，可快速吊运炮弹与守军上墙',
        lore: '紧贴五十米垂直墙壁架设的钢铁桁架升降塔，利用巨型铸铁配重块与高压蒸汽绞车，将整车炮弹、火油与战马直接吊升至五十米高的墙顶轨道！',
      },
      {
        subType: 'wall_root', badge: '🧱 地下十米硬质化墙基带',
        titleSuffix: '五十米巨墙禁建缓冲带',
        bonus: { defense: 1 },
        synergyDesc: '不可直接占地施工；墙顶炮台可在辖区面板直接建造',
        lore: '高耸入云的五十米灰白巨墙在此深深扎入大地。曾有矿工向下挖掘逾十米，发现地底基岩竟也是与墙体完全相同的无缝硬质化材质。',
      },
    ],
  };

  /* ======================= 确定性噪声 ======================= */
  function hash2(x, y, seed) {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  }
  function vnoise(x, y, seed) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = hash2(xi, yi, seed);
    const b = hash2(xi + 1, yi, seed);
    const c = hash2(xi, yi + 1, seed);
    const d = hash2(xi + 1, yi + 1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  const fbm = (x, y, seed) =>
    vnoise(x, y, seed) * 0.6 + vnoise(x * 2.1, y * 2.1, seed + 7) * 0.3 + vnoise(x * 4.3, y * 4.3, seed + 13) * 0.1;
  GEO.hash2 = hash2;
  GEO.fbm = fbm;

  /* ======================= 地块网格与微景观生成 ======================= */
  const T = (G.terrain = { ready: false, subBiomes: SUB_BIOMES });

  /** 为单个地块赋予细分风貌（subType / title / badge / lore / bonus / action） */
  T.assignTileProfile = function (tile, placeName) {
    const isFallenGreyport = tile.bastion === 'greyport';
    let pool = SUB_BIOMES[tile.type] || SUB_BIOMES.plains;
    if (tile.type === 'city' && isFallenGreyport) {
      pool = SUB_BIOMES.city_fallen;
    }

    let chosen = pool[Math.floor(tile.variant * pool.length) % pool.length];
    if (tile.forceSub) {
      const found = pool.find((p) => p.subType === tile.forceSub);
      if (found) chosen = found;
    } else if (tile.type === 'farm' && tile.ring === 1) {
      chosen = pool.find((p) => p.subType === 'vineyard') || chosen;
    } else if (tile.type === 'river' && [1, 2, 3].some((k) => Math.abs(tile.r - R[k]) < 24)) {
      chosen = pool.find((p) => p.subType === 'wall_sluice') || chosen;
    } else if (tile.type === 'wall' && ([0, 90, 180, 270].some((d) => Math.abs(GEO.angDiffDeg(tile.deg, d)) < 8) || tile.variant > 0.72)) {
      chosen = pool.find((p) => p.subType === 'steam_lift') || chosen;
    }

    const prefix = placeName || (tile.ring === 0 ? '米特拉斯' : G.RING_NAME[tile.ring]);
    tile.subType = chosen.subType;
    tile.badge = chosen.badge;
    tile.title = `${prefix} · ${chosen.titleSuffix}`;
    tile.lore = chosen.lore;
    tile.bonus = Object.assign({}, chosen.bonus || {});
    tile.synergyDesc = chosen.synergyDesc || '';
    tile.action = chosen.action ? Object.assign({}, chosen.action) : null;
  };

  T.ensure = function () {
    if (T.ready) return T;
    prepDefs();
    const CELL = GEO.CELL;
    const EXT = GEO.EXT;
    const N = Math.ceil((2 * EXT) / CELL);
    const NV = N + 1;
    const toXY = (deg, r) => {
      const a = GEO.degToRad(deg);
      return { x: Math.cos(a) * r, z: Math.sin(a) * r };
    };

    // ---- 地理要素（2倍世界尺度 + 120×120双倍精细度网格） ----
    const rivers = [
      { base: 30, k: 0, name: '北希娜河' },
      { base: 120, k: 1, name: '东罗塞河' },
      { base: 210, k: 2, name: '西南大河' },
      { base: 300, k: 3, name: '西境河' },
    ];
    const riverDegAt = (rv, r) => rv.base + 8 * Math.sin(r * 0.014 + rv.k * 1.7) + 4 * Math.sin(r * 0.034 + rv.k * 0.9);
    const lakes = [
      { deg: 75, r: 190, rad: 30, name: '王冠暖雾湖' },
      { deg: 150, r: 360, rad: 26, name: '罗塞东镜湖' },
      { deg: 345, r: 484, rad: 24, name: '北境冰泉湖' },
      { deg: 255, r: 200, rad: 22, name: '静镜沉钟湖' },
    ].map((l) => Object.assign(l, toXY(l.deg, l.r)));
    const ranges = [
      { deg: 258, r: 368, lenDeg: 12, w: 28, h: 42, name: '道帕崇山' },
      { deg: 298, r: 500, lenDeg: 11, w: 26, h: 38, name: '西北黑曜山脉' },
      { deg: 104, r: 490, lenDeg: 9, w: 24, h: 32, name: '东境矿丘' },
      { deg: 20, r: 200, lenDeg: 13, w: 25, h: 28, name: '北希娜高原' },
      { deg: 163, r: 476, lenDeg: 7, w: 22, h: 26, name: '乌特加德丘陵' },
    ].map((m) => Object.assign(m, toXY(m.deg, m.r)));
    const giant = Object.assign({ deg: 216, r: 480, rad: 50, name: '八十米巨大树之森' }, toXY(216, 480));

    // 新增特殊奇观地标群：冰爆石晶洞、墙前先民遗迹、远古王虫骸骨坑
    const specialSpots = [
      { deg: 262, r: 352, rad: 26, type: 'crystal', name: '道帕地底·冰爆石主晶窟' },
      { deg: 24, r: 192, rad: 22, type: 'crystal', name: '希娜北脉·皇家冰爆气矿' },
      { deg: 108, r: 484, rad: 24, type: 'crystal', name: '东境裂谷·流光冰爆晶洞' },
      { deg: 302, r: 492, rad: 24, type: 'crystal', name: '西北深渊·高压气脉晶洞' },

      { deg: 140, r: 188, rad: 22, type: 'ruins', name: '斯托黑斯外郊·先民地下禁书库' },
      { deg: 320, r: 344, rad: 24, type: 'ruins', name: '克罗鲁巴北原·旧纪元机械方尖碑' },
      { deg: 58, r: 504, rad: 24, type: 'ruins', name: '玛利亚东南·初代王失落石殿' },
      { deg: 196, r: 336, rad: 22, type: 'ruins', name: '西南河谷·古天文观测台遗迹' },

      { deg: 160, r: 496, rad: 26, type: 'crater', name: '乌特加德·百年前王虫五十米巨骸' },
      { deg: 76, r: 524, rad: 26, type: 'crater', name: '南境前线·始母信息素结晶陨坑' },
      { deg: 348, r: 348, rad: 22, type: 'crater', name: '北罗塞·远古甲壳化石坑' },
      { deg: 238, r: 516, rad: 24, type: 'crater', name: '昆塔东原·折翼王虫骨冢' },
    ].map((sp) => Object.assign(sp, toXY(sp.deg, sp.r)));

    // 村镇：腹地辖区各一座 + 希娜内环四座庄园镇
    const towns = [];
    D.districts.forEach((def) => {
      if (def.ring < 1 || def.isBastion) return;
      const rMid = (R[def.ring - 1] + R[def.ring]) / 2 + (def.ring === 3 ? 0 : 4);
      const deg = GEO.anchorDeg(def) + (def.ring === 3 ? 8 : 0);
      towns.push(Object.assign({ owner: def.id, name: TOWN_NAMES[def.id] || def.name, deg, r: rMid, ring: def.ring, major: true }, toXY(deg, rMid)));
    });
    [
      [53, '金穗庄园镇'], [143, '静默学府镇'], [233, '王冠驿镇'], [323, '圣堂修院镇'],
    ].forEach(([deg, name]) => towns.push(Object.assign({ owner: null, name, deg, r: 184, ring: 1, major: false }, toXY(deg, 184))));
    towns.forEach((t) => { if (!t.owner) t.owner = GEO.ownerAt(t.x, t.z); });

    function rangeElev(x, z) {
      const r = Math.hypot(x, z);
      const deg = GEO.radToDeg(Math.atan2(z, x));
      let e = 0;
      ranges.forEach((m) => {
        const along = (GEO.angDiffDeg(deg, m.deg) * Math.PI * m.r) / 180;
        const lenU = (m.lenDeg * Math.PI * m.r) / 180;
        const across = r - m.r;
        e += m.h * Math.exp(-(along * along) / (lenU * lenU) - (across * across) / (m.w * m.w));
      });
      if (e <= 0.01) return 0;
      e *= 0.65 + 0.75 * fbm(x * 0.026, z * 0.026, 5);
      let fade = smooth(88, 120, r);
      [1, 2, 3].forEach((k) => { fade = Math.min(fade, smooth(10, 34, Math.abs(r - R[k]))); });
      return e * fade;
    }

    /** 大陆自然起伏波形（丘陵垄岗与浅谷盆地高低差） */
    function rollingUndulation(x, z, r) {
      let fade = smooth(92, 118, r);
      [1, 2, 3].forEach((k) => { fade = Math.min(fade, smooth(8, 22, Math.abs(r - R[k]))); });
      const wave = (fbm(x * 0.013, z * 0.013, 43) - 0.46) * 11.5;
      return wave * fade;
    }

    // ---- 逐格分类 ----
    const grid = new Int32Array(N * N).fill(-1);
    const tiles = [];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = -EXT + (i + 0.5) * CELL;
        const z = -EXT + (j + 0.5) * CELL;
        const r = Math.hypot(x, z);
        const deg = GEO.radToDeg(Math.atan2(z, x));
        const bast = GEO.bastionAt(x, z);
        if (r > R[3] + 5 && !bast) continue;

        const e = rangeElev(x, z);
        let type;
        let placeName = bast ? bast.name : '';
        const wallBand = [1, 2, 3].some((k) => Math.abs(r - R[k]) < 6.0);
        const royal = [0, 90, 180, 270].some((b) => (Math.abs(GEO.angDiffDeg(deg, b)) * Math.PI * r) / 180 < CELL * 0.58);

        if (wallBand) {
          type = 'wall';
          const wRing = [1, 2, 3].find((k) => Math.abs(r - R[k]) < 6.0) || 1;
          placeName = G.WALL_NAME ? G.WALL_NAME[wRing] : `第${wRing}道城墙`;
        } else if (r <= R[0] - 2) {
          type = 'capital';
          placeName = '王都米特拉斯';
        } else if (bast) {
          type = royal ? 'road' : 'city';
          placeName = bast.name;
        } else {
          let lakeObj = null;
          lakes.forEach((l) => {
            const dd = Math.hypot(x - l.x, z - l.z);
            const wob = 0.8 + 0.45 * fbm(x * 0.045, z * 0.045, 17);
            if (dd < l.rad * wob) lakeObj = l;
          });
          let riverObj = null;
          if (r > 92) {
            rivers.forEach((rv) => {
              if ((Math.abs(GEO.angDiffDeg(deg, riverDegAt(rv, r))) * Math.PI * r) / 180 < CELL * 0.65) {
                riverObj = rv;
              }
            });
          }
          let town = null;
          let spur = false;
          towns.forEach((t) => {
            if (Math.hypot(x - t.x, z - t.z) < 25) town = t;
            const outer = R[t.ring] - 18;
            if (r >= t.r && r <= outer && (Math.abs(GEO.angDiffDeg(deg, t.deg)) * Math.PI * r) / 180 < CELL * 0.48) spur = true;
          });
          let spec = null;
          specialSpots.forEach((sp) => {
            if (Math.hypot(x - sp.x, z - sp.z) < sp.rad) spec = sp;
          });

          const ringRoad = [1, 2].some((k) => Math.abs(r - (R[k] - 24)) < 5.2);
          const water = !!(lakeObj || riverObj);
          if (royal) {
            type = water ? 'bridge' : 'road';
            placeName = water ? (riverObj ? `${riverObj.name}要塞桥` : lakeObj.name) : '王立十字干道';
          } else if (town) {
            type = 'town';
            placeName = town.name;
          } else if ((spur || ringRoad) && riverObj) {
            type = 'bridge';
            placeName = `${riverObj.name}跨河石桥`;
          } else if (water) {
            type = lakeObj ? 'lake' : 'river';
            placeName = lakeObj ? lakeObj.name : riverObj.name;
          } else if (spur || (ringRoad && !spec)) {
            type = 'road';
            placeName = ringRoad ? '环墙战备驰道' : '腹地支线驰道';
          } else if (spec) {
            type = spec.type;
            placeName = spec.name;
          } else if (Math.hypot(x - giant.x, z - giant.z) < giant.rad * (0.85 + 0.4 * fbm(x * 0.04, z * 0.04, 23))) {
            type = 'giantforest';
            placeName = giant.name;
          } else if (e > 11.0) {
            type = 'mountain';
            const nearM = ranges.slice().sort((a, b) => Math.hypot(x - a.x, z - a.z) - Math.hypot(x - b.x, z - b.z))[0];
            placeName = nearM ? nearM.name : '崇山矿脉';
          } else if (e > 4.2) {
            type = 'hill';
            const nearM = ranges.slice().sort((a, b) => Math.hypot(x - a.x, z - a.z) - Math.hypot(x - b.x, z - b.z))[0];
            placeName = nearM ? nearM.name : '风铃丘陵';
          } else {
            const ring = GEO.ringOf(r);
            const fn = fbm(x * 0.018, z * 0.018, 21) + (e > 2.2 ? 0.12 : 0);
            if (fn > (ring === 1 ? 0.7 : 0.64)) {
              type = 'forest';
            } else {
              const fa = fbm(x * 0.032, z * 0.032, 31);
              type = fa > (ring === 1 ? 0.58 : 0.38) ? 'farm' : 'plains';
            }
          }
        }

        const id = tiles.length;
        grid[j * N + i] = id;
        const ownerId = GEO.ownerAt(x, z);
        const ownerDef = D.districts.find((d) => d.id === ownerId);
        if (!placeName && ownerDef) placeName = ownerDef.name;

        const tileObj = {
          id, i, j, x, z, r, deg, type, e,
          ring: GEO.ringOf(r),
          owner: ownerId,
          bastion: bast ? bast.id : null,
          bastionRing: bast ? bast.ring : 0,
          variant: hash2(i, j, 99),
          placeName,
        };
        T.assignTileProfile(tileObj, placeName);
        tiles.push(tileObj);
      }
    }

    // ---- 真实3D地形高度场（三环阶梯高台 + 崇山岩层 + 丘陵起伏 + 深切河谷/陨坑） ----
    const vh = new Float32Array(NV * NV);
    for (let j = 0; j < NV; j++) {
      for (let i = 0; i < NV; i++) {
        const x = -EXT + i * CELL;
        const z = -EXT + j * CELL;
        const r = Math.hypot(x, z);
        const base = GEO.groundY(r);
        const mElev = rangeElev(x, z);
        const roll = rollingUndulation(x, z, r);
        // 山体阶梯岩层感：叠加离散台地层阶与连续山脊
        const strata = mElev > 3.5 ? Math.floor(mElev / 5.0) * 2.4 : 0;
        let h = base + mElev + strata + roll;

        let bastRing = 0;
        let anyWater = false;
        let anyBridge = false;
        let anyFlat = false;
        let anyCrater = false;
        let anyCrystal = false;
        let anyGiantForest = false;

        for (let dj = -1; dj <= 0; dj++) {
          for (let di = -1; di <= 0; di++) {
            const ti = i + di;
            const tj = j + dj;
            if (ti < 0 || tj < 0 || ti >= N || tj >= N) continue;
            const id = grid[tj * N + ti];
            if (id < 0) continue;
            const t = tiles[id];
            if (t.bastion) bastRing = t.bastionRing;
            if (t.type === 'bridge') anyBridge = true;
            else if (t.type === 'river' || t.type === 'lake') anyWater = true;
            if (t.type === 'crater') anyCrater = true;
            if (t.type === 'crystal') anyCrystal = true;
            if (t.type === 'giantforest') anyGiantForest = true;
            if (['road', 'town', 'city', 'capital', 'wall'].includes(t.type)) anyFlat = true;
          }
        }
        if (bastRing) {
          h = GEO.groundY(R[bastRing]);
        } else if (anyBridge) {
          h = base + 1.4;
        } else if (anyWater) {
          h = base - 6.8;
        } else if (anyCrater) {
          h = base - 5.8;
        } else if (anyCrystal) {
          h = base - 4.2;
        } else if (anyGiantForest) {
          h = base + Math.max(2.5, roll * 0.5 + 3.0);
        } else if (anyFlat) {
          h = base + (h - base) * 0.22;
        }
        vh[j * NV + i] = h;
      }
    }

    const byOwner = {};
    tiles.forEach((t) => {
      const i = t.i, j = t.j;
      const y00 = vh[j * NV + i];
      const y10 = vh[j * NV + (i + 1)];
      const y11 = vh[(j + 1) * NV + (i + 1)];
      const y01 = vh[(j + 1) * NV + i];
      t.y = 0.25 * (y00 + y10 + y11 + y01);
      const maxCorner = Math.max(y00, y10, y11, y01);
      const minCorner = Math.min(y00, y10, y11, y01);
      t.slope = maxCorner - minCorner;
      (byOwner[t.owner] = byOwner[t.owner] || []).push(t);
    });

    Object.assign(T, {
      ready: true, N, NV, CELL, EXT, grid, tiles, vh, byOwner,
      towns, lakes, ranges, rivers, giant, specialSpots,
    });
    return T;
  };

  /** 获取某格的四邻或八邻网格 */
  T.neighborsOf = function (tile, includeDiag) {
    T.ensure();
    if (!tile) return [];
    const dirs = includeDiag
      ? [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]
      : [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const res = [];
    for (const [di, dj] of dirs) {
      const ni = tile.i + di, nj = tile.j + dj;
      if (ni < 0 || nj < 0 || ni >= T.N || nj >= T.N) continue;
      const nid = T.grid[nj * T.N + ni];
      if (nid >= 0) res.push(T.tiles[nid]);
    }
    return res;
  };

  /** 计算某地块对特定建筑（或通用）的【地块天然加成 + 邻接协同加成】 */
  T.evaluateSynergy = function (tile, bType) {
    T.ensure();
    if (!tile) return { bonus: {}, tags: [] };
    const out = {};
    const tags = [];
    const add = (k, v, label) => {
      if (!v) return;
      out[k] = (out[k] || 0) + v;
      if (label) tags.push(label);
    };

    // 1) 地块子景观自带天然加成
    if (tile.bonus) {
      for (const k in tile.bonus) {
        if (k === 'defense') continue;
        add(k, tile.bonus[k], `${tile.badge} +${tile.bonus[k]}${G.RES && G.RES[k] ? G.RES[k].icon : ''}`);
      }
    }

    // 2) 邻接格协同（文明6风格）
    const nbs = T.neighborsOf(tile, false);
    const hasWater = nbs.some((n) => n.type === 'river' || n.type === 'lake' || n.subType === 'aqueduct');
    const hasRoad = nbs.some((n) => n.type === 'road' || n.type === 'bridge');
    const hasCrystal = tile.type === 'crystal' || nbs.some((n) => n.type === 'crystal');
    const hasRelic = tile.type === 'ruins' || tile.type === 'crater' || nbs.some((n) => n.type === 'ruins' || n.type === 'crater');
    const hasMountain = nbs.some((n) => n.type === 'mountain' || n.type === 'hill');

    if (!bType || bType === 'farm' || bType === 'greenhouse') {
      if (hasWater) add('food', 3, '💧 临水灌溉 +3🌾');
      if (tile.subType === 'windmill') add('food', 2, '🌀 大风车研磨 +2🌾');
    }
    if (!bType || bType === 'workshop' || bType === 'quarry') {
      if (hasCrystal) add('materials', 3, '💎 冰爆燃气动力 +3🪨');
      if (hasMountain && bType === 'workshop') add('materials', 2, '🏔 邻近矿山 +2🪨');
    }
    if (!bType || bType === 'market') {
      if (hasRoad) add('gold', 3, '🚂 邻接王立干道 +3🪙');
      if (hasWater) add('gold', 2, '⛵ 水运商埠 +2🪙');
    }
    if (!bType || bType === 'academy' || bType === 'archive') {
      if (hasRelic) add('research', 4, '🏛 邻接先民遗迹/虫骸 +4科研');
      if (hasCrystal) add('research', 2, '💎 冰爆石样本 +2科研');
    }
    return { bonus: out, tags };
  };

  T.tileAt = function (x, z) {
    T.ensure();
    const i = Math.floor((x + T.EXT) / T.CELL);
    const j = Math.floor((z + T.EXT) / T.CELL);
    if (i < 0 || j < 0 || i >= T.N || j >= T.N) return null;
    const id = T.grid[j * T.N + i];
    return id >= 0 ? T.tiles[id] : null;
  };

  /** 双线性插值地表高度 */
  T.heightAt = function (x, z) {
    T.ensure();
    const fi = (x + T.EXT) / T.CELL;
    const fj = (z + T.EXT) / T.CELL;
    if (fi < 0 || fj < 0 || fi >= T.N || fj >= T.N) return 0;
    const i = Math.floor(fi);
    const j = Math.floor(fj);
    const u = fi - i;
    const v = fj - j;
    const NV = T.NV;
    const h00 = T.vh[j * NV + i];
    const h10 = T.vh[j * NV + i + 1];
    const h01 = T.vh[(j + 1) * NV + i];
    const h11 = T.vh[(j + 1) * NV + i + 1];
    return h00 * (1 - u) * (1 - v) + h10 * u * (1 - v) + h01 * (1 - u) * v + h11 * u * v;
  };

  T.tilesOf = (ownerId) => (T.ensure().byOwner[ownerId] || []);

  /** 辖区的视觉中心（突出区中心 / 腹地村镇 / 王都） */
  T.districtCenter = function (id) {
    T.ensure();
    if (id === 'palace') return { x: 0, z: 0 };
    const def = D.districts.find((d) => d.id === id);
    if (!def) return { x: 0, z: 0 };
    if (def.isBastion && def.bastionAngle != null) {
      const a = GEO.degToRad(def.bastionAngle);
      const rr = R[def.ring] + GEO.BASTION_CFG[def.ring].outLen * 0.5;
      return { x: Math.cos(a) * rr, z: Math.sin(a) * rr };
    }
    const town = T.towns.find((t) => t.owner === id && t.major);
    if (town) return { x: town.x, z: town.z };
    const a = GEO.degToRad(GEO.anchorDeg(def));
    const rr = (R[def.ring - 1] + R[def.ring]) / 2;
    return { x: Math.cos(a) * rr, z: Math.sin(a) * rr };
  };
})();
