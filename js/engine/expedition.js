/* =========================================================
   遗迹远征：派出队伍 → 等待若干游戏日 → 按军力判定成败
   远征队可以同时有多支（由遗迹英雄「门后的低语」解锁第二支）。
   遗迹限定英雄会在这里改变规则：熟悉路线、败不空手、鉴定秘宝、
   保底探宝、缩短行程、多派一队。
   ========================================================= */
(function () {
    let seq = 1;
    const M = () => window.HERO_MECHS || {};

    const { island, branches, budget } = ISLAND_ROUTES;
    const branch = route => Object.prototype.hasOwnProperty.call(branches, route);

    function findRegion(name, route) {
        const base = EXPEDITIONS_CONFIG.find(r => r.name === name);
        if (!route) return base;
        return name === island && branch(route) ? { ...base, ...branches[route], route } : null;
    }
    function unlocked(s) { return (s.expedition.mastery[island] || 0) > 0; }

    // 路线、批次和出发资格随队保存，返程时仍按当前军力计算。
    function migrate(s) {
        const e = s.expedition;
        const counter = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
        e.mastery[island] = counter(e.mastery[island]);
        const l = e.letters || {};
        e.letters = {
            id: counter(l.id), active: l.active === true && counter(l.id) > 0 && s.stats.resets.ash > 0 && unlocked(s),
            trips: counter(l.trips), spent: Math.min(budget,counter(l.spent)),
            lab: Math.min(2,counter(l.lab)), garden: Math.min(2,counter(l.garden)),
        };
        s.stats.letterBest = counter(s.stats.letterBest);
        if (!branch(s.run.route)) s.run.route = '';
        if (!branch(s.settings.islandAuto)) s.settings.islandAuto = '';
        s.settings.islandFallback = s.settings.islandFallback === true;
        e.active = e.active.filter(p => p && findRegion(p.region,p.route) && Number.isFinite(p.endDay) &&
            Number.isFinite(p.startDay) && Number.isFinite(p.duration) && p.duration > 0).slice(0,2);
        e.active.forEach((p,i) => {
            p.id = 'loaded' + i;
            if (!branch(p.route) || p.batch !== e.letters.id || !e.letters.active) delete p.batch;
        });
        e.history = e.history.filter(h => h && h.loot && typeof h.region === 'string').slice(0,30);
    }

    function beginLetters(s) {
        if (!unlocked(s) || !s.stats.resets.ash || s.expedition.letters?.active) return false;
        const id = (s.expedition.letters?.id || 0) + 1;
        s.expedition.letters = { active: true, id, spent: 0, trips: 0, lab: 0, garden: 0 };
        return true;
    }
    function letterCheck(s, region) {
        const l = s.expedition.letters, k = region?.route;
        if (!l?.active || !branch(k) || !s.stats.resets.ash) return '请先开启「两封回信」。';
        if (l[k] >= 2) return '这条路线的线索已找齐。';
        if (parties(s).some(p => p.batch === l.id && p.route === k)) return '已有队伍在找这份记录。';
        if (l.spent + region.cost.食物 > budget) return '剩余预算不够，请放弃后重新挑战。';
        if (successChance(s,region) < Actions.AUTO_EXP_MIN_CHANCE) return '挑战队出发胜算至少要有 35%。';
        return '';
    }
    function settleLetters(s, party, success, chance) {
        const l = s.expedition.letters, k = party.route;
        if (!l?.active || !branch(k) || l.id !== party.batch) return '';
        const add = chance <= 0 ? 0 : Math.min(2-l[k], success ? 2 : 1);
        l[k] += add;
        if (l.lab === 2 && l.garden === 2) {
            l.active = false;
            s.stats.letterBest = Math.min(s.stats.letterBest || Infinity, l.trips);
            return '两封回信已送达。「回信人」称号和两段手记可在远征页查看。' + (l.trips === 2 ? '金色印记已点亮。' : '');
        }
        const minimum = Object.keys(branches).reduce((v,key) => v + (l[key]<2 ? branches[key].cost.食物 : 0),0);
        const msg = add ? '找到了 ' + add + ' 份线索。' : '返程时军力过低，没能带回线索。';
        if (!parties(s).some(p => p.batch === l.id) && l.spent + minimum > budget) {
            l.active = false;
            return msg + '余粮预算不足，挑战结束，可重新接取。';
        }
        return msg;
    }

    /* 在外面的远征队 */
    function parties(state) {
        if (!Array.isArray(state.expedition.active)) state.expedition.active = [];
        return state.expedition.active;
    }
    function activeCount(state) { return parties(state).length; }
    function maxParties(state) {
        const m = M().secondParty;
        return 1 + (m && window.Heroes && Heroes.hasMech(state, 'secondParty') ? (m.extra || 1) : 0);
    }
    function masteredClears(state, region) {
        const map = state.expedition.mastery || {};
        return map[region.name] || 0;
    }
    /* 熟路带来的耗时折扣（0 ~ 上限） */
    function masteryCut(state, region) {
        const m = M().mastery;
        if (!m || !window.Heroes || !Heroes.hasMech(state, 'mastery')) return 0;
        return Math.min(m.max || 0.5, masteredClears(state, region) * (m.per || 0.05));
    }
    /* 这层遗迹的实际耗时（含熟路与「背星而行」） */
    function durationOf(state, region) {
        let days = region.days * (1 - masteryCut(state, region));
        const fast = M().fastTravel;
        if (fast && window.Heroes && Heroes.hasMech(state, 'fastTravel')) days *= (fast.mul || 0.5);
        return Math.max(1, Math.round(days));
    }

    /* 军力低于建议值的这个比例时，成功率直接为 0：低级队伍进高等级遗迹打不过。 */
    const MIN_POWER_RATIO = 0.4;

    function successChance(state, region) {
        const power = state.localResources.power.amount * (1 + EffectsManager.additive(state, 'expeditionPower'));
        const ratio = power / Math.max(1, region.power);
        if (!isFinite(ratio) || ratio <= MIN_POWER_RATIO) return 0;
        /* 0.4 ~ 0.8 倍建议军力之间线性爬升，达到 0.8 倍后沿用原来的曲线 */
        const gate = Utils.clamp((ratio - MIN_POWER_RATIO) / 0.4, 0, 1);
        const base = 0.25 + 0.45 * Math.log10(1 + ratio * 3);
        return Utils.clamp(base * gate, 0, 0.98);
    }

    function canStart(state, region, challenge = false) {
        if (!region) return { ok: false, msg: '未知区域。' };
        if (region.route && !unlocked(state)) return { ok: false, msg: '本轮先成功探索一次破碎浮空岛。' };
        if (region.route && !successChance(state,region)) return { ok: false, msg: '这条路目前没有胜算，请先提高军力。' };
        const reason = challenge && letterCheck(state,region);
        if (reason) return { ok: false, msg: reason };
        const slots = maxParties(state);
        if (activeCount(state) >= slots) {
            return { ok: false, msg: slots > 1 ? '两支远征队都在外面，等它们回来。' : '远征队仍在外面。' };
        }
        if (!ResourcesManager.canAfford(region.cost)) return { ok: false, msg: '物资不足。', lack: ResourcesManager.missing(region.cost) };
        return { ok: true };
    }

    function start(state, name, route = '', challenge = false) {
        const region = findRegion(name, route);
        if (!region) return { ok: false, msg: '未知区域。' };
        const check = canStart(state, region, challenge);
        if (!check.ok) return check;
        ResourcesManager.spend(region.cost);
        const dur = durationOf(state, region);
        const party = {
            id: 'ex' + (seq++),
            region: name, route,
            startDay: state.gameDays,
            endDay: state.gameDays + dur,
            duration: dur,
        };
        if (challenge) {
            const l = state.expedition.letters;
            l.spent += region.cost.食物;
            l.trips++;
            party.batch = l.id;
        }
        parties(state).push(party);
        return { ok: true, msg: '远征队已出发前往「' + (region.label || name) + '」（预计 ' + dur + ' 日）。', party: party };
    }

    function progress(state, party) {
        if (!party) return 0;
        return Utils.clamp((state.gameDays - party.startDay) / Math.max(1e-6, party.endDay - party.startDay), 0, 1);
    }

    function remaining(state, party) {
        if (!party) return 0;
        return Math.max(0, party.endDay - state.gameDays);
    }

    function rollLoot(state, region, factor) {
        const gained = {};
        for (const res in region.loot) {
            const range = region.loot[res];
            let amount = Utils.rnd(range[0], range[1]) * factor;
            if (amount > 0) gained[res] = Math.floor(amount * 100) / 100;
        }
        if (region.relics && region.relics[1] > 0) {
            const relics = region.relics[0] + Utils.rnd(0, region.relics[1] - region.relics[0]);
            gained['奥术遗物'] = (gained['奥术遗物'] || 0) + Math.floor(relics * factor);
        }
        return gained;
    }

    /* 结算一支远征队（由主循环在到点时调用） */
    function finish(state, party) {
        const list = parties(state);
        const idx = list.indexOf(party);
        if (idx < 0 || state.gameDays < party.endDay) return null;
        list.splice(idx, 1);
        const region = findRegion(party.region,party.route);
        if (!region) return null;

        const noLoss = !!(M().noLoss && window.Heroes && Heroes.hasMech(state, 'noLoss'));
        const rewardMult = (1 + EffectsManager.additive(state, 'expeditionReward'));
        const chance = successChance(state, region);
        const success = Math.random() < chance;
        const factor = (success ? 1 : (noLoss ? 1 : 0.25)) * rewardMult;
        const loot = rollLoot(state, region, factor);

        /* 走熟的路线：只有成功才累积 */
        state.expedition.mastery = state.expedition.mastery || {};
        const clearsBefore = state.expedition.mastery[region.name] || 0;
        if (success) state.expedition.mastery[region.name] = clearsBefore + 1;

        /* 秘宝：原本按概率，拥有「必有所得」后每 N 次成功保底一件 */
        let artifact = null;
        if (success) {
            const pity = M().artifactPity;
            const hasPity = !!(pity && window.Heroes && Heroes.hasMech(state, 'artifactPity'));
            state.expedition.dry = (state.expedition.dry || 0) + 1;
            const base = region.artifact * Utils.clamp(1 + EffectsManager.additive(state, 'artifactQuality'), 0.5, 3);
            const guaranteed = hasPity && state.expedition.dry >= (pity.need || 5);
            if (window.Artifacts && (Math.random() < base || guaranteed)) {
                artifact = Artifacts.generate(state, region.tier);
                state.expedition.dry = 0;
            }
        }

        if (region.route === 'garden') loot.食物 = Math.min(720, loot.食物 || 0);
        const received = {}, overflow = {};
        for (const res in loot) {
            const before = ResourcesManager.amount(res);
            ResourcesManager.add({ [res]: loot[res] });
            received[res] = Math.max(0,ResourcesManager.amount(res) - before);
            if (loot[res] - received[res] > 1e-6) overflow[res] = loot[res] - received[res];
        }
        const report = settleLetters(state, party, success, chance);
        const discovered = success && region.name === island && !clearsBefore;
        if (report || discovered) EventEngine.addLog(state, report || '带回的旧地图上标出了两条路。下次可以去旧实验室或空中温室。');

        state.stats.expeditions++;
        if (!success) state.stats.expeditionsFailed++;

        const record = {
            region: region.name,
            day: state.gameDays,
            success: success,
            chance: chance,
            loot, received, overflow, report, route: region.route || '',
            artifact: artifact ? artifact.name : null,
        };
        state.expedition.history.unshift(record);
        if (state.expedition.history.length > 30) state.expedition.history.pop();

        /* 这一层遗迹的限定英雄：首次成功必得，之后还没拿到时每次成功 15% 再遇一次 */
        let heroDrop = null;
        const drop = window.Heroes ? Heroes.expeditionHeroFor(region.name) : null;
        if (success && drop && !Heroes.hasHero(state, drop.id)) {
            const firstClear = clearsBefore === 0;
            if (firstClear || Math.random() < 0.15) {
                const r = Heroes.recruit(state, drop.id);
                heroDrop = { hero: drop, isNew: !!r.isNew, relic: r.relic || 0 };
                record.hero = drop.name;
            }
        }

        const name = region.label || region.name;
        return Object.assign(record, { regionName: name, artifactObj: artifact, heroDrop: heroDrop });
    }

    window.ExpeditionEngine = {
        findRegion, successChance, canStart, start, progress, remaining, finish,
        parties, activeCount, maxParties, durationOf, masteryCut, masteredClears,
        MIN_POWER_RATIO, beginLetters, unlocked, migrate,
    };
})();
