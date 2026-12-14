(function(){
"use strict";
/* ================= 定数 ================= */
var W=720,H=960;
var THROW={x:360,y:852};
var PIN_R=27, MOL_R=21;
var DECEL_MOL=240, DECEL_STAND=640, DECEL_FALL=405;
var TOPPLE_SPEED=165, TOPPLE_IMPACT=300;
var FORMATION=[
  {n:1,x:328,y:374},{n:2,x:392,y:374},
  {n:3,x:296,y:316},{n:10,x:360,y:316},{n:4,x:424,y:316},
  {n:5,x:264,y:258},{n:11,x:328,y:258},{n:12,x:392,y:258},{n:6,x:456,y:258},
  {n:7,x:296,y:200},{n:9,x:360,y:200},{n:8,x:424,y:200}
];
var PLAYER_COLORS=["#3e7d32","#c0452f"];

/* ================= 状態 ================= */
var canvas=document.getElementById("game");
var ctx=canvas.getContext("2d");
var stage=document.getElementById("stage");
var pins=[], particles=[];
var molkky={x:THROW.x,y:THROW.y,vx:0,vy:0,r:MOL_R,m:2.6,kind:"molkky",active:false,visible:true,rot:-Math.PI/2,rotV:0,alpha:1};
var players=[], turn=0, phase="setup"; /* setup|aim|cpuwait|rolling|banner|standup|over */
var mode="cpu", difficulty="normal";
var aim={angle:-Math.PI/2,power:0.45,dragging:false,sx:0,sy:0,show:false};
var throwClock=0, standupT=0, standupFrom=[], gameToken=0;
var soundOn=true, audioCtx=null, lastClack=0;
var viewScale=1;

var el={
  scoreboard:document.getElementById("scoreboard"),
  helper:document.getElementById("helper"),
  toast:document.getElementById("toast"),
  setup:document.getElementById("setupOverlay"),
  over:document.getElementById("overOverlay"),
  overTitle:document.getElementById("overTitle"),
  overSub:document.getElementById("overSub"),
  powerFill:document.getElementById("powerFill"),
  powerNum:document.getElementById("powerNum"),
  log:document.getElementById("log")
};

/* ================= 音 ================= */
function ensureAudio(){
  if(!soundOn) return;
  if(!audioCtx){
    var AC=window.AudioContext||window.webkitAudioContext;
    if(AC) audioCtx=new AC();
  }
  if(audioCtx && audioCtx.state==="suspended") audioCtx.resume();
}
function clack(intensity){
  if(!soundOn||!audioCtx) return;
  var now=performance.now();
  if(now-lastClack<35) return;
  lastClack=now;
  var t=audioCtx.currentTime;
  var vol=Math.min(0.5,0.08+intensity*0.5);
  /* 木の打撃音：短いノイズ＋低い共鳴 */
  var dur=0.07;
  var buf=audioCtx.createBuffer(1,audioCtx.sampleRate*dur,audioCtx.sampleRate);
  var data=buf.getChannelData(0);
  for(var i=0;i<data.length;i++) data[i]=(Math.random()*2-1)*Math.pow(1-i/data.length,2.2);
  var src=audioCtx.createBufferSource(); src.buffer=buf;
  var bp=audioCtx.createBiquadFilter(); bp.type="bandpass";
  bp.frequency.value=1500+Math.random()*700; bp.Q.value=1.1;
  var g=audioCtx.createGain(); g.gain.setValueAtTime(vol,t);
  g.gain.exponentialRampToValueAtTime(0.001,t+dur);
  src.connect(bp); bp.connect(g); g.connect(audioCtx.destination); src.start(t);
  var osc=audioCtx.createOscillator(); osc.type="triangle";
  osc.frequency.setValueAtTime(210,t);
  osc.frequency.exponentialRampToValueAtTime(95,t+0.09);
  var og=audioCtx.createGain(); og.gain.setValueAtTime(vol*0.55,t);
  og.gain.exponentialRampToValueAtTime(0.001,t+0.1);
  osc.connect(og); og.connect(audioCtx.destination); osc.start(t); osc.stop(t+0.11);
}
function tone(freq,delay,dur,vol){
  if(!soundOn||!audioCtx) return;
  var t=audioCtx.currentTime+delay;
  var osc=audioCtx.createOscillator(); osc.type="sine"; osc.frequency.value=freq;
  var g=audioCtx.createGain();
  g.gain.setValueAtTime(0.0001,t);
  g.gain.exponentialRampToValueAtTime(vol||0.16,t+0.02);
  g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
  osc.connect(g); g.connect(audioCtx.destination);
  osc.start(t); osc.stop(t+dur+0.05);
}
function jingle(kind){
  if(kind==="win"){ tone(659,0,.35); tone(784,.13,.35); tone(1047,.26,.6,.2); }
  else if(kind==="score"){ tone(784,0,.22,.13); tone(988,.1,.3,.13); }
  else if(kind==="bust"){ tone(392,0,.3,.14); tone(311,.16,.45,.14); }
  else if(kind==="miss"){ tone(262,0,.35,.1); }
}

/* ================= フィールド描画（事前レンダ） ================= */
var fieldCanvas=document.createElement("canvas");
fieldCanvas.width=W*2; fieldCanvas.height=H*2;
function paintField(){
  var c=fieldCanvas.getContext("2d");
  c.setTransform(2,0,0,2,0,0);
  var band=80,i;
  for(i=0;i<H/band;i++){
    c.fillStyle=i%2? "#549846":"#5da34c";
    c.fillRect(0,i*band,W,band);
  }
  /* 芝の斑点 */
  for(i=0;i<2600;i++){
    var x=Math.random()*W,y=Math.random()*H;
    c.fillStyle=Math.random()<0.5?"rgba(30,80,25,0.13)":"rgba(190,230,150,0.10)";
    c.fillRect(x,y,2.4,5);
  }
  /* 中央のサークル */
  c.strokeStyle="rgba(255,255,255,0.20)"; c.lineWidth=4;
  c.beginPath(); c.arc(360,288,168,0,Math.PI*2); c.stroke();
  c.fillStyle="rgba(255,255,255,0.20)";
  c.beginPath(); c.arc(360,288,6,0,Math.PI*2); c.fill();
  /* 境界線 */
  c.strokeStyle="rgba(255,255,255,0.28)"; c.lineWidth=3;
  c.strokeRect(18,18,W-36,H-36);
  /* 投球エリア（砂地） */
  c.fillStyle="#e6d2a2";
  c.fillRect(18,798,W-36,H-798-18);
  for(i=0;i<900;i++){
    var sx=18+Math.random()*(W-36), sy=798+Math.random()*(H-798-18);
    c.fillStyle=Math.random()<0.5?"rgba(160,125,70,0.18)":"rgba(255,246,220,0.25)";
    c.fillRect(sx,sy,2.6,2.6);
  }
  /* 投球ラインの板 */
  c.fillStyle="#8a5a2e"; c.fillRect(18,788,W-36,12);
  c.fillStyle="rgba(255,255,255,0.14)"; c.fillRect(18,788,W-36,3);
  c.fillStyle="rgba(90,58,20,0.75)";
  c.font="900 21px 'Zen Maru Gothic',sans-serif";
  c.textAlign="center";
  c.fillText("ここから投げる",360,936);
}
paintField();

/* ================= ゲーム初期化 ================= */
function resetPins(){
  pins=FORMATION.map(function(f){
    return {n:f.n,x:f.x,y:f.y,vx:0,vy:0,r:PIN_R,m:1,kind:"pin",
            standing:true,angle:0,wobble:0,fallenThisThrow:false};
  });
}
function resetMolkky(){
  molkky.x=THROW.x; molkky.y=THROW.y; molkky.vx=0; molkky.vy=0;
  molkky.active=false; molkky.visible=true; molkky.alpha=1;
  molkky.rot=-Math.PI/2; molkky.rotV=0;
}
function startGame(){
  gameToken++;
  var name1=(document.getElementById("name1").value||"あなた").trim()||"あなた";
  var name2=(document.getElementById("name2").value||"あいて").trim()||"あいて";
  if(mode==="solo"){
    players=[{name:name1,score:0,misses:0,out:false,isCPU:false,throws:0}];
  }else if(mode==="cpu"){
    var diffLabel={easy:"よわい",normal:"ふつう",hard:"つよい"}[difficulty];
    players=[
      {name:name1,score:0,misses:0,out:false,isCPU:false,throws:0},
      {name:"CPU（"+diffLabel+"）",score:0,misses:0,out:false,isCPU:true,throws:0}
    ];
  }else{
    players=[
      {name:name1,score:0,misses:0,out:false,isCPU:false,throws:0},
      {name:name2,score:0,misses:0,out:false,isCPU:false,throws:0}
    ];
  }
  turn=0;
  clearTimeout(toastTimer); el.toast.classList.remove("show");
  saveSettings();
  resetPins(); resetMolkky(); particles=[];
  el.log.innerHTML="";
  addLog(null,"ゲームスタート！ちょうど50点を目指そう。");
  el.setup.hidden=true; el.over.hidden=true;
  renderScoreboard();
  beginTurn();
}
function current(){ return players[turn]; }

function beginTurn(){
  resetMolkky();
  aim.angle=-Math.PI/2; aim.power=0.45; aim.show=false; aim.dragging=false;
  setPowerUI(0);
  renderScoreboard(); updateHelper();
  if(current().isCPU){
    phase="cpuwait";
    var token=gameToken;
    setTimeout(function(){
      if(token!==gameToken||phase!=="cpuwait") return;
      cpuAimAndThrow(token);
    },850);
  }else{
    phase="aim";
  }
}

function updateHelper(){
  if(!players.length){ el.helper.textContent="モードを選んでスタート！"; return; }
  var p=current(), remain=50-p.score;
  var html="<span><b>"+escapeHtml(p.name)+"</b>の番。あと<b>"+remain+"点</b>";
  if(remain===1) html+="。1番を1本だけ倒せば勝ち！";
  else if(remain<=12) html+="。"+remain+"番を1本だけ倒すか、"+remain+"本倒せば勝ち！";
  else if(remain<=24) html+="。大きな番号を狙うか、本数で刻もう。";
  else html+="。まずはピンの集まりを狙おう。";
  if(p.misses===2) html+=" <b>あと1回ミスで失格！</b>";
  html+="</span>";
  el.helper.innerHTML=html;
}
function escapeHtml(s){
  return s.replace(/[&<>"']/g,function(ch){
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch];
  });
}

function renderScoreboard(){
  var sb=el.scoreboard;
  sb.className="scoreboard"+(players.length===1?" solo":"");
  sb.innerHTML="";
  players.forEach(function(p,i){
    var card=document.createElement("div");
    card.className="pcard"+(i===turn&&phase!=="over"&&phase!=="setup"?" turn":"")+(p.out?" out":"");
    var dots="";
    for(var d=0;d<3;d++) dots+='<i class="'+(d<p.misses?"on":"")+'"></i>';
    var remain=50-p.score;
    card.innerHTML=
      '<div class="pname"><span style="color:'+PLAYER_COLORS[i]+'">●</span>'+escapeHtml(p.name)+
      '<span class="turntag">投げる番</span><span class="outtag">失格</span></div>'+
      '<div class="pscore"><b>'+p.score+'</b><span>/ 50点</span></div>'+
      '<div class="pmeta"><span class="remain">あと'+remain+'点</span>'+
      '<span class="missdots" title="連続ミス">'+dots+'</span>'+
      '<span>'+p.throws+'投</span></div>';
    sb.appendChild(card);
  });
}
function addLog(playerIdx,text){
  var empty=el.log.querySelector(".empty");
  if(empty) empty.remove();
  var li=document.createElement("li");
  var dot=document.createElement("span");
  dot.className="dot";
  dot.style.background=playerIdx===null?"#b9c7a6":PLAYER_COLORS[playerIdx];
  var span=document.createElement("span");
  span.textContent=text;
  li.appendChild(dot); li.appendChild(span);
  el.log.insertBefore(li,el.log.firstChild);
  while(el.log.children.length>40) el.log.removeChild(el.log.lastChild);
}
var toastTimer=null;
function showToast(main,sub){
  el.toast.innerHTML=escapeHtml(main)+(sub?'<span class="sub">'+escapeHtml(sub)+"</span>":"");
  el.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer=setTimeout(function(){ el.toast.classList.remove("show"); },1900);
}
function setPowerUI(p){
  var pct=Math.round(p*100);
  el.powerFill.style.width=pct+"%";
  el.powerNum.textContent=pct+"%";
}

/* ================= 投げる ================= */
function throwMolkky(angle,speed){
  ensureAudio();
  pins.forEach(function(pin){ pin.fallenThisThrow=false; });
  molkky.x=THROW.x; molkky.y=THROW.y;
  molkky.vx=Math.cos(angle)*speed;
  molkky.vy=Math.sin(angle)*speed;
  molkky.active=true; molkky.visible=true; molkky.alpha=1;
  molkky.rot=angle; molkky.rotV=(Math.random()<0.5?-1:1)*(2.2+speed/420);
  current().throws++;
  throwClock=0; accumulator=0;
  phase="rolling";
  aim.show=false; aim.dragging=false;
  renderScoreboard();
}
function powerToSpeed(p){ return 300+p*880; }

/* ================= CPU ================= */
function gauss(){
  var u=0,v=0;
  while(u===0)u=Math.random();
  while(v===0)v=Math.random();
  return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);
}
function cpuAimAndThrow(token){
  var p=current(), remain=50-p.score;
  var standing=pins.filter(function(pin){return pin.standing;});
  var target=null, arrival=520;
  var exact=standing.filter(function(pin){return pin.n===remain;})[0];
  if(remain<=12&&exact){
    target=exact; arrival=300;
  }else if(remain<12){
    /* 小さい本数を狙う：周りにピンの多い場所へ弱めに */
    target=densestPin(standing); arrival=380;
  }else if(remain<=20){
    /* 大きい番号を1本狙い（残り以下で最大） */
    var cands=standing.filter(function(pin){return pin.n<=remain;})
      .sort(function(a,b){return b.n-a.n;});
    target=cands[0]||densestPin(standing); arrival=340;
  }else{
    target=densestPin(standing); arrival=560;
  }
  /* 狙い点：単独狙いのときは隣のピンから少し離す */
  var tx=target.x, ty=target.y;
  if(arrival<=340){
    var nearest=null,nd=1e9;
    standing.forEach(function(pin){
      if(pin===target)return;
      var d=Math.hypot(pin.x-target.x,pin.y-target.y);
      if(d<nd){nd=d;nearest=pin;}
    });
    if(nearest&&nd<120){
      var dx=target.x-nearest.x, dy=target.y-nearest.y, len=Math.hypot(dx,dy)||1;
      tx+=dx/len*13; ty+=dy/len*13;
    }
  }
  var dist=Math.hypot(tx-THROW.x,ty-THROW.y);
  var angle=Math.atan2(ty-THROW.y,tx-THROW.x);
  var speed=Math.sqrt(arrival*arrival+2*DECEL_MOL*dist);
  var err={easy:{a:4.6,p:0.095},normal:{a:2.7,p:0.06},hard:{a:1.45,p:0.036}}[difficulty];
  angle+=gauss()*err.a*Math.PI/180;
  speed*=1+gauss()*err.p;
  /* 狙いを表示してから投げる */
  aim.angle=angle;
  aim.power=Math.max(0,Math.min(1,(speed-300)/880));
  aim.show=true;
  setPowerUI(aim.power);
  setTimeout(function(){
    if(token!==gameToken||phase!=="cpuwait") return;
    throwMolkky(angle,speed);
  },720);
}
function densestPin(standing){
  var best=standing[0],bestScore=-1;
  standing.forEach(function(pin){
    var s=0;
    standing.forEach(function(o){
      if(o===pin)return;
      var d=Math.hypot(o.x-pin.x,o.y-pin.y);
      if(d<150)s+=150-d;
    });
    if(s>bestScore){bestScore=s;best=pin;}
  });
  return best;
}

