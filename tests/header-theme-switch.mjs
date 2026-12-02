import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync('dist/theme-mode.js','utf8');
function boot(saved,dark=false,blocked=false){
 const root={dataset:{},style:{}},media={matches:dark},listeners={},events=[];
 let stored=saved,mediaChange;
 const window={addEventListener(type,fn){listeners[type]=fn;},dispatchEvent(e){events.push(e.detail);}};
 runInNewContext(source,{document:{documentElement:root},window,
  localStorage:{getItem(){if(blocked)throw Error('blocked');return stored;},setItem(key,value){if(blocked)throw Error('blocked');assert.equal(key,'bytequest.theme');stored=value;}},
  matchMedia(){return Object.assign(media,{addEventListener(type,fn){mediaChange=fn;}});},
  CustomEvent:class{constructor(type,{detail}){this.type=type;this.detail=detail;}}
 });
 return {root,window,events,get stored(){return stored;},os(value){media.matches=value;mediaChange();},storage(key,newValue){listeners.storage({key,newValue});}};
}
let t=boot(null,true);
assert.equal(t.root.dataset.theme,'dark');
assert.equal(t.root.dataset.themePreference,'system');
t.window.bytequestTheme('light');
assert.equal(t.stored,'light');
assert.equal(t.root.style.colorScheme,'light');
t.os(true);assert.equal(t.root.dataset.theme,'light');
t.window.bytequestTheme('dark');
assert.equal(t.root.dataset.theme,'dark');
assert.equal(t.stored,'dark');
assert.equal(boot(t.stored,false).root.dataset.theme,'dark','Navigation restores saved choice');
t.window.bytequestTheme('system');
assert.equal(t.root.dataset.themePreference,'system');
t.os(false);assert.equal(t.root.dataset.theme,'light');
t.storage('bytequest.theme','dark');assert.equal(t.root.dataset.theme,'dark');
t.storage('unrelated','light');assert.equal(t.root.dataset.theme,'dark');
t.storage('bytequest.theme',null);assert.equal(t.root.dataset.theme,'light');
assert.equal(t.events.at(-1).mode,'system');
assert.equal(boot('invalid',false).root.dataset.themePreference,'system');
const restricted=boot(null,false,true);restricted.window.bytequestTheme('dark');assert.equal(restricted.root.dataset.theme,'dark');
const shell=readFileSync('dist/shell.js','utf8'),css=readFileSync('dist/premium-ui-polish.css','utf8');
assert.ok(shell.includes('data-header-theme="light"')&&shell.includes('data-header-theme="dark"'));
assert.ok(shell.includes('tools.append(themeSwitch)'));
assert.ok(shell.includes("window.addEventListener('bytequest:theme',syncTheme)"));
assert.ok(shell.includes("themeChoices?.remove()"),'Remove legacy duplicate theme settings');
assert.ok(css.includes('.header-theme-switch button[aria-pressed="true"]'));
assert.ok(css.includes('.header-theme-switch button:focus-visible'));
for(const [page,entry] of [['index','app'],['community','community'],['leaderboard','leaderboard'],['studio','studio-page']]){
 const html=readFileSync('dist/'+page+'.html','utf8');
 assert.ok(html.includes('theme-mode.js?v=theme-switch-1'));
 assert.ok(html.includes('monochrome=1&amp;theme-switch=1&amp;account-menu=1'));
 const menu=html.match(/<div id="profileMenu" hidden>[\s\S]*?<div id="menuAccountSlot"><\/div><\/div>/)[0];
 assert.ok(!menu.includes('data-theme-choice'),'No duplicate theme controls');
 assert.ok(!menu.includes('href="./leaderboard.html"'),'No duplicate leaderboard navigation');
 if(page==='community'){
  assert.ok(!menu.includes('Manage creators'),'Preserve existing profile-only omission');
 }else{
  assert.ok(menu.includes('href="./community.html#roles" data-admin-link hidden>Manage creators'),'Creator management starts hidden until verified administrator access');
 }
 assert.equal(html.match(/data-bq-app="([^"]+)"/)[1],html.match(/<link rel="modulepreload" href="([^"]+)"/)[1]);
 assert.ok(readFileSync('dist/'+entry+'.js','utf8').includes('shell.js?v=quiet-2&online-alerts=1&theme-switch=1'));
}
console.log('PASS: shared top-bar theme switch, persistence, system preference, cross-tab sync and accessibility.');

assert.ok(shell.includes('if(!cloud?.user)return;'));
assert.ok(shell.includes('close();signOut.click();'),'Use existing protected page sign-out flow');
assert.ok(shell.includes('if(logoutButton)logoutButton.hidden=!user;'));
assert.ok(css.includes('#profileMenu [hidden]{display:none!important}'));
assert.ok(css.includes('[data-account-action="logout"]::before'));
const app=readFileSync('dist/app.js','utf8');
assert.ok(app.includes('const synced=await syncCloud();'),'Retain sync-before-sign-out');
assert.ok(app.includes('if(!window.confirm(message))return;'),'Retain unsynced progress warning');
assert.ok(app.includes('user?"Account settings":"Sign in with Google"'));
assert.ok(readFileSync('dist/account-deletion.js','utf8').includes('Verify and delete account'));
console.log('PASS: compact account menu, existing logout protection and role-gated links.');
