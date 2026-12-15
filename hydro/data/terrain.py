"""Project Mapzen Terrarium heights onto the same UTM square as each image."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import base64, gzip, json, os, time
import numpy as np
from scipy.ndimage import median_filter, gaussian_filter
from pyproj import Transformer
from rasterio.io import MemoryFile
import requests

ROOT = Path(__file__).resolve().parent
CACHE = Path(os.getenv('HYDRO_CACHE', ROOT/'cache'))/'terrarium'
ZOOM, SIZE = 9, 344
URL = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium'

def read_tile(key):
    x,y=key
    file=CACHE/f'{ZOOM}-{x}-{y}.png'
    for attempt in range(4):
        try:
            if not file.exists():
                res=requests.get(f'{URL}/{ZOOM}/{x}/{y}.png',timeout=25)
                res.raise_for_status()
                raw=res.content
            else:
                raw=file.read_bytes()
            with MemoryFile(raw) as f, f.open() as src:
                r,g,b=src.read([1,2,3]).astype('float64')
            assert r.shape==(256,256)
            if not file.exists(): file.write_bytes(raw)
            return r*256+g+b/256-32768
        except Exception:
            if attempt==3: raise
            time.sleep(1+attempt)

def build(region,pool):
    east,north=region['origin']
    d=np.linspace(0,109800,SIZE)
    xx,yy=np.meshgrid(east+d,north-d)
    lon,lat=Transformer.from_crs(region['epsg'],4326,always_xy=True).transform(xx,yy)
    scale=256*2**ZOOM
    x=(lon+180)/360*scale-.5
    y=(1-np.arcsinh(np.tan(np.radians(lat)))/np.pi)*.5*scale-.5
    left,top=int(x.min()//256),int(y.min()//256)
    right,bottom=int((x.max()+1)//256),int((y.max()+1)//256)
    keys=[(i,j) for j in range(top,bottom+1) for i in range(left,right+1)]
    tiles=dict(zip(keys,pool.map(read_tile,keys)))
    z=np.block([[tiles[i,j] for i in range(left,right+1)] for j in range(top,bottom+1)])
    x-=left*256
    y-=top*256
    u,v=x.astype(int),y.astype(int)
    a,b=x-u,y-v
    data=((1-a)*z[v,u]+a*z[v,u+1])*(1-b)+((1-a)*z[v+1,u]+a*z[v+1,u+1])*b
    # Smooth high-frequency DEM artifacts only for the preview mesh.
    med=median_filter(data, size=3)
    cleaned=np.where(np.abs(data-med)>100,med,data)
    heights=np.rint(gaussian_filter(cleaned,.85)).astype('<i2')
    assert -11000<heights.min()<heights.max()<9000
    print(region['id'],len(keys),heights.min(),heights.max(),flush=True)
    return base64.b64encode(gzip.compress(heights.tobytes(),mtime=0)).decode()

if __name__=='__main__':
    CACHE.mkdir(parents=True,exist_ok=True)
    regions=json.loads((ROOT/'catalog.js').read_text(encoding='utf8').split('window.HydroCatalog=')[1].strip().rstrip(';'))['regions']
    with ThreadPoolExecutor(9) as pool:
        result={r['id']:build(r,pool) for r in regions}
    (ROOT/'terrain.js').write_text('window.HeightMaps='+json.dumps(dict(size=SIZE,data=result))+';\n',encoding='utf8')

