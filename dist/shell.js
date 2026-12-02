import {mountChat} from './chat.js?v=workbench-1';
import {mountLiveEvents} from './live-events.js?v=profile-2';
import {mountAccountDeletion} from './account-deletion.js?v=next-1';
import {mountPresence} from './presence.js';
import {accountCard} from './presence-model.js?v=social-1';
import {createFriendToasts} from './friend-alerts.js?v=profile-2';
import {createOnlineAlertGate} from './online-alert-gate.js?v=one-minute-1';
import {escapeHtml as h} from './community-model.js';
import {mountCloudHealthNotice} from './cloud-health.js?v=quiet-2';
export function mountShell(){
 const toggle=document.getElementById('profileMenuToggle'),menu=document.getElementById('profileMenu'),slot=document.getElementById('menuAccountSlot');let cloud=null,identity=null,epoch=0,timer,tracker=null,friends=null,chat=null,card=null,painted=null,notificationOwner=null;
 const toasts=createFriendToasts();
 const onlineAlertGate=createOnlineAlertGate();
 // All site pages share this navigation; only a server-verified library
 // admin role makes the link visible. The API checks that role again.
 const maintenanceLink=document.createElement('a');
 maintenanceLink.href='./maintenance.html';
 maintenanceLink.textContent='Site maintenance';
 maintenanceLink.dataset.adminLink='';
 maintenanceLink.hidden=true;
 menu.querySelector('a[href="./studio.html"]')?.after(maintenanceLink);
 // A narrowly scoped cache makes the recovery page available after a
 // connection drops; normal account/catalog/editor requests are never cached.
 if(typeof navigator!=='undefined'&&navigator.serviceWorker&&window.isSecureContext){
  navigator.serviceWorker.register('./runtime-sw.js?v=strict-1',{scope:'./'}).catch(()=>{});
 }
 // Administrator controls are hidden until authorization is confirmed by the server.
 function setAdmin(authorized){
  const show=Boolean(cloud?.user&&authorized===true);
  document.querySelectorAll('[data-admin-link]').forEach(link=>{link.hidden=!show;});
 }
 // Keep the original account dialog, backup and page-specific sign-out handlers.
 const accountButton=document.getElementById('accountBtn');
 const communityAccount=document.getElementById('communityAccount');
 const backupButton=document.getElementById('exportBtn');
 if(accountButton){accountButton.dataset.accountAction='settings';slot?.append(accountButton);}
 if(backupButton){backupButton.dataset.accountAction='backup';backupButton.textContent='Download backup';slot?.append(backupButton);}
 if(communityAccount){communityAccount.dataset.accountAction='logout';slot?.append(communityAccount);}
 const logoutButton=accountButton?document.createElement('button'):null;
 if(logoutButton){
  logoutButton.type='button';logoutButton.dataset.accountAction='logout';logoutButton.textContent='Log out';logoutButton.hidden=true;
  logoutButton.onclick=()=>{
   if(!cloud?.user)return;
   const signOut=document.getElementById('signOutBtn');
   if(!signOut||signOut.disabled)return;
   close();signOut.click();
  };
  slot?.append(logoutButton);
 }
 const themeChoices=menu.querySelector('.theme-choices');
 themeChoices?.remove();
 menu.querySelector('a[href="./leaderboard.html"]')?.remove();
 const cacheKey='bytequest.account-card';
 function paint(next){if(!next)return;const name=document.getElementById('menuName'),av=document.getElementById('menuAvatar');if(name.textContent!==next.name)name.textContent=next.name;
  if(!painted&&name.textContent===next.name&&av.firstElementChild?.getAttribute('src')===next.avatar){painted=next;return;}
  if(painted?.owner!==next.owner||painted?.avatarKey!==next.avatarKey){
   if(next.avatar){const img=document.createElement('img');img.src=next.avatar;img.alt='';img.referrerPolicy='no-referrer';img.onerror=()=>{if(av.firstChild===img)av.textContent=next.name.charAt(0).toUpperCase();};av.replaceChildren(img);}else av.textContent=next.name.charAt(0).toUpperCase();
  }painted=next;
 }
 try{const saved=JSON.parse(sessionStorage.getItem(cacheKey)||'null');if(saved&&typeof saved.owner==='string'&&typeof saved.name==='string'&&saved.name.length<=60&&Date.now()-(saved.capturedAt||saved.storedAt)<300000&&Date.now()>=saved.storedAt&&(!saved.avatar||/^https:\/\//.test(saved.avatar))){card=saved;identity=saved.owner;paint(card);}}catch{}
 document.documentElement.removeAttribute('data-account-pending');
 const tools=document.createElement('div');tools.className='header-tools';tools.innerHTML='<div class="friend-search"><input id="headerPeople" aria-label="Find friends by username or ID" placeholder="Find friends…" autocomplete="off" maxlength="50" aria-controls="headerResults" aria-expanded="false"><div id="headerResults" class="header-popover" hidden></div></div>';
 toggle.closest('.profile-dropdown').before(tools);
 // The header owns theme selection; the account menu stays focused on account actions.
 const themeSwitch=document.createElement('div');
 themeSwitch.className='header-theme-switch';
 themeSwitch.setAttribute('role','group');
 themeSwitch.setAttribute('aria-label','Color theme');
 themeSwitch.innerHTML='<button type="button" data-header-theme="light" aria-label="Light mode" title="Light mode" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42m0-14.14-1.42 1.42m-11.3 11.3-1.42 1.42"/></svg></button><button type="button" data-header-theme="dark" aria-label="Dark mode" title="Dark mode" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20.9 13.35A9 9 0 0 1 10.65 3.1 9 9 0 1 0 20.9 13.35Z"/></svg></button>';
 tools.append(themeSwitch);
 const headerChoices=[...themeSwitch.querySelectorAll('[data-header-theme]')];
 function syncTheme(){
  const {theme}=document.documentElement.dataset;
  headerChoices.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.headerTheme===theme)));
 }
 headerChoices.forEach(b=>b.onclick=()=>{window.bytequestTheme(b.dataset.headerTheme);syncTheme();});
 window.addEventListener('bytequest:theme',syncTheme);
 syncTheme();
 const cloudHealth=mountCloudHealthNotice(document,tools);
 const $=id=>document.getElementById(id),search=$('headerPeople'),results=$('headerResults');
 function close(){menu.hidden=true;toggle.setAttribute('aria-expanded','false');}
 function hidePanels(){results.hidden=true;search.setAttribute('aria-expanded','false');}
 function openInbox(){close();results.hidden=true;return chat?.openUpdates();}
 search.oninput=()=>{clearTimeout(timer);const query=search.value.trim(),ticket=++epoch;results.hidden=!query;search.setAttribute('aria-expanded',String(!!query));if(!query)return;results.textContent=!cloud?.user?'Sign in to find friends.':query.length<2?'Type at least two characters.':'Searching…';if(!cloud?.user||query.length<2)return;timer=setTimeout(async()=>{try{const r=await cloud.request('search',{query});if(ticket!==epoch)return;results.innerHTML=r.users.length?r.users.map(p=>'<a class="friend-result" href="./community.html#user/'+encodeURIComponent(p.username)+'"><strong>'+h(p.display_name)+'</strong><small>@'+h(p.username)+'</small></a>').join(''):'No matching profiles.';}catch(e){if(ticket===epoch)results.textContent=e.message;}},300);};
 toggle.onclick=()=>{hidePanels();menu.hidden=!menu.hidden;toggle.setAttribute('aria-expanded',String(!menu.hidden));};
 document.addEventListener('click',e=>{if(!e.target.closest('.profile-dropdown'))close();if(!e.target.closest('.header-tools'))hidePanels();});document.addEventListener('keydown',e=>{if(e.key==='Escape'){close();hidePanels();}});
 menu.querySelectorAll('a').forEach(a=>a.addEventListener('click',close));
 return {connect(c){cloud=c;c.onHealth=signal=>cloudHealth.update(signal);setAdmin(false);mountAccountDeletion(c);tracker=mountPresence(c);chat=mountChat(c,{notify:(friend,options)=>typeof friend==='string'?alert(friend):toasts.show(friend,options)});friends=mountLiveEvents(c,{onBatch:batch=>{chat.unread(batch.unread,batch.updatesUnread);chat.signals(batch.chatSignals);for(const item of batch.announcements||[])chat.receiveAnnouncement(item);for(const event of batch.events||[]){if(event.kind==='friend_online'){
   // Only currently active recipients see ephemeral online alerts. The backend
   // has already checked recipient and actor presence; this guards tab resumes.
   if(document.visibilityState==='visible'&&document.hasFocus()&&onlineAlertGate.accept(event.actor))toasts.show(event.actor);
  }else if(event.kind==='message')chat.receive(event);}},onResume:()=>chat.resume()});const before=c.onBeforeSignOut;c.onBeforeSignOut=()=>{before?.();friends.setOwner(null);chat.setOwner(null);toasts.clear();};},openChat(target){return chat?.open(target);},openInbox,focusSearch(){search.focus();},setAdmin,setAccount(user,profile){
  // Cached names/photos are presentation only; verified Firebase identity still gates every API call.
  const resolved=cloud?.loginReady||cloud?.session?.ready;if(!user&&!resolved)return;
  const owner=user?.id||null,changed=identity!==owner;cloudHealth.setOwner(owner);onlineAlertGate.setOwner(owner);if(changed){identity=owner;epoch++;hidePanels();results.replaceChildren();if(card?.owner!==owner){card=null;painted=null;}}
  menu.dataset.signedIn=String(!!user);
  if(logoutButton)logoutButton.hidden=!user;
  if(communityAccount)communityAccount.dataset.accountAction=user?'logout':'signin';
  document.querySelectorAll(".delete-menu-button").forEach(b=>b.hidden=!user);tracker?.setOwner(user);
  chat?.setOwner(user);friends?.setOwner(user);if(changed||!user)toasts.clear();
  if(!user){setAdmin(false);card=null;painted=null;try{sessionStorage.removeItem(cacheKey);}catch{}$('menuName').textContent='Account';$('menuAvatar').textContent='A';return;}
  card=accountCard(user,profile,card);paint(card);try{sessionStorage.setItem(cacheKey,JSON.stringify(card));}catch{}
 }};
}
