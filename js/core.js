/* ============================================================
 * 核心：命名空间、工具函数、效果系统
 * 所有数据文件与引擎都挂在全局 G 上（普通 <script>，可直接双击 index.html 运行）
 * ============================================================ */
(function (root) {
  const G = (root.G = root.G || {});
  G.data = G.data || {};
  G.VERSION = '0.1.0';
  G.FINAL_TURN = 30; // 第一卷结束回合

  /* ---------- 工具 ---------- */
  const U = (G.util = {
    clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
    randInt: (a, b) => a + Math.floor(Math.random() * (b - a + 1)),
    pick: (arr) => arr[Math.floor(Math.random() * arr.length)],
    chance: (p) => Math.random() < p,
    shuffle(arr) {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
    comb(n, k) {
      let r = 1;
      for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
      return r;
    },
    /** 掷 n 个 d6，5、6 为成功；返回 P(成功数 >= k) */
    probAtLeast(n, k, p = 1 / 3) {
      if (k <= 0) return 1;
      if (n < k) return 0;
      let t = 0;
      for (let i = k; i <= n; i++) t += U.comb(n, i) * Math.pow(p, i) * Math.pow(1 - p, n - i);
      return t;
    },
    rollDice(n) {
      const rolls = [];
      let successes = 0;
      for (let i = 0; i < n; i++) {
        const r = U.randInt(1, 6);
        rolls.push(r);
        if (r >= 5) successes++;
      }
      return { rolls, successes };
    },
    fmt(v) {
      const r = Math.round(v * 10) / 10;
      return (r > 0 ? '+' : '') + r;
    },
    int: (v) => Math.round(v),
    uid: () => Math.random().toString(36).slice(2, 9),
  });

  /* ---------- 标签 ---------- */
  G.RES = {
    food: { name: '粮食', icon: '🌾' },
    materials: { name: '物资', icon: '🪨' },
    gold: { name: '银币', icon: '🪙' },
    research: { name: '学识', icon: '📜' },
    influence: { name: '政令', icon: '⚖️' },
    troops: { name: '兵力', icon: '⚔️' },
  };
  G.ATTR = {
    martial: { name: '武力', icon: '⚔' },
    intrigue: { name: '谋略', icon: '♟' },
    charisma: { name: '魅力', icon: '✦' },
    scholarship: { name: '博学', icon: '✎' },
  };
  G.RING_NAME = ['王都', '希娜内环', '罗塞中环', '玛利亚外环', '墙外'];
  G.WALL_NAME = ['', '希娜之墙(250km)', '罗塞之墙(380km)', '玛利亚之墙(480km)'];

  G.monthName = function (turn) {
    // 第 1 回合 = 新历 1 年 3 月（早春）
    const m = ((turn + 1) % 12) + 1;
    const y = Math.floor((turn + 1) / 12) + 1;
    const season = m <= 2 || m === 12 ? '冬' : m <= 5 ? '春' : m <= 8 ? '夏' : '秋';
    return { text: `新历 ${y} 年 ${m} 月`, season, month: m, year: y };
  };

  /* ---------- 日志 ---------- */
  G.log = function (text, type = 'info') {
    const s = G.state;
    if (!s) return;
    s.log.unshift({ turn: s.turn, text, type });
    if (s.log.length > 300) s.log.length = 300;
  };

  /* ---------- 效果系统 ----------
   * 效果对象示例：
   * { food:10, gold:-20, hope:5, discontent:-3, legitimacy:2, troops:-3,
   *   fac:{military:10}, loyalty:{rena:5}, pop:-4, threat:2,
   *   lore:'l1', flags:{x:true}, addChar:'oswin', removeChar:'adrian',
   *   task:'plague', event:'xxx', log:'文本', fn:'registeredFnName' }
   */
  G.fns = G.fns || {}; // 可序列化的命名函数（事件中引用）

  G.applyEffects = function (eff, source) {
    const s = G.state;
    if (!eff) return;
    if (Array.isArray(eff)) return eff.forEach((e) => G.applyEffects(e, source));
    ['food', 'materials', 'gold', 'influence'].forEach((k) => {
      if (eff[k]) s.res[k] = Math.max(0, s.res[k] + eff[k]);
    });
    if (eff.research) s.research.bank += eff.research;
    if (eff.hope) s.hope = U.clamp(s.hope + eff.hope, 0, 100);
    if (eff.discontent) s.discontent = U.clamp(s.discontent + eff.discontent, 0, 100);
    if (eff.legitimacy) s.legitimacy = U.clamp(s.legitimacy + eff.legitimacy, 0, 100);
    if (eff.troops) G.engine.changeTroops(eff.troops);
    if (eff.fac)
      for (const f in eff.fac) {
        if (s.factions[f]) s.factions[f].approval = U.clamp(s.factions[f].approval + eff.fac[f], 0, 100);
      }
    if (eff.loyalty)
      for (const c in eff.loyalty) {
        const ch = G.engine.char(c);
        if (ch) ch.loyalty = U.clamp(ch.loyalty + eff.loyalty[c], 0, 100);
      }
    if (eff.pop) G.engine.changePop(eff.pop, eff.popRing);
    if (eff.threat) s.swarm.threat = Math.max(0, s.swarm.threat + eff.threat);
    if (eff.flags) Object.assign(s.flags, eff.flags);
    if (eff.lore) G.engine.unlockLore(eff.lore);
    if (eff.addChar) G.engine.addChar(eff.addChar);
    if (eff.removeChar) G.engine.removeChar(eff.removeChar, eff.removeReason || '离开');
    if (eff.freeChar) {
      const ch = G.engine.char(eff.freeChar);
      if (ch) ch.status = 'ok';
    }
    if (eff.task) G.engine.addTask(eff.task, eff.taskParams);
    if (eff.event) s.eventQueue.push(eff.event);
    if (eff.site) G.engine.discoverSite(eff.site);
    if (eff.law) for (const cat in eff.law) s.laws[cat] = eff.law[cat];
    if (eff.promise) G.engine.addPromise(eff.promise);
    if (eff.wall) G.engine.damageWalls(eff.wall);
    if (eff.fn && G.fns[eff.fn]) G.fns[eff.fn](s, eff);
    if (eff.log) G.log(eff.log, eff.logType || 'info');
  };

  /** 把效果对象转成 HTML 标签串（用于选项提示） */
  G.describeEffects = function (eff) {
    if (!eff) return '';
    if (Array.isArray(eff)) return eff.map(G.describeEffects).join(' ');
    const out = [];
    const chip = (v, label, goodIfPositive = true) => {
      if (!v) return;
      const good = goodIfPositive ? v > 0 : v < 0;
      out.push(`<span class="chip ${good ? 'good' : 'bad'}">${U.fmt(v)} ${label}</span>`);
    };
    for (const k of ['food', 'materials', 'gold', 'research', 'influence', 'troops'])
      chip(eff[k], G.RES[k].icon + G.RES[k].name);
    chip(eff.hope, '希望');
    chip(eff.discontent, '不满', false);
    chip(eff.legitimacy, '合法性');
    chip(eff.pop, '人口(百)');
    chip(eff.threat, '虫群威胁', false);
    if (eff.fac)
      for (const f in eff.fac) chip(eff.fac[f], (G.data.factions[f] || {}).name + '支持');
    if (eff.loyalty)
      for (const c in eff.loyalty) {
        const d = G.data.characters[c];
        chip(eff.loyalty[c], (d ? d.name : c) + '忠诚');
      }
    if (eff.lore) out.push(`<span class="chip lore">解锁史卷</span>`);
    if (eff.addChar) out.push(`<span class="chip good">获得人物：${G.data.characters[eff.addChar].name}</span>`);
    if (eff.removeChar) out.push(`<span class="chip bad">失去人物：${G.data.characters[eff.removeChar].name}</span>`);
    if (eff.task) out.push(`<span class="chip warn">新事务：${G.data.tasks[eff.task].name}</span>`);
    if (eff.promise) out.push(`<span class="chip warn">承诺：${G.data.promises[eff.promise].name}</span>`);
    if (eff.hint) out.push(`<span class="chip hint">${eff.hint}</span>`);
    return out.join(' ');
  };
})(typeof window !== 'undefined' ? window : globalThis);