/* ================= 物理 ================= */
function topple(pin){
  if(!pin.standing)return;
  pin.standing=false;
  pin.fallenThisThrow=true;
  var sp=Math.hypot(pin.vx,pin.vy);
  if(sp>1) pin.angle=Math.atan2(pin.vy,pin.vx);
  spawnDust(pin.x,pin.y,7);
}
function spawnDust(x,y,count){
  for(var i=0;i<count;i++){
    var a=Math.random()*Math.PI*2, s=24+Math.random()*70;
    particles.push({x:x,y:y,vx:Math.cos(a)*s,vy:Math.sin(a)*s-16,life:0.55+Math.random()*0.3,max:0.85,r:4+Math.random()*7});
  }
}
function collide(a,b){
  var dx=b.x-a.x, dy=b.y-a.y;
  var min=a.r+b.r;
  var d2=dx*dx+dy*dy;
  if(d2>=min*min||d2===0)return;
  var d=Math.sqrt(d2), nx=dx/d, ny=dy/d;
  var rvx=b.vx-a.vx, rvy=b.vy-a.vy;
  var vn=rvx*nx+rvy*ny;
  var invA=1/a.m, invB=1/b.m, invSum=invA+invB;
  /* 位置のめり込み解消 */
  var overlap=min-d;
  a.x-=nx*overlap*(invA/invSum); a.y-=ny*overlap*(invA/invSum);
  b.x+=nx*overlap*(invB/invSum); b.y+=ny*overlap*(invB/invSum);
  if(vn>=0)return;
  var e=(a.kind==="molkky"||b.kind==="molkky")?0.48:0.47;
  var j=-(1+e)*vn/invSum;
  a.vx-=j*nx*invA; a.vy-=j*ny*invA;
  b.vx+=j*nx*invB; b.vy+=j*ny*invB;
  /* 接線方向の摩擦 */
  var tx=-ny, ty=nx;
  var vt=rvx*tx+rvy*ty;
  var jt=-vt*0.14/invSum;
  a.vx-=jt*tx*invA; a.vy-=jt*ty*invA;
  b.vx+=jt*tx*invB; b.vy+=jt*ty*invB;
  var impact=-vn;
  if(impact>45) clack(Math.min(1,impact/620));
  if(impact>330&&(a.kind==="molkky"||b.kind==="molkky")){
    spawnDust((a.x+b.x)/2,(a.y+b.y)/2,4);
  }
  [a,b].forEach(function(body){
    if(body.kind==="pin"&&body.standing){
      if(impact>TOPPLE_IMPACT) topple(body);
      else if(impact>55) body.wobble=Math.max(body.wobble,Math.min(1,impact/300));
    }
  });
}
function applyFriction(body,decel,h){
  var sp=Math.hypot(body.vx,body.vy);
  if(sp===0)return;
  var ns=Math.max(0,sp-decel*h);
  body.vx*=ns/sp; body.vy*=ns/sp;
}
function stepPhysics(h){
  var bodies=pins.slice();
  if(molkky.active) bodies.push(molkky);
  bodies.forEach(function(b){
    var decel=b.kind==="molkky"?DECEL_MOL:(b.standing?DECEL_STAND:DECEL_FALL);
    applyFriction(b,decel,h);
    b.x+=b.vx*h; b.y+=b.vy*h;
    /* 壁 */
    var left=18+b.r, right=W-18-b.r, top=18+b.r;
    if(b.x<left){b.x=left;b.vx=Math.abs(b.vx)*0.45;}
    if(b.x>right){b.x=right;b.vx=-Math.abs(b.vx)*0.45;}
    if(b.y<top){b.y=top;b.vy=Math.abs(b.vy)*0.45;}
    if(b.kind==="pin"){
      var bottom=H-18-b.r;
      if(b.y>bottom){b.y=bottom;b.vy=-Math.abs(b.vy)*0.45;}
    }
  });
  for(var i=0;i<bodies.length;i++){
    for(var j=i+1;j<bodies.length;j++) collide(bodies[i],bodies[j]);
  }
  pins.forEach(function(pin){
    if(pin.standing&&Math.hypot(pin.vx,pin.vy)>TOPPLE_SPEED) topple(pin);
  });
  if(molkky.active){
    molkky.rot+=molkky.rotV*h;
    var ms=Math.hypot(molkky.vx,molkky.vy);
    molkky.rotV*=Math.max(0,1-h*1.4);
    if(molkky.y>H+90||molkky.x<-90||molkky.x>W+90){
      molkky.active=false; molkky.visible=false; molkky.vx=molkky.vy=0;
    }else if(ms<6){
      molkky.vx=molkky.vy=0;
    }
  }
}
function allStopped(){
  if(molkky.active&&Math.hypot(molkky.vx,molkky.vy)>10)return false;
  for(var i=0;i<pins.length;i++){
    if(Math.hypot(pins[i].vx,pins[i].vy)>10)return false;
  }
  return true;
}

