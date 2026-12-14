const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // 当前运行平台（win32 / darwin / linux），渲染层据此隐藏平台专属功能
  platform: process.platform,

  // ===== 工具管理 =====

  // 获取工具配置（内置 + 自定义）
  getTools: () => ipcRenderer.invoke('get-tools'),

  // 检测所有工具版本
  checkVersions: () => ipcRenderer.invoke('check-versions'),

  // 检测单个工具版本
  checkVersion: (toolId) => ipcRenderer.invoke('check-version', toolId),

  // 更新单个工具
  updateTool: (toolId, moreInBatch = false) => ipcRenderer.invoke('update-tool', toolId, moreInBatch),

  // 安装单个工具（首次安装）
  installTool: (toolId, moreInBatch = false) => ipcRenderer.invoke('install-tool', toolId, moreInBatch),

  // 卸载单个工具
  uninstallTool: (toolId) => ipcRenderer.invoke('uninstall-tool', toolId),

  // ===== 镜像源管理 =====

  // 获取可用镜像源列表
  getRegistries: () => ipcRenderer.invoke('get-registries'),

  // 获取当前镜像源
  getCurrentRegistry: () => ipcRenderer.invoke('get-current-registry'),

  // 切换镜像源
  setRegistry: (url) => ipcRenderer.invoke('set-registry', url),

  // ===== 自定义工具管理 =====

  // 添加自定义工具
  addCustomTool: (config) => ipcRenderer.invoke('add-custom-tool', config),

  // 移除自定义工具
  removeCustomTool: (toolId) => ipcRenderer.invoke('remove-custom-tool', toolId),

  // ===== 环境检测 =====

  // 检测 Node.js / npm 环境
  checkEnvironment: () => ipcRenderer.invoke('check-environment'),

  // ===== 日志 =====

  // 导出日志到文件
  exportLog: (logText) => ipcRenderer.invoke('export-log', logText),

  // 导出版本报告（Markdown / JSON / 文本）
  exportReport: (payload) => ipcRenderer.invoke('export-report', payload),

  // 复制文本到剪贴板
  copyToClipboard: (text) => ipcRenderer.invoke('copy-to-clipboard', text),

  // ===== 设置 =====

  // 获取设置
  getSettings: () => ipcRenderer.invoke('get-settings'),

  // 保存设置
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),

  // ===== 其它 =====

  // 显示管理员权限提示
  showAdminTip: () => ipcRenderer.invoke('show-admin-tip'),

  // 一键配置 agyyolo 到 PowerShell Profile
  installAgyyolo: () => ipcRenderer.invoke('install-agyyolo'),
  removeAgyyolo: () => ipcRenderer.invoke('remove-agyyolo'),

  // 一键打开 PowerShell / 终端
  openPowerShell: () => ipcRenderer.invoke('open-powershell'),

  // 打开外部链接
  openExternal: (url) => ipcRenderer.invoke('open-external', url),

  // 监听更新日志
  onUpdateLog: (callback) => {
    const wrapped = (event, data) => callback(data);
    ipcRenderer.on('update-log', wrapped);
    return () => ipcRenderer.removeListener('update-log', wrapped);
  },

  // 监听主进程触发的检测命令（从托盘菜单触发）
  onTriggerCheck: (callback) => {
    const wrapped = () => callback();
    ipcRenderer.on('trigger-check', wrapped);
    return () => ipcRenderer.removeListener('trigger-check', wrapped);
  },

  // 监听检测轮次开始；渲染层据此忽略任何较旧批次的迟到结果
  onCheckRunStarted: (callback) => {
    const wrapped = (event, runId) => callback(runId);
    ipcRenderer.on('check-run-started', wrapped);
    return () => ipcRenderer.removeListener('check-run-started', wrapped);
  },

  // 监听单个工具检测完成（流式推送，每检测完一个工具推送一次）
  onToolChecked: (callback) => {
    const wrapped = (event, data) => callback(data);
    ipcRenderer.on('tool-checked', wrapped);
    return () => ipcRenderer.removeListener('tool-checked', wrapped);
  },

  // 监听后台静默检测汇总结果，保持驻留窗口状态同步
  onBackgroundResults: (callback) => {
    const wrapped = (event, data) => callback(data);
    ipcRenderer.on('background-results', wrapped);
    return () => ipcRenderer.removeListener('background-results', wrapped);
  },

  // 监听主进程发来的高亮指定工具指令（通知点击后定位）
  onHighlightTool: (callback) => {
    const wrapped = (event, toolId) => callback(toolId);
    ipcRenderer.on('highlight-tool', wrapped);
    return () => ipcRenderer.removeListener('highlight-tool', wrapped);
  },

  // 对指定镜像源 URL 测速
  pingRegistry: (url) => ipcRenderer.invoke('ping-registry', url),

  // 移除所有日志及状态监听（方便重新绑定）
  removeAllLogListeners: () => {
    ipcRenderer.removeAllListeners('update-log');
    ipcRenderer.removeAllListeners('trigger-check');
    ipcRenderer.removeAllListeners('tool-checked');
    ipcRenderer.removeAllListeners('check-run-started');
    ipcRenderer.removeAllListeners('background-results');
    ipcRenderer.removeAllListeners('highlight-tool');
  }
});
