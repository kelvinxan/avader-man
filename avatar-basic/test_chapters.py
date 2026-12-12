import copy
import tempfile
from pathlib import Path
import unittest
import chapters

HEADER = ','.join(chapters.FIELDS) + '\n'


class ImportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        chapters.configure(Path(self.temp.name), lambda p: None, lambda key: None)
        self.project = chapters.action(dict(action='create', title='Test'))

    def preview(self, body, project=None):
        return chapters.preview(project or self.project, HEADER + body)

    def test_incremental_import_keeps_unmentioned_content_and_order(self):
        initial = self.preview('a,One,1,p1,1,First\na,One,1,p2,2,Second\nb,Two,2,p1,1,Third\n')['project']
        update = self.preview('b,Two,2,p2,2,Fourth\n', initial)
        self.assertEqual([c['id'] for c in update['project']['chapters']], ['a', 'b'])
        self.assertEqual([p['text'] for p in update['project']['chapters'][1]['paragraphs']], ['Third', 'Fourth'])
        repeat = self.preview('a,One,1,p1,1,First\n', initial)
        self.assertEqual(repeat['changes'][0]['action'], '跳过')
        self.assertEqual(len(repeat['project']['chapters'][0]['paragraphs']), 2)
        changed = self.preview('a,One,1,p1,1,Changed\n', initial)
        self.assertEqual(changed['changes'][0]['action'], '更新')

    def test_duplicate_id_and_order_errors(self):
        for text in ('a,One,1,p1,1,A\na,One,1,p1,2,B\n', 'a,One,1,p1,1,A\na,One,1,p2,1,B\n', 'a,One,1,p1,1,A\nb,Two,1,p1,1,B\n'):
            self.assertTrue(self.preview(text)['errors'])

    def test_stale_save_does_not_overwrite(self):
        first = copy.deepcopy(self.project)
        chapters.save(first, first['revision'])
        with self.assertRaisesRegex(ValueError, '已被其他操作更新'):
            chapters.save(first, first['revision'])

    def test_visible_paragraph_split_handles_sentences_chinese_and_long_text(self):
        for text in ('First sentence. Second sentence! Third sentence?', '第一句。第二句！第三句？', 'word ' * 160):
            pieces = chapters.action(dict(action='split_paragraphs', text=text))['paragraphs']
            self.assertGreater(len(pieces), 1)
            self.assertTrue(all(0 < len(p) <= 260 for p in pieces))
            self.assertEqual(''.join(pieces).replace(' ', ''), text.replace(' ', ''))

    def test_bubble_position_defaults_and_bounds(self):
        self.assertEqual(chapters.settings({})['bubble_x'],85)
        for value in (0,50,100):
            self.assertEqual(chapters.settings(dict(bubble_x=value))['bubble_x'],value)
        for value in (-1,101,'50'):
            with self.assertRaises(ValueError):
                chapters.settings(dict(bubble_x=value))

    def test_vertical_positions_defaults_bounds_and_round_trip(self):
        for key in ('avatar_y', 'bubble_y'):
            self.assertEqual(chapters.settings({})[key], 0)
            for value in (-50, 0, 50):
                self.assertEqual(chapters.settings({key: value})[key], value)
            for value in (-51, 51, '20'):
                with self.assertRaises(ValueError):
                    chapters.settings({key: value})
        legacy = copy.deepcopy(self.project)
        legacy['settings'].pop('avatar_y')
        legacy['settings'].pop('bubble_y')
        self.assertEqual(chapters.decorate(legacy)['settings']['avatar_y'], 0)
        self.assertEqual(chapters.decorate(legacy)['settings']['bubble_y'], 0)
        project = copy.deepcopy(self.project)
        project['settings'].update(avatar_y=15, bubble_y=-20)
        saved = chapters.save(project, project['revision'])
        loaded = chapters.load(saved['id'])
        self.assertEqual(loaded['settings']['avatar_y'], 15)
        self.assertEqual(loaded['settings']['bubble_y'], -20)

    def test_sentence_segments_preserve_content_and_bound_size(self):
        text = 'Hello there. Welcome back! ' + 'a' * 600
        pieces = chapters.split_text(text)
        self.assertTrue(all(0 < len(p) <= 260 for p in pieces))
        self.assertEqual(''.join(pieces).replace(' ', ''), text.replace(' ', ''))


if __name__ == '__main__':
    unittest.main()
