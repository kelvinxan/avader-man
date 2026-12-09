"""Managed per-project character imports. No source archive is executed or extracted."""
import base64
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import struct
import tempfile
import zipfile

SAFE = re.compile(r'^[a-f0-9]{64}$')
LIMIT = 128 * 1024 * 1024
MIME = {'.png':'image/png', '.gif':'image/gif', '.mp4':'video/mp4', '.webm':'video/webm'}


def dimensions(data, ext):
    if ext == '.png' and data[:8] == b'\x89PNG\r\n\x1a\n' and len(data) >= 33 and data[12:16] == b'IHDR':
        size = struct.unpack('>II', data[16:24])
    elif ext == '.gif' and data[:6] in (b'GIF87a', b'GIF89a') and len(data) >= 13:
        size = struct.unpack('<HH', data[6:10])
    elif ext == '.mp4' and len(data) >= 12 and data[4:8] == b'ftyp':
        return None
    elif ext == '.webm' and data[:4] == b'\x1aE\xdf\xa3':
        return None
    else:
        raise ValueError('素材文件格式或文件头不正确')
    if not all(1 <= n <= 2048 for n in size):
        raise ValueError('素材尺寸最多 2048×2048')
    return size


def load(root, key, offline=False):
    if not isinstance(key, str) or not SAFE.fullmatch(key):
        raise ValueError('人物资源编号无效')
    folder = Path(root) / 'data/characters' / key
    try:
        data = json.loads((folder / 'manifest.json').read_text(encoding='utf-8'))
    except (OSError, ValueError) as error:
        raise ValueError('人物资源缺失，请重新导入或恢复内置角色') from error
    def url(name):
        if not re.fullmatch(r'(?:idle|speaking)_\d{4}\.(?:png|gif|mp4|webm)|poster\.png', name):
            raise ValueError('人物资源路径无效')
        path = folder / name
        if not path.is_file():
            raise ValueError('人物素材不完整，请重新导入')
        return ('data:' + MIME[path.suffix] + ';base64,' + base64.b64encode(path.read_bytes()).decode()) if offline else '/characters/' + key + '/' + name
    for state in data['states'].values():
        state['frames'] = [url(name) for name in state['frames']]
    if data.get('poster'):
        data['poster'] = url(data['poster'])
    return data


def store(root, mode, name, states, poster=None):
    if mode not in ('gif', 'sequence', 'video'):
        raise ValueError('请选择 GIF、PNG序列或视频')
    files, result, decoded = {}, {}, 0
    for label in ('idle', 'speaking'):
        state = states.get(label, {})
        frames, fps = state.get('frames', []), state.get('fps', 12)
        if not isinstance(frames, list) or not 1 <= len(frames) <= (300 if mode == 'sequence' else 1):
            raise ValueError('请提供待机和讲述素材；每个序列最多300帧')
        if type(fps) not in (int, float) or not 1 <= fps <= 30:
            raise ValueError('帧率范围为1–30')
        names, sizes = [], []
        for index, (ext, content) in enumerate(frames):
            if ext not in ({'gif':('.gif',), 'sequence':('.png',), 'video':('.mp4','.webm')}[mode]):
                raise ValueError('素材与导入类型不匹配')
            size = dimensions(content, ext)
            if size:
                sizes.append(size)
                decoded += size[0] * size[1] * 4
            filename = f'{label}_{index:04d}{ext}'
            names.append(filename)
            files[filename] = content
        if sizes and len(set(sizes)) != 1:
            raise ValueError('同一状态的帧尺寸必须一致')
        result[label] = dict(frames=names, fps=fps)
    if decoded > LIMIT or sum(map(len, files.values())) > LIMIT:
        raise ValueError('人物资源超过128MiB解码或文件体积上限')
    meta = dict(name=str(name or '自定义人物')[:80], mode=mode, states=result, poster=None)
    if poster:
        dimensions(poster, '.png')
        files['poster.png'] = poster
        meta['poster'] = 'poster.png'
    signature = json.dumps(meta, sort_keys=True).encode() + b''.join(k.encode()+hashlib.sha256(v).digest() for k,v in sorted(files.items()))
    key = hashlib.sha256(signature).hexdigest()
    parent = Path(root) / 'data/characters'
    parent.mkdir(parents=True, exist_ok=True)
    target = parent / key
    if not target.exists():
        with tempfile.TemporaryDirectory(dir=parent, prefix='import-') as tmp:
            staged = Path(tmp) / 'ready'
            staged.mkdir()
            for filename, content in files.items():
                (staged / filename).write_bytes(content)
            (staged / 'manifest.json').write_text(json.dumps(meta, ensure_ascii=False), encoding='utf-8')
            try:
                staged.rename(target)
            except FileExistsError:
                pass
    return dict(id=key, character=load(root, key))


