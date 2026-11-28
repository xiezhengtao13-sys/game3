/* ============================================================
 * 正篇事件（P社式事件链 + 冰汽时代式抉择 + 城墙守卫军专属支线）
 * ============================================================ */
(function () {
  const E = () => G.engine;
  const alive = (s, id) => {
    const c = s.chars.find((x) => x.id === id);
    return c && c.status !== 'dead';
  };

  G.data.events = [
    /* ================= 上任首日 ================= */
    {
      id: 'intro', title: '灰烬中的王座', icon: '🔥', turn: 1,
      text: '王都的钟声停了。\n\n从南部突出部·灰港特区陷落的那一夜算起，你从一名流亡难民起步，联合中环小市民、新兴资本家、哗变前线军与倒戈贵族，并在城墙守卫军的默许下，最终攻克了这座统治人类三百年的穹顶王宫。\n\n老国王死在了王座厅的大火里。现在，所有人都在看着你。\n\n百米高的荆棘外墙外，巨型虫族的嘶鸣比往年任何时候都要逼近；而在墙内，曾与你并肩杀入王都的各路盟友，正等待着你兑现革命的诺言。',
      options: [{ text: '「先把火扑灭。从今天起，我们守卫自己的家园。」' }],
    },

    {
      id: 'prince_fate', title: '地牢里的末代王子', icon: '⛓', turn: 1,
      text: '老国王唯一的继承人艾德里安在王宫地牢前被找到。他没有逃跑，只是平静地看着冲进来的起义士兵。\n\n起义军团统帅蕾娜要求将他公开处决，以慰南部特区死难者的亡灵；卡西安伯爵则低声劝告：「一个活着的王子，是安抚旧贵族最好的筹码。」\n\n王子只说了一句话：「随你们处置。但你们迟早会想知道，我父亲为什么宁可背负骂名也要封锁南门。」',
      options: [
        {
          text: '公开处决，宣告旧王朝彻底终结',
          effects: {
            fac: { military: 12, commons: 10, nobles: -25, church: -5 },
            hope: 4,
            removeChar: 'adrian',
            removeReason: '被公开处决',
            flags: { princeDead: true },
          },
          tip: '「君主立宪」政体将永久不可用；王子掌握的秘密将无从审讯。',
        },
        {
          text: '严密关押于王宫地牢，日后审问',
          effects: { fac: { military: -4, nobles: 6 } },
          tip: '保留王子这张牌，后续可揭开弃城真相或推行君主立宪。',
        },
        {
          text: '流放至墙外荒原，任其自生自灭',
          effects: {
            fac: { commons: 6, nobles: -15, church: -8 },
            hope: -2,
            removeChar: 'adrian',
            removeReason: '被流放墙外',
            flags: { princeExiled: true },
          },
        },
      ],
    },

    /* ================= 城墙守卫军支线（第一章~第四章） ================= */
    {
      id: 'garrison_friction', title: '【守卫军支线】墙上的老兵', icon: '🛡', turn: 2,
      text: '城墙守卫军统领霍克·铁壁带着满身硝烟走进议事厅。\n\n起义胜利后，部分年轻的起义军士兵试图接管中墙与外墙的炮台，将守卫军老兵斥为「给旧国王看门的走狗」，双方险些拔刀相向。\n\n霍克按着腰间的宽刃剑，沉声道：「起义时我们没有向同胞开过一炮，因为我们也恨那个见死不救的王廷。但操作百米高墙上的重炮与滑索需要十年训练——你若信得过守卫军，就把城墙交给我们；若信不过，现在就可以撤我的职。」',
      options: [
        {
          text: '支持霍克：确认城墙守卫军的独立建制，并拨付专款修墙（-30 银币）',
          req: (s) => (s.res.gold >= 30 ? true : '银币不足'),
          effects: {
            gold: -30,
            fac: { garrison: 18, military: -5 },
            loyalty: { hawk: 15, rena: -4 },
            flags: { garrisonAutonomy: true },
          },
          tip: '城墙守卫军士气大振，后续支线好感提升。',
        },
        {
          text: '混合编组：由蕾娜与霍克共同组建联防司令部',
          effects: { fac: { garrison: 6, military: 4 }, loyalty: { hawk: 4, rena: 4 } },
        },
        {
          text: '强行整编：将守卫军并入起义军团统一节制',
          effects: {
            troops: 4,
            fac: { garrison: -22, military: 12 },
            loyalty: { hawk: -25, rena: 8 },
          },
        },
      ],
    },

    {
      id: 'refugees', title: '南门外的最后幸存者', icon: '🚪', turn: 2,
      text: '南部突出部周边村镇的最后一批流亡者——约一千二百人——聚集在中墙南门（石阶瓮城）外。他们在沦陷区边缘躲藏了整整三个月。\n\n当初旧王室正是因为封门弃民才被你推翻；但如今城内粮仓同样吃紧，且有人担心难民中混有被虫卵寄生者。',
      options: [
        {
          text: '「绝不重蹈王室覆辙！」打开城门，全部收容',
          effects: { pop: 12, popRing: 3, fac: { commons: 12, garrison: 4 }, hope: 6, food: -20 },
          tip: '人口增加带来更多劳力，但每回合粮食消耗也随之上升。',
        },
        {
          text: '严格检疫后收容妇孺与工匠',
          effects: { pop: 6, popRing: 3, fac: { commons: -3, guild: 4 }, hope: -1 },
        },
        {
          text: '以防疫为由紧闭城门',
          effects: {
            fac: { commons: -20, garrison: -8, military: 3 },
            hope: -12,
            discontent: 8,
            legitimacy: -6,
            log: '南门外的难民高喊着你起义时的口号，直到声音被夜色吞没。',
            logType: 'bad',
          },
        },
      ],
    },

    {
      id: 'church_inquiry', title: '守墙教团的质询', icon: '🕯', turn: 3,
      text: '修女长塞拉菲娜代表守墙教团正式求见。\n\n「王朝更替乃人间之事，但三道巨墙乃神明所赐。教团只想知道：新政权是否依然尊奉神墙、严禁任何凿墙与亵渎之举？」\n\n档案馆首席学士埃尔文在你身后轻轻咳嗽了一声。',
      options: [
        {
          text: '「巨墙庇佑人类，自然神圣不可侵犯。」',
          effects: { fac: { church: 15 }, legitimacy: 5, loyalty: { elvin: -10, seraphina: 10 } },
        },
        {
          text: '「新政权尊重教团信仰，但不干涉学术。」',
          effects: { fac: { church: -3 } },
        },
        {
          text: '「城墙究竟是什么，我们要用自己的眼睛查清楚。」',
          effects: {
            fac: { church: -18 },
            research: 10,
            loyalty: { elvin: 15, seraphina: -10 },
            flags: { defiedChurch: true },
          },
        },
      ],
    },

    {
      id: 'oswin', title: '前禁卫统领的请愿', icon: '⚔', turn: 4,
      text: '在王都决战中率部投诚的前王室禁卫统领奥斯温前来受审。\n\n「我为旧王室守了二十年宫门。现在王室没了，我想去外墙死守到底。」',
      options: [
        {
          text: '赦免其罪，编入议事厅与城防指挥层',
          effects: { addChar: 'oswin', fac: { garrison: 6, nobles: 6, military: -5 } },
        },
        { text: '解除军职，发配修墙劳役', effects: { materials: 15, fac: { military: 4 } } },
        { text: '以旧王室帮凶论处', effects: { fac: { military: 8, nobles: -10 }, hope: -2 } },
      ],
    },

    {
      id: 'nobles_gold', title: '金穗区的政治献金', icon: '🍷', turn: 5,
      text: '卡西安伯爵带来了一份礼单：金穗区的旧贵族世家愿意捐献 150 枚银币充实国库。\n\n条件是新政权正式颁布《大赦遗族令》，承诺不再追缴贵族庄园私产。\n\n「阁下，无论谁坐在王座上，都需要有人帮您记账和征税。」',
      options: [
        {
          text: '接受献金，颁布《大赦遗族令》',
          effects: {
            gold: 150,
            law: { nobles: 'amnesty' },
            fac: { nobles: 20, commons: -10, military: -8 },
            loyalty: { cassian: 15 },
          },
          tip: '直接生效「大赦遗族」法令（免耗政令）。',
        },
        {
          text: '收下银币，但拒绝签署任何保证',
          effects: { gold: 150, fac: { nobles: -15 }, loyalty: { cassian: -20 }, legitimacy: -3 },
        },
        {
          text: '严词拒绝：「人民的血债不能用银币买断。」',
          effects: { fac: { nobles: -10, military: 6, commons: 6 }, loyalty: { cassian: -10 } },
        },
      ],
    },

    {
      id: 'garrison_outpost', title: '【守卫军支线】孤立的北哨塔', icon: '🛡', turn: 6,
      cond: (s) => alive(s, 'hawk'),
      text: '紧急狼烟从北部突出部外升起！一座位于外墙三里外的预警哨塔被数十只兵虫围困，里面有三十名城墙守卫军老兵。\n\n霍克统领双目赤红地站在沙盘前：「三个月前南部突出部陷落时，外围哨塔也曾发来同样的求救信号，但旧王室的军机大臣说『为三十人开城门不划算』，眼睁睁看着他们被吞噬！阁下，今天你怎么选？！」',
      options: [
        {
          text: '「开城门！派部队接应他们回来！」（开启限时事务：救援北墙孤立哨塔）',
          effects: { task: 'garrison_relief', fac: { garrison: 8 }, loyalty: { hawk: 8 } },
          tip: '在议事厅指派武力人物与 4 预备兵力，3 回合内完成救援。',
        },
        {
          text: '直接拨付重金与火油，命霍克立刻强行突围救援（-40 物资，-3 兵力）',
          req: (s) => (s.res.materials >= 40 ? true : '物资不足'),
          effects: {
            materials: -40,
            troops: -3,
            fac: { garrison: 20, commons: 6 },
            loyalty: { hawk: 18 },
            hope: 6,
            flags: { outpostSaved: true },
          },
        },
        {
          text: '「外墙城门绝不能在虫潮前冒险打开……放弃哨塔。」',
          effects: {
            fac: { garrison: -25, commons: -8 },
            loyalty: { hawk: -25 },
            hope: -8,
            log: '霍克拔剑砍碎了沙盘边缘，一言不发地走出了议事厅。',
            logType: 'bad',
          },
        },
      ],
    },

    {
      id: 'commons_demand', title: '小市民与难民的请愿', icon: '🧺', turn: 7,
      text: '米拉带着南部特区难民与中央集市的小市民代表来到王宫台阶前。\n\n「我们跟着你从南门一路流血杀进王都，不是为了永远住在漏雨的窝棚里。大家需要一个看得见的盼头！」',
      options: [
        {
          text: '庄严承诺：8 回合内收复南部突出部·灰港特区',
          effects: { promise: 'p_greyport', hope: 6, fac: { commons: 6, garrison: 5 } },
        },
        {
          text: '务实承诺：5 回合内将全城粮食储备提升至 250',
          effects: { promise: 'p_food', hope: 4, fac: { commons: 4 } },
        },
        {
          text: '「眼下危机四伏，我不能许下空头支票。」',
          effects: { fac: { commons: -10 }, hope: -4, loyalty: { mira: -10 } },
        },
      ],
    },

    {
      id: 'constitution', title: '新国家的国体之争', icon: '🏛', turn: 8,
      text: '起义初期成立的「临时革命委员会」已运转数月。昔日并肩作战的盟友们开始就新国家的根本制度展开激烈交锋：\n\n• **起义军团**主张建立铁腕高效的「灰烬军政府」；\n• **新兴资本家与小市民**联合起草了宪章，要求召开代表三环各阶层的「三墙议会」；\n• **旧贵族**试探性地提出保留末代王子作为虚位元首的「君主立宪」；\n• **守墙教团**则呼吁建立政教合一的「墙心神权」。\n\n（前往「法典与政体」面板确立正式政体，终结临时委员会每回合的合法性流失。）',
      options: [{ text: '「是时候为三墙立下新法了。」' }],
    },

    {
      id: 'garrison_wall_demand', title: '【守卫军支线】铁壁的城防折奏', icon: '🧱', turn: 9,
      cond: (s) => alive(s, 'hawk'),
      text: '霍克统领呈上了一份详尽的三墙结构测绘图：\n\n「南部突出部陷落后，外墙其余七段承受着前所未有的虫群渗透压力。守卫军的老兵们愿意日夜轮班，但我们需要足够的石料将所有外墙段修补到八成以上！」',
      options: [
        {
          text: '立下军令状：5 回合内将所有未陷落外墙耐久修缮至 80% 以上',
          effects: { promise: 'p_walls', fac: { garrison: 6 }, loyalty: { hawk: 6 } },
        },
        {
          text: '当场拨付一批战备石料交由守卫军自行加固（-35 物资）',
          req: (s) => (s.res.materials >= 35 ? true : '物资不足'),
          effects: { materials: -35, wall: -15, fac: { garrison: 10 } },
          tip: '所有外环城墙耐久立即 +15%。',
        },
        { text: '「物资需优先供给民生与工坊，城墙暂缓。」', effects: { fac: { garrison: -10 }, loyalty: { hawk: -8 } } },
      ],
    },

    {
      id: 'garrison_sealed_gate', title: '【守卫军支线】墙底的铁封暗门', icon: '🚪', turn: 10,
      cond: (s) => alive(s, 'hawk') && s.factions.garrison.approval >= 40,
      text: '深夜，霍克统领独自一人来到王宫，神色凝重。\n\n「阁下，有一件事，历代守卫军统领在接任时都要立毒誓保密。但如今王室已灭，我觉得你有权知道。」\n\n他带你下到中墙南门底部最阴暗的排水涵洞深处。在苔藓掩映的巨墙根部，赫然嵌着一扇被滚烫铁水浇铸封死的暗门，门缝里渗出早已干涸的暗红痕迹。\n\n「守卫军世代相传的死命令：任何靠近墙底暗门或听到门内哭声的士兵，格杀勿论。三年前，老国王突然派禁卫用铁水封死了这扇门——从那以后，墙外的虫群就像闻到了血腥味一样越来越狂暴。」',
      options: [
        {
          text: '「凿开它！我要看看王室在墙底藏了什么！」（开启支线事务：勘察墙底铁封暗门）',
          effects: { flags: { sealedGateKnown: true }, loyalty: { hawk: 8 }, fac: { garrison: 5 } },
          tip: '议事厅解锁专属事务「勘察墙底铁封暗门」。',
        },
        {
          text: '「既然被铁水封死，必有凶险。加派守卫军严密看守，切勿轻动。」',
          effects: { fac: { church: 6, garrison: 4 }, hope: 2 },
        },
      ],
    },

    {
      id: 'military_demand', title: '起义军的扩军呼声', icon: '🗡', turn: 11,
      text: '蕾娜将一份前线伤亡表拍在桌上：「虫潮一波比一波猛，要守住三道墙、还要杀回南部突出部，现有的兵力根本捉襟见肘！」',
      options: [
        { text: '承诺：5 回合内将总兵力扩充至 55', effects: { promise: 'p_troops', loyalty: { rena: 6 } } },
        { text: '「人口与粮草有限，无法盲目扩军。」', effects: { fac: { military: -10 }, loyalty: { rena: -8 } } },
      ],
    },

    {
      id: 'whisper', title: '百米巨墙的搏动', icon: '👂', turn: 12,
      text: '北部突出部的城墙守卫军送来密报：\n\n「统领，巨墙在夜里会动。把耳朵贴在墙砖上，能听到像心脏一样的沉闷搏动，墙缝里还渗出温热的琥珀色胶液。教团的牧师命令我们不许声张。」',
      options: [
        { text: '派学者与守卫军联手调查', effects: { task: 'whisper' } },
        { text: '下令封锁消息，避免动摇军心', effects: { fac: { church: 5 }, hope: -1 } },
      ],
    },

    {
      id: 'guild_demand', title: '新兴资本家的投资计划', icon: '⚙', turn: 13,
      text: '总商会首脑博格摊开蓝图：「起义时我们倾家荡产提供了火药与军饷。现在，只要新政权扩建蒸汽工坊与集市，新兴工业就能为全城源源不断地创造财富！」',
      options: [
        { text: '承诺：6 回合内将蒸汽工坊与商会集市扩建至 6 座', effects: { promise: 'p_workshops' } },
        {
          text: '直接向商会偿还起义军债（-60 银币）',
          req: (s) => (s.res.gold >= 60 ? true : '银币不足'),
          effects: { gold: -60, fac: { guild: 10 } },
        },
        { text: '「战时一切产能归公调配。」', effects: { fac: { guild: -12 }, loyalty: { borg: -10 } } },
      ],
    },

    {
      id: 'winter', title: '寒冬降临', icon: '❄',
      cond: (s) => G.monthName(s.turn).month === 11, once: false, cooldown: 6,
      text: '凛冽的北风越过百米巨墙，第一场暴雪覆盖了三环。\n\n冬季三个月内，所有露天农田产量下降 30%。',
      options: [
        {
          text: '拨款采购煤炭与冬衣分发市民（-30 银币）',
          req: (s) => (s.res.gold >= 30 ? true : '银币不足'),
          effects: { gold: -30, hope: 4, fac: { commons: 4 } },
        },
        { text: '号召全城咬牙共度时艰' },
      ],
    },

    {
      id: 'prince_talk', title: '地牢中的传话', icon: '👑',
      cond: (s) => s.turn >= 8 && E().charStatus('adrian') === 'prisoner',
      text: '地牢看守报告：末代王子艾德里安请求见你一面。\n\n「南部突出部的主虫巢还在长大，外墙的墙砖也在一天天失去排斥虫群的气息，对吗？」他隔着铁栏看着你，「你们以为推翻我父亲就赢了，却根本不知道这三道墙靠什么屹立了三百年。」',
      options: [
        {
          text: '「把话说清楚。」（议事厅解锁：审讯末代王子）',
          effects: { flags: { princeTalk: true }, hint: '议事厅出现「审讯末代王子」事务' },
        },
        { text: '置之不理', effects: { loyalty: { adrian: -5 } } },
      ],
    },

    {
      id: 'bug_corpse', title: '墙下的巨虫遗骸', icon: '🦴',
      cond: (s) => s.flags.tideSurvived && !s.flags.bugCorpse,
      text: '虫潮退去后，外墙根下留下了一具完整的巨型兵虫尸骸。\n\n首席学士埃尔文请求将其运入城内解剖研究；守墙教团则强烈要求就地焚毁。',
      options: [
        {
          text: '运入城内交由学者解剖',
          effects: { flags: { bugCorpse: true }, research: 10, fac: { church: -5 }, hint: '解锁科技「虫类解剖学」前置条件' },
        },
        { text: '顺应教团要求就地焚烧', effects: { fac: { church: 6 }, hope: 3 } },
      ],
    },

    {
      id: 'lin_join', title: '来自墙外的人', icon: '🧭',
      cond: (s) => s.lore.includes('l_village'),
      text: '远征队从墙外沉默村落带回的幸存者中，有一名熟悉荒原生态的向导林恩。他主动请求为守卫家园出力。',
      options: [
        { text: '吸纳林恩进入议事厅', effects: { addChar: 'lin', hope: 3 } },
        { text: '安置在市民区修养', effects: { pop: 1 } },
      ],
    },

    /* ================= 真相揭晓与城墙守卫军终章抉择 ================= */
    {
      id: 'the_truth', title: '墙心的代价', icon: '🩸',
      cond: (s) =>
        (s.lore.includes('l_royal') || s.lore.includes('l_garrison')) &&
        (s.lore.includes('l_wallcore') || s.lore.includes('l_prince') || s.lore.includes('l_stele')),
      text: '所有的线索终于汇合。\n\n三道百米巨墙并非人造，而是远古巨型虫母「始母」钙化的背甲环。她散发的「母息」让虫族不敢靠近；而维持母息的代价，是定期从墙底暗门将活人送入墙心献祭。\n\n旧王室百年来秘密献祭外环平民，三年前老国王因良心崩溃封死了暗门——于是母息衰退，南部突出部陷落，才有了你的起义。\n\n今夜，议事厅鸦雀无声。墙底暗门的钥匙，如今就在你的手中。',
      options: [
        {
          text: '秘密重启暗门：假借「特区征募」，暗中恢复活人献墙',
          effects: { flags: { ritual: true, ritualSecret: true }, fac: { church: 5 }, hope: -3 },
          tip: '虫潮强度降低 40%；每次虫潮前秘密消耗 300 人口；一旦走漏风声将引发滔天民怨。',
        },
        {
          text: '公开残酷真相：以全民抽签决定献祭者，换取全城存续',
          effects: {
            flags: { ritual: true },
            hope: -15,
            legitimacy: -10,
            fac: { commons: -15, church: 12, military: 5 },
          },
          tip: '虫潮强度降低 40%；每次虫潮前献祭 300 人口。',
        },
        {
          text: '永封墙底暗门，向全城公布真相，全力攻关「母息合成」',
          effects: {
            flags: { truthPublic: true },
            hope: -6,
            legitimacy: 10,
            research: 25,
            fac: { church: -25, nobles: -15, commons: 10, guild: 8, garrison: 8 },
          },
          tip: '全城共同直面真相，立刻获得 +25 学识加速研发「母息合成」。',
        },
        {
          text: '将卷宗彻底封存，维持现状',
          effects: { flags: { truthHidden: true } },
        },
      ],
    },

    {
      id: 'garrison_truth_crisis', title: '【守卫军支线·终章】铁壁的誓言', icon: '🛡',
      cond: (s) =>
        alive(s, 'hawk') &&
        (s.flags.ritual || s.flags.truthPublic || s.flags.truthHidden || s.lore.includes('l_wallcore')),
      text: '城墙是远古虫母甲壳、旧王室靠活人献祭守墙的真相，终究传到了城墙守卫军高层耳中。\n\n北哨特区的城头上，数十名守了一辈子城墙的老兵抱头痛哭，甚至有人想要跳下百米高墙——他们用一生热血守护的「神圣巨墙」，竟是一只吞噬同胞的巨虫躯壳！\n\n霍克统领把你请上了狂风呼啸的荆棘墙顶，指着墙内万家灯火问道：「阁下，守卫军的三千弟兄都在等你一句话。如果这堵墙只是一层死虫子的壳，我们究竟还在守什么？」',
      options: [
        {
          text: '「城墙只是石头与甲壳，但墙后面的父母妻儿是真的！你们守的从来不是墙，是人间！」',
          effects: {
            fac: { garrison: 25, commons: 10, military: 8 },
            loyalty: { hawk: 25 },
            hope: 10,
            flags: { garrisonAwakened: true },
          },
          tip: '【守卫军觉醒】城墙守卫军彻底重铸信念，全城所有城墙段防御永久 +15%！',
        },
        {
          text: '「无论墙心是什么，只要它还能挡住外面的怪物，守住它就是唯一的铁律。」',
          effects: {
            fac: { garrison: 12, military: 6 },
            loyalty: { hawk: 10 },
            hope: 3,
            flags: { garrisonAwakened: true },
          },
          tip: '守卫军恢复秩序，全城所有城墙段防御永久 +15%。',
        },
      ],
    },

    /* ================= 危机与动荡事件 ================= */
    {
      id: 'fever', title: '难民棚户区的热病', icon: '🤒', minTurn: 5, chance: 0.2,
      cond: (s) => s.districts.some((d) => !d.fallen && d.pop > E().housing(d) + 1),
      text: '过度拥挤的难民街区爆发了高烧疫病，短短三天内病倒了上百名市民。',
      options: [
        { text: '指派医官与学者控制疫情', effects: { task: 'fever' } },
        { text: '强行封锁疫区任其自生自灭', effects: { pop: -4, hope: -8, fac: { commons: -10 }, discontent: 5 } },
      ],
    },

    {
      id: 'plot', title: '金穗区的劫狱密谋', icon: '🕵', minTurn: 9, chance: 0.3,
      cond: (s) => s.factions.nobles.approval < 28 && E().charStatus('adrian') === 'prisoner',
      text: '密探报告：数名旧贵族家主暗中串联地牢看守，企图劫走末代王子并在内环发动复辟。',
      options: [{ text: '立即派人追查粉碎密谋', effects: { task: 'plot' } }],
    },

    {
      id: 'strike', title: '铁砧工坊停摆', icon: '✊', chance: 0.4, once: false, cooldown: 6,
      cond: (s) => s.factions.guild.approval < 22 && !s.flags.strike,
      text: '由于对新政权经济政策极度不满，新兴资本家与工匠行会宣布联合罢工，铁砧区的蒸汽炉火全面熄灭。',
      options: [
        { text: '派代表入驻谈判', effects: { flags: { strike: true }, task: 'strike' }, tip: '罢工期间工坊暂停产出' },
        {
          text: '拨付补贴平息事态（-50 银币）',
          req: (s) => (s.res.gold >= 50 ? true : '银币不足'),
          effects: { gold: -50, fac: { guild: 15 } },
        },
        { text: '出动军队强制复工', effects: { fac: { guild: -15, military: 3 }, discontent: 6, hope: -3 } },
      ],
    },

    {
      id: 'riot', title: '饥民冲击粮仓', icon: '🔥', chance: 0.35, once: false, cooldown: 4,
      cond: (s) => s.discontent >= 70 || s.factions.commons.approval < 15,
      text: '愤怒的市民与难民冲进了南仓区。街头墙壁上被人用红漆刷上了刺眼的大字：「新王与旧王，一样不管死活」。',
      options: [
        {
          text: '立即开仓放粮安抚民众（-40 粮食）',
          req: (s) => (s.res.food >= 40 ? true : '粮食不足'),
          effects: { food: -40, discontent: -12, fac: { commons: 6 } },
        },
        {
          text: '出动军队武力驱散',
          effects: { troops: -3, pop: -2, discontent: -18, hope: -10, fac: { commons: -12, military: 3 } },
        },
        { text: '避免流血，任其哄抢部分物资', effects: { food: -25, materials: -25, discontent: -6, hope: -4 } },
      ],
    },

    {
      id: 'coup', title: '兵变之夜', icon: '🗡', chance: 0.5,
      cond: (s) => s.factions.military.approval < 15 && s.turn > 3,
      text: '深夜，对新政权彻底失望的起义军哗变部队包围了穹顶王宫。',
      options: [
        {
          text: '发放重赏安抚军心（-120 银币）',
          req: (s) => (s.res.gold >= 120 ? true : '银币不足'),
          effects: { gold: -120, fac: { military: 20 } },
        },
        {
          text: '请蕾娜或霍克率亲卫平叛',
          req: (s) =>
            (alive(s, 'rena') && E().char('rena').loyalty >= 55) ||
            (alive(s, 'hawk') && E().char('hawk').loyalty >= 60)
              ? true
              : '需要蕾娜(忠诚≥55)或霍克(忠诚≥60)',
          effects: { fac: { military: 15, garrison: 5 }, legitimacy: -5 },
        },
        { text: '「……历史总是惊人地相似。」', effects: { fn: 'gameOver', reason: 'coup' } },
      ],
    },

    {
      id: 'ritual_leak', title: '暗门的哭声', icon: '🕯', chance: 0.08, once: true,
      cond: (s) => s.flags.ritualSecret,
      text: '一位南部特区的老母亲在王宫门前跪了三天三夜，举着她儿子的工牌——她儿子是第一批被「秘密征调守墙」的青年，却有人在中墙底部的暗门外捡到了他的遗物。\n\n秘密献祭的真相在全城炸开了锅。',
      options: [
        {
          text: '……',
          effects: {
            flags: { ritualSecret: false },
            hope: -20,
            legitimacy: -25,
            discontent: 20,
            fac: { commons: -30, garrison: -20, military: -10 },
          },
        },
      ],
    },

    {
      id: 'pheromone_done', title: '破茧之光', icon: '🌅',
      cond: (s) => s.research.done.includes('pheromone'),
      text: '第一罐人工合成的「母息」被送上了荆棘外墙的城头。当气雾扩散开来时，徘徊在城墙下的巨型虫群仿佛接到了至高无上的敕令，潮水般退入了荒原迷雾。\n\n只要在外环全部八个扇区建起「母息共鸣塔」，人类就能彻底终结百年的梦魇！',
      options: [{ text: '「传令全城工匠，立刻动工！」', effects: { hope: 10, legitimacy: 5, fac: { garrison: 10 } } }],
    },
  ];
})();
