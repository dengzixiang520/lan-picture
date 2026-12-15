"""Download the coarsest internal overviews of paired Sentinel-2 Level 2A COGs."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os
import time
import requests
from rasterio.io import MemoryFile
import numpy as np

ROOT = Path(__file__).resolve().parent
CACHE = Path(os.getenv('HYDRO_CACHE', str(ROOT / 'cache')))
SCENES = {
    'poyang': ('S2A_50RMT_20200903_0_L2A', 'S2A_50RMT_20221013_0_L2A'),
    'dongting': ('S2A_49RFN_20200830_0_L2A', 'S2A_49RFN_20220929_0_L2A'),
    'urmia': ('S2A_38SNG_20200831_1_L2A', 'S2A_38SNG_20220930_0_L2A'),
    'qinghai': ('S2B_47SNA_20201022_1_L2A', 'S2A_47SNA_20221017_0_L2A'),
    'balkhash': ('S2A_43TDM_20200920_1_L2A', 'S2A_43TDM_20220920_0_L2A'),
    'garda': ('S2A_32TPR_20200806_0_L2A', 'S2B_32TPR_20220722_0_L2A'),
    'turkana': ('S2A_36NZJ_20200903_1_L2A', 'S2B_36NZJ_20220829_0_L2A'),
    'mead': ('S2A_11SQA_20200902_1_L2A', 'S2A_11SQA_20220902_0_L2A'),
    'tahoe': ('S2B_11SKD_20201003_1_L2A', 'S2B_11SKD_20221003_0_L2A'),
    'salton': ('S2B_11SPS_20201017_1_L2A', 'S2B_11SPS_20221017_0_L2A'),
    'titicaca': ('S2A_19LDC_20200814_1_L2A', 'S2A_19LDC_20220814_0_L2A'),
    'argyle': ('S2B_52KDG_20200911_1_L2A', 'S2B_52KDG_20220911_0_L2A')
}
def projection(scene):
    return (32600 if scene[6]>='N' else 32700)+int(scene[4:6])
BANDS = ('B02','B03','B04','B08','B11','SCL')
SIZE = 686
def url_for(scene,band):
    _,tile,day,*_ = scene.split('_')
    prefix='https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs'
    return f'{prefix}/{tile[:2]}/{tile[2]}/{tile[3:]}/{day[:4]}/{int(day[4:6])}/{scene}/{band}.tif'

def download(job):
    scene,band=job
    filename=CACHE/(scene+'_'+band+'.npy')
    if filename.exists(): return
    url=url_for(scene,band)
    for n in range(5):
        # COG overviews precede full-resolution data. Read only the needed prefix.
        limit=(550000 if band=='SCL' else 1350000)*(1+n//2)
        try:
            res=requests.get(url,headers={'Range':f'bytes=0-{limit-1}'},timeout=45)
            if res.status_code!=206:raise ValueError(res.status_code)
            with MemoryFile(res.content) as data,data.open() as src:
                arr=src.read(1,out_shape=(SIZE,SIZE))
                assert src.crs.to_epsg()==projection(scene)
                assert np.count_nonzero(arr)>SIZE**2*.25
            np.save(filename,arr)
            print(scene,band,'ok',int(arr.mean()),flush=True)
            return
        except Exception as e:
            print(scene,band,n,str(e)[:102],flush=True)
            time.sleep(n+1)
    raise RuntimeError('Failed '+url)

if __name__=='__main__':
    CACHE.mkdir(exist_ok=True,parents=True)
    with ThreadPoolExecutor(10) as pool:
        list(pool.map(download,[(s,b) for pair in SCENES.values() for s in pair for b in BANDS]))