/* ================= 得点処理 ================= */
function endThrow(){
  phase="banner";
  var p=current();
  var fallen=pins.filter(function(pin){return pin.fallenThisThrow;});
  var pts=0, detail="";
  if(fallen.length===1){ pts=fallen[0].n; detail=fallen[0].n+"番を倒した"; }
  else if(fallen.length>1){ pts=fallen.length; detail=fallen.length+"本倒した"; }
  var token=gameToken;
  var gameOver=null;

  if(pts===0){
    p.misses++;
    showToast("ミス…",p.name+"は"+p.misses+"回連続ミス");
    addLog(turn,p.name+"：ミス（連続"+p.misses+"回）合計"+p.score+"点");
    jingle("miss");
    if(p.misses>=3){
      p.out=true;
      if(mode==="solo"){
        gameOver={title:"失格…",sub:"3回連続ミスでゲーム終了。"+p.throws+"投で"+p.score+"点だったよ。もう一回挑戦してみよう。"};
      }else{
        var winner=players[1-turn];
        gameOver={title:winner.name+"の勝ち！",
          sub:p.name+"が3回連続ミスで失格。"+winner.name+"は"+winner.score+"点、"+winner.throws+"投での勝利だよ。"};
      }
    }
  }else{
    p.misses=0;
    p.score+=pts;
    if(p.score===50){
      showToast("ちょうど50点！",p.name+"の勝利");
      addLog(turn,p.name+"："+detail+" +"+pts+"点 → 50点ちょうど！");
      jingle("win");
      gameOver={title:p.name+"の勝ち！",
        sub:mode==="solo"
          ? p.throws+"投で50点ちょうどに到達。お見事！"
          : p.throws+"投で50点ちょうど。"+players[1-turn].name+"は"+players[1-turn].score+"点だったよ。"};
    }else if(p.score>50){
      p.score=25;
      showToast("50点オーバー！","25点に戻ります");
      addLog(turn,p.name+"："+detail+" +"+pts+"点 → オーバーで25点に戻った");
      jingle("bust");
    }else{
      showToast("+"+pts+"点！",detail);
      addLog(turn,p.name+"："+detail+" +"+pts+"点 → 合計"+p.score+"点");
      jingle("score");
    }
  }
  renderScoreboard(); updateHelper();

  setTimeout(function(){
    if(token!==gameToken)return;
    if(gameOver){ finishGame(gameOver); return; }
    startStandup(token);
  },1150);
}
function finishGame(result){
  phase="over";
  el.overTitle.textContent=result.title;
  el.overSub.textContent=result.sub;
  el.over.hidden=false;
  document.getElementById("rematchBtn").focus({preventScroll:true});
  renderScoreboard();
  el.helper.innerHTML="<span>ゲーム終了。おつかれさま！</span>";
  setPowerUI(0);
}

