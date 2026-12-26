# Personal V2.5 普通文件夹与右键菜单集成（普通 Win32 注册表恢复协议）

## 原生验证背景

V2.4 最初的 KTM 方案在实际 Windows 标准用户隔离测试 393/395 中，两项原生注册表测试均因 6801 ERROR_RM_NOT_ACTIVE 失败（普通 HKCU Software 的 transacted open）。没有启用服务、改系统策略或跳过失败。V2.5 保留 V2.4 随后采用的**普通 Win32 注册表实现**，不是假称 KTM 成功或静默回退。此实现是持久化 write-ahead + 精确阶段验证 + 明确恢复的协议，**不具备跨无关第三方进程的原子 CAS 保证**，两项一键恢复也不是一个原子提交。

普通目录默认和右键菜单各自可选。首次启动、状态查询不写注册表；只允许 Personal V2.5 Windows standalone release 主设置窗口明确操作。Debug/isolated WebDriver 不允许真实注册表集成。Win+E 保持系统现有行为，不拦截、不替换 Explorer，不使用 CLSID/DelegateExecute 接管，不改变其他应用的保存/打开对话框，不提权。

## 独立记录与阶段

**跨版本隔离：** V2.5 不识别、不恢复、不删除 V2.4 的 verb、私有日志或所有权。若旧版注册仍存在，先从原 V2.4（或可信同版本副本）明确恢复原状态，再启用 V2.5；不同时操作跨版本集成。既有 V2.4 默认是非本版默认，V2.5 将拒绝覆盖；旧右键项也不会被 V2.5 删除。以下仅说明注册的既有机制，新版本仍须原生与真机验证。

- 固定写入 HKCU\Software\Classes\Directory\shell\com.sigma-file-manager.personal-v2-5.default 和 .open；仅普通目录默认明确启用时设置该 shell unnamed 默认。右键菜单不写默认 selector。
- 静态命令严格为 `"<已验证的绝对本地固定磁盘 EXE 路径>" --personal-folder "%1"`。不通过 shell 脚本、不接受任意命令或设备路径。移动 EXE 后，可用另一正常 Personal V2.5 便携副本的恢复按钮恢复准确登记，不要求旧 EXE 还存在。
- HKCU\Software\SigmaPersonalV25ShellIntegration 下两个独立 REG_BINARY 值 folderDefault/contextMenu；每个 Record 有版本、完整原始 selector 类型及字节（含缺失）、GUID 所有者、目标、原标准 machine/user/merged handler fingerprint、原父级存在情况、共享父级所有者 marker 和 durable phase。普通注册表原生写入后调用 RegFlushKey，再读取准确记录；在首次写 shell 前必须先持久化 Enabling。Active 仅在完整 command、真实 HKCR 有效 verb / 默认值和 unrelated guard 均验证、刷新后才能写入；Restoring 必须在任何默认恢复/静态 verb 删除前持久化。ACTIVE 后的外部删除/改动不是中断状态，一律 conflict。
- 使用文档化 RegCreateKeyExW 的 lpClass 在新 key 创建时放入 GUID 所有权，并用 RegQueryInfoKeyW 校验。若 Windows 未保存 class，停止，不推断或删除无法证实拥有的 key。用 ProgrammaticAccessOnly 隐藏未完成或待移除的静态 verb；普通文件夹默认只能在完整 command 已持久化且发布并读回后设置，恢复则先恢复准确原 selector 再删除 own command/verb。新建空 key 和设置隐藏标记之间存在短暂分步窗口，但无 command 且标准已有默认不变；不在隐式/无 canonical fallback 的机器创建任何 verb。
- 仅允许现有有效默认可证为准确标准 REG_SZ none/open/explore（none 必须存在可核实的 canonical open fallback，open/explore 必须有对应固定 canonical command/有效 CLSID 结构），不接受自定义、空字符串、格式错误的 UTF-16 或未证实 handler；拒绝用户层外部 open/explore、Folder 默认异常、机器同名冲突。该结构校验不实际执行系统 handler。
- 每一步前后检查 ownership/default/有效 HKCR 和 unrelated fingerprint，保留已有 Directory/Folder shell 的非产品子键名称、标准 open/explore/command 的准确 unnamed 值和 DelegateExecute / ExplorerCommandHandler 值及子键名称。只读这些必要字段，不执行其内容。新建 HKCU Directory/shell 父级后先验证未发生 merged view shadowing，再创建 verb；若 shadowing 发生，只回收 journal 中准确 owner class 的空父级，不删除任何原有或新出现的其他内容。
- 两项共享新父级所有权 marker，第二项继承，最后一项恢复后只删除确切由本程序创建且为空的父级。预存父级保留。原值类型/字节或缺失精确保留。ContextMenu restore 从 Active 进入 Restoring 时捕获当前 selector，因为独立 FolderDefault 合法开关可能已经改变历史 selector；保留首次登记时值作为审计，菜单始终不写 selector。
- 普通写入间的中断由下一次状态检查识别。Enabling/Restoring + 准确 durable record + 匹配的 owner class/许可前缀 = recoveryRequired；其他情况 conflict，不猜测所有权，不覆盖未知变化。另一项在 pending 未恢复前不可变更；一键恢复先处理中断项再重读后处理剩余项。当前操作失败时仅在所有权仍明确的情况下尝试精确原状态恢复；若无法验证，则保留记录供显式恢复。启动不做任何自动恢复。
- 独立全局命名 mutex 防协作的多个 Personal V2.5 进程交错；Registry open 使用文档化 RegOpenKeyExW REG_OPTION_OPEN_LINK 并拒绝意外链接；准确状态对比及刷新缩小外部竞争窗口，但不能保证防同用户恶意并发修改链接或在检查与写入瞬间抢占。任何未知变化停止，报告实际结果。完成变化后标准 SHChangeNotify(SHCNE_ASSOCCHANGED)，不强制 Explorer 重启。
- registered 只表示准确静态 verb/有效 registry 状态已核对，不代表实际 Windows Explorer 双击或菜单接收已通过。recoveryRequired 表示中断或准确登记目标不再匹配当前便携 EXE；enabled 反映目前可证实的登记/selector 状态，不是实际启动保证。

