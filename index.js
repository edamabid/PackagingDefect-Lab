(function(){
  var MAXMB=20, cur=null;
  var drop=document.getElementById('drop'), input=document.getElementById('file'),
      empty=document.getElementById('empty'), view=document.getElementById('view'),
      img=document.getElementById('img'), nm=document.getElementById('name'),
      err=document.getElementById('err'), send=document.getElementById('send'),
      bar=document.getElementById('bar'), fill=document.getElementById('fill'), done=document.getElementById('done');

  document.getElementById('browse').addEventListener('click',function(){input.click()});
  document.getElementById('change').addEventListener('click',function(){input.click()});
  input.addEventListener('change',function(){pick(input.files);input.value=''});
  ['dragenter','dragover'].forEach(function(t){drop.addEventListener(t,function(e){e.preventDefault();drop.classList.add('over')})});
  ['dragleave','drop'].forEach(function(t){drop.addEventListener(t,function(e){e.preventDefault();drop.classList.remove('over')})});
  drop.addEventListener('drop',function(e){pick(e.dataTransfer.files)});
  document.addEventListener('paste',function(e){if(e.clipboardData&&e.clipboardData.files.length)pick(e.clipboardData.files)});

  function pick(list){
    done.style.display='none';res.style.display='none';actions.style.display='flex';
    if(!list.length)return;
    var f=list[0];
    if(list.length>1){err.textContent='Une seule photo à la fois : nous avons gardé la première.'}else{err.textContent=''}
    if(!/^image\/(jpeg|png)$/.test(f.type)){err.textContent='« '+f.name+' » n’est pas un JPG ou un PNG.';return}
    if(f.size>MAXMB*1048576){err.textContent='« '+f.name+' » dépasse '+MAXMB+' Mo.';return}
    if(cur)URL.revokeObjectURL(cur.url);
    cur={file:f,url:URL.createObjectURL(f)};
    img.src=cur.url;nm.textContent=f.name;
    empty.style.display='none';view.style.display='block';send.disabled=false;
  }
  function reset(){
    if(cur)URL.revokeObjectURL(cur.url);cur=null;img.removeAttribute('src');
    view.style.display='none';empty.style.display='block';bar.style.display='none';
  }
  var res=document.getElementById('res'), actions=document.getElementById('actions'),
      meter=document.getElementById('meter'), finds=document.getElementById('finds');
  var DEMO=true; /* passez à false quand predictPackaging appelle votre vrai modèle */
  document.getElementById('demo').style.display=DEMO?'block':'none';

  /* À remplacer : envoyez le fichier à votre API et renvoyez {defective, confidence (0 à 1), findings:[...]} */
  function predictPackaging(file){
    return new Promise(function(ok){setTimeout(function(){
      var bad=Math.random()<.5, c=.78+Math.random()*.2;
      ok(bad?{defective:true,confidence:c,findings:['Alvéole possiblement percée ou déformée','Film d’aluminium déchiré ou plié sur un bord']}
            :{defective:false,confidence:c,findings:['Alvéoles intactes','Aucune déchirure visible sur l’aluminium']});
    },1800)});
  }
  function show(r){
    var pct=Math.round(r.confidence*100);
    res.className='res '+(r.defective?'bad':'ok');
    document.getElementById('badge').textContent=r.defective?'!':'✓';
    document.getElementById('verdict').textContent=r.defective?'Emballage défectueux':'Emballage conforme';
    document.getElementById('sub').textContent='Confiance de l’analyse : '+pct+' %';
    finds.innerHTML='';
    r.findings.forEach(function(t){var li=document.createElement('li');li.textContent=t;finds.appendChild(li)});
    meter.style.width='0';res.style.display='block';
    requestAnimationFrame(function(){meter.style.width=pct+'%'});
  }
  document.getElementById('again').addEventListener('click',function(){reset();res.style.display='none';actions.style.display='flex';err.textContent=''});
  send.addEventListener('click',function(){
    send.disabled=true;actions.style.display='none';bar.style.display='block';fill.style.width='0';err.textContent='';
    var p=0, t=setInterval(function(){p=Math.min(p+6,90);fill.style.width=p+'%'},150);
    predictPackaging(cur.file).then(function(r){
      clearInterval(t);fill.style.width='100%';
      setTimeout(function(){bar.style.display='none';show(r)},200);
    }).catch(function(){
      clearInterval(t);bar.style.display='none';actions.style.display='flex';send.disabled=false;
      err.textContent='L’analyse a échoué. Réessayez dans un instant.';
    });
  });
})();