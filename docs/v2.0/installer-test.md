# Windows 安装测试包

构建日期：2026-12-02。版本：2.0.0-test.1。目标：Windows 10 1809+ / Windows 11 x64。

## 交付文件

- `dist/ShengbanStudio-2.0.0-test.1-win-x64-Setup.exe`
- `dist/ShengbanStudio-2.0.0-test.1-win-x64-Setup.sha256.txt`
- `dist/安装测试说明.txt`

安装包约 190 MiB，包含独立 CPython 3.14.0、工作室源程序和网页、x64 NaturalVoiceSAPIAdapter，以及 Aria、Jenny、Guy、Sonia、Ryan、晓晓、云希七个离线自然音色。不需要用户另装 Python 或配置 API。

仅附带公开测试示例作品及其语音，不包含用户完整作品库。用户原有开发目录与 data 未移动。

## 安装及使用

1. 运行 Setup.exe，按向导安装。注册本地语音适配器需要管理员权限。
2. 默认安装到当前用户 LocalAppData 下的 ShengbanStudio，可选择其他可写目录。
3. 从桌面“声伴章节工作室”快捷方式启动，自动打开浏览器。
4. 程序以托盘图标运行，关闭浏览器不会停止服务；托盘右键“停止并退出”关闭本次后台服务。
5. 数据固定在安装目录的 data 下；默认端口占用时自动选择空闲端口，不复用其他服务。
6. 在系统“应用和功能”中卸载；作品、音频等 data 文件保留。

该测试安装程序尚未进行代码签名。安装界面使用英文，工作室、桌面入口和使用说明为中文。

## 本机实际验证

在独立目录 `install-test` 中安装，而非覆盖开发目录：

- Setup 安装退出码 0，无需重启。
- 安装后的独立运行环境成功启动，服务占用 18766，避开开发服务 18765。
- 识别九个音色（七个打包自然音色和本机两个系统音色）。
- 五个英文音色逐个生成约 4–5 秒的非静音 WAV，保存路径均位于安装目录下。
- 自带样例作品加载，浏览器工作室正常，未发现 JavaScript 异常。
- 演示 ZIP 导出成功。
- 卸载退出码 0；启动器和托盘/后台服务退出，data 内的保留标记、示例和新生成语音仍在。
- 卸载后注册路径和本地模型路径恢复到原开发环境，九个原有音色仍能枚举。

本机存在系统 Python，但安装实例已验证为 `install-test/runtime/python.exe`，隔离的 `python314._pth` 只包含内置标准库、runtime 和安装目录，不使用系统 Python 包。其他真实 Windows PC 尚未实测。

## 构建维护

- `packaging/Launcher.cs`：.NET Framework x64 托盘启动器，寻找空闲端口、启动内置 Python、打开浏览器并管理子进程。
- `packaging/deployment.ps1`：记录安装前的适配器/音色路径，注册本次离线环境，卸载时停止本安装目录的进程并恢复原配置。
- `packaging/studio.iss`：Inno Setup 6 安装、桌面入口、升级停止和卸载流程。data 的种子文件使用 onlyifdoesntexist / uninsneveruninstall，避免覆盖及删除用户数据。
- `packaging/build_installer.py`：组装运行环境与模型、选择已准备的示例数据、编译启动器并构建安装包和 SHA256。
- 工具和模型不进入 Git，构建前需准备 `build-tools`、`avatar-basic/vendor` 及 `verification/v2-fixture.json` 指向的已准备示例作品。

语音调用、导入/演示功能与此前 2.0 首版相同。本次同时修正语音元数据中的 file_path，在读取时按当前安装目录重新计算，以支持程序迁移及安装。
