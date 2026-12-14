// scripts/verify-renderer.js
// 在轻量级 VM + Mock DOM 环境中加载 script.js，回归验证渲染层状态分类、卸载确认、批量安装过滤、序号合并与内联报错逻辑
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function createMockElement(tagName = 'div', id = '') {
  const listeners = {};
  const classSet = new Set();
  const children = [];
  const attributes = {};
  const el = {
    tagName: tagName.toUpperCase(),
    id,
    value: '',
    checked: false,
    disabled: false,
    title: '',
    textContent: '',
    scrollTop: 0,
    scrollHeight: 200,
    clientHeight: 200,
    dataset: {},
    style: { display: '' },
    options: [],
    selectedOptions: [],
    children,
    get childElementCount() { return children.length; },
    get firstChild() { return children[0] || null; },
    classList: {
      add: (...names) => names.forEach(n => n && classSet.add(n)),
      remove: (...names) => names.forEach(n => classSet.delete(n)),
      contains: (name) => classSet.has(name),
      toggle: (name, force) => {
        const shouldAdd = force === undefined ? !classSet.has(name) : !!force;
        if (shouldAdd) classSet.add(name);
        else classSet.delete(name);
        return shouldAdd;
      }
    },
    set className(val) {
      classSet.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach(c => classSet.add(c));
    },
    get className() {
      return [...classSet].join(' ');
    },
    set innerHTML(val) {
      el._innerHTML = String(val || '');
      children.length = 0;
    },
    get innerHTML() {
      return el._innerHTML || '';
    },
    appendChild(child) {
      if (child && child._isFragment) {
        children.push(...child.children);
        child.children.length = 0;
      } else if (child) {
        children.push(child);
        if (el.tagName === 'SELECT') el.options = children;
      }
      return child;
    },
    insertBefore(child, ref) {
      const idx = children.indexOf(ref);
      if (idx === -1) children.push(child);
      else children.splice(idx, 0, child);
      if (el.tagName === 'SELECT') el.options = children;
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx !== -1) children.splice(idx, 1);
      return child;
    },
    insertAdjacentElement(pos, node) {
      if (node) children.push(node);
    },
    setAttribute(k, v) { attributes[k] = String(v); },
    getAttribute(k) { return attributes[k]; },
    getBoundingClientRect: () => ({ top: 100, bottom: 700, height: 600 }),
    scrollIntoView() { el._scrolledIntoView = true; },
    focus() { el._focused = true; },
    addEventListener(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    removeEventListener(type, fn) {
      if (!listeners[type]) return;
      listeners[type] = listeners[type].filter(item => item !== fn);
    },
    dispatch(type, event = {}) {
      for (const fn of [...(listeners[type] || [])]) {
        fn({ target: el, preventDefault() {}, ...event });
      }
    },
    querySelector(selector) {
      const dataIdMatch = selector.match(/^\.tool-card\[data-id="(.+)"\]$/);
      if (dataIdMatch) {
        return children.find(c => c.dataset && c.dataset.id === dataIdMatch[1]) || null;
      }
      return null;
    },
    querySelectorAll() { return []; }
  };
  return el;
}

