/* node tools/measure-progression.js [本地游戏目录]
   只在内存运行一条预先选定的路线。D 为操作间隔秒数，SEED 为随机种子。
   默认 0.1 秒结算。每条指令至少等待一次操作间隔，已有订单另计材料等待。
   只验证路线可行性和相对时长，不能代替玩家实测。 */
const fs = require('fs'),
    vm = require('vm');
const root = require('path').resolve(process.argv[2] || process.env.GAME || process.cwd()) + '/';
global.window = global;
let storage = {};
global.localStorage = { setItem: (k, v) => (storage[k] = v), getItem: (k) => storage[k] ?? null };
let seed = +(process.env.SEED || 42);
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
for (const [, f] of fs.readFileSync(root + 'index.html', 'utf8').matchAll(/src="(js\/(?:config|engine)\/[^?"]+)/g))
    vm.runInThisContext(fs.readFileSync(root + f, 'utf8'), { filename: f });
initState();
global.s = GameState;
global.P = ProductionEngine;
global.A = Actions;
P.updatePrices(s);
P.computeProductionAndCaps(s);

const env = process.env,
    step = +(env.DT || 0.1),
    delay = +(env.D || 2);
if (!(step > 0 && step <= 0.5 && delay >= 0.1 && isFinite(delay))) throw Error('请检查步长 DT 与指令间隔 D');
const now = () => s.stats.playSeconds;
let clicks = 0,
    tick = 0,
    autot = 0,
    last = 0,
    round = 0;
const log = (...a) => console.log(Math.round(now()), ...a);
function advance(t) {
    let stop = now() + t;
    while (now() < stop - 1e-6) {
        if (now() > 250000) throw Error('time limit');
        let dt = Math.min(step, stop - now());
        GameLoop.advance(dt);
        tick += dt;
        autot += dt;
        if (tick >= 0.99999) {
            tick = 0;
            AchievementEngine.check(s);
            s.stats.maxChallengeStars = Math.max(s.stats.maxChallengeStars, A.activeStars(s));
            s.stats.peakKnowledge = Math.max(s.stats.peakKnowledge, s.resources.魔法知识.cap);
            s.stats.peakPopulation = Math.max(s.stats.peakPopulation, s.localResources.population.capacity);
        }
        if (autot >= 0.49999) {
            autot = 0;
            A.autoBuildStep(s);
            A.autoUpgradeStep(s);
            A.autoExpeditionStep(s);
        }
        if (!env.IDLE && s.pendingEvent) {
            let e = EventEngine.current(s);
            if (e)
                for (let i = e.choices.length - 1; i >= 0; i--) {
                    if (EventEngine.resolve(s, i)?.ok !== false) break;
                }
        }
    }
}
const balance = () => ['奥术遗物', '星辉', '原初之核', '归墟之烬'].map((n) => s.resources[n].amount);
function info(label = '') {
    log(
        label,
        '轮时',
        Math.round(now() - round),
        '操作',
        clicks,
        '人口',
        +s.localResources.population.capacity.toFixed(1),
        '知识',
        Math.floor(s.resources.魔法知识.cap),
        '遗',
        A.relicGain(s),
        '余额',
        balance().join('/'),
        '科技',
        Object.values(s.techs).filter((t) => t.researched).length,
    );
}
function dump() {
    const fmt = (o) =>
        Object.entries(o)
            .map(([k, v]) => k + v)
            .join(' ');
    console.log(
        fmt(
            Object.fromEntries(
                Object.entries(s.buildings)
                    .filter((x) => x[1].count)
                    .map(([n, b]) => [n, b.count]),
            ),
        ),
    );
    console.log(
        Object.entries(s.resources)
            .filter(([k, r]) => r.amount + r.production > 0)
            .map(([k, r]) => k + Math.floor(r.amount) + '/' + Math.floor(r.cap) + '+' + r.production.toFixed(2))
            .join(' '),
    );
}
function pause() {
    clicks++;
    advance(delay);
}
function wait() {
    let t = now();
    while (s.queue.items.length) {
        let it = s.queue.items[0],
            block = QueueEngine.capBlocked(s, it);
        if (block || now() - t > Math.max(300, +(env.MAX || 6000))) {
            info('卡住 ' + it.name + ' ' + block);
            console.log(QueueEngine.currentCost(s, it));
            dump();
            throw Error('stuck');
        }
        advance(Math.max(0.1, Math.min(step, 1)));
    }
}
function go(str) {
    for (let item of str.trim().split(/\s+/)) {
        if (!item) continue;
        let [, n, size] = item.match(/^([^0-9]+)(\d*)$/);
        size = +size || 1;
        let t = now();
        if (n == '!') {
            info();
            continue;
        }
        if (n == '?') {
            dump();
            continue;
        }
        if (n == '等') {
            advance(size);
            continue;
        }
        if (n[0] == '+') {
            for (let i = 0; i < size; i++) {
                let r = A.buyPermanent(s, n.slice(1));
                if (!r.ok && n === '+星轨计算') break;
                if (!r.ok) throw Error(n + ' ' + r.msg);
                pause();
            }
            continue;
        }
        if (n[0] == '@') {
            let r = A.prestige(s, n.slice(1));
            if (!r.ok) throw Error(r.msg);
            info(r.msg);
            round = now();
            pause();
            continue;
        }
        if (n[0] == '#') {
            let r = A.toggleChallenge(s, n.slice(1));
            if (!r.ok) throw Error(n);
            pause();
            continue;
        }
        if (n == '祝福') {
            let pick = [
                '灰烬之种',
                '轮回刻度',
                '石匠誓言',
                '民心所向',
                '拾荒者的火种',
                '时间之隙',
                '丰饶之壤',
                '静默工坊',
                ...s.run.offers,
            ].find((x) => s.run.offers.includes(x));
            if (!Blessings.take(s, pick).ok) throw Error('blessings');
            if (env.V) log(pick);
            pause();
            continue;
        }
        if (n[0] == '~') {
            if (!Plots.claim(s, n.slice(1)).ok) throw Error(n);
            pause();
            continue;
        }
        if (s.techs[n] && s.techs[n].researched && (!s.buildings[n] || !s.buildings[n].unlocked)) continue;
        while (size > 0) {
            let a = size >= 10 ? 10 : size >= 5 ? 5 : 1;
            let r =
                s.techs[n] && !s.techs[n].researched
                    ? A.research(s, n)
                    : s.upgrades[n]
                      ? A.buyUpgrade(s, n)
                      : A.buyBuilding(s, n, a);
            if (!r.ok) throw Error(item + ':' + r.msg);
            pause();
            wait();
            size -= a;
        }
        if (env.V || now() - t > 100 || n === '召唤法阵' || n === '永寂仪式')
            log(item, '耗时', +(now() - t).toFixed(1));
    }
}
const open = '拾荒 拾荒棚 搭建帐篷 伐木技术 帐篷 伐木场 采石技术 采石场';
const start =
    open +
    ' 伐木场 帐篷 伐木场 帐篷 采石场 伐木场 基础储存 帐篷 伐木场 采石场 制炭技术 帐篷 炭窑 魔力感知 魔力井 抄写术 帐篷 帐篷 帐篷 藏书阁5';

