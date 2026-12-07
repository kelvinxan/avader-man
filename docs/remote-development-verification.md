# 异地开发准备验证记录

本文保留 3.0 基线验证记录；4.0 新资源与问答验证见 [4.0 开发记录](v4.0/development.md)。

日期：2026-12-07；实际验证环境为当前 Windows x64 电脑上的独立克隆目录，不代表已经在另一台实体电脑安装验证。

## 远程与资源

- GitHub、Gitee 的 main、archive/1.0、develop/2.0、develop/3.0 分支和 v1.0、v2.0.0-test.1 标签已推送并核对。
- resouce 只存在于 GitHub，资源提交 ef0e8c01916169c872136bc387327c95817633fd。
- 179 个资源文件均以 LFS 指针存入资源分支；实际内容去重后 117 个对象，约 157 MiB，上传成功。资源工作树 `git lfs fsck` 通过。
- 七个音色的包版本、x64 架构、适配器版本、文件大小和 SHA256 已记入 resources.manifest.json。代码通过 resources.lock.json 锁定资源提交和清单。
- 已验证原模型全部 179 个文件与清单一致。GitHub 独立克隆的资源分支元数据可拉取，但本次网络的大文件下载反复停滞，完整在线恢复尚未验证通过，不能据此承诺另一网络的下载速度或连通性。

## 独立代码与离线恢复

- 从 Gitee 新克隆 develop/3.0 到 build/fresh-workplace，不依赖原代码目录中的个人 data 或 verification。
- 新副本分别执行 test_chapters、test_management：共 8 项测试通过。
- 制作独立离线资源 ZIP，在新副本中解压后执行 fetch_resources.py --verify-only，校验全部 179 个文件。
- 新副本的远程配置脚本可重复执行；默认推送只包含本地存在的白名单代码分支，资源分支不在其中。

## 构建与限制

- 固定 CPython 3.14.0 embeddable x64、Inno Setup 6.7.4，下载脚本校验固定 SHA256；安装编译器前还校验 Windows 数字签名。
- 改用已提交的公开示例生成种子音频，使用独立构建目录，安装包重新构建成功。此处构建使用当前电脑已注册的 Aria；没有改写注册路径来模拟另一台电脑。
- 新电脑仍需安装 Git/LFS、Python，并在该电脑以同一 Windows 用户的管理员身份执行音色注册；GitHub/Gitee 凭据须单独配置。
- 私人作品、生成音频、任务记录不通过 Git 同步；需要另行备份 data。

完整操作见 [remote-development.md](remote-development.md)。
