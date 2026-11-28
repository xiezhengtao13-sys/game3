/* ============================================================
 * 引擎：状态、经济、城墙与虫潮、事务结算、事件、回合推进
 * 状态 G.state 必须是纯数据（可 JSON 序列化存档）
 * ============================================================ */
(function () {
  const U = G.util;
  const D = G.data;
  const E = (G.engine = {});
  const S = () => G.state;

  /* ======================= 新游戏 ======================= */
  E.newGame = function () {
    const s = {
      version: G.VERSION,
      turn: 1,
      res: { food: 200, materials: 110, gold: 140, influence: 8 },
      research: { current: null, bank: 0, progress: {}, done: [] },
      hope: 50, discontent: 30, legitimacy: 35,
      troopsPool: D.startGarrison.pool,
      recruitOn: true,
      districts: [], walls: {},
      factions: {}, chars: [],
      laws: {}, lawSignedTurn: 0,
      tasks: [], promises: [],
      lore: [], flags: {}, sites: {}, tileMods: {},
      swarm: { threat: 8, nextTide: 4, tide: null, tideCount: 0 },
      eventQueue: [], fired: {}, log: [], lastReport: null,
      gameOver: null, ended: false,
    };
    G.state = s;

    D.districts.forEach((d) => {
      s.districts.push({
        id: d.id, name: d.name, ring: d.ring, idx: d.idx, pop: d.pop, baseHousing: d.housing,
        slots: d.slots, fallen: !!d.fallen,
        isBastion: !!d.isBastion, bastionAngle: d.bastionAngle,
        hasGiantForest: !!d.hasGiantForest, aotName: d.aotName, areaNote: d.areaNote,
        buildings: d.buildings.map((t) => ({ type: t, left: 0 })),
      });
      if (d.ring >= 1) {
        let integrity = 100, garrison = 0;
        if (d.ring === 3) { integrity = D.outerWallStart[d.idx]; garrison = d.fallen ? 0 : D.startGarrison.outer; }
        s.walls[d.id] = { integrity, garrison };
      }
    });
    // 灰港后方的中墙段驻军
    const gp = E.district('greyport');
    s.walls[E.behind(gp).id].garrison = 4;

    for (const f in D.factions) s.factions[f] = { approval: D.factions[f].approval, power: 20 };
    D.startChars.forEach((id) => E.addChar(id, true));
    D.lawCategories.forEach((c) => {
      for (const o in c.options) if (c.options[o].default) s.laws[c.id] = o;
    });
    for (const id in D.sites) s.sites[id] = { known: !!D.sites[id].known, explored: false };

    E.syncBuildingTiles();
    E.scheduleTide();
    E.ensureTasks();
    E.updatePower();
    E.checkEvents();
    G.log('起义军攻占王城，临时革命委员会成立。', 'story');
    return s;
  };

  /** 从序章无缝继承存档进入正篇 */
  E.startFromPrologue = function (p) {
    const s = E.newGame();
    if (!p) return s;
    s.res.food = Math.max(150, 140 + Math.round((p.res.food || 0) * 1.2));
    s.res.materials = Math.max(90, 70 + Math.round((p.res.supplies || 0) * 1.3));
    s.res.gold = Math.max(100, 80 + Math.round((p.res.gold || 0) * 1.2));
    s.troopsPool = Math.max(6, Math.round((p.res.troops || 12) * 0.5));
    if (p.support) {
      for (const k in p.support) {
        if (s.factions[k]) {
          s.factions[k].approval = U.clamp(Math.round(p.support[k]), 15, 95);
        }
      }
    }
    s.hope = U.clamp(45 + Math.round((p.momentum || 60) - 50) * 0.3, 35, 75);
    s.legitimacy = U.clamp(30 + Math.round((p.momentum || 60) * 0.2), 25, 65);
    E.updatePower();
    G.log('你率领起义军自南部突出部一路北上，攻克王都，正式接掌三墙大权！', 'good');
    return s;
  };

  /* ======================= 查询 ======================= */
  E.district = (id) => S().districts.find((d) => d.id === id);
  E.districtAt = (ring, idx) => S().districts.find((d) => d.ring === ring && d.idx === idx);
  E.char = (id) => S().chars.find((c) => c.id === id);
  E.charStatus = (id) => {
    const c = E.char(id);
    return c ? c.status : 'none';
  };
  E.sectorSpan = (ring, idx) => {
    const n = D.ringCounts[ring];
    return [(idx * 360) / n, ((idx + 1) * 360) / n];
  };
  /** 某城区内侧（更靠近王城）对应的城区 */
  E.behind = function (d) {
    if (d.ring <= 1) return E.district('palace');
    const center = ((d.idx + 0.5) * 360) / D.ringCounts[d.ring];
    const j = Math.floor(center / (360 / D.ringCounts[d.ring - 1]));
    return E.districtAt(d.ring - 1, j);
  };
  E.housing = (d) => d.baseHousing + d.buildings.reduce((a, b) => a + (b.left === 0 ? D.buildings[b.type].housing || 0 : 0), 0);
  E.totalPop = () => S().districts.reduce((a, d) => a + (d.fallen ? 0 : d.pop), 0);
  E.totalTroops = () => S().troopsPool + Object.values(S().walls).reduce((a, w) => a + w.garrison, 0);
  E.countBuildings = (types, d) =>
    (d ? [d] : S().districts).reduce(
      (a, x) => a + (x.fallen ? 0 : x.buildings.filter((b) => b.left === 0 && types.includes(b.type)).length), 0);
  E.isWinter = () => [12, 1, 2].includes(G.monthName(S().turn).month);

  /* ======================= 修正值汇总 ======================= */
  E.getMods = function () {
    const s = S();
    const m = { foodMult: 0, materialsMult: 0, goldMult: 0, researchMult: 0, influence: 0, consumption: 0,
      troopPower: 0, towerDefense: 0, wallDefense: 0, repairBonus: 0, repairDiscount: 0, recruit: 0,
      laborMult: 0, militia: 0, swarmMiddle: 0, healFast: 0 };
    const add = (mods) => { if (mods) for (const k in mods) m[k] = (m[k] || 0) + mods[k]; };
    D.lawCategories.forEach((c) => add(c.options[s.laws[c.id]].mods));
    s.research.done.forEach((t) => add(D.techs[t].mods));
    const f = s.factions;
    if (f.military && f.military.approval >= 70) m.troopPower += 0.1; else if (f.military && f.military.approval <= 25) m.troopPower -= 0.15;
    if (f.garrison && f.garrison.approval >= 70) { m.wallDefense += 0.12; m.repairBonus += 5; } else if (f.garrison && f.garrison.approval <= 25) m.wallDefense -= 0.15;
    if (f.commons && f.commons.approval >= 70) m.laborMult += 0.1; else if (f.commons && f.commons.approval <= 25) m.laborMult -= 0.1;
    if (f.guild && f.guild.approval >= 70) m.materialsMult += 0.15; else if (f.guild && f.guild.approval <= 25) m.materialsMult -= 0.2;
    if (f.nobles && f.nobles.approval >= 70) m.goldMult += 0.2; else if (f.nobles && f.nobles.approval <= 25) m.goldMult -= 0.1;
    if (s.flags.garrisonAwakened) m.wallDefense += 0.15;
    return m;
  };

  /* ======================= 经济 ======================= */
  E.computeYields = function () {
    const s = S();
    const m = E.getMods();
    const winter = E.isWinter();
    const y = { food: 0, materials: 0, gold: 4, research: 0, influence: 2, hopeT: 0, discT: 0 };
    let need = 0;
    const active = [];
    s.districts.forEach((d) => {
      if (d.fallen) return;
      d.buildings.forEach((b) => {
        if (b.left > 0) return;
        const def = D.buildings[b.type];
        need += def.workers || 0;
        active.push({ b, def });
      });
    });
    const pop = E.totalPop();
    const staffing = need > 0 ? Math.min(1, pop / need) : 1;
    const eff = staffing * (1 + m.laborMult);
    active.forEach(({ b, def }) => {
      const tile = b.tileId != null && G.terrain && G.terrain.tiles ? G.terrain.tiles[b.tileId] : null;
      const syn = tile && G.terrain.evaluateSynergy ? G.terrain.evaluateSynergy(tile, b.type).bonus : {};
      const combined = Object.assign({}, def.yield || {});
      for (const sk in syn) {
        if (sk === 'food' || sk === 'materials' || sk === 'gold' || sk === 'research' || sk === 'influence') {
          combined[sk] = (combined[sk] || 0) + syn[sk] * 0.5;
        }
      }
      for (const k in combined) {
        let v = combined[k];
        if (k === 'influence') { y.influence += v; continue; }
        if (def === D.buildings.workshop && s.flags.strike) continue;
        v *= eff;
        if (k === 'food' && (def === D.buildings.farm)) {
          v *= 1 + m.foodMult;
          if (winter && (!tile || tile.subType !== 'frost_tuber')) v *= 0.7;
        }
        y[k] += v;
      }
    });
    y.materials *= 1 + m.materialsMult;
    y.gold *= 1 + m.goldMult;
    y.research *= Math.max(0.1, 1 + m.researchMult);
    y.influence += m.influence + Math.floor(s.legitimacy / 25);

    const troops = E.totalTroops();
    y.foodUse = pop * 1.0 * (1 + m.consumption) + troops * 0.5;
    y.goldUse = troops * 0.5;
    // 征兵
    const barracks = E.countBuildings(['barracks']);
    y.recruit = s.recruitOn ? barracks * (2 + m.recruit) : 0;
    y.recruitCost = y.recruit * 3;
    y.labor = { need, pop, staffing, eff };
    y.netFood = y.food - y.foodUse;
    y.netGold = y.gold - y.goldUse - y.recruitCost;
    return y;
  };

  /* ======================= 人口 / 兵力 ======================= */
  E.changePop = function (delta, ring) {
    const s = S();
    const live = s.districts.filter((d) => !d.fallen && (ring == null || d.ring === ring));
    if (!live.length) return;
    if (delta > 0) {
      let left = delta;
      while (left > 0) {
        const chunk = Math.min(1, left);
        live.sort((a, b) => (E.housing(b) - b.pop) - (E.housing(a) - a.pop));
        live[0].pop += chunk;
        left -= chunk;
      }
    } else {
      const total = live.reduce((a, d) => a + d.pop, 0) || 1;
      live.forEach((d) => (d.pop = Math.max(0, d.pop + (delta * d.pop) / total)));
    }
  };

  E.changeTroops = function (delta) {
    const s = S();
    if (delta >= 0) { s.troopsPool += delta; return; }
    let left = -delta;
    const take = Math.min(s.troopsPool, left);
    s.troopsPool -= take;
    left -= take;
    while (left > 0) {
      const ws = Object.values(s.walls).filter((w) => w.garrison > 0).sort((a, b) => b.garrison - a.garrison);
      if (!ws.length) break;
      ws[0].garrison--;
      left--;
    }
  };

  E.setGarrison = function (districtId, delta) {
    const s = S();
    const w = s.walls[districtId];
    const d = E.district(districtId);
    if (!w || d.fallen) return false;
    if (delta > 0) {
      const n = Math.min(delta, s.troopsPool);
      s.troopsPool -= n; w.garrison += n;
    } else {
      const n = Math.min(-delta, w.garrison);
      w.garrison -= n; s.troopsPool += n;
    }
    return true;
  };

  /* ======================= 城墙 ======================= */
  E.repairCost = () => Math.round(20 * (1 - Math.min(0.6, E.getMods().repairDiscount)));
  E.repairAmount = () => 25 + E.getMods().repairBonus;
  E.repair = function (districtId) {
    const s = S();
    const w = s.walls[districtId];
    const d = E.district(districtId);
    const cost = E.repairCost();
    if (!w || d.fallen || w.integrity >= 100 || s.res.materials < cost) return false;
    s.res.materials -= cost;
    w.integrity = Math.min(100, w.integrity + E.repairAmount());
    return true;
  };

  E.defense = function (d) {
    const s = S();
    const m = E.getMods();
    if (d.ring === 0) return { total: 10 + s.troopsPool * (1 + m.troopPower), parts: [] };
    const w = s.walls[d.id];
    const towers = E.countBuildings(['tower'], d);
    const watch = E.countBuildings(['watchtower'], d);
    const beacon = E.countBuildings(['beacon'], d);
    const parts = [
      ['城墙', w.integrity / 10],
      ['守军', w.garrison * (1 + m.troopPower)],
      ['弩炮塔', towers * (6 + m.towerDefense)],
      ['瞭望塔', watch * 1],
      ['母息塔', beacon * 15],
    ];
    if (m.militia && d.ring === 3) parts.push(['民兵', 3]);
    let total = parts.reduce((a, p) => a + p[1], 0);
    if (m.wallDefense) { parts.push(['火油', total * m.wallDefense]); total *= 1 + m.wallDefense; }
    return { total, parts: parts.filter((p) => p[1] > 0) };
  };

  E.damageWalls = function (amount) {
    Object.entries(S().walls).forEach(([id, w]) => {
      const d = E.district(id);
      if (d.ring === 3 && !d.fallen) w.integrity = U.clamp(w.integrity - amount, 1, 100);
    });
  };

  /* ======================= 虫潮 ======================= */
  E.tideBaseStrength = (turn) => 8 + turn * 1.0 + S().swarm.threat * 0.25;

  E.scheduleTide = function () {
    const sw = S().swarm;
    const interval = sw.tideCount === 0 ? 4 : U.randInt(3, 4);
    sw.nextTide = interval;
    const turnOfTide = S().turn + interval;
    const n = sw.tideCount < 2 ? 1 : sw.tideCount < 5 ? 2 : 3;
    const dirs = U.shuffle([0, 1, 2, 3, 4, 5, 6, 7]).slice(0, n);
    const base = E.tideBaseStrength(turnOfTide);
    sw.tide = {
      turn: turnOfTide,
      targets: dirs.map((i) => ({ dir: i, strength: Math.round(base * (0.85 + Math.random() * 0.3)) })),
      revealed: false,
    };
    E.updateTideReveal();
  };

  /** 瞭望塔可以提前看到对应方向 */
  E.updateTideReveal = function () {
    const t = S().swarm.tide;
    if (!t) return;
    t.targets.forEach((tg) => {
      const d = E.districtAt(3, tg.dir);
      if (!d.fallen && E.countBuildings(['watchtower'], d) > 0) tg.seen = true;
      if (t.revealed) tg.seen = true;
    });
  };

  E.resolveTide = function (report) {
    const s = S();
    const t = s.swarm.tide;
    const m = E.getMods();
    const results = [];
    let anyFell = false;
    if (s.flags.ritual) {
      E.changePop(-3);
      results.push({ text: s.flags.ritualSecret ? '虫潮前夜，又有三百人「应征守墙」，再也没有回来。' : '三百名抽中签的市民被送入墙心。', type: 'bad' });
    }
    t.targets.forEach((tg) => {
      let d = E.districtAt(3, tg.dir);
      while (d.fallen && d.ring > 0) d = E.behind(d);
      let str = tg.strength;
      if (s.flags.ritual) str *= 0.6;
      if (d.ring === 2 && m.swarmMiddle) str *= 1 + m.swarmMiddle;
      if (E.countBuildings(['beacon'], d)) str *= 0.5;
      str = Math.round(str);
      const def = E.defense(d).total;
      const r = { dir: tg.dir, district: d.name, ring: d.ring, str, def: Math.round(def) };
      if (d.ring === 0) {
        if (str > def) { s.gameOver = { reason: 'palace' }; r.outcome = 'fell'; }
        else r.outcome = 'held';
        results.push(r);
        return;
      }
      const w = s.walls[d.id];
      if (def >= str) {
        w.integrity = Math.max(1, w.integrity - str * 0.35);
        const loss = Math.min(w.garrison, Math.round(str * 0.06));
        w.garrison -= loss;
        r.outcome = 'held'; r.loss = loss;
      } else {
        const diff = str - def;
        w.integrity -= 25 + diff * 2.5;
        const loss = Math.min(w.garrison, Math.round(str * 0.1 + diff * 0.4));
        w.garrison -= loss;
        const popLoss = Math.min(d.pop, diff * 0.4);
        d.pop -= popLoss;
        r.loss = loss; r.popLoss = Math.round(popLoss * 10) / 10;
        if (w.integrity <= 0) {
          w.integrity = 0;
          d.fallen = true;
          s.troopsPool += Math.floor(w.garrison / 2);
          w.garrison = 0;
          const flee = d.pop / 2;
          E.behind(d).pop += flee;
          d.pop = 0;
          d.buildings = [];
          r.outcome = 'fell';
          anyFell = true;
          G.applyEffects({ hope: -10, legitimacy: -5, fac: { commons: -8, military: -5 } });
        } else {
          r.outcome = 'breach';
          G.applyEffects({ hope: -3, discontent: 3 });
        }
      }
      results.push(r);
    });
    if (!anyFell && results.every((r) => r.outcome === 'held')) G.applyEffects({ hope: 3, fac: { military: 2 } });
    s.flags.tideSurvived = true;
    s.swarm.tideCount++;
    report.tide = results;
    results.forEach((r) => {
      if (r.text) return G.log(r.text, 'bad');
      const label = { held: '守住了', breach: '城墙被突破', fell: '陷落了' }[r.outcome];
      G.log(`虫潮冲击${r.district}（强度 ${r.str} / 防御 ${r.def}）：${label}`, r.outcome === 'held' ? 'good' : 'bad');
    });
    E.scheduleTide();
  };

  E.swarmTick = function (report) {
    const s = S();
    const sw = s.swarm;
    const fallenOuter = s.districts.filter((d) => d.ring === 3 && d.fallen).length;
    sw.threat += 0.5 + (s.flags.nestBurned ? Math.max(0, fallenOuter - 1) : fallenOuter) * 1.0;
    sw.nextTide--;
    if (sw.nextTide <= 0) {
      E.resolveTide(report);
    } else {
      // 小规模骚扰 + 母息衰退
      const live = s.districts.filter((d) => d.ring === 3 && !d.fallen);
      U.shuffle(live).slice(0, 2).forEach((d) => {
        const w = s.walls[d.id];
        const dmg = Math.max(0, U.randInt(1, 5) - E.countBuildings(['tower'], d));
        w.integrity = Math.max(1, w.integrity - dmg);
      });
      live.forEach((d) => {
        if (!E.countBuildings(['beacon'], d)) s.walls[d.id].integrity = Math.max(1, s.walls[d.id].integrity - 0.4);
      });
    }
    E.updateTideReveal();
  };

  /* ======================= 建造与网格地块绑定 ======================= */
  E.buildingAtTile = function (tileId) {
    if (tileId == null) return null;
    const s = S();
    for (let di = 0; di < s.districts.length; di++) {
      const d = s.districts[di];
      if (d.fallen) continue;
      for (let bi = 0; bi < d.buildings.length; bi++) {
        if (d.buildings[bi].tileId === tileId) {
          return { district: d, building: d.buildings[bi], index: bi };
        }
      }
    }
    return null;
  };

  E.pickTileForBuilding = function (d, type, preferredTileId) {
    const def = D.buildings[type];
    if (!def || def.onWall || !G.terrain) return null;
    G.terrain.ensure();
    const tiles = G.terrain.tiles;
    if (preferredTileId != null && tiles[preferredTileId] && !E.buildingAtTile(preferredTileId)) {
      const pt = tiles[preferredTileId];
      if (!def.terrain || def.terrain.includes(pt.type)) return preferredTileId;
    }
    const owned = G.terrain.tilesOf(d.id);
    const center = G.terrain.districtCenter(d.id);
    const candidates = owned.filter((t) => !E.buildingAtTile(t.id) && (!def.terrain || def.terrain.includes(t.type)));
    if (candidates.length) {
      candidates.sort((a, b) => Math.hypot(a.x - center.x, a.z - center.z) - Math.hypot(b.x - center.x, b.z - center.z));
      return candidates[0].id;
    }
    const fallback = owned.filter((t) => !E.buildingAtTile(t.id) && D.terrainTypes[t.type] && D.terrainTypes[t.type].buildable);
    if (fallback.length) {
      fallback.sort((a, b) => Math.hypot(a.x - center.x, a.z - center.z) - Math.hypot(b.x - center.x, b.z - center.z));
      return fallback[0].id;
    }
    return owned[0] ? owned[0].id : null;
  };

  E.syncBuildingTiles = function () {
    if (!G.terrain) return;
    G.terrain.ensure();
    const s = S();
    if (!s || !s.districts) return;
    if (!s.tileMods) s.tileMods = {};

    // 同步玩家对地块的改造（如森林采伐变草原、草原开垦变农田、遗迹已发掘标记）
    for (const tid in s.tileMods) {
      const mod = s.tileMods[tid];
      const tile = G.terrain.tiles[tid];
      if (!tile || !mod) continue;
      if (mod.type && mod.type !== tile.type) {
        tile.type = mod.type;
        tile.forceSub = mod.subType || null;
        G.terrain.assignTileProfile(tile, tile.placeName);
      }
      if (mod.done) {
        tile.actionDone = true;
      }
    }

    const used = new Set();
    s.districts.forEach((d) => {
      if (d.fallen) return;
      d.buildings.forEach((b) => {
        const def = D.buildings[b.type];
        if (!def || def.onWall) {
          b.tileId = null;
          return;
        }
        if (
          b.tileId != null &&
          G.terrain.tiles[b.tileId] &&
          G.terrain.tiles[b.tileId].owner === d.id &&
          !used.has(b.tileId)
        ) {
          used.add(b.tileId);
          return;
        }
        b.tileId = null;
        const picked = E.pickTileForBuilding(d, b.type, null);
        if (picked != null) {
          b.tileId = picked;
          used.add(picked);
        }
      });
    });
  };

  /** 检查并执行网格地块专属探索/改造指令 */
  E.canTileAction = function (tileId) {
    if (!G.terrain) return '地形未就绪';
    G.terrain.ensure();
    const tile = G.terrain.tiles[tileId];
    if (!tile || !tile.action) return '该地块无专属指令';
    const s = S();
    if (!s.tileMods) s.tileMods = {};
    if (tile.actionDone || (s.tileMods[tileId] && s.tileMods[tileId].done)) return '该地块指令已执行完毕';
    const d = E.district(tile.owner);
    if (d && d.fallen) return '所在区域已沦陷';
    const cost = tile.action.cost || {};
    for (const k in cost) {
      if ((s.res[k] || 0) < cost[k]) return `${G.RES[k] ? G.RES[k].name : k}不足（需 ${cost[k]}）`;
    }
    return true;
  };

  E.executeTileAction = function (tileId) {
    const chk = E.canTileAction(tileId);
    if (chk !== true) return false;
    const s = S();
    const tile = G.terrain.tiles[tileId];
    const act = tile.action;
    const cost = act.cost || {};
    for (const k in cost) s.res[k] -= cost[k];

    const rw = act.reward || {};
    const gains = [];
    for (const k in rw) {
      const val = rw[k];
      if (!val) continue;
      if (s.res[k] != null) {
        s.res[k] += val;
        gains.push(`+${val} ${G.RES[k] ? G.RES[k].name : k}`);
      } else if (k === 'research') {
        s.research.bank = (s.research.bank || 0) + val;
        gains.push(`+${val} 科研进度`);
      } else if (k === 'troops') {
        E.changeTroops(val);
        gains.push(`+${val} 预备兵力`);
      } else if (k === 'hope') {
        s.hope = U.clamp(s.hope + val, 0, 100);
        gains.push(`希望 +${val}`);
      } else if (k === 'discontent') {
        s.discontent = U.clamp(s.discontent + val, 0, 100);
        gains.push(`不满 ${val}`);
      }
    }

    if (!s.tileMods) s.tileMods = {};
    if (act.transformTo) {
      tile.type = act.transformTo;
      tile.forceSub = act.transformSub || null;
      G.terrain.assignTileProfile(tile, tile.placeName);
      tile.actionDone = true;
      s.tileMods[tileId] = { done: true, type: tile.type, subType: tile.subType };
    } else {
      tile.actionDone = true;
      s.tileMods[tileId] = { done: true };
    }

    G.log(`【地块指令】在「${tile.title}」执行了「${act.name}」（${gains.join('，')}）。`, 'good');
    return true;
  };

  E.canBuild = function (d, type, tileId) {
    const s = S();
    const def = D.buildings[type];
    if (!def || def.buildable === false) return '不可建造';
    if (!d || d.fallen) return '该区域已沦陷';
    if (!def.rings.includes(d.ring)) return `只能建于${def.rings.map((r) => G.RING_NAME[r]).join('/')}`;
    if (def.tech && !s.research.done.includes(def.tech)) return `需要科技「${D.techs[def.tech].name}」`;
    if (d.buildings.length >= d.slots) return '该辖区建筑槽位已满';
    if (tileId != null && !def.onWall && G.terrain) {
      G.terrain.ensure();
      const tile = G.terrain.tiles[tileId];
      if (!tile) return '无效地块';
      if (E.buildingAtTile(tileId)) return '该网格地块已有建筑';
      const tDef = D.terrainTypes[tile.type];
      if (tDef && !tDef.buildable && (!def.terrain || !def.terrain.includes(tile.type))) {
        return `${tDef.name}地形无法直接建造`;
      }
      if (def.terrain && !def.terrain.includes(tile.type)) {
        return `需在【${def.terrain.map((t) => D.terrainTypes[t].name).join(' / ')}】地块建造`;
      }
    }
    for (const k in def.cost) if (s.res[k] < def.cost[k]) return `${G.RES[k].name}不足`;
    return true;
  };

  E.build = function (districtId, type, tileId) {
    let d = E.district(districtId);
    if (tileId != null && G.terrain) {
      G.terrain.ensure();
      const tile = G.terrain.tiles[tileId];
      if (tile && (!d || tile.owner !== d.id)) {
        d = E.district(tile.owner) || d;
      }
    }
    if (E.canBuild(d, type, tileId) !== true) return false;
    const def = D.buildings[type];
    for (const k in def.cost) S().res[k] -= def.cost[k];
    const assignedTile = def.onWall ? null : E.pickTileForBuilding(d, type, tileId);
    d.buildings.push({ type, left: def.time, tileId: assignedTile });
    return true;
  };

  E.demolish = function (districtId, i) {
    const d = E.district(districtId);
    const b = d && d.buildings[i];
    if (!b || D.buildings[b.type].buildable === false) return false;
    d.buildings.splice(i, 1);
    return true;
  };

  /* ======================= 科技 ======================= */
  E.techState = function (id) {
    const s = S();
    const t = D.techs[id];
    if (s.research.done.includes(id)) return 'done';
    if (t.branch === 'truth' && s.flags.truthBanned) return '神权政体禁止';
    for (const r of t.req) if (!s.research.done.includes(r)) return `需要「${D.techs[r].name}」`;
    if (t.needFlag && !s.flags[t.needFlag]) return '需要虫甲样本';
    return true;
  };
  E.setResearch = function (id) {
    if (E.techState(id) !== true) return false;
    S().research.current = id;
    return true;
  };
  E.researchTick = function (amount, report) {
    const s = S();
    const r = s.research;
    let pts = amount + r.bank;
    r.bank = 0;
    if (!r.current) { r.bank = pts; return; }
    const id = r.current;
    r.progress[id] = (r.progress[id] || 0) + pts;
    const cost = D.techs[id].cost;
    if (r.progress[id] >= cost) {
      r.bank = r.progress[id] - cost;
      r.done.push(id);
      r.current = null;
      const t = D.techs[id];
      G.log(`研究完成：${t.name}`, 'good');
      report.techs.push(id);
      if (t.onDone) G.applyEffects(t.onDone);
      if (t.lore) E.unlockLore(t.lore);
    }
  };

  /* ======================= 史卷 ======================= */
  E.unlockLore = function (id) {
    const s = S();
    if (s.lore.includes(id)) return;
    s.lore.push(id);
    s.newLore = (s.newLore || []).concat(id);
    G.log(`史卷解锁：《${D.lore[id].title}》`, 'lore');
  };

  /* ======================= 人物 ======================= */
  E.addChar = function (id, initial) {
    const s = S();
    if (E.char(id)) return;
    const d = D.characters[id];
    s.chars.push({
      id, name: d.name, faction: d.faction, martial: d.martial, intrigue: d.intrigue,
      charisma: d.charisma, scholarship: d.scholarship, loyalty: d.loyalty,
      status: d.startStatus || 'ok', injured: 0,
    });
    if (!initial) G.log(`${d.name}加入了议事厅。`, 'good');
  };
  E.removeChar = function (id, reason) {
    const c = E.char(id);
    if (!c) return;
    c.status = 'dead';
    c.reason = reason;
    S().tasks.forEach((t) => (t.assigned = t.assigned.map((x) => (x === id ? null : x))));
    G.log(`${c.name}${reason}。`, 'bad');
  };
  E.charAvailable = (c) => c.status === 'ok' && c.injured <= 0;

  /* ======================= 事务 ======================= */
  E.addTask = function (tpl, params) {
    const s = S();
    const def = D.tasks[tpl];
    if (def.once && s.tasks.some((t) => t.tpl === tpl)) return;
    s.tasks.push({
      uid: U.uid(), tpl, params: params || {}, assigned: def.slots.map(() => null),
      deadline: def.deadline ? s.turn + def.deadline : null,
    });
  };
  E.ensureTasks = function () {
    const s = S();
    for (const id in D.tasks) {
      const def = D.tasks[id];
      const has = s.tasks.some((t) => t.tpl === id);
      const avail = def.permanent || (def.available && def.available(s));
      if (avail && !has && (def.permanent || def.available)) {
        E.addTask(id);
      }
      if (has && def.available && !def.available(s)) s.tasks = s.tasks.filter((t) => t.tpl !== id || t.deadline);
    }
    // 参数默认值
    s.tasks.forEach((t) => {
      const def = D.tasks[t.tpl];
      if (def.param === 'faction' && !t.params.faction) t.params.faction = 'nobles';
      if (def.param === 'site') {
        const opts = E.expeditionSites();
        if (!opts.includes(t.params.site)) t.params.site = opts[0] || null;
      }
      if (def.param === 'fallen') {
        const f = s.districts.filter((d) => d.fallen && d.ring === 3);
        if (!f.find((d) => d.id === t.params.fallen)) t.params.fallen = f[0] ? f[0].id : null;
      }
    });
  };
  E.expeditionSites = () => Object.keys(D.sites).filter((id) => S().sites[id].known && !S().sites[id].explored);

  /** 计算事务当前的骰子数 / 需求 / 成功率 */
  E.taskOdds = function (inst) {
    const s = S();
    const def = D.tasks[inst.tpl];
    const chars = inst.assigned.map((id) => (id ? E.char(id) : null));
    let dice = 0;
    def.slots.forEach((sl, i) => { if (chars[i]) dice += chars[i][sl.attr]; });
    if (chars.some((c) => c) && def.bonusDice) dice += def.bonusDice(s, inst, chars);
    const need = def.needFn ? def.needFn(s, inst) : def.need;
    const troops = def.troopsFn ? def.troopsFn(s, inst) : def.troops || 0;
    const ready = !!chars[0];
    let blocked = null;
    if (def.param === 'site' && !inst.params.site) blocked = '没有可远征的遗址';
    if (def.param === 'fallen' && !inst.params.fallen) blocked = '没有陷落的城区';
    return { dice, need, troops, ready, blocked, p: U.probAtLeast(dice, need) };
  };

  E.assign = function (uid, slot, charId) {
    const s = S();
    if (charId) s.tasks.forEach((t) => (t.assigned = t.assigned.map((x) => (x === charId ? null : x))));
    const t = s.tasks.find((x) => x.uid === uid);
    if (t) t.assigned[slot] = charId || null;
  };

  E.resolveTasks = function (report) {
    const s = S();
    const m = E.getMods();
    const keep = [];
    s.tasks.forEach((inst) => {
      const def = D.tasks[inst.tpl];
      const odds = E.taskOdds(inst);
      if (odds.ready && !odds.blocked) {
        const chars = inst.assigned.map((id) => (id ? E.char(id) : null)).filter(Boolean);
        const entry = { name: def.name, icon: def.icon, chars: chars.map((c) => c.name), need: odds.need, dice: odds.dice };
        if (odds.troops > s.troopsPool) {
          entry.success = false; entry.note = `预备队不足 ${odds.troops} 兵力，行动取消`;
          entry.rolls = [];
          report.tasks.push(entry);
          inst.assigned = inst.assigned.map(() => null);
          keep.push(inst);
          return;
        }
        const roll = U.rollDice(odds.dice);
        const ok = roll.successes >= odds.need;
        entry.rolls = roll.rolls; entry.successes = roll.successes; entry.success = ok;
        const eff = ok ? (def.success ? def.success(s, roll, inst) : {}) : (def.fail ? def.fail(s, roll, inst) : {});
        G.applyEffects(eff);
        entry.effects = G.describeEffects(eff);
        chars.forEach((c) => {
          if (ok) c.loyalty = U.clamp(c.loyalty + 2, 0, 100);
          else if (def.risk && U.chance(def.risk)) {
            if (def.deathRisk && U.chance(def.deathRisk / def.risk)) {
              E.removeChar(c.id, '殉职');
              entry.note = (entry.note || '') + ` ${c.name}殉职。`;
            } else {
              c.injured = m.healFast ? 1 : 2;
              entry.note = (entry.note || '') + ` ${c.name}受伤。`;
            }
          }
        });
        report.tasks.push(entry);
        G.log(`${def.name}：${ok ? '成功' : '失败'}（${roll.successes}/${odds.need}）`, ok ? 'good' : 'bad');
        inst.assigned = inst.assigned.map(() => null);
        if (ok && (def.once || def.deadline)) return; // 完成，移除
        if (!ok && inst.deadline && s.turn >= inst.deadline) {
          G.applyEffects(def.expire);
          report.tasks.push({ name: def.name, icon: def.icon, expired: true, effects: G.describeEffects(def.expire), chars: [] });
          return;
        }
        keep.push(inst);
      } else if (inst.deadline && s.turn >= inst.deadline) {
        G.applyEffects(def.expire);
        report.tasks.push({ name: def.name, icon: def.icon, expired: true, effects: G.describeEffects(def.expire), chars: [] });
      } else {
        inst.assigned = inst.assigned.map(() => null);
        keep.push(inst);
      }
    });
    s.tasks = keep;
  };

  /* ======================= 承诺 ======================= */
  E.addPromise = function (id) {
    const s = S();
    if (s.promises.some((p) => p.id === id)) return;
    s.promises.push({ id, deadline: s.turn + D.promises[id].turns });
  };
  E.checkPromises = function (report) {
    const s = S();
    s.promises = s.promises.filter((p) => {
      const def = D.promises[p.id];
      if (def.check(s)) {
        G.applyEffects(def.reward);
        G.log(`承诺兑现：${def.name}`, 'good');
        report.promises.push({ name: def.name, ok: true, effects: G.describeEffects(def.reward) });
        return false;
      }
      if (s.turn >= p.deadline) {
        G.applyEffects(def.penalty);
        G.log(`承诺落空：${def.name}`, 'bad');
        report.promises.push({ name: def.name, ok: false, effects: G.describeEffects(def.penalty) });
        return false;
      }
      return true;
    });
  };

  /* ======================= 法典 ======================= */
  E.lawOption = (cat, opt) => D.lawCategories.find((c) => c.id === cat).options[opt];
  E.lawCost = function (cat, opt) {
    const o = E.lawOption(cat, opt);
    let c = o.cost;
    if (cat === 'gov' && S().laws.gov !== 'committee') c += 10;
    return c;
  };
  E.canSign = function (cat, opt) {
    const s = S();
    const o = E.lawOption(cat, opt);
    if (s.laws[cat] === opt) return '已生效';
    if (s.lawSignedTurn === s.turn) return '本回合已签署过法令';
    if (o.default && cat === 'gov') return '无法回到临时委员会';
    if (o.tech && !s.research.done.includes(o.tech)) return `需要科技「${D.techs[o.tech].name}」`;
    if (o.req) { const r = o.req(s); if (r !== true) return r; }
    if (s.res.influence < E.lawCost(cat, opt)) return '政令不足';
    return true;
  };
  E.sign = function (cat, opt) {
    const s = S();
    if (E.canSign(cat, opt) !== true) return false;
    const o = E.lawOption(cat, opt);
    s.res.influence -= E.lawCost(cat, opt);
    if (cat === 'gov' && s.laws.gov !== 'committee') G.applyEffects({ legitimacy: -10 });
    s.laws[cat] = opt;
    s.lawSignedTurn = s.turn;
    G.applyEffects(o.onSign);
    G.log(`签署法令：${o.name}`, 'law');
    return true;
  };

  /* ======================= 派系 ======================= */
  E.updatePower = function () {
    const s = S();
    const raw = {
      military: 10 + E.totalTroops() * 0.4 + (s.laws.gov === 'junta' ? 15 : 0),
      garrison: 8 + Object.values(s.walls).reduce((a, w) => a + w.garrison, 0) * 0.6 + E.countBuildings(['tower', 'watchtower']) * 3 + (s.flags.garrisonAutonomy ? 8 : 0),
      commons: 10 + s.districts.filter((d) => d.ring === 3).reduce((a, d) => a + d.pop, 0) * 0.3 + s.discontent * 0.1 + (s.laws.gov === 'republic' ? 10 : 0),
      guild: 10 + E.countBuildings(['workshop', 'market']) * 4 + (s.laws.gov === 'republic' ? 8 : 0),
      church: 8 + E.countBuildings(['shrine']) * 4 + E.countBuildings(['cathedral']) * 6 + (s.laws.gov === 'theocracy' ? 20 : 0) + (s.laws.faith === 'privilege' ? 6 : 0),
      nobles: 4 + E.countBuildings(['manor']) * 5 + (s.laws.nobles === 'amnesty' ? 8 : s.laws.nobles === 'purge' ? -4 : 0) + (s.laws.gov === 'monarchy' ? 18 : 0),
    };
    const tot = Object.values(raw).reduce((a, b) => a + Math.max(1, b), 0);
    for (const f in raw) if (s.factions[f]) s.factions[f].power = Math.round((Math.max(1, raw[f]) / tot) * 100);
  };

  /* ======================= 每回合社会结算 ======================= */
  E.societyTick = function (y, report) {
    const s = S();
    // 法律 / 建筑的每回合效果
    D.lawCategories.forEach((c) => G.applyEffects(c.options[s.laws[c.id]].perTurn));
    s.districts.forEach((d) => {
      if (d.fallen) return;
      d.buildings.forEach((b) => { if (b.left === 0) G.applyEffects(D.buildings[b.type].perTurn); });
    });
    // 拥挤
    const crowded = s.districts.filter((d) => !d.fallen && d.pop > E.housing(d) + 0.5).length;
    if (crowded) G.applyEffects({ discontent: crowded * 0.4, fac: { commons: -0.2 * crowded } });
    // 失业
    const idle = y.labor.pop - y.labor.need;
    if (idle > y.labor.pop * 0.25) G.applyEffects({ discontent: 0.5 });
    // 希望与不满的相互作用
    if (s.hope < 30) G.applyEffects({ discontent: 0.6 });
    if (s.hope > 65) G.applyEffects({ discontent: -0.5, legitimacy: 0.3 });
    if (s.discontent > 60) G.applyEffects({ legitimacy: -0.4 });
    // 派系状态
    const f = s.factions;
    const troops = E.totalTroops();
    G.applyEffects({ fac: { military: troops >= 45 ? 0.3 : troops < 30 ? -0.5 : 0 } });
    const fallenOuter = s.districts.filter((d) => d.ring === 3 && d.fallen).length;
    G.applyEffects({ fac: { commons: -0.3 * fallenOuter } });
    if (f.church.approval >= 70) G.applyEffects({ hope: 0.4 });
    if (f.church.approval <= 25) G.applyEffects({ hope: -0.4 });
    // 缓慢回归
    for (const k in f) f[k].approval += (50 - f[k].approval) * 0.015;
    // 人物
    s.chars.forEach((c) => {
      if (c.injured > 0) c.injured--;
      if (c.faction && c.status !== 'dead') c.loyalty = U.clamp(c.loyalty + (f[c.faction].approval - c.loyalty) * 0.04, 0, 100);
    });
    E.updatePower();
  };

  /* ======================= 事件触发 ======================= */
  E.checkEvents = function () {
    const s = S();
    let randomCount = 0;
    D.events.forEach((ev) => {
      const once = ev.once !== false;
      if (once && s.fired[ev.id]) return;
      if (!once && s.fired[ev.id] && s.turn - s.fired[ev.id] < (ev.cooldown || 3)) return;
      if (s.eventQueue.includes(ev.id)) return;
      if (ev.turn != null) {
        if (ev.turn !== s.turn) return;
        if (ev.cond && !ev.cond(s)) return;
      } else {
        if (!ev.cond || !ev.cond(s)) return;
        if (ev.minTurn && s.turn < ev.minTurn) return;
        if (ev.chance != null) {
          if (randomCount >= 2 || !U.chance(ev.chance)) return;
          randomCount++;
        }
      }
      s.eventQueue.push(ev.id);
      s.fired[ev.id] = s.turn;
    });
  };
  E.eventDef = (id) => D.events.find((e) => e.id === id);
  E.optionAllowed = (opt) => (opt.req ? opt.req(S()) : true);
  E.chooseOption = function (evId, i) {
    const s = S();
    const ev = E.eventDef(evId);
    const opt = ev.options[i];
    if (E.optionAllowed(opt) !== true) return false;
    s.eventQueue = s.eventQueue.filter((x) => x !== evId);
    const eff = typeof opt.effects === 'function' ? opt.effects(s) : opt.effects;
    G.applyEffects(eff);
    G.log(`【${ev.title}】${opt.text}`, 'event');
    E.ensureTasks();
    return true;
  };

  /* ======================= 命名函数（事件 / 事务引用） ======================= */
  G.fns.scoutSuccess = function (s) {
    s.swarm.tide.revealed = true;
    E.updateTideReveal();
    const t = s.swarm.tide;
    G.log(`侦察报告：${t.turn - s.turn} 回合后，虫潮将从 ${t.targets.map((x) => E.districtAt(3, x.dir).name + '方向').join('、')} 来袭。`, 'good');
    const unknown = Object.keys(D.sites).filter((id) => !s.sites[id].known);
    if (unknown.length && U.chance(0.6)) E.discoverSite(U.pick(unknown));
  };
  E.discoverSite = function (id) {
    const s = S();
    if (s.sites[id].known) return;
    s.sites[id].known = true;
    G.log(`发现墙外遗址：${D.sites[id].name}`, 'good');
  };
  G.fns.siteExplored = function (s, eff) {
    if (!D.sites[eff.site].repeat) s.sites[eff.site].explored = true;
  };
  G.fns.recapture = function (s, eff) {
    const d = E.district(eff.district);
    if (!d) return;
    d.fallen = false;
    d.pop = 2;
    s.walls[d.id].integrity = 30;
    s.walls[d.id].garrison = 0;
    s.swarm.threat = Math.max(0, s.swarm.threat - 5);
    E.syncBuildingTiles();
    G.applyEffects({ hope: 10, legitimacy: 6, fac: { commons: 10, military: 6 } });
    G.log(`${d.name}被收复了！残破的城墙上重新升起了旗帜。`, 'good');
  };
  G.fns.princeEscape = function (s) {
    E.removeChar('adrian', '被遗族劫走');
    G.applyEffects({ legitimacy: -8, fac: { nobles: 10, military: -6 }, flags: { princeEscaped: true } });
  };
  G.fns.gameOver = function (s, eff) {
    s.gameOver = { reason: eff.reason };
  };

  /* ======================= 回合推进 ======================= */
  E.endTurn = function () {
    const s = S();
    if (s.gameOver) return null;
    const report = { turn: s.turn, tasks: [], techs: [], promises: [], tide: null, econ: null, built: [] };

    // 1. 事务
    E.resolveTasks(report);

    // 2. 经济
    const y = E.computeYields();
    s.res.food += y.food - y.foodUse;
    s.res.materials += y.materials;
    s.res.influence += y.influence;
    s.res.gold += y.gold - y.goldUse;
    // 征兵
    let recruited = 0;
    if (y.recruit > 0 && s.res.gold >= y.recruitCost && E.totalPop() > 30) {
      s.res.gold -= y.recruitCost;
      s.troopsPool += y.recruit;
      E.changePop(-y.recruit * 0.5);
      recruited = y.recruit;
    }
    if (s.res.gold < 0) {
      s.res.gold = 0;
      G.applyEffects({ fac: { military: -3 }, discontent: 2 });
      G.log('国库见底，军饷被拖欠。', 'bad');
    }
    let starving = false;
    if (s.res.food < 0) {
      const deficit = -s.res.food;
      s.res.food = 0;
      starving = true;
      E.changePop(-Math.ceil(deficit / 4));
      G.applyEffects({ hope: -6, discontent: 8, fac: { commons: -3 } });
      G.log(`饥荒！约 ${Math.ceil(deficit / 4) * 100} 人饿死。`, 'bad');
    } else if (y.netFood > 0 && s.hope > 35) {
      E.changePop(E.totalPop() * 0.006);
    }
    report.econ = { y, recruited, starving };

    // 3. 建造
    s.districts.forEach((d) =>
      d.buildings.forEach((b) => {
        if (b.left > 0) {
          b.left--;
          if (b.left === 0) {
            report.built.push(`${d.name}：${D.buildings[b.type].name}`);
            G.log(`${d.name}的${D.buildings[b.type].name}建成了。`, 'good');
          }
        }
      }));

    // 4. 研究
    E.researchTick(y.research, report);

    // 5. 虫群
    E.swarmTick(report);

    // 6. 社会
    E.societyTick(y, report);

    // 7. 承诺
    E.checkPromises(report);

    // 8. 推进
    s.turn++;
    E.ensureTasks();
    E.checkEvents();
    E.checkGameOver();
    s.lastReport = report;
    return report;
  };

  E.checkGameOver = function () {
    const s = S();
    if (s.gameOver) return;
    if (s.discontent >= 100) s.gameOver = { reason: 'revolt' };
    else if (s.hope <= 0) s.gameOver = { reason: 'despair' };
    else if (E.totalPop() < 30) s.gameOver = { reason: 'extinct' };
    // 母息塔胜利
    const outer = s.districts.filter((d) => d.ring === 3);
    if (!s.gameOver && outer.every((d) => !d.fallen && E.countBuildings(['beacon'], d) > 0)) s.victory = 'dawn';
    if (!s.ended && s.turn > G.FINAL_TURN) s.victory = s.victory || 'survive';
  };

  G.GAMEOVER_TEXT = {
    coup: { title: '刀锋之下', text: '灰烬军接管了王宫。你被软禁在穹顶的一间小屋里，透过窗户看着新的旗帜升起。革命吞噬了它的孩子。' },
    revolt: { title: '第二次起义', text: '愤怒的人群冲进了王宫，就像一年前你做过的那样。墙上刷着同一句话：「换了个国王而已」。' },
    despair: { title: '绝望', text: '人们不再相信明天。工坊停摆，田地荒芜，守墙人一个接一个地离开岗位。城墙还在，但城里已经没有了活着的理由。' },
    extinct: { title: '最后的灯火', text: '三墙之内只剩下不到三千人。虫群甚至不需要再发动虫潮了。' },
    palace: { title: '穹顶陷落', text: '虫群涌入了王城。人类最后的家园，在一个无星的夜晚熄灭了。' },
  };

  /* ======================= 存档 ======================= */
  const KEY = 'threewalls_save_v1';
  E.save = () => { try { localStorage.setItem(KEY, JSON.stringify(S())); return true; } catch (e) { return false; } };
  E.hasSave = () => { try { return !!localStorage.getItem(KEY); } catch (e) { return false; } };
  E.load = () => {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return false;
      G.state = JSON.parse(raw);
      if (G.state && G.state.districts) {
        G.state.districts.forEach((sd) => {
          const def = D.districts.find((x) => x.id === sd.id);
          if (def) {
            sd.name = def.name;
            sd.idx = def.idx;
            sd.isBastion = !!def.isBastion;
            sd.bastionAngle = def.bastionAngle;
            sd.hasGiantForest = !!def.hasGiantForest;
            sd.aotName = def.aotName;
            sd.areaNote = def.areaNote;
          }
        });
      }
      E.syncBuildingTiles();
      return true;
    } catch (e) { return false; }
  };
  E.clearSave = () => { try { localStorage.removeItem(KEY); } catch (e) {} };
})();
