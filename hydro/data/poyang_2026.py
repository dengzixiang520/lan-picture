"""Build offline Poyang comparisons using the frozen RF and 2026 Earth Search COGs."""
import base64
import gzip
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import requests
from fetch import ROOT, CACHE, BANDS, SIZE, SCENES, download, url_for

DATES = ['20260115', '20260505', '20261012', '20261201']
PAIRS = [
    ('year', '2026 年内 · 1 月至 12 月', 1, 4),
    ('spring', '2026 年内 · 1 月至 5 月', 1, 2),
    ('summer', '2026 年内 · 5 月至 10 月', 2, 3),
    ('autumn', '2026 年内 · 10 月至 12 月', 3, 4),
    ('oct', '同月对比 · 2022 与 2026 年 10 月', 0, 3),
]
CAT = json.loads((ROOT/'catalog.js').read_text('utf8').split('window.HydroCatalog=')[1].strip(';\n '))
BASE = CAT['regions'][0]
assert BASE['id']=='poyang' and BASE['scenes']==list(SCENES['poyang']) and CAT['size']==SIZE

def classify(data):
    # Identical feature scaling and thresholds to the 2020 trained browser model.
    x=data[:,:,:5].reshape(-1,5)
    total=np.zeros(len(x))
    for tree in CAT['trees']:
        def descend(node,ids):
            f,t,left,right,value=tree[node]
            if f<0:
                total[ids]+=value
                return
            mask=x[ids,f]<=t
            descend(left,ids[mask])
            descend(right,ids[~mask])
        descend(0,np.arange(len(x)))
    return (total/len(CAT['trees'])>.5).reshape(SIZE,SIZE)

def metadata(scene):
    path=CACHE/(scene+'.json')
    if not path.exists():
        request=requests.get('https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/'+scene,timeout=45)
        request.raise_for_status()
        path.write_text(json.dumps(request.json()),encoding='utf8')
    doc=json.loads(path.read_text('utf8'))
    attrs=doc['properties']
    assert doc['id']==scene and attrs['earthsearch:boa_offset_applied'] is True
    assert attrs['eo:cloud_cover']<5 and attrs['s2:nodata_pixel_percentage']<1
    assets={v['href']:v for v in doc['assets'].values()}
    for band in BANDS:
        asset=assets[url_for(scene,band)]
        t=asset['proj:transform']
        assert [t[2],t[5]]==BASE['origin'] and t[0]*asset['proj:shape'][1]==109800
        assert -t[4]*asset['proj:shape'][0]==109800 and t[1]==t[3]==0
    return dict(id=scene,cloud=attrs['eo:cloud_cover'],nodata=attrs['s2:nodata_pixel_percentage'])

def main():
    CACHE.mkdir(parents=True,exist_ok=True)
    scenes=['S2C_50RMT_'+date+'_0_L2A' for date in DATES]
    with ThreadPoolExecutor(6) as pool:
        meta=list(pool.map(metadata,scenes))
        list(pool.map(download,[(scene,b) for scene in scenes for b in BANDS]))
    raw=gzip.decompress(base64.b64decode((ROOT/'tiles/poyang.js').read_text('utf8').split('"')[1]))
    assert hashlib.sha256(raw).hexdigest()==BASE['digest']
    frames=[np.frombuffer(raw,np.uint8).reshape(2,SIZE,SIZE,6)[1]]
    encoded=[]
    for item in meta:
        frame=np.empty((SIZE,SIZE,6),dtype=np.uint8)
        for i,b in enumerate(BANDS):
            a=np.load(CACHE/(item['id']+'_'+b+'.npy'))
            assert a.shape==(SIZE,SIZE)
            frame[:,:,i]=a if b=='SCL' else np.clip(np.rint(a/24),0,255)
        item['digest']=hashlib.sha256(frame.tobytes()).hexdigest()
        encoded.append(base64.b64encode(gzip.compress(frame.tobytes(),compresslevel=6,mtime=0)).decode())
        frames.append(frame)
    ids=[BASE['scenes'][1]]+scenes
    water=[classify(a) for a in frames]
    valid=[np.isin(a[:,:,5],[4,5,6]) for a in frames]
    y,x=np.indices((SIZE,SIZE))
    pairs=[]
    for key,label,i,j in PAIRS:
        mask=valid[i]&valid[j]
        assert mask.mean()>.7
        counts=[int((water[k]&mask).sum()) for k in (i,j)]
        hold=valid[j]&((x//48+3*(y//48))%5==0)
        truth=(frames[j][:,:,5]==6)&hold
        pred=water[j]&hold
        quality=dict(n=int(hold.sum()),f1=round(float(2*(truth&pred).sum()/(truth.sum()+pred.sum())),6))
        pair=dict(period=key,label=label,frames=[i,j],scenes=[ids[i],ids[j]],valid=int(mask.sum()),
                  counts=counts,quality=quality,digest=hashlib.sha256(frames[i].tobytes()+frames[j].tobytes()).hexdigest(),
                  reference=[int(((frames[k][:,:,5]==6)&mask).sum()) for k in (i,j)])
        print(key,counts,round(mask.mean()*100,2),quality,round((counts[1]-counts[0])*(CAT['meters']/1000)**2,1))
        pairs.append(pair)
    (ROOT/'tiles/poyang-2026.js').write_text('window.PoyangFrames='+json.dumps(encoded)+';\n','utf8')
    (ROOT/'poyang-2026.js').write_text('window.Poyang2026='+json.dumps(dict(scenes=meta,pairs=pairs),ensure_ascii=False)+';\n','utf8')

if __name__=='__main__':
    main()

