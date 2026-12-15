{
// Your Mapbox public token. Leave it empty ("") to use the built-in black map instead.
const MAPBOX_TOKEN="pk.eyJ1Ijoibm9haHZpcmxvbWJpZXIiLCJhIjoiY214bm9taWZiMDF6MDMwc2F0ZHJjNWptOCJ9.lS3gP9bf1rBdQCWNFO4csg";
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
// with Mapbox, its tiles supply land, roads, rivers and place names, so only the countries (for the Jump menu) and clubs are needed
const files=MAPBOX_TOKEN?['big5','clubs']:['world','big5','lakes','rivers','roads_major','cities','clubs'];
const load=document.getElementById('load'), lmsg=document.getElementById('lmsg'), shown=Date.now();
let got=0;
Promise.all(files.map(f=>fetch('data/'+f+'.json').then(r=>{if(!r.ok)throw new Error(f);return r.json()}).then(j=>{lmsg.textContent=`Loading the map… ${++got} of ${files.length}`;return j})))
.then(r=>build(MAPBOX_TOKEN?{countries:r[0],clubs:r[1]}:{world:r[0],countries:r[1],lakes:r[2],rivers:r[3],roads:r[4],cities:r[5],clubs:r[6]}))
.catch(e=>{lmsg.textContent='The map data could not load ('+e.message+'). Try refreshing.'});

function build(d){
  const map=L.map('map',{minZoom:2,maxZoom:12,zoomControl:false,zoomSnap:1,maxBounds:[[-85,-200],[85,200]],maxBoundsViscosity:1,preferCanvas:true});
  document.getElementById('zin').onclick=()=>map.zoomIn();document.getElementById('zout').onclick=()=>map.zoomOut();
  map.attributionControl.setPrefix(false).addAttribution((MAPBOX_TOKEN?'':'Map data: Natural Earth · ')+'Clubs and grounds: Wikipedia, Wikidata · 2026/27');
  const pane=(n,z)=>{const p=map.createPane(n);p.style.zIndex=z;return {pane:n,renderer:L.canvas({pane:n})}};
  // layers join the map only from their zoom level, so nothing hidden is redrawn on every pan and zoom
  const zoomed=[];
  const at=(layer,min,max=99)=>zoomed.push([layer,min,max]);
  if(MAPBOX_TOKEN){
    map.setMaxZoom(18);
    const tiles=st=>L.tileLayer('https://api.mapbox.com/styles/v1/mapbox/'+st+'/tiles/512/{z}/{x}/{y}@2x?access_token='+MAPBOX_TOKEN,
      {tileSize:512,zoomOffset:-1,maxZoom:18,attribution:'© <a href="https://www.mapbox.com/about/maps/">Mapbox</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'});
    // Map style switch in the side menu: Dark or Satellite
    let base=tiles('dark-v11').addTo(map);
    const ms=document.getElementById('mapstyle');ms.hidden=false;
    ms.onclick=e=>{const b=e.target.closest('button[data-m]');if(!b||b.getAttribute('aria-pressed')==='true')return;
      ms.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x===b));map.removeLayer(base);base=tiles(b.dataset.m).addTo(map)};
  }else{
  L.geoJSON(d.world,{...pane('world',201),style:{color:'#ffffff',weight:.8,opacity:.9,fillColor:'#000000',fillOpacity:1},interactive:false}).addTo(map);
    L.geoJSON(d.countries,{...pane('countries',202),style:{color:'#ffffff',weight:1.1,opacity:.9,fillColor:'#000000',fillOpacity:1},interactive:false}).addTo(map);
    at(L.geoJSON(d.lakes,{...pane('water',204),style:{stroke:false,fillColor:'#7fb8e0',fillOpacity:1},interactive:false}),6);
    at(L.geoJSON(d.rivers,{...pane('rivers',205),style:{color:'#7fb8e0',weight:1.1,opacity:.9},interactive:false}),8);
    // minor roads are the biggest file: fetched the first time anyone zooms in far enough to see them
    const minor=L.geoJSON(null,{...pane('minor',206),style:{color:'#f5c400',weight:.7,opacity:.55},interactive:false});let minorLoad;
    at(minor,8);
    map.on('zoomend',()=>{if(map.getZoom()>=8&&!minorLoad)minorLoad=fetch('data/roads_minor.json').then(r=>r.json()).then(j=>minor.addData(j)).catch(()=>{minorLoad=null})});
    at(L.geoJSON(d.roads,{...pane('major',207),style:{color:'#f5c400',weight:1.2,opacity:.8},interactive:false}),7);

  }
  // text labels are DOM elements: only those inside the view and allowed at this zoom are kept on the map
  const lp=map.createPane('labels');lp.style.zIndex=640;lp.style.pointerEvents='none';
  const lab=(ll,html,cls)=>L.marker(ll,{pane:'labels',interactive:false,keyboard:false,icon:L.divIcon({className:'',html:`<span class="${cls}">${html}</span>`,iconSize:null})});
  const texts=[];
  // small countries' names wait for a closer zoom so the Europe view doesn't pile them up
  if(!MAPBOX_TOKEN)d.countries.features.forEach(f=>{if(!f.properties.lp)return;const bb=L.geoJSON(f).getBounds(),span=Math.max(bb.getNorth()-bb.getSouth(),bb.getEast()-bb.getWest());
    const main=['England','France','Germany','Spain','Italy'].includes(f.properties.n);
    texts.push({ll:f.properties.lp,min:main?3:span>12?4:span>5?5:6,max:7,m:lab(f.properties.lp,esc(f.properties.n),'lbl cn'+(main?'':' sm'))})});
  const cityMin=[4,5,7,8];
  if(!MAPBOX_TOKEN)d.cities.forEach(c=>texts.push({ll:[c[1],c[2]],min:cityMin[c[3]]+(c[4]?0:1),max:99,m:lab([c[1],c[2]],(c[3]===0?'<i class="star" aria-hidden="true">★</i>':'<i></i>')+esc(c[0]),'lbl c'+c[3]+(c[4]?'':' sm'))}));
  const textLayer=L.layerGroup().addTo(map);

  // clubs: a sport icon (in the club's colours for team sports) with its full name beside it. Overlapping clubs merge into a yellow bubble with a count,
  // which splits as you zoom in; from zoom 9 nothing merges and clubs at the same spot sit side by side
  const off=new Set(), byKey={}, near={};
  const sportOff=new Set(['Football','Rugby','Cricket','Basketball','American Football','F1','Golf','Skiing']), sportOf=c=>c.s||'Football';  // everything starts switched off
  map.createPane('clubpins').style.zIndex=650;
  d.clubs.forEach(c=>{(byKey[c.y+','+c.x]=byKey[c.y+','+c.x]||[]).push(c);if(c.b===2)return;const k=c.y.toFixed(2)+','+c.x.toFixed(2);(near[k]=near[k]||[]).push(c)});
  const cluster=L.markerClusterGroup({clusterPane:'clubpins',maxClusterRadius:44,disableClusteringAtZoom:9,showCoverageOnHover:false,spiderfyOnMaxZoom:false,
    iconCreateFunction:cl=>{const n=cl.getChildCount(),s=n<10?34:n<100?40:48;return L.divIcon({className:'bub',html:`<span>${n}</span>`,iconSize:[s,s]})}}).addTo(map);
  // classic football: centre pentagon, five patches round the edge, seams between them
  const pent=(cx,cy,R,rot)=>[0,1,2,3,4].map(i=>{const t=rot+i*Math.PI*2/5;return[cx+R*Math.sin(t),cy-R*Math.cos(t)]});
  const poly=p=>`<path d="M${p.map(q=>q.map(v=>v.toFixed(2)).join(' ')).join('L')}Z"/>`;
  const pol=(r,t)=>[12+r*Math.sin(t),12-r*Math.cos(t)], T=Math.PI*2/5;
  const C0=pent(12,12,4.3,0);
  // edge patches seen face-on look wide and flat, cut off by the rim of the ball
  const OUT=C0.map((_,i)=>{const t=i*T;return[pol(7.6,t),pol(9.6,t+.34),pol(11,t+.27),pol(11,t+.135),pol(11,t),pol(11,t-.135),pol(11,t-.27),pol(9.6,t-.34)]});
  const BALL=poly(C0)+OUT.map(poly).join('');
  const f2=v=>v.map(x=>x.toFixed(2)).join(' ');
  const BALL_LINES=C0.map((p,i)=>{const t=i*T,M=pol(8.8,t+T/2);
    return `M${f2(p)}L${f2(pol(7.6,t))}M${f2(pol(9.6,t+.34))}L${f2(M)}L${f2(pol(9.6,t+T-.34))}M${f2(M)}L${f2(pol(11,t+T/2))}`}).join('');
  // three peaks with a skier on the middle one
  const SKI=`<path d="M0 22L6.5 9 13 22z" fill="#2459b8" stroke="#fff" stroke-width=".8"/><path d="M11 22l7-14 6 14z" fill="#2459b8" stroke="#fff" stroke-width=".8"/>`+
    `<path d="M4 22l8-19.5L20 22z" fill="#3b7be0" stroke="#fff" stroke-width=".9"/>`+
    `<path d="M12 2.5l2.9 6.9-1.5-.8L12 10l-1.4-1.4-1.5.8zM6.5 9l1.5 3-1.5-.8L5 12zM18 8l1.6 3.4-1.6-.8-1.6.8z" fill="#fff"/>`+
    `<path d="M15.2 9.3l2.3 5.6" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/><path d="M16.6 12l2.2-1 1.4-1.2M18.2 11.2l.9 2.4" fill="none" stroke="#e11d48" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="21.2" cy="8.8" r="1.5" fill="#e11d48"/>`;
  // F1: a chequered flag at the start line and a car a third of the way round
  const f1extras=trk=>{const p=trk.slice(1,-1).split('L').map(q=>q.split(' ').map(Number)),[x,y]=p[0],i=Math.floor(p.length/3),[cx,cy]=p[i],[nx,ny]=p[i+1]||p[0],a=Math.atan2(ny-cy,nx-cx)*180/Math.PI;
    const fy=y>7?y-6.5:y+3.5;  // flag above the start line, or below it when the line is near the top
    return `<path d="M${x} ${y}V${fy}" stroke="#fff" stroke-width=".8"/><rect x="${x}" y="${fy}" width="4.4" height="3" fill="#fff" stroke="#000" stroke-width=".3"/><path d="M${x} ${fy}h1.1v1h-1.1zM${x+2.2} ${fy}h1.1v1h-1.1zM${x+1.1} ${fy+1}h1.1v1h-1.1zM${x+3.3} ${fy+1}h1.1v1h-1.1zM${x} ${fy+2}h1.1v1h-1.1zM${x+2.2} ${fy+2}h1.1v1h-1.1z" fill="#000"/>`+
      `<g transform="translate(${cx} ${cy}) rotate(${a.toFixed(0)})"><path d="M-2.4-1.5h1.2v3h-1.2zM1.2-1.5h1.2v3H1.2z" fill="#111"/><path d="M-3.2-.6h6.6l.6.6-.6.6h-6.6z" fill="#fff" stroke="#000" stroke-width=".3"/><path d="M-1-.45h2.4v.9H-1z" fill="#e10600"/></g>`};
  // each sport's icon, drawn in a 24x24 box; team sports use the club's colours (a = main, b = second)
  const icon=c=>{const [a,b]=c.col, svg=x=>`<svg viewBox="0 0 24 24" aria-hidden="true">${x}</svg>`;
    switch(c.s){
      case 'Basketball':return svg(`<circle cx="12" cy="12" r="11" fill="${a}" stroke="${b}" stroke-width="1.6"/><path d="M1 12h22M12 1v22M4.5 4c3.6 3.2 3.6 12.8 0 16M19.5 4c-3.6 3.2-3.6 12.8 0 16" fill="none" stroke="${b}" stroke-width="1.4"/>`);
      case 'American Football':return svg(`<g transform="rotate(-35 12 12)"><ellipse cx="12" cy="12" rx="11.3" ry="7" fill="${a}" stroke="${b}" stroke-width="1.6"/><path d="M7.5 12h9M9 10.3v3.4M11 10.3v3.4M13 10.3v3.4M15 10.3v3.4" stroke="${b}" stroke-width="1.3"/></g>`);
      case 'Cricket':return svg(`<g transform="rotate(38 12 12)"><rect x="7.8" y="0.8" width="8.4" height="16" rx="2.2" fill="${a}" stroke="${b}" stroke-width="1.6"/><rect x="10.6" y="16" width="2.8" height="7.4" rx="1.2" fill="${b}"/></g><circle cx="19" cy="18.6" r="4.2" fill="#c8102e" stroke="#fff" stroke-width="1.2"/>`);
      case 'Skiing':return svg(SKI);
      case 'Rugby':return svg(`<g transform="rotate(-30 12 12)"><ellipse cx="12" cy="12" rx="11.2" ry="7.6" fill="${a}" stroke="${b}" stroke-width="1.5"/><path d="M1.5 12C6 8.4 18 8.4 22.5 12M1.5 12C6 15.6 18 15.6 22.5 12" fill="none" stroke="${b}" stroke-width="1.1"/></g>`);
      case 'Golf':return svg(`<ellipse cx="12" cy="18" rx="11" ry="5.2" fill="#2e9e4f" stroke="#fff" stroke-width="1"/><ellipse cx="13.6" cy="18" rx="1.7" ry=".8" fill="#0b2e16"/><path d="M13.6 18V2.2" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/><path d="M13.6 2.2l8.2 3.1-8.2 3.1z" fill="#e11d48"/>`);
      case 'F1':return c.trk?svg(`<path d="${c.trk}" fill="none" stroke="#000" stroke-width="3.6" stroke-linejoin="round"/><path d="${c.trk}" fill="none" stroke="#e10600" stroke-width="2" stroke-linejoin="round"/>${f1extras(c.trk)}`)
        :svg(`<rect x="3" y="3" width="18" height="18" rx="3" fill="${a}" stroke="${b}" stroke-width="2"/>`);
      default:return svg(`<circle cx="12" cy="12" r="11" fill="${b}"/><g fill="${a}">${BALL}</g><path d="${BALL_LINES}" stroke="${a}" stroke-width=".8" fill="none"/><circle cx="12" cy="12" r="11" fill="none" stroke="${a}" stroke-width="1"/>`);
    }};
  d.clubs.forEach(c=>{
    const r=c.s==='F1'?28:c.s==='Skiing'?(c.b?20:17):c.s==='Golf'?(c.b?17:14):c.b===2?12.5:c.b?10.5:c.k===1?8.5:7;
    // clubs at the same spot: pins in a row, their names stacked to the right of the row
    const sib=c.b===2?[c]:near[c.y.toFixed(2)+','+c.x.toFixed(2)], i=sib.indexOf(c), n=sib.length, dx=(i-(n-1)/2)*(2*r+6), right=((n-1)/2)*(2*r+6)+r+5, dy=(i-(n-1)/2)*18;
    c.m=L.marker([c.y,c.x],{pane:'clubpins',title:c.n,alt:c.n,zIndexOffset:c.b===2?5000:0,icon:L.divIcon({className:'club-pin',iconSize:[0,0],
      html:`<span class="pin" style="--r:${r}px;--dx:${dx}px">${icon(c)}</span><span class="nm${c.b?' big':''}" style="--r:${r}px;--right:${right}px;--dy:${dy}px">${esc(c.n)}</span>`})});
    c.m.on('click',()=>open(c));
  });

  // names never overlap: pins and bubbles claim their space first, then names in order of importance; town names give way to clubs
  const ordered=[...d.clubs].sort((a,b)=>b.b-a.b||a.k-b.k);
  const declutter=()=>{
    const box=e=>e.getBoundingClientRect(), hit=(r,T)=>T.some(t=>r.left<t.right&&r.right>t.left&&r.top<t.bottom&&r.bottom>t.top);
    const live=ordered.filter(c=>c.m._icon&&c.m._icon.isConnected).map(c=>[c.m._icon.querySelector('.nm'),c.m._icon.querySelector('.pin')]);
    live.forEach(([n])=>n.classList.remove('hide','left'));
    const taken=[...live.map(([,p])=>box(p)),...[...document.querySelectorAll('.bub')].map(box)];
    // try the right of the pin, then the left, else hide the name
    live.map(([n])=>[n,box(n)]).forEach(([n,r])=>{if(!hit(r,taken))return taken.push(r);n.classList.add('left');const l=box(n);if(!hit(l,taken))return taken.push(l);n.classList.replace('left','hide')});
    document.querySelectorAll('.leaflet-labels-pane .lbl').forEach(e=>{e.style.visibility='';if(hit(box(e),taken))e.style.visibility='hidden'});
  };
  cluster.on('animationend',declutter);

  // the 25 biggest clubs never go into bubbles: pins that would overlap push each other just far enough apart
  // while being pulled back towards their real ground, so each group hugs its true location
  const bigLayer=L.layerGroup().addTo(map);
  const layoutBig=list=>{
    const gap=23, P=list.map(c=>map.latLngToLayerPoint([c.y,c.x])), Q=P.map(p=>p.clone());
    for(let it=0;it<80;it++){
      for(let i=0;i<Q.length;i++)for(let j=i+1;j<Q.length;j++){
        let dx=Q[j].x-Q[i].x, dy=Q[j].y-Q[i].y, d=Math.hypot(dx,dy);
        if(d>=gap)continue;
        if(d<.01){const a=(i*2.4+j)%6.28;dx=Math.cos(a);dy=Math.sin(a);d=1} // same spot: split in a fixed direction
        const k=(gap-d)/2/d;Q[i].x-=dx*k;Q[i].y-=dy*k;Q[j].x+=dx*k;Q[j].y+=dy*k;
      }
      Q.forEach((q,i)=>{q.x+=(P[i].x-q.x)*.04;q.y+=(P[i].y-q.y)*.04});
    }
    list.forEach((c,i)=>c.m.setLatLng(Q[i].distanceTo(P[i])<.5?[c.y,c.x]:map.layerPointToLatLng(Q[i])));
  };

  let sig='';
  const refresh=()=>{
    const z=map.getZoom(), view=map.getBounds().pad(.2);
    zoomed.forEach(([l,min,max])=>{const on=z>=min&&z<=max;if(on!==map.hasLayer(l))on?l.addTo(map):l.remove()});
    const want=d.clubs.filter(c=>z>=c.v&&!sportOff.has(sportOf(c))&&!off.has(c.c+' · '+c.l));
    const s=want.length+'|'+[...off].join()+'|'+[...sportOff].join();
    if(s!==sig){sig=s;cluster.clearLayers();cluster.addLayers(want.filter(c=>c.b!==2).map(c=>c.m));bigLayer.clearLayers();want.filter(c=>c.b===2).forEach(c=>bigLayer.addLayer(c.m))}
    layoutBig(want.filter(c=>c.b===2));
    textLayer.clearLayers();
    texts.forEach(t=>{if(z>=t.min&&z<=t.max&&view.contains(t.ll))textLayer.addLayer(t.m)});
    map.getContainer().classList.toggle('near',z>=9);
    // clusters redraw just after zoom ends, so check again once they've settled
    requestAnimationFrame(declutter);setTimeout(declutter,450);
  };
  map.on('zoomend moveend',refresh);

  // info box
  const card=document.getElementById('card'), body=document.getElementById('cbody');
  function open(c,fly){
    const others=byKey[c.y+','+c.x].filter(o=>o!==c), p=c.p;
    const light=/^#(ffffff|ffd200|f5b400|6cabdd|f49ac1|9aa0a6)$/.test(c.col[0]);
    body.innerHTML=`<header style="background:${c.col[0]};border-color:${c.col[1]};color:${light?'#111':'#fff'}"><h2>${esc(c.n)}</h2><p>${esc(c.l)} · ${esc(c.c)}</p></header>
      ${p?`<figure><img alt="${esc(c.g)}"></figure><figcaption>Photo: ${esc(p.by||'Wikimedia Commons')}${p.lic?', '+esc(p.lic):''} · <a href="${esc(p.page)}" target="_blank" rel="noopener">source</a></figcaption>`:''}
      ${c.s==='Golf'?`<dl><dt>Course</dt><dd>${esc(c.g)}</dd><dt>Opened</dt><dd>${c.yr||'Not available'}</dd>${c.des?`<dt>Designer</dt><dd>${esc(c.des)}</dd>`:''}<dt>Town</dt><dd>${esc(c.t)}</dd></dl>`:
      c.s==='Skiing'?`<dl>${c.area?`<dt>Ski area</dt><dd>${esc(c.area)}</dd>`:''}<dt>Top altitude</dt><dd>${c.alt?c.alt.toLocaleString('en-GB')+' m':'Not available'}</dd>${c.vert?`<dt>Vertical drop</dt><dd>${c.vert.toLocaleString('en-GB')} m</dd>`:''}<dt>Country</dt><dd>${esc(c.c)}</dd></dl>`:
      `<dl><dt>${{F1:'Circuit',Basketball:'Arena','American Football':'Stadium'}[c.s]||'Ground'}</dt><dd>${esc(c.g)}</dd><dt>Capacity</dt><dd>${c.cap?c.cap.toLocaleString('en-GB'):'Not available'}</dd><dt>Opened</dt><dd>${c.yr||'Not available'}</dd><dt>Town</dt><dd>${esc(c.t)}</dd></dl>`}
      ${c.approx?'<p class="note">'+(c.approx===2?'Pinned at the town centre; the ground position isn\'t on file.':'Pin position is approximate.')+'</p>':''}${c.nc?'<p class="note">Club colours aren\'t on file yet.</p>':''}${c.note?'<p class="note">'+esc(c.note)+'</p>':''}
      ${others.length?`<p class="note">Shares this ground with ${others.map(o=>esc(o.n)).join(', ')}.</p>`:''}
      <div class="links"><a href="https://www.google.com/maps/search/?api=1&query=${c.y},${c.x}" target="_blank" rel="noopener">On Google Maps</a><a href="https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(c.n+(c.s?({Skiing:' ski resort',Golf:' golf',Rugby:' rugby'}[c.s]||''):' football club'))}" target="_blank" rel="noopener">Wikipedia</a></div>`;
    // own photo files are fetched as blobs (artifact image rules); otherwise the Wikimedia thumbnail, which the artifact blocks but a normal website loads
    if(p){const img=body.querySelector('figure img'),fig=img.closest('figure'),drop=()=>{fig.nextElementSibling?.remove();fig.remove()};
      const remote=()=>{if(!p.u)return drop();img.onerror=drop;img.src=p.u};
      p.f?fetch(p.f).then(r=>r.ok?r.blob():Promise.reject()).then(b=>{if(img.isConnected)img.src=URL.createObjectURL(b)}).catch(remote):remote()}
    card.classList.add('on');card.setAttribute('aria-hidden','false');
    if(fly)map.flyTo([c.y,c.x],Math.max(map.getZoom(),10),{duration:matchMedia('(prefers-reduced-motion:reduce)').matches?0:1.2});
  }
  document.getElementById('x').onclick=()=>{card.classList.remove('on');card.setAttribute('aria-hidden','true')};

  // jump to a country: bounds from its shape
  const jump=document.getElementById('jump'), spots=[['World',null],['Europe',L.latLngBounds([[35,-11],[62,32]])]];
  d.countries.features.filter(f=>f.properties.lp).sort((a,b)=>a.properties.n.localeCompare(b.properties.n)).forEach(f=>{
    // largest unit's bounds, so islands far offshore don't zoom the view out
    const n=f.properties.n;spots.push([n,L.geoJSON(f).getBounds()])});
  // countries outside Europe have no shape file: jump to the area their clubs cover
  const shaped=new Set(spots.map(s=>s[0]));
  [...new Set(d.clubs.filter(c=>!c.s).map(c=>c.c))].filter(c=>!shaped.has(c)).sort().forEach(c=>spots.push([c,L.latLngBounds(d.clubs.filter(k=>k.c===c).map(k=>[k.y,k.x])).pad(.15)]));
  // every country's top flight shows by the zoom its Jump view opens at (Europe stays uncluttered: never before zoom 5)
  spots.slice(2).forEach(([n,b])=>{const v=shaped.has(n)?Math.max(5,map.getBoundsZoom(b)):Math.max(3,map.getBoundsZoom(b));
    d.clubs.forEach(c=>{if(!c.s&&c.c===n&&c.k===1&&c.b<2)c.v=Math.min(c.v,v)})});
  jump.insertAdjacentHTML('beforeend',spots.map((s,i)=>`<option value="${i}">${esc(s[0])}</option>`).join(''));
  jump.onchange=()=>{const s=spots[jump.value];if(!s)return;s[1]?map.flyToBounds(s[1],{duration:1}):map.flyTo([30,0],2);jump.value=''};

  // sports menu: each sport opens to its leagues (countries for skiing, regions for F1), each league to its teams.
  // Switches show or hide a sport or league; stars follow a team or league (kept in this browser only).
  const SPORTS=['Football','Rugby','Cricket','Basketball','American Football','F1','Golf','Skiing'], SOON=['Tennis','Volleyball','Baseball'];
  const gk=c=>c.c+' · '+c.l, idx=new Map(d.clubs.map((c,i)=>[c,i]));
  const gname=(s,k)=>{const [c,l]=k.split(' · ');return s==='Skiing'||s==='F1'?c:s==='American Football'?l:c+' · '+l};
  let follow=new Set();try{follow=new Set(JSON.parse(localStorage.getItem('sf-follow')||'[]'))}catch(e){}
  const tid=c=>'t:'+c.n+'|'+c.l, star=(id,n)=>`<button class="st" data-f="${esc(id)}" aria-pressed="${follow.has(id)}" aria-label="Follow ${esc(n)}">★</button>`;
  const sw=(attr,n,on=true)=>`<button class="sw2" ${attr} aria-pressed="${on}" aria-label="Show ${esc(n)}"></button>`;
  const groups={};d.clubs.forEach(c=>{const s=sportOf(c);((groups[s]=groups[s]||{})[gk(c)]=groups[s][gk(c)]||[]).push(c)});
  const sp=document.getElementById('sports'), pop=document.getElementById('pop'), pgrid=document.getElementById('pgrid'), ptitle=document.getElementById('ptitle'), pback=document.getElementById('pback');
  sp.innerHTML=`<div class="srow all"><span>All sports</span>${sw('data-all="1"','all sports',false)}</div>`+SPORTS.filter(s=>groups[s]).map(s=>`<div class="srow"><button class="sopen" data-o="${s}" aria-expanded="false" aria-controls="pop">${s} <small>${d.clubs.filter(c=>sportOf(c)===s).length}</small><i aria-hidden="true">›</i></button>${sw(`data-s="${s}"`,s,!sportOff.has(s))}</div>`).join('')
    +`<p class="later">Coming soon: ${SOON.join(', ')}</p>`;
  // the pop-out panel beside the menu: a sport's leagues as tiles, then a league's teams
  let popS=null;
  const tiles=(s,list)=>list.sort((a,b)=>gname(s,a[0]).localeCompare(gname(s,b[0])));
  const showSport=s=>{const g=tiles(s,Object.entries(groups[s]));if(g.length===1){popS=s;return showLeague(g[0][0],true)}
    popS=s;ptitle.textContent=s;pback.hidden=true;pop.hidden=false;
    sp.querySelectorAll('.sopen').forEach(x=>x.setAttribute('aria-expanded',x.dataset.o===s));
    pgrid.innerHTML=g.map(([k,cs])=>{const [c,l]=k.split(' · '),one=s==='Skiing'||s==='F1';return `<div class="tile"><button class="tm" data-k="${esc(k)}" title="${esc(gname(s,k))}"><small>${one?'':esc(c)+' · '}${cs.length}</small><b>${esc(one?c:l)}</b></button>${star('l:'+k,gname(s,k))}${sw(`data-l="${esc(k)}"`,gname(s,k),!off.has(k))}</div>`}).join('')};
  const showLeague=(k,only)=>{ptitle.textContent=only?popS:gname(popS,k);pback.hidden=!!only;pop.hidden=false;
    sp.querySelectorAll('.sopen').forEach(x=>x.setAttribute('aria-expanded',x.dataset.o===popS));
    pgrid.innerHTML=groups[popS][k].slice().sort((a,b)=>a.n.localeCompare(b.n)).map(c=>`<div class="tile"><button class="tm" data-i="${idx.get(c)}">${esc(c.n)}</button>${star(tid(c),c.n)}</div>`).join('')};
  const closePop=()=>{pop.hidden=true;sp.querySelectorAll('.sopen').forEach(x=>x.setAttribute('aria-expanded','false'))};
  pback.onclick=()=>showSport(popS);document.getElementById('pclose').onclick=closePop;
  addEventListener('keydown',e=>{if(e.key==='Escape'&&!pop.hidden)closePop()});
  const teamRow=c=>`<li><button class="tm" data-i="${idx.get(c)}">${esc(c.n)}</button>${star(tid(c),c.n)}</li>`;
  const fl=document.getElementById('fl'), fbox=document.getElementById('follow');
  const showFollow=()=>{const ts=d.clubs.filter(c=>follow.has(tid(c))), ls=[...follow].filter(f=>f.startsWith('l:')).map(f=>f.slice(2));
    fbox.hidden=!ts.length&&!ls.length;
    fl.innerHTML=ls.map(k=>{const c=d.clubs.find(x=>gk(x)===k);return c?`<li><button class="tm" data-g="${esc(k)}">${esc(gname(sportOf(c),k))}</button>${star('l:'+k,k)}</li>`:''}).join('')+ts.map(teamRow).join('')};
  showFollow();
  const onClick=e=>{const b=e.target.closest('button');if(!b)return;
    if(b.closest('summary'))e.preventDefault();  // buttons in a row shouldn't also open or close it
    if(b.dataset.all){const on=b.getAttribute('aria-pressed')!=='true';b.setAttribute('aria-pressed',on);
      sp.querySelectorAll('.sw2[data-s]').forEach(x=>{x.setAttribute('aria-pressed',on);on?sportOff.delete(x.dataset.s):sportOff.add(x.dataset.s)});refresh()}
    else if(b.dataset.s||b.dataset.l){const on=b.getAttribute('aria-pressed')!=='true';b.setAttribute('aria-pressed',on);
      if(b.dataset.s)on?sportOff.delete(b.dataset.s):sportOff.add(b.dataset.s);else on?off.delete(b.dataset.l):off.add(b.dataset.l);
      sp.querySelector('[data-all]').setAttribute('aria-pressed',!sportOff.size);refresh()}
    else if(b.dataset.f){const f=b.dataset.f;follow.has(f)?follow.delete(f):follow.add(f);try{localStorage.setItem('sf-follow',JSON.stringify([...follow]))}catch(e){}
      document.querySelectorAll('.st').forEach(x=>{if(x.dataset.f===f)x.setAttribute('aria-pressed',follow.has(f))});showFollow()}
    else if(b.dataset.o)pop.hidden||popS!==b.dataset.o?showSport(b.dataset.o):closePop();
    else if(b.dataset.k)showLeague(b.dataset.k);
    else if(b.dataset.i)open(d.clubs[b.dataset.i],true);
    else if(b.dataset.g)map.flyToBounds(L.latLngBounds(d.clubs.filter(c=>gk(c)===b.dataset.g).map(c=>[c.y,c.x])).pad(.2),{duration:1,maxZoom:10})};
  sp.onclick=onClick;fl.onclick=onClick;pgrid.onclick=onClick;

  // open/close the side menu
  const bar=document.getElementById('bar'), tog=document.getElementById('tog');
  const setBar=open=>{bar.classList.toggle('shut',!open);if(!open)closePop();tog.setAttribute('aria-expanded',open);tog.setAttribute('aria-label',open?'Hide menu':'Show menu');tog.textContent=open?'‹':'☰'};
  tog.onclick=()=>setBar(bar.classList.contains('shut'));
  setBar(innerWidth>700);

  // search
  const q=document.getElementById('q'), res=document.getElementById('res');
  const norm=s=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
  q.oninput=()=>{const t=norm(q.value.trim());
    res.innerHTML=!t?'':d.clubs.map((c,i)=>[c,i]).filter(([c])=>norm(c.n+' '+c.g+' '+c.t+' '+c.code).includes(t)).slice(0,12)
      .map(([c,i])=>`<li><button data-i="${i}"><span class="sw" style="background:${c.col[0]};border-color:${c.col[1]}"></span>${esc(c.n)}<small>${esc(c.s?c.s+' · '+c.l:c.c)}</small></button></li>`).join('')};
  res.onclick=e=>{const b=e.target.closest('button');if(!b)return;open(d.clubs[b.dataset.i],true);res.innerHTML='';q.value=''};
  q.onkeydown=e=>{if(e.key==='Enter'){const b=res.querySelector('button');if(b)b.click()}};

  map.fitWorld();
  refresh();
  setTimeout(()=>load.classList.add('done'),Math.max(0,2600-(Date.now()-shown)));
}
}
