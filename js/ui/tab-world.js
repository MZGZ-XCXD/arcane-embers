/* 贸易 / 远征 / 成就 标签页 */
(function () {
    const U = window.Utils;
    const G = window.UI;

    /* ---------------- 贸易 ---------------- */
    function marketRow(res) {
        const s = GameState;
        const cfg = RESOURCES_CONFIG[res];
        const m = s.market.resources[res];
        /* 没有市场价的资源（魔力 / 魔法知识 / 政策点）不参与贸易，也不在这里列出 */
        if (!m || !s.resources[res].visible || !TradeEngine.tradeable(res)) return '';
        const heat = s.market.heat[res] || 1;
        const price = cfg.value * heat;
        const rate = (s.market.lastRates || {})[res] || 0;
        const vol = s.market.volume || 0;
        const batch = vol / price;
        let html = '<div class="card" data-tip="market|' + G.esc(res) + '">';
        html += '<div class="card-head"><div class="card-name">' + cfg.icon + ' ' + G.esc(res) + '</div>' +
            '<div class="card-count" style="font-size:.78rem">' + U.fmtNum(price) + '<small> 金/单位</small></div></div>';
        html += '<div class="card-stats">';
        html += '<div class="row"><span class="k">存量</span><span class="v">' + U.fmtNum(s.resources[res].amount) + ' / ' + U.fmtNum(s.resources[res].cap) + '</span></div>';
        html += '<div class="row"><span class="k">价格热度</span><span class="v ' + (heat > 1.05 ? 'neg' : (heat < 0.95 ? 'pos' : 'neu')) + '">' + heat.toFixed(2) + '×</span></div>';
        html += '<div class="row"><span class="k">当前流量</span><span class="v ' + G.rateClass(rate) + '">' + G.rate(rate) + ' / 日</span></div>';
        html += '<div class="row"><span class="k">单批交易量</span><span class="v">' + U.fmtNum(batch) + '</span></div>';
        html += '</div>';
        html += '<div class="btn-row">';
        html += '<button class="btn tiny' + (m.mode === 'off' ? ' active' : '') + '" data-act="market|' + G.esc(res) + '|off">关</button>';
        html += '<button class="btn tiny' + (m.mode === 'buy' ? ' active' : '') + '" data-act="market|' + G.esc(res) + '|buy">持续买入</button>';
        html += '<button class="btn tiny' + (m.mode === 'sell' ? ' active' : '') + '" data-act="market|' + G.esc(res) + '|sell">持续卖出</button>';
        html += '</div>';
        if (m.mode !== 'off') {
            html += '<div class="policy-row mt6"><span class="hint">规模</span>' +
                '<input type="range" min="1" max="10" step="1" value="' + m.level + '" data-marketlvl="' + G.esc(res) + '">' +
                '<span class="hint">' + m.level + '/10</span></div>';
        }
        html += '<div class="btn-row mt6">';
        html += '<button class="btn tiny" data-act="trade|' + G.esc(res) + '|buy">买入一批</button>';
        html += '<button class="btn tiny" data-act="trade|' + G.esc(res) + '|sell">卖出一批</button>';
        html += '</div>';
        html += '</div>';
        return html;
    }

    function renderMarket() {
        const s = GameState;
        const markets = s.buildings['集市'].active || 0;
        let html = '<div class="tab-intro">集市决定 <b>贸易规模</b>：规模越大，每批交易量越高。' +
            '持续买入会推高热度（价格上升），持续卖出会压低热度；没有交易时热度会缓慢回到 1。' +
            '卖出价格为买入价的 80%。</div>';
        html += '<div class="card-stats" style="margin-bottom:10px">';
        html += '<div class="row"><span class="k">启用集市</span><span class="v">' + Math.round(markets) + ' 座</span></div>';
        html += '<div class="row"><span class="k">贸易规模</span><span class="v">' + U.fmtNum(s.market.volume) + ' 黄金/日</span></div>';
        html += '<div class="row"><span class="k">黄金结算</span><span class="v ' + G.rateClass(s.market.lastGoldFlow || 0) + '">' + G.rate(s.market.lastGoldFlow || 0) + ' / 日</span></div>';
        html += '</div>';
        if (!markets) return html + '<div class="hint">还没有集市：研究「贸易学」并建造第一座集市后即可开启贸易。</div>';
        const rows = Object.keys(RESOURCES_CONFIG)
            .filter(r => s.resources[r].visible && s.market.resources[r] && TradeEngine.tradeable(r))
            .map(marketRow).join('');
        return html + '<div class="card-grid wide">' + rows + '</div>';
    }

    /* ---------------- 远征 ---------------- */
    function regionCard(region) {
        const s = GameState;
        const power = s.localResources.power.amount * (1 + EffectsManager.additive(s, 'expeditionPower'));
        const chance = ExpeditionEngine.successChance(s, region);
        const check = ExpeditionEngine.canStart(s, region);
        const busy = ExpeditionEngine.activeCount(s) >= ExpeditionEngine.maxParties(s);
        const weak = power < region.power * 0.5;
        const dur = ExpeditionEngine.durationOf(s, region);
        const cut = ExpeditionEngine.masteryCut(s, region);
        const dropHero = window.Heroes ? Heroes.expeditionHeroFor(region.name) : null;
        let cls = 'card' + (check.ok && !weak ? ' affordable' : '') + (busy ? ' disabled' : '');
        let html = '<div class="' + cls + '" data-tip="exp|' + G.esc(region.name) + '">';
        html += '<div class="card-head"><div class="card-name">' + G.esc(region.name) +
            '<span class="tag">第' + region.tier + '层</span></div><div class="card-count' +
            (chance <= 0 ? ' neg' : '') + '" style="font-size:.78rem">' + U.fmtPct(chance) + '</div></div>';
        html += '<div class="card-desc">' + G.esc(region.desc) + '</div>';
        html += '<div class="card-stats">';
        html += '<div class="row"><span class="k">建议军力</span><span class="v ' + (power >= region.power ? 'pos' : 'neg') + '">' + U.fmtInt(region.power) + '</span></div>';
        html += '<div class="row"><span class="k">耗时</span><span class="v">' + dur + ' 日' +
            (cut > 0 ? '<small> 熟路 −' + Math.round(cut * 100) + '%</small>' : '') + '</span></div>';
        html += '<div class="row"><span class="k">秘宝概率</span><span class="v">' + U.fmtPct(region.artifact) + '</span></div>';
        html += '</div>';
        if (dropHero) {
            const got = Heroes.hasHero(s, dropHero.id);
            html += '<div class="hint ' + (got ? 'pos' : '') + '">遗迹英雄：' + G.esc(dropHero.name) +
                (got ? '（已结识）' : '（首次成功必得）') + '</div>';
        }
        html += '<div class="price">出发消耗：' + G.costHtml(region.cost) + '</div>';
        if (chance <= 0) html += '<div class="hint neg">军力不足建议值的 ' + Math.round(ExpeditionEngine.MIN_POWER_RATIO * 100) +
            '%，本次必定失败。</div>';
        else if (weak) html += '<div class="hint neg">军力远低于建议值，成功率很低。</div>';
        html += '<div class="card-actions"><button class="btn tiny primary" data-act="exp|' + G.esc(region.name) + '"' +
            (check.ok && !busy ? '' : ' disabled') + '>出发</button></div>';
        html += '</div>';
        return html;
    }

    function artifactCard(art, slot, idx, total) {
        let html = '<div class="artifact" data-tip="artifact|' + G.esc(art.id) + '">';
        html += '<div class="an"><span>' + G.esc(art.name) + '</span><span>💠</span></div>';
        const set = window.Artifacts.setByKey ? Artifacts.setByKey(art.set) : null;
        if (set) html += '<div class="aset" style="--rar:' + set.color + '">' + set.icon + ' ' + G.esc(set.name) + '</div>';
        for (const line of Artifacts.describe(art.effects)) {
            html += '<div class="eff"><span>' + G.esc(line.split(' ')[0]) + '</span><span>' + G.esc(line.split(' ').slice(1).join(' ')) + '</span></div>';
        }
        html += '<div class="btn-row mt6">';
        if (slot === undefined) {
            html += '<button class="btn tiny" data-act="artmove|' + G.esc(art.id) + '|-1"' +
                (idx > 0 ? '' : ' disabled') + ' title="向前移动">←</button>';
            html += '<button class="btn tiny" data-act="artmove|' + G.esc(art.id) + '|1"' +
                (idx < total - 1 ? '' : ' disabled') + ' title="向后移动">→</button>';
            html += '<button class="btn tiny primary" data-act="equip|' + G.esc(art.id) + '">装备</button>';
            html += '<button class="btn tiny danger" data-act="discard|' + G.esc(art.id) + '">丢弃</button>';
        } else {
            html += '<button class="btn tiny" data-act="unequip|' + slot + '">卸下</button>';
        }
        html += '</div></div>';
        return html;
    }

    const { island, branches, budget } = ISLAND_ROUTES;
    const E = ExpeditionEngine;
    const routeLabel = k => branches[k]?.label || '普通探索';
    const button = (action,title,style = '',disabled = false) =>
        '<button class="btn tiny ' + style + '" data-act="' + action + '"' + (disabled ? ' disabled' : '') + '>' + G.esc(title) + '</button>';
    function letters(s,region) {
        const l = s.expedition.letters;
        let html = '<div class="section-sub">两封回信' + (s.stats.letterBest ?
            '<span class="tag">回信人 · 最佳 ' + s.stats.letterBest + ' 趟' + (s.stats.letterBest === 2 ? ' ✦ 金色印记' : '') + '</span>' : '') + '</div>';
        if (s.stats.letterBest) html += button('letters|read','翻开两封手记');
        if (!s.stats.resets.ash) return html + '<div class="hint">完成一次万象归墟后，可以接取这份委托。</div>';
        if (!E.unlocked(s)) return html + '<div class="hint">本轮先成功探索破碎浮空岛，找到旧地图。</div>';
        html += '<div class="hint">停工名册还缺两页。分别去实验室和温室，各找回 2 份线索。成功得 2 份，失败得 1 份，回城胜算降到零则没有线索。' +
            '只计委托队，出发胜算至少 35%。最多花 4,800 食物，返粮不退预算。完成可得称号和两段手记，两趟完成再留金色印记。</div>';
        if (!l?.active) return html + button('letters|begin','接取委托','primary');
        const check = E.canStart(s,region,true);
        html += '<div class="plan-line"><b>已用口粮 ' + l.spent + ' / ' + budget + '</b><span>实验室 ' + l.lab + '/2　温室 ' + l.garden + '/2</span></div>' +
            '<div class="btn-row">' + (region.route ? button('quest|'+region.route,'委托队去'+region.label,'primary',!check.ok) : '') +
            button('letters|giveup','放弃委托') + '</div>';
        if (!region.route || !check.ok) html += '<div class="hint">' + (region.route ? G.esc(check.msg) : '请先选旧实验室或空中温室，再派委托队。') + '</div>';
        return html;
    }
    function islandPanel(s) {
        const o = s.settings, route = E.unlocked(s) ? s.run.route || '' : '';
        const region = E.findRegion(island,route);
        const auto = EffectsManager.hasSpecial(s,'autoExpedition') && o.autoExpedition;
        if (!E.unlocked(s) && !o.islandAuto && !s.stats.letterBest) return '';
        let html = '<div class="section-title">破碎浮空岛</div><div class="settings-card island-panel">';
        if (E.unlocked(s)) {
            const check = E.canStart(s,region);
            const chance = E.successChance(s,region);
            html += '<div class="btn-row">' + ['', 'lab','garden'].map(k => button('route|'+k,routeLabel(k),route===k?'primary':'')).join('') +
                '</div><div class="hint">' + G.esc(region.desc) + '</div>';
            const speaker = Heroes.expeditionHeroFor(route === 'lab' ? island : '幽影沼泽');
            if (route && speaker && Heroes.hasHero(s,speaker.id)) html += '<div class="island-quote">' + (route==='lab' ?
                '浮空技师　“铜管别拆，值钱的是底下那块冷却板。给我两把扳手，我把合金芯整块带回来。”' :
                '沼泽引路人　“上面那层叶子发黑了，别碰。底下的种子还干着，腾两个粮袋，回程能省几顿。”') + '</div>';
            html += '<div class="plan-line"><b>预计成功 ' + U.fmtPct(chance) + ' · ' + E.durationOf(s,region) +
                ' 日</b><span>建议军力 ' + region.power + ' · 成功后基础秘宝率 ' + U.fmtPct(region.artifact) + '</span></div>' +
                '<div class="price">出发消耗　' + G.costHtml(region.cost) + '</div>' +
                '<div class="save-grid"><b>材料</b><b>成功带回</b><b>仓库余量</b>';
            for (const [k,[low,high]] of Object.entries(region.loot)) {
                const mult = 1 + EffectsManager.additive(s,'expeditionReward');
                const cap = k === '食物' ? 720 : Infinity;
                const room = Math.max(0,s.resources[k].cap - Math.max(0,s.resources[k].amount - (region.cost[k] || 0)));
                html += '<span>' + k + '</span><span>' + U.fmtNum(Math.min(cap,low*mult)) + '–' + U.fmtNum(Math.min(cap,high*mult)) +
                    '</span><span class="' + (room < Math.min(cap,high*mult) ? 'neg' : '') + '">' + U.fmtNum(room) + '</span>';
            }
            html += '</div><div class="hint">按当前加成及扣费后仓位估算。返程按当时军力和仓位结算，超出部分会遗失。' +
                (Heroes.hasMech(s,'noLoss') ? '有引路人，失败也能带回全额材料。' : '失败带回四分之一材料。') + '</div>';
            if (!check.ok) html += '<div class="hint neg">' + G.esc(check.msg) + (check.lack ? ' 还差 ' +
                Object.entries(check.lack).map(([k,v])=>Math.ceil(v)+' '+k).join('、') : '') + '</div>';
            if (!chance && !route) html += '<div class="hint neg">当前军力下必定失败。</div>';
            html += button('exp|'+island+'|'+route,'派普通队 · '+routeLabel(route),'',!check.ok);
        }
        if (auto || o.islandAuto) {
            html += '<div class="section-sub">自动远征偏好</div><div class="btn-row">' +
                button('autoIsland|','沿用原选图',o.islandAuto?'':'active') + Object.keys(branches).map(k=>
                button('autoIsland|'+k,'优先'+routeLabel(k),o.islandAuto===k?'active':'')).join('') + '</div>';
            if (o.islandAuto) {
                const goal = E.findRegion(island,o.islandAuto), c = E.canStart(s,goal);
                const wait = !auto ? '自动远征已关闭或未解锁。' : !c.ok ? c.msg :
                    E.successChance(s,goal) < Actions.AUTO_EXP_MIN_CHANCE ? '胜算低于 35%，等待军力提升。' : '达到出发条件。';
                html += button('fallback',o.islandFallback ? '无法出发时改走普通路线 ✓' : '无法出发时等待') +
                    '<div class="hint">' + G.esc(wait) + ' 自动队不计入委托。</div>';
            }
        }
        return html + letters(s,region) + '</div>';
    }

    function renderExpedition() {
        const s = GameState;
        const power = s.localResources.power.amount * (1 + EffectsManager.additive(s, 'expeditionPower'));
        let html = '<div class="tab-intro">派遣远征队探索大崩坏留下的遗迹：消耗物资、耗时若干游戏日，' +
            '按<b>返程时的军力</b>判定成败。本轮首次成功探索破碎浮空岛后可选两条支路。成功可以带回稀有材料、奥术遗物，以及带随机词条的 <b>秘宝</b>。</div>';
        html += '<div class="card-stats" style="margin-bottom:10px">';
        html += '<div class="row"><span class="k">当前军力</span><span class="v pos">' + U.fmtInt(power) + '</span></div>';
        html += '<div class="row"><span class="k">已完成远征</span><span class="v">' + s.stats.expeditions + ' 次（失败 ' + s.stats.expeditionsFailed + '）</span></div>';
        html += '<div class="row"><span class="k">装备槽</span><span class="v">' + s.artifacts.equipped.filter(Boolean).length + ' / ' + Artifacts.artifactSlots(s) + '</span></div>';
        html += '</div>';
        const outNow = ExpeditionEngine.activeCount(s);
        const partySlots = ExpeditionEngine.maxParties(s);
        let extra = '<div class="card-stats" style="margin-bottom:10px">';
        extra += '<div class="row"><span class="k">在外远征队</span><span class="v">' + outNow + ' / ' + partySlots + ' 支</span></div>';
        if (window.Heroes && Heroes.hasMech(s, 'artifactPity')) {
            const need = (window.HERO_MECHS.artifactPity || {}).need || 5;
            extra += '<div class="row"><span class="k">秘宝保底</span><span class="v">' + Math.min(s.expedition.dry || 0, need) + ' / ' + need +
                ' 次成功</span></div>';
        }
        if (partySlots < 2 && window.Heroes) {
            const second = Heroes.heroWithMech('secondParty');
            if (second) extra += '<div class="hint">从「' + G.esc(second.drop) + '」带回「' + G.esc(second.name) + '」可解锁第二支远征队。</div>';
        }
        extra += '</div>';
        html += extra + islandPanel(s);

        /* 秘宝 */
        html += '<div class="section-title">秘宝</div>';
        html += '<div class="btn-row" style="margin:-2px 0 8px">' +
            '<button class="btn tiny" data-act="afiltermodal">⚙ 秘宝过滤</button>' +
            '<span class="hint">勾选要自动丢弃的类别</span></div>';
        const af = Artifacts.filterOf(s);
        if (af.enabled) {
            const bits = [];
            if (af.tiers.length) bits.push('第' + af.tiers.slice().sort((a, b) => a - b).join('/') + '层');
            if (af.sets.length) bits.push(af.sets.join('、'));
            if (af.negative) bits.push('负面词条');
            html += '<div class="hint">自动丢弃：<b>' + (bits.length ? G.esc(bits.join(' + ')) : '未选择类别') + '</b>' +
                (s.stats.artifactsFiltered ? '（已丢 ' + s.stats.artifactsFiltered + ' 件）' : '') + '</div>';
        }
        const slots = Artifacts.artifactSlots(s);
        while (s.artifacts.equipped.length < slots) s.artifacts.equipped.push(null);
        html += '<div class="slots">';
        for (let i = 0; i < slots; i++) {
            const art = s.artifacts.equipped[i];
            html += art ? artifactCard(art, i) : '<div class="slot-empty">空置基座</div>';
        }
        html += '</div>';
        html += '<div class="hint mt6">秘宝库存 ' + s.artifacts.inventory.length + ' / 12' +
            (s.artifacts.inventory.length >= 12 ? '（已满：新秘宝不会带回，先丢弃一件）' : '') +
            '（重置时会失去，除非拥有传承「记忆水晶」）</div>';

        /* 套装共鸣：装备同一流派 2 件 / 3 件触发，凑套装本身就是一个取舍 */
        if (window.ARTIFACT_SETS && window.Artifacts.setStatus) {
            const status = Artifacts.setStatus(s);
            if (status.some(x => x.count > 0)) {
                html += '<div class="section-title">套装共鸣</div><div class="res-grid">';
                for (const st of status) {
                    const set = st.set;
                    html += '<div class="res-card' + (st.three ? ' on3' : (st.two ? ' on2' : '')) + '" style="--rar:' + set.color + '">';
                    html += '<div class="res-head"><span class="res-name">' + set.icon + ' ' + G.esc(set.name) + '</span>' +
                        '<span class="res-count">' + st.count + ' / 3</span></div>';
                    html += '<div class="res-line' + (st.two ? ' on' : '') + '">2 件：' + G.esc(set.two.text) + '</div>';
                    html += '<div class="res-line' + (st.three ? ' on' : '') + '">3 件：' + G.esc(set.three.text) + '</div>';
                    html += '</div>';
                }
                html += '</div>';
            }
        }
        if (s.artifacts.inventory.length) {
            const inv = Artifacts.sortedInventory(s);
            html += '<div class="card-grid wide mt6">' +
                inv.map((a, i, arr) => artifactCard(a, undefined, i, arr.length)).join('') + '</div>';
        }

        /* 区域 */
        html += '<div class="section-title">可探索区域</div>';
        const visible = EXPEDITIONS_CONFIG.filter(r => s.stats.expeditions > 0 || r.tier <= 3 || power >= r.power * 0.3);
        html += '<div class="card-grid wide">' + visible.filter(r=>r.name !== island || !E.unlocked(s)).map(regionCard).join('') + '</div>';

        /* 日志 */
        if (s.expedition.history.length) {
            html += '<div class="section-title">远征记录</div><div class="log-list" style="max-height:220px">';
            for (const h of s.expedition.history.slice(0, 12)) {
                const items = map => Object.keys(map).map(k => U.fmtNum(map[k]) + ' ' + k).join('、');
                const loot = '带回 ' + items(h.loot) + (h.received ? ' · 入库 ' + items(h.received) : '') +
                    (h.overflow && Object.keys(h.overflow).length ? ' · 仓满遗失 ' + items(h.overflow) : '') +
                    (h.report ? ' · ' + h.report : '');
                html += '<div class="log-item"><span class="d">' + G.esc(U.fmtDate(h.day)) + '</span><span class="t">' +
                    (h.success ? '✅ ' : '🏳️ ') + G.esc(h.route ? routeLabel(h.route) : h.region) + '：' + G.esc(loot || '几乎一无所获') +
                    (h.artifact ? ' · 秘宝「' + G.esc(h.artifact) + '」' : '') + '</span></div>';
            }
            html += '</div>';
        }
        return html;
    }

    /* ---------------- 成就 ---------------- */
    function renderAchievements() {
        const s = GameState;
        const got = Object.keys(s.achievements).length;
        let html = '<div class="tab-intro">成就会在达成条件时自动解锁，并提供永久被动效果（重置后依然生效）。' +
            '已解锁 <b>' + got + ' / ' + ACHIEVEMENTS_CONFIG.length + '</b>。</div>';
        html += '<div class="card-grid">';
        for (const cfg of ACHIEVEMENTS_CONFIG) {
            const has = !!s.achievements[cfg.id];
            html += '<div class="card' + (has ? ' researched' : ' locked') + '">';
            html += '<div class="card-head"><div class="card-name">' + (has ? '🏆 ' : '🔒 ') + G.esc(cfg.name) + '</div></div>';
            html += '<div class="card-desc">' + G.esc(cfg.desc) + '</div>';
            if (cfg.effectText) html += '<div class="hint pos">效果：' + G.esc(cfg.effectText) + '</div>';
            html += '</div>';
        }
        html += '</div>';
        return html;
    }

    window.TabWorld = { renderMarket, renderExpedition, renderAchievements };
})();
