"""Chapter projects, incremental CSV import, and self-contained offline player exports."""
import base64
import copy
import csv
import hashlib
import html
import io
import json
import re
import threading
import uuid
import zipfile
import characters
from pathlib import Path

LOCK = threading.RLock()
FIELDS = ['chapter_id', 'chapter_title', 'chapter_order', 'paragraph_id', 'paragraph_order', 'text']
SAFE_ID = re.compile(r'^[A-Za-z0-9_-]{1,64}$')
DEFAULTS = dict(voice='Microsoft Aria', rate=0, cross_chapter=True, gap=0.5, chapter_gap=1,
                mode='subtitle', font_size=24, text_color='#ffffff', plate_color='#14231b', opacity=0.78,
                background_color='#e5ede1', background='', fit='cover', avatar_size=80, avatar_x=50, avatar_y=0, bubble_x=85, bubble_y=0)


def configure(root, synthesize, lookup):
    global ROOT, PROJECTS, ASSETS, EXPORTS, GENERATE, LOOKUP
    ROOT, GENERATE, LOOKUP = root, synthesize, lookup
    PROJECTS, ASSETS, EXPORTS = [root / 'data' / s for s in ('projects', 'assets', 'exports')]
    for path in (PROJECTS, ASSETS, EXPORTS):
        path.mkdir(parents=True, exist_ok=True)


def write_json(path, value):
    pending = path.with_suffix('.pending')
    pending.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    pending.replace(path)


def load(key):
    if not isinstance(key, str) or not SAFE_ID.fullmatch(key):
        raise ValueError('无效作品编号')
    path = PROJECTS / (key + '.json')
    if not path.exists():
        raise ValueError('作品不存在')
    return json.loads(path.read_text(encoding='utf-8'))


def settings(value):
    result = dict(DEFAULTS, **{k: v for k, v in value.items() if k in DEFAULTS})
    if result['mode'] not in ('subtitle', 'bubble', 'hidden') or result['fit'] not in ('cover', 'contain'):
        raise ValueError('显示模式无效')
    for k, low, high in [('rate', -5, 5), ('gap', 0, 10), ('chapter_gap', 0, 30),
                         ('font_size', 14, 60), ('opacity', 0, 1), ('avatar_size', 30, 120), ('avatar_x', 10, 90), ('bubble_x', 0, 100), ('avatar_y', -50, 50), ('bubble_y', -50, 50)]:
        if not isinstance(result[k], (int, float)) or not low <= result[k] <= high:
            raise ValueError('设置超出范围：' + k)
    if type(result['rate']) is not int or type(result['cross_chapter']) is not bool:
        raise ValueError('语速或跨章配置无效')
    for k in ('text_color', 'background_color', 'plate_color'):
        if not re.fullmatch('#[a-fA-F0-9]{6}', result[k]):
            raise ValueError('颜色格式无效')
    if result['background'] and not re.fullmatch(r'/assets/[a-f0-9]{64}\.(png|jpg|webp)', result['background']):
        raise ValueError('背景资源无效')
    if not isinstance(result['voice'], str) or len(result['voice']) > 150:
        raise ValueError('音色无效')
    return result


def validate(project):
    project = copy.deepcopy(project)
    if project.get('character') is not None and (not isinstance(project['character'],str) or not characters.SAFE.fullmatch(project['character'])):
        raise ValueError('人物资源编号无效')
    project['title'] = str(project.get('title', '')).strip()[:120]
    if not project['title']:
        raise ValueError('作品名称不能为空')
    project['settings'] = settings(project.get('settings', {}))
    chapters = project.get('chapters', [])
    if not isinstance(chapters, list) or len(chapters) > 200:
        raise ValueError('章节最多 200 个')
    seen = set()
    for chapter in chapters:
        if not SAFE_ID.fullmatch(str(chapter.get('id', ''))) or chapter['id'] in seen:
            raise ValueError('章节编号无效或重复')
        seen.add(chapter['id'])
        if not isinstance(chapter.get('title'), str) or not chapter['title'].strip():
            raise ValueError('章节名称不能为空')
        ids = set()
        if not isinstance(chapter.get('paragraphs'), list) or len(chapter['paragraphs']) > 1000:
            raise ValueError('单章最多 1000 段')
        for paragraph in chapter['paragraphs']:
            key, text = paragraph.get('id', ''), paragraph.get('text', '')
            if not isinstance(key, str) or not SAFE_ID.fullmatch(key) or key in ids:
                raise ValueError('段落编号无效或重复')
            ids.add(key)
            if not isinstance(text, str) or not text.strip() or len(text) > 30000:
                raise ValueError('段落正文须为 1–30000 字符')
            paragraph['text'] = text.strip()
    return project


