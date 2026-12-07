"""Original-text answers with revision checks and existing durable TTS cache."""
import article_search

NOT_FOUND = "Sorry, I couldn't find that in this article."


def action(payload, chapters):
    project = chapters.validate(chapters.load(payload.get('id')))
    if type(payload.get('revision')) is not int or payload['revision'] != project['revision']:
        raise ValueError('文章已修改，请重新打开问答并搜索')
    if payload.get('action') == 'search':
        return article_search.search(project, payload.get('question'), payload.get('chapter_id'))
    if payload.get('action') != 'audio':
        raise ValueError('未知问答操作')
    if payload.get('kind') == 'not_found':
        result = article_search.search(project, payload.get('question'), payload.get('scope_chapter'))
        if result['candidates']:
            raise ValueError('存在候选段落，请先确认候选')
        text = NOT_FOUND
    else:
        chapter = next((c for c in project['chapters'] if c['id'] == payload.get('chapter_id')), None)
        paragraph = next((p for p in chapter['paragraphs'] if p['id'] == payload.get('paragraph_id')), None) if chapter else None
        if not paragraph or article_search.fingerprint(paragraph['text']) != payload.get('fingerprint'):
            raise ValueError('原文段落已变化，请重新搜索')
        text = paragraph['text']
    segments = chapters.split_text(text)
    index = payload.get('segment', 0)
    if type(index) is not int or not 0 <= index < len(segments):
        raise ValueError('无效播报片段')
    record = chapters.GENERATE(dict(text=segments[index], voice=project['settings']['voice'], rate=project['settings']['rate']))
    # Generation can take time; do not return an answer for a stale document.
    if chapters.load(project['id'])['revision'] != project['revision']:
        raise ValueError('生成时文章已修改，请重新搜索；已生成音频仍保留')
    return dict(record=record, segment=index, total=len(segments), revision=project['revision'])
