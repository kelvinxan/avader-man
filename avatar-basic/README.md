# 声伴 · 方案一基础版

Windows 本地应用：输入文本 → CPU 生成 WAV → 自动保存 → 播放时切换形象状态。无需显卡、API 密钥或第三方 Python 包。

已接入 PC 本地自然音色：美式 **Aria / Jenny / Guy**，英式 **Sonia / Ryan**，中文 **晓晓 / 云希**。默认优先 Aria；慧慧和 Zira 仍可选择。当前机器已完成 x64 适配器注册。运行库、模型路径及迁移说明见 `NATURAL-VOICES.txt`，迁移到其他目录或电脑后需重新注册适配器。已有 WAV 可直接复制使用。

英文模型包来自适配器项目 Wiki 列出的兼容版本，原包保存在 `vendor/voice-packages/`，下载地址和本地 SHA256 记录见其中的 `english-manifest.json`。这些是本机推理模型，正常生成无需联网，不新增 Python 第三方依赖。运行中的服务用 `python verify-english-voices.py` 可复测五个英文音色，结果写入 `verification/english-five-results.json`。

## 启动

双击 `启动.bat`，浏览器打开 http://127.0.0.1:18765 。需要已安装 Python 和可用的 Windows 桌面 TTS 音色。本机检测到 Microsoft Huihui Desktop（中文）和 Microsoft Zira Desktop（英文）。系统音色的自然度有限，之后可替换 TTS 后端。

手动前台运行：在本目录执行 `python server.py`，按 Ctrl+C 停止。也可指定 `--port 8766`；启动脚本使用固定端口 18765。通过启动脚本运行的服务在关闭页面后继续运行，以便调用音频；重启电脑后再次双击即可。

## 保留的文件

- `data/audio/<id>.wav`：实际语音文件，可复制、备份，服务关闭后仍能使用。
- `data/audio/<id>.json`：原文、音色、语速、生成时间、时长、音频链接、磁盘路径。
- `data/media/idle.webm` / `.mp4`：导入的待机视频。
- `data/media/speaking.webm` / `.mp4`：导入的说话视频。

文本（去除首尾空白）、音色、语速、引擎版本相同，会使用相同 SHA256 编号并复用音频。刷新或重启不清空声音库，不会自动删除语音。备份整个 `data` 目录即可。重新上传同状态同格式的视频会替换该形象素材，但不会影响语音库。

界面提供历史搜索、重新播放、填入原文、下载 WAV、下载元数据和复制音频链接。默认角色是预制 SVG 与简单状态动效；可导入自己的预制 WebM / MP4，视频静音循环，与 TTS 分开播放。透明 WebM 需浏览器支持，MP4 不自动抠像；此版本不做准确口型。

## 之后调用

服务只监听本机 `127.0.0.1`。其他本地应用可通过 HTTP 调用。不要部署到公网。

生成或查询缓存：

```python
import json
import urllib.request

payload = {"text": "你好，欢迎回来。", "voice": "Microsoft Huihui Desktop", "rate": 0}
req = urllib.request.Request(
    "http://127.0.0.1:18765/api/generate",
    data=json.dumps(payload).encode("utf-8"),
    headers={"Content-Type": "application/json"},
)
with urllib.request.urlopen(req, timeout=190) as response:
    record = json.load(response)
print(record["file_path"])  # 直接读本地 WAV
print("http://127.0.0.1:18765" + record["audio_url"])
print(record["cached"])  # 是否复用已有音频
```

- `GET /api/config`：可用音色、存储目录、形象素材。
- `GET /api/history`：所有已保存语音，按生成时间倒序。
- `GET /api/audio/<id>`：单条元数据 JSON。
- `GET /audio/<id>.wav`：WAV，可通过 HTTP Range 读取。
- `GET /audio/<id>.wav?download=1`：下载 WAV。
- `GET /audio/<id>.json?download=1`：下载同名元数据。
- `POST /api/generate`：JSON `{text, voice, rate}`，文本最多 3000 字符，语速为 -5 到 5 的整数；默认中文音色和语速 0。
- `POST /api/media?state=idle&ext=webm`：原始视频请求体，最大 32MB；`state` 可为 `speaking`，`ext` 可为 `mp4`。

生成是同步接口，本机串行合成，最长等待 180 秒；适合个人单用户。上传先检查容器签名，不保证所有视频编码都能被浏览器播放。

## 常见问题

- 没有声音：先看播放器是否被浏览器阻止自动播放，手动点播放；确认系统音量。
- 找不到中文音色：Windows 安装相应桌面语音包后重启服务。
- 启动失败：检查 `server.log` / `server-error.log`，或手动前台运行查看错误；确认端口没有被其他程序占用。
- 要停止后台服务：使用任务管理器找到命令行为此目录 `server.py` 的 Python 进程，结束该进程。已保存的音频不受影响。

实现使用 Windows System.Speech 的 `SetOutputToWaveFile`：https://learn.microsoft.com/en-us/dotnet/api/system.speech.synthesis.speechsynthesizer.setoutputtowavefile
