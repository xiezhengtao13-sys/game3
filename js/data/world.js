/* ============================================================
 * 世界数据：严格参考《进击的巨人》三道巨墙几何尺度 + 12座诱饵型突出区（双门瓮城）
 *
 * 【一、三道主墙几何设定】
 * - 墙高：地上统一 50 m（相当于16层楼），墙厚 10 m，地下岩层埋深 ≥ 10 m
 * - Wall Sina（希娜/王冠内墙）：距王都中心半径 250 km（直径 500 km，周长 1,571 km，面积 19.63万 km² / 27.1%）
 * - Wall Rose（罗塞/磐石中墙）：距中心半径 380 km（Sina→Rose 间距 130 km，周长 2,388 km，面积 25.73万 km² / 35.5%）
 * - Wall Maria（玛利亚/荆棘外墙）：距中心半径 480 km（Rose→Maria 间距 100 km，主环周长 3,016 km / 含突出部总延 3,200 km，面积 27.02万 km² / 37.3%）
 * - 墙内总面积：72.38万 km²（直径近 960 km 的国家级领土，地势中央高、四周低，河流自中央山地向外辐射）
 *
 * 【二、十二座突出区（城壁都市 / 诱饵型双门瓮城）】
 * - 每道墙在北(0°)、东(90°)、南(180°)、西(270°)各向外伸出一座独立城壁都市（宽约2~3km，外伸约5km），合计 12 座突出区。
 * - 军事逻辑：以高密度城市人口吸引虫群/巨人聚集于4个节点，使城墙守卫军可将火炮与兵力集中于双门瓮城，无需均摊在3,000公里墙线上。
 * ============================================================ */
