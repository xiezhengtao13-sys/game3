/* ============================================================
 * 界面控制器 (UI)
 * 支持双阶段：
 *   1. 【序章兼新手教程】南部突出部陷落 -> 两张初始手牌（自己 + 南部特区难民） -> 联合小市民/资本家/军队/贵族/城墙守卫军杀向王都
 *   2. 【正篇：执政复兴】接掌三墙王都 -> 城区城防 / 议事厅卡牌检定 / 科技溯源 / 法典政体 / 六大派系与城墙守卫军支线
 * ============================================================ */
(function () {
  const UI = (G.ui = {});
  const D = G.data;
  const E = G.engine;
  const P = G.prologue;

  UI.activeTab = 'district';
  UI.selectedCharId = null;
  UI.activeLoreId = null;
  UI.selectedDistrict = 'palace';
  UI.selectedTileId = null;

  const PROLOGUE_SAVE_KEY = 'threewalls_prologue_v2';

  UI.isPrologue = function () {
    return !!(G.prologueState && G.prologueState.active);
  };

  UI.init = function () {
    // 尝试加载正篇或序章存档；首次打开默认进入【序章兼新手教程】
    const hasMain = E.load();
    const rawPro = localStorage.getItem(PROLOGUE_SAVE_KEY);
    if (rawPro) {
      try {
        G.prologueState = JSON.parse(rawPro);
      } catch (e) {
        G.prologueState = null;
      }
    }
    if (!hasMain) {
      E.newGame();
      P.newPrologue();
      UI.saveAll();
    } else if (!G.prologueState) {
      G.prologueState = { active: false };
    }

    if (G.terrain) G.terrain.ensure();
    G.map.init(document.getElementById('city-canvas'));
    if (UI.isPrologue()) {
      const sDef = P.currentStageDef();
      UI.selectDistrict(sDef.districtId, false);
      if (G.map.focusPrologue) G.map.focusPrologue((G.prologueState.stage || 1) - 1);
    } else {
      UI.selectDistrict('palace', false);
    }

    bindStaticEvents();
    UI.renderAll();
    UI.checkModals();
  };

  UI.saveAll = function () {
    E.save();
    try {
      if (G.prologueState && G.prologueState.active) {
        localStorage.setItem(PROLOGUE_SAVE_KEY, JSON.stringify(G.prologueState));
      } else {
        localStorage.removeItem(PROLOGUE_SAVE_KEY);
      }
    } catch (e) {}
  };

  function bindStaticEvents() {
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (UI.isPrologue()) return;
        UI.switchTab(btn.getAttribute('data-tab'));
      });
    });

    document.getElementById('btn-end-turn').addEventListener('click', () => {
      if (UI.isPrologue()) {
        runPrologueTurn();
        return;
      }
      if (G.state.eventQueue.length > 0) {
        UI.checkModals();
        return;
      }
      const report = E.endTurn();
      UI.saveAll();
      UI.renderAll();
      if (
        report &&
        (report.tasks.length ||
          report.tide ||
          report.techs.length ||
          report.promises.length ||
          report.built.length ||
          report.econ.starving)
      ) {
        UI.showReportModal(report);
      } else {
        UI.checkModals();
      }
    });

    document.getElementById('btn-new-game').addEventListener('click', () => {
      if (confirm('确定要重新开始战役（从序章：南部突出部突围开始）吗？')) {
        E.clearSave();
        localStorage.removeItem(PROLOGUE_SAVE_KEY);
        E.newGame();
        P.newPrologue();
        UI.saveAll();
        UI.renderAll();
        UI.closeModal();
      }
    });

    document.getElementById('btn-help').addEventListener('click', () => {
      UI.showHelpModal();
    });
  }

  function runPrologueTurn() {
    const sDef = P.currentStageDef();
    const anyReady = sDef.tasks.some((t) => P.taskOdds(t).ready);
    if (!anyReady) {
      // 如果玩家还没指派任何手牌，自动帮新手执行最优指派或提醒
      if (confirm('你尚未将手牌指派到行动槽中。是否自动为你指派手牌并执行本回合行动？')) {
        autoAssignAllPrologueTasks();
      } else {
        return;
      }
    }
    const rep = P.endTurn();
    UI.saveAll();
    UI.renderAll();
    UI.showPrologueReportModal(rep);
  }

  function autoAssignAllPrologueTasks() {
    const st = G.prologueState;
    const sDef = P.currentStageDef();
    // 优先指派推进主线的任务
    const ordered = sDef.tasks.slice().sort((a, b) => (b.advanceStage ? 1 : 0) - (a.advanceStage ? 1 : 0));
    ordered.forEach((t) => {
      t.slots.forEach((sl, sIdx) => {
        const attrKey = sl.attr.trim();
        const free = st.cards
          .filter((cid) => !Object.values(st.assignments).some((arr) => arr.includes(cid)))
          .sort((a, b) => (P.CARDS[b][attrKey] || 0) - (P.CARDS[a][attrKey] || 0));
        if (free[0]) P.assignCard(t.id, sIdx, free[0]);
      });
    });
  }

  UI.finishPrologueToMain = function (skip) {
    const pState = skip ? null : G.prologueState;
    G.prologueState = { active: false };
    E.startFromPrologue(pState);
    UI.saveAll();
    G.map.setCameraPreset('iso');
    UI.selectDistrict('palace', false);
    UI.activeTab = 'district';
    UI.renderAll();
    UI.checkModals();
  };

  UI.selectTile = function (tileId, focus) {
    if (!G.terrain) return;
    G.terrain.ensure();
    const tile = G.terrain.tiles[tileId];
    if (!tile) return;
    UI.selectedTileId = tile.id;
    UI.selectedDistrict = tile.owner;
    G.map.selected = { type: 'district', id: tile.owner, tileId: tile.id };
    if (focus && G.map.focusTile) {
      G.map.focusTile(tile.id);
    }
    UI.onMapSelect();
  };

  UI.selectDistrict = function (id, focus) {
    const d = E.district(id) || E.district('palace');
    if (!d) return;
    UI.selectedDistrict = d.id;
    if (G.terrain) {
      G.terrain.ensure();
      const curTile = UI.selectedTileId != null ? G.terrain.tiles[UI.selectedTileId] : null;
      if (!curTile || curTile.owner !== d.id) {
        const owned = G.terrain.tilesOf(d.id);
        const center = G.terrain.districtCenter(d.id);
        if (owned.length) {
          const sorted = owned.slice().sort((a, b) => Math.hypot(a.x - center.x, a.z - center.z) - Math.hypot(b.x - center.x, b.z - center.z));
          UI.selectedTileId = sorted[0].id;
        }
      }
    }
    G.map.selected = { type: 'district', id: d.id, tileId: UI.selectedTileId };
    if (focus && G.map.focusDistrict) {
      G.map.focusDistrict(d.id, false);
    }
    UI.onMapSelect();
  };

  UI.switchTab = function (tab) {
    UI.activeTab = tab;
    if (tab === 'factions' && G.state.newLore && G.state.newLore.length) {
      UI.activeLoreId = G.state.newLore[0];
      G.state.newLore = [];
    }
    document.querySelectorAll('[data-tab]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-tab') === tab);
    });
    UI.renderAll();
  };

  UI.onMapSelect = function () {
    if (UI.isPrologue()) {
      UI.renderRightPanel();
      return;
    }
    if (UI.activeTab !== 'district') {
      UI.switchTab('district');
    } else {
      UI.renderRightPanel();
    }
  };

  UI.renderAll = function () {
    if (!G.state) return;
    const navBar = document.querySelector('.tab-bar');
    if (navBar) {
      navBar.style.display = UI.isPrologue() ? 'none' : 'flex';
    }
    UI.renderTopBar();
    UI.renderMapFooter();
    if (!UI.isPrologue()) UI.renderTabBadges();
    UI.renderRightPanel();
    G.map.draw();
  };

  /* ======================= 顶栏 HUD（支持序章与正篇双模式） ======================= */
  UI.renderTopBar = function () {
    if (UI.isPrologue()) {
      renderPrologueTopBar();
      return;
    }
    const s = G.state;
    const y = E.computeYields();
    const cal = G.monthName(s.turn);
    const pop = Math.round(E.totalPop());
    const troops = E.totalTroops();
    const sw = s.swarm;

    document.getElementById('hud-date').innerHTML = `
      <span class="cal-title">${cal.text} · <em class="season-${cal.season}">${cal.season}</em></span>
      <span class="cal-sub">执政篇 · 第 <b>${s.turn}</b> / ${G.FINAL_TURN} 回合</span>
    `;

    const fmtNet = (v) => {
      const r = Math.round(v * 10) / 10;
      const cls = r > 0 ? 'pos' : r < 0 ? 'neg' : 'neu';
      return `<small class="${cls}">(${r >= 0 ? '+' : ''}${r})</small>`;
    };

    document.getElementById('hud-resources').innerHTML = `
      <div class="res-pill" title="粮食：每百人口消耗 1，每兵力消耗 0.5。冬季农田减产 30%。">
        <span>🌾</span><b>${Math.round(s.res.food)}</b>${fmtNet(y.netFood)}
      </div>
      <div class="res-pill" title="军工与筑城物资：用于建造设施与修缮三道50米巨墙。">
        <span>🪨</span><b>${Math.round(s.res.materials)}</b>${fmtNet(y.materials)}
      </div>
      <div class="res-pill" title="银币（金钱）：用于特殊建筑、招募士兵与政治事件。">
        <span>🪙</span><b>${Math.round(s.res.gold)}</b>${fmtNet(y.netGold)}
      </div>
      <div class="res-pill" title="学识：推进科技树与城墙历史真相研究。当前：${s.research.current ? D.techs[s.research.current].name : '未选科技'}">
        <span>📜</span><b>+${Math.round(y.research * 10) / 10}</b>
      </div>
      <div class="res-pill" title="政令：用于签署法典与改革政体。">
        <span>⚖️</span><b>${Math.round(s.res.influence)}</b>${fmtNet(y.influence)}
      </div>
      <div class="res-pill" title="总人口（百人）与劳力效率：${Math.round(y.labor.eff * 100)}%">
        <span>👥</span><b>${pop}百</b>
      </div>
      <div class="res-pill" title="总兵力 ${troops}（预备队 ${s.troopsPool}）">
        <span>⚔️</span><b>${troops}</b><small class="neu">/${s.troopsPool}</small>
        <button class="mini-toggle ${s.recruitOn ? 'on' : ''}" id="btn-toggle-recruit">
          ${s.recruitOn ? '征:开' : '征:关'}
        </button>
      </div>
    `;

    const recBtn = document.getElementById('btn-toggle-recruit');
    if (recBtn) {
      recBtn.onclick = (e) => {
        e.stopPropagation();
        s.recruitOn = !s.recruitOn;
        UI.renderTopBar();
      };
    }

    const tideTargets = sw.tide
      ? sw.tide.targets.map((t) => (t.seen ? `${E.districtAt(3, t.dir).name}(${t.strength})` : '❓未知方向')).join('、')
      : '无';

    document.getElementById('hud-meters').innerHTML = `
      <div class="meter-item" title="希望归零将导致城市彻底绝望崩溃。">
        <div class="meter-label"><span>✨ 希望</span><b>${Math.round(s.hope)}</b></div>
        <div class="meter-bar"><div class="meter-fill hope" style="width:${s.hope}%"></div></div>
      </div>
      <div class="meter-item" title="不满达到 100 将引发第二次起义推翻你的统治。">
        <div class="meter-label"><span>🔥 不满</span><b>${Math.round(s.discontent)}</b></div>
        <div class="meter-bar"><div class="meter-fill disc" style="width:${s.discontent}%"></div></div>
      </div>
      <div class="meter-item" title="合法性影响每回合获得的政令点数。">
        <div class="meter-label"><span>👑 合法</span><b>${Math.round(s.legitimacy)}</b></div>
        <div class="meter-bar"><div class="meter-fill leg" style="width:${s.legitimacy}%"></div></div>
      </div>
      <div class="swarm-alert ${sw.nextTide <= 1 ? 'imminent' : ''}">
        <div class="swarm-top">
          <span>🐛 虫潮：<b>${sw.nextTide}</b>回合</span>
          <span class="threat-tag">威胁 ${Math.round(sw.threat)}</span>
        </div>
        <div class="swarm-sub">预警：${tideTargets}</div>
      </div>
    `;

    const endBtn = document.getElementById('btn-end-turn');
    if (endBtn) endBtn.textContent = '⏳ 结束回合';
  };

  /** 序章专用顶栏：突出显示【食物、军队补给、金钱、义军兵力、各方势力支持度】 */
  function renderPrologueTopBar() {
    const st = G.prologueState;
    const foodUse = Math.max(6, Math.round(6 + st.res.troops * 0.4));

    document.getElementById('hud-date').innerHTML = `
      <span class="cal-title">🔥 序章 · 南部起义</span>
      <span class="cal-sub">第 <b>${st.stage}/5</b> 幕 · 第 ${st.turn} 回合</span>
    `;

    document.getElementById('hud-resources').innerHTML = `
      <div class="res-pill" title="食物：维持南部特区难民与起义军生存，每回合消耗 ${foodUse}。通关后继承至正篇。">
        <span>🌾</span><b>${st.res.food}</b><small class="neg">(-${foodUse})</small>
      </div>
      <div class="res-pill" title="军队补给：武器、火药与绳梯器械，用于支援城墙守卫军及攻克王都关隘。通关后转化为正篇筑城物资。">
        <span>🎒 补给</span><b>${st.res.supplies}</b>
      </div>
      <div class="res-pill" title="金钱（银币）：用于印刷宣言、联络各方与采购补给。通关后继承至正篇国库。">
        <span>🪙</span><b>${st.res.gold}</b>
      </div>
      <div class="res-pill" title="起义兵力：每 8 点兵力为所有行动额外提供 +1 颗检定骰子！">
        <span>⚔️</span><b>${st.res.troops}</b><small class="pos">(+${Math.floor(st.res.troops / 8)}🎲)</small>
      </div>
      <div class="res-pill" title="当前拥有的手牌数量（随剧情联合各方势力逐步增加）">
        <span>🃏</span><b>${st.cards.length}张</b>
      </div>
    `;

    document.getElementById('hud-meters').innerHTML = `
      <div class="meter-item" title="起义声势：影响正篇初始合法性与希望值">
        <div class="meter-label"><span>🔥 声势</span><b>${st.momentum}%</b></div>
        <div class="meter-bar"><div class="meter-fill leg" style="width:${st.momentum}%"></div></div>
      </div>
      <div class="res-pill" title="各阶层与城墙守卫军对起义的支持度（直接继承为正篇初始派系好感）">
        <span>🧺<b>${st.support.commons}</b></span>
        <span>🛡<b>${st.support.garrison}</b></span>
        <span>⚙<b>${st.support.guild}</b></span>
        <span>🗡<b>${st.support.military}</b></span>
        <span>🍷<b>${st.support.nobles}</b></span>
      </div>
      <button class="btn-sm warn" id="btn-skip-prologue" title="直接跳过序章新手教程，进入攻占王都后的正篇">
        ⏭ 跳过序章
      </button>
    `;

    const skipBtn = document.getElementById('btn-skip-prologue');
    if (skipBtn) {
      skipBtn.onclick = () => {
        if (confirm('确定直接跳过序章教程，立即以标准资源开始【正篇：王都执政】吗？')) {
          UI.finishPrologueToMain(true);
        }
      };
    }

    const endBtn = document.getElementById('btn-end-turn');
    if (endBtn) endBtn.textContent = '⚔️ 掷骰执行本回合行动';
  }

  const PORTRAIT_IDS = new Set([
    'leader', 'refugees', 'rena', 'hawk', 'mira', 'borg',
    'cassian', 'elvin', 'seraphina', 'adrian', 'oswin', 'lin',
  ]);
  UI.renderPortrait = function (id, fallbackEmoji) {
    if (PORTRAIT_IDS.has(id)) {
      return `<span class="char-portrait has-img"><img src="assets/portraits/${id}.jpg" alt="${id}" loading="lazy" onerror="this.parentElement.classList.remove('has-img');this.replaceWith(document.createTextNode('${fallbackEmoji || '👤'}'))" /></span>`;
    }
    return `<span class="char-portrait">${fallbackEmoji || '👤'}</span>`;
  };

  UI.mapExpanded = false;

  UI.renderMapFooter = function () {
    const el = document.getElementById('map-footer');
    if (!el) return;
    const tod = G.map.timeOfDay || 'golden';

    const camBar = `
      <div class="cam-controls">
        <div class="cam-group">
          <button class="btn-xs" data-cam="iso" title="标准3D透视全景 (Home)">📐 全景</button>
          <button class="btn-xs" data-cam="top" title="高空战术俯视">🦅 俯视</button>
          <button class="btn-xs" data-cam="low" title="低角度仰视50m巨墙">🏔 仰墙</button>
          <button class="btn-xs" data-cam="south" title="聚焦南突出部·希干希纳灰港城">🔥 灰港</button>
          <button class="btn-xs" data-cam="forest" title="聚焦80m参天巨树之森">🌲 巨树林</button>
          <button class="btn-xs" data-cam="palace" title="聚焦中央王都米特拉斯">👑 王都</button>
        </div>
        <div class="cam-group">
          <button class="btn-xs ${tod === 'golden' ? 'active' : ''}" data-tod="golden" title="黄金暮光氛围（文明风默认）">🌅 黄金</button>
          <button class="btn-xs ${tod === 'noon' ? 'active' : ''}" data-tod="noon" title="晴空盛昼光照">☀️ 盛昼</button>
          <button class="btn-xs ${tod === 'dusk' ? 'active' : ''}" data-tod="dusk" title="烬夜烽火与灯火夜景">🌙 烬夜</button>
        </div>
        <div class="cam-group">
          <button class="btn-xs ${G.map.showGrid ? 'active' : ''}" id="btn-toggle-grid" title="快捷键 G：切换地面网格线"># 网格</button>
          <button class="btn-xs ${G.map.showScaleOverlay ? 'active' : ''}" id="btn-toggle-scale" title="切换三墙半径标尺">📏 标尺</button>
          <button class="btn-xs ${G.map.dragMode === 'orbit' ? 'active' : ''}" id="btn-toggle-drag" title="切换左键平移/旋转">🖱 ${G.map.dragMode === 'pan' ? '平移' : '旋转'}</button>
          <button class="btn-xs ${UI.mapExpanded ? 'active' : ''}" id="btn-expand-map" title="展开/收起全屏 3D 城邦视野">${UI.mapExpanded ? '◨ 显示面板' : '◧ 宽幅视野'}</button>
        </div>
      </div>
    `;

    if (UI.isPrologue()) {
      el.innerHTML = `
        ${camBar}
        <div class="map-legend">
          <span><i class="dot fallen"></i>希干希纳灰港（沦陷）</span>
          <span><i class="dot ring2"></i>罗塞之墙 (380km)</span>
          <span><i class="dot ring1"></i>希娜之墙 (250km)</span>
          <span class="hint-op">左键平移 · 右键旋转 · 滚轮缩放 · 双击聚焦</span>
        </div>
      `;
    } else {
      const s = G.state;
      const sw = s.swarm;
      const seen = sw.tide ? sw.tide.targets.filter((t) => t.seen) : [];
      const outer = s.districts.filter((d) => d.ring === 3 && !d.fallen);
      const minWall = outer.reduce((acc, d) => {
        const w = s.walls[d.id];
        return !acc || w.integrity < s.walls[acc.id].integrity ? d : acc;
      }, null);

      el.innerHTML = `
        ${camBar}
        <div class="map-quick-actions">
          <span class="hint-op">左键平移 · 右键360°旋转 · 滚轮缩放 · G 网格</span>
          <div class="quick-btns">
            <button class="btn-xs" id="btn-auto-garrison">🛡 自动驻防 (预备 ${s.troopsPool})</button>
            ${
              minWall && s.walls[minWall.id].integrity < 100
                ? `<button class="btn-xs" id="btn-quick-repair">🔧 抢修${minWall.name.split('·').pop()} (-${E.repairCost()}🪨)</button>`
                : ''
            }
            ${
              !seen.length
                ? `<button class="btn-xs warn-pill" id="btn-go-scout">🔭 斥候探潮</button>`
                : ''
            }
          </div>
        </div>
      `;

      const btnAuto = document.getElementById('btn-auto-garrison');
      if (btnAuto) {
        btnAuto.onclick = () => {
          const targets = seen
            .map((t) => {
              let d = E.districtAt(3, t.dir);
              while (d.fallen && d.ring > 0) d = E.behind(d);
              return d;
            })
            .filter((d) => d && d.ring > 0 && !d.fallen);
          const pool = targets.length ? targets : outer;
          if (!pool.length) return;
          let guard = 0;
          while (s.troopsPool > 0 && guard++ < 200) {
            pool.sort((a, b) => E.defense(a).total - E.defense(b).total);
            E.setGarrison(pool[0].id, 1);
          }
          UI.renderAll();
        };
      }

      const btnRep = document.getElementById('btn-quick-repair');
      if (btnRep && minWall) {
        btnRep.onclick = () => {
          if (E.repair(minWall.id)) {
            UI.selectDistrict(minWall.id, true);
            UI.renderAll();
          } else {
            alert('物资不足以修缮城墙！');
          }
        };
      }

      const btnScout = document.getElementById('btn-go-scout');
      if (btnScout) btnScout.onclick = () => UI.switchTab('council');
    }

    el.querySelectorAll('[data-cam]').forEach((btn) => {
      btn.onclick = () => G.map.setCameraPreset(btn.getAttribute('data-cam'));
    });
    el.querySelectorAll('[data-tod]').forEach((btn) => {
      btn.onclick = () => G.map.setTimeOfDay(btn.getAttribute('data-tod'));
    });

    const btnGrid = document.getElementById('btn-toggle-grid');
    if (btnGrid) btnGrid.onclick = () => G.map.toggleGrid();

    const btnDrag = document.getElementById('btn-toggle-drag');
    if (btnDrag) btnDrag.onclick = () => G.map.setDragMode(G.map.dragMode === 'pan' ? 'orbit' : 'pan');

    const btnScale = document.getElementById('btn-toggle-scale');
    if (btnScale) btnScale.onclick = () => G.map.toggleScaleOverlay();

    const btnExpand = document.getElementById('btn-expand-map');
    if (btnExpand) {
      btnExpand.onclick = () => {
        UI.mapExpanded = !UI.mapExpanded;
        const ws = document.querySelector('.main-workspace');
        if (ws) ws.classList.toggle('map-expanded', UI.mapExpanded);
        UI.renderMapFooter();
        setTimeout(() => G.map.resize(), 40);
      };
    }
  };

  /* ======================= 标签页角标 ======================= */
  UI.renderTabBadges = function () {
    const s = G.state;
    const crisisCount = s.tasks.filter((t) => t.deadline).length;
    const freeChars = s.chars.filter((c) => E.charAvailable(c) && !s.tasks.some((t) => t.assigned.includes(c.id))).length;
    const badgeCouncil = document.getElementById('badge-council');
    if (badgeCouncil) {
      if (crisisCount > 0) {
        badgeCouncil.textContent = `!${crisisCount}`;
        badgeCouncil.className = 'tab-badge danger';
      } else if (freeChars > 0) {
        badgeCouncil.textContent = freeChars;
        badgeCouncil.className = 'tab-badge';
      } else {
        badgeCouncil.textContent = '';
        badgeCouncil.className = 'tab-badge hidden';
      }
    }

    const badgeTech = document.getElementById('badge-tech');
    if (badgeTech) {
      badgeTech.textContent = s.research.current ? '' : '!';
      badgeTech.className = s.research.current ? 'tab-badge hidden' : 'tab-badge warn';
    }

    const badgeLore = document.getElementById('badge-factions');
    if (badgeLore) {
      const nl = (s.newLore || []).length + s.promises.length;
      badgeLore.textContent = nl > 0 ? nl : '';
      badgeLore.className = nl > 0 ? 'tab-badge' : 'tab-badge hidden';
    }
  };

  /* ======================= 右侧主面板路由 ======================= */
  UI.renderRightPanel = function () {
    const container = document.getElementById('panel-body');
    if (!container) return;
    if (UI.isPrologue()) {
      renderProloguePanel(container);
      return;
    }
    switch (UI.activeTab) {
      case 'district':
        renderDistrictTab(container);
        break;
      case 'council':
        renderCouncilTab(container);
        break;
      case 'tech':
        renderTechTab(container);
        break;
      case 'laws':
        renderLawsTab(container);
        break;
      case 'factions':
        renderFactionsTab(container);
        break;
    }
  };

  /* ------------------------------------------------------------
   * 【序章兼新手教程】专属主面板
   * ------------------------------------------------------------ */
  function renderProloguePanel(container) {
    const st = G.prologueState;
    const sDef = P.currentStageDef();

    // 5幕进度条
    const stepsHtml = P.STAGES.map((stItem) => {
      const cls = stItem.stage < st.stage ? 'done' : stItem.stage === st.stage ? 'current' : '';
      return `<div class="pro-step ${cls}">第${stItem.stage}幕</div>`;
    }).join('');

    // 手牌渲染
    const cardsHtml = st.cards
      .map((cid) => {
        const c = P.CARDS[cid];
        const busyTask = sDef.tasks.find((t) => (st.assignments[t.id] || []).includes(cid));
        const isSel = UI.selectedCharId === cid;
        return `
          <div class="char-card avail ${isSel ? 'selected' : ''}" data-pro-card="${cid}" title="${c.bio}">
            <div class="char-card-head">
              ${UI.renderPortrait(cid, c.portrait)}
              <div class="char-title-box">
                <strong>${c.name}</strong>
                <small>${c.title} · <em style="color:#f0c674;font-style:normal">${c.factionLabel}</em></small>
              </div>
              <span class="char-status ${busyTask ? 'busy' : 'ready'}">
                ${busyTask ? `📌 ${busyTask.name.slice(0, 6)}…` : '✔ 待命'}
              </span>
            </div>
            <div class="char-attrs">
              <span>⚔武力 <b>${c.martial}</b></span>
              <span>♟谋略 <b>${c.intrigue}</b></span>
              <span>✦魅力 <b>${c.charisma}</b></span>
              <span>✎博学 <b>${c.scholarship}</b></span>
            </div>
            <div class="char-foot">
              <span class="trait-tags">${c.traits.map((tr) => `<em>${tr}</em>`).join('')}</span>
            </div>
          </div>
        `;
      })
      .join('');

    // 当前阶段行动槽
    const tasksHtml = sDef.tasks
      .map((t) => {
        const odds = P.taskOdds(t);
        const pct = Math.round(odds.p * 100);
        const assigned = st.assignments[t.id] || [];

        const slotsHtml = t.slots
          .map((sl, sIdx) => {
            const attrKey = sl.attr.trim();
            const attrInfo = G.ATTR[attrKey] || G.ATTR.intrigue;
            const cid = assigned[sIdx];
            const cardObj = cid ? P.CARDS[cid] : null;
            const opts =
              `<option value="">— 选择手牌 (${attrInfo.icon}${attrInfo.name}) —</option>` +
              st.cards
                .map((id) => {
                  const co = P.CARDS[id];
                  const val = co[attrKey] || co[sl.attrFallback] || 3;
                  return `<option value="${id}" ${id === cid ? 'selected' : ''}>${co.name} (${attrInfo.icon}${val})</option>`;
                })
                .join('');

            return `
              <div class="task-slot ${cardObj ? 'filled' : ''}" data-pro-slot-box="${t.id}:${sIdx}">
                <div class="slot-head">
                  <span>${sl.label} ${sl.optional ? '<small>(支援)</small>' : '<small>(主卡)</small>'}</span>
                  <span class="attr-tag">${attrInfo.icon} ${attrInfo.name} ${cardObj ? `+${cardObj[attrKey] || 3}🎲` : ''}</span>
                </div>
                <select class="slot-select" data-pro-slot="${t.id}:${sIdx}">${opts}</select>
              </div>
            `;
          })
          .join('');

        return `
          <div class="task-card ${t.advanceStage ? 'crisis' : ''} ${odds.ready ? 'ready' : ''}">
            <div class="task-head">
              <div>
                <span class="task-icon">${t.icon}</span>
                <strong>${t.name}</strong>
                ${t.advanceStage ? '<span class="deadline-tag">🚩 剧情推进主线</span>' : '<span class="tag-ok">资源与盟友筹备</span>'}
              </div>
              <button class="btn-xs" data-pro-auto="${t.id}">⚡ 最优指派</button>
            </div>
            <p class="task-desc">${t.desc}</p>
            <div class="law-effects">🎯 效果：<b>${t.rewardText}</b></div>
            <div class="task-slots-row">${slotsHtml}</div>
            <div class="task-odds-bar">
              <span>🎲 骰池：<b>${odds.dice}</b> 颗 (含兵力加成 +${Math.floor(st.res.troops / 8)}🎲)</span>
              <span>🎯 需求：<b>${odds.need}</b> 次成功</span>
              <span class="odds-pct ${pct >= 70 ? 'good' : pct >= 40 ? 'mid' : 'low'}">
                ${odds.ready ? `预计成功率 <b>${pct}%</b>` : '⬅ 请指派手牌'}
              </span>
            </div>
          </div>
        `;
      })
      .join('');

    const logHtml = st.log
      .slice(0, 8)
      .map((txt) => `<div class="log-line">${txt}</div>`)
      .join('');

    // 序章模式下若玩家在左侧 3D 地图点选了任意网格，同步展示该格的全息风物志与奇观巡礼按钮
    const T = G.terrain;
    const selTile = UI.selectedTileId != null && T && T.tiles ? T.tiles[UI.selectedTileId] : null;
    let proTileHtml = '';
    if (selTile && D.terrainTypes[selTile.type]) {
      const tDef = D.terrainTypes[selTile.type];
      const realDistKm = Math.round((selTile.r / G.geo.WALL_R[3]) * 480);
      const elevM = Math.round((selTile.y || 0) * 6 + 50);
      const syn = T.evaluateSynergy ? T.evaluateSynergy(selTile, null) : { tags: [] };
      const wonderTypes = ['crystal', 'ruins', 'crater', 'giantforest'];
      const wonderPills = wonderTypes
        .map((wt) => {
          const wd = D.terrainTypes[wt];
          return wd
            ? `<button class="nav-pill ${selTile.type === wt ? 'active' : ''}" data-pro-wonder="${wt}">${wd.icon} 寻访${wd.name}</button>`
            : '';
        })
        .join('');
      proTileHtml = `
        <div class="card-section" style="border-color:rgba(212,175,102,0.65)">
          <div class="section-header">
            <div>
              <span class="ring-tag">🔍 3D 网格地块探针 · [${selTile.i}, ${selTile.j}] · 距王都 ${realDistKm} km · 海拔 ${elevM}m</span>
              <h3>${tDef.icon} ${selTile.title || tDef.name} <span class="tag-ok" style="margin-left:6px">${selTile.badge || tDef.name}</span></h3>
            </div>
            <button class="btn-xs" id="btn-pro-focus-tile">🎯 聚焦此格</button>
          </div>
          <div class="law-effects" style="margin:5px 0;background:rgba(28,24,19,0.75);border-left:3px solid #d4af66;padding:6px 9px;line-height:1.45">
            📜 <b>地块风物志</b>：${selTile.lore || tDef.desc}
          </div>
          ${
            syn.tags.length
              ? `<div class="law-effects" style="color:#f3d078;margin-bottom:5px">✦ <b>地块禀赋與邻接</b>：${syn.tags.join(' · ')}</div>`
              : ''
          }
          <div class="dist-nav-bar">${wonderPills}</div>
        </div>
      `;
    }

    container.innerHTML = `
      <div class="pro-progress-bar">${stepsHtml}</div>
      ${proTileHtml}

      <div class="tutorial-banner">
        <h4>${sDef.tutorialTitle}</h4>
        <div class="tutorial-body">${sDef.tutorialText}</div>
      </div>

      <div class="card-section">
        <div class="section-header">
          <div>
            <span class="ring-tag">当前战场：${E.district(sDef.districtId).name}</span>
            <h3>${sDef.title}</h3>
          </div>
          <button class="btn-xs" id="btn-focus-stage">📍 3D镜头聚焦此区</button>
        </div>
        <div class="event-narrative">${sDef.story.replace(/\n/g, '<br>')}</div>
      </div>

      <div class="card-section">
        <div class="section-header">
          <div>
            <h4>🃏 你的手牌 (${st.cards.length} 张)</h4>
            <p class="sub-hint">点选卡牌再点下方槽位，或直接点击行动右上角的「⚡ 最优指派」。</p>
          </div>
          <button class="btn-sm" id="btn-pro-auto-all">⚡ 一键指派本回合全部手牌</button>
        </div>
        <div class="char-hand-grid">${cardsHtml}</div>
      </div>

      <div class="card-section">
        <h4>⚔️ 本幕可执行行动（指派后点击右上角「⚔️ 掷骰执行本回合行动」）</h4>
        <div class="task-list">${tasksHtml}</div>
      </div>

      <div class="card-section">
        <h4>📖 起义行军日志</h4>
        <div class="log-box">${logHtml}</div>
      </div>
    `;

    const proFocusTileBtn = document.getElementById('btn-pro-focus-tile');
    if (proFocusTileBtn && selTile) {
      proFocusTileBtn.onclick = () => G.map.focusTile(selTile.id, 1.85);
    }
    container.querySelectorAll('[data-pro-wonder]').forEach((btn) => {
      btn.onclick = () => {
        const wType = btn.getAttribute('data-pro-wonder');
        if (!T || !T.tiles) return;
        const matches = T.tiles.filter((ot) => ot.type === wType);
        if (!matches.length) return;
        const curIdx = matches.findIndex((ot) => ot.id === UI.selectedTileId);
        const picked = matches[(curIdx + 1) % matches.length];
        UI.selectTile(picked.id, true);
      };
    });

    const focusBtn = document.getElementById('btn-focus-stage');
    if (focusBtn) {
      focusBtn.onclick = () => G.map.focusDistrict(sDef.districtId, 460);
    }

    const autoAllBtn = document.getElementById('btn-pro-auto-all');
    if (autoAllBtn) {
      autoAllBtn.onclick = () => {
        autoAssignAllPrologueTasks();
        UI.renderAll();
      };
    }

    container.querySelectorAll('[data-pro-card]').forEach((el) => {
      el.onclick = () => {
        const cid = el.getAttribute('data-pro-card');
        UI.selectedCharId = UI.selectedCharId === cid ? null : cid;
        renderProloguePanel(container);
      };
    });

    container.querySelectorAll('[data-pro-slot]').forEach((sel) => {
      sel.onchange = (e) => {
        e.stopPropagation();
        const [tid, idx] = sel.getAttribute('data-pro-slot').split(':');
        P.assignCard(tid, parseInt(idx, 10), sel.value || null);
        UI.selectedCharId = null;
        UI.renderAll();
      };
    });

    container.querySelectorAll('[data-pro-slot-box]').forEach((box) => {
      box.onclick = (e) => {
        if (e.target.tagName === 'SELECT' || !UI.selectedCharId) return;
        const [tid, idx] = box.getAttribute('data-pro-slot-box').split(':');
        P.assignCard(tid, parseInt(idx, 10), UI.selectedCharId);
        UI.selectedCharId = null;
        UI.renderAll();
      };
    });

    container.querySelectorAll('[data-pro-auto]').forEach((btn) => {
      btn.onclick = () => {
        const tid = btn.getAttribute('data-pro-auto');
        const t = sDef.tasks.find((x) => x.id === tid);
        if (!t) return;
        t.slots.forEach((sl, sIdx) => {
          const attrKey = sl.attr.trim();
          const free = st.cards
            .filter((cid) => !Object.values(st.assignments).some((arr) => arr.includes(cid)))
            .sort((a, b) => (P.CARDS[b][attrKey] || 0) - (P.CARDS[a][attrKey] || 0));
          if (free[0]) P.assignCard(t.id, sIdx, free[0]);
        });
        UI.renderAll();
      };
    });
  }

  /** 序章回合掷骰弹窗与通关衔接 */
  UI.showPrologueReportModal = function (report) {
    const overlay = document.getElementById('modal-overlay');
    const box = document.getElementById('modal-box');
    overlay.classList.remove('hidden');

    const diceFaces = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
    const tasksHtml = report.tasks
      .map((t) => {
        const rollsHtml = (t.rolls || [])
          .map((r) => `<span class="die-face ${r >= 5 ? 'hit' : ''}">${diceFaces[r]}<small>${r}</small></span>`)
          .join('');
        return `
          <div class="rep-item ${t.success ? 'good' : 'bad'}">
            <div class="rep-top">
              <strong>${t.icon} ${t.name}</strong>
              <span>上阵手牌：${t.chars.join('、')}</span>
              <span class="${t.success ? 'pos' : 'neg'}">
                ${t.success ? `✔ 突破 (${t.successes}/${t.need})` : `✖ 受阻 (${t.successes}/${t.need})`}
              </span>
            </div>
            <div class="dice-tray">${rollsHtml}</div>
            <div class="rep-eff">${t.effects}</div>
          </div>
        `;
      })
      .join('');

    const st = G.prologueState;

    if (report.completed) {
      box.innerHTML = `
        <div class="modal-header">
          <span class="ev-icon">👑</span>
          <div>
            <span class="modal-tag">序章完成 · 王都光复</span>
            <h3>灰烬王座：你已攻克中央王都！</h3>
          </div>
        </div>
        <div class="modal-body">
          ${tasksHtml}
          <div class="event-narrative">
            <p>随着王宫大门的轰然洞开，统治三道巨墙百年的腐朽王廷终于彻底覆灭。</p>
            <p>你从南部突出部的一名普通难民起步，沿途凝聚了<b>小市民、新兴资本家、哗变前线军、开明贵族</b>以及<b>城墙守卫军</b>的力量。如今，昔日高高在上的王座就在你的面前——而外墙之外的巨型虫群与城墙深处的百年秘密，正等待着你去面对。</p>
            <p><b>📦 继承至正篇的起义遗产：</b><br>
              🌾 初始粮食：<b>${Math.max(150, 140 + Math.round(st.res.food * 1.2))}</b> ·
              🪨 初始物资：<b>${Math.max(90, 70 + Math.round(st.res.supplies * 1.3))}</b> ·
              🪙 初始金钱：<b>${Math.max(100, 80 + Math.round(st.res.gold * 1.2))}</b><br>
              🤝 初始派系支持：小市民 <b>${st.support.commons}</b> / 城墙守卫军 <b>${st.support.garrison}</b> / 新兴资本家 <b>${st.support.guild}</b> / 军队 <b>${st.support.military}</b> / 贵族 <b>${st.support.nobles}</b>
            </p>
          </div>
          <div class="modal-footer">
            <button class="btn-primary full-width" id="btn-enter-main-campaign">👑 登基执政 · 开启正篇（第一卷）</button>
          </div>
        </div>
      `;
      document.getElementById('btn-enter-main-campaign').onclick = () => {
        UI.closeModal();
        UI.finishPrologueToMain(false);
      };
      return;
    }

    box.innerHTML = `
      <div class="modal-header">
        <span class="ev-icon">🎲</span>
        <div>
          <span class="modal-tag">序章 · 第 ${report.turn} 回合掷骰结果</span>
          <h3>${report.advanced ? '🚩 突破防线，进军下一幕！' : '行动检定战报'}</h3>
        </div>
      </div>
      <div class="modal-body">
        ${tasksHtml}
        <div class="modal-footer">
          <button class="btn-primary full-width" id="btn-close-pro-rep">继续进军</button>
        </div>
      </div>
    `;
    document.getElementById('btn-close-pro-rep').onclick = () => {
      UI.closeModal();
      UI.renderAll();
    };
  };

  /* ------------------------------------------------------------
   * 正篇 Tab 1: 3D 网格地块与城防面板
   * ------------------------------------------------------------ */
  function renderDistrictTab(container) {
    const s = G.state;
    const T = G.terrain;
    if (T) T.ensure();
    if (E.syncBuildingTiles) E.syncBuildingTiles();

    const sel = G.map.selected || { type: 'district', id: UI.selectedDistrict || 'palace', tileId: UI.selectedTileId };

    if (sel.type === 'site') {
      const site = D.sites[sel.id];
      const st = s.sites[sel.id];
      const outerD = E.districtAt(3, site.idx);
      const tideTarget = s.swarm.tide && s.swarm.tide.targets.find((t) => t.dir === site.idx && t.seen);

      container.innerHTML = `
        <div class="card-section">
          <div class="section-header">
            <div>
              <span class="ring-tag">墙外荒原 · ${outerD ? outerD.name + '外侧' : ''}</span>
              <h3>${st.known ? `${site.icon} ${site.name}` : '❓ 未探明的迷雾荒原'}</h3>
            </div>
            <span class="status-pill ${st.explored ? 'done' : st.known ? 'ok' : 'locked'}">
              ${st.explored ? '已探索' : st.known ? '可远征' : '未发现'}
            </span>
          </div>
          <p class="desc-text">${st.known ? site.desc : '玛利亚之墙外的未知荒原。在议事厅指派人物执行「墙外侦察」，可发现隐藏在迷雾中的远古遗迹。'}</p>
          ${
            tideTarget
              ? `<div class="alert-box danger">⚠ <b>虫潮预警</b>：预计 ${s.swarm.nextTide} 回合后，强度为 <b>${tideTarget.strength}</b> 的虫潮将从此方向冲击 <b>${outerD.fallen ? E.behind(outerD).name : outerD.name}</b>！</div>`
              : ''
          }
          ${
            st.known
              ? `
              <div class="kv-grid">
                <div><span>远征难度</span><b>需 ${site.need} 次成功</b></div>
                <div><span>所需预备兵力</span><b>⚔ ${site.troops}（每4兵+1骰）</b></div>
                <div><span>可重复探索</span><b>${site.repeat ? '是（资源点）' : '否（唯一遗迹）'}</b></div>
              </div>
              <div class="effect-preview">
                <span>探索成功收获：</span> ${G.describeEffects(site.success)}
              </div>
              ${
                !st.explored
                  ? `<button class="btn-primary full-width" id="btn-jump-expedition">🧭 前往议事厅组建远征队</button>`
                  : ''
              }
            `
              : `<button class="btn-primary full-width" id="btn-jump-scout">🔭 前往议事厅派遣斥候侦察</button>`
          }
        </div>
      `;

      const btnExp = document.getElementById('btn-jump-expedition');
      if (btnExp) {
        btnExp.onclick = () => {
          const t = s.tasks.find((x) => x.tpl === 'expedition');
          if (t) t.params.site = sel.id;
          UI.switchTab('council');
        };
      }
      const btnSc = document.getElementById('btn-jump-scout');
      if (btnSc) btnSc.onclick = () => UI.switchTab('council');
      return;
    }

    // 确定当前选中的网格地块与所属区域
    let tile = T && UI.selectedTileId != null ? T.tiles[UI.selectedTileId] : null;
    let d = E.district(tile ? tile.owner : sel.id || UI.selectedDistrict || 'palace') || E.district('palace');
    if (T && (!tile || tile.owner !== d.id)) {
      const owned = T.tilesOf(d.id);
      if (owned.length) {
        tile = owned[0];
        UI.selectedTileId = tile.id;
      }
    }

    const defInfo = D.districts.find((x) => x.id === d.id);
    const housing = E.housing(d);
    const crowded = !d.fallen && d.pop > housing + 0.5;
    const w = s.walls[d.id];
    const defCalc = E.defense(d);
    const isSouthFallen = d.id === 'greyport' && d.fallen;

    // 统计本辖区内的网格地块类型分布，方便玩家一键切换不同性质的地块
    const ownedTiles = T ? T.tilesOf(d.id) : [];
    const typeCounts = {};
    ownedTiles.forEach((ot) => {
      typeCounts[ot.type] = (typeCounts[ot.type] || 0) + 1;
    });
    const terrainChipsHtml = Object.entries(typeCounts)
      .map(([tKey, cnt]) => {
        const td = D.terrainTypes[tKey] || D.terrainTypes.plains;
        const active = tile && tile.type === tKey;
        return `
          <button class="nav-pill ${active ? 'active' : ''}" data-pick-terrain="${tKey}" title="点击切换至本区域内的【${td.name}】网格地块">
            ${td.icon} ${td.name} <small>(${cnt}格)</small>
          </button>
        `;
      })
      .join('');

    // 当前选中网格地块全息探针卡（含独立名称、细分风貌、风物志、四邻协同与专属指令）
    let tileInspectorHtml = '';
    if (tile && D.terrainTypes[tile.type]) {
      const tDef = D.terrainTypes[tile.type];
      const bOnTile = E.buildingAtTile(tile.id);
      const realDistKm = Math.round((tile.r / G.geo.WALL_R[3]) * 480);
      const elevM = Math.round((tile.y || 0) * 6 + 50);
      const syn = T && T.evaluateSynergy ? T.evaluateSynergy(tile, bOnTile ? bOnTile.building.type : null) : { tags: [] };
      const neighbors = T && T.neighborsOf ? T.neighborsOf(tile, false) : [];

      const neighborPillsHtml = neighbors
        .map((nb) => {
          const nDef = D.terrainTypes[nb.type] || D.terrainTypes.plains;
          return `<button class="nav-pill" data-focus-tile="${nb.id}" title="点击跳转至相邻网格 [${nb.i},${nb.j}] ${nb.title || nDef.name}">
            ${nDef.icon} ${nb.badge ? nb.badge.split(' ')[1] || nDef.name : nDef.name} <small>[${nb.i},${nb.j}]</small>
          </button>`;
        })
        .join('');

      // 奇观地块快速探索导航（冰爆晶洞 / 先民遗迹 / 远古虫骸 / 80m巨木）
      const wonderTypes = ['crystal', 'ruins', 'crater', 'giantforest'];
      const wonderPillsHtml = wonderTypes
        .map((wt) => {
          const wd = D.terrainTypes[wt];
          if (!wd) return '';
          return `<button class="nav-pill ${tile.type === wt ? 'active' : ''}" data-jump-wonder="${wt}" title="在全图范围内寻访【${wd.name}】奇观格">
            ${wd.icon} 寻访${wd.name}
          </button>`;
        })
        .join('');

      // 地块专属探索/改造指令卡
      let tileActionHtml = '';
      if (tile.action) {
        const canAct = E.canTileAction ? E.canTileAction(tile.id) : '不可执行';
        const isDone = tile.actionDone || (s.tileMods && s.tileMods[tile.id] && s.tileMods[tile.id].done);
        tileActionHtml = `
          <div class="bldg-slot" style="margin-top:8px;border-color:${isDone ? '#5c6b58' : '#e2b857'};background:${isDone ? 'rgba(40,48,38,0.35)' : 'rgba(226,184,87,0.10)'}">
            <div class="bldg-info">
              <span class="bldg-icon">⚡</span>
              <div>
                <strong>地块专属指令：${tile.action.name}</strong>
                ${isDone ? '<span class="tag-ok">✓ 已完成开发/勘探</span>' : '<span class="tag-warn">★ 可执行</span>'}
                <div class="bldg-desc">${tile.action.desc}</div>
              </div>
            </div>
            ${
              isDone
                ? `<button class="btn-xs" disabled>已执行</button>`
                : `<button class="btn-sm" id="btn-tile-action" ${canAct === true ? '' : 'disabled'} title="${canAct === true ? '立即执行此地块指令' : canAct}">
                    ${canAct === true ? '⚡ 立即执行' : canAct}
                  </button>`
            }
          </div>
        `;
      }

      let tileBldgStatus = '';
      if (bOnTile) {
        const bDef = D.buildings[bOnTile.building.type];
        const canDem = bDef.buildable !== false;
        tileBldgStatus = `
          <div class="bldg-slot" style="margin-top:8px;border-color:#d4af66">
            <div class="bldg-info">
              <span class="bldg-icon">${bOnTile.building.left > 0 ? '🏗' : bDef.icon}</span>
              <div>
                <strong>当前地块建筑：${bDef.name}</strong>
                ${
                  bOnTile.building.left > 0
                    ? `<span class="tag-warn">建造中（余 ${bOnTile.building.left} 回合）</span>`
                    : `<span class="tag-ok">运转中 · 劳力 ${bDef.workers || 0}</span>`
                }
                <div class="bldg-desc">${bDef.desc}</div>
              </div>
            </div>
            ${canDem ? `<button class="btn-xs danger" data-demolish="${bOnTile.index}">拆除</button>` : ''}
          </div>
        `;
      } else {
        tileBldgStatus = `
          <div class="law-effects" style="margin-top:6px">
            ✨ <b>空置地块</b>：${tile.synergyDesc || `可在下方选择契合【${tDef.icon} ${tDef.name}】性质的设施直接在此网格兴建。`}
          </div>
        `;
      }

      tileInspectorHtml = `
        <div class="card-section" style="border-color:rgba(212,175,102,0.65)">
          <div class="section-header">
            <div>
              <span class="ring-tag">🔍 3D 网格地块全息探针 · 坐标 [${tile.i}, ${tile.j}] · 距王都 ${realDistKm} km · 海拔 ${elevM}m</span>
              <h3>${tDef.icon} ${tile.title || tDef.name} <span class="tag-ok" style="margin-left:6px">${tile.badge || tDef.name}</span></h3>
            </div>
            <button class="btn-xs" id="btn-focus-tile">🎯 镜头聚焦此格</button>
          </div>
          <div class="law-effects" style="margin:6px 0;background:rgba(28,24,19,0.75);border-left:3px solid #d4af66;padding:7px 10px;line-height:1.5">
            📜 <b>地块风物志</b>：${tile.lore || tDef.desc}
          </div>
          ${
            syn.tags.length
              ? `<div class="law-effects" style="margin:6px 0;color:#f3d078">
                  ✦ <b>天然禀赋与邻接协同</b>：${syn.tags.join('  ·  ')}
                </div>`
              : ''
          }
          ${tileActionHtml}
          ${tileBldgStatus}
          <div style="margin:8px 0 4px">
            <span class="sub-hint">🧭 四邻接壤网格（点击探查相邻地块与邻接加成）：</span>
            <div class="dist-nav-bar" style="margin-top:4px">${neighborPillsHtml}</div>
          </div>
          <div style="margin:6px 0">
            <span class="sub-hint">📊 本辖区地形网格分布（点击切换同性质空地）：</span>
            <div class="dist-nav-bar" style="margin-top:4px">${terrainChipsHtml}</div>
          </div>
          <div style="margin:6px 0 0">
            <span class="sub-hint">🌟 全境特殊奇观地块寻访（一键巡礼）：</span>
            <div class="dist-nav-bar" style="margin-top:4px">${wonderPillsHtml}</div>
          </div>
        </div>
      `;
    }

    let wallHtml = '';
    if (isSouthFallen) {
      wallHtml = `
        <div class="alert-box danger">
          <h4>💀 南部突出部（希干希纳·灰港城）已沦陷</h4>
          <p>此瓮城外门与内门已被巨型虫族撞破，虫群盘踞于突出部废墟内，每回合不断推高全城虫潮威胁！</p>
          <button class="btn-primary" id="btn-jump-recapture">⚔ 前往议事厅筹备「收复${d.name}」</button>
        </div>
      `;
    } else if (d.ring >= 1 && w) {
      const repCost = E.repairCost();
      const repAmt = E.repairAmount();
      const tideHit =
        s.swarm.tide &&
        s.swarm.tide.targets.find((t) => {
          if (!t.seen) return false;
          let targetD = E.districtAt(3, t.dir);
          while (targetD.fallen && targetD.ring > 0) targetD = E.behind(targetD);
          return targetD.id === d.id;
        });

      wallHtml = `
        <div class="wall-panel">
          <div class="wall-header">
            <div>
              <strong>🧱 ${G.WALL_NAME[d.ring]} · ${d.name}段 ${defInfo && defInfo.isBastion ? '【突出部双门瓮城】' : ''}</strong>
              <span class="sub-hint">综合防御 <b>🛡 ${Math.round(defCalc.total)}</b> (${defCalc.parts.map((p) => `${p[0]}${Math.round(p[1] * 10) / 10}`).join(' + ')})</span>
            </div>
            <button class="btn-sm" id="btn-repair-wall" ${w.integrity >= 100 || s.res.materials < repCost ? 'disabled' : ''}>
              🔧 修墙 (+${repAmt}% / -${repCost}🪨)
            </button>
          </div>
          ${
            tideHit
              ? `<div class="alert-box danger compact">⚠ <b>即将受袭</b>：${s.swarm.nextTide} 回合后虫潮强度 <b>${tideHit.strength}</b> vs 当前防御 <b>${Math.round(defCalc.total)}</b> ${
                  defCalc.total >= tideHit.strength ? '（预计可守住）' : '（⚠️ 防御不足，请增派驻军或建重炮塔！）'
                }</div>`
              : ''
          }
          <div class="wall-bar-wrap">
            <span>墙体耐久 ${Math.round(w.integrity)}%</span>
            <div class="meter-bar"><div class="meter-fill wall" style="width:${w.integrity}%"></div></div>
          </div>
          <div class="garrison-row">
            <span>⚔ 城墙守军：<b>${w.garrison}</b> 兵力 <small>(王都预备兵：${s.troopsPool})</small></span>
            <div class="btn-group">
              <button class="btn-xs" data-gar="-5" ${w.garrison <= 0 ? 'disabled' : ''}>-5</button>
              <button class="btn-xs" data-gar="-1" ${w.garrison <= 0 ? 'disabled' : ''}>-1</button>
              <button class="btn-xs" data-gar="1" ${s.troopsPool <= 0 ? 'disabled' : ''}>+1</button>
              <button class="btn-xs" data-gar="5" ${s.troopsPool <= 0 ? 'disabled' : ''}>+5</button>
            </div>
          </div>
        </div>
      `;
    }

    const existingHtml = d.buildings
      .map((b, idx) => {
        const bDef = D.buildings[b.type];
        const canDemolish = bDef.buildable !== false;
        const bTile = b.tileId != null && T ? T.tiles[b.tileId] : null;
        const bTileDef = bTile ? D.terrainTypes[bTile.type] : null;
        const locBadge = bDef.onWall
          ? `<span class="tag-ok">🧱 50m墙顶设施</span>`
          : bTile
          ? `<span class="tag-ok" style="cursor:pointer" data-focus-tile="${bTile.id}">📍 网格[${bTile.i},${bTile.j}] ${bTileDef ? bTileDef.icon + bTileDef.name : ''}</span>`
          : '';
        return `
          <div class="bldg-slot">
            <div class="bldg-info">
              <span class="bldg-icon">${b.left > 0 ? '🏗' : bDef.icon}</span>
              <div>
                <strong>${bDef.name}</strong>
                ${locBadge}
                ${b.left > 0 ? `<span class="tag-warn">建造中（余 ${b.left} 回合）</span>` : `<span class="tag-ok">运转中 · 劳力 ${bDef.workers || 0}</span>`}
                <div class="bldg-desc">${bDef.desc}</div>
              </div>
            </div>
            ${canDemolish ? `<button class="btn-xs danger" data-demolish="${idx}">拆除</button>` : ''}
          </div>
        `;
      })
      .join('');

    let buildCatalogHtml = '';
    if (!d.fallen) {
      const candidates = Object.entries(D.buildings).filter(
        ([, bDef]) => bDef.buildable !== false && bDef.rings && bDef.rings.includes(d.ring)
      );
      // 优先把契合当前选中网格地形的建筑排在前面
      candidates.sort(([, aDef], [, bDef]) => {
        const aMatch = tile && aDef.terrain && aDef.terrain.includes(tile.type) ? 1 : 0;
        const bMatch = tile && bDef.terrain && bDef.terrain.includes(tile.type) ? 1 : 0;
        return bMatch - aMatch;
      });

      buildCatalogHtml = candidates
        .map(([type, bDef]) => {
          const checkOnTile = tile && !bDef.onWall ? E.canBuild(d, type, tile.id) : E.canBuild(d, type);
          const checkGeneral = E.canBuild(d, type);
          const costStr = Object.entries(bDef.cost || {})
            .map(([k, v]) => `${G.RES[k].icon}${v}`)
            .join(' ');
          const terrainReqText = bDef.onWall
            ? '🧱 建于50m城墙顶部'
            : bDef.terrain
            ? `🗺️ 适配地块：${bDef.terrain.map((t) => D.terrainTypes[t].icon + D.terrainTypes[t].name).join(' / ')}`
            : '🗺️ 任意平地网格';
          const matchesCurrentTile = tile && !bDef.onWall && bDef.terrain && bDef.terrain.includes(tile.type);

          return `
            <div class="build-card ${checkGeneral === true ? '' : 'disabled'}" style="${matchesCurrentTile ? 'border-color:#d4af66;background:rgba(212,175,102,0.08)' : ''}">
              <div class="build-card-top">
                <strong>${bDef.icon} ${bDef.name} ${matchesCurrentTile ? '<small class="pos">★契合当前地块</small>' : ''}</strong>
                <span class="cost-tag">${costStr} · ⏱${bDef.time}回合</span>
              </div>
              <p>${bDef.desc} <small>(劳力 ${bDef.workers || 0})</small></p>
              <div class="sub-hint" style="margin-bottom:6px">${terrainReqText}</div>
              ${
                checkOnTile === true
                  ? `<button class="btn-sm" data-build-tile="${type}">
                      🔨 ${bDef.onWall ? '在城墙顶部兴建' : `在当前网格 [${tile.i},${tile.j}] 兴建`}
                    </button>`
                  : checkGeneral === true
                  ? `<button class="btn-sm" data-build-auto="${type}" title="${checkOnTile}，点击将自动选定本区内匹配的网格兴建">
                      🔨 自动选配${bDef.terrain ? D.terrainTypes[bDef.terrain[0]].name : ''}网格兴建
                    </button>`
                  : `<button class="btn-sm" disabled>${checkGeneral}</button>`
              }
            </div>
          `;
        })
        .join('');
    }

    const districtNav = s.districts
      .map((x) => {
        const isOnlyFallen = x.id === 'greyport' && x.fallen;
        return `<button class="nav-pill ${x.id === d.id ? 'active' : ''} ${isOnlyFallen ? 'fallen' : ''}" data-sel-dist="${x.id}">
          ${isOnlyFallen ? '🔥 ' : x.isBastion ? '🛡️ ' : ''}${x.name}${isOnlyFallen ? '【沦陷区】' : ''}
        </button>`;
      })
      .join('');

    const rSpec = D.wallSpecs && D.wallSpecs.rings[d.ring];
    const geoNote =
      defInfo && defInfo.areaNote
        ? defInfo.areaNote
        : rSpec
        ? `半径 ${rSpec.radiusKm}km · 面积 ${(rSpec.areaKm2 / 10000).toFixed(1)}万km² (${rSpec.share})`
        : '';

    container.innerHTML = `
      <div class="dist-nav-bar">${districtNav}</div>
      ${tileInspectorHtml}
      <div class="card-section">
        <div class="section-header">
          <div>
            <span class="ring-tag">${G.RING_NAME[d.ring]} ${defInfo && defInfo.isBastion ? '· 【诱饵型双门突出部】' : '· 【墙内网格腹地】'} · 建筑槽 ${d.buildings.length}/${d.slots}</span>
            <h3>${d.name} ${defInfo && defInfo.aotName ? `<small class="sub-hint">(${defInfo.aotName})</small>` : ''}</h3>
          </div>
          ${
            !d.fallen
              ? `<div class="pop-badge ${crowded ? 'crowded' : ''}">
                  👥 人口 <b>${Math.round(d.pop)}</b> / 住房 ${housing}百 ${crowded ? '⚠️拥挤' : ''}
                </div>`
              : ''
          }
        </div>
        ${geoNote ? `<div class="law-effects" style="margin-bottom:6px">📐 地理参数：<b>${geoNote}</b> · 墙高50m / 墙厚10m / 地下埋深≥10m</div>` : ''}
        <p class="desc-text">${defInfo ? defInfo.desc : ''}</p>
        ${wallHtml}
      </div>

      ${
        !d.fallen
          ? `
        <div class="card-section">
          <h4>🔨 按网格地块性质兴建设施（优先显示契合【${tile && D.terrainTypes[tile.type] ? D.terrainTypes[tile.type].name : '当前地块'}】的项目）</h4>
          <div class="build-grid">${buildCatalogHtml}</div>
        </div>
        <div class="card-section">
          <h4>🏛 本辖区已建成的网格设施 (${d.buildings.length} / ${d.slots})</h4>
          <div class="bldg-list">${existingHtml}</div>
        </div>
      `
          : ''
      }
    `;

    container.querySelectorAll('[data-sel-dist]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-sel-dist');
        UI.selectDistrict(id, true);
      };
    });

    container.querySelectorAll('[data-pick-terrain]').forEach((btn) => {
      btn.onclick = () => {
        const tKey = btn.getAttribute('data-pick-terrain');
        const matches = ownedTiles.filter((ot) => ot.type === tKey);
        if (!matches.length) return;
        // 优先选择尚未建造建筑的该类型地块
        const free = matches.filter((ot) => !E.buildingAtTile(ot.id));
        const pool = free.length ? free : matches;
        const curIdx = pool.findIndex((ot) => ot.id === UI.selectedTileId);
        const picked = pool[(curIdx + 1) % pool.length];
        UI.selectTile(picked.id, true);
      };
    });

    const btnFocusTile = document.getElementById('btn-focus-tile');
    if (btnFocusTile && tile) {
      btnFocusTile.onclick = () => {
        G.map.focusTile(tile.id, 1.85);
      };
    }

    const btnTileAction = document.getElementById('btn-tile-action');
    if (btnTileAction && tile) {
      btnTileAction.onclick = () => {
        if (E.executeTileAction(tile.id)) {
          UI.renderAll();
        }
      };
    }

    container.querySelectorAll('[data-jump-wonder]').forEach((btn) => {
      btn.onclick = () => {
        const wType = btn.getAttribute('data-jump-wonder');
        if (!T || !T.tiles) return;
        const matches = T.tiles.filter((ot) => ot.type === wType);
        if (!matches.length) return;
        const curIdx = matches.findIndex((ot) => ot.id === UI.selectedTileId);
        const picked = matches[(curIdx + 1) % matches.length];
        UI.selectTile(picked.id, true);
      };
    });

    container.querySelectorAll('[data-focus-tile]').forEach((el) => {
      el.onclick = () => {
        const tid = parseInt(el.getAttribute('data-focus-tile'), 10);
        UI.selectTile(tid, true);
      };
    });

    const btnRecap = document.getElementById('btn-jump-recapture');
    if (btnRecap) {
      btnRecap.onclick = () => {
        const t = s.tasks.find((x) => x.tpl === 'recapture');
        if (t) t.params.fallen = d.id;
        UI.switchTab('council');
      };
    }

    const btnRepair = document.getElementById('btn-repair-wall');
    if (btnRepair) {
      btnRepair.onclick = () => {
        if (E.repair(d.id)) UI.renderAll();
      };
    }

    container.querySelectorAll('[data-gar]').forEach((btn) => {
      btn.onclick = () => {
        const delta = parseInt(btn.getAttribute('data-gar'), 10);
        E.setGarrison(d.id, delta);
        UI.renderAll();
      };
    });

    container.querySelectorAll('[data-demolish]').forEach((btn) => {
      btn.onclick = () => {
        const idx = parseInt(btn.getAttribute('data-demolish'), 10);
        E.demolish(d.id, idx);
        UI.renderAll();
      };
    });

    container.querySelectorAll('[data-build-tile]').forEach((btn) => {
      btn.onclick = () => {
        const type = btn.getAttribute('data-build-tile');
        if (E.build(d.id, type, tile ? tile.id : null)) {
          UI.saveAll();
          UI.renderAll();
        }
      };
    });

    container.querySelectorAll('[data-build-auto]').forEach((btn) => {
      btn.onclick = () => {
        const type = btn.getAttribute('data-build-auto');
        if (E.build(d.id, type, null)) {
          const lastB = d.buildings[d.buildings.length - 1];
          if (lastB && lastB.tileId != null) {
            UI.selectedTileId = lastB.tileId;
            G.map.focusTile(lastB.tileId);
          }
          UI.saveAll();
          UI.renderAll();
        }
      };
    });
  }

  /* ------------------------------------------------------------
   * 正篇 Tab 2: 议事厅与人物卡
   * ------------------------------------------------------------ */
  function renderCouncilTab(container) {
    const s = G.state;

    const charCardsHtml = s.chars
      .map((c) => {
        const def = D.characters[c.id];
        const assignedTask = s.tasks.find((t) => t.assigned.includes(c.id));
        const avail = E.charAvailable(c);
        const isSel = UI.selectedCharId === c.id;
        const facName = c.faction && D.factions[c.faction] ? D.factions[c.faction].name : '无派系';

        let statusBadge = '';
        if (c.status === 'dead') statusBadge = `<span class="char-status dead">💀 ${c.reason || '已故'}</span>`;
        else if (c.status === 'prisoner') statusBadge = `<span class="char-status prisoner">⛓ 阶下囚</span>`;
        else if (c.injured > 0) statusBadge = `<span class="char-status injured">🩸 受伤(${c.injured}回合)</span>`;
        else if (assignedTask) statusBadge = `<span class="char-status busy">📌 ${D.tasks[assignedTask.tpl].name}</span>`;
        else statusBadge = `<span class="char-status ready">✔ 待命</span>`;

        return `
          <div class="char-card ${avail ? 'avail' : 'unavail'} ${isSel ? 'selected' : ''}" data-char-card="${c.id}" title="${def.bio}">
            <div class="char-card-head">
              ${UI.renderPortrait(c.id, def.portrait)}
              <div class="char-title-box">
                <strong>${c.name}</strong>
                <small>${def.title} · ${facName}</small>
              </div>
              ${statusBadge}
            </div>
            <div class="char-attrs">
              <span>⚔ <b>${c.martial}</b></span>
              <span>♟ <b>${c.intrigue}</b></span>
              <span>✦ <b>${c.charisma}</b></span>
              <span>✎ <b>${c.scholarship}</b></span>
            </div>
            <div class="char-foot">
              <span>忠诚 <b>${Math.round(c.loyalty)}</b></span>
              <span class="trait-tags">${(def.traits || []).map((t) => `<em>${t}</em>`).join('')}</span>
            </div>
          </div>
        `;
      })
      .join('');

    const sortedTasks = s.tasks.slice().sort((a, b) => (b.deadline ? 1 : 0) - (a.deadline ? 1 : 0));

    const tasksHtml = sortedTasks
      .map((inst) => {
        const def = D.tasks[inst.tpl];
        const odds = E.taskOdds(inst);
        const pct = Math.round(odds.p * 100);

        let paramHtml = '';
        if (def.param === 'faction') {
          const opts = Object.entries(D.factions)
            .map(([fid, f]) => `<option value="${fid}" ${inst.params.faction === fid ? 'selected' : ''}>${f.name} (支持 ${Math.round(s.factions[fid].approval)})</option>`)
            .join('');
          paramHtml = `<div class="task-param"><label>目标派系：</label><select data-task-param="${inst.uid}" data-param-key="faction">${opts}</select></div>`;
        } else if (def.param === 'site') {
          const siteIds = E.expeditionSites();
          if (siteIds.length) {
            const opts = siteIds
              .map((sid) => `<option value="${sid}" ${inst.params.site === sid ? 'selected' : ''}>${D.sites[sid].icon} ${D.sites[sid].name} (需${D.sites[sid].need}成功 / ⚔${D.sites[sid].troops}兵)</option>`)
              .join('');
            paramHtml = `<div class="task-param"><label>远征目标：</label><select data-task-param="${inst.uid}" data-param-key="site">${opts}</select></div>`;
          } else {
            paramHtml = `<div class="task-param warn">尚无可远征的已知遗址（请先执行「墙外侦察」）</div>`;
          }
        } else if (def.param === 'fallen') {
          const fallenList = s.districts.filter((d) => d.fallen && d.ring === 3);
          const opts = fallenList
            .map((d) => `<option value="${d.id}" ${inst.params.fallen === d.id ? 'selected' : ''}>${d.name}</option>`)
            .join('');
          paramHtml = `<div class="task-param"><label>收复目标：</label><select data-task-param="${inst.uid}" data-param-key="fallen">${opts}</select></div>`;
        }

        const slotsHtml = def.slots
          .map((sl, sIdx) => {
            const cid = inst.assigned[sIdx];
            const ch = cid ? E.char(cid) : null;
            const attrInfo = G.ATTR[sl.attr];
            const availChars = s.chars.filter((c) => E.charAvailable(c));
            const selectOpts =
              `<option value="">— 指派${sl.label} (${attrInfo.icon}${attrInfo.name}) —</option>` +
              availChars
                .map((c) => {
                  const busyOther = s.tasks.some((t) => t.uid !== inst.uid && t.assigned.includes(c.id));
                  return `<option value="${c.id}" ${c.id === cid ? 'selected' : ''}>${c.name} (${attrInfo.icon}${c[sl.attr]}${busyOther ? ' · 已在他处' : ''})</option>`;
                })
                .join('');

            return `
              <div class="task-slot ${ch ? 'filled' : ''}" data-slot-click="${inst.uid}:${sIdx}">
                <div class="slot-head">
                  <span>${sl.label} ${sl.optional ? '<small>(可选)</small>' : '<small>(主将)</small>'}</span>
                  <span class="attr-tag">${attrInfo.icon} ${attrInfo.name} ${ch ? `+${ch[sl.attr]}🎲` : ''}</span>
                </div>
                <select class="slot-select" data-slot-select="${inst.uid}:${sIdx}">
                  ${selectOpts}
                </select>
              </div>
            `;
          })
          .join('');

        return `
          <div class="task-card ${inst.deadline ? 'crisis' : ''} ${odds.ready ? 'ready' : ''}">
            <div class="task-head">
              <div>
                <span class="task-icon">${def.icon}</span>
                <strong>${def.name}</strong>
                ${inst.deadline ? `<span class="deadline-tag">⏳ 限时 ${inst.deadline - s.turn} 回合</span>` : ''}
                ${odds.troops ? `<span class="troop-tag ${s.troopsPool < odds.troops ? 'neg' : ''}">⚔ 需预备兵 ${odds.troops}</span>` : ''}
              </div>
              <div class="task-actions">
                <button class="btn-xs" data-auto-task="${inst.uid}">⚡ 最优指派</button>
                ${odds.ready ? `<button class="btn-xs" data-clear-task="${inst.uid}">清空</button>` : ''}
              </div>
            </div>
            <p class="task-desc">${def.desc}</p>
            ${paramHtml}
            <div class="task-slots-row">${slotsHtml}</div>
            <div class="task-odds-bar">
              <span>🎲 骰池：<b>${odds.dice}</b> 颗 (掷出5或6为成功)</span>
              <span>🎯 需求：<b>${odds.need}</b> 次成功</span>
              <span class="odds-pct ${pct >= 70 ? 'good' : pct >= 40 ? 'mid' : 'low'}">
                ${odds.ready ? `预计成功率 <b>${pct}%</b>` : '未指派人物'}
              </span>
            </div>
          </div>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="card-section">
        <div class="section-header">
          <div>
            <h4>🃏 议事厅核心人物手牌</h4>
            <p class="sub-hint">点选人物卡再点下方槽位，或点击事务右上角「⚡ 最优指派」。每点属性提供 1 颗六面骰（5、6 计为成功）。</p>
          </div>
        </div>
        <div class="char-hand-grid">${charCardsHtml}</div>
      </div>

      <div class="card-section">
        <h4>📋 本回合议事厅事务（结束回合时掷骰结算）</h4>
        <div class="task-list">${tasksHtml}</div>
      </div>
    `;

    container.querySelectorAll('[data-char-card]').forEach((card) => {
      card.onclick = () => {
        const cid = card.getAttribute('data-char-card');
        const c = E.char(cid);
        if (!c || !E.charAvailable(c)) return;
        UI.selectedCharId = UI.selectedCharId === cid ? null : cid;
        renderCouncilTab(container);
      };
    });

    container.querySelectorAll('[data-slot-select]').forEach((sel) => {
      sel.onchange = (e) => {
        e.stopPropagation();
        const [uid, sIdx] = sel.getAttribute('data-slot-select').split(':');
        E.assign(uid, parseInt(sIdx, 10), sel.value || null);
        UI.selectedCharId = null;
        UI.renderAll();
      };
    });

    container.querySelectorAll('[data-slot-click]').forEach((box) => {
      box.onclick = (e) => {
        if (e.target.tagName === 'SELECT' || !UI.selectedCharId) return;
        const [uid, sIdx] = box.getAttribute('data-slot-click').split(':');
        E.assign(uid, parseInt(sIdx, 10), UI.selectedCharId);
        UI.selectedCharId = null;
        UI.renderAll();
      };
    });

    container.querySelectorAll('[data-task-param]').forEach((sel) => {
      sel.onchange = () => {
        const uid = sel.getAttribute('data-task-param');
        const key = sel.getAttribute('data-param-key');
        const inst = s.tasks.find((x) => x.uid === uid);
        if (inst) {
          inst.params[key] = sel.value;
          UI.renderAll();
        }
      };
    });

    container.querySelectorAll('[data-auto-task]').forEach((btn) => {
      btn.onclick = () => {
        const uid = btn.getAttribute('data-auto-task');
        const inst = s.tasks.find((x) => x.uid === uid);
        if (!inst) return;
        const def = D.tasks[inst.tpl];
        def.slots.forEach((sl, sIdx) => {
          const free = s.chars
            .filter((c) => E.charAvailable(c) && !s.tasks.some((t) => t.assigned.includes(c.id)))
            .sort((a, b) => b[sl.attr] - a[sl.attr]);
          if (free[0]) E.assign(uid, sIdx, free[0].id);
        });
        UI.renderAll();
      };
    });

    container.querySelectorAll('[data-clear-task]').forEach((btn) => {
      btn.onclick = () => {
        const uid = btn.getAttribute('data-clear-task');
        const inst = s.tasks.find((x) => x.uid === uid);
        if (inst) {
          inst.assigned = inst.assigned.map(() => null);
          UI.renderAll();
        }
      };
    });
  }

  /* ------------------------------------------------------------
   * 正篇 Tab 3: 科技与溯源
   * ------------------------------------------------------------ */
  function renderTechTab(container) {
    const s = G.state;
    const y = E.computeYields();
    const curId = s.research.current;
    const curTech = curId ? D.techs[curId] : null;
    const curProg = curId ? Math.round((s.research.progress[curId] || 0) * 10) / 10 : 0;

    const branchesHtml = D.techBranches
      .map((br) => {
        const techs = Object.entries(D.techs)
          .filter(([, t]) => t.branch === br.id)
          .sort((a, b) => a[1].tier - b[1].tier);

        const cards = techs
          .map(([id, t]) => {
            const st = E.techState(id);
            const isCur = s.research.current === id;
            const prog = Math.round((s.research.progress[id] || 0) * 10) / 10;
            const pct = Math.min(100, Math.round((prog / t.cost) * 100));
            const reqNames = t.req.map((r) => D.techs[r].name).join('、');

            return `
              <div class="tech-node ${st === 'done' ? 'done' : st === true ? 'avail' : 'locked'} ${isCur ? 'current' : ''}">
                <div class="tech-node-top">
                  <strong>T${t.tier} · ${t.name}</strong>
                  <span class="tech-cost">${st === 'done' ? '✔ 已掌握' : `${prog}/${t.cost} 📜`}</span>
                </div>
                <p>${t.desc}</p>
                <div class="tech-meta">
                  ${reqNames ? `<small>前置：${reqNames}</small>` : '<small>基础研究</small>'}
                  ${t.lore ? `<span class="chip lore">解锁史卷</span>` : ''}
                </div>
                ${
                  st !== 'done'
                    ? `
                  <div class="meter-bar thin"><div class="meter-fill tech" style="width:${pct}%"></div></div>
                  <button class="btn-xs ${isCur ? 'active' : ''}" data-research="${id}" ${st === true ? '' : 'disabled'}>
                    ${isCur ? '🔬 正在研究' : st === true ? '选择研究' : st}
                  </button>
                `
                    : ''
                }
              </div>
            `;
          })
          .join('');

        return `
          <div class="tech-branch-block">
            <div class="branch-title" style="border-left: 4px solid ${br.color}">
              <h4>${br.name}分支</h4>
            </div>
            <div class="tech-row">${cards}</div>
          </div>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="card-section">
        <div class="section-header">
          <div>
            <h4>🔬 当前研究项目：${curTech ? curTech.name : '未选择（请选择下方科技）'}</h4>
            <p class="sub-hint">每回合学识产出：<b>+${Math.round(y.research * 10) / 10} 📜</b></p>
          </div>
          ${
            curTech
              ? `<div class="tech-prog-pill">${curProg} / ${curTech.cost} 📜 (约 ${Math.max(1, Math.ceil((curTech.cost - curProg) / Math.max(1, y.research)))} 回合)</div>`
              : ''
          }
        </div>
      </div>
      ${branchesHtml}
    `;

    container.querySelectorAll('[data-research]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-research');
        E.setResearch(id);
        UI.renderAll();
      };
    });
  }

  /* ------------------------------------------------------------
   * 正篇 Tab 4: 法典与政体
   * ------------------------------------------------------------ */
  function renderLawsTab(container) {
    const s = G.state;
    const canSignThisTurn = s.lawSignedTurn !== s.turn;

    const catsHtml = D.lawCategories
      .map((cat) => {
        const activeOpt = s.laws[cat.id];
        const optsHtml = Object.entries(cat.options)
          .map(([optKey, opt]) => {
            const isAct = activeOpt === optKey;
            const check = E.canSign(cat.id, optKey);
            const cost = E.lawCost(cat.id, optKey);
            return `
              <div class="law-card ${isAct ? 'active' : ''} ${check === true ? 'avail' : ''}">
                <div class="law-card-top">
                  <strong>${isAct ? '⚖️ ' : ''}${opt.name}</strong>
                  ${isAct ? '<span class="tag-ok">现行法典</span>' : `<span class="cost-tag">⚖️ ${cost} 政令</span>`}
                </div>
                <p>${opt.desc}</p>
                ${opt.onSign ? `<div class="law-effects">签署立效：${G.describeEffects(opt.onSign)}</div>` : ''}
                ${opt.perTurn ? `<div class="law-effects">每回合：${G.describeEffects(opt.perTurn)}</div>` : ''}
                ${
                  !isAct
                    ? `<button class="btn-xs" data-sign-law="${cat.id}:${optKey}" ${check === true ? '' : 'disabled'}>
                        ${check === true ? '🖋 签署颁布' : check}
                      </button>`
                    : ''
                }
              </div>
            `;
          })
          .join('');

        return `
          <div class="card-section">
            <div class="section-header">
              <div>
                <h4>${cat.icon} ${cat.name}</h4>
                <p class="sub-hint">${cat.desc}</p>
              </div>
            </div>
            <div class="law-grid">${optsHtml}</div>
          </div>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="card-section compact">
        <div class="section-header">
          <span>⚖️ 可用政令：<b>${Math.round(s.res.influence)}</b></span>
          <span class="sub-hint">${canSignThisTurn ? '✔ 本回合可签署一条新法令或政体改革' : '⏳ 本回合已颁布过法令，请待下回合'}</span>
        </div>
      </div>
      ${catsHtml}
    `;

    container.querySelectorAll('[data-sign-law]').forEach((btn) => {
      btn.onclick = () => {
        const [cat, opt] = btn.getAttribute('data-sign-law').split(':');
        if (E.sign(cat, opt)) UI.renderAll();
      };
    });
  }

  /* ------------------------------------------------------------
   * 正篇 Tab 5: 派系与史卷（含城墙守卫军支线进度）
   * ------------------------------------------------------------ */
  function renderFactionsTab(container) {
    const s = G.state;

    const powerBarHtml = Object.entries(D.factions)
      .map(([fid, f]) => {
        const pw = s.factions[fid] ? s.factions[fid].power : 15;
        return `<div class="power-seg" style="width:${pw}%; background:${f.color}" title="${f.name} 影响力 ${pw}%">${f.icon}${pw}%</div>`;
      })
      .join('');

    const facCardsHtml = Object.entries(D.factions)
      .map(([fid, f]) => {
        const st = s.factions[fid] || { approval: 50, power: 15 };
        const app = Math.round(st.approval);
        const stateText =
          app >= 70 ? '🟢 鼎力支持（获得全局加成）' : app <= 25 ? '🔴 敌视不满（触发危机）' : '🟡 观望中立';
        return `
          <div class="fac-card">
            <div class="fac-head">
              <div>
                <span class="fac-icon" style="color:${f.color}">${f.icon}</span>
                <strong>${f.name}</strong>
                <small>影响力 ${st.power}%</small>
              </div>
              <span class="fac-app ${app >= 70 ? 'good' : app <= 25 ? 'bad' : ''}">支持度 <b>${app}</b> · ${stateText}</span>
            </div>
            <div class="meter-bar"><div class="meter-fill" style="width:${app}%; background:${f.color}"></div></div>
            <p class="fac-desc">${f.desc}</p>
            <div class="fac-wants"><b>核心诉求：</b>${f.wants}</div>
          </div>
        `;
      })
      .join('');

    const promisesHtml = s.promises.length
      ? s.promises
          .map((p) => {
            const def = D.promises[p.id];
            return `
              <div class="promise-item">
                <span>🤝 <b>${def.name}</b> (${D.factions[def.fac].name})</span>
                <span class="deadline-tag">剩余 ${p.deadline - s.turn} 回合</span>
              </div>
            `;
          })
          .join('')
      : '<p class="sub-hint">当前没有待兑现的派系承诺。</p>';

    const truthsHtml = D.loreTruths
      .map((tr) => {
        const count = tr.need.filter((k) => s.lore.includes(k)).length;
        const done = count === tr.need.length;
        return `
          <div class="truth-pill ${done ? 'done' : ''}">
            <span>${done ? '🔓' : '🔒'} ${tr.name}</span>
            <b>${count} / ${tr.need.length}</b>
          </div>
        `;
      })
      .join('');

    const allLore = Object.entries(D.lore).sort((a, b) => a[1].order - b[1].order);
    if (!UI.activeLoreId && s.lore.length) UI.activeLoreId = s.lore[s.lore.length - 1];

    const loreListHtml = allLore
      .map(([lid, l]) => {
        const unlocked = s.lore.includes(lid);
        const active = UI.activeLoreId === lid && unlocked;
        return `
          <button class="lore-item-btn ${unlocked ? 'unlocked' : 'locked'} ${active ? 'active' : ''}" data-lore-id="${lid}" ${unlocked ? '' : 'disabled'}>
            <span>${unlocked ? `📜 《${l.title}》` : `❓ 未知史卷 (${l.source})`}</span>
          </button>
        `;
      })
      .join('');

    const activeLore = UI.activeLoreId && s.lore.includes(UI.activeLoreId) ? D.lore[UI.activeLoreId] : null;
    const loreReaderHtml = activeLore
      ? `
        <div class="lore-reader">
          <h4>📜 《${activeLore.title}》</h4>
          <div class="lore-source">来源：${activeLore.source}</div>
          <div class="lore-body">${activeLore.text.replace(/\n/g, '<br>')}</div>
        </div>
      `
      : `<div class="lore-reader empty">通过研究「真相」分支科技、推进「城墙守卫军」支线、派遣墙外远征或审讯末代王子，逐步揭开三道百米巨墙与王族百年的真正秘密。</div>`;

    const logHtml = s.log
      .slice(0, 25)
      .map((item) => `<div class="log-line ${item.type}"><span>[第${item.turn}回合]</span> ${item.text}</div>`)
      .join('');

    container.innerHTML = `
      <div class="card-section">
        <h4>🏛 六大势力与城墙守卫军格局</h4>
        <div class="power-bar">${powerBarHtml}</div>
        <div class="fac-list">${facCardsHtml}</div>
      </div>

      <div class="card-section">
        <h4>⏳ 待兑现承诺</h4>
        ${promisesHtml}
      </div>

      <div class="card-section">
        <h4>🕯 城墙真相与史卷 (${s.lore.length} / ${allLore.length})</h4>
        <div class="truth-grid">${truthsHtml}</div>
        <div class="lore-split">
          <div class="lore-sidebar">${loreListHtml}</div>
          ${loreReaderHtml}
        </div>
      </div>

      <div class="card-section">
        <h4>📖 灰烬编年史</h4>
        <div class="log-box">${logHtml}</div>
      </div>
    `;

    container.querySelectorAll('[data-lore-id]').forEach((btn) => {
      btn.onclick = () => {
        UI.activeLoreId = btn.getAttribute('data-lore-id');
        renderFactionsTab(container);
      };
    });
  }

  /* ======================= 弹窗系统 ======================= */
  UI.checkModals = function () {
    if (UI.isPrologue()) return;
    const s = G.state;
    if (s.gameOver) {
      UI.showEndingModal(false);
      return;
    }
    if (s.victory && !s.ended) {
      UI.showEndingModal(true);
      return;
    }
    if (s.eventQueue.length > 0) {
      UI.showEventModal(s.eventQueue[0]);
    } else {
      UI.closeModal();
    }
  };

  UI.closeModal = function () {
    const m = document.getElementById('modal-overlay');
    if (m) m.classList.add('hidden');
  };

  UI.showEventModal = function (evId) {
    const ev = E.eventDef(evId);
    if (!ev) return;
    const overlay = document.getElementById('modal-overlay');
    const box = document.getElementById('modal-box');
    overlay.classList.remove('hidden');

    const optsHtml = ev.options
      .map((opt, idx) => {
        const allow = E.optionAllowed(opt);
        const effDesc = G.describeEffects(typeof opt.effects === 'function' ? opt.effects(G.state) : opt.effects);
        return `
          <button class="event-opt-btn ${allow === true ? '' : 'disabled'}" data-ev-opt="${idx}" ${allow === true ? '' : 'disabled'}>
            <div class="opt-main">${opt.text}</div>
            ${effDesc ? `<div class="opt-effects">${effDesc}</div>` : ''}
            ${opt.tip ? `<div class="opt-tip">${opt.tip}</div>` : ''}
            ${allow !== true ? `<div class="opt-req">🔒 ${allow}</div>` : ''}
          </button>
        `;
      })
      .join('');

    box.innerHTML = `
      <div class="modal-header event">
        <span class="ev-icon">${ev.icon || '📜'}</span>
        <div>
          <span class="modal-tag">历史事件 · 第 ${G.state.turn} 回合</span>
          <h3>${ev.title}</h3>
        </div>
      </div>
      <div class="modal-body">
        <div class="event-narrative">${ev.text.replace(/\n/g, '<br>')}</div>
        <div class="event-options">${optsHtml}</div>
      </div>
    `;

    box.querySelectorAll('[data-ev-opt]').forEach((btn) => {
      btn.onclick = () => {
        const idx = parseInt(btn.getAttribute('data-ev-opt'), 10);
        if (E.chooseOption(evId, idx)) {
          UI.saveAll();
          UI.renderAll();
          UI.checkModals();
        }
      };
    });
  };

  UI.showReportModal = function (report) {
    const overlay = document.getElementById('modal-overlay');
    const box = document.getElementById('modal-box');
    overlay.classList.remove('hidden');

    const diceFaces = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

    let tasksHtml = '';
    if (report.tasks.length) {
      tasksHtml =
        `<h4>🎲 议事厅事务检定</h4>` +
        report.tasks
          .map((t) => {
            if (t.expired) {
              return `
                <div class="rep-item bad">
                  <div><strong>${t.icon} ${t.name}</strong> — <span class="neg">期限已过，危机爆发！</span></div>
                  <div class="rep-eff">${t.effects || ''}</div>
                </div>
              `;
            }
            const rollsHtml = (t.rolls || [])
              .map((r) => `<span class="die-face ${r >= 5 ? 'hit' : ''}">${diceFaces[r]}<small>${r}</small></span>`)
              .join('');
            return `
              <div class="rep-item ${t.success ? 'good' : 'bad'}">
                <div class="rep-top">
                  <strong>${t.icon} ${t.name}</strong>
                  <span>执行：${t.chars.join('、')}</span>
                  <span class="${t.success ? 'pos' : 'neg'}">
                    ${t.success ? `✔ 成功 (${t.successes}/${t.need})` : `✖ 失败 (${t.successes || 0}/${t.need})`}
                  </span>
                </div>
                <div class="dice-tray">${rollsHtml || '<span>未掷骰</span>'}</div>
                ${t.effects ? `<div class="rep-eff">${t.effects}</div>` : ''}
                ${t.note ? `<div class="rep-note neg">${t.note}</div>` : ''}
              </div>
            `;
          })
          .join('');
    }

    let tideHtml = '';
    if (report.tide) {
      tideHtml =
        `<h4>🐛 虫潮攻城战报</h4>` +
        report.tide
          .map((r) => {
            if (r.text) return `<div class="rep-item bad">${r.text}</div>`;
            const badge =
              r.outcome === 'held'
                ? '<span class="pos">🛡 成功抵御</span>'
                : r.outcome === 'breach'
                ? '<span class="neg">⚠️ 防线被突破（重创）</span>'
                : '<span class="neg">💀 城墙崩塌，城区陷落！</span>';
            return `
              <div class="rep-item ${r.outcome === 'held' ? 'good' : 'bad'}">
                <div class="rep-top">
                  <strong>${r.district}</strong>
                  <span>虫潮强度 <b>${r.str}</b> vs 城防 <b>${r.def}</b></span>
                  ${badge}
                </div>
                <div class="sub-hint">
                  守军折损：${r.loss || 0} 兵力 ${r.popLoss ? `· 平民伤亡：${r.popLoss}百人` : ''}
                </div>
              </div>
            `;
          })
          .join('');
    }

    let miscHtml = '';
    if (report.techs.length || report.built.length || report.promises.length || report.econ.starving) {
      const items = [];
      report.techs.forEach((id) => items.push(`<li>📜 研究完成：<b>${D.techs[id].name}</b></li>`));
      report.built.forEach((txt) => items.push(`<li>🔨 建筑落成：<b>${txt}</b></li>`));
      report.promises.forEach((p) =>
        items.push(`<li>${p.ok ? '✔ 承诺兑现' : '✖ 承诺违背'}：<b>${p.name}</b> ${p.effects}</li>`)
      );
      if (report.econ.starving) items.push(`<li class="neg">⚠️ 粮食告罄，城中发生饥荒！</li>`);
      miscHtml = `<h4>📌 城市要闻</h4><ul class="rep-list">${items.join('')}</ul>`;
    }

    box.innerHTML = `
      <div class="modal-header">
        <span class="ev-icon">📋</span>
        <div>
          <span class="modal-tag">第 ${report.turn} 回合结算报告</span>
          <h3>月度政令与战报</h3>
        </div>
      </div>
      <div class="modal-body">
        ${tideHtml}
        ${tasksHtml}
        ${miscHtml}
        <div class="modal-footer">
          <button class="btn-primary full-width" id="btn-close-report">继续执政</button>
        </div>
      </div>
    `;

    document.getElementById('btn-close-report').onclick = () => {
      UI.closeModal();
      UI.checkModals();
    };
  };

  UI.showEndingModal = function (isVictory) {
    const s = G.state;
    const overlay = document.getElementById('modal-overlay');
    const box = document.getElementById('modal-box');
    overlay.classList.remove('hidden');

    let title = '';
    let paragraphs = [];

    if (!isVictory) {
      const go = G.GAMEOVER_TEXT[s.gameOver.reason] || { title: '政权覆灭', text: '你的统治走到了尽头。' };
      title = `【败局】${go.title}`;
      paragraphs.push(go.text);
    } else {
      title = s.victory === 'dawn' ? '【真结局】破茧之晨' : '【第一卷完】灰烬之上的新国';
      const govOpt = E.lawOption('gov', s.laws.gov);
      paragraphs.push(
        `新历三年的钟声敲响时，三道百米巨墙依然矗立在大地之上。城中幸存人口约 ${Math.round(E.totalPop()) * 100} 人，历经 ${s.swarm.tideCount} 次大型虫潮而未倒。`
      );
      const govEpilogue = {
        committee: '你始终没有确立正式的宪政，「临时革命委员会」在一次又一次紧急状态中变成了永恒。',
        junta: '灰烬军政府用铁腕与军号重塑了三墙的秩序。饥饿与暴乱被刺刀压回地下，人们活了下来。',
        republic: '三墙议会的辩论声每天都从穹顶大厅传出。小市民、新兴资本家、守卫军代表与旧贵族第一次坐在同一张长桌旁决定城市的命运。',
        monarchy: '艾德里安佩戴着虚位王冠出席庆典，你在王座之侧签署政令。旧贵族与起义者达成了微妙的妥协。',
        theocracy: '守墙祠的烛火照亮了每一条街巷。教团将你奉为神墙的代行者。',
      };
      paragraphs.push(govEpilogue[s.laws.gov] || `你以「${govOpt.name}」统治着这座城市。`);

      if (s.flags.garrisonAwakened) {
        paragraphs.push(
          '而在百米高墙之上，霍克统领率领的城墙守卫军摘下了旧王室的徽章。他们不再为虚幻的神墙而战，而是为了墙后鲜活的人间握紧刀锋。'
        );
      }

      if (s.victory === 'dawn') {
        paragraphs.push(
          '八座母息共鸣塔在荆棘墙顶日夜轰鸣，人工合成的「母息」如无形的屏障笼罩四野。人类终于既不必沦为虫群的食粮，也不必再将同胞送入墙底暗门献祭。'
        );
      } else if (s.flags.ritualSecret) {
        paragraphs.push(
          '没有人知道为什么虫潮变弱了——除了你和守卫墙底暗门的几个人。每当夜深人静，你站在老国王曾站过的地方，听着地底传来缓慢而温热的搏动。'
        );
      } else if (s.flags.ritual) {
        paragraphs.push('抽签箱被安放在集市中央。每一次虫潮前夕，全城在沉默中目送三百名中签者走入墙底暗门。');
      } else if (s.flags.truthPublic) {
        paragraphs.push('你向全城公开了「始母」与「献墙」的真相。人类不再把城墙当作神明，而是开始用科学与双手寻找自己的出路。');
      }

      const gp = E.district('greyport');
      if (gp && !gp.fallen) {
        paragraphs.push('而在曾引发这一切的南部突出部·灰港特区，新播下的麦种已经在焦土上发芽。');
      }
    }

    box.innerHTML = `
      <div class="modal-header">
        <span class="ev-icon">${isVictory ? '🌅' : '💀'}</span>
        <div>
          <span class="modal-tag">${isVictory ? '战役完成' : '战役失败'} · 第 ${s.turn} 回合</span>
          <h3>${title}</h3>
        </div>
      </div>
      <div class="modal-body">
        <div class="event-narrative">${paragraphs.map((p) => `<p>${p}</p>`).join('')}</div>
        <div class="modal-footer split">
          ${isVictory ? `<button class="btn-sm" id="btn-endless">继续无尽模式</button>` : ''}
          <button class="btn-primary" id="btn-restart-ending">重新开始新战役</button>
        </div>
      </div>
    `;

    const btnEnd = document.getElementById('btn-endless');
    if (btnEnd) {
      btnEnd.onclick = () => {
        s.ended = true;
        s.victory = null;
        UI.closeModal();
        UI.renderAll();
      };
    }
    document.getElementById('btn-restart-ending').onclick = () => {
      E.clearSave();
      localStorage.removeItem(PROLOGUE_SAVE_KEY);
      E.newGame();
      P.newPrologue();
      UI.saveAll();
      UI.closeModal();
      UI.renderAll();
    };
  };

  UI.showHelpModal = function () {
    const overlay = document.getElementById('modal-overlay');
    const box = document.getElementById('modal-box');
    overlay.classList.remove('hidden');
    box.innerHTML = `
      <div class="modal-header">
        <span class="ev-icon">📖</span>
        <div>
          <span class="modal-tag">游戏指南</span>
          <h3>《三墙之下：灰烬王座》3D 网格地形与巨人三墙说明</h3>
        </div>
      </div>
      <div class="modal-body">
        <div class="event-narrative">
          <p><b>1. 严格遵循《进击的巨人》三墙几何尺度与12座突出区瓮城：</b><br>
            墙内是直径达 <b>960 km</b>、总面积 <b>72.38万 km²</b> 的广阔国家领土：内墙<b>希娜之墙（半径250km，19.6万km²）</b>、中墙<b>罗塞之墙（半径380km，环带25.7万km²）</b>、外墙<b>玛利亚之墙（半径480km，环带27.0万km²）</b>。每道50m高墙的北、东、南、西各设一座向外突出的双门瓮城「突出区」，目前<b>仅南部突出部（希干希纳·灰港城）为沦陷区</b>。</p>
          <p><b>2. 墙内3D网格化地形系统（无人工扇区分割）：</b><br>
            墙内空间划分为约2400个具有独立性质的网格地块：<b>👑王都城区、🏰城壁都市、🏘️村镇聚落、🛤️干道驿路、🌉石拱桥、🌊内陆水道、💧内陆湖泊、⛰️崇山矿脉、🌄丘陵台地、🌲林地、🌳80m巨大树之森、🌾开垦农田、🌿广袤草原</b>。单击任意网格即可查看地形、海拔并在契合性质的地块上兴建设施（如在水域建渔港、山地建采石场、森林建伐木场、农田/草原建农庄）。</p>
          <p><b>3. 3D 视角与操控系统：</b><br>
            · <b>鼠标操作</b>：单击选定网格地块，<b>双击任意网格平滑聚焦</b>；左键拖拽平移（或点击底部切换为左键旋转），右键拖拽 360° 旋转俯仰；<b>滚轮朝鼠标指针指向的地面点精准缩放</b>。<br>
            · <b>键盘与罗盘</b>：支持 <b>WASD / 方向键</b> 平移镜头、<b>Q / E</b> 旋转方位、<b>R / F</b> 调节俯仰角、<b>G</b> 切换网格线、<b>Home</b> 复位视角；也可直接点击画面右上角 <b>3D罗盘 (N/E/S/W)</b> 快速对准方向。</p>
          <p><b>4. 序章兼新手教程与城墙守卫军支线：</b><br>
            南部突出部陷落后，你携<b>【你自己】</b>与<b>【南部特区难民】</b>两张初始手牌起步，联合小市民、资本家、前线军队、开明贵族与<b>城墙守卫军</b>一路杀向王都，并在执政后揭开三道50m巨墙与「始母」的终极秘密。</p>
        </div>
        <div class="modal-footer">
          <button class="btn-primary full-width" id="btn-close-help">明白了</button>
        </div>
      </div>
    `;
    document.getElementById('btn-close-help').onclick = () => UI.closeModal();
  };
})();
