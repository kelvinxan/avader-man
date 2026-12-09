# natural-TTS SAPI · 4.0 第一阶段开发记录

日期：2026-12-07。分支：develop/4.0，基于 34f9c31。版本：4.0.0-dev.1；开发样机，不代表 3.0 收尾或 4.0 正式发布验收完成。

## 分支与交付

分支安排见 [分支规划](../branch-strategy.md)。3.0 保留收尾，4.0 开发本地文章问答，4.5 尚未建分支。代码同步 Gitee、GitHub；资源只推 GitHub resouce。

资源锁定 d4eba1d9ca51d5eb00c2be4a41545f74f1ee503a，版本 resources-2026-12-07.2，共 188 个文件、约 310.5 MiB，按内容去重后 123 个对象。新增资源上传到 LFS 成功，3.0 仍锁定旧提交 ef0e8c0。

采用可获得官方 Windows CPU x64 二进制的 whisper.cpp 1.8.3（不是宣称采用最新引擎）；下载归档 SHA256 已核对 GitHub 发布元数据。模型为 tiny.en Q5_1，约 31 MiB，Hugging Face 修订 5359861c739e955e79d9a303bcbc70fb988958b1，SHA256 已核对上游 LFS 元数据。只带 CLI、所需 DLL 和三个 MSVC x64 DLL，没有 CUDA 或完整训练环境。来源和文件哈希在资源清单中，许可随安装包与离线包保存。

## 已实现

- 作品页增加“文章语音问答”，打开 /qa?id=作品编号，可切换作品和限定章节。
- 浏览器 getUserMedia + AudioWorklet 采集麦克风，通过 OfflineAudioContext 重采样为 16 kHz 单声道 PCM WAV；最长 20 秒，支持取消和麦克风断开提示。
- 本地 CPU 识别，英文文字可编辑、重新搜索；录音仅进入临时目录，处理结束后清理。不调用外部识别 API。
- BM25 风格的关键词候选排序，显示最多三个原文段落与章节位置。目前明确要求点击候选确认，未接入语义模型，不将排序分数当作答案概率。
- 未找到候选时显示并语音播报固定英文回复；识别器未准备、忙、超时或识别失败分别报告，不冒充文章无答案。
- 点击候选后从服务器重新读取原文，分片调用现有 SAPI；回答声音保存到 data/audio，重复播报复用缓存，客户端不能提交任意文字冒充原文。
- 请求校验作品修订和原文摘要；生成期间文章改变也会拒绝返回旧回答，已完成音频仍保留缓存。
- 新问题、停止或切换作品会作废旧前端请求与播放，识别进程可取消；普通退出服务时清理所属识别进程。正在执行的 SAPI 片段允许生成完成，结果不再抢播。
- 扩展资源恢复脚本支持 asr、whisper-cpp-x64；离线资源包和 4.0 安装器包含新运行库。Python 产品运行仍不增加第三方 pip 依赖。

## 验证记录

1. test_article_qa 共 10 项通过：范围限定、原文候选、未找到、禁止客户端替换原文、逐片播报、修订与内容校验、生成中修改、WAV 约束、缺失模型和取消先到。
2. 既有 test_chapters、test_management 各 4 项通过，总计 18 项；按现有测试隔离要求分别执行。
3. 本机 i7-13700KF：Aria 生成的 “When does the library open?” 经本地 ASR 返回正确文字，一次识别含模型加载约 0.624 秒。仅为合成音频和当前电脑测量，不代表真人口音、课堂噪声或低配机表现。
4. Chrome 自动化：使用模拟麦克风设备输入同一 WAV，实际走录音、重采样、HTTP 上传、本地 CLI 识别、原文候选流程；识别到 library 问题并命中候选。模拟音频循环导致录音中出现重复问句，识别结果也包含重复；未将它记为真人测试。
5. 浏览器检查：关键词候选、真实 Aria 原文播放、未找到语音回复、录音取消、停止播报、390px 无横向溢出、无 JavaScript 运行错误。测试服务使用独立 data，不修改个人作品。
6. 资源清单校验 188 项通过，资源工作树 git lfs fsck 通过；官方新资源下载和 LFS 上传已验证。没有将旧网络下未完成的全量 LFS 回下载写成已通过。
7. 从 Gitee 新克隆 develop/4.0 到 build/fresh-v4，解压 4.0 离线包后 188 项校验通过，独立副本的本地识别返回正确英文（一次约 0.578 秒）；实际取消正在运行的原生识别进程通过，无遗留子进程。没有在新副本注册路径来替代另一台实体机器安装验收。
8. 4.0 Windows x64 安装包构建通过；尚未在另一台实体电脑完成全新安装与麦克风验收。

