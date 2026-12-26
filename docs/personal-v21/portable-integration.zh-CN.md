# Sigma Personal V2.1 · 便携系统集成安全评估与验收边界

## 当前发行状态（重要）

V2.1 候选的 **默认文件夹、Win+E 接管均保持关闭且不可启用**。
本版本不安装或部署启动器、不创建系统集成备份、不实际添加独立右键菜单、不修改注册表、不在启动时迁移系统关联、
不改企业安全策略，不修改其他程序的“打开/另存为”对话框。原版 Windows 行为保持不变。
设置页明确展示原因，而非用一个可点击的假开关宣称支持。

新增“打开资源管理器”后备按钮：用户主动点击时，Windows 后端使用系统 API
取得实际系统 Windows 目录，只启动其绝对路径下的 `explorer.exe`，不接受 WebView
传入的命令、路径或参数，不调用脚本、不提权、不修改系统设置。非 Windows 拒绝。
这个按钮是独立的 **打开** 功能，不是“恢复注册表”或接管 Win+E。
当前没有个人版系统更改，所以本版独立右键项的恢复按钮明确为“无需恢复”且禁用。
现有 Win+E、开始菜单、任务栏中的 Windows 资源管理器均仍是可用的手动后备入口。
建议希望快速访问 Sigma 的用户用 Windows 自带的快捷方式/任务栏固定功能，不修改系统默认行为。

## 上游实现审查

- `src-tauri/src/default_file_manager.rs` 的上游逻辑会改三个 HKCU shell 命令根项，
  包括用于 Explorer 新窗口的 CLSID；它把“设置默认文件管理器”视为一体操作。
- `enable_default_file_manager` 调用 launcher 部署，然后写入真实注册表，随后才读取并写入备份。
  进程异常终止、电源中断、写入失败或多副本同时启用均可能留下无法准确恢复的状态。
- `windows_installation.rs`、`default-file-manager-common` 与内嵌 launcher 使用上游固定
  目录/文件名，迁移和清理甚至会触及上游旧目录。不可直接用于独立 Personal V2.1。
- launcher 可在目标丢失或 spawn 返回失败时尝试恢复并启动 Explorer，但 spawn 成功不能证明
  已成功接收路径、导航或显示主窗口；缺失完整备份时清理自身命令值也不能等价还原原状态。
- Microsoft 官方的 Shell verb 扩展机制说明如何增加静态上下文菜单及指定文件类型默认 verb，
  但不保证替换 Explorer 内部新窗口 CLSID 或全局 Win+E，更不保证所有普通文件夹打开场景、
  程序文件对话框或跨 Windows 版本均会路由到第三方应用。官方 Windows 11 默认应用机制主要是
  文件类型和协议；未找到足以替代本需求且有可靠恢复保障的官方全局文件管理器设置。
  因此不采用未经验证的 Explorer 命令/CLSID 重写。

官方资料：

