/* =========================================================
   传承（永久强化，重置后保留）
    tree: relic(奥术遗物) / star(星辉) / core(原初之核) / ash(归墟之烬)
   成本 = cost × costG ^ 当前等级
   ========================================================= */
(function () {
    const REG = {};
    const ORDER = [];

    function P(name, o) {
        REG[name] = {
            name: name,
            tree: o.tree,
            cost: o.cost,
            costG: o.costG || 1.7,
            max: o.max || 1,
            req: o.req || null,
            techReq: o.techReq || null,       // 需要先研究完这项科技，传承项才会出现
            effect: o.eff || {},
            special: o.special || null,
            desc: o.desc || '',
        };
        ORDER.push(name);
    }

    /* ---------------- 奥术遗物 ---------------- */
    P('文明火种', {
        tree: 'relic', cost: 2, max: 1, eff: { startResources: 1 },
        desc: '从下次重置起，每轮开局获得 300 木材、200 石料、100 食物与 80 魔力，并把它们的基础上限一并抬高（否则会被仓库上限截断），让第一小时不再枯燥。',
    });
    P('智慧符文', {
        tree: 'relic', cost: 3, costG: 1.55, max: 10, eff: { knowledgeProd: 0.08 },
        desc: '刻在塔基上的引路符文。魔法知识产出每级 +8%。',
    });
    P('丰饶仪式', {
        tree: 'relic', cost: 4, costG: 1.55, max: 15, eff: { globalProd: 0.04 },
        desc: '每年举行一次的丰收仪式。所有建筑产出每级 +4%。',
    });
    P('精算式建造', {
        tree: 'relic', cost: 5, costG: 1.7, max: 8, eff: { globalCost: -0.015 },
        desc: '把每一块石头的搬运路径都算清楚。所有建筑成本增长率每级 -1.5%。',
    });
    P('遗物共鸣', {
        tree: 'relic', cost: 8, costG: 1.8, max: 10, eff: { capPerRelic: 0.012 },
        desc: '所有资源上限随遗物数量提升，但走平方根——越往后收益越平缓，不会因为攒了几万枚遗物就把上限顶到上千倍。',
    });
    P('学识共鸣', {
        tree: 'relic', cost: 12, costG: 1.85, max: 8, eff: { knowledgeCapPerRelic: 0.15 },
        desc: '魔法知识上限随遗物数量对数增长，让后期研究不再被上限卡死。',
    });
    P('民望之赐', {
        tree: 'relic', cost: 6, costG: 1.6, max: 10, eff: { happiness: 25 },
        desc: '一道让人心情变好的祝福。民望每级 +25。',
    });
    P('远征装备', {
        tree: 'relic', cost: 10, costG: 1.6, max: 10, techReq: '城防',
        eff: { expeditionPower: 0.08, expeditionReward: 0.05 },
        desc: '更好的护符与补给。远征军力每级 +8%，远征收益 +5%。',
    });
    P('秘宝槽位', {
        tree: 'relic', cost: 25, costG: 3.2, max: 2, techReq: '城防', eff: { artifactSlots: 1 },
        desc: '为秘宝增设一个悬浮基座。永久 +1 个装备槽。',
    });
    P('秘宝工艺', {
        tree: 'relic', cost: 40, costG: 1.9, max: 10, techReq: '城防', eff: { artifactQuality: 0.08 },
        desc: '更精细的鉴定与镶嵌。秘宝词条数值每级 +8%，更容易出现正面词条。',
    });
    P('记忆水晶', {
        tree: 'relic', cost: 60, req: '秘宝槽位', max: 1, techReq: '城防', special: 'keepArtifacts',
        desc: '重置时保留全部秘宝与装备槽，专家级的传承投资。',
    });
    P('自动符文', {
        tree: 'relic', cost: 50, max: 1, special: 'autoBuild',
        desc: '让符文代替你按建造按钮：自动购买当前最便宜且买得起的建筑（可在设置中关闭）。',
    });
    P('自动远征', {
        tree: 'relic', cost: 90, req: '自动符文', max: 1, techReq: '城防', special: 'autoExpedition',
        desc: '远征队学会自己出发。上一支队伍归来后会立刻前往同区域；没有记录时从最高层往下找能打的。成功率低于 35% 或物资不足时不会派队。',
    });
    P('自动研习', {
        tree: 'relic', cost: 70, req: '自动符文', max: 1, special: 'autoUpgrade',
        desc: '书记官替你翻书：自动购买当前买得起、最便宜的可重复升级（可在设置中关闭）。同时解锁「设置」中的重建蓝图。',
    });
    P('时之匙', {
        tree: 'relic', cost: 35, costG: 2.4, max: 3, eff: { speed: 0.06 },
        desc: '插入沙漏侧面的小钥匙。世界流速永久 +6%（每级递增）。',
    });
    P('永恒延长', {
        tree: 'relic', cost: 20, costG: 2.2, max: 5, eff: { offlineHours: 2 },
        desc: '离线收益时长上限 +2 小时（每级递增）。',
    });
    P('工坊扩建', {
        tree: 'relic', cost: 12, costG: 2.1, max: 4, eff: { queueSlots: 1 },
        desc: '在塔基下再挖出几间工坊。建造队列 +1 个槽位（每级递增）。',
    });
    P('疾速施工', {
        tree: 'relic', cost: 8, costG: 1.85, max: 6, eff: { queueDiscount: 0.05 },
        desc: '把吊臂与滑轮组重新设计一遍：建造、科技与升级的材料每级 −5%，立即购买也生效。',
    });
    P('召唤精通', {
        tree: 'relic', cost: 15, costG: 1.9, max: 8, techReq: '召唤法阵', eff: { heroPower: 0.05 },
        desc: '你更懂如何让上阵英雄发挥全力。英雄效果每级 +5%；英雄加成总倍率最多 2.5 倍。',
    });
    P('英雄议会', {
        tree: 'relic', cost: 30, costG: 2.2, max: 2, techReq: '召唤法阵',
        eff: { heroSlots: 1 },
        desc: '为英雄议会增设一个席位。出战英雄 +1，最多 5 位；同分类仍然只能上阵一位。',
    });
    P('命运微光', {
        tree: 'relic', cost: 18, costG: 2.0, max: 6, techReq: '召唤法阵',
        eff: { luck: 0.2, summonDiscount: 0.05 },
        desc: '在传送阵边缘点上一圈微光。召唤运气每级 +0.2，消耗每级 −5%。',
    });
    P('领地工程', {
        tree: 'relic', cost: 20, costG: 1.8, max: 5, techReq: '领地开拓',
        eff: { plotCost: -0.12 },
        desc: '把开拓流程写成一本手册发给每个人。领地开拓成本每级 −12%（最多 −60%）。',
    });
    P('勘探队', {
        tree: 'relic', cost: 25, costG: 1.85, max: 5, techReq: '城防',
        eff: { artifactQuality: 0.15 },
        desc: '一支专门翻废墟的队伍，知道哪块石头下面藏着东西。秘宝品质每级 +0.15。',
    });

    /* ---------------- 星辉 ---------------- */
    P('星辉灌注', {
        tree: 'star', cost: 2, costG: 1.6, max: 12, eff: { globalProd: 0.25 },
        desc: '让星辉流进每一座建筑的地基。所有建筑产出每级 +25%。',
    });
    P('星轨计算', {
        tree: 'star', cost: 3, costG: 1.6, max: 12, eff: { knowledgeProd: 0.4 },
        desc: '按星轨排课。魔法知识产出每级 +40%。',
    });
    P('空间折叠', {
        tree: 'star', cost: 4, costG: 1.7, max: 12, eff: { capAll: 0.5 },
        desc: '所有仓库内部空间翻倍再翻倍。存量上限每级 +50%。',
    });
    P('文明薪火', {
        tree: 'star', cost: 6, costG: 2.2, max: 3, special: 'autoTech',
        desc: '重置后自动完成第一时代的科技。1 级：拾荒；2 级：再加搭建帐篷/伐木/采石；3 级：整个第一时代。',
    });
    P('星界庇护', {
        tree: 'star', cost: 5, costG: 1.7, max: 10, eff: { happiness: 80 },
        desc: '一层看不见的屋顶，挡风也挡坏消息。民望每级 +80。',
    });
    P('生命之泉', {
        tree: 'star', cost: 8, costG: 1.8, max: 10, eff: { populationCap: 0.15 },
        desc: '清泉让居民愿意留下更多孩子。人口上限每级 +15%。',
    });
    P('星辉熔炉', {
        tree: 'star', cost: 7, costG: 1.75, max: 10, eff: { resourceProd: { 魔力: 0.6 } },
        desc: '魔力产出每级 +60%。魔力是后期一切系统的血液。',
    });
    P('灵魂共鸣', {
        tree: 'star', cost: 10, costG: 1.8, max: 10, eff: { relicGain: 0.25 },
        desc: '重置获得的奥术遗物每级 +25%。',
    });
    P('双倍远征', {
        tree: 'star', cost: 9, costG: 1.8, max: 10, techReq: '城防',
        eff: { expeditionReward: 0.3, expeditionPower: 0.1 },
        desc: '远征收益每级 +30%，军力 +10%。冒险终于成了生意。',
    });
    P('永恒律动', {
        tree: 'star', cost: 15, costG: 2.3, max: 5, eff: { speed: 0.1 },
        desc: '世界流速每级 +10%。',
    });
    P('并行法阵', {
        tree: 'star', cost: 4, costG: 2.4, max: 3, eff: { queueSlots: 2 },
        desc: '让同一座城市的两个瞬间同时开工。建造队列 +2 个槽位（每级递增）。',
    });
    P('时间折叠', {
        tree: 'star', cost: 4, costG: 2.2, max: 5, eff: { queueDiscount: 0.06 },
        desc: '把等待折起来：建造、科技与升级的材料每级 −6%，立即购买也生效。',
    });
    P('星界召唤', {
        tree: 'star', cost: 6, costG: 2.1, max: 6, techReq: '召唤法阵', eff: { heroPower: 0.1 },
        desc: '让传送阵连到更远的星界。上阵英雄效果每级 +10%，与其他英雄加成共同受 2.5 倍总倍率上限约束。',
    });
    P('命运编织', {
        tree: 'star', cost: 7, costG: 2.2, max: 5, techReq: '召唤法阵',
        eff: { luck: 0.5, summonDiscount: 0.08 },
        desc: '亲手编一段更好的运气。召唤运气每级 +0.5，召唤消耗每级 −8%。',
    });
    P('归墟预演', {
        tree: 'star', cost: 15, costG: 2.2, max: 3, techReq: '虚空撕裂',
        eff: { ashGain: 0.5 },
        desc: '在星辉里把最后那一步先演一遍。归墟之烬的获取每级 +50%。',
    });
    P('祝福之心', {
        tree: 'star', cost: 10, costG: 2.0, max: 2,
        eff: { blessingOffers: 1 },
        desc: '看得见更多的岔路。每次重置的轮回祝福候选 +1（每级）。',
    });

    /* ---------------- 原初之核 ---------------- */
    P('原初之力', {
        tree: 'core', cost: 1, costG: 2.0, max: 5, eff: { globalProd: 1.0 },
        desc: '世界第一次被书写时的力道。所有建筑产出每级 +100%。',
    });
    P('完美效率', {
        tree: 'core', cost: 2, max: 1, special: 'perfectEfficiency',
        desc: '人口永远充足：所有建筑不再因人手不足而降低效率。',
    });
    P('无尽知识', {
        /* 以前这里写的是 special: 'knowledgeCapMult'，而引擎只把它当成一个「有/没有」的标记，
           knowledgeCapMult 那个乘数从来没人读 —— 等于白买了 5 级。改用真正的效果键。 */
        tree: 'core', cost: 2, costG: 2.4, max: 5, eff: { knowledgeCapMult: 3 },
        desc: '魔法知识上限 ×3（每级再 ×3，满级 ×243）。研究不再被人为的上限拦下。',
    });
    P('轮回加速', {
        tree: 'core', cost: 3, costG: 2.2, max: 5, eff: { resetGain: 0.5 },
        desc: '每次重置获得的遗物、星辉与原初之核每级 +50%。',
    });
    P('因果抹除', {
        tree: 'core', cost: 3, costG: 2.4, max: 3, eff: { globalCost: -0.03 },
        desc: '把建造过程中的冗余直接从未发生。成本增长率每级 -3%。',
    });
    P('虚空自转', {
        tree: 'core', cost: 5, max: 1, special: 'offlinePerfect',
        desc: '你不在时，城市依然以全效率运转：离线收益不再打 50% 折扣。',
    });
    P('万界共鸣', {
        tree: 'core', cost: 2, costG: 2.5, max: 3, techReq: '召唤法阵',
        eff: { heroPower: 0.15, queueSlots: 2 },
        desc: '让所有时间线的上阵英雄同时回应你：英雄效果每级 +15%，建造队列每级 +2 槽位。',
    });
    P('烬火之约', {
        tree: 'core', cost: 6, costG: 2.3, max: 5,
        eff: { ashGain: 0.6 },
        desc: '与世界约好：结束之后总要剩下一点什么。归墟之烬的获取每级 +60%。',
    });
    P('星渊共振', {
        tree: 'core', cost: 8, costG: 2.3, max: 3, techReq: '城防',
        eff: { resonancePower: 0.25 },
        desc: '让秘宝之间的共鸣更响亮。秘宝套装共鸣的效果每级 +25%。',
    });

    /* ---------------- 归墟之烬 ---------------- */
    P('恒星之心', {
        tree: 'ash', cost: 2, costG: 1.9, max: 5, eff: { globalProd: 0.5 },
        desc: '一颗还在缓慢燃烧的恒星被塞进了地基。所有建筑产出每级 +50%。',
    });
    P('无垠仓储', {
        tree: 'ash', cost: 3, costG: 2.0, max: 5, eff: { capAll: 1.0 },
        desc: '仓库的墙壁不再需要"外面"这个概念。所有存量上限每级 +100%。',
    });
    P('虚空回廊', {
        tree: 'ash', cost: 4, costG: 2.2, max: 3, eff: { queueSlots: 3 },
        desc: '工地把门开在虚空里，几处能同时开工。建造队列每级 +3 槽位。',
    });
    P('烬火余温', {
        tree: 'ash', cost: 5, costG: 2.1, max: 5, eff: { resetGain: 0.4 },
        desc: '每一次归零都留下一点温度。重置收益每级 +40%。',
    });
    P('命运抉择', {
        tree: 'ash', cost: 6, costG: 2.4, max: 2, eff: { blessingOffers: 1 },
        desc: '岔路在你面前显形。每次重置的轮回祝福候选 +1（每级）。',
    });
    P('万象时钟', {
        tree: 'ash', cost: 10, costG: 2.2, max: 3, eff: { speed: 0.15 },
        desc: '一只指针指向所有方向。世界流速每级 +15%。',
    });

    window.PERMANENT_CONFIG = REG;
    window.PERMANENT_ORDER = ORDER;
})();