const early =
    open +
    ' 帐篷5 伐木场5 基础储存 制炭技术 炭窑 魔力感知 魔力井 抄写术 藏书阁5 ! 帐篷5 伐木场5 采石场5 石斧 火种保存 魔力井5 农耕术 初级建筑 木屋5 采矿学 铁矿场5 炭窑 冶炼术 冶炼坊5 铁制工具 压缩堆放 采石场5 木栅仓库5 石造建筑 石砌地窖5 石砌宅邸5 魔晶勘探 魔晶矿场5 符文学 符文作坊5 咒法学 咒法学院5 目录学 大图书馆5 符文典籍 天文学 观星台5 储存符文 魔法保险库5 魔网学 魔网节点5 !';
const extra = '铸币学 金矿5 召唤法阵 城防 石砌城墙5 !';
const tower =
    '采石场5 伐木场5 铁矿场5 冶炼坊5 魔晶矿场5 符文作坊5 木屋5 石砌宅邸5 预言台5 秘银冶炼 秘银熔炉5 塔居建造 法师塔居所5 元素契约 火之祭坛5 元素熔炼 元素熔炉核心5 符文作坊5 奥术合金 奥术合金炉5 星尘学说 陨星采集阵5 星辰锻造 大图书馆5 观星台5 浮空石 空间魔法 空间裂隙仓库5 ! 星辉共鸣 !';
const late =
    '星辰塔5 以太理论 以太萃取塔5 秘法实验 秘法实验室5 时间魔法 时之沙漏5 星界航行 星界居所5 贤者之石 贤者之石祭坛5 贤者穹顶5 精益建造 流水作业 世界树 世界树幼枝5 星界工程 虚空撕裂 !';
