"""Create local Xiaoban examples from a user-supplied animaformer ZIP; never overwrite projects."""
import argparse
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'avatar-basic'))
import characters
import chapters


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('zip', type=Path)
    args=parser.parse_args()
    if args.zip.stat().st_size>32*1024*1024:
        raise ValueError('案例ZIP最多32MiB')
    content=args.zip.read_bytes()
    app=ROOT/'avatar-basic'
    chapters.configure(app,None,lambda key:None)
    for mode in ('gif','sequence','video'):
        key='xiaoban-case-'+mode
        target=chapters.PROJECTS/(key+'.json')
        if target.exists():
            print('SKIPPED existing project:',key)
            continue
        imported=characters.import_zip(app,content,mode)
        project=chapters.validate(dict(id=key,title='小伴实际案例 · '+mode,revision=1,character=imported['id'],settings=dict(chapters.DEFAULTS),
            chapters=[dict(id='introduction',title='The Library',paragraphs=[dict(id='hours',text='The library opens at nine in the morning. It is closed on Sunday.'),dict(id='books',text='Visitors can borrow three books for two weeks.')])]))
        chapters.write_json(target,project)
        print('CREATED',key,'character',imported['id'])
    print('Open the 4.0 studio, prepare the example audio, then present or ask a question.')


if __name__=='__main__':main()
