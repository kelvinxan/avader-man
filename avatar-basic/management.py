"""3.0 local diagnostics, branding configuration and durable serial synthesis jobs."""
import copy
import hashlib
import json
import queue
import threading
import time
import uuid
import wave
import speech_rules
from pathlib import Path

VERSION = '4.0.0-dev.6'
INSTALLER_NAME = 'natural-TTS SAPI'
LOCK = threading.RLock()
PENDING = queue.Queue()


def configure(root, chapter_module, synthesize):
    global ROOT, CHAPTERS, SYNTHESIZE, JOBS
    ROOT, CHAPTERS, SYNTHESIZE = root, chapter_module, synthesize
    JOBS = root / 'data/jobs'
    JOBS.mkdir(parents=True, exist_ok=True)
    for path in JOBS.glob('*.json'):
        try:
            job = json.loads(path.read_text(encoding='utf-8'))
            if job['status'] in ('queued', 'running', 'cancelling'):
                job['status'] = 'interrupted'
                for item in job['items']:
                    if item['status'] == 'running':
                        item['status'] = 'pending'
                CHAPTERS.write_json(path, job)
        except (ValueError, KeyError, OSError):
            continue
    threading.Thread(target=worker, daemon=True, name='tts-serial-queue').start()


def branding():
    path = ROOT / 'data/app-settings.json'
    try:
        value = json.loads(path.read_text(encoding='utf-8'))
        name = value.get('display_name', INSTALLER_NAME)
        if not isinstance(name, str) or not name.strip() or len(name) > 80:
            name = INSTALLER_NAME
    except (ValueError, OSError):
        name = INSTALLER_NAME
    return dict(display_name=name, installer_name=INSTALLER_NAME, version=VERSION)


def projects():
    valid, issues = [], []
    for path in CHAPTERS.PROJECTS.glob('*.json'):
        try:
            project = CHAPTERS.validate(json.loads(path.read_text(encoding='utf-8')))
            if project['id'] != path.stem:
                raise ValueError('作品编号与文件名不一致')
            if type(project.get('revision')) is not int:
                raise ValueError('缺少作品修订号')
            valid.append(project)
        except (ValueError, KeyError, TypeError, AttributeError, OSError) as error:
            issues.append(dict(file=str(path), error=str(error), type='project'))
    return valid, issues


