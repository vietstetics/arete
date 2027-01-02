import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cameraAngle, createTracker, pixels} from '../prototype2/tracker.js';
import {movementCurve} from '../prototype2/cycles.js';
import {profileForLift} from '../prototype2/profiles.js';
import {stackScale,weightMotion} from '../prototype2/load.js';

const near=(value,expected,tolerance=1e-6)=>{
  assert.ok(Number.isFinite(value) && Math.abs(value-expected)<=tolerance,
    `Expected ${expected} ± ${tolerance}, got ${value}`);
};

// Normalized image detections, with segment lengths in metres. Hip and
// shoulder travel down together. Solve the knee to keep both legs rigid.
function pose({drop=0,flex=0,stature=1.8,scale=320,width=720,height=960,shoulders=.04}={}){
  const image=Array(33).fill(null);
  const hip=.288*stature+drop,ankle=.779*stature;
  const thigh=.245*stature,shin=.246*stature,d=ankle-hip;
  const knee=(d*d+thigh*thigh-shin*shin)/(2*d);
  for(const side of [0,1]){
    const joint=(i,x,y)=>{
      image[i+side]={x:.4+scale*(x+side*shoulders)/width,y:.12+scale*y/height,visibility:side ? .91 : .98};
    };
    joint(11,0,drop);
    joint(13,0,drop+.186*stature);
    joint(15,.146*stature*Math.sin(flex),drop+stature*(.186+.146*Math.cos(flex)));
    joint(23,0,hip);
    joint(25,Math.sqrt(Math.max(0,thigh*thigh-knee*knee)),hip+knee);
    joint(27,0,ankle);
  }
  return {image,width,height};
}

function stream(lift,options={},fps=30,frame=drop=>pose({drop})){
  const tracker=createTracker({profile:profileForLift(lift),heightCm:180,...options});
  let index=0,last=0;
  function move(target,seconds){
    const n=Math.round(fps*seconds);
    for(let i=1;i<=n;i++) tracker.push({...frame(last+(target-last)*(i/n)),t:index++/fps});
    last=target;
  }
  return {tracker,move,skip:seconds=>{index+=Math.round(seconds*fps)}};
}

test('angles use camera pixels, with all 33 positions preserved across aspect ratios',()=>{
  for(const [width,height] of [[540,960],[960,540]]){
    const frame=pose({width,height,scale:235,flex:Math.PI/3});
    const pts=pixels(frame.image,width,height);
    assert.equal(pts.length,33);
    near(cameraAngle(pts[11],pts[13],pts[15]),120);
    assert.equal(cameraAngle(pts[11],pts[11],pts[15]),null);
    frame.image[15].visibility=.1;
    assert.equal(pixels(frame.image,width,height)[15],null);
  }
});

test('a first squat produces distance, speed and tempo live at different heights, zooms and frame rates',()=>{
  for(const [heightCm,scale,fps] of [[155,250,15],[180,320,30],[195,430,60]]){
    const {tracker,move}=stream('Bodyweight Squat',{heightCm},fps,
      drop=>pose({stature:heightCm/100,scale,drop}));
    move(0,.8);
    assert.equal(tracker.state.locked,true);
    near(tracker.state.scale,scale);
    move(.4,1);
    move(.4,.2); // A bottom pause belongs to neither phase.
    assert.equal(tracker.reps.length,0,'lowering alone is not a rep');
    move(0,.8);
    move(0,.4);
    assert.equal(tracker.reps.length,1);
    const [rep]=tracker.reps;
    near(rep.distance,.4);
    near(rep.seconds,.8);
    near(rep.eccentricSec,1);
    near(rep.speed,.5);
    near(tracker.state.scale,scale);
  }
});

test('height and matching body measurements determine the locked scale',()=>{
  const scan={method:'front-t-v1',heightCm:180,values:{
    upperArm:31,forearm:24,torso:51,thigh:41,shin:41,shoulders:39}};
  const take=options=>{
    const {tracker,move}=stream('Bodyweight Squat',options);
    move(0,.8);
    return tracker.state.scale;
  };
  near(take({heightCm:150}),320*180/150);
  near(take({heightCm:150,scan}),320*180/150);
  assert.ok(take({heightCm:180,scan})>320);
  for(const heightCm of [0,119,231,NaN]){
    assert.throws(()=>createTracker({heightCm,profile:profileForLift('Squat')}));
  }
});

test('curl angle determines phase while wrist arc determines travel',()=>{
  const {tracker,move}=stream('Dumbbell Curl',{},30,flex=>pose({flex}));
  move(0,.6);
  move(Math.PI/2,1);
  move(Math.PI/2,.4);
  near(tracker.state.angle,90);
  assert.equal(tracker.reps.length,1);
  const expected=.146*1.8*Math.PI/2;
  near(tracker.reps[0].distance,expected,.004);
  near(tracker.reps[0].speed,expected,.005);
});

