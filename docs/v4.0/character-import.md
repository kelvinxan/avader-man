# 4.0 人物素材导入与小伴案例

日期：2026-12-09。版本：4.0.0-dev.2。入口：作品页右侧“场景与声音” → “人物素材导入”。

## 三种导入方式

| 方式 | 操作 | 适用情况 |
| --- | --- | --- |
| GIF | 选择 GIF 动画，分别上传待机、讲述 GIF，可附暂停姿态 PNG；也可选择整包 ZIP | 快速接入；GIF为二值透明，边缘不如PNG |
| PNG序列 | 选择 PNG序列帧，上传含 manifest.json 的 ZIP | 推荐透明人物；第一版按清单确定帧序、帧数和帧率，不支持随意多选图片猜测顺序 |
| 视频 | 选择 MP4 / WebM，分别上传待机、讲述视频，可附暂停姿态 PNG；也可选择整包 ZIP | 视频静音循环；普通MP4不透明，透明WebM需浏览器实际支持对应编码 |

整包 ZIP 支持 animaformer.character.v1，清单位于根目录或一层人物目录。已有 ZIP 时优先使用 ZIP，忽略单文件选择。小伴整包同时有三种格式，因此同一个 ZIP 可以选择三种不同方式导入。ZIP 中的 source、README 和生成脚本不会被执行，也不复制到人物管理目录。

导入后先检查浏览器实际解码，通过后绑定当前作品并保存。提供待机、讲述、暂停三个预览按钮，以及“恢复内置角色”。ZIP最多32MiB；直接选文件合计最多20MiB，以适配32MiB的JSON请求；图片最大2048×2048，单状态最多300帧、1–30fps，估算解码体积和文件总量不超过128MiB。视频在绑定前检查浏览器解码、最大2048像素和60秒。尚未在低配教学机确定更合适的推荐规格。

素材会复制到启动目录下 data/characters/内容摘要，不引用 animaFormer 原始绝对路径。作品只保存人物资源 ID；切换其他作品不会替换已有绑定。人物文件不进 Git，不会因为同步代码自动出现在另一台电脑。

## 两组 PNG 动画快速打包

已有两组 PNG 帧时，不用手写 JSON，也不用改原图片名称。双击 `avatar-basic/打包帧序列.bat`，按提示输入待机、讲述两个目录；默认 12fps，生成在待机目录上一级的 `character-sequence.zip`。如目标 ZIP 已存在，工具会报错，避免覆盖。也可在项目根目录执行：

```powershell
python scripts/pack_character_sequence.py "D:\动画\待机" "D:\动画\讲述" --name "我的人物" --fps 12 --output "D:\动画\人物.zip"
```

可用 `--idle-fps 10 --speaking-fps 15` 分别设置帧率；可用 `--poster "D:\动画\暂停.png"` 附带暂停图。不传暂停图时，序列播放暂停采用待机第一帧。

工具只读取两个目录直接包含的 PNG，按数字自然排序，例如 `角色1.png、角色2.png、角色10.png`。在 ZIP 内重新连续编号，原文件和目录不变。每组 1–300 帧、同组尺寸一致、最大 2048×2048；文件总量及估算解码体积不超过128MiB，生成的 ZIP 不超过32MiB。两组动画分别对应待机和讲述，帧数可以不同。如果输入是完整 GIF 或 MP4/WebM，可直接选择对应导入模式，无需先拆帧。

工具生成的标准结构如下；手动制作时也可以在外面再套一层人物目录：

```text
人物.zip
├── manifest.json
├── idle/
│   ├── frame_0001.png
│   └── frame_0002.png
├── speaking/
│   ├── frame_0001.png
│   └── frame_0002.png
└── poster.png          # 可选
```

对应的最小清单示例：

```json
{
  "schema": "animaformer.character.v1",
  "name": "我的人物",
  "states": {
    "idle": {"directory": "idle", "pattern": "frame_%04d.png", "start_frame": 1, "frame_count": 2, "fps": 12},
    "speaking": {"directory": "speaking", "pattern": "frame_%04d.png", "start_frame": 1, "frame_count": 2, "fps": 12}
  },
  "poster": "poster.png"
}
```

没有暂停图时去掉 `poster` 字段。导入时选择“PNG序列帧 ZIP”，再选生成的 ZIP 即可。

## 小伴案例操作

已从本机 E:/loop/2026_project/animaFormer/xiaoban-v1.zip 导入三套案例：

- 小伴实际案例 · gif
- 小伴实际案例 · sequence
- 小伴实际案例 · video

它们使用同一段简短英文图书馆文章，语音已在本机准备好。可演示章节播放，也可在问答页输入 “When does the library open?”，确认候选后观察人物切换讲述状态。三套案例只新增本地作品，不覆盖用户原有作品。

另一台电脑携带原始小伴 ZIP 后，可用界面导入，也可以执行：

```powershell
python scripts/import_character_case.py D:\transfer\xiaoban-v1.zip
```

脚本遇到同编号作品会跳过，避免覆盖修改。新电脑创建的案例还需点击“准备整个作品”生成本地音频；模型及音色依赖沿用现有4.0说明。资源再生成所用 Pillow、resvg-py、imageio-ffmpeg 不属于本应用播放或导入依赖。

## 状态与离线交付

待机与加载显示 idle；音频实际 playing 才显示 speaking；暂停、停止显示 poster；结束回到 idle。没有静态PNG时：序列采用待机首帧，GIF回退内置静态角色，视频停在待机起始位置。嘴型为循环动效，不是精准音素口型。

工作室预览、章节演示和问答使用统一播放器。演示包将所选人物素材以内嵌数据一起导出，断网、关闭制作端后仍可直接打开。GIF、PNG序列和MP4三种方式均已验证离线播放、暂停及状态切换。

完整可编辑作品备份仍属于3.0未完成的收尾。只带作品JSON不会携带人物文件；更换电脑时需重新导入相同素材或额外携带 data/characters，不能将演示包当作可编辑备份。安装包不自动包含个人导入的人物和作品。

## 本轮验证

- 6个人物单元测试，加原有18项，共24项通过；覆盖人物绑定保存、另一作品隔离、路径越界、重复ZIP路径、帧尺寸和缺失文件等。
- 独立测试数据下通过 GIF、PNG序列、视频的ZIP导入和持久化；GIF、视频另测直接选择文件导入。
- 三种格式都完成离线导出、播放、暂停；问答完成实际SAPI播放驱动视频讲述、停止显示静态姿态；无浏览器JavaScript异常。
- 小伴母版未被修改；本地案例与生成音频不进入远程源码。没有新增Python第三方运行依赖，也没有更换语音模型资源锁。

源码更新后需重启后台加载新增接口；仅刷新浏览器无法更新仍在内存中的 Python 服务。测试安装包为 natural-TTS SAPI-4.0.0-dev.2-win-x64-Setup.exe，沿用同一产品AppId，安装前退出旧后台。
