/* 界面装配：标签页调度、事件委托、渲染循环 */
(function () {
    const U = window.Utils;
    const G = window.UI;

    const TABS = [
        { id: 'buildings', name: '建筑', icon: '🏠', render: () => TabBuildings.render() },
        { id: 'plots', name: '领地', icon: '🏕️', gate: s => s.techs['领地开拓'] && s.techs['领地开拓'].researched, render: () => TabPlots.render() },
        { id: 'techs', name: '科技', icon: '📖', render: () => TabResearch.renderTechs() },
        { id: 'upgrades', name: '升级', icon: '⚗️', render: () => TabResearch.renderUpgrades() },
        { id: 'policies', name: '国策', icon: '⚖️', render: () => TabAscend.renderPolicies() },
        { id: 'expedition', name: '远征', icon: '⚔️', render: () => TabWorld.renderExpedition() },
        { id: 'summon', name: '召唤', icon: '🔮', gate: s => s.techs['召唤法阵'] && s.techs['召唤法阵'].researched, render: () => TabSummon.renderSummon() },
        { id: 'market', name: '贸易', icon: '🪙', render: () => TabWorld.renderMarket() },
        { id: 'ascend', name: '传承', icon: '✦', render: () => TabAscend.renderAscend() },
        { id: 'achievements', name: '成就', icon: '🏆', render: () => TabWorld.renderAchievements() },
        { id: 'settings', name: '设置', icon: '⚙', render: () => TabSettings.render() },
    ];

    let activeTab = 'buildings';
    let tabBody = null;
    let pointerDown = false;        // 鼠标按下（点击 / 拖动滑杆）期间冻结重绘
    let renderQueued = false;

    /* 有解锁条件的标签页（例如「召唤」需要研究召唤法阵） */
    function visibleTabs() {
        return TABS.filter(t => !t.gate || t.gate(GameState));
    }

    /* ---------------- 标签徽标 ---------------- */
    function badges() {
        const s = GameState;
        const out = {};
        let techReady = 0;
        for (const n of TECHS_ORDER) {
            if (!s.techs[n].visible || s.techs[n].researched) continue;
            if (ProductionEngine.techAvailable(s, n) && ResourcesManager.canAfford(QueueEngine.quote(s, 'tech', n))) techReady++;
        }
        out.techs = techReady;
        out.upgrades = TabResearch.readyUpgradeCount();
        const avail = Actions.resetAvailability(s);
        out.ascend = (avail.relic ? 1 : 0) + (avail.star ? 1 : 0) +
            (avail.core ? 1 : 0) + (avail.ash ? 1 : 0);
        if (s.pendingEvent) out.expedition = 0;
        let regions = 0;
        for (const r of EXPEDITIONS_CONFIG) if (ExpeditionEngine.canStart(s, r).ok) regions++;
        out.expedition = regions;
        if (s.techs['召唤法阵'] && s.techs['召唤法阵'].researched && s.heroes) {
            const p = s.heroes.pity;
            const ready = (p.A >= GACHA_CONFIG.pity.A || p.S >= GACHA_CONFIG.pity.S || p.SS >= GACHA_CONFIG.pity.SS);
            out.summon = ready ? 1 : 0;
        }
        return out;
    }

    function renderTabs() {
        const b = badges();
        let html = '';
        for (const t of visibleTabs()) {
            const n = b[t.id] || 0;
            html += '<div class="tab' + (activeTab === t.id ? ' active' : '') + '" data-act="tab|' + t.id + '">' +
                '<span>' + t.icon + '</span><span>' + t.name + '</span>' +
                (n ? '<span class="badge' + (t.id === 'ascend' ? ' gold' : '') + '">' + n + '</span>' : '') + '</div>';
        }
        G.setHTML(document.getElementById('tabs'), html);
    }

    /* ---------------- 渲染 ---------------- */
    function render(force) {
        const s = GameState;
        /* 按住鼠标时不重建 DOM：否则节点会在 mousedown 与 mouseup 之间被替换，
           导致点击丢失、hover 状态被清空（按钮闪烁） */
        if (pointerDown && !force) { renderQueued = true; return; }
        renderQueued = false;

        Panels.renderHeader();
        Panels.renderPopulation();
        Panels.renderResources();
        Panels.renderEvent();
        Panels.renderExpeditionPanel();
        Panels.renderQueue();
        Panels.renderLog();
        Panels.renderStats();
        renderTabs();

        const content = document.getElementById('tab-content');
        if (!tabBody || !content.contains(tabBody)) {
            content.innerHTML = '<div id="tab-body"></div>';
            tabBody = document.getElementById('tab-body');
        }
        const tabs = visibleTabs();
        const tab = tabs.find(t => t.id === activeTab) || tabs[0];
        if (tab.id !== activeTab) activeTab = tab.id;      // 当前标签被隐藏时自动切回第一个
        G.setHTML(tabBody, tab.render());

        /* 重置后还没选轮回祝福（比如中途刷新了页面）就把浮窗补回来 */
        maybeBlessingPick();
    }

    window.UI.render = render;

    /* ---------------- 复制到剪贴板 ---------------- */
    function copyText(text, okMsg) {
        const ok = () => G.toast(okMsg, 'gold');
        const fallback = () => {
            try {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.top = '-1000px';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                let copied;
                try { copied = document.execCommand('copy'); }
                finally { ta.remove(); }
                if (!copied) throw new Error('copy failed');
                ok();
            } catch (e) {
                G.toast('复制失败，请手动记下：' + text, 'bad');
            }
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(ok, fallback);
        } else {
            fallback();
        }
    }

    /* ---------------- 指针状态 ---------------- */
    function beginPointer() { pointerDown = true; }
    function endPointer() {
        if (!pointerDown) return;
        pointerDown = false;
        if (renderQueued) render(true);   // 松开后补一次刷新
    }
    document.addEventListener('pointerdown', e => { if (e.button === 0 || e.pointerType !== 'mouse') beginPointer(); }, true);
    window.addEventListener('pointerup', endPointer, true);
    window.addEventListener('pointercancel', endPointer, true);
    window.addEventListener('blur', endPointer);
    document.addEventListener('mouseleave', endPointer);

    /* ---------------- 提示内容分发 ---------------- */
    G.setTipProvider(key => Panels.tipHtml(key));
    G.bindTips(document.body);

    /* ---------------- 行为处理 ---------------- */
    function handleAct(act, arg1, arg2, ev, node) {
        const s = GameState;
        const res = { ok: true };
        switch (act) {
            case 'tab':
                activeTab = arg1;
                render();
                break;
            case 'filter':
                if (arg1 === '!locked') TabBuildings.filters.hideLocked = !TabBuildings.filters.hideLocked;
                else TabBuildings.filters.type = arg1;
                render();
                break;
            case 'buy':
                res.ok = false;
                res.msg = (Actions.buyBuilding(s, arg1, arg2 === 'max' ? 'max' : Number(arg2)).msg || '');
                break;
            case 'toggle':
                Actions.setBuildingActive(s, arg1, 'toggle');
                break;
            case 'active': {
                const b = s.buildings[arg1];
                if (!b) break;
                const next = Math.max(0, Math.min(b.count, Math.round(b.active) + Number(arg2)));
                Actions.setBuildingActive(s, arg1, next);
                break;
            }
            case 'mode':
                Actions.setBuildingMode(s, arg1, Number(arg2));
                break;
            case 'research':
                res.ok = false;
                res.msg = (Actions.research(s, arg1).msg || '');
                break;
            case 'upgrade':
                res.ok = false;
                res.msg = (Actions.buyUpgrade(s, arg1).msg || '');
                break;
            case 'policy': {
                const r = Actions.setPolicy(s, arg1, Number(arg2));
                if (!r.ok && r.msg) G.toast(r.msg, 'bad');
                break;
            }
            case 'market':
                TradeEngine.setMode(s, arg1, arg2);
                render();
                break;
            case 'trade': {
                const r = TradeEngine.tradeOnce(s, arg1, arg2);
                G.toast(r.msg, r.ok ? '' : 'bad');
                break;
            }
            case 'route':
                s.run.route = arg1;
                break;
            case 'autoIsland':
                s.settings.islandAuto = arg1;
                break;
            case 'fallback':
                s.settings.islandFallback = !s.settings.islandFallback;
                break;
            case 'letters':
                if (arg1 === 'begin') {
                    if (ExpeditionEngine.beginLetters(s)) s.run.route = 'lab';
                } else if (arg1 === 'giveup') {
                    G.confirmBox('放弃委托？','已经花掉的物资不退，路上的队伍仍会带回材料。重新接取时从头收集线索。',()=>{
                        s.expedition.letters.active = false;
                        render(true);
                    },'放弃委托');
                } else if (s.stats.letterBest) {
                    G.openModal('<h2>回信人 · 停工那天</h2><h3>夹在冷却板里的信</h3>' +
                        '<p>师父，最后一台机子我已经停了。栈桥断的时候，温室那头还亮着灯。我拿铜管敲了三下，等了很久，对面也敲了三下。</p>' +
                        '<h3>种子袋背面的字</h3><p>姐，豆子我分了两袋。一袋明春种，另一袋给桥对面的那几个傻小子。他们真以为敲几下管子就算吃过饭了。</p>' +
                        '<div class="modal-actions"><button class="btn primary" data-act="closemodal">收好信件</button></div>');
                }
                break;
            case 'quest':
            case 'exp': {
                const r = act === 'quest' ? Actions.startExpedition(s, ISLAND_ROUTES.island, arg1, true) : Actions.startExpedition(s, arg1,arg2);
                G.toast(r.msg, r.ok ? 'gold' : 'bad');
                break;
            }
            case 'summon': {
                const r = Heroes.summon(s, Number(arg1) || 1);
                if (!r.ok) { G.toast(r.msg, 'bad'); break; }
                /* 结果用一个浮窗展示（英雄按等级分好组），要玩家自己按按钮才关掉 */
                if (window.TabSummon && TabSummon.showResults) TabSummon.showResults(s, r);
                else G.toast('🔮 召唤 ×' + r.results.length, r.best === 'EX' ? 'gold' : '');
                break;
            }
            case 'heroEquip': {
                const r = Heroes.activate(s, arg1);
                G.toast(r.msg || '', r.ok ? 'gold' : 'bad');
                break;
            }
            case 'heroUnequip': {
                const r = Heroes.deactivate(s, arg1);
                G.toast(r.msg || '', r.ok ? '' : 'bad');
                break;
            }
            case 'queuecancel': {
                const r = QueueEngine.cancel(s, arg1);
                G.toast(r.msg || '', r.ok ? '' : 'bad');
                break;
            }
            case 'equip': {
                const r = Artifacts.equip(s, arg1);
                computeRefresh();
                G.toast(r.msg || '', r.ok ? '' : 'bad');
                break;
            }
            case 'unequip': {
                const r = Artifacts.unequip(s, Number(arg1));
                computeRefresh();
                if (r.msg) G.toast(r.msg, r.ok ? '' : 'bad');
                break;
            }
            case 'discard':
                Artifacts.discard(s, arg1);
                computeRefresh();
                G.toast('已丢弃秘宝。');
                break;
            case 'prestige':
                prestigeConfirm(arg1);
                break;
            case 'perm': {
                const r = Actions.buyPermanent(s, arg1);
                G.toast(r.msg || '', r.ok ? 'gold' : 'bad');
                break;
            }
            case 'permtree':
                TabAscend.permTree.current = arg1;
                render();
                break;
            case 'foldEra':
                TabResearch.toggleEra(arg1);
                render(true);
                break;
            case 'foldDone':
                TabResearch.toggleDone(arg1);
                render(true);
                break;
            case 'expandTech':
                TabResearch.toggleTechDetail(arg1);
                render(true);
                break;
            case 'challenge': {
                const r = Actions.toggleChallenge(s, arg1);
                G.toast(r.msg, r.ok ? 'gold' : 'bad');
                break;
            }
            case 'blessing': {
                const r = Blessings.take(s, arg1);
                G.closeModal();
                if (s.run.holdPlan) activeTab = 'ascend';
                if (r.msg) G.toast(r.msg, r.ok ? 'gold' : 'bad');
                break;
            }
            case 'blessingSkip': {
                Blessings.skip(s);
                if (s.run.holdPlan) activeTab = 'ascend';
                G.closeModal();
                G.toast('这一轮不选祝福。', 'gold');
                break;
            }
            case 'blessingPick':
                showBlessingPick();
                break;
            case 'plot': {
                const r = Plots.claim(s, arg1);
                if (r.msg) G.toast(r.msg, r.ok ? 'gold' : 'bad');
                break;
            }
            case 'eventchoice': {
                const choice = EventEngine.resolve(s, Number(arg1));
                if (choice && choice.ok === false) G.toast(choice.msg, 'bad');
                else if (choice && choice.text) G.toast('你选择了：' + choice.text);
                break;
            }
            case 'save':
                manualSave();
                break;
            case 'pause':
                setPaused(!s.paused);
                break;
            case 'resume':
                setPaused(false);
                break;
            case 'afiltermodal':
                Panels.artifactFilterModal();
                break;
            case 'afilter': {
                const f = Artifacts.filterOf(s);
                const toggle = (arr, v) => {
                    const i = arr.indexOf(v);
                    if (i >= 0) arr.splice(i, 1); else arr.push(v);
                };
                if (arg1 === 'enabled') f.enabled = !f.enabled;
                else if (arg1 === 'neg') f.negative = !f.negative;
                else if (arg1 === 'tier') toggle(f.tiers, Number(arg2));
                else if (arg1 === 'set') toggle(f.sets, arg2);
                Panels.artifactFilterModal();
                break;
            }
            case 'artmove':
                Artifacts.move(s, arg1, Number(arg2));
                break;
            case 'theme':
                s.settings.theme = s.settings.theme === 'dark' ? 'light' : 'dark';
                applyTheme();
                G.closeModal();
                break;
            case 'modal':
                if (arg1 === 'export') Panels.exportModal();
                else if (arg1 === 'import') Panels.importModal();
                else if (arg1 === 'hardreset') {
                    G.confirmBox('清空存档', '将删除本浏览器当前站点的《秘法余烬》进度、传承、成就、英雄、设置和所有本地备份，清空后无法撤销。已导出的存档码和其他游戏的存档不受影响。要保留进度，请先取消并导出存档。', async () => {
                        const result = await SaveEngine.exclusive(SaveEngine.hardReset);
                        if (result && !result.ok) G.toast(result.msg, 'bad');
                    }, '确认清空');
                }
                break;
            case 'doimport': {
                const ta = document.querySelector('#modal-root textarea');
                const text = ta ? ta.value.trim() : '';
                if (!text) { G.toast('请先粘贴存档文本。', 'bad'); break; }
                Planning.transfer(s, text);
                break;
            }
            case 'backupExport': {
                const code = SaveEngine.backupText(+arg1);
                if (code) Panels.exportModal(code);
                else G.toast('备份已轮换，请刷新列表。', 'bad');
                break;
            }
            case 'restoreBackup':
                Planning.transfer(s, SaveEngine.backupText(+arg1), +arg1);
                break;
            case 'plan':
                Planning.act(s,arg1,arg2);
                break;
            case 'trialFirst':
                s.run.holdPlan = true;
                s.run.stopBuying = false;
                showBlessingPick();
                break;
            case 'showChanges': {
                const heading = document.getElementById('change-history');
                if (heading) {
                    heading.focus({ preventScroll: true });
                    heading.scrollIntoView({ block: 'start' });
                }
                break;
            }
            case 'copyGroup':
                copyText('1126911018', '已复制 QQ 群号：1126911018');
                break;
            case 'closemodal':
                G.closeModal();
                break;
            case 'toggleAutosave':
                s.settings.autosave = !s.settings.autosave;
                break;
            case 'toggleAutoBuild':
                s.settings.autoBuild = !s.settings.autoBuild;
                break;
            case 'toggleAutoExp':
                s.settings.autoExpedition = !s.settings.autoExpedition;
                break;
            case 'toggleAutoUpgrade':
                s.settings.autoUpgrade = !s.settings.autoUpgrade;
                break;
            default:
                break;
        }
        if (res.msg) G.toast(res.msg, res.ok ? '' : 'bad');
        /* 除「切换标签 / 筛选 / 切换传承页」外，操作后立即重算并重绘，保证点击即时反馈 */
        if (act !== 'tab' && act !== 'filter' && act !== 'permtree' && act !== 'closemodal' &&
            act !== 'foldEra' && act !== 'foldDone' && act !== 'expandTech') computeRefresh();
    }

    function computeRefresh() {
        ProductionEngine.updatePrices(GameState);
        ProductionEngine.computeProductionAndCaps(GameState);
        render(true);
    }

    function prestigeConfirm(key) {
        const s = GameState;
        const info = {
            relic: ['时空回响', '把这条时间线折叠起来重新展开。'],
            star: ['星辰升华', '将整座城市升华为星光，得到更深一层的传承资源。'],
            core: ['原初归寂', '让世界回到被书写之前的空白。'],
            ash: ['万象归墟', '连「重置」这个词也一起归零，最后只剩下余烬。'],
        }[key];
        const gain = {
            relic: () => U.fmtInt(Actions.relicGain(s)) + ' 奥术遗物',
            star: () => U.fmtInt(Actions.relicGain(s) * 2) + ' 奥术遗物、' + U.fmtInt(Actions.starGain(s)) + ' 星辉',
            core: () => U.fmtInt(Actions.relicGain(s) * 5) + ' 奥术遗物、' + U.fmtInt(Math.floor(Actions.starGain(s) * 1.5)) + ' 星辉、' + U.fmtInt(Actions.coreGain(s)) + ' 原初之核',
            ash: () => U.fmtInt(Actions.relicGain(s) * 10) + ' 奥术遗物、' + U.fmtInt(Actions.starGain(s) * 2) + ' 星辉、' +
                U.fmtInt(Actions.coreGain(s) * 2) + ' 原初之核、' + U.fmtInt(Actions.ashGain(s)) + ' 归墟之烬',
        }[key];
        const text = '<b>' + info[0] + '</b><br>' + info[1] +
            '<br><br>将获得：<b>' + gain() + '</b>' +
            '<br><br>会清空：资源、建筑、科技、升级、政策、人口。' +
            '<br>会保留：传承资源与强化、成就、试炼进度、统计数据' +
            '（领地会在重置时清空，需要重新开拓）' +
            (EffectsManager.hasSpecial(s, 'keepArtifacts') ? '、全部秘宝' : '（秘宝会在重置时失去，需要传承「记忆水晶」才能保留）') + '。';
        const future = s.settings.plans.some(Boolean) ? '<br>下一轮 · ' + G.esc(Planning.selected(s)) : '';
        const warning = s.expedition.letters?.active ? '<br>「两封回信」会结束，已花的物资不会退还。' : '';
        G.confirmBox(info[0], text + future + warning, () => {
            const r = Actions.prestige(s, key);
            G.toast(r.msg, r.ok ? 'gold' : 'bad');
            activeTab = 'buildings';
            computeRefresh();
        }, '确认执行');
    }

    /* ---------------- 轮回祝福（重置后的三选一） ---------------- */
    function showBlessingPick() {
        const s = GameState;
        const offers = (s.run && s.run.offers) || [];
        if (!offers.length) return;
        let html = '<h2>✦ 轮回祝福</h2>';
        html += '<p>新的时间线开始了。选一个祝福 —— 它在这条时间线里一直有效，下一次重置会重新抽。</p>';
        if (Blueprints.unlocked(s) && s.settings.plans.some(Boolean)) {
            const trials = Object.keys(s.challenges).filter(k=>s.challenges[k].active);
            html += '<div class="plan-strip">本轮试炼 · ' + G.esc(trials.join('、') || '无') +
                '<br>' + (s.run.holdPlan ? '选好或跳过祝福后，请去传承调整试炼，再手动开始重建。' :
                s.run.stopBuying ? '本轮暂不自动采购。' :
                (s.settings.autoBlueprint ? '选择或跳过祝福后开始重建「' + G.esc(s.settings.blueprint.name) + '」。' : '按原设置自动建造。') +
                '<button class="btn tiny" data-act="trialFirst">先调整试炼</button>') + '</div>';
        }
        html += '<div class="bless-grid">';
        for (const id of offers) {
            const b = Blessings.byId(id);
            if (!b) continue;
            html += '<div class="bless-card" data-act="blessing|' + G.esc(b.id) + '">' +
                '<div class="bless-head"><span class="bless-icon">' + b.icon + '</span>' +
                '<span class="bless-name">' + G.esc(b.name) + '</span></div>' +
                '<div class="bless-desc">' + G.esc(b.desc) + '</div>' +
                '<div class="bless-eff">' + G.effectLines(b.effect).map(t => '✦ ' + G.esc(t)).join('<br>') + '</div>' +
                '<div class="bless-pick">选择这个</div></div>';
        }
        html += '</div>';
        html += '<div class="modal-actions"><button class="btn tiny" data-act="blessingSkip">都不要（本轮不选祝福）</button></div>';
        return G.openModal(html, { closable: false });
    }

    /* 有候选但还没选的时候，自动把浮窗弹出来（只在这一帧没有别的弹窗时） */
    function maybeBlessingPick() {
        if (!window.Blessings || !Blessings.hasOffer(GameState)) return;
        const root = document.getElementById('modal-root');
        if (root && root.classList.contains('open')) return;
        showBlessingPick();
    }

    /* ---------------- 事件委托 ---------------- */
    document.addEventListener('click', e => {
        const node = e.target.closest ? e.target.closest('[data-act]') : null;
        if (!node) return;
        const act = node.getAttribute('data-act');
        if (!act) return;
        if (node.tagName === 'INPUT' && node.type === 'checkbox') return;   // 交给 change
        const parts = act.split('|');
        e.preventDefault();
        handleAct(parts[0], parts[1], parts[2], e, node);
    });

    document.addEventListener('change', e => {
        const node = e.target;
        if (!node.getAttribute) return;
        const act = node.getAttribute('data-act');
        if (act && node.type === 'checkbox') {
            /* 复选框也支持 "动作|参数" 形式（秘宝过滤就用到） */
            const parts = act.split('|');
            handleAct(parts[0], parts[1], parts[2], e, node);
            return;
        }
        if (node.hasAttribute && node.hasAttribute('data-policy')) {
            const name = node.getAttribute('data-policy');
            const r = Actions.setPolicy(GameState, name, Number(node.value));
            if (!r.ok) {
                /* 政策点不够时滑杆会停在拖动后的位置，看起来像「拉了没用」：
                   退回真实值并把原因提示出来。 */
                const real = GameState.policies[name].value;
                node.value = real;
                const label = document.getElementById('policy-val-' + name);
                if (label) label.textContent = real + (POLICIES_CONFIG[name].unit || '');
                if (r.msg) G.toast(r.msg, 'bad');
            }
            computeRefresh();
            return;
        }
        if (node.hasAttribute && node.hasAttribute('data-marketlvl')) {
            TradeEngine.setLevel(GameState, node.getAttribute('data-marketlvl'), Number(node.value));
            computeRefresh();
        }
    });

    document.addEventListener('input', e => {
        const node = e.target;
        if (!node.hasAttribute || !node.hasAttribute('data-policy')) return;
        const label = document.getElementById('policy-val-' + node.getAttribute('data-policy'));
        if (label) label.textContent = node.value + (POLICIES_CONFIG[node.getAttribute('data-policy')].unit || '');
    });

    /* ---------------- 主题 ---------------- */
    function applyTheme() {
        document.body.className = GameState.settings.theme === 'dark' ? 'dark-theme' : 'light-theme';
    }

    /* ---------------- 暂停确认 ---------------- */
    function pauseModalOpen() {
        const root = document.getElementById('modal-root');
        return !!(root && root.querySelector('[data-act="resume"]'));
    }
    function showPauseModal() {
        G.openModal(
            '<h4>游戏已暂停</h4>' +
            '<div class="hint">时间已经停止：生产、建造队列与远征都不会推进。' +
            '回来时点「继续游戏」，或者再按一次空格。</div>' +
            '<div class="modal-actions">' +
            '<button class="btn" data-act="closemodal">保持暂停</button>' +
            '<button class="btn primary" data-act="resume">继续游戏</button>' +
            '</div>'
        );
    }
    async function manualSave() {
        GameLoop.sync();
        const ok = await SaveEngine.exclusive(() => SaveEngine.save(GameState));
        if (SaveEngine.hasConflict()) Planning.conflict();
        else G.toast(ok === true ? '已保存。' : '保存失败，请检查本地存储空间。', ok === true ? 'gold' : 'bad');
        render(true);
    }

    function setPaused(paused) {
        GameLoop.sync();
        GameState.paused = !!paused;
        if (GameState.paused) showPauseModal();
        else G.closeModal();
        render(true);
    }

    /* ---------------- 快捷键 ---------------- */
    document.addEventListener('keydown', e => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        const tabs = visibleTabs();
        /* 数字键 1-9 对应前九个标签；第 10 个（设置）用 0 */
        const idx = e.key === '0' ? 10 : Number(e.key);
        if (idx >= 1 && idx <= tabs.length && (e.key === '0' || idx <= 9)) {
            activeTab = tabs[idx - 1].id;
            render();
        }
        if (e.key === ' ') {
            /* 其他弹窗开着时不要让空格穿透到暂停；暂停确认窗里再按空格 = 继续 */
            const modalOpen = document.getElementById('modal-root').innerHTML.trim() !== '';
            if (modalOpen && !pauseModalOpen()) return;
            setPaused(!GameState.paused);
            e.preventDefault();
        }
        if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
            manualSave();
            e.preventDefault();
        }
    });

    /* ---------------- 欢迎 / 引导 ---------------- */
    function welcomeModal() {
        const html = '<h2>秘法余烬</h2>' +
            '<p>大崩坏那天，浮空城从天上落了下来，魔网断裂成无数碎片。你是最后一位仍然记得咒式的学徒，' +
            '面前只有一座倒塌的法师塔和一片灰烬。</p>' +
            '<h3>第一件事</h3><ul>' +
            '<li>你已经带着一点废墟里捡来的木材与石料。先在「科技」里研究 <b>拾荒</b>、<b>搭建帐篷</b>、<b>伐木技术</b>、<b>采石技术</b>。</li>' +
            '<li>然后在「建筑」里建造：<b>帐篷</b>提供人口，<b>拾荒棚 / 伐木场 / 采石场</b>提供原料。</li>' +
            '<li>开炭窑前先建 3 座伐木场。木炭满仓后会自动减产，腾出空间即可复工。</li>' +
            '<li>攒够 200 点「魔法知识上限」后，就可以在「传承」里执行第一次 <b>时空回响</b>，用奥术遗物买永久强化。</li>' +
            '</ul>' +
            '<p class="hint">提示：数字键 1-9 与 0 切换标签页，空格暂停，进度会自动保存在浏览器里；存档与更新日志在「设置」页。</p>' +
            '<div class="modal-actions left"><label class="hint" style="cursor:pointer">' +
            '<input type="checkbox" id="welcome-skip"> 以后不再显示</label></div>' +
            '<div class="modal-actions"><button class="btn primary" data-act="closemodal">开始重建</button></div>';
        const wrap = G.openModal(html);
        wrap.querySelector('button').addEventListener('click', () => {
            if (wrap.querySelector('#welcome-skip').checked) {
                GameState.settings.hideWelcome = true;
                if (!SaveEngine.hasConflict()) SaveEngine.save(GameState);
            }
        });
    }

    window.App = { render, applyTheme, welcomeModal, TABS, get activeTab() { return activeTab; }, set activeTab(v) { activeTab = v; } };
})();
