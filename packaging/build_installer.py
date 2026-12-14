"""Build a self-contained Windows test installer using embedded CPython and Inno Setup."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import time
import zipfile

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / 'avatar-basic'
PAYLOAD = ROOT / 'build' / ('installer-payload-' + str(time.time_ns()))
TOOLS = ROOT / 'build-tools'


def main():
    PAYLOAD.mkdir(parents=True, exist_ok=True)
    for name in ('server.py', 'chapters.py', 'management.py', 'article_search.py', 'article_qa.py', 'local_asr.py', 'characters.py', 'speech_rules.py', 'speech.ps1', 'NATURAL-VOICES.txt'):
        shutil.copy2(APP / name, PAYLOAD / name)
    shutil.copytree(APP / 'static', PAYLOAD / 'static', dirs_exist_ok=True)
    shutil.copytree(APP / 'vendor' / 'voices', PAYLOAD / 'vendor' / 'voices', dirs_exist_ok=True)
    shutil.copytree(APP / 'vendor' / 'natural-voice' / 'x64', PAYLOAD / 'vendor' / 'natural-voice' / 'x64', dirs_exist_ok=True)
    for resource in ('whisper-cpp/x64', 'asr'):
        shutil.copytree(APP / 'vendor' / resource, PAYLOAD / 'vendor' / resource)
    shutil.copy2(ROOT / 'packaging/deployment.ps1', PAYLOAD / 'deployment.ps1')
    with zipfile.ZipFile(TOOLS / 'python-3.14.0-embed-amd64.zip') as archive:
        archive.extractall(PAYLOAD / 'runtime')
    (PAYLOAD / 'runtime/python314._pth').write_text('python314.zip\n.\n..\n', encoding='utf-8')
    # Build a committed public demo in an isolated output folder, never from user data.
    project = json.loads((ROOT / 'packaging/demo-project.json').read_text(encoding='utf-8'))
    (PAYLOAD / 'data/projects').mkdir(parents=True, exist_ok=True)
    (PAYLOAD / 'data/audio').mkdir(parents=True, exist_ok=True)
    (PAYLOAD / 'data/projects' / (project['id'] + '.json')).write_text(json.dumps(project, ensure_ascii=False, indent=2), encoding='utf-8')
    import sys
    sys.path.insert(0, str(APP))
    import server
    import chapters
    import management
    server.AUDIO = PAYLOAD / 'data/audio'
    server.VOICES = json.loads(server.powershell())
    chapters.configure(APP, server.generate, server.read_record)
    for chapter in project['chapters']:
        for paragraph in chapter['paragraphs']:
            for text in chapters.split_text(paragraph['text']):
                result = server.generate(dict(text=text, voice=project['settings']['voice'], rate=project['settings']['rate']))
                meta_path = Path(result['file_path']).with_suffix('.json')
                meta = json.loads(meta_path.read_text(encoding='utf-8'))
                meta.pop('file_path', None)
                meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding='utf-8')
    license_file = APP / 'vendor/licenses/NaturalVoiceSAPIAdapter-LICENSE.txt'
    if license_file.exists():
        shutil.copy2(license_file, PAYLOAD / 'NaturalVoiceSAPIAdapter-LICENSE.txt')
    shutil.copytree(APP / 'vendor/licenses', PAYLOAD / 'licenses')
    (PAYLOAD / 'THIRD-PARTY.txt').write_text(
        'CPython 3.14.0: https://www.python.org/ (license: runtime/LICENSE.txt)\n'
        'NaturalVoiceSAPIAdapter v0.2.11: https://github.com/gexgd0419/NaturalVoiceSAPIAdapter\n'
        'Microsoft Speech SDK and Narrator voice resources are third-party components, not authored by this project.\n'
        'Voice package origins: https://github.com/gexgd0419/NaturalVoiceSAPIAdapter/wiki/Narrator-natural-voice-download-links\n'
        'This is an unsigned internal test build. See NATURAL-VOICES.txt for runtime details.\n', encoding='utf-8')
    (PAYLOAD / '使用说明.txt').write_text(
        'natural-TTS SAPI 4.0 测试版\n\n双击 natural-TTS SAPI.exe 启动，会自动打开浏览器工作室。\n'
        '关闭浏览器不停止服务；右下角托盘图标右键选择“停止并退出”。\n'
        '所有内容保存在安装目录 data 文件夹。卸载会保留该文件夹。\n'
        '内含 Aria、Jenny、Guy、Sonia、Ryan、晓晓和云希离线音色。\n'
        '不需要另外安装 Python，不需要 API，不使用安卓或显卡。\n'
        '初次安装需要管理员权限注册 x64 语音适配器，平常启动无需管理员权限。\n'
        '不要直接移动已安装目录；如需移动，请先卸载，再重新安装到目标目录。\n'
        'Windows 10 1809 或更新的 x64 系统，使用 Edge/Chrome；需要系统自带 Windows PowerShell 和 .NET Framework。\n'
        '本地端口被占用时自动选择其他空闲端口。\n', encoding='utf-8')
    csc = Path('C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe')
    subprocess.run([str(csc), '/nologo', '/target:winexe', '/platform:x64', '/optimize+',
                    '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll',
                    '/out:' + str(PAYLOAD / 'natural-TTS SAPI.exe'), str(ROOT / 'packaging/Launcher.cs')], check=True)
    subprocess.run([str(TOOLS / 'inno/ISCC.exe'), '/DAppVersion=' + management.VERSION,
                    '/DPayloadRoot=' + str(PAYLOAD), str(ROOT / 'packaging/studio.iss')], check=True)
    installer = ROOT / ('dist/natural-TTS SAPI-' + management.VERSION + '-win-x64-Setup.exe')
    digest = hashlib.sha256(installer.read_bytes()).hexdigest()
    installer.with_suffix('.sha256.txt').write_text(digest + '  ' + installer.name + '\n', encoding='ascii')
    print('INSTALLER:', installer, installer.stat().st_size, 'bytes; SHA256:', digest)


if __name__ == '__main__':
    main()
