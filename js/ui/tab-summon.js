/* 传送阵（英雄召唤）标签页 */
(function () {
    const U = window.Utils;
    const G = window.UI;

    const RARITY_ORDER = ['EX', 'SS', 'S', 'A', 'B', 'C'];

    function rarityTag(rarity) {
        const r = HERO_RARITIES[rarity];
        return '<span class="rar" style="--rar:' + r.color + '">' + r.name + '</span>';
    }

    function rosterPanel(state) {
        const slots = Heroes.activeSlots(state);
        const active = Heroes.activeHeroes(state);
        const collection = Heroes.collectionEffects(state).globalProd || 0;
        let html = '<div class="section-title">英雄议会　' + active.length + ' / ' + slots +
            '<span class="right" style="font-size:.72rem;color:var(--text-dim)">同分类最多一位</span></div>';
        html += '<div class="roster-grid">';
        for (let i = 0; i < slots; i++) {
            const hero = active[i];
            if (!hero) {
                html += '<div class="roster-slot empty"><span class="roster-index">席位 ' + (i + 1) + '</span>' +
                    '<b>等待英雄回应</b><span>从下方已获得英雄中选择「上阵」</span></div>';
                continue;
            }
            const rarity = HERO_RARITIES[hero.rarity];
            const category = HERO_CATEGORIES[hero.category];
            const awaken = state.heroes.owned[hero.id] || 0;
            html += '<div class="roster-slot filled" style="--rar:' + rarity.color + '" data-tip="hero|' + G.esc(hero.id) + '">' +
                '<div class="roster-top"><span class="rar" style="--rar:' + rarity.color + '">' + rarity.name + '</span>' +
                '<span class="roster-index">席位 ' + (i + 1) + '</span></div>' +
                '<div class="roster-name">' + G.esc(hero.name) + '</div>' +
                '<div class="roster-meta">' + category.icon + ' ' + G.esc(hero.category) + ' · 觉醒 ' + awaken + '</div>' +
                '<button class="btn tiny roster-remove" data-act="heroUnequip|' + G.esc(hero.id) + '">下阵</button></div>';
        }
        html += '</div><div class="hint">只有议会中的英雄提供完整效果。每 ' + GACHA_CONFIG.collectionStep +
            ' 位不同英雄提供 +' + U.fmtPct(GACHA_CONFIG.collectionProd, 0) + ' 全局产出收藏共鸣，最多 +' +
            U.fmtPct(GACHA_CONFIG.collectionProdCap, 0) + '；当前 +' + U.fmtPct(collection, 0) + '。</div>';
        return html;
    }

    function effectLines(hero, awaken) {
        const mult = Heroes.awakenMultiplier(awaken || 0);
        const lines = G.effectLines(Heroes.heroEffect(hero));
        return lines.map(t => t + (mult > 1 ? '（×' + mult.toFixed(1) + '）' : ''));
    }

    function historyCard(entry) {
        const color = entry.rarity ? HERO_RARITIES[entry.rarity].color : '#6e7681';
        const label = entry.type === 'hero' ? entry.rarity : (entry.type === 'reward' ? '奖励' : '空');
        let sub = '';
        if (entry.type === 'hero') {
            if (entry.isNew) sub = '初次获得';
            else if (entry.awaken) sub = '觉醒 +1 → Lv.' + entry.awaken;
            else sub = entry.refund ? '重复（返还材料）' : '重复（转为遗物）';
        } else if (entry.type === 'reward') sub = '资源';
        else sub = '什么也没有';
        return '<div class="summon-item" style="--rar:' + color + '" data-tip="summon|' + G.esc(entry.name) + '">' +
            '<span class="si-rar">' + G.esc(label) + '</span>' +
            '<span class="si-name">' + G.esc(entry.name) + '</span>' +
            '<span class="si-sub">' + G.esc(sub) + '</span></div>';
    }

    /* ---------- 抽卡结果浮窗 ---------- */

    /* 浮窗里的一张英雄卡：档位 + 分类 + 这次的状态 + 效果 */
    function resultHeroCard(r) {
        const h = r.hero;
        const hr = HERO_RARITIES[h.rarity];
        const cat = HERO_CATEGORIES[h.category];
        let status, statusCls;
        if (r.isNew) { status = '初次获得'; statusCls = 'is-new'; }
        else if (r.awaken) { status = '觉醒提升 → Lv.' + r.awaken; statusCls = 'is-awaken'; }
        else { status = '已满觉 · 返还材料'; statusCls = 'is-dupe'; }
        const awaken = r.isNew ? 0 : (r.awaken || GACHA_CONFIG.awakeningMax);
        const eff = effectLines(h, awaken);
        let html = '<div class="sh-card" style="--rar:' + hr.color + '">';
        html += '<div class="sh-card-head">' + rarityTag(h.rarity) +
            '<span class="sh-status ' + statusCls + '">' + G.esc(status) + '</span></div>';
        html += '<div class="sh-card-name">' + G.esc(h.name) +
            '<span class="sh-cat">' + cat.icon + ' ' + G.esc(cat.key) + '</span></div>';
        html += '<div class="sh-card-eff">' + eff.map(t => '<div>✦ ' + G.esc(t) + '</div>').join('') + '</div>';
        html += '</div>';
        return html;
    }

    /* 抽卡结果浮窗：英雄按等级从高到低分组排好，玩家按按钮才关掉 */
    function showResults(state, res) {
        const results = (res && res.results) || [];
        const heroes = results.filter(x => x.type === 'hero');
        const rewards = results.filter(x => x.type === 'reward');
        const empty = results.filter(x => x.type === 'empty').length;

        let html = '<h2>✨ 传送阵的回应</h2>';
        html += '<p class="hint">召唤 ' + results.length + ' 次' +
            (heroes.length ? '，其中 ' + heroes.length + ' 位英雄回应了你' : '，没有英雄回应') +
            (heroes.length && res.best ? '　最高档位：<b>' + G.esc(res.best) + ' 级</b>' : '') + '</p>';

        for (const rarity of RARITY_ORDER) {
            const list = heroes.filter(x => x.rarity === rarity);
            if (!list.length) continue;
            const hr = HERO_RARITIES[rarity];
            html += '<div class="sh-group' + (hr.beyond ? ' beyond' : '') + '" style="--rar:' + hr.color + '">';
            html += '<div class="sh-head">' + rarityTag(rarity) +
                '<span class="sh-title">' + G.esc(hr.title) + '</span>' +
                '<span class="sh-count">' + list.length + ' 位</span></div>';
            html += '<div class="sh-grid">' + list.map(resultHeroCard).join('') + '</div></div>';
        }

        /* 非英雄结果：资源馈赠与「空」 */
        const gained = {};
        for (const r of rewards) for (const k in r.resources) gained[k] = (gained[k] || 0) + r.resources[k];
        const other = [];
        for (const k in gained) other.push('<span class="chip">' + G.esc(k) + ' +' + U.fmtNum(gained[k], 0) + '</span>');
        if (empty) other.push('<span class="chip dim">虚空回响 ×' + empty + '</span>');
        if (other.length) {
            html += '<div class="sh-other"><div class="sh-other-title">此外还带回了</div>' +
                '<div class="chip-row">' + other.join('') + '</div></div>';
        }

        html += '<div class="modal-actions pinned"><button class="btn primary wide-action" data-act="closemodal">收下</button></div>';
        return G.openModal(html, { closable: false });
    }

    function heroCard(hero) {
        const s = GameState;
        const owned = s.heroes.owned[hero.id];
        const has = owned !== undefined;
        const r = HERO_RARITIES[hero.rarity];
        const cat = HERO_CATEGORIES[hero.category];
        const mech = window.Heroes ? Heroes.heroMech(hero) : null;
        const isDrop = hero.source === 'expedition';
        const active = !isDrop && Heroes.isActive(s, hero.id);
        let html = '<div class="hero-card ' + (has ? 'owned' : 'locked') + (active ? ' in-roster' : '') +
            '" data-tip="hero|' + G.esc(hero.id) + '" style="--rar:' + r.color + '">';
        html += '<div class="hero-head"><span class="hero-rar">' + r.name + '</span>' +
            '<span class="hero-cat">' + cat.icon + ' ' + G.esc(cat.key) + '</span>' +
            (isDrop ? '<span class="hero-awaken">遗迹限定</span>' : (has ? '<span class="hero-awaken">觉醒 ' + owned + '</span>' : '')) + '</div>';
        html += '<div class="hero-name">' + G.esc(hero.name) + '</div>';
        if (r.beyond) html += '<div class="hero-beyond">跨越时间线：抽到即永久保留，重置也不会失去</div>';
        html += '<div class="hero-desc">' + ((has || isDrop) ? G.esc(hero.desc) : '尚未召唤到这位英雄。') + '</div>';
        if (mech) {
            html += '<div class="hero-eff"><div class="row"><span class="k">机制</span><span class="v pos">' + G.esc(mech.name) + '</span></div>' +
                '<div class="hint">' + G.esc(mech.text) + '</div>' +
                '<div class="hint">' + (has ? '已结识 · 重复带回会化成奥术遗物'
                    : '出处：' + G.esc(hero.drop) + '（首次成功必得）') + '</div></div>';
        } else if (has) {
            html += '<div class="hero-eff">' + effectLines(hero, owned).map(t =>
                '<div class="row"><span class="k">效果</span><span class="v pos">' + G.esc(t) + '</span></div>').join('') + '</div>';
        } else {
            html += '<div class="hero-eff dim"><div class="row"><span class="k">基础效果</span><span class="v">' +
                G.esc(G.effectLines(Heroes.heroEffect(hero)).join('；')) + '</span></div></div>';
        }
        if (has && !isDrop) {
            const check = active ? { ok: false, msg: '这位英雄已经上阵。' } : Heroes.canActivate(s, hero.id);
            html += '<div class="hero-actions"><button class="btn tiny ' + (active ? '' : 'primary') + '" ' +
                (check.ok || active ? 'data-act="' + (active ? 'heroUnequip' : 'heroEquip') + '|' + G.esc(hero.id) + '"' : 'disabled') +
                ' title="' + G.esc(active ? '离开英雄议会' : (check.msg || '进入英雄议会')) + '">' +
                (active ? '下阵' : '上阵') + '</button></div>';
        }
        html += '</div>';
        return html;
    }

    function renderSummon() {
        const s = GameState;
        if (!s.techs['召唤法阵'] || !s.techs['召唤法阵'].researched) {
            return '<div class="tab-intro">传送阵尚未激活。研究科技「<b>召唤法阵</b>」（学院时代）后，这里会开启通往其它时间线的门。</div>';
        }
        const st = Heroes.stats(s);
        const cost1 = Heroes.pullCost(s, 1);
        const cost10 = Heroes.pullCost(s, 10);
        const can1 = ResourcesManager.canAfford(cost1);
        const can10 = ResourcesManager.canAfford(cost10);
        const luckMult = Heroes.luckMultiplier(s);
        const discount = Heroes.effectiveDiscount(s);
        const costMult = Heroes.collectionCostMultiplier(s);

        let html = '<div class="tab-intro">传送阵把别处的「可能性」拉到这里：你召唤到的是其它时间线里活下来的英雄。' +
            '英雄分为 <b>C / B / A / S / SS / EX</b> 六档，档位越高效果越强、也越难遇到；' +
            '重复召唤到同一位英雄会提升<b>觉醒等级</b>（每级效果 +' + Math.round(GACHA_CONFIG.awakeningStep * 100) + '%，最高 ' +
            GACHA_CONFIG.awakeningMax + ' 级），满觉后再抽到会<b>返还一部分召唤材料</b>。<br>' +
            '只有<b>英雄议会</b>中的出战英雄提供完整数值；基础 3 席，最多扩展到 5 席，同分类只能上阵一位。' +
            '未上阵英雄会形成少量、封顶的收藏共鸣。<br>' +
            '卡池里除了英雄，还有资源馈赠与<b>空</b>（什么都没抽到）。<br>' +
            '最高一档 <b>EX</b> 是跨越时间线的存在：<b>没有保底</b>、概率极低，' +
            '但它一旦落到你手上就属于所有时间线——永久保留，重置也不会失去。<br>' +
            '另外有 <b>6 位遗迹限定英雄</b>（分类「遗迹」）不进卡池，只能从对应那一层遗迹带回来，' +
            '他们的能力不是数值加成，而是改变远征规则本身。</div>';

        /* 传送阵本体 */
        html += '<div class="summon-panel">';
        html += '<div class="summon-circle"><span>✦</span><i></i><b></b></div>';
        html += '<div class="summon-controls">';
        html += '<div class="summon-cost">单次消耗：' + G.costHtml(cost1) + '</div>';
        html += '<div class="btn-row">';
        html += '<button class="btn primary wide-action" data-act="summon|1">召唤 ×1</button>';
        html += '<button class="btn gold wide-action" data-act="summon|10">召唤 ×10（9 折）</button>';
        html += '</div>';
        html += '<div class="summon-cost">十连消耗：' + G.costHtml(cost10) + '</div>';
        html += '<div class="hint">召唤运气：S / SS 权重 ×' + luckMult.toFixed(2) + '（上限 ×' +
            (1 + GACHA_CONFIG.luckCap).toFixed(1) + '）　召唤折扣 −' + U.fmtPct(discount, 0) +
            '（上限 −' + U.fmtPct(GACHA_CONFIG.discountCap, 0) + '）　收藏成本 ×' + costMult.toFixed(2) +
            '（上限 ×' + GACHA_CONFIG.maxCollectionCostMult.toFixed(1) + '）　累计召唤 ' + U.fmtInt(st.pulls) + ' 次</div>';
        html += '</div></div>';

        /* 英雄议会 */
        html += rosterPanel(s);

        /* 保底进度 */
        html += '<div class="section-title">保底进度</div><div class="pity-grid">';
        for (const key of ['A', 'S', 'SS']) {
            const need = GACHA_CONFIG.pity[key];
            const cur = Math.min(s.heroes.pity[key], need);
            html += '<div class="pity"><div class="row-between"><span>' + key + ' 级及以上保底</span>' +
                '<span class="hint">' + cur + ' / ' + need + '</span></div>' +
                G.bar(cur / need, key === 'SS' ? 'bad' : '') + '</div>';
        }
        html += '</div><div class="hint">达到保底后，下一次召唤必定获得对应档位以上。' +
            '<b>EX 完全没有保底</b>：它只会在普通抽取里以约 0.15% 的概率出现，' +
            '保底与保底升级都不会给出 EX。</div>';

        /* 最近结果 */
        html += '<div class="section-title">最近的结果</div>';
        if (!s.heroes.history.length) html += '<div class="hint">还没有召唤记录，试着拉开这道门。</div>';
        else html += '<div class="summon-log">' + s.heroes.history.slice(0, 12).map(historyCard).join('') + '</div>';

        /* 英雄殿堂 */
        html += '<div class="section-title">英雄殿堂　' + st.owned + ' / ' + st.total +
            '<span class="right" style="font-size:.72rem;color:var(--text-dim)">出战 ' +
            st.rosterActive + ' / ' + st.rosterSlots + '</span></div>';
        for (const rarity of RARITY_ORDER) {
            const list = HEROES_CONFIG.filter(h => h.rarity === rarity);
            if (!list.length) continue;
            const got = Heroes.ownedCount(s, rarity);
            html += '<div class="hero-group"><div class="hero-group-head" style="--rar:' + HERO_RARITIES[rarity].color + '">' +
                rarityTag(rarity) + '<span class="hint">' + got + ' / ' + list.length + '</span>' +
                '<span class="right hint">' + (HERO_RARITIES[rarity].beyond ? '跨越时间线 · 无保底' : HERO_RARITIES[rarity].title) + '</span></div>' +
                '<div class="card-grid">' + list.map(heroCard).join('') + '</div></div>';
        }

        /* 统计 */
        html += '<div class="section-title">召唤统计</div><div class="card-stats">';
        for (const rarity of RARITY_ORDER) {
            html += '<div class="row"><span class="k">' + HERO_RARITIES[rarity].name + ' 累计获得</span><span class="v">' +
                U.fmtInt(s.heroes.byRarity[rarity] || 0) + ' 次</span></div>';
        }
        html += '<div class="row"><span class="k">满觉重复返还材料</span><span class="v">' + U.fmtInt(st.dupRefunds) + ' 次</span></div>';
        html += '<div class="row"><span class="k">英雄收藏共鸣</span><span class="v">产出 +' +
            U.fmtPct(st.collectionProd, 0) + '</span></div>';
        html += '</div>';
        return html;
    }

    window.TabSummon = { renderSummon, showResults, heroCard, rarityTag, effectLines, rosterPanel };
})();
