// 离线验证实际页面、preload 和沙箱 IPC。所有安装、查询均使用模拟处理器。
const assert = require('node:assert/strict');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');

const root = path.resolve(__dirname, '..');
const registry = 'https://example.invalid/';
const tools = ['one', 'two'].map(id => ({ id, name: id, pkg: id }));
const calls = [];
let runId = 0;
let finishCheck;

app.setPath('userData', path.join(root, 'dist', 'electron-test-profile'));
app.disableHardwareAcceleration();
ipcMain.handle('get-tools', () => tools);
ipcMain.handle('get-registries', () => [{ name: 'offline', url: registry }]);
ipcMain.handle('get-current-registry', () => registry);
ipcMain.handle('check-environment', () => ({ node: '22', npm: '10', os: 'mock' }));
ipcMain.handle('check-versions', async event => {
  event.sender.send('check-run-started', ++runId);
  await new Promise(resolve => { finishCheck = resolve; });
  const results = tools.map(t => ({
    ...t, installed: true, needsUpdate: true, currentVersion: '1.0.0', latestVersion: '2.0.0',
    seq: runId * 2, preview: { current: '1.0.0', latest: '2.0.0', registry, checkedAt: Date.now() }
  }));
  for (const result of results) event.sender.send('tool-checked', { runId, result });
  return { runId, results };
});
ipcMain.handle('update-tool', (event, id, more) => {
  calls.push([id, more]);
  return { success: id === 'one', message: 'mock failure' };
});
ipcMain.handle('check-version', (event, id) => ({
  id, name: id, installed: true, currentVersion: '2.0.0', latestVersion: '2.0.0',
  seq: runId * 2 + 1, preview: { current: '2.0.0', latest: '2.0.0', registry, checkedAt: Date.now() }
}));

async function run() {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(root, 'preload.js'), sandbox: true, contextIsolation: true,
      nodeIntegration: false, partition: 'offline-test', backgroundThrottling: false
    }
  });
  const read = code => win.webContents.executeJavaScript(code);
  async function until(condition) {
    for (let i = 0; i < 100; i++) {
      if (await read(condition)) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error(`页面未达到预期状态 ${condition}`);
  }
  const page = path.join(root, 'index.html');
  await win.loadFile(page);
  await until('isChecking && isGlobalLoadingVisible() && latestCheckRunId === 1');
  finishCheck();
  await until('!isChecking && !btnUpdateAll.disabled');
  await read("document.getElementById('btn-sword-loading-minimize').click(); btnUpdateAll.click()");
  await until("!isBatchRunning && logEntries.at(-1)?.message.includes('mock failure')");
  assert.deepEqual(calls, [['one', true], ['two', false]]);
  assert.equal(await read('logEntries.at(-1).type'), 'error');
  await win.loadFile(page);
  await until("isChecking && latestCheckRunId === 2 && toolsGrid.innerText.includes('上次检测')");
  assert(await read('!isGlobalLoadingVisible() && !toolsData.length && btnUpdateAll.disabled'));
  finishCheck();
  await until('!isChecking && !btnUpdateAll.disabled');
  console.log('PASS Electron cold start, batch IPC, failure reporting, warm preview and refresh');
}

const timeout = setTimeout(() => app.exit(1), 20000);
app.whenReady().then(run).then(() => {
  clearTimeout(timeout);
  app.exit(0);
}, err => {
  console.error(err);
  app.exit(1);
});
