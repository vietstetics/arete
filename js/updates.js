// The build stamps Home and Settings with the same release. Edit these
// highlights for feature launches. Unchanged copy falls back to the areas
// updated since this account last opened the app on this device.
(() => {
  const release = document.currentScript.dataset.release;
  const reopen = document.getElementById('open-updates');
  const highlights = [
    ['reps', 'Try live velocity', 'Open Prototype 2 from Velocity or a workout. Watch the camera track your joints and count each completed rep.'],
    ['speed', 'See each rep as you lift', 'The ring shows estimated mean speed. Check travel in centimetres, lift time and speed loss below the camera.'],
    ['check', 'Choose what to measure', 'Track a body part, a plate or a moving weight. Prototype 2 is experimental. Its estimates stay out of personal predictions.'],
  ];
  const sections = {velocity:'Velocity tracking',train:'Training',nutrition:'Nutrition',health:'Health and recovery',progress:'Progress',app:'App and settings'};
  const icons = {
    reps:'M6 7v10M3 10v4M18 7v10M21 10v4M6 12h12',
    speed:'M3 15h3l4-10 4 14 3-8 2 4h2',
    bell:'M5 17h14l-1.6-3.2V10a5.4 5.4 0 0 0-10.8 0v3.8L5 17Zm5 3a3 3 0 0 0 4 0M12 3v1',
    check:'m5 12 4 4L19 6',
  };
  const notes = JSON.stringify(highlights);
  if (window.ARETE_DEMO || window.top!==window || !release || !window.HTMLDialogElement) return;

  function show(key, previous) {
    if (document.getElementById('arete-updates')) return;
    const changed = previous?.release===release ? previous.changed :
      previous?.notes===notes ? release.split(',').filter(part=>!previous.release.split(',').includes(part))
        .map(part=>part.split('.')[0]).filter(area=>sections[area]) : null;
    const summary = Array.isArray(changed) && changed.length;
    const rows = summary ? changed.map(area=>['check',sections[area]]) : highlights;
    const dialog = document.createElement('dialog');
    dialog.id='arete-updates';
    dialog.setAttribute('aria-labelledby','updates-title');
    dialog.innerHTML=`
      <header>
        <svg class="updates-art" viewBox="0 0 400 90" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 75H146Q162 75 169 57L176 41Q180 31 184 44L194 77Q197 86 201 72L218 13Q222 1 226 14L240 63Q244 75 255 75H400"/>
          <circle cx="222" cy="9" r="5"/>
        </svg>
        <h2 id="updates-title" tabindex="-1" autofocus>What’s new in Arete</h2>
        ${summary?'<p>Updated since your last visit</p>':''}
      </header>
      <ul></ul>
      <form method="dialog"><button type="submit">Got it</button></form>`;
    for(const [icon,title,detail] of rows){
      const item=document.createElement('li');
      item.innerHTML=`<span><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[icon]}"/></svg></span><div><strong></strong></div>`;
      item.querySelector('strong').textContent=title;
      if(detail){
        const body=document.createElement('p');
        body.textContent=detail;
        item.lastChild.append(body);
      }
      dialog.querySelector('ul').append(item);
    }
    const sync = event=>{
      if(event.key===key && read(key)?.release===release)dialog.close();
    };
    dialog.addEventListener('close',()=>{
      window.removeEventListener('storage',sync);
      dialog.remove();
    },{once:true});
    document.body.append(dialog);
    dialog.showModal();
    if(!reopen)window.addEventListener('storage',sync);
    // A visible screen counts as seen, including if the user closes the PWA.
    const value=JSON.stringify({release,notes,changed});
    try { localStorage.setItem(key,value); }
    catch { try { sessionStorage.setItem(key,value); } catch {} }
  }

  function read(key){
    for(const storage of ['sessionStorage','localStorage']){
      try {
        const entry=JSON.parse(window[storage].getItem(key));
        if(typeof entry?.release==='string')return entry;
      } catch {}
    }
  }

  async function start(){
    if (!await window.__areteAuthReady || Auth.needsOnboarding()) return;
    const session=await Auth.sessionAny();
    const owner=session?.user?.id || session?.email;
    if(!owner)return;
    const key='arete.updates.'+owner;
    if(reopen){
      reopen.hidden=false;
      reopen.onclick=()=>show(key,read(key));
      return;
    }
    if(!window.__areteStartup)await new Promise(done=>window.addEventListener('arete:startup-complete',done,{once:true}));
    const root=document.documentElement;
    if(root.classList.contains('splash-on'))await new Promise(done=>{
      const observer=new MutationObserver(()=>{
        if(root.classList.contains('splash-on'))return;
        observer.disconnect();
        done();
      });
      observer.observe(root,{attributes:true,attributeFilter:['class']});
    });
    if(document.hidden)await new Promise(done=>document.addEventListener('visibilitychange',done,{once:true}));
    if(document.hidden || document.querySelector('.startup-notice,dialog[open]') || localStorage.getItem('jarvis_active_workout'))return;
    const previous=read(key);
    if(previous?.release!==release)show(key,previous);
  }
  start().catch(()=>{}); // Optional UI must never block startup.
})();