/* 倒れたピンをその場に立て直す */
function startStandup(token){
  phase="standup";
  standupT=0;
  standupFrom=pins.map(function(pin){return {x:pin.x,y:pin.y,angle:pin.angle,wasFallen:!pin.standing};});
  /* 立て直し位置：フィールド内に収め、重なりをほぐす */
  var targets=pins.map(function(pin){
    return {
      x:Math.max(46,Math.min(W-46,pin.x)),
      y:Math.max(46,Math.min(742,pin.y))
    };
  });
  for(var iter=0;iter<60;iter++){
    for(var i=0;i<pins.length;i++){
      for(var j=0;j<pins.length;j++){
        if(i===j)continue;
        var dx=targets[i].x-targets[j].x, dy=targets[i].y-targets[j].y;
        var d=Math.hypot(dx,dy), min=60;
        if(d<min){
          if(d<0.01){dx=Math.random()-0.5;dy=Math.random()-0.5;d=Math.hypot(dx,dy);}
          var push=(min-d);
          var movableI=!pins[i].standing, movableJ=!pins[j].standing;
          if(movableI&&movableJ){ targets[i].x+=dx/d*push/2; targets[i].y+=dy/d*push/2; }
          else if(movableI){ targets[i].x+=dx/d*push; targets[i].y+=dy/d*push; }
        }
      }
      /* 投球位置に近すぎないように */
      var tdx=targets[i].x-THROW.x, tdy=targets[i].y-THROW.y;
      var td=Math.hypot(tdx,tdy);
      if(td<92&&!pins[i].standing){
        targets[i].x=THROW.x+tdx/(td||1)*92;
        targets[i].y=THROW.y+tdy/(td||1)*92;
      }
      targets[i].x=Math.max(46,Math.min(W-46,targets[i].x));
      targets[i].y=Math.max(46,Math.min(742,targets[i].y));
    }
  }
  pins.forEach(function(pin,i){ pin.tx=targets[i].x; pin.ty=targets[i].y; });
  setTimeout(function(){
    if(token!==gameToken||phase!=="standup")return;
    pins.forEach(function(pin){
      pin.x=pin.tx; pin.y=pin.ty; pin.vx=pin.vy=0; pin.standing=true; pin.wobble=0;
    });
    /* 次のプレイヤーへ */
    if(players.length>1){
      var next=1-turn;
      if(!players[next].out) turn=next;
    }
    beginTurn();
  },560);
}

