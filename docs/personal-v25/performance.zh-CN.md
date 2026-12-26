# V2.5 性能验收：目标超过 RustyFiles，不提前宣称达标

## 三种证据，不能混为一谈

| 证据 | 入口 | 含义 |
|---|---|---|
| Release 启动阶段 | `scripts/test-personal-v25-startup-profile.ps1` | 独立免安装副本实际进程、窗口可见、真实合成目录首屏渲染/可交互标记和 Responding；不是对另一软件的速度结论 |
| Windows WebView2 输入回归和延迟 | `e2e-webdriver/test/specs/personal-v25-performance.e2e.js` | 利用真实 W3C 鼠标/键盘/滚轮，从输入到可观察的目录项、正确选择、菜单或滚动结果，含固定手势时长、驱动往返和轮询开销；Debug 数字不冒充 Release |
| 同机 Release A/B | 下方测量规程 | 同一设备、显示条件、真实输入及同一外部观察方式的两个产品对比；不使用 Sigma 专有内部时钟衡量 RustyFiles |

所有测试目录均为新建合成数据。不能为成绩修改系统安全策略、接管 Windows、常驻后台、跳过之前功能或隐藏启动黑屏。GitHub 托管 runner 如果不是普通 Medium 交互桌面，则原生编译/模型测试可执行，但实际 GUI / 性能为 BLOCKED，不算通过。

## Release 启动（先关闭已有同名进程，脚本不会终止它）

在普通用户交互式 Windows、构建完成后，每个规模使用一个未存在的独立目录：

```powershell
foreach ($n in @(100,1000,10000)) {
  & .\scripts\test-personal-v25-startup-profile.ps1 -Binary 'E:\SigmaBuildCache\publish\SigmaPersonalV25.exe' -OutputDirectory "E:\SigmaBuildCache\perf-start-$n" -FileCount $n -WarmRuns 10
}
```

示例路径按实际候选二进制位置修改。每个规模合成 N 个普通文件和 10 个目录；首次启动新配置，随后完全退出应用后恢复同一已保存合成会话，再次启动 10 次。记录全部阶段、原始样本、进程窗口可见、内容及响应时间，以及首屏可交互 P50/P95（P95 为 nearest-rank、小样本不能说明可靠长尾）。首次新配置只有 1 个样本，不能声称冷启动 P95；Windows 页缓存未人为清理，不能称为重启冷盘。窗口、内容及响应全部核实才记录；意外退出和配置恢复不符直接失败。真实指针操作另测。

## Windows W3C 性能回归（只有 Debug 隔离版）

沿用 WebDriver 的普通 Medium、官方匹配 Edge driver、测试数据目录和拒绝未授权网络访问的保护，不开放 Release 调试端口。

```powershell
$env:SFM_SKIP_TAURI_BUILD_FOR_WEBDRIVER='1'
$env:SFM_E2E_PERFORMANCE='1'
npm --prefix e2e-webdriver run test -- --spec './test/specs/personal-v25-performance.e2e.js'
Remove-Item Env:SFM_E2E_PERFORMANCE
```

每组 100 / 1,000 / 10,000 文件，实际路径输入切换 5 次、文件右键打开菜单 5 次、右半空白真实框选 5 次（固定 125ms 移动，断言正确实际选中项和非文件拖拽）、滚轮 5 次（125ms 固定手势，要求真实可见虚拟行变化），再首次显式计算整个合成文件夹大小（只 1 样本，真实字节数核实）。报告同时记录 WebDriver 往返，绝不偷偷减去它。功能错误、超时、中断、文件异常均失败，不靠 JS 直接调用 Store/事件模拟操作或填写假数值。Node 统计测试保留失败项、拒绝缺样本；真实 OS、网络盘和 Release GUI 测试尚需实际运行。

## 同机同条件正式 Release A/B 验收（与 RustyFiles）

1. 在普通交互桌面、同一个本地 SSD，用 `new-personal-v25-performance-fixtures.ps1 -OutputDirectory <新的合成目录>` 生成 100/1000/10000 的 A、B 两套完全等价文件夹，manifest 有确切计数和字节数。启动候选及用户已正常使用的 RustyFiles 版本（明确记录版本/hash，不安装来源不明文件），各自独立测试配置。两应用使用相同窗口尺寸、缩放、字体等效尺寸、默认详细列表、同名排序、无分组、无自动目录大小，关闭不测的预览/标签/独立树，各自正常轻量动画。不改变原有用户配置。
2. 用同一外部屏幕摄录/高刷新率观察工具，≥60fps（建议120），只录合成窗口和测试动作，保持本地不上传私人内容；确认动作输入时间可观察。两应用轮换 AB/BA 顺序，均关闭当前待测进程后再切换；不要为了某一产品清缓存、关防护、常驻后台或做不同的优化。记录同一设备/系统/磁盘/分辨率/刷新率、驱动与应用版本、缓存状态、捕捉帧间隔。若真实新配置准备方式不同，说明而非比较错位。
3. 每规模每产品每动作需至少 20 个配对样本（先做少量冒烟，不把小样本当完整达标）：

| operation | 相同输入和终止观察 |
|---|---|
| new-profile-start-to-interactive | 新的独立测试配置，从同一已准备合成目录启动到首屏完整且文件项实际可点击；如不能同样直接打开路径，单独记录，不与另一产品混算 |
| restored-process-start-to-interactive | 正常退出后恢复同一合成会话，进程不存在→启动→真实首屏可操作 |
| directory-switch | 地址栏 Enter / 相同目录切换方式，从输入完成到目标 N 项计数正确且首个实际文件行可操作 |
| context-menu | 对同一普通文件实际右键到主要菜单出现、可点；不把空白菜单冒充成功 |
| marquee | 从未选中行右半空白起拖 3 行同样距离/时间，鼠标释放且正确选中项可见；选错/产生文件拖拽为 FAIL |
| wheel | 同样滚轮步数，从真实滚动输入到下一批正确可见文件稳定，记录可见卡顿/掉帧（附加观察） |
| folder-size | 在父目录点击相同未知大小文件夹，至正确字节数；应是首次实际计算，每次使用新的独立测试配置或明确清理两应用**测试专用**大小缓存，不使用缓存值冒充扫描 |

4. 本地手工记每个配对样本为 JSON 下述格式（示例是字段说明，非实测结果）：

```json
{
  "runLabel": "private matched-device run",
  "conditions": "both release binaries; same synthetic fixtures; same ordinary user session and visual capture; versions and settings recorded locally",
  "frameResolutionMs": 8.34,
  "samples": []
}
```

每个样本添加 `product`（`sigma-v25` 或 `rustyfiles`）、`fileCount`、上表 `operation`、从1开始的配对 `trial`、真实观测毫秒 `ms`、`outcome`（`pass` 或 `fail`）。失败必须记录，不能删除。只对匹配同规模同动作同条件的样本进行统计。

```powershell
node .\scripts\compare-personal-v25-visual-bench.mjs 'E:\SigmaBuildCache\measured-private.json'
```

分析器拒绝重复/缺失/错误数值；配对样本不足、功能失败均明确标记。每项中位数和 P95 同时快于 RustyFiles，且差异超过观测误差，才能说该项实测更快。出现更慢的指标继续定位；误差范围内/含混结果不能证明超过。严禁以 Tauri Debug WebDriver 延迟直接对比 RustyFiles 原生 GPUI 的公开营销数字。当前云端仅提供脚本、静态检查与统计单元测试，家中真实 Windows 的 Release 与实际 GPU/WebView2/native 性能待内测。
