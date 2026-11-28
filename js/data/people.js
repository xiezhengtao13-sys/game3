/* ============================================================
 * 派系（P社式）与人物卡（苏丹的游戏式）
 * 包含：起义军队、城墙守卫军（特殊支线势力）、小市民与难民、新兴资本家、旧贵族、守墙教团
 * ============================================================ */
(function () {
  G.data.factions = {
    military: {
      name: '起义军团', icon: '🔥', color: '#c8553a', approval: 68,
      desc: '随你从南部特区一路杀进王都的哗变前线军与起义战士。他们流过血，要求彻底清算旧秩序、优待军属。',
      wants: '充足兵力与军饷、对旧王室强硬、夺回南部特区',
    },
    garrison: {
      name: '城墙守卫军', icon: '🛡', color: '#5b8c9e', approval: 55,
      desc: '世代驻守在百米巨墙之上的职业守军。他们痛恨腐朽王政见死不救，因此在起义时拒绝为王室卖命；但他们的唯一信仰是「守住城墙」。',
      wants: '修缮三道巨墙、充足的城防驻军、绝不放弃任何一座外围哨塔',
    },
    commons: {
      name: '小市民与难民', icon: '🧺', color: '#d1a447', approval: 55,
      desc: '南部突出部逃亡难民与中环自发救援的街巷小市民、手工业者。他们是革命最坚实的底座，但也最容易因饥饿而绝望。',
      wants: '充足食物配给、改善拥挤住房、收复南部突出部故乡',
    },
    guild: {
      name: '新兴资本家', icon: '⚙', color: '#6f95b3', approval: 52,
      desc: '铁砧工场主、新兴商人与工程师阶层。王室的垄断与封锁政策曾断了他们的生路，他们出钱出力资助起义，要求自由市场与议会席位。',
      wants: '兴建工坊与集市、提高生产效率、成立三墙议会',
    },
    church: {
      name: '守墙教团', icon: '🕯', color: '#b7b0dc', approval: 40,
      desc: '宣称三道巨墙乃神明恩赐的古老宗教组织。他们在市民中有深厚精神影响，极力反对任何凿墙或探究城墙起源的行为。',
      wants: '兴建守墙祈祷祠、维护城墙神圣性、停止亵渎性研究',
    },
    nobles: {
      name: '王冠贵族', icon: '👑', color: '#9a68b8', approval: 22,
      desc: '旧王朝的旁支贵族与世家。起义时部分开明贵族暗中倒戈，但整个阶层仍紧握着金穗区的庞大财富，暗中观望新政权。',
      wants: '大赦贵族阶层、推行君主立宪、保障庄园私产',
    },
  };

  /* 人物：四维 martial 武力 / intrigue 谋略 / charisma 魅力 / scholarship 博学
   * 每点属性 = 一颗骰子，掷出 5/6 为一次成功 */
  G.data.characters = {
    rena: {
      name: '蕾娜·铁喉', title: '哗变前线统帅', faction: 'military', portrait: '🗡',
      martial: 7, intrigue: 3, charisma: 4, scholarship: 1, loyalty: 80, traits: ['勇猛', '灰港老兵'],
      bio: '南部突出部铁匠之女、前线营长。王室下令封门弃城那夜，她砍断了督战宪兵的旗杆，率部与难民合流杀向王都。',
    },
    hawk: {
      name: '霍克·铁壁', title: '城墙守卫军统领', faction: 'garrison', portrait: '🛡',
      martial: 7, intrigue: 4, charisma: 4, scholarship: 2, loyalty: 62, traits: ['守墙之誓', '坚毅'],
      bio: '在百米高墙上吹了三十年冷风的老统领。起义军兵临城下时，他拒绝执行王室开炮屠杀难民的命令，打开了城门——条件只有一个：「谁坐王座我不管，但绝不能让城墙倒下。」',
    },
    mira: {
      name: '米拉', title: '难民与小市民代表', faction: 'commons', portrait: '🧺',
      martial: 4, intrigue: 4, charisma: 6, scholarship: 2, loyalty: 75, traits: ['坚韧', '街巷号召'],
      bio: '南部突出部陷落时，她与中环小市民一起冒着宪兵的子弹在城墙下架起绳梯救人。在底层民众心中，她的威望无人能及。',
    },
    borg: {
      name: '博格', title: '新兴资本家·总商会首脑', faction: 'guild', portrait: '⚙',
      martial: 2, intrigue: 5, charisma: 4, scholarship: 5, loyalty: 58, traits: ['实业家', '精算'],
      bio: '铁砧区最大的蒸汽工场主。他在起义最艰难的时刻用私藏火药与银币武装了义军，如今期待一个能保护实业与契约的新时代。',
    },
    cassian: {
      name: '卡西安·金穗', title: '倒戈的旁支伯爵', faction: 'nobles', portrait: '🍷',
      martial: 1, intrigue: 7, charisma: 5, scholarship: 3, loyalty: 38, traits: ['狡黠', '政治手腕'],
      bio: '看穿王室腐朽后暗中向起义军提供内墙布防图的贵族。他说自己是识时务的爱国者，但人人都知道他在为贵族阶层留后路。',
    },
    elvin: {
      name: '埃尔文', title: '静默档案馆首席学士', faction: null, portrait: '📜',
      martial: 1, intrigue: 3, charisma: 2, scholarship: 8, loyalty: 65, traits: ['求真者'],
      bio: '在王室档案馆抄了四十年禁书的学者。他一生都在追问一个被列为死罪的问题：人类历史只有三百年，那三道巨墙究竟是谁建的？',
    },
    seraphina: {
      name: '塞拉菲娜', title: '守墙教团修女长', faction: 'church', portrait: '🕯',
      martial: 1, intrigue: 4, charisma: 7, scholarship: 4, loyalty: 45, traits: ['虔诚'],
      bio: '教团中同情底层民众的温和派领袖。她愿意协助新政权安抚人心——前提是你不要动摇城墙的神圣信仰。',
    },
    adrian: {
      name: '艾德里安', title: '末代王子', faction: 'nobles', portrait: '👑',
      martial: 2, intrigue: 4, charisma: 6, scholarship: 5, loyalty: 15, traits: ['王室秘辛'], startStatus: 'prisoner',
      bio: '老国王唯一的继承人，王都陷落时没有逃跑，而是静静坐在地牢入口。他知道王室为何放弃南部特区，却始终缄口不言。',
    },
    // 事件加入人物
    oswin: {
      name: '奥斯温', title: '前王室禁卫统领', faction: 'nobles', portrait: '⚔', recruit: true,
      martial: 6, intrigue: 3, charisma: 3, scholarship: 2, loyalty: 42, traits: ['旧禁卫'],
      bio: '王都决战时率领禁卫投诚，避免了王城化为焦土。如今请求戴罪立功。',
    },
    lin: {
      name: '林恩', title: '墙外幸存向导', faction: 'commons', portrait: '🧭', recruit: true,
      martial: 4, intrigue: 4, charisma: 2, scholarship: 5, loyalty: 55, traits: ['荒原老手'],
      bio: '墙外沉默村落的幸存者。他证明了在三道巨墙之外，还存在着其他远古庇护所的遗迹。',
    },
  };

  G.data.startChars = ['rena', 'hawk', 'mira', 'borg', 'cassian', 'elvin', 'seraphina', 'adrian'];
})();