/* ================= 描画 ================= */
function resize(){
  var rect=stage.getBoundingClientRect();
  var dpr=Math.min(2,window.devicePixelRatio||1);
  canvas.width=Math.round(rect.width*dpr);
  canvas.height=Math.round(rect.height*dpr);
  viewScale=canvas.width/W;
}
window.addEventListener("resize",resize);
if(window.ResizeObserver) new ResizeObserver(resize).observe(stage);

function roundRectPath(c,x,y,w,h,r){
  c.beginPath();
  c.moveTo(x+r,y);
  c.arcTo(x+w,y,x+w,y+h,r);
  c.arcTo(x+w,y+h,x,y+h,r);
  c.arcTo(x,y+h,x,y,r);
  c.arcTo(x,y,x+w,y,r);
  c.closePath();
}
function drawStandingPin(pin,time,alpha,scale){
  var wob=pin.wobble>0?Math.sin(time*38+pin.n)*3.2*pin.wobble:0;
  ctx.save();
  ctx.globalAlpha=alpha;
  ctx.translate(pin.x+wob,pin.y);
  ctx.scale(scale,scale);
  /* 影 */
  ctx.fillStyle="rgba(20,45,18,0.30)";
  ctx.beginPath(); ctx.ellipse(4,7,PIN_R*0.95,PIN_R*0.72,0,0,Math.PI*2); ctx.fill();
  /* 本体 */
  var g=ctx.createRadialGradient(-9,-11,4,0,0,PIN_R+2);
  g.addColorStop(0,"#f6e2b2"); g.addColorStop(0.65,"#e3b96e"); g.addColorStop(1,"#c08a3e");
  ctx.fillStyle=g;
  ctx.beginPath(); ctx.arc(0,0,PIN_R,0,Math.PI*2); ctx.fill();
  ctx.strokeStyle="#9c6c2a"; ctx.lineWidth=2.4; ctx.stroke();
  ctx.strokeStyle="rgba(156,108,42,0.55)"; ctx.lineWidth=1.6;
  ctx.beginPath(); ctx.arc(0,0,PIN_R-6.5,0,Math.PI*2); ctx.stroke();
  ctx.fillStyle="#5b3d14";
  ctx.font="900 "+(pin.n>=10?25:29)+"px 'Zen Maru Gothic',sans-serif";
  ctx.textAlign="center"; ctx.textBaseline="middle";
  ctx.fillText(String(pin.n),0,1.5);
  ctx.restore();
}
function drawFallenPin(pin,alpha){
  ctx.save();
  ctx.globalAlpha=alpha;
  ctx.translate(pin.x,pin.y);
  ctx.rotate(pin.angle);
  ctx.fillStyle="rgba(20,45,18,0.28)";
  roundRectPath(ctx,-30,-13+6,68,34,17); ctx.fill();
  var g=ctx.createLinearGradient(0,-18,0,18);
  g.addColorStop(0,"#f0d69e"); g.addColorStop(0.55,"#dfb26a"); g.addColorStop(1,"#b9833c");
  ctx.fillStyle=g;
  roundRectPath(ctx,-34,-18,68,36,18); ctx.fill();
  ctx.strokeStyle="#9c6c2a"; ctx.lineWidth=2.2; ctx.stroke();
  /* 木目 */
  ctx.strokeStyle="rgba(156,108,42,0.4)"; ctx.lineWidth=1.4;
  [-8,0,8].forEach(function(off){
    ctx.beginPath(); ctx.moveTo(-26,off); ctx.lineTo(8,off); ctx.stroke();
  });
  /* 頭の断面と番号 */
  ctx.fillStyle="#f6e2b2";
  ctx.beginPath(); ctx.arc(20,0,15.5,0,Math.PI*2); ctx.fill();
  ctx.strokeStyle="#9c6c2a"; ctx.lineWidth=1.8; ctx.stroke();
  ctx.fillStyle="#5b3d14";
  ctx.font="900 "+(pin.n>=10?17:20)+"px 'Zen Maru Gothic',sans-serif";
  ctx.textAlign="center"; ctx.textBaseline="middle";
  ctx.fillText(String(pin.n),20,1);
  ctx.restore();
}
function drawMolkky(){
  if(!molkky.visible)return;
  ctx.save();
  ctx.globalAlpha=molkky.alpha;
  ctx.translate(molkky.x,molkky.y);
  /* 影 */
  ctx.fillStyle="rgba(20,45,18,0.32)";
  ctx.beginPath(); ctx.ellipse(5,9,26,17,molkky.rot,0,Math.PI*2); ctx.fill();
  ctx.rotate(molkky.rot);
  var g=ctx.createLinearGradient(0,-18,0,18);
  g.addColorStop(0,"#dca75e"); g.addColorStop(0.55,"#c98f42"); g.addColorStop(1,"#9e6a28");
  ctx.fillStyle=g;
  roundRectPath(ctx,-32,-18,64,36,16); ctx.fill();
  ctx.strokeStyle="#7d521e"; ctx.lineWidth=2.4; ctx.stroke();
  ctx.strokeStyle="rgba(125,82,30,0.5)"; ctx.lineWidth=1.5;
  [-9,0,9].forEach(function(off){
    ctx.beginPath(); ctx.moveTo(-24,off); ctx.lineTo(10,off); ctx.stroke();
  });
  ctx.fillStyle="#eec987";
  ctx.beginPath(); ctx.arc(19,0,14.5,0,Math.PI*2); ctx.fill();
  ctx.strokeStyle="#7d521e"; ctx.lineWidth=1.8; ctx.stroke();
  ctx.strokeStyle="rgba(125,82,30,0.55)";
  ctx.beginPath(); ctx.arc(19,0,8.5,0,Math.PI*2); ctx.stroke();
  ctx.beginPath(); ctx.arc(19,0,3.4,0,Math.PI*2); ctx.stroke();
  ctx.restore();
}
function drawAim(time){
  if(!aim.show)return;
  var p=aim.power;
  var hue=p<0.55?"rgba(255,255,255,":"rgba(255,214,120,";
  /* 方向の点線（最初の部分だけ） */
  var speed=powerToSpeed(p);
  var reach=Math.min(300,(speed*speed)/(2*DECEL_MOL)*0.62);
  ctx.save();
  for(var d=52;d<reach;d+=34){
    var x=THROW.x+Math.cos(aim.angle)*d;
    var y=THROW.y+Math.sin(aim.angle)*d;
    var a=0.85-(d/reach)*0.55;
    ctx.fillStyle=hue+a+")";
    ctx.beginPath(); ctx.arc(x,y,5.5-(d/reach)*2,0,Math.PI*2); ctx.fill();
  }
  /* 矢印 */
  var len=86+p*120;
  var ex=THROW.x+Math.cos(aim.angle)*len;
  var ey=THROW.y+Math.sin(aim.angle)*len;
  ctx.strokeStyle=p>0.82?"rgba(255,120,90,0.95)":"rgba(255,255,255,0.95)";
  ctx.lineWidth=7; ctx.lineCap="round";
  ctx.beginPath(); ctx.moveTo(THROW.x,THROW.y); ctx.lineTo(ex,ey); ctx.stroke();
  ctx.fillStyle=ctx.strokeStyle;
  ctx.save();
  ctx.translate(ex,ey); ctx.rotate(aim.angle);
  ctx.beginPath(); ctx.moveTo(16,0); ctx.lineTo(-8,-11); ctx.lineTo(-8,11); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.restore();
}
function draw(time){
  ctx.setTransform(viewScale,0,0,viewScale,0,0);
  ctx.drawImage(fieldCanvas,0,0,W,H);
  /* 狙い目のピンに金色の輪 */
  if(players.length&&phase!=="over"&&phase!=="setup"){
    var remain=50-current().score;
    if(remain<=12){
      var target=pins.filter(function(pin){return pin.n===remain&&pin.standing;})[0];
      if(target){
        var pulse=1+Math.sin(time*4.2)*0.08;
        ctx.save();
        ctx.strokeStyle="rgba(255,196,64,0.95)";
        ctx.lineWidth=4.5;
        ctx.beginPath(); ctx.arc(target.x,target.y,(PIN_R+9)*pulse,0,Math.PI*2); ctx.stroke();
        ctx.fillStyle="rgba(255,196,64,0.95)";
        ctx.font="900 19px 'Zen Maru Gothic',sans-serif";
        ctx.textAlign="center";
        ctx.fillText("あと"+remain+"点",target.x,target.y-PIN_R-20);
        ctx.restore();
      }
    }
  }
  drawAim(time);
  /* 倒れたピン → 立ったピン → モルック */
  pins.forEach(function(pin){
    if(!pin.standing){
      var a=phase==="standup"?Math.max(0,1-standupT*1.6):1;
      drawFallenPin(pin,a);
    }
  });
  pins.forEach(function(pin){
    if(pin.standing){
      drawStandingPin(pin,time,1,1);
    }else if(phase==="standup"){
      var t=Math.min(1,standupT*1.25);
      var pop=0.6+0.4*t+Math.sin(t*Math.PI)*0.14;
      var ghost={n:pin.n,x:pin.tx,y:pin.ty,wobble:0};
      drawStandingPin(ghost,time,t,pop);
    }
  });
  drawMolkky();
  /* 土ぼこり */
  particles.forEach(function(pt){
    ctx.fillStyle="rgba(255,248,225,"+(0.4*(pt.life/pt.max))+")";
    ctx.beginPath(); ctx.arc(pt.x,pt.y,pt.r,0,Math.PI*2); ctx.fill();
  });
}

