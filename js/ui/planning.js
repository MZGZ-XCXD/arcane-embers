/* 存档对照与重建蓝图。弹窗独立于每帧刷新的标签内容。 */
(function () {
    const G = UI;
    const btn = (action, label, style = '') => '<button class="btn tiny ' + style +
        '" data-act="' + action + '">' + G.esc(label) + '</button>';

    function conflict() {
        const el = G.openModal('<h2>本地进度已变化</h2><p>另一个页面可能刚刚存档，本次没有覆盖。先导出本页进度，再刷新读取最新进度。</p>' +
            '<div class="modal-actions">' + btn('closemodal', '取消') + btn('modal|export', '导出本页进度') +
            '<button class="btn" data-reload>刷新读取最新进度</button></div>');
        el.querySelector('[data-reload]').onclick = () => location.reload();
    }

    function transfer(s, text, time) {
        if (time && !text) return G.toast('这份备份已被替换，请重新打开列表。', 'bad');
        const view = SaveEngine.preview(s, text);
        if (!view.ok) return G.toast(view.msg, 'bad');
        const oldest = view.history[2];
        const el = G.openModal('<h2>' + (time ? '恢复本地备份' : '导入前核对') + '</h2>' +
            '<div class="save-grid"><b>项目</b><b>当前进度</b><b>准备' + (time ? '恢复' : '导入') + '</b>' +
            ['时代', '累计重置', '本轮建筑', '自动重建'].map((k,i) =>
                '<span>' + k + '</span><span>' + G.esc(view.before[i]) + '</span><span>' + G.esc(view.after[i]) + '</span>').join('') + '</div>' +
            '<p>确认后会替换整份进度和设置。当前进度先存入本地备份（已用 ' + view.history.length + '/3）。' +
            (oldest ? '将替换最早的备份 ' + new Date(oldest.time).toLocaleString('zh-CN') + '。' +
              '<button class="btn tiny" data-old>查看最早备份码</button>' : '') + '</p>' +
            '<div class="hint neg" data-error></div><div class="modal-actions">' + btn('closemodal','取消') +
            '<button class="btn" data-current>导出本页进度</button><button class="btn danger" data-confirm>备份并' +
            (time ? '恢复' : '导入') + '</button></div><div data-codes></div>');
        const showCode = (label, code) => {
            const area = el.querySelector('[data-codes]');
            area.innerHTML = '<div>' + label + '</div><textarea readonly></textarea>';
            const ta = area.querySelector('textarea');
            ta.value = code;
            ta.focus();
            ta.select();
        };
        if (oldest) el.querySelector('[data-old]').onclick = () => showCode('最早备份码', SaveEngine.backupText(oldest.time));
        el.querySelector('[data-current]').onclick = () => showCode('本页进度', SaveEngine.exportSave(s));
        el.querySelector('[data-confirm]').onclick = async function () {
            this.disabled = true;
            const result = await SaveEngine.exclusive(() => {
                if (!el.isConnected) return { ok: false, msg: '已取消。' };
                return time ? SaveEngine.restoreBackup(s, time) : SaveEngine.importSave(s, text);
            });
            if (!result.ok) {
                this.disabled = !!result.conflict;
                el.querySelector('[data-error]').textContent = result.msg;
                if (!time) showCode('原来粘贴的存档码', text);
                if (result.conflict) {
                    const reload = document.createElement('button');
                    reload.className = 'btn tiny';
                    reload.textContent = '刷新读取最新进度';
                    reload.onclick = () => location.reload();
                    el.querySelector('[data-error]').append(reload);
                }
                return;
            }
            G.closeModal();
            App.applyTheme();
            App.render(true);
            G.toast(result.msg, 'gold');
        };
    }

    const B = Blueprints;
    const label = (p,i) => (i + 1) + ' · ' + p.name;
    const slots = (s,fn) => s.settings.plans.map((p,i) => p ? fn(p,i) : '').join('');
    function summary(s, p) {
        const { tech, have, total } = B.progress(s,p);
        return '科技 ' + tech + '/' + p.techs.length + '　建筑 ' + have + '/' + total;
    }
    function selected(s) {
        const o = s.settings;
        if (o.nextPlan === 'manual') return '手动建造';
        if (o.nextPlan === 'ask') return '开局再选';
        const p = o.plans[o.nextPlan] || (o.autoBlueprint && o.blueprint);
        if (!p) return '沿用自动化设置';
        return p.name + ' · ' + p.techs.length + ' 项科技，' + B.progress(s,p).total + ' 座建筑';
    }
    function next(s) {
        if (!B.unlocked(s) || !s.settings.plans.some(Boolean)) return '';
        return '<div class="settings-card plan-strip"><b>下一轮 · ' + G.esc(selected(s)) + '</b>' +
            '<div class="hint">只安排下一轮。选「开局再选」会等你调整试炼，确认后再动工。</div><div class="btn-row">' +
            slots(s,(p,i) => btn('plan|next|' + i, label(p,i),s.settings.nextPlan === i ? 'active' : '')) +
            btn('plan|next|ask','开局再选') + btn('plan|next|manual','下一轮手动') + btn('plan|next|same','沿用当前') + '</div></div>';
    }

    function banner(s, concise = false) {
        if (!B.unlocked(s)) return '';
        const o = s.settings, r = s.run, p = o.blueprint;
        if (r.holdPlan) return '<div class="settings-card plan-strip"><b>等你选好试炼再动工</b>' +
            '<div class="hint">自动建造和升级暂缓。手动盖下第一座建筑也会锁定试炼。</div><div class="btn-row">' +
            btn('tab|ascend','查看试炼') + slots(s,(x,i)=>btn('plan|start|'+i,'开始 · '+x.name,'primary')) +
            btn('plan|pause','本轮手动') + '</div></div>';
        if (r.stopBuying) return '<div class="settings-card plan-strip">' + (r.planDone ? '蓝图已完成。' : '') +
            '本轮自动建造和升级已暂停。 ' + btn('plan|resume','恢复自动采购') + '</div>';
        if (!p || !B.active(s)) return '';
        const pr = B.progress(s,p);
        const first = s.queue.items[0];
        const cap = first && QueueEngine.capBlocked(s,first);
        const status = s.paused ? '游戏已暂停' : Blessings.hasOffer(s) ? '等待轮回祝福' :
            cap ? '手动订单「' + first.name + '」需要 ' + Utils.fmtNum(QueueEngine.currentCost(s,first)[cap]) + ' ' + cap +
            '，当前上限 ' + Utils.fmtNum(s.resources[cap].cap) + '。请先扩容或取消这笔订单。' :
            s.queue.items.length ? '等待 ' + s.queue.items.length + ' 笔手动订单' : '';
        const {best,reasons} = status ? {} : B.inspect(s,true);
        const note = status || (pr.done ? '目标已达成' : best ? '下一项 · ' + best.name :
            reasons.slice(0,2).map(x=>x.message).join(' '));
        if (concise) return '<p>' + G.esc(p.name) + ' · ' + summary(s,p) + '</p><p>' + G.esc(note) + '</p>';
        const milestones = [];
        if (s.resources.魔法知识.cap >= 200) milestones.push('可以时空回响');
        if (s.techs.星辉共鸣.researched) milestones.push('可以星辰升华');
        const pct = (pr.tech + pr.have) / (p.techs.length + pr.total);
        return '<div class="settings-card plan-strip"><b>' + G.esc(p.name) + '</b>　' + summary(s,p) + G.bar(pct,'') +
            '<div class="hint">' + G.esc(note) + (milestones.length ? '　· ' + milestones.join('，') : '') + '</div><div class="btn-row">' + btn('plan|why','查看缺口') +
            btn('plan|pause','暂停采购') + btn('plan|manage','管理蓝图') + '</div></div>';
    }

    function settings(s) {
        let html = '<div id="plans" class="section-sub">重建蓝图</div>';
        if (!B.unlocked(s)) return html + '<div class="hint">购买传承「自动研习」后，可记录三套蓝图。</div>';
        const o = s.settings;
        html += '<div class="hint">记录普通科技和建筑目标。运行时优先处理你的订单，每半秒最多补一项。不会拆建筑或花传承资源。暂停采购只停自动建造和升级。</div>' + banner(s);
        o.plans.forEach((p,i)=>{
            html += '<div class="plan-slot"><b>' + (p ? G.esc(label(p,i)) : (i+1) + ' · 空栏位') +
                (p && o.planSlot === i ? '　· 已选' : '') + '</b>' +
                (p ? '<div class="hint">' + summary(s,p) + '</div>' : '') + '<div class="btn-row">' +
                (p ? btn('plan|view|'+i,'预览与修改','primary') : '') + btn('plan|capture|'+i,p ? '更新记录' : '记录当前城市') +
                (p ? btn('plan|copy|'+i,'复制到…') + btn('plan|clear|'+i,'清空此栏') : '') + '</div></div>';
        });
        html += '<div class="btn-row">' + btn('plan|stop',o.stopAfterPlan ? '完工后暂停采购 ✓' : '完工后恢复原自动化') +
            (o.autoBlueprint ? btn('plan|off','停用蓝图') : '') + '</div>';
        return html + '<div class="hint">点上方按钮切换完工安排。重置前可在「传承」选择下一轮蓝图。</div>';
    }

    function editor(s,i) {
        const p = s.settings.plans[i];
        const rows = Object.entries(p.buildings).map(([n,count])=>{
            const have = s.buildings[n].count;
            return '<label class="plan-line"><span>' + G.esc(n) + ' · 已有 ' + have +
                (have > count ? '，多出 ' + (have-count) : '') + '</span><input type="number" min="0" max="' + count +
                '" value="' + count + '" data-goal="' + G.esc(n) + '"></label>';
        });
        const el = G.openModal('<h2>第 ' + (i+1) + ' 栏 · ' + G.esc(p.name) + '</h2>' +
            '<label>方案名 <input data-name maxlength="16"></label><p>' + summary(s,p) +
            '。数量可调低，填 0 移除目标。切换只影响后续采购，多出的建筑和手动订单都会保留。</p>' +
            '<div class="plan-editor">' + rows.join('') + p.techs.map(n=>'<label class="plan-line"><span>' + G.esc(n) +
            (s.techs[n].researched ? ' · 已研究' : '') + '</span><input type="checkbox" checked data-tech="' + G.esc(n) +
            '"></label>').join('') + '</div><div class="hint neg" data-warning></div><div class="modal-actions">' +
            btn('closemodal','取消') + '<button class="btn" data-apply>保存修改</button>' +
            '<button class="btn primary" data-apply="start">保存并开始重建</button></div>');
        el.querySelector('[data-name]').value = p.name;
        for (const button of el.querySelectorAll('[data-apply]')) button.onclick = () => {
            const show = msg => el.querySelector('[data-warning]').textContent = msg;
            const buildings = {};
            for (const field of el.querySelectorAll('[data-goal]')) {
                if (!field.value || !field.checkValidity()) return show('目标请填原数量以内的非负整数。');
                if (+field.value) buildings[field.dataset.goal] = +field.value;
            }
            const techs = Array.from(el.querySelectorAll('[data-tech]:checked'), n=>n.dataset.tech);
            const need = techs.flatMap(n=>TECHS_CONFIG[n].prereq).concat(Object.keys(buildings).map(n=>BUILDINGS_CONFIG[n].tech));
            const missing = [...new Set(need.filter(n=>n && !techs.includes(n)))];
            const apply = () => {
                if (!B.put(s,i,{name:el.querySelector('[data-name]').value,techs,buildings})) return;
                if (button.dataset.apply) B.select(s,i);
                G.closeModal();
                App.render(true);
                G.toast(button.dataset.apply ? '已启用这套蓝图。' : '蓝图已保存。','gold');
            };
            if (!techs.length && !Object.keys(buildings).length) return show('至少保留一个目标。要清空请回到设置。');
            if (missing.length) G.confirmBox('蓝图缺少前置科技','下一轮可能需要手动研究「' + G.esc(missing.join('、')) + '」。仍要保存吗？',apply,'保留这份方案');
            else apply();
        };
    }

    function act(s, key, value) {
        if (!B.unlocked(s)) return;
        const i = +value, o = s.settings, p = o.plans[i];
        const confirm = (title, note, fn) => G.confirmBox(title,note,()=>{fn(); App.render(true);},'确认');
        switch (key) {
            case 'capture': {
                const record = () => {
                    const result = B.capture(s,i);
                    G.toast(result.msg,result.ok ? 'gold' : 'bad');
                };
                if (p) confirm('更新这一栏？','用当前城市的科技和建筑替换「' + G.esc(p.name) + '」。',record);
                else record();
                break;
            }
            case 'copy':
                G.openModal('<h2>复制「' + G.esc(p.name) + '」到</h2><div class="btn-row">' +
                    o.plans.map((x,j)=>i===j?'':btn('plan|paste'+i+'|'+j,x ? label(x,j) : (j+1)+' · 空栏位')).join('') +
                    btn('closemodal','取消') + '</div>');
                break;
            case 'paste0': case 'paste1': case 'paste2': {
                const source = o.plans[+key.slice(-1)];
                confirm('复制到第 ' + (i+1) + ' 栏？',p ? '将替换「' + G.esc(p.name) + '」。' : '另存一份，之后可以分别修改。',
                    ()=>B.put(s,i,{...source,name:source.name+' 副本'}));
                break;
            }
            case 'clear': confirm('清空这一栏？','只删除「' + G.esc(p.name) + '」，已有建筑和科技不受影响。',()=>B.put(s,i,null)); break;
            case 'next': o.nextPlan = Number.isInteger(i) ? i : value; break;
            case 'start': B.select(s,i); break;
            case 'view': editor(s,i); break;
            case 'pause': s.run.holdPlan = false; s.run.stopBuying = true; break;
            case 'resume': s.run.stopBuying = false; break;
            case 'off': o.autoBlueprint = false; break;
            case 'stop': o.stopAfterPlan = !o.stopAfterPlan; break;
            case 'manage':
                App.activeTab = 'settings';
                App.render(true);
                document.getElementById('plans')?.scrollIntoView({block:'center'});
                break;
            case 'why':
                G.openModal('<h2>重建进度</h2>' + banner(s,true) + B.inspect(s,true).reasons.map(x =>
                    '<p>' + G.esc(x.message) + (x.count>1?'（影响 '+x.count+' 项）':'')+'</p>').join('') +
                    '<div class="modal-actions">' + btn('closemodal','返回') + '</div>');
                break;
        }
    }

    window.Planning = { settings, next, selected, act, banner, transfer, conflict };
})();
