# Personal V2.3 Windows 真机验收

云端 Node 语法、fixture 测试不能代替 Windows WebView2 真机用户入口。请逐项记录 PASS / FAIL / BLOCKED / NOT RUN；未验证不得计入通过数。保持 V1、V2、V2.1、V2.2 各自原有目录和数据，不覆盖、不注册默认管理器、不修改系统策略。

## Debug E2E（真实 Tauri 前端及后端）

仅普通交互式 Windows 登录会话、标准完整性，独立构建/测试目录与临时 Debug 数据；保留现有 wdio 隔离标记与检查。如果隔离标记、驱动匹配或普通权限不满足，停止而非绕过。不要使用 release EXE 或开启 release 远程调试。

在独立 V2.3 源码 checkout 根运行（路径改成已安装的项目专用绝对路径）：

```powershell
$env:SFM_TAURI_DRIVER_PATH = 'C:\path\to\project\cargo\bin\tauri-driver.exe'
$env:SFM_MS_EDGE_DRIVER_PATH = 'C:\path\to\matched\msedgedriver.exe'
npm ci --prefix e2e-webdriver
npm run tauri -- build --debug --no-bundle
# 上述调试编译应产出 src-tauri\target\debug\sigma-file-manager.exe
$env:SFM_SKIP_TAURI_BUILD_FOR_WEBDRIVER = '1'
npm --prefix e2e-webdriver run test -- --spec ./test/specs/personal-v1-navigation.e2e.js
npm --prefix e2e-webdriver run test -- --spec ./test/specs/personal-v23-layout-md5.e2e.js
```

显式 Tauri driver 路径必须是已存在普通绝对 EXE 文件；省略时使用原默认 ~/.cargo/bin 路径。 默认 Windows WebDriver intermediary/native loopback 端口分别为 4444/4445。若需要独立的明确项目端口，只有在已知允许使用的两个不同非特权端口时可设置 `SFM_WEBDRIVER_PORT` 和 `SFM_WEBDRIVER_NATIVE_PORT`（如 `14444` / `14445`），仍保持 127.0.0.1。启动前只检测所指定端口是否可正常绑定，结束时等待自身 tauri-driver 退出及正常端口释放。遇到 EADDRINUSE/权限拒绝如实 BLOCKED，不自动探寻替代端口、关闭其他进程或修改防火墙/安全策略。实际测试日志需记录所用端口。显式 EdgeDriver 版本需与机器实际 WebView2 完全匹配。家机已报告 WebView2 159.0.4402.78；执行时以实测为准。不要为了旧驱动降级或修改 WebView2。默认不测试网络、不写系统剪贴板。只用本测试创建的临时合成文件；清理不递归，不删除意外出现的文件。

V1 历史 spec 保留实际左侧栏、列拖动、中文过滤和 MD5 用户入口验证；V2.3 新 spec 验证左侧贯穿窗高、右侧标签行、目录树独立于导航和文件操作两行，真实树宽拖动 / 窄屏堆叠开关、Tab/+ 和原生窗口按钮可达性、实际 740px 窄屏、侧栏折叠、搜索作用域、第三行溢出、双栏焦点导航、选择实际文件 MD5（abc: 900150983cd24fb0d6963f7d28e17f72）、未选中不哈希、刷新保持、实际内容修改后失效、全部普通直接文件非递归、合成独占文件读取失败；用真实外观设置控件调整字体至 19px 并选择实际已安装的一种非默认字体，核对应用计算样式、文件区与预览，实际 WebView 刷新后确认持久保存，一键重置到 system-ui/16px 后再刷新核对。若窗口不能真实缩小，窄屏项 BLOCKED 而不是模拟通过。

可选网络回归：仅已有获授权独立测试根，脚本新建唯一子目录，不建立映射/共享、不断开网络、不获取密码、不扫描已有真实文件。确认确实存在映射 X:（仅查询），UNC 路径属于已有专用测试分享：

```powershell
$env:SFM_E2E_NETWORK_FIXTURE_AUTHORIZED = '1'
$env:SFM_E2E_MAPPED_FIXTURE_ROOT = 'X:\ExistingSyntheticTestRoot'
$env:SFM_E2E_UNC_FIXTURE_ROOT = '\\server\ExistingShare\SyntheticTestRoot'
# 以上任一可缺省；没有预授权已有路径对应测试 NOT RUN。
npm --prefix e2e-webdriver run test -- --spec ./test/specs/personal-v23-layout-md5.e2e.js
```

剪贴板复制测试也默认 NOT RUN；仅在专用空/可覆盖测试剪贴板的明确授权会话，设置 SFM_E2E_CLIPBOARD_FIXTURE_AUTHORIZED=1。测试真实点击复制后只比较合成摘要，不打印系统剪贴板内容，不提前读取/备份用户剪贴板。不要在共享个人剪贴板中启用。每个可选测试的跳过数单列，不计入 PASS。

