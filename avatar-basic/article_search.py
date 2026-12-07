"""Local keyword candidates. A ranking is not proof that an answer exists."""
from collections import Counter
import hashlib
import math
import re

STOP = set('a an the is are was were be been do does did have has had what which who whom when where why how can could would should please tell me about in on at to of for and or with from this that it its article chapter'.split())


def tokens(text):
    return [t for t in re.findall(r"[a-z0-9]+(?:'[a-z]+)?", text.lower()) if t not in STOP]


def fingerprint(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def search(project, question, chapter_id=None):
    if not isinstance(question, str) or not 1 <= len(question.strip()) <= 500:
        raise ValueError('请输入 1–500 字符的问题')
    chapters = project['chapters']
    if chapter_id and not any(c['id'] == chapter_id for c in chapters):
        raise ValueError('章节不存在')
    documents = []
    for ci, chapter in enumerate(chapters):
        if chapter_id and chapter['id'] != chapter_id:
            continue
        for pi, paragraph in enumerate(chapter['paragraphs']):
            documents.append(dict(chapter_id=chapter['id'], chapter_title=chapter['title'],
                                  paragraph_id=paragraph['id'], paragraph_number=pi + 1,
                                  chapter_number=ci + 1, text=paragraph['text'],
                                  fingerprint=fingerprint(paragraph['text'])))
    query = set(tokens(question))
    counts = [Counter(tokens(d['text'])) for d in documents]
    average = sum(sum(c.values()) for c in counts) / max(len(counts), 1) or 1
    frequencies = {word: sum(word in count for count in counts) for word in query}
    ranked = []
    for document, count in zip(documents, counts):
        overlap = query.intersection(count)
        # Conservative candidate gate; even passing it requires user confirmation.
        if not query or len(overlap) / len(query) < .5:
            continue
        length = sum(count.values())
        score = sum(math.log(1 + (len(documents) - frequencies[w] + .5) / (frequencies[w] + .5))
                    * count[w] * 2.2 / (count[w] + 1.2 * (.25 + .75 * length / average)) for w in overlap)
        if score > 0:
            ranked.append(dict(document, score=round(score, 5)))
    ranked.sort(key=lambda d: (-d['score'], d['chapter_number'], d['paragraph_number']))
    return dict(project_id=project['id'], revision=project['revision'], question=question.strip(),
                mode='keyword-confirmation', status='choose' if ranked else 'not_found',
                candidates=ranked[:3], notice='关键词候选需要确认；当前尚未启用语义检索。')