def diagnostics():
    valid, issues = projects()
    counts = dict(projects=0, archived_projects=0, chapters=0, paragraphs=0, segment_references=0,
                  ready_references=0, missing_references=0, unique_audio=0, orphan_audio=0)
    referenced = set()
    for project in valid:
        counts['archived_projects' if project.get('archived') else 'projects'] += 1
        for chapter in project['chapters']:
            counts['chapters'] += 1
            counts['paragraphs'] += len(chapter['paragraphs'])
            for paragraph in chapter['paragraphs']:
                for text in CHAPTERS.split_text(paragraph['text']):
                    config = dict(text=text, voice=project['settings']['voice'], rate=project['settings']['rate'], engine='windows-sapi-v1')
                    referenced.add(hashlib.sha256(json.dumps(config, ensure_ascii=False, sort_keys=True).encode()).hexdigest())
                    counts['segment_references'] += 1
                    digest = hashlib.sha256(json.dumps(config, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
                    counts['ready_references' if valid_audio(ROOT / 'data/audio', digest) else 'missing_references'] += 1
    folder = ROOT / 'data/audio'
    for digest in {p.stem for p in folder.glob('*.json')} | {p.stem for p in folder.glob('*.wav')}:
        if valid_audio(folder, digest):
            counts['unique_audio'] += 1
            counts['orphan_audio'] += digest not in referenced
        else:
            issues.append(dict(file=str(folder / digest), error='缺少 WAV/JSON，或元数据/音频无效', type='audio'))
    jobs, job_issues = list_jobs()
    return dict(**branding(), data_directory=str(ROOT / 'data'), counts=counts, issues=issues + job_issues,
                jobs=jobs, archived=[dict(id=p['id'], title=p['title']) for p in valid if p.get('archived')],
                note='章节、段落、片段引用统计包含归档作品。同一音频可被多处引用，未引用音频不自动删除。')


def valid_audio(folder, digest):
    try:
        import wave
        meta = json.loads((folder / (digest + '.json')).read_text(encoding='utf-8'))
        if not all(k in meta for k in ('id', 'text', 'voice', 'rate', 'duration', 'created_at', 'audio_url')):
            return False
        with wave.open(str(folder / (digest + '.wav'))) as stream:
            return stream.getnframes() > 0 and stream.getframerate() > 0
    except (OSError, ValueError, EOFError, wave.Error, TypeError):
        return False


def list_jobs():
    jobs, issues = [], []
    for path in JOBS.glob('*.json'):
        try:
            value = json.loads(path.read_text(encoding='utf-8'))
            jobs.append(dict(chapter=value.get('chapter'), **{k: value[k] for k in ('id', 'title', 'project_id', 'revision', 'status', 'done', 'total', 'failed', 'created_at')}))
        except (KeyError, ValueError, OSError) as error:
            issues.append(dict(file=str(path), error=str(error), type='job'))
    return sorted(jobs, key=lambda x: x['created_at'], reverse=True), issues


def action(payload):
    op = payload['action']
    with LOCK:
        if op == 'speech_checkpoint':
            key = payload.get('job_id','')
            if not isinstance(key,str) or not __import__('re').fullmatch('[a-f0-9]{32}',key):
                raise ValueError('任务编号无效')
            job = json.loads((JOBS / (key+'.json')).read_text(encoding='utf-8'))
            if job['project_id'] != payload.get('id') or job['status'] != 'succeeded':
                raise ValueError('语音任务尚未完成或不属于当前作品')
            return dict(saved=save_speech_checkpoint(job))
        if op == 'app_settings':
            name = payload.get('display_name', '').strip()
            if not name or len(name) > 80:
                raise ValueError('显示名称须为 1–80 字符')
            CHAPTERS.write_json(ROOT / 'data/app-settings.json', dict(display_name=name))
            return branding()
        if op == 'unarchive':
            project = CHAPTERS.load(payload['id'])
            project.pop('archived', None)
            project['revision'] += 1
            CHAPTERS.write_json(CHAPTERS.PROJECTS / (project['id'] + '.json'), project)
            return dict(ok=True)
        if op == 'job_create':
            project = CHAPTERS.load(payload['id'])
            decorated = CHAPTERS.decorate(project)
            items = [dict(text=s['text'], status='pending') for c in decorated['chapters']
                     if not payload.get('chapter') or c['id'] == payload['chapter'] for s in c['segments']]
            if not items:
                raise ValueError('没有可生成的内容')
            for item in items:
                speech_rules.validate_voice_text(item['text'], project['settings']['voice'])
            for job in list_jobs()[0]:
                stored = json.loads((JOBS / (job['id'] + '.json')).read_text(encoding='utf-8'))
                if (stored['project_id'], stored['revision'], stored.get('chapter')) == (project['id'], project['revision'], payload.get('chapter')) and stored['status'] in ('queued', 'running', 'cancelling'):
                    return stored
            job = dict(id=uuid.uuid4().hex, project_id=project['id'], title=project['title'], revision=project['revision'],
                       chapter=payload.get('chapter'), voice=project['settings']['voice'], rate=project['settings']['rate'],
                       engine='windows-sapi-v1', status='queued', items=items, total=len(items), done=0, failed=0, created_at=time.time())
            CHAPTERS.write_json(JOBS / (job['id'] + '.json'), job)
            PENDING.put(job['id'])
            return job
        key = payload.get('job_id', '')
        if not isinstance(key, str) or not __import__('re').fullmatch('[a-f0-9]{32}', key):
            raise ValueError('任务编号无效')
        path = JOBS / (key + '.json')
        job = json.loads(path.read_text(encoding='utf-8'))
        if op == 'job_cancel':
            if job['status'] in ('running', 'queued'):
                job['status'] = 'cancelling' if job['status'] == 'running' else 'cancelled'
        elif op == 'job_retry':
            if job['status'] not in ('failed', 'interrupted', 'cancelled'):
                raise ValueError('此任务当前不能恢复')
            for item in job['items']:
                if item['status'] != 'succeeded':
                    item['status'] = 'pending'
            job['status'], job['failed'] = 'queued', 0
            PENDING.put(key)
        else:
            raise ValueError('未知任务操作')
        CHAPTERS.write_json(path, job)
        return job


def save_speech_checkpoint(job):
    """Persist references without replacing edits or incrementing the document revision."""
    with CHAPTERS.LOCK:
        project = CHAPTERS.load(job['project_id'])
        if project['revision'] != job['revision']:
            return False
        record = dict(job_id=job['id'], revision=job['revision'], status=job['status'],
                      voice=job['voice'], rate=job['rate'], saved_at=time.time(),
                      references=[dict(segment=i, audio_id=item['audio_id']) for i,item in enumerate(job['items'])
                                  if item['status']=='succeeded' and item.get('audio_id')])
        project.setdefault('speech_preparations',{})[job.get('chapter') or '*'] = record
        CHAPTERS.write_json(CHAPTERS.PROJECTS / (project['id']+'.json'),project)
        return True


def worker():
    while True:
        key = PENDING.get()
        path = JOBS / (key + '.json')
        try:
            with LOCK:
                job = json.loads(path.read_text(encoding='utf-8'))
                if job['status'] != 'queued':
                    continue
                job['status'] = 'running'
                CHAPTERS.write_json(path, job)
            for index in range(job['total']):
                with LOCK:
                    job = json.loads(path.read_text(encoding='utf-8'))
                    if job['status'] == 'cancelling':
                        job['status'] = 'cancelled'
                        CHAPTERS.write_json(path, job)
                        break
                    if job['items'][index]['status'] == 'succeeded':
                        continue
                    job['items'][index]['status'] = 'running'
                    CHAPTERS.write_json(path, job)
                try:
                    result = SYNTHESIZE(dict(text=job['items'][index]['text'], voice=job['voice'], rate=job['rate']))
                    outcome = dict(status='succeeded', audio_id=result['id'])
                except Exception as error:
                    outcome = dict(status='failed', error=str(error))
                with LOCK:
                    job = json.loads(path.read_text(encoding='utf-8'))
                    job['items'][index].update(outcome)
                    job['done'] = sum(x['status'] == 'succeeded' for x in job['items'])
                    job['failed'] = sum(x['status'] == 'failed' for x in job['items'])
                    CHAPTERS.write_json(path, job)
            with LOCK:
                job = json.loads(path.read_text(encoding='utf-8'))
                if job['status'] in ('running', 'cancelling'):
                    job['status'] = 'cancelled' if job['status'] == 'cancelling' else ('failed' if job['failed'] else 'succeeded')
                if job['status'] in ('succeeded','failed','cancelled'):
                    try:
                        job['project_saved'] = save_speech_checkpoint(job)
                    except (OSError, ValueError, KeyError) as error:
                        job['project_saved'] = False
                        job['save_error'] = str(error)
                CHAPTERS.write_json(path, job)
        except Exception as error:
            print('Task worker error:', key, str(error), flush=True)
        finally:
            PENDING.task_done()
