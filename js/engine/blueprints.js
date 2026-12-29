/* 三栏蓝图。设置记录跨轮偏好，run 只保存本轮的接管、等待和完工状态。 */
(function () {
    const unlocked = s => EffectsManager.hasSpecial(s, 'autoUpgrade');
    const validSlot = i => Number.isInteger(i) && i >= 0 && i < 3;
    const ordinary = price => !Object.keys(price).some(k => RESOURCES_CONFIG[k].prestige);
    function clean(plan, i) {
        if (!Array.isArray(plan?.techs) || !plan.buildings || typeof plan.buildings !== 'object') return null;
        const techs = TECHS_ORDER.filter(n => plan.techs.includes(n) && ordinary(TECHS_CONFIG[n].cost));
        const buildings = {};
        for (const n of BUILDINGS_ORDER) {
            const count = plan.buildings[n];
            if (Number.isSafeInteger(count) && count > 0) buildings[n] = count;
        }
        if (!techs.length && !Object.keys(buildings).length) return null;
        const label = typeof plan.name === 'string' && plan.name.trim();
        return { name: label ? Array.from(label).slice(0, 16).join('') : '蓝图 ' + (i + 1), techs, buildings };
    }

    function migrate(s, version) {
        const o = s.settings;
        const slots = version >= 11 && Array.isArray(o.plans) ? o.plans : [o.blueprint];
        o.plans = [0,1,2].map(i => clean(slots[i], i));
        o.planSlot = version >= 11 && validSlot(o.planSlot) ? o.planSlot : 0;
        o.blueprint = o.plans[o.planSlot];
        o.autoBlueprint = !!o.blueprint && o.autoBlueprint === true;
        if (!['same','manual','ask'].includes(o.nextPlan) && !(validSlot(o.nextPlan) && o.plans[o.nextPlan])) o.nextPlan = 'same';
        o.stopAfterPlan = !!o.stopAfterPlan;
        for (const k of ['holdPlan', 'stopBuying', 'planDone']) s.run[k] = s.run[k] === true;
        if (!o.plans.some(Boolean)) s.run.holdPlan = false;
    }

    function select(s, i) {
        const o = s.settings;
        if (!unlocked(s) || !validSlot(i) || !o.plans[i]) return;
        o.planSlot = i;
        o.blueprint = o.plans[i];
        o.autoBlueprint = true;
        s.run.planDone = s.run.holdPlan = s.run.stopBuying = false;
    }

    function put(s, i, plan) {
        if (!validSlot(i) || !unlocked(s)) return false;
        const o = s.settings;
        const p = clean(plan, i);
        if (plan && !p) return false;
        o.plans[i] = p;
        if (!p && o.nextPlan === i) o.nextPlan = 'same';
        if (i === o.planSlot || !o.blueprint) {
            o.planSlot = i;
            o.blueprint = p;
            s.run.planDone = false;
            if (!p) o.autoBlueprint = false;
        }
        if (!o.plans.some(Boolean)) s.run.holdPlan = false;
        return true;
    }

    function capture(s, i = s.settings.planSlot) {
        const buildings = {};
        for (const name of BUILDINGS_ORDER) buildings[name] = s.buildings[name].count;
        const techs = TECHS_ORDER.filter(n => s.techs[n].researched);
        if (!unlocked(s)) return { ok: false, msg: '需要先解锁自动研习。' };
        if (!put(s, i, { name: s.settings.plans[i]?.name, buildings, techs })) {
            return { ok: false, msg: '先完成研究或建造，再记录蓝图。' };
        }
        return { ok: true, msg: '已记录到第 ' + (i + 1) + ' 栏。' };
    }

    function begin(s) {
        const next = s.settings.nextPlan;
        s.settings.nextPlan = 'same';
        if (!unlocked(s)) return;
        if (validSlot(next)) select(s, next);
        if (next === 'ask') s.run.holdPlan = true;
        if (next === 'manual') s.run.stopBuying = true;
    }

    const blocked = s => s.run.holdPlan || s.run.stopBuying ||
        (unlocked(s) && Blessings.hasOffer(s) && s.settings.plans.some(Boolean));
    const active = s => !!(s.settings.autoBlueprint && s.settings.blueprint && !s.run.planDone && unlocked(s));

    function progress(s, plan) {
        const tech = plan.techs.filter(n => s.techs[n].researched).length;
        let have = 0, total = 0;
        for (const [n, target] of Object.entries(plan.buildings)) {
            have += Math.min(target, s.buildings[n].count);
            total += target;
        }
        return { tech, have, total, done: have === total && tech === plan.techs.length };
    }

    // 同一个判断供界面和下单使用。只在玩家展开缺口时计算等待时间。
    function inspect(s, details = false) {
        const plan = s.settings.blueprint;
        const reasons = new Map();
        let best = null;
        function hold(key, message) {
            if (!details) return;
            const entry = reasons.get(key) || { count: 0, message };
            entry.count++;
            reasons.set(key, entry);
        }
        function check(kind, name, rank) {
            const price = QueueEngine.quote(s, kind, name);
            if (!ordinary(price)) return hold('传承', name + '需要传承资源，请手动决定。');
            const lacks = ResourcesManager.missing(price);
            if (Object.keys(lacks).length) {
                if (!details) return;
                let days = 0;
                for (const [k, need] of Object.entries(lacks)) {
                    const r = s.resources[k];
                    if (price[k] > r.cap + 1e-9) return hold('仓'+k, name + '需要' + k + ' ' + Utils.fmtNum(price[k]) +
                        '，上限还差 ' + Math.ceil(price[k] - r.cap) + '。请先扩容。');
                    if (r.production <= 0) return hold('缺'+k, name + '还差 ' + Math.ceil(need) + ' ' + k + '，净产量不足。请检查生产和消耗。');
                    days = Math.max(days, need / r.production);
                }
                const what = Object.keys(lacks).map(k => Math.ceil(lacks[k]) + ' ' + k).join('、');
                return hold('等'+Object.keys(lacks)[0], name + '还差 ' + what + '，保持当前产量约需 ' + Math.ceil(days / (s.speed || 1)) + ' 秒。');
            }
            if (!best || rank < best.rank) best = { kind, name, rank };
        }
        for (const n of plan.techs) {
            if (s.techs[n].researched) continue;
            const pre = TECHS_CONFIG[n].prereq.find(k => !s.techs[k].researched);
            if (pre) hold('前置'+pre, n + '还需要先研究「' + pre + '」。');
            else check('tech', n, 0);
        }
        const pop = s.localResources.population;
        for (const [n,target] of Object.entries(plan.buildings)) {
            const b = s.buildings[n], cfg = BUILDINGS_CONFIG[n];
            if (b.count >= target) continue;
            if (!b.unlocked) {
                hold('前置'+cfg.tech, n + '需要先研究「' + cfg.tech + '」。');
                continue;
            }
            if (cfg.pop && pop.used + cfg.pop > pop.capacity + 1e-8 && !EffectsManager.hasSpecial(s,'perfectEfficiency')) {
                hold('人手', n + '需要 ' + cfg.pop + ' 人。请增建住房或停用闲置建筑。');
                continue;
            }
            const rank = n === '拾荒棚' && !b.count ? -2 :
                (cfg.providesLocal.population && pop.capacity - pop.used < 1 ? -1 : 1 + b.count / target);
            check('building', n, rank);
        }
        return { best, reasons: [...reasons.values()].sort((a,b) => b.count - a.count) };
    }

    function step(s) {
        if (!active(s) || s.paused || blocked(s) || s.queue.items.length || Blessings.hasOffer(s)) return;
        const {best} = inspect(s);
        if (best) return QueueEngine.enqueue(s, best.kind, best.name, 1, { queueIfUnaffordable: false });
        if (!progress(s, s.settings.blueprint).done) return;
        s.run.planDone = true;
        s.run.stopBuying = s.settings.stopAfterPlan;
        const msg = '蓝图「' + s.settings.blueprint.name + '」已完成。' +
            (s.run.stopBuying ? '本轮自动采购已暂停。' : '自动建造和升级已按原设置运行。');
        EventEngine.addLog(s,msg);
        if (window.UI) UI.toast(msg,'gold');
    }

    window.Blueprints = { migrate, capture, select, put, begin, unlocked, blocked, active, progress, inspect, step };
})();
