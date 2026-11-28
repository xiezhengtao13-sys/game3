/* ============================================================
 * 科技树（文明6式）：四条分支
 * mods：被动加成；lore：完成时解锁史卷；unlock：解锁建筑/政体（仅用于说明）
 * ============================================================ */
(function () {
  G.data.techBranches = [
    { id: 'survival', name: '生存', color: '#8fae5b' },
    { id: 'engineering', name: '工程', color: '#b08a4f' },
    { id: 'society', name: '社会', color: '#6f8fa8' },
    { id: 'truth', name: '真相', color: '#a06fb5' },
  ];

  G.data.techs = {
    // —— 生存 ——
    rotation: { name: '轮作法', branch: 'survival', tier: 1, cost: 20, req: [],
      mods: { foodMult: 0.15 }, desc: '农田产量 +15%。' },
    herbal: { name: '草药学', branch: 'survival', tier: 1, cost: 25, req: [],
      unlock: ['clinic'], mods: { healFast: 1 }, desc: '解锁「诊所」；受伤人物恢复更快。' },
    greenhouse: { name: '温室栽培', branch: 'survival', tier: 2, cost: 40, req: ['rotation'],
      unlock: ['greenhouse'], desc: '解锁「温室」：可在安全的内环种粮。' },
    preservation: { name: '腌渍与冰窖', branch: 'survival', tier: 2, cost: 35, req: ['rotation'],
      mods: { consumption: -0.08 }, desc: '粮食消耗 -8%。' },

    // —— 工程 ——
    masonry: { name: '修墙术', branch: 'engineering', tier: 1, cost: 20, req: [],
      mods: { repairBonus: 10, repairDiscount: 0.25 }, desc: '修墙效果 +10，费用 -25%。' },
    ballista: { name: '重型弩炮', branch: 'engineering', tier: 2, cost: 35, req: ['masonry'],
      mods: { towerDefense: 3 }, desc: '每座弩炮塔额外 +3 防御。' },
    fireoil: { name: '火油喷筒', branch: 'engineering', tier: 3, cost: 55, req: ['ballista'],
      mods: { wallDefense: 0.15 }, desc: '所有城墙段总防御 +15%。' },
    chitinarmor: { name: '虫甲锻造', branch: 'engineering', tier: 3, cost: 45, req: ['anatomy'],
      mods: { troopPower: 0.25 }, desc: '用虫甲制作盔甲，兵力战斗力 +25%。' },

    // —— 社会 ——
    printing: { name: '活字印刷', branch: 'society', tier: 1, cost: 25, req: [],
      mods: { influence: 1 }, desc: '每回合 +1 政令；宣传的力量。' },
    assembly: { name: '公共议事', branch: 'society', tier: 2, cost: 40, req: ['printing'],
      unlock: ['gov:republic'], desc: '解锁政体「三墙议会」。' },
    bureaucracy: { name: '文官制度', branch: 'society', tier: 2, cost: 40, req: ['printing'],
      mods: { goldMult: 0.15, laborMult: 0.05 }, desc: '银币 +15%，劳力效率 +5%。' },

    // —— 真相 ——
    script: { name: '古文字破译', branch: 'truth', tier: 1, cost: 20, req: [],
      lore: 'l_script', desc: '读懂档案馆里那些无人能识的卷宗。' },
    royalarchive: { name: '王室密档', branch: 'truth', tier: 2, cost: 35, req: ['script'],
      lore: 'l_royal', onDone: { fac: { church: -5, nobles: -5 } }, desc: '打开王室历代封存的密档。教团与遗族不会乐见。' },
    anatomy: { name: '虫类解剖学', branch: 'truth', tier: 2, cost: 40, req: [], needFlag: 'bugCorpse',
      lore: 'l_anatomy', desc: '需要虫甲样本（墙外远征或虫潮后获得）。了解敌人。' },
    wallcore: { name: '墙心勘探', branch: 'truth', tier: 3, cost: 50, req: ['royalarchive', 'masonry'],
      lore: 'l_wallcore', onDone: { fac: { church: -12 } }, desc: '凿开城墙，看看里面究竟是什么。教团会视之为亵渎。' },
    pheromone: { name: '母息合成', branch: 'truth', tier: 4, cost: 90, req: ['wallcore', 'anatomy'],
      lore: 'l_pheromone', unlock: ['beacon'], desc: '解锁「母息塔」。也许，人类不必再用血来换取安宁。' },
  };
})();
