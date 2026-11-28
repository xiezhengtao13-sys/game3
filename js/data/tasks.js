/* ============================================================
 * 议事厅事务（苏丹的游戏式）与派系承诺
 * 包含：常驻事务、墙外远征、收复南部突出部、以及「城墙守卫军」支线专属事务
 * ============================================================ */
(function () {
  const E = () => G.engine;

  G.data.tasks = {
    scout: {
      name: '墙外侦察', icon: '🔭', permanent: true, need: 2, risk: 0.25,
      slots: [{ attr: 'martial', label: '斥候统领' }, { attr: 'intrigue', label: '荒原向导', optional: true }],
      desc: '利用立体绳索越过荆棘外墙，探明下一次虫潮的主攻方向与规模，并发现墙外未知遗迹。',
      success: () => ({ fn: 'scoutSuccess' }),
      fail: () => ({ log: '侦察队遭遇兵虫阻截，无功而返。' }),
    },

    appease: {
      name: '安抚市民与难民', icon: '🤝', permanent: true, need: 2,
      slots: [{ attr: 'charisma', label: '主讲代表' }, { attr: 'charisma', label: '随行安抚', optional: true }],
      desc: '深入难民棚户区与中央集市，倾听小市民诉求，平息恐慌。',
      success: (s, r) => ({ discontent: -4 - r.successes, hope: 2, fac: { commons: 2 } }),
      fail: () => ({ discontent: 2, log: '民众对空洞的演说报以嘘声。' }),
    },

    suppress: {
      name: '铁腕弹压', icon: '⛓', permanent: true, need: 2, troops: 2,
      slots: [{ attr: 'martial', label: '执法统领' }],
      desc: '出动军队抓捕煽动骚乱者。迅速降低不满，但会损害希望与小市民支持。',
      success: () => ({ discontent: -12, hope: -4, fac: { commons: -4, military: 2 } }),
      fail: () => ({ discontent: 5, hope: -3, troops: -1, log: '弹压引发了街垒流血冲突。' }),
    },

    lobby: {
      name: '派系斡旋', icon: '🎭', permanent: true, need: 2, param: 'faction',
      slots: [{ attr: 'charisma', label: '主谈判官' }, { attr: 'intrigue', label: '幕僚', optional: true }],
      desc: '与指定派系首脑私下会晤。派遣属于该派系的人物可额外提供 +2 颗骰子。',
      bonusDice: (s, inst, chars) => chars.filter((c) => c && c.faction === inst.params.faction).length * 2,
      success: (s, r, inst) => ({ fac: { [inst.params.faction]: 6 + r.successes * 2 } }),
      fail: (s, r, inst) => ({ fac: { [inst.params.faction]: -2 } }),
    },

    study: {
      name: '督导学术与真相', icon: '🔬', permanent: true, need: 1, scaled: true,
      slots: [{ attr: 'scholarship', label: '首席学者' }, { attr: 'scholarship', label: '助研', optional: true }],
      desc: '亲自主持静默档案馆与格物学堂的研究。每次成功额外产出 +4 学识。',
      success: (s, r) => ({ research: r.successes * 4 }),
      fail: () => ({}),
    },

    requisition: {
      name: '统筹军工物资', icon: '📦', permanent: true, need: 1, scaled: true,
      slots: [{ attr: 'intrigue', label: '督办官' }],
      desc: '与铁砧工坊协调产能、清点旧王室仓库。每次成功 +10 物资。',
      success: (s, r) => ({ materials: r.successes * 10, fac: { guild: -1 } }),
      fail: () => ({}),
    },

    levy: {
      name: '征收特别军费', icon: '🪙', permanent: true, need: 2,
      slots: [{ attr: 'intrigue', label: '税务官' }, { attr: 'martial', label: '护卫', optional: true }],
      desc: '向金穗区庄园与大商行征收特别军费。',
      success: (s, r) => ({ gold: 30 + r.successes * 10, fac: { nobles: -4, guild: -3 } }),
      fail: () => ({ fac: { nobles: -2, guild: -2 }, log: '贵族与富商提前转移了账目。' }),
    },

    expedition: {
      name: '墙外远征', icon: '🧭', permanent: true, param: 'site', risk: 0.3, deathRisk: 0.08,
      slots: [{ attr: 'martial', label: '远征统帅' }, { attr: 'scholarship', label: '随行学者', optional: true }],
      desc: '率部走出外墙探索荒原遗迹或清剿虫巢。投入兵力每 4 点提供 +1 颗骰子。',
      bonusDice: (s, inst) => (inst.params.site ? Math.floor(G.data.sites[inst.params.site].troops / 4) : 0),
      needFn: (s, inst) => (inst.params.site ? G.data.sites[inst.params.site].need : 2),
      troopsFn: (s, inst) => (inst.params.site ? G.data.sites[inst.params.site].troops : 4),
      success: (s, r, inst) => [G.data.sites[inst.params.site].success, { fn: 'siteExplored', site: inst.params.site }],
      fail: (s, r, inst) => G.data.sites[inst.params.site].fail,
    },

    recapture: {
      name: '收复南部突出部', icon: '⚔', need: 5, troops: 15, risk: 0.35, deathRisk: 0.1,
      available: (s) => s.districts.some((d) => d.fallen),
      param: 'fallen',
      slots: [
        { attr: 'martial', label: '总指挥' },
        { attr: 'martial', label: '先锋统领', optional: true },
        { attr: 'intrigue', label: '参谋官', optional: true },
      ],
      desc: '集结 15 预备兵力，夺回陷落的南部突出部·灰港特区（或其他沦陷区），封闭城墙缺口！若南部主虫巢尚未焚毁，难度 +1。',
      bonusDice: () => 3,
      needFn: (s) => 5 + (s.flags.nestBurned ? 0 : 1),
      success: (s, r, inst) => ({ fn: 'recapture', district: inst.params.fallen, troops: -4 }),
      fail: () => ({ troops: -7, hope: -5, log: '收复战受挫，部队在瓮城缺口前被迫撤退。' }),
    },

    interrogate: {
      name: '审讯末代王子', icon: '🗝', need: 3, once: true,
      available: (s) => s.flags.princeTalk && !s.flags.princeTold && E().charStatus('adrian') === 'prisoner',
      slots: [{ attr: 'intrigue', label: '主审官' }, { attr: 'charisma', label: '攻心者', optional: true }],
      desc: '艾德里安王子声称王室放弃南部突出部另有隐情。撬开他的嘴。',
      success: () => ({ lore: 'l_prince', flags: { princeTold: true }, loyalty: { adrian: -5 } }),
      fail: () => ({ loyalty: { adrian: -10 }, log: '王子闭目不言。' }),
    },

    /* ---------------- 城墙守卫军支线专属事务 ---------------- */
    garrison_relief: {
      name: '救援北墙孤立哨塔', icon: '🛡', need: 3, deadline: 3, troops: 4, risk: 0.2,
      slots: [{ attr: 'martial', label: '突击统领' }, { attr: 'martial', label: '副将', optional: true }],
      desc: '【城墙守卫军支线】北部突出部外围的守卫军哨所被虫群合围。旧王室曾下令见死不救，如今霍克请求你证明新政权绝不抛弃守墙人！',
      bonusDice: (s, inst, chars) => (chars.some((c) => c && c.id === 'hawk') ? 2 : 1),
      success: () => ({
        fac: { garrison: 18, commons: 6, military: 5 },
        loyalty: { hawk: 15 },
        hope: 6,
        flags: { outpostSaved: true },
        log: '被困北哨塔的守卫军老兵全员获救！城墙守卫军上下对新政权心悦诚服。',
      }),
      expire: {
        fac: { garrison: -20, commons: -6 },
        loyalty: { hawk: -20 },
        hope: -6,
        log: '北哨塔的信号弹熄灭了。霍克统领在城头上沉默了一整夜。',
        logType: 'bad',
      },
    },

    garrison_gate: {
      name: '勘察墙底铁封暗门', icon: '🚪', need: 3, once: true,
      available: (s) => s.flags.sealedGateKnown && !s.flags.sealedGateOpened,
      slots: [{ attr: 'scholarship', label: '随行学者' }, { attr: 'martial', label: '守卫军护卫', optional: true }],
      desc: '【城墙守卫军支线】与霍克统领一同凿开中墙底部被王室铁水封死的暗门，查明历代守卫军严令封锁的秘密。',
      bonusDice: (s, inst, chars) => (chars.some((c) => c && c.id === 'hawk') ? 2 : 0),
      success: () => ({
        lore: 'l_garrison',
        research: 15,
        flags: { sealedGateOpened: true },
        fac: { church: -6, garrison: 6 },
        loyalty: { hawk: 10 },
      }),
      fail: () => ({ log: '暗门后的毒瘴迫使勘察队暂时退回。' }),
    },

    /* ---------------- 限时危机事务 ---------------- */
    fever: {
      name: '扑灭难民区热病', icon: '🤒', need: 3, deadline: 3,
      slots: [
        { attr: 'scholarship', label: '主医官' },
        { attr: 'scholarship', label: '药师', optional: true },
        { attr: 'charisma', label: '街巷组织者', optional: true },
      ],
      desc: '拥挤的难民棚户区爆发高热疫病，若不及时救治将造成大规模死亡。',
      success: () => ({ hope: 4, fac: { commons: 4 }, log: '难民区的热病疫情被成功扑灭。' }),
      expire: { pop: -6, hope: -8, discontent: 8, log: '热病在难民区夺走了六百条人命。', logType: 'bad' },
    },

    plot: {
      name: '粉碎王室劫狱密谋', icon: '🕵', need: 3, deadline: 2,
      slots: [{ attr: 'intrigue', label: '密探统领' }, { attr: 'martial', label: '突袭队', optional: true }],
      desc: '旧贵族残党企图买通看守，从王宫地牢劫走末代王子艾德里安。',
      success: () => ({ fac: { nobles: -6, military: 4 }, log: '劫狱密谋被彻底粉碎。' }),
      expire: { fn: 'princeEscape' },
    },

    whisper: {
      name: '调查墙中搏动声', icon: '👂', need: 3, deadline: 3,
      slots: [{ attr: 'scholarship', label: '学者' }, { attr: 'martial', label: '守卫军向导', optional: true }],
      desc: '北哨特区的城墙守卫军报告：百米巨墙内部在夜间传来类似心跳的沉闷搏动。',
      success: () => ({ research: 15, lore: 'l_breath', fac: { church: -3, garrison: 4 } }),
      expire: { hope: -3, log: '关于「活物巨墙」的恐怖流言在各区蔓延。' },
    },

    strike: {
      name: '斡旋工坊大罢工', icon: '✊', need: 3, deadline: 2,
      slots: [{ attr: 'charisma', label: '谈判代表' }, { attr: 'intrigue', label: '商事顾问', optional: true }],
      desc: '铁砧工坊区炉火熄灭，新兴资本家与工匠联手罢工抗议。',
      success: () => ({ fac: { guild: 12 }, flags: { strike: false }, log: '铁砧工坊恢复全面生产。' }),
      expire: { fac: { guild: -8 }, materials: -40, flags: { strike: false }, log: '罢工导致物资储备严重受损。', logType: 'bad' },
    },
  };

  /* ------------ 派系承诺（冰汽时代式） ------------ */
  G.data.promises = {
    p_food: {
      name: '粮食储备达到 250', fac: 'commons', turns: 5,
      check: (s) => s.res.food >= 250,
      reward: { fac: { commons: 15 }, hope: 8 },
      penalty: { fac: { commons: -15 }, hope: -8, discontent: 6 },
    },
    p_greyport: {
      name: '收复南部突出部·灰港特区', fac: 'commons', turns: 8,
      check: (s) => !s.districts.find((d) => d.id === 'greyport').fallen,
      reward: { fac: { commons: 20, military: 8, garrison: 12 }, hope: 12 },
      penalty: { fac: { commons: -20, garrison: -8 }, hope: -10 },
    },
    p_walls: {
      name: '所有未陷落外墙耐久全部修缮至 80% 以上', fac: 'garrison', turns: 5,
      check: (s) =>
        s.districts
          .filter((d) => d.ring === 3 && !d.fallen)
          .every((d) => s.walls[d.id] && s.walls[d.id].integrity >= 80),
      reward: { fac: { garrison: 18 }, loyalty: { hawk: 12 }, hope: 6 },
      penalty: { fac: { garrison: -15 }, loyalty: { hawk: -10 } },
    },
    p_troops: {
      name: '总兵力达到 55', fac: 'military', turns: 5,
      check: (s) => G.engine.totalTroops() >= 55,
      reward: { fac: { military: 15 }, legitimacy: 4 },
      penalty: { fac: { military: -15 } },
    },
    p_workshops: {
      name: '蒸汽工坊与商会集市合计达到 6 座', fac: 'guild', turns: 6,
      check: (s) => G.engine.countBuildings(['workshop', 'market']) >= 6,
      reward: { fac: { guild: 15 }, gold: 40 },
      penalty: { fac: { guild: -15 } },
    },
    p_shrines: {
      name: '建成 2 座守墙祈祷祠', fac: 'church', turns: 5,
      check: (s) => G.engine.countBuildings(['shrine']) >= 2,
      reward: { fac: { church: 15 }, hope: 5 },
      penalty: { fac: { church: -15 } },
    },
  };
})();
