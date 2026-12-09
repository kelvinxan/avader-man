import io
import json
from pathlib import Path
import struct
import tempfile
import unittest
import zipfile
import characters


PNG = b'\x89PNG\r\n\x1a\n'+struct.pack('>I',13)+b'IHDR'+struct.pack('>II',16,16)+b'\x08\x06\0\0\0'+b'\0'*4


class CharacterTests(unittest.TestCase):
    def setUp(self):
        self.folder=tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.root=Path(self.folder.name)

    def test_managed_assets_survive_source_and_inline_export(self):
        states={s:dict(frames=[('.png',PNG)],fps=12) for s in ('idle','speaking')}
        result=characters.store(self.root,'sequence','Example',states,PNG)
        again=characters.store(self.root,'sequence','Example',states,PNG)
        self.assertEqual(result['id'],again['id'])
        inline=characters.load(self.root,result['id'],offline=True)
        self.assertTrue(inline['states']['idle']['frames'][0].startswith('data:image/png;base64,'))
        self.assertTrue(inline['poster'].startswith('data:image/png;'))

    def test_bad_type_dimensions_and_inconsistent_frames(self):
        for frames in ([('.gif',PNG)],[('.png',PNG),('.png',PNG[:16]+struct.pack('>II',32,16)+PNG[24:])]):
            with self.assertRaises(ValueError):
                characters.store(self.root,'sequence','Bad',{s:dict(frames=frames) for s in ('idle','speaking')})

    def test_zip_rejects_traversal_duplicate_and_unbounded_expansion(self):
        for names in (['../outside.txt'],['a/manifest.json','a/manifest.json'],['/absolute.txt']):
            value=io.BytesIO()
            with zipfile.ZipFile(value,'w') as z:
                for name in names:z.writestr(name,'{}')
            with self.assertRaises(ValueError):characters.import_zip(self.root,value.getvalue(),'sequence')

    def test_zip_pattern_and_missing_file_reported(self):
        m=dict(schema='animaformer.character.v1',states={s:dict(directory=s,frame_count=1,pattern='frame_%04d.png') for s in ('idle','speaking')})
        value=io.BytesIO()
        with zipfile.ZipFile(value,'w') as z:z.writestr('manifest.json',json.dumps(m))
        with self.assertRaisesRegex(ValueError,'素材缺失'):characters.import_zip(self.root,value.getvalue(),'sequence')

    def test_external_or_missing_character_cannot_escape_storage(self):
        for key in ('../../outside','x',None):
            with self.assertRaises(ValueError):characters.load(self.root,key)
        with self.assertRaisesRegex(ValueError,'资源缺失'):characters.load(self.root,'a'*64)

    def test_project_save_preserves_character_and_other_projects(self):
        import chapters
        chapters.configure(self.root,lambda value:None,lambda key:None)
        first=chapters.action(dict(action='create',title='First'))
        other=chapters.action(dict(action='create',title='Other'))
        first['character']='a'*64
        saved=chapters.save(first,first['revision'])
        self.assertEqual(chapters.load(saved['id'])['character'],'a'*64)
        self.assertFalse(chapters.load(other['id']).get('character'))


if __name__=='__main__':unittest.main()
