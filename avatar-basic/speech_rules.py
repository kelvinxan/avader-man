"""Capabilities of the currently bundled local English Narrator voices."""
import re

ENGLISH_ONLY = {'Microsoft Aria', 'Microsoft Jenny', 'Microsoft Guy', 'Microsoft Sonia', 'Microsoft Ryan'}


def validate_voice_text(text, voice):
    if voice in ENGLISH_ONLY and re.search(r'[\u3400-\u4dbf\u4e00-\u9fff\U00020000-\U0002fa1f]', text):
        raise ValueError(f'{voice.replace("Microsoft ", "")} 是当前安装的英语音色，正文含有中文，无法用此语音包生成。请选择晓晓（Xiaoxiao）或云希（Yunxi），或将正文改为英文。已保存的文章不会丢失。')
