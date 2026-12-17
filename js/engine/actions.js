/* =========================================================
   玩家操作 & 重置（传承）逻辑
   ========================================================= */
(function () {

    /* ---------------- 建筑 ---------------- */
    /* 购买建筑：资源足够立即建成；不足则作为订单进入队列等待资源 */
    function buyBuilding(state, name, amount) {
        const res = QueueEngine.enqueue(state, 'building', name, amount === undefined ? 1 : amount);
        if (!res.ok) return { ok: false, msg: res.msg };
        const built = res.instant !== undefined ? res.instant : (res.built || 0);
        return { ok: true, built: built, queued: res.queued || 0, msg: res.msg };
    }

    function setBuildingActive(state, name, active) {
        const b = state.buildings[name];
        if (!b) return;
        if (active === 'toggle') active = b.active > 0 ? 0 : b.count;
        if (active === 'all') active = b.count;
        b.active = Utils.clamp(Math.round(active), 0, b.count);
        if (b.active === 0) b.efficiency = 1;
        ProductionEngine.updatePrices(state);
        ProductionEngine.computeProductionAndCaps(state);
    }

    function setBuildingMode(state, name, mode) {
        const b = state.buildings[name];
        const cfg = BUILDINGS_CONFIG[name];
        if (!b || !cfg || !cfg.modes) return;
        b.mode = Utils.clamp(mode, 0, cfg.modes.length - 1);
        ProductionEngine.computeProductionAndCaps(state);
    }

    /* ---------------- 科技 ---------------- */
    function research(state, name) {
        const res = QueueEngine.enqueue(state, 'tech', name, 1);
        return res.ok ? { ok: true, msg: res.msg } : { ok: false, msg: res.msg };
    }

    /* ---------------- 升级 ---------------- */
    function buyUpgrade(state, name) {
        const res = QueueEngine.enqueue(state, 'upgrade', name, 1);
        return res.ok ? { ok: true, msg: res.msg } : { ok: false, msg: res.msg };
    }

    /* ---------------- 国策 ---------------- */
    function setPolicy(state, name, value) {
        const p = state.policies[name];
        const cfg = POLICIES_CONFIG[name];
        if (!p || !cfg || !p.visible) return { ok: false };
        value = Utils.clamp(Math.round(value), cfg.min, cfg.max);
        const delta = Math.abs(value - p.value);
        const cost = Math.ceil(delta * cfg.cost * 0.5);
        if (cost > 0) {
            if (state.resources['政策点'].amount + 1e-9 < cost) {
                return { ok: false, msg: '政策点不足（需要 ' + cost + ' 点）。' };
            }
            state.resources['政策点'].amount -= cost;
        }
        p.value = value;
        ProductionEngine.computeProductionAndCaps(state);
        return { ok: true, cost: cost };
    }

    /* ---------------- 传承（永久强化） ---------------- */
    /* 传承树 → 对应货币。加新树时只改这里 */
    const TREE_RES = { relic: '奥术遗物', star: '星辉', core: '原初之核', ash: '归墟之烬' };

    function permanentCost(state, name) {
        const cfg = PERMANENT_CONFIG[name];
        const lvl = state.permanent[name].level;
        const res = TREE_RES[cfg.tree] || '奥术遗物';
        /* 传承的成本增长率同样整体上调（PERM_GROWTH_BUMP，见 production.js） */
        const growth = cfg.costG + (window.ProductionEngine ? ProductionEngine.PERM_GROWTH_BUMP : 0);
        return { res: res, amount: Math.ceil(cfg.cost * Math.pow(growth, lvl)) };
    }

    function buyPermanent(state, name) {
        const cfg = PERMANENT_CONFIG[name];
        const p = state.permanent[name];
        if (!cfg || !p) return { ok: false };
        if (!permVisible(state, name)) {
            return { ok: false, msg: '这项强化要在研究「' + cfg.techReq + '」之后才会出现。' };
        }
        if (p.level >= cfg.max) return { ok: false, msg: '已达最高等级。' };
        if (cfg.req && state.permanent[cfg.req] && !state.permanent[cfg.req].level) {
            return { ok: false, msg: '需要先解锁「' + cfg.req + '」。' };
        }
        const c = permanentCost(state, name);
        if (state.resources[c.res].amount + 1e-9 < c.amount) return { ok: false, msg: c.res + '不足。' };
        if (c.res === '星辉') state.stats.peakStars = Math.max(state.stats.peakStars, state.resources[c.res].amount);
        state.resources[c.res].amount -= c.amount;
        p.level++;
        p.researched = true;
        EventEngine.addLog(state, '✦ 传承强化「' + name + '」提升至 ' + p.level + ' 级，消耗 ' + c.amount + ' ' + c.res + '。');
        ProductionEngine.computeProductionAndCaps(state);
        return { ok: true, msg: name + ' → ' + p.level + ' 级' };
    }

    /* 传承项是否可以出现：它依赖的系统（科技）没解锁之前就先不显示 */
    function permVisible(state, name) {
        const cfg = PERMANENT_CONFIG[name];
        if (!cfg) return false;
        if (cfg.techReq) {
            const t = state.techs[cfg.techReq];
            if (!t || !t.researched) return false;
        }
        return true;
    }

    /* ---------------- 试炼 ---------------- */
    function toggleChallenge(state, id) {
        const c = state.challenges[id];
        if (!c) return { ok: false };
        /* 试炼是「整轮的承诺」：只能在本轮还没建过任何建筑时开关。
           否则可以在重置前临时打开，白拿星级加成而不承担限制。 */
        let built = 0;
        for (const n in state.buildings) built += state.buildings[n].count || 0;
        if (built > 0) {
            return { ok: false, msg: '试炼只能在本轮开始、还没有建造任何建筑时调整。' };
        }
        c.active = !c.active;
        ProductionEngine.computeProductionAndCaps(state);
        return { ok: true, msg: (c.active ? '开启' : '关闭') + '试炼「' + id + '」' };
    }

    function activeStars(state) {
        let stars = 0;
        for (const cfg of CHALLENGES_CONFIG) {
            const st = state.challenges[cfg.id];
            if (st && st.active) stars += cfg.star;
        }
        return stars;
    }

    /* ---------------- 重置收益 ---------------- */
    function relicGain(state) {
        const knowledgeCap = state.resources['魔法知识'].cap;
        const popCap = state.localResources.population.capacity;
        const towers = state.buildings['时之沙漏'].count + state.buildings['星辰塔'].count;
        const base = Math.pow(Math.log(Math.max(1, knowledgeCap) + 1), 2) + popCap / 15;
        const bMult = 1 + 0.03 * towers;
        const eMult = (1 + EffectsManager.additive(state, 'relicGain')) * (1 + EffectsManager.additive(state, 'resetGain'));
        const starMult = 1 + activeStars(state) * 0.05;
        return Math.floor(base * bMult * eMult * starMult);
    }

    function starGain(state) {
        const relics = ResourcesManager.amount('奥术遗物');
        const eMult = (1 + EffectsManager.additive(state, 'resetGain'));
        const starMult = 1 + activeStars(state) * 0.05;
        return Math.max(1, Math.floor(Math.sqrt(Math.max(1, relics)) * 0.6 * eMult * starMult));
    }

    function coreGain(state) {
        const stars = Math.max(state.stats.peakStars, ResourcesManager.amount('星辉'));
        const eMult = (1 + EffectsManager.additive(state, 'resetGain'));
        const starMult = 1 + activeStars(state) * 0.05;
        return Math.max(1, Math.floor(Math.sqrt(Math.max(1, stars)) / 4 * eMult * starMult));
    }

    /* 第四层重置的产出：照旧是「上一层货币的平方根」，
       再乘上传承「归墟预演 / 烬火之约」的 ashGain 加成。 */
    function ashGain(state) {
        const cores = ResourcesManager.amount('原初之核') + (state.run.ritualPaid || 0);
        const eMult = (1 + EffectsManager.additive(state, 'resetGain')) *
            (1 + EffectsManager.additive(state, 'ashGain'));
        const starMult = 1 + activeStars(state) * 0.05;
        return Math.max(1, Math.floor(Math.sqrt(Math.max(1, cores)) * 0.8 * eMult * starMult));
    }

    function resetAvailability(state) {
        const researched = name => !!(state.techs[name] && state.techs[name].researched);
        return {
            /* 时空回响看「魔法知识上限 ≥ 200」——上限会随重置归零，天然要重新发展一遍。
               星辰升华 / 原初归寂原来要求「持有 300 遗物 / 60 星辉」，
               可这两种资源是跨重置保留的：一旦攒够就永久满足条件，可以无限重置刷资源。
               改成要求研究出对应时代的科技，这样每一次重置都得先把文明重新推回那个阶段。 */
            relic: state.resources['魔法知识'].cap >= 200,
            star: researched('星辉共鸣'),      // 第 4 时代 · 高塔时代
            core: researched('虚空撕裂'),      // 第 6 时代 · 虚空时代
            ash: researched('永寂仪式'),       // 第 8 时代 · 归墟时代（第四层重置）
        };
    }

    /* 重置：清空非传承进度，按 opts 补发传承资源 */
    function performReset(state, opts) {
        opts = opts || {};
        const keepArtifacts = EffectsManager.hasSpecial(state, 'keepArtifacts');
        const oldArtifacts = { inventory: state.artifacts.inventory, equipped: state.artifacts.equipped };

        /* 重置前记录试炼完成情况 */
        const stars = activeStars(state);
        if (stars > state.stats.maxChallengeStars) state.stats.maxChallengeStars = stars;
        for (const cfg of CHALLENGES_CONFIG) {
            const st = state.challenges[cfg.id];
            if (!st || !st.active || st.completed) continue;
            const need = cfg.requireReset;
            if (need === 'any' || need === opts.type) {
                st.completed = true;
                /* 完成后自动关闭试炼：惩罚（看 active）立刻解除，奖励（看 completed）永久保留。
                   想再拿星级加成可以随时重新激活，奖励不会重复获得。 */
                st.active = false;
                EventEngine.addLog(state, '⚔️ 完成试炼「' + cfg.id + '」，永久获得：' + cfg.rewardText +
                    '（试炼已自动关闭，限制解除，奖励永久生效）');
                if (window.UI && UI.toast) UI.toast('⚔️ 试炼完成：' + cfg.id + '（已自动关闭）', 'gold');
            }
        }

        const keepRelic = ResourcesManager.amount('奥术遗物');
        const keepStar = ResourcesManager.amount('星辉');
        const keepCore = ResourcesManager.amount('原初之核');
        const keepAsh = ResourcesManager.amount('归墟之烬');
        const achievements = state.achievements;
        const stats = state.stats;
        const settings = state.settings;
        const permanent = state.permanent;
        const challenges = state.challenges;
        const heroes = state.heroes;              // 英雄收藏跨重置保留
        const expeditionHistory = state.expedition.history;

        /* 重新初始化，再恢复保留项 */
        initState();
        state.achievements = achievements;
        state.stats = stats;
        state.settings = settings;
        state.permanent = permanent;
        state.challenges = challenges;
        state.heroes = heroes;
        state.expedition.history = expeditionHistory;
        /* 英雄收藏：只有「跨越时间线」的那一档（EX）会留下来，
           其它英雄随这一轮一起结束——抽卡的与遗迹里带回的都要重新拿。
           累计统计（召唤次数 / 各档获得次数 / 保底进度 / 召唤记录）保留。 */
        const keptHeroes = {};
        for (const id in state.heroes.owned) {
            const hero = window.Heroes ? Heroes.heroById(id) : null;
            const rar = hero ? HERO_RARITIES[hero.rarity] : null;
            if (rar && rar.beyond) keptHeroes[id] = state.heroes.owned[id];
        }
        const lostHeroes = Object.keys(state.heroes.owned).length - Object.keys(keptHeroes).length;
        state.heroes.owned = keptHeroes;
        if (window.Heroes && Heroes.sanitizeActive) Heroes.sanitizeActive(state, true);
        if (lostHeroes > 0) {
            EventEngine.addLog(state, '🕯️ ' + lostHeroes + ' 位英雄留在了上一轮（只有跨越时间线的英雄不会失去）。');
        }
        state.resources['奥术遗物'].amount = keepRelic + (opts.relic || 0);
        state.resources['星辉'].amount = keepStar + (opts.star || 0);
        state.stats.peakStars = Math.max(state.stats.peakStars, state.resources['星辉'].amount);
        state.resources['原初之核'].amount = keepCore + (opts.core || 0);
        state.resources['归墟之烬'].amount = keepAsh + (opts.ash || 0);
        state.stats.resets[opts.type] = (state.stats.resets[opts.type] || 0) + 1;
        state.stats.history.unshift({ day: state.stats.playSeconds, type: opts.type });
        if (state.stats.history.length > 50) state.stats.history.pop();

        /* 文明火种：重置后的启动资源 */
        grantStartResources(state);

        /* 文明薪火：自动研究第一时代科技 */
        const autoTech = state.permanent['文明薪火'] ? state.permanent['文明薪火'].level : 0;
        if (autoTech > 0) {
            const era1 = TECHS_ORDER.filter(n => TECHS_CONFIG[n].era === 1);
            const count = autoTech >= 3 ? era1.length : (autoTech === 2 ? 4 : 1);
            for (let i = 0; i < Math.min(count, era1.length); i++) {
                state.techs[era1[i]].researched = true;
            }
        }

        /* 秘宝：有「记忆水晶」才保留，否则随重置一起消失（不再有会碎裂的脆弱秘宝） */
        if (keepArtifacts) {
            state.artifacts.inventory = (oldArtifacts.inventory || []).filter(a => true);
            state.artifacts.equipped = (oldArtifacts.equipped || []).filter(Boolean);
        }

        ProductionEngine.updatePrices(state);
        ProductionEngine.computeProductionAndCaps(state);
        EventEngine.addLog(state, '🕯️ ' + (opts.label || '重置') + '完成，文明在废墟上重新开始。');
        /* 轮回祝福：上一轮的祝福随重置消失，这里抽出本轮的三选一候选（界面会弹浮窗） */
        if (window.Blessings) Blessings.beginRun(state);
        return true;
    }

    /* 重置后的启动资源（含「文明火种」传承加成）
       注意：启动物资必须同时抬高对应资源的基础上限，否则会被仓库上限直接截断，
       玩家看到的就只是「上限满了」，像是传承没生效。 */
    function grantStartResources(state) {
        const e = EffectsManager.refreshAllEffects(state);
        const gift = e.startResources > 0 ? { 木材: 300, 石料: 200, 食物: 100, 魔力: 80 } : null;
        state.resources['木材'].amount += 25;
        state.resources['石料'].amount += 15;
        if (gift) {
            for (const k in gift) {
                const r = state.resources[k];
                if (!r) continue;
                r.baseCap = (r.baseCap || r.cap) + gift[k];
                r.cap = Math.max(r.cap, r.baseCap);
            }
            ResourcesManager.add(gift);
        }
    }

    function prestige(state, type) {
        const avail = resetAvailability(state);
        if (type === 'relic') {
            if (!avail.relic) return { ok: false, msg: '需要魔法知识上限达到 200。' };
            const gain = relicGain(state);
            performReset(state, { type: 'relic', relic: gain, label: '时空回响' });
            return { ok: true, msg: '时空回响！获得 ' + Utils.fmtInt(gain) + ' 奥术遗物。' };
        }
        if (type === 'star') {
            if (!avail.star) return { ok: false, msg: '需要先研究「星辉共鸣」（第 4 时代 · 高塔时代）。' };
            const relics = relicGain(state) * 2;
            const stars = starGain(state);
            performReset(state, { type: 'star', relic: relics, star: stars, label: '星辰升华' });
            return { ok: true, msg: '星辰升华！获得 ' + Utils.fmtInt(relics) + ' 奥术遗物与 ' + Utils.fmtInt(stars) + ' 星辉。' };
        }
        if (type === 'core') {
            if (!avail.core) return { ok: false, msg: '需要先研究「虚空撕裂」（第 6 时代 · 虚空时代）。' };
            const relics = relicGain(state) * 5;
            const stars = Math.floor(starGain(state) * 1.5);
            const cores = coreGain(state);
            performReset(state, { type: 'core', relic: relics, star: stars, core: cores, label: '原初归寂' });
            return { ok: true, msg: '原初归寂！获得 ' + Utils.fmtInt(cores) + ' 原初之核、' + Utils.fmtInt(stars) + ' 星辉与 ' + Utils.fmtInt(relics) + ' 奥术遗物。' };
        }
        if (type === 'ash') {
            if (!avail.ash) return { ok: false, msg: '需要先研究「永寂仪式」（第 8 时代 · 归墟时代）。' };
            const relics = relicGain(state) * 10;
            const stars = starGain(state) * 2;
            const cores = coreGain(state) * 2;
            const ash = ashGain(state);
            performReset(state, { type: 'ash', relic: relics, star: stars, core: cores, ash: ash, label: '万象归墟' });
            return { ok: true, msg: '万象归墟！获得 ' + Utils.fmtInt(ash) + ' 归墟之烬、' + Utils.fmtInt(cores) +
                ' 原初之核、' + Utils.fmtInt(stars) + ' 星辉与 ' + Utils.fmtInt(relics) + ' 奥术遗物。' };
        }
        return { ok: false };
    }

    /* 蓝图只记录已经完成的普通科技与建筑数量。不会替玩家消耗传承货币。 */
    function captureBlueprint(state) {
        if (!EffectsManager.hasSpecial(state, 'autoUpgrade')) return { ok: false, msg: '需要先解锁自动研习。' };
        const techs = TECHS_ORDER.filter(n => state.techs[n].researched &&
            !Object.keys(TECHS_CONFIG[n].cost).some(k => RESOURCES_CONFIG[k].prestige));
        const buildings = {};
        for (const n of BUILDINGS_ORDER) {
            if (state.buildings[n].count) buildings[n] = state.buildings[n].count;
        }
        if (!techs.length && !Object.keys(buildings).length) return { ok: false, msg: '先完成研究或建造，再记录蓝图。' };
        state.settings.blueprint = { techs, buildings };
        return { ok: true, msg: '已记录本轮蓝图。可在设置中开启自动重建。' };
    }

    function blueprintActive(state) {
        return state.settings.autoBlueprint && state.settings.blueprint && EffectsManager.hasSpecial(state, 'autoUpgrade');
    }

    function blueprintStep(state) {
        // 手动订单、试炼选择和轮回祝福优先。每次最多执行一笔，不产生等待订单。
        if (!blueprintActive(state) || state.queue.items.length || Blessings.hasOffer(state)) return;
        const plan = state.settings.blueprint;
        for (const name of plan.techs) {
            if (state.techs[name].researched || !ProductionEngine.techAvailable(state, name)) continue;
            const price = QueueEngine.quote(state, 'tech', name);
            if (Object.keys(price).some(k => RESOURCES_CONFIG[k].prestige)) continue;
            if (ResourcesManager.canAfford(price)) return QueueEngine.enqueue(state, 'tech', name, 1, { queueIfUnaffordable: false });
        }
        // 先补上基础生产和住房，再轮流补齐各类建筑。
        const pop = state.localResources.population;
        let best = null, score = Infinity;
        for (const name of BUILDINGS_ORDER) {
            const b = state.buildings[name], target = plan.buildings[name] || 0;
            if (!b.unlocked || b.count >= target) continue;
            const cfg = BUILDINGS_CONFIG[name];
            if (cfg.pop && pop.used >= pop.capacity && !EffectsManager.hasSpecial(state, 'perfectEfficiency')) continue;
            const price = ProductionEngine.buildingPrice(state, name);
            if (!ResourcesManager.canAfford(price)) continue;
            const priority = name === '拾荒棚' && !b.count ? -2 :
                (cfg.providesLocal.population && pop.used >= pop.capacity ? -1 : b.count / target);
            if (priority < score) { best = name; score = priority; }
        }
        if (best) return QueueEngine.enqueue(state, 'building', best, 1, { queueIfUnaffordable: false });
    }

    /* ---------------- 自动化 ---------------- */
    function autoBuildStep(state) {
        if (blueprintActive(state)) return blueprintStep(state);
        if (!state.settings.autoBuild) return null;
        if (!EffectsManager.hasSpecial(state, 'autoBuild')) return null;
        if (QueueEngine.isFull(state)) return null;                       // 队列满了就先等
        const population = state.localResources.population;
        const populationFull = !EffectsManager.hasSpecial(state, 'perfectEfficiency') &&
            population.used + 1e-9 >= population.capacity;
        let best = null, bestPrice = null;
        for (const name in state.buildings) {
            const b = state.buildings[name];
            if (!b.unlocked || b.visible === false) continue;
            const cfg = BUILDINGS_CONFIG[name];
            if (!cfg) continue;
            if (populationFull) {
                /* 人口不足时只允许扩住房；否则重置后的 0/0 会被误判成
                   「人口已满」，自动建造永远等不到第一座帐篷。 */
                const active = ProductionEngine.activeConfig(cfg, b);
                const provides = typeof active.providesLocal === 'function'
                    ? active.providesLocal(state)
                    : (active.providesLocal || {});
                if (!(provides.population > 0)) continue;
            }
            const price = ProductionEngine.buildingPrice(state, name);
            if (!ResourcesManager.canAfford(price)) continue;
            let total = 0;
            for (const k in price) total += price[k] / Math.max(1e-9, state.resources[k].cap);
            if (!best || total < bestPrice) { best = name; bestPrice = total; }
        }
        if (!best) return null;
        /* 自动化只做「立即建成」，不会把买不起的东西塞进队列 */
        return QueueEngine.enqueue(state, 'building', best, 1, { queueIfUnaffordable: false });
    }

    /* 自动买升级：和自动建造共用建造队列，买得起才会下单 */
    function autoUpgradeStep(state) {
        if (blueprintActive(state) || !state.settings.autoUpgrade) return null;
        if (!EffectsManager.hasSpecial(state, 'autoUpgrade')) return null;
        if (QueueEngine.isFull(state)) return null;
        let best = null, bestPrice = null;
        for (const name in state.upgrades) {
            const u = state.upgrades[name];
            const cfg = UPGRADES_CONFIG[name];
            if (!u || !cfg || !u.visible) continue;
            if (u.level >= cfg.cap) continue;                       // 满级的不再浪费材料
            const price = ProductionEngine.upgradePrice(state, name);
            if (!ResourcesManager.canAfford(price)) continue;
            let total = 0;
            for (const k in price) total += price[k] / Math.max(1e-9, state.resources[k].cap);
            if (!best || total < bestPrice) { best = name; bestPrice = total; }
        }
        if (!best) return null;
        return QueueEngine.enqueue(state, 'upgrade', best, 1, { queueIfUnaffordable: false });
    }

    /* 自动远征：优先重复上一片区域；没有历史时从最高层往下找能打的。
       成功率低于 35% 的不派队 —— 免得自动系统把物资全送进必败的远征。 */
    const AUTO_EXP_MIN_CHANCE = 0.35;
    function autoExpeditionStep(state) {
        if (!state.settings.autoExpedition) return null;
        if (!EffectsManager.hasSpecial(state, 'autoExpedition')) return null;
        if (ExpeditionEngine.activeCount(state) >= ExpeditionEngine.maxParties(state)) return null;

        const order = [];
        const last = state.expedition.history[0];
        if (last && ExpeditionEngine.findRegion(last.region)) order.push(last.region);
        for (let i = EXPEDITIONS_CONFIG.length - 1; i >= 0; i--) {
            const name = EXPEDITIONS_CONFIG[i].name;
            if (order.indexOf(name) < 0) order.push(name);
        }

        for (const name of order) {
            const region = ExpeditionEngine.findRegion(name);
            if (!region) continue;
            const check = ExpeditionEngine.canStart(state, region);
            if (!check.ok) continue;
            if (ExpeditionEngine.successChance(state, region) < AUTO_EXP_MIN_CHANCE) continue;
            return startExpedition(state, name);
        }
        return null;
    }

    function startExpedition(state, name) {
        const res = ExpeditionEngine.start(state, name);
        if (res.ok) ProductionEngine.computeProductionAndCaps(state);
        return res;
    }

    window.Actions = {
        buyBuilding, setBuildingActive, setBuildingMode,
        research, buyUpgrade, setPolicy, buyPermanent, permanentCost, permVisible,
        toggleChallenge, activeStars, relicGain, starGain, coreGain, resetAvailability,
        ashGain,
        prestige, performReset, autoBuildStep, autoExpeditionStep, startExpedition,
        autoUpgradeStep, AUTO_EXP_MIN_CHANCE, captureBlueprint, blueprintActive,
    };
})();
