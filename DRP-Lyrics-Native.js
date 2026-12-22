// DRP Lyrics Native 0.19.0 · Spicetify extension
(() => {
  'use strict';
  const id = 'drp-lyrics-native';
  const drpVersion='0.19.0';
  const windowsDownloads='';
  function versionOrder(a,b){
    const valid=s=>typeof s==='string'&&/^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/.test(s);
    if(!valid(a)||!valid(b))return null;
    const x=a.split('.'),y=b.split('.');
    return x[0]-y[0]||x[1]-y[1]||x[2]-y[2];
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(v, b));
  const ms = t => {
    const m = /^(\d+):(\d{1,2})(?:[.:](\d{1,3}))?$/.exec(t);
    return m ? +m[1]*60000 + +m[2]*1000 + Number((m[3] || '').padEnd(3,'0')) : NaN;
  };
  function lrc(text) {
    const offset = +(text.match(/\[offset:\s*([+-]?\d+)\]/i)?.[1] || 0);
    const result = [];
    for (const raw of text.replace(/^\uFEFF/,'').split(/\r?\n/)) {
      const tags = [...raw.matchAll(/\[(\d+:\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
      const body = raw.replace(/\[[^\]]*\]/g,'').trim();
      const plain = body.replace(/<\d+:\d{1,2}(?:[.:]\d{1,3})?>/g,'').trim();
      if (!plain) continue;
      const parts = [...body.matchAll(/<(\d+:\d{1,2}(?:[.:]\d{1,3})?)>([^<]*)/g)];
      for (const tag of tags) {
        const t = ms(tag[1]);
        const shift = t - ms(tags[0][1]) + offset;
        const words = parts.map((m,j) => ({text:m[2], time:ms(m[1])+shift,
          end:parts[j+1] ? ms(parts[j+1][1])+shift : undefined})).filter(w=>w.text);
        result.push({time:Math.max(0,t+offset), text:plain, words});
      }
    }
    return result.sort((a,b)=>a.time-b.time);
  }
  // Read only text and timing from TTML. Never insert nodes from the XML document.
  function parseTTML(raw){
    if(typeof raw!=='string'||raw.length>1000000||/<!DOCTYPE|<!ENTITY/i.test(raw))return [];
    const xml=new DOMParser().parseFromString(raw,'application/xml');
    if(xml.documentElement.localName!=='tt'||xml.getElementsByTagNameNS('*','parsererror').length)return [];
    function stamp(value){
      const m=/^(?:(?:(\d{1,2}):)?(\d{1,3}):)?(\d{1,5}(?:\.\d{1,6})?)(ms|s)?$/.exec(value||'');
      if(!m||(m[2]&&(+m[3]>=60||m[4])))return null;
      const time=(+(m[1]||0)*3600 + +(m[2]||0)*60)*1000 + +m[3]*(m[4]==='ms'?1:1000);
      return time<86400000?Math.round(time):null;
    }
    const paragraphs=xml.getElementsByTagNameNS('*','p'),rows=[];
    if(paragraphs.length>3000||xml.getElementsByTagName('*').length>40000)return [];
    const attr=(el,key)=>el.getAttributeNS('http://www.w3.org/ns/ttml#metadata',key)||el.getAttribute('ttm:'+key)||'';
    const groups=new Set(),people=[];
    for(const a of xml.getElementsByTagNameNS('*','agent')){
      const id=a.getAttribute('xml:id');
      if(!id)continue;
      if(a.getAttribute('type')==='group')groups.add(id);
      else if(!people.includes(id))people.push(id);
    }
    for(const p of paragraphs){
      const id=attr(p,'agent');
      if(id&&!people.includes(id)&&!groups.has(id))people.push(id);
    }
    let size=0,invalid=false;
    function readLine(p,fallback=null,isBg=false){
      const words=[],backing=[];
      let text='';
      function collect(node,depth){
        if(depth>10)return;
        for(const child of node.childNodes){
          if(child.nodeType===3||child.nodeType===4){text+=child.data;continue;}
          if(child.nodeType!==1)continue;
          if(child.localName==='br'){text+=' ';continue;}
          if(child.localName!=='span')continue;
          const role=attr(child,'role');
          if(/translation|roman|phonetic|x-ruby/i.test(role))continue;
          if(/x-bg|background/i.test(role)){
            if(!isBg&&backing.length<12)backing.push(child);
            continue;
          }
          const pos=text.length,count=words.length;
          collect(child,depth+1);
          const part=text.slice(pos),time=stamp(child.getAttribute('begin')),end=stamp(child.getAttribute('end'));
          if(count===words.length&&time!==null&&part.trim())words.push({text:part,time,end:end>time?end:undefined});
        }
      }
      collect(p,0);
      text=text.replace(/\s+/g,' ').trim();
      if(text.length>4096||(size+=text.length)>220000){invalid=true;return null;}
      const time=stamp(p.getAttribute('begin'))??words[0]?.time??fallback;
      if(!text||time==null)return null;
      const aligned=words.map(w=>w.text).join('').replace(/\s/g,'')===text.replace(/\s/g,'')&&
        words.every((w,i)=>w.time>=time-500&&(!i||w.time>=words[i-1].time));
      const row={time,text,words:aligned?words:[]};
      const end=stamp(p.getAttribute('end'))??words.at(-1)?.end;
      if(end>time)row.end=end;
      if(backing.length)row.backing=backing.map(el=>readLine(el,time,true)).filter(Boolean);
      return row;
    }
    for(const p of paragraphs){
      if(p.parentNode?.localName!=='div'&&p.parentNode?.localName!=='body')continue;
      const role=attr(p,'role');
      if(/translation|roman|phonetic/i.test(role))continue;
      const bg=/x-bg|background/i.test(role),row=readLine(p,null,bg);
      if(invalid)return [];
      if(!row)continue;
      if(bg&&rows.length){(rows.at(-1).backing??=[]).push(row);continue;}
      const agent=attr(p,'agent');
      if(groups.has(agent))row.voice='both';
      else if(people.length>1&&people.includes(agent))row.voice=people.indexOf(agent)%2?'right':'left';
      rows.push(row);
    }
    return rows.sort((a,b)=>a.time-b.time);
  }
  // NetEase YRC uses absolute millisecond offsets for each segment.
  function parseYRC(raw){
    if(typeof raw!=='string'||raw.length>1000000)return [];
    const rows=[];
    for(const line of raw.split(/\r?\n/)){
      const header=/^\[(\d+),(\d+)\]/.exec(line);
      if(!header||line.length>32000)continue;
      const tokens=[...line.matchAll(/\((\d+),(\d+),-?\d+\)/g)],words=[];
      let text='';
      tokens.forEach((m,i)=>{
        const part=line.slice(m.index+m[0].length,tokens[i+1]?.index);
        const time=Number(m[1]);
        text+=part;
        if(part.trim())words.push({text:part,time,end:time+Number(m[2])});
      });
      const time=Number(header[1]);
      if(text.trim())rows.push({text:text.trim(),time,end:time+Number(header[2]),words});
    }
    return rows;
  }

  // Musixmatch RichSync uses seconds relative to the beginning of each line.
  function parseRichSync(lines){
    if(!Array.isArray(lines)||lines.length>3000)return [];
    const rows=[];
    for(const r of lines){
      if(!Number.isFinite(r?.ts)||r.ts<0||!Array.isArray(r.l)||r.l.length>5000)continue;
      const time=Math.round(r.ts*1000),end=Math.round(r.te*1000);
      const words=[];
      let content='';
      for(const part of r.l){
        if(typeof part?.c!=='string'||!Number.isFinite(part.o))continue;
        content+=part.c;
        if(part.c.trim())words.push({text:part.c,time:time+Math.round(part.o*1000)});
      }
      words.forEach((w,i)=>{
        const until=words[i+1]?.time??end;
        if(until>w.time)w.end=until;
      });
      const text=typeof r.x==='string'&&r.x.trim()?r.x.trim():content.trim();
      if(text)rows.push({time,end,text,words});
    }
    return rows;
  }

  const sourceOrder=['pax','plus','musixmatch','spotify','netease','lrclib','unison','apple','red','ovh'];
  function orderedKeys(list){
    return [...new Set([...(Array.isArray(list)?list:[]),...sourceOrder])].filter(k=>sourceOrder.includes(k));
  }
  // Network adapters. Only the Spotify endpoint uses the player's authenticated client.
  // The caller supplies the network clients so tests can run entirely offline.
  function createLyricsEngine(parseLRC,io){
    const client='DRP Lyrics/0.19.0 (Spicetify extension; https://spicetify.app/)';
    const cache=new Map(), cooldown=new Map(), appleCache=new Map();
    let appleNext=0,netBlocked=false;
    const trim=s=>typeof s==='string'?s.trim():'';
    const norm=s=>trim(s).toLowerCase().replace(/ё/g,'е').normalize('NFKD').replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    // Only release labels and guest credits are optional. Keep live, remix,
    // alternate language, instrumental and acoustic qualifiers as part of the title.
    const cleanTitle=s=>trim(s).replace(/\s*[\[(](?:feat\.?|ft\.?|featuring|with)\s+[^\])]*[\])]/ig,'')
      .replace(/\s*[\[(](?:explicit|clean|edited|album|original|uncensored)(?:\s+version)?[\])]/ig,'')
      .replace(/\s+[-–—]\s+(?:explicit|clean|edited|album|original|uncensored)(?:\s+version)?$/i,'')
      .replace(/\s*(?:[-–—(]\s*)?(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?\)?$/i,'').trim();
    const title=s=>norm(cleanTitle(s).replace(/['’ʼ]/g,''));
    const edited=s=>/(?:\(|\[|[-–—]\s*)(?:clean|edited)(?:\s+version)?(?:\)|\]|$)/i.test(s);
    const lead=s=>trim(s).split(/\s+(?:feat\.?|ft\.?|featuring|with)\s+|,\s+/i)[0].trim();
    const nameParts=s=>trim(s).split(/\s*(?:,|;| & | feat\.? | ft\.? | x | featuring )\s*/i).map(norm).filter(Boolean);
    const number=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
    const validTime=n=>number(n)&&n<86400000;
    const encode=encodeURIComponent;
    function match(t,row){
      const song=trim(row?.trackName||row?.title), artist=trim(row?.artistName||row?.artist);
      if(!song||!artist||!title(t.title)||title(song)!==title(t.title))return -1;
      const a=norm(t.artist),b=norm(artist);
      if(!a||!b||(a!==b&&!nameParts(artist).includes(a)&&!nameParts(t.artist).includes(b)))return -1;
      const delta=t.duration&&number(row.duration)&&row.duration>0?Math.abs(t.duration-row.duration):null;
      if(delta!==null&&delta>5)return -1;
      return (norm(t.title)===norm(song)?4:0)+(a===b?3:0)+(t.album&&norm(t.album)===norm(row.albumName||row.album)?2:0)
        +(delta===null?0:6-delta);
    }
    function plain(s){
      if(!trim(s)||s.length>220000||/^\s*(?:<!doctype|<html|<script)/i.test(s))return [];
      return s.split(/\r?\n/).map(trim).filter(Boolean).map(text=>({text,time:null,words:[]}));
    }
    function normalize(rows,t){
      if(!Array.isArray(rows)||rows.length>3000)return [];
      const result=[];
      let chars=0,words=0;
      for(const row of rows){
        const text=trim(row?.text);
        if(!text||text==='♪'||text==='♫')continue;
        if(text.length>4096||(chars+=text.length)>220000)return [];
        const time=validTime(row.time)?row.time:null;
        if(time!==null&&t.duration&&time>t.duration*1000+3000)continue;
        let timed=(Array.isArray(row.words)?row.words:[]).filter(w=>trim(w?.text)&&validTime(w.time));
        if((words+=timed.length)>30000)return [];
        if(timed.map(w=>w.text).join('').replace(/\s/g,'')!==text.replace(/\s/g,'')||
          timed.some((w,i)=>w.time<time-500||(i&&w.time<timed[i-1].time)))timed=[];
        const clean={time,text,words:timed};
        if(validTime(row.end)&&row.end>time)clean.end=row.end;
        if(['left','right','both'].includes(row.voice))clean.voice=row.voice;
        if(Array.isArray(row.backing)&&row.backing.length)clean.backing=row.backing.slice(0,12);
        result.push(clean);
      }
      const synced=result.every(r=>r.time!==null)&&(result.length<=1||result.some(r=>r.time>0));
      if(!synced)for(const r of result){r.time=null;r.words=[];}
      else result.sort((a,b)=>a.time-b.time);
      return result;
    }
    function grade(rows){
      if(!rows.length)return 0;
      if(rows.some(r=>r.words.length>1))return 3;
      return rows[0].time!==null?2:1;
    }
    function masked(rows){
      const pattern=/[\p{L}\p{N}][*∗•]{2,}|[*∗•]{2,}[\p{L}\p{N}]|(?:^|\s)[*∗•]{3,}(?=\s|$|[.,!?])|\[(?:bleep|censored|цензура)\]/iu;
      return rows.some(r=>pattern.test(r.text)||r.backing?.some(bg=>pattern.test(bg.text)));
    }
    function rank(rows,info,prefer){
      const quality=grade(rows);
      return quality*10-(prefer && (info?.masked||info?.edited) ? 13:0);
    }
    // Accept the flat, scalar-only Lyricsfile 1.0 representation. For any other
    // YAML shape fall back to the provider's syncedLyrics field, never execute tags.
    function timedFile(s){
      if(typeof s!=='string'||s.length>1000000||!/^version: *['"]?1\.0['"]?\s*$/m.test(s))return [];
      const rows=[];
      let reading=false,base=null,row,part,indent;
      function scalar(v){
        if(v.startsWith('"'))return JSON.parse(v);
        if(v.startsWith("'"))return v.endsWith("'")?v.slice(1,-1).replace(/''/g,"'"):'';
        return /^[!&*|>]/.test(v)?'':v;
      }
      try{
        for(const line of s.split(/\r?\n/)){
          if(!reading){reading=/^lines:\s*$/.test(line);continue;}
          if(!line.trim()||line.trimStart().startsWith('#'))continue;
          if(/^[a-z_]+:/.test(line))break;
          const m=/^( *)- text: (.+)$/.exec(line);
          if(m){
            indent=m[1].length;base??=indent;
            const text=scalar(m[2]);
            if(!trim(text))return [];
            if(indent===base){row={text,words:[]};rows.push(row);part=row;}
            else if(row&&indent>base){part={text};row.words.push(part);}
            else return [];
            continue;
          }
          const stamp=/^( *)(start|end)_ms: (\d+)\s*$/.exec(line);
          if(stamp&&part&&stamp[1].length===indent+2)part[stamp[2]==='start'?'time':'end']=+stamp[3];
          else if(!/^\s+words:\s*(?:\[\])?\s*$/.test(line))return [];
        }
        for(const r of rows){
          if(!validTime(r.time)||r.words.some(w=>!validTime(w.time)))return [];
          if(r.words.length&&r.end>r.words.at(-1).time)r.words.at(-1).end??=r.end;
        }
      }catch{return [];}
      return rows;
    }
    function parsedLrc(s){
      if(typeof s!=='string'||s.length>300000||s.split('\n').some(l=>l.length>8192||(l.match(/\[\d+:/g)||[]).length>24))return [];
      return parseLRC(s);
    }
    function libLines(row,t){
      if(row?.hasWordSync||(!row?.syncedLyrics&&row?.lyricsfile)){
        const rows=normalize(timedFile(row.lyricsfile),t);
        if(grade(rows)===3||(!row.syncedLyrics&&rows.length))return rows;
      }
      const timed=normalize(parsedLrc(row?.syncedLyrics),t);
      return timed.length?timed:normalize(plain(row?.plainLyrics),t);
    }
    async function web(url,ctx,headers={},asText=false){
      if(ctx.signal.aborted)throw Error('Cancelled');
      const res=await io.fetch(url,{headers,signal:ctx.signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'});
      if(res.status===404||res.status===204)return null;
      if(res.status===429){
        const secs=Number(res.headers?.get?.('retry-after'))||60;
        cooldown.set(ctx.key,Date.now()+1000*Math.min(3600,Math.max(30,secs)));
        throw Error('Rate limited');
      }
      if(!res.ok||Number(res.headers?.get?.('content-length'))>4000000)throw Error('Unavailable');
      const s=await res.text();
      if(s.length>4000000)throw Error('Too large');
      return asText?s:JSON.parse(s);
    }
    // The optional connector is local. Only a temporary session code crosses this boundary.
    async function local(path,code,signal,track){
      const desktop=code==='desktop';
      if(!['status','musixmatch','genius','netease','netease-song'].includes(path)||(!desktop&&!/^[a-f0-9]{20}$/.test(code)))throw Error('auth');
      const body=track?{title:track.title,artist:track.artist,duration:track.duration}:{};
      if(path==='netease-song')body.songId=track.songId;
      const res=await io.fetch('http://127.0.0.1:17963/'+path,{
        method:'POST',signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
        headers:{'Content-Type':'application/json',...(desktop?{'X-DRP-Desktop':'1'}:{'X-DRP-Session':code})},body:JSON.stringify(body)
      });
      if(res.status===403)throw Error('auth');
      if(!res.ok)throw Error('error');
      const raw=await res.text();
      if(raw.length>1500000)throw Error('error');
      const obj=JSON.parse(raw);
      if(obj?.error){
        if(obj.error==='limited')cooldown.set(path,Date.now()+(path.startsWith('netease')?1200:60000));
        throw Error(obj.error);
      }
      return obj;
    }
    function safeLink(raw,domains){
      try{
        const u=new URL(raw);
        if(u.protocol==='https:'&&domains.includes(u.hostname)&&!u.port&&!u.username&&!u.password)return u.href;
      }catch{}
      return '';
    }
    async function appleSong(t,ctx){
      const tag=JSON.stringify([t.uri,t.title,t.artist,t.album,t.duration,!!ctx.prefer]);
      let saved=appleCache.get(tag);
      if(!saved||saved.until<=Date.now()){
        const candidates=new Map();
        const first=(t.artist+' '+t.title).trim();
        const simple=lead(t.artist)+' '+(cleanTitle(t.title)||t.title);
        const region=/[а-яё]/i.test(simple)?'kz':'gb';
        for(const [term,country] of [[first,'us'],[simple,region]]){
          // Both adapters use the same catalog. Its quota is independent of AMLL.
          if(cooldown.get('itunes')>Date.now())throw Error('Rate limited');
          const wait=appleNext-Date.now();
          if(wait>0)await new Promise((resolve,reject)=>{
            const timer=setTimeout(resolve,wait);
            ctx.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(Error('Cancelled'));},{once:true});
          });
          if(ctx.signal.aborted)throw Error('Cancelled');
          if(cooldown.get('itunes')>Date.now())throw Error('Rate limited');
          appleNext=Date.now()+3100;
          const url='https://itunes.apple.com/search?term='+encode(term)+'&media=music&entity=song&country='+country+'&limit=30&explicit=Yes';
          const results=(await web(url,{...ctx,key:'itunes'}))?.results;
          if(!Array.isArray(results))break;
          for(const row of results.slice(0,30)){
            if(row?.kind!=='song'||!Number.isSafeInteger(row.trackId)||row.trackId<=0||!number(row.trackTimeMillis))continue;
            const score=match(t,{trackName:row.trackName,artistName:row.artistName,album:row.collectionName,duration:row.trackTimeMillis/1000});
            if(score<0)continue;
            const clean=row.trackExplicitness==='cleaned'||edited(row.trackName);
            const bonus=ctx.prefer?(clean?-20:row.trackExplicitness==='explicit'?4:0):0;
            const id=String(row.trackId);
            if(!candidates.has(id))candidates.set(id,{id,country,edited:clean,score:score+bonus});
          }
          if(candidates.size)break;
        }
        const items=[...candidates.values()].sort((a,b)=>b.score-a.score).slice(0,3);
        saved={items,until:Date.now()+(items.length?1800000:120000)};
        appleCache.set(tag,saved);
        if(appleCache.size>72)appleCache.delete(appleCache.keys().next().value);
      }
      ctx.candidates=saved.items;
      const hit=ctx.candidates[0];
      if(hit)ctx.info.url='https://music.apple.com/'+hit.country+'/song/'+hit.id;
      return hit?.id;
    }
    const adapters={
      async pax(t,ctx){
        await appleSong(t,ctx);
        let best=[],choice;
        for(const item of ctx.candidates){
          let data;
          try{data=await web('https://lyrics.paxsenix.org/apple-music/lyrics?id='+item.id,ctx);}
          catch(err){if(!best.length)throw err;break;}
          if(!data)continue;
          const duration=data.metadata?.duration;
          if(t.duration&&number(duration)&&duration>0&&Math.abs((duration>10000?duration/1000:duration)-t.duration)>5)continue;
          let rows=normalize(parseTTML(data.ttmlContent||data.ttml),t);
          if(!rows.length)rows=normalize(parsedLrc(data.elrc||data.lrc),t);
          if(!rows.length)rows=normalize(plain(data.plain),t);
          if(!rows.length)continue;
          const info={edited:item.edited,masked:masked(rows),url:'https://music.apple.com/'+item.country+'/song/'+item.id};
          if(!choice||rank(rows,info,ctx.prefer)>rank(best,choice,ctx.prefer)){best=rows;choice=info;}
          if(grade(best)===3&&(!ctx.prefer||!(choice.masked||choice.edited)))break;
        }
        if(choice)Object.assign(ctx.info,choice);
        return best;
      },
      async plus(t,ctx){
        const simple=cleanTitle(t.title)||t.title;
        const variants=[[t.title,t.artist,t.album],[simple,lead(t.artist),'']];
        const seen=new Set();
        let best=[],choice;
        for(const [name,artist,album] of variants){
          const query='?title='+encode(name)+'&artist='+encode(artist)+(album?'&album='+encode(album):'')+
            (t.duration?'&duration='+t.duration:'')+'&source=apple';
          if(seen.has(query))continue;
          seen.add(query);
          let data;
          try{data=await web('https://lyricsplus.binimum.org/v1/ttml/get'+query,ctx);}
          catch(err){if(!best.length)throw err;break;}
          const meta=data?.processingTime?.selectedSongMetadata;
          if(meta?.title&&meta?.artist&&match(t,{...meta,duration:meta.duration>10000?meta.duration/1000:meta.duration})<0)continue;
          const rows=normalize(parseTTML(data?.ttml),t);
          if(!rows.length)continue;
          const via=trim(meta?.source||data?.processingTime?.winnerSource);
          const info={via:via.slice(0,32),masked:masked(rows),edited:edited(meta?.title||'')};
          if(!choice||rank(rows,info,ctx.prefer)>rank(best,choice,ctx.prefer)){best=rows;choice=info;}
          if(grade(best)===3&&(!ctx.prefer||!(choice.masked||choice.edited)))break;
        }
        if(choice)Object.assign(ctx.info,choice);
        return best;
      },
      async netease(t,ctx){
        // Some browser builds enforce CORS. In that case use the paired loopback
        // connector only. No account data or metadata is sent through a relay.
        async function request(path,songId){
          if(ctx.connectorNet)return local(songId?'netease-song':'netease',ctx.code,ctx.signal,{...t,songId});
          if(netBlocked&&!ctx.force)throw Error('connector');
          try{
            const result=await web('https://music.163.com/api/'+path,ctx);
            netBlocked=false;
            return result;
          }catch(e){
            if(!ctx.signal.aborted&&e.name==='TypeError'){netBlocked=true;throw Error('connector');}
            throw e;
          }
        }
        const search=await request('cloudsearch/pc?s='+encode(t.artist+' '+t.title)+'&type=1&limit=12&offset=0');
        if(search&&search.code!==200)throw Error('error');
        const songs=search?.result?.songs;
        if(!Array.isArray(songs))return [];
        let id=0,best=-1;
        for(const row of songs.slice(0,12)){
          if(!Number.isSafeInteger(row?.id)||row.id<=0||!Array.isArray(row.ar))continue;
          const score=match(t,{title:row.name,artist:row.ar.map(a=>a?.name).join(', '),duration:row.dt/1000,album:row.al?.name});
          if(score>best){best=score;id=row.id;}
        }
        if(!id)return [];
        const data=await request('song/lyric/v1?id='+id+'&lv=-1&kv=-1&tv=-1&yv=-1&rv=-1',id);
        if(data&&data.code!==200)throw Error('error');
        if(data?.nolyric)return [];
        const yrc=normalize(parseYRC(data?.yrc?.lyric),t);
        if(grade(yrc)===3){ctx.info.via='YRC';return yrc;}
        const timed=normalize(parsedLrc(data?.lrc?.lyric),t);
        return timed.length?timed:yrc;
      },
      async unison(t,ctx){
        const api='https://unison.betterlyrics.org/lyrics?';
        let data=await web(api+'song='+encode(t.title)+'&artist='+encode(t.artist)+(t.duration?'&duration='+t.duration:''),ctx);
        const spotify=/^spotify:track:([a-zA-Z0-9]{22})$/.exec(t.uri)?.[1];
        if(!data?.data&&spotify)data=await web(api+'spotify='+spotify,ctx);
        const row=data?.data,user=row?.submitter;
        if(!data?.success||row?.hidden||match(t,{title:row?.song,artist:row?.artist})<0)return [];
        if(!/^[\w-]{11}$/.test(row.videoId)||!trim(user?.displayName)||!trim(user?.keyId))return [];
        ctx.info.credit={id:row.videoId,name:user.displayName.slice(0,100),curator:user.keyId};
        const decoded=row.format==='ttml'?parseTTML(row.lyrics):row.format==='lrc'?parsedLrc(row.lyrics):
          row.format==='plain'?plain(row.lyrics):[];
        return normalize(decoded,t);
      },
      async apple(t,ctx){
        // Apple supplies catalog IDs. Only the community database supplies the TTML.
        const spotifyId=/^spotify:track:([a-zA-Z0-9]{22})$/.exec(t.uri)?.[1];
        let appleId,catalogError;
        try{appleId=await appleSong(t,ctx);}
        catch(err){if(ctx.signal.aborted)throw err;catalogError=err;}
        for(const [field,id] of [['appleMusicId',appleId],['spotifyId',spotifyId]]){
          if(!id)continue;
          const row=(await web('https://api.amll.dev/v1/lyrics/get?'+field+'='+id,ctx))?.data;
          if(!Array.isArray(row?.[field+'s'])||!row[field+'s'].includes(id))continue;
          const rows=normalize(parseTTML(row.lyrics),t);
          if(!rows.length)continue;
          ctx.info.via=field==='appleMusicId'?'Apple Music':'Spotify';
          return rows;
        }
        if(catalogError)throw catalogError;
        return [];
      },
      async musixmatch(t,ctx){
        const row=await local('musixmatch',ctx.code,ctx.signal,t);
        if(match(t,row)<0||(!trim(row?.text)&&!Array.isArray(row?.rich)))return [];
        const url=safeLink(row.url,['www.musixmatch.com','musixmatch.com']);
        const pixel=safeLink(row.pixel,['tracking.musixmatch.com']);
        if(!url||!pixel||!trim(row.copyright)||row.restricted||row.copyright.length>3000)throw Error('restricted');
        Object.assign(ctx.info,{url,pixel,rights:row.copyright});
        if(row.rich){ctx.info.via='RichSync';return normalize(parseRichSync(row.rich),t);}
        return normalize(row.synced?parsedLrc(row.text):plain(row.text),t);
      },
      async genius(t,ctx){
        const data=await local('genius',ctx.code,ctx.signal,t);
        let best=-1;
        for(const row of (Array.isArray(data?.songs)?data.songs:[]).slice(0,12)){
          const score=match(t,row),url=safeLink(row?.url,['genius.com','www.genius.com']);
          if(url&&score>best){best=score;ctx.info.url=url;}
        }
        // Song metadata is never a lyrics result or a reason to suppress fallback.
        return [];
      },
      async spotify(t,ctx){
        const id=/^spotify:track:([a-zA-Z0-9]{22})$/.exec(t.uri)?.[1];
        if(!id)return [];
        const reply=await io.spotify('https://spclient.wg.spotify.com/color-lyrics/v2/track/'+id+'?format=json&vocalRemoval=false&market=from_token');
        if(reply?.error&&Number(reply.error.status)!==404)throw Error('Spotify unavailable');
        const data=reply?.lyrics;
        if(!Array.isArray(data?.lines))return [];
        if(/musixmatch/i.test(data.provider||data.providerDisplayName||''))ctx.info.via='Musixmatch';
        return normalize(data.lines.slice(0,3000).map(line=>({
          text:line?.words,time:!data.syncType||data.syncType==='UNSYNCED'||line?.startTimeMs==null?null:Number(line.startTimeMs),words:[]
        })),t);
      },
      async lrclib(t,ctx){
        const api='https://lrclib.net/api/',headers={'X-User-Agent':client};
        const query=(song,artist)=>'track_name='+encode(song)+'&artist_name='+encode(artist);
        let best=[],strength=-1;
        function consider(row){
          const score=match(t,row);
          if(score<0)return;
          const lines=libLines(row,t);
          const rank=grade(lines)*20+score;
          if(lines.length&&rank>strength){strength=rank;best=lines;}
        }
        if(t.album&&t.duration){
          const exact=await web(api+'get?'+query(t.title,t.artist)+'&album_name='+encode(t.album)+'&duration='+Math.round(t.duration),ctx,headers);
          consider(exact);
          if(grade(best)>=2||exact?.instrumental)return best;
        }
        const base=trim(t.title.replace(/\s*[\[(](?:feat\.?|ft\.?|featuring|with)\s+[^\])]*[\])]/ig,''))||t.title;
        try{
          const results=await web(api+'search?'+query(base,t.artist),ctx,headers);
          if(Array.isArray(results))for(const row of results.slice(0,25))consider(row);
        }catch(error){if(!best.length)throw error;}
        return best;
      },
      async red(t,ctx){
        if(!ctx.email)return [];
        const headers={'X-Client-ID':client.slice(0,-1)+'; '+ctx.email+')'};
        const data=await web('https://lrc.red/search.json?q='+encode(t.title+' '+t.artist),ctx,headers);
        if(!Array.isArray(data?.hits))return [];
        const best=data.hits.slice(0,40).map(row=>({row,score:match(t,row)}))
          .filter(x=>x.score>=0&&/^[A-Z0-9]{12}$/i.test(x.row.isrc)).sort((a,b)=>b.score-a.score)[0]?.row;
        if(!best)return [];
        const file=await web('https://lrc.red/s/'+best.isrc+'.lrc',ctx,headers,true);
        return normalize(parsedLrc(file),t);
      },
      async ovh(t,ctx){
        if([t.artist,t.title].some(v=>/^\.+$/.test(v)))return [];
        const result=await web('https://api.lyrics.ovh/v1/'+encode(t.artist)+'/'+encode(t.title),ctx);
        const s=trim(result?.lyrics).replace(/^Paroles de la chanson [^\r\n]*\r?\n/i,'');
        return normalize(plain(s),t);
      }
    };
    // Results exist only in this Spotify session. Aborted searches never update
    // the UI, even if the native Spotify client ignores cancellation.
    const trackKey=(track,key,config)=>JSON.stringify([track.uri,track.title,track.artist,track.album,track.duration,key,!!config.preferOriginal]);
    function warm(track,config){
      return orderedKeys(config.order).some(key=>{
        const hit=config[key]&&cache.get(trackKey(track,key,config));
        return !!hit?.rows?.length&&hit.until>Date.now();
      });
    }
    function start(track,config,emit,force=false){
      const pending=new Set(),answers={},states={},details={};
      let cancelled=false;
      const available=key=>config[key]&&(key!=='red'||config.email)&&(!['musixmatch','genius'].includes(key)||config.code);
      const cacheKey=key=>trackKey(track,key,config);
      let preview=null,earlyTimer=0,earlySpotify=null,finished=false;
      const passed=(rows,info)=>grade(rows)>=target&&(!config.preferOriginal||!(info?.masked||info?.edited));
      function publish(){
        if(cancelled)return;
        // A warm preview never changes the search order, target grade or manual selection.
        if(preview&&!finished&&!answers[preview[0]]&&
           !Object.entries(answers).some(([k,a])=>a?.length&&(passed(a,details[k])||rank(a,details[k],config.preferOriginal)>=rank(preview[1].rows,preview[1].info,config.preferOriginal)))){
          const [k,v]=preview;
          emit({...states},{...answers,[k]:v.rows},{...details,[k]:v.info});
        }else emit({...states},{...answers},{...details});
      }
      async function run(key,manual=false,provisional=false){
        if(cancelled)return;
        const mark=cacheKey(key);
        const prev=cache.get(mark);
        if(!force&&!manual&&prev&&prev.until>Date.now()){
          answers[key]=prev.rows;details[key]=prev.info;states[key]=prev.rows.length?'ready':'empty';publish();return;
        }
        if((cooldown.get(key)||0)>Date.now()){states[key]='limited';publish();return;}
        const controller=new AbortController();
        pending.add(controller);
        let timer;
        const deadline=new Promise((_,reject)=>{
          controller.signal.addEventListener('abort',()=>reject(Error('Cancelled')),{once:true});
          timer=setTimeout(()=>controller.abort(),io.timeout||({apple:9000,pax:9000,plus:7500,musixmatch:17500,netease:9500}[key]||6400));
        });
        const info={};
        try{
          const result=await Promise.race([adapters[key](track,{key,signal:controller.signal,email:config.email,code:config.code,prefer:config.preferOriginal,
            connectorNet:config.connectorNet,force:force||manual,info}),deadline]);
          if(cancelled||finished&&!manual&&key==='spotify')return;
          info.masked=masked(result);
          if(provisional){
            if(result.length)preview=[key,{rows:result,info}];
          }else{
            answers[key]=result;details[key]=info;
            states[key]=result.length?'ready':'empty';
          }
          cache.delete(mark);
          if(key!=='musixmatch')cache.set(mark,{rows:result,info,until:Date.now()+(result.length?1800000:120000)});
          while(cache.size>72)cache.delete(cache.keys().next().value);
        }catch(err){
          if(cancelled||finished&&!manual&&key==='spotify')return;
          if((key==='apple'||key==='pax')&&info.url)details[key]=info;
          states[key]=(cooldown.get(key)||0)>Date.now()||err.message==='Rate limited'?'limited':
            ['auth','restricted','connector'].includes(err.message)?err.message:'error';
        }finally{
          clearTimeout(timer);pending.delete(controller);
        }
        publish();
      }
      const queue=orderedKeys(config.order).filter(available);
      const target=({word:3,line:2,any:1})[config.mode]||3;
      if(force)appleCache.delete(JSON.stringify([track.uri,track.title,track.artist,track.album,track.duration,!!config.preferOriginal]));
      for(const key of queue)states[key]='queued';
      if(config.fastStart&&!force){
        for(const key of queue){
          const hit=cache.get(cacheKey(key));
          if(!hit||hit.until<=Date.now()||!hit.rows.length)continue;
          if(!preview||rank(hit.rows,hit.info,config.preferOriginal)>rank(preview[1].rows,preview[1].info,config.preferOriginal))preview=[key,hit];
          if(passed(hit.rows,hit.info))break;
        }
        // Only race the native client, once, and only if the chosen source is slow.
        if(!preview&&queue.indexOf('spotify')>0)earlyTimer=setTimeout(()=>{
          if(cancelled||finished||states.spotify!=='queued'||Object.values(answers).some(a=>a?.length))return;
          states.spotify='loading';
          earlySpotify=run('spotify',false,true);
        },300);
      }
      if(available('genius')){states.genius='loading';run('genius');}
      async function search(){
        for(const key of queue){
          if(cancelled)return;
          if(key==='spotify'&&earlySpotify){
            await earlySpotify;
            if(cancelled)return;
            if(states.spotify==='loading'){
              const hit=cache.get(cacheKey(key));
              answers.spotify=hit?.rows||[];
              details.spotify=hit?.info||{};
              states.spotify=answers.spotify.length?'ready':'empty';
              publish();
            }
          }else{
            states[key]='loading';publish();
            await run(key);
          }
          if(cancelled)return;
          if(passed(answers[key]||[],details[key]))break;
        }
        finished=true;clearTimeout(earlyTimer);
        if(earlySpotify&&states.spotify==='loading')states.spotify='standby';
        for(const key of queue)if(states[key]==='queued')states[key]='standby';
        publish();
      }
      search();
      const cancel=()=>{cancelled=true;clearTimeout(earlyTimer);for(const c of pending)c.abort();pending.clear();};
      cancel.pick=async key=>{
        if(cancelled||!queue.includes(key)||queue.some(k=>['loading','queued'].includes(states[k])))return;
        states[key]='loading';publish();
        await run(key,true);
      };
      return cancel;
    }
    return {start,warm,grade,rank,connect:(code,signal)=>local('status',code,signal),clear:()=>{cache.clear();appleCache.clear();}};
  }
  function init(transfer=null) {
    // An older manual installation can start before the Marketplace script.
    // Its own disposer removes playback handlers, buttons and the old shadow root.
    const previous=window[id];
    if(previous){
      if(typeof previous!=='function')return;
      const order=versionOrder(drpVersion,previous.drpVersion??'0.0.0');
      const preferMarket=order===0&&!windowsDownloads&&previous.distribution==='windows';
      if(!(order>0||preferMarket))return;
    }
    const S=window.Spicetify;
    const player=()=>window.Spicetify?.Player;
    if (!document.body || !player()?.getProgress || !S.Playbar?.Button || !S.Platform?.History) {
      if(transfer)throw Error('Spotify is not ready');
      setTimeout(init,500); return;
    }
    if(previous){
      // The playbar is already live even if the optional sidebar has never mounted.
      // Its registered disposer owns the detached card as well.
      previous();
      if(window[id])return;
    }
    const read=(fn, fallback=null)=>{try {return fn() ?? fallback;} catch {return fallback;}};
    const info=message=>S.showNotification?.(message);
    // Spicetify can replace Player during bootstrap. Its controls read live state
    // even when a previously captured Player.data has never received an item.
    function current(){
      const p=player();
      const state=read(()=>p?.origin?._state?.item) || read(()=>window.Spicetify?.Platform?.PlayerAPI?._state?.item);
      if(state?.uri)return state;
      return read(()=>p?.data?.item);
    }
    function trackInfo(){
      const item=current();
      const data=read(()=>player()?.data?.item);
      if(!item?.uri||!data||data===item||data.uri!==item.uri)return item;
      return {...data,...item,metadata:{...data.metadata,...item.metadata}};
    }
    const host=document.createElement('div');
    host.id=id;
    const root=host.attachShadow({mode:'open'});
    const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 5h18M3 10h9M3 15h6M18 17V9l3 1"/><ellipse cx="15.5" cy="18" rx="2.5" ry="2"/></svg>';
    const heartIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.7 3.8 12.8C-1 7.9 5.3.2 11 5.3l1 1 1-1C18.7.2 25 7.9 20.2 12.8Z"/></svg>';
    const skipShape='M15.8 14V8.1q0-2.6-2.3-1.1L2 14.6q-2.1 1.4 0 2.8L13.5 25q2.3 1.5 2.3-1.1V18l10.9 7q2.5 1.6 2.5-1.1V8.1q0-2.7-2.5-1.1Z';
    const playShape='M6.5 5.4q0-3.1 2.9-1.5L28 14.3q2.8 1.7 0 3.4L9.4 28.1q-2.9 1.6-2.9-1.5Z';
    const pauseShape='M6 5q0-2 2-2h4q2 0 2 2v22q0 2-2 2H8q-2 0-2-2ZM18 5q0-2 2-2h4q2 0 2 2v22q0 2-2 2h-4q-2 0-2-2Z';
    // Static labels and illustrations only. Track data goes through textContent or value.
    const themes={
      album:['Обложка','#6355cc','#122740','#ffffff'], neon:['Неон','#d926a2','#230849','#ffd6fa'],
      minimal:['Графит','#555866','#080910','#ffffff'], ocean:['Океан','#2094b9','#051d48','#d0f9ff'],
      sunset:['Закат','#f88654','#591340','#ffebda'], night:['Полночь','#607dec','#081338','#e7efff'],
      forest:['Лес','#4ea78d','#09221d','#ddfff3'], gold:['Янтарь','#d69838','#30170b','#fff0bf'],
      violet:['Сирень','#9b6ce9','#261646','#f4e3ff'], rose:['Розовый','#f27f98','#521733','#ffe7ee'],
      rain:['Дождь','#79a4d5','#111827','#e7f2ff'], black:['Чёрный','#212126','#030303','#fff']
    };
    const faces={wide:['Wide','"DRP Wide",var(--title)'],spotify:['Spotify','var(--title)'],system:['Системный','system-ui,sans-serif'],
      serif:['С засечками','Georgia,serif'],mono:['Моно','Consolas,monospace'],narrow:['Узкий','"Arial Narrow",Arial,sans-serif']};
    const weights={500:['Средний'],700:['Жирный'],800:['Heavy'],900:['Black']};
    const aligns={left:['Слева','0%'],center:['По центру','50%'],right:['Справа','100%']};
    const preset=(name,detail,ms,lag,decorate,ease='cubic-bezier(.22,1,.36,1)')=>({name,detail,ms,lag,decorate,ease});
    const zoom=factor=>(a,b)=>{a.scale=String(factor);b.scale='1';};
    const drift=(a,b,s,d,unit)=>{a.translate=(36*unit)+'px '+s+'px';};
    const tilt=(a,b)=>{a.rotate='x -24deg';b.rotate='x 0deg';};
    const motionsByName={
      flow:preset('Flow','Волна',1050,36,null,'cubic-bezier(.28,1.1,.42,1)'),
      slide:preset('Slide','Скольжение',710,0),
      scale:preset('Scale','Приближение',860,15,zoom(.86)),
      fade:preset('Fade','Растворение',490,0,(a,b,s,d,unit)=>{a.translate='0px '+(Math.sign(s)*10*unit)+'px';a.opacity=0;}),
      cinema:preset('Cinematic','Мягкий фокус',1100,0,(a,b)=>{zoom(1.055)(a,b);a.filter='blur(5px)';}),
      spring:preset('Spring','Пружина',940,24,null,'cubic-bezier(.28,1.43,.42,1)'),
      wheel:preset('Wheel','Барабан',920,27,(a,b,s,d,u)=>{
        a.transform='perspective(650px) rotateX('+((s>0?1:-1)*Math.min(68,42*u))+'deg)';
        b.transform='perspective(650px) rotateX(0deg)';a.opacity=.22;
      }),
      zoom:preset('Zoom','Пролёт',780,0,(a,b,s,d,u)=>{
        zoom(1.34)(a,b);a.translate='0px '+s*.36+'px';a.opacity=0;
      }),
      depth:preset('Depth','Параллакс',1030,48,(a,b,s,d,u)=>{
        const depth=Math.min(4,Math.abs(d));
        zoom(.91-depth*.065)(a,b);a.translate='0px '+s*(.55+depth*.26)+'px';a.opacity=.32;
      }),
      swipe:preset('Swipe','Сдвиг вбок',700,24,drift),
      flip:preset('Flip','Поворот',810,32,tilt),
      cascade:preset('Cascade','Каскад',900,88,(a,b,s,d,unit)=>{a.translate=(Math.max(0,d)*12*unit)+'px '+s+'px';zoom(.94)(a,b);})
    };
    // Keep the preview, full player and compact card on the same timeline.
    function lineTransition(preset,speed,shift,dist,unit){
      const power=look.motionPower/100;
      const first={translate:'0px '+shift+'px'}, last={translate:'0px 0px'};
      preset.decorate?.(first,last,shift,dist,unit*power);
      if(power!==1){
        if(first.scale)first.scale=String(1+(Number(first.scale)-1)*power);
        if(first.rotate)first.rotate='x '+(-24*power)+'deg';
        if(first.filter)first.filter='blur('+(5*power)+'px)';
        if(preset!==motionsByName.fade&&!first.scale&&!first.rotate){
          first.translate=first.translate.split(' ')[0]+' '+(shift*power)+'px';
        }
      }
      const timing={duration:preset.ms*100/speed,easing:preset.ease,
        delay:Math.min(4,Math.max(0,dist))*preset.lag*look.stagger/speed,fill:'backwards'};
      return [[first,last],timing];
    }
    const motionDemo='<div class="motion-demo"><div class="demo-lines" aria-hidden="true">'+
      '<span>Дальний свет</span><strong>В ритме города</strong><span>За окном</span></div>'+
      '<button type="button" class="demo-play" aria-label="Повторить анимацию" title="Повторить анимацию">'+
      '<svg viewBox="0 0 24 24"><path d="M3 5v6h6M3.3 11a9 9 0 1 1 2.2 7"/></svg></button></div>'+
      '<p class="motion-status" role="status"></p>';
    const defaults={theme:'album',cardTheme:'lilac',customColor:'#6573dd',stage:'cinema',buttons:'disc',progress:'dot',showStop:true,screenMotion:true,face:'wide',align:'left',motion:'flow',wordMotion:'fill',lineMotion:true,lineGlow:true,lineGlowPower:100,autoPlain:false,wordPower:100,wordSpeed:100,wordEdge:100,glow:true,blur:true,sweep:true,lift:true,breathe:true,calm:false,backdrop:true,size:104,weight:800,space:.55};
    const cardThemes={lilac:['Лаванда','#8478c1','#191724'],...themes,custom:['Свой цвет','#6573dd','#101223']};
    const layouts={service:['Как в сервисе'],cinema:['Кинотеатр'],side:['У обложки'],focus:['Только текст']};
    const buttonDesigns={disc:['Круг'],glass:['Стекло'],classic:['Классика'],outline:['Контур'],color:['Акцент'],square:['Квадрат']};
    const trackDesigns={dot:['Точка'],line:['Линия'],steps:['Штрихи'],beam:['Сияние'],wave:['Волна'],tape:['Кассета']};
    const palettes=()=>'<div class="swatches">'+Object.entries(cardThemes).map(([v,[name,color,base]])=>
      '<button type="button" data-choice="cardTheme" data-value="'+v+'" aria-label="'+name+'" title="'+name+'" style="--sample:'+color+';--base:'+base+'"></button>').join('')+
      '</div><label class="custom-color">Свой цвет<input type="color" class="color-picker" aria-label="Свой цвет карточки"></label>';
    const skipSingle='M5 5h3v22H5zM27 5.5q0-2-2-.8L10 14.6q-2 1.4 0 2.8l15 9.9q2 1.2 2-.8Z';
    function buttonSample(value){
      const icon=(path,reverse=false)=>'<svg viewBox="0 0 32 32" aria-hidden="true"><path '+(reverse?'transform="translate(32 0) scale(-1 1)" ':'')+'d="'+path+'"/></svg>';
      const shape=['classic','glass'].includes(value)?skipShape:skipSingle;
      return '<span class="button-sample">'+icon(shape)+'<i>'+icon(playShape)+'</i>'+icon(shape,true)+'</span>';
    }
    const ranges={wordPower:[10,160,1,' %'],wordSpeed:[50,200,1,' %'],wordEdge:[0,180,1,' %'],lineGlowPower:[0,200,1,' %'],size:[26,128,1,' px'],space:[0,1.5,.05,' em'],offset:[-5000,5000,50,' мс']};
    const choices={face:faces,theme:themes,weight:weights,align:aligns,motion:motionsByName,stage:layouts,buttons:buttonDesigns,progress:trackDesigns,cardTheme:cardThemes};
    const glyph=d=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+d+'"/></svg>';
    const providers={pax:'Apple Music',plus:'Apple Music (LyricsPlus)',musixmatch:'Musixmatch',spotify:'Spotify',
      netease:'NetEase',lrclib:'LRCLIB',unison:'Unison',apple:'AMLL',red:'lrc.red',ovh:'lyrics.ovh'};
    const sourceHints={pax:'Paxsenix · слоги, бэк-вокал и дуэты',plus:'YouLy+ · разметка TTML',musixmatch:'RichSync, строки или текст',
      spotify:'Встроенные тексты Spotify',netease:'NetEase Cloud Music · YRC и LRC',lrclib:'Текст, строки и слова из Lyricsfile',
      unison:'Разметка сообщества · TTML',apple:'По ID Apple Music и Spotify',red:'Синхронизация по словам',ovh:'Обычный текст без таймкодов'};
    const tabs={
      gallery:['Галерея','Галерея','Твои профили оформления','M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'],
      colors:['Цвета','Цвета','Текст, подсветка, фон и кнопки','M12 2C9 7 4 11 4 15a8 8 0 0 0 16 0c0-4-5-8-8-13ZM8 15q0 3 3 4'],
      sources:['Источники','Источники','Доступные версии текста','M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0M4 6v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0'],
      text:['Текст','Текст песни','Правки для текущего трека','M3 5h17M3 10h10M3 15h6M12 17l7-7 3 3-7 7-4 1Z'],
      look:['Стиль','Оформление','Тема, шрифт и расположение строк','M12 3a9 9 0 1 0 0 18c5 0-2-6 4-6 7 0 7-12-4-12ZM7 11h.2M10 7.5h.2M15 7.5h.2M18 11h.2'],
      motion:['Движение','Движение','Прокрутка строк и подсветка слов','M2 14q4-8 9 0t10 0M3 8q4-7 9 0t9-1'],
      player:['Плеер','Плеер','Кнопки, перемотка, обложка и синхронизация','M3 6h4m4 0h10M3 18h10m4 0h4M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0']
    };
    const group=(label,content,keywords='')=>'<div class="setting" data-find="'+keywords+'"><h3>'+label+'</h3><div class="sheet">'+content+'</div></div>';
    // Static diagrams use lines for the scroller and separate syllables for a word.
    const wordEffects={
      fill:{name:'Fill',detail:'Заливка'},
      glow:{name:'Glow',detail:'Свечение'},
      pop:{name:'Pop',detail:'Импульс'},
      rise:{name:'Rise',detail:'Подъём'},
      letters:{name:'Letters',detail:'Волна букв'},
      karaoke:{name:'Karaoke',detail:'Цвет акцента'},
      focus:{name:'Focus',detail:'Резкость'},
      bounce:{name:'Bounce',detail:'Отскок'},
      neon:{name:'Neon',detail:'Неон'},
      typewriter:{name:'Typewriter',detail:'Печать'},
      shimmer:{name:'Shimmer',detail:'Блик'},
      reveal:{name:'Reveal',detail:'Из-за маски'},
      glitch:{name:'Glitch',detail:'Сдвиг цвета'},
      wave:{name:'Wave',detail:'Волна слов'},
      ink:{name:'Ink',detail:'Чернила'},
      stretch:{name:'Stretch',detail:'Растяжение'},
      echo:{name:'Echo',detail:'Эхо'}
    };
    function diagram(type,key){
      const block=(x,y,w,h=4,a=1)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+h/2+'" opacity="'+a+'"/>';
      const stroke=(d,a=1)=>'<path d="'+d+'" opacity="'+a+'"/>';
      const dot=(x,y,r,a=1)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" opacity="'+a+'"/>';
      const line=(y,w,a=1,h=4,x=32)=>block(x-w/2,y-h/2,w,h,a);
      const stack=(w,h)=>line(7,28,.32)+line(17,w,1,h)+line(27,25,.32);
      const sides=block(5,14,13,7,.38)+block(46,14,13,7,.3);
      const focus=block(21,13,22,9);
      const light=dot(32,17,15,.09)+dot(32,17,11,.16)+dot(32,17,8,.21);
      const arrow=stroke('M18 28H46M21 25l-3 3 3 3M43 25l3 3-3 3',.64);
      const drawings={
        flow:()=>line(4,20,.25,3,29)+line(10,31,.54,3,33)+line(17,44,1,6,35)+line(24,30,.54,3,32)+line(30,18,.25,3,27),
        slide:()=>line(8,30,.38,4,25)+line(17,40,1,5,25)+line(26,30,.38,4,25)+stroke('M54 26V8m-4 4 4-4 4 4'),
        scale:()=>stack(42,8)+stroke('M10 6H5v5M54 6h5v5M10 28H5v-5M54 28h5v-5',.7),
        fade:()=>line(5,24,.13,3)+line(11,30,.35,3)+line(18,42,1,5)+line(25,30,.35,3)+line(31,24,.13,3),
        cinema:()=>line(17,46,.13,15)+line(17,46,.22,10)+line(17,40,1,6)+stroke('M6 4H58M6 30H58',.5),
        spring:()=>line(6,27,.35)+line(14,42,1,6)+stroke('M32 19l-9 3 18 3-9 3v2M19 31H45',.68),
        wheel:()=>stroke('M17 7Q32 0 47 7M17 27Q32 34 47 27',.54)+line(10,32,.43,3)+line(17,44,1,6)+line(24,32,.43,3),
        swipe:()=>block(3,14,9,6,.35)+block(16,14,31,6)+block(51,14,10,6,.35)+stroke('M27 27H49m-4-4 4 4-4 4'),
        zoom:()=>line(17,56,.19,21)+line(17,43,.32,13)+line(17,32,1,6)+stroke('M13 8 8 3m43 5 5-5M13 26l-5 5m43-5 5 5',.7),
        flip:()=>'<path class="plane" d="M13 5H51L46 15H18Z" opacity=".4"/>'+line(18,40,1,4)+stroke('M18 22 13 29H51L46 22',.48),
        depth:()=>line(5,16,.21,3)+line(10,26,.42,3)+line(17,48,1,6)+line(24,30,.48,3)+line(30,20,.26,3),
        cascade:()=>[0,1,2,3].map(i=>line(5+i*8,29,1-i*.19,4,19+i*8)).join(''),
        fill:()=>sides+block(21,13,22,9,.24)+block(21,13,13,9)+stroke('M34 11V24',.65),
        glow:()=>light+sides+focus+stroke('M43 3v6m-3-3h6',.82),
        pop:()=>sides+block(20,10,24,14)+stroke('M32 2v4M17 6l3 3M47 6l-3 3M32 28v3',.77),
        rise:()=>block(5,20,13,7,.36)+block(22,14,17,7)+block(43,8,14,7,.6)+stroke('M29 29v-5m-3 3 3-3 3 3'),
        letters:()=>[0,1,2,3,4,5].map(i=>block(9+8*i,[17,12,6,10,16,19][i],6,10,[.45,.75,1,.8,.55,.3][i])).join(''),
        karaoke:()=>block(5,13,54,9,.25)+block(5,13,32,9)+stroke('M37 8V27'),
        focus:()=>block(6,14,13,7)+block(24,14,14,7,.55)+[18,14,9].map(h=>block(42,17-h/2,18,h,.12)).join(''),
        bounce:()=>sides+block(22,4,20,8)+stroke('M12 24Q22 12 32 25Q42 12 52 24M26 30H38',.55),
        neon:()=>sides+block(19,9,26,17,.13)+stroke('M26 12H38a5 5 0 0 1 0 10H26a5 5 0 0 1 0-10Z'),
        typewriter:()=>[0,1,2,3,4,5].map(i=>block(6+i*9,12,6,11,i<3?1:.24)).join('')+stroke('M31.5 8v19'),
        shimmer:()=>block(6,14,52,7,.5)+stroke('M32 4Q33 16 42 17Q33 18 32 30Q31 18 22 17Q31 16 32 4Z')+dot(32,17,3),
        reveal:()=>sides+line(11,19,1,7)+line(18,25,.7,2)+line(23,19,.25,4),
        glitch:()=>sides+block(20,10,20,6,.66)+block(25,16,20,4)+block(18,20,20,4,.5)+stroke('M44 11h5M14 23h3'),
        wave:()=>block(5,14,13,7,.56)+block(23,7,17,7)+block(46,15,13,7,.44)+stroke('M5 27Q13 20 24 26T43 26T58 27',.78),
        ink:()=>sides+dot(31,17,12,.14)+dot(28,16,7,.78)+dot(35,19,6)+dot(42,10,2,.75)+dot(21,24,2,.5),
        stretch:()=>block(4,12,8,7,.28)+block(15,11,34,9)+block(52,12,8,7,.28)+arrow,
        echo:()=>block(29,13,29,9,.18)+block(20,13,29,9,.36)+block(8,13,29,9)
      };
      return '<svg class="effect-glyph" aria-hidden="true" viewBox="0 0 64 34">'+drawings[key]()+'</svg>';
    }
    const motionSwitch='<div class="motion-switch" role="group" aria-label="Что настроить">'+
      '<button data-mode-tab="lines" aria-pressed="true">'+glyph('M5 5h14M2 12h20M6 19h12')+'<span>Строки<small></small></span></button>'+
      '<button data-mode-tab="words" aria-pressed="false">'+glyph('M2 16h4m4-8h4m4 8h4M9 18h6')+'<span>Слова<small></small></span></button></div>';
    const wordDemo='<div class="word-demo"><div class="sample-phrase" aria-hidden="true">'+
      ['В','ритме','города'].map(s=>'<span class="word" data-ink="'+s+'">'+s+'</span>').join(' ')+'</div>'+
      '<button class="word-replay" aria-label="Повторить эффект слов" title="Повторить эффект слов">'+
      glyph('M3 5v6h6M3.3 11a9 9 0 1 1 2.2 7')+'</button></div><p class="word-status" role="status"></p>';
    choices.wordMotion=wordEffects;
    const grid=k=>'<div class="choice-grid '+k+'">'+Object.entries(choices[k]).map(([value,o])=>{
      let sample='', name=o[0]||o.name;
      if(k==='buttons')sample=buttonSample(value);
      if(k==='stage')sample='<span class="layout-sample"><i></i><i></i></span>';
      if(k==='progress')sample='<span class="track-sample"></span>';
      if(k==='theme')sample='<span class="swatch" style="background:radial-gradient(ellipse at 18% 0%,'+o[1]+',transparent 90%),'+o[2]+';color:'+o[3]+'">Aa</span>';
      if(k==='face')sample='<span class="type-sample" style="font-family:'+o[1].replaceAll('"','&quot;')+'">Aa</span>';
      if(k==='motion'||k==='wordMotion')sample=diagram(k,value);
      return '<button data-choice="'+k+'" data-value="'+value+'" aria-pressed="false">'+sample+'<b>'+name+'</b>'+(o.detail?'<small>'+o.detail+'</small>':'')+'</button>';
    }).join('')+'</div>';
    function range(k,label){
      const [a,b,s]=ranges[k];
      return '<label class="meter"><span>'+label+'<output data-for="'+k+'"></output></span><input type="range" aria-label="'+label+'" data-range="'+k+'" min="'+a+'" max="'+b+'" step="'+s+'"></label>';
    }
    const toggle=(k,label)=>'<label class="setting-switch">'+label+'<input type="checkbox" role="switch" data-flag="'+k+'"></label>';
    const sourceRows=sourceOrder.map((k,i)=>{
      const name=providers[k],word=!['spotify','ovh'].includes(k);
      const arrow=(dir,title,path)=>'<button data-move="'+dir+'" title="'+title+'" aria-label="'+name+' · '+title+'">'+glyph(path)+'</button>';
      return '<div class="setting-switch source-option" data-source="'+k+'"><span class="rank">'+(i+1)+'</span>'+
        '<button data-pick="'+k+'" disabled><b>'+name+(word?' <em title="Возможна синхронизация по словам">WORD</em>':'')+'</b>'+
        '<small>'+sourceHints[k]+'</small><small data-state="'+k+'"></small></button><div class="order-actions">'+
        arrow('-1','Поднять','M6 15l6-6 6 6')+arrow('1','Опустить','M6 9l6 6 6-6')+'</div>'+
        '<input type="checkbox" role="switch" aria-label="'+name+'" data-enable="'+k+'"></div>';
    }).join('');
    // Static preview of the DRP player. No network resources or live players.
    function preview(key,g){
      const ink='#fff',accent=g.accent;
      const rect=(x,y,w,h,c=ink,r=0,o=1)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+c+'" rx="'+r+'" opacity="'+o+'"/>';
      const dot=(x,y,r,c=ink)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>';
      const grad=(name,a,b)=>'<linearGradient id="'+key+name+'" x2=".25" y2="1"><stop stop-color="'+a+'"/><stop offset="1" stop-color="'+b+'"/></linearGradient>';
      const image=(x,y,w,r=3)=>'<svg x="'+x+'" y="'+y+'" width="'+w+'" height="'+w+'" viewBox="0 0 80 80">'+
        rect(0,0,80,80,'url(#'+key+'sky)',r)+dot(48,37,6,'#fff2bb')+
        '<path fill="#404666" d="M0 46L22 30 44 49 69 36 80 42V72H0Z"/><path fill="#151b3e" d="M0 48L24 51 60 42 80 48V75Q80 80 75 80H5Q0 80 0 75Z"/>'+
        rect(42,53,14,1,'#ffb789')+rect(44,55,10,1,'#ec8e79')+'</svg>';
      const rail=(x,y,w,c=accent,h=3)=>rect(x,y,w,h,ink,1,.25)+rect(x,y,w*.42,h,c,1);
      const play=(x,y,c=ink,r=8,square=false)=>(square?rect(x-r,y-r,2*r,2*r,c,1):dot(x,y,r,c))+
        '<path fill="'+(c===ink||c==='#ffcc00'?'#111':'white')+'" d="M'+(x-2)+' '+(y-4)+'v8l6-4Z"/>';
      const keys=(x,y,c=ink)=>play(x,y,c)+[-1,1].map(v=>'<path fill="'+ink+'" d="M'+(x+v*22)+' '+(y-3)+'v6l'+(v*5)+'-3Z"/>').join('');
      const bars=(x,y,w,n,h,center=false,other=ink,on=ink)=>Array.from({length:n},(_,i)=>{
        const width=w*[.65,.95,.84,.7,.91,.55,.75][i%7],focus=i===Math.floor(n*.45);
        return rect(x+(center?(w-width)/2:0),y+i*2.15*h,width,h,focus?on:other,Math.min(h/2,2),focus?1:.39);
      }).join('');
      const title=(x,y,w)=>rect(x,y,w,5,ink,2)+rect(x,y+9,w*.6,3,ink,1,.6);
      const body=image(27,29,92,5)+title(27,128,75)+bars(145,32,164,6,8)+rail(107,150,106,ink,2)+keys(160,166);
      return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><defs>'+grad('bg',g.top,g.base)+grad('sky','#27437b','#ffb273')+'</defs>'+rect(0,0,320,180,'url(#'+key+'bg)')+body+'</svg>';
    }
    // Each gallery entry is a set of local presentation settings. No third-party player APIs.
    const controlNames={shuffle:'Перемешивание',prev:'Предыдущий трек',play:'Пауза',next:'Следующий трек',stop:'Стоп',repeat:'Повтор'};
    const baseOrder=Object.keys(controlNames);
    const controlOrderHTML='<div class="order-preview">'+baseOrder.map(k=>'<button data-control="'+k+'" title="'+controlNames[k]+'" aria-label="'+controlNames[k]+'"></button>').join('')+'</div>'+
      '<div class="move-control"><button class="order-left" aria-label="Передвинуть влево">←</button><span></span><button class="order-right" aria-label="Передвинуть вправо">→</button></div>'+
      '<p>Выбери кнопку и перемести стрелками.</p><button class="order-default subtle">Исходный порядок</button>';
    const paintLabels={
      activeColor:'Активная строка',wordColor:'Спетые слова',pendingColor:'Слова впереди',
      pastColor:'Прошедшие строки',futureColor:'Следующие строки',lineGlowColor:'Свет строки',wordGlowColor:'Свет слов',
      topColor:'Верх градиента',baseColor:'Низ градиента',accentColor:'Акцент плеера',
      controlColor:'Значки',barColor:'Перемотка',railColor:'Стекло панели',clockTint:'Время трека',titleColor:'Название трека',artistColor:'Исполнитель'
    };
    Object.assign(defaults,{
      ...Object.fromEntries(Object.keys(paintLabels).map(k=>[k,''])),
      skin:'drp',letterCase:'normal',highlight:'clean',artShape:'sleeve',rail:'bare',controlOrder:baseOrder.join(','),
      italic:false,tracking:0,leading:100,restScale:97,focus:40,pastOpacity:36,futureOpacity:36,
      wordSpace:0,textWidth:100,edgeFade:16,motionPower:100,stagger:100,
      railWidth:100,railGap:100,railPad:9,railRadius:18,railOpacity:13,railLift:0,clockScale:100,idleSeconds:2.5,
      speed:100,softness:100,glowPower:100,liftPower:100,wordOpacity:39,
      cardSize:18,cardHeight:214,cardRadius:14,cardFont:false,cardLens:true,
      artRadius:4,artScale:100,showArtist:true,showAlbum:true,showRepeat:false,showShuffle:true,sideTools:false,customPanel:null,
      showClock:true,showSound:true,barSize:100,shadeDepth:0,artBlur:100,saturation:100
    });
    const pct=(a,b)=>[a,b,1,' %'];
    Object.assign(ranges,{
      tracking:[-4,12,.5,' %'],leading:pct(85,165),focus:pct(22,72),restScale:pct(68,100),
      pastOpacity:pct(5,100),futureOpacity:pct(5,100),wordOpacity:pct(5,100),
      wordSpace:[-5,45,1,' %'],textWidth:pct(60,100),edgeFade:pct(0,22),motionPower:pct(30,180),stagger:pct(0,200),
      railWidth:pct(75,155),railGap:pct(10,180),railPad:[4,22,1,' px'],railRadius:[0,48,1,' px'],railOpacity:pct(1,85),
      railLift:[0,64,1,' px'],clockScale:pct(80,165),idleSeconds:[1,10,.5,' с'],
      speed:pct(45,220),softness:pct(0,250),glowPower:pct(0,200),liftPower:pct(0,220),
      cardSize:[12,32,1,' px'],cardHeight:[110,460,2,' px'],cardRadius:[0,36,1,' px'],
      artRadius:pct(0,30),artScale:pct(60,122),barSize:pct(50,160),
      shadeDepth:pct(0,80),artBlur:pct(0,160),saturation:pct(0,160)
    });
    Object.assign(choices,{
      letterCase:{normal:['Как в песне'],upper:['АБВ'],lower:['абв']},
      highlight:{clean:['Чистый'],stripe:['Черта'],plate:['Плашка'],under:['Линия']},
      artShape:{sleeve:['Альбом'],circle:['Круг'],vinyl:['Винил']},
      rail:{bare:['Без фона'],frost:['Стекло'],capsule:['Капсула']}
    });
    Object.assign(faces,{human:['Гуманист','"Trebuchet MS",sans-serif'],book:['Книга','Cambria,Georgia,serif'],
      soft:['Мягкий','"Segoe UI Variable Text","Segoe UI",sans-serif']});
    // Layout and personal colours are independent. Older profiles keep their original stage.
    const gallery={drp:{name:'DRP Lyrics',accent:'#b9b0ff',top:'#525090',base:'#10162a',settings:{}}};
    // Preserve validated layouts from existing installations and imported profiles.
    choices.skin=Object.fromEntries(['drp','cloud','yandex','spotify','apple','youtube','deezer','tidal','vk','amazon','winamp','bandcamp','qobuz'].map(k=>[k,true]));
    const videoThemes=new Set(['drp','yandex','spotify','apple','youtube','tidal','vk','winamp','bandcamp']);
    const videoMark='<svg class="video-mark" role="img" aria-label="Поддерживает видео" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M10 9 15.5 12 10 15Z" fill="currentColor" stroke="none"/></svg>';
    const galleryHTML='<div data-page="gallery">'+
      group('Профили плеера','<div class="design-grid">'+
        '<button type="button" class="theme-tile" data-design="drp" aria-pressed="false" style="--sample:#b9b0ff">'+
        '<span class="mini-scene" aria-hidden="true">'+preview('drp',gallery.drp)+'</span><b>DRP Lyrics'+videoMark+'</b></button>'+
        '<button class="new-profile" type="button" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16"/></svg>Создать свой профиль</button></div>'+
        '<p>Настрой текст, движение и панель. Сохрани их вместе под своим именем.</p>'+
        '<div class="profile-bar"><div class="profile-form" hidden><div class="profile-line">'+
        '<input class="profile-name" maxlength="36" placeholder="Название профиля" aria-label="Название профиля">'+
        '<button class="profile-save">Сохранить</button><button class="profile-cancel" aria-label="Отменить ввод">×</button></div></div>'+
        '<div class="profile-hint" role="status"></div><button class="profile-undo" hidden>Отменить замену оформления</button>'+
        '<div class="profile-list"></div></div>','стили пресеты дизайн темы сохранить профиль мои стили')+
      group('Перенос профиля','<p>Скопируй настройки оформления или вставь код профиля с другого устройства.</p>'+
        '<div class="profile-line"><button class="profile-export">Показать код</button><button class="profile-import">Вставить код</button></div>'+
        '<div class="profile-transfer" hidden><textarea maxlength="32000" spellcheck="false" aria-label="Код профиля" placeholder="Вставь код профиля"></textarea>'+
        '<button class="profile-read subtle">Применить профиль</button><div class="transfer-hint" role="status"></div></div>','вставить импорт экспорт поделиться json')+'</div>';
    function paintFields(keys){
      return keys.map(k=>'<div class="paint-field"><label><input type="color" data-color="'+k+'" aria-label="'+paintLabels[k]+'"><span>'+paintLabels[k]+'</span></label>'+
        '<input class="hex" maxlength="7" spellcheck="false" autocomplete="off" aria-label="HEX · '+paintLabels[k]+'" data-hex="'+k+'">'+
        '<button data-clear-color="'+k+'" title="Вернуть цвет темы" aria-label="Вернуть цвет темы · '+paintLabels[k]+'">↺</button></div>').join('');
    }
    const colorHTML='<div data-page="colors">'+
      group('Строки и слова',paintFields(['activeColor','wordColor','pendingColor','pastColor','futureColor','lineGlowColor','wordGlowColor'])+range('wordOpacity','Неспетые слова'),'цвет текст караоке подсветка')+
      group('Фон плеера',paintFields(['topColor','baseColor'])+range('shadeDepth','Затемнение')+range('artBlur','Размытие фона')+range('saturation','Насыщенность обложки'),'градиент фон цвет яркость')+
      group('Управление и подписи',paintFields(['accentColor','controlColor','barColor','clockTint','railColor','titleColor','artistColor'])+
      '<button class="subtle reset-colors">Сбросить цвета</button>','цвет иконки прогресс кнопки трек')+'</div>';
    function validDesign(input){
      const clean={};
      if(!input||typeof input!=='object')return clean;
      for(const k of Object.keys(defaults)){
        const v=input[k];
        if(k==='customPanel'){
          const panel=validPanel(v);if(panel)clean[k]=panel;
        }else if(k==='controlOrder'){
          if(typeof v==='string'&&v.split(',').sort().join(',')===[...baseOrder].sort().join(','))clean[k]=v;
        }else if(k==='customColor'||Object.hasOwn(paintLabels,k)){
          if(typeof v==='string'&&/^#[\da-f]{6}$/i.test(v))clean[k]=v;
        }else if(choices[k]&&(typeof v==='string'||typeof v==='number')&&Object.hasOwn(choices[k],v))clean[k]=k==='weight'?Number(v):String(v);
        else if(ranges[k]&&Number.isFinite(v))clean[k]=clamp(v,...ranges[k].slice(0,2));
        else if(typeof defaults[k]==='boolean'&&typeof v==='boolean')clean[k]=v;
      }
      // Import legacy glow once. Each color can then be reset independently.
      if(typeof input.glowColor==='string'&&/^#[\da-f]{6}$/i.test(input.glowColor)){
        clean.lineGlowColor??=input.glowColor;
        clean.wordGlowColor??=input.glowColor;
      }
      if(!Object.hasOwn(clean,'lineGlow')&&Object.hasOwn(clean,'glow'))clean.lineGlow=clean.glow;
      if(!Object.hasOwn(clean,'lineGlowPower')&&Object.hasOwn(clean,'glowPower'))clean.lineGlowPower=clean.glowPower;
      if(clean.stage==='service'&&(!clean.skin||clean.skin==='drp'))delete clean.stage;
      return clean;
    }
    const unisonCredit='<span class="unison-credit" hidden><a class="us-song" target="_blank" rel="noopener noreferrer">Unison</a> · '+
      '<a class="us-curator" target="_blank" rel="noopener noreferrer"></a></span>';
    const drawerHTML=[
      '<div class="scrim"></div><aside class="drawer" id="drp-editor" role="dialog" aria-modal="true" aria-labelledby="drp-heading" inert>',
      '<nav aria-label="Редактор DRP Lyrics">'+Object.entries(tabs).map(([k,t])=>'<button data-tab="'+k+'" aria-pressed="false">'+glyph(t[3])+t[0]+'</button>').join('')+'</nav>',
      '<div class="drawer-main"><div class="drawer-head"><button class="dismiss" aria-label="Закрыть редактор" title="Закрыть редактор (Esc)">'+glyph('M6 6l12 12M6 18 18 6')+'</button>',
      '<h2 id="drp-heading"></h2><p></p><label class="find">'+glyph('M16 16l5 5M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0')+'<input type="search" placeholder="Поиск настроек" aria-label="Поиск настроек"></label></div>',
      '<div class="drawer-scroll">',
      galleryHTML,colorHTML,
      '<div data-page="look">',
      group('Текст песни',grid('letterCase')+toggle('italic','Курсив')+range('tracking','Расстояние между буквами')+range('wordSpace','Расстояние между словами')+range('textWidth','Ширина текста')+range('edgeFade','Затухание у краёв')+range('leading','Высота строки')+range('focus','Положение активной строки'),'регистр заглавные отступ буквы центр'),
      group('Активная строка',grid('highlight')+range('restScale','Масштаб соседних строк')+range('pastOpacity','Прошедшие строки')+range('futureOpacity','Следующие строки'),'подложка фокус прозрачность'),
      group('Боковая карточка',range('cardSize','Размер текста карточки')+range('cardHeight','Высота текста карточки')+range('cardRadius','Скругление')+toggle('cardFont','Использовать шрифт плеера')+toggle('cardLens','Рамка активной строки'),'spotify мини окно'),
      group('Цвет карточки Spotify',palettes()+'<p>Цвет боковой панели и мини-окна. Его также можно изменить нажатием на точку рядом с названием.</p>','фон цвет палитра мини-окно'),
      group('Название карточки','<input type="text" class="name-setting" maxlength="40" placeholder="DRP Lyrics" autocomplete="off" aria-label="Название карточки"><p>Оставь поле пустым, чтобы вернуть DRP Lyrics.</p>','название заголовок подпись DRP Lyrics'),
      group('Тема',grid('theme'),'цвет фон'),group('Шрифт',grid('face'),'гарнитура'),
      group('Типографика',range('size','Размер')+grid('weight')+range('space','Интервал между строками')+grid('align'),'шрифт кегль вес жирность начертание выравнивание'),
      '<button class="reset-look subtle">Вернуть исходное оформление</button></div>',
      '<div data-page="motion">',
      '<div class="motion-head">'+motionSwitch+'<div data-sample="lines">'+motionDemo+'</div><div data-sample="words" hidden>'+wordDemo+'</div></div>',
      '<div data-motion-panel="lines">',
      group('Смена строк',grid('motion'),'эффект анимация строки прокрутка предпросмотр'),
      group('Прокрутка строк',toggle('lineMotion','Анимировать переходы')+range('speed','Скорость прокрутки')+
        range('motionPower','Размах перехода')+range('stagger','Задержка между строками')+
        toggle('autoPlain','Прокрутка текста без таймкодов')+'<p>Для текста без меток — по длительности трека. После ручной прокрутки будет пауза.</p>','строки без синхронизации автопрокрутка темп'),
      group('Глубина и свет',toggle('blur','Размытие дальних строк')+range('softness','Сила размытия')+
        toggle('lineGlow','Свечение активной строки')+range('lineGlowPower','Яркость строки'),'строки фокус свечение'),
      '</div><div data-motion-panel="words" hidden>',
      group('Эффекты слов',toggle('sweep','Подсветка по словам')+grid('wordMotion'),'слова эффект анимация караоке заливка буквы'),
      group('Движение слов',range('wordPower','Сила эффекта')+range('wordSpeed','Скорость импульса')+range('wordEdge','Мягкость заливки')+
        toggle('lift','Движение и масштаб слов')+range('liftPower','Амплитуда движения')+
        toggle('glow','Свечение слов')+range('glowPower','Яркость свечения')+
        '<p>Скорость импульса меняет отклик эффекта. Начало и конец слова задаёт текст песни.</p>','слова динамика эффект яркость'),
      '</div>',
      group('Общие настройки',toggle('screenMotion','Плавный переход на весь экран')+toggle('calm','Уменьшить движение')+
        '<p>DRP также учитывает системное ограничение анимации.</p>','анимация окно экран движение система'),
      '</div><div data-page="player">',
      group('Обновления','<div class="release-line"><div><b>DRP Lyrics '+drpVersion+'</b><small>'+
        (windowsDownloads?'Windows':'Spicetify Marketplace')+'</small></div>'+
        '<button class="release-check">Проверить</button><button class="release-reload" hidden>Обновить</button>'+
        '<a class="release-install" rel="noopener noreferrer" target="_blank" hidden>Обновить ↗</a></div>'+
        '<div class="release-modes" role="group" aria-label="Режим обновлений">'+
        (windowsDownloads?'':'<button data-release-mode="auto">Авто</button>')+
        '<button data-release-mode="notify">С уведомлением</button><button data-release-mode="manual">Вручную</button></div>'+
        '<p class="release-hint"></p><p class="release-status" role="status" aria-live="polite">Проверь, вышла ли новая версия.</p>'+
        '<ul class="release-notes" hidden></ul>',
        'версия скачать обновить обновления update marketplace автоматические уведомления вручную'),
      group('Нижняя панель','<p class="panel-status"></p><button class="panel-open primary">Настроить панель</button>'+
        '<button class="panel-reset subtle" hidden>Вернуть стандартную панель</button>'+
        toggle('sideTools','Боковые элементы внизу')+'<p>В «Кинотеатре» и «Только текст» вернёт источник, сдвиг, лайк и громкость.</p>',
        'свободное перемещение кнопки добавить свои перенести цвет шрифт размер действие'),
      group('Расположение управления',grid('stage'),'полный экран оформление компоновка кинотеатр'),
      group('Порядок кнопок',controlOrderHTML,'поменять местами пауза назад вперёд стоп порядок перемещение'),
      group('Вид обложки',grid('artShape')+range('artRadius','Скругление углов')+range('artScale','Размер в кинотеатре')+toggle('showAlbum','Показывать альбом')+toggle('showArtist','Показывать исполнителя'),'пластинка обложка форма'),
      group('Панель управления',grid('rail')+toggle('showShuffle','Перемешивание')+toggle('showRepeat','Повтор')+toggle('showClock','Время трека')+toggle('showSound','Громкость')+range('barSize','Толщина перемотки'),'плеер кнопки стекло панель'),
      group('Кнопки плеера',grid('buttons')+toggle('showStop','Показывать кнопку «Стоп»'),'дизайн пауза следующий трек назад воспроизведение'),
      group('Перемотка',grid('progress'),'полоса прогресс трек шкала'),
      group('Обложка',toggle('breathe','Уменьшать обложку на паузе')+toggle('backdrop','Фон из цветов обложки')+'<button class="relocate subtle"></button>','плеер анимация расположение слева справа'),
      group('Геометрия панели',range('railWidth','Ширина панели')+range('railGap','Расстояние между кнопками')+
        range('railLift','Отступ снизу')+range('clockScale','Размер времени')+range('idleSeconds','Скрывать через')+
        '<p>Ширина, расстояния и отступы действуют в режимах «Кинотеатр» и «Только текст».</p>','панель управление отступ время'),
      group('Стекло и капсула',range('railPad','Внутренний отступ')+range('railRadius','Скругление стекла')+range('railOpacity','Плотность фона')+
        '<p>Цвет фона и времени можно выбрать в разделе «Цвета».</p>','фон кнопки стекло прозрачность радиус'),
      group('Синхронизация',range('offset','Сдвиг текста для этого трека')+'<p>Плюс показывает слова раньше, минус — позже.</p><button class="reset-offset subtle">Вернуть исходный сдвиг</button>','задержка тайминг время'),
      '</div><div data-page="sources">',
      group('Для этого трека','<b class="provider-name" role="status"></b><p class="provider-note"></p>'+
        '<div class="draft-actions"><button class="auto-source subtle">Автовыбор</button><button class="retry-source primary">Найти заново</button></div>','результат поиск повторить'),
      group('Искать до первого совпадения','<div class="sync-target" role="group" aria-label="Режим поиска">'+
        '<button data-mode="word">По словам</button><button data-mode="line">По строкам</button><button data-mode="any">Любой текст</button></div>'+
        '<p class="mode-note"></p><label class="setting-switch source-option-line">Предпочитать текст без цензуры<input type="checkbox" class="prefer-original" role="switch"></label>'+
        '<p>Если слова скрыты звёздочками, продолжим поиск. Вручную можно выбрать любую найденную версию.</p>','слова строки приоритет режим синхронизация цензура'),
      group('Источники · сверху вниз','<div class="source-list">'+sourceRows+'</div>'+
        '<p class="source-help">WORD означает, что сервис поддерживает разметку по словам. Нажми на название, чтобы проверить источник отдельно или выбрать его версию.</p>'+
        '<button class="reset-order subtle">Вернуть исходный порядок</button>','провайдеры источники порядок'),
      group('Открыть в браузере','<div class="catalog-links">'+
        '<a class="genius-link" target="_blank" rel="noopener noreferrer"><b>Genius ↗</b><small>Найти текст</small></a>'+
        '<a class="apple-link" target="_blank" rel="noopener noreferrer"><b>Apple Music ↗</b><small>Найти песню</small></a></div>','каталог ссылки аннотации'),
      group('Подключение на этом ПК','<label class="setting-switch">Автоподключение<input type="checkbox" class="auto-pair" role="switch"></label>'+
        '<p class="auto-status" role="status"></p><p class="auto-hint">DRP Connect подключается из трея. Для NetEase ключ не нужен.</p>'+
        '<button class="pair-manual subtle">Ввести код вручную</button>'+
        '<input class="source-email pair-code" type="password" maxlength="20" placeholder="Код сеанса" autocomplete="off" aria-label="Код сеанса DRP">'+
        '<button class="pair-button subtle">Подключить</button><p class="pair-notice" role="status"></p>'+
        '<p>При показе текста Musixmatch сервис учитывает просмотр. Genius открывает страницу песни с пояснениями в браузере.</p>','musixmatch genius ключ токен код подключение автоподключение netease drp connect'),
      group('Подключение lrc.red','<p>Сервис <a href="https://lrc.red/api" target="_blank" rel="noopener noreferrer">lrc.red ↗</a> требует рабочий контакт разработчика. Этот адрес будет отправляться только на lrc.red при каждом запросе.</p>'+
        '<input class="source-email" type="email" placeholder="Контакт проекта" autocomplete="off" maxlength="128" aria-label="Контакт для lrc.red">'+
        '<button class="apply-email subtle">Сохранить контакт</button><p class="email-notice" role="status"></p>','почта адрес'),
      group('Данные','<p>Поиск использует название, исполнителя, альбом и длительность. Paxsenix получает ID Apple Music, Unison может получить ID Spotify, AMLL — оба ID. Личные правки и локальные файлы остаются на устройстве.</p>','кэш сеть'),
      '</div><div data-page="text">',
      group('Редактор','<b class="track-label"></b><p class="track-sub"></p><a class="draft-credit" hidden href="https://lrc.red/" target="_blank" rel="noopener noreferrer">lrc.red ↗</a><textarea class="draft" aria-label="Текст текущей песни" spellcheck="false" maxlength="512000" placeholder="Вставь текст или добавь строки с таймкодами"></textarea>'+
        '<div class="line-tools"><button class="stamp-minus" title="На 100 мс раньше">−100 мс</button><button class="stamp-now">Время трека</button><button class="stamp-plus" title="На 100 мс позже">+100 мс</button></div>'+
        unisonCredit+'<p>Поставь курсор на строку и задай её время. Для синхронизации нужны метки у всех строк. Доступны LRC, TTML, YRC и TXT.</p>'+
        '<div class="draft-actions"><button class="load-draft subtle">Из файла</button><button class="save-draft primary">Сохранить</button></div>'+
        '<button class="reset-draft subtle">Вернуть исходный текст</button><p class="notice" role="status"></p><input class="draft-file" type="file" accept=".lrc,.txt,.ttml,.yrc" hidden>','текст песни слова lrc ttml yrc загрузка'),
      '</div><p class="no-results" hidden>Таких настроек нет</p></div><p class="storage-warning" role="status" hidden></p></div></aside>'
    ].join('');
    root.innerHTML = `
    <style>
    :host{--body:var(--encore-body-font-stack,SpotifyMixUI,SpotifyMixUI-Cyrl,system-ui,sans-serif);--title:var(--encore-title-font-stack,SpotifyMixUITitle,SpotifyMixUITitle-Cyrl,system-ui,sans-serif);display:block;width:100%;min-width:0;flex:none;color:#fff;text-align:left;font:500 14px/1.35 var(--body);-webkit-app-region:no-drag}
    *{box-sizing:border-box} [hidden]{display:none!important}
    section{background:radial-gradient(115% 90% at 0 0,#554f79,transparent 85%),linear-gradient(168deg,#2f2c3b,#191724 64%,#15151c);border-radius:14px;box-shadow:inset 0 0 0 1px #ffffff16;padding:12px 14px;overflow:hidden;position:relative;isolation:isolate}
    button,input{font:inherit;color:inherit;cursor:pointer;touch-action:manipulation;-webkit-app-region:no-drag}
    button{border:0;background:transparent;padding:0;display:flex;align-items:center;justify-content:center}
    button:disabled{cursor:default}button:focus-visible,input:focus-visible{outline:2px solid white;outline-offset:-2px}
    header{display:flex;align-items:center;gap:7px;flex-shrink:0;min-height:32px}
    header > button{border-radius:50%;height:32px;width:32px;flex:none;background:#ffffff0e;box-shadow:inset 0 0 0 1px #ffffff19;color:#eee;transition:background .16s,transform .16s}
    header > button:enabled:hover{background:#ffffff23;transform:scale(1.05)}
    svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
    .view{min-height:0;min-width:0}
    .rows{height:214px;max-height:52vh;overflow:auto;position:relative;scrollbar-width:none;overscroll-behavior:contain;overflow-anchor:none;mask-image:linear-gradient(transparent,#000 12%,#000 82%,transparent);padding:8px 0;scroll-behavior:auto;isolation:isolate}
    .lines{position:relative;min-width:0}
    .lens{position:absolute;left:-2px;right:-2px;top:0;opacity:0;pointer-events:none;border-radius:11px;background:linear-gradient(#ffffff26,#ffffff0e 56%,#ffffff09);box-shadow:inset 0 1px 0 #ffffff4d,inset 0 0 0 1px #ffffff1a;transition:opacity .35s}
    .row{display:block;position:relative;width:100%;color:white;text-align:left;letter-spacing:-.012em;font:700 18px/1.3 var(--body);padding:6px 10px;overflow-wrap:anywhere;opacity:.42;transform-origin:0 50%;transition:opacity .45s,color .45s;white-space:pre-wrap}
    .row.past{opacity:.62}
    .row[aria-current=true],.row:enabled:hover,.row:focus-visible{opacity:1}
    .word{display:inline-block;position:relative;max-width:100%;vertical-align:baseline}
    .row[aria-current=true] .word{color:#ffffff6b}
    .row[aria-current=true] .word:after{content:attr(data-ink);position:absolute;inset:0;pointer-events:none;color:#fff;mask-image:linear-gradient(90deg,#000 calc(var(--edge) - .375em),transparent calc(var(--edge) + .375em))}
    .row[aria-current=true] .now{filter:drop-shadow(0 0 .17em #ffffff59)}
    /* The mini card and the player share the lyric scroller, not the controls. */
    .like svg,.save svg{width:19px;height:19px;stroke-width:1.9;transform:translateY(.5px)}
    .like[aria-pressed=true] svg,.save[aria-pressed=true] svg{fill:currentColor;stroke-width:1.3}
    .like[aria-pressed=true],.save[aria-pressed=true]{color:#1ed760}
    .like:disabled,.meta button:disabled:not(.link){opacity:.42}
    .meta,.bg,.full,.swap,.cross,:host(.wide) .arrows,:host(.wide) .like{display:none}
    .empty{color:#eee;padding:18px 10px;line-height:1.5;text-align:center}
    .rows.no-lyrics{mask-image:none;display:grid;align-items:center}
    :host(.wide){
      --side:min(29vw,51vh,calc(75vh - 186px),680px);
      position:fixed;inset:0;z-index:2147483600;width:100%;height:100%;
      min-height:0;background:#0b0d13;color:#fff;color-scheme:dark
    }
    :host(.wide) section{
      height:100%;display:flex;flex-direction:column;border-radius:0;box-shadow:none;
      padding:0 clamp(28px,4.7vw,144px);background:linear-gradient(160deg,#181c28,#121927 60%,#0b1423)
    }
    :host(.wide) .bg{
      display:block;position:absolute;inset:-18%;width:136%;height:136%;object-fit:cover;
      filter:blur(clamp(64px,9vw,180px)) saturate(1.45);opacity:.64;z-index:-2;pointer-events:none
    }
    :host(.wide) section:before{
      content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;
      background:linear-gradient(105deg,rgba(6,7,13,.4),rgba(9,11,20,.17) 67%,rgba(7,11,20,.22)),
        linear-gradient(to bottom,rgba(0,1,7,.54),transparent 52%,rgba(2,7,17,.51))
    }
    /* Leave Spotify's fixed window buttons clear in the desktop frame. */
    :host(.wide) header{padding:clamp(42px,4.5vh,54px) 0 2px;gap:12px}
    :host(.wide:not(:fullscreen)) header{padding-inline:max(0px,calc(64px - 4.7vw)) max(0px,calc(158px - 4.7vw))}
    :host(:fullscreen) header{padding-top:clamp(14px,2.4vh,32px)}
    :host(.wide) header strong{font-size:clamp(15px,1vw,21px)}
    :host(.wide) .cross{display:block}
    :host(.wide) .expand{order:-1}
    :host(.wide) .expand,:host(.wide) .full{display:flex;width:36px;height:36px}
    :host(.wide) .view{
      display:grid;flex:1;align-items:center;gap:5.6vw;padding-bottom:clamp(12px,3.8vh,64px);
      grid-template-areas:"lyrics player";grid-template-columns:minmax(0,1fr) var(--side);
      grid-template-rows:minmax(0,1fr)
    }
    @media (width > 720px) and (height > 490px){
      :host(.wide) .swap{display:flex;width:36px;height:36px}
      .swap svg{width:20px;height:20px;stroke-width:1.75}
      :host(.wide.player-left) .view{grid-template-areas:"player lyrics";grid-template-columns:var(--side) minmax(0,1fr)}
      :host(.wide) .cover{cursor:grab;touch-action:none;user-select:none;-webkit-user-drag:none}
      .cover .art{pointer-events:none}
      .view.moving .meta{z-index:2;will-change:transform}
      .view.moving .rows{pointer-events:none;will-change:transform,opacity}
      .view.grabbing,.view.grabbing .cover{cursor:grabbing;user-select:none}
    }
    :host(.wide) .rows{
      grid-area:lyrics;height:100%;min-height:0;min-width:0;max-height:none;
      mask-image:linear-gradient(transparent,#000 15%,#000 82%,transparent);padding:0 .7vw 0 .4vw
    }
    :host(.wide) .rows.no-lyrics{mask-image:none}
    :host(.wide) .empty{font:700 clamp(18px,1.52vw,28px)/1.4 var(--body);opacity:.84;text-align:left}
    :host(.wide) .lens{display:none}
    :host(.wide) .row{
      font-family:var(--face,var(--title));font-size:clamp(22px,calc(min(var(--fs,104px),var(--adaptive),var(--fit))*var(--optical,1)),128px);
      font-weight:var(--fw,800);letter-spacing:var(--tracking,-.022em);line-height:var(--leading,1.1);
      padding:var(--space,.275em) 2px;opacity:var(--depth,.32);filter:blur(var(--soft,0px));
      transform:scale(var(--rest,.96));transition:opacity .55s,filter .58s,transform .86s cubic-bezier(.25,1.13,.42,1),text-shadow .4s,color .35s;
      text-align:var(--align,left);transform-origin:var(--origin,0%) 50%
    }
    :host(.wide) .row[aria-current=true],:host(.wide) .row:enabled:hover,:host(.wide) .row:focus-visible{opacity:1;filter:none;transform:scale(1)}
    :host(.wide) .row[aria-current=true]{text-shadow:var(--halo);color:var(--ink,#fff)}
    :host(.wide) .word{transform-origin:50% 70%;transition:color .26s,transform .32s cubic-bezier(.2,.8,.25,1)}
    :host(.wide) .row[aria-current=true] .word{color:#ffffff63}
    :host(.wide) .row[aria-current=true] .word:after{
      color:var(--ink,#fff);inset:-.34em;padding:.34em;text-shadow:none;
      mask-image:linear-gradient(var(--flow,90deg),#000 calc(var(--edge) - .3em),#000d calc(var(--edge) - .12em),#0003 calc(var(--edge) + .12em),transparent calc(var(--edge) + .3em))
    }
    :host(.wide) .row[aria-current=true] .word{filter:none;transform:translateY(var(--rise,0em)) scale(var(--stretch,1),var(--height,1));transition:color .22s}
    :host(.wide) .row[aria-current=true] .word.lit:after{text-shadow:0 0 .12em rgba(var(--spark),var(--light,0)),0 0 .3em rgba(var(--spark),calc(var(--light,0) * .65))}
    :host(.wide.no-sweep) .row[aria-current=true] .word{color:inherit;transform:none}
    :host(.wide.no-sweep) .word:after{display:none}
    :host(.wide) .rows.plain .row{opacity:.9;filter:none;transform:none}
    :host(.wide) .rows.manual .row{opacity:.82;filter:none}
    .snap *{transition:none!important}
    :host(.wide) .meta{
      grid-area:player;min-width:0;width:100%;display:flex;flex-direction:column;
      gap:clamp(10px,1.85vh,26px);container-type:inline-size
    }
    .cover{
      position:relative;width:100%;aspect-ratio:1;border-radius:clamp(9px,3.7cqw,22px);overflow:hidden;
      background:linear-gradient(145deg,#ffffff19,#ffffff06);
      box-shadow:0 20px 46px -14px #0007,0 6px 12px -5px #0003,inset 0 0 0 1px #ffffff12
    }
    .cover>svg{position:absolute;width:24%;height:24%;top:38%;left:38%;stroke-width:1.5;opacity:.38}
    .art{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:cover}
    .byline,.transport,.sound,.actions,.clock{display:flex;align-items:center}
    .byline{min-width:0;position:relative;gap:10px;margin-top:clamp(2px,.55vh,10px)}
    .caption{flex:1;min-width:0}
    .link{
      font:800 clamp(18px,5.75cqw,37px)/1.17 var(--title);display:block;max-width:100%;
      letter-spacing:-.022em;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap
    }
    .artist{font:500 clamp(14px,4.45cqw,26px)/1.25 var(--body);color:#ffffffae;margin-top:3px;letter-spacing:-.01em}
    .link:enabled:hover{text-decoration:underline}
    .actions{gap:clamp(6px,2.8cqw,16px)}
    .actions button,.transport button,.sound button{
      flex:none;border-radius:50%;transition:background .16s,transform .15s,color .2s
    }
    .actions button{height:clamp(29px,8.5cqw,44px);aspect-ratio:1;background:#ffffff1a}
    .actions button svg{width:56%;height:56%}
    .actions .more svg{stroke:none;fill:currentColor}
    .actions button:enabled:hover,.actions button[aria-expanded=true]{background:#ffffff33}
    .options{
      position:absolute;bottom:calc(100% + 10px);right:0;z-index:2;
      width:min(240px,100%);padding:5px;border-radius:14px;
      background:#1b1d24f7;box-shadow:0 10px 38px #0006,inset 0 0 0 1px #ffffff17;
      backdrop-filter:blur(20px)
    }
    .options a{display:flex;align-items:center;text-decoration:none;color:inherit;cursor:pointer;-webkit-app-region:no-drag}
    .options :is(button,a){justify-content:flex-start;gap:10px;padding:10px;width:100%;border-radius:10px;font:600 14px/1.3 var(--body);text-align:left}
    .options svg{flex:none}
    .options :is(button,a):is(:hover,:focus-visible){background:#ffffff16}
    .timeline{min-width:0}
    .clock{justify-content:space-between;font:600 clamp(11px,3.05cqw,16px)/1.25 var(--body);color:#ffffffad;font-variant-numeric:tabular-nums}
    input[type=range]{
      display:block;appearance:none;background:transparent;width:100%;min-width:0;margin:0;
      height:clamp(20px,4.65cqw,26px);--track-h:clamp(4px,1.18cqw,7px);
      --played:#ffffffb8;--remaining:#ffffff38
    }
    input[type=range]::-webkit-slider-runnable-track{
      height:var(--track-h);border-radius:10px;background:linear-gradient(to right,var(--played) var(--pos,0%),var(--remaining) var(--pos,0%))
    }
    input[type=range]::-webkit-slider-thumb{
      appearance:none;width:14px;height:14px;border-radius:50%;background:white;
      margin-top:calc(var(--track-h)/2 - 7px);transform:scale(0);transition:transform .16s
    }
    input[type=range]:enabled:is(:hover,:active,:focus-visible){--played:#fff}
    input[type=range]:enabled:is(:hover,:active,:focus-visible)::-webkit-slider-thumb{transform:scale(1)}
    .transport{justify-content:space-between;gap:0}
    .transport button{width:17%;aspect-ratio:1;color:#fffc}
    .transport button:first-child,.transport button:last-child{width:11%;color:#ffffffa8}
    .transport button svg{width:57%;height:57%}
    .transport .prev svg,.transport .next svg,.transport .play svg{stroke:none;fill:currentColor;width:68%;height:68%}
    .transport .play{color:#fff;width:20%}
    .transport .play svg{width:62%;height:62%}
    .transport .repeat{position:relative}
    .repeat.one:after{content:"1";position:absolute;top:3%;right:0;font:700 clamp(9px,2.6cqw,14px)/1.05 var(--body)}
    .transport button[aria-pressed=true]{color:#1ed760}
    .transport button:enabled:hover,.sound button:enabled:hover{transform:scale(1.08);background:#ffffff10}
    .meta button:enabled:active,.like:enabled:active{transform:scale(.94)}
    .sound{gap:clamp(6px,2.1cqw,14px);color:#ffffffa3}
    .sound button,.loud{width:clamp(18px,5.2cqw,27px);flex:none;aspect-ratio:1;height:auto}
    .sound button svg{height:100%;width:100%}
    .sound .volume{--track-h:clamp(3px,.97cqw,6px)}
    .mute .off,.mute[aria-pressed=true] .low{display:none}
    .mute[aria-pressed=true] .off{display:block}
    @media(max-height:650px),(max-width:960px){
      :host(.wide){--side:min(32vw,50vh,calc(100vh - 282px))}
      :host(.wide) .view{gap:4vw;padding-bottom:12px}
      :host(.wide) .meta{gap:7px}
      .byline{margin-top:5px;gap:6px}
      .link{font-size:clamp(16px,5.75cqw,20px)}
      .artist{font-size:13px}
      .actions{gap:5px}
      .actions button{height:28px}
    }
    @media(max-width:720px),(max-height:490px){
      :host(.wide) section{padding:0 4vw}
      :host(.wide:not(:fullscreen)) header{padding:68px 0 2px}
      :host(.wide) .view{
        grid-template-areas:"lyrics" "player";grid-template-columns:minmax(0,1fr);
        grid-template-rows:minmax(0,1fr) auto;gap:4px;padding-bottom:10px
      }
      :host(.wide) .row{font-size:clamp(19px,min(var(--small-w),var(--small-h)),52px)}
      :host(.wide) .meta{
        display:grid;grid-template-columns:52px minmax(0,1fr) min(23vw,160px);
        grid-template-areas:"cover byline sound" "timeline timeline timeline" "transport transport transport";
        gap:2px 12px
      }
      .cover{grid-area:cover;border-radius:7px}
      .byline{grid-area:byline;margin-top:0}
      .timeline{grid-area:timeline}
      .clock{margin-top:-2px;font-size:11px}
      .transport{grid-area:transport;width:min(81vw,256px);justify-self:center;margin-top:-10px}
      .sound{grid-area:sound;gap:4px}
      .loud,.sound button{width:16px}
      .options{width:min(230px,75vw)}
      .actions button{height:30px}
      .link{font-size:17px}
      input[type=range]{--track-h:4px;height:18px}
    }
    @media(max-width:520px){
      :host(.wide) .meta{grid-template-columns:46px minmax(0,1fr);grid-template-areas:"cover byline" "timeline timeline" "transport transport"}
      .sound{display:none}
    }
    @media(max-height:380px){
      :host(.wide) .meta{grid-template-columns:40px minmax(0,1fr) min(36vw,232px);grid-template-areas:"cover byline transport" "timeline timeline timeline"}
      .transport{width:100%;margin-top:0}
      .sound{display:none}
      .options :is(button,a){padding:6px;font-size:12px}
    }
    /* Playback and album artwork */
    .edit,.tint,.drawer,.scrim{display:none}
    .release-line{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}
    .release-line b,.release-line small{display:block}
    .release-line b{font-size:14px}
    .release-line small{color:#ffffffa6;font-size:12px;margin-top:3px}
    .drawer .release-line :is(button,a){display:inline-flex;align-items:center;justify-content:center;min-height:32px;font-size:13px;font-weight:700;padding:6px 13px;border-radius:99px;color:white;background:#ffffff14;text-decoration:none}
    .drawer .release-line :is(.release-reload,.release-install){color:#092612;background:var(--green)}
    .drawer .release-line :is(button:enabled,a):hover{background:white;color:#111}
    .drawer .release-status{margin:9px 0 0;overflow-wrap:anywhere}
    .drawer .release-modes{display:flex;flex-wrap:wrap;gap:3px;padding:4px;background:#0004;border-radius:12px;margin:14px 0 8px}
    .drawer .release-modes button{flex:1 0 auto;min-height:32px;padding:6px 9px;border-radius:9px;font-size:12px;font-weight:650;color:#fffb}
    .drawer .release-modes button[aria-pressed=true]{background:#ffffff24;box-shadow:0 2px 6px #0003;color:white}
    .drawer .release-hint{font-size:12px;margin:0;color:#fffa}
    .drawer .release-status{color:#ffffffe0}
    .drawer .release-notes{display:grid;gap:4px;font-size:12px;line-height:1.4;padding:0 0 0 17px;color:#fffc;margin:8px 0 0;overflow-wrap:anywhere}
    .drawer .release-notes li::marker{color:var(--green)}
    .drawer a{color:#8adca8;text-underline-offset:3px}
    .unison-credit{display:block;color:#fffb;font-size:12px;padding-top:6px;overflow-wrap:anywhere}
    .unison-credit a{color:inherit;text-underline-offset:2px}
    .source-list{display:grid;gap:6px}
    .drawer .source-option{gap:7px;min-width:0;padding:7px 10px;background:#0f0f1566;border-radius:13px;border:0!important;cursor:default;transition:background .22s}
    .source-option .rank{display:grid;place-items:center;min-width:23px;height:23px;border-radius:50%;background:#ffffff12;font:700 12px var(--body);font-variant-numeric:tabular-nums}
    .drawer .source-option [data-pick]{min-width:0;flex:1;align-items:flex-start;flex-direction:column;text-align:left;gap:3px;padding:4px;border-radius:8px;font-size:13px}
    .source-option em{display:inline-block;color:#80d7ff;font:800 9px var(--body);background:#55c7ff24;border-radius:8px;vertical-align:1px;padding:1px 5px}
    .drawer .source-option:has([aria-pressed=true]){background:#1ed76012;box-shadow:inset 0 0 0 1px #1ed76052}
    .drawer .source-option [aria-pressed=true],.source-option [data-grade="3"]{color:#65ee99}
    .drawer .source-option [data-pick]:disabled{opacity:.75}
    .source-option small{font-weight:500;font-size:11px;color:#ffffffa8;line-height:1.26;overflow-wrap:anywhere}
    .source-option [data-state]{font-size:10.8px;font-weight:650}
    .source-option [data-state]:empty{display:none}
    .source-option [data-error=true]{color:#ffcb98}
    .source-option .order-actions button{height:25px;width:26px;color:#fffb;border-radius:7px}
    .source-option .order-actions svg{width:15px;height:15px;stroke-width:2.5}
    .drawer .sync-target{display:flex;gap:2px;padding:4px;background:#0004;border-radius:12px}
    .sync-target button{flex:1;padding:8px 3px;border-radius:9px;color:#fff9;font-size:12px;font-weight:700}
    .sync-target [aria-pressed=true]{background:#ffffff1a;box-shadow:0 2px 6px #0002;color:white}
    .drawer .mode-note,.drawer .source-help{padding-top:8px}
    .rows .row[data-voice=right]{text-align:right;transform-origin:100% 50%}
    .rows .row[data-voice=left]{text-align:left;transform-origin:0 50%}
    .rows .row[data-voice=both]{text-align:center;transform-origin:50% 50%}
    .row .backing{display:block;font-size:.67em;font-weight:600;line-height:1.26;letter-spacing:-.01em;opacity:.73;margin-top:.18em}
    .row .backing .word{vertical-align:baseline}
    @media(max-width:470px){
      .drawer .source-option{gap:3px;padding:5px}
      .source-option .rank{min-width:19px;height:19px;font-size:10px}
      .source-option .order-actions button{width:22px}
      .drawer .source-option [data-pick]{font-size:12px}
    }
    .source-option input:disabled{opacity:.4;cursor:default}
    .provider-name{display:block;font-size:16px;margin-bottom:4px}
    .drawer .source-email{width:100%;margin-top:12px;background:#0003;border:1px solid #fff2;border-radius:8px;cursor:text;color:#fff;padding:10px}
    .email-notice:not(:empty){padding:9px 0 2px}
    .catalog-links{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
    .drawer .catalog-links a{padding:10px 11px;background:#ffffff0b;border-radius:11px;text-decoration:none;color:#fff;transition:background .2s}
    .catalog-links a[href]:hover{background:#ffffff1a}
    .catalog-links a:not([href]){opacity:.42}
    .catalog-links small{display:block;color:#fffb;font-size:11.5px;margin-top:3px}
    .genius-link b{color:#fff587}
    .apple-link b{color:#ffacbd}
    .drawer .pair-notice:not(:empty){color:#e6e6e6}
    .drawer .source-option-line{margin-top:12px;border-top:1px solid #ffffff14}
    .drawer .auto-status{font-weight:700;color:#c7c9d0}
    .drawer .auto-status[data-ready="true"]{color:#74e9a1}
    .drawer .auto-hint,.drawer .pair-manual{margin-top:9px}
    .drawer .pair-manual{width:100%}
    .drawer .pair-button+p,.drawer .pair-button+p+p{margin-top:9px}
    .mx-credit{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:11px;line-height:1.35;color:white;margin-top:6px;max-height:14vh;overflow:auto;overflow-wrap:anywhere}
    .mx-credit span{flex:1 1 158px}
    .mx-credit img{display:block;width:119px;filter:invert(1)}
    @media(max-width:420px){:host(.wide) header{gap:5px}:host(.wide) header strong{font-size:13px}}
    :host(.wide) .edit{display:flex;width:36px;height:36px}
    .edit svg{width:20px;height:20px}
    :host(.wide) header button{transition:opacity .2s,background .16s,transform .16s}
    :host(.wide.editing) header button:not(.expand){opacity:0}
    :host(.wide) .bg{opacity:.79;filter:blur(clamp(64px,8vw,178px)) saturate(1.72);transition:opacity .55s}
    :host(.wide) .tint{display:block;position:absolute;inset:0;pointer-events:none;z-index:-1;
      background:radial-gradient(ellipse at 12% 0%,var(--tone),transparent 82%),var(--shade);opacity:var(--strength);transition:opacity .5s}
    :host(.wide.flat) .bg{opacity:0}
    .cover{border:0;flex:none;transition:transform .72s cubic-bezier(.24,1.36,.38,1),box-shadow .65s;isolation:isolate}
    :host(.wide.breathe) .cover.paused{transform:scale(.86);box-shadow:0 12px 30px -12px #0007,0 3px 8px #0001}
    .cover-control{display:grid;place-items:center;position:absolute;width:18%;aspect-ratio:1;border-radius:50%;background:#10121c80;
      backdrop-filter:blur(16px);box-shadow:inset 0 0 0 1px #ffffff18;opacity:0;transform:scale(.82);transition:opacity .25s,transform .36s;pointer-events:none}
    .cover-control svg{width:46%;height:46%;stroke:none;fill:#fff}
    .view:not(.grabbing) .cover:is(:hover,:focus-visible) .cover-control{opacity:1;transform:none}
    :host(.wide) .cover:enabled:active{transform:scale(.985)}
    :host(.wide.breathe) .cover.paused:enabled:active{transform:scale(.85)}
    :host(.wide) .caption .title{font-family:var(--face);font-size:clamp(16px,5.15cqw,35px)}
    :host(.wide) .rows.plain{mask-image:linear-gradient(transparent,#000 6%,#000 94%,transparent);padding-block:3vh}
    :host(.wide) .rows.plain .row{padding-block:max(.22em,var(--space))}
    :host(.wide) .row:disabled{cursor:default}
    :host(.calm) *{animation:none!important;transition:none!important}
    :host(.calm) .row[aria-current=true] .word.now{transform:none}
    /* The drawer sits below the native window controls. */
    :host(.wide) .scrim{display:block;position:absolute;inset:0;z-index:4;pointer-events:none;background:#0507101c;opacity:0;transition:opacity .28s}
    :host(.wide.editing) .scrim{opacity:1;pointer-events:auto}
    :host(.wide) .drawer{
      display:flex;--green:#1ed760;position:absolute;top:66px;right:12px;bottom:12px;width:min(520px,calc(100% - 24px));
      z-index:5;overflow:hidden;border-radius:21px;border:1px solid #ffffff15;background:linear-gradient(155deg,#26272cf7,#19191dfc);
      color:#fafafa;box-shadow:0 22px 70px #0006;backdrop-filter:blur(26px);font:500 13px/1.35 var(--body);
      opacity:0;visibility:hidden;transform:translateX(42px) scale(.978);transform-origin:100% 30%;
      transition:transform .33s cubic-bezier(.22,.8,.32,1),opacity .24s,visibility 0s .33s
    }
    :host(:fullscreen) .drawer{top:12px}
    :host(.wide.editing) .drawer{opacity:1;visibility:visible;transform:none;transition:transform .46s cubic-bezier(.2,1.06,.36,1),opacity .24s,visibility 0s}
    .drawer nav{width:79px;flex:none;background:#08080d42;border-right:1px solid #ffffff0b;padding:12px 7px;overflow:auto;scrollbar-width:none}
    .drawer nav button{width:100%;height:67px;position:relative;flex-direction:column;gap:7px;color:#ffffff9a;font-size:10px;font-weight:700;border-radius:14px;margin-bottom:4px}
    .drawer nav svg{width:20px;height:20px;stroke-width:1.75}
    .drawer button{transition:background .22s,color .22s,box-shadow .22s,transform .16s}
    .drawer button:enabled:hover{background:#ffffff16;color:white}
    .drawer button:enabled:active{transform:scale(.965)}
    .drawer button:disabled{opacity:.44}
    .drawer nav button[aria-pressed=true]{color:white;background:#ffffff1a}
    .drawer nav button[aria-pressed=true]:before{content:"";position:absolute;left:-7px;top:33%;height:34%;width:3px;border-radius:4px;background:white}
    .drawer-main{display:flex;flex-direction:column;min-width:0;flex:1}
    .drawer-head{padding:18px 17px 14px 20px;border-bottom:1px solid #ffffff0d;flex:none}
    .drawer h2,.drawer p,.drawer h3{margin:0}
    .drawer h2{font:800 21px/1.35 "DRP Wide",var(--title);letter-spacing:-.03em}
    .drawer p{color:#ffffff9e;font-size:12px;line-height:1.5}
    .drawer .dismiss{float:right;width:34px;height:34px;border-radius:50%;background:#ffffff29;color:#fff;box-shadow:inset 0 0 0 1px #ffffff32}
    .drawer .dismiss:hover{background:white;color:#17181d}
    .find{margin-top:14px;display:flex;gap:8px;align-items:center;padding:0 12px;height:36px;color:#fff8;background:#0003;box-shadow:inset 0 0 0 1px #ffffff0d;border-radius:11px}
    .find svg{width:15px;height:15px}
    .find input{width:100%;border:0;background:transparent;outline:0;cursor:text;color:#fff;font-size:12px}
    .find input::placeholder,.draft::placeholder{color:#ffffff75}
    .find:focus-within,.draft:focus{box-shadow:inset 0 0 0 1px #ffffff70}
    .drawer-scroll{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:0 17px 20px;scrollbar-width:thin;scrollbar-color:#ffffff32 transparent}
    .drawer h3{color:#ffffff85;font-size:10.5px;line-height:1.4;letter-spacing:.085em;text-transform:uppercase;margin:19px 3px 8px}
    .sheet{padding:12px;border-radius:15px;background:#ffffff0b;box-shadow:inset 0 0 0 1px #ffffff08}
    .choice-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
    .choice-grid button{flex-direction:column;align-items:stretch;min-width:0;gap:2px;text-align:left;background:#ffffff0a;box-shadow:inset 0 0 0 1px #ffffff08;border-radius:11px;padding:10px;justify-content:flex-start}
    .choice-grid button[aria-pressed=true]{background:#1ed7601a;box-shadow:inset 0 0 0 1px #1ed760a8}
    .choice-grid b{font-size:12px;font-weight:700}
    .choice-grid small{font-size:10.5px;color:#ffffff99}
    .swatch,.type-sample{display:grid;place-items:center;height:49px;border-radius:8px;font-size:23px;font-weight:800;margin-bottom:6px;letter-spacing:-.03em}
    .type-sample{height:30px;margin-bottom:1px}
    .motion-demo{display:flex;align-items:center;gap:8px;padding:0 12px;border-radius:11px;background:linear-gradient(112deg,#18352c,#171c20)}
    .demo-lines{flex:1;min-width:0;padding:7px 0;overflow:hidden;mask-image:linear-gradient(transparent,#000 29% 71%,transparent)}
    .demo-lines>*{display:block;line-height:21px;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transform-origin:left center;opacity:.56}
    .demo-lines strong{font-size:15px;opacity:1;color:white}
    .demo-play{width:32px;height:32px;flex:none;border-radius:50%;background:#ffffff17}
    .drawer .motion-status{padding:7px 2px 9px;font-size:11px;color:#ffffffb8}
    .face button,.align button,.weight button{align-items:center;justify-content:center;text-align:center;padding:8px 3px}
    .weight,.align{display:flex;background:#0003;border-radius:10px;padding:3px;gap:2px}
    .weight button,.align button{flex:1;background:none;box-shadow:none;color:#fff9}
    .weight button[aria-pressed=true],.align button[aria-pressed=true]{background:#ffffff23;color:#fff;box-shadow:0 2px 6px #0002}
    .weight b,.align b,.face b{font-size:11.5px}
    .meter{display:block;padding:4px 2px 8px}
    .meter span{display:flex;justify-content:space-between;font-size:13px;font-weight:600;gap:6px}
    .meter output{font-size:12px;font-variant-numeric:tabular-nums;color:#ffffffac}
    .sheet .meter input{--track-h:4px;--remaining:#ffffff24;--played:#fff;height:25px;margin-top:3px}
    .sheet input[type=range]::-webkit-slider-thumb{transform:none}
    .weight+.meter{margin-top:16px}
    .setting-switch{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:43px;cursor:pointer}
    .setting-switch+.setting-switch{border-top:1px solid #ffffff0d}
    .setting-switch input{margin:0;appearance:none;flex:none;width:39px;height:23px;border-radius:99px;background:#ffffff26;transition:background .2s}
    .setting-switch input:before{display:block;content:"";width:17px;height:17px;margin:3px;background:white;border-radius:50%;box-shadow:0 1px 5px #0003;transition:transform .28s cubic-bezier(.2,1,.36,1)}
    .setting-switch input:checked{background:var(--green)}
    .setting-switch input:checked:before{transform:translateX(16px)}
    .drawer .subtle,.drawer .primary{background:#ffffff10;padding:10px 12px;font-weight:700;border-radius:99px;margin-top:12px;width:100%}
    .drawer .primary,.drawer .primary:enabled:hover{background:var(--green);color:#06160b}
    .drawer .primary:enabled:hover{background:#3be878}
    .draft-actions{display:flex;gap:8px}
    .draft{font:500 14px/1.55 var(--body);width:100%;height:clamp(124px,37vh,440px);resize:vertical;cursor:text;color:#fff;border:0;border-radius:11px;outline:0;background:#0003;padding:12px;margin:11px 0;overscroll-behavior:contain;scrollbar-width:thin;user-select:text;-webkit-app-region:no-drag}
    .track-label,.track-sub{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .track-label{font-size:16px}
    .notice:not(:empty),.drawer .no-results,.drawer .storage-warning{padding:12px 4px 0}
    .drawer .storage-warning{color:#ffd2af;padding:12px}
    @media(max-width:500px),(max-height:540px){
      :host(.wide) .drawer{right:6px;bottom:6px;width:min(486px,calc(100% - 12px));border-radius:16px}
      .drawer nav{width:64px;padding:6px 3px}.drawer nav button{font-size:9px;height:57px}
      .drawer nav button[aria-pressed=true]:before{left:-3px}
      .drawer-head{padding:10px}.drawer h2{font-size:17px}.drawer-head p{display:none}
      .find{margin-top:10px;height:30px}.drawer-scroll{padding:0 9px 14px}
      .sheet{padding:8px}.choice-grid{gap:4px}
      .choice-grid b{font-size:10px}.choice-grid button{padding:7px 3px;text-align:center}
      .swatch{height:38px}.choice-grid small{display:none}
      .drawer .subtle,.drawer .primary{padding:9px 4px;font-size:12px}
    }
    @media(max-width:365px){.theme,.face,.motion,.weight{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(max-height:400px){.drawer-head .find{display:none}.drawer-head h2{line-height:34px}}
    header{container-type:inline-size;position:relative}
    .identity{min-width:0;display:flex;align-items:center;gap:8px;flex:1;position:relative;padding-left:15px}
    .identity:before{content:"";position:absolute;left:1px;top:50%;width:7px;height:7px;transform:translateY(-50%);border-radius:50%;background:#aaa1e6;box-shadow:0 0 0 4px #beb0ff10,0 0 13px #b3a1ff99}
    .rename{justify-content:flex-start;flex:0 1 auto;min-width:0;max-width:100%;border-radius:4px}
    .rename strong,.source-credit{white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
    .rename strong{display:block;min-width:0;font:800 16px/1.35 var(--body);letter-spacing:normal;padding-inline-end:2px}
    .rename:hover strong{text-decoration:underline;text-decoration-color:#ffffff77;text-underline-offset:3px}
    .source-credit{flex:none;max-width:72%;padding:3px 9px;border-radius:99px;background:#ffffff20;box-shadow:inset 0 0 0 1px #ffffff12;color:#ffffffcf;font:700 11.5px/1.35 var(--body);letter-spacing:-.01em;text-decoration:none}
    .source-credit[href]:hover{color:#fff;background:#ffffff35}
    .name-entry,.name-setting{cursor:text;min-width:0;width:100%;color:white;border:1px solid #ffffff30;background:#0003;border-radius:7px;padding:4px 7px;font:700 14px/1.4 var(--body)}
    .name-setting{padding:9px 10px}
    .name-entry:not([hidden]) + .source-credit,:host(.wide) .popout{display:none}
    :host(:not(.wide)) header{gap:7px;margin-bottom:5px}
    :host(:not(.wide)) header > button{width:30px;height:30px;background-color:#ffffff13;box-shadow:inset 0 0 0 1px #ffffff1e}
    :host(:not(.wide)) header > button:enabled:hover,.popout[aria-pressed=true]{background-color:#ffffff2b}
    :host(.wide) .identity{flex:1;max-width:100%;margin-right:auto}
    :host(.wide) .name-entry{max-width:340px}
    @container (max-width:365px){
      .identity{gap:6px;padding-left:13px}
      .rename strong{font-size:15px}
      .source-credit{padding:3px 7px;font-size:11px}
    }
    @container (max-width:333px){
      :host(:not(.wide)) header > button{width:28px;height:28px}
      .identity{flex-wrap:wrap;gap:3px 5px;padding-left:11px}
      .identity:before{top:9px;width:6px;height:6px;left:0}
      .rename strong{font-size:14px}
      .source-credit{max-width:100%;font-size:10.5px;padding:2px 5px}
    }
    :host(.mini){width:100vw;height:100vh}
    :host(.mini) section{height:100%;display:flex;flex-direction:column;border-radius:0}
    :host(.mini) .view{flex:1}
    :host(.mini) .rows{height:100%;max-height:none}
    :host(.floating){position:fixed;z-index:2147483600;left:var(--mini-x);top:var(--mini-y);width:410px;height:300px;min-width:min(265px,100vw - 16px);min-height:min(150px,100vh - 16px);max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);resize:both;overflow:hidden;border-radius:15px;box-shadow:0 18px 56px #0008,0 3px 10px #0003}
    :host(.floating) section{border-radius:inherit}
    :host(.floating) header{cursor:grab;touch-action:none;user-select:none}
    :host(.floating) header:active{cursor:grabbing}
    /* The sidebar and mini window share a palette independent of the large player. */
    :host(:not(.wide)) section{
      background:radial-gradient(115% 100% at 0 0,color-mix(in srgb,var(--card-color) 64%,#11121a),transparent 87%),
        linear-gradient(166deg,color-mix(in srgb,var(--card-color) 25%,var(--card-base)),var(--card-base) 70%,#111116)
    }
    :host([data-card=album]:not(.wide)) .bg{display:block;position:absolute;inset:-25%;width:150%;height:150%;object-fit:cover;filter:blur(40px) saturate(1.55) brightness(.55);z-index:-2;pointer-events:none}
    :host([data-card=album]:not(.wide)) section:before{content:"";position:absolute;inset:0;background:linear-gradient(140deg,#09081728,#090817ad);z-index:-1}
    :host(:not(.wide)) .identity:before,:host(.wide) .color-trigger{display:none}
    .color-trigger{position:absolute;left:-7px;top:0;height:22px;width:22px;border-radius:50%}
    .color-trigger:after{content:"";width:8px;height:8px;border-radius:50%;background:color-mix(in srgb,var(--card-color) 64%,white);box-shadow:0 0 0 4px #ffffff12,0 0 14px var(--card-color);transition:transform .2s}
    .color-trigger:hover:after,.color-trigger[aria-expanded=true]:after{transform:scale(1.32)}
    .palette{position:absolute;z-index:5;top:51px;left:11px;max-height:calc(100% - 58px);overflow:auto;width:min(266px,100% - 22px);padding:13px;border-radius:15px;background:#191a22f7;box-shadow:0 12px 30px #0008,inset 0 0 0 1px #fff2;backdrop-filter:blur(20px)}
    .swatches{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px;align-items:center}
    .swatches button{border-radius:50%;width:100%;max-width:34px;aspect-ratio:1;box-shadow:inset 0 0 0 1px #fff3;background:linear-gradient(140deg,var(--sample) 25%,var(--base));transition:transform .2s}
    .swatches button[data-value=album]{background:conic-gradient(#70cedc,#b96fd7,#ed6e76,#f2b351,#4ccd95,#70cedc)}
    .swatches button[data-value=custom]{background:var(--user-color)}
    .swatches button:hover{transform:scale(1.11)}
    .swatches button[aria-pressed=true]{outline:2px solid #fff;outline-offset:2px}
    .swatches button[aria-pressed=true]:after{content:"";width:7px;height:4px;border-left:2px solid white;border-bottom:2px solid white;transform:rotate(-45deg) translate(1px,-1px);filter:drop-shadow(0 1px 1px #0009)}
    .custom-color{display:flex;align-items:center;justify-content:space-between;gap:8px;font:600 13px var(--body);margin-top:13px;padding-top:10px;border-top:1px solid #fff2}
    .color-picker{width:46px;height:24px;border:none;background:none;padding:0}
    .color-picker::-webkit-color-swatch-wrapper{padding:0}
    .color-picker::-webkit-color-swatch{border-radius:7px;border:1px solid #fff4}

    /* Cinema layout. Controls have their own row so the artwork can slide past the lyrics. */
    .album-name{display:none}
    :host(.wide) section{overflow:clip}
    :host(.wide.cinema){--side:min(22vw,47vh,560px)}
    :host(.wide.cinema) section{padding:0 clamp(22px,5.5vw,150px);background:#0a0a0d}
    :host(.wide.cinema) section:before{background:linear-gradient(105deg,#08091212,#07081066),linear-gradient(180deg,#0004,transparent 43%,#0006)}
    :host(.wide.cinema) header{display:none}
    :host(.wide.cinema) .view{gap:5.6vw;padding:clamp(32px,5vh,72px) 0 0}
    :host(.wide.cinema) .meta{gap:clamp(9px,1.55vh,26px)}
    :host(.wide.cinema) .row{--rest:.98;line-height:1.12}
    :host(.wide.cinema) .album-name:not(:empty){display:block;font:500 clamp(11px,3.35cqw,17px)/1.35 var(--body);color:#ffffff95;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:3px}
    :host(.wide.cinema) .title{font-size:clamp(17px,7.2cqw,39px)}
    :host(.wide.cinema) .artist{font-size:clamp(12px,4.3cqw,22px)}
    .deck{display:grid;grid-template-columns:minmax(0,1fr) min(32vw,760px) minmax(0,1fr);align-items:end;gap:1.6vw;flex:none;padding:1.2vh 0 clamp(12px,2.2vh,38px)}
    .deck-info,.deck-right,.nudge{display:flex;align-items:center;min-width:0}
    .deck-info,.deck-right{gap:clamp(4px,.55vw,14px);min-height:clamp(46px,4.1vw,72px)}
    .deck-info .source-credit{min-width:0;max-width:100%;flex:0 1 auto;font-size:clamp(10px,.73vw,15px);padding:7px 11px;background:#ffffff15}
    .deck-info .source-credit:before{content:"";display:inline-block;width:.55em;height:.55em;border-radius:50%;background:var(--card-color);margin-right:.55em;vertical-align:.09em;box-shadow:0 0 7px var(--card-color)}
    .nudge{border:1px solid #ffffff13;border-radius:40px;background:#ffffff0d;flex:none;padding:1px 3px}
    .nudge button{width:24px;height:26px;border-radius:20px;color:#fffc;font-size:17px}
    .nudge .offset-value{font:600 11px var(--body);width:54px;font-variant-numeric:tabular-nums;white-space:nowrap}
    .nudge button:hover{background:#fff2;color:white}
    .deck-center{min-width:0;container-type:inline-size}
    .deck .transport{justify-content:center;gap:clamp(5px,1vw,24px);min-height:clamp(46px,4.1vw,72px)}
    .deck .transport button{width:clamp(30px,2.6vw,52px)}
    .deck .transport .play{width:clamp(42px,3.9vw,70px)}
    .deck .transport :is(.shuffle,.repeat){width:clamp(25px,2.25vw,44px)}
    .deck .clock{font-size:clamp(10px,.71vw,15px);margin-top:-4px}
    .deck-right{justify-content:flex-end}
    .deck-right>button{width:clamp(30px,2.45vw,46px);height:clamp(30px,2.45vw,46px);border-radius:50%;flex:none;transition:transform .18s,background .18s}
    .deck-right>button:hover{background:#fff2;transform:scale(1.07)}
    .deck-right>button svg{width:54%;height:54%}
    .deck-right .sound{width:min(8vw,174px);gap:6px;min-width:0}
    .deck-right .sound button{width:clamp(17px,1.4vw,28px)}
    .deck-right .volume{--track-h:3px}
    .deck-right .loud{display:none}
    .deck .swap{margin-left:.4vw}
    :host(.wide) .deck-right>.expand{background:transparent;box-shadow:none;color:inherit}
    :host(.wide) .deck .expand{order:1;margin-left:0}
    @media(max-height:650px){:host(.wide) header .expand{width:36px;height:36px}}
    :host(.wide) .expand svg{width:54%;height:54%;stroke-width:1.9}
    :host(.wide) .deck-right>.expand:enabled:hover{background:#fff2}
    :host(.wide) .expand:focus-visible{outline:2px solid currentColor;outline-offset:2px}
    @media(max-width:1160px){
      .nudge{display:none}
      .deck-right{gap:3px}
      .deck .transport{gap:5px}
    }
    @media(max-width:980px){
      .deck-right .volume{display:none}
      .deck-right .sound{width:20px}
      .deck .transport{gap:2px}
      :host(.wide.cinema) section{padding-inline:3.5vw}
      .deck-right>button,:host(.wide) .deck :is(.swap,.edit,.full){width:29px;height:29px}
    }
    @media(max-width:420px){:host(.wide) .expand{width:35px;height:35px}}

    /* All designs use the same live buttons and native, keyboard-accessible range. */
    .stop svg{fill:currentColor;stroke:none}
    .transport .stop{width:12%}
    .transport button:active{transform:scale(.94)}
    :host([data-buttons=disc]) .transport .play,.buttons [data-value=disc] i{background:white;color:#131319;box-shadow:0 4px 16px #0002}
    :host([data-buttons=glass]) .transport :is(.prev,.play,.next,.stop),.buttons [data-value=glass] i{background:linear-gradient(150deg,#ffffff38,#ffffff0b);box-shadow:inset 0 1px 0 #ffffff69,inset 0 0 0 1px #ffffff22,0 4px 12px #0002}
    :host([data-buttons=outline]) .transport :is(.prev,.next,.play,.stop) svg,.buttons [data-value=outline] svg{fill:none;stroke:currentColor;stroke-width:2.1}
    :host([data-buttons=outline]) .transport .play,.buttons [data-value=outline] i{box-shadow:inset 0 0 0 1.6px #ffffffbc}
    :host([data-buttons=color]) .transport .play,.buttons [data-value=color] i{background:color-mix(in srgb,var(--card-color) 52%,white);color:#100f18;box-shadow:0 3px 24px color-mix(in srgb,var(--card-color) 46%,transparent)}
    :host([data-buttons=square]) .transport :is(.play,.prev,.next,.stop),.buttons [data-value=square] i{background:#ffffff1c;border-radius:26%;box-shadow:inset 0 0 0 1px #fff2}
    :host([data-buttons=square]) .transport .play,.buttons [data-value=square] i{background:#fff;color:#111}
    :host(:not([data-buttons=classic])) .transport .play svg{width:52%;height:52%}
    :host(:not([data-buttons=classic])) .transport :is(.prev,.next,.stop) svg{width:58%;height:58%}
    :host([data-progress=dot]) .seek{--track-h:4px;--played:#fff}
    :host([data-progress=dot]) .seek::-webkit-slider-thumb{transform:scale(.8)}
    :host([data-progress=steps]) .seek{--track-h:12px;--played:#fff}
    :host([data-progress=steps]) .seek::-webkit-slider-runnable-track,.progress [data-value=steps] .track-sample{mask-image:repeating-linear-gradient(90deg,#000 0 3px,transparent 3px 5px);border-radius:3px}
    :host([data-progress=beam]) .seek{--track-h:5px;--played:color-mix(in srgb,var(--card-color) 45%,white)}
    :host([data-progress=beam]) .seek::-webkit-slider-runnable-track,.progress [data-value=beam] .track-sample{box-shadow:0 0 11px var(--card-color)}
    .stage,.progress{grid-template-columns:repeat(2,minmax(0,1fr))}
    .button-sample,.layout-sample{height:42px;display:flex;align-items:center;justify-content:center;gap:4px;color:#fff;margin-bottom:5px}
    .button-sample svg{width:13px;height:13px;fill:currentColor;stroke:none}
    .button-sample i{width:26px;height:26px;border-radius:50%;display:grid;place-items:center}
    .layout-sample{background:#0003;border-radius:7px;gap:8px;position:relative}
    .layout-sample i:first-child{width:22px;height:22px;border-radius:4px;background:linear-gradient(135deg,#ffdfb1,#c86577 50%,#6851a1)}
    .layout-sample i+i{width:44px;height:20px;background:repeating-linear-gradient(#ffffffb8 0 3px,transparent 3px 7px)}
    .stage [data-value=cinema] .layout-sample{padding-bottom:6px}
    .stage [data-value=cinema] .layout-sample:after{content:"";position:absolute;width:60%;height:2px;bottom:5px;background:#fff8}
    .stage [data-value=side] .layout-sample{flex-direction:row-reverse}
    .track-sample{position:relative;display:block;width:90%;height:3px;border-radius:10px;margin:14px auto 17px;background:linear-gradient(90deg,#fff 58%,#fff4 58%)}
    .progress [data-value=dot] .track-sample:after{content:"";position:absolute;left:58%;top:50%;transform:translate(-50%,-50%);width:9px;height:9px;background:#fff;border-radius:50%}
    .progress [data-value=steps] .track-sample{height:9px;margin-block:11px 14px}
    .progress [data-value=beam] .track-sample{background:linear-gradient(90deg,color-mix(in srgb,var(--card-color) 50%,white) 58%,#fff4 58%)}
    @media(prefers-reduced-motion:reduce){.color-trigger:after,.swatches button,.deck-right>button,:host(.wide) .expand{transition:none}}

    /* Fade the controls in place. Some service footers also contain the only artwork. */
    :host(.wide.cinema) .deck,
    :host(.wide:not(.cinema)) header,
    :host(.wide:not(.cinema)) :is(.transport,.timeline,.sound,.second-seek,.deck .actions),
    :host(.wide) .video-bar{transition:opacity .18s ease-out}
    :host(.wide.cinema.controls-idle) .deck,
    :host(.wide.controls-idle:not(.cinema)) header,
    :host(.wide.controls-idle:not(.cinema)) :is(.transport,.timeline,.sound,.second-seek,.deck .actions),
    :host(.wide.controls-idle) .video-bar{
      opacity:0;pointer-events:none!important;transition:opacity .34s ease-in-out
    }
    :host(.wide.service) .deck{
      transition:background-color .28s,border-color .28s,box-shadow .28s
    }
    :host(.wide.service.controls-idle) .deck{
      background-color:transparent;border-color:transparent;box-shadow:none
    }
    :host(.wide) .rows.prelude .row:first-of-type,.rows.prelude .row:first-of-type{
      color:var(--ink,#fff);opacity:.88;filter:none;transform:none
    }
    /* Lyrics and cover controls stay independent from the editor palette. */
    :host(.wide.cinema){--side:var(--art-width)}
    :host(.wide.cinema) .row{--rest:inherit;line-height:var(--cinema-leading)}
    :host(.wide) .rows:not(.no-lyrics){mask-image:linear-gradient(transparent,#000 var(--edge-fade) calc(100% - var(--edge-fade)),transparent)}
    :host(.wide) .lines{width:var(--text-width);margin-inline:auto}
    :host(.wide) .row{word-spacing:var(--word-space);font-style:var(--slant);text-transform:var(--letter-case)}
    :host(.wide) .row:not([aria-current=true]){color:var(--futureColor)}
    :host(.wide) .row.past:not([aria-current=true]){color:var(--pastColor)}
    :host(.wide:not(.no-sweep)) .row[aria-current=true] .word{color:color-mix(in srgb,var(--pendingColor) var(--word-alpha),transparent)}
    :host(.wide) .row[aria-current=true] .word:after{color:var(--wordColor)}
    :host(.wide) .row[aria-current=true] .word.now:after{color:var(--activeColor)}
    :host(.wide[data-highlight=stripe]) .row,:host(.wide[data-highlight=plate]) .row{padding-inline:.3em}
    :host(.wide[data-highlight=stripe]) .row[aria-current=true]{box-shadow:inset .075em 0 var(--accentColor)}
    :host(.wide[data-highlight=plate]) .row[aria-current=true]{background:linear-gradient(115deg,color-mix(in srgb,var(--accentColor) 18%,transparent),#ffffff06);border-radius:.36em;box-shadow:inset 0 0 0 1px #ffffff17}
    :host(.wide[data-highlight=under]) .row[aria-current=true]{box-shadow:inset 0 -3px var(--accentColor)}
    :host(.wide) .bg{filter:blur(var(--art-blur)) saturate(var(--art-sat))}
    :host(.wide) section:after{content:"";position:absolute;inset:0;pointer-events:none;background:black;opacity:var(--shade-level);z-index:-1}
    :host(.wide) .title{color:var(--titleColor)}
    :host(.wide) .artist{color:var(--artistColor)}
    :host(.wide) .cover{border-radius:var(--art-radius)}
    :host(.wide[data-artshape=circle]) .cover,:host(.wide[data-artshape=vinyl]) .cover{border-radius:50%}
    :host(.wide[data-artshape=vinyl]) .cover{background:repeating-radial-gradient(#151518 0 1px,#242427 1px 2px,#101013 2px 4px);box-shadow:0 12px 24px #0006,inset 0 0 0 2px #fff3}
    :host(.wide[data-artshape=vinyl]) .art{inset:21%;width:58%;height:58%;border-radius:50%}
    :host(.wide[data-artshape=vinyl]) .cover:before{content:"";position:absolute;inset:0;background:conic-gradient(from 20deg,#fff0 4%,#fff2 15%,#fff0 24% 52%,#fff2 63%,#fff0 80%)}
    :host(.wide[data-artshape=vinyl]) .cover:after{content:"";position:absolute;width:6%;aspect-ratio:1;border-radius:50%;background:#18181a;box-shadow:0 0 0 2px #ffffff66;pointer-events:none}
    :host(.wide[data-artshape=vinyl]) .cover-control{z-index:2}
    :host(.wide:not(.showArtist)) .artist,:host(.wide.cinema:not(.showAlbum)) .album-name:not(:empty),
    :host(.wide:not(.showClock)) .clock,:host(.wide:not(.showSound)) .sound,
    :host(.wide:not(.showShuffle)) .shuffle,:host(.wide:not(.showRepeat)) .repeat{display:none}
    :host(.wide.text-only) .meta,:host(.wide.text-only) .swap{display:none}
    :host(.wide.text-only) .view{grid-template-columns:100%;grid-template-areas:"lyrics";max-width:1450px;width:100%;align-self:center}
    :host(.wide) .transport button:not([aria-pressed=true]):not(.play),:host(.wide) .sound{color:var(--controlColor)}
    :host(.wide[data-buttons=outline]) .play,:host(.wide[data-buttons=classic]) .play,:host(.wide[data-buttons=glass]) .play{color:var(--controlColor)}
    :host(.wide[data-buttons=color]) .transport .play,.buttons [data-value=color] i{background:var(--accentColor);color:var(--button-ink);box-shadow:0 3px 22px color-mix(in srgb,var(--accentColor) 36%,transparent)}
    :host(.wide.accent-set) .transport button[aria-pressed=true]{color:var(--accentColor)}
    :host(.wide[data-rail=capsule]) :is(.transport,.panel-row:not(:empty)){
      border-radius:999px;background:color-mix(in srgb,var(--railColor) var(--rail-opacity),transparent);
      box-shadow:inset 0 0 0 1px #ffffff25
    }
    :host(.wide[data-rail=frost]) :is(.transport,.panel-row:not(:empty)){
      border-radius:var(--rail-radius);backdrop-filter:blur(14px);
      background:linear-gradient(165deg,color-mix(in srgb,var(--railColor) var(--rail-opacity),transparent),
        color-mix(in srgb,var(--railColor) calc(var(--rail-opacity) * .22),transparent));
      box-shadow:inset 0 1px #ffffff35,0 8px 18px #0002
    }
    :host(.wide[data-progress]) .seek{--track-h:min(20px,var(--bar-height));--played:var(--barColor)}
    :host(.wide[data-progress=wave]) .seek::-webkit-slider-runnable-track,.progress [data-value=wave] .track-sample{clip-path:var(--wave-shape)}
    :host(.wide[data-progress=tape]) .seek::-webkit-slider-runnable-track,.progress [data-value=tape] .track-sample{border-radius:1px;mask-image:repeating-linear-gradient(90deg,black 0 8px,transparent 8px 10px)}
    .progress [data-value=wave] .track-sample,.progress [data-value=tape] .track-sample{height:15px;margin-block:8px 11px}
    :host(.wide[data-progress=beam]) .seek::-webkit-slider-runnable-track{box-shadow:0 0 11px color-mix(in srgb,var(--barColor) 62%,transparent)}
    :host(:not(.mini):not(.wide)) section{border-radius:var(--card-radius)}
    :host(:not(.mini):not(.wide)) .rows{height:var(--card-height)}
    :host(:not(.wide)) .row{font-size:var(--card-size)}
    :host(:not(.wide).cardFont) .row{font-family:var(--face);font-weight:var(--fw);letter-spacing:var(--tracking);font-style:var(--slant);text-transform:var(--letter-case)}
    :host(:not(.wide):not(.cardLens)) .lens{display:none}
    :host(:not(.wide).cardFont) .row[aria-current=true] .word:after{color:var(--wordColor)}
    /* Theme studio */
    .drawer nav button{height:clamp(52px,8vh,68px)}
    .drawer .stage{grid-template-columns:repeat(3,minmax(0,1fr))}
    .stage [data-value=focus] .layout-sample i:first-child{display:none}
    .stage [data-value=focus] .layout-sample i+i{width:70%}
    .drawer .meter+.choice-grid,.drawer .choice-grid+.meter{margin-top:10px}
    .order-preview,.move-control,.line-tools{display:flex;align-items:center;gap:5px;margin-bottom:10px}
    .order-preview button,.move-control button,.line-tools button{background:#ffffff0d;border-radius:9px;min-width:0;flex:1;height:38px}
    .order-preview button[aria-pressed=true]{background:#ffffff26;box-shadow:inset 0 0 0 1px #fff8}
    .order-preview button:is([data-control=play],[data-control=prev],[data-control=next],[data-control=stop]) svg{stroke:none;fill:currentColor}
    .move-control button{flex:0 0 40px;font-size:20px;height:30px}
    .move-control span{text-align:center;flex:1;font-size:13px;font-weight:600}
    .line-tools button{font-size:12px;font-weight:600;padding:3px}
    .line-tools .stamp-now{flex:1.4;background:#ffffff1f}
    .drawer .design-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    .drawer .design-grid+p{margin-top:10px}
    .new-profile{
      background:transparent;border:1.5px dashed #ffffff47;border-radius:14px;min-width:0;padding:10px;
      flex-direction:column;justify-content:center;align-items:center;text-align:center;gap:12px;
      color:#ffffffdb;font:700 13px/1.3 var(--body);transition:color .2s,border-color .2s
    }
    .new-profile svg{width:32px;height:32px;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;fill:none}
    .new-profile:is(:hover,[aria-expanded=true]){color:var(--green);border-color:var(--green);background:transparent}
    .profile-line{flex-wrap:wrap;margin-top:10px}
    .profile-form input{min-width:80px}
    .profile-transfer textarea{display:block;width:100%;margin:10px 0;height:80px;resize:vertical;user-select:text;padding:9px;
      background:#0003;outline-offset:1px;color:white;font:12px/1.4 monospace;border-radius:9px;overflow-wrap:anywhere;border:1px solid #fff2}
    .transfer-hint{font:500 12px/1.5 var(--body);color:#fffc}
    .profile-list button:hover,.profile-line button:hover{filter:brightness(1.25)}
    @media(max-width:440px){.new-profile{font-size:11px;gap:6px;padding:6px}.new-profile svg{width:25px;height:25px}}
    .theme-tile{position:relative;display:flex;flex-direction:column;align-items:stretch;gap:8px;padding:6px 6px 9px;border-radius:14px;box-shadow:inset 0 0 0 1px #ffffff14;background:#ffffff08;min-width:0}
    .theme-tile:hover{background:#ffffff12}
    .theme-tile[aria-pressed=true]{background:color-mix(in srgb,var(--sample) 12%,transparent);box-shadow:inset 0 0 0 1.5px var(--sample)}
    .theme-tile[aria-pressed=true]:after{content:"✓";position:absolute;top:9px;right:9px;color:white;background:#09090b99;font-size:12px;border-radius:50%;width:20px;height:20px;display:grid;place-items:center}
    .theme-tile b{display:flex;align-items:center;gap:7px;text-align:left;font:700 13px/1.2 var(--body);padding:0 5px}
    .theme-tile b:before,[data-apply-profile]:before{content:"";width:8px;height:8px;background:var(--sample);border-radius:50%;flex:none}
    .mini-scene{display:block;width:100%;height:auto;aspect-ratio:16/9;border-radius:8px;overflow:hidden}
    .mini-scene svg{width:100%;height:100%;display:block;stroke:none}
    .profile-line,.profile-list>div,.profile-hint,.paint-field,.paint-field label{display:flex;align-items:center;gap:8px;min-width:0}
    .profile-name,.hex{border:1px solid #ffffff1c;background:#1112188c;border-radius:8px;cursor:text;padding:9px 10px;color:#fff;font:600 13px var(--body);min-width:0;user-select:text}
    .profile-name,.profile-list button:first-child,.paint-field label{flex:1}
    .profile-line button,.profile-list button,.profile-undo,.profile-hint button,.paint-field button{border-radius:9px;background:#ffffff12;padding:9px;font:700 12px var(--body)}
    .profile-line .profile-save{background:#fafafa;color:#16161b}
    .profile-list>div,.profile-undo,.profile-hint:not(:empty){margin-top:8px}
    .profile-list{max-height:150px;overflow:auto;scrollbar-width:thin}
    .profile-list button:first-child{min-width:0;justify-content:flex-start;gap:8px;overflow-wrap:anywhere;text-align:left}
    .profile-list button:first-child:before{background:var(--swatch-color)}
    .profile-list button[aria-pressed=true]{box-shadow:inset 0 0 0 1px var(--swatch-color)}
    .profile-list button+button{width:34px;font-size:17px;padding:5px}
    .profile-hint{font-size:12px;color:#fffc;overflow-wrap:anywhere}
    .paint-field{min-height:45px;font-size:13px;font-weight:600}
    .paint-field+.paint-field{border-top:1px solid #ffffff0b}
    .paint-field label{cursor:pointer}
    .paint-field input[type=color]{border:none;background:transparent;width:30px;height:30px;flex:none;padding:0}
    .paint-field input[type=color]::-webkit-color-swatch-wrapper{padding:0}
    .paint-field input[type=color]::-webkit-color-swatch{border-radius:9px;border:1px solid #fff3}
    .paint-field button{font-size:17px;width:28px;height:28px}
    .hex{width:80px;text-transform:uppercase;font:12px Consolas,monospace;padding:7px 8px}
    @media(max-width:500px){
     .theme-tile b{font-size:11px;padding:0;gap:4px}
     .profile-line,.paint-field,.paint-field label{gap:4px}.paint-field{font-size:11px}
     .paint-field input[type=color]{width:21px;height:21px}.hex{width:61px;padding:6px 3px}
     .drawer .stage{grid-template-columns:1fr 1fr}.drawer nav button{height:52px}
     .profile-line{flex-wrap:wrap}.profile-name{min-width:85px;font-size:11px}
     .drawer .design-grid{gap:5px}
    }
    /* Desktop layouts share playback state, editor and keyboard controls. */
    .hero,.hero-play,.thumbnail,.song-tabs,.song-info{display:none}
    :host(.service){
     --gutter:clamp(26px,5vw,120px);--side:min(calc(var(--art-width)*1.4),58vh,36vw);
     --dock-size:clamp(62px,9vh,108px);--unit:clamp(25px,2.55vw,46px);
     --main:clamp(37px,3.5vw,65px);--keys:clamp(4px,.7vw,18px)
    }
    :host(.service) section{padding:0;gap:0}
    :host(.service) header{padding:clamp(40px,4vh,50px) 2.6vw 4px;gap:8px}
    :host(.service:fullscreen) header{padding-top:16px}
    :host(.service:not(:fullscreen)) header{padding-inline:max(66px,3vw) max(158px,3vw)}
    :host(.service) header :is(.swap,.edit,.full,.expand){width:34px;height:34px}
    :host(.service) header .rename strong{font-size:14px}
    :host(.service) .view{margin-inline:var(--gutter);gap:5vw;padding:1vh 0 3vh}
    :host(.service) .meta{gap:clamp(7px,1.65vh,23px)}
    :host(.service) .title{font-size:clamp(16px,5.5cqw,34px)}
    :host(.service) .artist{font-size:clamp(13px,4.3cqw,23px)}
    :host(.service) .transport .play{width:var(--main)}
    :host(.service) .transport button{width:var(--unit)}
    :host(.service) .transport :is(.repeat,.shuffle){width:calc(var(--unit)*.8)}
    :host(.service) .transport{justify-content:center;gap:var(--keys);min-height:unset}
    :host(.service) .save[aria-pressed=true]{color:var(--accentColor)}
    :host(.service) .transport button[aria-pressed=true]{color:var(--accentColor)}
    :host(.service) .deck{
     display:grid;align-items:center;grid-template-areas:"meta keys volume";grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);
     min-height:var(--dock-size);position:relative;padding:7px 2vw;gap:1.8vw;isolation:isolate
    }
    :host(.service) .deck-info,:host(.service) .deck-right{display:none}
    :host(.service) .deck-center{display:contents;container-type:normal}
    :host(.service) .deck .transport{grid-area:keys}
    :host(.service) .deck .sound{grid-area:volume;justify-self:end;width:clamp(86px,11vw,208px);gap:9px}
    :host(.service) .deck .mute{width:clamp(18px,1.4vw,26px)}
    :host(.service) .deck .volume{--track-h:3px}
    :host(.service) .deck .loud{display:none}
    :host(.service) .deck .byline{grid-area:meta;margin:0;gap:12px}
    :host(.service) .deck .thumbnail{display:block;object-fit:cover;width:calc(var(--dock-size)*.62);aspect-ratio:1;border-radius:5px}
    :host(.service) .deck .caption{flex:0 1 auto}
    :host(.service) .deck .title{font:700 clamp(14px,1vw,22px)/1.2 var(--body);letter-spacing:0}
    :host(.service) .deck .artist{font:500 clamp(12px,.9vw,18px)/1.2 var(--body)}
    :host(.service) .deck .actions{gap:4px}
    :host(.service) .deck .actions button{height:31px;background:transparent}
    :host(.service) .deck .actions button:hover{background:#ffffff1f}
    :host(.service) .deck .options{left:0;right:auto}
    :host(.service) .deck .timeline{position:absolute;inset:-11px 0 auto}
    :host(.service) .deck .seek{height:22px}
    :host(.service) .deck .clock{margin:-6px 12px 0;font-size:clamp(11px,.8vw,15px);pointer-events:none}
    :host(.service) .deck .seek::-webkit-slider-runnable-track{border-radius:0}
    :host(.service) .deck .timeline{z-index:1;pointer-events:none}
    :host(.service) .deck .timeline .seek{pointer-events:auto}
    :host(.service) .pane-away{visibility:hidden;pointer-events:none}
    :host(.service) .song-info{display:block;grid-area:lyrics;align-self:stretch;min-width:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
    .song-info div{padding:16px 8px;border-bottom:1px solid #ffffff1f;overflow-wrap:anywhere}
    .song-info strong,.song-info span{display:block;font-size:clamp(15px,1.2vw,24px)}
    .song-info span{margin-top:4px;font-size:clamp(13px,1vw,22px);opacity:.65}
    :host(:is([data-skin=youtube],[data-skin=tidal],[data-skin=qobuz])) .song-tabs{
     display:flex;grid-area:tabs;align-self:end;border-bottom:1px solid #ffffff30
    }
    .song-tabs button{flex:1;padding:14px 0;color:#fff9;font-weight:700;font-size:clamp(12px,1.05vw,20px);border-bottom:2px solid transparent}
    .song-tabs button[aria-pressed=true]{color:#fff;border-color:currentColor}
    .song-tabs button:hover{color:white;background:#ffffff0b}
    :host(:is([data-skin=youtube],[data-skin=qobuz])) .view{
     grid-template-rows:auto minmax(0,1fr);row-gap:1.3vh;grid-template-areas:"tabs player" "lyrics player"
    }
    :host(.player-left:is([data-skin=youtube],[data-skin=qobuz])) .view{grid-template-areas:"player tabs" "player lyrics"}
    :host(.service:not(.flat):is([data-skin=apple],[data-skin=amazon],[data-skin=vk],[data-skin=yandex])) .tint{opacity:.36}
    :host(.service:is([data-skin=apple],[data-skin=amazon],[data-skin=vk],[data-skin=yandex])) .bg[hidden]+.tint{opacity:1}

    /* SoundCloud and Bandcamp use a track heading and progress display beside the sleeve. */
    :host(:is([data-skin=cloud],[data-skin=bandcamp])){--gutter:6vw;--side:min(calc(var(--art-width)*1.5),57vh,36vw)}
    :host(:is([data-skin=cloud],[data-skin=bandcamp])) .view{
     grid-template-areas:"hero player" "lyrics player";grid-template-rows:auto minmax(0,1fr);row-gap:2vh;padding-top:3vh
    }
    :host(.player-left:is([data-skin=cloud],[data-skin=bandcamp])) .view{grid-template-areas:"player hero" "player lyrics"}
    :host(:is([data-skin=cloud],[data-skin=bandcamp])) .hero{grid-area:hero;min-width:0;display:grid;gap:clamp(10px,3vh,49px);container-type:inline-size}
    :host(:is([data-skin=cloud],[data-skin=bandcamp])) .hero-play{display:flex;border-radius:50%;width:clamp(47px,10cqw,100px);aspect-ratio:1;background:var(--accentColor);color:white;flex:none}
    .hero-play svg{width:52%;height:52%;fill:currentColor;stroke:none}
    .hero-play:hover{filter:brightness(1.1)}
    .hero .options{top:calc(100% + 6px);bottom:auto}
    .hero .title{letter-spacing:-.01em}
    .hero .byline{margin-top:0;gap:clamp(10px,1.3vw,30px)}
    :host(:is([data-skin=cloud],[data-skin=bandcamp])) .cover{box-shadow:0 3px 30px #0003}
    :host(:is([data-skin=cloud],[data-skin=bandcamp])) .deck{min-height:clamp(52px,7.2vh,84px);padding:5px var(--gutter);grid-template-areas:"keys space volume";grid-template-columns:auto 1fr auto}
    :host([data-skin=cloud]) .deck{background:#222224;border-top:1px solid #ffffff1c}
    :host([data-skin=cloud]) .caption{display:flex;align-items:start;flex-direction:column-reverse;gap:5px}
    :host([data-skin=cloud]) .link{background:#080808e8;padding:4px 9px;font-family:Arial,sans-serif;font-weight:400}
    :host([data-skin=cloud]) .title{font-size:clamp(20px,4.7cqw,50px)}
    :host([data-skin=cloud]) .artist{font-size:clamp(14px,2.7cqw,31px)}
    :host([data-skin=cloud][data-progress=wave]) .seek{
     --track-h:min(14vh,calc(var(--bar-height)*3.3));--remaining:#ffffffbf;height:var(--track-h)
    }
    :host([data-skin=cloud]) .hero .clock{margin-top:4px;font:500 clamp(11px,1.8cqw,18px) Arial}
    :host([data-skin=cloud]) .clock span{background:#141414;color:#eee;padding:3px 5px}
    :host([data-skin=cloud]) .clock .elapsed{color:var(--accentColor)}
    :host([data-skin=cloud]) .rows{border-top:1px solid #ffffff2a}
    .second-seek{display:none}
    :host([data-skin=cloud]) .second-seek{display:flex;align-items:center;gap:1vw;grid-area:space;color:#ddd;font-size:12px;font-variant-numeric:tabular-nums}
    :host([data-skin=cloud]) .second-seek .slim-seek{--track-h:3px;--played:var(--barColor)}
    :host([data-skin=cloud]:not(.showClock)) .second-seek span{display:none}
    :host([data-skin=cloud]) .slim-seek::-webkit-slider-thumb{background:var(--barColor);transform:scale(.65)}
    :host([data-skin=cloud]) .hero .seek{--wave-shape:var(--wave-detail)}
    :host([data-skin=bandcamp]) section{background:#fff}
    :host([data-skin=bandcamp]) .tint{opacity:1}
    :host([data-skin=bandcamp]) :is(header,.hero,.deck,.empty){color:#22272d}
    :host([data-skin=bandcamp]) :is(header>button,.source-credit,.actions button){background:#14181d0d;box-shadow:none;color:#14252c}
    :host([data-skin=bandcamp]) .hero-play{border-radius:4px;width:clamp(38px,7cqw,74px);background:#30373e}
    :host([data-skin=bandcamp]) .caption .title{font:700 clamp(21px,5.6cqw,49px)/1.2 Arial}
    :host([data-skin=bandcamp]) .caption .artist{font:500 clamp(14px,3cqw,27px)/1.3 Arial}
    :host([data-skin=bandcamp]) .hero{gap:12px}
    :host([data-skin=bandcamp]) .hero .clock{color:#394449;font-size:13px}
    :host([data-skin=bandcamp]) .deck{border-top:1px solid #12233721}
    :host([data-skin=bandcamp]) input[type=range]{--remaining:#26333f30;--played:var(--barColor)}
    :host([data-skin=bandcamp]) input[type=range]::-webkit-slider-thumb{background:var(--accentColor)}
    :host([data-skin=bandcamp]) .options{color:#fff}
    :host([data-skin=bandcamp]) .row{font-family:var(--face)}

    /* Yandex floating bar, cover-coloured backdrop and a yellow disc. */
    :host([data-skin=yandex]){--gutter:7vw;--side:min(calc(var(--art-width)*1.58),55vh,36vw);--main:clamp(38px,5.8vh,67px);--keys:1.2vw}
    :host([data-skin=yandex]) .deck{background:#181819ec;margin:0 2vw 2.4vh;box-shadow:0 14px 36px #0003;border-radius:18px;padding-block:11px 7px}
    :host([data-skin=yandex]) .deck .timeline{left:16px;right:16px}
    :host([data-skin=yandex]) .deck .clock{margin:-3px 0 0;position:absolute;width:31%;left:34.5%}
    :host([data-skin=yandex]) .deck .play{box-shadow:none}
    :host([data-skin=yandex]) .save[aria-pressed=true]{color:#ff3656}
    :host([data-skin=yandex]) .deck .thumbnail{border-radius:8px}
    :host([data-skin=yandex]) .view{column-gap:7vw}
    :host([data-skin=yandex]) .row[aria-current=true]{font-weight:var(--fw)}

    /* Wide lyrics view with a small corner track card and full-width progress. */
    :host([data-skin=spotify]){--gutter:4vw;--keys:1.1vw;--main:clamp(42px,4vw,72px)}
    :host(.wide.service[data-skin=spotify]) .view{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);grid-template-areas:"player" "lyrics";gap:1vh;padding-block:1vh 2vh}
    :host([data-skin=spotify]) .meta{flex-direction:row;align-items:center;width:min(50vw,670px);gap:16px;justify-self:end}
    :host(.player-left[data-skin=spotify]) .meta{justify-self:start}
    :host([data-skin=spotify]) .cover{width:clamp(44px,calc(var(--art-width)*.22),9vh)}
    :host([data-skin=spotify]) .byline{flex:1;margin-top:0}
    :host([data-skin=spotify]) .caption{flex:0 1 auto}
    :host([data-skin=spotify]) .options{bottom:auto;top:calc(100% + 6px);left:0;right:auto}
    :host([data-skin=spotify]) .meta{z-index:2}
    :host([data-skin=spotify]) .title{font-size:clamp(16px,1.6vw,30px)}
    :host([data-skin=spotify]) .artist{font-size:clamp(13px,1.2vw,22px)}
    :host([data-skin=spotify]) .rows{width:80%;justify-self:center}
    :host([data-skin=spotify]) .deck{margin:0 var(--gutter) 1.5vh;min-height:11vh;padding:2vh 0 .5vh}
    :host([data-skin=spotify]) .deck .clock{margin:0;font-size:clamp(12px,1vw,22px)}
    :host([data-skin=spotify]) .deck .sound{align-self:center}

    /* Music.app places transport and volume directly below the sleeve. */
    :host([data-skin=apple]){--side:min(calc(var(--art-width)*1.35),calc(100vh - 298px),49vh,34vw);--gutter:8vw}
    :host([data-skin=apple]) .view{gap:7vw}
    :host([data-skin=apple]) .title{font-size:clamp(16px,5.6cqw,35px);letter-spacing:-.035em}
    :host([data-skin=apple]) .artist{font-size:clamp(13px,4.6cqw,28px);opacity:.87}
    :host([data-skin=apple]) .transport{justify-content:space-between;gap:0}
    :host([data-skin=apple]) .transport button{width:16cqw}
    :host([data-skin=apple]) .transport .play{width:19cqw}
    :host([data-skin=apple]) .transport :is(.shuffle,.repeat,.stop){width:10cqw;opacity:.78}
    :host([data-skin=apple]) .seek{--track-h:calc(var(--bar-height)*1.5)}
    :host([data-skin=apple]) .clock{margin-top:-1px}
    :host([data-skin=apple]) .cover{box-shadow:0 18px 38px -10px #0007}

    /* YouTube Music: red edge, time adjacent to left transport, centred metadata. */
    :host([data-skin=youtube]){--gutter:7vw;--side:min(calc(var(--art-width)*1.8),62vh,40vw);--keys:.55vw}
    :host([data-skin=youtube]) .view{padding:2vh 0 5vh;column-gap:7vw}
    :host([data-skin=youtube]) .song-tabs{letter-spacing:.04em;text-transform:uppercase}
    :host([data-skin=youtube]) .song-tabs button{text-transform:uppercase;font-size:clamp(11px,.92vw,18px)}
    :host([data-skin=youtube]) .deck{background:#212121;grid-template-areas:"keys meta volume";grid-template-columns:1fr minmax(0,1fr) 1fr}
    :host([data-skin=youtube]) .deck .transport{justify-self:start}
    :host([data-skin=youtube]) .deck .byline{justify-content:center}
    :host([data-skin=youtube]) .deck .thumbnail{width:clamp(33px,4.7vh,62px);border-radius:2px}
    :host([data-skin=youtube]) .deck .clock{position:absolute;left:21vw;top:calc(var(--dock-size)*.5 + 4px);font-size:13px;margin:0;display:flex;gap:5px}
    :host([data-skin=youtube]) .deck .clock:before{content:"/";order:1}
    :host([data-skin=youtube]) .deck .duration{order:2}
    :host([data-skin=youtube]) .seek::-webkit-slider-thumb{background:var(--accentColor)}
    :host([data-skin=youtube]) .seek{--track-h:calc(var(--bar-height)*.6)}
    :host([data-skin=youtube]) .cover{box-shadow:none}
    :host([data-skin=youtube]) .actions .more svg{transform:rotate(90deg)}

    /* Deezer: song data over the centre scrubber, transport on the left. */
    :host([data-skin=deezer]){--side:min(calc(var(--art-width)*1.25),45vh,30vw);--gutter:9vw}
    :host([data-skin=deezer]) .deck{background:#141417;grid-template-columns:1fr 39vw 1fr;grid-template-rows:auto auto;gap:0 2vw;
     grid-template-areas:"keys meta volume" "keys time volume";padding:9px 2.2vw}
    :host([data-skin=deezer]) .deck .thumbnail{display:none}
    :host([data-skin=deezer]) .deck .transport{justify-self:start}
    :host([data-skin=deezer]) .deck .caption{display:flex;align-items:center;gap:7px}
    :host([data-skin=deezer]) .deck .artist{margin:0}
    :host([data-skin=deezer]) .deck .artist:before{content:"·  "}
    :host([data-skin=deezer]) .deck .byline{justify-content:space-between;gap:2px}
    :host([data-skin=deezer]) .deck .timeline{position:static;grid-area:time;display:grid;align-items:center;grid-template-columns:auto 1fr auto;gap:9px}
    :host([data-skin=deezer].showClock) .deck .clock{display:contents}
    :host([data-skin=deezer]) .elapsed{grid-column:1;grid-row:1}
    :host([data-skin=deezer]) .seek{grid-column:2;grid-row:1}

    /* TIDAL: centred tabs, generous negative space, album in the dock. */
    :host(.wide.service[data-skin=tidal]) .view{grid-template-columns:1fr;grid-template-areas:"tabs" "lyrics";grid-template-rows:auto minmax(0,1fr);gap:3vh}
    :host([data-skin=tidal]) .meta,:host([data-skin=tidal]) .swap{display:none}
    :host([data-skin=tidal]) .song-tabs{width:min(56vw,840px);justify-self:center}
    :host([data-skin=tidal]) .rows,:host([data-skin=tidal]) .song-info{width:min(72vw,1470px);justify-self:center}
    :host([data-skin=tidal]) .deck{background:#060606;padding-block:12px 4px}
    :host([data-skin=tidal]) .deck .clock{position:absolute;width:38%;left:31%;margin:1px 0}
    :host([data-skin=tidal]) .deck .thumbnail{border-radius:1px}
    :host([data-skin=tidal]) .deck .timeline{top:-11px}

    /* VK: distinct elevated panels with controls between the cover and volume. */
    :host([data-skin=vk]){--side:min(calc(var(--art-width)*1.38),calc(100vh - 275px),35vw,51vh);--gutter:8vw;--unit:9.8cqw;--main:14cqw;--keys:4.3cqw}
    :host([data-skin=vk]) .view{column-gap:2.4vw;padding-block:2.5vh 5vh}
    :host([data-skin=vk]) .meta{padding:clamp(10px,1.5vw,32px);border-radius:23px;background:#ffffff0d;box-shadow:inset 0 0 0 1px #ffffff19,0 12px 47px #0002;gap:1.25vh}
    :host([data-skin=vk]) .rows{background:#0e121c8a;border-radius:23px;padding:0 3vw;mask-image:none;box-shadow:inset 0 0 0 1px #ffffff13}
    :host([data-skin=vk]) .rows .row:not([aria-current=true]){font-weight:min(500,var(--fw))}
    :host([data-skin=vk]) .deck{display:none}
    :host([data-skin=vk]) .sound{width:80%;align-self:center}

    /* Amazon: centred title block below the cover and a wide lower transport. */
    :host([data-skin=amazon]){--gutter:8vw;--side:min(calc(var(--art-width)*1.3),43vh,32vw);--keys:1.4vw;--main:clamp(41px,4.1vw,72px)}
    :host([data-skin=amazon]) .meta{align-items:center}
    :host([data-skin=amazon]) .byline{flex-direction:column;width:100%;gap:9px}
    :host([data-skin=amazon]) .caption{max-width:100%;flex:none}
    :host([data-skin=amazon]) .link{margin-inline:auto}
    :host([data-skin=amazon]) .actions button{height:30px}
    :host([data-skin=amazon]) .deck{margin:0 5vw;padding-bottom:clamp(43px,6vh,86px)}
    :host([data-skin=amazon]) .deck .timeline{inset:auto 12vw 2vh}
    :host([data-skin=amazon]) .deck .clock{margin:-2px 0 0}
    :host([data-skin=amazon]) .seek::-webkit-slider-thumb{background:var(--barColor)}

    /* Qobuz: numbered cue list, album detail and fine rules. */
    :host([data-skin=qobuz]){--gutter:6.5vw;--side:min(calc(var(--art-width)*1.36),45vh,32vw)}
    :host([data-skin=qobuz]) .view{padding:1.5vh 0 4vh}
    :host([data-skin=qobuz].showAlbum) .album-name:not(:empty){display:block;margin-top:6px;color:var(--artistColor);opacity:.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    :host([data-skin=qobuz]) .deck{background:#111214;min-height:max(9vh,62px);padding-bottom:4px}
    :host([data-skin=qobuz]) .deck .timeline{inset:-11px 3vw auto}
    :host([data-skin=qobuz]) .deck .clock{margin:2px 0 0}
    :host([data-skin=qobuz]) .deck .sound{margin-top:12px}
    :host([data-skin=qobuz]) .row{border-bottom:1px solid #ffffff1c}
    :host(:is([data-skin=qobuz],[data-skin=winamp])) .lines{counter-reset:line}
    :host(:is([data-skin=qobuz],[data-skin=winamp])) .row{counter-increment:line;padding-inline:2.1em 3.3em}
    :host(:is([data-skin=qobuz],[data-skin=winamp])) .row:before,:host(:is([data-skin=qobuz],[data-skin=winamp])) .row:after{
     position:absolute;top:50%;transform:translateY(-50%);font:500 .65em/1.2 var(--body);opacity:.75;font-variant-numeric:tabular-nums
    }
    :host(:is([data-skin=qobuz],[data-skin=winamp])) .row:before{content:counter(line,decimal-leading-zero);left:.7em}
    :host(:is([data-skin=qobuz],[data-skin=winamp])) .row:after{content:attr(data-stamp);right:.7em}

    /* Classic Winamp: bevelled control strip, green readout and a separate playlist. */
    :host([data-skin=winamp]){
     --gutter:6vw;--side:min(36vw,calc(var(--art-width)*1.7),70vh);--body-player:Consolas,monospace;
     --bevel:inset 2px 2px #88899b,inset -2px -2px #080814,inset 4px 4px #414254,inset -4px -4px #27273f
    }
    :host([data-skin=winamp]) .view{gap:6px;padding:3vh 0 7vh;align-items:center}
    :host([data-skin=winamp]) .meta,:host([data-skin=winamp]) .rows{
     background:linear-gradient(123deg,#494a62,#26273f 35%,#42425f);box-shadow:var(--bevel);padding:14px;gap:10px
    }
    :host([data-skin=winamp]) .meta:before{
     content:"W I N A M P";display:block;text-align:center;letter-spacing:.06em;font:700 clamp(12px,3cqw,20px)/1 var(--body-player);
     text-shadow:1px 1px #090912;background:linear-gradient(90deg,transparent 23%,#36374f 27% 73%,transparent 77%),repeating-linear-gradient(#f5cc83 0 1px,#594429 1px 3px)
    }
    :host([data-skin=winamp]) .cover{width:min(90%,32vh);align-self:center;box-shadow:0 0 0 3px #0e0f18,2px 2px 0 3px #79798d}
    :host([data-skin=winamp]) .byline{background:#070907;padding:7px;margin:0;box-shadow:1px 1px #727487,-2px -2px #141220}
    :host([data-skin=winamp]) .caption .link{color:var(--titleColor);font:700 clamp(12px,4.6cqw,23px)/1.1 var(--body-player);letter-spacing:.02em;text-transform:uppercase}
    :host([data-skin=winamp]) .caption .artist{color:var(--artistColor);font-size:clamp(11px,3.6cqw,18px)}
    :host([data-skin=winamp]) .seek::-webkit-slider-runnable-track{border-radius:0;box-shadow:0 1px #9999ab,0 -2px #1a1a23}
    :host([data-skin=winamp]) .seek::-webkit-slider-thumb{background:#ffcc46;border-radius:1px;width:20px;border:2px outset #ffc360;transform:scale(.9)}
    :host([data-skin=winamp]) .clock{font:700 clamp(16px,5cqw,32px)/1 var(--body-player);color:#82ff52;letter-spacing:.02em}
    :host([data-skin=winamp]) .clock span{background:#050705;padding:3px 6px}
    :host([data-skin=winamp]) .transport{gap:1px}
    :host(.wide.service[data-skin=winamp][data-buttons=square]) .transport button{
     width:16%;aspect-ratio:1.35;color:#242634;background:linear-gradient(165deg,#e7e9f2,#828497);
     box-shadow:inset 2px 2px #fff9,inset -2px -2px #56576a,1px 1px #050511;border-radius:1px
    }
    :host(.wide.service[data-skin=winamp][data-buttons=square]) .transport button[aria-pressed=true]{color:#038031}
    :host([data-skin=winamp][data-buttons=square]) .transport button:active{box-shadow:inset 2px 2px #42435a}
    :host([data-skin=winamp]) .volume{--played:#f99438}
    :host([data-skin=winamp]) .rows{background:#030403;border:12px solid #383953;border-top:16px ridge #aa8955;box-shadow:0 0 0 2px #11121a,inset 1px 1px #000;mask-image:none;max-height:76vh;padding:0}
    :host([data-skin=winamp]) .rows .row[aria-current=true]{background:#1229bf}
    :host([data-skin=winamp]) .rows .row:is(:before,:after){font-family:var(--body-player);opacity:1}
    :host([data-skin=tidal]) .deck .meta{display:flex;flex-direction:row;grid-area:meta;align-items:center;gap:13px}
    :host([data-skin=tidal]) .deck .meta .byline{flex:1;min-width:0}
    :host([data-skin=tidal]) .deck .cover{width:calc(var(--dock-size)*.62);cursor:pointer}
    :host([data-skin=tidal]) .deck .thumbnail{display:none}
    :host([data-skin=tidal]) .deck .actions button{height:28px}
    :host([data-skin=tidal]) .deck .title{font-size:clamp(13px,1.12vw,24px)}

    /* Preserve room for window controls in the desktop frame and avoid cropping short displays. */
    @media(max-height:690px),(max-width:1020px){
     :host(.service){--gutter:4vw;--unit:26px;--main:38px;--keys:5px}
     :host(.service) .view{padding-block:1vh 2vh}
     :host(.service) .deck .actions{gap:0}
     :host(.service) .deck .actions button{height:26px}
     :host(.service) .deck .byline{gap:6px}
     :host(.service) .deck .sound{width:85px}
     :host([data-skin=winamp]) .meta{padding:10px;gap:5px}
     :host([data-skin=winamp]) .cover{width:min(78%,25vh)}
     :host([data-skin=winamp]) .clock{font-size:15px}
     :host([data-skin=apple]) .meta,:host([data-skin=vk]) .meta{gap:5px}
     :host([data-skin=apple]) .view{column-gap:5vw}
     :host([data-skin=vk]) .meta{padding:10px}
     :host([data-skin=yandex]) .deck .clock,:host([data-skin=tidal]) .deck .clock{width:32%;left:34%}
     :host([data-skin=youtube]) .deck .clock{left:18vw;font-size:11px}
     :host([data-skin=amazon]) .meta{gap:3px}
     :host([data-skin=amazon]) .byline{gap:3px}
     :host([data-skin=amazon]) .deck{padding-bottom:35px}
     :host([data-skin=amazon]) .deck .timeline{bottom:1vh}
     :host([data-skin=deezer]) .deck{grid-template-columns:1fr 37vw 1fr}
    }
    @media(max-height:560px){
     :host([data-skin=winamp]) .cover{width:min(78%,20vh)}
     :host([data-skin=winamp]) .meta{gap:3px}
     :host([data-skin=amazon]){--side:min(29vw,34vh)}
     :host([data-skin=qobuz]){--side:min(30vw,38vh)}
     :host(.service) .view{padding-bottom:1vh}
    }
    /* The video has its own hit target above the lyrics. Only the large view has video controls. */
    .theme-tile .video-mark{width:15px;height:15px;flex:none;margin-left:auto;opacity:.8}
    @media(max-width:420px){.theme-tile .video-mark{position:absolute;left:10px;top:10px;filter:drop-shadow(0 1px 2px #000)}}
    .video-space,.video-trigger,.video-layer,.video-menu,.video-bar{display:none}
    :host(.wide) .video-trigger{
     display:flex;gap:6px;width:auto;height:34px;padding:0 12px;border-radius:99px;
     background:#ffffff12;box-shadow:inset 0 0 0 1px #ffffff1a;color:white;font:700 13px var(--body)
    }
    :host(.wide) .video-trigger svg{width:18px;height:18px;flex:none}
    :host([data-skin=bandcamp]) .video-trigger{color:#17232a;background:#17232a0b}
    :host(.wide) .video-trigger[aria-expanded=true],:host(.wide.has-video) .video-trigger{background:#f7f8fc;color:#101116}
    :host(.wide.has-video) .video-trigger:after{content:"";width:6px;height:6px;border-radius:50%;background:var(--accentColor)}
    :host(.wide.has-video) .video-trigger:hover{background:#dedfe3}
    :host(.wide) .video-menu{
     display:grid;gap:11px;position:absolute;z-index:8;width:min(320px,calc(100% - 24px));max-height:calc(100% - 36px);
     overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;border-radius:19px;padding:16px;
     background:linear-gradient(150deg,#2f3036fa,#17181dfc 85%);backdrop-filter:blur(28px);
     color:#fff;box-shadow:0 18px 48px #0007,inset 0 0 0 1px #ffffff21;font:600 14px/1.4 var(--body)
    }
    .video-heading,.video-row,.video-tabs{display:flex;align-items:center;gap:6px}
    .video-heading{justify-content:space-between;font:800 19px var(--body)}
    .video-menu button,.video-bar button{border-radius:10px;min-height:34px;flex:1;padding:6px 8px;background:#ffffff0e;font-weight:700;font-size:13px;transition:background .18s,color .18s}
    .video-menu .video-close{border-radius:50%;flex:0 0 30px;min-height:30px;padding:0}
    .video-menu button:enabled:hover,.video-bar button:hover{background:#ffffff20}
    .video-tabs{padding:3px;border-radius:12px;background:#0005;gap:2px}
    .video-tabs button{color:#ffffffb8;background:transparent}
    .video-tabs button[aria-pressed=true],.video-tabs button[aria-pressed=true]:hover{color:#101117;background:#fff;box-shadow:0 2px 8px #0002}
    .video-menu p{margin:0;font-weight:500;font-size:13px;line-height:1.42;white-space:normal;overflow-wrap:anywhere;color:#ededf2}
    .video-menu .video-privacy{font-size:12px;color:#bcbcc5;padding-top:11px;border-top:1px solid #ffffff1c}
    .video-menu .video-error{color:#ffc099}
    .video-file{display:grid;gap:7px}
    .video-filename{overflow-wrap:anywhere;font-size:12px;color:#e7e7ee}
    .video-menu .video-loop{text-align:left;justify-content:space-between;padding-inline:10px}
    .video-loop:after{content:"";width:26px;height:16px;border-radius:30px;background:radial-gradient(circle at 8px 50%,#fff 5px,transparent 6px),#ffffff38}
    .video-loop[aria-pressed=true]:after{background:radial-gradient(circle at 18px 50%,#18181d 5px,transparent 6px),#fff}
    .video-offset button{font-variant-numeric:tabular-nums;padding-inline:3px}
    .video-row .video-zero{background:transparent}
    .video-row .video-big{background:#f6f6fa;color:#16171c}
    .video-row .video-big:enabled:hover{background:#d8d9e2}
    :host(.wide) .video-layer{
     display:block;position:absolute;pointer-events:none;z-index:2;overflow:hidden;
     background:#07070a;border-radius:12px;box-shadow:0 12px 40px #0004
    }
    .video-picture,.video-picture video{display:block;width:100%;height:100%;object-fit:contain}
    :host(.video-fill) .video-picture video{object-fit:cover}
    .video-status{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font:600 14px var(--body);color:#e5e6eb}
    /* Reserve the controls' natural height first. The remaining height is split
       between the clip and lyrics, even when a skin moves controls into the deck. */
    :host(.wide.has-video[data-skin]) section>.view{
     grid-template-columns:minmax(0,1fr);
     grid-template-areas:"film" "tabs" "lyrics" "player" "hero";
     grid-template-rows:minmax(0,2fr) auto minmax(0,1fr) auto auto;
     gap:0;padding-block:0 min(1.3vh,12px)
    }
    :host(.wide.has-video) .video-space{
     display:block;grid-area:film;justify-self:center;align-self:center;cursor:pointer;
     width:auto;height:100%;aspect-ratio:16/9;max-width:100%;min-height:0;min-width:0;border-radius:12px
    }
    :host(.wide.has-video.video-portrait) .video-space{aspect-ratio:9/16}
    :host(.wide.has-video) .view :is(.rows,.song-tabs,.song-info){
     width:min(100%,1120px);justify-self:center
    }
    :host(.wide.has-video) .view .rows .row{
     font-size:clamp(18px,min(var(--fs,80px),var(--fit,80px),4.3vh,5vw),66px);
     text-align:center;transform-origin:center
    }
    :host(.wide.has-video) .view .empty{text-align:center}
    @media(width > 720px) and (height > 490px){
     :host(.wide.has-video) .view>.meta{
      display:flex;flex-direction:row;align-items:center;justify-self:center;justify-content:center;
      width:min(100%,1200px);gap:1.6vw;padding:4px 10px
     }
     :host(.wide.has-video) .view>.meta:empty,:host(.wide.has-video) .view>.meta:before,
     :host(.wide.has-video) .view>.meta>.cover{display:none}
     :host(.wide.has-video) .view>.meta>.byline{container-type:inline-size;width:auto;min-width:0;flex:1;margin:0}
     :host(.wide.has-video) .view>.meta>.timeline{width:auto;flex:1;min-width:70px}
     :host(.wide.has-video) .view>.meta>.transport{container-type:inline-size;width:clamp(220px,23vw,370px);margin:0;flex:none}
     :host(.wide.has-video) .view>.meta>.sound{width:min(12vw,180px);margin:0}
     :host(.wide.has-video) .view>.hero{display:flex;align-items:center;gap:3vw}
     :host(.wide.has-video) .view>.hero>*{container-type:inline-size;flex:1;min-width:0}
    }
    :host(.wide.video-zoom) .video-layer{border-radius:0;z-index:9;pointer-events:auto;cursor:pointer}
    :host(.wide.video-zoom) .video-bar:before{content:"";position:absolute;bottom:-20px;left:50%;transform:translateX(-50%);width:100vw;height:78px;z-index:-1;background:#07070a}
    :host(.wide.video-zoom) .video-bar{pointer-events:auto}
    :host(.wide.video-zoom) .video-bar{display:flex;position:absolute;bottom:20px;left:50%;transform:translateX(-50%);border-radius:35px;color:#fff;background:#191a20dd;box-shadow:0 5px 30px #0005;gap:8px;padding:6px;z-index:11}
    .video-bar button{min-width:40px;min-height:40px;border-radius:24px;flex:0 0 auto;padding-inline:12px}
    .video-bar .video-pause{min-width:126px}
    :host(.wide.video-zoom) .video-small svg{height:20px;width:20px}
    @media(max-width:1160px){
     :host(.wide) .deck .video-trigger{width:30px;height:30px;padding:0}
     :host(.wide) .deck .video-trigger span,:host(.wide) .deck .video-trigger:after{display:none}
    }
    @media(max-width:720px),(max-height:490px){
     :host(.wide) .video-trigger{width:32px;height:32px;padding:0}
     :host(.wide) .video-trigger span,:host(.wide) .video-trigger:after{display:none}
     :host(.wide.has-video[data-skin]) section>.view{grid-template-rows:minmax(0,1.6fr) auto minmax(0,1fr) auto auto}
    }
    @media(max-width:410px){:host(.wide) header .source-credit{display:none}}
    .drawer .setting.standard-only{display:none}
    /* Keep the album palette, artwork and lyrics independent of the controls. */
    :host(.wide.cinema:not(.side-tools)) .deck-info,
    :host(.wide.cinema:not(.side-tools)) .deck-right :is(.save,.sound){display:none}
    :host(.wide.cinema:not(.side-tools)) .deck-center{grid-column:2}
    :host(.wide.cinema:not(.side-tools)) .deck{grid-template-columns:1fr min(82vw,calc(clamp(360px,32vw,760px) * var(--rail-width))) 1fr}
    :host(.wide.cinema:not(.side-tools)) .deck-right{
      position:absolute;right:clamp(16px,3vw,64px);top:clamp(12px,2vh,30px);min-height:0;
      gap:6px;z-index:3;color:white
    }
    :host(.wide.cinema:not(.side-tools):not(:fullscreen)) .deck-right{right:max(152px,7vw)}
    :host(.wide.cinema) .deck-right>:is(.swap,.edit,.full,.expand){
      width:clamp(32px,2.45vw,46px);height:clamp(32px,2.45vw,46px);
      border-radius:50%;box-shadow:none;color:inherit
    }
    :host(.wide.cinema) .deck-right>:is(.swap,.edit,.full,.expand) svg{width:54%;height:54%}
    @media(max-width:980px){
      :host(.wide.cinema.side-tools) .deck-right>:is(.swap,.edit,.full,.expand){width:29px;height:29px}
    }
    :host(.wide.cinema:not(.side-tools)) .deck .transport button{color:var(--controlColor)}
    :host(.wide.cinema:not(.side-tools)[data-buttons=disc]) .deck .transport .play,
    :host(.wide.cinema:not(.side-tools)[data-buttons=square]) .deck .transport .play{color:#000}
    :host(.wide.cinema:not(.side-tools)[data-buttons=color]) .deck .transport .play{color:var(--button-ink)}
    :host(.wide.cinema:not(.side-tools)) .deck .clock{color:var(--clockTint)}
    :host(.wide.cinema:not(.side-tools)) .deck .transport button[aria-pressed=true]:before,
    .panel-key[aria-pressed=true]:before{content:"";position:absolute;bottom:2px;left:calc(50% - 2px);width:4px;height:4px;border-radius:50%;background:currentColor}
    :host(.wide.cinema:not(.side-tools)) .transport button{position:relative}
    :host(.wide.cinema) .deck{padding-bottom:calc(clamp(12px,2.2vh,38px) + min(var(--rail-lift),8vh))}
    :host(.wide.cinema) .deck .transport,:host(.wide.cinema) .panel-row{
      gap:calc(clamp(4px,1vw,24px) * var(--rail-gap));align-items:center;justify-content:center
    }
    :host(.wide.cinema) .deck .transport :is(.shuffle,.repeat,.stop){width:clamp(26px,2.4vw,48px)}
    :host(.wide.cinema) .deck .clock{
      font-size:calc(clamp(10px,.71vw,15px) * var(--clock-scale));color:var(--clockTint);line-height:1.35
    }
    :host(.wide.cinema:not([data-rail=bare])) .deck .transport,
    :host(.wide.cinema:not([data-rail=bare])) .panel-row:not(:empty){
      margin-top:5px;padding:var(--rail-pad) min(10px,1vw);
    }
    :host(.wide.cinema:not([data-rail=bare])) .panel-row:not(:empty){margin-top:0}
    :host(.wide.cinema) .panel-row:empty{display:none}
    :host(.wide.custom-panel) .transport{visibility:hidden;pointer-events:none}
    :host(.wide.custom-panel) .timeline .clock{
      font:650 var(--panel-time-size)/1.22 var(--panel-time-face);font-variant-numeric:tabular-nums;color:var(--panel-time-color)
    }
    :host(.wide.custom-panel[data-progress]) .timeline .seek{--played:var(--panel-line)}
    :host(.wide.custom-panel) .timeline .seek::-webkit-slider-thumb{background:var(--panel-line)}
    .panel-board{position:absolute;inset:0;pointer-events:none;z-index:3;transition:opacity .2s}
    .panel-row{position:absolute;left:0;top:0;width:max-content;max-width:100%;display:flex;align-items:center;
      justify-content:center;gap:clamp(4px,1vw,24px);flex-wrap:wrap;max-height:42%;overflow:auto;scrollbar-width:thin}
    .panel-key{
      pointer-events:auto;position:relative;flex:none;width:var(--diameter);height:var(--diameter);
      background-color:var(--key-fill);isolation:isolate;
      max-width:100%;max-height:100%;font-size:min(var(--label-size),var(--diameter));font-weight:700;line-height:1;
      transition:filter .15s,scale .15s;white-space:nowrap;touch-action:none;user-select:none
    }
    .panel-key.has-label{width:max-content;min-width:var(--diameter);padding:0 .82em;overflow:hidden}
    .panel-board>.panel-key{position:absolute}
    .panel-key svg{width:56%;height:56%}
    .panel-key.clear-key svg{filter:drop-shadow(0 0 1px var(--edge)) drop-shadow(0 1px 2px var(--edge))}
    .panel-key.clear-key.has-label{text-shadow:0 0 2px var(--edge),0 1px 3px var(--edge)}
    .panel-key[data-finish=rim]{box-shadow:inset 0 0 0 1.5px currentColor}
    .panel-key[data-finish=glass]{
      background-image:linear-gradient(153deg,#fff3,transparent 34%,transparent 77%,#ffffff12);
      box-shadow:inset 0 1px 0 #ffffff80,inset 0 0 0 1px #ffffff42,0 4px 10px #0002;backdrop-filter:blur(12px)
    }
    .panel-key[data-finish=raised]{box-shadow:inset 0 2px 1px #fff5,inset 0 -3px 1px #0003,0 4px 7px #0005}
    .panel-key[data-finish=glow]{box-shadow:inset 0 0 0 1px currentColor,0 0 11px color-mix(in srgb,currentColor 48%,transparent)}
    .panel-key[data-finish=inset]{box-shadow:inset 0 3px 7px #0007,inset 0 -1px 0 #ffffff62,0 1px 0 #fff2}
    .panel-key:is([data-action=play],[data-action=prev],[data-action=next],[data-action=stop]) svg,
    .panel-key[data-action=save][aria-pressed=true] svg{fill:currentColor;stroke:none}
    .panel-key[data-action=mute] .off,.panel-key[data-action=mute][aria-pressed=true] .low{display:none}
    .panel-key[data-action=mute][aria-pressed=true] .off{display:block}
    .panel-key.single:after{content:"1";position:absolute;font:bold 10px var(--body);top:2px;right:3px}
    .panel-key:disabled{opacity:.42}
    :host(:not(.panel-editing)) .panel-key:enabled:hover{scale:1.07;filter:drop-shadow(0 1px 5px #0005)}
    :host(:not(.panel-editing)) .panel-key:enabled:active{scale:.95}
    :host(.controls-idle) .panel-board,:host(.video-zoom) .panel-board{opacity:0}
    :host(.controls-idle) .panel-key,:host(.video-zoom) .panel-key{pointer-events:none}
    :host(.panel-editing) .panel-board{pointer-events:auto;background:#06081330;z-index:12}
    :host(.panel-editing) .panel-key{cursor:grab;outline:1px dashed #ffffff80;outline-offset:-1px}
    :host(.panel-editing) .panel-key.picked{outline:2px solid #56f499;outline-offset:-2px;z-index:1}
    :host(.panel-moving) .panel-key.picked{cursor:grabbing}
    :host(.panel-moving) .panel-tools{opacity:.14;pointer-events:none}
    .panel-tools{
      position:absolute;z-index:13;width:min(322px,100%);max-height:calc(100% - 16px);display:flex;flex-direction:column;
      border-radius:19px;border:1px solid #ffffff25;background:linear-gradient(145deg,#27282cfb,#16171bf9);
      color:#fafafe;box-shadow:0 12px 52px #0007;font:600 13px/1.35 var(--body);transition:opacity .15s;overflow:hidden;color-scheme:dark
    }
    .panel-tools .panel-grip,.panel-line,.panel-tools label,.panel-colors{display:flex;align-items:center;gap:9px}
    .panel-grip{padding:10px 15px;border-bottom:1px solid #fff1;cursor:grab;user-select:none;touch-action:none;font-size:16px}
    .panel-grip span{font-size:19px;color:#ffffff82}
    .panel-grip .panel-flip{margin-left:auto;min-width:32px;padding:0;font:20px/1 var(--body)}
    .panel-body{padding:13px 15px 10px;overflow:auto;scrollbar-width:thin;overscroll-behavior:contain}
    .panel-tools p{font-size:12px;font-weight:500;line-height:1.4;margin:0 0 12px;color:#ced0d5}
    .panel-tools .panel-shortcut{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;color:white;font-weight:700}
    .panel-shortcut span{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;flex:none}
    .panel-shortcut kbd{display:grid;place-items:center;min-width:24px;height:23px;padding:0 6px;font:600 12px/1 var(--body);background:#ffffff12;border:1px solid #ffffff25;border-radius:6px}
    .panel-tools .panel-contrast{font-size:11px;color:#b1ebca;margin:2px 0 6px}
    .panel-tools :is(button,input,select){min-width:0;color:inherit;font:inherit;accent-color:#34de7a}
    .panel-tools :is(button,select,input:not([type=range],[type=checkbox])){background:#ffffff10;border:1px solid #ffffff10;border-radius:9px;height:32px;padding:0 9px}
    .panel-tools button:enabled:hover{background:#ffffff20}
    .panel-tools button:disabled{opacity:.43}
    .panel-tools select{cursor:pointer;flex:1;text-overflow:ellipsis}
    .panel-tools option{color:#fff;background:#23242a}
    .panel-tools .panel-line+.panel-line{margin-top:7px}
    .panel-line button{font-weight:700;flex:1}
    .panel-line .panel-add{flex:none;color:#68efa0}
    .panel-line .panel-delete{color:#ffb8b8}
    .panel-fields{margin-top:14px;padding-block:9px 5px;border-block:1px solid #fff2}
    .panel-tools label{min-height:38px;justify-content:space-between;color:#e3e4e6}
    .panel-tools label select,.panel-tools label input:not([type=color],[type=checkbox]){width:67%;flex:none}
    .panel-tools label input[type=range]{width:42%;margin-left:auto;height:20px;appearance:auto}
    .panel-tools label input[type=range]::-webkit-slider-runnable-track{background:initial;height:initial}
    .panel-tools label input[type=range]::-webkit-slider-thumb{appearance:auto;transform:none;margin:0}
    .panel-tools output{width:42px;text-align:right;font-size:12px;font-variant-numeric:tabular-nums}
    .panel-tools .panel-colors input[type=color]{height:26px;width:42px;padding:0 2px;background:#ffffff14;border-radius:7px}
    .panel-tools input[type=color]::-webkit-color-swatch{border:none;border-radius:4px}
    .panel-colors label+label{margin-left:auto}
    .panel-tools summary{padding:10px 0 4px;cursor:pointer}
    .panel-tools .panel-error{color:#ffb8b8}
    .panel-end{padding:11px 15px 14px;border-top:1px solid #ffffff18}
    .panel-tools .panel-end button{height:36px;border-radius:24px}
    .panel-tools .panel-end .panel-apply,.panel-tools .panel-end .panel-apply:enabled:hover{color:#04160b;background:#33e17b}
    .panel-tools .panel-end .panel-apply:enabled:hover{background:#67f19e}
    /* Keep the active mode and its sample visible while the user compares cards. */
    .motion-head{position:sticky;top:0;z-index:2;padding:12px 0 0;background:linear-gradient(180deg,#222328 88%,#222328f5);
      border-bottom:1px solid #ffffff0f;border-radius:0 0 12px 12px}
    .drawer-scroll:has([data-page=motion]:not([hidden]) .motion-head:not([hidden])){scroll-padding-top:174px}
    .motion-switch{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;padding:4px;background:#111216a6;border-radius:13px;margin-bottom:9px}
    .motion-switch button{min-width:0;gap:10px;padding:7px;border-radius:10px;color:#fffb;font-size:13px;font-weight:700}
    .motion-switch span{text-align:left;line-height:1.2}
    .motion-switch small{display:block;color:#fffa;font:500 10px/1.35 var(--body);margin-top:2px}
    .motion-switch svg{width:21px;height:21px;stroke-width:2.5}
    .motion-switch [data-mode-tab=words] svg{stroke-width:4}
    .motion-switch [aria-pressed=true]{color:white;background:#ffffff14;box-shadow:inset 0 0 0 1px #ffffff18}
    .motion-switch [data-mode-tab=lines][aria-pressed=true] svg{color:#52e585}
    .motion-switch [data-mode-tab=words][aria-pressed=true] svg{color:#68deff}
    [data-motion-panel=lines]{--choice-accent:#41e681}
    [data-motion-panel=words]{--choice-accent:#68deff;--green:#32badd}
    [data-motion-panel] :is(.meter,.setting-switch):has(input:disabled){opacity:.42}
    .drawer .choice-grid:is(.motion,.wordMotion) button{position:relative;min-width:0;padding:9px;justify-content:flex-start;
      transition:background .22s,box-shadow .22s,color .2s}
    .drawer .choice-grid:is(.motion,.wordMotion) button[aria-pressed=true],.motion-selection{
      background:color-mix(in srgb,var(--choice-accent) 10%,transparent);
      box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--choice-accent) 76%,transparent)}
    .drawer .choice-grid.selecting button[aria-pressed=true]{background:#ffffff0a;box-shadow:none;transition:none}
    .motion-selection{position:absolute;inset:0;border-radius:inherit;pointer-events:none}
    .choice-grid .effect-glyph{display:block;color:#fffe;width:60px;height:34px;max-width:100%;margin:1px auto 5px;
      transition:color .25s,transform .28s}
    .effect-glyph :is(rect,circle,.plane){fill:currentColor;stroke:none}
    .effect-glyph path{stroke-width:1.65}
    .drawer button:is([aria-pressed=true],:enabled:hover) .effect-glyph{color:var(--choice-accent);transform:scale(1.07)}
    .drawer [data-motion-panel] button:enabled:hover:not([aria-pressed=true]){background:#ffffff12}
    .drawer [data-motion-panel] .choice-grid b{font-size:12px;line-height:1.35;overflow-wrap:anywhere}
    .drawer [data-motion-panel] .choice-grid small{font-size:10.5px;line-height:1.25;color:#ffffffab}
    .drawer [data-motion-panel] .setting-switch+.choice-grid{margin-top:7px}
    .drawer [data-motion-panel=words] .setting-switch:first-child{min-height:32px}
    .drawer .motion-status,.drawer .word-status{padding:7px 5px 8px;color:#ffffffbc;font-size:11px}
    .drawer [data-page=motion] h3{margin-top:14px}
    .word-demo{display:flex;align-items:center;gap:8px;min-height:77px;padding:0 12px;border-radius:11px;overflow:hidden;
      background:linear-gradient(110deg,#133848,#191f2a)}
    .word-replay{width:32px;height:32px;flex:none;border-radius:50%;background:#ffffff17}
    .sample-phrase{flex:1;min-width:0;text-align:center;line-height:1.5;font-size:clamp(14px,2.4vw,22px);font-weight:750;color:white;
      --wordColor:#fff;--activeColor:#defaff;--accentColor:#68deff;--pendingColor:#fff;--word-alpha:38%}
    @media(max-height:620px){
      .motion-head{position:static;background:transparent}
      .drawer-scroll:has([data-page=motion]:not([hidden]) .motion-head:not([hidden])){scroll-padding-top:0}
    }
    @media(max-width:520px){
      .drawer .choice-grid:is(.motion,.wordMotion) button{padding:7px 5px}
      .drawer [data-motion-panel] .choice-grid b{font-size:11px}
      .choice-grid .effect-glyph{width:48px;height:28px}
      .motion-switch button{gap:6px;padding:6px;font-size:12px}
      .motion-switch svg{width:16px;height:16px}
    }
    @media(max-width:420px){
      .drawer .choice-grid:is(.motion,.wordMotion){grid-template-columns:repeat(2,minmax(0,1fr))}
      .drawer [data-motion-panel] .choice-grid small{display:block;font-size:10px}
      .word-demo{padding:0 6px;gap:4px}
    }
    @media(prefers-reduced-motion:reduce){.choice-grid .effect-glyph,.drawer .choice-grid:is(.motion,.wordMotion) button{transition:none}}

    /* The effect layer stays within the timed token. It cannot change wrapping or scroll offsets. */
    :host(:not(.no-sweep)) :is(.sample-phrase,.row[aria-current=true]) .word{
      transform-origin:50% 75%;transform:translateY(var(--rise,0em)) scale(var(--stretch,1),var(--height,1));
      transition:color .2s
    }
    :host(:not(.no-sweep)) .sample-phrase .word{color:color-mix(in srgb,var(--pendingColor) var(--word-alpha),transparent)}
    :host(:not(.no-sweep)) :is(.sample-phrase,.row[aria-current=true]) .word:after{
      content:attr(data-ink);color:var(--wordColor);position:absolute;inset:-.34em;padding:.34em;pointer-events:none;
      mask-image:linear-gradient(var(--flow,90deg),#000 calc(var(--edge) - var(--feather)),#000d calc(var(--edge) - var(--feather-inner)),
        #0003 calc(var(--edge) + var(--feather-inner)),transparent calc(var(--edge) + var(--feather)))
    }
    :host(:not(.no-sweep)) :is(.sample-phrase,.row[aria-current=true]) .word.now:after{color:var(--activeColor)}
    :host(:not(.no-sweep)) :is(.sample-phrase,.row[aria-current=true]) .word.lit:after{
      text-shadow:0 0 .12em rgba(var(--spark),var(--light)),0 0 .32em rgba(var(--spark),calc(var(--light) * .68))
    }
    :host(.no-sweep) :is(.sample-phrase,.row[aria-current=true]) .word{color:inherit;transform:none;filter:none}
    :host(.no-sweep) :is(.sample-phrase,.row[aria-current=true]) .word:after{display:none}
    :host(:not(.no-sweep):is([data-word-fx=karaoke],[data-word-fx=typewriter])) :is(.sample-phrase,.row[aria-current=true]) .word:after{
      inset-inline:0;padding-inline:0;
      mask-image:linear-gradient(var(--flow,90deg),#000 var(--edge),transparent var(--edge))
    }
    :host(:not(.no-sweep)[data-word-fx=karaoke]) :is(.sample-phrase,.row[aria-current=true]) .word:after{color:var(--accentColor)}
    :host(:not(.no-sweep)[data-word-fx=focus]) :is(.sample-phrase,.row[aria-current=true]) .word.now{filter:blur(var(--defocus))}
    :host(:not(.no-sweep)[data-word-fx=reveal]) :is(.sample-phrase,.row[aria-current=true]) .word.now:after{
      clip-path:inset(var(--reveal) 0 0);mask-image:none
    }
    :host(:not(.no-sweep)[data-word-fx=neon]) :is(.sample-phrase,.row[aria-current=true]) .word.now:after{
      -webkit-text-stroke:.014em var(--accentColor);text-shadow:0 0 .07em rgba(var(--spark),var(--light)),0 0 .3em rgba(var(--spark),var(--light))
    }
    :host(:not(.no-sweep)[data-word-fx=glitch]) :is(.sample-phrase,.row[aria-current=true]) .word.now:after{
      text-shadow:var(--split) 0 #53deff,calc(-1 * var(--split)) 0 #ff6187
    }
    :host(:not(.no-sweep):is([data-word-fx=letters],[data-word-fx=shimmer],[data-word-fx=ink],[data-word-fx=echo]))
      :is(.sample-phrase,.row[aria-current=true]) .word.now:before{
      content:attr(data-ink);position:absolute;inset:0;color:var(--activeColor);pointer-events:none;
      z-index:1;opacity:var(--pulse);text-shadow:none
    }
    :host([data-word-fx=letters]) .word.now:before{
      transform:translateY(var(--letter-y));clip-path:inset(-.1em var(--slice-right) -.1em var(--slice-left));color:var(--accentColor)!important
    }
    :host(:is([data-word-fx=shimmer],[data-word-fx=ink])) .word.now:before{
      mask-image:linear-gradient(var(--flow,90deg),transparent calc(var(--edge) - .55em),black var(--edge),transparent calc(var(--edge) + .55em));
      filter:brightness(1.65);color:#fff!important
    }
    :host([data-word-fx=ink]) .word.now:before{filter:blur(var(--diffuse));color:var(--accentColor)!important}
    :host([data-word-fx=echo]) .word.now:before{transform:translateX(var(--echo-x));opacity:calc(var(--pulse) * .35)!important}
    @media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
    </style>
    <section aria-label="DRP Lyrics">
      <img class="bg" alt="" hidden>
      <div class="tint"></div>
      <header>
        <div class="identity">
          <button class="color-trigger" title="Цвет карточки" aria-label="Цвет карточки" aria-expanded="false" aria-controls="card-palette"></button>
          <button type="button" class="rename"><strong>DRP Lyrics</strong></button>
          <input class="name-entry" aria-label="Название карточки" type="text" maxlength="40" placeholder="DRP Lyrics" autocomplete="off" spellcheck="false" hidden>
          <a class="source-credit" hidden target="_blank" rel="noopener noreferrer"></a>
        </div>
        <button class="like" title="Любимые треки" aria-label="Любимые треки" aria-pressed="false">${heartIcon}</button>
        <button class="popout" title="Открыть мини-окно" aria-label="Открыть мини-окно" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4.5" width="19" height="15" rx="2.6"/><rect x="11" y="11.4" width="7.5" height="5.2" rx="1" fill="currentColor" stroke="none"/></svg></button>
        <button class="expand" title="Развернуть DRP Lyrics" aria-label="Развернуть DRP Lyrics"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="arrows" d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><path class="cross" d="M5 5l14 14M19 5L5 19"/></svg></button>
        <button class="video-trigger" aria-label="Видео" title="Видео" aria-expanded="false" aria-controls="drp-video" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4.6" width="20" height="14.8" rx="3.4"/><path d="M10 8.6 16 12l-6 3.4Z" fill="currentColor" stroke="none"/></svg>
          <span>Видео</span>
        </button>
        <button class="swap" aria-label="Переместить плеер влево"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h18m-4-4 4 4-4 4M21 16H3m4-4-4 4 4 4"/></svg></button>
        <button class="edit" title="Редактировать оформление и текст" aria-label="Редактировать оформление и текст" aria-controls="drp-editor" aria-haspopup="dialog" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/></svg></button>
        <button class="full" title="На весь экран (F)" aria-label="На весь экран (F)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button>
      </header>
      <div id="card-palette" class="palette" role="group" aria-label="Цвет карточки Spotify" hidden>${palettes()}</div>
      <div class="view">
        <div class="song-tabs" role="group" aria-label="Информация о треке">
          <button data-pane="queue" aria-pressed="false">Далее</button>
          <button data-pane="lyrics" aria-pressed="true">Текст</button>
          <button data-pane="details" aria-pressed="false">О треке</button>
        </div>
        <div class="song-info" tabindex="0" hidden></div>
        <div class="hero"></div>
        <button class="video-space" aria-label="Пауза или продолжение"></button>
        <div class="meta" role="group" aria-label="Управление Spotify">
          <button class="cover" aria-label="Пауза или продолжение">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l12-2v13"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="18" cy="16" rx="3" ry="2.5"/></svg>
            <img class="art" alt="" draggable="false" hidden>
            <span class="cover-control"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="${playShape}"/></svg></span>
          </button>
          <div class="byline">
            <button class="hero-play" aria-label="Воспроизвести"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="${playShape}"/></svg></button>
            <img class="thumbnail" hidden alt="">
            <div class="caption"><button class="title link"></button><button class="artist link"></button><div class="album-name"></div></div>
            <div class="actions">
              <button class="save" title="Любимые треки" aria-label="Любимые треки" aria-pressed="false">${heartIcon}</button>
              <button class="more" title="Ещё" aria-label="Ещё" aria-controls="drp-options" aria-expanded="false">
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="4.3" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19.7" cy="12" r="2"/></svg>
              </button>
            </div>
            <div class="options" id="drp-options" role="group" aria-label="Действия с треком" hidden>
              <button class="open-album"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.4"/></svg>Открыть альбом</button>
              <button class="open-artist"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-9 16-9 16 0"/></svg>К исполнителю</button>
              <a class="youtube-clip" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 5 3-5 3Z"/></svg>Найти клип на YouTube ↗</a>
              <button class="video-local" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 8v8m-4-4h8"/></svg>Выбрать видеофайл</button>
              <button class="import"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6"/></svg>Загрузить текст</button>
              <input type="file" accept=".lrc,.txt,.ttml,.yrc" hidden>
            </div>
          </div>
          <div class="timeline">
            <input class="seek" aria-label="Позиция трека" type="range" min="0" max="1" step="1" value="0">
            <div class="clock"><span class="elapsed">0:00</span><span class="duration">−0:00</span></div>
          </div>
          <div class="transport">
            <button class="shuffle" title="Вперемешку" aria-label="Вперемешку"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h3c5 0 7 12 12 12h3m-3-3 3 3-3 3M3 18h3q2 0 4-3m4-6q2-3 4-3h3m-3-3 3 3-3 3"/></svg></button>
            <button class="prev" title="Предыдущий трек" aria-label="Предыдущий трек"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="${skipShape}"/></svg></button>
            <button class="play" title="Пауза или продолжение" aria-label="Пауза или продолжение"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="${playShape}"/></svg></button>
            <button class="next" title="Следующий трек" aria-label="Следующий трек"><svg viewBox="0 0 32 32" aria-hidden="true"><path transform="translate(32 0) scale(-1 1)" d="${skipShape}"/></svg></button>
            <button class="stop" title="Стоп · вернуться к началу" aria-label="Стоп"><svg viewBox="0 0 32 32" aria-hidden="true"><rect x="7" y="7" width="18" height="18" rx="3"/></svg></button>
            <button class="repeat" title="Повтор" aria-label="Повтор"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 2l4 4-4 4m4-4H8a5 5 0 0 0-5 5v2m5 9-4-4 4-4m-4 4h12a5 5 0 0 0 5-5v-2"/></svg></button>
          </div>
          <div class="sound">
            <button class="mute" title="Выключить или включить звук" aria-label="Выключить или включить звук">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 9h4l5-4v14l-5-4H3Z"/><path class="low" d="M16 9q2.8 3 0 6"/><path class="off" d="m16 10 5 5m0-5-5 5"/></svg>
            </button>
            <input class="volume" aria-label="Громкость" type="range" min="0" max="1" step="0.01">
            <svg class="loud" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M2 9h4l5-4v14l-5-4H2Z"/><path d="M15 9q3 3 0 6M18 6q6 6 0 12"/></svg>
          </div>
        </div>
        <div class="rows" tabindex="0" aria-label="Текст песни"><div class="lines"><div class="lens"></div></div></div>
      </div>
      <footer class="deck" hidden>
        <div class="deck-info">
          <div class="nudge" role="group" aria-label="Сдвиг текста">
            <button class="earlier" title="Уменьшить сдвиг на 100 мс" aria-label="Уменьшить сдвиг на 100 мс">−</button>
            <button class="offset-value" title="Сбросить сдвиг текста" aria-label="Сбросить сдвиг текста"></button>
            <button class="later" title="Увеличить сдвиг на 100 мс" aria-label="Увеличить сдвиг на 100 мс">+</button>
          </div>
        </div>
        <div class="deck-center"></div>
        <div class="second-seek"><span class="slim-start"></span>
          <input type="range" class="slim-seek" min="0" max="1" value="0" step="1" aria-label="Перемотка в нижней панели">
          <span class="slim-end"></span>
        </div>
        <div class="deck-right"></div>
      </footer>
      <div class="mx-credit" hidden>
        <a target="_blank" rel="noopener noreferrer"><img alt="Lyrics powered by Musixmatch" referrerpolicy="no-referrer"></a>
        <span></span>
      </div>
      <div class="video-layer" hidden>
        <div class="video-picture"></div>
        <div class="video-status" role="status"></div>
      </div>
      <div class="video-bar" hidden>
        <button class="video-small" title="Свернуть видео (Esc)" aria-label="Свернуть видео">
          <svg viewBox="0 0 24 24"><path d="m5 8 7 7 7-7"/></svg>
        </button>
        <button class="video-pause"></button>
      </div>
      <div class="video-menu" role="group" aria-label="Видео для трека" id="drp-video" hidden>
        <div class="video-heading"><strong>Видео</strong><button class="video-close" aria-label="Закрыть меню видео"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M6 18 18 6"/></svg></button></div>
        <div class="video-tabs">
          <button data-video="art">Обложка</button><button data-video="auto">Spotify</button><button data-video="file">Файл</button>
        </div>
        <p class="video-hint" aria-live="polite"></p>
        <button class="video-open">К плееру Spotify ↗</button>
        <input class="video-input" type="file" accept=".mp4,.m4v,.webm,.ogv,video/mp4,video/webm,video/ogg" hidden>
        <div class="video-file" hidden>
          <div class="video-filename"></div>
          <div class="video-row"><button class="video-browse">Заменить</button><button class="video-forget">Отвязать</button></div>
          <button class="video-loop" aria-pressed="false">Повторять короткий ролик</button>
          <div class="video-row video-offset">
            <button class="video-minus" title="Отмотать видео на полсекунды">−0,5 с</button>
            <button class="video-zero" title="Сбросить сдвиг видео"></button>
            <button class="video-plus" title="Продвинуть видео на полсекунды">+0,5 с</button>
          </div>
        </div>
        <div class="video-row video-actions" hidden><button class="video-fit">Заполнить</button><button class="video-big">Развернуть</button></div>
        <p class="video-error" role="alert" hidden></p>
        <p class="video-privacy">Файл не загружается в сеть. Привязка действует до закрытия Spotify. Звук идёт из Spotify.</p>
      </div>
      <div class="panel-board" hidden><div class="panel-row"></div></div>
      <div class="panel-tools" role="dialog" aria-modal="true" aria-label="Настроить панель" hidden></div>
      ${drawerHTML}
    </section>`;
    const q=s=>root.querySelector(s), box=q('.rows'), lines=q('.lines'), lens=q('.lens');
    const like=q('.like'), expand=q('.expand'), full=q('.full'), file=q('input[type=file]'), seek=q('.seek'), volume=q('.volume');
    const save=q('.save'), more=q('.more'), options=q('.options');
    const albumAction=q('.open-album'), artistAction=q('.open-artist'), importAction=q('.import');
    const imports=new Map(transfer?.imports);
    let uri=null, active=-1, lastSource=null, rows=[], wide=false, manual=0, fileFor='', lastFrame=0;
    let playButton=null, frame=0, lastMeta='', oldPanel=null, restoreFocus=null, spacer=null, stopped=false;
    let entering=false, leaving=false, dismissed=false, isFull=false, revision=0, dirty=true, snap=true;
    let readingOffset=0, lastSettings='', lastControls=-Infinity, drag=false, lastPlayed=null, volumeDrag=false;
    const safeItem=()=>!!uri && current()?.uri===uri && /^spotify:(track|local):/.test(uri);
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
    const label=(el,value)=>{el.title=value;el.setAttribute('aria-label',value);};
    // Both columns keep their own DOM, focus and scroll state during a swap.
    const view=q('.view'), panel=q('.meta'), cover=q('.cover'), swap=q('.swap');
    const compact=window.matchMedia('(max-width:720px),(max-height:490px)');
    const all=selector=>Array.from(root.querySelectorAll(selector));
    const drawer=q('.drawer'),edit=q('.edit'),find=q('.find input'),draft=q('.draft'),notice=q('.notice');
    const lookKey=id+':look:v1',lyricKey=track=>id+':text:'+track,offsetKey=()=>id+':offset:'+uri;
    const localRead=key=>read(()=>window.localStorage.getItem(key),'');
    const embeddedFonts=[],drafts=new Map();
    let editing=false,tab='gallery',draftTrack='',currentLines=[],artURL='',pageAnim=null;
    let look={...defaults}, overrides={};
    let systemQuiet=reduced.matches;
    const quiet=()=>reduced.matches||look.calm;
    function localWrite(key,value){
      try{
        if(value===null)window.localStorage.removeItem(key);
        else window.localStorage.setItem(key,value);
        q('.storage-warning').hidden=true;
        return true;
      }catch{
        q('.storage-warning').textContent='Spotify не смог сохранить изменения на этом устройстве.';
        q('.storage-warning').hidden=false;
        return false;
      }
    }
    function loadWideFont(){
      if(embeddedFonts.length||!window.FontFace||!document.fonts)return;
      for(const [unicodeRange,data] of fontFiles()){
        const face=new window.FontFace('DRP Wide',Uint8Array.from(atob(data),c=>c.charCodeAt(0)),{weight:'200 900',unicodeRange});
        embeddedFonts.push(face);
        document.fonts.add(face);
        face.load().then(resize,()=>{document.fonts.delete(face);resize();});
      }
    }
    // Wait for the next image before blending. A late response cannot replace newer art.
    function showArt(url){
      if(url===artURL)return;
      artURL=url;
      const images=[q('.art'),q('.bg'),q('.thumbnail')];
      function commit(value,blend=false){
        if(stopped||url!==artURL)return;
        for(const img of images){
          if(blend&&wide&&!quiet()&&!img.hidden&&img.animate){
            const old=img.cloneNode(false);
            old.classList.add('outgoing');
            img.after(old);
            const fade=old.animate([{opacity:getComputedStyle(old).opacity},{opacity:0}],{duration:680,easing:'cubic-bezier(.35,.03,.24,1)',fill:'forwards'});
            fade.onfinish=fade.oncancel=()=>old.remove();
          }
          img.hidden=!value;
          if(value)img.src=value;else img.removeAttribute('src');
        }
      }
      if(!url||!wide||!window.Image||images[0].hidden){commit(url);return;}
      const next=new window.Image();
      next.src=url;
      next.decode().then(()=>commit(url,true),()=>commit(''));
    }
    overrides=validDesign(read(()=>JSON.parse(localRead(lookKey)),{}));
    function applyLook(){
      look={...defaults,...overrides};
      const off=localRead(offsetKey());
      readingOffset=off!==''&&Number.isFinite(+off)?clamp(+off,-5000,5000):0;
      const prop=(key,val)=>host.style.setProperty('--'+key,String(val));
      const size=look.size,r=size/104;
      prop('fs',size+'px');prop('adaptive',5.04*r+'vw');prop('fit',10.3*r+'vh');
      prop('small-w',6.15*r+'vw');prop('small-h',8.8*r+'vh');
      prop('fw',look.weight);prop('space',look.space/2+'em');
      prop('face',faces[look.face][1]);prop('tracking',((look.face==='wide'?-.029:-.022)+look.tracking/100)+'em');
      prop('optical',look.face==='wide'?.91:1);prop('leading',(look.face==='wide'?1.2:1.12)*look.leading/100);
      prop('align',look.align);prop('origin',aligns[look.align][1]);
      styleStage();
      applyStudio(prop);styleWords();
      for(const [cls,value] of Object.entries({flat:!look.backdrop,breathe:look.breathe,calm:look.calm,'no-sweep':!look.sweep}))host.classList.toggle(cls,value);
      if(editing)syncPrefs();
      layout();
    }
    const demoRows=all('.demo-lines > *'),demoPlay=q('.demo-play'),motionNote=q('.motion-status');
    let demoAnimations=[],selectionSlide=null;
    function stopSelection(){
      if(!selectionSlide)return;
      selectionSlide.cancel();selectionSlide=null;
      for(const p of all('.motion-selection'))p.remove();
      for(const grid of all('.choice-grid.selecting'))grid.classList.remove('selecting');
    }
    function slideSelection(key){
      const grid=q('.choice-grid.'+key),from=grid.querySelector('[aria-pressed=true]');
      const start=grid.querySelector('.motion-selection')?.getBoundingClientRect()||from?.getBoundingClientRect();
      stopSelection();
      return ()=>{
        const to=grid.querySelector('[aria-pressed=true]');
        if(!to||!start||quiet()||!to.animate||!to.offsetWidth||from===to)return;
        const rect=to.getBoundingClientRect(),pill=document.createElement('i');
        pill.className='motion-selection';pill.setAttribute('aria-hidden','true');
        to.append(pill);grid.classList.add('selecting');
        const a=selectionSlide=pill.animate([{transform:'translate('+(start.left-rect.left)+'px,'+(start.top-rect.top)+'px)'},
          {transform:'none'}],{duration:300,easing:'cubic-bezier(.2,.8,.25,1)'});
        a.oncancel=a.onfinish=()=>{
          pill.remove();
          if(selectionSlide===a){selectionSlide=null;grid.classList.remove('selecting');}
        };
      };
    }
    function stopPreview(){
      demoStart=null;
      for(const a of demoAnimations)a.cancel();
      demoAnimations=[];
    }
    function motionStatus(){
      wordStatus();
      demoPlay.disabled=quiet()||!look.lineMotion;
      motionNote.textContent=reduced.matches?'Анимация отключена в настройках движения системы.':
        look.calm?'Включён режим «Уменьшить движение».':
        !look.lineMotion?'Переходы выключены. Строки меняются сразу.':
        motionsByName[look.motion].name+' · '+look.speed+' % · Применяется сразу';
    }
    function previewMotion(live=false){
      stopPreview();
      if(!editing||quiet()||!look.lineMotion||!demoPlay.offsetWidth)return;
      const preset=motionsByName[look.motion];
      if(live&&wide&&rows.length&&!manual){
        if(dirty)paint();
        cancelMotion();
        const center=Math.max(0,anchorIndex()),start=Math.max(0,center-4);
        const shift=clamp((rows[center]?.b.offsetHeight||80)*.45,22,84);
        rows.slice(start,center+6).forEach(({b},j)=>{
          if(!b.animate)return;
          const [frames,options]=lineTransition(preset,look.speed,shift,j+start-center,1);
          frames[0].opacity??=Number(getComputedStyle(b).opacity)*.52;
          motions.push(b.animate(frames,options));
        });
      }
      demoRows.forEach((row,i)=>{
        const [frames,options]=lineTransition(preset,look.speed,row.offsetHeight,i-1,.52);
        // Let the middle line take focus as the previous one moves up.
        frames[0].opacity??=i===0?1:i===1?.56:0;
        frames[1].opacity=i===1?1:.56;
        demoAnimations.push(row.animate(frames,options));
      });
    }
    // The system preference can change between frames before a change event is dispatched.
    function syncMotionPreference(){
      if(systemQuiet===reduced.matches)return;
      systemQuiet=reduced.matches;styleWords();
      stopPreview();stopSelection();cancelMotion();
      if(editing){motionStatus();previewWords();}
      layout();
    }
    demoPlay.onclick=()=>previewMotion(true);
    function syncPrefs(){
      syncStudio();motionStatus();syncPanelSettings();
      for(const el of all('[data-choice]'))el.setAttribute('aria-pressed',String(String(look[el.dataset.choice])===el.dataset.value));
      for(const el of all('[data-flag]'))el.checked=look[el.dataset.flag];
      for(const el of all('[data-range]')){
        const key=el.dataset.range,value=key==='offset'?readingOffset:look[key];
        el.value=String(value);
        el.style.setProperty('--pos',(Number(el.value)-Number(el.min))/(Number(el.max)-Number(el.min))*100+'%');
        const label=(key==='offset'&&value>0?'+':'')+String(value).replace('.',',')+ranges[key][3];
        q('[data-for="'+key+'"]').textContent=label;
        el.setAttribute('aria-valuetext',label);
        if(key==='offset')el.disabled=!safeItem();
      }
      q('.reset-offset').disabled=!safeItem()||localRead(offsetKey())==='';
      const relocate=q('.relocate');
      relocate.hidden=compact.matches||look.stage==='focus'||service==='tidal';
      relocate.textContent=left?'Переместить плеер вправо':'Переместить плеер влево';
    }
    function adjust(k,value){
      if(k==='offset'){
        if(!safeItem()||draftTrack!==uri)return;
        localWrite(offsetKey(),value===null?null:String(value));
      }else{
        if(k==='theme')for(const key of ['topColor','baseColor','activeColor','wordColor','lineGlowColor','wordGlowColor'])delete overrides[key];
        if(k==='glow')overrides.lineGlow=look.lineGlow;
        if(k==='glowPower')overrides.lineGlowPower=look.lineGlowPower;
        if(value===null)delete overrides[k];else overrides[k]=value;
        localWrite(lookKey,JSON.stringify(overrides));
      }
      if(wordOptions.has(k)){
        const finish=k==='wordMotion'?slideSelection(k):null;
        look[k]=overrides[k]??defaults[k];
        styleWords();syncPrefs();finish?.();paint();previewWords();
        return;
      }
      if(['motion','speed','stagger','motionPower','lineMotion'].includes(k)){
        const finish=k==='motion'?slideSelection(k):null;
        if(!value)cancelMotion();
        look[k]=overrides[k]??defaults[k];
        syncPrefs();finish?.();previewMotion(true);
        return;
      }
      applyLook();
      if(k==='calm'){stopSelection();cancelMotion();previewMotion(true);previewWords();}
    }
    for(const btn of all('[data-choice]'))btn.onclick=()=>adjust(btn.dataset.choice,btn.dataset.choice==='weight'?+btn.dataset.value:btn.dataset.value);
    for(const el of all('[data-range]'))el.oninput=()=>adjust(el.dataset.range,Number(el.value));
    for(const el of all('[data-flag]'))el.onchange=()=>adjust(el.dataset.flag,el.checked);
    q('.reset-offset').onclick=()=>adjust('offset',null);
    q('.reset-look').onclick=()=>useDesign({});
    q('.relocate').onclick=()=>{if(!compact.matches){moveTo(!left);syncPrefs();}};
    function selectPage(name,animate=true){
      stopPreview();stopSelection();tab=name;
      if(!editing)return;
      const search=find.value.trim().toLowerCase();
      if(name==='player'&&!search&&updateMode!=='manual'&&Date.now()-lastVersionCheck>=releasePeriod)checkRelease(false);
      q('.drawer-head h2').textContent=search?'Поиск':tabs[name][1];
      q('.drawer-head p').textContent=search?'Результаты по всем разделам':tabs[name][2];
      for(const btn of all('[data-tab]'))btn.setAttribute('aria-pressed',String(!search&&btn.dataset.tab===name));
      motionPanels(!!search);
      let found=0;
      for(const page of all('[data-page]')){
        let any=false;
        for(const el of page.querySelectorAll('.setting')){
          const haystack=el.dataset.find+' '+el.querySelector('h3').textContent+' '+(page.dataset.page==='text'?'':el.textContent);
          el.hidden=!!search&&!haystack.toLowerCase().includes(search);
          if(!el.hidden)any=true;
        }
        page.hidden=search?!any:page.dataset.page!==name;
        if(!page.hidden)found++;
      }
      q('.reset-look').hidden=!!search;
      q('.no-results').hidden=!!found;
      const scroller=q('.drawer-scroll');
      scroller.scrollTop=0;
      pageAnim?.cancel();
      if(name==='motion'&&!search){if(motionPage==='words')previewWords();else previewMotion();}
      if(animate&&!quiet()&&scroller.animate)pageAnim=scroller.animate(
        [{opacity:.22,filter:'blur(5px)',transform:'translateY(9px)'},{opacity:1,filter:'blur(0px)',transform:'none'}],
        {duration:310,easing:'cubic-bezier(.2,.8,.25,1)'});
    }
    function showEditor(on){
      if(!wide||on===editing)return;
      closeOptions();finishSlide();
      if(on){closeVideoMenu();releaseSurface();}
      editing=on;
      host.classList.toggle('editing',on);
      edit.setAttribute('aria-expanded',String(on));
      drawer.inert=!on;
      if(on){
        syncPrefs();syncTrack();find.value='';selectPage(tab,false);
        q('.dismiss').focus({preventScroll:true});
      }else{
        pageAnim?.cancel();stopPreview();stopSelection();
        edit.focus({preventScroll:true});
      }
    }
    for(const btn of all('[data-tab]'))btn.onclick=()=>{find.value='';selectPage(btn.dataset.tab);};
    edit.onclick=()=>showEditor(true);
    q('.dismiss').onclick=q('.scrim').onclick=()=>showEditor(false);
    find.oninput=()=>selectPage(tab,false);
    function editorKeys(e){
      if(e.isComposing)return;
      const target=e.composedPath?.()[0]||e.target;
      if(e.key==='Escape'&&target?.classList?.contains?.('hex'))return;
      if(e.key==='Escape'){
        e.stopImmediatePropagation();e.preventDefault();
        if(!e.repeat)showEditor(false);
      }else if(e.key==='Tab'){
        const focusable=[...drawer.querySelectorAll('button:enabled,input:enabled,textarea:enabled,select:enabled,a[href]')].filter(el=>el.getClientRects().length);
        const index=focusable.indexOf(target);
        if(index===-1||index===(e.shiftKey?0:focusable.length-1)){
          e.preventDefault();e.stopImmediatePropagation();
          focusable[e.shiftKey?focusable.length-1:0]?.focus({preventScroll:true});
        }
      }else if(target===draft&&e.ctrlKey&&e.code==='KeyS'){
        e.stopImmediatePropagation();e.preventDefault();q('.save-draft').click();
      }
    }
    for(const type of ['keydown','keyup','keypress'])drawer.addEventListener(type,e=>e.stopPropagation());

    // Text edits are keyed by track URI. A draft can never be saved to a different song.
    function parseFile(name,raw){
      if(/\.ttml$/i.test(name))return parseTTML(raw);
      if(/\.yrc$/i.test(name))return parseYRC(raw);
      return parseText(raw);
    }
    function parseText(raw){
      if(typeof raw!=='string'||raw.length>512000)return [];
      const timed=lrc(raw);
      if(timed.length)return timed;
      return raw.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(text=>({text,time:null,words:[]}));
    }
    function readEdit(record){
      const data=read(()=>JSON.parse(record));
      if(!Array.isArray(data)||data.length>3000)return [];
      return data.filter(r=>typeof r?.text==='string'&&(r.time===null||Number.isFinite(r.time))).map(r=>({...r,words:Array.isArray(r.words)?r.words:[]}));
    }
    const draftTiming=new Map();
    function stamp(value){
      const t=Math.max(0,Math.round(value));
      return String(Math.floor(t/60000)).padStart(2,'0')+':'+String(Math.floor(t/1000)%60).padStart(2,'0')+'.'+String(t%1000).padStart(3,'0');
    }
    function asText(lines=currentLines){
      if(lines?.length&&lines===choicesForTrack.musixmatch)return '';
      return lines.map(row=>{
        if(!Number.isFinite(row.time))return row.text;
        return '['+stamp(row.time)+'] '+row.text;
      }).join('\n');
    }
    function syncTrack(){
      const ok=safeItem(), changed=draftTrack!==uri;
      draftTrack=uri;
      q('.track-label').textContent=q('.title').textContent;
      q('.track-sub').textContent=q('.artist').textContent;
      draft.disabled=q('.load-draft').disabled=q('.save-draft').disabled=!ok;
      q('.reset-draft').disabled=!ok||!(drafts.has(uri)||imports.has(uri)||localRead(lyricKey(uri)));
      if(changed||!drafts.has(uri)){
        draft.value=ok?(drafts.get(uri)??asText()):'';
        draft.scrollTop=0;
        notice.textContent=drafts.has(uri)?'Черновик ещё не сохранён.':
          currentLines===choicesForTrack.musixmatch?'Musixmatch доступен для просмотра. Здесь можно добавить свою версию.':'';
      }
      if(changed)syncPrefs();
    }
    draft.oninput=()=>{
      if(draftTrack!==uri||!safeItem())return;
      drafts.set(uri,draft.value);
      q('.reset-draft').disabled=false;
      notice.textContent='Черновик ещё не сохранён.';
    };
    function setLineTime(step){
      if(!safeItem()||draftTrack!==uri||draft.disabled)return;
      const raw=draft.value,pos=draft.selectionStart,begin=raw.slice(0,pos).lastIndexOf('\n')+1;
      const next=raw.indexOf('\n',pos),end=next<0?raw.length:next;
      const line=raw.slice(begin,end),tag=/^\s*\[(\d+:\d{1,2}(?:[.:]\d{1,3})?)\]\s*/.exec(line);
      const content=line.slice(tag?.[0].length||0);
      if(!content.trim()||/^\s*\[/.test(content)){notice.textContent='Выбери строку песни с одной меткой времени или без неё.';return;}
      const old=tag?ms(tag[1]):progressMs();
      const value=clamp(step===0?progressMs():old+step,0,durationMs()||86400000),delta=value-old;
      const changed='['+stamp(value)+'] '+content.replace(/<(\d+:\d{1,2}(?:[.:]\d{1,3})?)>/g,(_,t)=>'<'+stamp(ms(t)+delta)+'>');
      if(raw.length+changed.length-line.length>512000){notice.textContent='Текст слишком большой.';return;}
      const original=draftTiming.get(uri)||currentLines;
      if(tag&&original!==choicesForTrack.musixmatch){
        const shift=row=>({...row,time:Math.max(0,row.time+delta),
          ...(Number.isFinite(row.end)?{end:Math.max(0,row.end+delta)}:{}),
          ...(row.words?{words:row.words.map(shift)}:{}),...(row.backing?{backing:row.backing.map(shift)}:{})});
        const timed=original.map(row=>row.time===old&&row.text===content.trim()?shift(row):row);
        if(original===choicesForTrack.unison&&details.unison?.credit&&timed[0])timed[0]={...timed[0],unisonCredit:details.unison.credit};
        draftTiming.set(uri,timed);
      }
      draft.setRangeText(changed,begin,end,'end');draft.oninput();draft.focus({preventScroll:true});
      notice.textContent='Время строки '+stamp(value)+' · нажми «Сохранить».';
    }
    q('.stamp-minus').onclick=()=>setLineTime(-100);
    q('.stamp-plus').onclick=()=>setLineTime(100);
    q('.stamp-now').onclick=()=>setLineTime(0);
    q('.save-draft').onclick=()=>{
      if(!safeItem()||draftTrack!==uri)return;
      const raw=draft.value, data=parseText(raw);
      if(!data.length||data.length>3000){notice.textContent='Введи от 1 до 3000 строк.';return;}
      if(data[0].time!==null&&raw.split(/\r?\n/).some(s=>s.trim()&&!/^\s*\[(?:\d+:\d{1,2}(?:[.:]\d{1,3})?|[a-z]+:.*)\]/i.test(s))){
        notice.textContent='Есть строки без времени. Добавь метки ко всем строкам или убери их у всех.';return;
      }
      const original=draftTiming.get(uri)||currentLines;
      const timed=new Map(original.filter(r=>r.time!==null).map(row=>[Math.round(row.time)+'\n'+row.text,row]));
      for(const row of data)if(row.time!==null){
        const saved=timed.get(row.time+'\n'+row.text);
        if(!saved)continue;
        if(!row.words.length)row.words=saved.words||[];
        for(const k of ['voice','end','backing'])if(saved[k]!=null)row[k]=saved[k];
      }
      const attribution=original===choicesForTrack.unison?details.unison?.credit:original[0]?.unisonCredit;
      if(attribution)data[0].unisonCredit=attribution;
      if(!localWrite(lyricKey(uri),JSON.stringify(data)))return;
      draftTiming.delete(uri);drafts.delete(uri);imports.delete(uri);lastSource=null;refresh();syncTrack();
      notice.textContent='Текст сохранён на этом устройстве.';
    };
    q('.reset-draft').onclick=()=>{
      if(!safeItem()||draftTrack!==uri)return;
      if(!localWrite(lyricKey(uri),null))return;
      draftTiming.delete(uri);drafts.delete(uri);imports.delete(uri);lastSource=null;refresh();syncTrack();notice.textContent='Восстановлен исходный текст.';
    };
    const draftFile=q('.draft-file');
    let uploadFor='';
    q('.load-draft').onclick=()=>{uploadFor=uri;draftFile.value='';draftFile.click();};
    draftFile.onchange=async()=>{
      const f=draftFile.files[0],track=uploadFor;
      if(!f)return;
      if(f.size>512000){notice.textContent='Выбери файл до 500 КБ.';return;}
      try{
        const raw=await f.text();
        if(!safeItem()||track!==uri||track!==draftTrack)return;
        if(/\.(ttml|yrc)$/i.test(f.name)){
          const parsed=parseFile(f.name,raw);
          if(!parsed.length){notice.textContent='В файле нет строк с метками времени.';return;}
          draftTiming.set(uri,parsed);draft.value=asText(parsed);
        }else{draftTiming.delete(uri);draft.value=raw;}
        draft.oninput();
      }catch{notice.textContent='Не удалось прочитать файл.';}
    };
    // Word effects use the same clock for karaoke, transforms and preview. No per-word timers.
    const wordDemoRows=all('.sample-phrase .word').map((el,i)=>({
      el,start:[0,320,1120][i],end:[320,1120,2200][i],percent:-1
    }));
    const wordPlay=q('.word-replay'),wordNote=q('.word-status');
    const wordOptions=new Set(['wordMotion','wordSpeed','wordPower','wordEdge','sweep','glow','glowPower','lift','liftPower']);
    let motionPage='lines',demoStart=null,wordGeneration=0,wordSignature='',segmenter;
    function styleWords(){
      const signature=[...wordOptions].map(k=>look[k]).join('|')+'|'+quiet()+'|'+wide;
      if(wordSignature===signature)return;
      wordSignature=signature;wordGeneration++;
      host.setAttribute('data-word-fx',quiet()?'fill':look.wordMotion);
      host.classList.toggle('no-sweep',!look.sweep);
      host.style.setProperty('--feather',(look.wordEdge*.003)+'em');
      host.style.setProperty('--feather-inner',(look.wordEdge*.0012)+'em');
    }
    function motionPanels(search=false){
      q('.motion-head').hidden=search;
      for(const panel of all('[data-motion-panel]'))panel.hidden=!search&&panel.dataset.motionPanel!==motionPage;
      for(const el of all('[data-sample]'))el.hidden=el.dataset.sample!==motionPage;
      for(const el of all('[data-mode-tab]'))el.setAttribute('aria-pressed',String(el.dataset.modeTab===motionPage));
    }
    function wordStatus(){
      q('[data-mode-tab=lines] small').textContent=look.lineMotion?motionsByName[look.motion].name:'Без перехода';
      q('[data-mode-tab=words] small').textContent=look.sweep?wordEffects[look.wordMotion].name:'Без подсветки';
      wordPlay.disabled=!look.sweep||quiet();
      wordNote.textContent=!look.sweep?'Подсветка выключена. Выбранный эффект сохранён.':
        quiet()?'Движение ограничено. Работает обычная подсветка.':
        wordEffects[look.wordMotion].name+' · '+look.wordPower+' % · В такт вокалу';
      for(const b of all('[data-choice=wordMotion],[data-flag=glow],[data-flag=lift]'))b.disabled=!look.sweep;
      for(const [k,off] of Object.entries({
        speed:!look.lineMotion,motionPower:!look.lineMotion,stagger:!look.lineMotion||!motionsByName[look.motion].lag,
        softness:!look.blur,lineGlowPower:!look.lineGlow,wordSpeed:!look.sweep,wordEdge:!look.sweep||['karaoke','typewriter'].includes(look.wordMotion),
        wordPower:!look.sweep,glowPower:!look.sweep||!look.glow,liftPower:!look.sweep||!look.lift
      })){
        const el=q('[data-range='+k+']');
        el.disabled=off;
        if(k==='stagger')el.title=off?'Интервал доступен для переходов с задержкой между строками.':'';
      }
    }
    function previewWords(){
      demoStart=null;
      if(!editing||motionPage!=='words'||!wordPlay.offsetWidth)return;
      if(look.sweep&&!quiet())demoStart=performance.now();
      paintWordDemo(performance.now(),true);
    }
    function paintWordDemo(now,force=false){
      if(demoStart===null&&!force)return;
      const elapsed=demoStart===null?760:now-demoStart;
      for(const w of wordDemoRows)paintWord(w,elapsed,true);
      if(elapsed>2500)demoStart=null;
    }
    wordPlay.onclick=previewWords;
    for(const btn of all('[data-mode-tab]'))btn.onclick=()=>{
      const next=btn.dataset.modeTab;
      stopPreview();stopSelection();motionPage=next;
      motionPanels();motionStatus();
      q('.drawer-scroll').scrollTop=0;
      if(next==='words')previewWords();else previewMotion();
      const panel=q('[data-motion-panel='+next+']');
      if(!quiet())panel.animate?.([{opacity:.4,translate:next==='words'?'8px 0':'-8px 0'},{opacity:1,translate:'0 0'}],
        {duration:230,easing:'ease-out'});
    };
    // Read grapheme boundaries once for the current word. Keep the original text node,
    // shaping and line breaks intact, including combining marks and right-to-left scripts.
    function glyphStops(w){
      if(w.stops&&w.stopsVersion===wordGeneration)return w.stops;
      const el=w.el,text=el.textContent;
      segmenter??=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
      const parts=segmenter?Array.from(segmenter.segment(text),part=>part.segment):Array.from(text);
      const stops=[0],range=document.createRange?.();
      const width=el.getBoundingClientRect().width;
      let offset=0;
      if(parts.length<=96)for(let i=0;i<parts.length-1;i++){
        offset+=parts[i].length;
        let stop=(i+1)/parts.length;
        if(range&&el.firstChild?.nodeType===3&&width>0){
          range.setStart(el.firstChild,0);range.setEnd(el.firstChild,offset);
          stop=range.getBoundingClientRect().width/width;
        }
        stops.push(clamp(stop,stops.at(-1),1));
      }
      stops.push(1);w.stopsVersion=wordGeneration;return w.stops=stops;
    }
    function paintWord(w,t,demo=false){
      const duration=Math.max(1,w.end-w.start),elapsed=t-w.start;
      const fx=quiet()?'fill':look.wordMotion;
      const wave=fx==='wave'&&look.lift&&elapsed>0;
      const p=clamp(Math.round(1000*elapsed/duration)/10,0,100);
      const moving=wave||elapsed>-55&&elapsed<duration+180;
      if(w.generation===wordGeneration&&w.percent===p&&(!moving&&!w.moving||t===w.t))return;
      w.t=t;w.generation=wordGeneration;w.percent=p;w.moving=moving;
      const el=w.el,style=el.style;
      const progress=p/100,now=p>0&&p<100;
      let edge=p;
      if(now&&(fx==='letters'||fx==='typewriter')){
        const stops=glyphStops(w),count=stops.length-1;
        const j=Math.min(count-1,Math.floor(progress*count));
        if(fx==='typewriter')edge=100*stops[j+1];
        else{
          const rtl=style.getPropertyValue('--flow')==='270deg';
          style.setProperty('--slice-left',100*(rtl?1-stops[j+1]:stops[j])+'%');
          style.setProperty('--slice-right',100*(rtl?stops[j]:1-stops[j+1])+'%');
        }
      }
      const sharp=fx==='typewriter'||fx==='karaoke';
      const em=sharp?0:Number(((edge*.0075-.375)*look.wordEdge/100).toFixed(4));
      style.setProperty('--edge','calc('+edge+'% + '+em+'em)');
      el.classList.toggle('now',now);
      const power=look.wordPower/100,rate=look.wordSpeed/100;
      const sustain=smooth(clamp((duration-140)/810,0,1));
      const attack=smooth(clamp((elapsed+55)*rate/Math.min(290,duration*.48+65),0,1));
      const release=1-smooth(Math.pow(clamp((elapsed-duration*.72)/(duration*.28+180),0,1),1/rate));
      const pulse=moving?attack*release*(.48+.52*sustain):0;
      const amplitude=look.lift&&!quiet()?look.liftPower/100*power*(wide||demo?1:.58):0;
      const lift=amplitude*pulse;
      let y=-.092*lift,sx=1+lift*Math.min(.046,.27/el.textContent.length),sy=1+.058*lift;
      let light=look.glow?pulse*look.glowPower/100*power:0;
      const phase=progress*Math.PI*rate;
      switch(fx){
        case 'glow':light*=1.8;y*=.18;break;
        case 'pop':sx=sy=1+.14*lift*Math.abs(Math.sin(phase));y=0;break;
        case 'rise':y=-.22*lift;sx=sy=1;break;
        case 'letters':y=0;sx=sy=1;style.setProperty('--letter-y',(-.18*lift*Math.abs(Math.sin(phase*3)))+'em');break;
        case 'karaoke':case 'typewriter':sx=sy=1;y=0;break;
        case 'focus':style.setProperty('--defocus',.095*power*(1-smooth(clamp(progress*rate*1.9,0,1)))+'em');y=0;break;
        case 'bounce':y=-.29*lift*Math.abs(Math.sin(phase*2.15))*(1-progress*.7);break;
        case 'neon':light*=1+.48*Math.sin(phase*2);sx=sy=1;y=0;break;
        case 'shimmer':light*=1.25;y*=.3;break;
        case 'reveal':style.setProperty('--reveal',100*(1-smooth(clamp(progress*rate*1.75,0,1)))+'%');y=.11*lift*(1-progress);break;
        case 'glitch':style.setProperty('--split',.052*lift*Math.sin(phase*5)+'em');y=0;break;
        case 'wave':y=wave?-.065*amplitude*Math.sin(elapsed*rate/174):0;sx=sy=1;break;
        case 'ink':style.setProperty('--diffuse',.13*power*(1-progress)+'em');y=0;break;
        case 'stretch':sx=1+lift*Math.min(.21,.56/el.textContent.length)*(.45+.55*sustain);sy=1;y=0;break;
        case 'echo':style.setProperty('--echo-x',.22*lift+'em');y*=.65;break;
      }
      style.setProperty('--rise',clamp(y,-.34,.19).toFixed(4)+'em');
      style.setProperty('--stretch',Math.min(sx,1+Math.min(.3,.55/el.textContent.length)).toFixed(4));
      style.setProperty('--height',Math.min(sy,1.3).toFixed(4));
      style.setProperty('--light',clamp(light*.78,0,1).toFixed(3));
      style.setProperty('--pulse',clamp(power*pulse,0,1).toFixed(3));
      el.classList.toggle('lit',light>0);
    }
    // Updates are limited to the public DRP Marketplace distribution.
    const releaseCheck=q('.release-check'),releaseInstall=q('.release-install'),releaseReload=q('.release-reload');
    const releaseStatus=q('.release-status'),releaseNotes=q('.release-notes');
    const releasePeriod=15*60*1000, reloadKey=id+':marketplace-reload', rejectedKey=id+':failed-update';
    const modeKey=id+':updates:'+(windowsDownloads?'windows':'marketplace');
    const modes=all('[data-release-mode]');
    const updateHints={
      auto:'Проверяем при запуске и каждые 15 минут. Обновляем в фоне, когда редактор закрыт.',
      notify:'Проверяем при запуске и каждые 15 минут. Ты решаешь, когда обновить.',
      manual:'Фоновая проверка выключена. Нажми «Проверить», когда будешь готов.'
    };
    let updateMode=localRead(modeKey),lastVersionCheck=0,nextCheck=Date.now()+2500;
    let versionRequest=null,available=null,toast=null,toastTimer=0,hotLoad=null;
    let postponed='',notified='',failed=read(()=>window.sessionStorage.getItem(rejectedKey),'');
    if(!modes.some(b=>b.dataset.releaseMode===updateMode))updateMode='notify';

    function syncUpdateMode(){
      for(const btn of modes)btn.setAttribute('aria-pressed',String(btn.dataset.releaseMode===updateMode));
      q('.release-hint').textContent=updateHints[updateMode]+(windowsDownloads?' Установщик запускается вручную.':'');
    }
    function dismissRelease(){
      if(toastTimer)clearTimeout(toastTimer);
      toastTimer=0;toast?.remove();toast=null;
    }
    function stopUpdates(){
      versionRequest?.abort();versionRequest=null;
      hotLoad?.cancel();dismissRelease();
    }
    for(const btn of modes)btn.onclick=()=>{
      const mode=btn.dataset.releaseMode;
      if(mode===updateMode||hotLoad)return;
      updateMode=mode;syncUpdateMode();localWrite(modeKey,mode);
      dismissRelease();postponed='';
      if(mode==='manual'){
        versionRequest?.abort();versionRequest=null;releaseCheck.disabled=false;
        if(!available)releaseStatus.textContent='Проверка по запросу.';
      }else if(!available)checkRelease(false);
      else showAvailable();
    };
    syncUpdateMode();

    function releaseBlocker(){
      if(panelDraft)return 'Сохрани или отмени изменения панели перед обновлением.';
      if(drafts.size)return 'Сохрани или сбрось черновики текста перед обновлением.';
      if(!q('.storage-warning').hidden)return 'Сначала сохрани настройки. Есть несохранённые изменения.';
      if(!entry.hidden||pairing||pairCode.value?.trim())return 'Заверши редактирование или подключение перед обновлением.';
      if(mini||openingMini)return 'Закрой мини-окно перед обновлением.';
      if(ownsFull()||entering||leaving)return 'Выйди из полноэкранного режима перед обновлением.';
      if(drag||volumeDrag||grip||movingMini||closingStage||document.hidden)return 'Обновление отложено до возвращения в плеер.';
      return '';
    }
    function canInstallQuietly(){
      return !editing&&!wide&&palette.hidden&&!releaseBlocker();
    }
    function pollReleases(){
      if(stopped||!window.fetch||updateMode==='manual'||versionRequest||hotLoad)return;
      if(Date.now()>=nextCheck){checkRelease(false);return;}
      if(available&&(updateMode==='notify'||!available.integrity||failed===available.version))toastRelease();
      if(updateMode==='auto'&&available?.integrity&&available.version!==failed&&
         available.version!==postponed&&canInstallQuietly())installRelease(true);
    }
    function notesInto(list){
      list.replaceChildren();
      for(const line of available?.notes||[]){
        const li=document.createElement('li');li.textContent=line;list.append(li);
      }
      list.hidden=!list.childElementCount;
    }
    function toastRelease(){
      if(!available||editing||ownsFull()||document.hidden||notified===available.version||
         postponed===available.version||updateMode==='manual'||(!windowsDownloads&&releaseReload.hidden))return;
      dismissRelease();notified=available.version;
      toast=document.createElement('div');toast.id=id+'-update';
      const ui=toast.attachShadow({mode:'open'});
      ui.innerHTML='<style>'+
        ':host{all:initial;position:fixed;z-index:2147483646;right:18px;bottom:108px;max-width:calc(100vw - 36px);width:340px;-webkit-app-region:no-drag}'+
        'aside{box-sizing:border-box;font:500 13px/1.45 SpotifyMixUI,system-ui,sans-serif;letter-spacing:normal;color:#fff;padding:18px 20px;background:linear-gradient(130deg,#20372e,#242528 58%);border:1px solid #ffffff24;border-radius:18px;box-shadow:0 12px 45px #0007}'+
        'header,footer{display:flex;align-items:center;gap:8px}header{font-weight:750;color:#c1f0cf}header:before{content:"";width:8px;height:8px;border-radius:100%;background:#1ed760}'+
        'strong{display:block;font-size:19px;letter-spacing:-.4px;margin:6px 0}ul{padding-left:17px;margin:8px 0 0;color:#fffc;overflow-wrap:anywhere}li+li{margin-top:3px}'+
        'footer{margin-top:15px}button,a{font:inherit;font-weight:700;color:white;border:0;background:#ffffff12;border-radius:40px;padding:8px 15px;cursor:pointer;text-decoration:none}'+
        'footer>:first-child{color:#082416;background:#1ed760}button:hover,a:hover{filter:brightness(1.13)}:focus-visible{outline:2px solid white;outline-offset:3px}'+
        '@media(prefers-reduced-motion:no-preference){aside{animation:appear .24s ease-out}@keyframes appear{from{opacity:0;transform:translateY(8px)}}}</style>'+
        '<aside aria-label="Обновление DRP Lyrics"><header>DRP Lyrics</header><strong role="status"></strong><ul></ul><footer>'+
        (windowsDownloads?'<a target="_blank" rel="noopener noreferrer">Скачать ↗</a>':'<button>Обновить</button>')+
        '<button>Позже</button></footer></aside>';
      ui.querySelector('strong').textContent='Доступна версия '+available.version;
      notesInto(ui.querySelector('ul'));
      const [now,later]=ui.querySelector('footer').children;
      if(windowsDownloads)now.href=releaseInstall.href;
      else now.textContent=releaseReload.textContent;
      now.onclick=()=>{dismissRelease();if(!windowsDownloads)installRelease(false);};
      later.onclick=()=>{postponed=available?.version||'';dismissRelease();};
      document.body.append(toast);
      const expire=()=>{
        if(toast?.matches(':hover,:focus-within'))toastTimer=setTimeout(expire,2500);
        else dismissRelease();
      };
      toastTimer=setTimeout(expire,22000);
    }
    function showAvailable(){
      const {version,integrity}=available;
      releaseCheck.hidden=true;
      notesInto(releaseNotes);
      if(windowsDownloads){
        releaseInstall.href=windowsDownloads+'DRP-Lyrics-Setup-'+version+'-win-x64.zip';
        releaseInstall.hidden=false;
        releaseStatus.textContent='Доступна '+version+'. Распакуй ZIP и открой Install-DRP.cmd. Обновление появится при следующем запуске Spotify.';
        return;
      }
      const pending=read(()=>JSON.parse(window.sessionStorage.getItem(reloadKey)));
      const waiting=pending?.version===version&&Date.now()-pending.time<300000;
      releaseReload.hidden=waiting;releaseCheck.hidden=!waiting;
      if(waiting){
        releaseStatus.textContent='Версия '+version+' ещё распространяется. Проверь через несколько минут.';
        return;
      }
      const live=integrity&&version!==failed;
      releaseReload.textContent=live?'Обновить':'Перезагрузить Spotify';
      releaseStatus.textContent=live?'Доступна '+version+'. '+(updateMode==='auto'?'Обновим после закрытия плеера и редактора.':'Можно обновить без перезапуска Spotify.'):
        'Доступна '+version+'. Для этого обновления сохрани правки и перезагрузи интерфейс Spotify.';
    }
    async function checkRelease(manualCheck=false){
      if(versionRequest||hotLoad||stopped||(!manualCheck&&updateMode==='manual'))return;
      const request=new AbortController();
      versionRequest=request;nextCheck=Date.now()+releasePeriod;
      const timer=setTimeout(()=>request.abort(),8000);
      releaseCheck.disabled=true;
      releaseStatus.textContent='Проверяю версию…';
      try{
        const response=await fetch('https://raw.githubusercontent.com/DRPtape/DRP-Lyrics/main/manifest.json',{
          signal:request.signal,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'
        });
        if(!response.ok)throw Error();
        const manifest=await response.json();
        if(stopped||request.signal.aborted||request!==versionRequest)throw Error();
        const order=versionOrder(manifest?.version,drpVersion);
        if(order===null||manifest.name!=='DRP Lyrics'||manifest.main!=='DRP-Lyrics-Native.js')throw Error();
        lastVersionCheck=Date.now();
        releaseCheck.hidden=false;releaseCheck.textContent='Проверить';
        releaseInstall.hidden=releaseReload.hidden=releaseNotes.hidden=true;
        dismissRelease();available=null;
        if(order<=0){
          releaseStatus.textContent=order===0?'Установлена актуальная версия.':'Установленная версия новее опубликованной.';
          return;
        }
        const integrity=typeof manifest.drpIntegrity==='string'&&/^sha384-[a-zA-Z0-9+/]{64}$/.test(manifest.drpIntegrity)?manifest.drpIntegrity:'';
        const notes=Array.isArray(manifest.drpNotes)?manifest.drpNotes.filter(s=>typeof s==='string'&&s.length<=120).slice(0,3):[];
        available={version:manifest.version,integrity,notes};
        if(manualCheck||editing&&tab==='player')notified=available.version;
        showAvailable();
        if(!manualCheck&&(updateMode==='notify'||!integrity||failed===available.version))toastRelease();
      }catch{
        if(!stopped&&request===versionRequest){
          available=null;dismissRelease();
          releaseReload.hidden=releaseInstall.hidden=releaseNotes.hidden=true;
          releaseCheck.hidden=false;releaseCheck.textContent='Повторить';
          releaseStatus.textContent='Не удалось проверить версию. Проверь подключение к GitHub.';
        }
      }finally{
        clearTimeout(timer);
        if(versionRequest===request){versionRequest=null;releaseCheck.disabled=false;}
      }
    }
    releaseCheck.onclick=()=>checkRelease(true);
    releaseReload.onclick=()=>installRelease(false);

    // Let Chromium verify the complete response before the new entry point can run.
    // Only our fixed public project and file are allowed, never a URL from a manifest.
    async function installRelease(automatic){
      if(windowsDownloads||stopped||!available||hotLoad||versionRequest||window[id]!==dispose)return;
      const {version,integrity}=available;
      const blocked=releaseBlocker();
      if(blocked){releaseStatus.textContent=blocked;if(!automatic)info(blocked);return;}
      if(!integrity||failed===version){
        if(automatic||releaseReload.hidden)return;
        read(()=>window.sessionStorage.setItem(reloadKey,JSON.stringify({version,time:Date.now()})));
        window.location.reload();
        return;
      }
      dismissRelease();
      releaseReload.disabled=true;releaseStatus.textContent='Загружаю и проверяю '+version+'…';
      for(const btn of modes)btn.disabled=true;
      const script=document.createElement('script');
      const controller=new AbortController();
      let entryPoint=null,timeout=0;
      const cleanup=()=>{
        clearTimeout(timeout);controller.abort();script.onload=script.onerror=script.drpRegister=null;
        script.remove();hotLoad=null;
        releaseReload.disabled=false;
        for(const btn of modes)btn.disabled=false;
      };
      const unsuccessful=()=>{
        cleanup();
        if(stopped)return;
        failed=version;showAvailable();
        releaseStatus.textContent='Не удалось загрузить проверенную сборку. Версия '+drpVersion+' работает. Сохрани правки перед перезагрузкой.';
        info('DRP Lyrics · обновление отложено. Текущая версия сохранена.');
      };
      hotLoad={cancel:cleanup};
      timeout=setTimeout(unsuccessful,18000);
      try{
        if(!('integrity' in script))throw Error();
        let ref='HEAD';
        // Prefer a commit URL to avoid stale default-branch CDN entries.
        const short=setTimeout(()=>controller.abort(),3500);
        try{
          const response=await fetch('https://api.github.com/repos/DRPtape/DRP-Lyrics/git/ref/heads/main',{
            credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal
          });
          if(response.ok){
            const sha=(await response.json())?.object?.sha;
            if(typeof sha==='string'&&/^[a-f0-9]{40}$/.test(sha))ref=sha;
          }
        }catch{}finally{clearTimeout(short);}
        if(stopped||!hotLoad||window[id]!==dispose)return;
        script.dataset.drpHot='1';
        script.crossOrigin='anonymous';script.referrerPolicy='no-referrer';script.integrity=integrity;
        script.drpRegister=(candidate,start)=>{
          if(candidate===version&&typeof start==='function')entryPoint=start;
        };
        script.onerror=unsuccessful;
        script.onload=()=>{
          if(!entryPoint){unsuccessful();return;}
          cleanup();
          if(stopped||window[id]!==dispose)return;
          const reason=releaseBlocker();
          if(reason||automatic&&!canInstallQuietly()){
            showAvailable();if(reason)releaseStatus.textContent=reason;
            return;
          }
          const state={wide,editing,tab,imports:new Map(imports),videoFiles:new Map(videoFiles),videoModes:new Map(videoModes)};
          try{
            entryPoint(state);
            if(!window[id]?.ready||window[id].drpVersion!==version||window[id].distribution!=='marketplace')throw Error();
          }catch{
            failed=version;
            read(()=>window.sessionStorage.setItem(rejectedKey,version));
            if(window[id]!==dispose){
              read(()=>window[id]?.());
              try{init(state);}catch{info('Не удалось восстановить DRP. Перезагрузи интерфейс Spotify.');return;}
            }else showAvailable();
            info('DRP Lyrics · ошибка запуска. Восстановлена версия '+drpVersion+'.');
            return;
          }
          read(()=>window.sessionStorage.removeItem(rejectedKey));
          info('DRP Lyrics обновлён до '+version);
        };
        script.src='https://cdn.jsdelivr.net/gh/DRPtape/DRP-Lyrics@'+ref+'/DRP-Lyrics-Native.js?v='+version;
        document.head.appendChild(script);
      }catch{unsuccessful();}
    }
    // The same card follows playback in the sidebar, the mini window and the large player.
    const nameKey=id+':card-name:v1', rename=q('.rename'), entry=q('.name-entry'), setting=q('.name-setting');
    const badge=q('.source-credit'), popout=q('.popout'), header=q('header');
    let mini=false,pip=null,openingMini=false,movingMini=null,miniAnimation=null;
    let cardName=(localRead(nameKey)||'').trim().slice(0,40);
    function updateName(){
      const title=cardName||'DRP Lyrics';
      q('.rename strong').textContent=title;
      label(rename,title+' · Нажми, чтобы изменить название');
      q('section').setAttribute('aria-label',title);
      setting.value=cardName;
      if(pip)pip.document.title=title;
    }
    function saveName(value){
      const name=value.trim().slice(0,40);
      if(name!==cardName){
        if(!localWrite(nameKey,name||null))info('Название изменено только на этот сеанс.');
        cardName=name;
      }
      updateName();
    }
    updateName();
    rename.onclick=()=>{
      entry.value=cardName||'DRP Lyrics';
      rename.hidden=true;entry.hidden=false;
      entry.focus({preventScroll:true});entry.select();
    };
    entry.onblur=()=>{
      if(entry.hidden)return;
      entry.hidden=true;rename.hidden=false;
      saveName(entry.value);
    };
    setting.onchange=()=>saveName(setting.value);
    function cardKeys(e){
      const target=e.composedPath?.()[0]||e.target;
      if(target===entry||target===setting){
        if(e.isComposing)return true;
        if(e.key==='Escape'||e.key==='Enter'){
          e.preventDefault();e.stopImmediatePropagation();
          if(e.key==='Escape')target.value=cardName;
          target.blur();
          if(target===entry)rename.focus({preventScroll:true});
        }
        return true;
      }
      if(mini&&e.key==='Escape'&&!e.defaultPrevented&&!e.isComposing){
        e.preventDefault();e.stopImmediatePropagation();closeMini();return true;
      }
      return false;
    }
    for(const field of [entry,setting]){
      for(const type of ['keydown','keyup','keypress'])field.addEventListener(type,e=>e.stopPropagation());
    }
    function showSource(selected,local,message){
      const grade=engine.grade(currentLines);
      badge.hidden=!grade||(!selected&&!local);
      if(badge.hidden){badge.textContent='';return;}
      let name=providers[selected];
      if(local)name=imports.has(uri)?'Файл':'Свой текст';
      if(selected==='plus'){
        const via=details.plus?.via||'';
        name=/^apple([ _-]?music)?$/i.test(via)?'Apple Music':via||'LyricsPlus';
      }
      badge.textContent=name+' · '+['','plain','line sync','word sync'][grade];
      badge.title=local?message+' · '+levels[grade]:message;
    }
    function detachCard(container){
      if(host.isConnected){
        spacer=document.createElement('div');
        spacer.setAttribute('aria-hidden','true');
        spacer.style.cssText='flex:none;width:100%;height:'+host.getBoundingClientRect().height+'px;pointer-events:none';
        host.before(spacer);
      }
      container.append(host);
    }
    function restoreCard(){
      if(spacer?.isConnected)spacer.replaceWith(host);
      else {host.remove();oldPanel=null;mount();}
      spacer=null;
    }
    function placeMini(x,y){
      const r=host.getBoundingClientRect();
      host.style.setProperty('--mini-x',clamp(x??r.left,8,window.innerWidth-r.width-8)+'px');
      host.style.setProperty('--mini-y',clamp(y??r.top,8,window.innerHeight-r.height-8)+'px');
    }
    header.onpointerdown=e=>{
      if(!mini||pip||e.button!==0||!e.isPrimary||e.target.closest('button,input,a[href]'))return;
      const r=host.getBoundingClientRect();
      movingMini={id:e.pointerId,x:e.clientX-r.left,y:e.clientY-r.top};
      header.setPointerCapture(e.pointerId);e.preventDefault();
    };
    header.onpointermove=e=>{
      if(movingMini?.id===e.pointerId)placeMini(e.clientX-movingMini.x,e.clientY-movingMini.y);
    };
    header.onlostpointercapture=header.onpointercancel=header.onpointerup=()=>{movingMini=null;};
    function closeMini(){
      if(!mini)return;
      showPalette(false);
      const win=pip;
      mini=false;pip=null;movingMini=null;
      miniAnimation?.cancel();miniAnimation=null;
      if(win){
        win.removeEventListener('pagehide',closeMini);
        win.removeEventListener('keydown',keydown,true);
        win.cancelAnimationFrame(frame);
        lastFrame=-Infinity;
        if(!stopped)frame=requestAnimationFrame(animate);
      }
      host.classList.toggle('mini',false);host.classList.toggle('floating',false);
      for(const key of ['width','height','--mini-x','--mini-y'])host.style.removeProperty(key);
      label(popout,'Открыть мини-окно');popout.setAttribute('aria-pressed','false');
      if(!stopped){
        restoreCard();layout();paint();
        popout.focus({preventScroll:true});
      }
      if(win&&!win.closed)win.close();
    }
    popout.onclick=async()=>{
      if(mini){closeMini();return;}
      if(openingMini||wide||stopped)return;
      showPalette(false);
      openingMini=true;
      const ticket=revision;
      let win=null;
      // Some Spotify builds expose Document PiP but reject the request in the desktop shell.
      try{
        win=await window.documentPictureInPicture?.requestWindow({width:410,height:300});
      }catch{}finally{openingMini=false;}
      if(stopped||wide||revision!==ticket){win?.close();return;}
      mini=true;
      if(win&&!win.closed){
        pip=win;
        win.document.body.style.cssText='margin:0;background:#171620;overflow:hidden';
        win.document.title=cardName||'DRP Lyrics';
        win.addEventListener('pagehide',closeMini);
        win.addEventListener('keydown',keydown,true);
        cancelAnimationFrame(frame);lastFrame=-Infinity;
        frame=win.requestAnimationFrame(animate);
      }
      detachCard(pip?pip.document.body:document.body);
      if(spacer)spacer.hidden=true;
      host.classList.toggle('mini',true);host.classList.toggle('floating',!pip);
      if(!pip)placeMini(window.innerWidth-host.offsetWidth-28,window.innerHeight-host.offsetHeight-116);
      popout.setAttribute('aria-pressed','true');
      label(popout,'Вернуть в боковую панель (Esc)');
      layout();paint();popout.focus({preventScroll:true});
      if(!quiet())miniAnimation=host.animate?.([{opacity:.5,transform:'translateY(6px) scale(.98)'},{opacity:1,transform:'none'}],
        {duration:220,easing:'cubic-bezier(.2,.75,.25,1)'});
    };
    // Track ownership, source preference and presentation are independent of the network adapters.
    const engine=createLyricsEngine(lrc,{
      spotify:url=>window.Spicetify.CosmosAsync.get(url),
      fetch:(url,opts)=>window.fetch(url,opts)
    });
    const sourceKey=id+':sources:v1';
    const storedSources=read(()=>JSON.parse(localRead(sourceKey)),{});
    const contactOK=s=>typeof s==='string'&&s.length<=128&&/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s);
    const sources={spotify:storedSources.spotify!==false,lrclib:storedSources.lrclib!==false,ovh:storedSources.ovh!==false,
      order:orderedKeys(storedSources.order),mode:['word','line','any'].includes(storedSources.mode)?storedSources.mode:'word',
      pax:storedSources.pax!==false,plus:storedSources.plus!==false,netease:storedSources.netease!==false,unison:storedSources.unison!==false,
      allowMx:storedSources.allowMx!==false,
      preferOriginal:storedSources.preferOriginal!==false,autoConnect:storedSources.autoConnect!==false,
      apple:storedSources.apple!==false,musixmatch:false,
      red:storedSources.red===true&&contactOK(storedSources.email),email:contactOK(storedSources.email)?storedSources.email:''};
    const levels=['Нет текста','Обычный текст','По строкам','По словам'];
    const statesRU={empty:'Нет совпадения',error:'Сервис недоступен',limited:'Лимит запросов',standby:'Проверить отдельно',queued:'В очереди',loading:'Идёт поиск…',
      connector:'Нужен DRP Connect · без ключа',
      auth:'Проверь ключ или тариф',restricted:'Текст недоступен по лицензии'};
    let searchTimer=0,abortSearch=null,session=0,preferred='',providerStates={},choicesForTrack={},displayed=null,busy=false;
    const keys=Object.keys(providers);
    const retry=q('.retry-source'),autoSource=q('.auto-source'),email=q('.source-email');
    email.value=sources.email;
    let connector=null,pairing=null,details={},catalogQuery='',mxShown=null,mxPending=null;
    function catalogLinks(){
      const genius=q('.genius-link'),apple=q('.apple-link');
      for(const a of [genius,apple])a.removeAttribute('href');
      if(catalogQuery){
        genius.href=details.genius?.url||'https://genius.com/search?q='+catalogQuery;
        apple.href=details.pax?.url||details.apple?.url||'https://music.apple.com/us/search?term='+catalogQuery;
      }
      q('.genius-link small').textContent=details.genius?.url?'Текст и пояснения':
        ['auth','limited','error','loading'].includes(providerStates.genius)?statesRU[providerStates.genius]:'Найти текст';
      q('.apple-link small').textContent=details.pax?.url||details.apple?.url?'Открыть песню':'Найти песню';
    }
    function reportView(){
      if(!mxPending||!host.isConnected||document.hidden||!box.getClientRects().length)return;
      const pixel=mxPending;
      mxPending=null;
      window.fetch(pixel,{mode:'no-cors',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'}).catch(()=>{});
    }
    function credit(selected){
      const mx=selected==='musixmatch'?details.musixmatch:null;
      q('.mx-credit').hidden=!mx;
      if(mx&&mx!==mxShown){
        q('.mx-credit span').textContent=mx.rights;
        q('.mx-credit a').href=mx.url;
        const badge=q('.mx-credit img');
        badge.hidden=false;
        badge.src='https://cdn.prod.website-files.com/5c5b0a009abbac199b244792/65cb77af1e16448cda1e9b6f_Group%202%20(3).png';
        badge.onerror=()=>{badge.removeAttribute('src');badge.hidden=false;};
        mxPending=mx.pixel;
        reportView();
      }else if(!mx){
        mxPending=null;
        q('.mx-credit span').textContent='';
        q('.mx-credit a').removeAttribute('href');
      }
      mxShown=mx;
      const author=selected==='unison'?details.unison?.credit:currentLines[0]?.unisonCredit;
      for(const node of all('.unison-credit')){
        node.hidden=!author;
        if(!author)continue;
        const curator=node.querySelector('.us-curator');
        node.querySelector('.us-song').href='https://unison.betterlyrics.org/song/'+encodeURIComponent(author.id);
        curator.href='https://unison.betterlyrics.org/curator/'+encodeURIComponent(author.curator);
        curator.textContent=author.name;
      }
      const red=selected==='red'||(selected==='plus'&&details.plus?.via==='lrc.red');
      const link=q('.draft-credit');
      link.hidden=!red&&selected!=='apple';
      link.textContent=selected==='apple'?'AMLL ↗':'lrc.red ↗';
      link.href=selected==='apple'?'https://github.com/amll-dev/amll-ttml-db':'https://lrc.red/';
      if(link.hidden)badge.removeAttribute?.('href');
      else badge.href=link.href;
    }
    function cancelLookup(){
      session++;
      if(searchTimer)clearTimeout(searchTimer);
      searchTimer=0;
      abortSearch?.();abortSearch=null;
      preferred='';choicesForTrack={};providerStates={};displayed=null;busy=false;
      details={};catalogQuery='';catalogLinks();credit('');
      badge.hidden=true;
    }
    function sourceStatus(message,note='',selected='',local=false){
      q('.provider-name').textContent=message;
      q('.provider-note').textContent=note;
      catalogLinks();credit(selected);
      showSource(selected,local,message);
      const empty=q('.empty');
      if(empty&&!currentLines.length)empty.textContent=message;
      autoSource.disabled=!preferred;
      retry.disabled=local||busy||!safeItem()||!uri.startsWith('spotify:track:')||!keys.some(k=>sources[k]);
      for(const el of all('[data-enable]')){
        const k=el.dataset.enable;
        el.checked=sources[k];
        el.disabled=(k==='red'&&!sources.email)||(k==='musixmatch'&&!connector?.musixmatch);
        const pick=q('[data-pick="'+k+'"]'),state=providerStates[k],grade=engine.grade(choicesForTrack[k]||[]);
        pick.disabled=!grade&&(local||el.disabled||!sources[k]||busy||!catalogQuery||!state||state==='limited');
        pick.setAttribute('aria-pressed',String(selected===k));
        const via=details[k]?.via;
        const status=q('[data-state="'+k+'"]');
        status.dataset.grade=String(grade);
        status.dataset.error=String(['auth','error','connector','restricted','limited'].includes(state));
        status.textContent=k==='red'&&!sources.email?'Нужен контакт':
          k==='musixmatch'&&!connector?.musixmatch?'Нужен ключ · подключение ниже':!sources[k]?'Выключен':
          grade?levels[grade]+(via?' · '+via:'')+(details[k]?.masked?' · Есть пропуски':details[k]?.edited?' · Edited':''):statesRU[state]||(local?'Локальная версия':'Ожидание');
      }
    }
    function showResults(){
      const order=sources.order;
      const options=order.filter(k=>choicesForTrack[k]?.length);
      const score=k=>engine.rank(choicesForTrack[k],details[k],sources.preferOriginal);
      options.sort((a,b)=>score(b)-score(a));
      const chosen=options.includes(preferred)?preferred:options[0];
      const result=choicesForTrack[chosen]||null;
      busy=keys.some(k=>['queued','loading'].includes(providerStates[k]));
      const checking=keys.find(k=>providerStates[k]==='loading');
      if(!busy&&preferred&&!options.includes(preferred))preferred='';
      if(displayed!==result){displayed=result;draw(result||[]);}
      if(result){
        const name=chosen==='pax'?'Apple Music · Paxsenix':chosen==='plus'?'LyricsPlus'+(details.plus?.via?' · '+details.plus.via:''):
          chosen==='spotify'&&details.spotify?.via?'Spotify · Musixmatch':providers[chosen];
        sourceStatus(name+' · '+levels[engine.grade(result)],(preferred?'Выбрано вручную':'Автовыбор')+
          (busy?' · '+(checking?providers[checking]:'Ищем другие версии')+'…':options.length>1?' · Найдено версий: '+options.length:''),chosen);
        return;
      }
      if(busy){sourceStatus('Ищем текст песни…',checking?providers[checking]:'');return;}
      if(providerStates.netease==='connector'){
        sourceStatus('Не удалось получить текст.','Открой DRP Connect через «Пуск» и проверь автоподключение в разделе «Источники».');return;
      }
      const failed=keys.some(k=>['error','limited','auth'].includes(providerStates[k]));
      sourceStatus(failed?'Не удалось получить текст.':'Текст не найден.','Можно повторить поиск или добавить файл во вкладке «Текст».');
    }
    function resolveLyrics(item,force=false){
      const imported=imports.get(uri), saved=imported?'':localRead(lyricKey(uri));
      const m=item.metadata||{}, clean=v=>typeof v==='string'?v.trim().slice(0,280):'';
      const duration=Number(item.duration?.milliseconds||m.duration_ms||durationMs());
      const track={uri,title:clean(m.title||item.name),artist:clean(m.artist_name||item.artists?.[0]?.name),
        album:clean(m.album_title||m.album_name||item.album?.name),duration:duration>0?Math.round(duration/1000):0};
      const key=imported||saved||JSON.stringify(track);
      if(!force&&key===lastSource)return;
      cancelLookup();lastSource=key;
      const local=imported||(saved?readEdit(saved):[]);
      if(local.length){
        draw(local);
        sourceStatus(imported?'Загруженный файл':'Сохранённый текст','Чтобы вернуться к поиску, открой «Текст» и нажми «Вернуть исходный текст».','',true);
        return;
      }
      if(currentLines.length)draw([]);
      if(!/^spotify:track:[A-Za-z0-9]{22}$/.test(uri)){
        sourceStatus('Добавь текст во вкладке «Текст».','Локальные записи не отправляются в сеть.');return;
      }
      if(track.title&&track.artist)catalogQuery=encodeURIComponent(track.artist+' '+track.title);
      if(!keys.some(k=>sources[k])&&!connector?.genius){sourceStatus('Поиск текстов выключен.','Включи хотя бы один источник.');return;}
      if((!track.title||!track.artist)&&!sources.spotify){
        sourceStatus('Ждём название и исполнителя…');return;
      }
      const opts={...sources,fastStart:true,code:connector?.code,genius:!!connector?.genius,connectorNet:!!connector?.netease};
      if(!track.title||!track.artist)for(const k of [...keys,'genius'])if(k!=='spotify')opts[k]=false;
      const ticket=session;
      const valid=()=>!stopped&&ticket===session&&uri===track.uri&&safeItem();
      busy=true;sourceStatus('Ищем текст песни…');
      // Coalesce metadata updates and rapid skips. Stale callbacks cannot replace a local edit.
      const begin=()=>{
        searchTimer=0;
        if(!valid())return;
        abortSearch=engine.start(track,opts,(states,answers,metadata)=>{
          if(!valid())return;
          providerStates=states;choicesForTrack=answers;details=metadata;showResults();
        },force);
      };
      if(!force&&engine.warm(track,opts))begin();
      else searchTimer=setTimeout(begin,force?0:55);
    }
    function persistSources(){
      const {musixmatch,...persistent}=sources;
      localWrite(sourceKey,JSON.stringify(persistent));
    }
    function changeSources(){
      persistSources();
      lastSource=null;refresh();
    }
    const sourceCards=all('[data-source]'),list=q('.source-list');
    function syncOrder(animate=false){
      const focus=root.activeElement,prior=new Map();
      if(animate&&!quiet())for(const item of sourceCards)prior.set(item,item.getBoundingClientRect().top);
      for(const item of sourceCards){
        const index=sources.order.indexOf(item.dataset.source);
        item.style.order=index;
        item.querySelector('.rank').textContent=String(index+1);
        item.querySelector('[data-move="-1"]').disabled=index===0;
        item.querySelector('[data-move="1"]').disabled=index===sources.order.length-1;
        item.getAnimations().filter(a=>a.id==='drp-reorder').forEach(a=>a.cancel());
      }
      // Keep the keyboard sequence identical to the visual order.
      if(sourceCards.length){
        const byKey=new Map(sourceCards.map(item=>[item.dataset.source,item]));
        const scroll=q('.drawer-scroll'),top=scroll.scrollTop;
        for(const k of sources.order)list.append(byKey.get(k));
        if(focus&&list.contains(focus)){
          const target=focus.disabled?focus.closest('.order-actions')?.querySelector('button:enabled'):focus;
          target?.focus({preventScroll:true});
        }
        scroll.scrollTop=top;
      }
      for(const [item,top] of prior){
        const dy=top-item.getBoundingClientRect().top;
        if(dy)item.animate([{transform:'translateY('+dy+'px)'},{transform:'none'}],
          {id:'drp-reorder',duration:340,easing:'cubic-bezier(.22,.85,.25,1)'});
      }
      q('.reset-order').disabled=sources.order.join()===sourceOrder.join();
    }
    function syncMode(){
      for(const b of all('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===sources.mode));
      q('.mode-note').textContent={word:'Ищем разметку по словам. Если её нет, оставляем лучшую найденную версию.',
        line:'Подойдёт первая версия с метками строк или слов.',any:'Показываем первый доступный текст, даже без таймкодов.'}[sources.mode];
    }
    for(const b of all('[data-move]'))b.onclick=()=>{
      const i=sources.order.indexOf(b.closest('[data-source]').dataset.source),j=i+Number(b.dataset.move);
      if(i<0||j<0||j>=sources.order.length)return;
      [sources.order[i],sources.order[j]]=[sources.order[j],sources.order[i]];
      syncOrder(true);changeSources();
    };
    q('.reset-order').onclick=()=>{sources.order=sourceOrder.slice();syncOrder(true);changeSources();};
    for(const b of all('[data-mode]'))b.onclick=()=>{
      if(b.dataset.mode===sources.mode)return;
      sources.mode=b.dataset.mode;syncMode();changeSources();
    };
    syncOrder();syncMode();
    const preferOriginal=q('.prefer-original');
    preferOriginal.checked=sources.preferOriginal;
    preferOriginal.onchange=()=>{sources.preferOriginal=preferOriginal.checked;changeSources();};
    const pairButton=q('.pair-button'),pairCode=q('.pair-code'),pairNote=q('.pair-notice');
    const autoPair=q('.auto-pair'),autoStatus=q('.auto-status'),manualButton=q('.pair-manual');
    const isDesktop=['xpui.app.spotify.com','open.spotify.com'].includes(window.location?.hostname);
    let nextProbe=0,misses=0,probe=null;
    function connectionUI(){
      const automatic=connector?.code==='desktop',ready=!!connector;
      autoPair.checked=sources.autoConnect;
      autoStatus.setAttribute('data-ready',String(ready));
      autoStatus.textContent=ready?'●  '+[connector.netease&&'NetEase',connector.musixmatch&&'Musixmatch',connector.genius&&'Genius'].filter(Boolean).join(', ')+
        (automatic?' · Автоматически':' · Вручную'):sources.autoConnect?(misses?'Ждём запуска DRP Connect…':'Проверяем подключение…'):'Автоподключение выключено';
      q('.auto-hint').textContent=automatic?'Подключено через DRP Connect в трее. Код не нужен.':
        sources.autoConnect?'Нет значка в трее? Открой DRP Connect через «Пуск» или DRP-Connect.cmd.':'Скопируй код из окна DRP Connect или включи автоматический режим.';
      manualButton.hidden=!sources.autoConnect||ready;
      pairCode.hidden=ready||sources.autoConnect;
      pairButton.hidden=sources.autoConnect;
      pairButton.textContent=ready?'Отключить':'Подключить';
    }
    function useConnector(value){
      connector=value;
      sources.musixmatch=!!value?.musixmatch&&sources.allowMx;
      engine.clear();lastSource=null;
      connectionUI();refresh();
    }
    function changeAuto(enable){
      if(pairing){pairing.abort();pairing=null;pairButton.disabled=false;}
      probe?.abort();probe=null;
      nextProbe=misses=0;pairNote.textContent='';pairCode.value='';
      sources.autoConnect=enable;persistSources();useConnector(null);
      if(enable)checkConnector();
    }
    manualButton.onclick=()=>{changeAuto(false);pairCode.focus({preventScroll:true});};
    autoPair.onchange=()=>changeAuto(autoPair.checked);
    connectionUI();
    async function checkConnector(){
      if(!isDesktop||!sources.autoConnect||probe||pairing||stopped||Date.now()<nextProbe)return;
      const job=probe=new AbortController();
      const timer=setTimeout(()=>job.abort(),3000);
      try{
        const status=await engine.connect('desktop',job.signal);
        if(stopped||probe!==job||!sources.autoConnect)return;
        if(status.desktop!==true||status.netease!==true)throw Error('connector');
        const value={code:'desktop',netease:true,genius:status.genius===true,musixmatch:status.musixmatch===true};
        nextProbe=Date.now()+14000;misses=0;
        if(!connector||value.genius!==connector.genius||value.musixmatch!==connector.musixmatch){
          useConnector(value);
        }else connectionUI();
      }catch{
        if(stopped||probe!==job)return;
        misses++;
        nextProbe=Date.now()+(misses<4?1800:misses<9?5000:14000);
        if(misses>=2&&connector?.code==='desktop')useConnector(null);
        else connectionUI();
      }finally{clearTimeout(timer);if(probe===job)probe=null;}
    }
    pairButton.onclick=async()=>{
      if(pairing)return;
      if(connector){
        changeAuto(false);pairNote.textContent='Сеанс завершён.';
        return;
      }
      const code=pairCode.value.trim().toLowerCase();
      pairCode.value='';
      if(!/^[a-f0-9]{20}$/.test(code)){pairNote.textContent='Вставь код из DRP Connect целиком. В нём 20 символов.';return;}
      pairButton.disabled=true;
      const request=pairing=new AbortController();
      const timer=setTimeout(()=>request.abort(),3000);
      try{
        const status=await engine.connect(code,request.signal);
        if(stopped||request!==pairing)return;
        const value={code,musixmatch:status.musixmatch===true,genius:status.genius===true,netease:status.netease===true};
        if(!value.musixmatch&&!value.genius&&!value.netease)throw Error('auth');
        sources.autoConnect=false;persistSources();
        pairNote.textContent='Ручное подключение действует до перезапуска.';
        useConnector(value);
      }catch(err){
        if(stopped||request!==pairing)return;
        pairNote.textContent=err.message==='auth'?'Проверь код сеанса.':'Нет соединения. Проверь, открыто ли окно DRP Connect. Если локальное подключение недоступно, для NetEase можно импортировать YRC через вкладку «Текст».';
      }finally{clearTimeout(timer);if(pairing===request){pairing=null;pairButton.disabled=false;}}
    };
    for(const el of all('[data-enable]'))el.onchange=()=>{
      if(el.dataset.enable==='musixmatch')sources.allowMx=el.checked;
      sources[el.dataset.enable]=el.checked;changeSources();
    };
    for(const el of all('[data-pick]'))el.onclick=()=>{
      if(el.disabled||!safeItem())return;
      preferred=el.dataset.pick;
      if(!choicesForTrack[preferred]?.length)abortSearch?.pick(preferred);
      else showResults();
    };
    retry.onclick=()=>{if(!retry.disabled&&safeItem())resolveLyrics(trackInfo(),true);};
    autoSource.onclick=()=>{if(preferred&&safeItem()){preferred='';showResults();}};
    q('.apply-email').onclick=()=>{
      const value=email.value.trim();
      if(value&&!contactOK(value)){q('.email-notice').textContent='Проверь формат адреса.';return;}
      sources.email=value;sources.red=false;
      changeSources();
      q('.email-notice').textContent=value?'Теперь можно включить lrc.red выше.':'Контакт удалён. Источник выключен.';
    };
    const sideKey=id+':player-side';
    let left=localRead(sideKey)==='left'||(!localRead(sideKey)&&look.stage==='cinema');
    let slide=null, grip=null, slideFrame=0;
    const deck=q('.deck'),palette=q('.palette'),colorTrigger=q('.color-trigger');
    const colorInputs=all('.color-picker'),colorButtons=all('[data-choice="cardTheme"]');
    const stageMoves=[],stageAnimations=[];
    let service='',arrangement='',activePane='lyrics';
    const sidePreference=()=>service?sideKey+':'+service:sideKey;
    let closingStage=false,closeTimer=0;
    palette.hidden=deck.hidden=true;

    // Use the player paint loop so playback updates never restart the idle countdown.
    const controlsIdleMs=()=>look.idleSeconds*1000;
    let idleAt=Infinity,controlsHidden=false,heldPointer=null,keyboardNav=false;
    function setControlsHidden(hidden){
      if(controlsHidden===hidden)return;
      controlsHidden=hidden;
      host.classList.toggle('controls-idle',hidden);
    }
    function wakeControls(event){
      if(!wide||stopped)return;
      if(event?.type==='pointerdown')heldPointer=event.pointerId;
      keyboardNav=event?.type==='keydown'&&(event.key==='Tab'||keyboardNav);
      idleAt=performance.now()+controlsIdleMs();
      setControlsHidden(false);
    }
    function updateIdleControls(now){
      if(!wide||closingStage)return;
      if(editing||panelDraft||!entry.hidden||!options.hidden||!videoMenu.hidden||grip||drag||volumeDrag||heldPointer!==null||
          (keyboardNav&&root.activeElement?.closest?.('header,.deck,.timeline,.transport,.sound,.video-bar,.panel-board'))){
        idleAt=now+controlsIdleMs();
        setControlsHidden(false);
        return;
      }
      setControlsHidden(now>=idleAt);
    }
    function leaveControls(event){
      if(!wide||event.pointerType==='touch')return;
      keyboardNav=false;
      idleAt=0;
      updateIdleControls(performance.now());
    }
    function releaseControls(event){
      if(heldPointer!==event.pointerId)return;
      heldPointer=null;
      wakeControls();
    }
    function blurStage(event){
      cancelGrip();
      heldPointer=null;
      volumeDrag=drag=false;
      leaveControls(event);
    }
    for(const type of ['pointerenter','pointermove','pointerdown','wheel'])
      host.addEventListener(type,wakeControls,{capture:true,passive:true});
    host.addEventListener('pointerleave',leaveControls);

    function showPalette(open){
      if(open===!palette.hidden)return;
      palette.hidden=!open;
      colorTrigger.setAttribute('aria-expanded',String(open));
      const doc=host.ownerDocument;
      if(open){
        doc.addEventListener('pointerdown',dismissPalette,true);
        doc.addEventListener('focusin',dismissPalette,true);
      }else{
        doc.removeEventListener('pointerdown',dismissPalette,true);
        doc.removeEventListener('focusin',dismissPalette,true);
      }
    }
    function dismissPalette(e){
      const path=e.composedPath();
      if(!path.includes(palette)&&!path.includes(colorTrigger))showPalette(false);
    }
    colorTrigger.onclick=()=>showPalette(palette.hidden);
    for(const field of colorInputs)field.oninput=()=>{
      if(!/^#[\da-f]{6}$/i.test(field.value))return;
      overrides.customColor=field.value;adjust('cardTheme','custom');
    };
    function styleStage(){
      const choice=look.cardTheme;
      const [,top,base]=cardThemes[choice];
      const accent=choice==='custom'?look.customColor:top;
      host.style.setProperty('--card-color',accent);
      host.style.setProperty('--card-base',base);
      host.style.setProperty('--user-color',look.customColor);
      host.setAttribute('data-card',choice);
      host.setAttribute('data-buttons',look.buttons);
      host.setAttribute('data-progress',look.progress);
      for(const el of colorInputs)if(el.value!==look.customColor)el.value=look.customColor;
      for(const el of colorButtons)el.setAttribute('aria-pressed',String(el.dataset.value===choice));
      for(const path of all('.next path,.prev path'))path.setAttribute('d',
        ['classic','glass'].includes(look.buttons)&&
        (look.stage!=='service'||look.skin==='apple')?skipShape:skipSingle);
      q('.stop').hidden=!look.showStop;
      q('.offset-value').textContent=(readingOffset>0?'+':'')+readingOffset+' мс';
      q('.earlier').disabled=!safeItem()||readingOffset<=-5000;
      q('.later').disabled=!safeItem()||readingOffset>=5000;
      arrangeStage();
    }
    // Restore every live control to its original slot before moving it to a new layout.
    function arrangeStage(){
      const desktop=wide&&!compact.matches&&!!document.createComment;
      const skin=desktop&&look.stage==='service'&&look.skin!=='drp'?look.skin:'';
      const cinema=desktop&&!skin&&look.stage!=='side';
      const next=skin||(cinema?look.stage:'inline');
      host.classList.toggle('text-only',cinema&&look.stage==='focus');
      if(next===arrangement){syncVideo();syncPanel();return;}
      wakeControls();
      closeVideoMenu();
      finishSlide();closeOptions();
      for(const [el,marker] of stageMoves)marker.replaceWith(el);
      stageMoves.length=0;
      function move(el,container,before=null){
        const marker=document.createComment('player');
        el.before(marker);stageMoves.push([el,marker]);
        container.insertBefore(el,before);
      }
      arrangement=next;service=skin;lastControls=-Infinity;drag=false;
      host.setAttribute('data-skin',skin);
      host.classList.toggle('service',!!skin);
      host.classList.toggle('cinema',cinema);
      const side=localRead(sidePreference());
      left=side?side==='left':skin?!['cloud','bandcamp'].includes(skin):look.stage==='cinema';
      finishSlide();sideLabels();
      deck.hidden=!cinema;
      if(skin)placeService(move);
      else if(cinema){
        move(badge,q('.deck-info'),q('.nudge'));
        for(const el of [q('.timeline'),q('.transport')])move(el,q('.deck-center'));
        for(const el of [save,q('.sound'),videoTrigger,swap,edit,full,expand])move(el,q('.deck-right'));
      }
      if(activePane!=='lyrics')setPane('lyrics');
      syncVideo();syncPanel();
      layout();
    }
    function changeOffset(delta){
      if(!safeItem())return;
      localWrite(offsetKey(),delta===0?null:String(clamp(readingOffset+delta,-5000,5000)));
      applyLook();
    }
    q('.earlier').onclick=()=>changeOffset(-100);
    q('.later').onclick=()=>changeOffset(100);
    q('.offset-value').onclick=()=>changeOffset(0);
    q('.stop').onclick=()=>{
      if(!wide||!safeItem())return;
      const p=player();
      if(p?.isPlaying?.()){
        if(p.pause)p.pause();else p.togglePlay?.();
      }
      drag=false;manual=0;p?.seek?.(0);layout();
    };
    function cancelStage(){
      if(closeTimer)clearTimeout(closeTimer);
      closingStage=false;closeTimer=0;
      for(const a of stageAnimations)a.cancel();
      stageAnimations.length=0;
    }
    function screenMotion(){
      return look.screenMotion&&!quiet()&&!document.hidden&&!!host.animate&&!!window.Animation;
    }
    function animateStage(kind){
      cancelStage();
      if(!screenMotion())return;
      const run=(el,keys,duration,delay=0)=>{
        const anim=el.animate(keys,{duration,delay,easing:'cubic-bezier(.22,.72,.22,1)',fill:'backwards'});
        stageAnimations.push(anim);
      };
      if(kind==='resize'){
        run(view,[{opacity:.55,transform:'scale(.976)'},{opacity:1,transform:'none'}],380);
        return;
      }
      // Leave the lyric scroller and the cover's pause transform free to animate independently.
      run(host,[{opacity:0},{opacity:1}],300);
      run(panel,[{opacity:0,transform:'translateY(26px) scale(.91)',filter:'blur(7px)'},
        {opacity:1,transform:'none',filter:'blur(0)'}],530,35);
      run(box,[{opacity:0,filter:'blur(4px)'},{opacity:1,filter:'blur(0)'}],310);
      const bar=deck.hidden?header:!service&&!look.sideTools?q('.deck-center'):deck;
      run(bar,[{opacity:0},{opacity:1}],330,55);
    }
    function closeStage(){
      if(!wide||closingStage)return;
      if(!screenMotion()){setWide(false);return;}
      if(editing)showEditor(false);
      const opacity=getComputedStyle(host).opacity;
      cancelStage();closingStage=true;
      const fade=host.animate([{opacity,transform:'none'},{opacity:0,transform:'translateY(9px) scale(.985)'}],
        {duration:295,easing:'cubic-bezier(.45,0,.6,1)',fill:'forwards'});
      stageAnimations.push(fade,view.animate([{filter:'blur(0)'},{filter:'blur(7px)'}],
        {duration:275,easing:'ease-in',fill:'forwards'}));
      const finish=()=>{if(!stopped&&closingStage&&stageAnimations.includes(fade))setWide(false);};
      fade.onfinish=finish;
      closeTimer=setTimeout(finish,400);
    }
    function toggleStage(){
      if(closingStage){cancelStage();animateStage('resize');return;}
      if(wide)closeStage();else setWide(true);
    }
    const profilesKey=id+':profiles:v1',profileInput=q('.profile-name'),profileHint=q('.profile-hint');
    const savedDesigns=read(()=>JSON.parse(localRead(profilesKey)),[]);
    let myDesigns=Array.isArray(savedDesigns)?savedDesigns.filter(s=>s&&typeof s.name==='string'&&s.settings)
      .slice(0,32).map(s=>({name:s.name.slice(0,36),settings:validDesign(s.settings)})):[];
    let previousDesign=null;
    const studioFields=all('[data-color]').map(field=>{
      const key=field.dataset.color;
      return {key,field,hex:q('[data-hex="'+key+'"]'),reset:q('[data-clear-color="'+key+'"]')};
    });
    const designButtons=all('[data-design]');
    let selectedControl='play';
    const orderButtons=all('[data-control]');
    for(const button of orderButtons){
      const k=button.dataset.control;
      button.append(q('.transport .'+k+' svg').cloneNode(true));
      button.onclick=()=>{selectedControl=k;arrangeControls();};
    }
    function arrangeControls(){
      const order=look.controlOrder.split(','),index=order.indexOf(selectedControl);
      for(const b of orderButtons){
        const key=b.dataset.control,position=String(order.indexOf(key));
        q('.transport .'+key).style.setProperty('order',position);
        b.style.setProperty('order',position);
        b.setAttribute('aria-pressed',String(key===selectedControl));
      }
      q('.move-control span').textContent=controlNames[selectedControl];
      q('.order-left').disabled=index===0;q('.order-right').disabled=index===order.length-1;
    }
    function moveControl(delta){
      const parts=look.controlOrder.split(','),i=parts.indexOf(selectedControl);
      if(i<0||!parts[i+delta])return;
      [parts[i],parts[i+delta]]=[parts[i+delta],parts[i]];
      adjust('controlOrder',parts.join(','));
    }
    q('.order-left').onclick=()=>moveControl(-1);
    q('.order-right').onclick=()=>moveControl(1);
    q('.order-default').onclick=()=>adjust('controlOrder',null);
    const fullHex=color=>color.length===4?'#'+color.slice(1).replace(/./g,'$&$&'):color;
    function colorsOf(s){
      const [,tone,shade,ink]=themes[s.theme],active=s.activeColor||fullHex(ink);
      const accent=s.accentColor||(s.cardTheme==='custom'?s.customColor:cardThemes[s.cardTheme][1]);
      return {activeColor:active,wordColor:s.wordColor||active,pendingColor:s.pendingColor||'#ffffff',
        pastColor:s.pastColor||'#ffffff',futureColor:s.futureColor||'#ffffff',lineGlowColor:s.lineGlowColor||active,wordGlowColor:s.wordGlowColor||active,
        topColor:s.topColor||tone,baseColor:s.baseColor||shade,accentColor:accent,
        railColor:s.railColor||'#ffffff',clockTint:s.clockTint||'#ffffff',
        controlColor:s.controlColor||'#ffffff',barColor:s.barColor||(s.progress==='beam'?accent:'#ffffff'),
        titleColor:s.titleColor||'#ffffff',artistColor:s.artistColor||'#dddddf'};
    }
    // Decorative waveform. Progress and seeking use Spotify's live timeline.
    function waveShape(count=86){
      const top=[],bottom=[];
      for(let i=0;i<count;i++){
        const h=Math.round(5+43*Math.abs(Math.sin(i*.49)*.45+Math.sin(i*.14)*.25+Math.sin(i*2.1)*.3));
        const a=(i*100/count).toFixed(2)+'%',b=((i+.76)*100/count).toFixed(2)+'%';
        top.push(a+' 50%',a+' '+(50-h)+'%',b+' '+(50-h)+'%',b+' 50%');
        bottom.unshift(b+' 50%',b+' '+(50+h)+'%',a+' '+(50+h)+'%',a+' 50%');
      }
      return 'polygon('+top.concat(bottom).join(',')+')';
    }
    host.style.setProperty('--wave-shape',waveShape());
    function applyStudio(prop){
      arrangeControls();
      const c=colorsOf(look),glow=c.lineGlowColor;
      for(const [k,v] of Object.entries(c))prop(k,v);
      prop('word-space',look.wordSpace/100+'em');prop('text-width',look.textWidth+'%');
      prop('edge-fade',look.edgeFade+'%');prop('clock-scale',look.clockScale/100);
      prop('rail-width',look.railWidth/100);prop('rail-gap',look.railGap/100);
      prop('rail-pad',look.railPad+'px');prop('rail-radius',look.railRadius+'px');
      prop('rail-opacity',look.railOpacity+'%');prop('rail-lift',look.railLift+'px');
      prop('ink',c.activeColor);prop('tone',c.topColor);prop('shade',c.baseColor);
      const tinted=look.topColor||look.baseColor||look.theme!=='album';
      prop('strength',!tinted&&look.backdrop?0:look.theme==='black'?.99:look.backdrop?.81:1);
      const alpha=n=>Math.round(n*look.lineGlowPower/100).toString(16).padStart(2,'0');
      prop('halo',look.lineGlow&&look.lineGlowPower?'0 0 .45em '+glow+alpha(77)+',0 0 .18em '+glow+alpha(38):'none');
      prop('spark',c.wordGlowColor.slice(1).match(/../g).map(hex=>parseInt(hex,16)).join(','));
      prop('rest',look.restScale/100);prop('word-alpha',look.wordOpacity+'%');
      prop('shade-level',look.shadeDepth/100);
      prop('art-blur','clamp('+look.artBlur*.64+'px,'+look.artBlur*.08+'vw,'+look.artBlur*1.78+'px)');
      prop('art-sat',look.saturation*.0172);
      prop('card-size',look.cardSize+'px');prop('card-height',look.cardHeight+'px');
      prop('card-radius',look.cardRadius+'px');prop('art-radius',look.artRadius+'%');
      prop('art-width','min('+look.artScale*.22+'vw,'+look.artScale*.47+'vh,600px)');
      prop('bar-height',({wave:18,steps:11,tape:8,line:3,beam:5,dot:4}[look.progress]*look.barSize/100)+'px');
      prop('letter-case',({upper:'uppercase',lower:'lowercase',normal:'none'})[look.letterCase]);
      prop('slant',look.italic?'italic':'normal');prop('cinema-leading',look.leading*.0112);
      const [r,g,b]=c.accentColor.slice(1).match(/../g).map(v=>parseInt(v,16));
      prop('button-ink',r*.299+g*.587+b*.114>141?'#101117':'#ffffff');
      for(const key of ['stage','rail','highlight','artShape'])host.setAttribute('data-'+key.toLowerCase(),look[key]);
      for(const flag of ['showArtist','showAlbum','showShuffle','showRepeat','showClock','showSound','cardFont','cardLens'])
        host.classList.toggle(flag,look[flag]);
      host.classList.toggle('accent-set',!!look.accentColor);
      if(look.face==='wide'||look.cardFont)loadWideFont();
      if(wide)syncPanel();
    }
    function syncStudio(){
      const colors=colorsOf(look);
      q('[data-choice="stage"][data-value="service"]').hidden=look.skin==='drp';
      for(const {key,field,hex,reset} of studioFields){
        if(field.value!==colors[key])field.value=colors[key];
        if(root.activeElement!==hex)hex.value=colors[key].toUpperCase();
        reset.disabled=!look[key];
      }
      const same=settings=>Object.keys(defaults).every(k=>k==='calm'||k==='screenMotion'||(k==='customPanel'?JSON.stringify(look[k])===JSON.stringify(settings[k]??null):look[k]===(settings[k]??defaults[k])));
      for(const button of designButtons)button.setAttribute('aria-pressed',String(same(gallery[button.dataset.design].settings)));
      q('.profile-undo').hidden=!previousDesign;
      for(const btn of all('[data-apply-profile]')){
        const entry=myDesigns[Number(btn.dataset.applyProfile)];
        btn.setAttribute('aria-pressed',String(!!entry&&same(entry.settings)));
      }
    }
    for(const {key,field,hex,reset} of studioFields){
      field.oninput=()=>{if(/^#[\da-f]{6}$/i.test(field.value))adjust(key,field.value);};
      hex.onchange=()=>{
        const input=hex.value.trim().replace(/^#/,'');
        if(/^(?:[\da-f]{3}|[\da-f]{6})$/i.test(input))adjust(key,fullHex('#'+input.toLowerCase()));
        hex.value=colorsOf(look)[key].toUpperCase();
      };
      hex.onkeydown=e=>{
        if(e.key==='Enter'){e.preventDefault();hex.blur();}
        if(e.key==='Escape'){e.preventDefault();hex.value=colorsOf(look)[key];hex.blur();}
      };
      reset.onclick=()=>adjust(key,null);
    }
    function useDesign(values,remember=true){
      if(remember)previousDesign={...overrides};
      overrides=validDesign(values);
      localWrite(lookKey,JSON.stringify(overrides));
      stopPreview();stopSelection();cancelMotion();finishSlide();applyLook();paint();
    }
    for(const btn of designButtons)btn.onclick=()=>{
      const preset=gallery[btn.dataset.design];
      useDesign({...preset.settings,calm:look.calm,screenMotion:look.screenMotion});
      profileHint.textContent='Применён стиль «'+preset.name+'».';
    };
    q('.profile-undo').onclick=()=>{
      if(!previousDesign)return;
      const restore=previousDesign;previousDesign=null;useDesign(restore,false);
      profileHint.textContent='Предыдущее оформление восстановлено.';
    };
    q('.reset-colors').onclick=()=>{
      const copy={...overrides};
      for(const key of Object.keys(paintLabels))delete copy[key];
      useDesign(copy);
    };
    const createProfile=q('.new-profile'),profileForm=q('.profile-form'),saveProfile=q('.profile-save');
    let editedProfile=null;
    function nameProfile(entry=null){
      editedProfile=entry;
      profileForm.hidden=false;createProfile.setAttribute('aria-expanded','true');
      profileInput.value=entry?.name||'';
      saveProfile.textContent=entry?'Переименовать':'Сохранить';
      profileHint.textContent=entry?'Настройки профиля сохранятся.':'В профиль войдут текущие настройки оформления.';
      profileInput.focus();profileInput.select();
    }
    function cancelProfile(){
      editedProfile=null;profileForm.hidden=true;profileInput.value='';
      createProfile.setAttribute('aria-expanded','false');profileHint.textContent='';
    }
    createProfile.onclick=()=>nameProfile();
    q('.profile-cancel').onclick=()=>{cancelProfile();createProfile.focus();};
    const profileTransfer=q('.profile-transfer'),codeField=q('.profile-transfer textarea'),transferHint=q('.transfer-hint');
    function profileCode(exporting){
      profileTransfer.hidden=false;codeField.readOnly=exporting;
      q('.profile-read').hidden=exporting;
      // Never include pairing, history, imported text, network settings or account data.
      codeField.value=exporting?JSON.stringify({drpProfile:1,settings:validDesign(overrides)}):'';
      transferHint.textContent=exporting?'Скопируй выделенный код. В нём только оформление.':'';
      codeField.focus();codeField.select();
    }
    q('.profile-export').onclick=()=>profileCode(true);
    q('.profile-import').onclick=()=>profileCode(false);
    q('.profile-read').onclick=()=>{
      const data=read(()=>JSON.parse(codeField.value),null),s=data?.settings;
      if(data?.drpProfile!==1||!s||typeof s!=='object'||Array.isArray(s)||codeField.value.length>32000||
         (Object.keys(s).length&&!Object.keys(validDesign(s)).length)){
        transferHint.textContent='Не удалось прочитать профиль. Проверь, что код скопирован полностью.';return;
      }
      useDesign(s);transferHint.textContent='Профиль применён. Чтобы оставить копию, нажми «Создать свой профиль».';
    };
    function writeDesigns(next){
      if(!localWrite(profilesKey,JSON.stringify(next)))return false;
      cancelProfile();myDesigns=next;renderDesigns();syncStudio();return true;
    }
    function renderDesigns(){
      const list=q('.profile-list');list.replaceChildren();
      for(const [i,entry] of myDesigns.entries()){
        const row=document.createElement('div'),pick=document.createElement('button'),remove=document.createElement('button');
        const colors=colorsOf({...defaults,...entry.settings});
        pick.style.setProperty('--swatch-color',colors.accentColor);
        pick.dataset.applyProfile=String(i);
        pick.textContent=entry.name;pick.title=entry.name;
        pick.onclick=()=>{useDesign(entry.settings);profileHint.textContent='Применён стиль «'+entry.name+'».';};
        const rename=document.createElement('button'),replace=document.createElement('button');
        label(rename,'Переименовать «'+entry.name+'»');rename.textContent='✎';rename.onclick=()=>nameProfile(entry);
        label(replace,'Записать текущее оформление в «'+entry.name+'»');replace.textContent='↻';
        replace.onclick=()=>{
          const next=myDesigns.slice();next[i]={name:entry.name,settings:validDesign(overrides)};
          if(!writeDesigns(next))return;
          profileHint.textContent='Профиль «'+entry.name+'» обновлён.';
          const undo=document.createElement('button');undo.textContent='Отменить';
          undo.onclick=()=>{
            const restore=myDesigns.slice();restore[i]=entry;
            if(writeDesigns(restore))profileHint.textContent='Прежняя версия профиля восстановлена.';
          };
          profileHint.append(undo);
        };
        label(remove,'Удалить профиль «'+entry.name+'»');remove.textContent='×';
        remove.onclick=()=>{
          if(!writeDesigns(myDesigns.filter((_,n)=>i!==n)))return;
          profileHint.textContent='Профиль удалён.';
          const undo=document.createElement('button');undo.textContent='Вернуть';
          undo.onclick=()=>{if(writeDesigns([...myDesigns.slice(0,i),entry,...myDesigns.slice(i)]))profileHint.textContent='Профиль восстановлен.';};
          profileHint.append(undo);
        };
        row.append(pick,rename,replace,remove);list.append(row);
      }
    }
    renderDesigns();
    q('.profile-save').onclick=()=>{
      const name=profileInput.value.trim().slice(0,36);
      if(!name){profileHint.textContent='Введи название стиля.';profileInput.focus();return;}
      if(myDesigns.some(s=>s!==editedProfile&&s.name.toLowerCase()===name.toLowerCase())){profileHint.textContent='Это имя уже занято. Выбери другое.';return;}
      if(editedProfile){
        if(writeDesigns(myDesigns.map(entry=>entry===editedProfile?{...entry,name}:entry)))profileHint.textContent='Профиль переименован.';
        return;
      }
      if(myDesigns.length>=32){profileHint.textContent='Сохранено 32 стиля. Удали один, чтобы добавить новый.';return;}
      if(writeDesigns([{name,settings:validDesign(overrides)},...myDesigns])){
        profileInput.value='';profileHint.textContent='Профиль сохранён на этом устройстве.';
      }
    };
    profileInput.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();q('.profile-save').click();}};
    // Only one set of range inputs and Spotify action handlers exists across all layouts.
    function placeService(move){
      const into=(where,...items)=>items.forEach(item=>move(q('.'+item),q('.'+where)));
      const byArt=['apple','vk','winamp'].includes(service);
      if(byArt)return;
      deck.hidden=false;
      if(service==='cloud'||service==='bandcamp'){
        into('hero','byline','timeline');
        into('deck-center','transport','sound');
      }else{
        if(service==='tidal')into('deck-center','meta');
        else if(['youtube','yandex','deezer'].includes(service))into('deck-center','byline');
        into('deck-center','timeline','transport','sound');
      }
    }
    const slim=q('.slim-seek');
    host.style.setProperty('--wave-detail',waveShape(206));
    q('.hero-play').onclick=()=>q('.play').click();
    const paneButtons=all('[data-pane]');
    for(const button of paneButtons)button.onclick=()=>setPane(button.dataset.pane);
    function setPane(pane){
      activePane=pane;
      const info=q('.song-info'),lyrics=pane==='lyrics';
      for(const b of paneButtons)b.setAttribute('aria-pressed',String(b.dataset.pane===pane));
      info.hidden=lyrics;
      box.classList.toggle('pane-away',!lyrics);
      if(lyrics){layout();return;}
      info.replaceChildren();
      const add=(heading,description)=>{
        const row=document.createElement('div'),title=document.createElement('strong'),sub=document.createElement('span');
        title.textContent=heading;sub.textContent=description||'';
        row.append(title,sub);info.append(row);
      };
      if(pane==='queue'){
        const tracks=read(()=>window.Spicetify.Queue.nextTracks,[]);
        for(const entry of (Array.isArray(tracks)?tracks:[]).slice(0,50)){
          const song=entry?.contextTrack?.metadata||entry?.metadata;
          if(song?.title)add(song.title,song.artist_name);
        }
        if(!info.childElementCount)add('Нет треков для показа','Очередь Spotify пуста или недоступна.');
      }else{
        const item=safeItem()?current():null,m=item?.metadata||{};
        for(const [title,value] of [['Композиция',m.title||item?.name],['Исполнитель',m.artist_name],
          ['Альбом',m.album_title||m.album_name||item?.album?.name],['Время',durationMs()?clock(durationMs()):''],
          ['Текст',badge.hidden?'':badge.textContent]])if(value)add(title,value);
        if(!info.childElementCount)add('Выбери трек в Spotify');
      }
      info.scrollTop=0;
    }
    // Playback stays with Spotify. Never copy a stream, change Spotify's settings or inspect media URLs.
    const videoTrigger=q('.video-trigger'),videoMenu=q('.video-menu'),videoLayer=q('.video-layer');
    const videoPicture=q('.video-picture'),videoInput=q('.video-input'),videoSpace=q('.video-space');
    const videoFiles=new Map(transfer?.videoFiles),videoModes=new Map(transfer?.videoModes),videoTabs=all('[data-video]');
    let videoSource='',videoTrack='',videoZoom=false,videoFill=false;
    let localFilm=null,filmURL='',mediaSurface=null,displayCSS=null,nativeFilm=null,failedFilm=null;
    let videoPicking='',videoPlayPending=false,videoRect='',videoMessage='',videoKey='';
    const videoMode=()=>videoModes.get(uri)||'auto';
    const fileForSong=()=>videoFiles.get(uri);
    function setVideoMode(mode){
      if(mode==='auto')videoModes.delete(uri);else videoModes.set(uri,mode);
      if(videoModes.size>100)videoModes.delete(videoModes.keys().next().value);
      videoMessage='';failedFilm=null;syncVideo();
    }
    function videoError(message){
      videoMessage=message;
      const el=q('.video-error');if(el.textContent!==message)el.textContent=message;el.hidden=!message;
    }
    // Canvas is a looping cover animation. Never move it, even inside a reused video slot.
    const excludedVideo='[hidden],[aria-hidden="true"],[data-testid="ads-video-player-npv"],[data-testid="video-player-ad-wrapper"],'+
      '.main-nowPlayingView-canvasVisualEnhancement,.main-nowPlayingView-canvasContainer,[data-testid="canvas"]';
    const clipSlot='[data-testid="video-player-npv"],[data-testid="video-player-npb"]';
    const videoEligible=()=>wide&&videoThemes.has(look.skin)&&safeItem()&&!!window.HTMLVideoElement;
    const visibleVideoNode=node=>node.getClientRects().length&&
      (!node.checkVisibility||node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));
    function inClipSlot(node){
      return node.isConnected&&node.closest(clipSlot)&&!node.loop&&!node.closest(excludedVideo);
    }
    function locateFilm(){
      if(!uri.startsWith('spotify:track:')||!document.querySelectorAll)return null;
      for(const node of document.querySelectorAll(':is('+clipSlot+') video')){
        if(node===failedFilm||typeof node.showPopover!=='function'||node.error||node.readyState<2||!node.videoWidth||!inClipSlot(node))continue;
        if(node!==mediaSurface&&(node.hasAttribute('popover')||!visibleVideoNode(node)))continue;
        return node;
      }
      return null;
    }
    function hasVideoSwitch(){
      if(!uri.startsWith('spotify:track:')||!document.querySelectorAll)return false;
      const ids='[data-testid="switch-to-video"],[data-testid="switch-to-music-video"]';
      const area='[data-testid^="now-playing-"],.main-nowPlayingView-nowPlayingWidget,.main-nowPlayingBar-nowPlayingBar,.main-nowPlayingWidget-nowPlaying';
      const labels=['переключиться на видеорежим','переключиться на видео','смотреть клип','смотреть видео','перейти к видео',
        'switch to video','switch to music video','watch music video','watch video'];
      const local=read(()=>S.Locale?.get('npv.song-videos.switch-to-video'));
      if(typeof local==='string'&&local)labels.push(local.toLowerCase());
      for(const node of document.querySelectorAll(ids+',:is('+area+') :is([aria-label],[title])')){
        if(!node.matches(ids)&&!['aria-label','title'].some(key=>labels.includes(node.getAttribute(key)?.trim().toLowerCase())))continue;
        if(!node.closest(excludedVideo+',[disabled],[aria-disabled="true"]')&&visibleVideoNode(node))return true;
      }
      return false;
    }
    const clipSearch=q('.youtube-clip');
    function prepareClipSearch(){
      const item=trackInfo(),m=item?.metadata;
      const artist=String(m?.artist_name||item?.artists?.[0]?.name||'').trim();
      const title=String(m?.title||item?.name||'').trim();
      clipSearch.hidden=!(safeItem()&&uri.startsWith('spotify:track:')&&artist&&title);
      if(clipSearch.hidden){clipSearch.removeAttribute('href');return;}
      clipSearch.href='https://www.youtube.com/results?search_query='+encodeURIComponent(artist+' '+title+' official music video');
    }
    clipSearch.onclick=e=>{
      if(!safeItem()||clipSearch.hidden)e.preventDefault();
      closeOptions(true);
    };
    q('.video-local').onclick=()=>{closeOptions(true);if(videoEligible())pickVideo();};
    function releaseSurface(){
      if(mediaSurface){
        const node=mediaSurface;mediaSurface=null;
        read(()=>{if(node.matches(':popover-open'))node.hidePopover();});
        node.removeAttribute('data-drp-video-surface');
        node.removeAttribute('popover');
      }
      displayCSS?.remove();displayCSS=null;videoRect='';
    }
    function presentSurface(node,rect){
      // Top-layer presentation keeps the video in its original React parent with the original controls.
      if(mediaSurface!==node){
        releaseSurface();
        if(!node?.isConnected||node.hasAttribute('popover'))return;
        mediaSurface=node;
        displayCSS=document.createElement('style');
        document.head.append(displayCSS);
        node.setAttribute('data-drp-video-surface','');
        node.setAttribute('popover','manual');
      }
      const css='[data-drp-video-surface]:popover-open{position:fixed!important;display:block!important;inset:auto!important;'+
        rect+'margin:0!important;padding:0!important;border:0!important;max-width:none!important;max-height:none!important;'+
        'min-width:0!important;min-height:0!important;pointer-events:none!important;transform:none!important;'+
        'transition:none!important;background:#07070a!important;object-fit:'+(videoFill?'cover':'contain')+'!important;'+
        'border-radius:'+(videoZoom?'0':'12px')+'!important}';
      if(displayCSS.textContent!==css)displayCSS.textContent=css;
      if(!node.matches(':popover-open')){
        try{node.showPopover();}
        catch{
          releaseSurface();failedFilm=node;
          videoError('Не удалось показать видео в DRP. Оно осталось в плеере Spotify.');
          syncVideo();
        }
      }
    }
    function detachFilm(){
      if(localFilm){
        const film=localFilm;localFilm=null;
        film.onloadedmetadata=film.onloadeddata=film.onerror=null;
        film.pause();film.removeAttribute('src');film.load();film.remove();
      }
      if(filmURL)URL.revokeObjectURL(filmURL);
      filmURL='';videoPlayPending=false;
    }
    function clearVideo(){
      releaseSurface();detachFilm();
      nativeFilm=null;videoTrack='';videoSource='';videoKey='';videoZoom=false;
      host.classList.toggle('video-zoom',false);host.classList.toggle('has-video',false);
      host.classList.toggle('video-portrait',false);
      videoLayer.hidden=true;q('.video-bar').hidden=true;
      q('.video-status').textContent='';
    }
    function fileFailure(film,why){
      if(localFilm!==film)return;
      detachFilm();videoFiles.delete(uri);videoModes.set(uri,'art');
      syncVideo();videoError(why);
      if(videoTrigger.hidden)info(why);else if(videoMenu.hidden&&wide)openVideoMenu();
    }
    function startFilm(entry){
      detachFilm();
      const film=document.createElement('video');
      localFilm=film;film.muted=true;film.defaultMuted=true;film.playsInline=true;
      film.disablePictureInPicture=true;film.preload='auto';entry.blocked=false;
      q('.video-status').textContent='Загружаю видео…';
      const unsupported=()=>fileFailure(film,'Не удалось открыть видео. Попробуй WebM (VP9) или MP4 (H.264).');
      film.onerror=unsupported;
      film.onloadedmetadata=()=>{
        if(film!==localFilm)return;
        if(!film.videoWidth||!Number.isFinite(film.duration)||film.duration<=0){unsupported();return;}
        host.classList.toggle('video-portrait',film.videoHeight>film.videoWidth);
        videoTime(progressMs(),!!read(()=>player()?.isPlaying()));
      };
      film.onloadeddata=()=>{if(film===localFilm)q('.video-status').textContent='';};
      try{
        filmURL=URL.createObjectURL(entry.file);
        videoPicture.append(film);film.src=filmURL;
      }catch{unsupported();}
    }
    function videoTime(ms,playing){
      if(!videoSource)return;
      if(videoZoom){
        const caption=playing?'Пауза':'Воспроизвести';
        if(q('.video-pause').textContent!==caption)q('.video-pause').textContent=caption;
      }
      const film=localFilm,entry=fileForSong();
      if(!film||!entry||film.readyState<1||!Number.isFinite(film.duration)||videoTrack!==uri)return;
      const raw=ms/1000+entry.offset;
      const seconds=entry.loop&&raw>=0?raw%film.duration:raw;
      const end=Math.max(0,film.duration-.04),t=clamp(seconds,0,end);
      const run=playing&&seconds>=0&&(entry.loop||seconds<end);
      if(!run&&!film.paused)film.pause();
      if(!film.seeking&&Math.abs(film.currentTime-t)>(run?.32:.05))read(()=>{film.currentTime=t;});
      if(run&&film.paused&&!videoPlayPending&&!entry.blocked){
        videoPlayPending=true;
        film.play().catch(error=>{
          if(localFilm!==film||error.name==='AbortError')return;
          entry.blocked=true;
          videoError('Воспроизведение остановлено. Нажми «Файл», чтобы повторить.');
          if(videoMenu.hidden)openVideoMenu();
        }).finally(()=>{if(localFilm===film)videoPlayPending=false;});
      }
    }
    function positionVideo(){
      if(!wide||!videoSource)return;
      if(nativeFilm&&!inClipSlot(nativeFilm)){syncVideo();return;}
      const floating=!!nativeFilm,pausedSurface=floating&&(editing||!videoMenu.hidden||!options.hidden||closingStage||document.hidden);
      if(pausedSurface||!options.hidden){
        if(!videoLayer.hidden)videoLayer.hidden=true;
        if(mediaSurface)releaseSurface();
        return;
      }
      const r=videoZoom?{left:0,top:0,width:innerWidth,height:innerHeight-78}:
        videoSpace.getBoundingClientRect();
      if(r.width<2||r.height<2){videoLayer.hidden=true;releaseSurface();return;}
      const rect='left:'+Math.round(r.left)+'px!important;top:'+Math.round(r.top)+'px!important;width:'+Math.round(r.width)+'px!important;height:'+Math.round(r.height)+'px!important;';
      if(videoLayer.hidden)videoLayer.hidden=false;
      if(videoRect!==rect){
        videoRect=rect;
        videoLayer.style.cssText=rect;
      }
      if(floating)presentSurface(nativeFilm,rect);
    }
    function zoomVideo(on){
      if(on&&!videoSource)return;
      closeVideoMenu();videoZoom=on;host.classList.toggle('video-zoom',on);
      q('.video-bar').hidden=!on;
      videoTime(progressMs(),!!read(()=>player()?.isPlaying()));
      (on?q('.video-small'):videoTrigger).focus({preventScroll:true});
      positionVideo();
    }
    function syncVideo(){
      const eligible=videoEligible(),entry=fileForSong(),mode=videoMode();
      const clip=eligible?locateFilm():null;
      const available=eligible&&(!!clip||hasVideoSwitch());
      videoTrigger.hidden=!eligible||(!available&&!entry);
      q('.video-local').hidden=!eligible||!videoTrigger.hidden;
      q('[data-video="auto"]').disabled=!available;
      if(videoTrigger.hidden){
        if(videoSource){clearVideo();layout();}
        if(!videoMenu.hidden)closeVideoMenu();
        q('.video-file').hidden=true;
        return;
      }
      const element=mode==='auto'?clip:null;
      const next=mode==='file'&&entry?'file':element?'clip':'';
      if(next!==videoSource||element!==nativeFilm||videoTrack!==uri||(next==='file'&&videoKey!==entry.file)){
        clearVideo();videoTrack=uri;videoSource=next;nativeFilm=element;
        if(next==='file'){videoKey=entry.file;startFilm(entry);}
        if(element)host.classList.toggle('video-portrait',element.videoHeight>element.videoWidth);
        host.classList.toggle('has-video',!!videoSource);layout();
      }
      const labelText=videoSource==='file'?'Файл':videoSource?'Клип':'Видео';
      if(q('.video-trigger span').textContent!==labelText)q('.video-trigger span').textContent=labelText;
      label(videoTrigger,videoSource?'Видео · '+labelText:'Видео');
      if(!videoMenu.hidden)renderVideoMenu();
      if(videoSource)positionVideo();
    }
    function placeVideoMenu(){
      const r=videoTrigger.getBoundingClientRect(),w=videoMenu.offsetWidth,h=videoMenu.offsetHeight;
      const left=clamp(r.right-w,12,innerWidth-w-12);
      const top=clamp(r.top>innerHeight/2?r.top-h-10:r.bottom+10,12,innerHeight-h-12);
      videoMenu.style.left=left+'px';videoMenu.style.top=top+'px';
    }
    function renderVideoMenu(){
      const entry=fileForSong(),mode=videoMode(),native=videoSource==='clip';
      for(const button of videoTabs)button.setAttribute('aria-pressed',String(mode===button.dataset.video));
      q('.video-file').hidden=mode!=='file'||!entry;
      q('.video-actions').hidden=!videoSource;
      q('.video-open').hidden=mode!=='auto'||native||q('[data-video="auto"]').disabled;
      q('.video-hint').textContent=mode==='art'?'Для этого трека выбрана обложка.':
        mode==='file'?'Пауза и перемотка следуют за треком. Сдвиг меняет только время видео.':
        native?'Клип Spotify появится после закрытия меню.':
        'В Spotify открой «Сейчас играет» и выбери «Переключиться на видеорежим». Затем вернись в DRP.';
      if(entry){
        q('.video-filename').textContent=entry.file.name;
        q('.video-loop').setAttribute('aria-pressed',String(!!entry.loop));
        q('.video-zero').textContent=(entry.offset>0?'+':'')+String(entry.offset).replace('.',',')+' с';
        q('.video-minus').disabled=entry.offset<=-120;
        q('.video-plus').disabled=entry.offset>=120;
      }else q('.video-filename').textContent='';
      q('.video-fit').textContent=videoFill?'Вписать':'Заполнить';
      videoError(videoMessage);
      placeVideoMenu();
    }
    function closeVideoMenu(focus=false){
      if(videoMenu.hidden)return;
      videoMenu.hidden=true;videoTrigger.setAttribute('aria-expanded','false');
      if(focus)videoTrigger.focus({preventScroll:true});
    }
    function openVideoMenu(){
      if(!wide||videoTrigger.hidden||editing)return;
      closeOptions();releaseSurface();videoMenu.hidden=false;
      videoTrigger.setAttribute('aria-expanded','true');
      syncVideo();q('.video-close').focus({preventScroll:true});
    }
    function pickVideo(){
      videoPicking=uri;videoInput.value='';videoInput.click();
    }
    videoInput.onchange=()=>{
      const file=videoInput.files?.[0];videoInput.value='';
      if(!file||!videoEligible()||uri!==videoPicking)return;
      if(!file.size||!(/\.(mp4|m4v|webm|ogv)$/i.test(file.name))){
        videoError('Выбери непустой файл MP4, M4V, WebM или OGV.');
        if(videoMenu.hidden)info(videoMessage);else renderVideoMenu();
        return;
      }
      videoFiles.delete(uri);videoFiles.set(uri,{file,offset:0,blocked:false});
      if(videoFiles.size>12){const first=videoFiles.keys().next().value;videoFiles.delete(first);videoModes.delete(first);}
      setVideoMode('file');
      if(videoMenu.hidden)openVideoMenu();
    };
    for(const b of videoTabs)b.onclick=()=>{
      const mode=b.dataset.video;
      if(mode==='file'){
        const entry=fileForSong();
        if(!entry){pickVideo();return;}
        entry.blocked=false;
      }
      setVideoMode(mode);videoTime(progressMs(),!!read(()=>player()?.isPlaying()));
    };
    function offsetVideo(delta){
      const entry=fileForSong();if(!entry)return;
      entry.offset=delta?clamp(entry.offset+delta,-120,120):0;
      renderVideoMenu();videoTime(progressMs(),!!read(()=>player()?.isPlaying()));
    }
    q('.video-loop').onclick=()=>{
      const entry=fileForSong();if(!entry)return;
      entry.loop=!entry.loop;renderVideoMenu();videoTime(progressMs(),!!read(()=>player()?.isPlaying()));
    };
    q('.video-minus').onclick=()=>offsetVideo(-.5);
    q('.video-plus').onclick=()=>offsetVideo(.5);
    q('.video-zero').onclick=()=>offsetVideo(0);
    q('.video-browse').onclick=pickVideo;
    q('.video-forget').onclick=()=>{videoFiles.delete(uri);setVideoMode('art');};
    q('.video-fit').onclick=()=>{videoFill=!videoFill;host.classList.toggle('video-fill',videoFill);renderVideoMenu();};
    q('.video-big').onclick=()=>zoomVideo(true);
    q('.video-small').onclick=()=>zoomVideo(false);
    q('.video-pause').onclick=videoSpace.onclick=()=>q('.play').click();
    videoLayer.onclick=()=>{if(videoZoom)q('.play').click();};
    q('.video-close').onclick=()=>closeVideoMenu(true);
    q('.video-open').onclick=()=>{closeVideoMenu();setWide(false);info('Включи клип в «Сейчас играет» и снова открой DRP.');};
    videoTrigger.onclick=()=>videoMenu.hidden?openVideoMenu():closeVideoMenu(true);
    root.addEventListener('pointerdown',e=>{
      if(videoMenu.hidden)return;
      const path=e.composedPath();
      if(!path.includes(videoMenu)&&!path.includes(videoTrigger))closeVideoMenu();
    });
    // Stored layouts contain only known actions and presentation values. The native
    // transport remains the source of truth for playback, icons and pressed states.
    function panelActions(){
      return {...controlNames,play:'Пуск / пауза',save:'Любимые треки',mute:'Вкл. / выкл. звук',
        rewind5:'Назад на 5 секунд',forward5:'Вперёд на 5 секунд',rewind:'Назад на 10 секунд',forward:'Вперёд на 10 секунд',
        rewind30:'Назад на 30 секунд',forward30:'Вперёд на 30 секунд',restart:'К началу трека',
        prevLine:'Предыдущая строка',replayLine:'Повторить строку',nextLine:'Следующая строка',
        quieter:'Тише на 5 %',louder:'Громче на 5 %',halfVolume:'Громкость 50 %',
        earlier:'Сдвиг текста −100 мс',later:'Сдвиг текста +100 мс','offset-value':'Сбросить сдвиг',
        source:'Источник текста',lyricsTab:'Править текст',colorsTab:'Цвета',motionTab:'Движение строк',
        galleryTab:'Галерея стилей',panelEdit:'Настроить панель',swap:'Переместить обложку',edit:'Открыть редактор',full:'Полный экран',expand:'Закрыть плеер'};
    }
    function panelFinishes(){
      return {plain:'Плоский',rim:'Ободок',glass:'Стекло',raised:'Объём',glow:'Свечение',inset:'Вдавленный'};
    }
    function validPanel(input){
      if(!input||!Array.isArray(input.items)||!input.items.length||input.items.length>24)return null;
      const actions=panelActions(),number=(v,min,max,d)=>Number.isFinite(v)?clamp(v,min,max):d;
      const hex=(v,d)=>typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v)?v:d;
      const face=v=>typeof v==='string'&&Object.hasOwn(faces,v)?v:'spotify';
      const items=[];
      for(const a of input.items){
        if(!a||typeof a.action!=='string'||!Object.hasOwn(actions,a.action))return null;
        const disc=a.action==='play',pinned=Number.isFinite(a.x)&&Number.isFinite(a.y);
        items.push({action:a.action,text:typeof a.text==='string'?a.text.trim().slice(0,32):'',
          size:number(a.size,26,112,disc?62:42),fontSize:number(a.fontSize,10,40,15),face:face(a.face),
          color:hex(a.color,disc?'#000000':'#ffffff'),fill:hex(a.fill,disc?'#ffffff':'#25252b'),
          finish:typeof a.finish==='string'&&Object.hasOwn(panelFinishes(),a.finish)?a.finish:'plain',
          solid:typeof a.solid==='boolean'?a.solid:disc,radius:number(a.radius,0,56,56),
          x:pinned?clamp(a.x,0,1):null,y:pinned?clamp(a.y,0,1):null});
      }
      return {items,clockSize:number(input.clockSize,10,32,13),clockFace:face(input.clockFace),
        clockColor:hex(input.clockColor,'#ffffff'),lineColor:hex(input.lineColor,'#ffffff')};
    }
    const panelBoard=q('.panel-board'),panelRow=q('.panel-row'),tools=q('.panel-tools'),transport=q('.transport');
    const actionsForPanel=panelActions();
    const panelJumps={rewind5:-5,forward5:5,rewind:-10,forward:10,rewind30:-30,forward30:30,restart:0};
    const panelTabs={source:'sources',lyricsTab:'text',colorsTab:'colors',motionTab:'motion',galleryTab:'gallery'};
    const lineActions=['prevLine','replayLine','nextLine'];
    const volumeActions=['quieter','louder','halfVolume'];
    const actionText={rewind5:'−5 с',forward5:'+5 с',rewind:'−10 с',forward:'+10 с',rewind30:'−30 с',forward30:'+30 с',
      restart:'0:00',prevLine:'Строка ↑',replayLine:'Ещё раз',nextLine:'Строка ↓',quieter:'−5 %',louder:'+5 %',halfVolume:'50 %',
      earlier:'−100 мс',later:'+100 мс',lyricsTab:'Текст',colorsTab:'Цвета',motionTab:'Движение',galleryTab:'Галерея',panelEdit:'Панель'};
    let panelDraft=null,shownPanel=null,picked=0,panelDrag=null,toolDrag=null;
    const panelNodes=new Map();
    function starterPanel(){
      const items=[];
      for(const action of look.controlOrder.split(',')){
        const el=q('.transport .'+action);
        if(!el.offsetWidth)continue;
        const disc=action==='play'&&['disc','square','color'].includes(look.buttons);
        items.push({action,size:el.offsetWidth,solid:disc,radius:look.buttons==='square'?12:56,
          color:disc?'#000000':colorsOf(look).controlColor,fill:look.buttons==='color'?colorsOf(look).accentColor:'#ffffff'});
      }
      if(!items.length)items.push({action:'play'});
      return validPanel({items,lineColor:colorsOf(look).barColor,
        clockColor:colorsOf(look).clockTint,clockSize:parseFloat(getComputedStyle(q('.clock')).fontSize)});
    }
    function syncPanelSettings(){
      const custom=look.customPanel;
      q('.panel-status').textContent=compact.matches?'Увеличь окно для свободной расстановки кнопок.':
        custom?'Своя раскладка · '+custom.items.length+' из 24. Перемещай кнопки мышью или стрелками.':
        'Добавляй кнопки и перетаскивай их в любое место окна. Меняй подписи, шрифты и цвета.';
      q('.panel-open').disabled=compact.matches;
      q('.panel-open').textContent=custom?'Изменить раскладку':'Настроить панель';
      for(const field of all('[data-flag=showShuffle],[data-flag=showRepeat],[data-flag=showStop]'))
        field.closest('label').hidden=!!custom&&!compact.matches;
      for(const sel of ['.order-preview','.buttons']){
        const group=q(sel)?.closest?.('.setting');
        if(document.createComment&&group)group.classList.toggle('standard-only',!!custom&&!compact.matches);
      }
      q('.panel-reset').hidden=!custom;
    }
    q('.panel-reset').onclick=()=>adjust('customPanel',null);
    // Reuse a timed lyric's own seek handler, including track and offset checks.
    function panelLine(action){
      if(!safeItem()||!rows.length||box.classList.contains('plain'))return null;
      const time=rows[active]?.time;
      if(action==='replayLine')return Number.isFinite(time)?rows[active]:null;
      const step=action==='prevLine'?-1:1;
      for(let i=active+step;i>=0&&i<rows.length;i+=step)
        if(Number.isFinite(rows[i].time)&&rows[i].time!==time)return rows[i];
      return null;
    }
    function panelAction(action){
      if(!wide||panelDraft||stopped)return;
      if(Object.hasOwn(panelTabs,action)){tab=panelTabs[action];showEditor(true);return;}
      if(action==='panelEdit'){syncPanelSettings();q('.panel-open').click();return;}
      if(lineActions.includes(action))panelLine(action)?.b.click();
      else if(Object.hasOwn(panelJumps,action)){
        if(!safeItem()||!durationMs())return;
        const target=action==='restart'?0:progressMs()+panelJumps[action]*1000;
        drag=false;manual=0;box.classList.toggle('manual',false);
        player()?.seek(clamp(target,0,durationMs()));layout();
      }else if(volumeActions.includes(action)){
        const value=Number(player()?.getVolume?.()??volume.value);
        const delta=action==='louder' ? 0.05 : -0.05;
        player()?.setVolume?.(action==='halfVolume' ? 0.5 : clamp(value+delta,0,1));
      }else q('.'+action).click();
      lastControls=-Infinity;
    }
    function panelDisabled(k,el){
      if(el)return el.disabled||k==='swap'&&(service==='tidal'||look.stage==='focus');
      if(lineActions.includes(k))return !panelLine(k);
      if(Object.hasOwn(panelJumps,k))return !safeItem()||!durationMs()||typeof player()?.seek!=='function';
      return volumeActions.includes(k)&&typeof player()?.setVolume!=='function';
    }
    function syncPanelIcons(){
      if(!shownPanel)return;
      for(const [a,btn] of panelNodes){
        const k=a.action;
        const custom=k==='source'||(Object.hasOwn(actionText,k)&&!['earlier','later'].includes(k));
        const el=custom?null:q('.'+k);
        const pressed=el?.getAttribute('aria-pressed');
        const title=el?.title||actionsForPanel[k];
        const text=a.text||actionText[k]||(k==='offset-value'?el.textContent:k==='source'?(badge.hidden?'Источник':badge.textContent):'');
        const icon=text?null:el?.querySelector('svg');
        const disabled=panelDisabled(k,el);
        const signature=[k,title,pressed,text,disabled,icon?.querySelector('path')?.getAttribute('d')].join('|');
        if(btn._state===signature)continue;
        btn._state=signature;btn.disabled=!panelDraft&&!!disabled;
        if(pressed!=null)btn.setAttribute('aria-pressed',pressed);else btn.removeAttribute('aria-pressed');
        btn.dataset.action=k;
        label(btn,text?text+' · '+title:title);
        if(icon)btn.replaceChildren(icon.cloneNode(true));else btn.textContent=text||title;
        btn.classList.toggle('has-label',!icon);
        btn.classList.toggle('single',k==='repeat'&&el.classList.contains('one'));
      }
      positionPanelRow();
    }
    function positionPanelRow(){
      if(!shownPanel)return;
      if(!panelRow.childElementCount){
        panelRow.style.width='';
        if(transport.style.minHeight)transport.style.minHeight='';
        return;
      }
      // The frame and its keys are a single flex box. Measure width before wrapped height.
      const width=host.classList.contains('cinema')?transport.offsetWidth+'px':'';
      if(panelRow.style.width!==width)panelRow.style.width=width;
      const h=panelRow.offsetHeight;
      if(transport.style.minHeight!==h+'px')transport.style.minHeight=h+'px';
      const rect=transport.getBoundingClientRect(),area=panelBoard.getBoundingClientRect();
      const x=clamp(rect.left+rect.width/2-area.left,panelRow.offsetWidth/2,area.width-panelRow.offsetWidth/2);
      const y=clamp(rect.top+rect.height/2-area.top,h/2,area.height-h/2);
      const pos='translate('+x+'px, '+y+'px) translate(-50%, -50%)';
      if(panelRow.style.transform!==pos)panelRow.style.transform=pos;
    }
    // Percentages of the remaining travel keep the whole key on screen after resizing.
    function putPanelKey(el,x,y){
      el.style.left=x*100+'%';el.style.top=y*100+'%';
      el.style.transform='translate('+(-100*x)+'%,'+(-100*y)+'%)';
    }
    // Preserve the requested colour in the profile. Re-evaluate the rendered
    // colour on every edit and restore it automatically when the fill is removed.
    function panelLight(hex){
      const rgb=hex.slice(1).match(/../g).map(pair=>{
        const v=parseInt(pair,16)/255;
        return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
      });
      return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
    }
    function panelInk(a){
      if(!a.solid)return a.color;
      const fg=panelLight(a.color),bg=panelLight(a.fill);
      const ratio=(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
      if(ratio>=4.5)return a.color;
      return (bg+.05)/.05>=1.05/(bg+.05)?'#000000':'#ffffff';
    }
    function stylePanelKey(a,btn){
      const ink=panelInk(a);
      btn.style.setProperty('--diameter',a.size+'px');
      btn.style.setProperty('--label-size',a.fontSize+'px');
      btn.style.setProperty('--key-fill',a.solid?a.fill:'transparent');
      btn.style.setProperty('--edge',panelLight(ink)>.18?'#000b':'#fffc');
      btn.style.fontFamily=faces[a.face][1];
      btn.style.borderRadius=a.radius+'px';btn.style.color=ink;
      btn.dataset.finish=a.finish;
      btn.classList.toggle('clear-key',!a.solid);
      if(a.x!==null)putPanelKey(btn,a.x,a.y);
      btn._state=null;
    }
    function explainInk(a){
      const note=q('.panel-contrast'),ink=panelInk(a);
      note.hidden=ink.toLowerCase()===a.color.toLowerCase();
      note.textContent=note.hidden?'':'Для контраста показан '+(ink==='#ffffff'?'белый':'чёрный')+' цвет. Твой выбор сохранён.';
    }
    function drawPanel(panel){
      panelNodes.clear();panelRow.replaceChildren();panelBoard.replaceChildren(panelRow);
      shownPanel=panel;
      transport.style.minHeight='';
      panelBoard.hidden=!panel;
      host.classList.toggle('custom-panel',!!panel);
      if(!panel)return;
      for(const a of panel.items){
        const btn=document.createElement('button');
        btn.className='panel-key';stylePanelKey(a,btn);
        btn.onclick=()=>panelDraft?selectPanelKey(a):panelAction(a.action);
        btn.onpointerdown=e=>beginPanelMove(e,a,btn);
        (a.x===null?panelRow:panelBoard).append(btn);panelNodes.set(a,btn);
      }
      stylePanelTime(panel);syncPanelIcons();
    }
    function stylePanelTime(panel){
      host.style.setProperty('--panel-time-size',panel.clockSize+'px');
      host.style.setProperty('--panel-time-face',faces[panel.clockFace][1]);
      host.style.setProperty('--panel-time-color',panel.clockColor);
      host.style.setProperty('--panel-line',panel.lineColor);
    }
    function syncPanel(){
      if(!document.createComment)return;
      host.classList.toggle('side-tools',look.sideTools);
      const panel=panelDraft||(wide&&!compact.matches?look.customPanel:null);
      if(shownPanel!==panel)drawPanel(panel);
      if(panel){positionPanelRow();if(panelDraft)keepToolsInView();}
    }
    function movePanelKey(a,btn,left,top){
      if(a.x===null){panelBoard.append(btn);positionPanelRow();}
      const r=panelBoard.getBoundingClientRect();
      a.x=clamp((left-r.left)/Math.max(1,r.width-btn.offsetWidth),0,1);
      a.y=clamp((top-r.top)/Math.max(1,r.height-btn.offsetHeight),0,1);
      putPanelKey(btn,a.x,a.y);
      q('.panel-dock').disabled=false;
    }
    function beginPanelMove(e,a,btn){
      if(!panelDraft||e.button!==0||panelDrag)return;
      e.preventDefault();selectPanelKey(a);btn.focus({preventScroll:true});
      const rect=btn.getBoundingClientRect();
      panelDrag={a,btn,id:e.pointerId,x:e.clientX,y:e.clientY,dx:e.clientX-rect.left,dy:e.clientY-rect.top};
      panelBoard.setPointerCapture(e.pointerId);
    }
    panelBoard.onpointermove=e=>{
      const d=panelDrag;
      if(!d||e.pointerId!==d.id)return;
      if(!d.moved&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<3)return;
      if(!d.moved){d.moved=true;host.classList.add('panel-moving');}
      movePanelKey(d.a,d.btn,e.clientX-d.dx,e.clientY-d.dy);
    };
    panelBoard.onlostpointercapture=panelBoard.onpointerup=panelBoard.onpointercancel=e=>{
      if(panelDrag?.id!==e.pointerId)return;
      const d=panelDrag;panelDrag=null;host.classList.remove('panel-moving');
      if(d.moved){positionPanelRow();d.btn.focus({preventScroll:true});}
    };
    function panelKeys(e){
      e.stopImmediatePropagation();
      if(e.isComposing)return;
      if(e.key==='Escape'){
        e.preventDefault();if(!e.repeat)finishPanel(false);return;
      }
      if(e.key==='Tab'){
        const list=all('.panel-tools :is(button,input,select):enabled,.panel-key').filter(el=>el.getClientRects().length);
        const i=list.indexOf(root.activeElement);
        e.preventDefault();list[(i+(e.shiftKey?-1:1)+list.length)%list.length]?.focus({preventScroll:true});return;
      }
      const btn=root.activeElement;
      if(!btn?.classList.contains('panel-key'))return;
      const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if(!d)return;
      e.preventDefault();
      const a=panelDraft.items.find(key=>panelNodes.get(key)===btn);
      selectPanelKey(a);
      const rect=btn.getBoundingClientRect(),step=e.shiftKey?10:1;
      movePanelKey(a,btn,rect.left+step*d[0],rect.top+step*d[1]);btn.focus({preventScroll:true});
    }
    // Static inspector markup only. User text is assigned via value or textContent.
    function initPanelTools(){
      const field=(k,name,type,min,max)=>'<label>'+name+'<input data-pf="'+k+'" type="'+type+'"'+
        (type==='range'?' min="'+min+'" max="'+max+'"><output data-po="'+k+'"></output>':'>')+'</label>';
      const list=(k,name)=>'<label>'+name+'<select data-pf="'+k+'"></select></label>';
      tools.innerHTML='<div class="panel-grip"><span>⠿</span><strong>Нижняя панель</strong>'+
        '<button class="panel-flip" aria-label="Перенести настройки на другую сторону" title="Перенести на другую сторону">⇄</button></div>'+
        '<div class="panel-body"><p class="panel-shortcut">Открыть панель<span><kbd>Shift</kbd> + <kbd>P</kbd></span></p>'+
        '<p>Перетащи кнопку мышью. Стрелки сдвигают её на 1 пиксель, с Shift — на 10.</p>'+
        '<div class="panel-line"><select class="panel-pick" aria-label="Выбранная кнопка"></select><button class="panel-add">＋ Добавить</button></div>'+
        '<div class="panel-line"><button class="panel-dock">Вернуть в ряд</button><button class="panel-delete">Удалить</button></div>'+
        '<div class="panel-fields">'+list('action','Действие')+
        '<label>Подпись<input data-pf="text" maxlength="32" placeholder="Пусто — значок" autocomplete="off"></label>'+
        field('size','Размер','range',26,112)+list('face','Шрифт')+field('fontSize','Текст','range',10,40)+
        '<div class="panel-colors">'+field('color','Цвет','color')+field('solid','Фон','checkbox')+
        '<input aria-label="Цвет фона" data-pf="fill" type="color"></div><p class="panel-contrast" role="status" hidden></p>'+
        list('finish','Стиль')+field('radius','Углы','range',0,56)+'</div>'+
        '<details><summary>Время и перемотка</summary>'+list('clockFace','Шрифт')+field('clockSize','Время','range',10,32)+
        '<div class="panel-colors">'+field('clockColor','Время','color')+field('lineColor','Полоса','color')+'</div></details>'+
        '<p role="alert" class="panel-error" hidden>Не удалось сохранить панель на этом устройстве.</p></div>'+
        '<div class="panel-line panel-end"><button class="panel-cancel">Отмена</button><button class="panel-apply">Сохранить</button></div>';
      for(const [k,v] of Object.entries(panelFinishes()))q('[data-pf=finish]').add(new Option(v,k));
      for(const [k,v] of Object.entries(actionsForPanel))q('[data-pf=action]').add(new Option(v,k));
      for(const sel of all('[data-pf=face],[data-pf=clockFace]'))
        for(const [k,v] of Object.entries(faces))sel.add(new Option(v[0],k));
      for(const field of all('[data-pf]'))field.oninput=()=>{
        const k=field.dataset.pf,v=field.type==='checkbox'?field.checked:field.type==='range'?+field.value:field.value;
        if(field.type==='range')q('[data-po='+k+']').textContent=v+' px';
        if(k.startsWith('clock')||k==='lineColor'){
          panelDraft[k]=v;stylePanelTime(panelDraft);positionPanelRow();return;
        }
        const a=panelDraft.items[picked];
        a[k]=v;
        if(k==='fill'){a.solid=true;q('[data-pf=solid]').checked=true;}
        if(k==='text'||k==='action')writePanelOption(picked);
        stylePanelKey(a,panelNodes.get(a));explainInk(a);syncPanelIcons();keepToolsInView();
      };
      q('.panel-pick').onchange=e=>selectPanelKey(panelDraft.items[e.target.selectedIndex]);
      q('.panel-cancel').onclick=()=>finishPanel(false);
      q('.panel-apply').onclick=()=>finishPanel(true);
      q('.panel-dock').onclick=()=>{
        const a=panelDraft.items[picked];a.x=a.y=null;refreshPanelList(picked);
      };
      q('.panel-delete').onclick=()=>{
        const items=panelDraft.items;
        if(items.length>1){items.splice(picked,1);refreshPanelList(Math.min(picked,items.length-1));}
      };
      q('.panel-add').onclick=()=>{
        const items=panelDraft.items;
        if(items.length>=24)return;
        const a=validPanel({items:[{action:'forward',solid:true,x:.5,y:.66}]}).items[0];
        const other=items.length%5;
        a.x=.5+(other-2)*.08;a.y=.65-Math.floor(items.length/5)*.07;
        items.push(a);refreshPanelList(items.length-1);
        q('[data-pf=action]').focus({preventScroll:true});
      };
      q('.panel-flip').onclick=()=>{
        tools.style.left=(tools.offsetLeft>panelBoard.clientWidth/2-tools.offsetWidth/2?16:
          panelBoard.clientWidth-tools.offsetWidth-16)+'px';keepToolsInView();
      };
      const handle=q('.panel-grip');
      handle.onpointerdown=e=>{
        if(e.button!==0||e.target.closest('button'))return;
        e.preventDefault();handle.setPointerCapture(e.pointerId);
        toolDrag={id:e.pointerId,x:e.clientX-tools.offsetLeft,y:e.clientY-tools.offsetTop};
      };
      handle.onpointermove=e=>{
        if(e.pointerId!==toolDrag?.id)return;
        tools.style.left=e.clientX-toolDrag.x+'px';tools.style.top=e.clientY-toolDrag.y+'px';keepToolsInView();
      };
      handle.onlostpointercapture=()=>{toolDrag=null;};
      tools.querySelector('details').ontoggle=keepToolsInView;
    }
    function keepToolsInView(){
      if(tools.hidden)return;
      tools.style.left=clamp(tools.offsetLeft,0,panelBoard.clientWidth-tools.offsetWidth)+'px';
      tools.style.top=clamp(tools.offsetTop,0,panelBoard.clientHeight-tools.offsetHeight)+'px';
    }
    function writePanelOption(i){
      const a=panelDraft.items[i];
      q('.panel-pick').options[i].textContent=(i+1)+' · '+(a.text||actionsForPanel[a.action]);
    }
    function selectPanelKey(a){
      picked=panelDraft.items.indexOf(a);q('.panel-pick').selectedIndex=picked;
      for(const [key,btn] of panelNodes)btn.classList.toggle('picked',key===a);
      for(const field of all('[data-pf]')){
        const k=field.dataset.pf,v=a[k]??panelDraft[k];
        if(field.type==='checkbox')field.checked=v;
        else field.value=String(v);
        if(field.type==='range')q('[data-po='+k+']').textContent=field.value+' px';
      }
      explainInk(a);q('.panel-dock').disabled=a.x===null;
    }
    function refreshPanelList(index){
      drawPanel(panelDraft);
      const el=q('.panel-pick'),items=panelDraft.items;
      el.replaceChildren();
      for(let i=0;i<items.length;i++){el.add(new Option('',String(i)));writePanelOption(i);}
      q('.panel-add').disabled=items.length>=24;q('.panel-delete').disabled=items.length===1;
      selectPanelKey(items[index]);keepToolsInView();
    }
    q('.panel-open').onclick=()=>{
      if(!wide||compact.matches||panelDraft)return;
      if(!tools.childElementCount)initPanelTools();
      panelDraft=validPanel(look.customPanel)||starterPanel();
      closeOptions();finishSlide();showEditor(false);wakeControls();
      host.classList.add('panel-editing');
      tools.hidden=false;tools.style.left=tools.style.top='16px';
      q('.panel-error').hidden=true;
      refreshPanelList(Math.max(0,panelDraft.items.findIndex(a=>a.action==='play')));
      q('.panel-pick').focus({preventScroll:true});
    };
    function finishPanel(saveChanges,reopen=true){
      if(saveChanges){
        const customPanel=validPanel(panelDraft);
        if(!customPanel||!localWrite(lookKey,JSON.stringify({...overrides,customPanel}))){
          q('.panel-error').hidden=false;return;
        }
        overrides.customPanel=customPanel;
      }
      panelDraft=panelDrag=toolDrag=null;
      tools.hidden=true;host.classList.remove('panel-editing','panel-moving');
      if(saveChanges)applyLook();else syncPanel();
      wakeControls();
      if(reopen&&!saveChanges){tab='player';showEditor(true);q('.panel-open').focus({preventScroll:true});}
      else if(reopen)edit.focus({preventScroll:true});
    }
    function sideLabels(){
      label(swap,left?'Переместить плеер вправо':'Переместить плеер влево');
      cover.title=(lastPlayed?'Пауза':'Воспроизвести')+(compact.matches||service==='tidal'?'':left?' · Перетащи плеер вправо':' · Перетащи плеер влево');
    }
    function releaseCover(){
      if(!grip)return;
      const pointer=grip.id;
      grip=null;
      view.classList.toggle('grabbing',false);
      if(cover.hasPointerCapture?.(pointer))cover.releasePointerCapture(pointer);
    }
    function finishSlide(){
      releaseCover();
      if(slideFrame)cancelAnimationFrame(slideFrame);
      slideFrame=0;
      host.classList.toggle('player-left',left);
      if(!slide)return;
      panel.style.removeProperty('transform');
      box.style.removeProperty('transform');
      box.style.removeProperty('opacity');
      view.classList.toggle('moving',false);
      slide=null;
    }
    function beginSlide(){
      if(!closingStage)cancelStage();
      if(slideFrame)cancelAnimationFrame(slideFrame);
      slideFrame=0;
      if(slide)return; // A reversal starts at the current visual position.
      const width=view.getBoundingClientRect().width;
      slide={base:+left,at:+left,
        player:Math.max(1,width-panel.getBoundingClientRect().width),
        lyrics:Math.max(1,width-box.getBoundingClientRect().width)};
      view.classList.toggle('moving',true);
    }
    // Position is normalised from right (0) to left (1). During the crossing
    // only the two outer layers move; word timing and line motion stay live.
    const smooth=x=>x*x*(3-2*x);
    function drawSide(at){
      const offset=at-slide.base;
      slide.at=at;
      panel.style.transform='translate3d('+(-offset*slide.player)+'px,0,0)';
      box.style.transform='translate3d('+(offset*slide.lyrics)+'px,0,0)';
      const depth=smooth(Math.min(1,Math.min(at,1-at)/.4));
      box.style.opacity=String(1-.94*depth);
    }
    function moveTo(next,fromDrag=false){
      beginSlide();
      if(left!==next){
        left=next;
        localWrite(sidePreference(),left?'left':'right');
        sideLabels();
      }
      const start=slide.at,delta=Number(left)-start;
      if(quiet()||Math.abs(delta)<.001){finishSlide();return;}
      const duration=fromDrag?180+300*Math.abs(delta):300+280*Math.abs(delta);
      const since=performance.now();
      function step(ts){
        const t=clamp((ts-since)/duration,0,1);
        if(t===1){finishSlide();return;}
        drawSide(start+delta*(fromDrag?1-(1-t)**3:smooth(t)));
        slideFrame=requestAnimationFrame(step);
      }
      slideFrame=requestAnimationFrame(step);
    }
    swap.onclick=()=>{
      if(!wide||grip||compact.matches)return;
      closeOptions();
      moveTo(!left);
    };
    let moved=false;
    cover.onclick=e=>{if(!e.detail||!moved)q('.play').click();};
    cover.onpointerdown=e=>{
      moved=false;
      if(!wide||grip||compact.matches||service==='tidal'||e.button!==0||!e.isPrimary)return;
      e.preventDefault();
      closeOptions();
      cover.setPointerCapture(e.pointerId);
      beginSlide();
      grip={id:e.pointerId,x:e.clientX,y:e.clientY,at:slide.at};
      view.classList.toggle('grabbing',true);
    };
    cover.onpointermove=e=>{
      if(grip?.id!==e.pointerId)return;
      if(Math.hypot(grip.x-e.clientX,grip.y-e.clientY)>6)moved=true;
      if(!moved)return;
      drawSide(clamp(grip.at+(grip.x-e.clientX)/slide.player,0,1));
    };
    cover.onpointerup=e=>{
      if(grip?.id!==e.pointerId)return;
      cover.onpointermove(e);
      const dx=grip.x-e.clientX;
      const limit=clamp(slide.player*.16,48,140);
      const next=Math.abs(dx)>=limit?dx>0:left;
      releaseCover();
      moveTo(next,true);
    };
    function cancelGrip(){
      if(!grip)return;
      moved=true;
      releaseCover();
      moveTo(left,true);
    }
    cover.onpointercancel=cover.onlostpointercapture=e=>{if(grip?.id===e.pointerId)cancelGrip();};
    function viewportChange(){
      wakeControls();
      if(!videoMenu.hidden)closeVideoMenu();
      finishSlide();
      arrangeStage();
      sideLabels();
      if(editing)syncPrefs();
      resize();
    }
    finishSlide();sideLabels();
    function settings() {
      const key=uri+'\n'+localRead(offsetKey());
      if(lastSettings===key)return;
      lastSettings=key;
      applyLook();
    }
    function mount(){
      if(wide||mini||stopped)return;
      const anchor=document.querySelector('.main-nowPlayingView-nowPlayingWidget');
      const panel=anchor?.closest('.Root__right-sidebar,aside,[data-testid="now-playing-view"]') ||
        document.querySelector('.Root__right-sidebar,[data-testid="now-playing-view"]');
      const card=panel?.querySelector('[data-testid="lyrics-npv-section"]');
      if(!card && !anchor){if(host.isConnected)host.remove();oldPanel=null;return;}
      if(host.isConnected && oldPanel===(card||anchor))return;
      if(card)card.after(host);else anchor.after(host);
      oldPanel=card||anchor;
      layout();
    }
    const ownsFull=()=>document.fullscreenElement===host;
    function layout(){
      snap=true;dirty=true;
      box.classList.toggle('snap',true);
    }
    function fullChange(){
      const was=isFull;
      isFull=ownsFull();
      if(isFull){
        const stale=entering&&entering!==revision;
        entering=false;
        if(stale||!wide||dismissed||stopped){leaveFull();return;}
      }
      if(!isFull&&was){
        // Browser Esc can leave fullscreen without dispatching a key event.
        const close=!leaving;
        leaving=false;
        if(close&&wide){if(panelDraft)finishPanel(false);else if(editing)showEditor(false);else closeStage();}
      }
      label(full,isFull?'Вернуться в окно (F)':'На весь экран (F)');
      full.setAttribute('aria-pressed',String(isFull));
      if(wide&&was!==isFull&&!closingStage){wakeControls();releaseSurface();animateStage('resize');}
      q('.full path').setAttribute('d',isFull?'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5':'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5');
      layout();
    }
    async function leaveFull(){
      if(!ownsFull()||leaving)return;
      leaving=true;
      try {await document.exitFullscreen();}
      catch {if(ownsFull())info('Для выхода из полного экрана нажми Esc.');}
      finally {if(!ownsFull())fullChange();leaving=false;}
    }
    async function toggleFull(){
      if(!wide||entering||leaving)return;
      if(ownsFull())return leaveFull();
      if(document.fullscreenElement||!host.requestFullscreen){
        info('Spotify не разрешил полный экран. Текст остаётся открытым в окне.');return;
      }
      const ticket=revision;
      entering=ticket;
      try {await host.requestFullscreen({navigationUI:'hide'});if(ownsFull()&&entering===ticket)fullChange();}
      catch {if(wide&&ticket===revision)info('Полный экран недоступен. Текст остаётся открытым в окне.');}
      finally {if(entering===ticket)entering=false;}
    }
    function setWide(on){
      if(stopped||wide===on)return;
      cancelStage();
      showPalette(false);
      if(mini)closeMini();
      if(panelDraft)finishPanel(false,false);
      if(editing)showEditor(false);
      finishSlide();
      closeOptions();
      volumeDrag=false;
      if(!on){closeVideoMenu();clearVideo();}
      wide=on;dismissed=!on;revision++;
      heldPointer=null;keyboardNav=false;setControlsHidden(false);
      if(on)wakeControls();
      const ticket=revision;
      if(on){
        restoreFocus=document.activeElement===host?expand:document.activeElement;
        detachCard(document.body);
      }else if(ownsFull())leaveFull();
      host.classList.toggle('wide',on);
      arrangeStage();
      if(on&&look.face==='wide')loadWideFont();
      styleWords();
      if(playButton)playButton.active=on;
      label(expand,on?'Закрыть DRP Lyrics (Esc)':'Развернуть DRP Lyrics');
      expand.setAttribute('aria-expanded',String(on));
      manual=0;drag=false;lastControls=-Infinity;
      box.classList.toggle('manual',false);
      if(!on)restoreCard();
      layout();paint();
      if(on)animateStage('open');
      const target=on?expand:(restoreFocus?.isConnected&&restoreFocus!==document.body?restoreFocus:host.isConnected?expand:playButton?.element);
      target?.focus?.({preventScroll:true});
      requestAnimationFrame(()=>{if(!stopped&&revision===ticket){layout();paint();}});
    }
    function route(value) {
      if (!safeItem()) return;
      const parts=/^spotify:(album|artist|track):([a-zA-Z0-9]+)$/.exec(value||'');
      if(parts){setWide(false);S.Platform.History.push('/'+parts[1]+'/'+parts[2]);}
    }
    const albumURI=()=>trackInfo()?.metadata?.album_uri;
    const artistURI=()=>trackInfo()?.metadata?.artist_uri;
    q('.title').onclick=()=>route(albumURI()||uri);
    q('.artist').onclick=()=>route(artistURI());
    like.onclick=save.onclick=()=>{if(safeItem()&&uri.startsWith('spotify:track:'))player()?.toggleHeart?.();};
    expand.onclick=toggleStage;
    full.onclick=toggleFull;
    function closeOptions(focus=false){
      options.hidden=true;
      more.setAttribute('aria-expanded','false');
      if(focus)more.focus({preventScroll:true});
    }
    more.onclick=()=>{
      if(!options.hidden){closeOptions(true);return;}
      releaseSurface();prepareClipSearch();options.hidden=false;
      more.setAttribute('aria-expanded','true');
    };
    albumAction.onclick=()=>{closeOptions();route(albumURI());};
    artistAction.onclick=()=>{closeOptions();route(artistURI());};
    function dismissOptions(e){
      if(options.hidden)return;
      const path=e.composedPath();
      if(!path.includes(options)&&!path.includes(more))closeOptions();
    }
    root.addEventListener('focusin',dismissOptions);
    for(const evt of ['click','dblclick','pointerdown','pointerup']){
      root.addEventListener(evt,e=>{if(evt==='pointerdown')dismissOptions(e);e.stopPropagation();});
    }
    for(const img of root.querySelectorAll('img'))img.onerror=()=>{img.hidden=true;};
    // On a cold start Spotify can restore the paused track to the native bar
    // before Spicetify has a playback clock. Only consult the bar in that gap.
    let restored={uri:'',pos:0,duration:0,stamp:-Infinity};
    function restoredClock(){
      const stamp=performance.now();
      if(uri===restored.uri&&stamp-restored.stamp<200)return restored;
      const item=trackInfo();
      const bar=document.querySelector('[data-testid="playback-duration"]');
      const slider=document.querySelector('[data-testid="playback-progressbar"] input[type=range]');
      const position=document.querySelector('[data-testid="playback-position"]');
      const parseTime=value=>{
        const parts=/^[-−]?(?:(\d+):)?(\d+):(\d\d)$/.exec(value?.trim()||'');
        return parts?((+parts[1]||0)*3600+(+parts[2])*60+(+parts[3]))*1000:0;
      };
      const label=bar?.textContent?.trim()||'';
      const fromBar=Number(bar?.getAttribute('data-test-position'))||parseTime(position?.textContent);
      const length=parseTime(label)+(/^[-−]/.test(label)?fromBar:0);
      const ms=Number(item?.duration?.milliseconds||item?.metadata?.duration_ms);
      const nativeMax=Number(slider?.max),sliderInMs=nativeMax>1000&&(!length||Math.abs(nativeMax-length)<1500);
      const duration=ms>0?ms:sliderInMs?nativeMax:length;
      const pos=sliderInMs?Number(slider.value):fromBar;
      restored={uri,stamp,duration,pos:duration>0&&pos<=duration+1000?clamp(pos,0,duration):0};
      return restored;
    }
    const durationMs=()=>Number(read(()=>player()?.getDuration(),0))||restoredClock().duration;
    function progressMs(){
      const pos=Number(read(()=>player()?.getProgress(),0));
      if(Number.isFinite(pos)&&pos>0&&pos<86400000)return pos;
      if(read(()=>player()?.getDuration(),0)>0)return 0;
      return restoredClock().pos;
    }
    const clock=n=>{const s=Math.max(0,Math.floor(n/1000));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
    function fill(input){
      const frac=clamp(Number(input.value)/(Number(input.max)||1),0,1);
      input.style.setProperty('--pos',(frac*100).toFixed(2)+'%');
    }
    function timing(t,d){
      fill(seek);
      const elapsed=clock(t),left=clock(Math.max(0,d-t));
      if(q('.elapsed').textContent!==elapsed)q('.elapsed').textContent=elapsed;
      const end=service&&service!=='apple'&&service!=='vk'?clock(d):'−'+left;
      if(q('.duration').textContent!==end)q('.duration').textContent=end;
      seek.setAttribute('aria-valuetext',elapsed+' из '+clock(d));
      if(service==='cloud'){
        slim.disabled=seek.disabled;slim.max=seek.max;slim.value=seek.value;fill(slim);
        slim.setAttribute('aria-valuetext',elapsed+' из '+end);
        if(q('.slim-start').textContent!==elapsed)q('.slim-start').textContent=elapsed;
        if(q('.slim-end').textContent!==end)q('.slim-end').textContent=end;
      }
    }
    function controls(t){
      if(!wide)return;
      const d=durationMs(), playing=read(()=>player()?.isPlaying(),false);
      if(playing!==lastPlayed){
        lastPlayed=playing;label(q('.play'),playing?'Пауза':'Воспроизвести');
        cover.classList.toggle('paused',!playing);
        cover.setAttribute('aria-label',q('.play').title);
        q('.cover-control path').setAttribute('d',playing?pauseShape:playShape);
        sideLabels();
        q('.play path').setAttribute('d',playing?pauseShape:playShape);
        q('.hero-play path').setAttribute('d',playing?pauseShape:playShape);
        label(q('.hero-play'),q('.play').title);
      }
      videoTime(t,playing);
      if(!drag){
        seek.disabled=!d;seek.max=String(d||1);seek.value=String(clamp(t,0,d||0));
        timing(t,d);
      }
      if(!volumeDrag){
        volume.value=String(read(()=>player()?.getVolume(),.5));fill(volume);
      }
      for(const [k,fn] of [['shuffle','getShuffle'],['repeat','getRepeat'],['mute','getMute']]){
        const state=read(()=>player()?.[fn]());
        q('.'+k).setAttribute('aria-pressed',String(!!state));
        if(k==='repeat'){
          q('.repeat').classList.toggle('one',state===2);
          label(q('.repeat'),state===2?'Повтор трека':state?'Повтор включён':'Повтор выключен');
        }
      }
      syncPanelIcons();
    }
    for(const [k,fn] of Object.entries({play:'togglePlay',next:'next',prev:'back',mute:'toggleMute',repeat:'toggleRepeat',shuffle:'toggleShuffle'})){
      const el=q('.'+k);
      el.disabled=typeof player()?.[fn]!=='function';
      el.onclick=()=>{if(wide&&!el.disabled){player()?.[fn]();lastControls=-Infinity;}};
    }
    volume.onpointerdown=()=>{volumeDrag=true;};
    volume.onchange=volume.onpointerup=volume.onblur=volume.onpointercancel=()=>{volumeDrag=false;};
    volume.oninput=()=>{fill(volume);if(wide)player()?.setVolume(clamp(Number(volume.value),0,1));};
    seek.oninput=()=>{drag=true;timing(Number(seek.value),Number(seek.max));};
    seek.onchange=()=>{drag=false;if(wide&&safeItem()){manual=0;layout();player()?.seek(Math.round(Number(seek.value)));}};
    seek.onblur=seek.onpointercancel=()=>{drag=false;};
    slim.oninput=()=>{seek.value=slim.value;seek.oninput();};
    slim.onchange=()=>{seek.value=slim.value;seek.onchange();};
    slim.onblur=slim.onpointercancel=seek.onblur;
    importAction.onclick=()=>{closeOptions(true);if(safeItem()){fileFor=uri;file.value='';file.click();}};
    file.onchange=async()=>{
      const f=file.files[0], target=fileFor;
      if (!f) return;
      if (f.size>512000) return info('Выбери файл до 500 КБ');
      try{
        const raw=await f.text();
        const data=parseFile(f.name,raw);
        if (target!==uri || !safeItem()) return info('Трек сменился. Выбери файл заново.');
        if (!data.length || data.length>3000) return info('Проверь формат и содержимое файла.');
        imports.set(uri,data); if(imports.size>20) imports.delete(imports.keys().next().value);
        refresh();
      }catch{ info('Не удалось прочитать файл'); }
    };
    function refresh() {
      const item=trackInfo(), next=item?.uri||'', m=item?.metadata||{};
      if (next!==uri) {closeVideoMenu();clearVideo();videoMessage='';failedFilm=null;closeOptions();cancelLookup();uri=next;lastSource=null;lastMeta='';manual=0;drag=false;draw([]);}
      const ok=safeItem();
      const key=JSON.stringify([next,m.title,item?.name,m.artist_name,item?.artists?.[0]?.name,m.image_url,m.image_large_url,m.image_xlarge_url,m.artist_uri,m.album_uri,m.album_title,m.album_name,item?.album?.name]);
      if (lastMeta!==key) {
        lastMeta=key;
        if(!options.hidden)prepareClipSearch();
        q('.title').textContent=m.title||item?.name||(ok?'Загружаю трек…':'Выбери трек');
        q('.artist').textContent=m.artist_name||item?.artists?.[0]?.name||'';
        q('.title').disabled=!ok||!/^spotify:(album|track):/.test(m.album_uri||next);
        q('.artist').disabled=artistAction.disabled=!ok||!m.artist_uri;
        albumAction.disabled=!ok||!m.album_uri;
        q('.title').title=q('.title').textContent;
        q('.album-name').textContent=m.album_title||m.album_name||item?.album?.name||'';
        q('.artist').title=q('.artist').textContent;
        if(activePane!=='lyrics')setPane(activePane);
        const src=m.image_xlarge_url||m.image_large_url||m.image_url||'';
        const url=src.replace(/^spotify:image:/,'https://i.scdn.co/image/');
        showArt(/^https:\/\/(?:i\.scdn\.co|image-cdn-ak\.spotifycdn\.com|image-cdn-fa\.spotifycdn\.com)\//.test(url)?url:'');
        if(editing)syncTrack();
      }
      like.disabled=save.disabled=!ok||!uri.startsWith('spotify:track:');
      importAction.disabled=more.disabled=!ok;
      const liked=ok&&!!read(()=>player()?.getHeart());
      for(const btn of [like,save]){
        if(btn.getAttribute('aria-pressed')!==String(liked))btn.setAttribute('aria-pressed',String(liked));
        const msg=liked?'Убрать из любимых треков':'Добавить в любимые треки';
        if(btn.title!==msg)label(btn,msg);
      }
      if(ok)resolveLyrics(item);
      else if(lastSource!==false){cancelLookup();lastSource=false;sourceStatus('Выбери песню в Spotify.');}
    }
    // Match the timing tokens to the original characters, including punctuation,
    // repeated syllables, spaces and non-Latin text. Never reconstruct the lyric.
    function segments(line,until){
      const text=line.text, words=(line.words||[]).filter(w=>w&&Number.isFinite(w.time)&&typeof w.text==='string'&&w.text.trim());
      const clean=s=>s.replace(/\s+/gu,'');
      const positions=[];
      for(let i=0;i<text.length;i++)if(!/\s/u.test(text[i]))positions.push(i);
      if(words.length&&clean(words.map(w=>w.text).join(''))===clean(text)){
        let cursor=0;
        return words.map((w,i)=>{
          const a=positions[cursor];cursor+=clean(w.text).length;
          const z=positions[cursor-1]+1;
          const next=words[i+1]?.time??until;
          const end=w.end>w.time?w.end:next>w.time?next:w.time+750;
          return {a,z,start:w.time,end};
        });
      }
      // A line-only LRC has no measured word timings. Sweep across its glyphs.
      const duration=until>line.time?until-line.time:2500;
      let n=0;
      return [...text.matchAll(/\S+/gu)].map(m=>{
        const a=m.index,z=a+m[0].length;
        const start=line.time+duration*n/positions.length;
        n+=m[0].length;
        return {a,z,start,end:line.time+duration*n/positions.length};
      });
    }
    let lastPos=null, lastY=0, motions=[], band=[], follow=null,overlap=[];
    function cancelMotion(){for(const a of motions)a.cancel();motions=[];}
    function draw(data) {
      currentLines=data;
      if(editing)syncTrack();
      box.classList.toggle('plain',!!data.length&&data.every(line=>!Number.isFinite(line.time)));
      cancelMotion();lastY=0;band=[];lastPos=null;follow=null;
      lines.replaceChildren(lens);lens.style.opacity='0';
      active=-1;overlap=[];manual=0;box.classList.toggle('manual',false);layout();
      const batch=document.createDocumentFragment?.()||lines;
      rows=data.map((line,i)=>{
        const b=document.createElement('button');
        b.className='row';if(Number.isFinite(line.time))b.setAttribute('data-stamp',clock(line.time));b.disabled=!Number.isFinite(line.time);
        if(['left','right','both'].includes(line.voice)){
          b.setAttribute('data-voice',line.voice);
          b.title={left:'Первый голос',right:'Второй голос',both:'Вместе'}[line.voice];
        }
        const track=uri;
        b.onclick=()=>{if(safeItem()&&track===uri&&!b.disabled){
          manual=0;box.classList.toggle('manual',false);layout();
          player()?.seek(clamp(Math.round(line.time-readingOffset),0,durationMs()||36000000));}};
        const until=line.end??data[i+1]?.time??durationMs();
        const spans=[];
        function put(part,container){
          let cursor=0;
          if(!b.disabled)for(const {a,z,start,end} of segments(part,part.end??until)){
            if(a>cursor)container.append(part.text.slice(cursor,a));
            const el=document.createElement('span');
            el.className='word';el.textContent=part.text.slice(a,z);el.setAttribute('data-ink',el.textContent);
            container.append(el);cursor=z;
            if(/^[^\p{L}]*[\u0590-\u08ff]/u.test(el.textContent))el.style.setProperty('--flow','270deg');
            spans.push({el,start,end,percent:-1,pulse:0});
          }
          if(cursor<part.text.length)container.append(part.text.slice(cursor));
        }
        put(line,b);
        let last=line.end||0;
        if(Array.isArray(line.backing))for(const bg of line.backing){
          if(typeof bg?.text!=='string'||!Number.isFinite(bg.time))continue;
          const el=document.createElement('span');el.className='backing';
          put(bg,el);b.append(el);
          last=Math.max(last,bg.end||bg.words?.at(-1)?.end||0);
        }
        batch.append(b);
        return {b,time:line.time,spans,last};
      });
      if(batch!==lines)lines.append(batch);
      box.classList.toggle('prelude',false);
      box.classList.toggle('no-lyrics',!rows.length);
      if(!rows.length){
        const p=document.createElement('div');p.className='empty';
        p.textContent=safeItem()?'Для этой песни пока нет текста.':'Выбери песню в Spotify.';
        lines.append(p);
      }
      paint();
    }
    // Give the upcoming phrase its final geometry without faking a cue or lighting words early.
    function anchorIndex(){
      return active<0&&Number.isFinite(rows[0]?.time)?0:active;
    }
    function depths(){
      const anchor=anchorIndex();
      box.classList.toggle('prelude',active<0&&anchor===0);
      const start=Math.max(0,anchor-8),end=Math.min(rows.length,anchor+9);
      for(const r of band){
        r.b.classList.toggle('past',false);
        r.b.style.removeProperty('--depth');r.b.style.removeProperty('--soft');
      }
      band=anchor>=0?rows.slice(start,end):[];
      band.forEach(({b},j)=>{
        const dist=start+j-anchor,d=Math.min(4,Math.abs(dist));
        b.classList.toggle('past',dist<0);
        if(wide){
          const strength=dist<0?look.pastOpacity:look.futureOpacity;
          b.style.setProperty('--depth',String(d?strength/100*[1,1,.67,.47,.36][d]:1));
          b.style.setProperty('--soft',(look.blur?[0,.8,1.5,2.2,2.8][d]*look.softness/100:0)+'px');
        }
      });
    }
    function align(animate){
      const h=box.clientHeight;
      if(!h)return;
      const anchor=anchorIndex(),b=rows[anchor]?.b;
      const focus=wide?look.focus/100:.36;
      const prevScroll=box.scrollTop, oldY=lastY, oldHeight=lens.offsetHeight;
      if(snap){
        lines.style.paddingTop=wide&&Number.isFinite(rows[0]?.time)?Math.round(h*focus)+'px':'0';
        lines.style.paddingBottom=rows.length&&Number.isFinite(rows[0].time)?Math.round(h*(1-focus))+'px':'0';
      }
      const target=b?.offsetTop||0, height=b?.offsetHeight||0;
      let top=Math.max(0,target+lines.offsetTop+(height>h*.83?-(h*.055):height/2-h*focus));
      follow=null;
      if(wide&&b&&height>h*.72){
        // Keep the text in the clear part of the mask during exceptionally long phrases.
        const row=rows[anchor],start=row.time,until=rows[anchor+1]?.time??row.spans.at(-1)?.end;
        top=Math.max(0,target+lines.offsetTop-h*.115);
        if(until>start)follow={top,travel:height-h*.72,start,span:until-start};
      }
      const motion=animate&&look.lineMotion&&b&&!quiet()&&!!b.animate&&!manual;
      const carry=new Map();
      if(motion&&motions.length){
        for(const {b:el} of band)carry.set(el,parseFloat(getComputedStyle(el).translate.split(" ")[1])||0);
      }
      cancelMotion();
      if(!manual)box.scrollTop=b?top:0;
      const delta=box.scrollTop-prevScroll;
      lastY=target;
      lens.style.opacity=b&&active>=0&&!wide?'1':'0';
      lens.style.transform='translateY('+target+'px)';
      lens.style.height=height+'px';
      if(motion){
        const preset=motionsByName[look.motion];
        const duration=preset.ms*100/look.speed,easing=preset.ease;
        const center=band.findIndex(r=>r.b===b);
        if(!wide&&lens.animate){
          motions.push(lens.animate([{transform:'translateY('+(oldY+delta)+'px)',height:oldHeight+'px'},
            {transform:'translateY('+target+'px)',height:height+'px'}],{duration,easing}));
        }
        band.forEach(({b:el},i)=>{
          const shift=delta+(carry.get(el)||0);
          if(Math.abs(shift)<.5&&i!==center)return;
          const dist=delta>=0?i-center:center-i;
          motions.push(el.animate(...lineTransition(preset,look.speed,Math.abs(shift)<.5?Math.min(16,height*.22):shift,dist,wide?1:.52)));
        });
      }
      dirty=false;
      if(snap){void box.offsetHeight;box.classList.toggle('snap',false);snap=false;}
    }
    function paint(){
      if(stopped||!host.isConnected)return;
      syncMotionPreference();
      const now=performance.now(),pos=progressMs();
      if(wide)updateIdleControls(now);
      if(editing)paintWordDemo(now);
      if(wide&&(now-lastControls>=150||read(()=>player()?.isPlaying(),false)!==lastPlayed)){controls(pos);lastControls=now;}
      if(videoSource)positionVideo();
      if(!safeItem()||!rows.length){if(dirty)align(false);return;}
      const t=pos+readingOffset;
      let i=rows.length-1;
      while(i>=0&&(!Number.isFinite(rows[i].time)||rows[i].time>t))i--;
      if(lastPos!==null&&(Math.abs(pos-lastPos)>1200||pos<lastPos-150)){
        if(manual||Math.abs(i-active)!==1||pos<lastPos)layout();
        manual=0;
      }
      lastPos=pos;
      if(manual&&manual<=now){manual=0;layout();}
      if(dirty&&!manual)box.classList.toggle('manual',false);
      const changed=i!==active, previous=active;
      if(changed){
        rows[active]?.b.removeAttribute('aria-current');
        active=i;rows[i]?.b.setAttribute('aria-current','true');
        dirty=true;
      }
      // Keep simultaneous phrases lit when the second singer enters.
      const live=[];
      for(let j=i-1;j>=0&&j>=i-4;j--)if(rows[j].last>t)live.push(rows[j]);
      for(const row of overlap)if(row!==rows[i]&&!live.includes(row))row.b.removeAttribute('aria-current');
      for(const row of live)if(!overlap.includes(row)||changed)row.b.setAttribute('aria-current','true');
      overlap=live;
      if(dirty){
        depths();align(!snap&&changed&&previous>=0&&Math.abs(i-previous)<=3);
      }
      if(follow&&!manual){
        let fraction=clamp((t-follow.start)/follow.span,0,1);
        fraction=quiet()?Math.round(fraction*4)/4:smooth(fraction);
        const y=follow.top+fraction*follow.travel;
        if(Math.abs(y-box.scrollTop)>.5)box.scrollTop=y;
      }
      if(i<0){
        if(wide&&look.autoPlain&&!quiet()&&!manual&&rows.length&&!Number.isFinite(rows[0].time)&&durationMs()>0){
          const y=Math.max(0,box.scrollHeight-box.clientHeight)*clamp(pos/durationMs(),0,1);
          if(Math.abs(y-box.scrollTop)>.5)box.scrollTop=y;
        }
        return;
      }
      if(!look.sweep)return;
      for(const row of [rows[i],...overlap])for(const w of row.spans)paintWord(w,t+40);
    }
    function animate(ts){
      frame=pip?pip.requestAnimationFrame(animate):requestAnimationFrame(animate);
      if((pip||!document.hidden)&&(dirty||wide||ts-lastFrame>=15)){lastFrame=ts;paint();}
    }
    const keydown=e=>{
      if(wide)wakeControls(e);
      if(panelDraft){panelKeys(e);return;}
      if(wide&&e.key==='Escape'&&(videoZoom||!videoMenu.hidden)){
        e.preventDefault();e.stopImmediatePropagation();
        if(videoZoom)zoomVideo(false);else closeVideoMenu(true);
        return;
      }
      if(!palette.hidden&&e.key==='Escape'){e.stopImmediatePropagation();e.preventDefault();showPalette(false);colorTrigger.focus?.();return;}
      if(cardKeys(e))return;
      if(editing){editorKeys(e);return;}
      if(!wide||e.defaultPrevented||e.isComposing||e.altKey||e.metaKey||e.ctrlKey)return;
      const k=e.key;
      const target=e.composedPath?.()[0]||e.target;
      if(k!=='Escape'&&(target?.isContentEditable||/^(TEXTAREA|SELECT)$/.test(target?.tagName||'')||(target?.tagName==='INPUT'&&target.type!=='range')))return;
      if(k==='Escape'&&grip){
        e.preventDefault();e.stopImmediatePropagation();cancelGrip();return;
      }
      if(k==='Escape'&&!options.hidden){
        e.preventDefault();e.stopImmediatePropagation();closeOptions(true);return;
      }
      if(!videoMenu.hidden&&k==='Tab'){
        const items=all('.video-menu button').filter(b=>!b.disabled&&b.getClientRects().length);
        const i=items.indexOf(root.activeElement);
        if(items.length)items[(i+(e.shiftKey?-1:1)+items.length)%items.length].focus({preventScroll:true});
        e.preventDefault();e.stopImmediatePropagation();return;
      }
      if(videoZoom&&k==='Tab'){
        e.preventDefault();(root.activeElement===q('.video-small')?q('.video-pause'):q('.video-small')).focus();return;
      }
      if(!videoZoom&&videoMenu.hidden&&e.shiftKey&&e.code==='KeyP'&&!compact.matches){
        e.stopImmediatePropagation();e.preventDefault();
        if(!e.repeat){syncPanelSettings();q('.panel-open').click();}
        return;
      }
      if(k==='Tab'){
        const start=deck.hidden?expand:look.stage==='focus'?box:cover;
        const end=(shownPanel&&all('.panel-key:enabled').at(-1))||
          (deck.hidden?(rows.findLast(r=>!r.b.disabled)?.b||box):expand);
        if((e.shiftKey&&target===start)||(!e.shiftKey&&target===end)){
          e.preventDefault();e.stopImmediatePropagation();(e.shiftKey?end:start).focus({preventScroll:true});
        }
        return;
      }
      if(k!=='Escape'&&e.code!=='KeyF'&&k!=='f'&&k!=='F')return;
      e.preventDefault();e.stopImmediatePropagation();
      if(!e.repeat){if(k==='Escape')closeStage();else {closeOptions();toggleFull();}}
    };
    const resize=()=>{if(stopped)return;if(mini&&!pip)placeMini();if(wide&&shownPanel)positionPanelRow();layout();};
    const update=()=>{
      if(stopped)return;
      mount();checkConnector();refresh();settings();syncVideo();paint();reportView();
    };
    function browse(){
      if(active<0&&!(look.autoPlain&&rows.length))return;
      manual=performance.now()+3500;
      cancelMotion();box.classList.toggle('manual',true);
    }
    for(const evt of ['wheel','touchmove'])box.addEventListener(evt,browse,{passive:true});
    box.addEventListener('keydown',e=>{if(['ArrowDown','ArrowUp','PageDown','PageUp','Home','End','Tab'].includes(e.key))browse();});
    let timer=0,observer=null;
    let subscribed=null;
    function syncPlayer(){
      const p=player();
      if(p===subscribed)return;
      // Do not mutate Spicetify's listener list inside a songchange dispatch.
      if(subscribed)read(()=>subscribed.removeEventListener('songchange',update));
      subscribed=null;
      if(p?.addEventListener&&read(()=>{p.addEventListener('songchange',update);return true;},false))subscribed=p;
    }
    const dispose=window[id]=()=>{
      if(stopped)return;
      stopped=true;stopPreview();stopUpdates();clearVideo();videoFiles.clear();clearInterval(timer);cancelStage();showPalette(false);if(mini)closeMini();cancelAnimationFrame(frame);cancelMotion();finishSlide();observer?.disconnect();
      pairing?.abort();probe?.abort();probe=null;connector=null;cancelLookup();engine.clear();
      for(const face of embeddedFonts)document.fonts.delete(face);
      document.removeEventListener('fullscreenchange',fullChange);
      document.fonts?.removeEventListener?.('loadingdone',resize);
      if(ownsFull())leaveFull();
      read(()=>playButton?.deregister());spacer?.remove();host.remove();
      read(()=>subscribed?.removeEventListener('songchange',update));window.removeEventListener('keydown',keydown,true);
      window.removeEventListener('resize',viewportChange);window.removeEventListener('blur',blurStage);window.removeEventListener('focus',wakeControls);
      for(const type of ['pointerup','pointercancel'])window.removeEventListener(type,releaseControls,true);
      if(window[id]===dispose)delete window[id];
    };
    window[id].drpVersion=drpVersion;
    window[id].distribution=windowsDownloads?'windows':'marketplace';
    try{
      playButton=new S.Playbar.Button('DRP Lyrics',icon,toggleStage);
      playButton.element?.setAttribute('aria-label','DRP Lyrics');
      window.addEventListener('keydown',keydown,true);
      window.addEventListener('resize',viewportChange);
      window.addEventListener('blur',blurStage);
      window.addEventListener('focus',wakeControls);
      for(const type of ['pointerup','pointercancel'])window.addEventListener(type,releaseControls,true);
      document.addEventListener('fullscreenchange',fullChange);
      document.fonts?.addEventListener?.('loadingdone',resize);
      observer=window.ResizeObserver?new window.ResizeObserver(resize):null;
      observer?.observe(box);
      syncPlayer();
      timer=setInterval(()=>{syncPlayer();update();pollReleases();},900);
      update();
      if(transfer?.wide)setWide(true);
      if(transfer?.editing){tab=transfer.tab;showEditor(true);}
      frame=requestAnimationFrame(animate);
      dispose.ready=true;
    }catch(error){dispose();throw error;}
  }
  /*
Copyright 2022 The Unbounded Project Authors (https://github.com/googlefonts/unbounded)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
*/
  function fontFiles(){return [
    ["U+0460-052F,U+1C80-1C8A,U+20B4,U+2DE0-2DFF,U+A640-A69F,U+FE2E-FE2F", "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"],
    ["U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116", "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"],
    ["U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB", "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"],
    ["U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF", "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"],
    ["U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD", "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"]
  ];}
  // A verified update registers its entry point first. Late or cancelled loads stay inert.
  const loader=document.currentScript;
  if(loader?.dataset?.drpHot==='1'){
    if(!windowsDownloads)loader.drpRegister?.(drpVersion,init);
  }else init();
})();