def split_text(text):
    chunks = []
    for sentence in re.split(r'(?<=[.!?。！？])\s+|\n+', text.strip()):
        # A bounded sentence chunk keeps captions readable and synthesis responsive.
        while len(sentence) > 260:
            cut = sentence.rfind(' ', 50, 260)
            cut = cut if cut > 0 else 260
            chunks.append(sentence[:cut].strip())
            sentence = sentence[cut:].strip()
        if sentence:
            chunks.append(sentence)
    return chunks


def decorate(project):
    result = copy.deepcopy(project)
    result['settings'] = settings(result.get('settings', {}))
    ready = total = 0
    for chapter in result['chapters']:
        chapter['segments'] = []
        for paragraph in chapter['paragraphs']:
            for index, text in enumerate(split_text(paragraph['text'])):
                config = dict(text=text, voice=result['settings']['voice'], rate=result['settings']['rate'], engine='windows-sapi-v1')
                key = hashlib.sha256(json.dumps(config, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
                record = LOOKUP(key)
                chapter['segments'].append(dict(id=f'{paragraph["id"]}-{index}', paragraph_id=paragraph['id'], text=text,
                    audio=record['audio_url'] if record else None, duration=record['duration'] if record else 0))
                total += 1
                ready += bool(record)
    result.update(ready=ready, total=total)
    return result


def save(project, revision):
    with LOCK:
        old = load(project['id'])
        if old['revision'] != revision:
            raise ValueError('作品已被其他操作更新，请刷新后重试')
        project = validate(project)
        clean = {k: project[k] for k in ('id', 'title', 'settings', 'chapters')}
        clean['character'] = project.get('character')
        clean['chapters'] = [{k: c[k] for k in ('id', 'title', 'paragraphs')} for c in project['chapters']]
        clean['revision'] = revision + 1
        write_json(PROJECTS / (project['id'] + '.json'), clean)
        return decorate(clean)


def preview(project, text):
    reader = csv.DictReader(io.StringIO(text.lstrip('\ufeff')))
    if reader.fieldnames != FIELDS:
        raise ValueError('CSV 列名须与模板一致：' + ','.join(FIELDS))
    candidate = copy.deepcopy(project)
    changes, errors, seen, orders = [], [], set(), {}
    for number, row in enumerate(reader, 2):
        try:
            if None in row or any(v is None for v in row.values()):
                raise ValueError('列数与模板不一致')
            cid, pid = row['chapter_id'].strip(), row['paragraph_id'].strip()
            if not SAFE_ID.fullmatch(cid) or not SAFE_ID.fullmatch(pid):
                raise ValueError('编号只能包含字母、数字、下划线、连字符')
            if (cid, pid) in seen:
                raise ValueError('模板内编号重复')
            seen.add((cid, pid))
            co, po = int(row['chapter_order']), int(row['paragraph_order'])
            if co < 1 or po < 1 or not row['text'].strip() or not row['chapter_title'].strip():
                raise ValueError('顺序必须为正整数，标题和正文不能为空')
            if cid in orders and orders[cid][0:2] != (co, row['chapter_title']):
                raise ValueError('同一章节的标题或顺序不一致')
            for other, data in orders.items():
                if other != cid and data[0] == co:
                    raise ValueError('章节顺序重复')
            orders.setdefault(cid, (co, row['chapter_title'], {}))
            if po in orders[cid][2].values():
                raise ValueError('同一章节内段落顺序重复')
            orders[cid][2][pid] = po
            chapter = next((c for c in candidate['chapters'] if c['id'] == cid), None)
            if chapter is None:
                chapter = dict(id=cid, title=row['chapter_title'], paragraphs=[])
                candidate['chapters'].append(chapter)
            chapter['title'] = row['chapter_title']
            paragraph = next((p for p in chapter['paragraphs'] if p['id'] == pid), None)
            action = '新增' if paragraph is None else ('跳过' if paragraph['text'] == row['text'].strip() else '更新')
            if paragraph is None:
                chapter['paragraphs'].append(dict(id=pid, text=row['text'].strip()))
            else:
                paragraph['text'] = row['text'].strip()
            changes.append(dict(row=number, action=action, chapter=cid, paragraph=pid))
        except (ValueError, TypeError) as error:
            errors.append(dict(row=number, error=str(error)))
    if not seen:
        errors.append(dict(row=2, error='模板没有正文数据'))
    for chapter in candidate['chapters']:
        if chapter['id'] in orders:
            ordering = orders[chapter['id']][2]
            incoming = {p['id']: p for p in chapter['paragraphs'] if p['id'] in ordering}
            kept = [p for p in chapter['paragraphs'] if p['id'] not in ordering]
            for pid, position in sorted(ordering.items(), key=lambda item: item[1]):
                kept.insert(min(position - 1, len(kept)), incoming[pid])
            chapter['paragraphs'] = kept
    incoming = {c['id']: c for c in candidate['chapters'] if c['id'] in orders}
    kept = [c for c in candidate['chapters'] if c['id'] not in orders]
    for cid, order in sorted(orders.items(), key=lambda item: item[1][0]):
        kept.insert(min(order[0] - 1, len(kept)), incoming[cid])
    candidate['chapters'] = kept
    if not errors:
        validate(candidate)
    return dict(project=candidate, changes=changes, errors=errors, revision=project['revision'])


def player_html(project, offline=False):
    project = decorate(project)
    import management
    project['display_name'] = management.branding()['display_name']
    progress_file = ROOT / 'data' / 'progress' / (project['id'] + '.json')
    if not offline and progress_file.exists():
        project['progress'] = json.loads(progress_file.read_text(encoding='utf-8'))
    if not project['total'] or project['ready'] != project['total']:
        raise ValueError(f'请先准备全部语音（{project["ready"]}/{project["total"]}）')
    if offline:
        for chapter in project['chapters']:
            for segment in chapter['segments']:
                audio = ROOT / 'data' / segment['audio'].lstrip('/')
                segment['audio'] = 'data:audio/wav;base64,' + base64.b64encode(audio.read_bytes()).decode()
    background = project['settings']['background']
    if background:
        path = ASSETS / Path(background).name
        mime = {'.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp'}[path.suffix]
        project['settings']['background'] = f'data:{mime};base64,' + base64.b64encode(path.read_bytes()).decode()
    project['avatar'] = 'data:image/svg+xml;base64,' + base64.b64encode((ROOT / 'static/avatar.svg').read_bytes()).decode()
    project['character_data'] = characters.load(ROOT, project['character'], offline=offline) if project.get('character') else None
    project['offline'] = offline
    template = (ROOT / 'static/player.html').read_text(encoding='utf-8')
    template = template.replace('/*CHARACTER_PLAYER*/', (ROOT / 'static/character-player.js').read_text(encoding='utf-8'))
    return template.replace('/*STORY_DATA*/null', json.dumps(project, ensure_ascii=False).replace('<', '\\u003c'))


def action(payload):
    command = payload.get('action')
    if command == 'split_paragraphs':
        text = payload.get('text')
        if not isinstance(text, str) or not 1 <= len(text.strip()) <= 100000:
            raise ValueError('请粘贴1–100000字符的文章')
        return dict(paragraphs=split_text(re.sub(r'(?<=[。！？])(?=\S)', '\n', text)))
    if command == 'open_audio_folder':
        import os
        os.startfile(str(ROOT / 'data' / 'audio'))
        return dict(ok=True)
    if command == 'create':
        key = uuid.uuid4().hex
        defaults = DEFAULTS
        if (PROJECTS.parent / 'settings.json').exists():
            defaults = json.loads((PROJECTS.parent / 'settings.json').read_text(encoding='utf-8'))
        project = validate(dict(id=key, title=payload.get('title', '未命名作品'), settings=defaults, chapters=[], revision=1))
        with LOCK:
            write_json(PROJECTS / (key + '.json'), project)
        return decorate(project)
    if command == 'defaults':
        result = settings(payload['settings'])
        with LOCK:
            write_json(PROJECTS.parent / 'settings.json', result)
        return result
    if command == 'restore':
        incoming = copy.deepcopy(payload['project'])
        incoming['id'] = uuid.uuid4().hex
        incoming['revision'] = 1
        project = validate(incoming)
        background = project['settings']['background']
        if background and not (ASSETS / Path(background).name).exists():
            project['settings']['background'] = ''
        character = project.get('character')
        project = {k: project[k] for k in ('id', 'title', 'settings', 'chapters', 'revision')}
        project['character'] = character if character and (ROOT / 'data/characters' / character / 'manifest.json').is_file() else None
        project['chapters'] = [{k: c[k] for k in ('id', 'title', 'paragraphs')} for c in project['chapters']]
        with LOCK:
            write_json(PROJECTS / (project['id'] + '.json'), project)
        return decorate(project)
    project = load(payload.get('id'))
    if command == 'archive':
        with LOCK:
            project = load(project['id'])
            project['archived'] = True
            write_json(PROJECTS / (project['id'] + '.json'), project)
        return dict(ok=True)
    if command == 'progress':
        chapter = next((c for c in decorate(project)['chapters'] if c['id'] == payload.get('chapter')), None)
        if chapter is None or not any(s['id'] == payload.get('segment') for s in chapter['segments']):
            raise ValueError('播放位置无效')
        folder = ROOT / 'data' / 'progress'
        folder.mkdir(exist_ok=True)
        with LOCK:
            write_json(folder / (project['id'] + '.json'), dict(chapter=payload['chapter'], segment=payload['segment']))
        return dict(ok=True)
    if command == 'save':
        incoming = payload['project']
        incoming['id'] = project['id']
        return save(incoming, payload['revision'])
    if command in ('import_preview', 'import_commit'):
        if payload.get('revision') != project['revision']:
            raise ValueError('作品已更新，请重新预览')
        result = preview(project, payload.get('csv', ''))
        if command == 'import_preview':
            result.pop('project')
            return result
        if result['errors']:
            raise ValueError('模板存在错误，请修正后重新导入')
        return save(result['project'], project['revision'])
    if command == 'prepare':
        prepared = decorate(project)
        for chapter in prepared['chapters']:
            if payload.get('chapter') and chapter['id'] != payload['chapter']:
                continue
            for segment in chapter['segments']:
                GENERATE(dict(text=segment['text'], voice=project['settings']['voice'], rate=project['settings']['rate']))
        return decorate(load(project['id']))
    if command == 'background':
        match = re.fullmatch(r'data:image/(png|jpeg|webp);base64,(.+)', payload.get('image', ''), re.S)
        if not match:
            raise ValueError('只接受 PNG / JPEG / WebP 图片')
        content = base64.b64decode(match[2], validate=True)
        if len(content) > 5 * 1024 * 1024:
            raise ValueError('背景最多 5MB')
        ext = {'png': 'png', 'jpeg': 'jpg', 'webp': 'webp'}[match[1]]
        signatures = {'png': content.startswith(b'\x89PNG\r\n\x1a\n'), 'jpg': content.startswith(b'\xff\xd8'), 'webp': content.startswith(b'RIFF') and content[8:12] == b'WEBP'}
        if not signatures[ext]:
            raise ValueError('图片内容与类型不一致')
        name = hashlib.sha256(content).hexdigest() + '.' + ext
        (ASSETS / name).write_bytes(content)
        return dict(url='/assets/' + name)
    if command == 'export':
        content = player_html(project, True)
        target = EXPORTS / (project['id'] + '.zip')
        with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as archive:
            archive.writestr('index.html', content)
            archive.writestr('project.json', json.dumps(project, ensure_ascii=False, indent=2))
            archive.writestr('使用说明.txt', '解压后使用 Edge 或 Chrome 打开 index.html，点击开始播放。无需 Python、模型或本地服务。\n')
        return dict(url='/exports/' + target.name)
    raise ValueError('未知作品操作')
