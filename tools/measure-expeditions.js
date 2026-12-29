/* node tools/measure-expeditions.js  在隔离的内存城池中抽样，固定军力与仓容。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const storage = new Map();
global.window = global;
global.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
};
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
for (const [, file] of html.matchAll(/src="(js\/(?:config|engine)\/[^"?]+)/g)) {
    vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), { filename: file });
}
const s = GameState;
const compute = () => ProductionEngine.computeProductionAndCaps(s);
function reset() {
    storage.clear();
    initState();
    SaveEngine.load(s);
    compute();
}

const E = ExpeditionEngine,
    island = ISLAND_ROUTES.island;
console.log('状态 军力 路线 天数 成功率% 日合金 日符文 日净耗粮 百日秘宝');

const fmt = (n) => n.toFixed(3);
let seed = 678;
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
for (const bonus of [false, true]) {
    for (const power of [540, 720, 900, 1800]) {
        for (const key of ['', 'lab', 'garden']) {
            reset();
            if (bonus)
                for (const m of ['noLoss', 'mastery', 'fastTravel']) Heroes.recruit(s, Heroes.heroWithMech(m).id);
            s.expedition.mastery[island] = 10;
            const region = E.findRegion(island, key);
            const N = 1000,
                t = E.durationOf(s, region);
            let wins = 0,
                alloy = 0,
                runes = 0,
                food = 0,
                art = 0;
            for (const k of Object.keys(s.resources)) Object.assign(s.resources[k], { amount: 1e7, cap: 1e9 });
            s.localResources.power.amount = power;
            const expected = E.successChance(s, region);
            for (let i = 0; i < N; i++) {
                const q = E.start(s, island, key);
                assert.ok(q.ok);
                s.gameDays = q.party.endDay;
                const r = E.finish(s, q.party);
                wins += +r.success;
                art += Number(!!r.artifact);
                alloy += r.received.奥术合金;
                runes += r.received.符文;
                food += region.cost.食物 - (r.received.食物 || 0);
                assert.ok((r.loot.食物 || 0) <= 720);
            }
            assert.ok(Math.abs(wins / N - expected) < 0.065);
            console.log(
                [
                    bonus ? '加成' : '基础',
                    power,
                    region.label || '普通探索',
                    t,
                    fmt(wins / 10),
                    fmt(alloy / t / N),
                    fmt(runes / t / N),
                    fmt(food / t / N),
                    fmt((art * 100) / t / N),
                ].join(' '),
            );
        }
    }
}
reset();
s.stats.resets.ash = 1;
s.expedition.mastery[island] = 1;
for (const k of Object.keys(s.resources)) Object.assign(s.resources[k], { amount: 1e8, cap: 1e9 });
s.localResources.power.amount = 900;
let gold = 0,
    four = 0,
    days = 0,
    spent = 0;
for (let i = 0; i < 1000; i++) {
    assert.ok(E.beginLetters(s));
    const l = s.expedition.letters;
    const t = s.gameDays;
    for (const k of ['lab', 'garden'])
        while (l[k] < 2) {
            const q = E.start(s, island, k, true);
            assert.ok(q.ok);
            s.gameDays = q.party.endDay;
            E.finish(s, q.party);
        }
    assert.ok(!l.active && l.trips <= 4 && l.spent <= 4800);
    if (l.trips === 2) gold++;
    if (l.trips === 4) four++;
    days += s.gameDays - t;
    spent += l.spent;
}
console.log({ gold, four, avg: days / 1000, food: spent / 1000 });
