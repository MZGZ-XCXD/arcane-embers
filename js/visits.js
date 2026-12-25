/* 仅正式网页版，放在游戏入口之后。单文件构建会移除本文件的引用。 */
(function () {
    'use strict';

    const pages = new Set([
        'https://mzgz-xcxd.github.io/arcane-embers/',
        'https://mzgz-xcxd.github.io/arcane-embers/index.html',
        'https://arcane-embers.g8hh.com.cn/',
        'https://arcane-embers.g8hh.com.cn/index.html',
    ]);
    const game = '1501'; // https://gityx.com/web/yuanchuang/1501.html
    const name = '秘法余烬';

    // 站长脚本会读取完整网址、标题和来源。仅允许公开入口和已知格式的参数。
    function publicPage(url) {
        if (!pages.has(url.origin + url.pathname) || url.protocol !== 'https:' ||
            url.username || url.password || (url.hash && url.hash !== '#skipintro')) return false;
        const seen = new Set();
        for (const [key, value] of url.searchParams) {
            if (seen.has(key)) return false;
            seen.add(key);
            switch (key) {
                case 'game': case 'gid': if (value !== game) return false; break;
                case 'gityx_game_name': case 'game_name': if (value !== name) return false; break;
                case 'gityx_uid': if (!/^\d{1,12}$/.test(value)) return false; break;
                case 'v': if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(value)) return false; break;
                default: return false;
            }
        }
        return true;
    }

    function publicSource(referrer) {
        if (!referrer) return true;
        const from = new URL(referrer);
        return from.href === from.origin + '/' ||
            from.href === 'https://gityx.com/web/yuanchuang/1501.html' ||
            from.href === 'https://github.com/MZGZ-XCXD/arcane-embers' ||
            (publicPage(from) && !from.searchParams.has('gityx_uid'));
    }

    function start() {
        try {
            if (navigator.webdriver || window.__arcaneVisits || window.__gityxTrackLoaded ||
                window.gityxTrack || document.querySelector('script[src*="/gityx-track.js"]')) return;
            const url = new URL(location.href);
            if (!publicPage(url) || !publicSource(document.referrer) ||
                document.title !== '秘法余烬 · Arcane Embers') return;

            // 平台全局变量的优先级高于标签属性。拒绝冲突归属或自由文本。
            const supplied = window.GITYX_GAME;
            if (supplied) {
                const id = typeof supplied === 'object' ? supplied.id || supplied.game_id : supplied;
                const label = supplied.name || supplied.game_name || supplied.title;
                if (String(id) !== game || (label && label !== name)) return;
            }
            if (window.GITYX_UID != null && !/^\d{1,12}$/.test(String(window.GITYX_UID))) return;

            const script = document.createElement('script');
            script.async = true;
            script.referrerPolicy = 'no-referrer';
            script.src = 'https://gityx.com/static/track/gityx-track.js';
            script.setAttribute('data-site', '5484');
            // 平台传入的 game/gid 优先。直达时补上已核实的游戏号，访客由平台识别。
            script.setAttribute('data-game', url.searchParams.get('game') || url.searchParams.get('gid') || game);
            script.setAttribute('data-game-name', name);
            script.onerror = () => script.remove();
            window.__arcaneVisits = true;
            // 游戏不用片段传数据。统计启动后也不让新粘贴的私密片段进入后续心跳。
            window.addEventListener('hashchange', () => {
                if (location.hash && location.hash !== '#skipintro') {
                    history.replaceState(history.state, '', location.pathname + location.search);
                }
            });
            document.head.appendChild(script);
        } catch { /* 统计不可用时不干扰游戏与存档。 */ }
    }

    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });
})();
