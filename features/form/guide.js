(() => {
  const key=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
  const catalog=window.formCatalog, map=new Map(catalog.map(e=>[key(e.name),e]));
  for(const [alias,name] of Object.entries({
    'Bench Press':'Barbell Bench Press','Incline Bench':'Barbell Incline Bench Press',
    'Back Squat':'Barbell Squat','Squat':'Barbell Squat','Deadlift':'Barbell Deadlift',
    'Chest Press':'Machine Chest Press','Flat Machine Chest Press':'Machine Chest Press',
    'Incline Machine Press':'Incline Machine Chest Press','Dumbbell Fly':'Dumbbell Chest Fly',
    'Pec Deck':'Machine Pec Fly','Cable Fly':'Cable Pec Fly','Overhead Press':'Barbell Overhead Press',
    'Lateral Raise':'Dumbbell Lateral Raise','Front Raise':'Dumbbell Front Raise',
    'Rear Delt Fly':'Dumbbell Rear Delt Fly','Pull-Up':'Pull Ups','Barbell Row':'Barbell Bent Over Row',
    'Seated Cable Row':'Machine Seated Cable Row','Cable Row':'Machine Seated Cable Row',
    'Hammer Curl':'Dumbbell Hammer Curl','Bicep Curl':'Dumbbell Curl','Biceps Curl':'Dumbbell Curl',
    'Hip Thrust':'Barbell Hip Thrust','Hip Adduction Machine':'Machine Hip Adduction',
    'Hip Abduction Machine':'Machine Hip Abduction','Hip Adduction':'Machine Hip Adduction',
    'Hip Abduction':'Machine Hip Abduction','Leg Extension':'Machine Leg Extension',
    'Leg Press':'Machine Leg Press','Hack Squat':'Machine Hack Squat',
    'Prone Leg Curl':'Lying Leg Curl','T-Bar Row':'Chest-Supported T-Bar Row',
    'Triceps Pushdown':'Cable Bar Pushdown','Tricep Pushdown':'Cable Bar Pushdown',
    'Rope Pushdown':'Cable Rope Pushdown','Dip':'Parallel Bar Dips','Dips':'Parallel Bar Dips',
    'Romanian Deadlift':'Barbell Romanian Deadlift','Shrug':'Barbell Shrug',
    'Standing Calf Raise':'Standing Calf Raise (Machine)'
  })) if(!map.has(key(alias))&&map.has(key(name))) map.set(key(alias),map.get(key(name)));
  const find=name=>map.get(key(name||''));
  const muscle=m=>({quads:'quadriceps',calves:'gastrocnemius',core:'rectus_abdominis',
    abductors:'glute_medius',lower_back:'erector_spinae',tibialis:'tibialis_anterior'})[m]||m;
  for(const e of catalog) {
    const groups=e.muscles.map(m=>muscle(m.name.toLowerCase().replaceAll(' ','_')));
    e.primary=groups.slice(0,1);
    e.secondary=groups.slice(1);
  }
  window.FormGuide={find,names:catalog.map(e=>e.name)};
  window.FormGuide.track=async (name,exerciseId)=>{
    const target=window.workoutTrackerFor?.(name,exerciseId);
    if(target?.launch)return target.launch();
    try { (await import('./live.js')).showTracker(find(name),target?.save); }
    catch { (window.toast||window.alert)('Unable to open body tracking. Check your connection.'); }
  };
  const byId=new Map(catalog.map(e=>[e.id,e]));
  let dialog;
  class Demo extends HTMLElement {
    connectedCallback(){
      const entry=byId.get(this.dataset.id);
      if(!entry)return;
      this.innerHTML='<div class="fg-stage"><canvas aria-label="3D movement. Drag to rotate and pinch to zoom."></canvas><span role="status">Loading movement…</span></div>'+
        '<div class="fg-controls"><button data-play>Pause</button><button data-slow>1×</button><button data-body>Male</button><button data-open>Expand</button></div>'+
        '<div class="fg-info"></div>';
      const el=s=>this.querySelector(s),status=el('[role=status]');
      let sex='male',play=!matchMedia('(prefers-reduced-motion: reduce)').matches;
      const large=this.closest('dialog');
      if(large) el('[data-open]').remove();
      else el('[data-open]').onclick=()=>preview(entry.name);
      const sync=()=>{
        el('[data-play]').textContent=play?'Pause':'Play';
        if(!this.player)return;
        if(play&&!document.hidden&&this.visible&&(!dialog?.open||large)) this.player.play();
        else this.player.pause();
      };
      this.sync=sync;
      this.observer=new IntersectionObserver(([v])=>{this.visible=v.isIntersecting;sync()});
      this.observer.observe(this);
      document.addEventListener('visibilitychange',sync);
      el('[data-play]').onclick=()=>{play=!play;sync()};
      el('[data-slow]').onclick=e=>{
        if(!this.player)return;
        this.player.speed=this.player.speed===1 ? .5 : 1;
        e.target.textContent=this.player.speed+'×';
      };
      el('[data-body]').onclick=e=>{
        sex=sex==='male'?'female':'male';
        e.target.textContent=sex==='male'?'Male':'Female';
        load();
      };
      const load=async()=>{
        const token=this.token=Symbol();
        status.hidden=false;
        status.textContent='Loading movement…';
        el('.fg-info').textContent='';
        const canvas=el('canvas');
        canvas.style.visibility='hidden';
        try {
          const {ExercisePlayer}=await import('./player.js');
          if(token!==this.token)return;
          this.player??=new ExercisePlayer(canvas,{data:'features/form/data',accent:0x32d779,background:0x161d1a});
          sync();
          if(!await this.player.load(entry.id,sex,entry.muscles.map(m=>m.share))||token!==this.token)return;
          canvas.style.visibility='';
          status.hidden=true;
          const [point,speed]=entry[sex];
          const part=point.replace(/\d?[LR]$/,'').replace('grip','hand').replace('fore','forearm').replace('upper','upper arm');
          el('.fg-info').textContent='Demo · '+part+' · '+speed.toFixed(2)+' m/s average at 1×';
          sync();
        } catch {
          if(token!==this.token)return;
          status.textContent='3D view unavailable. Check WebGL and your connection. ';
          const retry=document.createElement('button');
          retry.textContent='Retry'; retry.onclick=load; status.append(retry);
        }
      };
      load();
    }
    disconnectedCallback(){
      this.token=null;
      this.observer?.disconnect();
      document.removeEventListener('visibilitychange',this.sync);
      this.player?.dispose();
      this.player=null;
    }
  }
  customElements.define('form-demo',Demo);
  function refresh(){document.querySelectorAll('form-demo').forEach(v=>v.sync?.())}
  function preview(name,confirm,label){
    const entry=find(name);
    if(!entry)return;
    if(!dialog){
      dialog=document.createElement('dialog');
      dialog.className='fg-dialog';
      document.body.append(dialog);
      dialog.onclose=()=>{dialog.replaceChildren();refresh()};
    }
    dialog.innerHTML='<header><strong></strong><button aria-label="Close preview">×</button></header>'+
      '<form-demo data-id="'+entry.id+'"></form-demo><p>Drag to rotate · Pinch to zoom</p>'+
      '<p>Average over the full animation, including the return. This is not your lift speed.</p>'+
      '<div class="fg-controls"><button data-track>Track body motion</button></div><button class="fg-confirm"></button>';
    const track=dialog.querySelector('[data-track]');
    if(window.workoutTrackerFor?.(name)?.launch)track.textContent='Track live set';
    track.onclick=()=>{dialog.close();FormGuide.track(name)};
    dialog.querySelector('strong').textContent=entry.name;
    dialog.querySelector('header button').onclick=()=>dialog.close();
    const action=dialog.querySelector('.fg-confirm');
    action.hidden=!confirm;
    action.textContent=label||'Add exercise';
    action.onclick=()=>{dialog.close();confirm?.()};
    dialog.showModal();refresh();
  }
  window.FormGuide.preview=preview;
  document.addEventListener('click',e=>{
    const row=e.target.closest('.exli-row,.cat-ex-row');
    if(!row||e.target.closest('svg,.cat-cb,.fg-quick'))return;
    const name=row.querySelector('.nm,.cat-ex-name')?.textContent;
    if(!find(name))return;
    e.stopPropagation();
    const program=row.classList.contains('cat-ex-row');
    preview(name,()=>row.onclick(),program?
      (row.classList.contains('selected')?'Deselect exercise':'Select exercise'):'Add exercise');
  },true);
})();
