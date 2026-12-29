/* 游戏状态与资源管理 */
(function () {
    const SAVE_VERSION = 11;

    /* 全局唯一状态对象（引用始终不变，便于各模块共享） */
    const GameState = {
        version: SAVE_VERSION,
        gameDays: 0,
        paused: false,
        speed: 1,
        happiness: 100,
        happinessList: [],
        resources: {},
        localResources: {},
        buildings: {},
        techs: {},
        upgrades: {},
        policies: {},
        permanent: {},
        achievements: {},
        challenges: {},
        artifacts: { inventory: [], equipped: [], slots: 3 },
        queue: { items: [] },
        run: { blessings: [], offers: [] },     // 本轮（这条时间线）的轮回祝福
        plots: { claimed: [] },                 // 已开拓的领地（永久保留）
        heroes: null,
        market: { resources: {}, heat: {}, volume: 0, trades: 0 },
        expedition: { active: [], auto: false, history: [], mastery: {}, dry: 0 },
        activeEffects: [],
        eventLogs: [],
        pendingEvent: null,
        nextEventDay: 120,
        effects: null,
        stats: {},
        settings: {},
        lastSave: 0,
        lastTick: 0,
        offlineReport: null,
    };

    function freshStats() {
        return {
            playSeconds: 0,
            startedAt: Date.now(),
            resets: { relic: 0, star: 0, core: 0, ash: 0 },
            expeditions: 0,
            expeditionsFailed: 0,
            artifactsFound: 0,
            artifactsFiltered: 0,
            maxChallengeStars: 0,
            events: 0,
            peakPopulation: 0,
            peakKnowledge: 0,
            peakStars: 0,
            totalBuildingBuilt: 0,
            history: [],
        };
    }

    function freshSettings() {
        return {
            theme: 'dark',
            autosave: true,
            autoBuild: true,
            autoBuildKeep: 0,
            autoExpedition: true,
            autoUpgrade: true,
            blueprint: null,
            plans: [null, null, null],
            planSlot: 0,
            nextPlan: 'same',
            stopAfterPlan: false,
            islandAuto: '',
            islandFallback: false,
            autoBlueprint: false,
            buyAmount: 1,
            artifactFilter: { enabled: false, tiers: [], sets: [], negative: false },
        };
    }

    /* 英雄与召唤的初始状态 */
    function freshHeroes() {
        const pity = {};
        for (const k in GACHA_CONFIG.pity) pity[k] = 0;      // 保底档位随配置走（EX 没有保底，所以不在里面）
        const byRarity = {};
        for (const k in HERO_RARITIES) byRarity[k] = 0;      // 累加统计随稀有度配置走
        return {
            owned: {},                          // 英雄 id → 觉醒等级（0~5）
            active: [],                         // 英雄议会中的出战 id（同分类最多一位）
            pity: pity,                         // 距离上次获得该档位以上的抽数
            pulls: 0,
            byRarity: byRarity,
            dupRelics: 0,                       // 遗迹限定英雄重复带回时转化的遗物（远征收益）
            dupRefunds: 0,                      // 满觉英雄重复出现、返还材料的次数（传送阵）
            history: [],
            rarityMigrated: true,               // 新档不需要做「旧 EX → SS」的迁移
        };
    }

    function initState() {
        const s = GameState;
        s.version = SAVE_VERSION;
        s.gameDays = 0;
        s.paused = false;
        s.speed = 1;
        s.happiness = 100;
        s.happinessList = [];
        s.resources = {};
        s.localResources = {};
        s.buildings = {};
        s.techs = {};
        s.upgrades = {};
        s.policies = {};
        s.permanent = {};
        s.achievements = {};
        s.challenges = {};
        s.artifacts = { inventory: [], equipped: [], slots: 3 };
        s.queue = { items: [] };
        s.run = { blessings: [], offers: [] };      // 轮回祝福是「本轮」的东西，重开/清档一律清空
        s.plots = { claimed: [] };                  // 领地是永久的，但「新档」从零开始（重置时由 performReset 保留）
        s.heroes = freshHeroes();
        s.market = { resources: {}, heat: {}, volume: 0, trades: 0 };
        s.expedition = { active: [], auto: false, history: [], mastery: {}, dry: 0 };
        s.activeEffects = [];
        s.eventLogs = [];
        s.pendingEvent = null;
        s.nextEventDay = 100;
        s.effects = null;
        s.stats = freshStats();
        s.settings = freshSettings();
        s.lastSave = Date.now();
        s.lastTick = Date.now();
        s.offlineReport = null;

        for (const k in RESOURCES_CONFIG) {
            const cfg = RESOURCES_CONFIG[k];
            s.resources[k] = {
                amount: 0,
                cap: cfg.cap,
                baseCap: cfg.cap,
                production: 0,
                visible: false,
            };
        }
        /* 起始物资：废墟里还能找到的东西 */
        s.resources['木材'].amount = 25;
        s.resources['石料'].amount = 15;

        for (const k in LOCAL_RESOURCES_CONFIG) {
            s.localResources[k] = { amount: 0, capacity: 0, used: 0, visible: k === 'population' };
        }

        for (const k in BUILDINGS_CONFIG) {
            s.buildings[k] = { count: 0, active: 0, visible: false, locked: false, price: {}, efficiency: 1, mode: 0 };
        }
        for (const k in TECHS_CONFIG) s.techs[k] = { researched: false, visible: false };
        for (const k in UPGRADES_CONFIG) s.upgrades[k] = { level: 0, visible: false, price: {} };
        for (const k in POLICIES_CONFIG) {
            const cfg = POLICIES_CONFIG[k];
            s.policies[k] = { value: cfg.def, visible: false };
        }
        for (const k in PERMANENT_CONFIG) s.permanent[k] = { level: 0, researched: false };
        for (const c of CHALLENGES_CONFIG) s.challenges[c.id] = { active: false, completed: false };
        for (const k in RESOURCES_CONFIG) {
            const cfg = RESOURCES_CONFIG[k];
            if (!cfg.prestige) s.market.resources[k] = { mode: 'off', level: 1 };
            s.market.heat[k] = 1;
        }
        return s;
    }

    /* ---------------- 资源操作 ---------------- */
    const ResourcesManager = {
        get(name) { return GameState.resources[name]; },
        amount(name) {
            const r = GameState.resources[name];
            return r ? r.amount : 0;
        },
        add(map) {
            for (const k in map) {
                const r = GameState.resources[k];
                if (!r) continue;
                r.amount = Math.max(0, r.amount + map[k]);
                if (!isFinite(r.amount)) r.amount = 0;      // 兜底：绝不让 NaN 留在存量里
                const cfg = RESOURCES_CONFIG[k];
                if (!cfg.prestige && r.amount > r.cap) r.amount = r.cap;
            }
        },
        canAfford(map) {
            for (const k in map) {
                if (!map[k]) continue;
                const r = GameState.resources[k];
                if (!r || r.amount + 1e-9 < map[k]) return false;
            }
            return true;
        },
        spend(map) {
            if (!this.canAfford(map)) return false;
            for (const k in map) {
                if (!map[k]) continue;
                GameState.resources[k].amount -= map[k];
            }
            return true;
        },
        missing(map) {
            const out = {};
            for (const k in map) {
                const r = GameState.resources[k];
                const lack = map[k] - (r ? r.amount : 0);
                if (lack > 1e-9) out[k] = lack;
            }
            return out;
        },
    };

    window.GameState = GameState;
    window.initState = initState;
    window.freshStats = freshStats;
    window.freshSettings = freshSettings;
    window.freshHeroes = freshHeroes;
    window.SAVE_VERSION = SAVE_VERSION;
    window.ResourcesManager = ResourcesManager;
})();
