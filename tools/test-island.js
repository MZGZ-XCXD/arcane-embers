/* 运行 node tools/test-island.js。独立内存存档，不接触浏览器或本机玩家数据。 */
const test = require('node:test');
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
const place = (name, count) => Object.assign(s.buildings[name], { count, active: count });
const tech = (...names) =>
    names.forEach((n) => {
        s.techs[n].researched = true;
    });
function reset() {
    storage.clear();
    initState();
    SaveEngine.load(s);
    compute();
}

const B = Blueprints,
    E = ExpeditionEngine,
    island = ISLAND_ROUTES.island;
const copy = () => JSON.parse(JSON.stringify(s));
function study() {
    reset();
    s.permanent.自动研习.level = 1;
    s.permanent.自动符文.level = 1;
    tech('拾荒', '搭建帐篷', '伐木技术', '采石技术');
    place('帐篷', 3);
    place('拾荒棚', 1);
    place('藏书阁', 5);
    compute();
    assert.ok(B.capture(s).ok);
    s.settings.autoBlueprint = true;
}

test('旧档迁移一次，防止自动代付，三栏独立，坏栏单独停用', () => {
    study();
    const data = copy();
    data.version = 10;
    delete data.settings.plans;
    data.settings.blueprint.techs.push('永寂仪式');
    SaveEngine.applyData(s, data);
    assert.equal(s.settings.plans[0], s.settings.blueprint);
    assert.ok(!s.settings.blueprint.techs.includes('永寂仪式'));
    assert.ok(s.settings.autoBlueprint);
    assert.equal(s.settings.plans[1], null);
    assert.ok(B.put(s, 1, { ...s.settings.blueprint, name: '<第二栏>' }));
    s.settings.plans[1].buildings.帐篷 = 1;
    assert.equal(s.settings.blueprint.buildings.帐篷, 3);
    s.settings.plans[2] = { techs: 23 };
    B.select(s, 1);
    SaveEngine.applyData(s, copy());
    SaveEngine.applyData(s, copy());
    assert.equal(s.settings.plans[2], null);
    assert.equal(s.settings.blueprint.name, '<第二栏>');
    assert.equal(s.buildings.帐篷.count, 3);
    assert.ok(B.progress(s, s.settings.blueprint).done);
});

test('开局再选在后台和读档时仍等试炼，手动订单优先，开建才锁定', () => {
    study();
    s.settings.nextPlan = 'ask';
    assert.ok(Actions.prestige(s, 'relic').ok);
    Blessings.skip(s);
    SaveEngine.applyData(s, copy());
    for (let i = 0; i < 260; i++) {
        GameLoop.advance(0.5);
        Actions.autoBuildStep(s);
        Actions.autoUpgradeStep(s);
    }
    assert.equal(s.buildings.拾荒棚.count, 0);
    assert.ok(Actions.toggleChallenge(s, '孤独的学徒').ok);
    B.select(s, 0);
    s.queue.items.push({});
    Actions.autoBuildStep(s);
    assert.ok(!s.techs.拾荒.researched);
    s.queue.items.pop();
    for (let i = 0; i < 10; i++) Actions.autoBuildStep(s);
    assert.equal(s.buildings.拾荒棚.count, 1);
    assert.ok(!Actions.toggleChallenge(s, '孤独的学徒').ok);
});

test('石斧按真实报价、净产量及流速计算，区分上限与断供', () => {
    study();
    assert.ok(B.put(s, 0, { techs: ['石斧'], buildings: {} }));
    for (const [k, amount, production] of [
        ['木材', 30, 4],
        ['石料', 40, 1],
        ['魔法知识', 25, 0],
    ]) {
        Object.assign(s.resources[k], { amount, production, cap: 1000 });
    }
    const reason = () => B.inspect(s, true).reasons[0].message;
    assert.match(reason(), /30 秒/);
    s.speed = 1.5;
    assert.match(reason(), /20 秒/);
    s.resources.石料.production = 0;
    assert.match(reason(), /净产量/);
    s.resources.石料.cap = 50;
    assert.match(reason(), /上限/);
    assert.equal(s.queue.items.length, 0);
});

