/* 主循环：推进游戏时间、结算生产、触发事件与远征 */
(function () {
    const state = GameState;
    let last = 0;
    let backgroundTimer = null;
    let catchingUp = false;
    let autosaveAcc = 0;
    let secondAcc = 0;
    let renderAcc = 0;
    let running = false;
    let autoBuildAcc = 0;
    const seenErrors = {};

    /* 单帧出错不应该让整个 requestAnimationFrame 链断掉（否则玩家看到的就是「卡死，要刷新」） */
    function safeCall(tag, fn) {
        try { fn(); }
        catch (err) {
            const key = tag + ':' + (err && err.message ? err.message : String(err));
            if (!seenErrors[key]) {
                seenErrors[key] = 1;
                console.error('[主循环] ' + tag + ' 出错：', err);
                if (window.UI && UI.toast) UI.toast('内部错误，已跳过这一帧（详情见控制台）。', 'bad');
            }
        }
    }

    function advance(dt) {
        if (dt <= 0) return;
        const speed = state.speed || 1;
        const gdt = dt * speed;

        TradeEngine.tick(state, gdt);
        ProductionEngine.computeProductionAndCaps(state, gdt);

        ProductionEngine.accrue(state, gdt);

        state.gameDays += gdt;
        state.stats.playSeconds += dt;

        /* 建造队列结算 */
        if (window.QueueEngine) QueueEngine.tick(state);

        settleParties();
        EventEngine.tick(state, gdt);
    }

    function settleParties(offline = false) {
        const announce = !offline && !catchingUp && !window.document?.hidden && window.UI && UI.toast;
        /* 远征结算：可能同时有多支队伍到点（「门后的低语」解锁第二支） */
        if (Array.isArray(state.expedition.active) && state.expedition.active.length) {
            for (const party of state.expedition.active.slice()) {
                if (state.gameDays < party.endDay) continue;
                const result = ExpeditionEngine.finish(state, party);
                if (!result) continue;
                const lootText = Object.keys(result.loot).map(k => Utils.fmtNum(result.loot[k]) + ' ' + k).join('、');
                EventEngine.addLog(state, (result.success ? '⚔️ 远征「' + result.regionName + '」成功' : '🏳️ 远征「' + result.regionName + '」失败') +
                    '，带回：' + (lootText || '几乎没有东西'));
                if (announce) UI.toast((result.success ? '⚔️ 远征成功：' : '🏳️ 远征受挫：') + result.regionName, result.success ? 'gold' : 'bad');
                if (result.artifactObj) {
                    const got = Artifacts.addToInventory(state, result.artifactObj);
                    if (got && got.skipped === 'full') {
                        EventEngine.addLog(state, '🈵 秘宝库存已满，未能带回「' + got.name + '」；先丢弃一件再来。');
                        if (announce) UI.toast('🈵 秘宝库存已满：' + got.name, 'bad');
                    } else if (got && got.filtered) {
                        EventEngine.addLog(state, '🗑️ 自动丢弃秘宝「' + got.name + '」（命中过滤规则）。');
                        if (announce) UI.toast('🗑️ 已按过滤丢弃秘宝：' + got.name);
                    } else {
                        EventEngine.addLog(state, '💠 发现秘宝「' + result.artifactObj.name + '」！');
                        if (announce) UI.toast('💠 发现秘宝：' + result.artifactObj.name, 'gold');
                    }
                }
                if (result.heroDrop) {
                    EventEngine.addLog(state, '🧭 在「' + result.regionName + '」里结识了「' + result.heroDrop.hero.name + '」' +
                        (result.heroDrop.isNew ? '，它加入了你的英雄殿堂！' : '，重复的它化作了 ' + Utils.fmtNum(result.heroDrop.relic) + ' 枚奥术遗物。'));
                    if (announce) UI.toast('🧭 遗迹英雄：' + result.heroDrop.hero.name, 'gold');
                }
                ProductionEngine.computeProductionAndCaps(state);
            }
        }
    }

    function checkProgress() {
        AchievementEngine.check(state);
        const stars = Actions.activeStars(state);
        if (stars > state.stats.maxChallengeStars) state.stats.maxChallengeStars = stars;
        state.stats.peakPopulation = Math.max(state.stats.peakPopulation || 0, state.localResources.population.capacity);
        state.stats.peakKnowledge = Math.max(state.stats.peakKnowledge || 0, state.resources['魔法知识'].cap);
    }

    function automate() {
        Actions.autoBuildStep(state);
        Actions.autoExpeditionStep(state);
        Actions.autoUpgradeStep(state);
    }

    function simulate(seconds) {
        // 常规帧、后台定时器和恢复后的补算共用在线规则。长时间冻结时放大步长，
        // 限制单次计算量，仍计入全部时间，每步最多检查一次自动操作。
        const before = state.stats.expeditions;
        const maxSteps = 1500;
        const maxStep = Math.max(0.1, seconds / 1200);
        let left = seconds;
        for (let i = 0; left > 1e-8 && i < maxSteps; i++) {
            let step = Math.min(maxStep, left);
            if (step > 0.1) {
                const speed = state.speed || 1;
                for (const effect of state.activeEffects) {
                    if (effect.remain > 0) step = Math.min(step, effect.remain / speed);
                }
                for (const party of state.expedition.active) {
                    if (party && party.endDay > state.gameDays) step = Math.min(step, (party.endDay - state.gameDays) / speed);
                }
            }
            // 额外留出分段处理效果到期、远征归来的余量。
            step = Math.max(step, left / (maxSteps - i));
            safeCall('advance', () => advance(step));
            left -= step;
            secondAcc += step;
            if (secondAcc >= 1 - 1e-8) {
                secondAcc -= Math.floor(secondAcc + 1e-8);
                safeCall('achievements', checkProgress);
            }
            autoBuildAcc += step;
            if (autoBuildAcc >= 0.5 - 1e-8) {
                autoBuildAcc -= Math.floor((autoBuildAcc + 1e-8) / 0.5) * 0.5;
                safeCall('automation', automate);
            }
        }
        const returns = state.stats.expeditions - before;
        if (catchingUp && returns > 0) EventEngine.addLog(state, '离开期间共 ' + returns + ' 支队伍回城。入库和溢出请看远征记录。');
    }

    // 只由这一个时钟消费时间。即使切页、定时器和动画帧紧挨着触发也不会重复发放。
    function sync({ checkpoint = false, redraw = false } = {}) {
        if (!running) return;
        const now = performance.now();
        const elapsed = Math.max(0, (now - last) / 1000);
        last = now;
        if (!state.paused && elapsed > 0) {
            catchingUp = elapsed > 1.5;
            try { simulate(elapsed); }
            finally { catchingUp = false; }
            autosaveAcc += elapsed;
        }
        if (checkpoint || autosaveAcc >= 25) {
            autosaveAcc = 0;
            if (checkpoint) SaveEngine.autosave(state);
            else SaveEngine.exclusive(() => SaveEngine.autosave(state));
        }
        renderAcc += elapsed;
        if (!document.hidden && (redraw || renderAcc >= 0.1)) {
            renderAcc = 0;
            if (window.UI && UI.render) safeCall('render', () => UI.render());
        }
    }

    function tick() {
        requestAnimationFrame(tick);
        if (!document.hidden) sync();
    }

    function visibilityChanged() {
        if (document.hidden) {
            if (backgroundTimer === null) {
                backgroundTimer = setInterval(() => { if (document.hidden) sync(); }, 1000);
            }
        } else if (backgroundTimer !== null) {
            clearInterval(backgroundTimer);
            backgroundTimer = null;
        }
        sync({ checkpoint: document.hidden, redraw: !document.hidden });
        if (!document.hidden && state.settings.autosave && SaveEngine.hasConflict() && window.UI && UI.toast) {
            UI.toast('其他页面已更改存档，本页停止自动保存。刷新可读取新进度。', 'bad');
        }
    }

    function start() {
        if (running) return;
        running = true;
        last = performance.now();
        document.addEventListener('visibilitychange', visibilityChanged);
        window.addEventListener('pageshow', e => { if (e.persisted) visibilityChanged(); });
        window.addEventListener('pagehide', () => sync({ checkpoint: true }));
        if (document.hidden) visibilityChanged();
        requestAnimationFrame(tick);
    }

    window.GameLoop = {
        start, advance, sync, settleParties,
        get running() { return running; },
        get catchingUp() { return catchingUp; },
    };
})();
