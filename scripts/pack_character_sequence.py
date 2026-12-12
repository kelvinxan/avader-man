"""Package two PNG animation folders into an importable character ZIP, without changing source files."""
import argparse
import io
import json
from pathlib import Path
import re
import sys
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'avatar-basic'))
import characters


def natural_key(path):
    return tuple((1, int(part)) if part.isdigit() else (0, part.casefold())
                 for part in re.split(r'(\d+)', path.name)) + ((0, path.name),)


def pack(idle, speaking, output, name='自定义人物', fps=12, poster=None,
         idle_fps=None, speaking_fps=None):
    output = Path(output)
    manifest = dict(schema='animaformer.character.v1', name=name, states={})
    buffer = io.BytesIO()
    decoded = total = 0
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
        for label, folder, rate in [('idle', idle, fps if idle_fps is None else idle_fps),
                                    ('speaking', speaking, fps if speaking_fps is None else speaking_fps)]:
            if not 1 <= rate <= 30:
                raise ValueError('帧率必须为 1–30')
            folder = Path(folder)
            if not folder.is_dir():
                raise ValueError(f'动画目录不存在：{folder}')
            frames = sorted((p for p in folder.iterdir() if p.is_file() and p.suffix.lower() == '.png'), key=natural_key)
            if not 1 <= len(frames) <= 300:
                raise ValueError(f'{label} 目录须有 1–300 张 PNG，当前 {len(frames)} 张')
            size = None
            for index, source in enumerate(frames, 1):
                data = source.read_bytes()
                current = characters.dimensions(data, '.png')
                if size is not None and current != size:
                    raise ValueError(f'{label} 同组帧尺寸须一致：{source.name}')
                size = current
                decoded += current[0] * current[1] * 4
                total += len(data)
                if decoded > characters.LIMIT or total > characters.LIMIT:
                    raise ValueError('素材文件或估算解码体积超过 128MiB，请减少帧数或分辨率')
                archive.writestr(f'{label}/frame_{index:04d}.png', data)
            manifest['states'][label] = dict(directory=label, pattern='frame_%04d.png',
                                            start_frame=1, frame_count=len(frames), fps=rate)
        if poster:
            data = Path(poster).read_bytes()
            characters.dimensions(data, '.png')
            if total + len(data) > characters.LIMIT:
                raise ValueError('素材文件总量超过 128MiB')
            archive.writestr('poster.png', data)
            manifest['poster'] = 'poster.png'
        archive.writestr('manifest.json', json.dumps(manifest, ensure_ascii=False, indent=2))
    if buffer.tell() > 32 * 1024 * 1024:
        raise ValueError('压缩包超过导入界面的 32MiB 上限，请减少帧数或分辨率')
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open('xb') as target:
        target.write(buffer.getvalue())
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('idle', nargs='?', type=Path, help='待机 PNG 帧目录')
    parser.add_argument('speaking', nargs='?', type=Path, help='讲述 PNG 帧目录')
    parser.add_argument('--name', default='自定义人物')
    parser.add_argument('--fps', type=int, default=12)
    parser.add_argument('--idle-fps', type=int)
    parser.add_argument('--speaking-fps', type=int)
    parser.add_argument('--poster', type=Path)
    parser.add_argument('--output', '-o', type=Path)
    args = parser.parse_args()
    for key, label in [('idle', '待机'), ('speaking', '讲述')]:
        if getattr(args, key) is None:
            setattr(args, key, Path(input(f'请输入{label} PNG 帧目录（可拖入文件夹）：').strip().strip('"')))
    output = args.output or args.idle.resolve().parent / 'character-sequence.zip'
    try:
        manifest = pack(args.idle, args.speaking, output, args.name, args.fps,
                        args.poster, args.idle_fps, args.speaking_fps)
    except (ValueError, OSError) as error:
        parser.exit(1, f'打包失败：{error}\n')
    print(f'已生成：{output.resolve()}')
    for label, state in manifest['states'].items():
        print(f"{label}: {state['frame_count']} 帧，{state['fps']} fps")
    print('原文件未修改。工作室选择“PNG序列帧 ZIP”，导入此文件即可。')


if __name__ == '__main__':
    main()