/* ================= メインループ ================= */
var lastTime=performance.now(), accumulator=0;
function frame(now){
  requestAnimationFrame(frame);
  var dt=Math.min(0.05,(now-lastTime)/1000);
  lastTime=now;
  var time=now/1000;
  pins.forEach(function(pin){ if(pin.wobble>0)pin.wobble=Math.max(0,pin.wobble-dt*1.5); });
  particles=particles.filter(function(pt){
    pt.life-=dt; pt.x+=pt.vx*dt; pt.y+=pt.vy*dt; pt.vx*=0.94; pt.vy*=0.94;
    return pt.life>0;
  });
  if(phase==="rolling"){
    throwClock+=dt;
    accumulator+=dt;
    var h=1/240, guard=0;
    while(accumulator>=h&&guard<40){ stepPhysics(h); accumulator-=h; guard++; }
    if((throwClock>0.7&&allStopped())||throwClock>7){
      pins.forEach(function(pin){pin.vx=pin.vy=0;});
      molkky.active=false; molkky.vx=molkky.vy=0;
      endThrow();
    }
  }
  if(phase==="standup"){
    standupT=Math.min(1,standupT+dt/0.56);
    molkky.alpha=Math.max(0,1-standupT*2.2);
    pins.forEach(function(pin,i){
      if(!pin.standing){
        var from=standupFrom[i];
        var e=1-Math.pow(1-standupT,3);
        pin.x=from.x+(pin.tx-from.x)*e;
        pin.y=from.y+(pin.ty-from.y)*e;
      }
    });
  }
  draw(time);
}

