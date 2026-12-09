import json
from pathlib import Path
import tempfile
import threading
import time
import unittest
import chapters
import management


class ManagementTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.root = Path(cls.temp.name)
        cls.calls = []
        cls.started, cls.release = threading.Event(), threading.Event()
        cls.fail_once = True
        def engine(payload):
            cls.calls.append(payload['text'])
            if payload['text'] == 'Block.':
                cls.started.set()
                cls.release.wait(5)
            if payload['text'] == 'Retry.' and cls.fail_once:
                cls.fail_once = False
                raise RuntimeError('temporary test failure')
            return dict(id='a' * 64)
        chapters.configure(cls.root, engine, lambda key: None)
        jobs = cls.root / 'data/jobs'
        jobs.mkdir()
        (jobs / ('f' * 32 + '.json')).write_text(json.dumps(dict(id='f'*32, status='running', items=[dict(status='running')], title='old', project_id='old', revision=1, done=0,total=1,failed=0,created_at=0)))
        management.configure(cls.root, chapters, engine)

    @classmethod
    def tearDownClass(cls):
        cls.release.set()
        management.PENDING.join()
        cls.temp.cleanup()

    def project(self, texts):
        p = chapters.action(dict(action='create', title='Queue test'))
        p['chapters'] = [dict(id='c1', title='One', paragraphs=[dict(id='p'+str(i), text=t) for i,t in enumerate(texts)])]
        return chapters.save(p, p['revision'])

    def wait(self, key, state):
        for _ in range(200):
            job = json.loads((management.JOBS / (key+'.json')).read_text())
            if job['status'] == state:
                return job
            time.sleep(.01)
        self.fail(str(job))

    def test_restart_marks_unfinished_interrupted(self):
        self.assertEqual(json.loads((management.JOBS / ('f'*32+'.json')).read_text())['status'], 'interrupted')

    def test_completed_chapter_saves_references_without_browser(self):
        p = self.project(['A saved chapter.'])
        job = management.action(dict(action='job_create', id=p['id'], chapter='c1'))
        result = self.wait(job['id'], 'succeeded')
        saved = chapters.load(p['id'])
        self.assertTrue(result['project_saved'])
        self.assertEqual(saved['revision'],p['revision'])
        self.assertEqual(saved['speech_preparations']['c1']['references'][0]['audio_id'],'a'*64)
        edited = chapters.save(saved,saved['revision'])
        self.assertFalse(management.save_speech_checkpoint(result))
        self.assertEqual(chapters.load(p['id'])['revision'],edited['revision'])

    def test_language_mismatch_is_rejected_before_queuing(self):
        p = self.project(['纯中文测试。'])
        with self.assertRaisesRegex(ValueError,'英语音色'):
            management.action(dict(action='job_create',id=p['id']))
        self.assertEqual(chapters.load(p['id'])['chapters'][0]['paragraphs'][0]['text'],'纯中文测试。')

    def test_cancel_after_current_and_keep_success(self):
        p = self.project(['Block.', 'Do not generate.'])
        job = management.action(dict(action='job_create', id=p['id']))
        self.assertTrue(self.started.wait(3))
        duplicate = management.action(dict(action='job_create', id=p['id']))
        self.assertEqual(duplicate['id'], job['id'])
        management.action(dict(action='job_cancel', job_id=job['id']))
        self.release.set()
        result = self.wait(job['id'], 'cancelled')
        self.assertEqual(result['done'], 1)
        self.assertNotIn('Do not generate.', self.calls)

    def test_retry_only_failed_snapshot(self):
        p = self.project(['Keep.', 'Retry.'])
        job = management.action(dict(action='job_create', id=p['id']))
        self.wait(job['id'], 'failed')
        # Editing the source does not rewrite an existing task snapshot.
        p['chapters'][0]['paragraphs'][0]['text'] = 'Edited.'
        chapters.save(p, p['revision'])
        management.action(dict(action='job_retry', job_id=job['id']))
        self.assertEqual(self.wait(job['id'], 'succeeded')['done'], 2)
        self.assertEqual(self.calls.count('Keep.'), 1)
        self.assertNotIn('Edited.', self.calls)

    def test_bad_project_is_reported_without_hiding_valid_projects(self):
        self.project(['Valid.'])
        (chapters.PROJECTS / 'broken.json').write_text('{broken')
        valid, issues = management.projects()
        self.assertTrue(valid)
        self.assertTrue(any('broken.json' in i['file'] for i in issues))


if __name__ == '__main__':
    unittest.main()
