/* ============================================================
 * 序章兼新手教程：《南门星火：从南部突出部杀向王都》
 * - 开局两张手牌：【你（起义领袖）】、【南部特区难民】
 * - 顶部资源：食物 (food)、军队补给 (supplies)、金钱 (gold)、义军兵力 (troops)、起义声势 (momentum)
 * - 逐步联合：小市民、城墙守卫军（特殊）、新兴资本家、哗变军队、失势贵族
 * - 3D 地图实时高亮行军路线（南部突出部 -> 中墙南门瓮城 -> 中环工坊集市 -> 内墙王冠门 -> 中央王都）
 * ============================================================ */
(function () {
  const P = (G.prologue = {});
  const U = G.util;

  P.CARDS = {
    leader: {
      id: 'leader', name: '你 · 灰港突围者', title: '起义核心', portrait: '🔥',
      factionLabel: '起义领袖',
      martial: 5, intrigue: 5, charisma: 6, scholarship: 4,
      traits: ['百折不挠', '难民领袖'],
      bio: '南部突出部被巨型虫族攻陷那夜，你从血火中活了下来。面对王室紧闭的城门与黑洞洞的枪口，你振臂高呼，点燃了推翻百年王政的第一簇星火。',
    },
    refugees: {
      id: 'refugees', name: '南部特区难民', title: '流亡同胞', portrait: '🧺',
      factionLabel: '南部特区',
      martial: 4, intrigue: 2, charisma: 3, scholarship: 1,
      traits: ['人多势众', '背水一战'],
      bio: '数以千计从灰港特区逃出的矿工、农夫与妇孺。他们一无所有，只剩下活下去的渴望与对王室弃城政策的满腔怒火。',
    },
    mira: {
      id: 'mira', name: '米拉 · 街巷小市民', title: '违令救援者', portrait: '🪢',
      factionLabel: '小市民支持',
      martial: 4, intrigue: 4, charisma: 6, scholarship: 2,
      traits: ['街巷号召', '义勇'],
      bio: '中环的手工业者与小市民代表。当王室严令禁止救援难民时，她带领市民在夜色中从百米中墙上抛下绳梯与干粮。',
    },
    hawk: {
      id: 'hawk', name: '霍克 · 城墙守卫军', title: '守墙军团统领', portrait: '🛡',
      factionLabel: '城墙守卫军(特殊)',
      martial: 7, intrigue: 4, charisma: 4, scholarship: 2,
      traits: ['恪尽职守', '厌恶王政'],
      bio: '驻守巨墙之上的职业军人。他对王室腐败和见死不救深恶痛绝，但铁律要求他绝不能放弃城墙防务。只要你协助守住城墙，守卫军绝不会向起义民众开火。',
    },
    borg: {
      id: 'borg', name: '博格 · 新兴资本家', title: '铁砧总商会', portrait: '⚙',
      factionLabel: '新兴资本家支持',
      martial: 2, intrigue: 5, charisma: 4, scholarship: 5,
      traits: ['军火资助', '实业家'],
      bio: '中环蒸汽工坊与新兴工商业的代表。王室的垄断特权与封墙令让他损失惨重，他决定用金钱与火药投资你的革命。',
    },
    rena: {
      id: 'rena', name: '蕾娜 · 哗变前线军', title: '倒戈营长', portrait: '🗡',
      factionLabel: '军队支持',
      martial: 7, intrigue: 3, charisma: 4, scholarship: 1,
      traits: ['百战精锐', '复仇之刃'],
      bio: '曾在南部突出部浴血奋战的前线军官。王室的弃城命令害死了她半数袍泽，她率领全营士兵砍旗哗变，成为起义军最锋利的刀锋。',
    },
    cassian: {
      id: 'cassian', name: '卡西安 · 旁支贵族', title: '金穗密谋者', portrait: '🍷',
      factionLabel: '贵族支持',
      martial: 1, intrigue: 7, charisma: 5, scholarship: 3,
      traits: ['内墙密匙', '审时度势'],
      bio: '遭到王室核心排挤的开明派贵族。他敏锐地嗅到了旧王朝的末日，暗中送来银币与内墙禁卫换防图。',
    },
  };

  /** 五大阶段（循序渐进的新手教程 + 历史推进） */
  P.STAGES = [
    {
      stage: 1,
      title: '第一幕：双门失守与三十七%国土沦陷（希干希纳灰港 → 罗塞托洛斯特南门）',
      districtId: 'greyport',
      targetDistrictId: 'stairs',
      tutorialTitle: '🎓 新手教程 ①：手牌指派与顶部生存资源',
      tutorialText:
        '欢迎来到《三墙之下》。距王都 480 公里的玛利亚南突出区（希干希纳·灰港特区）已被巨型虫族攻陷！<br>' +
        '• <b>上方资源栏</b>显示你的 <b>🌾食物</b>（每回合按人数消耗）、<b>🎒军队补给</b>（武装与攻城）、<b>🪙金钱</b> 与 <b>⚔️义军兵力</b>。<br>' +
        '• <b>下方手牌区</b>目前有两张初始牌：<b>【你·灰港突围者】</b>与<b>【南部特区难民】</b>。每点对应属性提供 <b>1 颗六面骰（掷出 5 或 6 计为成功）</b>。<br>' +
        '• 请将两张手牌指派到下方的行动中（可点击「⚡ 最优指派」），集齐所需推进度即可突破封锁！',
      story:
        '火光映红了 50 米高的玛利亚巨墙。三天前，超大型帝王甲虫撞碎了南部突出部（希干希纳·灰港城）的「外门」，紧接着重甲兵虫又撞破了连接玛利亚主墙的「内门」！\n\n双门失守意味着玛利亚与罗塞之间整整 27 万平方公里（占人类总国土 37.3%）的广袤农业区全面沦陷！数十万幸存难民跨越 100 公里逃到二道墙（罗塞南突出区·托洛斯特石阶城）下，迎面而来的却是紧闭的精钢闸门。\n\n为了保住内环贵族的口粮，王国政府不仅严令禁止民间开门救援，甚至密谋强征 25 万难民（占全人类人口 20%）回填送死！身后是步步逼近的虫族斥候，身前是宪兵黑洞洞的枪口——难民们饥寒交迫，所有的目光都投向了你。',
      tasks: [
        {
          id: 'salvage_food',
          name: '抢救撤退途中的散落粮车',
          icon: '🌾',
          need: 1,
          slots: [{ attr: 'martial', label: '护粮队' }],
          desc: '从翻倒在南门大道上的军粮车中抢运食物与补给，避免难民断粮。',
          rewardText: '+35 🌾食物，+15 🎒军队补给',
          onSuccess: (st) => {
            st.res.food += 35;
            st.res.supplies += 15;
          },
          onFail: (st) => {
            st.res.food += 15;
          },
        },
        {
          id: 'break_blockade',
          name: '集结难民冲击南门宪兵哨卡',
          icon: '🔥',
          need: 2,
          advanceStage: true,
          slots: [
            { attr: 'charisma', label: '振臂号召' },
            { attr: 'martial', label: '冲锋人群', optional: true },
          ],
          desc: '【主线推进】向绝望的难民发表演说，夺取宪兵路障的武器，强行冲向中墙南门瓮城！',
          rewardText: '突破南门外围封锁，进入第二幕！+4 ⚔️兵力，+15 🔥声势',
          onSuccess: (st) => {
            st.res.troops += 4;
            st.momentum = Math.min(100, st.momentum + 15);
            st.stageDone = true;
          },
          onFail: (st) => {
            st.res.food = Math.max(0, st.res.food - 10);
            st.log.unshift('冲击哨卡受挫，但难民的怒火愈发高涨（下次检定获得 +2 助威骰）！');
            st.stageBonusDice = (st.stageBonusDice || 0) + 2;
          },
        },
      ],
    },
    {
      stage: 2,
      title: '第二幕：瓮城绳梯与守墙人（罗塞南突出区·托洛斯特石阶城）',
      districtId: 'stairs',
      targetDistrictId: 'bazaar',
      tutorialTitle: '🎓 新手教程 ②：争取【小市民】与特殊势力【城墙守卫军】',
      tutorialText:
        '你们冲到了 50 米高的罗塞南门突出区（托洛斯特石阶城）下！随着玛利亚失守，这里一夜之间从二线城市变成了人类南方最前线。你将接触两支关键力量：<br>' +
        '• <b>🧺 小市民</b>：痛恨王室暴政的街巷平民正冒死从 50 米墙头抛下绳梯接应你们，完成行动后将获得新人物手牌<b>【米拉·街巷小市民】</b>！<br>' +
        '• <b>🛡 城墙守卫军（特殊军队）</b>：霍克统领率领的守卫军驻扎在 10 米宽的墙顶轨道炮阵地上。他们对王室弃民政策极度愤慨，但必须死守城墙阻击被突出区人口吸引而来的虫群。协助他们守墙将赢得守卫军的敬重与手牌<b>【霍克·城墙守卫军】</b>！',
      story:
        '「不准开火！下面全是失去了玛利亚家园的同胞！」\n\n罗塞南突出区的 50 米城头上爆发了激烈冲突。王室宪兵企图砍断市民垂下的救援绳梯，而驻守墙顶固定炮阵地的「城墙守卫军」统领霍克·铁壁拔出双刃挡在了宪兵面前。\n\n恰在此时，被突出部高密度人口吸引而来的数十只巨型兵虫攀上了瓮城外门！宪兵吓得掉头逃往内门，唯独城墙守卫军死战不退，但他们的炮弹与军粮已被王室克扣了整整两个月。',
      onEnter: (st) => {
        if (!st.cards.includes('mira')) {
          st.cards.push('mira');
          st.support.commons += 15;
          st.log.unshift('✨ 【小市民代表·米拉】率领石阶区市民抛下绳梯接应，加入你的手牌！');
        }
      },
      tasks: [
        {
          id: 'citizen_smuggle',
          name: '联合石阶区小市民开辟暗巷通道',
          icon: '🧺',
          need: 2,
          slots: [
            { attr: 'charisma', label: '市民联络' },
            { attr: 'intrigue', label: '暗巷向导', optional: true },
          ],
          desc: '在小市民的掩护下将伤员与难民转移进中环街巷，并募集民间捐助。',
          rewardText: '+30 🌾食物，+30 🪙金钱，小市民支持 +12',
          onSuccess: (st) => {
            st.res.food += 30;
            st.res.gold += 30;
            st.support.commons = Math.min(100, st.support.commons + 12);
          },
          onFail: (st) => {
            st.res.food += 10;
          },
        },
        {
          id: 'aid_garrison',
          name: '支援城墙守卫军击退攀墙兵虫（消耗 15 补给）',
          icon: '🛡',
          need: 2,
          costSupplies: 15,
          advanceStage: true,
          slots: [
            { attr: 'martial', label: '登墙助战' },
            { attr: 'martial', label: '侧翼掩护', optional: true },
          ],
          desc: '【主线推进】拿出珍贵的 15 点军队补给送上城头，与霍克统领的城墙守卫军并肩斩杀攀墙巨虫，彻底夺下中墙南门控制权！',
          rewardText: '【霍克·城墙守卫军】加入手牌！城墙守卫军支持 +25，进入第三幕！',
          onSuccess: (st) => {
            if (!st.cards.includes('hawk')) st.cards.push('hawk');
            st.support.garrison = Math.min(100, st.support.garrison + 25);
            st.res.troops += 5;
            st.momentum = Math.min(100, st.momentum + 15);
            st.stageDone = true;
          },
          onFail: (st) => {
            st.stageBonusDice = (st.stageBonusDice || 0) + 2;
            st.log.unshift('攀墙兵虫攻势凶猛，守卫军伤亡惨重（下次检定获得 +2 骰）！');
          },
        },
      ],
    },
    {
      stage: 3,
      title: '第三幕：工坊炉火与哗变军旗（中环 · 铁砧工坊与集市）',
      districtId: 'anvil',
      targetDistrictId: 'guardpost',
      tutorialTitle: '🎓 新手教程 ③：联合【新兴资本家】与【前线哗变军队】',
      tutorialText:
        '进入中环腹地后，单靠难民的血肉之躯无法攻克精兵把守的内墙王都。你需要：<br>' +
        '• <b>⚙ 新兴资本家（博格）</b>：通过商业与政治承诺争取工场主资助，获取大量 <b>🪙金钱</b> 与 <b>🎒军队补给</b>。<br>' +
        '• <b>🗡 前线军队（蕾娜）</b>：感召被王室出卖的前线溃兵哗变起义，大幅扩充 <b>⚔️义军兵力</b>！',
      story:
        '中墙南门易手的消息震动了整个中环。\n\n在炉火冲天的铁砧工坊区，以博格为首的新兴资本家们正因王室强征工坊、封锁商路而愤懑不已；而在东侧的临时军营里，刚从南部特区撤下来的前线营长蕾娜正被宪兵勒令缴械受审——罪名竟是「撤退时私自搭载难民」。\n\n只要将资本家的军工产能与前线将士的刀锋结合在一起，起义之火就将势不可挡！',
      onEnter: (st) => {
        if (!st.cards.includes('borg')) {
          st.cards.push('borg');
          st.support.guild += 15;
          st.log.unshift('✨ 【新兴资本家·博格】向起义军敞开了铁砧工坊大门，加入你的手牌！');
        }
        if (!st.cards.includes('rena')) {
          st.cards.push('rena');
          st.support.military += 20;
          st.log.unshift('✨ 【哗变统帅·蕾娜】率领前线老兵砍断宪兵队旗杆起义，加入你的手牌！');
        }
      },
      tasks: [
        {
          id: 'capitalist_deal',
          name: '与新兴资本家签署《自由工商业宪章》',
          icon: '⚙',
          need: 2,
          slots: [
            { attr: ' scholarship', attrFallback: 'intrigue', label: '起草契约' },
            { attr: 'charisma', label: '商会演说', optional: true },
          ],
          desc: '向铁砧区工场主与商人们承诺废除王室专营，换取军火与资金赞助。',
          rewardText: '+60 🪙金钱，+40 🎒军队补给，新兴资本家支持 +18',
          onSuccess: (st) => {
            st.res.gold += 60;
            st.res.supplies += 40;
            st.support.guild = Math.min(100, st.support.guild + 18);
          },
          onFail: (st) => {
            st.res.gold += 25;
            st.res.supplies += 15;
          },
        },
        {
          id: 'print_manifesto',
          name: '在学徒街区印制《告三墙同胞书》（消耗 20 金钱）',
          icon: '📜',
          need: 2,
          costGold: 20,
          slots: [{ attr: 'scholarship', label: '主笔学士' }, { attr: 'charisma', label: '街头宣讲', optional: true }],
          desc: '揭露王室见死不救的罪行，号召全城小市民罢市支援起义军。',
          rewardText: '+35 🌾食物，小市民支持 +15，起义声势 +12',
          onSuccess: (st) => {
            st.res.food += 35;
            st.support.commons = Math.min(100, st.support.commons + 15);
            st.momentum = Math.min(100, st.momentum + 12);
          },
          onFail: (st) => {
            st.momentum = Math.min(100, st.momentum + 5);
          },
        },
        {
          id: 'rally_army',
          name: '武装哗变前线军并夺取中环军械库（消耗 25 补给）',
          icon: '🗡',
          need: 3,
          costSupplies: 25,
          advanceStage: true,
          slots: [
            { attr: 'martial', label: '主攻统帅' },
            { attr: 'martial', label: '突击先锋', optional: true },
            { attr: 'intrigue', label: '内应策反', optional: true },
          ],
          desc: '【主线推进】用资本家提供的军需补给武装全军，一举接管中环各大兵营，兵逼第三道墙——王冠内墙！',
          rewardText: '+12 ⚔️兵力，军队支持 +18，进入第四幕！',
          onSuccess: (st) => {
            st.res.troops += 12;
            st.support.military = Math.min(100, st.support.military + 18);
            st.momentum = Math.min(100, st.momentum + 15);
            st.stageDone = true;
          },
          onFail: (st) => {
            st.stageBonusDice = (st.stageBonusDice || 0) + 2;
            st.log.unshift('军械库守军负隅顽抗，我军重整旗鼓（下次检定 +2 骰）！');
          },
        },
      ],
    },
    {
      stage: 4,
      title: '第四幕：王冠之门与贵族暗流（内墙南门 · 禁卫瓮城）',
      districtId: 'guardpost',
      targetDistrictId: 'palace',
      tutorialTitle: '🎓 新手教程 ④：争取【旁支贵族】与【城墙守卫军】的开门抉择',
      tutorialText:
        '起义大军已兵临最后一道高墙——内墙（王冠之墙）！<br>' +
        '• <b>🍷 旁支贵族（卡西安伯爵）</b>看准旧王室大势已去，主动献上内墙暗道图并加入手牌。<br>' +
        '• 内墙城头由<b>城墙守卫军</b>与王室禁卫共同驻守。立下「绝不荒废三墙防务」的盟约，即可让霍克统领率守卫军让开城门，兵不血刃突入内环！',
      story:
        '百米高的王冠之墙横亘眼前。墙内便是百年来高高在上的贵族金穗区与穹顶王宫。\n\n深夜，金穗区的旁支贵族卡西安伯爵派密使送来了一封信与一箱银币：「明智的贵族不该陪疯王殉葬。我们可以为您打开金穗区的侧门，只求新政权善待识时务者。」\n\n与此同时，内墙城头上的城墙守卫军打出了旗语——霍克统领要求与你在阵前立下最后的盟誓。',
      onEnter: (st) => {
        if (!st.cards.includes('cassian')) {
          st.cards.push('cassian');
          st.support.nobles += 15;
          st.log.unshift('✨ 【旁支贵族·卡西安伯爵】暗中献上内墙布防图，加入你的手牌！');
        }
      },
      tasks: [
        {
          id: 'noble_pact',
          name: '密会金穗区开明贵族，瓦解内环守军士气',
          icon: '🍷',
          need: 2,
          slots: [
            { attr: 'intrigue', label: '密谈代表' },
            { attr: 'charisma', label: '政治承诺', optional: true },
          ],
          desc: '通过卡西安伯爵分化内环贵族，换取内应军费与粮草。',
          rewardText: '+50 🪙金钱，+25 🌾食物，贵族支持 +18',
          onSuccess: (st) => {
            st.res.gold += 50;
            st.res.food += 25;
            st.support.nobles = Math.min(100, st.support.nobles + 18);
          },
          onFail: (st) => {
            st.res.gold += 20;
          },
        },
        {
          id: 'open_inner_wall',
          name: '阵前立誓：说服城墙守卫军放开王冠南门',
          icon: '🛡',
          need: 3,
          advanceStage: true,
          slots: [
            { attr: 'charisma', label: '立誓领袖' },
            { attr: 'martial', label: '守卫军统领', optional: true },
            { attr: 'intrigue', label: '策应先锋', optional: true },
          ],
          desc: '【主线推进】在两军阵前向全体城墙守卫军立誓：新政权成立后必全力修筑城墙、反攻南部突出部！让守卫军彻底调转炮口，打开通往王都的大门！',
          rewardText: '王冠南门洞开！城墙守卫军支持 +15，进入最终幕：总攻王都！',
          onSuccess: (st) => {
            st.support.garrison = Math.min(100, st.support.garrison + 15);
            st.momentum = Math.min(100, st.momentum + 15);
            st.stageDone = true;
          },
          onFail: (st) => {
            st.res.supplies = Math.max(0, st.res.supplies - 10);
            st.stageBonusDice = (st.stageBonusDice || 0) + 2;
            st.log.unshift('王室死忠禁卫干扰了谈判，我军再次发起号召（下次检定 +2 骰）！');
          },
        },
      ],
    },
    {
      stage: 5,
      title: '终幕：灰烬王座（总攻中央王都 · 穹顶王宫）',
      districtId: 'palace',
      targetDistrictId: 'palace',
      tutorialTitle: '🎓 序章终战：万众一心，攻陷王都！',
      tutorialText:
        '你已汇聚了<b>南部特区难民、中环小市民、新兴资本家、前线起义军、倒戈贵族与城墙守卫军</b>的力量！<br>' +
        '• 指派你麾下的核心人物发起对穹顶王宫的最后总攻。<br>' +
        '• 攻占王都后，你在序章中积累的<b>食物、军队补给、金钱、兵力以及五大势力的支持度</b>将全部继承至正篇（执政复兴篇）！',
      story:
        '王冠南门的吊桥轰然落下！\n\n南部突出部的难民高举着死难亲人的遗物，中环的小市民与工匠推着铁砧工坊赶制的攻城炮，蕾娜率领的前线起义军冲锋在前，而百米高墙之上的城墙守卫军则整齐地收刀入鞘，目送起义大军直扑中央王都。\n\n穹顶王宫燃起了大火。这座统治了三道巨墙三百年的腐朽王廷，今夜将在你的脚下化为灰烬——而更加严酷的考验，才刚刚开始。',
      tasks: [
        {
          id: 'storm_palace',
          name: '万众一心 · 攻陷穹顶王宫（消耗 20 补给）',
          icon: '👑',
          need: 4,
          costSupplies: 20,
          advanceStage: true,
          slots: [
            { attr: 'martial', label: '总攻统帅' },
            { attr: 'charisma', label: '起义领袖', optional: true },
            { attr: 'intrigue', label: '奇袭内应', optional: true },
            { attr: 'scholarship', label: '接管档案', optional: true },
          ],
          desc: '【终章决战】集结各方盟友发起总攻，推翻旧王室，接管这座内外交困的人类最后家园！',
          rewardText: '🎉 攻占王都！完成序章，携全部成果正式登基进入【正篇：执政复兴】！',
          onSuccess: (st) => {
            st.completed = true;
            st.stageDone = true;
          },
          onFail: (st) => {
            st.stageBonusDice = (st.stageBonusDice || 0) + 3;
            st.log.unshift('王宫禁卫做困兽之斗，全军再度发起总攻（下次检定 +3 骰）！');
          },
        },
      ],
    },
  ];

  /* ======================= 初始化序章状态 ======================= */
  P.newPrologue = function () {
    const st = {
      active: true,
      turn: 1,
      stage: 1,
      stageDone: false,
      stageBonusDice: 0,
      completed: false,
      res: {
        food: 90,
        supplies: 45,
        gold: 60,
        troops: 10,
      },
      momentum: 35,
      support: {
        commons: 55,   // 小市民与难民
        garrison: 45,  // 城墙守卫军（特殊）
        guild: 40,     // 新兴资本家
        military: 50,  // 起义军队
        nobles: 20,    // 贵族
      },
      cards: ['leader', 'refugees'], // 开局两张手牌：自己 + 南部特区难民
      assignments: {}, // taskId -> [cardId, ...]
      log: [
        '南部突出部（灰港特区）被巨型虫族攻陷，王室下令封门弃城并镇压民间自救。',
        '你作为难民中的一员挺身而出，携【自己】与【南部特区难民】两张初始手牌踏上反抗之路！',
      ],
      lastReport: null,
    };
    G.prologueState = st;
    P.initStageTasks();
    return st;
  };

  P.currentStageDef = function () {
    const st = G.prologueState;
    return P.STAGES.find((s) => s.stage === st.stage) || P.STAGES[0];
  };

  P.initStageTasks = function () {
    const st = G.prologueState;
    const sDef = P.currentStageDef();
    if (sDef.onEnter) sDef.onEnter(st);
    st.assignments = {};
    sDef.tasks.forEach((t) => {
      st.assignments[t.id] = t.slots.map(() => null);
    });
    // 自动高亮选中当前阶段所在城区
    if (G.map) {
      G.map.selected = { type: 'district', id: sDef.districtId };
    }
  };

  P.assignCard = function (taskId, slotIdx, cardId) {
    const st = G.prologueState;
    if (cardId) {
      for (const k in st.assignments) {
        st.assignments[k] = st.assignments[k].map((c) => (c === cardId ? null : c));
      }
    }
    if (st.assignments[taskId]) {
      st.assignments[taskId][slotIdx] = cardId || null;
    }
  };

  P.taskOdds = function (taskDef) {
    const st = G.prologueState;
    const assigned = st.assignments[taskDef.id] || [];
    let dice = 0;
    taskDef.slots.forEach((sl, idx) => {
      const cid = assigned[idx];
      if (cid && P.CARDS[cid]) {
        const attrKey = sl.attr.trim();
        dice += P.CARDS[cid][attrKey] || P.CARDS[cid][sl.attrFallback] || 3;
      }
    });
    if (assigned.some(Boolean)) {
      // 兵力与失败补偿加骰
      dice += Math.floor(st.res.troops / 8);
      if (taskDef.advanceStage && st.stageBonusDice) dice += st.stageBonusDice;
    }
    const ready = !!assigned[0];
    let blocked = null;
    if (taskDef.costSupplies && st.res.supplies < taskDef.costSupplies) {
      blocked = `军队补给不足 (需 ${taskDef.costSupplies}🎒)`;
    }
    if (taskDef.costGold && st.res.gold < taskDef.costGold) {
      blocked = `金钱不足 (需 ${taskDef.costGold}🪙)`;
    }
    return {
      dice,
      need: taskDef.need,
      ready,
      blocked,
      p: U.probAtLeast(dice, taskDef.need),
    };
  };

  /** 推进一回合序章结算 */
  P.endTurn = function () {
    const st = G.prologueState;
    const sDef = P.currentStageDef();
    const report = { turn: st.turn, stageTitle: sDef.title, tasks: [], advanced: false, completed: false };

    sDef.tasks.forEach((tDef) => {
      const odds = P.taskOdds(tDef);
      if (!odds.ready) return;
      if (odds.blocked) {
        // 如果推进主线缺补给，用金钱自动折算补足，避免卡死新手
        if (tDef.costSupplies && st.res.supplies < tDef.costSupplies) {
          const lack = tDef.costSupplies - st.res.supplies;
          const goldTake = Math.min(st.res.gold, lack);
          st.res.gold -= goldTake;
          st.res.supplies = tDef.costSupplies;
        }
      }
      if (tDef.costSupplies) st.res.supplies = Math.max(0, st.res.supplies - tDef.costSupplies);
      if (tDef.costGold) st.res.gold = Math.max(0, st.res.gold - tDef.costGold);

      const assignedCards = (st.assignments[tDef.id] || []).filter(Boolean).map((cid) => P.CARDS[cid].name);
      const roll = U.rollDice(odds.dice);
      const ok = roll.successes >= odds.need;

      if (ok) {
        tDef.onSuccess(st);
        st.log.unshift(`✔ 【${tDef.name}】检定成功（${roll.successes}/${odds.need}）：${tDef.rewardText}`);
      } else {
        tDef.onFail(st);
      }

      report.tasks.push({
        name: tDef.name,
        icon: tDef.icon,
        chars: assignedCards,
        rolls: roll.rolls,
        successes: roll.successes,
        need: odds.need,
        success: ok,
        effects: ok ? `<span class="chip good">${tDef.rewardText}</span>` : `<span class="chip warn">行动受阻，已重整态势（主线下次+2🎲）</span>`,
      });
    });

    // 每回合食物消耗（难民与义军）
    const foodUse = Math.max(6, Math.round(6 + st.res.troops * 0.4));
    st.res.food -= foodUse;
    if (st.res.food < 0) {
      st.res.food = 0;
      st.momentum = Math.max(10, st.momentum - 5);
      st.log.unshift('⚠️ 难民队伍粮食短缺，士气受到影响（建议优先执行获取食物的行动）！');
    }

    st.turn++;

    if (st.completed) {
      report.completed = true;
    } else if (st.stageDone) {
      st.stage++;
      st.stageDone = false;
      st.stageBonusDice = 0;
      report.advanced = true;
      P.initStageTasks();
    } else {
      // 清空当前槽位以便下回合重新指派
      sDef.tasks.forEach((t) => {
        st.assignments[t.id] = t.slots.map(() => null);
      });
    }

    st.lastReport = report;
    return report;
  };
})();