## Release EXE（人工实际文件操作）

使用已经构建并独立核对 SHA256 的 SigmaPersonalV23.exe，放新目录，以普通用户启动。预期独立便携数据 sigma-personal-v2-3-data；确认原版本目录及数据不改。正式 EXE 不使用 Debug 自动化入口。

在源码根 PowerShell 创建新的合成测试文件：

```powershell
.\scripts\new-personal-v23-test-fixture.ps1
# 可选较大本地合成文件（256MiB）：-IncludeCancellationFile
```

从打印的 JSON 获得 Left / Right / CopyTarget / Root。fixture-manifest.json 独立记录准确哈希。仅操作这些合成路径。

- 三行布局：左侧主侧栏从窗口顶到底，折叠按钮在该侧栏顶部；右侧标签行/+ 紧随标签与窗口控制；独立目录树从第二行起位于右侧工作区左边，导航/地址/搜索行及第三行文件操作都位于树右边。树宽拖动应同时调整两行、主侧栏和标签行不变。实际窄屏树采用可开关的堆叠面板，工具栏/地址仍可达；窄窗可从溢出菜单操作。
- 多开标签并拖排序、关闭；窄到 740px 或系统允许的最小宽度，仍能增加/切换/关闭标签、调整窗口、打开搜索与导航；不要把系统最小宽度冒充通过。
- 双栏分别打开 Left、Right，点实际某栏后第二行地址、上级、前进后退、过滤与第三行选中文件操作对应焦点栏，另一栏保持原路径。
- 外观设置的全局字体/字号：默认 system-ui、16px；通过组件选择现有字体、14–19px 两端并观察设置、侧栏、导航、文件列表、标签、菜单及中文/英文预览是否即时且可读；正常关闭实际 EXE、同版本同 sidecar 重开核对持久化；一键恢复后再重启核对。不安装字体、不改系统设置。
- 侧栏宽度拖动/双击恢复、折叠/导航面板独立、固定项目上下文/快捷方式排序、驱动容量颜色与主页容量显示、紧凑舒适、玻璃背景；检查重启后有持久化要求的设置。
- 文件 MD5：默认列关；选 ABC.txt 点击第三行计算，实际应为 900150983cd24fb0d6963f7d28e17f72，其他文件待计算；刷新目录、切换标签再回来仍保留未修改文件的可信值；修改合成 ABC.txt 为 abcd 后刷新，原值不可复制，状态显示失效；再次计算比对 Get-FileHash。明确选择当前目录普通文件全算，子目录文件仍未计算。仅在允许覆盖的测试剪贴板中点击复制验证。大文件取消、错误或不可验证状态不可出现伪成功摘要。
- 过滤、递归搜索、列宽拉伸/双击、查看路径、左键框选、复制/移动/撤销/冲突、文件篮仅用 synthetic fixture 做回归。拒绝启动任何额外指令或对真实文件操作测试。
- 设置的普通文件夹默认管理器、Win+E、独立右键集成应如实显示限制与关闭/待验证状态；可测试打开 Windows Explorer 后备，但不修改系统默认，不触碰注册表、ACL、公司安全控制。
- 如需 Release 网络实际验收，使用已授权专用测试根并创建唯一合成子目录；不建立或挂载新共享。没有条件为 NOT RUN。
- 记录 EXE SHA256、Windows/WebView2 版本、实际用户会话、各项结果、未通过原因与合成截图。若取消或发生意外，留存测试文件和日志供确认，禁止递归删除真实目录。


## 网络盘拖到 Windows Terminal / PowerShell（单独人工验收）

此项是 Windows 原生文件路径拖放，不是第三行终端启动、命令执行、复制/移动文件或上传。Windows Terminal、PowerShell 宿主及当前权限决定是否接受拖放；应用不承诺所有终端均接受。

