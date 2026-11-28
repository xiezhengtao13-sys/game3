/* ============================================================
 * 法典（冰汽时代式）与政体（P社式）
 * 每回合只能签署一条法令。cost 为政令点。
 * mods：持续被动；perTurn：每回合效果；onSign：签署时一次性效果
 * req(s) 返回 true 或 失败原因字符串
 * ============================================================ */
(function () {
  const alive = (id) => (s) => {
    const c = s.chars.find((x) => x.id === id);
    return c && c.status !== 'dead' ? true : '需要该人物在世';
  };

  G.data.lawCategories = [
    {
      id: 'gov', name: '政体', icon: '🏛', desc: '新政权以何种形式存在？这将决定谁站在你身后。',
      options: {
        committee: { name: '临时革命委员会', default: true, cost: 0,
          perTurn: { legitimacy: -0.3 },
          desc: '起义后的临时权力机构。"临时"二字正在一点点侵蚀合法性。' },
        junta: { name: '灰烬军政府', cost: 12,
          req: (s) => (s.turn >= 5 ? true : '第 5 回合后可议'),
          mods: { troopPower: 0.2, influence: 2 }, perTurn: { discontent: 0.4 },
          onSign: { legitimacy: 8, fac: { military: 20, commons: -8, guild: -6, nobles: -10, church: -4 } },
          desc: '由起义军直接掌权。令行禁止，但枪口之下没有真正的安宁。' },
        republic: { name: '三墙议会', cost: 15, tech: 'assembly',
          mods: { influence: -1 }, perTurn: { hope: 0.4 },
          onSign: { legitimacy: 20, fac: { guild: 15, commons: 15, military: -10, nobles: -6 } },
          desc: '三环各区推选代表组成议会。人民第一次拥有了声音，但声音也意味着争吵。' },
        monarchy: { name: '君主立宪', cost: 15,
          req: (s) => {
            const c = s.chars.find((x) => x.id === 'adrian');
            if (!c || c.status === 'dead') return '需要末代王子艾德里安在世';
            return s.turn >= 5 ? true : '第 5 回合后可议';
          },
          mods: { goldMult: 0.15 },
          onSign: { legitimacy: 28, fac: { nobles: 30, church: 10, commons: -15, military: -20 }, freeChar: 'adrian',
            loyalty: { adrian: 30 } },
          desc: '扶持末代王子为虚位君主。旧秩序的象征能迅速安定人心，也可能让革命变成一场笑话。' },
        theocracy: { name: '墙心神权', cost: 15,
          req: (s) => (s.factions.church.approval >= 55 ? true : '需要守墙教团支持 ≥ 55'),
          mods: { researchMult: -0.3 }, perTurn: { hope: 0.4 },
          onSign: { legitimacy: 15, hope: 8, fac: { church: 30, guild: -10, commons: 5, military: -8 },
            flags: { truthBanned: true } },
          desc: '奉城墙为神，以教团为政。人心有所寄托，但「真相」分支将被禁止研究。' },
      },
    },
    {
      id: 'ration', name: '粮食分配', icon: '🍞', desc: '有限的粮食如何分到每张嘴里。',
      options: {
        equal: { name: '平均配给', default: true, cost: 0, desc: '人人等份。公平，但也没有激励。' },
        labor: { name: '按劳配给', cost: 5, mods: { laborMult: 0.1 }, perTurn: { discontent: 0.3, fac: { commons: -0.4 } },
          onSign: { fac: { guild: 6, commons: -6 } }, desc: '劳力效率 +10%。老弱病残的碗里会更空。' },
        war: { name: '战时口粮', cost: 6, mods: { consumption: -0.2 }, perTurn: { hope: -0.6, discontent: 0.4 },
          onSign: { fac: { military: 4, commons: -10 } }, desc: '粮食消耗 -20%。所有人都要勒紧裤腰带。' },
      },
    },
    {
      id: 'labor', name: '劳动制度', icon: '⚒', desc: '人民每天要为这座城市付出多少。',
      options: {
        standard: { name: '十小时工作日', default: true, cost: 0, desc: '王朝时代的旧规矩。' },
        extended: { name: '延长工时', cost: 5, mods: { laborMult: 0.2 }, perTurn: { discontent: 0.6, hope: -0.2 },
          onSign: { fac: { guild: 5, commons: -8 } }, desc: '劳力效率 +20%，不满持续上升。' },
        eight: { name: '八小时工作日', cost: 6, mods: { laborMult: -0.1 }, perTurn: { hope: 0.4 },
          onSign: { hope: 5, fac: { commons: 12, guild: -8 } }, desc: '革命的承诺。劳力效率 -10%。' },
      },
    },
    {
      id: 'nobles', name: '旧贵族处置', icon: '🏰', desc: '王冠遗族仍坐拥财富与人脉。',
      options: {
        pending: { name: '悬而未决', default: true, cost: 0, perTurn: { fac: { nobles: -0.3 } }, desc: '贵族们惶惶不可终日。' },
        amnesty: { name: '大赦遗族', cost: 6, mods: { goldMult: 0.1 },
          onSign: { fac: { nobles: 25, commons: -12, military: -10 }, legitimacy: 4 },
          desc: '既往不咎，换取他们的财富与管理经验。银币 +10%。' },
        purge: { name: '清算遗族', cost: 8,
          onSign: { gold: 150, fac: { nobles: -40, commons: 15, military: 10 }, hope: 4, legitimacy: -4, loyalty: { cassian: -40 } },
          perTurn: { fac: { nobles: -0.5 } },
          desc: '没收财产，审判罪行。立刻 +150 银币，但遗族将视你为死敌。' },
      },
    },
    {
      id: 'military', name: '兵役', icon: '🛡', desc: '谁来守墙？',
      options: {
        volunteer: { name: '志愿兵役', default: true, cost: 0, desc: '只有自愿者拿起武器。' },
        conscription: { name: '普遍征兵', cost: 6, mods: { recruit: 2 }, perTurn: { discontent: 0.4 },
          onSign: { troops: 6, fac: { military: 8, commons: -8 } }, desc: '立即 +6 兵力；每座兵营每回合额外 +2 兵力。' },
        militia: { name: '外环民兵', cost: 5, mods: { militia: 1 }, perTurn: { fac: { commons: 0.3 } },
          onSign: { fac: { commons: 6, military: -4 } }, desc: '外环城墙段每段获得 +3 民兵防御（不需兵力）。' },
      },
    },
    {
      id: 'faith', name: '信仰', icon: '🕯', desc: '城墙是神迹，还是别的什么？',
      options: {
        tolerance: { name: '信仰自由', default: true, cost: 0, desc: '信与不信，各随其便。' },
        privilege: { name: '教团特权', cost: 6, perTurn: { hope: 0.4, fac: { church: 0.5 } }, mods: { researchMult: -0.1 },
          onSign: { fac: { church: 18, guild: -4 } }, desc: '教团免税并参与教育。希望上升，研究 -10%。' },
        secular: { name: '世俗化', cost: 7, mods: { researchMult: 0.2 }, perTurn: { fac: { church: -0.6 } },
          onSign: { fac: { church: -25 }, loyalty: { elvin: 10, seraphina: -20 } }, desc: '政教分离，研究 +20%。教团将强烈反对。' },
      },
    },
    {
      id: 'refugee', name: '外环政策', icon: '🚪', desc: '外环——人类最外层的血肉。',
      options: {
        open: { name: '中墙开放', default: true, cost: 0, desc: '外环居民可自由进入中环。' },
        sealed: { name: '封锁中墙', cost: 5, mods: { swarmMiddle: -0.3 }, perTurn: { fac: { commons: -0.8 }, hope: -0.3 },
          onSign: { fac: { commons: -15, guild: 6, nobles: 6 } }, desc: '中墙段受到的虫潮强度 -30%。外环居民被视作弃子。' },
        fortify: { name: '外环优先', cost: 6, mods: { repairDiscount: 0.2 }, perTurn: { fac: { commons: 0.4 } },
          onSign: { fac: { commons: 10, nobles: -6 }, materials: -30 }, desc: '资源向外环倾斜：修墙费用 -20%。' },
      },
    },
  ];
})();
