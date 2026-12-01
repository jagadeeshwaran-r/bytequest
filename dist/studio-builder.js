import {parameterTypes,slugFor,starterFor,parseValue,formatValue,expectedType} from './studio-builder-model.js';
const $=id=>document.getElementById(id);
const el=(tag,cls='',text='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
const button=(text,fn)=>{const b=el('button','button secondary',text);b.type='button';b.onclick=fn;return b;};
const field=(name,control)=>{const label=el('label','builder-field');label.append(el('span','',name),control);return label;};
const input=(value='',placeholder='')=>{const n=el('input');n.type='text';n.value=value;n.placeholder=placeholder;return n;};
const select=(values,value)=>{const n=el('select');for(const v of values)n.add(new Option(v,v));n.value=value;return n;};
const area=(value='',placeholder='')=>{const n=el('textarea');n.rows=2;n.value=value;n.placeholder=placeholder;n.spellcheck=false;return n;};
const read=id=>JSON.parse($(id).value||'[]');
const put=(id,value)=>{$(id).value=JSON.stringify(value,null,2);};
export function mountStudioBuilder({getNormalize,setNormalize,isCorrection}){
 const form=$('problemForm'),fields=$('studioFields'),old=fields.querySelector('.studio-grid');
 if(!old)return null;
 form.noValidate=true;
 const steps=['Details','Java contract','Test cases','Solution','Review & publish'];
 const nav=el('nav','builder-nav');nav.setAttribute('aria-label','Problem creation steps');
 const panels=steps.map((name,i)=>{
  const panel=el('section','white-card studio-form builder-panel');
  panel.append(el('h3','',name));
  const b=button((i+1)+'. '+name,()=>show(i));nav.append(b);return panel;
 });
 const move=(panel,...ids)=>{for(const id of ids){const n=$(id);if(n)panel.append(n.closest('label')||n);}};
 const group=(panel,title,...ids)=>{const d=el('details','builder-advanced');d.append(el('summary','',title));move(d,...ids);panel.append(d);return d;};
 const row=(panel,...ids)=>{const r=el('div','form-row');move(r,...ids);panel.append(r);};
 row(panels[0],'pTitle','pDifficulty','pTopic');
 move(panels[0],'pDescription','pConstraints');
 group(panels[0],'Advanced details','pId','pMinutes','pInputGuide','pOutputGuide','pPattern','pTechniques','pCompanies','pCompanySource','pIllustration','pIllustrationAlt','pIllustrationCaption');
 row(panels[1],'pMethod','pReturns');
 const paramHost=el('div','builder-list');panels[1].append(el('h4','','Parameters'),paramHost);
 const normalizeSelect=select(['Exact result','Ignore array order','Returned linked-list node index'],'Exact result');
 const normalization=field('Result comparison',normalizeSelect);panels[1].append(normalization);
 const gen=button('Generate starter code',()=>{if($('pStarter').value.trim()&&!confirm('Replace the current starter code?'))return;generate();dirty();});
 panels[1].append(gen);move(panels[1],'pStarter');
 const caseHost=el('div','builder-list');panels[2].append(el('p','builder-note','Enter one value per argument. The first two public cases are the learner examples.'),caseHost);
 const explanationHost=el('div','builder-list');panels[2].append(el('h4','','Example explanations'),explanationHost);
 move(panels[3],'pReference','pIdea','pInvariant');row(panels[3],'pTime','pSpace');move(panels[3],'pTradeoff','pHints');
 group(panels[3],'Optional animation (advanced JSON)','pFrames');
 const preview=el('div','builder-preview');panels[4].append(preview);
 const correction=$('pCorrection').closest('label');move(panels[4],'pCorrection','pPublished');
 group(panels[4],'Advanced publishing settings','pPosition');
 panels[4].append(el('p','builder-note','Publishing requires a passing reference solution for every public and private case. Private cases are never part of the public library.'));
 const raw=el('details','builder-advanced builder-raw');raw.append(el('summary','','Advanced data editor (JSON)'));
 move(raw,'pParams','pTests','pHiddenTests','pExampleExplanations');panels[2].append(raw);
 const rawApply=button('Apply advanced data',()=>{
  try{const p=read('pParams'),cases=[...read('pTests'),...read('pHiddenTests')];if(!Array.isArray(p)||cases.some(c=>!Array.isArray(c?.args)||c.args.length!==p.length))throw Error('Every case must match the number of parameters.');}
  catch(e){errors.textContent=e.message;return;}
  render();dirty();
 });raw.append(rawApply);
 raw.addEventListener('input',e=>{if(e.isTrusted){rawPending=true;errors.textContent='Apply advanced data before continuing.';}});
 const errors=el('p','builder-error');errors.setAttribute('role','alert');
 const validation=$('studioValidation'),status=$('studioStatus');
 const footer=el('div','builder-step-actions'),back=button('← Back',()=>show(active-1)),next=button('Next →',()=>show(active+1));
 footer.append(back,next);
 panels[2].append(errors);
 fields.replaceChildren(nav,...panels,footer);
 const actions=form.querySelector('.studio-actions');actions.before(status,validation);
 const workspace=$('studioWorkspace'),toolbar=workspace.querySelector('.studio-toolbar'),tools=el('details','builder-advanced builder-tools');
 tools.append(el('summary','','Advanced tools'));
 const bulk=$('bulkImport'),banner=workspace.querySelector('.studio-banner');
 if(bulk)tools.append(bulk);
 const secondary=el('div','studio-tools-links');
 for(const id of ['importProblemBtn','importProblemFile','exportProblemBtn']){
  const control=$(id);if(!control)continue;
  if(control.tagName==='BUTTON')control.classList.add('studio-tool-link');
  secondary.append(control);
 }
 const admin=banner?.querySelector('[data-admin-link]');
 if(admin){admin.textContent='Manage creator access';admin.classList.add('studio-tool-link');secondary.append(admin);}
 banner?.remove();
 tools.append(secondary);
 const file=$('bulkFile'),fileName=$('bulkFileName');
 if(file&&fileName){
  const updateFile=()=>{fileName.textContent=file.files?.[0]?.name||'No file selected';};
  file.addEventListener('change',updateFile);updateFile();
 }
 toolbar.after(tools);
 let active=0,paramRows=[],caseRows=[],explanationRows=[],lastSlug='',lastGenerated='',rawError='',rawPending=false;
 function show(i){active=Math.max(0,Math.min(steps.length-1,i));panels.forEach((p,j)=>p.hidden=j!==active);[...nav.children].forEach((b,j)=>{if(j===active)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');});back.disabled=active===0;next.hidden=active===steps.length-1;review();}
 function dirty(){$('pTests').dispatchEvent(new Event('input',{bubbles:true}));}
 function generate(){lastGenerated=starterFor($('pMethod').value,$('pReturns').value,paramRows.map(r=>({name:r.name.value,type:r.type.value})));$('pStarter').value=lastGenerated;}
 function maybeGenerate(){if(!$('pStarter').value.trim()||$('pStarter').value===lastGenerated)generate();}
 function params(){return paramRows.map(r=>({name:r.name.value,type:r.type.value}));}
 function valueControl(type,value,name){
  const hint={int:'42','int[]':'1, 2, 3 (empty: [])','int[][]':'1, 2; 3, 4 (rows separated by ;)','TreeNode':'1, 2, null, 3','ListNode':'1, 2, 3',boolean:'true or false',String:'Enter text directly'}[type]||'';
  const control=type==='int[][]'||type==='String'?area(formatValue(value,type),hint):input(formatValue(value,type),hint);
  const wrap=el('div','builder-value');wrap.append(field(name+' · '+type,control));
  let cycle=null;
  if(type==='ListNode'){
   cycle=input(String(value&&typeof value==='object'&&!Array.isArray(value)?value.pos??-1:-1),'-1');
   wrap.append(field('Cycle index (−1 = no cycle)',cycle));
  }
  return {type,control,cycle,wrap};
 }
 function collect(v,issues,context){
  try{const result=parseValue(v.control.value,v.type,v.cycle?.value??'-1');v.control.removeAttribute('aria-invalid');v.cycle?.removeAttribute('aria-invalid');return result;}
  catch(e){v.control.setAttribute('aria-invalid','true');v.cycle?.setAttribute('aria-invalid','true');issues.push(context+': '+e.message);
   return v.cycle?{values:v.control.value,pos:v.cycle.value}:v.control.value;}
 }
 function sync(){
  if(rawPending){const msg='Apply advanced data before continuing.';errors.textContent=msg;return [msg];}
  if(rawError){errors.textContent=rawError;return [rawError];}
  const issues=[];put('pParams',params());
  const groups={public:[],hidden:[]};
  for(const r of caseRows){
   const n=groups[r.kind].length+1,context=(r.kind==='public'?'Public':'Private')+' case '+n;
   const args=r.args.map((v,i)=>collect(v,issues,context+', argument '+(i+1)));
   groups[r.kind].push({args,expected:collect(r.expected,issues,context+', expected output'),label:r.label.value});
  }
  put('pTests',groups.public);put('pHiddenTests',groups.hidden);
  const explanations=explanationRows.map(n=>n.value);while(explanations.length&&!explanations.at(-1))explanations.pop();put('pExampleExplanations',explanations);
  errors.textContent=issues[0]||'';review();return issues;
 }
 function renderParams(values){
  paramRows=[];paramHost.replaceChildren();
  for(const [i,p] of values.entries()){
   const name=input(p.name??'','nums'),type=select(parameterTypes,p.type),r=el('div','builder-param');
   paramRows.push({name,type});
   r.append(field('Name',name),field('Type',type),button('Remove',()=>{if(rawPending||rawError)return;sync();const list=params();list.splice(i,1);put('pParams',list);for(const id of ['pTests','pHiddenTests']){const cases=read(id);for(const c of cases)c.args.splice(i,1);put(id,cases);}render();maybeGenerate();dirty();}));
   name.oninput=()=>{sync();maybeGenerate();};
   name.onchange=()=>{sync();renderCases();};
   type.onchange=()=>{sync();renderCases();maybeGenerate();dirty();};paramHost.append(r);
  }
  const add=button('+ Add parameter',()=>{if(rawPending||rawError)return;sync();const list=params();if(list.length>=6)return;list.push({name:'arg'+(list.length+1),type:'int'});put('pParams',list);render();maybeGenerate();dirty();});add.disabled=values.length>=6;paramHost.append(add);
 }
 function renderCases(){
  if(rawError||rawPending)return;
  caseRows=[];caseHost.replaceChildren();const current=params(),normalize=getNormalize();
  for(const [kind,id] of [['public','pTests'],['hidden','pHiddenTests']]){
   const cases=read(id);const heading=el('div','builder-group-heading');heading.append(el('h4','',kind==='public'?'Public cases':'Private hidden cases'),el('span','',String(cases.length)+' cases'));caseHost.append(heading);
   for(const [i,c] of cases.entries()){
    const box=el('section','builder-case'),head=el('div','builder-case-head'),label=input(c.label??'','Optional case name');
    head.append(el('strong','',(kind==='public'&&i<2?'Example ':'Case ')+(i+1)),button('Remove',()=>{if(rawPending||rawError)return;sync();const list=read(id);list.splice(i,1);put(id,list);if(kind==='public'&&i<2){const ex=read('pExampleExplanations');ex.splice(i,1);put('pExampleExplanations',ex);}render();dirty();}));head.append(button(kind==='public'?'Make private':'Make public',()=>{
     if(rawPending||rawError)return;sync();const list=read(id),otherId=kind==='public'?'pHiddenTests':'pTests',other=read(otherId);if(other.length>=100)return;
     other.push(list.splice(i,1)[0]);put(id,list);put(otherId,other);
     if(kind==='public'&&i<2){const ex=read('pExampleExplanations');ex.splice(i,1);put('pExampleExplanations',ex);}
     render();dirty();
    }));box.append(head,field('Case name',label));
    const args=current.map((p,j)=>valueControl(p.type,c.args?.[j],p.name||'Argument '+(j+1)));
    const expected=valueControl(expectedType($('pReturns').value,normalize),c.expected,'Expected output');
    for(const v of [...args,expected])box.append(v.wrap);
    caseRows.push({kind,label,args,expected});caseHost.append(box);
    box.addEventListener('input',sync);
   }
   const add=button(kind==='public'?'+ Add public case':'+ Add private case',()=>{if(rawPending||rawError)return;sync();const list=read(id);if(list.length>=100)return;list.push({args:current.map(()=>''),expected:'',label:''});put(id,list);render();dirty();});add.disabled=cases.length>=100;caseHost.append(add);
  }
  const ex=read('pExampleExplanations');explanationHost.replaceChildren();explanationRows=[0,1].map(i=>area(ex[i]||'','Explain why this output is correct.'));
  explanationRows.forEach((n,i)=>{explanationHost.append(field('Example '+(i+1),n));n.oninput=sync;});
 }
 function review(){
  preview.replaceChildren(el('h4','',$('pTitle').value||'Untitled problem'),el('p','',$('pDifficulty').value+' · '+($('pTopic').value||'No category')),el('p','',$('pDescription').value||'No problem statement yet.'),el('h4','','Constraints'),el('p','',$('pConstraints').value||'Not provided'),el('p','builder-note',caseRows.filter(r=>r.kind==='public').length+' public cases · '+caseRows.filter(r=>r.kind==='hidden').length+' private cases'));
  const publicRows=caseRows.filter(r=>r.kind==='public').slice(0,2);
  for(const [i,r] of publicRows.entries()){
   const example=el('div','builder-case');example.append(el('strong','','Example '+(i+1)),el('p','','Input: '+r.args.map((v,j)=>(params()[j]?.name||'arg'+(j+1))+' = '+v.control.value).join(', ')),el('p','','Output: '+r.expected.control.value));
   if(explanationRows[i]?.value)example.append(el('p','',explanationRows[i].value));preview.append(example);
  }
  correction.hidden=!isCorrection();
  $('saveProblemBtn').textContent=$('pPublished').checked?'Publish problem':'Save draft';
 }
 function render(){
  rawError='';rawPending=false;
  try{const p=read('pParams'),publicCases=read('pTests'),privateCases=read('pHiddenTests'),ex=read('pExampleExplanations');if(![p,publicCases,privateCases,ex].every(Array.isArray))throw Error('Expected arrays.');
   if(p.some(v=>!v||!parameterTypes.includes(v.type))||[...publicCases,...privateCases].some(v=>!v||!Array.isArray(v.args)))throw Error('Invalid parameters or cases.');
   renderParams(p);renderCases();
   normalizeSelect.value=getNormalize()==='sort-int'?'Ignore array order':getNormalize()==='listnode-index'?'Returned linked-list node index':'Exact result';
   sync();
  }catch(e){rawError='Advanced data needs correction: '+e.message;errors.textContent=rawError;raw.open=true;show(2);}
  review();
 }
 normalizeSelect.onchange=()=>{setNormalize({'Exact result':undefined,'Ignore array order':'sort-int','Returned linked-list node index':'listnode-index'}[normalizeSelect.value]);sync();renderCases();dirty();};
 $('pTitle').addEventListener('input',()=>{if(!$('pId').readOnly&&(!$('pId').value||$('pId').value===lastSlug)){lastSlug=slugFor($('pTitle').value);$('pId').value=lastSlug;}review();});
 $('pMethod').addEventListener('input',maybeGenerate);
 $('pReturns').addEventListener('change',()=>{sync();renderCases();maybeGenerate();dirty();});
 $('pPublished').addEventListener('change',()=>{review();dirty();});
 form.addEventListener('input',review);
 return {refresh(reset=false){lastSlug=slugFor($('pTitle').value);lastGenerated=starterFor($('pMethod').value,$('pReturns').value,(()=>{try{return read('pParams');}catch{return [];}})());render();if(reset&&!rawError)show(0);},assertValid(){const problems=sync();if(problems.length){show(2);throw Error(problems[0]);}const n=getNormalize();if(n==='sort-int'&&$('pReturns').value!=='int[]')throw Error('Ignoring order requires int[] output.');if(n==='listnode-index'&&($('pReturns').value!=='ListNode'||params().length!==1||params()[0].type!=='ListNode'))throw Error('Node-index comparison requires one ListNode parameter and a ListNode return type.');},review};
}