/* ================= 入力 ================= */
function pointerPos(e){
  var rect=canvas.getBoundingClientRect();
  return {
    x:(e.clientX-rect.left)/rect.width*W,
    y:(e.clientY-rect.top)/rect.height*H
  };
}
function humanTurn(){ return phase==="aim"&&players.length&&!current().isCPU; }
canvas.addEventListener("pointerdown",function(e){
  ensureAudio();
  if(!humanTurn()||aim.dragging||e.button!==0)return;
  aim.id=e.pointerId;
  canvas.setPointerCapture(e.pointerId);
  var pos=pointerPos(e);
  aim.dragging=true; aim.sx=pos.x; aim.sy=pos.y; aim.show=false;
  e.preventDefault();
});
canvas.addEventListener("pointermove",function(e){
  if(!aim.dragging||e.pointerId!==aim.id||!humanTurn())return;
  var pos=pointerPos(e);
  var dx=pos.x-aim.sx, dy=pos.y-aim.sy;
  var len=Math.hypot(dx,dy);
  if(len<14||dy>=0){ aim.show=false; setPowerUI(0); return; }
  var angle=Math.atan2(dy,dx);
  var min=-Math.PI/2-1.22, max=-Math.PI/2+1.22;
  angle=Math.max(min,Math.min(max,angle));
  aim.angle=angle;
  aim.power=Math.min(1,len/310);
  aim.show=true;
  setPowerUI(aim.power);
});
function endDrag(e){
  if(!aim.dragging||e.pointerId!==aim.id)return;
  aim.dragging=false;
  if(!humanTurn()){ aim.show=false; return; }
  if(aim.show&&aim.power>=0.07){
    throwMolkky(aim.angle,powerToSpeed(aim.power));
  }else{
    aim.show=false; setPowerUI(0);
  }
}
canvas.addEventListener("pointerup",endDrag);
canvas.addEventListener("pointercancel",function(e){
  if(e.pointerId!==aim.id)return;
  aim.dragging=false; aim.show=false; setPowerUI(0);
});
window.addEventListener("keydown",function(e){
  if(!humanTurn())return;
  var tag=(e.target&&e.target.tagName)||"";
  if(tag==="INPUT"||tag==="TEXTAREA"||tag==="SELECT")return;
  if((e.key===" "||e.key==="Enter")&&tag==="BUTTON")return;
  var handled=true;
  if(e.key==="ArrowLeft") aim.angle=Math.max(-Math.PI/2-1.22,aim.angle-0.035);
  else if(e.key==="ArrowRight") aim.angle=Math.min(-Math.PI/2+1.22,aim.angle+0.035);
  else if(e.key==="ArrowUp") aim.power=Math.min(1,aim.power+0.04);
  else if(e.key==="ArrowDown") aim.power=Math.max(0.05,aim.power-0.04);
  else if(e.key===" "||e.key==="Enter"){
    ensureAudio();
    throwMolkky(aim.angle,powerToSpeed(aim.power));
  }
  else handled=false;
  if(handled){
    e.preventDefault();
    if(phase==="aim"){ aim.show=true; setPowerUI(aim.power); }
  }
});