test('a poor side view withholds a physical reading even if the movement is countable',()=>{
  const {tracker,move}=stream('Barbell Squat',{},30,drop=>pose({drop,shoulders:.4}));
  move(0,.6);
  move(.4,1);
  move(0,.8);
  move(0,.4);
  assert.equal(tracker.reps.length,1);
  assert.equal(tracker.reps[0].speed,null);
  assert.equal(tracker.reps[0].distance,null);
  assert.match(tracker.reps[0].why,/side/);
});

test('a calibrated moving marker measures the physical load independently of body motion',()=>{
  const {tracker,move}=stream('Barbell Deadlift',{equipment:true,pxPerM:400},30,
    lift=>({...pose(),marker:{ok:true,x:360,y:620-400*lift}}));
  move(0,.5);
  move(.5,.8);
  move(.5,.4);
  assert.equal(tracker.reps.length,1);
  near(tracker.reps[0].distance,.5);
  near(tracker.reps[0].speed,.625);
  move(0,1.2);
  move(0,.4);
  near(tracker.reps[0].eccentricSec,1.2);
});

test('duplicate, out-of-order and missing frames cannot complete a broken squat',()=>{
  const {tracker,move,skip}=stream('Barbell Squat');
  move(0,.5);
  move(.4,1);
  const n=tracker.state.frames;
  for(const t of [(n-1)/30,(n-2)/30,NaN])tracker.push({...pose(),t});
  assert.equal(tracker.state.frames,n);
  skip(.4);
  move(0,.8);
  move(0,.4);
  assert.equal(tracker.reps.length,0);
  move(.4,.8);
  move(0,.8);
  move(0,.4);
  assert.equal(tracker.reps.length,1,'the next uninterrupted rep is accepted');
});

test('movement curve ignores short repeats, stationary holds and partial returns',()=>{
  const curve=movementCurve({first:'up',minimum:.075,measure:()=>({})});
  let index=0,q=0;
  const go=(to,n)=>{
    const start=q;
    for(let i=1;i<=n;i++){
      q=start+(to-start)*(i/n);
      curve.sample({t:index++/30,q});
    }
  };
  go(0,15);go(.03,12);go(0,12);
  assert.equal(curve.reps.length,0);
  go(.4,24);go(.4,30);
  near(curve.reference,.4);
  go(.3,10);go(.4,10);go(.4,15);
  assert.equal(curve.reps.length,1);
  go(0,30);go(.4,24);go(.4,15);
  assert.deepEqual(curve.reps.map(r=>r.n),[1,2]);
  near(curve.reps[1].seconds,.8);
});

test('isometrics use visible time and unsupported movements do not invent speeds',()=>{
  const {tracker,move}=stream('Wall Sit');
  move(0,1);
  assert.ok(tracker.state.holdSeconds>.75);
  assert.equal(tracker.reps.length,0);
  assert.throws(()=>createTracker({profile:profileForLift('Finger Curl'),heightCm:180}));
});

test('scale acquisition retains the start of a rep already underway',()=>{
  const {tracker,move}=stream('Bodyweight Squat',{},15);
  move(0,1/15);
  move(.4,.8);
  move(0,.8);
  move(0,.4);
  assert.equal(tracker.reps.length,1);
  near(tracker.reps[0].speed,.5);
  near(tracker.reps[0].eccentricSec,.8);
  assert.equal(tracker.state.frames,31);
});

test('undo removes a rack movement and resets the reference when there are no reps left',()=>{
  const {tracker,move}=stream('Bodyweight Squat');
  move(0,.5);move(.4,1);move(0,1);move(0,.4);
  tracker.undo();
  assert.equal(tracker.reps.length,0);
  move(0,.3);move(.2,.8);move(0,.8);move(0,.4);
  assert.equal(tracker.reps.length,1);
  assert.equal(tracker.reps[0].n,1);
  near(tracker.reps[0].speed,.25);
});

test('gravity corrects camera roll while a steep view withholds speed',()=>{
  const roll=.45;
  for(const steep of [false,true]){
    const up=[Math.sin(roll),-Math.cos(roll),steep ? .6 : 0];
    const {tracker,move}=stream('Barbell Deadlift',{equipment:true,pxPerM:400,up},30,
      lift=>({...pose(),marker:{ok:true,x:300+400*lift*up[0],y:600+400*lift*up[1]}}));
    move(0,.6);move(.5,1);move(.5,.4);
    assert.equal(tracker.reps.length,1);
    if(steep)assert.equal(tracker.reps[0].speed,null);
    else near(tracker.reps[0].speed,.5);
  }
});

test('a single missed marker frame can recover, but a texture-only plate cannot supply speed',()=>{
  for(const countOnly of [false,true]){
    let frame=0;
    const {tracker,move}=stream('Barbell Deadlift',{equipment:true,pxPerM:400},30,
      lift=>({...pose(),marker:{ok:++frame!==26,countOnly,x:320,y:550-400*lift}}));
    move(0,.4);move(.5,1);move(.5,.4);
    assert.equal(tracker.reps.length,1);
    if(countOnly)assert.match(tracker.reps[0].why,/plate/);
    else near(tracker.reps[0].speed,.5);
  }
});