- Microsoft Learn：[Creating Shortcut Menu Handlers](https://learn.microsoft.com/en-us/windows/win32/shell/context-menu-handlers)
- Microsoft Learn：[Windows app defaults platform](https://learn.microsoft.com/windows/apps/develop/windows-integration/default-apps-platform)
- Microsoft Support：[File Explorer in Windows](https://support.microsoft.com/en-us/windows/experience/fileexplorer/file-explorer-in-windows)
  （文档描述 Win+E 打开 Explorer，而非第三方文件管理器注册接口。）
- Microsoft Learn：[GetSystemWindowsDirectoryW](https://learn.microsoft.com/en-us/windows/win32/api/sysinfoapi/nf-sysinfoapi-getsystemwindowsdirectoryw)

## 独立“使用 Sigma 打开”右键菜单替代方案（代码已实现，原生门禁关闭）

根据 Microsoft 官方文档，文件系统目录的 `Directory` 类型可以注册独立静态 verb。
因此新增独立命名空间的实际后端实现，方向不同于管控风险更高的全局默认文件夹覆盖：

- 唯一目标是每用户 `HKCU\SOFTWARE\Classes\Directory\shell\com.sigma-file-manager.personal-v2-1.open`。
  不创建/修改标准 `open` 或 `explore` verb、不设置 `shell` 的默认值、不修改 CLSID、
  Win+E、Drive、Folder 或其他应用的处理器。另读取同名 HKLM 路径，仅为拒绝覆盖潜在冲突。
- 标签为“Open with Sigma Personal V2.1 / 使用 Sigma 打开”，直接引用当前本地 EXE 的绝对路径，
  使用 Windows 静态 verb 的单个目录参数，不调用命令解释器；拒绝不安全/模糊的可执行路径。
  它不是默认管理器替换。若未来启用后移动或删除 EXE，该菜单可能过期，但 Explorer 的原有打开方式不受影响。
- 使用独立目录 `%LOCALAPPDATA%\com.sigma-file-manager.personal-v2-1.default-file-manager\`
  下的 `recovery-journal-v1.json`，仅在用户主动启用后执行 exclusive-create、flush、回读验证，
  预记录原键不存在与独立目标实例身份。独占文件句柄协调多个本版进程。
- 只创建预检为不存在且 Windows 返回“新建”的产品键；标记归属后逐步写入标签和 command；
  每个步骤前后核对准确类型/字节/子项。恢复只删除已验证归属且结构正确的自身键，
  禁止递归删除，绝不删除父键。未知值、未知子键、缺失 journal、其他实例、外部变化均停止并保留记录。
  创建空键与写入所有权标记之间仍有中断窗口，此时保守拒绝自动删除无归属的空键，
  不能承诺一键复原不确定状态。且 Win32 读取再写入并非原子 CAS，外部竞争窗口仍需专用环境验证。
- `personal_directory_verb.rs` 的同一 enable/restore 状态机由生产 Windows adapter 与纯内存 mock 共用。
  `personal_directory_verb/windows_backend.rs` 是真实 native adapter 代码，
  但模块内的固定构建时 `NATIVE_VALIDATED=false` 使注册和恢复均故障安全拒绝。
  不存在环境变量、调试模式或命令行参数绕过。此门禁将在已获单独授权、独立原生测试完成后
  再作审查；当前 Windows 运行不能注册，设置页明确显示“待独立 Windows 验证”。
  本版实际原生流程未经编译、应用门禁保留，不把 mock 成功当成实际注册成功。

## 全局默认文件夹恢复契约（仅测试模型）

`src-tauri/src/default_file_manager/personal_recovery_model.rs` 是 **只在 cfg(test) 编译的内存测试模型**，
不是可执行的 Windows 注册或恢复实现。没有调用 Win32 注册表 API，也没有从真实路径读取/写入。
模型用抽象槽位和不透明原始数据、独立命名空间 `com.sigma-file-manager.personal-v2-1`、
版本和实例标识描述未来适配器必须满足的条件：

1. 先确认独立实例、现有状态和持久恢复记录，保存原值与目标值并读回复核，
   在第一次写入前保证完整 journal 已落盘。真实适配器必须提供经过验证的耐久 flush/锁机制。
2. 写入前再次核对原值，逐个槽位执行条件写入。模型的 compare-and-exchange 契约
   比 Windows 普通读取再写入更强；本模型不声称已证明 Win32 提供这样的原子操作。
   外部竞争状态必须拒绝修改，保留 journal。
3. 发生中断时，仅在所有槽位都等于原值或确切目标值时尝试恢复，并对每个槽位再次确认。
   恢复后必须重读验证，再删除 journal；缺失、损坏、其他实例、外部修改均不能猜测恢复。
4. 若未来开发全局默认文件夹能力，必须为其单独命名独立 launcher、备份与互斥锁，
   不与上述独立右键 verb 的 journal 混用。当前均未创建，且不复用上游 launcher、
   备份或注册清理逻辑。
5. 未来 launcher 必须核对当前实例、目标 exe、命令参数和有效备份；不拼接用户路径到 shell
   字符串。仅有进程 spawn 成功不足以证明实际处理成功，需可验证交接确认及超时后的 Explorer
   回退。在没有验证这些条件前，保持后端拒绝注册。

## 后续独立 Windows 验收（尚未执行）

先在**专用隔离测试用户/虚拟机**，且由用户明确选择该功能后，再评估普通文件夹静态 verb
与 Windows 版本兼容性；Win+E 不使用全局快捷键劫持、注入、Explorer 替换或其他未经支持的方式。
必须独立完成：

- 先运行以下 **纯内存测试**，无实际注册表访问、无需更改门禁，覆盖真正使用的
  右键 verb 状态机以及未来全局默认恢复契约：
  ```powershell
  cargo test --locked --manifest-path src-tauri/Cargo.toml --lib default_file_manager::personal_directory_verb::tests
  cargo test --locked --manifest-path src-tauri/Cargo.toml --lib default_file_manager::personal_recovery_model
  ```
  其中右键模块的测试包含固定 gate=false 的断言。它们与用户电脑注册表无关；
  仅通过纯测试并不解除原生 gate。候选 EXE 实机验收中应只验证关闭态及用户主动点击 Explorer 后备，
  不手工更改 gate，也不试写真实 HKCU shell。
- 要证明实际适配器，须另外建立私有测试 hive 或专用一次性 Windows 测试用户/VM，
  在不连接系统 shell 的测试后端下注入隔离 root key（不能用环境变量重定向真实 HKCU），
  完成注册、移除、故障、冲突、中文空格、路径移动等测试。该 native 适配器测试尚未执行。
- 在模拟/隔离 registry hive 上验证预写 journal、断电/进程终止、journal 损坏、外部并发编辑、
  多实例、其他管理器共存及完整原始数据恢复；无效快照时宁可保持现状，不擅自清理。
- 原生 Windows 上验证启动器签名/目标身份、中文空格及长路径、移动便携目录、删除目标、
  正常接收导航确认、启动后崩溃与超时；真实 Explorer 回退不依赖由 Sigma 更改的默认关联。
- 一键恢复仅在确切拥有且 journal 有效时可触发；验证前后值并保留错误证据。
  先后分别测试普通文件夹、Win+E（若发现可靠支持）及其他应用文件对话框不受影响。
- 只对明确同意的范围启用；应用本身默认关闭。不改变安全管控、认证或企业策略。
- 本次云端 Vitest 设置组件 10/10 通过，包括无真实默认修改/Win+E 修改、门禁关闭、
  明确点击才调用 Explorer、模拟未来可用状态的确认/撤销、冲突时禁用；
  仍需 Windows 实机编译并验证 Explorer 后备按钮。云端未安装 Rust 编译器，原生纯内存测试尚未执行。
  测试模型不是 Windows 系统集成验收通过的证据。
