# natural-TTS SAPI · 离线数字人讲述工具

当前开发：`develop/4.0`，第一阶段本地文章问答技术样机。3.0 保留在 `develop/3.0` 继续收尾，尚未标记正式发布。3.0 输入计划见 [修改计划](docs/software-plan-v3-v4.md)，已完成内容和后续阶段见 [3.0 开发记录](docs/v3.0/development.md)。界面显示名可在本机管理设置中调整；安装产品名固定为 natural-TTS SAPI。

异地首次开发：先阅读 [双远程与资源恢复说明](docs/remote-development.md)。代码双端同步，`resouce` 分支仅在 GitHub 用 LFS 保存模型；运行 `python scripts/fetch_resources.py` 恢复锁定资源到 vendor。个人作品和生成音频不通过 Git 同步。

4.0 最新计划：本地麦克风提问、文章检索与原文朗读；低成本 API 延至 4.5。见 [调研与实施计划（Markdown）](docs/v4.0/research-plan.md) / [HTML](docs/v4.0/research-plan.html)。第一阶段已接入本地识别、关键词候选确认与原文朗读，见 [开发记录](docs/v4.0/development.md) 和 [分支规划](docs/branch-strategy.md)。

人物导入已增加 GIF、PNG序列ZIP、MP4/WebM 三种方式，支持小伴资源包和离线演示导出。见 [使用说明](docs/v4.0/character-import.md)。当前源码版本 4.0.0-dev.9，更新后重启后台加载新增接口。

4.0 已验证 dev.8 完整基准包 → dev.9 代码覆盖更新包。依赖不变时使用 `python packaging/build_update.py` 构建累计小包，保留本机运行时、模型和用户数据；安装与限制见 [代码更新测试说明](docs/v4.0/code-update-test.md)。

日常修改后可双击 [重启开发.bat](avatar-basic/重启开发.bat)，支持自动核验 PID 和手动指定。只检查与回归命令见 [开发工作流](docs/dev-workflow.md)。本轮只打磨源码，不生成安装包。

工作室的三页导航与保存保护见 [分页方案](docs/v4.0/workspace-layout-plan.md)；三页布局及预览微调已实施。

后续路线：4.5 可选 API，4.6 [Live2D兼容计划](docs/v4.6/live2d-plan.md)；均不作为基础课前置。教学见[总体大纲](docs/course-plan.md)与[第1课60分钟大纲](docs/lesson-1-avatar.md)。

## 4.0 开始测试

恢复当前锁定资源后启动工作室，在作品页点击“文章语音问答”。也可打开 `/qa?id=<作品编号>`。麦克风支持英文提问，文字可修正；目前候选需要点击确认朗读，语义检索与可靠的自动命中判断仍在后续计划。所有回答使用本地 SAPI，音频继续保存在 data/audio。

另一台电脑：`git clone -b develop/4.0 https://github.com/kelvinxan/avader-man.git`，按 [异地说明](docs/remote-development.md) 恢复模型及注册音色。也可携带 resources-2026-12-07.2 离线 ZIP。

## 版本管理

- `main` / `archive/1.0` / 标签 `v1.0`：开发 2.0 前的 1.0 源码快照。
- `develop/2.0`：章节讲述工作室开发分支。
- `archives/avatar-v1.0-local.zip`：本地 1.0 归档，含运行库、音色模型和归档时的音频数据（不进入 Git）。移到其他目录或电脑后，需要重新注册其中的语音适配器。
- Git 只管理源码和文档。`data`、第三方 `vendor`、日志、截图和导出文件保存在本机，不进入版本历史。
- 主体代码已同步 GitHub 与 Gitee；resouce 资源分支仅在 GitHub 使用 LFS。

## 2.0

需求方案在同一目录：

- [Markdown](docs/v2.0/requirements.md)
- [HTML](docs/v2.0/requirements.html)
- [本轮实现与验证](docs/v2.0/development.md)

双击 `avatar-basic/启动.bat`，打开 http://127.0.0.1:18765 。工作室主入口为 2.0，原 1.0 声音库保留在 `/studio-v1`。

工作室支持作品、章节、段落编辑，CSV 增量导入，英文离线 TTS，场景配置和独立演示包导出。已准备两章示例作品，导出样例位于 `dist/story-v2-demo.zip`。

制作端仍需要 Python、Windows 语音运行环境；导出演示包内嵌音频、背景和人物，解压后在 Edge/Chrome 打开 `index.html` 即可播放，无需制作端环境。

现提供制作端 Windows x64 测试安装包：`dist/ShengbanStudio-2.0.0-test.1-win-x64-Setup.exe`。安装包内置 Python 和七个自然音色，无需另装制作依赖。安装步骤与验证记录见 [安装测试说明](docs/v2.0/installer-test.md)。源码启动方式仍保留。

切换版本前请停止本地服务；Git 切换只影响源码，用户数据与已下载模型不随分支切换。
