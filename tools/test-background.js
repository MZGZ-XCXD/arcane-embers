/* node --test tools/test-background.js。使用虚拟时钟和内存存档，不依赖真实计时或浏览器。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const scripts = [...read('index.html').matchAll(/src="(js\/(?:config|engine)\/[^"?]+)/g)]
    .map(([, file]) => new vm.Script(read(file), { filename: file }));

function openPage(storage = new Map(), hidden = false) {
    let now = 100000, frame;
    const timers = new Set(), listeners = {};
    const on = (name, fn) => { listeners[name] = fn; };
    const page = vm.createContext({
        console, Date: class extends Date { static now() { return now; } },
        performance: { now: () => now },
        localStorage: {
            getItem: key => storage.get(key) ?? null,
            setItem: (key, value) => storage.set(key, value),
            removeItem: key => storage.delete(key),
        },
        document: { hidden, addEventListener: on },
        addEventListener: on,
        setInterval: fn => { timers.add(fn); return fn; },
        clearInterval: fn => timers.delete(fn),
        requestAnimationFrame: fn => { frame = fn; },
    });
    page.window = page;
    for (const script of scripts) script.runInContext(page);
    const s = page.GameState;
    page.initState();
    if (!page.SaveEngine.load(s)) page.ProductionEngine.computeProductionAndCaps(s);
    page.GameLoop.start();
    return {
        page, s, timers,
        wait: ms => { now += ms; },
        frame: () => frame(now),
        pulse: () => timers.forEach(fn => fn()),
        hide: value => { page.document.hidden = value; listeners.visibilitychange(); },
        leave: () => listeners.pagehide(),
        back: () => listeners.pageshow({ persisted: true }),
        saved: () => JSON.parse(storage.get(page.SaveEngine.SAVE_KEY)),
    };
}

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' ≠ ' + b);

test('后台定时器按在线速度生产，自动化照常检查，快速切换不重复计时', () => {
    const { page, s, timers, hide, pulse, frame, wait } = openPage();
    let renders = 0, builds = 0, dispatches = 0, upgrades = 0;
    page.UI = { render: () => renders++ };
    page.Actions.autoBuildStep = () => builds++;
    page.Actions.autoExpeditionStep = () => dispatches++;
    page.Actions.autoUpgradeStep = () => upgrades++;
    for (const name of ['帐篷', '伐木场']) Object.assign(s.buildings[name], { count: 1, active: 1 });
    const wood = s.resources.木材.amount;
    hide(true);
    hide(true);
    assert.equal(timers.size, 1);
    wait(1000);
    pulse();
    wait(9000);
    pulse();
    frame();
    assert.equal(renders, 0);
    near(s.resources.木材.amount - wood, 10);
    near(s.stats.playSeconds, 10);
    assert.deepEqual([builds, dispatches, upgrades], [20, 20, 20]);
    wait(12000);
    hide(false);
    assert.equal(renders, 1);
    for (let i = 0; i < 4; i++) { hide(true); hide(false); }
    frame();
    assert.equal(timers.size, 0);
    near(s.gameDays, 22);
    near(s.stats.playSeconds, 22);
    near(s.resources.木材.amount - wood, 22);
});

test('初始就在后台，定时器被限频时能完成订单和远征，离开时先结算后保存', () => {
    const { page, s, timers, pulse, wait, leave, back, saved } = openPage(new Map(), true);
    assert.equal(timers.size, 1);
    s.techs.搭建帐篷.researched = true;
    for (const name of ['帐篷', '伐木场']) Object.assign(s.buildings[name], { count: 1, active: 1 });
    page.ProductionEngine.computeProductionAndCaps(s);
    s.resources.木材.amount = 0;
    page.Actions.buyBuilding(s, '帐篷', 1);
    assert.equal(s.queue.items.length, 1);
    s.expedition.active.push({ region: page.EXPEDITIONS_CONFIG[0].name, endDay: 15 });
    wait(60000);
    pulse();
    assert.equal(s.buildings.帐篷.count, 2);
    assert.equal(s.queue.items.length, 0);
    assert.equal(s.stats.expeditions, 1);
    near(saved().stats.playSeconds, 60);
    wait(7500);
    leave();
    near(saved().stats.playSeconds, 67.5);
    wait(65000);
    back();
    near(s.stats.playSeconds, 132.5);
    near(s.gameDays, 132.5);
    assert.equal(s.stats.expeditions, 1);
    assert.equal(s.offlineReport, null);
    assert.ok(page.SaveEngine.load(s));
    near(s.stats.playSeconds, 132.5);
    assert.equal(s.offlineReport, null);
});

test('手动暂停不补发，恢复后长时间冻结只补算一次，关闭自动保存仍生效', () => {
    const { page, s, hide, wait, frame, pulse, leave } = openPage();
    s.settings.autosave = false;
    s.paused = true;
    hide(true);
    wait(240000);
    pulse();
    wait(180000);
    hide(false);
    near(s.stats.playSeconds, 0);
    s.paused = false;
    hide(true);
    wait(8 * 3600 * 1000);
    hide(false);
    frame();
    leave();
    near(s.stats.playSeconds, 28800);
    near(s.gameDays, 28800);
    assert.equal(s.offlineReport, null);
    assert.equal(page.SaveEngine.hasSave(), false);
});

test('另一页另存或清档后，后台定时器和关闭旧页不会覆盖新版存档', () => {
    const storage = new Map();
    const old = openPage(storage);
    old.hide(true);
    const active = openPage(storage);
    active.s.resources.木材.amount = 88;
    active.page.SaveEngine.save(active.s);
    old.wait(30000);
    old.pulse();
    old.leave();
    assert.ok(old.page.SaveEngine.hasConflict());
    assert.equal(active.saved().resources.木材.amount, 88);
    storage.clear();
    old.leave();
    assert.equal(storage.size, 0);
});

test('AE-001 两页在导入与恢复确认之间保存，旧页不得改写或消耗备份', () => {
    const store = new Map();
    const a = openPage(store), engine = a.page.SaveEngine;
    a.s.resources.木材.amount = 10;
    assert.ok(engine.save(a.s));
    const data = a.saved();
    data.resources.木材.amount = 33;
    const text = JSON.stringify(data);
    assert.ok(engine.preview(a.s,text).ok);
    assert.equal(engine.backups().length,0);
    const b = openPage(store);
    b.s.resources.木材.amount = 77;
    assert.ok(b.page.SaveEngine.save(b.s));
    assert.equal(engine.importSave(a.s,text).conflict,true);
    assert.equal(a.saved().resources.木材.amount,77);
    assert.equal(a.s.resources.木材.amount,10);
    assert.equal(engine.backups().length,0);
    assert.ok(b.page.SaveEngine.importSave(b.s,text).ok);
    const time = engine.backups()[0].time;
    const c = openPage(store);
    assert.ok(c.page.SaveEngine.preview(c.s,engine.backupText(time)).ok);
    b.s.resources.木材.amount = 88;
    assert.ok(b.page.SaveEngine.save(b.s));
    const before = new Map(store);
    assert.equal(c.page.SaveEngine.restoreBackup(c.s,time).conflict,true);
    assert.deepEqual(store,before);
    assert.equal(a.saved().resources.木材.amount,88);
    assert.equal(engine.save(a.s),false);
});

test('写主档或备份失败须回滚，取消预览和较新版存档不改主档', () => {
    const store = new Map();
    const {page,s} = openPage(store);
    const e = page.SaveEngine;
    const text = e.exportSave(s);
    s.resources.木材.amount = 38;
    e.save(s);
    const before = new Map(store);
    assert.ok(e.preview(s,text).ok);
    assert.equal(e.preview(s,JSON.stringify({...s,version:999})).ok,false);
    assert.deepEqual(store,before);
    const set = page.localStorage.setItem;
    for (const fail of [e.SAVE_KEY,e.SAVE_KEY+'-history']) {
        page.localStorage.setItem = (k,v) => { if (k === fail) throw Error('quota'); set(k,v); };
        assert.equal(e.importSave(s,text).ok,false);
        assert.deepEqual(store,before);
        assert.equal(s.resources.木材.amount,38);
    }
    page.localStorage.setItem = set;
    for (let i=0;i<4;i++) {
        s.resources.木材.amount = 20+i;
        assert.ok(e.importSave(s,text).ok);
    }
    assert.equal(e.backups().length,3);
    assert.ok(e.restoreBackup(s,e.backups()[1].time).ok);
    assert.equal(s.resources.木材.amount,22);
    assert.equal(e.backups().length,3);
});