def import_zip(root, content, mode):
    try:
        archive = zipfile.ZipFile(io.BytesIO(content))
    except zipfile.BadZipFile as error:
        raise ValueError('无效ZIP资源包') from error
    with archive:
        infos = archive.infolist()
        names = [i.filename for i in infos]
        if len(infos) > 1000 or sum(i.file_size for i in infos) > LIMIT or len(names) != len(set(names)):
            raise ValueError('ZIP过大、文件太多或存在重复路径')
        for info in infos:
            p = PurePosixPath(info.filename)
            if p.is_absolute() or '..' in p.parts or '\\' in info.filename or ':' in info.filename or (info.external_attr >> 16) & 0o170000 == 0o120000:
                raise ValueError('ZIP包含不安全路径')
        candidates = [n for n in names if n.endswith('manifest.json') and len(PurePosixPath(n).parts) <= 2]
        if len(candidates) != 1:
            raise ValueError('ZIP需包含唯一manifest.json，可位于根目录或一层人物目录')
        manifest = json.loads(archive.read(candidates[0]))
        if manifest.get('schema') != 'animaformer.character.v1':
            raise ValueError('暂仅支持animaformer.character.v1资源包')
        prefix = str(PurePosixPath(candidates[0]).parent)
        def read(relative):
            if not isinstance(relative, str) or PurePosixPath(relative).is_absolute() or '..' in PurePosixPath(relative).parts or '\\' in relative or ':' in relative:
                raise ValueError('清单引用路径不安全')
            path = relative if prefix == '.' else prefix + '/' + relative
            try:
                return archive.read(path)
            except KeyError as error:
                raise ValueError('素材缺失：'+relative) from error
        states = {}
        for label in ('idle','speaking'):
            state = manifest['states'][label]
            if mode == 'sequence':
                count, start = state['frame_count'], state.get('start_frame',1)
                if type(count) is not int or not 1 <= count <= 300 or type(start) is not int or not 0 <= start <= 9999:
                    raise ValueError('序列帧数量或起始编号无效')
                pattern = state.get('pattern','frame_%04d.png')
                if not re.fullmatch(r'[A-Za-z0-9_-]*%0[1-6]d\.png',pattern):
                    raise ValueError('不支持的序列帧命名规则')
                frames = [('.png', read(state['directory']+'/'+(pattern % i))) for i in range(start,start+count)]
            else:
                path = state['gif' if mode == 'gif' else 'video']
                frames = [(PurePosixPath(path).suffix.lower(), read(path))]
            states[label] = dict(frames=frames, fps=state.get('fps',12))
        return store(root, mode, manifest.get('name'), states, read(manifest['poster']) if manifest.get('poster') else None)


def import_json(root, payload):
    mode = payload.get('mode')
    if mode not in ('gif','video'):
        raise ValueError('PNG序列请使用含清单的ZIP导入')
    def decode(item):
        if not isinstance(item, dict) or not isinstance(item.get('data'),str):
            raise ValueError('请提供完整素材')
        try:
            return Path(item.get('name','')).suffix.lower(), base64.b64decode(item['data'], validate=True)
        except ValueError as error:
            raise ValueError('素材编码无效') from error
    states = {label:dict(frames=[decode(payload.get(label))]) for label in ('idle','speaking')}
    poster = None
    if payload.get('poster'):
        ext, poster = decode(payload['poster'])
        if ext != '.png':
            raise ValueError('静态姿态需为PNG')
    return store(root, mode, payload.get('name'), states, poster)