## Windows 原生测试

在独立 V2.5 源码正常 Windows Rust/MSVC 环境：

```powershell
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib personal_shell_integration::tests
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib personal_shell_integration::windows_backend::tests
```

纯模型验证独立开关、标准显式 fallback、原值类型、外部变化、pending 优先恢复、移动 EXE 和拒绝异常。Windows 原生测试仅 HKCU\Software\SigmaPersonalV25Test\<新 GUID> 下真实普通注册表 API；使用实际 class/RegFlushKey、分阶段故障注入、fresh handles 模拟中断恢复、两项独立顺序、ACTIVE 外部删除冲突、坏类型/foreign open 拒绝和预存在的 REG_SZ 默认精确恢复。它不读写真实 Classes 或 HKCR，不执行任何 synthetic command，不发送 Shell 变更通知；模拟合并视图只用于独立夹具，不冒称实际 HKCR 通过。成功只非递归清理明确测试自建的叶和空根；失败可能保留唯一合成测试根供排查。

## Release 真机验收（另外明确授权的普通用户会话）

先核对 EXE SHA256、独立目录及初始状态。默认应为关闭；若 API/权限/显式默认/fallback 无法核实，标记 BLOCKED，不改变系统策略或第三方设置。

- 仅在独立合成普通目录上明确启用右键，确认实际菜单（Windows 11 可能在显示更多选项）打开正确路径且原普通双击不变；单独关闭。
- 明确启用普通文件夹默认；确认实际合成目录双击（中文/空格含义完整）、Explorer 后备打开正常，Win+E 保持系统现有行为；不要接管或执行额外命令。
- 两项分别启用/关闭、正常退出重开、明确一键恢复，核对原始 selector 类型/缺失及标准 Explorer 功能，核对原其他版本未变。若剩余 conflict 直接报告，禁止强制覆盖。实际移动/中断测试只在独立候选和明确授权的隔离条件中操作；不得人为改真实第三方注册表制造冲突。
- 原生 synthetic test 或注册表 readback 通过不等同于实际 Explorer 交互通过；分别记录。

### 官方参考

- [Microsoft 静态 shell verb](https://learn.microsoft.com/en-us/windows/win32/shell/context-menu-handlers)
- [Microsoft RegCreateKeyExW](https://learn.microsoft.com/en-us/windows/win32/api/winreg/nf-winreg-regcreatekeyexw)
- [Microsoft RegQueryInfoKeyW](https://learn.microsoft.com/en-us/windows/win32/api/winreg/nf-winreg-regqueryinfokeyw)
- [Microsoft RegFlushKey](https://learn.microsoft.com/en-us/windows/win32/api/winreg/nf-winreg-regflushkey)
- [winreg 0.56](https://docs.rs/winreg/0.56.0/winreg/reg_key/struct.RegKey.html)
