# 开发重启与编辑回归

日期：2026-12-09；当前源码 4.0.0-dev.3。本轮不打包，原有 dev.2 安装包不含本轮修改。

## 修改后重启

双击 avatar-basic/重启开发.bat：自动查找 18765 端口，核对 API 返回的数据目录属于当前项目、进程为 Python server.py，停止该进程并隐藏启动新服务，然后打开工作室。没有旧服务时直接启动。不会批量结束所有 Python 进程。

有排队或生成中的语音任务时脚本会拒绝停止，请先完成或在管理中心取消任务。脚本不删除作品、音频或任务文件；当前进程尚未保存的网页输入应先等待保存完成。

项目根目录打开 PowerShell，可先只检查：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\avatar-basic\restart.ps1 -CheckOnly
```

输出包括识别到的 PID 和实际运行版本，不执行停止或启动。需要手动指定 PID 时，先查询：

```powershell
Get-NetTCPConnection -State Listen -LocalPort 18765 | Select-Object LocalPort,OwningProcess
```

假设查到 PID 为 12345，则执行下面命令（将数字换成当时实际 PID，不能沿用旧 PID）：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\avatar-basic\restart.ps1 -ServerPid 12345
# 不自动打开网页：附加 -NoBrowser
# 使用其他端口：附加 -Port 18766
```

指定 PID 仍须通过端口、项目数据位置和进程类型检查；检查失败会退出，不尝试结束其他进程。日志仍在 avatar-basic/server.log、server-error.log。不要用其他 Windows 用户身份启动后再混用该用户的音色注册配置。

本轮实际执行过 -CheckOnly 并通过；没有代替用户执行真实终止和重启。重启后看页面左下角 dev 版本号确认加载了新代码；只有刷新网页不能更新内存中的后端。

## 编辑与语音进度变化

- 自动保存保留当前编辑对象，只同步服务端修订和语音统计，避免文本框继续修改已脱离作品的旧对象。保存期间继续编辑、再增加段落也会进入后续保存。
- 粘贴追加按句子、换行自动拆成小段；中文句号不要求后接空格，超长句分到最多260字符。不覆盖已有段落，超过单章1000段时提示分章。不会对已有段落自动重排或改写。
- “准备当前章节”改名“生成当前章节语音”，整作品按钮也明确为语音生成。已有相同文本、音色与语速的声音继续复用。
- 默认显示状态与进度条。百分比是已处理片段，不是音频时长估算；失败会标明失败数量。展开“查看生成详情”可查看片段文字、状态和错误。管理中心保留取消、恢复操作。
- 普通轮询使用轻量任务列表，只有展开管理中心才读取完整诊断；避免每次更新进度都扫描整个音频库。
- 工作室与问答页面页脚读取后端实际 dev 版本号。

## 回归验证

单元测试按现有模块隔离要求分别运行：

```powershell
cd avatar-basic
python -m unittest test_chapters -v
python -m unittest test_management -v
python -m unittest test_characters -v
python -m unittest test_article_qa -v
```

共25项通过。浏览器额外验证自动保存后编辑再添加段落、延迟保存响应时继续编辑、刷新后原文持久化、中文/英文/长句拆小段、页脚版本、真实 SAPI 任务的进度及默认折叠详情。混合语言样本使用英文 Aria 时部分中文片段生成失败，进度和详情正确反映失败，没有当作全部成功。

scripts/verify_editor.cjs 是可重复执行的浏览器回归。它创建独立测试作品，不修改已有作品，但会生成测试音频；推荐对独立数据目录的测试服务运行，不要当作只读检查。Node 20+、Playwright 和 Chrome 仅为开发测试依赖，不是产品运行依赖。

```powershell
# 已在本机测试工具环境验证。其他机器先安装开发工具：
npm install --prefix build/browser-tools playwright
$env:PLAYWRIGHT_MODULE = (Resolve-Path build/browser-tools/node_modules/playwright).Path
node scripts/verify_editor.cjs http://127.0.0.1:18770
```

18770 必须是已运行的独立测试服务，脚本不会自动启动它。可用另一个 Git 工作树，在其独立 data 中运行 `python server.py --port 18770`。验证产物位于 build，不进入 Git。

## 前端修改与版本约定（2026-12-11）

纯 HTML、CSS、前端 JavaScript 调整不升级 dev 版本，也不重启后台。保存作品后使用 Ctrl+F5 刷新即可。Python 后端、模型接口或新增持久化字段等改动另行说明是否需要重启；不再把纯前端变更统一描述为新 dev 版。

### 2026-12-11 前端交互调整

标题旁说明按基线对齐。工作室状态统一为顶部居中Toast，最后一条消息显示2秒后淡出；保留无Popover支持的浏览器回退。人物导入由按钮打开右侧抽屉，支持关闭、Esc和遮罩关闭。背景采用隐藏文件选择器，由“导入背景图片”按钮触发；“重置背景”清空背景图并保存，反馈使用Toast，不再显示原生文件状态及背景hint。已在独立测试服务验证导入保存、预览更新、重置、抽屉和窄屏。纯前端改动，版号保持不变，不打包、不重启后台。

### 声音和播放控件整理

移除上一步/下一步；音色选择按中文与英文分组，多语言或其他兼容包放在英文组并标注语言，第三页微调和声音库也沿用分组，原默认音色保持不变。声音适用提示放到卡片标题旁；跨章播放位于章节间隔右边；新作品默认设置按钮移到播放与存储标题右侧。浏览器分组与位置验证及工作室回归通过，纯前端修改，不升级版号。