/* ================= UI配線 ================= */
function segWire(id,attr,onPick){
  var seg=document.getElementById(id);
  seg.addEventListener("click",function(e){
    var btn=e.target.closest("button");
    if(!btn)return;
    seg.querySelectorAll("button").forEach(function(b){
      b.setAttribute("aria-pressed",b===btn?"true":"false");
    });
    onPick(btn.getAttribute(attr));
    ensureAudio();
  });
}
function refreshSetupUI(){
  document.getElementById("diffWrap").style.display=mode==="cpu"?"":"none";
  var names=document.getElementById("namesWrap");
  var name2=document.getElementById("name2");
  if(mode==="duo"){ names.className="names"; name2.style.display=""; }
  else{ names.className="names solo"; name2.style.display="none"; }
}
segWire("modeSeg","data-mode",function(v){ mode=v; refreshSetupUI(); });
segWire("diffSeg","data-diff",function(v){ difficulty=v; });
document.getElementById("startBtn").addEventListener("click",function(){
  ensureAudio(); startGame();
});
document.getElementById("rematchBtn").addEventListener("click",function(){
  ensureAudio(); startGame();
});
function defaultPlayers(){
  players=[
    {name:"あなた",score:0,misses:0,out:false,isCPU:false,throws:0},
    {name:"CPU",score:0,misses:0,out:false,isCPU:true,throws:0}
  ];
  turn=0;
  renderScoreboard();
}
function openSetup(){
  gameToken++;
  phase="setup";
  el.over.hidden=true;
  el.setup.hidden=false;
  particles=[]; el.toast.classList.remove("show");
  resetPins(); resetMolkky();
  defaultPlayers();
  setPowerUI(0);
  el.helper.textContent="モードを選んでスタート！";
}
document.getElementById("changeModeBtn").addEventListener("click",openSetup);
/* 対戦中の誤操作を防ぐため、1回目は確認表示にする */
function guard(id,action){
  var btn=document.getElementById(id), label=btn.textContent, timer=null;
  function reset(){ clearTimeout(timer); timer=null; btn.textContent=label; }
  btn.addEventListener("click",function(){
    if(phase==="setup") return;
    var playing=phase!=="over"&&players.some(function(p){return p.throws>0;});
    if(playing&&!timer){
      btn.textContent="もう一度押すと"+(id==="modeBtn"?"変更":"リセット");
      timer=setTimeout(reset,2500);
      return;
    }
    reset(); ensureAudio(); action();
  });
}
guard("modeBtn",openSetup);
guard("restartBtn",startGame);
["name1","name2"].forEach(function(id){
  document.getElementById(id).addEventListener("keydown",function(e){
    if(e.key==="Enter"&&!e.isComposing&&e.keyCode!==229){ e.preventDefault(); ensureAudio(); startGame(); }
  });
});
document.getElementById("soundBtn").addEventListener("click",function(){
  soundOn=!soundOn;
  this.textContent=soundOn?"音：ON":"音：OFF";
  this.setAttribute("aria-pressed",soundOn?"true":"false");
  if(soundOn)ensureAudio();
  saveSettings();
});

/* ================= 設定の保存 ================= */
var STORE="molkky-settings";
function saveSettings(){
  try{
    localStorage.setItem(STORE,JSON.stringify({mode:mode,difficulty:difficulty,sound:soundOn,
      name1:document.getElementById("name1").value,name2:document.getElementById("name2").value}));
  }catch(e){}
}
function loadSettings(){
  var s=null;
  try{ s=JSON.parse(localStorage.getItem(STORE)); }catch(e){}
  if(!s) return;
  function press(id,attr,v){
    var btns=Array.prototype.slice.call(document.querySelectorAll("#"+id+" button"));
    if(!btns.some(function(b){return b.getAttribute(attr)===v;})) return false;
    btns.forEach(function(b){ b.setAttribute("aria-pressed",String(b.getAttribute(attr)===v)); });
    return true;
  }
  if(press("modeSeg","data-mode",s.mode)) mode=s.mode;
  if(press("diffSeg","data-diff",s.difficulty)) difficulty=s.difficulty;
  if(typeof s.name1==="string") document.getElementById("name1").value=s.name1;
  if(typeof s.name2==="string") document.getElementById("name2").value=s.name2;
  if(s.sound===false){
    soundOn=false;
    var b=document.getElementById("soundBtn");
    b.textContent="音：OFF"; b.setAttribute("aria-pressed","false");
  }
}

/* ================= 起動 ================= */
loadSettings();
resetPins(); resetMolkky();
refreshSetupUI();
defaultPlayers();
resize();
requestAnimationFrame(function(now){
  lastTime=now;
  requestAnimationFrame(frame);
});
/* canvasで使うWebフォントは明示的に読み込んでから描き直す */
if(document.fonts&&document.fonts.load){
  document.fonts.load("900 21px 'Zen Maru Gothic'","ここから投げるあと点0123456789").then(paintField,function(){});
}

/* ================= PWA ================= */
if("serviceWorker" in navigator){
  window.addEventListener("load",function(){
    navigator.serviceWorker.register("sw.js").catch(function(err){ console.warn("SW登録に失敗",err); });
  });
}
})();
