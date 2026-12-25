/* 运行 node tools/test-progression.js。独立内存存档，不接触浏览器或本机玩家数据。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const storage = new Map();
global.window = global;
global.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
};
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
for (const [, file] of html.matchAll(/src="(js\/(?:config|engine)\/[^"?]+)/g)) {
    vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), { filename: file });
}
const s = GameState;
const compute = () => ProductionEngine.computeProductionAndCaps(s);
const place = (name, count) => Object.assign(s.buildings[name], { count, active: count });
const tech = (...names) => names.forEach(n => { s.techs[n].researched = true; });
function reset() {
    storage.clear();
    initState();
    compute();
}
function discounted() {
    s.permanent.疾速施工.level = 6;
    s.permanent.时间折叠.level = 5;
    compute();
    assert.equal(QueueEngine.discount(s), 0.6);
}
test('永寂仪式使用统一报价，实付核数保留在本轮收益中', () => {
    let last = 0;
    for (const amount of [47, 48, 119, 120, 121]) {
        reset();
        tech('永寂工程');
        discounted();
        s.resources.原初之核.amount = amount;
        s.resources.魔法知识.amount = 2e7;
        s.resources.贤者之石.amount = 800;
        assert.equal(Actions.research(s, '永寂仪式').ok, true);
        if (amount === 47) {
            assert.equal(s.queue.items.length, 1);
            assert.equal(QueueEngine.currentCost(s, s.queue.items[0]).原初之核, 48);
            s.resources.原初之核.amount++;
            s.resources.魔法知识.amount = 8e6;
            s.resources.贤者之石.amount = 320;
            QueueEngine.tick(s);
        }
        assert.equal(s.techs.永寂仪式.researched, true);
        assert.equal(s.resources.原初之核.amount, Math.max(0, amount - 48));
        assert.equal(s.run.ritualPaid, 48);
        assert.ok(Actions.ashGain(s) >= last);
        last = Actions.ashGain(s);
        Actions.prestige(s, 'ash');
        assert.equal(s.run.ritualPaid || 0, 0);
    }
});
test('最大批量、标价、自动购买和即时升级均按折后价格扣款', () => {
    reset();
    tech('搭建帐篷', '石斧');
    discounted();
    s.resources.木材.amount = 4;
    assert.equal(s.buildings.帐篷.price.木材, 2);
    assert.equal(Actions.buyBuilding(s, '帐篷', 'max').built, 2);
    assert.equal(s.resources.木材.amount, 0);
    s.permanent.自动符文.level = 1;
    compute();
    s.resources.木材.amount = 3;
    assert.ok(Actions.autoBuildStep(s).ok);
    assert.equal(s.buildings.帐篷.count, 3);
    s.resources.木材.amount = 480;
    s.resources.魔法知识.amount = 48;
    assert.ok(Actions.buyUpgrade(s, '伐木工坊扩建').ok);
    assert.equal(s.upgrades.伐木工坊扩建.level, 1);
    assert.equal(s.resources.木材.amount, 0);
});
test('升级红点按各项上限消失，未解锁和材料不足的项目不计入', () => {
    reset();
    const file = 'js/ui/tab-research.js';
    vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), { filename: file });
    const count = TabResearch.readyUpgradeCount;
    for (const r of Object.values(s.resources)) r.amount = r.baseCap = 1e16;
    assert.equal(count(), 0);
    for (const name of UPGRADES_ORDER) {
        const cfg = UPGRADES_CONFIG[name];
        tech(cfg.tech);
        s.upgrades[name].level = cfg.cap;
    }
    compute();
    assert.equal(count(), 0);
    const names = ['伐木工坊扩建', '时流校准', '遗物打捞'];
    for (const name of names) s.upgrades[name].level--;
    assert.equal(count(), 3);
    const wood = ProductionEngine.upgradePrice(s, names[0]).木材;
    s.resources.木材.amount = wood - 1;
    assert.equal(count(), 2);
    s.resources.木材.amount = wood;
    assert.equal(count(), 3);
    for (const [i, name] of names.entries()) {
        assert.ok(Actions.buyUpgrade(s, name).ok);
        assert.equal(s.upgrades[name].level, UPGRADES_CONFIG[name].cap);
        assert.equal(count(), names.length - i - 1);
    }
    s.resources.木材.amount = 1e16;
    assert.equal(count(), 0);
});

test('单产物满仓时停止浪费，仍供给下游，腾出库位后复工', () => {
    reset();
    place('帐篷', 8);
    place('炭窑', 1);
    place('伐木场', 1);
    s.resources.木材.amount = 200;
    compute();
    s.resources.木炭.amount = s.resources.木炭.cap;
    compute();
    assert.equal(s.resources.木材.production, 1);
    place('冶炼坊', 1);
    s.resources.铁矿.amount = 50;
    compute();
    assert.ok(Math.abs(s.resources.木炭.production) < 1e-6);
    assert.ok(s.resources.木材.production < 1);
    s.resources.木炭.amount -= 5;
    compute();
    assert.ok(s.resources.木炭.production > 0);
});
test('AE-002 灰烬前哨在同轮读档保留加成，重置后需重新开拓', () => {
    reset();
    const id = '灰烬前哨';
    const bonus = () => s.effects.globalProd || 0;
    function claim() {
        tech('领地开拓');
        s.resources.木材.amount = 400;
        s.resources.石料.amount = 300;
        const before = bonus();
        assert.ok(Plots.claim(s, id).ok);
        assert.ok(Math.abs(bonus() - before - 0.05) < 1e-8);
        assert.match(s.eventLogs[0].text, /本轮结束/);
    }
    assert.match(TECHS_CONFIG.领地开拓.desc, /只在本轮生效/);
    claim();
    const boosted = bonus();
    assert.ok(SaveEngine.save(s) && SaveEngine.load(s));
    assert.ok(Plots.isClaimed(s, id));
    assert.equal(bonus(), boosted);
    s.resources.魔法知识.cap = 200;
    assert.ok(Actions.prestige(s, 'relic').ok);
    assert.equal(Plots.claimedCount(s), 0);
    assert.equal(Plots.effects(s).length, 0);
    Blessings.skip(s);
    claim();
});

test('孤独的学徒和生命之泉会改变实际人手效率', () => {
    reset();
    Actions.toggleChallenge(s, '孤独的学徒');
    place('帐篷', 1);
    place('伐木场', 2);
    compute();
    assert.equal(s.localResources.population.capacity, 1);
    assert.equal(s.buildings.伐木场.efficiency, 0.5);
    s.permanent.生命之泉.level = 10;
    for (let i = 0; i < 6; i++) compute();
    assert.equal(s.buildings.伐木场.efficiency, 1);
});
test('离线分段完成订单，暂停不结算，不累计在线时长', () => {
    reset();
    tech('拾荒', '伐木技术', '采石技术', '搭建帐篷');
    for (const n of ['拾荒棚', '伐木场', '采石场', '帐篷']) place(n, 1);
    compute();
    s.resources.木材.amount = 0;
    for (const n of ['伐木场', '采石场', '帐篷']) Actions.buyBuilding(s, n, 10);
    s.paused = true;
    assert.equal(SaveEngine.applyOffline(s, 28800), null);
    s.paused = false;
    const report = SaveEngine.applyOffline(s, 28800);
    assert.equal(report.completed, 30);
    assert.equal(report.seconds, 7200);
    assert.equal(s.stats.playSeconds, 0);
    assert.equal(s.queue.items.length, 0);
    const days = s.gameDays;
    s.lastTick = Date.now() - 3600000;
    SaveEngine.save(s);
    SaveEngine.load(s);
    assert.equal(s.gameDays, days);
});
test('重建蓝图跨重置保留，优先手动订单，不代付传承货币', () => {
    reset();
    tech('拾荒', '搭建帐篷', '伐木技术', '永寂仪式');
    place('藏书阁', 5);
    place('帐篷', 1);
    place('拾荒棚', 1);
    s.permanent.自动研习.level = 1;
    compute();
    assert.ok(Actions.captureBlueprint(s).ok);
    assert.ok(!s.settings.blueprint.techs.includes('永寂仪式'));
    s.settings.autoBlueprint = true;
    Actions.prestige(s, 'relic');
    Actions.autoBuildStep(s);
    assert.ok(!s.techs.拾荒.researched);
    Blessings.skip(s);
    for (let i = 0; i < 6; i++) Actions.autoBuildStep(s);
    assert.equal(s.buildings.帐篷.count, 1);
    assert.ok(s.techs.伐木技术.researched);
    assert.equal(s.buildings.拾荒棚.count, 1);
    Actions.buyBuilding(s, '伐木场', 10);
    const plan = s.settings.blueprint;
    plan.buildings.帐篷++;
    s.resources.木材.amount = 100;
    Actions.autoBuildStep(s);
    assert.equal(s.buildings.帐篷.count, 1);
});
test('旧版导入、恢复与三份备份轮换，非法导入不覆盖，空间不足回滚', () => {
    reset();
    const raw = JSON.parse(Buffer.from(SaveEngine.exportSave(s), 'base64').toString('utf8'));
    raw.version = 9;
    delete raw.settings.blueprint;
    delete raw.stats.peakStars;
    raw.resources.星辉.amount = 700;
    raw.resources.木材.amount = 50;
    assert.equal(SaveEngine.importSave(s, '{}').ok, false);
    assert.equal(SaveEngine.backups().length, 0);
    assert.ok(SaveEngine.importSave(s, JSON.stringify(raw)).ok);
    assert.equal(s.stats.peakStars, 700);
    assert.equal(s.settings.blueprint, null);
    assert.equal(s.version, SAVE_VERSION);
    assert.ok(SaveEngine.restoreBackup(s, SaveEngine.backups()[0].time).ok);
    assert.equal(s.resources.木材.amount, 25);
    for (let i = 0; i < 3; i++) assert.ok(SaveEngine.importSave(s, SaveEngine.exportSave(s)).ok);
    assert.equal(SaveEngine.backups().length, 3);
    const previous = new Map(storage);
    const write = localStorage.setItem;
    try {
        localStorage.setItem = () => { throw Error('quota'); };
        assert.equal(SaveEngine.importSave(s, JSON.stringify(raw)).ok, false);
        assert.equal(s.resources.木材.amount, 25);
        assert.deepEqual(storage, previous);
    } finally { localStorage.setItem = write; }
});
test('星辉消费不降低原初收益，奇观成本与祭坛加成均有上限', () => {
    reset();
    s.resources.星辉.amount = 400;
    const gain = Actions.coreGain(s);
    Actions.buyPermanent(s, '空间折叠');
    assert.equal(Actions.coreGain(s), gain);
    place('永寂祭坛', 100);
    place('世界树幼枝', 100);
    place('归墟之门', 100);
    compute();
    assert.ok(s.effects.resetGain <= 0.8);
    assert.equal(s.effects.ashGain, 0);
    assert.equal(ProductionEngine.costMultiplier(s), 0.4);
});
