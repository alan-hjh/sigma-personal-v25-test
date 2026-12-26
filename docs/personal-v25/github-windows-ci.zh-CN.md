# Personal V2.5 Windows CI 与实际启动验收

仓库必须由所有者明确允许，公开仅干净源码/原 GPL 许可和合成数据。CI 只用标准免费的 `windows-2025` GitHub-hosted runner、手动 `workflow_dispatch`，不自动执行外部 PR/定时任务、不用付费 runner、不接个人电脑、无上传第三方密钥、`contents:read`、不保留 checkout credentials。三个官方 Actions 固定完整已核实的 commit SHA；锁定 Node 24.24.0、Rust 1.100.1 MSVC（上版实测版本），npm lock 和根 Cargo.lock 用原始文件。原生 drag 私有单测另用经过哈希验证的测试专用拷贝及根 Cargo.lock 收敛，不改生产锁。Release 仅在全量 core gates 及适用 GUI 成功后构建，签名不会从官方程序继承。

## 为什么 Hosted Windows 的真实 GUI 有可能 BLOCKED

[Tauri 官方 CI](https://v2.tauri.app/develop/tests/webdriver/ci/) 支持 Windows WebDriver，但 [GitHub-hosted Windows VM](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) 官方说明以管理员运行且 UAC disabled。现有本项目 `wdio.conf.js` 实际验证身份非 Administrator/SYSTEM、interactive 且 mandatory integrity SID 为 Medium/Medium-plus，拒绝其余会话。此门禁保留；CI 不创建用户、不更改 UAC/系统服务/防火墙、不注入或绕过非交互桌面，不降级 WebView2。不能在高权限 runner 通过 Debug 开关掩盖实际限制。

Hosted runner 实际可跑 TypeScript、lint、Vitest、Vite、原生 Rust、合成注册表恢复、原生 COM 格式与 Release 编译。若该运行会话不满足 Medium 条件，真实 WebView2 鼠标和 Release 启动 profiling 明确 **BLOCKED（不是产品测试通过）**，需到已获授权、独立、非管理员、已登录的 Windows 测试环境（例如家用电脑的普通账户）完成；不自动设置机器/用户/安全策略。公开报告只含合成测试结果、计时、候选哈希；不会上传实际用户屏幕录制、私有目录、个人 profile 或 WDIO 全部截图。实际 native 外部 network/UNC/Terminal/clipboard 可选项不为 CI 强行启用。

## 真实 Windows 鼠标 E2E（普通用户独立环境、明确选择运行）

Windows 新源码工作目录和缓存按 `windows-acceptance.zh-CN.md` 预设 E 盘（家用）。匹配实际当前 WebView2 的官方 `msedgedriver.exe`，独立官方 `tauri-driver` 2.1.0；以签名及版本复核，不做安全设置变化。

```powershell
# 必须在全新独立源码，用普通用户；以下两个路径替换为已核对官方驱动路径。
$env:SFM_TAURI_DRIVER_PATH = '<absolute official tauri-driver.exe>'
$env:SFM_MS_EDGE_DRIVER_PATH = '<absolute matching Microsoft msedgedriver.exe>'
$env:CARGO_TARGET_DIR = Join-Path (Resolve-Path '.') 'src-tauri\target'
npm ci --no-audit --no-fund
npm ci --prefix e2e-webdriver --no-audit --no-fund
npm run tauri -- build --debug --no-bundle
$env:SFM_SKIP_TAURI_BUILD_FOR_WEBDRIVER = '1'
foreach ($spec in 'personal-v1-navigation.e2e.js','personal-v24-layout-md5.e2e.js','personal-v24-integration-status.e2e.js','personal-v25-box-selection.e2e.js','personal-v25-toolbar.e2e.js','personal-v25-six-views.e2e.js','personal-v25-context-menu.e2e.js','personal-v25-settings-search.e2e.js') {
  npm --prefix e2e-webdriver run test -- --spec "./test/specs/$spec"
  if ($LASTEXITCODE -ne 0) { throw "GUI spec failed: $spec" }
}
```

每个 spec 新隔离 profile，用真实 W3C 鼠标、键盘和可见状态；选中、横向滚动、Ctrl/Shift、文件名和选中行拖拽取消，文件内容核对不变。没有 JS 直接 dispatch 假鼠标，也没有将用户目录或实际外部目标作为拖放区。Debug native system integration 只读保护明确测试；不要在真实生产注册表中设置默认来测试。

## 实际 Release 启动性能（普通用户、只对独立合成副本）

先编译、验证 `SigmaPersonalV25.exe` hash 和身份；**不要指向正在运行或存放真实用户数据的应用目录**。脚本要求全新 OutputDirectory，自动在其中创建一个独立 portable 副本和选择的100/1000/10000个小文件、10个文件夹，不扫描真实目录，不触发系统集成。

```powershell
# 家用 E 盘示例；Binary 为已核实真实 V25 Release EXE，不覆盖正式版本。
& .\scripts\test-personal-v25-startup-profile.ps1 `
  -Binary '<absolute SigmaPersonalV25.exe>' `
  -OutputDirectory 'E:\SigmaBuildCache\V25-timing-new-unique-path' `
  -FileCount 100 -WarmRuns 5
```

脚本将 `Stopwatch` 自开启进程至实际 Native window visible (`IsWindowVisible`)，以及实际首盘 `first-pane-content` / `first-pane-interactive` + visible/Responding 的外部观测写为数字 JSON；App 启动 flag `--personal-startup-profile` 的 phase 来自进程自身单调时钟，不带文件名/账号/设备名/用户路径。内部 first-pane-interactive 是渲染机会，不可等同真实点击。至少记录1次全新 profile和5次关闭后独立进程恢复同一已验证的合成目录、每次原生正常关闭、保存的活动目录确为合成路径，输出中位数、P95和最大值。该测试不是操作系统重启后 cache cold，也不是实际 Windows 家机的通用速度承诺。首次延迟、真实首屏及外部可见时间分别报告；若过早显示、超时、错误、初始路径错误、不可读或不能正常退出，候选本轮不过，禁止用隐藏空窗冒充优化。旧版没有相同内部 phase，不能计算不匹配的对照百分比。

本次 Windows artifact 是独立 unsigned EXE+LICENSE/README/隐私说明和 SHA，不是正式发布或公司部署。只有本版实际原生、GUI和启动测量通过后再认可普通用户使用；每次更新应基于之前冻结版本和完整累积门禁，而非恢复上游默认。

完整 100/1000/10000 合成目录实际输入和同设备双产品外观测对照规程请见 [V2.5 性能验收](performance.zh-CN.md)。
