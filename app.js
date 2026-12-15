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
  const sportOff=new Set(['Football','Rugby','Cricket','Basketball','American Football','Baseball','Ice Hockey','Tennis','F1','Golf','Skiing','Trophies']), sportOf=c=>c.s||'Football';
  // leagues: country + league, except these sports, which are grouped by league or category alone
  const BYL=new Set(['Tennis','Baseball','Ice Hockey','Trophies']), gk=c=>BYL.has(sportOf(c))?c.l:c.c+' · '+c.l;  // everything starts switched off
  map.createPane('clubpins').style.zIndex=650;
  const tnear={};
  d.clubs.forEach(c=>{(byKey[c.y+','+c.x]=byKey[c.y+','+c.x]||[]).push(c);if(c.b===2)return;if(c.s==='Trophies')return (tnear[c.y+','+c.x]=tnear[c.y+','+c.x]||[]).push(c);const k=c.y.toFixed(2)+','+c.x.toFixed(2);(near[k]=near[k]||[]).push(c)});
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
  // tennis: racket (head with strings, throat, grip) and a ball
  const RACKET=(()=>{const cx=12,cy=8.6,rx=6.6,ry=7.9;
    const st=[-3.9,-1.3,1.3,3.9].map(d=>{const h=ry*Math.sqrt(1-(d/rx)**2)-.7;return `M${cx+d} ${(cy-h).toFixed(1)}V${(cy+h).toFixed(1)}`}).join('')+[-4.6,-1.5,1.5,4.6].map(d=>{const w=rx*Math.sqrt(1-(d/ry)**2)-.7;return `M${(cx-w).toFixed(1)} ${cy+d}H${(cx+w).toFixed(1)}`}).join('');
    return `<g transform="rotate(-30 12 12)"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#0f1215" fill-opacity=".7"/><path d="${st}" stroke="#d8dde3" stroke-width=".6"/><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="#fff" stroke-width="2"/><path d="M9.8 16L12 18.6l2.2-2.6" fill="none" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/><rect x="10.8" y="18.2" width="2.4" height="5.6" rx="1.1" fill="#c8e63c" stroke="#fff" stroke-width=".7"/></g>`})();
  // three peaks with a skier on the middle one
  const SKI=`<path d="M0 22L6.5 9 13 22z" fill="#2459b8" stroke="#fff" stroke-width=".8"/><path d="M11 22l7-14 6 14z" fill="#2459b8" stroke="#fff" stroke-width=".8"/>`+
    `<path d="M4 22l8-19.5L20 22z" fill="#3b7be0" stroke="#fff" stroke-width=".9"/>`+
    `<path d="M12 2.5l2.9 6.9-1.5-.8L12 10l-1.4-1.4-1.5.8zM6.5 9l1.5 3-1.5-.8L5 12zM18 8l1.6 3.4-1.6-.8-1.6.8z" fill="#fff"/>`+
    `<path d="M15.2 9.3l2.3 5.6" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/><path d="M16.6 12l2.2-1 1.4-1.2M18.2 11.2l.9 2.4" fill="none" stroke="#e11d48" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="21.2" cy="8.8" r="1.5" fill="#e11d48"/>`;
  // F1: a chequered flag at the start line and a car a third of the way round
  // small flags in a 6x4 box, keyed by the country at the end of the circuit's town
  const R=(x,y,w,h,f)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"/>`, V3=(p,q,r)=>R(0,0,2,4,p)+R(2,0,2,4,q)+R(4,0,2,4,r), H3=(p,q,r)=>R(0,0,6,1.34,p)+R(0,1.33,6,1.34,q)+R(0,2.66,6,1.34,r);
  const FLAG={Italy:V3('#009246','#fff','#ce2b37'),Belgium:V3('#000','#fdda24','#ef3340'),Mexico:V3('#006847','#fff','#ce1126')+'<circle cx="3" cy="2" r=".5" fill="#8c5a2b"/>',
    Hungary:H3('#ce2939','#fff','#477050'),Austria:H3('#c8102e','#fff','#c8102e'),Azerbaijan:H3('#00b5e2','#ef3340','#509e2f')+'<circle cx="3" cy="2" r=".45" fill="#fff"/>',
    Spain:R(0,0,6,1,'#aa151b')+R(0,1,6,2,'#f1bf00')+R(0,3,6,1,'#aa151b'),Monaco:R(0,0,6,2,'#ce1126')+R(0,2,6,2,'#fff'),Singapore:R(0,0,6,2,'#ef3340')+R(0,2,6,2,'#fff')+'<circle cx="1.2" cy="1" r=".55" fill="#fff"/>',
    Japan:R(0,0,6,4,'#fff')+'<circle cx="3" cy="2" r="1.2" fill="#bc002d"/>',China:R(0,0,6,4,'#de2910')+'<circle cx="1.3" cy="1.1" r=".6" fill="#ffde00"/>',
    Canada:R(0,0,1.5,4,'#d80621')+R(1.5,0,3,4,'#fff')+R(4.5,0,1.5,4,'#d80621')+'<path d="M3 1l.7 1.2-.7.8-.7-.8z" fill="#d80621"/>',
    Portugal:R(0,0,2.4,4,'#046a38')+R(2.4,0,3.6,4,'#da291c')+'<circle cx="2.4" cy="2" r=".7" fill="#ffe900"/>',
    Bahrain:R(0,0,6,4,'#ce1126')+'<path d="M0 0h1.8l.6.4-.6.4.6.4-.6.4.6.4-.6.4.6.4-.6.4.6.4-.6.4H0z" fill="#fff"/>',
    Qatar:R(0,0,6,4,'#8a1538')+'<path d="M0 0h1.8l.6.4-.6.4.6.4-.6.4.6.4-.6.4.6.4-.6.4.6.4-.6.4H0z" fill="#fff"/>',
    UAE:R(0,0,1.6,4,'#ef3340')+R(1.6,0,4.4,1.34,'#00843d')+R(1.6,1.33,4.4,1.34,'#fff')+R(1.6,2.66,4.4,1.34,'#000'),
    'Saudi Arabia':R(0,0,6,4,'#006c35')+R(1.2,1.3,3.6,.35,'#fff')+R(1.6,2.5,2.8,.25,'#fff'),
    'Türkiye':R(0,0,6,4,'#e30a17')+'<circle cx="2.4" cy="2" r="1" fill="#fff"/><circle cx="2.7" cy="2" r=".8" fill="#e30a17"/><circle cx="3.8" cy="2" r=".35" fill="#fff"/>',
    Brazil:R(0,0,6,4,'#009c3b')+'<path d="M3 .5L5.4 2 3 3.5.6 2z" fill="#ffdf00"/><circle cx="3" cy="2" r=".8" fill="#002776"/>',
    USA:[0,1,2,3,4].map(i=>R(0,i*.8,6,.8,i%2?'#fff':'#b22234')).join('')+R(0,0,2.6,2.2,'#3c3b6e'),
    UK:R(0,0,6,4,'#012169')+'<path d="M0 0l6 4M6 0L0 4" stroke="#fff" stroke-width=".9"/><path d="M0 0l6 4M6 0L0 4" stroke="#c8102e" stroke-width=".35"/><path d="M3 0v4M0 2h6" stroke="#fff" stroke-width="1.3"/><path d="M3 0v4M0 2h6" stroke="#c8102e" stroke-width=".75"/>',
    Australia:R(0,0,6,4,'#012169')+'<path d="M0 0l2.6 1.8M2.6 0L0 1.8M1.3 0v1.8M0 .9h2.6" stroke="#fff" stroke-width=".4"/><circle cx="1.3" cy="3" r=".35" fill="#fff"/><circle cx="4.4" cy="1" r=".25" fill="#fff"/><circle cx="5" cy="2" r=".25" fill="#fff"/><circle cx="4" cy="2.6" r=".25" fill="#fff"/><circle cx="4.6" cy="3.3" r=".25" fill="#fff"/>'};
  // F1 extras: the host country's flag on a pole at the start line, and a car a third of the way round
  const f1extras=(trk,cc)=>{const p=trk.slice(1,-1).split('L').map(q=>q.split(' ').map(Number)),[x,y]=p[0],i=Math.floor(p.length/3),[cx,cy]=p[i],[nx,ny]=p[i+1]||p[0],a=Math.atan2(ny-cy,nx-cx)*180/Math.PI;
    const fy=y>7?y-6.5:y+3.5, fx=Math.min(x,18.5);  // flag above the start line (below it near the top), kept inside the backing
    return `<path d="M${x} ${y}V${fy}" stroke="#fff" stroke-width=".8"/><g transform="translate(${fx} ${fy}) scale(.85)"><svg width="6" height="4" viewBox="0 0 6 4" overflow="hidden">${FLAG[cc]||FLAG.Monaco}</svg><rect width="6" height="4" fill="none" stroke="#000" stroke-width=".25"/></g>`+
      `<g transform="translate(${cx} ${cy}) rotate(${a.toFixed(0)})"><path d="M-2.4-1.5h1.2v3h-1.2zM1.2-1.5h1.2v3H1.2z" fill="#111"/><path d="M-3.2-.6h6.6l.6.6-.6.6h-6.6z" fill="#fff" stroke="#000" stroke-width=".3"/><path d="M-1-.45h2.4v.9H-1z" fill="#e10600"/></g>`};
  const G='fill="#f5c400" stroke="#6b4e00" stroke-width=".7" stroke-linejoin="round"', HI='fill="none" stroke="#fff6c2" stroke-width=".8" stroke-linecap="round"', BASE='<path d="M8 19.5h8l.8 2.8H7.2z" fill="#2b1d0e" stroke="#f5c400" stroke-width=".5"/>';
  const TROPHY={
    cup:`<path d="M6.5 3.5h11v3.8a5.5 5.5 0 0 1-11 0z" ${G}/><path d="M6.6 5H4.4a2.6 2.6 0 0 0 2.8 4M17.4 5h2.2a2.6 2.6 0 0 1-2.8 4" fill="none" stroke="#f5c400" stroke-width="1.2"/><path d="M11 12.6h2v4.4h-2zM9 17h6v2.5H9z" ${G}/><path d="M8.6 5.2v2.4" ${HI}/>${BASE}`,
    tallcup:`<path d="M8.5 1.8h7l-.9 8.2a2.6 2.6 0 0 1-5.2 0z" ${G}/><path d="M8.7 3.5H6.8a2 2 0 0 0 2.1 4M15.3 3.5h1.9a2 2 0 0 1-2.1 4" fill="none" stroke="#f5c400" stroke-width="1"/><path d="M11.2 12.5h1.6v4.8h-1.6zM9.5 17.2h5v2.3h-5z" ${G}/><path d="M10.2 3.2l.4 5" ${HI}/>${BASE}`,
    globe:`<path d="M12 11.5c-2.6 1.6-3.4 4.6-2.4 8h4.8c1-3.4.2-6.4-2.4-8z" ${G}/><circle cx="12" cy="7" r="5.2" ${G}/><path d="M6.8 7h10.4M12 1.8c-2.4 2.6-2.4 7.8 0 10.4M12 1.8c2.4 2.6 2.4 7.8 0 10.4" fill="none" stroke="#6b4e00" stroke-width=".6"/><path d="M8.6 4.6a4 4 0 0 1 2-1.6" ${HI}/>${BASE}`,
    plate:`<circle cx="12" cy="11" r="9.8" ${G}/><circle cx="12" cy="11" r="6.8" fill="none" stroke="#6b4e00" stroke-width=".7"/><circle cx="12" cy="11" r="3" fill="#d9a900" stroke="#6b4e00" stroke-width=".5"/><path d="M5 7.5a8 8 0 0 1 3.4-4" ${HI}/>`,
    shield:`<path d="M12 1.5l8.5 3v6.8c0 5.2-3.8 8.6-8.5 11.2-4.7-2.6-8.5-6-8.5-11.2V4.5z" ${G}/><path d="M12 4.6l5.6 2v4.6c0 3.6-2.4 6-5.6 7.8-3.2-1.8-5.6-4.2-5.6-7.8V6.6z" fill="none" stroke="#6b4e00" stroke-width=".6"/><path d="M6 6.4v4" ${HI}/>`,
    ball:`<circle cx="12" cy="10" r="8.3" ${G}/><path d="M12 6.6l3.2 2.3-1.2 3.8h-4l-1.2-3.8zM12 6.6V1.8M15.2 8.9l4.6-1.4M14 12.7l2.8 3.9M10 12.7l-2.8 3.9M8.8 8.9L4.2 7.5" fill="none" stroke="#6b4e00" stroke-width=".7"/><path d="M6.5 6a6.5 6.5 0 0 1 2.4-2.6" ${HI}/>${BASE}`,
    jug:`<path d="M9 4.5h6l.4 2.4c2.2 1.6 3.1 4.6 2.4 8.2l-1 4.4H7.2l-1-4.4c-.7-3.6.2-6.6 2.4-8.2z" ${G}/><path d="M15.4 7.2c2.8-.2 4.6 1.6 3.4 4.4M9 4.5L4.6 3l1.6 3.4" fill="none" stroke="#c8a000" stroke-width="1.3" stroke-linejoin="round"/><path d="M9.6 2.2h4.8v2.3H9.6z" ${G}/><path d="M8.3 9.6c-.3 1.8-.2 3.6.3 5.4" ${HI}/>${BASE}`,
    jacket:`<path d="M8.5 2.5L4 5l-1.5 13 3.2.9.9-8.6.3 11.7h10.2l.3-11.7.9 8.6 3.2-.9L20 5l-4.5-2.5L12 8z" fill="#0d6b3a" stroke="#f5c400" stroke-width=".7" stroke-linejoin="round"/><path d="M12 8v13.2" stroke="#063d20" stroke-width=".7"/><circle cx="15.2" cy="11.5" r="1.1" fill="#f5c400"/><circle cx="11.3" cy="13" r=".5" fill="#f5c400"/><circle cx="11.3" cy="16" r=".5" fill="#f5c400"/>`,
    mace:`<g transform="rotate(35 12 12)"><path d="M11.1 7h1.8v15h-1.8z" ${G}/><path d="M12 .8l3.2 2.4-.5 4.3H9.3l-.5-4.3z" ${G}/><circle cx="12" cy="22" r="1.3" ${G}/><path d="M10.6 2.8v3" ${HI}/></g>`,
    urn:`<path d="M10.4 3.6h3.2l-.4 1.8c2.6 1 4 3.4 3.6 6.4-.4 2.6-1.8 4.6-3.6 5.4l.6 2.3h-3.6l.6-2.3c-1.8-.8-3.2-2.8-3.6-5.4-.4-3 1-5.4 3.6-6.4z" fill="#b8865a" stroke="#4a2e16" stroke-width=".7" stroke-linejoin="round"/><circle cx="12" cy="2.6" r="1.1" fill="#b8865a" stroke="#4a2e16" stroke-width=".6"/><path d="M8.6 10.5h6.8" stroke="#4a2e16" stroke-width=".6"/>${BASE}`,
    crystal:`<path d="M12 12.8c-1.6 1.6-2.2 4-1.6 6.7h3.2c.6-2.7 0-5.1-1.6-6.7z" fill="#cfe8ff" stroke="#3a6a96" stroke-width=".6"/><circle cx="12" cy="7.4" r="5.6" fill="#cfe8ff" fill-opacity=".85" stroke="#3a6a96" stroke-width=".7"/><path d="M6.4 7.4h11.2M12 1.8c-2.6 2.8-2.6 8.4 0 11.2M12 1.8c2.6 2.8 2.6 8.4 0 11.2" fill="none" stroke="#7fb3e0" stroke-width=".6"/><path d="M8.4 4.6a4.4 4.4 0 0 1 2.2-1.6" fill="none" stroke="#fff" stroke-width=".9" stroke-linecap="round"/>${BASE}`,
    medal:`<path d="M7 1.5h3.6L12 7.5 13.4 1.5H17l-3 8h-4z" fill="#1d4ed8" stroke="#fff" stroke-width=".5"/><path d="M10.6 1.5h2.8L12 7.5z" fill="#e11d48"/><circle cx="12" cy="15.5" r="6.5" ${G}/><circle cx="12" cy="15.5" r="4.3" fill="none" stroke="#6b4e00" stroke-width=".6"/><path d="M8 13.2a4.6 4.6 0 0 1 2-2" ${HI}/>`};
  // each sport's icon, drawn in a 24x24 box; team sports use the club's colours (a = main, b = second)
  const icon=c=>{const [a,b]=c.col, svg=x=>`<svg viewBox="0 0 24 24" aria-hidden="true">${x}</svg>`;
    switch(c.s){
      case 'Basketball':return svg(`<circle cx="12" cy="12" r="11" fill="${a}" stroke="${b}" stroke-width="1.6"/><path d="M1 12h22M12 1v22M4.5 4c3.6 3.2 3.6 12.8 0 16M19.5 4c-3.6 3.2-3.6 12.8 0 16" fill="none" stroke="${b}" stroke-width="1.4"/>`);
      case 'American Football':return svg(`<g transform="rotate(-35 12 12)"><ellipse cx="12" cy="12" rx="11.3" ry="7" fill="${a}" stroke="${b}" stroke-width="1.6"/><path d="M7.5 12h9M9 10.3v3.4M11 10.3v3.4M13 10.3v3.4M15 10.3v3.4" stroke="${b}" stroke-width="1.3"/></g>`);
      case 'Cricket':return svg(`<g transform="rotate(38 12 12)"><rect x="7.8" y="0.8" width="8.4" height="16" rx="2.2" fill="${a}" stroke="${b}" stroke-width="1.6"/><rect x="10.6" y="16" width="2.8" height="7.4" rx="1.2" fill="${b}"/></g><circle cx="19" cy="18.6" r="4.2" fill="#c8102e" stroke="#fff" stroke-width="1.2"/>`);
      case 'Skiing':return svg(SKI);
      case 'Trophies':return svg(`<circle cx="12" cy="12" r="12.6" fill="#0d0f12" fill-opacity=".85" stroke="#f5c400" stroke-opacity=".6" stroke-width=".5"/><g transform="translate(2.4 2.2) scale(.8)">${TROPHY[c.ty]||TROPHY.cup}</g>`);
      case 'Tennis':return svg(RACKET);
      case 'Baseball':return svg(`<g transform="rotate(-45 12 12)"><path d="M3.2 11.2h2.4L18.4 9.7a2.3 2.3 0 0 1 0 4.6L5.6 12.8H3.2a.8.8 0 0 1 0-1.6z" fill="${a}" stroke="${b}" stroke-width=".9"/><circle cx="2.6" cy="12" r="1.1" fill="${a}" stroke="${b}" stroke-width=".6"/></g><circle cx="17.6" cy="18" r="4.4" fill="#fff" stroke="#bbb" stroke-width=".5"/><path d="M14.8 15.2c1.4 1.6 1.4 4 0 5.6M20.4 15.2c-1.4 1.6-1.4 4 0 5.6" fill="none" stroke="#d71920" stroke-width=".9" stroke-dasharray=".9 .6"/>`);
      case 'Ice Hockey':return svg(`<path d="M5.8 1.5L14.8 18Q15.6 19.6 17.4 19.6H21.6" fill="none" stroke="${b}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.8 1.5L14.8 18Q15.6 19.6 17.4 19.6H21.6" fill="none" stroke="${a}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><ellipse cx="7" cy="19.8" rx="4.8" ry="2.2" fill="#111" stroke="#fff" stroke-width=".7"/><path d="M2.6 19.4a4.6 1.6 0 0 0 8.8 0" fill="none" stroke="#555" stroke-width=".6"/>`);
      case 'Rugby':return svg(`<g transform="rotate(-30 12 12)"><ellipse cx="12" cy="12" rx="11.2" ry="7.6" fill="${a}" stroke="${b}" stroke-width="1.5"/><path d="M1.5 12C6 8.4 18 8.4 22.5 12M1.5 12C6 15.6 18 15.6 22.5 12" fill="none" stroke="${b}" stroke-width="1.1"/></g>`);
      case 'Golf':return svg(`<ellipse cx="12" cy="18" rx="11" ry="5.2" fill="#2e9e4f" stroke="#fff" stroke-width="1"/><ellipse cx="13.6" cy="18" rx="1.7" ry=".8" fill="#0b2e16"/><path d="M13.6 18V2.2" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/><path d="M13.6 2.2l8.2 3.1-8.2 3.1z" fill="#e11d48"/>`);
      case 'F1':return c.trk?svg(`<rect x="-.8" y="-.8" width="25.6" height="25.6" rx="5" fill="#0d0f12" fill-opacity=".9" stroke="#fff" stroke-opacity=".3" stroke-width=".5"/><path d="${c.trk}" fill="none" stroke="#e10600" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"/>${f1extras(c.trk,c.t.split(', ').pop())}`)
        :svg(`<rect x="3" y="3" width="18" height="18" rx="3" fill="${a}" stroke="${b}" stroke-width="2"/>`);
      default:return svg(`<circle cx="12" cy="12" r="11" fill="${b}"/><g fill="${a}">${BALL}</g><path d="${BALL_LINES}" stroke="${a}" stroke-width=".8" fill="none"/><circle cx="12" cy="12" r="11" fill="none" stroke="${a}" stroke-width="1"/>`);
    }};
  d.clubs.forEach(c=>{
    const r=(c.s==='Trophies'?13:c.s==='F1'?28:c.s==='Skiing'?(c.b?20:17):c.s==='Golf'?(c.b?17:14):c.b===2?12.5:c.b?10.5:c.k===1?8.5:7)+(c.s==='Baseball'||c.s==='Ice Hockey'||c.s==='Tennis'?3:0);  // thin shapes (bat, stick, racket) need a bit more room
    // clubs at the same spot: pins in a row, their names stacked to the right of the row
    // trophies sit in their own row just above the pin they belong to
    if(c.s==='Trophies'){const sib=tnear[c.y+','+c.x], i=sib.indexOf(c), n=sib.length, dx=(i-(n-1)/2)*(2*r+4), ty=byKey[c.y+','+c.x].some(o=>o.s!=='Trophies')?-(r+16):0;
      c.m=L.marker([c.y,c.x],{pane:'clubpins',title:c.n,alt:c.n,icon:L.divIcon({className:'club-pin tro',iconSize:[0,0],html:`<span class="pin" style="--r:${r}px;--dx:${dx}px;--ty:${ty}px">${icon(c)}</span>${i===n-1?`<span class="nm" style="--r:${r}px;--right:${((n-1)/2)*(2*r+4)+r+5}px;--dy:${ty}px">${sib.map(o=>esc(o.n)).join(' · ')}</span>`:''}`})});
      return c.m.on('click',()=>open(c))}
    const sib=c.b===2?[c]:near[c.y.toFixed(2)+','+c.x.toFixed(2)], i=sib.indexOf(c), n=sib.length, dx=(i-(n-1)/2)*(2*r+6), right=((n-1)/2)*(2*r+6)+r+5, dy=(i-(n-1)/2)*18;
    c.m=L.marker([c.y,c.x],{pane:'clubpins',title:c.n,alt:c.n,zIndexOffset:c.b===2?5000:0,icon:L.divIcon({className:'club-pin'+(r>=16?' wide':''),iconSize:[0,0],
      html:`<span class="pin" style="--r:${r}px;--dx:${dx}px">${icon(c)}</span><span class="nm${c.b?' big':''}" style="--r:${r}px;--right:${right}px;--dy:${dy}px">${esc(c.n)}</span>`})});
    c.m.on('click',()=>open(c));
  });

  // names never overlap: pins and bubbles claim their space first, then names in order of importance; town names give way to clubs
  const ordered=[...d.clubs].sort((a,b)=>b.b-a.b||a.k-b.k);
  const declutter=()=>{
    const box=e=>e.getBoundingClientRect(), hit=(r,T)=>T.some(t=>r.left<t.right&&r.right>t.left&&r.top<t.bottom&&r.bottom>t.top);
    const live=ordered.filter(c=>c.m._icon&&c.m._icon.isConnected).map(c=>[c.m._icon.querySelector('.nm'),c.m._icon.querySelector('.pin')]).filter(([n])=>n);
    live.forEach(([n])=>n.classList.remove('hide','left'));
    const taken=[...live.map(([,p])=>box(p)),...[...document.querySelectorAll('.bub')].map(box)];
    // try the right of the pin, then the left, else hide the name
    live.map(([n])=>[n,box(n)]).forEach(([n,r])=>{if(!hit(r,taken))return taken.push(r);n.classList.add('left');const l=box(n);if(!hit(l,taken))return taken.push(l);n.classList.replace('left','hide')});
    document.querySelectorAll('.leaflet-labels-pane .lbl,.tpin .tl').forEach(e=>{e.style.visibility='';if(hit(box(e),taken))e.style.visibility='hidden'});
  };
  cluster.on('animationend',declutter);

  // the 25 biggest clubs never go into bubbles: pins that would overlap push each other just far enough apart
  // while being pulled back towards their real ground, so each group hugs its true location
  const bigLayer=L.layerGroup().addTo(map);
  const layoutBig=list=>{
    const gap=23*K, P=list.map(c=>map.latLngToLayerPoint([c.y,c.x])), Q=P.map(p=>p.clone());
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

  // train stations and airports: loaded the first time a switch is turned on, and only drawn for the visible area once zoomed in
  map.createPane('transit').style.zIndex=590;  // just under the club pins
  const TRAIN=`<circle cx="12" cy="12" r="11.5" fill="#0f766e" stroke="#fff" stroke-width="1"/><rect x="7" y="4.5" width="10" height="11.5" rx="2.2" fill="#fff"/><rect x="8.4" y="6.2" width="7.2" height="4.2" rx=".8" fill="#0f766e"/><circle cx="9.5" cy="13.4" r="1" fill="#0f766e"/><circle cx="14.5" cy="13.4" r="1" fill="#0f766e"/><path d="M9.2 16l-1.7 3.2M14.8 16l1.7 3.2" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>`;
  const PLANE=`<circle cx="12" cy="12" r="11.5" fill="#1d4ed8" stroke="#fff" stroke-width="1"/><path d="M12 3.5c.8 0 1.3.9 1.3 2v4.2l6.2 3.6v1.7l-6.2-1.9v3.8l1.8 1.4v1.3L12 18.8l-3.1.8v-1.3l1.8-1.4v-3.8l-6.2 1.9v-1.7l6.2-3.6V5.5c0-1.1.5-2 1.3-2z" fill="#fff"/>`;
  const tOn={s:false,a:false}, tLayer=L.layerGroup().addTo(map); let tdata=null, tload=null;
  const isAir=o=>o.length===7, ty=o=>isAir(o)?o[3]:o[1], tx=o=>isAir(o)?o[4]:o[2], tbig=o=>isAir(o)?o[5]:o[3];
  const tMark=o=>{const a=isAir(o), big=tbig(o);
    const m=L.marker([ty(o),tx(o)],{pane:'transit',title:o[0],alt:o[0],icon:L.divIcon({className:'tpin',iconSize:[0,0],
      html:`<span class="tp${big?' big':''}"><svg viewBox="0 0 24 24" aria-hidden="true">${a?PLANE:TRAIN}</svg></span>${big?`<span class="tl">${esc(a?o[1]+' · '+o[2]:o[0])}</span>`:''}`})});
    return m.on('click',()=>openT(o))};
  const drawTransit=()=>{
    tLayer.clearLayers();if(!tdata)return;
    const z=map.getZoom(), v=map.getBounds().pad(.1), show=o=>v.contains([ty(o),tx(o)])&&tLayer.addLayer(o.m||(o.m=tMark(o)));
    if(tOn.s)tdata.s.forEach(o=>{if(z>=(o[3]?8:11))show(o)});
    if(tOn.a)tdata.a.forEach(o=>{if(z>=(o[5]?6:8))show(o)});
  };
  document.getElementById('travel').addEventListener('click',e=>{const b=e.target.closest('.sw2[data-t]');if(!b)return;
    const on=b.getAttribute('aria-pressed')!=='true';b.setAttribute('aria-pressed',on);tOn[b.dataset.t]=on;
    if(on&&!tdata)tload=tload||fetch('data/transport.json').then(r=>r.ok?r.json():Promise.reject()).then(j=>{tdata=j;refresh()}).catch(()=>{tload=null});
    refresh()});

  let sig='', K=1; const SPORT_N=sportOff.size;  // every sport starts off, so this is the number of sports
  const refresh=()=>{
    const z=map.getZoom(), view=map.getBounds().pad(.2);
    zoomed.forEach(([l,min,max])=>{const on=z>=min&&z<=max;if(on!==map.hasLayer(l))on?l.addTo(map):l.remove()});
    const on=SPORT_N-sportOff.size, focus=on>0&&on<=3;
    K=on===1?1.6:on===2?1.3:on===3?1.15:1;
    map.getContainer().style.setProperty('--k',K);map.getContainer().style.setProperty('--kw',Math.min(K,1.25));
    const want=d.clubs.filter(c=>z>=(focus&&sportOf(c)!=='Football'?0:c.v)&&!sportOff.has(sportOf(c))&&!off.has(gk(c)));
    const s=K+'|'+want.length+'|'+[...off].join()+'|'+[...sportOff].join();
    if(s!==sig){sig=s;cluster.clearLayers();cluster.addLayers(want.filter(c=>c.b!==2).map(c=>c.m));bigLayer.clearLayers();want.filter(c=>c.b===2).forEach(c=>bigLayer.addLayer(c.m))}
    layoutBig(want.filter(c=>c.b===2));
    textLayer.clearLayers();
    texts.forEach(t=>{if(z>=t.min&&z<=t.max&&view.contains(t.ll))textLayer.addLayer(t.m)});
    map.getContainer().classList.toggle('near',z>=9);
    drawTransit();
    // clusters redraw just after zoom ends, so check again once they've settled
    requestAnimationFrame(declutter);setTimeout(declutter,450);
  };
  map.on('zoomend moveend',refresh);

  // info box
  const card=document.getElementById('card'), body=document.getElementById('cbody');
  function open(c,fly){
    const here=byKey[c.y+','+c.x].filter(o=>o!==c), others=here.filter(o=>o.s!=='Trophies'), held=c.s==='Trophies'?[]:here.filter(o=>o.s==='Trophies'), p=c.p;
    const light=/^#(ffffff|ffd200|f5b400|6cabdd|f49ac1|9aa0a6|f5c400)$/.test(c.col[0]);
    body.innerHTML=`<header style="background:${c.col[0]};border-color:${c.col[1]};color:${light?'#111':'#fff'}"><h2>${esc(c.n)}</h2><p>${c.s==='Trophies'?esc(c.l)+' trophy':esc(c.l)+' · '+esc(c.c)}</p></header>
      ${p?`<figure><img alt="${esc(c.g)}"></figure><figcaption>Photo: ${esc(p.by||'Wikimedia Commons')}${p.lic?', '+esc(p.lic):''} · <a href="${esc(p.page)}" target="_blank" rel="noopener">source</a></figcaption>`:''}
      ${c.s==='Trophies'?`<div class="trophy">${icon(c)}</div><dl><dt>Current holder</dt><dd><b>${esc(c.g)}</b></dd><dt>Won</dt><dd>${esc(c.won)}</dd><dt>Shown at</dt><dd>${esc(c.t)}, ${esc(c.c)}</dd></dl>`:
      c.s==='Golf'?`<dl><dt>Course</dt><dd>${esc(c.g)}</dd><dt>Opened</dt><dd>${c.yr||'Not available'}</dd>${c.des?`<dt>Designer</dt><dd>${esc(c.des)}</dd>`:''}<dt>Town</dt><dd>${esc(c.t)}</dd></dl>`:
      c.s==='Skiing'?`<dl>${c.area?`<dt>Ski area</dt><dd>${esc(c.area)}</dd>`:''}<dt>Top altitude</dt><dd>${c.alt?c.alt.toLocaleString('en-GB')+' m':'Not available'}</dd>${c.vert?`<dt>Vertical drop</dt><dd>${c.vert.toLocaleString('en-GB')} m</dd>`:''}<dt>Country</dt><dd>${esc(c.c)}</dd></dl>`:
      `<dl><dt>${{F1:'Circuit',Basketball:'Arena','American Football':'Stadium',Baseball:'Ballpark','Ice Hockey':'Arena',Tennis:'Venue'}[c.s]||'Ground'}</dt><dd>${esc(c.g)}</dd><dt>Capacity</dt><dd>${c.cap?c.cap.toLocaleString('en-GB'):'Not available'}</dd><dt>Opened</dt><dd>${c.yr||'Not available'}</dd><dt>Town</dt><dd>${esc(c.t)}</dd></dl>`}
      ${c.approx?'<p class="note">'+(c.approx===2?'Pinned at the town centre; the ground position isn\'t on file.':'Pin position is approximate.')+'</p>':''}${c.nc?'<p class="note">Club colours aren\'t on file yet.</p>':''}${c.note?'<p class="note">'+esc(c.note)+'</p>':''}
      ${held.length?`<p class="note">🏆 Holds here: ${held.map(o=>esc(o.n)).join(', ')}.</p>`:''}
      ${others.length?`<p class="note">Shares this ground with ${others.map(o=>esc(o.n)).join(', ')}.</p>`:''}
      ${c.s==='Trophies'?'':'<section class="nx" aria-live="polite"></section>'}
      <div class="links"><a href="https://www.google.com/maps/search/?api=1&query=${c.y},${c.x}" target="_blank" rel="noopener">On Google Maps</a><a href="https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(c.n+(c.s?({Skiing:' ski resort',Golf:' golf',Rugby:' rugby'}[c.s]||''):' football club'))}" target="_blank" rel="noopener">Wikipedia</a></div>`;
    // own photo files are fetched as blobs (artifact image rules); otherwise the Wikimedia thumbnail, which the artifact blocks but a normal website loads
    if(p){const img=body.querySelector('figure img'),fig=img.closest('figure'),drop=()=>{fig.nextElementSibling?.remove();fig.remove()};
      const remote=()=>{if(!p.u)return drop();img.onerror=drop;img.src=p.u};
      p.f?fetch(p.f).then(r=>r.ok?r.blob():Promise.reject()).then(b=>{if(img.isConnected)img.src=URL.createObjectURL(b)}).catch(remote):remote()}
    nextFor(c);
    card.classList.add('on');card.setAttribute('aria-hidden','false');
    if(fly)map.flyTo([c.y,c.x],Math.max(map.getZoom(),10),{duration:matchMedia('(prefers-reduced-motion:reduce)').matches?0:1.2});
  }
  // ---- next match / next event ----
  // fixed season calendars (researched Dec 2026): [first day, last day, event, what it is]
  const CAL={
    F1:Object.fromEntries([['Bahrain Grand Prix','2027-03-12','2027-03-14'],['Saudi Arabian Grand Prix','2027-03-19','2027-03-21'],['Australian Grand Prix','2027-04-02','2027-04-04'],['Japanese Grand Prix','2027-04-09','2027-04-11'],['Chinese Grand Prix','2027-04-16','2027-04-18'],['Miami Grand Prix','2027-04-30','2027-05-02'],['Canadian Grand Prix','2027-05-21','2027-05-23'],['Monaco Grand Prix','2027-06-04','2027-06-06'],['Portuguese Grand Prix','2027-06-18','2027-06-20'],['British Grand Prix','2027-07-02','2027-07-04'],['Austrian Grand Prix','2027-07-09','2027-07-11'],['Belgian Grand Prix','2027-07-23','2027-07-25'],['Hungarian Grand Prix','2027-07-30','2027-08-01'],['Italian Grand Prix','2027-09-03','2027-09-05'],['Spanish Grand Prix','2027-09-10','2027-09-12'],['Azerbaijan Grand Prix','2027-09-24','2027-09-26'],['Turkish Grand Prix','2027-10-01','2027-10-03'],['Singapore Grand Prix','2027-10-08','2027-10-10'],['United States Grand Prix','2027-10-22','2027-10-24'],['Mexico City Grand Prix','2027-10-29','2027-10-31'],['São Paulo Grand Prix','2027-11-05','2027-11-07'],['Las Vegas Grand Prix','2027-11-18','2027-11-20'],['Qatar Grand Prix','2027-12-03','2027-12-05'],['Abu Dhabi Grand Prix','2027-12-10','2027-12-12']].map(([n,a,b],i)=>[n,[[a,b,n+' 2027','Formula 1 · Round '+(i+1)+' of 24']]])),
    Tennis:{'Melbourne Park':[['2027-01-17','2027-01-31','Australian Open','Grand Slam']],'Indian Wells Tennis Garden':[['2027-03-03','2027-03-14','BNP Paribas Open','Masters 1000']],'Hard Rock Stadium (Miami Open)':[['2027-03-17','2027-03-28','Miami Open','Masters 1000']],
      'Monte-Carlo Country Club':[['2027-04-04','2027-04-11','Monte-Carlo Masters','Masters 1000']],'Caja Mágica':[['2027-04-21','2027-05-02','Madrid Open','Masters 1000']],'Foro Italico':[['2027-05-05','2027-05-16','Italian Open','Masters 1000']],
      'Roland Garros':[['2027-05-23','2027-06-06','French Open','Grand Slam']],'Wimbledon':[['2027-06-28','2027-07-11','Wimbledon','Grand Slam']],'Sobeys Stadium':[['2027-08-01','2027-08-12','Canadian Open (men)','Masters 1000']],
      'Lindner Family Tennis Center':[['2027-08-12','2027-08-22','Cincinnati Open','Masters 1000']],'USTA Billie Jean King National Tennis Center':[['2027-08-29','2027-09-12','US Open','Grand Slam']],
      'Qizhong Forest Sports City Arena':[['2027-10-06','2027-10-17','Shanghai Masters','Masters 1000']],'Paris La Défense Arena':[['2027-11-01','2027-11-07','Paris Masters','Masters 1000']],'Inalpi Arena':[['2027-11-14','2027-11-21','ATP Finals','Season finale']]},
    Golf:{'TPC Sawgrass (Stadium)':[['2027-03-11','2027-03-14','The Players Championship','PGA Tour']],'Augusta National':[['2027-04-08','2027-04-11','The Masters','Major']],'PGA Frisco (East)':[['2027-05-20','2027-05-23','PGA Championship','Major']],
      'Pebble Beach':[['2027-06-17','2027-06-20','U.S. Open','Major']],'St Andrews Old Course':[['2027-07-15','2027-07-18','The Open','Major']],'Adare Manor':[['2027-09-17','2027-09-19','Ryder Cup','Europe v USA']]},
    Skiing:{'Val Gardena':[['2026-12-18','2026-12-19','Men\'s downhill & super-G','FIS World Cup']],'St. Moritz':[['2026-12-18','2026-12-20','Women\'s super-G & giant slalom','FIS World Cup']],'Alta Badia':[['2026-12-20','2026-12-21','Men\'s giant slalom & slalom','FIS World Cup']],
      'Courchevel':[['2026-12-22','2026-12-22','Women\'s slalom','FIS World Cup']],'Madonna di Campiglio':[['2026-12-23','2026-12-23','Men\'s night slalom','FIS World Cup']],'Cortina d\'Ampezzo':[['2027-01-13','2027-01-17','Women\'s downhill & super-G','FIS World Cup']],
      'Wengen':[['2027-01-15','2027-01-17','Lauberhorn: men\'s downhill, super-G & slalom','FIS World Cup']],'Kitzbühel':[['2027-01-22','2027-01-24','Hahnenkamm: men\'s downhill, super-G & slalom','FIS World Cup']],'Chamonix':[['2027-01-30','2027-01-30','Men\'s slalom','FIS World Cup']],
      'Crans-Montana':[['2027-02-01','2027-02-14','World Ski Championships','FIS World Championships']],'Garmisch-Partenkirchen':[['2027-02-20','2027-02-21','Men\'s downhill & super-G','FIS World Cup'],['2027-02-24','2027-02-28','Women\'s downhill','FIS World Cup']],
      'Saalbach-Hinterglemm':[['2027-02-27','2027-02-28','Men\'s downhill & super-G','FIS World Cup']],'Soldeu':[['2027-03-06','2027-03-07','Women\'s giant slalom & slalom','FIS World Cup']],'Åre':[['2027-03-13','2027-03-13','Men\'s giant slalom & slalom','FIS World Cup']],'Sun Valley':[['2027-03-20','2027-03-25','World Cup Finals','FIS World Cup']]}};
  // live fixtures for team sports: ESPN's public scores feed, keyed by sport|country|league
  const ESPN={'Football|England|Premier League':'soccer/eng.1','Football|England|Championship':'soccer/eng.2','Football|Spain|La Liga':'soccer/esp.1','Football|Spain|La Liga 2':'soccer/esp.2','Football|Germany|Bundesliga':'soccer/ger.1','Football|Germany|2. Bundesliga':'soccer/ger.2',
    'Football|Italy|Serie A':'soccer/ita.1','Football|Italy|Serie B':'soccer/ita.2','Football|France|Ligue 1':'soccer/fra.1','Football|France|Ligue 2':'soccer/fra.2','Football|Netherlands|Eredivisie':'soccer/ned.1','Football|Portugal|Primeira Liga':'soccer/por.1',
    'Football|Scotland|Premiership':'soccer/sco.1','Football|Belgium|Pro League':'soccer/bel.1','Football|Türkiye|Süper Lig':'soccer/tur.1','Football|USA & Canada|MLS':'soccer/usa.1','Football|Mexico|Liga MX':'soccer/mex.1','Football|Brazil|Série A':'soccer/bra.1',
    'Football|Argentina|Liga Profesional':'soccer/arg.1','Football|Saudi Arabia|Pro League':'soccer/ksa.1','Football|Japan|J1 League':'soccer/jpn.1','Football|Austria|Bundesliga':'soccer/aut.1','Football|Denmark|Superliga':'soccer/den.1','Football|Greece|Super League':'soccer/gre.1',
    'Football|Norway|Eliteserien':'soccer/nor.1','Football|Sweden|Allsvenskan':'soccer/swe.1','Football|Switzerland|Super League':'soccer/sui.1','Football|Russia|Premier League':'soccer/rus.1','Football|Ireland|Premier Division':'soccer/irl.1',
    'Basketball|USA & Canada|NBA':'basketball/nba','American Football|USA & Canada|NFL':'football/nfl','Ice Hockey|USA|NHL':'hockey/nhl','Ice Hockey|Canada|NHL':'hockey/nhl','Baseball|USA|MLB':'baseball/mlb','Baseball|Canada|MLB':'baseball/mlb',
    'Rugby|England|Premiership':'rugby/267979','Rugby|France|Top 14':'rugby/270559','Rugby|Ireland|URC':'rugby/270557','Rugby|Italy|URC':'rugby/270557','Rugby|Northern Ireland|URC':'rugby/270557','Rugby|Scotland|URC':'rugby/270557','Rugby|South Africa|URC':'rugby/270557','Rugby|Wales|URC':'rugby/270557',
    'Rugby|Australia|Super Rugby Pacific':'rugby/242041','Rugby|New Zealand|Super Rugby Pacific':'rugby/242041','Rugby|Fiji|Super Rugby Pacific':'rugby/242041'};
  const API='https://site.api.espn.com/apis/site/v2/sports/', memo={}, getJ=u=>memo[u]=memo[u]||fetch(u).then(r=>r.ok?r.json():Promise.reject()).catch(e=>{delete memo[u];throw e});
  // team names differ between sources ("Inter" / "Internazionale", "Bath" / "Bath Rugby"), so compare word sets, letting a 4+ letter word match its longer form
  const STOP=new Set('fc cf afc sc ac the club de rc sv fk sk if bk cd ud ca rugby calcio'.split(' '));
  const words=s=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').split(' ').filter(w=>w&&!STOP.has(w));
  const same=(a,b)=>a===b||(a.length>=4&&b.length>=4&&(a.startsWith(b)||b.startsWith(a)));
  const fit=(a,b)=>{const A=words(a),B=words(b);if(!A.length||!B.length)return 0;const hit=A.filter(x=>B.some(y=>same(x,y))).length;return hit/(A.length+B.length-hit)};
  console.assert(fit('Inter','Internazionale')===1&&fit('Bath','Bath Rugby')===1&&fit('Manchester United','Manchester City')<.5&&fit('Bayern Munich','Bayern Munich')===1,'team name matching');
  const when=d=>d.toLocaleString(undefined,{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  const day=s=>new Date(s+'T12:00:00').toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});
  const left=t=>{const ms=t-Date.now();if(ms<=0)return 'Under way';const d=Math.floor(ms/864e5),h=Math.floor(ms%864e5/36e5),m=Math.floor(ms%36e5/6e4);return 'starts in '+(d?d+'d '+h+'h':h?h+'h '+m+'m':m+'m')};
  setInterval(()=>document.querySelectorAll('.nx .cd[data-t]').forEach(e=>e.textContent=left(+e.dataset.t)),3e4);
  const nxBox=(title,rows,t,sub)=>`<div class="nxh">${title}</div>${sub||''}${t?`<p class="cd" data-t="${t}">${left(t)}</p>`:''}<dl>${rows.filter(r=>r[1]).map(([a,b])=>`<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`;
  let nxTok=0;
  function nextFor(c){
    const box=body.querySelector('.nx');if(!box)return;const tok=++nxTok, s=sportOf(c);
    if(CAL[s]){const ev=(CAL[s][c.n]||[]).find(e=>new Date(e[1]+'T23:59:59')>Date.now());
      box.innerHTML=ev?nxBox('Next event',[['Event',ev[2]],['Dates',ev[0]===ev[1]?day(ev[0]):day(ev[0])+' – '+day(ev[1])],['Competition',ev[3]]],new Date(ev[0]+'T09:00:00').getTime())
        :'<div class="nxh">Next event</div><p class="note">No upcoming event listed here yet.</p>';return}
    const lg=ESPN[s+'|'+c.c+'|'+c.l];
    if(!lg){box.innerHTML='<div class="nxh">Next match</div><p class="note">Fixtures for this league aren\'t available yet.</p>';return}
    box.innerHTML='<div class="nxh">Next match</div><p class="note">Loading fixtures…</p>';
    getJ(API+lg+'/teams').then(j=>{
      const T=(j.sports?.[0]?.leagues?.[0]?.teams||[]).map(x=>x.team), best=T.map(t=>[Math.max(...[t.displayName,t.shortDisplayName,t.name,(t.location||'')+' '+(t.name||'')].filter(Boolean).map(n=>fit(c.n,n))),t]).sort((a,b)=>b[0]-a[0])[0];
      if(!best||best[0]<.5)throw 'team';
      return getJ(API+lg+'/teams/'+best[1].id+'/schedule'+(lg.startsWith('soccer')?'?fixture=true':''));
    }).then(j=>{
      if(tok!==nxTok)return;
      const ev=(j.events||[]).filter(e=>new Date(e.date).getTime()>Date.now()-3*36e5).sort((a,b)=>new Date(a.date)-new Date(b.date))[0];
      if(!ev){box.innerHTML='<div class="nxh">Next match</div><p class="note">No upcoming fixtures listed yet. It may be the off-season.</p>';return}
      const co=ev.competitions?.[0]||{}, team=h=>(co.competitors||[]).find(x=>x.homeAway===h)?.team?.displayName||'', t=new Date(ev.date);
      box.innerHTML=nxBox('Next match',[['Kick-off (your time)',when(t)],['Venue',co.venue?.fullName],['Competition',j.season?.displayName||c.l]],t.getTime(),
        `<p class="vs"><span>${esc(team('home'))}</span><b>v</b><span>${esc(team('away'))}</span></p>`);
    }).catch(e=>{if(tok===nxTok)box.innerHTML='<div class="nxh">Next match</div><p class="note">'+(e==='team'?'This team\'s fixtures aren\'t available yet.':'Couldn\'t load fixtures right now.')+'</p>'});
  }
  function openT(o){const a=isAir(o), big=tbig(o);
    body.innerHTML=`<header style="background:${a?'#1d4ed8':'#0f766e'};border-color:#fff;color:#fff"><h2>${esc(o[0])}</h2><p>${a?'Airport · '+esc(o[1]):'Train station · '+esc(o[4])}</p></header>
      <dl>${a?`<dt>Code</dt><dd>${esc(o[1])}</dd><dt>Serves</dt><dd>${esc(o[2]||'Not available')}</dd><dt>Type</dt><dd>${big?'Major airport':'Regional airport'}</dd>`
        :`<dt>Type</dt><dd>${big?'Main station':'Station'}</dd>`}</dl>
      <div class="links"><a href="https://www.google.com/maps/search/?api=1&query=${ty(o)},${tx(o)}" target="_blank" rel="noopener">On Google Maps</a>${a?`<a href="https://www.google.com/travel/flights?q=${encodeURIComponent('Flights to '+o[1])}" target="_blank" rel="noopener">Flights</a>`:`<a href="https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(o[0]+' railway station')}" target="_blank" rel="noopener">Wikipedia</a>`}</div>`;
    card.classList.add('on');card.setAttribute('aria-hidden','false')}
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
  const SPORTS=['Football','Rugby','Cricket','Basketball','American Football','Baseball','Ice Hockey','Tennis','F1','Golf','Skiing','Trophies'], SOON=['Volleyball'];
  const idx=new Map(d.clubs.map((c,i)=>[c,i]));
  const gname=(s,k)=>{const [c,l]=k.split(' · ');if(!l)return c;return s==='Skiing'||s==='F1'?c:s==='American Football'?l:c+' · '+l};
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
    pgrid.innerHTML=g.map(([k,cs])=>{const [c,l]=k.split(' · '),one=s==='Skiing'||s==='F1'||!l;return `<div class="tile"><button class="tm" data-k="${esc(k)}" title="${esc(gname(s,k))}"><small>${one?'':esc(c)+' · '}${cs.length}</small><b>${esc(one?c:l)}</b></button>${star('l:'+k,gname(s,k))}${sw(`data-l="${esc(k)}"`,gname(s,k),!off.has(k))}</div>`}).join('')};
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
