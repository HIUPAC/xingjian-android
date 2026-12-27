"""Regenerate the three local, renamed OFL WOFF2 subsets. No downloads.

Pass a folder containing song.ttf, wenkai.ttf, fang.ttf and song.ofl, OFL.txt,
zhuque.ofl. See docs/界面验收.md. Only needed when updating fonts.
Requires fonttools[woff]; not part of the Gradle or APK runtime.
"""
import argparse
import hashlib
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ASSETS=Path(__file__).resolve().parents[1]/'app'/'src'/'main'/'assets'
FONTS=[
    ('song', 'song.ofl', 'XJ Coast Serif', 720, 'Noto Serif SC', 'https://github.com/google/fonts/tree/main/ofl/notoserifsc'),
    ('wenkai', 'OFL.txt', 'XJ Coast Brush', 500, 'LXGW WenKai Medium', 'https://github.com/lxgw/LxgwWenKai'),
    ('fang', 'zhuque.ofl', 'XJ Coast Text', 400, 'Zhuque Fangsong', 'https://github.com/TrionesType/zhuque'),
]

def repertoire():
    # CJK text only: time, dates, numbers and other scripts stay in system UI.
    chars=set('，。？！：、；“”‘’《》【】（）…—「」『』·')
    for i in range(0x4e00,0x9fff+1):
        try:
            chr(i).encode('gb2312')
        except UnicodeError:
            continue
        chars.add(chr(i))
    chars.update(c for f in ASSETS.iterdir() if f.suffix in ['.js','.html']
                 for c in f.read_text('utf-8') if '\u3400'<=c<='\u9fff')
    return {ord(c) for c in chars}

def generate(folder):
    chars=repertoire()
    notices=[]
    for fn,ofl,name,weight,original,source in FONTS:
        path=folder/(fn+'.ttf')
        font=TTFont(path,recalcTimestamp=False)
        meta=font['name']
        copyright_line=meta.getDebugName(0) or ''
        version=meta.getDebugName(5) or ''
        license_text=(folder/ofl).read_text('utf-8-sig').strip()
        if 'SIL OPEN FONT LICENSE' not in license_text.upper():
            raise ValueError(ofl)
        notices.append('\n'.join([name+' · '+original,version,source,copyright_line,
                       'Modified Chinese subset for the Xingjian UI. Licensed under the SIL OFL 1.1.',license_text]))
        # Subset before instantiating the variable font to avoid excess memory.
        options=subset.Options()
        options.name_IDs=['*']
        options.name_languages=['*']
        options.hinting=False
        options.layout_features=['locl','ccmp']
        worker=subset.Subsetter(options=options)
        worker.populate(unicodes=chars)
        worker.subset(font)
        if 'fvar' in font:
            font=instantiateVariableFont(font,{'wght':weight},inplace=True,updateFontNames=False)
        if 'STAT' in font:
            del font['STAT']
        font['OS/2'].usWeightClass=weight
        meta=font['name']
        # Remove every family/subfamily alias, including localized versions.
        meta.names=[r for r in meta.names if r.nameID in (0,5,7,8,9,11,12,13,14)]
        postscript=name.replace(' ','')+'-Regular'
        for k,value in [(1,name),(2,'Regular'),(3,postscript+';XJ4'),(4,name),(6,postscript)]:
            meta.setName(value,k,3,1,0x409)
        font.flavor='woff2'
        out=ASSETS/(fn+'.woff2')
        font.save(out)
        built=TTFont(out)
        assert all(ord(c) in built.getBestCmap() for c in '行笺下一站去哪儿出行比价手记')
        print(fn,len(built.getBestCmap()),out.stat().st_size,'original:',hashlib.sha256(path.read_bytes()).hexdigest())
    (ASSETS/'font-notices.txt').write_text('\n\n\n'.join(notices)+'\n',encoding='utf-8',newline='\n')

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder',type=Path)
    generate(parser.parse_args().folder)
