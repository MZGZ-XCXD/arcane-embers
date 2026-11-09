/* =========================================================
   英雄与传送阵（抽卡）
   RARITIES  : C < B < A < S < SS < EX 六档，mult 是效果倍率
               EX 是「跨越时间线」的一档：没有保底、概率极低，抽到后永久保留
   CATEGORIES: 英雄的分类与基础效果（实际效果 = 基础效果 × 稀有度倍率 × 觉醒加成）
   HEROES    : 卡池中的英雄；extra 用于少数英雄的额外效果
   GACHA     : 召唤消耗、概率权重、保底次数
   ========================================================= */
(function () {
    const RARITIES = {
        /* mult 是效果倍率：越高档越强，但整体压得比较平——
           原来的 A4.5 / S9 / SS20 让中期一两张高位卡就把经济推平了。
           dupRelic 只用于「遗迹限定英雄」重复带回时的转化（那属于远征收益，不是传送阵卡池）。 */
        C:  { key: 'C',  name: 'C 级',  title: '学徒', weight: 42,  mult: 1,   dupRelic: 1,  color: '#9aa4b2' },
        B:  { key: 'B',  name: 'B 级',  title: '能手', weight: 26,  mult: 1.5, dupRelic: 3,  color: '#57d99a' },
        A:  { key: 'A',  name: 'A 级',  title: '大师', weight: 12,  mult: 2.5, dupRelic: 8,  color: '#5aa9ff' },
        S:  { key: 'S',  name: 'S 级',  title: '传奇', weight: 4.5, mult: 4,   dupRelic: 25, color: '#c98bff' },
        SS: { key: 'SS', name: 'SS 级', title: '神话', weight: 0.8, mult: 6,   dupRelic: 100, color: '#ff6b6b' },
        /* EX：跨越时间线的一档——没有保底、概率极低，但抽到就永远是你的 */
        EX: {
            key: 'EX', name: 'EX 级', title: '超越', weight: 0.15, mult: 10,
            dupRelic: 400, color: '#ffd166', beyond: true,
        },
    };

    const CATEGORIES = {
        /* 单张英雄的效果 = 分类基础 × 稀有度倍率 × 觉醒加成。
           这里的基础值整体压到原来的六成左右——之前一张高位卡就能顶掉几十级传承。 */
        战力: { key: '战力', icon: '⚔️', desc: '提升军力与远征战力',   effect: { powerMult: 0.09, expeditionPower: 0.06 } },
        资源: { key: '资源', icon: '🌾', desc: '提升所有建筑的产出',   effect: { globalProd: 0.05 } },
        仓储: { key: '仓储', icon: '📦', desc: '提升所有资源的存量上限', effect: { capAll: 0.09 } },
        知识: { key: '知识', icon: '📖', desc: '提升魔法知识产出',     effect: { knowledgeProd: 0.12 } },
        工程: { key: '工程', icon: '🔧', desc: '降低队列订单的材料需求', effect: { queueDiscount: 0.09 } },
        经济: { key: '经济', icon: '🪙', desc: '提升贸易规模与黄金产出', effect: { marketVolume: 0.18, resourceProd: { 黄金: 0.15 } } },
        民生: { key: '民生', icon: '🏡', desc: '提升民望与人口上限',   effect: { happiness: 24, populationCap: 0.05 } },
        远征: { key: '远征', icon: '🧭', desc: '提升远征收益',        effect: { expeditionReward: 0.18, expeditionPower: 0.08 } },
        幸运: { key: '幸运', icon: '🍀', desc: '提升抽卡运气并降低召唤消耗', effect: { luck: 0.18, summonDiscount: 0.04 } },
        命运: { key: '命运', icon: '🌌', desc: '提升重置时获得的奥术遗物', effect: { relicGain: 0.08 } },
        /* 遗迹限定英雄：没有任何数值加成，能力全写在机制上（见 mech 字段） */
        遗迹: { key: '遗迹', icon: '🗿', desc: '只在遗迹里能找到的机制型英雄', effect: {} },
    };

    const HEROES = [];

    /* 遗迹限定英雄的「机制」：文案与数值都写在这里，引擎直接读这份配置，
       避免说明与实际效果两处对不上。 */
    const MECHS = {
        mastery: { name: '轻车熟路', per: 0.05, max: 0.5,
            text: '重复探索同一层遗迹时，每成功一次该层耗时 −5%（最多 −50%）。' },
        noLoss: { name: '从不空手',
            text: '远征失败也不再折损收获，按 100% 结算（原本失败只有 25%）。' },
        positiveOnly: { name: '一眼识货',
            text: '从遗迹带回的秘宝只会出现正面词条。' },
        artifactPity: { name: '必有所得', need: 5,
            text: '每累计 5 次成功远征，必定带回一件秘宝（计数显示在远征页）。' },
        fastTravel: { name: '背星而行', mul: 0.5,
            text: '所有远征耗时减半。' },
        secondParty: { name: '双线并进', extra: 1,
            text: '解锁第二支远征队，可以同时派两队前往遗迹。' },
    };
    /* id 默认就是名字；需要改名而不作废存档时，把原来的名字当作 id 传进来即可
       （收藏、觉醒等级、历史记录都以 id 为键）。
       opts.source = 'expedition' 表示它不进传送阵卡池，只能从遗迹掉落；
       opts.drop 记录掉落的那一层；opts.mech 是它提供的机制（见 engine/expedition.js）。 */
    function H(name, rarity, category, desc, extra, opts) {
        opts = opts || {};
        HEROES.push({
            id: opts.id || name, name: name, rarity: rarity, category: category,
            desc: desc, extra: extra || null,
            source: opts.source || 'gacha',
            drop: opts.drop || null,
            mech: opts.mech || null,
        });
    }

    /* ---------------- C 级：学徒 ---------------- */
    H('拾荒学徒', 'C', '资源', '背着破麻袋在废墟里翻找，总能带回点别人不要的东西。');
    H('见习修士', 'C', '知识', '负责抄写和点灯，手指常年沾着墨水。');
    H('半精灵斥候', 'C', '远征', '脚步很轻，能记住三天前走过的路。');
    H('石匠帮工', 'C', '仓储', '力气大，搬石头时从不抱怨。');
    H('集市伙计', 'C', '经济', '记得每个摊位的价格，也记得谁欠谁的钱。');
    H('草药学徒', 'C', '民生', '分得清哪种叶子能止血、哪种只会让人发笑。');
    H('塔楼守卫', 'C', '战力', '整夜不睡，只为了盯住北边那条路。');
    H('铭文学徒', 'C', '工程', '刻坏过一百块石板，现在很少刻错了。');

    /* ---------------- B 级：能手 ---------------- */
    H('巡回讲法师', 'B', '知识', '带着一车书在各个聚落之间来回讲课。');
    H('符文刻工', 'B', '工程', '手上有一层洗不掉的石粉，刻出来的符文从不出错。');
    H('银月游侠', 'B', '远征', '只在新月之夜出没，箭袋里总多带三支。');
    H('炼金术士', 'B', '资源', '能把没用的矿渣变成能用的粉末。');
    H('商队护卫', 'B', '经济', '收钱办事，但从不护送明显送死的活。');
    H('战地医师', 'B', '民生', '在血腥味里吃饭也不皱眉。');
    H('铁砧锻造师', 'B', '仓储', '打的货架能压住三头牛。');
    H('塔盾队长', 'B', '战力', '一面盾能挡住一整条巷子。');

    /* ---------------- A 级：大师 ---------------- */
    H('咒法学院首席', 'A', '知识', '把六十三项咒式背成了呼吸的节奏。');
    H('秘银锻造大师', 'A', '仓储', '他造的箱子连空间都塞得进去。');
    H('龙脉守望者', 'A', '战力', '守着一道早已断裂的龙脉，谁靠近谁死。');
    H('星象术士', 'A', '工程', '按星位安排工期，说哪天动土就哪天动土。');
    H('瘟疫医师', 'A', '民生', '戴着鸟嘴面具走街串巷，救活过一整座城。');
    H('命运之骰', 'A', '幸运', '一名赌徒。据说他从来只输给自己。');

    /* ---------------- S 级：传奇 ---------------- */
    H('时之贤者', 'S', '工程', '她的工坊里同时进行着昨天和明天的活。', { queueSlots: 1 });
    H('世界树祭司', 'S', '资源', '在世界树的根系之间走动，脚下的土地都变得更肥。');
    H('虚空织法者', 'S', '知识', '把虚空当作织机，把知识当作线。');
    H('圣殿大主教', 'S', '民生', '一开口，争吵的人都安静下来。');
    H('星界舰长', 'S', '远征', '她的船不需要空气，也不需要方向。');
    H('遗物守护者', 'S', '命运', '能听见时间线崩塌时碎片落下的声音。');

    /* ---------------- SS 级：神话 ---------------- */
    H('最后一位浮空城主', 'SS', '战力', '大崩坏那天他没有逃。他把整座城压成了一个人的脊梁。', { powerMult: 0.3 });
    H('原初之龙·灰烬之翼', 'SS', '资源', '它睡在灰烬森林深处。呼吸之间，土地重新长出东西。', { globalProd: 0.15 });
    H('世界意志·静默之声', 'SS', '幸运', '它不说话，只是让你想要的东西更容易来到你手里。',
        { queueSlots: 2, queueDiscount: 0.1, luck: 0.3, summonDiscount: 0.1 });

    /* ---------------- EX 级：超越时间线 ----------------
       这三位不在任何保底里，权重也只有 0.15；但他们一旦落到你手上，
       就同时存在于所有时间线——重置也不会失去。 */
    H('时间之艾赫卡托尔', 'EX', '命运', '它来自一条从未发生的时间线。你召唤到的不是它本身，而是它在所有时间线里的总和。',
        { relicGain: 0.3 }, { id: '未生之刻' });
    H('虚空之涅斐洛斯', 'EX', '仓储', '每一条时间线的城市都系在同一个锚点上，所以你扩建的其实是全部的仓库。',
        { capAll: 0.3, offlineHours: 8 }, { id: '万界之锚' });
    H('生命之库米罗尼', 'EX', '资源', '大崩坏烧掉的是这座城市，不是它。灰烬落尽的地方，它总能重新点一次火。',
        { globalProd: 0.2, happiness: 100 }, { id: '灰烬之母·万世之火' });

    /* ---------------- 遗迹限定：机制型英雄 ----------------
       这一组不进传送阵卡池，只能从对应那一层遗迹带回来：
       首次成功探索该层必得，之后若还没拿到，每次成功有 15% 再遇一次。
       他们没有数值加成（分类「遗迹」的效果是空的），能力全写在机制上。 */
    H('焦土向导', 'B', '遗迹', '在灰烬里来回走了几十遍的人。他知道哪条路已经被风沙埋了，哪条还能走。',
        null, { source: 'expedition', drop: '灰烬荒原', mech: 'mastery' });
    H('沼泽引路人', 'B', '遗迹', '脚踝以下是泥，膝盖以上是雾。他从不保证能赢，只保证不空手回来。',
        null, { source: 'expedition', drop: '幽影沼泽', mech: 'noLoss' });
    H('浮空技师', 'A', '遗迹', '在悬空的碎块上拆过一百座实验室。他一眼就能看出哪块符石是坏的、直接掰掉。',
        null, { source: 'expedition', drop: '破碎浮空岛', mech: 'positiveOnly' });
    H('裂隙测绘者', 'A', '遗迹', '他记录每一次下潜的坐标。第五次之后，裂缝里总会留下点他能带走的东西。',
        null, { source: 'expedition', drop: '深渊裂隙', mech: 'artifactPity' });
    H('星界领航员', 'S', '遗迹', '背对星空走路的人。别人要走一个月的路，他十四天就能到。',
        null, { source: 'expedition', drop: '星界回廊', mech: 'fastTravel' });
    H('门后的低语', 'SS', '遗迹', '它不跟随任何人，只是在你耳边重复两个坐标——于是你可以同时往两个方向派人。',
        null, { source: 'expedition', drop: '虚空之门', mech: 'secondParty' });

    const GACHA = {
        /* 每次召唤的消耗（×10 时享受 batchDiscount 折扣） */
        costs: { 魔力: 1200, 魔晶: 80, 符文: 40 },
        batchSize: 10,
        batchDiscount: 0.1,
        /* 英雄议会：只有上阵英雄提供完整数值，未上阵英雄只提供收藏共鸣。 */
        rosterBaseSlots: 3,
        rosterMaxSlots: 5,
        collectionStep: 5,
        collectionProd: 0.02,
        collectionProdCap: 0.1,
        /* 非英雄结果 */
        rewardWeight: 12,
        emptyWeight: 2.7,
        /* 保底：连续多少次没有获得该档位以上，则下一次必定获得（EX 没有保底） */
        pity: { A: 10, S: 60, SS: 250 },
        /* 幸运（luck）只影响这两档的权重；EX 连命运也改不动 */
        luckRarities: ['S', 'SS'],
        luckCap: 2,            // 幸运最多把 S / SS 权重提升到 3 倍（EX 不受影响）
        discountCap: 0.6,      // 召唤消耗最多减免 60%
        /* 上阵英雄效果再乘 heroPower；总倍率封顶 2.5×，避免传承把阵容重新推成无限叠乘。 */
        heroPowerCap: 1.5,
        awakeningMax: 5,
        awakeningStep: 0.2,    // 每级觉醒 +20%（原来 +30%，满觉 ×2.5 太强）
        /* 满觉英雄重复出现时，按单次召唤消耗的比例返还材料（不退传承资源） */
        dupRefund: 0.2,
        /* 收藏越完整，下一只英雄越难找：成本最多为基础价的 3 倍。 */
        costPerUniqueHero: 0.02,
        costPerAwakening: 0.005,
        maxCollectionCostMult: 3,
        /* 资源奖励按玩家当前上限的比例发放 */
        /* 注意：这里只能放普通资源。传承资源（奥术遗物 / 星辉 / 原初之核）永远不进卡池，
           否则「重置」这条线就没有意义了——引擎里也有一道 prestige 过滤做双保险。 */
        rewardRes: ['木材', '石料', '铁矿', '木炭', '食物', '黄金', '铁锭', '魔晶', '符文'],
        rewardMin: 0.12,
        rewardMax: 0.35,
        rewardCount: [1, 3],
    };

    window.HERO_RARITIES = RARITIES;
    window.HERO_CATEGORIES = CATEGORIES;
    window.HEROES_CONFIG = HEROES;
    window.HERO_MECHS = MECHS;
    window.GACHA_CONFIG = GACHA;
})();
