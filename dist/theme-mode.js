(()=>{
 const key='bytequest.theme',valid=value=>['light','dark','system'].includes(value)?value:'system';
 let mode='system';try{mode=valid(localStorage.getItem(key));}catch{}
 const media=matchMedia('(prefers-color-scheme: dark)');
 function apply(){
  const effective=mode==='system'?(media.matches?'dark':'light'):mode;
  document.documentElement.dataset.theme=effective;
  document.documentElement.dataset.themePreference=mode;
  document.documentElement.style.colorScheme=effective;
  window.dispatchEvent(new CustomEvent('bytequest:theme',{detail:{mode,effective}}));
 }
 apply();
 media.addEventListener('change',()=>{if(mode==='system')apply();});
 window.bytequestTheme=value=>{mode=valid(value);try{localStorage.setItem(key,mode);}catch{}apply();};
 window.addEventListener('storage',event=>{if(event.key!==key&&event.key!==null)return;mode=valid(event.key===null?null:event.newValue);apply();});
})();
