"""Train the on-device model and package the public rasters for offline use."""
import base64
import gzip
import hashlib
import json
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import f1_score, jaccard_score, confusion_matrix
from pyproj import Transformer
from fetch import BANDS, SCENES, SIZE, ROOT, CACHE, projection

# Each COG tile is 109.8 km across. Both dates within a region share the UTM grid.
ORIGINS={'poyang':(399960,3300000), 'dongting':(600000,3300000), 'urmia':(499980,4200000)}
STEP=109800/SIZE
ORIGINS.update({'mead':(699960,4100040),'titicaca':(399960,8300020),'balkhash':(399960,5200020),'argyle':(399960,8200000),'garda':(600000,5100000),'turkana':(799980,400020),'qinghai':(499980,4100040),'salton':(600000,3700020),'tahoe':(199980,4400040)})
SEED=713
def read(name):
    raw=np.stack([np.load(CACHE/(name+'_'+b+'.npy')) for b in BANDS],axis=2)
    # These Earth Search scenes have either 0 offset or boa_offset_applied=true.
    packed=np.empty_like(raw,dtype=np.uint8)
    packed[:,:,:5]=np.clip(np.rint(raw[:,:,:5]/24),0,255).astype('uint8')
    packed[:,:,5]=raw[:,:,5]
    return packed

def decode_tree(t):
    tree=t.tree_
    return [[int(tree.feature[i]),float(tree.threshold[i]),int(tree.children_left[i]),
             int(tree.children_right[i]),float(tree.value[i,0,1])]
            for i in range(tree.node_count)]

def metrics(y,p):
    return dict(n=int(y.size),f1=round(f1_score(y,p),6),iou=round(jaccard_score(y,p),6),
                matrix=confusion_matrix(y,p).tolist())

def run():
    rng=np.random.default_rng(SEED)
    stacks=[]
    meta=[]
    train_x,train_y,test_x,test_y=[],[],[],[]
    yy,xx=np.indices((SIZE,SIZE))
    for region,scenes in SCENES.items():
        pair=np.stack([read(s) for s in scenes])
        stacks.append(pair)
        # Use 2020 spatial training blocks only. Reserve disjoint blocks in 2022.
        hold=(xx//48+3*(yy//48))%5==0
        clear=np.isin(pair[:,:,:,5],[4,5,6])
        if region in ('poyang','dongting','urmia'):
            train=np.argwhere(clear[0]&~hold)
            points=rng.choice(len(train),20000,replace=False)
            sample=pair[0][tuple(train[points].T)]
            train_x.append(sample[:,:5])
            train_y.append(sample[:,5]==6)
        check=pair[1][hold&clear[1]]
        test_x.append(check[:,:5])
        test_y.append(check[:,5]==6)
        epsg=projection(scenes[0])
        east,north=ORIGINS[region]
        conv=Transformer.from_crs(epsg,4326,always_xy=True)
        meta.append(dict(id=region,scenes=scenes,epsg=epsg,origin=[east,north],
                         corners=[conv.transform(east+x*109800,north-y*109800) for x,y in [(0,0),(1,0),(1,1),(0,1)]],
                         center=conv.transform(east+54900,north-54900)))
    model=RandomForestClassifier(n_estimators=11,max_depth=9,min_samples_leaf=15,
        n_jobs=1,max_features='sqrt',random_state=SEED)
    model.fit(np.vstack(train_x),np.concatenate(train_y))
    total=metrics(np.concatenate(test_y[:3]),model.predict(np.vstack(test_x[:3])))
    external=metrics(np.concatenate(test_y[3:]),model.predict(np.vstack(test_x[3:])))
    print('New regions',external)
    vx_all=np.vstack(test_x[:3])
    baseline=metrics(np.concatenate(test_y[:3]),vx_all[:,1]>vx_all[:,3])
    print('NDWI > 0 baseline:',baseline)
    print('All holdout:',total,flush=True)
    (ROOT/'tiles').mkdir(exist_ok=True)
    for item,data,vx,vy in zip(meta,stacks,test_x,test_y):
        quality=metrics(vy,model.predict(vx))
        score=model.predict_proba(data[:,:,:,:5].reshape(-1,5))[:,1].reshape(2,SIZE,SIZE)
        chosen=score>.5
        valid=np.isin(data[:,:,:,5],[4,5,6]).all(axis=0)
        counts=[int((valid&x).sum()) for x in chosen]
        reference=[int((valid&(x[:,:,5]==6)).sum()) for x in data]
        item.update(quality=quality,valid=int(valid.sum()),counts=counts,reference=reference)
        raw=data.tobytes()
        item['digest']=hashlib.sha256(raw).hexdigest()
        encoded=base64.b64encode(gzip.compress(raw,compresslevel=6,mtime=0)).decode()
        (ROOT/'tiles'/(item['id']+'.js')).write_text(f'window.HydroRasters[{meta.index(item)}]="{encoded}";\n',encoding='utf8')
        print(item['id'],item['center'],counts,reference,quality,flush=True)
    js=lambda x:json.dumps(x,separators=(',',':'),ensure_ascii=False)
    doc=dict(size=SIZE,meters=STEP,training=60000,holdout=total,baseline=baseline,external=external,regions=meta,
             trees=[decode_tree(t) for t in model.estimators_])
    (ROOT/'catalog.js').write_text('window.HydroRasters=[];window.HydroCatalog='+js(doc)+';\n',encoding='utf8')

if __name__=='__main__':run()