function createRendererHarness(apiOverrides = {}, storage = new Map()) {
  const elementsById = new Map();
  const getEl = (id, tag = 'div') => {
    if (!elementsById.has(id)) {
      const inferredTag = id.startsWith('select-') || id.startsWith('log-filter-')
        ? 'select'
        : id.startsWith('btn-')
          ? 'button'
          : id.startsWith('input-')
            ? 'input'
            : tag;
      elementsById.set(id, createMockElement(inferredTag, id));
    }
    return elementsById.get(id);
  };

  // 预创建页面关键节点
  [
    'tools-grid', 'log-resizer', 'log-container', 'btn-check', 'btn-update-all', 'btn-install-all',
    'btn-admin', 'btn-clear-log', 'btn-copy-log', 'btn-export-log', 'btn-add-tool', 'btn-settings',
    'btn-install-agyyolo', 'btn-remove-agyyolo', 'btn-open-powershell', 'btn-export-report',
    'select-registry', 'env-banner', 'env-banner-text', 'btn-dismiss-env', 'log-filter-level',
    'log-filter-tool', 'log-search', 'env-node', 'env-npm', 'env-os', 'modal-overlay',
    'btn-modal-close', 'btn-modal-cancel', 'btn-modal-save', 'input-tool-name', 'input-tool-pkg',
    'input-tool-cmd', 'input-tool-version-arg', 'modal-form-error', 'settings-overlay',
    'btn-settings-close', 'btn-settings-cancel', 'btn-settings-save', 'select-bg-check',
    'check-minimize-tray', 'check-open-at-login', 'check-start-minimized', 'registry-overlay',
    'btn-registry-close', 'btn-registry-cancel', 'btn-registry-save', 'input-registry-url',
    'registry-form-error', 'confirm-overlay', 'confirm-title', 'confirm-message', 'btn-confirm-ok',
    'btn-confirm-cancel', 'btn-confirm-close', 'stats-bar', 'stat-update', 'stat-install',
    'stat-latest', 'stat-error', 'stat-unsupported', 'btn-ping-registry', 'btn-auto-registry',
    'registry-speed-results'
  ].forEach(id => getEl(id));

  const mainEl = createMockElement('main');
  const logSection = createMockElement('section');
  const docListeners = {};
  const ipcCallbacks = {};

  const electronAPI = {
    platform: 'win32',
    getTools: async () => [],
    checkVersions: async () => ({ runId: 1, results: [] }),
    checkVersion: async (id) => ({ id, name: id, installed: false, notFound: true, seq: 99 }),
    updateTool: async () => ({ success: true }),
    installTool: async () => ({ success: true }),
    uninstallTool: async () => ({ success: true }),
    getRegistries: async () => [
      { id: 'npm', name: 'npm 官方源', url: 'https://registry.npmjs.org/' },
      { id: 'npmmirror', name: '淘宝镜像源', url: 'https://registry.npmmirror.com/' }
    ],
    getCurrentRegistry: async () => 'https://registry.npmjs.org/',
    setRegistry: async (url) => ({ success: true, registry: url }),
    addCustomTool: async (cfg) => ({ success: true, tool: cfg }),
    removeCustomTool: async () => ({ success: true }),
    checkEnvironment: async () => ({ node: 'v22.0.0', npm: '10.0.0', os: 'Windows 11', errors: [] }),
    exportLog: async () => ({ success: true, filePath: 'log.txt' }),
    exportReport: async () => ({ success: true, filePath: 'report.md' }),
    copyToClipboard: async () => ({ success: true }),
    getSettings: async () => ({}),
    saveSettings: async () => ({ success: true }),
    showAdminTip: async () => {},
    installAgyyolo: async () => ({ success: true, results: [] }),
    removeAgyyolo: async () => ({ success: true, results: [] }),
    openPowerShell: async () => ({ success: true }),
    openExternal: async () => ({ success: true }),
    pingRegistry: async () => ({ success: true, ms: 50 }),
    onUpdateLog: (cb) => { ipcCallbacks.updateLog = cb; },
    onTriggerCheck: (cb) => { ipcCallbacks.triggerCheck = cb; },
    onCheckRunStarted: (cb) => { ipcCallbacks.checkRunStarted = cb; },
    onToolChecked: (cb) => { ipcCallbacks.toolChecked = cb; },
    onBackgroundResults: (cb) => { ipcCallbacks.backgroundResults = cb; },
    onHighlightTool: (cb) => { ipcCallbacks.highlightTool = cb; },
    removeAllLogListeners: () => {},
    ...apiOverrides
  };

  class MockHTMLButtonElement {}

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => { fn(); return 1; },
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ paddingBottom: '20', rowGap: '18', gap: '18' }),
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    CSS: { escape: (s) => String(s) },
    HTMLButtonElement: MockHTMLButtonElement,
    window: {
      innerHeight: 760,
      electronAPI,
      addEventListener: () => {},
      removeEventListener: () => {},
      confirm: () => true
    },
    document: {
      body: createMockElement('body'),
      querySelector: (sel) => (sel === '.main' ? mainEl : sel === '.log-section' ? logSection : null),
      querySelectorAll: () => [],
      getElementById: (id) => getEl(id),
      createElement: (tag) => createMockElement(tag),
      createDocumentFragment: () => ({ _isFragment: true, children: [], appendChild(c) { this.children.push(c); } }),
      addEventListener: (type, fn) => { (docListeners[type] = docListeners[type] || []).push(fn); },
      removeEventListener: (type, fn) => {
        if (docListeners[type]) docListeners[type] = docListeners[type].filter(f => f !== fn);
      }
    }
  };

  let source = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
  // 替换自动启动入口，改为测试按需调用并暴露内部状态读写辅助
  source = source.replace(/\ninit\(\);\s*$/, `
globalThis.__test = {
  init,
  checkEnvironment,
  classifyTool,
  uninstallTool,
  installAll,
  updateAll,
  switchRegistry,
  updateTool,
  refreshSingleCard,
  renderSkeletonFromTools,
  getToolName,
  stripAnsi,
  appendLog,
  getLogEntries: () => logEntries,
  mergeToolResult,
  highlightToolCard,
  saveCustomRegistry,
  saveCustomTool,
  measureAllRegistries,
  autoSelectFastestRegistry,
  renderTools,
  getToolsData: () => toolsData,
  setToolsData: (v) => { toolsData = v; },
  getStatsFilter: () => statsFilter,
  setStatsFilter: (v) => { statsFilter = v; },
  setLatestCheckRunId: (v) => { latestCheckRunId = v; },
  bindLogListener,
  checkVersions,
  showGlobalLoading,
  updateGlobalLoading,
  hideGlobalLoading,
  minimizeGlobalLoading,
  isGlobalLoadingVisible
};
`);

  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return { test: sandbox.__test, getEl, ipcCallbacks, electronAPI };
}

