"""Build the offline lake index from Natural Earth 1:10m public domain polygons."""
import json
import sys
from pathlib import Path
import requests
from shapely.geometry import shape

URL='https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_lakes.geojson'
if len(sys.argv)>1:
    data=Path(sys.argv[1]).read_bytes()
else:
    response=requests.get(URL,timeout=90)
    response.raise_for_status()
    data=response.content
index=[]
for f in json.loads(data)['features']:
    p=f['properties']
    en=p['name_en'] or p['name'] or ''
    if not (en or p['name_zh']):
        continue
    geom=shape(f['geometry']).simplify(.009)
    parts=[geom] if geom.geom_type=='Polygon' else list(geom.geoms)
    point=max(parts,key=lambda part:part.area).representative_point()
    rings=[[[round(x,3),round(y,3)] for x,y in part.exterior.coords] for part in parts]
    index.append(dict(name=p['name_zh'] or en,en=en,lon=round(point.x,3),lat=round(point.y,3),
                      rank=p['scalerank'],rings=rings))
index.sort(key=lambda x:x['rank'])
Path(__file__).with_suffix('.js').write_text('window.LakeAtlas='+json.dumps(index,ensure_ascii=False,separators=(',',':'))+';\n',encoding='utf8')
print(len(index),'named lake features')