test('完工只提醒一次，保留采购偏好，下轮可以继续重建', () => {
    study();
    s.settings.autoUpgrade = false;
    s.settings.stopAfterPlan = true;
    Actions.autoBuildStep(s);
    assert.ok(s.run.planDone && s.run.stopBuying);
    SaveEngine.applyData(s, copy());
    for (let i = 0; i < 10; i++) Actions.autoBuildStep(s);
    assert.equal(s.eventLogs.filter((x) => x.text.includes('已完成')).length, 1);
    assert.equal(s.settings.autoUpgrade, false);
    assert.equal(B.active(s), false);
    s.settings.nextPlan = 0;
    Actions.prestige(s, 'relic');
    assert.equal(B.active(s), true);
    assert.equal(!!s.run.stopBuying, false);
});

function supplies(power = 900) {
    s.localResources.power.amount = power;
    for (const k of ['食物', '魔力', '铁锭']) Object.assign(s.resources[k], { amount: 1e6, cap: 2e6 });
}
function expedition() {
    reset();
    supplies();
    s.stats.resets.ash = 1;
    s.expedition.mastery[island] = 1;
}
function end(p, roll) {
    s.gameDays = p.endDay;
    const rand = Math.random;
    Math.random = () => roll;
    try {
        return E.finish(s, p);
    } finally {
        Math.random = rand;
    }
}
test('首通仍给技师；旧队伍正常结算，分支共享地图记录，返程低军力及仓满回执', () => {
    reset();
    supplies();
    assert.equal(E.start(s, island, 'lab').ok, false);
    assert.equal(E.start(s, island, 'unknown').ok, false);
    const p = E.start(s, island).party;
    delete p.route;
    assert.equal(E.finish(s, p), null);
    assert.equal(end(p, 0).hero, '浮空技师');
    assert.ok(E.unlocked(s));
    supplies(432);
    assert.equal(E.start(s, island, 'lab').ok, false);
    supplies();
    const q = E.start(s, island, 'lab').party;
    assert.equal(q.duration, 20);
    s.localResources.power.amount = 0;
    Object.assign(s.resources.秘银, { amount: 90, cap: 100 });
    const receipt = end(q, 0);
    assert.equal(receipt.success, false);
    assert.equal(receipt.received.秘银, 10);
    assert.equal(receipt.overflow.秘银, 5);
    assert.equal(E.finish(s, q), null);
    assert.equal(s.stats.expeditions, 2);
});
test('两封回信两次成功获得金印；跨轮保留称号，不自动接取', () => {
    expedition();
    assert.ok(E.beginLetters(s));
    for (const k of ['lab', 'garden']) {
        supplies();
        const q = E.start(s, island, k, true).party;
        assert.ok(q);
        assert.equal(end(q, 0).success, true);
    }
    assert.equal(s.expedition.letters.spent, 2400);
    assert.equal(s.stats.letterBest, 2);
    assert.equal(s.expedition.letters.active, false);
    Actions.performReset(s, { type: 'relic' });
    assert.equal(s.stats.letterBest, 2);
    assert.ok(!s.expedition.letters?.active);
    assert.ok(!E.beginLetters(s));
});
test('双队预算共享，读档不重发；四趟失败保底，温室回粮不抵预算', () => {
    expedition();
    Heroes.recruit(s, Heroes.heroWithMech('secondParty').id);
    assert.ok(E.beginLetters(s));
    for (let i = 0; i < 2; i++) {
        supplies();
        assert.ok(E.start(s, island, 'lab', true).ok);
        assert.ok(!E.start(s, island, 'lab', true).ok);
        assert.ok(E.start(s, island, 'garden', true).ok);
        SaveEngine.applyData(s, copy());
        supplies();
        for (const p of s.expedition.active.slice().reverse()) assert.equal(end(p, 0.999).success, false);
    }
    assert.equal(s.stats.expeditions, 4);
    assert.equal(s.expedition.letters.spent, 4800);
    assert.equal(s.stats.letterBest, 4);
});
test('挑战队限定军力，放弃后旧队不能计入新委托', () => {
    expedition();
    assert.ok(E.beginLetters(s));
    supplies(540);
    assert.equal(E.start(s, island, 'lab', true).ok, false);
    supplies();
    const q = E.start(s, island, 'lab', true).party;
    s.expedition.letters.active = false;
    assert.ok(E.beginLetters(s));
    end(q, 0);
    assert.equal(s.expedition.letters.spent, 0);
    assert.equal(s.expedition.letters.lab, 0);
    const q2 = E.start(s, island, 'garden', true).party;
    supplies(0);
    end(q2, 0);
    assert.equal(s.expedition.letters.garden, 0);
});
test('断网重开只返回已有远征，奖励只领一次', () => {
    expedition();
    E.start(s, island, 'garden');
    SaveEngine.applyOffline(s, 120);
    assert.equal(s.stats.expeditions, 1);
    assert.equal(E.activeCount(s), 0);
    SaveEngine.applyOffline(s, 120);
    assert.equal(s.stats.expeditions, 1);
});