const end =
    '原初观测 星渊采掘 星渊采掘场5 星穹回廊 相位工学 相位熔炉5 意识投影 万相矩阵 万相矩阵5 归墟之门 归墟之门5 湮灭法则 湮灭工坊5 逆向创世 永寂工程 永寂仪式 !';

const first = '@star +空间折叠3 +星辉灌注 +星轨计算 祝福';
const foundation = early
    .replace('采石场5 石斧', '采石场10 石斧')
    .replace('木屋5', '木屋5 帐篷5')
    .replace('冶炼术 冶炼坊5', '冶炼术 冶炼坊5 炭窑5')
    .replace('采石场5 木栅仓库5', '采石场10 木栅仓库5')
    .replace('铁制工具', '铁制工具 采石场扩建 采石场扩建 伐木工坊扩建 矿井加固');
const tower2 = tower
    .replace('采石场5 伐木场5', '伐木场5 大型矿脉枢纽5')
    .replace('大型矿脉枢纽5', '矿物学 大型矿脉枢纽5')
    .replace('火之祭坛5', '火之祭坛5 炭窑5')
    .replace('陨星采集阵5', '星尘研磨坊5');
const core = late
    .replace('星辰塔5', '星辰塔5 奥术合金炉5 陨星采集阵5')
    .replace('时间魔法', '时间魔法 以太萃取塔5');

const ups = [
    '原初之力1',
    '轮回加速3',
    '无尽知识1',
    '完美效率1',
    '轮回加速5',
    '原初之力3',
    '烬火之约1',
    '丰饶仪式10',
    '民望之赐8',
    '精算式建造8',
    '智慧符文9',
    '遗物共鸣8',
    '学识共鸣8',
    '星辉灌注4',
    '星界庇护2',
    '时间折叠2',
    '永恒律动1',
    '星轨计算2',
    '空间折叠4',
    '灵魂共鸣2',
    '时间折叠4',
    '星辉灌注6',
    '星轨计算4',
    '星界庇护4',
    '永恒律动3',
    '文明薪火3',
    '星辉灌注8',
    '灵魂共鸣5',
    '归墟预演3',
    '时间折叠5',
    '空间折叠6',
    '星界庇护6',
    '永恒律动4',
    '星轨计算6',
    '星辉灌注10',
    '灵魂共鸣6',
    '民望之赐10',
    '丰饶仪式13',
    '遗物共鸣10',
    '智慧符文10',
    '丰饶仪式15',
];
function buy() {
    let skip = {};
    for (let item of ups) {
        let [, n, c] = item.match(/^(\D+)(\d+)$/),
            tree = PERMANENT_CONFIG[n].tree;
        if (skip[tree] || !A.permVisible(s, n)) continue;
        while (s.permanent[n].level < +c) {
            let price = A.permanentCost(s, n);
            if (
                s.resources[price.res].amount - price.amount <
                (tree == 'relic' ? 3400 : tree == 'star' ? Math.floor(balance()[1] * 0.32) : 0)
            ) {
                skip[tree] = true;
                break;
            }
            go('+' + n);
        }
    }
}
const easy = early
    .replace('大图书馆5', '大图书馆')
    .replace('观星台5', '观星台')
    .replace('木栅仓库5', '')
    .replace('木屋5', '木屋5 帐篷5')
    .replace('魔法保险库5', '魔法保险库');
const mid = tower2
    .replace('预言台5', '')
    .replace('大图书馆5 观星台5', '大图书馆 观星台')
    .replace('木屋5 石砌宅邸5', '');
function run() {
    const num = s.stats.resets.core;
    let speedy = num >= 3;
    go(speedy ? easy : foundation.replace('大图书馆5', '大图书馆').replace('观星台5', '观星台'));
    if (!speedy) go(mid.replace('大图书馆 观星台', '大图书馆5 观星台5'));
    else go(mid);
    go(core.replace('星界居所5', '星界居所').replace('精益建造 流水作业', '精益建造'));
}

