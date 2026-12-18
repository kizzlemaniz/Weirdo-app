'use strict';
/* V8 prospective tracker: stored only in this browser's existing IndexedDB.
   Official draw results are read from the existing HistoryLab local cache.
   No personal picks or video records are sent to the public monitor. */
(() => {
  const $ = id => document.getElementById(id);
  const weekdays = new Set([1, 3, 6]); // Mon Wed Sat, in America/New_York
  let lastResults = [];
  let rendering = false;
  const zone = 'America/New_York';
  function timeParts(time) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, year:'numeric', month:'2-digit', day:'2-digit',
      hour:'2-digit', minute:'2-digit', hourCycle:'h23'
    }).formatToParts(time);
    const values = Object.fromEntries(parts.filter(p => p.type !== 'literal').map(p => [p.type, Number(p.value)]));
    return {
      date: `${values.year}-${String(values.month).padStart(2,'0')}-${String(values.day).padStart(2,'0')}`,
      hour: values.hour, minute: values.minute
    };
  }
  function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const d=new Date(value+'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0,10)===value && weekdays.has(d.getUTCDay());
  }
  function validHistoricalTarget(date, createdAt) {
    if (!validDate(date) || !Number.isFinite(Number(createdAt))) return false;
    const created=timeParts(new Date(Number(createdAt)));
    return date > created.date ||
      (date === created.date && (created.hour < 22 || (created.hour === 22 && created.minute < 59)));
  }
  function isValidTarget(date, createdAt=Date.now()) {
    return validHistoricalTarget(date, createdAt) &&
      // New generated sets must not be assigned to already completed draws.
      validHistoricalTarget(date, Date.now());
  }
  function nextDate(now=new Date()) {
    const today=timeParts(now);
    const midnight=new Date(today.date+'T00:00:00Z');
    for(let step=0;step<9;step++){
      const day=new Date(midnight.getTime()+step*86400000);
      if(!weekdays.has(day.getUTCDay()))continue;
      if(step === 0 && (today.hour > 22 || (today.hour===22 && today.minute>=59)))continue;
      return day.toISOString().slice(0,10);
    }
    return '';
  }
  function readSets() {
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('number-bank-private-v1');
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        const d=req.result;
        if(!d.objectStoreNames.contains('sets')) {d.close();resolve([]);return;}
        const tx=d.transaction('sets','readonly');
        const rows=tx.objectStore('sets').getAll();
        rows.onsuccess=()=>resolve(rows.result||[]);
        rows.onerror=()=>reject(rows.error);
        tx.oncomplete=()=>d.close();
        tx.onerror=()=>d.close();
      };
    });
  }
  function compare(set, draw) {
    const nums=new Set(draw.main);
    const matched=set.main.filter(n=>nums.has(n)).length;
    const special=set.special===draw.special;
    return {matched,special};
  }
  function labelForMethod(method) {
    return {research:'Research-informed', historical:'History-informed', random:'Pure random'}[method] || 'Unknown method';
  }
  const pad=n=>String(n).padStart(2,'0');
  function csvSafe(v) {
    const str=String(v??'');
    return /[\r\n",]/.test(str) ? '"'+str.replace(/"/g,'""')+'"' : str;
  }
  function collect() {
    return Promise.all([readSets(), Promise.resolve(window.HistoryLab?.getDraws?.()||[])])
      .then(([sets,draws])=>{
        const byDate=new Map(draws.map(d=>[d.date,d]));
        const entries=sets.filter(s=>s.source==='generated' &&
          validHistoricalTarget(s.targetDrawDate, s.createdAt) &&
          ['research','historical','random'].includes(s.generationMethod))
          .map(s=>{
            const draw=byDate.get(s.targetDrawDate);
            return {set:s,draw,score:draw?compare(s,draw):null};
          });
        entries.sort((a,b)=>b.set.createdAt-a.set.createdAt);
        return entries;
      });
  }
  async function render(){
    if(rendering)return;
    rendering=true;
    try{
      const entries=await collect();lastResults=entries;
      const scored=entries.filter(e=>e.score);
      $('prediction-total').textContent=String(entries.length);
      $('prediction-scored').textContent=String(scored.length);
      $('prediction-pending').textContent=String(entries.length-scored.length);
      const byMethod=['research','historical','random'].map(method=>{
        const values=scored.filter(e=>e.set.generationMethod===method);
        const avg=values.length?(values.reduce((acc,e)=>acc+e.score.matched,0)/values.length).toFixed(2):'—';
        const redHits=values.filter(e=>e.score.special).length;
        return `${labelForMethod(method)}: ${values.length} scored; avg white matches ${avg}; red matches ${redHits}`;
      });
      $('prediction-mode-comparison').textContent =
        byMethod.join(' · ')+'. Fair-random expectations per single ticket: 0.36 white matches and 1/26 chance of a red match. ' +
        'Observing differences over a small number of drawings does not demonstrate predictive advantage.';
      const results=$('prediction-comparison');results.replaceChildren();
      if(!entries.length){
        const empty=document.createElement('div');empty.className='empty-state';
        empty.textContent='No date-linked generated sets yet. Choose a future drawing date in Section 01, then Generate & Save. Earlier untagged sets are not backfilled.';
        results.append(empty);
      } else {
        for(const entry of entries.slice(0,25)){
          const article=document.createElement('article');article.className='prediction-item';
          const header=document.createElement('strong');
          header.textContent=`${entry.set.targetDrawDate} · ${labelForMethod(entry.set.generationMethod)}`;
          const balls=document.createElement('span');
          balls.textContent=entry.set.main.map(pad).join(' · ')+`  |  Powerball ${pad(entry.set.special)}`;
          const result=document.createElement('span');
          if(entry.score){
            result.textContent=`OFFICIAL RESULT: ${entry.score.matched}/5 white matches · Powerball ${entry.score.special?'MATCH':'no match'}. `+
              `Winning set: ${entry.draw.main.map(pad).join(' · ')} | ${pad(entry.draw.special)}.`;
          } else result.textContent='Official drawing result not yet present in this device’s local results database.';
          article.append(header,balls,result);results.append(article);
        }
      }
      const latest=window.HistoryLab?.getDraws?.()?.[0]?.date;
      $('prediction-sync-status').textContent=
        `Latest official result cached on this device: ${latest||'not yet downloaded'}. `+
        `Scored ${scored.length} prospective selections. `+
        'For a fair test, compare many drawing dates and account for how many tickets were generated for each one. These results do not demonstrate improved lottery odds.';
    } catch(error){
      console.warn('V8 tracker:',error);
      $('prediction-sync-status').textContent='Unable to read local prediction records: '+error.message;
    } finally {rendering=false;}
  }
  async function readPublicMonitor(){
    const status=$('prediction-monitor-status'); if(!status)return;
    try {
      const response=await fetch('./public-results/latest.json', {cache:'no-store'});
      if(!response.ok) { status.textContent='Optional background monitor: not installed or no public result snapshot yet.';return; }
      const data=await response.json();
      status.textContent = /^\d{4}-\d{2}-\d{2}$/.test(data.date||'')
        ? `Optional GitHub monitor latest public result: ${data.date}. Private predictions are not uploaded.`
        : 'Background monitor result was not in the expected format.';
    } catch (_) { status.textContent='Optional background monitor is not yet configured.'; }
  }
  function exportCSV(){
    const header=['target_date','generated_at','method','white_1','white_2','white_3','white_4','white_5','powerball','status','white_matches','powerball_match'];
    const rows=[header];
    for(const {set,score} of lastResults){
      rows.push([set.targetDrawDate,new Date(set.createdAt).toISOString(),set.generationMethod,
        ...set.main,set.special,score?'scored':'awaiting_official_result',score?.matched??'',score?.special??'']);
    }
    const blob=new Blob([rows.map(row=>row.map(csvSafe).join(',')).join('\r\n')],{type:'text/csv'});
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;
    a.download='weirdo-v8-prediction-comparisons-'+new Date().toISOString().slice(0,10)+'.csv';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  document.addEventListener('DOMContentLoaded',()=>{
    const dateField=$('prediction-date');
    if(!dateField)return;
    const next=nextDate();dateField.min=next;dateField.value=next;
    $('prediction-check')?.addEventListener('click',()=>{
      const sync=$('sync-history');if(sync)sync.click();
      $('prediction-sync-status').textContent='Requesting official results. They may not be published immediately after a drawing.';
      setTimeout(render,1500);
    });
    $('prediction-export')?.addEventListener('click',exportCSV);
    document.addEventListener('number-bank-ready',render);
    document.addEventListener('official-history-updated',render);
    document.addEventListener('prediction-records-updated',render);
    window.addEventListener('focus',render);
    setTimeout(render,1200);
    readPublicMonitor();
  });
  window.PredictionTracker={nextDate,isValidTarget,validHistoricalTarget,compare,render};
})();
