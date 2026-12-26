# Personal V2.5：累积开发基线和验收范围

Personal 版本是基于 GPL-3.0-or-later Sigma File Manager 的独立个人修改版，并不是官方 Sigma release。保留 LICENSE、上游代码与资产原有版权/署名/声明及原项目链接。本版本直接延续修改，不重新从官方原版覆盖旧功能。公开仓库仅接受经过检查的干净源码快照和合成测试；不带任何实际用户配置、真实工作资料、私有视频或私有 Git 历史。

## 累积版本来源（历史证据，不代表 V2.5 已实测）

| 个人候选 | 已冻结的来源提交 | 关键已有内容及历史验证 |
|---|---|---|
| V2 | `aecb02344deafa19ac0c0080be6366097f492477` | RustyFiles 式侧栏、独立导航、文件篮、左右分屏、多级列、左键框选、搜索、布局密度、会话和安全文件操作；Windows 前端1540、原生347通过 |
| V2.1 | `4fb7a049ed95d75f59aba6adc1e38d55ef537c81` | 侧栏/列宽、容量色、标签终端、MD5、布局原功能；Windows 前端1574、原生380通过 |
| V2.2 | `c81f16077d8a5ed190cc18c2a8e1829828c634f3` | 标签/操作布局、MD5真正非递归计算及文件修改过期、网络路径标准拖放；真实 Windows GUI 历史10项适用通过、独立 native drag crate 8项；真网络拖到终端仍未验收 |
| V2.3 | `6763511f7495fda358858f7802d8ff2acbcbb4f5` | 通顶侧栏、独立树、清爽标签栏、地址和工具栏、全局字体实时/持久化/恢复；真实 Windows 新版 GUI 8项适用通过（另3可选跳过） |
| V2.4 Fix1 | `2b2209d69a1aadf6c284e5177ca03c8263c6cbda` | 两项普通目录集成独立恢复、持久化日志，保留 Explorer、系统 Win+E、外部冲突拒绝。实际 Windows 首版 KTM 6801 失败2项未掩盖；Fix1 Windows 原生401/401（集成专项16/16：11纯模型+5真实隔离注册表），实际 WebView2 GUI 12/12适用（集成保护1、layout/MD5/font8、历史导航3），3项网络/UNC/剪贴板可选未测；Release/Vite通过。实际第三方默认处理器存在冲突，正确拒绝覆盖，未修改真实全局默认。 |
| V2.5 基础修复 | `22b3bae37fbff12d44ae9ed211cbb88e8a33b2bc`（直接父 `2b2209d…`） | 启动和框选修复，云端前端1659/1659，Node6/6；本地Windows尚未验收。 |
| V2.5 重构 | **直接延续已冻结基础修复 `22b3bae37fbff12d44ae9ed211cbb88e8a33b2bc`** | 六视图、工具栏、目录大小、右键、设置和动画增量，真实Windows新结果不能以历史版本替代。 |

## 本版核心修复与边界

1. 新建个人配置的旧迁移曾把缺失框选开关写为 false，覆盖运行时默认；现在缺失值正确默认启用。显式 false（包括无法确定来源的旧导入配置）仍保留，用户可在设置→文件与布局→文件视图启用，避免猜测并覆盖用户选择。细节列表独立宽列在横向滚动时用实际行几何判定可见右半区域，横向边缘自动滚动不再重复计算位移。保持文件名/图标拖拽、选中行多文件拖拽、Ctrl/Shift、普通单击、网格空白框选。
2. 启动从恢复目标路由与会话 metadata 开始，不挂载临时主页/旧目录后再重建；避免恢复当前标签与实际文件列表重复枚举，多个首屏请求合并同一在途磁盘信息读取（不缓存过期结果）。保持明确目标文件夹和系统入口、全部标签/分屏状态、玻璃材质及慢/错误路径明确反馈。协调原生窗口首显与恢复 frame，不伪造早显/首屏已就绪；启动进程过慢时有界 fallback 显示真实加载/错误，而不是无限隐藏窗口。
3. 仅显式 `--personal-startup-profile` 启用本地数字计时记录（固定 phase 与单调 elapsedMs），不发遥测、不记录用户名/实际目录/命令参数，不自动上传。真实首盘显示和内容标记加外部 `IsWindowVisible`/`Responding` 度量，不等价物理鼠标交互。真实 GUI 独立 E2E 仍为必须。此前版本没有同口径内容标记，不能伪造改进百分比。
4. V2.5 独立配置、EXE 和注册表命名空间；仅复用 V2.4 的已实现恢复协议，不自动接管、不迁移或恢复旧 V2.4 所有权。若 V2.4 曾启用系统集成，应打开原 V2.4 自己恢复；V2.5 检测外部冲突后拒绝覆盖，Win+E 留给 Windows，原 Explorer 后备、文件篮、标签、多级列、树、MD5、字体、颜色、拖放、会话及安全撤销全保留。