test('模拟旧版满传承档导入，恢复后能再次载入，传承总级数不变', () => {
    reset();
    const data = copy();
    data.version = 9;
    delete data.settings.plans;
    const names = Object.keys(PERMANENT_CONFIG);
    for (const n of names) data.permanent[n].level = PERMANENT_CONFIG[n].max;
    assert.ok(SaveEngine.importSave(s, JSON.stringify(data)).ok);
    assert.ok(SaveEngine.load(s));
    const count = () => names.reduce((sum, n) => sum + s.permanent[n].level, 0);
    assert.equal(
        count(),
        names.reduce((sum, n) => sum + PERMANENT_CONFIG[n].max, 0),
    );
    assert.ok(SaveEngine.restoreBackup(s, SaveEngine.backups()[0].time).ok);
    assert.equal(count(), 0);
    assert.ok(SaveEngine.restoreBackup(s, SaveEngine.backups()[0].time).ok);
    assert.ok(count() > 0);
});

test('自动远征优先选路，胜算过低时等待或改走普通路线，不挪用委托预算', () => {
    expedition();
    s.permanent.自动远征.level = 1;
    compute();
    supplies(720);
    E.beginLetters(s);
    s.settings.islandAuto = 'lab';
    assert.equal(Actions.autoExpeditionStep(s), null);
    s.settings.islandFallback = true;
    assert.ok(Actions.autoExpeditionStep(s).ok);
    const p = s.expedition.active[0];
    assert.equal(p.route, '');
    s.settings.islandAuto = 'garden';
    supplies();
    end(p, 0.8);
    supplies();
    assert.ok(Actions.autoExpeditionStep(s).ok);
    assert.equal(s.expedition.active[0].route, 'garden');
    assert.equal(s.expedition.letters.spent, 0);
});

test('引路人保留失败材料，但温室叠加奖励后也不会返还全部食物', () => {
    expedition();
    Heroes.recruit(s, Heroes.heroWithMech('noLoss').id);
    const p = E.start(s, island, 'garden').party;
    const get = EffectsManager.additive;
    EffectsManager.additive = (s, k) => (k === 'expeditionReward' ? 5 : get.call(EffectsManager, s, k));
    try {
        const r = end(p, 0.999);
        assert.equal(r.success, false);
        assert.equal(r.loot.食物, 720);
        assert.equal(s.resources.食物.amount, 1e6 - 180);
    } finally {
        EffectsManager.additive = get;
    }
});