1. 仅在正常登录的普通权限会话中，使用已有且明确获授权的专用映射盘或 UNC 测试根（例如上面的环境变量）。测试根缺失或网络不可用记 NOT RUN/BLOCKED；不要建立映射、访问其他共享或扫描个人/工作文件。先在该根唯一合成子目录内放入 `中文 测试文件.txt` 等专用空白/短文本文件，记录路径、内容摘要及大小。
2. 分别从 Sigma 浏览正常本地盘、已有映射网络盘、同一已授权 UNC 目录，选中一个合成文件，按住鼠标左键从文件名拖出窗口，放到普通权限 Windows Terminal 的 PowerShell 输入区。同样验证多选（两份合成文件，包含空格及中文）。只能使用空闲提示符，不在已有命令后追加路径。
3. **不按 Enter，不执行任何输入内容！** 观察终端接受的是相应文件路径文字，路径未丢字、未错误截断；引号/多路径表现由终端决定。按 Esc 或 Ctrl+C 清空当前未执行输入。禁止把文件拖进聊天、浏览器、上传控件及实际生产命令窗口。
4. 对比操作前后专用合成文件和目录：内容摘要和位置不变，无额外文件；应用未发出内部 copy/move 作业。测试取消拖放和普通权限目标不可访问时的表现，不强制完成。不要启动提权终端来测试、不要变更 UAC/UIPI 或企业应用控制；若不同完整性级别的目标拒绝拖放，正常报告拒绝。只有在专用授权合成路径能真实拖放到普通权限终端并且无误操作时才记 PASS。
5. 独立记录 mapped / UNC / local、单选 / 多选及取消的结果。未提供授权网络测试根或不可用的终端/驱动，不以 mock、路径格式校验或本地成功替代网络真机 PASS。

前端单元回归（模拟底层桥接，不访问网络）：`npm run test:unit:run -- --maxWorkers=1 src/modules/navigator/components/file-browser/composables/__tests__/use-file-browser-drag-session.test.ts`。应原样交给 native drag 的全部路径和 `mode: copy`，不调用内部文件操作，底层拒绝时亦无成功内部作业。

### 原生 drag crate 专项（不同于主 Rust 测试）

主应用 `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib` 不会执行路径依赖 `drag` 的私有测试。该依赖的 upstream example/dev 依赖不在主锁文件中，不为测试改变生产 manifest 或锁文件。以下命令在全新独立短路径复制真实补丁源码，检查 `windows/mod.rs` 字节哈希、仅从**复制的测试 manifest** 删除不使用的四个 example/dev 依赖块，并使用已准备的 Rust/Windows SDK 和依赖缓存离线执行。临时测试锁允许从主锁收敛，正式构建仍使用主锁；缓存缺失或编译失败如实记录 BLOCKED/FAIL。

```powershell
$project = (Resolve-Path '.').Path
$patch = Join-Path $project 'src-tauri\patches\drag'
# 保持路径短且仅使用全新目录。已存在时拒绝覆盖。
$probe = Join-Path $env:USERPROFILE ('S23D-' + [Guid]::NewGuid().ToString('N').Substring(0,8))
if (Test-Path -LiteralPath $probe) { throw 'Refusing to overwrite drag test workspace' }
New-Item -ItemType Directory -Path $probe | Out-Null
Copy-Item -Path (Join-Path $patch '*') -Destination $probe -Recurse
Copy-Item -LiteralPath (Join-Path $project 'src-tauri\Cargo.lock') -Destination $probe
$relative = 'src\platform_impl\windows\mod.rs'
if ((Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $patch $relative)).Hash -ne (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $probe $relative)).Hash) { throw 'Drag test code is not identical to production' }
$testManifest = Join-Path $probe 'Cargo.toml'
$manifestText = [IO.File]::ReadAllText($testManifest)
$devBlocks = '(?ms)^\[dev-dependencies\.(?:tao|tauri|winit|wry)\]\r?\n.*?(?=^\[|\z)'
if ([regex]::Matches($manifestText,$devBlocks).Count -ne 4) { throw 'Unexpected drag test manifest' }
[IO.File]::WriteAllText($testManifest,[regex]::Replace($manifestText,$devBlocks,''),[Text.UTF8Encoding]::new($false))
cargo test --offline --manifest-path $testManifest --lib -- --list
cargo test --offline --manifest-path $testManifest --lib platform_impl::platform::tests
```

正常应发现八项原生普通测试和一项默认忽略测试。普通项检查路径规范与非法路径拒绝、Windows 原生 `IDataObject::EnumFormatEtc` / `QueryGetData` / `GetData` 的标准 Unicode `CF_HDROP`、内存及双 NUL 格式。使用假路径字符串验证 COM 格式不等同于实际 SMB 访问。

仅在前述 `SFM_E2E_NETWORK_FIXTURE_AUTHORIZED=1` 且已有专用映射/UNC 测试根获授权时，再明确运行原生实际路径专项：

```powershell
cargo test --offline --manifest-path $testManifest --lib real_authorized_network_fixture_hdrop -- --ignored --nocapture
```

该项实际在指定根下新建唯一子目录和专用中文空格文件，校验真实 mapped/UNC 路径和 COM 格式，非递归清理自己创建的合成文件及空目录。它不建立/挂载共享、不接触已有内容、不执行 Terminal 命令；缺少明确授权或网络测试根时保持 ignored / NOT RUN。有实际 COM 通过证据仍不能冒称 Windows Terminal 接收成功。
