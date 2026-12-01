# Rebuilds the trimmed fonts in src/assets/fonts from the @fontsource-variable packages.
# pip install fonttools brotli, then run from the repo root: python scripts/fonts.py
import sys,os,io
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset
N='node_modules/@fontsource-variable/'; out='src/assets/fonts/'; os.makedirs(out,exist_ok=True)
uni=set(range(0x20,0x7f))|set(range(0xa0,0x100))|{0x2010,0x2011,0x2012,0x2013,0x2014,0x2018,0x2019,0x201c,0x201d,0x2022,0x2026,0x20ac,0x2122,0x2190,0x2191,0x2192,0x2193,0x2212,0x202f,0x2009}
for name,path,lim in [('newsreader',N+'newsreader/files/newsreader-latin-opsz-normal.woff2',{'wght':400}),('archivo',N+'archivo/files/archivo-latin-wdth-normal.woff2',{'wght':(400,900),'wdth':(90,125)})]:
    f=TTFont(path); print(name,[(a.axisTag,a.minValue,a.defaultValue,a.maxValue) for a in f['fvar'].axes],os.path.getsize(path))
    f=instancer.instantiateVariableFont(f,lim)
    o=subset.Options(); o.flavor='woff2'; o.layout_features=['kern','liga','clig','calt','ccmp','locl','mark','mkmk','rlig','tnum','lnum','pnum']; o.name_IDs=['*']; o.hinting=False
    s=subset.Subsetter(o); s.populate(unicodes=uni); s.subset(f); f.flavor='woff2'; p=out+name+'.woff2'; f.save(p); print('  ->',os.path.getsize(p))
