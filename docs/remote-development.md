# 双远程、LFS 资源与异地开发

配置日期：2026-12-07。当前开发分支：develop/4.0；develop/3.0 保留收尾。

## 仓库职责

- GitHub：https://github.com/kelvinxan/avader-man.git
- Gitee：git@gitee.com:kelvinxan/avader-man.git
- main、archive/1.0、develop/2.0、develop/3.0、develop/4.0：主体代码同步到两边。
- resouce（按约定保留此拼写）：无父提交的独立资源分支，仅推 GitHub；不要合并到代码分支。
- 资源维护工作目录与代码目录分开。不要用 `git push --mirror` 或 `git push --all`。

## 新 Windows 工作地点：从零开始

系统目标为 Windows 10 1809+ / Windows 11 x64。安装 Git for Windows（包含 Git LFS）、Python 3.14 x64、现代 Edge/Chrome。Python 开发运行无第三方 pip 依赖；Windows PowerShell 5.1 与 .NET Framework 为系统组件。

克隆时显式指定当前开发分支，任选一个代码远程：

```powershell
git clone -b develop/4.0 https://github.com/kelvinxan/avader-man.git
# 或：git clone -b develop/4.0 git@gitee.com:kelvinxan/avader-man.git
cd avader-man
python scripts/configure_remotes.py
python scripts/fetch_resources.py
```

Git 远程配置不会随 clone 自动完整复制，故需要 configure_remotes.py。Gitee SSH 访问需要在这台机器自行配置 SSH 密钥、将公钥添加到 Gitee，并核对服务器指纹。GitHub 私有仓库或 LFS 的 HTTPS 访问需要本机 Git Credential Manager 登录；公开仓库也可能需要认证。不要复制或提交其他电脑的私钥、令牌和凭据文件。

资源脚本会从 GitHub 拉取 resources.lock.json 锁定的提交，经清单逐文件核对大小和 SHA256 后，复制到 avatar-basic/vendor。仅下载资源分支，不切换当前代码分支，不碰用户 data。若机器无法连接 GitHub LFS，只有 Gitee 代码不能代替模型下载；可提前在有网络的电脑运行脚本并手动携带 vendor，再离线校验。

```powershell
python scripts/fetch_resources.py --verify-only
```

若 GitHub LFS 大文件连接不稳定，可在已经恢复资源的电脑制作离线包：

```powershell
python scripts/package_resources.py
```

将 dist/resources-2026-12-07.2-windows-x64-offline.zip 及同名 .sha256.txt 携带到新电脑，先用 `Get-FileHash -Algorithm SHA256` 核对 ZIP，再在新克隆的项目根目录执行：

```powershell
Expand-Archive -LiteralPath 'D:\transfer\resources-2026-12-07.2-windows-x64-offline.zip' -DestinationPath . -Force
python scripts/fetch_resources.py --verify-only
```

离线包只恢复 vendor 资源，不包含个人作品。校验通过后继续下方的管理员注册和启动步骤。清单必须与当前代码锁定版本匹配；升级代码后若清单变化，应恢复对应版本资源。

