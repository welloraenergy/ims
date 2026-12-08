// Installable manifest only. No offline application mode or service worker.
(() => {
  const scope = new URL('./', location.href).href;
  const rolePage = /\/(admin|manager|superadmin)\.html$/.test(location.pathname);
  let blocked = true, verified = false, lost = false, checking = false;
  let user = null, sessionKnown = false, firebase = null, unsubscribe = null;
  let message = 'Checking connection to Firebase…';
  const style = document.createElement('style');
  style.textContent = 'html[data-ims-blocked] body > :not(#imsConnectionGate){visibility:hidden!important;pointer-events:none!important} #imsConnectionGate{position:fixed;inset:0;z-index:2147483647;background:#000;color:#fff;display:grid;place-content:center;text-align:center;padding:24px;font:16px system-ui;gap:12px}';
  document.head.appendChild(style);
  function render() {
    document.documentElement.toggleAttribute('data-ims-blocked', blocked);
    if (!document.body) return;
    let gate = document.getElementById('imsConnectionGate');
    if (!blocked) { gate?.remove(); return; }
    if (!gate) {
      gate = document.createElement('div'); gate.id = 'imsConnectionGate';
      gate.setAttribute('role','alert'); gate.setAttribute('aria-live','assertive');
      const label = document.createElement('div'); label.id = 'imsConnectionMessage'; gate.appendChild(label);
      const retry = document.createElement('button'); retry.type = 'button'; retry.id = 'imsConnectionRetry'; retry.textContent = 'Retry connection'; retry.style.cssText = 'background:#d3af36;color:#000;border:0;border-radius:8px;padding:10px 16px;font:600 14px system-ui;cursor:pointer'; retry.onclick = () => location.reload(); gate.appendChild(retry);
      document.body.appendChild(gate);
    }
    const label = gate.querySelector('#imsConnectionMessage'); if (label.textContent !== 'IMS — ' + message) label.textContent = 'IMS — ' + message;
  }
  function lock(reason) {
    if (verified && rolePage && !lost) {
      lost = true;
      unsubscribe?.();
      firebase?.terminate(firebase.db).catch(()=>{});
    }
    blocked = true; message = reason; render();
  }
  function unlock() {
    if (lost) { location.reload(); return; }
    verified = true; blocked = false; render();
  }
  render();
  new MutationObserver(() => { if (blocked && !document.getElementById('imsConnectionGate')) render(); }).observe(document.body,{childList:true});
  for (const event of ['click','submit','keydown','pointerdown','touchstart']) {
    document.addEventListener(event,e => { if ((blocked || !navigator.onLine) && !e.target.closest?.('#imsConnectionRetry')) { e.preventDefault(); e.stopImmediatePropagation(); } },{capture:true,passive:false});
  }
  async function cleanup() {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.filter(r => r.scope === scope).map(r => r.unregister()));
    }
    if ('caches' in window) {
      const names = await caches.keys();
      await Promise.all(names.filter(n => n.startsWith('wellora-ims-')).map(n => caches.delete(n)));
    }
    if (navigator.serviceWorker?.controller && navigator.onLine) { location.reload(); return false; }
    return true;
  }
  const timeout = (promise, ms=8000) => {
    let timer;
    return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Connection timeout')),ms);})]).finally(()=>clearTimeout(timer));
  };
  async function check() {
    if (!navigator.onLine) { lock('Internet connection required. Reconnect to continue.'); return; }
    if (lost) return;
    if (!firebase || !sessionKnown || checking) return;
    checking = true;
    try {
      if (rolePage) {
        if (!user) { lock('Sign in required.'); location.replace('./index.html'); return; }
        const snap = await timeout(firebase.getDocFromServer(firebase.doc(firebase.db,'users',user.uid)));
        if (!snap.exists() || snap.data().status !== 'active') { lock('Active Firebase account required.'); return; }
      } else {
        const response = await timeout(fetch('https://identitytoolkit.googleapis.com/v1/projects?key='+encodeURIComponent(firebase.key),{cache:'no-store'}));
        if (!response.ok) throw new Error('Firebase authentication unavailable');
      }
      if (!navigator.onLine) throw new Error('Offline');
      unlock();
    } catch (_) { lock('Live Firebase connection required. Reconnecting…'); }
    finally { checking = false; }
  }
  window.addEventListener('offline',()=>lock('Internet connection required. Reconnect to continue.'));
  window.addEventListener('online',()=>{if(lost) location.reload(); else check();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){ if(rolePage && verified && !lost){blocked=true;message='Checking connection to Firebase…';render();} check(); }});
  (async()=>{
    try {
      if (!await cleanup()) return;
      const [cfg,authSdk,store] = await Promise.all([import('./firebase-config.js'),import('https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js'),import('https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js')]);
      firebase={db:cfg.db,key:cfg.firebaseConfig.apiKey,doc:store.doc,getDocFromServer:store.getDocFromServer,terminate:store.terminate};
      authSdk.onAuthStateChanged(cfg.auth,next=>{
        unsubscribe?.(); user=next; sessionKnown=true;
        if(rolePage && next && !lost) unsubscribe=store.onSnapshot(store.doc(cfg.db,'users',next.uid),{includeMetadataChanges:true},snap=>{
          if(verified && (snap.metadata.fromCache || !snap.exists() || snap.data().status!=='active')) lock('Live Firebase connection required. Retry to reconnect.');
        },()=>lock('Live Firebase connection required. Retry to reconnect.'));
        check();
      });
      setInterval(check,30000);
    } catch (_) { lock('Unable to connect to Firebase. Reload when connected.'); }
  })();
})();