test('front pulldowns stay measurable when one wrist and both elbows disappear',()=>{
  const {tracker,move}=stream('Lat Pulldown',{},15,drop=>{
    const f=pose({shoulders:.4});
    f.image[13]=f.image[14]=null;
    f.image[15]=null;
    f.image[16].y=.18+drop*320/f.height;
    return f;
  });
  move(0,.8);move(.4,.8);move(.4,.5);
  assert.equal(tracker.state.angle,null);
  assert.equal(tracker.reps.length,1);
  near(tracker.reps[0].speed,.5);
});

test('wide and normal projections exclude handle setup and keep both shoulder press speeds',()=>{
  for(const scale of [320,160]){
    const {tracker,move}=stream('Shoulder Press',{},30,lift=>{
      const f=pose({scale,shoulders:.4});
      for(const p of f.image)if(p)p.y+=.12;
      f.image[13]=f.image[14]=null;
      for(const i of [15,16])f.image[i].y=f.image[11].y+(.22-lift)*scale/f.height;
      return f;
    });
    move(0,.6);move(.15,.3);move(.15,.5); // Bring the handles up and hold.
    assert.equal(tracker.reps.length,0);
    move(.55,.8);move(.55,.5);
    move(.15,.6);move(.15,.4);move(.55,1);move(.55,.4);
    assert.equal(tracker.reps.length,2);
    near(tracker.reps[0].distance,.4);
    near(tracker.reps[0].speed,.5);
    near(tracker.reps[1].speed,.4);
  }
});

test('weak pulldown wrists have the same alignment requirement at wide and normal scale',()=>{
  for(const scale of [320,160])for(const separation of [.04,.10]){
    const {tracker,move}=stream('Lat Pulldown',{},30,drop=>{
      const f=pose({scale,shoulders:.4});
      for(const i of [15,16]){
        f.image[i].y=.18+(drop+(i===15?-1:1)*separation/2)*scale/f.height;
        if(drop>0)f.image[i].visibility=.5;
      }
      return f;
    });
    move(0,.8);move(.4,.8);move(.4,.5);
    if(separation===.04){
      assert.equal(tracker.reps.length,1);
      near(tracker.reps[0].speed,.5);
    }else assert.equal(tracker.reps.length,0);
  }
});

test('a measured stack ruler sets the scale in the plane of the weight',()=>{
  near(stackScale({x:160,y:390},{x:160,y:290},40),250);
  assert.throws(()=>stackScale({x:160,y:390},{x:160,y:400},40));
  assert.throws(()=>stackScale({x:160,y:390},{x:260,y:290},40));
});

test('a measured selector keeps its travel and velocity as it shrinks between textured rails',()=>{
  const width=720,height=1280;
  for(const pxPerM of [500,250,125]){
    let y=800;
    const grab=(sx,sy,w,h,ow,oh)=>{
      const data=new Uint8Array(ow*oh);
      for(let j=0;j<oh;j++)for(let i=0;i<ow;i++){
        const x=sx+(i+.5)*w/ow-.5,z=sy+(j+.5)*h/oh-.5;
        data[j*ow+i]=Math.abs(x-350)<.022*pxPerM
          ? (Math.abs(z-y)<.014*pxPerM?195:50)
          : 120+70*Math.cos(z*.52)*Math.sin(x*.44);
      }
      return {data,w:ow,h:oh};
    };
    const target=weightMotion(width,height,{x:350,y},grab,pxPerM);
    const tracker=createTracker({heightCm:167,profile:profileForLift('Machine Chest Press'),pxPerM,equipment:true});
    for(let i=0;i<=65;i++){
      y=800-pxPerM*.36*Math.max(0,Math.min(20,i-10))/30;
      const marker=target.sample(i/30);
      if(marker)tracker.push({marker,t:marker.t,width,height});
    }
    assert.equal(tracker.reps.length,1);
    near(tracker.reps[0].distance,.24,.01);
    near(tracker.reps[0].speed,.36,.01);
  }
});

test('stack tracking stays on its rail and keeps capture timestamps through delayed confirmation',()=>{
  const width=360,height=640;
  let y=400;
  function grab(sx,sy,w,h){
    const data=new Uint8Array(w*h).fill(30);
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const dy=sy+j-y,dx=sx+i-175;
      if(Math.abs(dy)<=3 && Math.abs(dx)<=4)data[j*w+i]=210;
    }
    return {data,w,h};
  }
  const target=weightMotion(width,height,{x:175,y},grab);
  const tracker=createTracker({heightCm:170,profile:profileForLift('Machine Chest Press'),pxPerM:250,equipment:true});
  for(let i=0;i<=65;i++){
    y=400-3*Math.max(0,Math.min(20,i-10));
    const marker=target.sample(i/30);
    if(!marker)continue;
    near(marker.t,(i-3)/30);
    tracker.push({marker,t:marker.t,width,height});
  }
  assert.equal(tracker.reps.length,1);
  near(tracker.reps[0].distance,.24);
  near(tracker.reps[0].speed,.36);
});