以当前 Windows 用户打开管理员 PowerShell，注册本机模型（路径按实际克隆位置调整）：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\avatar-basic\setup-natural-voices.ps1
```

注册会写入 x64 适配器信息及当前用户模型路径，关闭 Edge/Azure 在线音色。不要在注册后直接移动目录；迁移时在新路径重新注册。不要在另一个 Windows 用户身份下注册后期待当前用户配置自动生效。

启动：

```powershell
.\avatar-basic\启动.bat
# 前台调试：cd avatar-basic; python server.py --port 18765
```

浏览器打开 http://127.0.0.1:18765 。数据位于 avatar-basic/data，首次克隆作品库为空是正常的；生成与任务记录仅存本机。旧电脑个人数据不会通过 Git 同步，需要备份并手动携带，避免两边同时编辑同一份拷贝造成覆盖。

## 验证与开发

```powershell
cd avatar-basic
python -m unittest test_chapters -v
python -m unittest test_management -v
python -m unittest test_article_qa -v
python verify-english-voices.py
```

单元测试命令目前应分别执行：它们会设置模块级临时数据目录。英文验证需先启动服务并注册模型，会生成测试音频。浏览器验证脚本目前引用原机器的 Playwright 路径；新机器可先人工测试，不把它们当作已安装的开发依赖。

修改主体代码后：

```powershell
git add <需要提交的源码或文档>
git commit -m "说明本次修改"
python scripts/push_code.py
```

push_code.py 仅推本地存在的白名单代码分支，无 force，不包含 resouce；两个站点分别推送，无法跨平台保证事务原子性。一边失败时修复网络/权限后重跑，再用 git ls-remote 检查两边分支提交相同。普通 git push github / gitee 也配置为仅推本地已有的代码白名单分支；新建或检出其他白名单分支后重新执行 configure_remotes.py。

历史标签 v1.0、v2.0.0-test.1 已同步。新标签应明确指定代码提交后逐个推送，不要将资源标签一并推到 Gitee。

## 资源版本与更新

- resources.lock.json：GitHub 地址、分支、精确提交、manifest SHA256。
- resources.manifest.json：全部 188 个文件的路径、大小、SHA256，以及来源和适配器版本。
- 此版资源约 310.5 MiB，LFS 按内容去重约 189.8 MiB；包含七个音色、TTS x64 运行库、whisper.cpp 1.8.3 CPU x64 和 tiny.en Q5_1 英文识别模型。3.0 仍使用原资源锁，不受此更新影响。
- resouce 的 .lfsconfig 将 LFS 地址固定为 GitHub。不要把资源分支推到 Gitee；Gitee 不承担 LFS 对象托管。

维护资源时用独立克隆或工作树：

```powershell
git clone --single-branch -b resouce https://github.com/kelvinxan/avader-man.git avader-man-resources
cd avader-man-resources
git lfs install --local
git lfs pull
# 修改资源，并重新生成 manifest.json 中的文件大小/SHA256/来源和版本
git add voices runtimes manifest.json
git commit -m "资源版本说明"
git push origin HEAD:resouce
```

资源分支推送成功后，在代码分支同步更新 resources.manifest.json 与 resources.lock.json，再验证恢复脚本。不要只跟随 resouce 最新提交，旧代码应继续锁定旧资源。

第三方模型与运行库保留各自条款；适配器的 MIT 许可不覆盖微软模型。LFS 额度属于 GitHub 仓库所有者，重复下载、CI 下载和模型历史更新会消耗额度；普通分支隔离不能隔离账单。参考 https://docs.github.com/en/billing/concepts/product-billing/git-lfs 。

## 构建 Windows 安装包

开发运行不需要安装编译器。只有打安装包时执行：

```powershell
python scripts/prepare_build_tools.py --install-compiler
python packaging/build_installer.py
```

前者从官方地址下载 CPython 3.14.0 embeddable x64 和 Inno Setup 6.7.4，校验脚本内固定的 SHA256，并在验证编译器安装程序签名后将其安装到本项目 build-tools/inno。后者需要系统 .NET Framework C# 编译器和已注册的 Aria，组装独立暂存目录并生成公开示例的声音，不读取个人作品库或依赖旧 verification 文件。

输出位于 dist。构建工具、资源缓存、安装产物都被 Git 忽略。发布安装包应作为独立产物上传，不能提交到主体代码历史。安装包品牌固定 natural-TTS SAPI。

本次实际验证及网络限制见 [remote-development-verification.md](remote-development-verification.md)。

## 4.0 文章问答

启动后打开作品，点击“文章语音问答”；允许本机浏览器访问麦克风。当前为英文识别、关键词候选确认、原文 SAPI 播报；提问录音不保留。问答需本机工作室运行，静态演示包不包含识别服务。首次完成资源恢复后重启服务。更多见 [4.0 开发记录](v4.0/development.md)。
