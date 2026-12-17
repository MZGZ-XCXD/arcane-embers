/* 设置标签页：存档、运行与显示、玩法速览、更新日志 */
(function () {
    const U = window.Utils;
    const G = window.UI;

    /* ---------------- 存档 ---------------- */
    function saveSection() {
        const s = GameState;
        let html = '<div class="section-title">存档</div><div class="settings-card">';
        html += '<div class="hint">进度保存在浏览器本地（启用自动保存后，每 25 秒和离开页面时保存）。' +
            '也可以导出成一段文本自己收好，或者把导出的文本粘贴回来覆盖当前进度。</div>';
        if (SaveEngine.hasConflict()) {
            html += '<div class="hint mt6">⚠ 其他页面已更改存档，本页停止自动保存。可先导出本页进度，再刷新读取新存档。</div>';
        }
        html += '<div class="btn-row mt6">';
        html += '<button class="btn" data-act="save">💾 立即保存</button>';
        html += '<button class="btn" data-act="modal|export">📤 导出存档</button>';
        html += '<button class="btn" data-act="modal|import">📥 导入存档</button>';
        html += '</div>';
        html += '<div class="mt6" style="display:flex;gap:14px;flex-wrap:wrap">';
        html += '<label class="hint" style="cursor:pointer"><input type="checkbox" data-act="toggleAutosave"' +
            (s.settings.autosave ? ' checked' : '') + '> 启用自动保存</label>';
        html += '</div>';
        html += '<div class="section-sub">本地备份</div>' +
            '<div class="hint">导入或恢复前自动保留当前进度，最多 3 份。仅在此浏览器和当前网址可用，换设备前请导出。</div>';
        const backups = SaveEngine.backups();
        if (!backups.length) html += '<div class="hint mt6">暂无备份。首次导入后可在这里找回原进度。</div>';
        for (const entry of backups) {
            html += '<div class="backup-row"><div><b>' + G.esc(entry.reason) + '</b>　' +
                G.esc(new Date(entry.time).toLocaleString('zh-CN', { hour12: false })) +
                '<div class="hint">本轮建筑 ' + G.esc(entry.buildings) + ' 座　累计重置 ' + G.esc(entry.resets) +
                ' 次</div></div><button class="btn tiny" data-act="restoreBackup|' + entry.time + '">恢复此备份</button></div>';
        }
        html += '<div class="section-sub">危险操作</div>';
        html += '<div class="hint">清除本地存档会删除全部本地备份、传承强化、成就与英雄收藏，无法恢复。</div>';
        html += '<div class="btn-row mt6"><button class="btn danger" data-act="modal|hardreset">清除存档</button></div>';
        html += '</div>';
        return html;
    }

    /* ---------------- 运行与显示 ---------------- */
    /* 自动化开关：没解锁时也照样显示一行，并说明去哪儿解锁 —— 否则玩家根本找不到这个开关 */
    function autoRow(opts) {
        const s = GameState;
        const unlocked = EffectsManager.hasSpecial(s, opts.special);
        if (!unlocked) {
            return '<div class="auto-row"><span class="hint">🔒 <b>' + G.esc(opts.name) + '</b>：未解锁　—　' +
                G.esc(opts.how) + '</span></div>';
        }
        return '<div class="auto-row"><label class="hint" style="cursor:pointer">' +
            '<input type="checkbox" data-act="' + opts.act + '"' + (s.settings[opts.setting] ? ' checked' : '') + '> ' +
            '<b>' + G.esc(opts.name) + '</b>：' + G.esc(opts.desc) + '</label></div>';
    }

    function runSection() {
        const s = GameState;
        let html = '<div class="section-title">运行与显示</div><div class="settings-card">';
        html += '<div class="btn-row">';
        html += '<button class="btn" data-act="pause">' + (s.paused ? '▶ 继续游戏' : '⏸ 暂停游戏') + '</button>';
        html += '<button class="btn" data-act="theme">' + (s.settings.theme === 'dark' ? '☀ 切换到浅色主题' : '🌙 切换到深色主题') + '</button>';
        html += '</div>';
        html += '<div class="section-sub">自动化</div>';
        html += '<div class="mt6" style="display:flex;flex-direction:column;gap:6px">';
        html += autoRow({
            special: 'autoBuild', setting: 'autoBuild', act: 'toggleAutoBuild',
            name: '自动符文（自动建造）',
            desc: '买得起就立刻建，不会把买不起的塞进队列',
            how: '在「传承 → 奥术遗物」里购买传承强化「自动符文」后，本页会出现这个开关',
        });
        html += autoRow({
            special: 'autoExpedition', setting: 'autoExpedition', act: 'toggleAutoExp',
            name: '自动远征',
            desc: '上一支队伍归来后立刻前往同一区域，成功率低于 35% 不派队',
            how: '先在「传承 → 奥术遗物」里买「自动符文」，再买「自动远征」',
        });
        html += autoRow({
            special: 'autoUpgrade', setting: 'autoUpgrade', act: 'toggleAutoUpgrade',
            name: '自动研习（自动买升级）',
            desc: '买得起就升，优先最便宜的可重复升级',
            how: '先在「传承 → 奥术遗物」里买「自动符文」，再买「自动研习」',
        });
        html += '</div>';
        html += '<div class="section-sub">重建蓝图' + (Actions.blueprintActive(s) ?
            '<span class="tag">自动重建已开启</span>' : '') + '</div>';
        if (EffectsManager.hasSpecial(s, 'autoUpgrade')) {
            const plan = s.settings.blueprint;
            html += '<div class="hint">记录已完成的普通科技和各类建筑数量。开启后每半秒尝试完成一项，优先手动订单。' +
                '蓝图运行时接管自动建造、暂停自动买升级，不消耗传承资源。重置后选完祝福再启动。</div>';
            if (plan) {
                const techLeft = plan.techs.filter(n => !s.techs[n].researched).length;
                const left = Object.keys(plan.buildings).reduce((sum, n) =>
                    sum + Math.max(0, plan.buildings[n] - s.buildings[n].count), 0);
                html += '<div class="hint mt6">已记录 ' + plan.techs.length + ' 项科技、' + Object.keys(plan.buildings).length +
                    ' 种建筑。待重建 ' + techLeft + ' 项科技、' + left + ' 座建筑。</div>';
            }
            html += '<div class="btn-row mt6"><button class="btn" data-act="capturePlan">' +
                (plan ? '更新蓝图' : '记录当前蓝图') + '</button>';
            if (plan) html += '<button class="btn primary" data-act="togglePlan">' +
                (s.settings.autoBlueprint ? '停止自动重建' : '开启自动重建') + '</button>';
            html += '</div>';
        } else html += '<div class="hint">🔒 购买传承「自动研习」后，可记录建筑和科技，供下一轮自动重建。</div>';
        html += '<div class="hint mt6">切到其他网页或最小化时，生产、订单和远征继续运行。浏览器冻结页面时，恢复后补算。手动暂停期间不结算。</div>';
        html += '<div class="hint mt6">关闭页面后，离线收益上限 ' + (2 + EffectsManager.additive(s, 'offlineHours')) + ' 小时（' +
            (EffectsManager.hasSpecial(s, 'offlinePerfect') ? '100%' : '50%') + ' 效率）。' +
            '离线只推进已有订单，不新增自动订单。数字键 1-9 与 0 切换标签页，空格暂停，Ctrl+S 保存。</div>';
        html += '</div>';
        return html;
    }

    /* ---------------- 玩法速览 ---------------- */
    function guideSection() {
        let html = '<div class="section-title">玩法速览</div><div class="settings-card"><ul class="guide-list">';
        html += '<li>大多数建筑需要<b>人口</b>才能运转，人口由居所提供。</li>';
        html += '<li>建筑的效率会同时受「原料短缺」与「人手不足」限制，效率又反过来影响产量与消耗。</li>';
        html += '<li>研究与建造都受资源<b>上限</b>限制，用仓库类建筑提高上限。</li>';
        html += '<li>建造 / 研究 / 升级：材料够就<b>立即完成</b>；不够时点击会<b>排队等材料</b>，右侧面板显示还要多久凑齐，凑齐的瞬间自动建成。</li>';
        html += '<li>「时空回响」等重置会清空这一轮的进度，但保留传承资源、传承强化、成就、试炼与 EX 英雄。</li>';
        html += '</ul></div>';
        return html;
    }

    /* ---------------- 更新日志 ---------------- */
    /* ---------------- 玩家群 ---------------- */
    function groupSection() {
        return '<div class="section-title">玩家群</div><div class="settings-card">' +
            '<div class="hint">遇到 Bug、想提建议，或者只是想找人聊聊这游戏，都欢迎加群：</div>' +
            '<div class="group-row mt6">' +
            '<span class="group-label">QQ 群</span>' +
            '<b class="group-no">1126911018</b>' +
            '<button class="btn tiny" data-act="copyGroup">复制群号</button>' +
            '</div></div>';
    }

    /* 当前版本号（取更新日志里最新的一条）。
       页面文件会被浏览器缓存，所以这里也说明一句：比仓库里的版本旧就说明是旧缓存。 */
    function versionLine() {
        const d = window.CHANGELOG_DATA;
        const v = (d && d.overview && d.overview.length) ? d.overview[0] : null;
        if (!v) return '';
        return '<div class="settings-card" style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap">' +
            '<span class="hint">当前版本</span><span class="cl-ver">' + G.esc(v.version) + '</span>' +
            '<span class="hint">（' + G.esc(v.date) + '）　比仓库里的最新版本旧，就说明这个页面是旧缓存：关掉标签页重新打开即可。</span>' +
            '</div>';
    }

    function changelogSection() {
        const d = window.CHANGELOG_DATA;
        if (!d || !d.versions || !d.versions.length) {
            return '<div class="section-title">更新日志</div><div class="settings-card"><div class="hint">没有找到更新日志数据。</div></div>';
        }
        let html = '<div class="section-title">更新日志</div><div class="settings-card">';
        html += '<div class="hint">所有改动都按版本记录在这里，最新的排在最上面。完整文档见仓库里的 CHANGELOG.md。</div>';
        /* 版本总览 */
        html += '<div class="cl-overview">';
        for (const row of d.overview) {
            html += '<div class="cl-row">' +
                '<span class="cl-ver">' + G.esc(row.version) + '</span>' +
                '<span class="cl-date">' + G.esc(row.date) + '</span>' +
                '<span class="cl-sum">' + row.summary + '</span>' +
                '</div>';
        }
        html += '</div>';
        /* 各版本明细 */
        html += '<div class="cl-box">';
        for (const v of d.versions) {
            html += '<div class="cl-version"><div class="cl-version-head">' +
                '<span class="cl-ver">' + G.esc(v.version) + '</span>' +
                '<span class="cl-date">' + G.esc(v.date) + '</span></div>';
            for (const sec of v.sections) {
                html += '<div class="cl-section">' + G.esc(sec.title) + '</div>';
                html += '<ul class="cl-items">';
                for (const it of sec.items) html += '<li>' + it + '</li>';
                html += '</ul>';
            }
            html += '</div>';
        }
        html += '</div>';
        html += '</div>';
        return html;
    }

    function render() {
        let html = '<div class="tab-intro">这一页是存档、运行选项与更新日志。游戏内的说明与快捷入口都收在这里，' +
            '顶栏右侧的 ⚙ 也会直接跳到本页。</div>';
        html += versionLine();
        html += saveSection();
        html += runSection();
        html += guideSection();
        html += groupSection();
        html += changelogSection();
        return html;
    }

    window.TabSettings = { render };
})();