(function () {
  const D = G.data;

  /** 巨人级真实比例尺元数据（供 3D 地图与百科面板读取） */
  D.wallSpecs = {
    heightM: 50,
    thicknessM: 10,
    undergroundM: 10,
    totalAreaKm2: 723823,
    preFallPop: 1260000,
    postFallPop: 1250000,
    retakeOperationLoss: 250000,
    survivingPop: 1000200,
    rings: {
      0: { name: '中央王都·米特拉斯高地', radiusKm: 35, elevationM: 480, areaKm2: 3848, share: '核心高地' },
      1: { name: '希娜之墙 (Wall Sina · 王冠内墙)', radiusKm: 250, spanKm: 250, circumKm: 1571, areaKm2: 196350, share: '27.1%', elevationM: 320 },
      2: { name: '罗塞之墙 (Wall Rose · 磐石中墙)', radiusKm: 380, spanKm: 130, circumKm: 2388, areaKm2: 257296, share: '35.5%', elevationM: 180 },
      3: { name: '玛利亚之墙 (Wall Maria · 荆棘外墙)', radiusKm: 480, spanKm: 100, circumKm: 3016, totalLengthKm: 3200, areaKm2: 270177, share: '37.3%', elevationM: 60 },
    },
  };

  D.ringCounts = [1, 4, 6, 8, 8];

  D.districts = [
    // ================= Ring 0: 王都核心（中央高地 + 地下街） =================
    { id: 'palace', name: '王都米特拉斯·穹顶王城', ring: 0, idx: 0, pop: 6, housing: 8, slots: 2,
      elevationM: 480, areaNote: '中央高地核心（含王都地下街）',
      buildings: ['throne'],
      desc: '位于希娜之墙正中央的高地王都，海拔最高，放射状水系发源于此。地表是王室与大贵族的华丽穹顶，地底深处则盘踞着不见天日的「地下街」。起义军的旗帜如今插在王座厅之上。' },

    // ================= Ring 1: 希娜之墙 (Wall Sina, 半径 250km, 面积 19.63万 km²) 4座突出区 =================
    { id: 'goldspire', name: '北突出区·奥尔福德金穗区', ring: 1, idx: 0, pop: 5, housing: 7, slots: 3,
      isBastion: true, bastionAngle: 0, aotName: 'Orvud (奥尔福德区)', areaNote: 'Sina北突出城壁都市 · 距中心250km',
      buildings: ['manor'],
      desc: '希娜之墙正北（距王都250km）向外凸出的城壁都市。高墙深院，旧贵族庄园与北境大商贾在此聚居。' },
    { id: 'archives', name: '东突出区·斯托黑斯档案区', ring: 1, idx: 1, pop: 4, housing: 6, slots: 2,
      isBastion: true, bastionAngle: 90, aotName: 'Stohess (斯托黑斯区)', areaNote: 'Sina东突出城壁都市 · 距中心250km',
      buildings: ['archive'],
      desc: '希娜之墙正东的突出部双门都市，宪兵团与王室静默档案馆所在地，封存着三道巨墙百年来的绝密卷宗。' },
    { id: 'guardpost', name: '南突出区·艾尔米哈王冠门', ring: 1, idx: 2, pop: 5, housing: 6, slots: 2,
      isBastion: true, bastionAngle: 180, aotName: 'Ehrmich (艾尔米哈区)', areaNote: 'Sina南突出城壁都市 · 距中心250km',
      buildings: ['barracks'],
      desc: '希娜之墙正南的双门瓮城门户，扼守从罗塞南门直通王都的皇家大道。起义军正是由此门突破内墙杀入王都。' },
    { id: 'cathedral', name: '西突出区·亚克尔圣堂区', ring: 1, idx: 3, pop: 4, housing: 5, slots: 2,
      isBastion: true, bastionAngle: 270, aotName: 'Yarckel (亚克尔区)', areaNote: 'Sina西突出城壁都市 · 距中心250km',
      buildings: ['cathedral'],
      desc: '希娜之墙正西的突出部都市，守墙教团总堂所在。教团在此宣扬「三道五十米巨墙乃神明所赐，绝不可改造或深挖墙基」。' },

    // ================= Ring 2: 罗塞之墙 (Wall Rose, 半径 380km, 间距130km, 面积 25.73万 km²) 4座突出区 + 2片广阔腹地 =================
    { id: 'anvil', name: '北突出区·乌托邦铁砧城', ring: 2, idx: 0, pop: 10, housing: 11, slots: 3,
      isBastion: true, bastionAngle: 0, aotName: 'Utopia (乌托邦区)', areaNote: 'Rose北突出城壁都市 · 距中心380km',
      buildings: ['workshop', 'workshop'],
      desc: '罗塞之墙正北（距王都380km）的工业突出部瓮城。依托中央高地流下的水力与煤矿，新兴资本家与铁砧工坊在此日夜锻造火炮。' },
    { id: 'bazaar', name: '罗塞东北腹地·集市与农庄', ring: 2, idx: 1, pop: 8, housing: 9, slots: 3,
      areaNote: 'Rose内陆腹地 · 约4.3万km²疏林与市镇',
      buildings: ['market'],
      desc: '罗塞墙内的广袤内陆腹地，连接各大农业村落与商业市镇，小市民、商队与手工业者聚集于此。' },
    { id: 'granary', name: '东突出区·卡拉涅斯东仓城', ring: 2, idx: 2, pop: 8, housing: 9, slots: 3,
      isBastion: true, bastionAngle: 90, aotName: 'Karanes (卡拉涅斯区)', areaNote: 'Rose东突出城壁都市 · 距中心380km',
      buildings: ['farm'],
      desc: '罗塞之墙正东的诱饵型双门瓮城，同时也是东部垦殖区最大的军粮转运枢纽。' },
    { id: 'stairs', name: '南突出区·托洛斯特石阶城', ring: 2, idx: 3, pop: 12, housing: 12, slots: 3,
      isBastion: true, bastionAngle: 180, aotName: 'Trost (托洛斯特区)', areaNote: 'Rose南突出城壁都市 · 人类南方最前线',
      buildings: ['housing'],
      desc: '罗塞之墙正南的双门突出部瓮城（对应托洛斯特区）。玛利亚之墙沦陷后，这里一夜之间从二线城市变成人类最靠近南方虫群的一线前沿！你正是在此城门外率领难民冲破王室封锁线。' },
    { id: 'harbor', name: '罗塞西南腹地·河谷与道帕山村', ring: 2, idx: 4, pop: 7, housing: 8, slots: 3,
      areaNote: 'Rose内陆腹地 · 辐射水系与山区猎人聚落',
      buildings: ['fishery'],
      desc: '自中央希娜高地奔流而下的大河在此穿墙而过，沿岸散布着拉加果农庄与道帕山区猎人村落。玛利亚难民涌入后，山村被迫全面转向垦荒。' },
    { id: 'apprentice', name: '西突出区·克罗鲁巴学徒城', ring: 2, idx: 5, pop: 7, housing: 8, slots: 3,
      isBastion: true, bastionAngle: 270, aotName: 'Krolva (克罗鲁巴区)', areaNote: 'Rose西突出城壁都市 · 距中心380km',
      buildings: [],
      desc: '罗塞之墙正西的突出部瓮城，驻屯兵团西翼基地与青年学徒、印刷工聚居地，反对「25万人夺还送死计划」的传单最早便从这里印出。' },

    // ================= Ring 3: 玛利亚之墙 (Wall Maria, 半径 480km, 间距100km, 面积 27.02万 km² / 占国土37.3%) =================
    { id: 'northwatch', name: '北突出区·北哨瓮城', ring: 3, idx: 0, pop: 7, housing: 8, slots: 3,
      isBastion: true, bastionAngle: 0, aotName: 'Maria North District', areaNote: 'Maria北突出城壁都市 · 距中心480km',
      buildings: ['watchtower', 'farm'],
      desc: '玛利亚外墙正北（距王都480km）的诱饵型双门突出区。城墙守卫军北翼主力世代驻守在50米高墙之上，吸引并绞杀北方虫群。' },
    { id: 'eastfield', name: '玛利亚东北·大麦田平原', ring: 3, idx: 1, pop: 8, housing: 8, slots: 3,
      areaNote: 'Maria广袤农业带 · 约6.7万km²低密度耕地',
      buildings: ['farm', 'farm'],
      desc: '玛利亚与罗塞之间27万km²国土的核心粮仓。人口密度不足2人/km²，但承担着全人类近四成的基础粮食产出。' },
    { id: 'quarry', name: '东突出区·采石瓮城', ring: 3, idx: 2, pop: 7, housing: 7, slots: 3,
      isBastion: true, bastionAngle: 90, aotName: 'Maria East District', areaNote: 'Maria东突出城壁都市 · 距中心480km',
      buildings: ['quarry', 'quarry'],
      desc: '玛利亚外墙正东的双门突出区，以优惠税率吸引矿工定居，既是诱饵防御节点，也是全城矿石与黒金竹燃料的产地。' },
    { id: 'riverbend', name: '玛利亚东南·外河湾农庄', ring: 3, idx: 3, pop: 8, housing: 8, slots: 3,
      areaNote: 'Maria东南河谷 · 辐射河流外水闸',
      buildings: ['farm', 'farm'],
      desc: '中央高地河流汇入外墙水闸处的肥沃冲积平原，散布着数十座农业村落与古堡。' },
    { id: 'greyport', name: '南突出区·希干希纳灰港城', ring: 3, idx: 4, pop: 0, housing: 10, slots: 3,
      isBastion: true, bastionAngle: 180, aotName: 'Shiganshina (希干希纳区)', areaNote: 'Maria南突出城壁都市 · 外门与内门双双失守',
      fallen: true,
      buildings: [],
      desc: '玛利亚外墙正南（距王都480km）的突出部双门瓮城——你的故乡。巨型帝王甲虫撞碎突出区「外门」后，重甲兵虫又撞破了连接玛利亚主墙的「内门」，直接导致27万km²（37.3%国土）面临沦陷，引爆了大饥荒与推翻王政的起义！' },
    { id: 'southwood', name: '玛利亚西南·八十米巨树之森', ring: 3, idx: 5, pop: 7, housing: 7, slots: 3,
      hasGiantForest: true, areaNote: '80m高「巨大树之森」自然保护带',
      buildings: ['lumber', 'farm'],
      desc: '玛利亚区域特有的「巨大树之森」，参天巨木高达80米，比50米高的玛利亚城墙还要高出整整30米！是城墙守卫军与斥候依托高空索道设伏的天然屏障。' },
    { id: 'westfield', name: '西突出区·昆塔西门瓮城', ring: 3, idx: 6, pop: 7, housing: 8, slots: 3,
      isBastion: true, bastionAngle: 270, aotName: 'Quinta (昆塔区)', areaNote: 'Maria西突出城壁都市 · 距中心480km',
      buildings: ['farm', 'watchtower'],
      desc: '玛利亚外墙正西（对应《隔绝都市的女王》昆塔区）的诱饵型突出部都市，由城墙守卫军西翼驻防，拱卫西境农牧区。' },
    { id: 'shanty', name: '玛利亚西北·道帕山麓难民营', ring: 3, idx: 7, pop: 14, housing: 12, slots: 3,
      areaNote: 'Maria内迁难民收容带 · 人口极度拥挤',
      buildings: ['shanty'],
      desc: '南部突出部双门失守后，数十万失去耕地的玛利亚难民涌入内侧。旧王室曾密谋以「夺回玛利亚之墙」为名将25万难民（总人口20%）送出墙外削减口粮，被起义军及时制止。' },
  ];

  /** 外墙初始耐久（idx=4 为已陷落的南突出区·希干希纳灰港城） */
  D.outerWallStart = [75, 68, 80, 70, 0, 58, 72, 62];
  D.startGarrison = { outer: 4, pool: 8 };

  /** 墙外遗址（按 0~7 方位排布，idx=4 正南对应南部突出部外的巨型虫巢） */
  D.sites = {
    oldtower: { name: '乌特加德断塔', idx: 0, icon: '🗼', known: true, need: 2, troops: 4,
      desc: '北方突出部外荒原上的古老巨塔，塔身硬质化岩层竟与50米高的三道巨墙材质完全一致。',
      success: { research: 15, lore: 'l_tower', log: '远征队在古塔顶层找到了刻满古文字的石板与旧时代罐头。' },
      fail: { troops: -2, log: '远征队在古塔附近遭遇夜间活动的虫群伏击，狼狈撤回。' } },
    mine: { name: '黑金竹与地下矿脉', idx: 1, icon: '⛏', known: false, need: 2, troops: 4, repeat: true,
      desc: '城墙高地延伸出的地下矿脉，富含天然气、冰爆石与高硬度矿石。',
      success: { materials: 60, log: '远征队从矿坑运回了大量筑城与军工物资。' },
      fail: { troops: -3, log: '矿坑深处栖息着掘地幼虫，远征队折损了人手。' } },
    corpsefield: { name: '巨虫骸骨平原', idx: 2, icon: '🦴', known: true, need: 3, troops: 5,
      desc: '东方突出部外遍布五十米级巨型甲壳的荒原，似乎是百年前造墙时留下的坟场。',
      success: { research: 25, flags: { bugCorpse: true }, lore: 'l_corpse', log: '远征队带回了完整的巨虫硬质化甲壳样本。' },
      fail: { troops: -3, log: '甲壳之下并非全是死物。' } },
    riverbed: { name: '辐射大河外游绿洲', idx: 3, icon: '🌊', known: false, need: 2, troops: 4, repeat: true,
      desc: '自中央Sina高地流出的大河在穿出玛利亚水闸后的野生绿洲，水草丰茂。',
      success: { food: 60, log: '远征队带回了大量熏鱼与野生谷物。' },
      fail: { troops: -2, log: '河床淤泥中潜伏着水生虫族。' } },
    nest: { name: '希干希纳外·南部主虫巢', idx: 4, icon: '🕳', known: true, need: 5, troops: 8,
      desc: '南部突出部双门失守后，虫群在瓮城外筑起的庞大母巢。焚毁它才能遏制虫潮，并为堵上玛利亚内门与外门、收复27万km²国土铺平道路。',
      success: { threat: -15, hope: 6, fac: { military: 8, commons: 6, garrison: 8 }, flags: { nestBurned: true }, log: '南部突出部外的主虫巢被彻底焚毁！' },
      fail: { troops: -6, hope: -4, log: '强攻南部虫巢受挫，远征队伤亡惨重。' } },
    silentvillage: { name: '墙外沉默村落', idx: 5, icon: '🏚', known: false, need: 3, troops: 5,
      desc: '480公里巨墙之外竟然存在人类村落的遗迹？痕迹显示这里直到二十年前仍有人居住。',
      success: { pop: 3, lore: 'l_village', log: '远征队在村落地窖中找到了幸存者与旧日记。' },
      fail: { troops: -2, hope: -2, log: '村落里只剩下被啃噬的残骸。' } },
    stele: { name: '初代王休战石碑', idx: 6, icon: '🗿', known: false, need: 3, troops: 4,
      desc: '西方昆塔突出部外的古老石碑，记载着初代王筑起三道50米高墙时的「不战之契」与威慑谎言。',
      success: { research: 10, lore: 'l_stele', log: '远征队拓印了石碑上的全部铭文。' },
      fail: { troops: -2, log: '石碑周围是兵虫的巡逻路线。' } },
    mistwood: { name: '墙外八十米巨木林', idx: 7, icon: '🌲', known: false, need: 2, troops: 4, repeat: true,
      desc: '高达80米的参天巨木群落，木材与猎物丰富，但终年浓雾弥漫。',
      success: { materials: 40, food: 20, log: '远征队从巨木林运回了大批高强度木材与肉干。' },
      fail: { troops: -2, log: '两名斥候消失在浓雾之中。' } },
  };

  /* ---------------- 建筑 ---------------- */
  D.buildings = {
    throne: { name: '王座议事厅', icon: '👑', buildable: false, workers: 1, yield: { influence: 2 },
      desc: '位于中央米特拉斯高地的权力中枢。+2 政令。' },
    farm: { name: '开垦农田', icon: '🌾', rings: [2, 3], cost: { materials: 30 }, time: 2, workers: 4,
      yield: { food: 15 }, desc: '分布在玛利亚(27万km²)与罗塞(25.7万km²)广阔腹地的耕地，是125万国民的命脉。' },
    greenhouse: { name: '地下街与蒸汽温室', icon: '🪴', rings: [1, 2, 3], tech: 'greenhouse', cost: { materials: 50, gold: 20 },
      time: 3, workers: 3, yield: { food: 14 }, desc: '利用中央地下热能与温室技术，即使在50米巨墙阴影下或冬季也能高产耕作。' },
    fishery: { name: '辐射河水闸渔港', icon: '🐟', rings: [2], cost: { materials: 35 }, time: 2, workers: 3,
      yield: { food: 10 }, desc: '依托从中央高地向外辐射的穿墙水闸与运河网络捕捞水产。' },
    quarry: { name: '矿脉采石场', icon: '🪨', rings: [3], cost: { gold: 30 }, time: 2, workers: 4,
      yield: { materials: 9 }, desc: '在突出区与山地开采修墙石料与矿石。' },
    lumber: { name: '巨木伐木场', icon: '🪓', rings: [3], cost: { gold: 25 }, time: 2, workers: 3,
      yield: { materials: 7 }, desc: '在80米高的巨大树之森边缘采伐高强度建材。' },
    workshop: { name: '铁砧蒸汽工坊', icon: '⚒', rings: [2], cost: { materials: 40 }, time: 2, workers: 4,
      yield: { materials: 6, gold: 3 }, guild: true, desc: '新兴资本家与工匠行会的产业核心，制造立体索道、固定炮与筑城构件。' },
    market: { name: '城壁都市商会', icon: '⚖', rings: [1, 2], cost: { materials: 30, gold: 20 }, time: 2, workers: 2,
      yield: { gold: 9 }, guild: true, desc: '依托突出区高密度人口与税收优惠政策形成的繁荣集市。' },
    manor: { name: '内环贵族庄园', icon: '🏰', buildable: false, workers: 1, yield: { gold: 8 },
      desc: '希娜墙内19.6万km²高地上的世袭贵族产业，掌握着庞大的金银储备。' },
    academy: { name: '格物学堂', icon: '🎓', rings: [1, 2], cost: { materials: 40, gold: 30 }, time: 3, workers: 3,
      yield: { research: 5 }, desc: '培养学者、测绘师与工程师，测算三墙真实尺度与虫族生态。' },
    archive: { name: '斯托黑斯静默档案馆', icon: '📚', buildable: false, workers: 2, yield: { research: 4 },
      desc: '封存着845年玛利亚陷落前126万人口户籍与三道巨墙的绝密档案。' },
    cathedral: { name: '亚克尔墙心大圣堂', icon: '⛪', buildable: false, workers: 2, perTurn: { hope: 0.4 }, church: 8,
      desc: '守墙教团的总堂，严禁任何人破坏或深挖深入地下10米的城墙基座。' },
    shrine: { name: '守墙祈祷祠', icon: '🕯', rings: [1, 2, 3], cost: { materials: 25 }, time: 1, workers: 1,
      perTurn: { hope: 0.3, fac: { church: 0.4 } }, church: 3, desc: '安抚市民恐惧，同时扩大守墙教团影响力。' },
    clinic: { name: '济民诊所', icon: '⚕', rings: [1, 2, 3], tech: 'herbal', cost: { materials: 30, gold: 25 }, time: 2,
      workers: 2, perTurn: { hope: 0.3, discontent: -0.3 }, desc: '救治伤患与难民，降低不满。' },
    housing: { name: '城壁都市公寓', icon: '🏘', rings: [1, 2, 3], cost: { materials: 35 }, time: 2, workers: 0,
      housing: 10, desc: '+10 住房容量，集中安置人口以维持突出区诱饵防御功能。' },
    shanty: { name: '玛利亚难民窝棚', icon: '⛺', buildable: false, workers: 0, housing: 12, desc: '失去27万km²外环土地后涌入的难民临时居所。' },
    barracks: { name: '驻屯与新军兵营', icon: '🛡', rings: [1, 2, 3], cost: { materials: 40, gold: 20 }, time: 2, workers: 2,
      recruit: 2, desc: '每回合招募 2 兵力（每兵力耗 3 银币）。' },
    tower: { name: '50米墙顶轨道炮台', icon: '🏹', rings: [1, 2, 3], cost: { materials: 45 }, time: 2, workers: 1,
      defense: 6, desc: '架设于50米高、10米厚的巨墙顶部轨道上，所在城墙段防御 +6。' },
    watchtower: { name: '突出区双门瞭望台', icon: '👁', rings: [3], cost: { materials: 20 }, time: 1, workers: 1,
      defense: 1, reveal: true, desc: '架设于突出区外门之巅，提前探明被人口吸引而来的虫潮规模。' },
    beacon: { name: '母息共鸣塔', icon: '🗲', rings: [3], tech: 'pheromone', cost: { materials: 80, gold: 60 }, time: 3,
      workers: 2, defense: 15, beacon: true, desc: '释放人工合成的始母信息素，大幅驱散该方向的虫潮。' },
  };
})();
