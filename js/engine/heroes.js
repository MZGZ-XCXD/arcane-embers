/* =========================================================
   英雄与传送阵（抽卡引擎）
   英雄效果 = 分类基础效果 × 稀有度倍率 × 觉醒加成
   卡池里除了英雄，还有资源奖励与「空」结果；并有 A / S / SS 三档保底。
   ========================================================= */
(function () {
    /* 稀有度阶梯：按 config 里的定义顺序推导，避免两处各写一份对不上 */
    const RARITY_RANK = (function () {
        const m = {};
        let i = 0;
        for (const k in HERO_RARITIES) m[k] = i++;
        return m;
    })();

    function heroById(id) {
        return HEROES_CONFIG.find(h => h.id === id) || null;
    }

    /* 是否已经拥有这只英雄（觉醒 0 级也算拥有） */
    function hasHero(state, id) {
        return !!(state.heroes && state.heroes.owned && state.heroes.owned[id] !== undefined);
    }

    /* 这只英雄提供的机制（遗迹限定英雄用），没有则返回 null */
    function heroMech(heroOrId) {
        const hero = typeof heroOrId === 'string' ? heroById(heroOrId) : heroOrId;
        return hero && hero.mech ? (window.HERO_MECHS[hero.mech] || null) : null;
    }

    /* 某一层遗迹掉落的限定英雄 */
    function expeditionHeroFor(regionName) {
        return HEROES_CONFIG.find(h => h.source === 'expedition' && h.drop === regionName) || null;
    }

    /* 某个机制的拥有者 / 是否已经拥有该机制 */
    function heroWithMech(key) {
        return HEROES_CONFIG.find(h => h.mech === key) || null;
    }
    function hasMech(state, key) {
        const h = heroWithMech(key);
        return !!(h && hasHero(state, h.id));
    }

    function isGachaHero(hero) {
        return !!hero && hero.source !== 'expedition';
    }

    function ownedGachaHeroes(state) {
        if (!state.heroes || !state.heroes.owned) return [];
        return HEROES_CONFIG.filter(hero => isGachaHero(hero) && hasHero(state, hero.id));
    }

    function activeSlots(state) {
        const extra = window.EffectsManager ? EffectsManager.additive(state, 'heroSlots') : 0;
        return Utils.clamp(
            Math.floor(GACHA_CONFIG.rosterBaseSlots + extra),
            GACHA_CONFIG.rosterBaseSlots,
            GACHA_CONFIG.rosterMaxSlots
        );
    }

    function heroScore(state, hero) {
        const rarity = HERO_RARITIES[hero.rarity] || { mult: 1 };
        const awaken = state.heroes && state.heroes.owned ? (state.heroes.owned[hero.id] || 0) : 0;
        return rarity.mult * awakenMultiplier(awaken);
    }

    /* 清理无效/越界/重复分类的出战英雄。旧存档首次迁移时 autoFill=true，
       自动选出一套尽量强且分类不重复的阵容，避免更新后突然失去全部英雄加成。 */
    function sanitizeActive(state, autoFill) {
        if (!state.heroes) return [];
        if (!Array.isArray(state.heroes.active)) state.heroes.active = [];
        const max = activeSlots(state);
        const picked = [];
        const categories = {};
        for (const id of state.heroes.active) {
            const hero = heroById(id);
            if (!hero || !isGachaHero(hero) || !hasHero(state, id)) continue;
            if (categories[hero.category]) continue;
            if (picked.length >= max) break;
            categories[hero.category] = true;
            picked.push(id);
        }
        if (autoFill && picked.length < max) {
            const rest = ownedGachaHeroes(state)
                .filter(hero => picked.indexOf(hero.id) < 0 && !categories[hero.category])
                .sort((a, b) => heroScore(state, b) - heroScore(state, a));
            for (const hero of rest) {
                if (picked.length >= max) break;
                if (categories[hero.category]) continue;
                categories[hero.category] = true;
                picked.push(hero.id);
            }
        }
        state.heroes.active = picked;
        return picked;
    }

    function activeIds(state) {
        return state.heroes && Array.isArray(state.heroes.active) ? state.heroes.active : [];
    }

    function activeHeroes(state) {
        return activeIds(state).map(heroById).filter(Boolean);
    }

    function isActive(state, id) {
        return activeIds(state).indexOf(id) >= 0;
    }

    function canActivate(state, id) {
        const hero = heroById(id);
        if (!hero || !isGachaHero(hero)) return { ok: false, msg: '这位英雄不能进入英雄议会。' };
        if (!hasHero(state, id)) return { ok: false, msg: '尚未获得这位英雄。' };
        if (isActive(state, id)) return { ok: false, msg: '这位英雄已经上阵。' };
        if (activeIds(state).length >= activeSlots(state)) {
            return { ok: false, msg: '英雄议会席位已满。' };
        }
        const same = activeHeroes(state).find(other => other.category === hero.category);
        if (same) return { ok: false, msg: '同分类只能上阵一位英雄（已有「' + same.name + '」）。' };
        return { ok: true, hero: hero };
    }

    function activate(state, id) {
        const check = canActivate(state, id);
        if (!check.ok) return check;
        state.heroes.active.push(id);
        ProductionEngine.computeProductionAndCaps(state);
        return { ok: true, hero: check.hero, msg: check.hero.name + ' 已进入英雄议会。' };
    }

    function deactivate(state, id) {
        if (!state.heroes || !Array.isArray(state.heroes.active)) return { ok: false };
        const idx = state.heroes.active.indexOf(id);
        if (idx < 0) return { ok: false, msg: '这位英雄不在议会中。' };
        const hero = heroById(id);
        state.heroes.active.splice(idx, 1);
        ProductionEngine.computeProductionAndCaps(state);
        return { ok: true, hero: hero, msg: (hero ? hero.name : '英雄') + ' 已离开英雄议会。' };
    }

    /* 新获得英雄且议会有空位、分类不冲突时自动上阵；满员后由玩家自行取舍。 */
    function autoAssign(state, id) {
        const check = canActivate(state, id);
        if (!check.ok) return false;
        state.heroes.active.push(id);
        return true;
    }

    /* 从遗迹招募一只英雄：首次获得即入收藏；重复获得直接转成奥术遗物
       （机制型英雄没有觉醒等级，多出来的份数换成实在的资源） */
    function recruit(state, id) {
        const hero = heroById(id);
        if (!hero || !state.heroes) return { ok: false };
        const owned = state.heroes.owned;
        state.heroes.byRarity[hero.rarity] = (state.heroes.byRarity[hero.rarity] || 0) + 1;
        if (owned[id] === undefined) {
            owned[id] = 0;
            state.heroes.history.unshift({ type: 'hero', rarity: hero.rarity, name: hero.name, isNew: true, day: state.gameDays });
            if (state.heroes.history.length > 30) state.heroes.history.pop();
            return { ok: true, isNew: true, hero: hero };
        }
        const relic = HERO_RARITIES[hero.rarity].dupRelic;
        ResourcesManager.add({ 奥术遗物: relic });
        state.heroes.dupRelics = (state.heroes.dupRelics || 0) + relic;
        state.heroes.history.unshift({ type: 'hero', rarity: hero.rarity, name: hero.name, dupRelic: relic, day: state.gameDays });
        if (state.heroes.history.length > 30) state.heroes.history.pop();
        return { ok: true, isNew: false, relic: relic, hero: hero };
    }

    function scaleEffect(eff, mult) {
        const out = {};
        for (const k in eff) {
            const v = eff[k];
            if (typeof v === 'number') out[k] = v * mult;
            else if (typeof v === 'object' && v !== null) {
                const inner = {};
                for (const k2 in v) inner[k2] = v[k2] * mult;
                out[k] = inner;
            }
        }
        return out;
    }

    /* 单个英雄的完整效果（含额外效果，额外效果不随稀有度缩放） */
    function heroEffect(hero) {
        const cat = HERO_CATEGORIES[hero.category];
        const rarity = HERO_RARITIES[hero.rarity];
        const eff = cat ? scaleEffect(cat.effect, rarity.mult) : {};
        if (hero.extra) {
            for (const k in hero.extra) {
                if (typeof hero.extra[k] === 'number' && typeof eff[k] === 'number') eff[k] += hero.extra[k];
                else eff[k] = hero.extra[k];
            }
        }
        return eff;
    }

    function awakenMultiplier(awaken) {
        return 1 + GACHA_CONFIG.awakeningStep * (awaken || 0);
    }

    /* 所有已获得英雄提供的效果（供 effects.js 汇总） */
    function ownedEffects(state) {
        const out = [];
        if (!state.heroes || !state.heroes.owned) return out;
        for (const id in state.heroes.owned) {
            const hero = heroById(id);
            if (!hero) continue;
            out.push({
                hero: hero,
                awaken: state.heroes.owned[id] || 0,
                mult: awakenMultiplier(state.heroes.owned[id] || 0),
                effect: heroEffect(hero),
            });
        }
        return out;
    }

    /* 只有议会中的英雄提供完整效果。远征机制英雄的能力仍由远征引擎单独生效。 */
    function activeEffects(state) {
        const out = [];
        for (const id of activeIds(state)) {
            const hero = heroById(id);
            if (!hero || !isGachaHero(hero) || !hasHero(state, id)) continue;
            const awaken = state.heroes.owned[id] || 0;
            out.push({
                hero: hero,
                awaken: awaken,
                mult: awakenMultiplier(awaken),
                effect: heroEffect(hero),
            });
        }
        return out;
    }

    /* 未上阵英雄仍会形成收藏共鸣：每 5 位不同英雄 +2% 全局产出，最多 +10%。 */
    function collectionEffects(state) {
        const count = ownedGachaHeroes(state).length;
        const steps = Math.floor(count / GACHA_CONFIG.collectionStep);
        const value = Math.min(
            GACHA_CONFIG.collectionProdCap,
            steps * GACHA_CONFIG.collectionProd
        );
        return value > 0 ? { globalProd: value } : {};
    }

    function collectionCostMultiplier(state) {
        let awaken = 0;
        for (const hero of ownedGachaHeroes(state)) {
            awaken += state.heroes.owned[hero.id] || 0;
        }
        const owned = ownedGachaHeroes(state).length;
        return Math.min(
            GACHA_CONFIG.maxCollectionCostMult,
            1 + owned * GACHA_CONFIG.costPerUniqueHero + awaken * GACHA_CONFIG.costPerAwakening
        );
    }

    /* ---------------- 召唤消耗 ---------------- */
    function pullCost(state, count) {
        count = Math.max(1, count || 1);
        const e = EffectsManager.get(state);
        const discount = Utils.clamp(e.summonDiscount || 0, 0, GACHA_CONFIG.discountCap);
        const batchMul = count >= GACHA_CONFIG.batchSize ? (1 - GACHA_CONFIG.batchDiscount) : 1;
        const collectionMul = collectionCostMultiplier(state);
        const cost = {};
        for (const k in GACHA_CONFIG.costs) {
            cost[k] = Math.max(1, Math.round(
                GACHA_CONFIG.costs[k] * count * batchMul * collectionMul * (1 - discount)
            ));
        }
        return cost;
    }

    function canSummon(state, count) {
        const cost = pullCost(state, count);
        if (!ResourcesManager.canAfford(cost)) return { ok: false, msg: '召唤材料不足。', cost: cost };
        return { ok: true, cost: cost };
    }

    /* 满觉英雄重复出现时返还的材料：按「单次召唤消耗」的比例退还。
       退的是召唤材料本身（魔力 / 魔晶 / 符文），不是奥术遗物 ——
       传送阵不产出传承（重置）资源，否则可以靠反复抽卡绕开重置。 */
    function dupRefund(state) {
        const rate = GACHA_CONFIG.dupRefund || 0;
        const out = {};
        if (rate <= 0) return out;
        const one = pullCost(state, 1);
        for (const k in one) {
            const v = Math.floor(one[k] * rate);
            if (v > 0) out[k] = v;
        }
        return out;
    }

    /* 幸运对 S / EX 权重的实际倍率（带上限，避免稀有度权重失衡） */
    function luckMultiplier(state) {
        return 1 + Math.min(EffectsManager.get(state).luck || 0, GACHA_CONFIG.luckCap);
    }
    /* 实际生效的召唤折扣（同样带上限） */
    function effectiveDiscount(state) {
        return Utils.clamp(EffectsManager.get(state).summonDiscount || 0, 0, GACHA_CONFIG.discountCap);
    }

    /* ---------------- 抽取 ---------------- */
    function pickRarity(state) {
        const pity = state.heroes.pity;
        /* 保底最高只到 SS：EX 没有任何保底，也不会从保底升级里冒出来，只能靠普通抽取撞上 */
        if (pity.SS >= GACHA_CONFIG.pity.SS) return 'SS';
        if (pity.S >= GACHA_CONFIG.pity.S) return Math.random() < 0.12 ? 'SS' : 'S';
        if (pity.A >= GACHA_CONFIG.pity.A) return Utils.weightedPick(['A', 'S', 'SS'], k => HERO_RARITIES[k].weight);

        const luck = Math.min(EffectsManager.get(state).luck || 0, GACHA_CONFIG.luckCap);
        const list = [];
        for (const key in HERO_RARITIES) list.push(key);
        const heroWeight = list.reduce((sum, k) => sum + HERO_RARITIES[k].weight * (GACHA_CONFIG.luckRarities.indexOf(k) >= 0 ? (1 + luck) : 1), 0);
        const total = heroWeight + GACHA_CONFIG.rewardWeight + GACHA_CONFIG.emptyWeight;
        let roll = Math.random() * total;
        for (const k of list) {
            const w = HERO_RARITIES[k].weight * (GACHA_CONFIG.luckRarities.indexOf(k) >= 0 ? (1 + luck) : 1);
            roll -= w;
            if (roll <= 0) return k;
        }
        roll -= GACHA_CONFIG.rewardWeight;
        if (roll <= 0) return 'RESOURCE';
        return 'EMPTY';
    }

    function pickHero(rarity) {
        /* 遗迹限定英雄不进卡池——它们只能从对应那一层遗迹掉落 */
        const pool = HEROES_CONFIG.filter(h => h.rarity === rarity && h.source !== 'expedition');
        if (!pool.length) return HEROES_CONFIG.filter(h => h.source !== 'expedition')[0];
        return pool[Math.floor(Math.random() * pool.length)];
    }

    function rollReward(state) {
        const cfg = GACHA_CONFIG;
        /* 只从「玩家看得见、且不是传承资源」的池子里取；
           传承资源（奥术遗物 / 星辉 / 原初之核）永远不该出现在召唤结果里。 */
        const isPrestige = r => !!(RESOURCES_CONFIG[r] && RESOURCES_CONFIG[r].prestige);
        const pool = cfg.rewardRes.filter(r => state.resources[r] && state.resources[r].visible && !isPrestige(r));
        const list = pool.length ? pool : cfg.rewardRes;
        const n = Utils.rndInt(cfg.rewardCount[0], cfg.rewardCount[1]);
        const gained = {};
        for (let i = 0; i < n; i++) {
            const res = list[Math.floor(Math.random() * list.length)];
            const r = state.resources[res];
            if (!r || isPrestige(res)) continue;      // 双保险
            const amount = Math.max(1, Math.floor(r.cap * Utils.rnd(cfg.rewardMin, cfg.rewardMax)));
            gained[res] = (gained[res] || 0) + amount;
        }
        return { type: 'reward', resources: gained };
    }

    function rollOnce(state) {
        const rarity = pickRarity(state);
        if (rarity === 'RESOURCE') return rollReward(state);
        if (rarity === 'EMPTY') return { type: 'empty' };
        const hero = pickHero(rarity);
        return { type: 'hero', rarity: rarity, hero: hero };
    }

    function bumpPity(state, result) {
        const p = state.heroes.pity;
        const r = result.type === 'hero' ? result.rarity : null;
        const rank = r ? RARITY_RANK[r] : -1;
        p.A = rank >= RARITY_RANK.A ? 0 : p.A + 1;
        p.S = rank >= RARITY_RANK.S ? 0 : p.S + 1;
        p.SS = rank >= RARITY_RANK.SS ? 0 : p.SS + 1;
    }

    /* 应用一次抽取结果 */
    function applyResult(state, result) {
        if (result.type === 'hero') {
            const id = result.hero.id;
            const owned = state.heroes.owned;
            if (owned[id] === undefined) {
                owned[id] = 0;
                result.isNew = true;
                autoAssign(state, id);
            } else if (owned[id] < GACHA_CONFIG.awakeningMax) {
                owned[id]++;
                result.awaken = owned[id];
            } else {
                /* 满觉之后的重复：返还一部分召唤材料。
                   以前这里发的是奥术遗物，等于「抽卡也能刷传承货币」，重置就没必要了。 */
                const refund = dupRefund(state);
                ResourcesManager.add(refund);
                result.refund = refund;
                state.heroes.dupRefunds = (state.heroes.dupRefunds || 0) + 1;
            }
            state.heroes.byRarity[result.hero.rarity] = (state.heroes.byRarity[result.hero.rarity] || 0) + 1;
        } else if (result.type === 'reward') {
            ResourcesManager.add(result.resources);
        }
        state.heroes.pulls = (state.heroes.pulls || 0) + 1;
        bumpPity(state, result);
        state.heroes.history.unshift({
            type: result.type,
            rarity: result.rarity || null,
            name: result.hero ? result.hero.name : (result.type === 'reward' ? '资源馈赠' : '虚空回响'),
            isNew: !!result.isNew,
            awaken: result.awaken,
            refund: result.refund || null,
            day: state.gameDays,
        });
        if (state.heroes.history.length > 30) state.heroes.history.pop();
    }

    /* 召唤 count 次 */
    function summon(state, count) {
        count = Math.floor(count || 0);
        if (count < 1) return { ok: false, msg: '召唤次数无效。' };
        const check = canSummon(state, count);
        if (!check.ok) return check;
        ResourcesManager.spend(check.cost);
        const results = [];
        for (let i = 0; i < count; i++) {
            const result = rollOnce(state);
            applyResult(state, result);
            results.push(result);
        }
        ProductionEngine.updatePrices(state);
        ProductionEngine.computeProductionAndCaps(state);
        if (window.AchievementEngine) AchievementEngine.check(state);
        const best = results.reduce((acc, r) => {
            if (r.type !== 'hero') return acc;
            return (RARITY_RANK[r.rarity] > RARITY_RANK[acc]) ? r.rarity : acc;
        }, 'C');
        const heroNames = results.filter(r => r.type === 'hero').map(r => r.hero.name).join('、');
        EventEngine.addLog(state, '🔮 传送阵召唤 ×' + count + '，最高获得 ' + best + ' 级' +
            (heroNames ? '（' + heroNames + '）' : '（无英雄回应）'));
        return { ok: true, results: results, best: best, msg: '召唤完成：获得 ' + results.length + ' 项结果' };
    }

    /* 汇总统计 */
    function stats(state) {
        const h = state.heroes;
        const owned = Object.keys(h.owned).length;
        const total = HEROES_CONFIG.length;
        return {
            pulls: h.pulls || 0,
            owned: owned,
            total: total,
            byRarity: h.byRarity,
            dupRelics: h.dupRelics || 0,
            dupRefunds: h.dupRefunds || 0,
            pity: h.pity,
            fullCollection: owned >= total,
            rosterActive: activeIds(state).length,
            rosterSlots: activeSlots(state),
            collectionProd: collectionEffects(state).globalProd || 0,
            collectionCostMult: collectionCostMultiplier(state),
        };
    }

    function ownedCount(state, rarity) {
        let n = 0;
        for (const id in state.heroes.owned) {
            const hero = heroById(id);
            if (hero && hero.rarity === rarity) n++;
        }
        return n;
    }
    function totalCount(rarity) {
        return HEROES_CONFIG.filter(h => h.rarity === rarity).length;
    }

    /* 该档位的基础出现概率（不含幸运加成与保底，仅按权重算） */
    function rarityChance(rarity) {
        let heroWeight = 0;
        for (const k in HERO_RARITIES) heroWeight += HERO_RARITIES[k].weight;
        const total = heroWeight + GACHA_CONFIG.rewardWeight + GACHA_CONFIG.emptyWeight;
        const r = HERO_RARITIES[rarity];
        return r ? r.weight / total : 0;
    }

    window.Heroes = {
        heroById, heroEffect, awakenMultiplier, ownedEffects,
        pullCost, canSummon, summon, stats, ownedCount, totalCount, pickRarity,
        luckMultiplier, effectiveDiscount, rarityChance,
        hasHero, heroMech, expeditionHeroFor, recruit,
        heroWithMech, hasMech, pickHero,
        isGachaHero, ownedGachaHeroes, activeSlots, sanitizeActive,
        activeIds, activeHeroes, isActive, canActivate, activate, deactivate,
        autoAssign, activeEffects, collectionEffects, collectionCostMultiplier,
    };
})();
