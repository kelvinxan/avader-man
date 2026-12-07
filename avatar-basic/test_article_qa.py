import copy
import io
from pathlib import Path
import tempfile
import unittest
import wave

import article_qa
import article_search
import chapters
import local_asr


class ArticleQuestions(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.generated = []
        def generate(payload):
            self.generated.append(payload)
            return dict(text=payload['text'], cached=False, audio_url='/audio/test.wav')
        chapters.configure(Path(folder.name), generate, lambda key: None)
        project = chapters.action(dict(action='create', title='Library'))
        project['chapters'] = [dict(id='hours', title='Opening hours', paragraphs=[
            dict(id='time', text='The library opens at nine in the morning. It is closed on Sunday.'),
            dict(id='books', text='Visitors can borrow three books for two weeks.')])]
        self.project = chapters.save(project, project['revision'])

    def request(self, **data):
        return article_qa.action(dict(id=self.project['id'], revision=self.project['revision'], **data), chapters)

    def test_candidates_preserve_original_and_require_confirmation(self):
        result = self.request(action='search', question='When does the library open?')
        self.assertEqual(result['status'], 'choose')
        self.assertEqual(result['candidates'][0]['text'], self.project['chapters'][0]['paragraphs'][0]['text'])
        self.assertFalse(self.generated)

    def test_absent_information_and_empty_queries_do_not_pick_arbitrary_paragraph(self):
        for question in ('What color is the library roof?', 'What is the weather tomorrow?', 'How?'):
            self.assertEqual(self.request(action='search', question=question)['status'], 'not_found')
        with self.assertRaises(ValueError):
            self.request(action='search', question=' ')

    def test_scope_does_not_search_another_chapter(self):
        self.project['chapters'].append(dict(id='garden', title='Garden', paragraphs=[dict(id='flowers', text='The flowers are red.')]))
        self.project = chapters.save(self.project, self.project['revision'])
        result = self.request(action='search', question='What color are the flowers?', chapter_id='hours')
        self.assertEqual(result['status'], 'not_found')

    def test_audio_uses_stored_original_not_client_supplied_text(self):
        item = self.request(action='search', question='library')['candidates'][0]
        result = self.request(action='audio', chapter_id=item['chapter_id'], paragraph_id=item['paragraph_id'],
                              fingerprint=item['fingerprint'], text='Fabricated answer')
        self.assertEqual(result['record']['text'], chapters.split_text(item['text'])[0])
        self.assertEqual(result['total'], len(chapters.split_text(item['text'])))
        second = self.request(action='audio', chapter_id=item['chapter_id'], paragraph_id=item['paragraph_id'],
                              fingerprint=item['fingerprint'], segment=1)
        self.assertEqual(result['record']['text'] + ' ' + second['record']['text'], item['text'])
        self.assertEqual(self.generated[0]['voice'], self.project['settings']['voice'])

    def test_stale_revision_and_changed_fingerprint_block_playback(self):
        with self.assertRaisesRegex(ValueError, '段落已变化'):
            self.request(action='audio', chapter_id='hours', paragraph_id='time', fingerprint='wrong')
        old = copy.deepcopy(self.project)
        self.project = chapters.save(self.project, self.project['revision'])
        with self.assertRaisesRegex(ValueError, '文章已修改'):
            article_qa.action(dict(id=old['id'], revision=old['revision'], action='search', question='library'), chapters)

    def test_not_found_prompt_is_fixed_and_cannot_override_existing_candidates(self):
        result = self.request(action='audio', kind='not_found', question='weather tomorrow')
        self.assertEqual(result['record']['text'], article_qa.NOT_FOUND)
        with self.assertRaisesRegex(ValueError, '存在候选'):
            self.request(action='audio', kind='not_found', question='library')

    def test_mutation_during_synthesis_invalidates_result(self):
        def mutate(payload):
            chapters.save(self.project, self.project['revision'])
            return {'text': payload['text']}
        chapters.GENERATE = mutate
        with self.assertRaisesRegex(ValueError, '生成时文章已修改'):
            self.request(action='audio', kind='not_found', question='weather tomorrow')


class WavValidation(unittest.TestCase):
    def wav(self, rate=16000, seconds=.3, silent=False):
        output = io.BytesIO()
        with wave.open(output, 'wb') as stream:
            stream.setparams((1, 2, rate, 0, 'NONE', 'not compressed'))
            stream.writeframes((b'\0\0' if silent else b'\x80\x01') * int(rate * seconds))
        return output.getvalue()

    def test_pcm_format_silence_duration_and_truncation(self):
        self.assertAlmostEqual(local_asr.validate_wav(self.wav()), .3)
        for value in (self.wav(rate=48000), self.wav(seconds=.1), self.wav(silent=True), self.wav()[:-2], b'not wav'):
            with self.assertRaises(ValueError):
                local_asr.validate_wav(value)

    def test_missing_resources_are_reported(self):
        with tempfile.TemporaryDirectory() as folder:
            recognizer = local_asr.Recognizer(folder)
            self.assertFalse(recognizer.status()['available'])
            with self.assertRaisesRegex(RuntimeError, '模型尚未准备'):
                recognizer.transcribe(self.wav(), 'test-request-123')

    def test_cancel_before_upload_arrives_does_not_start_engine(self):
        with tempfile.TemporaryDirectory() as folder:
            recognizer = local_asr.Recognizer(folder)
            for path in (recognizer.exe, recognizer.model):
                path.parent.mkdir(parents=True, exist_ok=True)
                path.touch()
            recognizer.cancel('cancel-before-start')
            with self.assertRaisesRegex(RuntimeError, '提问已取消'):
                recognizer.transcribe(self.wav(), 'cancel-before-start')
            self.assertFalse(recognizer.active)
            self.assertFalse(recognizer.lock.locked())
            with self.assertRaises(ValueError):
                recognizer.cancel([])


if __name__ == '__main__':
    unittest.main()
