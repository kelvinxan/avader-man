import unittest
import speech_rules


class VoiceLanguageTests(unittest.TestCase):
    def test_bundled_english_voices_explain_chinese_mismatch(self):
        for voice in speech_rules.ENGLISH_ONLY:
            for text in ('你好，世界。','Hello，北京。'):
                with self.assertRaisesRegex(ValueError,'英语音色.*正文含有中文.*Xiaoxiao'):
                    speech_rules.validate_voice_text(text,voice)

    def test_english_and_chinese_voices_are_not_blocked(self):
        speech_rules.validate_voice_text('Hello world.','Microsoft Aria')
        for voice in ('Microsoft Xiaoxiao','Microsoft Yunxi'):
            speech_rules.validate_voice_text('你好，世界。',voice)