## 每次更新都必须重跑的门禁

| 验收范围 | 自动化入口 | 真实状态说明 |
|---|---|---|
| 所有历史前端功能：界面、侧栏/树/多级列、标签/分屏、字体、密度、文件篮、快速过滤/搜索、MD5、选择、路径、安全文件操作与恢复 | `npm run ts`, `npm run lint:check`, `npm run test:unit:run -- --maxWorkers=2`, `npm run build-only` | 完整 suite，不替换为新增专项 |
| Native 全量、MD5、安全路径、普通静态目录注册恢复的合成特性 | `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib -- --test-threads=1` | 测试只在隔离合成数据/测试注册表根，真实系统全局注册不在此步骤 |
| Windows 原生外部拖放格式/路径 | `scripts/test-personal-v25-drag-native.ps1 -ProbeDirectory <全新独立路径>` | 保持真实生产补丁 Byte hash，只在独立测试副本收敛 lock，8项合成 COM；真实 Y/UNC、终端接收和实际网络文件拖放另需明确授权合成根，默认 NOT RUN |
| 历史真实导航 | `personal-v1-navigation.e2e.js` | 普通权限真实 WebView2 输入 |
| 累积版式、字体、标签、分屏、MD5真实选中文件/非递归整目录/修改过期 | `personal-v24-layout-md5.e2e.js` | 同上，保留同时检查窄窗口与焦点；可选网络/剪贴板未经授权默认跳过 |
| 系统集成安全+可选快捷键默认关闭 | `personal-v24-integration-status.e2e.js` | Debug 只读 actual IPC；正常状态不自动写真实 Classes |
| V2.5实际框选/点击/修饰键/横滚及选中/文件名拖拽取消 | `personal-v25-box-selection.e2e.js` | W3C 指针真实事件，不通过 JS 伪造鼠标，通过持有/移动/释放和合成文件内容校验；不等于外部 OS 拖放/网络接收 |
| 六视图、目录大小、真实动作栏 | `personal-v25-six-views.e2e.js`, `personal-v25-toolbar.e2e.js` | 实际布局选择、独立目录记忆、选择蓝边标、右栏/MD5/文件篮/过滤、单目录和全批字节核实；不启动不必要 LAN 分享 |
| 对象上下文与 Windows 扩展 | `personal-v25-context-menu.e2e.js` | 实际右键、选择及惰性扩展查询，不伪造 OS 原生 popup，不点击危险外部扩展；真实第三方扩展执行须另行核验 |
| 设置搜索/动画/原设置 | `personal-v25-settings-search.e2e.js` | 中英文定位、实际写应用配置，系统注册仍禁用 |
| 真输入性能规模 | `personal-v25-performance.e2e.js` | 100/1000/10000普通文件，真实 W3C 到正确 UI 的 P50/P95；Debug 指标包含驱动，不是 RustyFiles 原生 Release 对比 |
| 实际 Release 启动 | `scripts/test-personal-v25-startup-profile.ps1` | 标准用户独立便携副本、100/1000/10000文件各10子目录、一新 profile+多次关闭/启动恢复同一合成会话；数字阶段与窗口可见/响应，不是物理鼠标证明 |
| Windows Release build 与身份 | `npm run tauri:build:portable -- --target x86_64-pc-windows-msvc --no-bundle` | 独立候选 `SigmaPersonalV25.exe`；检查 SHA；不声称官方签名，不覆盖旧版本。 |

详见 `windows-acceptance.zh-CN.md`、`shell-integration.zh-CN.md`、`github-windows-ci.zh-CN.md`。真实 GUI、网络路径/终端、系统关联和启动时延须按实际证据独立记录 PASS/FAIL/BLOCKED/NOT RUN，不能用历史结果替代本版测试。
