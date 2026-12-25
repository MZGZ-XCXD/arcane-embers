/* 纯内存验证，不加载第三方脚本，不访问统计服务。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.resolve(__dirname, '../js/visits.js'), 'utf8');
const base = 'https://mzgz-xcxd.github.io/arcane-embers/';
const detail = 'https://gityx.com/web/yuanchuang/1501.html';
const via = '?gityx_uid=0&game=1501&gityx_game_name=' + encodeURIComponent('秘法余烬');

function open(url, opts = {}) {
    const location = new URL(url);
    const scripts = [];
    const events = {};
    const document = {
        title: '秘法余烬 · Arcane Embers', referrer: '', readyState: 'complete',
        querySelector: () => opts.injected || null,
        createElement: () => ({
            setAttribute(k, v) { this[k] = v; },
            remove() { this.removed = true; },
        }),
        head: { appendChild(script) { scripts.push(script); } },
        ...opts.document,
    };
    const ctx = vm.createContext({
        URL, location, document, navigator: { webdriver: !!opts.automated },
        history: { replaceState(state, title, url) { location.href = new URL(url, location); } },
        addEventListener(type, fn) { (events[type] ??= []).push(fn); },
        ...opts.globals,
    });
    ctx.window = ctx;
    const run = () => vm.runInContext(source, ctx);
    run();
    return { scripts, run, location, fire: key => events[key]?.forEach(fn => fn()) };
}

test('正式入口只加载一次，作者和游戏分开，保留来访参数和默认心跳', () => {
    for (const url of [base, base + 'index.html', base + '?v=0.13.3', base + via,
        base + 'index.html' + via, 'https://arcane-embers.g8hh.com.cn/' + via]) {
        const page = open(url, { document: { readyState: 'loading', referrer: detail } });
        assert.equal(page.scripts.length, 0);
        page.run();
        page.fire('load');
        assert.equal(page.scripts.length, 1);
        const [script] = page.scripts;
        assert.equal(script.src, 'https://gityx.com/static/track/gityx-track.js');
        assert.equal(script.async, true);
        assert.equal(script['data-site'], '5484');
        assert.equal(script['data-game'], '1501');
        assert.equal(script['data-game-name'], '秘法余烬');
        assert.equal(script['data-uid'], undefined);
        assert.equal(script['data-heartbeat'], undefined);
        assert.equal(page.location.href, url);
        script.onerror();
        page.fire('load');
        assert.ok(script.removed);
        assert.equal(page.scripts.length, 1);
    }
});

test('已注入、自动化、本地、预览、非正式入口均不请求统计', () => {
    for (const opts of [{ injected: true }, { automated: true },
        { globals: { __gityxTrackLoaded: true } }, { globals: { gityxTrack: {} } }]) {
        assert.equal(open(base, opts).scripts.length, 0);
    }
    for (const url of ['file:///game/index.html', 'http://localhost:8000/', 'https://preview.invalid/',
        base + 'preview/', base + '?preview=1', base + 'dist/arcane-embers.html', base.replace('https:', 'http:')]) {
        assert.equal(open(url).scripts.length, 0);
    }
});

test('拒绝错误游戏编号、敏感网址、私人来源和非游戏标题', () => {
    for (const suffix of ['?game=5484', '?gityx_uid=abc', '?game=1501&game=13', '?save=private',
        '?token=private', '#private', '?game_name=private', '?v=private', via + '&message=private']) {
        assert.equal(open(base + suffix).scripts.length, 0);
    }
    for (const opts of [{ document: { title: 'private' } }, { document: { referrer: detail + '?save=private' } },
        { document: { referrer: 'https://example.org/private' } }, { globals: { GITYX_GAME: { id: 1501, name: 'private' } } }]) {
        assert.equal(open(base, opts).scripts.length, 0);
    }
    const page = open(base);
    page.location.hash = 'private';
    page.fire('hashchange');
    assert.equal(page.location.href, base);
});