go(start + ' ! @relic 祝福 +文明火种 +学识共鸣 +疾速施工 +民望之赐 #饥荒之年 #灰烬余烬 ' + start + ' ! @relic');
for (let i = 3; i <= 90; i++) {
    go('祝福');
    let [r] = balance();
    const buy = [
        '疾速施工4',
        '学识共鸣3',
        '民望之赐3',
        '丰饶仪式4',
        '时之匙1',
        '遗物共鸣4',
        '疾速施工6',
        '学识共鸣5',
        '遗物共鸣6',
        '民望之赐6',
        '丰饶仪式8',
        '精算式建造6',
        '智慧符文7',
        '时之匙3',
        '学识共鸣7',
        '遗物共鸣7',
    ];
    for (let t of buy) {
        let [, n, c] = t.match(/^(\D+)(\d+)$/);
        while (s.permanent[n].level < +c && A.permanentCost(s, n).amount <= balance()[0] - Math.min(200, r / 3)) {
            go('+' + n);
        }
    }
    for (let ch of ['饥荒之年', '灰烬余烬', '知识封锁', '孤独的学徒', ...(i > 20 ? ['赤色虚空'] : [])]) {
        if (!s.challenges[ch].active) go('#' + ch);
    }

    go(open + ' 帐篷5 伐木场5 基础储存 制炭技术 炭窑 魔力感知 抄写术 藏书阁');
    while (!A.resetAvailability(s).relic) go('藏书阁');
    if (!A.resetAvailability(s).relic) throw Error('relic');
    go('@relic');
    if (balance()[0] >= 4000 && s.permanent.学识共鸣.level >= 7) break;
}
go('祝福');
for (let [n, ch] of Object.entries(s.challenges)) if (ch.active) go('#' + n);

info('储备');
go(early + ' ' + extra + ' ' + tower);
info('首次星辰升华');
go(first + ' ' + foundation + ' ' + tower2 + ' ' + core);
info('首次原初归寂');
for (let i = 0; i < 45; i++) {
    go('@core');
    buy();
    go('祝福');
    run();
    if (balance()[2] >= 48) break;
}
go(end.split(' 永寂仪式')[0]);
function table() {
    log(
        '祭坛',
        s.buildings.永寂祭坛.count,
        '归墟之烬',
        A.ashGain(s),
        '原初之核',
        A.coreGain(s) * 2,
        '星辉',
        A.starGain(s) * 2,
        '遗物',
        A.relicGain(s) * 10,
        '余额',
        balance(),
    );
}
function shop(list, keep = 0) {
    for (let n of list.split(' ')) {
        if (!A.permVisible(s, n)) continue;
        while (s.permanent[n].level < PERMANENT_CONFIG[n].max) {
            let p = A.permanentCost(s, n);
            if (s.resources[p.res].amount < p.amount + keep) break;
            go('+' + n);
        }
    }
}
const all = Object.keys(PERMANENT_CONFIG);
const remaining = () => all.filter((n) => s.permanent[n].level < PERMANENT_CONFIG[n].max);
go('永寂仪式');
table();
go('永寂祭坛10');
table();
go('永寂祭坛10');
table();
go('永寂祭坛10');
table();
go('永寂祭坛10');
table();
shop('归墟预演');
table();
go('@ash 祝福');
for (let i = 1; i <= 12; i++) {
    info('归墟次数' + s.stats.resets.ash);
    shop('烬火余温 万象时钟 轮回加速 原初之力 完美效率 因果抹除 星辉灌注 星界庇护 永恒律动 灵魂共鸣');
    shop('烬火之约', 135);
    run();
    go('领地开拓 ' + extra);
    if (s.settings.autoBuild) {
        s.settings.autoBuild = false;
        pause();
        s.settings.autoUpgrade = false;
        pause();
        s.settings.autoExpedition = false;
        pause();
    }
    shop(all.filter((n) => ['relic', 'ash'].includes(PERMANENT_CONFIG[n].tree)).join(' '));
    shop(all.filter((n) => PERMANENT_CONFIG[n].tree == 'star').join(' '), 2500);
    shop(all.filter((n) => PERMANENT_CONFIG[n].tree == 'core').join(' '), 125);
    console.log(remaining());
    if (balance()[1] >= 15000) shop(all.join(' '));
    if (!remaining().length) {
        info('满传承');
        break;
    }
    while (balance()[2] < 48) {
        go('@core 祝福');
        run();
    }
    go(end + ' 永寂祭坛10 永寂祭坛10 永寂祭坛10 永寂祭坛10');
    table();
    go('@ash 祝福');
}
console.log(s.stats.resets, s.stats.events, s.stats.totalBuildingBuilt, remaining());
