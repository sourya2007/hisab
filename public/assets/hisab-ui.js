
(function(){
  function initDock(){
    const dock=document.querySelector('.hisab-dock');
    if(!dock) return;
    const page=document.body.dataset.hisabPage || '';
    dock.querySelectorAll('[data-dock]').forEach(el=>{
      if(el.dataset.dock===page || (page==='orders' && el.dataset.dock==='orders')){
        el.classList.add('is-active'); el.setAttribute('aria-current','page');
      }
    });
    const more=dock.querySelector('.hisab-dock-more');
    const menu=dock.querySelector('.hisab-more-menu');
    if(more && menu){
      more.addEventListener('click',()=>{
        const open=more.getAttribute('aria-expanded')==='true';
        more.setAttribute('aria-expanded',String(!open));
        menu.hidden=open;
      });
      document.addEventListener('click',e=>{
        if(!dock.contains(e.target)){more.setAttribute('aria-expanded','false');menu.hidden=true;}
      });
      document.addEventListener('keydown',e=>{
        if(e.key==='Escape'){more.setAttribute('aria-expanded','false');menu.hidden=true;more.focus();}
      });
    }
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',initDock);
  else initDock();
})();
