/* 存档：本地存储、导入导出、离线收益 */
(function () {
    /* 存档键：改名后使用新键，但会读取旧键并自动迁移，避免老玩家丢档 */
    const SAVE_KEY = 'arcane-embers-save';
    const HISTORY_KEY = SAVE_KEY + '-history';
    let clearing = false;
    // 只在内存中记录本页上次读取或写入的原文。另一标签页更新或清档后，旧页不得自动覆盖。
    let knownSave = null;
    const LEGACY_SAVE_KEYS = ['magic-rebuilder-save'];

    function readRaw() {
        try {
            const cur = localStorage.getItem(SAVE_KEY);
            if (cur) return { raw: cur, key: SAVE_KEY };
        } catch (e) { /* 忽略 */ }
        for (const k of LEGACY_SAVE_KEYS) {
            try {
                const old = localStorage.getItem(k);
                if (old) return { raw: old, key: k };
            } catch (e) { /* 忽略 */ }
        }
        return null;
    }

    function serialize(state) {
        const data = {};
        for (const k in state) {
            if (k === 'effects') continue;
            data[k] = state[k];
        }
        data.lastSave = data.lastTick = Date.now();
        data.offlineReport = null;
        return JSON.stringify(data);
    }

    // 页面间的异步写入串行执行。卸载时仍要同步保存，因此所有写入还会检查原文和短期占用标记。
    const BUSY = SAVE_KEY + '-writing';
    const conflict = () => ({ ok: false, conflict: true, msg: '其他页面已保存或正在写入，本次没有覆盖。请先导出想保留的进度。' });
    async function exclusive(fn) {
        if (!window.navigator?.locks) return fn();
        try { return await navigator.locks.request(SAVE_KEY, fn); }
        catch { return { ok: false, msg: '浏览器未能锁定存档，已停止操作。请先导出进度。' }; }
    }

    function guarded(fn) {
        let owned;
        try {
            if (clearing || hasConflict()) return conflict();
            const busy = localStorage.getItem(BUSY);
            if (busy && Number(busy.split('/')[0]) > Date.now()) return conflict();
            owned = (Date.now() + 15000) + '/' + (window.crypto?.randomUUID?.() || Math.random());
            localStorage.setItem(BUSY, owned);
            const current = () => localStorage.getItem(BUSY) === owned && !hasConflict();
            return current() ? fn(current) : conflict();
        } catch {
            return { ok: false, msg: '本机无法写入存档，请检查浏览器存储空间或导出当前进度。' };
        } finally {
            try { if (owned && localStorage.getItem(BUSY) === owned) localStorage.removeItem(BUSY); }
            catch { /* 标记会过期 */ }
        }
    }

    function save(state) {
        return guarded(current => ({ ok: writeMain(state, current) })).ok;
    }

    function writeMain(state, current) {
        try {
            const raw = serialize(state);
            if (!current()) return false;
            localStorage.setItem(SAVE_KEY, raw);
            knownSave = raw;
            state.lastSave = state.lastTick = Date.now();
            return true;
        } catch (e) {
            console.warn('保存失败', e);
            return false;
        }
    }

    function hasConflict() {
        try { return localStorage.getItem(SAVE_KEY) !== knownSave; }
        catch (e) { return true; }
    }

    function autosave(state) {
        return state.settings.autosave && !hasConflict() && save(state);
    }

    function hasSave() {
        return !!readRaw();
    }

    function plainObject(value) {
        return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    }
    function finiteNumber(value, fallback) {
        return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    }
    function nonNegative(value, fallback) {
        return Math.max(0, finiteNumber(value, fallback));
    }
    function wholeNonNegative(value, fallback) {
        return Math.max(0, Math.floor(finiteNumber(value, fallback)));
    }

    /* 把存档数据应用到全局状态（缺失字段用默认值补齐） */
    function applyData(state, data) {
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            throw new Error('存档根节点必须是对象。');
        }
        initState();
        for (const k in data) {
            if (k === 'effects' || !Object.prototype.hasOwnProperty.call(state, k)) continue;
            state[k] = data[k];
        }
        /* 无论来源版本多旧，载入完成后都以当前结构版本保存。 */
        state.version = SAVE_VERSION;
        let needsRosterMigration = false;
        for (const key of ['resources', 'localResources', 'buildings', 'techs', 'upgrades',
            'policies', 'permanent', 'achievements', 'challenges']) {
            state[key] = plainObject(state[key]);
        }
        /* 兼容新增内容 */
        for (const k in RESOURCES_CONFIG) {
            if (!state.resources[k] || typeof state.resources[k] !== 'object' || Array.isArray(state.resources[k])) {
                state.resources[k] = { amount: 0, cap: RESOURCES_CONFIG[k].cap, baseCap: RESOURCES_CONFIG[k].cap, production: 0, visible: false };
            }
            const r = state.resources[k];
            const cfg = RESOURCES_CONFIG[k];
            r.amount = nonNegative(r.amount, 0);
            r.cap = nonNegative(r.cap, cfg.cap);
            r.baseCap = nonNegative(r.baseCap, cfg.cap);
            r.production = finiteNumber(r.production, 0);
            r.visible = !!r.visible;
        }
        for (const k in LOCAL_RESOURCES_CONFIG) {
            if (!state.localResources[k] || typeof state.localResources[k] !== 'object' || Array.isArray(state.localResources[k])) {
                state.localResources[k] = { amount: 0, capacity: 0, used: 0, visible: k === 'population' };
            }
            const r = state.localResources[k];
            r.amount = nonNegative(r.amount, 0);
            r.capacity = nonNegative(r.capacity, 0);
            r.used = nonNegative(r.used, 0);
            r.visible = !!r.visible;
        }
        for (const k in BUILDINGS_CONFIG) {
            if (!state.buildings[k] || typeof state.buildings[k] !== 'object' || Array.isArray(state.buildings[k])) {
                state.buildings[k] = { count: 0, active: 0, visible: false, locked: false, price: {}, efficiency: 1, mode: 0 };
            }
            const b = state.buildings[k];
            b.count = wholeNonNegative(b.count, 0);
            b.active = Math.min(b.count, wholeNonNegative(b.active, 0));
            b.visible = !!b.visible;
            b.unlocked = !!b.unlocked;
            b.locked = !!b.locked;
            b.price = plainObject(b.price);
            b.efficiency = Utils.clamp(finiteNumber(b.efficiency, 1), 0, 1);
            b.mode = Math.max(0, Math.floor(finiteNumber(b.mode, 0)));
        }
        /* 建筑拆分迁移（写成幂等的：迁移过的存档再迁一次不会有任何变化）：
           旧的「元素祭坛」本来是一个建筑三种模式（模式是全体共用的），现在拆成火 / 水 / 土三座独立建筑，
           按旧档当时选中的模式把数量搬过去；「观星台」的预言模式拆成独立的「预言台」。
           这里刻意不做「只迁一次」的标记——标记本身也会被上一份存档残留影响，
           而这段逻辑本身就是幂等的（旧键删除后第二次找不到东西，数量也不会重复累加）。 */
        {
            const legacyElement = state.buildings['元素祭坛'];
            if (legacyElement && legacyElement.count > 0) {
                const target = ['火之祭坛', '水之祭坛', '土之祭坛'][legacyElement.mode || 0] || '火之祭坛';
                const t = state.buildings[target];
                if (t) {
                    t.count += legacyElement.count;
                    t.active = Math.min(t.count, (t.active || 0) + Math.min(legacyElement.active || 0, legacyElement.count));
                    t.unlocked = true;
                    t.visible = true;
                }
            }
            delete state.buildings['元素祭坛'];
            const legacyObs = state.buildings['观星台'];
            if (legacyObs && (legacyObs.mode || 0) === 1 && legacyObs.count > 0) {
                const p = state.buildings['预言台'];
                if (p) {
                    p.count += legacyObs.count;
                    p.active = Math.min(p.count, (p.active || 0) + Math.min(legacyObs.active || 0, legacyObs.count));
                    p.unlocked = true;
                    p.visible = true;
                }
                legacyObs.count = 0;
                legacyObs.active = 0;
            }
        }
        for (const k in TECHS_CONFIG) {
            if (!state.techs[k] || typeof state.techs[k] !== 'object' || Array.isArray(state.techs[k])) {
                state.techs[k] = { researched: false, visible: false };
            }
            state.techs[k].researched = !!state.techs[k].researched;
            state.techs[k].visible = !!state.techs[k].visible;
        }
        for (const k in UPGRADES_CONFIG) {
            if (!state.upgrades[k] || typeof state.upgrades[k] !== 'object' || Array.isArray(state.upgrades[k])) {
                state.upgrades[k] = { level: 0, visible: false, price: {} };
            }
            const u = state.upgrades[k];
            u.level = Math.min(UPGRADES_CONFIG[k].cap, wholeNonNegative(u.level, 0));
            u.visible = !!u.visible;
            u.price = plainObject(u.price);
        }
        for (const k in POLICIES_CONFIG) {
            const cfg = POLICIES_CONFIG[k];
            if (!state.policies[k] || typeof state.policies[k] !== 'object' || Array.isArray(state.policies[k])) {
                state.policies[k] = { value: cfg.def, visible: false };
            }
            const p = state.policies[k];
            p.value = Utils.clamp(finiteNumber(p.value, cfg.def), cfg.min, cfg.max);
            p.visible = !!p.visible;
        }
        for (const k in PERMANENT_CONFIG) {
            if (!state.permanent[k] || typeof state.permanent[k] !== 'object' || Array.isArray(state.permanent[k])) {
                state.permanent[k] = { level: 0, researched: false };
            }
            const p = state.permanent[k];
            p.level = Math.min(PERMANENT_CONFIG[k].max, wholeNonNegative(p.level, 0));
            p.researched = !!p.researched;
        }
        for (const c of CHALLENGES_CONFIG) {
            if (!state.challenges[c.id] || typeof state.challenges[c.id] !== 'object' || Array.isArray(state.challenges[c.id])) {
                state.challenges[c.id] = { active: false, completed: false };
            }
            state.challenges[c.id].active = !!state.challenges[c.id].active;
            state.challenges[c.id].completed = !!state.challenges[c.id].completed;
        }
        state.artifacts = plainObject(state.artifacts);
        if (!Array.isArray(state.artifacts.inventory)) state.artifacts.inventory = [];
        if (!Array.isArray(state.artifacts.equipped)) state.artifacts.equipped = [];
        state.artifacts.equipped = state.artifacts.equipped.filter(art => art && typeof art === 'object');
        state.artifacts.slots = Math.min(5, Math.max(3, wholeNonNegative(state.artifacts.slots, 3)));
        /* 旧秘宝里指向「元素祭坛」的词条改指火之祭坛（其它建筑名没变） */
        const fixBuildingKeys = art => {
            if (!art || !Array.isArray(art.effects)) return;
            for (const eff of art.effects) {
                if (eff && eff['元素祭坛']) {
                    eff['火之祭坛'] = eff['元素祭坛'];
                    delete eff['元素祭坛'];
                }
            }
            /* 脆弱秘宝机制已移除：旧档里的标记直接去掉，词条数值保持原样（不再会碎裂） */
            if (art.fragile) delete art.fragile;
            /* 秘境套装：旧秘宝没有流派，用 id 稳定地补一个（同一件每次都落在同一个流派） */
            if (!art.set && window.Artifacts && Artifacts.setFromId) art.set = Artifacts.setFromId(art.id);
        };
        if (Array.isArray(state.artifacts.inventory)) state.artifacts.inventory.forEach(fixBuildingKeys);
        state.artifacts.equipped.forEach(fixBuildingKeys);
        state.queue = plainObject(state.queue);
        if (!Array.isArray(state.queue.items)) state.queue.items = [];
        state.queue.items = state.queue.items.filter(it =>
            it && typeof it === 'object' &&
            ['building', 'tech', 'upgrade'].indexOf(it.kind) >= 0 &&
            typeof it.name === 'string' &&
            Object.prototype.hasOwnProperty.call(it.kind === 'tech' ? TECHS_CONFIG :
                it.kind === 'building' ? BUILDINGS_CONFIG : UPGRADES_CONFIG, it.name)).map((it, i) => {
                const count = it.kind === 'building' ? Math.min(25, Math.max(1, wholeNonNegative(it.count, 1))) : 1;
                const built = it.seq ? Math.min(count, wholeNonNegative(it.built, 0)) : 0;
                return { id: 'loaded' + i, kind: it.kind, name: it.name, count, built, state: it.state, cost: it.cost,
                    remaining: count - built, seq: it.kind === 'building' };
            }).filter(it => it.remaining > 0);
        /* 轮回祝福：旧档没有这个字段（本轮视为未选祝福，下一次重置才会有候选） */
        state.run = plainObject(state.run);
        if (!Array.isArray(state.run.blessings)) state.run.blessings = [];
        if (!Array.isArray(state.run.offers)) state.run.offers = [];
        const blessingOk = id => !window.Blessings || !!Blessings.byId(id);
        state.run.blessings = state.run.blessings.filter(blessingOk);
        state.run.offers = state.run.offers.filter(blessingOk);
        /* 旧队列条目兼容：
           v1.1「先付款、后施工」与 v1.2「等资源 → 施工」两代存档里的订单，
           统一转成 v1.3 的「等材料的订单」；已经付过款的把材料退回，避免重复扣费。 */
        for (const it of state.queue.items) {
            it.count = Math.max(1, Math.min(25, wholeNonNegative(it.count, 1)));
            if (it.seq) {
                it.remaining = Math.min(it.count, wholeNonNegative(it.remaining, it.count));
                it.built = Math.min(it.count, wholeNonNegative(it.built, 0));
            }
            if (it.state === 'building' && it.cost) {
                it.cost = plainObject(it.cost);
                for (const k in it.cost) {
                    const r = state.resources[k];
                    if (r) r.amount = Math.min(r.cap, r.amount + nonNegative(it.cost[k], 0));
                }
            }
            delete it.state;
            delete it.dur;
            delete it.start;
            delete it.end;
            it.cost = null;
            it.est = plainObject(it.est);
        }
        if (!state.heroes || typeof state.heroes !== 'object' || Array.isArray(state.heroes)) {
            state.heroes = freshHeroes();
        }
        else {
            needsRosterMigration = !Array.isArray(state.heroes.active);
            state.heroes.owned = plainObject(state.heroes.owned);
            for (const id in state.heroes.owned) {
                state.heroes.owned[id] = Math.min(
                    GACHA_CONFIG.awakeningMax,
                    wholeNonNegative(state.heroes.owned[id], 0)
                );
            }
            state.heroes.pity = plainObject(state.heroes.pity);
            state.heroes.pulls = wholeNonNegative(state.heroes.pulls, 0);
            state.heroes.byRarity = plainObject(state.heroes.byRarity);
            /* 稀有度改版（旧档只迁移一次）：旧档里的「EX」是现在的「SS」，
               保底计数、获得次数与历史记录都要搬过来，否则老玩家的进度会白丢。
               新版自己的 EX 记录不会再被改写。 */
            if (!state.heroes.rarityMigrated) {
                state.heroes.pity.SS = state.heroes.pity.EX || state.heroes.pity.SS || 0;
                state.heroes.byRarity.SS = (state.heroes.byRarity.SS || 0) + (state.heroes.byRarity.EX || 0);
                state.heroes.byRarity.EX = 0;
                if (Array.isArray(state.heroes.history)) {
                    for (const h of state.heroes.history) if (h && h.rarity === 'EX') h.rarity = 'SS';
                }
                state.heroes.rarityMigrated = true;
            }
            delete state.heroes.pity.EX;
            for (const k in GACHA_CONFIG.pity) {
                state.heroes.pity[k] = wholeNonNegative(state.heroes.pity[k], 0);
            }
            for (const k in HERO_RARITIES) {
                state.heroes.byRarity[k] = wholeNonNegative(state.heroes.byRarity[k], 0);
            }
            state.heroes.dupRelics = wholeNonNegative(state.heroes.dupRelics, 0);
            state.heroes.dupRefunds = wholeNonNegative(state.heroes.dupRefunds, 0);
            if (!Array.isArray(state.heroes.history)) state.heroes.history = [];
            state.heroes.history = state.heroes.history.filter(h => h && typeof h === 'object');
        }
        state.expedition = plainObject(state.expedition);
        if (!state.expedition.active && state.expedition.active !== 0) {
            state.expedition.active = [];
        }
        /* 远征结构改版：以前只能同时派一支队伍（active 是单个对象），现在是一组队伍。
           旧档里正在外面的那支队伍包进数组继续跑，不会丢。 */
        if (state.expedition.active && !Array.isArray(state.expedition.active)) {
            state.expedition.active = [state.expedition.active];
        }
        if (!Array.isArray(state.expedition.active)) state.expedition.active = [];
        if (!Array.isArray(state.expedition.history)) state.expedition.history = [];
        state.expedition.mastery = plainObject(state.expedition.mastery);
        state.expedition.dry = wholeNonNegative(state.expedition.dry, 0);
        state.stats = plainObject(state.stats);
        const fresh = freshStats();
        for (const k in fresh) {
            if (state.stats[k] === undefined) state.stats[k] = fresh[k];
        }
        state.stats.playSeconds = nonNegative(state.stats.playSeconds, 0);
        for (const k of ['expeditions', 'expeditionsFailed', 'artifactsFound',
            'artifactsFiltered', 'maxChallengeStars', 'events', 'peakPopulation', 'peakKnowledge',
            'totalBuildingBuilt']) {
            state.stats[k] = wholeNonNegative(state.stats[k], 0);
        }
        state.stats.resets = plainObject(state.stats.resets);
        for (const k of ['relic', 'star', 'core', 'ash']) {
            state.stats.resets[k] = wholeNonNegative(state.stats.resets[k], 0);
        }
        if (!Array.isArray(state.stats.history)) state.stats.history = [];
        state.stats.history = state.stats.history.filter(h => h && typeof h === 'object');
        /* 领地：旧档没有这个字段 */
        state.plots = plainObject(state.plots);
        if (!Array.isArray(state.plots.claimed)) state.plots.claimed = [];
        if (window.Plots) state.plots.claimed = state.plots.claimed.filter(id => !!Plots.byId(id));
        state.settings = plainObject(state.settings);
        const freshSettingsData = freshSettings();
        for (const k in freshSettingsData) {
            if (state.settings[k] === undefined) state.settings[k] = freshSettingsData[k];
        }
        if (state.settings.autoUpgrade === undefined) state.settings.autoUpgrade = true;
        if (!state.settings.artifactFilter || typeof state.settings.artifactFilter !== 'object') {
            state.settings.artifactFilter = { enabled: false, tiers: [], sets: [], negative: false };
        }
        const filter = state.settings.artifactFilter;
        filter.enabled = !!filter.enabled;
        filter.negative = !!filter.negative;
        if (!Array.isArray(filter.tiers)) filter.tiers = [];
        if (!Array.isArray(filter.sets)) filter.sets = [];
        filter.tiers = filter.tiers.map(Number).filter(tier => Number.isInteger(tier) && tier >= 1 && tier <= 6);
        filter.sets = filter.sets.filter(set => typeof set === 'string');
        state.market = plainObject(state.market);
        state.market.resources = plainObject(state.market.resources);
        state.market.heat = plainObject(state.market.heat);
        state.market.volume = nonNegative(state.market.volume, 0);
        state.market.trades = wholeNonNegative(state.market.trades, 0);
        for (const k in RESOURCES_CONFIG) {
            if (!RESOURCES_CONFIG[k].prestige) {
                if (!state.market.resources[k] || typeof state.market.resources[k] !== 'object' || Array.isArray(state.market.resources[k])) {
                    state.market.resources[k] = { mode: 'off', level: 1 };
                }
                if (['off', 'buy', 'sell'].indexOf(state.market.resources[k].mode) < 0) {
                    state.market.resources[k].mode = 'off';
                }
                state.market.resources[k].level = Math.max(1, wholeNonNegative(state.market.resources[k].level, 1));
            }
            state.market.heat[k] = nonNegative(state.market.heat[k], 1);
        }
        if (!Array.isArray(state.activeEffects)) state.activeEffects = [];
        state.activeEffects = state.activeEffects.filter(e => e && typeof e === 'object');
        if (!Array.isArray(state.eventLogs)) state.eventLogs = [];
        state.eventLogs = state.eventLogs.filter(line => line && typeof line.text === 'string').slice(0, 60);
        state.stats.peakStars = Math.max(nonNegative(state.stats.peakStars, 0), state.resources['星辉'].amount);
        state.run.ritualPaid = state.techs['永寂仪式'].researched ? Math.min(120, wholeNonNegative(state.run.ritualPaid, 0)) : 0;
        Blueprints.migrate(state, data.version);
        ExpeditionEngine.migrate(state);
        if (state.pendingEvent === undefined) state.pendingEvent = null;
        if (window.Heroes && Heroes.sanitizeActive) {
            Heroes.sanitizeActive(state, needsRosterMigration);
        }
        ProductionEngine.updatePrices(state);
        ProductionEngine.computeProductionAndCaps(state);
    }

    function load(state) {
        const found = readRaw();
        if (!found) { knownSave = null; return false; }
        try {
            const data = JSON.parse(found.raw);
            if (!data || typeof data !== 'object' || data.version > SAVE_VERSION) return false;
            const savedAt = finiteNumber(data.lastSave, 0) || finiteNumber(data.lastTick, 0);
            const seconds = savedAt > 0 ? Math.max(0, (Date.now() - savedAt) / 1000) : 0;
            applyData(state, data);
            knownSave = found.key === SAVE_KEY ? found.raw : null;
            state.pendingEvent = null;
            state.offlineReport = null;
            if (seconds >= 60 && !state.paused) applyOffline(state, seconds);
            // 打开另一份游戏时，让原来挂在后台的页面识别出进度已由新页面接管。
            if (found.key === SAVE_KEY && (state.offlineReport || (window.document && !document.hidden))) {
                exclusive(() => autosave(state));
            }
            state.lastTick = Date.now();
            if (found.key !== SAVE_KEY && save(state)) {
                /* 从旧名字的存档迁移到新键 */
                try { localStorage.removeItem(found.key); } catch (e) { /* 忽略 */ }
                EventEngine.addLog(state, '📜 存档已迁移到新版本（秘法余烬）。');
            }
            return true;
        } catch (e) {
            console.error('读档失败', e);
            return false;
        }
    }

    function applyOffline(state, seconds) {
        const maxSec = (2 + EffectsManager.additive(state, 'offlineHours')) * 3600;
        const capped = Math.min(seconds, maxSec);
        if (capped < 60) return null;
        if (state.paused || !Number.isFinite(capped)) return null;
        const factor = EffectsManager.hasSpecial(state, 'offlinePerfect') ? 1 : 0.5;
        const start = state.gameDays;
        const initial = {};
        for (const k in state.resources) initial[k] = state.resources[k].amount;
        const pending = () => state.queue.items.reduce((sum, it) => sum + (it.seq ? it.remaining : 1), 0);
        const ordered = pending();
        // 前几分钟细算，长离线有界分段。已有订单、效果到期、仓满与断供优先切分。
        let left = capped;
        for (let i = 0; left > 1e-7 && i < 1500; i++) {
            QueueEngine.tick(state);
            const speed = state.speed || 1;
            let step = Math.min(left, Math.max(1, capped / 600));
            for (const party of state.expedition.active) {
                if (party.endDay > state.gameDays) step = Math.min(step,(party.endDay - state.gameDays) / speed);
            }
            for (const item of state.queue.items) {
                const eta = QueueEngine.eta(state, item);
                if (eta > 0) step = Math.min(step, eta / factor);
            }
            for (const effect of state.activeEffects) {
                if (effect.remain > 0) step = Math.min(step, effect.remain / speed);
            }
            for (const k in state.resources) {
                const r = state.resources[k];
                if (RESOURCES_CONFIG[k].prestige || !r.production) continue;
                const room = r.production > 0 ? r.cap - r.amount : r.amount;
                if (room > 1e-6) step = Math.min(step, room / Math.abs(r.production) / speed / factor);
            }
            step = Math.min(left, Math.max(step, Math.min(left, 0.1), left / (1500 - i)));
            const days = step * speed;
            TradeEngine.tick(state, days * factor);
            ProductionEngine.computeProductionAndCaps(state, days * factor);
            ProductionEngine.accrue(state, days * factor);
            state.gameDays += days;
            if (state.expedition.active.length) GameLoop.settleParties(true);
            EventEngine.tickEffects(state, days);
            left -= step;
        }
        QueueEngine.tick(state);
        ProductionEngine.computeProductionAndCaps(state);
        const gains = {};
        for (const k in initial) {
            const delta = state.resources[k].amount - initial[k];
            if (Math.abs(delta) > 1e-6) gains[k] = delta;
        }
        const completed = ordered - pending();
        state.offlineReport = {
            seconds: capped, realSeconds: seconds, days: state.gameDays - start,
            factor, gains, efficiency: factor, completed,
        };
        EventEngine.addLog(state, '🌙 离线 ' + Utils.fmtDuration(seconds) + '，结算 ' +
            Utils.fmtDuration(capped) + '，效率 ' + effectivePct(factor) + '，完成 ' + completed + ' 项。');
        return state.offlineReport;
    }

    function effectivePct(f) { return Math.round(f * 100) + '%'; }

    function exportSave(state) {
        const json = serialize(state);
        try { return btoa(unescape(encodeURIComponent(json))); }
        catch (e) { return json; }
    }

    function readHistory() {
        const raw = localStorage.getItem(HISTORY_KEY);
        if (!raw) return [];
        const entries = JSON.parse(raw);
        if (!Array.isArray(entries)) throw new Error('备份列表损坏');
        return entries.filter(entry => entry && typeof entry.raw === 'string' && Number.isFinite(entry.time)).slice(0, 3);
    }

    function backups() {
        try { return readHistory().map(({ time, reason, buildings, resets }) => ({ time, reason, buildings, resets })); }
        catch (e) { return []; }
    }

    function decode(text) {
        text = (text || '').trim();
        if (!text) return { ok: false, msg: '存档内容为空。' };
        let data;
        try {
            const json = text[0] === '{' ? text : decodeURIComponent(escape(atob(text)));
            data = JSON.parse(json);
            if (!data || !data.resources || !data.buildings || !data.techs ||
                [data.resources, data.buildings, data.techs].some(v => typeof v !== 'object' || Array.isArray(v)) ||
                !Number.isFinite(data.resources['木材']?.amount) || !data.techs['拾荒'] ||
                !data.buildings['拾荒棚']) throw new Error('存档结构无效');
            if (data.version > SAVE_VERSION) return { ok: false, msg: '这是更新版本的存档，请先更新游戏。' };
        } catch (e) { return { ok: false, msg: '无法识别存档，请检查是否复制完整。' }; }

        return { ok: true, data };
    }

    function summary(data) {
        const num = n => Number.isFinite(n) ? String(n) : '未记录';
        const resets = data.stats?.resets;
        return [
            getCurrentEra(data).name,
            resets ? num(['relic', 'star', 'core', 'ash'].reduce((n, k) => n + (resets[k] ?? 0), 0)) : '未记录',
            num(BUILDINGS_ORDER.reduce((n, k) => n + (data.buildings[k]?.count ?? 0), 0)),
            typeof data.settings?.autoBlueprint === 'boolean' ? (data.settings.autoBlueprint ? '开启' : '关闭') : '未记录',
        ];
    }

    function backupText(time) {
        try {
            const item = readHistory().find(x => x.time === time);
            if (!item) return '';
            return typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(item.raw))) : item.raw;
        } catch { return ''; }
    }

    function preview(state, text) {
        const parsed = decode(text);
        if (!parsed.ok) return parsed;
        try { return { ok: true, before: summary(state), after: summary(parsed.data), history: backups() }; }
        catch { return { ok: false, msg: '存档信息不全，请检查存档码。' }; }
    }

    function importSave(state, text, restoring) {
        const parsed = decode(text);
        if (!parsed.ok) return parsed;
        return guarded(current => replaceSave(state, parsed.data, restoring, current));
    }

    function replaceSave(state, data, restoring, current) {
        // initState 会重新分配各子对象，保留原引用以便失败时完整回滚。
        const previous = { ...state };
        let oldHistory, written;
        try {
            const previousHistory = readHistory();
            const time = Math.max(Date.now(), (previousHistory[0]?.time || 0) + 1);
            const backup = {
                time, reason: restoring ? '恢复前' : '导入前',
                buildings: BUILDINGS_ORDER.reduce((total, name) => total + state.buildings[name].count, 0),
                resets: ['relic', 'star', 'core', 'ash'].reduce((total, k) => total + state.stats.resets[k], 0),
                raw: serialize(state),
            };
            oldHistory = localStorage.getItem(HISTORY_KEY);
            const history = [backup, ...previousHistory].slice(0, 3);
            applyData(state, data);
            state.lastTick = Date.now();
            state.offlineReport = null;
            if (!current()) throw new Error('存档已更改');
            written = JSON.stringify(history);
            localStorage.setItem(HISTORY_KEY, written);
            if (!writeMain(state, current)) throw new Error('保存失败');
            return { ok: true, msg: (restoring ? '恢复成功。' : '导入成功。') + '原进度已保存在设置的本地备份中。' };
        } catch (e) {
            Object.assign(state, previous);
            try {
                if (written && current() && localStorage.getItem(HISTORY_KEY) === written) {
                    if (oldHistory === null) localStorage.removeItem(HISTORY_KEY);
                    else localStorage.setItem(HISTORY_KEY, oldHistory);
                }
            } catch (ignored) { /* 主存档未写入 */ }
            if (hasConflict()) return conflict();
            return { ok: false, msg: '操作已取消，原进度保留。请检查存档内容和浏览器存储空间。' };
        }
    }

    function restoreBackup(state, time) {
        try {
            const entry = readHistory().find(item => item.time === time);
            if (entry) return importSave(state, entry.raw, true);
        } catch (e) { /* 不覆盖当前进度 */ }
        return { ok: false, msg: '未找到该备份，请重新打开设置。' };
    }

    function hardReset() {
        // 容量不足时也能主动清空，不能依赖先写入一个新键。
        if (clearing || hasConflict()) return conflict();
        try {
            const busy = localStorage.getItem(BUSY);
            if (busy && Number(busy.split('/')[0]) > Date.now()) return conflict();
        } catch { return conflict(); }
        return clearStorage();
    }

    function clearStorage() {
        try {
            clearing = true;
            localStorage.removeItem(HISTORY_KEY);
            localStorage.removeItem(SAVE_KEY);
            for (const k of LEGACY_SAVE_KEYS) localStorage.removeItem(k);
        } catch (e) {
            clearing = false;
            if (window.UI) UI.toast('未能清除全部数据，请检查浏览器存储权限。', 'bad');
            return;
        }
        location.reload();
        return { ok: true };
    }

    window.SaveEngine = { exclusive, preview, backupText, save, autosave, hasConflict, load, hasSave, exportSave, importSave, backups, restoreBackup, hardReset, applyOffline, applyData, SAVE_KEY, LEGACY_SAVE_KEYS };
})();
