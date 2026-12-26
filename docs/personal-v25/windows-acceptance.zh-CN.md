# Personal V2.5 家用 Windows 内测（E 盘）

V2.5 是独立候选，不覆写任何 V1/V2/V2.1/V2.2/V2.3/V2.4 或官方程序/数据。开发和测试阶段不自动注册系统默认、不启用 Win+E 接管、不操作或部署公司电脑。不要在真实工作文件上验收。

## 官方机制与界限

- [Microsoft：Creating Shortcut Menu Handlers](https://learn.microsoft.com/en-us/windows/win32/shell/context-menu-handlers) / [Extending Shortcut Menus](https://learn.microsoft.com/en-us/windows/win32/shell/context) 说明文件类型和普通目录可注册静态 Shell verb，`shell` 未命名值选择默认 verb；ShellExecuteEx 某些调用不保证选用默认 verb。V2.5 两项严格独立的普通 Directory 静态动词，只修改当前用户明确选用的项，不替换标准 open/explore 动词，不修改驱动盘、Folder/This PC/Recycle Bin、其他程序打开保存对话框或系统二进制。
- [Microsoft：Merged View of HKEY_CLASSES_ROOT](https://learn.microsoft.com/en-us/windows/win32/sysinfo/merged-view-of-hkey-classes-root) 当前用户的 Classes 与机器级信息合并构成 Shell 视图，因此必须检测外部冲突并拒绝覆盖，不能仅检查前端开关或自有写入值。
- [Microsoft：RegisterHotKey](https://learn.microsoft.com/en-us/windows/desktop/api/winuser/nf-winuser-registerhotkey) Windows 标志键组合由系统保留。Win+E 留给 Explorer；没有独立、可保证且受支持的替换途径的情况下不宣称接管。可选设置→快捷键→全局→聚焦 Sigma 主窗口，使用用户明确选择的 Ctrl+Alt+E（若未被其他应用占用）。仅 Sigma 仍运行时有效，不会冷启动已退出的程序。不自动启用该快捷键、常驻、自启或全局输入拦截，不冒称等价于 Win+E。
- [Microsoft：Registry functions](https://learn.microsoft.com/en-us/windows/win32/sysinfo/registry-functions) 与 [RegFlushKey](https://learn.microsoft.com/en-us/windows/win32/api/winreg/nf-winreg-regflushkey) 支持窄范围当前用户注册表写入和明确持久化。V2.4 第一次家庭机原生内测 393/395，通过的测试不抵消两项原生 KTM 测试在打开普通 HKCU Software 时收到 [6801 ERROR_RM_NOT_ACTIVE](https://learn.microsoft.com/en-us/windows/win32/debug/system-error-codes--6000-8199) 的真实失败。V2.5 沿用 V2.4 随后采用的普通注册表 API、先持久化恢复日志、逐阶段比对和异常恢复，非多键原子事务；不启动或修复系统事务服务。默认动作最后登记、最先恢复；失败、冲突、未验证时安全停止。不尝试旧式覆盖 DelegateExecute、全局 Shell CLSID 或 Explorer 接管，不使用全局键盘钩子，不修改系统安全管控。Windows 11 静态右键项可能出现在“显示更多选项”。

## 独立 E 盘 Windows 构建准备

E 盘已由用户指定为所有本次源码、编译目标、依赖缓存、临时目录和日志。使用现有官方 Node >=24.16/Rust >=1.92(MSVC)/VS2022 SDK 和匹配 WebView2 的官方工具，**不改变全局 PATH、高权限或系统设置**。只使用当前 PowerShell 进程环境；遇到缓存未准备好时由主代理选择现有 E 盘缓存，不额外向 C 盘安装软件。以下路径仅示例，需读取实际环境后确认，源 checkout 和输出必须是新的独立子目录：

```powershell
$buildRoot = 'E:\SigmaBuildCache'
$source = Join-Path $buildRoot 'S25'  # 先校验源包SHA，再解压到不存在的短路径
$run = Join-Path $buildRoot ('V25-run-' + [Guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $run | Out-Null
$env:TEMP = Join-Path $run 'temp'
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:SFM_E2E_ARTIFACTS_DIR = Join-Path $run 'artifacts'
$env:npm_config_cache = Join-Path $buildRoot 'npm-cache' # 或已准备的 E 盘缓存
$env:CARGO_HOME = Join-Path $buildRoot 'cargo' # 或已准备的 E 盘缓存
$env:CARGO_TARGET_DIR = Join-Path $source 'src-tauri\target'
New-Item -ItemType Directory -Force -Path $env:TEMP,$env:SFM_E2E_ARTIFACTS_DIR | Out-Null
Set-Location $source
npm ci --offline --no-audit --no-fund
npm run ts
npm run lint:check
npm run test:unit:run -- --maxWorkers=2
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib -- --nocapture
# 独立集成专项（包括只在专用合成注册表区域运行的测试）
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib personal_shell_integration -- --nocapture
```

每次实际命令日志保存在 `$run`。依赖锁和缓存必须按源码精确验证，未通过不能发布。若显式选择不同但已准备的 E 盘缓存，保持它，不进行全局配置修改。测试自己的注册表专用测试区必须由测试代码生成随机名称并在退出清理，不得把测试目标改成 live Classes。没有适用的普通注册表能力、缓存、权限或隔离条件则记录 BLOCKED。调试 E2E 只运行普通交互会话、项目专用官方 `tauri-driver` + 完全匹配 WebView2 的 `msedgedriver`。查看 `docs/personal-v23/windows-acceptance.zh-CN.md` 中原生 E2E 安全标记与端口规则（V2.5 保留相同 runner）；不得使用 Release 进行 WebDriver，也不开放公网端口。

```powershell
# 将下述路径替换为已验证的 E 盘官方驱动位置；不要给系统加全局PATH
$env:SFM_TAURI_DRIVER_PATH = 'E:\SigmaBuildCache\e2e-tools\bin\tauri-driver.exe'
$env:SFM_MS_EDGE_DRIVER_PATH = 'E:\SigmaBuildCache\e2e-tools\edge-driver\.drivers\msedgedriver.exe'
npm ci --prefix e2e-webdriver --offline
npm run tauri -- build --debug --no-bundle
$env:SFM_SKIP_TAURI_BUILD_FOR_WEBDRIVER = '1'
# 沿用历史 V24 文件名的通用 E2E spec，在新 V2.5 隔离配置运行。
npm --prefix e2e-webdriver run test -- --spec ./test/specs/personal-v24-integration-status.e2e.js
npm --prefix e2e-webdriver run test -- --spec ./test/specs/personal-v24-layout-md5.e2e.js
npm --prefix e2e-webdriver run test -- --spec ./test/specs/personal-v1-navigation.e2e.js
foreach ($spec in 'personal-v25-box-selection.e2e.js','personal-v25-toolbar.e2e.js','personal-v25-six-views.e2e.js','personal-v25-context-menu.e2e.js','personal-v25-settings-search.e2e.js') {
  npm --prefix e2e-webdriver run test -- --spec "./test/specs/$spec"
  if ($LASTEXITCODE -ne 0) { throw "GUI spec failed: $spec" }
}
npm run tauri:build:portable -- --target x86_64-pc-windows-msvc --no-bundle
```

Release 文件必须为真实新产物 `SigmaPersonalV25.exe` + GPL许可证/README/隐私说明，执行 SHA256 校验、普通用户启动、独立便携目录。`scripts/build-personal-portable.ps1 -OutputDirectory E:\SigmaBuildCache\V25-新的输出目录` 保证源码和构建路径位于 E；此脚本不触发集成，不运行 EXE，不替代原生实际图形验收。原签名不会转移给自编译程序。按用户要求不部署公司。

## 集成内测：先隔离、后真实（真实启用须主代理另行确认）

V2.5 集成、所有权和恢复日志命名空间均与 V2.4 隔离。旧 V2.4 如曾启用普通目录默认或独立右键，请先在原 V2.4 便携副本中显式恢复并验证，勿从 V2.5 恢复旧版，不同时操作多个版本集成。不自动迁移旧关联。

1. 在新隔离 Debug profile 仅打开设置→实验性，实际 IPC 必须返回两项 unsupported 且禁用写入；刷新、切换到快捷键设置均不触发注册/恢复。Win+E 开关不可开启。Debug 不读取/修改实际 Classes。随后在普通权限便携 Release 中只读刷新实际状态：未注册、冲突或未支持应如实显示。真实系统默认若另有软件注册，必须保持原状并标明冲突。实际状态读取不能写注册表、不能报告 OS 双击已验证。原生持久化日志及恢复模型必须覆盖：正常组合、外部已有 handler、外部变更、未命名值不存在/原始字节类型保留、移走源码或运行文件后恢复、逐步骤写入失败/中断、重复启用/禁用、独立顺序及恢复全部。
2. 在独立普通用户 Windows 测试帐户或可回滚 VM/经明确确认的家机再验证真机：先保存实际有效状态与本版初始状态，绝不自动全局启用。使用自行创建的空普通目录（含空格和中文）、真实 Explorer 右键入口、短时间测试。先只启用独立右键，确认点击其菜单启动当前固定绝对路径 Sigma，双击仍依原 handler，Win+E 仍开 Explorer；打开两项再分别关一项，互不干扰。若任何步骤中断，下次启动仅显示待恢复，不静默继续注册或修改外部条目；必须通过准确记录显式恢复。不测试系统命名空间、应用打开保存对话框或真实用户文件。
3. 普通目录默认启用后，真实双击合成文件夹或用 Windows 正常默认动作打开，分别测试冷启动与已运行实例，检查正确普通目录显示并记录。如果某 Windows 路径/调用仍进入 Explorer，记实际限制，不接管更多 handler 来硬改变。关闭默认开关后实际双击恢复；始终能直接在设置打开真正 Explorer。若其他软件占用/篡改，预期明确冲突提示且不覆盖。禁止外部安全软件排除/变更。
4. 真实恢复：只在正常授权环境中恢复本版持有的准确记录。若状态未知、绑定被改或写入/回读失败，不做猜测，不删除任何第三方键。先恢复再移动/删除 EXE；故障时从可访问的本版可信副本显式恢复原值。按照原生适配器测试记录核查缺失、值类型、外部修改。任何读取/写入/恢复失败均不得声称 PASS。Win+E 保持 OS 默认，Ctrl+Alt+E 可选且不等价；若快捷键被占用应拒绝，不尝试覆盖、解绑别的程序。
5. 保留 V2.3 真实布局/MD5回归；历史文档的网络映射、UNC、剪贴板三项需明确授权的合成根和用户同意才执行，实际网络拖Terminal不能用数据格式单测替代。未获授权保持 NOT RUN。

## V2.5 重构实机新增验收

新独立配置确认树/多级目录默认收起、不分组、不自动计算目录大小。验证列表未选中行右半空白可框选、蓝色整行选中/左边标、选中文件正常拖拽不因蓝标被遮挡。核对6种真实视图和尺寸/选项单目录记忆、布局单击、文件夹大小单项与批次的真实字节/取消/部分失败、按对象的右键、设置双语搜索至具体设置项、轻量动画关闭且导航操作立即生效。Windows 扩展菜单为应用内真实 Shell 项呈现，不是 Explorer OS popup；第三方扩展不能仅凭 DOM 宣称成功。其他历史安全行为须保留。完整新实际输入/Release 启动/同设备A/B指标准则见 [performance.zh-CN.md](performance.zh-CN.md)。