async function run() {
  let failed = 0;
  const runCase = async (name, fn) => {
    try {
      await fn();
      console.log(`PASS ${name}`);
    } catch (err) {
      failed++;
      console.error(`FAIL ${name}: ${err.stack || err.message}`);
    }
  };

  await runCase('uninstallTool defines tool properly and handles npm / keepData / script tools without ReferenceError', async () => {
    const uninstalledIds = [];
    const { test, getEl } = createRendererHarness({
      uninstallTool: async (id) => {
        uninstalledIds.push(id);
        return { success: true };
      }
    });
    test.setToolsData([
      { id: 'kimi', name: 'Kimi Code', pkg: '@moonshot-ai/kimi-code', installed: true, latestVersion: '1.0.0', currentVersion: '1.0.0', seq: 1 },
      { id: 'atomcode', name: 'AtomCode', installScript: { winUrl: 'https://example.com/i.ps1' }, uninstallKeepsData: true, installed: true, seq: 2 }
    ]);

    const p1 = test.uninstallTool('kimi');
    // 确认弹框应当打开且包含 npm 卸载说明
    assert.strictEqual(getEl('confirm-overlay').style.display, 'flex');
    assert.match(getEl('confirm-message').innerHTML, /npm 包会被移除/);
    getEl('btn-confirm-ok').dispatch('click');
    await p1;
    assert.deepStrictEqual(uninstalledIds, ['kimi']);

    const p2 = test.uninstallTool('atomcode');
    assert.strictEqual(getEl('confirm-overlay').style.display, 'flex');
    assert.match(getEl('confirm-message').innerHTML, /本地数据（如配置与会话记录）会被保留/);
    getEl('btn-confirm-ok').dispatch('click');
    await p2;
    assert.deepStrictEqual(uninstalledIds, ['kimi', 'atomcode']);
  });

  await runCase('installAll installs only notFound tools and skips tools that errored on version check', async () => {
    const installedIds = [];
    const { test } = createRendererHarness({
      installTool: async (id) => {
        installedIds.push(id);
        return { success: true };
      }
    });
    test.setToolsData([
      { id: 'missing-cli', name: 'Missing CLI', installed: false, notFound: true, supported: true, seq: 1 },
      { id: 'broken-cli', name: 'Broken CLI', installed: false, notFound: false, error: 'timeout', supported: true, seq: 2 },
      { id: 'unsupported-cli', name: 'Mac Only', installed: false, notFound: true, supported: false, seq: 3 }
    ]);

    await test.installAll();
    assert.deepStrictEqual(installedIds, ['missing-cli']);
  });

  await runCase('batch counts false results and thrown errors, then rechecks after the last operation', async () => {
    const events = [];
    const { test, getEl } = createRendererHarness({
      updateTool: async (id, more) => {
        events.push([id, more]);
        if (id === 'broken') throw new Error('offline');
        return { success: id === 'good', message: 'timeout' };
      },
      checkVersion: async id => {
        events.push(['recheck', id]);
        return { id, name: id, seq: 2, installed: true };
      }
    });
    test.setToolsData(['bad', 'broken', 'good'].map(id => ({ id, name: id, needsUpdate: true })));
    const batch = test.updateAll();
    assert.strictEqual(getEl('select-registry').disabled, true);
    assert.strictEqual((await test.switchRegistry('https://b.example/')).success, false);
    await batch;
    assert.strictEqual(getEl('select-registry').disabled, false);
    assert.deepStrictEqual(events, [
      ['bad', true], ['broken', true], ['good', false],
      ['recheck', 'bad'], ['recheck', 'broken'], ['recheck', 'good']
    ]);
    const last = test.getLogEntries().at(-1);
    assert.strictEqual(last.type, 'error');
    assert.match(last.message, /成功 1 个，失败 2 个.*bad.*timeout.*broken.*offline/);
    const failed = createRendererHarness({ installTool: async () => ({ success: false }) });
    failed.test.setToolsData([{ id: 'bad', name: 'bad', notFound: true }]);
    await failed.test.installAll();
    assert.strictEqual(failed.test.getLogEntries().at(-1).type, 'error');
    assert.match(failed.test.getLogEntries().at(-1).message, /成功 0 个，失败 1 个/);
  });

  await runCase('unknown local version does not count as latest or missing', async () => {
    const { test } = createRendererHarness();
    const state = test.classifyTool({
      installed: true, currentVersion: 'custom-build', latestVersion: '1.0.0', unknownVersion: true
    });
    assert.strictEqual(state.stat, 'error');
    assert.strictEqual(state.canInstall, false);
    assert.match(state.statusText, /无法识别/);
  });

  await runCase('warm startup shows a read-only preview until fresh results arrive', async () => {
    const storage = new Map();
    const tool = { id: 'demo', name: 'Demo' };
    const registry = 'https://registry.npmjs.org/';
    const preview = { current: '1.0.0', latest: '2.0.0', registry, checkedAt: Date.now() };
    const api = {
      getTools: async () => [tool],
      checkVersions: async () => ({ runId: 0, results: [{
        ...tool, preview, needsUpdate: true, currentVersion: 'private output 1.0.0', seq: 8
      }] })
    };
    const cold = createRendererHarness(api, storage);
    await cold.test.init();
    const [key, data] = [...storage][0];
    assert(!data.includes('private output'));
    let finish;
    const started = new Promise(resolve => {
      api.checkVersions = () => new Promise(done => { finish = done; resolve(); });
    });
    const warm = createRendererHarness(api, storage);
    const session = warm.test.init();
    await started;
    assert.strictEqual(warm.test.isGlobalLoadingVisible(), false);
    assert.strictEqual(warm.test.getToolsData().length, 0);
    assert.strictEqual(warm.getEl('btn-update-all').disabled, true);
    assert.match(warm.getEl('tools-grid').children[0].innerHTML, /上次检测.*1\.0\.0.*2\.0\.0/s);
    finish({ runId: 0, results: [{ ...tool, installed: true, currentVersion: '3.0.0', seq: 1 }] });
    await session;
    assert.strictEqual(warm.test.getToolsData()[0].currentVersion, '3.0.0');
    for (const stale of [{ ...preview, checkedAt: 1 }, { ...preview, registry: 'https://other.example/' }]) {
      storage.set(key, JSON.stringify([[tool.id, stale]]));
      const next = createRendererHarness(api, storage);
      assert.strictEqual(await next.test.renderSkeletonFromTools(), false);
      assert.doesNotMatch(next.getEl('tools-grid').children[0].innerHTML, /上次检测/);
    }
    storage.set(key, '{bad-json');
    assert.strictEqual(await createRendererHarness(api, storage).test.renderSkeletonFromTools(), false);
  });

  await runCase('mergeToolResult preserves newer single-tool seq over stale batch result', async () => {
    const { test } = createRendererHarness();
    test.setToolsData([]);
    assert.strictEqual(test.mergeToolResult({ id: 'claude', currentVersion: '1.0.0', seq: 5 }), true);
    assert.strictEqual(test.mergeToolResult({ id: 'claude', currentVersion: '1.1.0', seq: 12 }), true);
    // 迟到的旧批次结果（seq=6 < 12）必须被忽略
    assert.strictEqual(test.mergeToolResult({ id: 'claude', currentVersion: '1.0.0', seq: 6 }), false);
    assert.strictEqual(test.getToolsData()[0].currentVersion, '1.1.0');
  });

  await runCase('background results update state and highlightToolCard clears conflicting statsFilter', async () => {
    const { test, ipcCallbacks } = createRendererHarness();
    test.bindLogListener();
    ipcCallbacks.backgroundResults({
      runId: 3,
      results: [
        { id: 'claude', name: 'Claude Code', installed: true, currentVersion: '1.0.0', latestVersion: '1.1.0', needsUpdate: true, seq: 10 }
      ]
    });
    assert.strictEqual(test.getToolsData()[0].needsUpdate, true);

    // 开启 install 过滤导致 claude（update 类别）不在网格中，调用 highlightToolCard 应自动解除过滤并高亮卡片
    test.setStatsFilter('install');
    test.renderTools();
    test.highlightToolCard('claude');
    assert.strictEqual(test.getStatsFilter(), null);
  });

  await runCase('modal validation writes inline error into modal instead of only hidden background log', async () => {
    const { test, getEl } = createRendererHarness();
    getEl('input-registry-url').value = 'http://insecure.example.com/';
    await test.saveCustomRegistry();
    assert.strictEqual(getEl('registry-form-error').style.display, 'block');
    assert.match(getEl('registry-form-error').textContent, /https:\/\//);

    getEl('input-tool-name').value = '';
    await test.saveCustomTool();
    assert.strictEqual(getEl('modal-form-error').style.display, 'block');
  });

  await runCase('measureAllRegistries includes active custom registry alongside presets', async () => {
    const pinged = [];
    const { test } = createRendererHarness({
      getCurrentRegistry: async () => 'https://npm.corp.example.com/',
      pingRegistry: async (url) => {
        pinged.push(url);
        return { success: true, ms: 20 };
      }
    });
    const results = await test.measureAllRegistries();
    assert.strictEqual(results.length, 3);
    assert(pinged.includes('https://npm.corp.example.com/'));
  });

  await runCase('checkEnvironment renders warning banner for missing npm global PATH without showing Node.js download link', async () => {
    const { test, getEl } = createRendererHarness({
      checkEnvironment: async () => ({
        node: 'v26.13.1',
        npm: '11.20.0',
        os: 'Windows 11',
        npmGlobalBin: 'C:\\Users\\demo\\nvm\\installs\\v26.13.1',
        npmGlobalBinInPath: false,
        errors: [],
        warnings: ['npm 全局目录（C:\\Users\\demo\\nvm\\installs\\v26.13.1）不在系统 PATH 中']
      })
    });
    await test.checkEnvironment();
    const banner = getEl('env-banner');
    const bannerText = getEl('env-banner-text');
    assert.strictEqual(banner.style.display, 'flex');
    assert.strictEqual(banner.classList.contains('env-banner-warning'), true);
    assert.match(bannerText.textContent, /不在系统 PATH 中/);
    assert.strictEqual(bannerText.children.length, 0, 'warning about npm PATH must not attach Node.js download link');
  });

  await runCase('checkEnvironment renders error banner with Node.js link when Node.js/npm is missing', async () => {
    const { test, getEl } = createRendererHarness({
      checkEnvironment: async () => ({
        node: null,
        npm: null,
        os: 'Windows 11',
        errors: ['未检测到 Node.js，请先安装 Node.js (https://nodejs.org)'],
        warnings: []
      })
    });
    await test.checkEnvironment();
    const banner = getEl('env-banner');
    const bannerText = getEl('env-banner-text');
    assert.strictEqual(banner.style.display, 'flex');
    assert.strictEqual(banner.classList.contains('env-banner-warning'), false);
    assert.strictEqual(bannerText.children.length, 1);
    assert.strictEqual(bannerText.children[0].textContent, '打开 Node.js 官网');
  });

  await runCase('appendLog strips ANSI escapes, splits CR progress lines, and handles >MAX_LOG_ENTRIES safely', async () => {
    const { test } = createRendererHarness();
    test.appendLog('data', 'muse', '\x1b[32mDownloading 50%\x1b[0m\r\x1b[32mDownloading 100%\x1b[0m\n');
    const entries = test.getLogEntries();
    assert.strictEqual(entries.length, 2);
    assert.strictEqual(entries[0].message, 'Downloading 50%');
    assert.strictEqual(entries[1].message, 'Downloading 100%');

    const huge = Array.from({ length: 2050 }, (_, i) => `line-${i}`).join('\n');
    test.appendLog('data', 'system', huge);
    assert.strictEqual(test.getLogEntries().length, 2000);
    assert.strictEqual(test.getLogEntries()[0].message, 'line-50');
    assert.strictEqual(test.getLogEntries()[1999].message, 'line-2049');
  });

  await runCase('renderSkeletonFromTools caches tool names and populates log tool filter immediately', async () => {
    const { test, getEl } = createRendererHarness({
      getTools: async () => [
        { id: 'muse', name: 'Muse CLI', icon: '🎭' },
        { id: 'antigravity', name: 'Antigravity CLI', icon: '🪐' }
      ]
    });
    await test.renderSkeletonFromTools();
    assert.strictEqual(test.getToolName('muse'), 'Muse CLI');
    assert.strictEqual(test.getToolName('antigravity'), 'Antigravity CLI');
    const toolFilter = getEl('log-filter-tool');
    assert(toolFilter.options.some(o => o.value === 'muse' && o.textContent === 'Muse CLI'));
  });

  await runCase('renderTools displays error tooltip, per-card refresh button, and empty-state reset when filter matches none', async () => {
    const { test, getEl } = createRendererHarness();
    test.setToolsData([
      { id: 'muse', name: 'Muse CLI', installed: true, currentVersion: '1.4.25', latestVersion: null, error: 'HTTP 503', supported: true, seq: 1 }
    ]);
    test.renderTools();
    const grid = getEl('tools-grid');
    assert.strictEqual(grid.children.length, 1);
    assert.match(grid.children[0].innerHTML, /title="HTTP 503"/);
    assert.match(grid.children[0].innerHTML, /btn-refresh/);

    test.setStatsFilter('update');
    test.renderTools();
    assert.strictEqual(grid.children.length, 1);
    assert.strictEqual(grid.children[0].className, 'tools-empty-state');
    assert.match(grid.children[0].innerHTML, /btn-reset-filter/);
  });

  await runCase('autoSelectFastestRegistry renders speed table and highlights chosen registry in modal', async () => {
    let chosen = '';
    const { test, getEl } = createRendererHarness({
      pingRegistry: async (url) => ({ success: true, ms: url.includes('npmmirror') ? 35 : 220 }),
      setRegistry: async (url) => { chosen = url; return { success: true, registry: url }; }
    });
    await test.autoSelectFastestRegistry();
    assert.strictEqual(chosen, 'https://registry.npmmirror.com/');
    const speedBox = getEl('registry-speed-results');
    assert.strictEqual(speedBox.style.display, 'block');
    assert.match(speedBox.innerHTML, /ping-row-selected/);
    assert.match(speedBox.innerHTML, /已切换/);
  });

  await runCase('SwordArrayLoading builds 100 3D flying swords that fly from deep distance into orthonormal formation', async () => {
    const sword3d = require(path.join(__dirname, '..', 'lib', 'sword-array-loading.js'));
    assert.strictEqual(sword3d.SWORD_COUNT, 100);
    const tierSum = sword3d.FORMATION_TIERS.reduce((acc, t) => acc + t.count, 0);
    assert.strictEqual(tierSum, 100);

    // 校验 3D 飞剑模型顶点、外法线与 4 种材质齐全
    const mesh = sword3d.createSwordMeshData();
    assert.ok(mesh.vertexCount >= 180 && mesh.vertexCount % 3 === 0);
    const matIds = new Set();
    for (let i = 0; i < mesh.vertices.length; i += 8) {
      for (let k = 0; k < 8; k++) assert.ok(Number.isFinite(mesh.vertices[i + k]), 'vertex values must be finite');
      const nLen = Math.hypot(mesh.vertices[i + 3], mesh.vertices[i + 4], mesh.vertices[i + 5]);
      assert.ok(Math.abs(nLen - 1) < 1e-3, 'surface normal must be normalized');
      matIds.add(mesh.vertices[i + 6]);
    }
    assert.deepStrictEqual([...matIds].sort((a, b) => a - b), [0, 1, 2, 3]);

    // 校验 100 把飞剑均从远处 (z < -70) 飞入并最终结成剑阵，且 3D 正交基底严格无 NaN / 镜像翻转
    const swords = sword3d.createSwordSpecs(12345);
    assert.strictEqual(swords.length, 100);
    for (const sw of swords) {
      assert.ok(sw.startZ < -70, `sword ${sw.index} should start far away in 3D depth`);
    }
    // 中途飞行阶段
    for (const sw of swords) {
      sword3d.stepSword(sw, 0.85, true, 0, 0, 0);
      assert.ok(Number.isFinite(sw.x) && Number.isFinite(sw.y) && Number.isFinite(sw.z));
      const det = sw.rx * (sw.uy * sw.fz - sw.uz * sw.fy)
        - sw.ry * (sw.ux * sw.fz - sw.uz * sw.fx)
        + sw.rz * (sw.ux * sw.fy - sw.uy * sw.fx);
      assert.ok(Math.abs(det - 1) < 1e-3, `flight orientation matrix must be right-handed orthonormal (det=${det})`);
    }
    // 全部结阵阶段 (t = 3.5s)
    let lockedCount = 0;
    for (const sw of swords) {
      sword3d.stepSword(sw, 3.5, true, 0, 0, 0);
      if (sw.locked) lockedCount++;
      assert.ok(sw.z > -6 && sw.z < 4, `locked sword ${sw.index} should reside inside 3D formation depth`);
    }
    assert.strictEqual(lockedCount, 100);

    // 校验在同步 requestAnimationFrame + 2D 3D投影回退环境下不会递归溢出且生命周期正常
    const noop = () => {};
    const mockCtx2d = {
      clearRect: noop, save: noop, restore: noop, beginPath: noop, moveTo: noop,
      lineTo: noop, closePath: noop, stroke: noop, fill: noop,
      strokeStyle: '', fillStyle: '', lineWidth: 1, globalCompositeOperation: 'source-over'
    };
    const mockCanvas = {
      width: 0, height: 0,
      getBoundingClientRect: () => ({ width: 960, height: 640 }),
      getContext: (kind) => (kind === '2d' ? mockCtx2d : null),
      addEventListener: noop, removeEventListener: noop
    };
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCaf = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = (fn) => { fn(16); return 1; };
    globalThis.cancelAnimationFrame = noop;
    try {
      const phases = [];
      const engine = sword3d.createSwordArrayEngine(mockCanvas, { onPhaseChange: (p) => phases.push(p) });
      assert.ok(engine, 'engine should initialize with native 3D canvas2d fallback');
      assert.strictEqual(engine.getMode(), 'canvas2d-3d');
      assert.strictEqual(engine.getSwordCount(), 100);
      engine.start();
      assert.strictEqual(engine.isRunning(), true);
      assert.ok(phases.length >= 1);
      engine.pulse();
      engine.stop();
      assert.strictEqual(engine.isRunning(), false);
      engine.destroy();
    } finally {
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
    }
  });

  await runCase('global loading overlay tracks checkVersions progress, ref-counts tokens, and supports minimize', async () => {
    let resolveCheck;
    const { test, getEl, ipcCallbacks } = createRendererHarness({
      getTools: async () => [
        { id: 'claude', name: 'Claude Code' },
        { id: 'codex', name: 'Codex CLI' }
      ],
      checkVersions: () => new Promise((resolve) => { resolveCheck = resolve; })
    });
    test.bindLogListener();
    await test.renderSkeletonFromTools();

    const checkPromise = test.checkVersions();
    const overlay = getEl('global-loading-overlay');
    assert.strictEqual(test.isGlobalLoadingVisible(), true);
    assert.strictEqual(overlay.getAttribute('aria-hidden'), 'false');

    ipcCallbacks.checkRunStarted(7);
    ipcCallbacks.toolChecked({
      runId: 7,
      result: { id: 'claude', name: 'Claude Code', installed: true, currentVersion: '1.0.0', latestVersion: '1.0.0', seq: 1 }
    });
    assert.strictEqual(getEl('sword-loading-progress-text').textContent, '1 / 2');
    assert.match(getEl('sword-loading-detail').textContent, /Claude Code/);

    resolveCheck({
      runId: 7,
      results: [
        { id: 'claude', name: 'Claude Code', installed: true, currentVersion: '1.0.0', latestVersion: '1.0.0', seq: 1 },
        { id: 'codex', name: 'Codex CLI', installed: true, currentVersion: '2.0.0', latestVersion: '2.0.0', seq: 2 }
      ]
    });
    await checkPromise;
    assert.strictEqual(test.isGlobalLoadingVisible(), false);
    assert.strictEqual(overlay.getAttribute('aria-hidden'), 'true');

    // 验证引用计数与后台最小化逻辑
    const t1 = test.showGlobalLoading({ title: '任务一', allowMinimize: true });
    const t2 = test.showGlobalLoading({ title: '任务二', allowMinimize: true });
    assert.strictEqual(test.isGlobalLoadingVisible(), true);
    test.hideGlobalLoading(t1, { immediate: true });
    assert.strictEqual(test.isGlobalLoadingVisible(), true, 'overlay stays visible while second token is active');
    test.minimizeGlobalLoading();
    assert.strictEqual(test.isGlobalLoadingVisible(), false, 'minimize hides overlay immediately');
    test.hideGlobalLoading(t2, { immediate: true });
    assert.strictEqual(test.isGlobalLoadingVisible(), false);
  });

  if (failed > 0) {
    process.exit(1);
  }
  console.log('渲染层回归测试全部通过');
}

run();
