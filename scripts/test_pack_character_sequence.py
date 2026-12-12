import tempfile
from pathlib import Path
import unittest
import zipfile

import pack_character_sequence as packer


PNG = bytes.fromhex('89504e470d0a1a0a0000000d4948445200000001000000010804000000') + b'\0' * 8


class SequencePackTests(unittest.TestCase):
    def test_natural_order_manifest_and_actual_import(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            idle, speaking = root / '待机', root / '讲述'
            idle.mkdir(); speaking.mkdir()
            for name in ('动作10.PNG', '动作2.png', '动作1.png'):
                (idle / name).write_bytes(PNG + name.encode())
            (speaking / 'talk.png').write_bytes(PNG)
            output = root / '人物.zip'
            manifest = packer.pack(idle, speaking, output, '测试人物', idle_fps=10, speaking_fps=15)
            self.assertEqual(manifest['states']['idle']['frame_count'], 3)
            self.assertEqual(manifest['states']['speaking']['fps'], 15)
            with zipfile.ZipFile(output) as archive:
                self.assertEqual(archive.read('idle/frame_0002.png'), PNG + '动作2.png'.encode())
                self.assertEqual(archive.read('idle/frame_0003.png'), PNG + '动作10.PNG'.encode())
            result = packer.characters.import_zip(root / 'app', output.read_bytes(), 'sequence')
            self.assertEqual(result['character']['name'], '测试人物')
            self.assertEqual(len(result['character']['states']['idle']['frames']), 3)
            self.assertTrue((idle / '动作10.PNG').is_file())
            original = output.read_bytes()
            with self.assertRaises(FileExistsError):
                packer.pack(idle, speaking, output)
            self.assertEqual(output.read_bytes(), original)

    def test_invalid_input_leaves_no_archive(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            frames = root / 'frames'; frames.mkdir()
            output = root / 'bad.zip'
            with self.assertRaises(ValueError):
                packer.pack(frames, frames, output)
            (frames / 'one.png').write_bytes(PNG)
            for fps in (0, 31):
                with self.assertRaises(ValueError):
                    packer.pack(frames, frames, output, fps=fps)
            self.assertFalse(output.exists())


if __name__ == '__main__':
    unittest.main()