浏览器自动化使用当前机器的开发工具与模拟设备，它们不是产品运行依赖。截图和临时测试数据留在 build/qa-verification，未进入 Git。

## 本机与异地测试

```powershell
git clone -b develop/4.0 https://github.com/kelvinxan/avader-man.git
cd avader-man
python scripts/configure_remotes.py
python scripts/fetch_resources.py
python scripts/fetch_resources.py --verify-only
# 以同一 Windows 用户打开管理员 PowerShell，注册本机音色
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\avatar-basic\setup-natural-voices.ps1
.\avatar-basic\启动.bat
```

GitHub LFS 网络受限时，改用 dist/resources-2026-12-07.2-windows-x64-offline.zip，解压到新克隆根目录，再执行 --verify-only。具体命令和依赖见 [异地说明](../remote-development.md)。

关闭原工作室的后台或托盘进程后再启动新版本，避免仍使用旧服务。创建或选择英文文章，点击“文章语音问答”，允许浏览器麦克风授权；也可以直接文字提问。录音设备故障不会阻止文字问答。

运行测试：

```powershell
cd avatar-basic
python -m unittest test_article_qa -v
python -m unittest test_chapters -v
python -m unittest test_management -v
```

安装器沿用既有产品 AppId，属于同一产品的升级，不是 3.0 和 4.0 并排安装方案。安装产物名称固定 natural-TTS SAPI；用于开发并行时采用独立工作树和数据目录。安装包输出 dist/natural-TTS SAPI-4.0.0-dev.1-win-x64-Setup.exe，并带 SHA256 文件。

## 下一阶段

- 3.0 原定完整备份恢复、三种人物素材、设备检测和真实教学机验收仍在 develop/3.0 收尾，本次没有将其标记完成。
- 4.0 英文语义检索、答案存在性与自动播报门槛，重点检查同主题无答案、否定、歧义及同义改写；当前关键词检索可能漏掉换一种说法的问题。
- 当前识别每次启动 CLI 并加载模型，后续对比 base.en、Vosk、常驻工作进程与低配性能，再确定默认模型；尚无课堂准确率结论。
- 增加静音/噪声与识别质量判断；当前仅基础 WAV 检查与全零静音拒绝，不能保证噪声不会被误转写。
- 问答目前是独立工作室页面，尚未嵌入文章连续播放画面，因此没有实现“打断正在演示的章节并恢复位置”。
- 角色沿用内置卡通 SVG 和待机/讲述动效；不宣称完成 3.0 自定义 GIF、序列帧和视频体系。
- 检索索引暂为即时构建，无向量数据库；保留现有 SAPI 缓存键兼容，完整声音引擎版本规范仍需后续整理。
- 完成另一台 Windows 电脑、实体麦克风、旧 CPU 和断网全流程验证。API 延至 4.5。

## 2026-12-09 · dev.2 人物素材

新增三种素材导入、作品绑定、统一播放器及离线导出，已创建小伴三套本地案例。此项替代前述“角色仅使用SVG”的阶段状态。三种格式和直接GIF/视频上传已通过独立浏览器验证，24项单元测试通过；整体备份、教学机验收和更深入的素材管理仍未完成。见 [人物导入与案例说明](character-import.md)。

## 2026-12-09 · dev.3 编辑与进度

修复自动保存替换对象造成旧文本框修改失效的问题，补充自动按句子拆小段、语音生成进度与折叠详情、工作室和问答页脚真实dev版本。25项单元测试及浏览器回归通过，新增带项目/PID核验的开发重启脚本；本轮不打包。操作与验证见 [开发工作流](../dev-workflow.md)。
