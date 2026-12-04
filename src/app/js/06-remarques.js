// ---------- bulle « Envoyer une remarque » (maquette validée le 26/11/2026) ----------
// Seulement sur la page équipe Google (S.srv) : le message part dans le Google Doc « Remarques équipe »
// par le script (addRemark), sous la date du jour, au format « Prénom · séq. 308 · message ».
const RM_NAME_KEY = 'depouillement-prenom';
function remarkContext() {
  if (S.view === 'seq') { const s = S.byId[S.seqHash]; return s ? 'séq. ' + s.label : ''; }
  if (S.view === 'decor') { const d = decorStats(S.all).find(x => decorHash(x) === 'decor-' + S.decorSlug); return d ? d.name : ''; }
  return '';
}
function initRemarks() {
  if (document.getElementById('rmBtn') || !S.srv || !S.srv.addRemark) return;
  const ico = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8.5L6.5 21v-3.5H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z"/><path d="M7.5 9.5h9M7.5 13h5.5"/></svg>';
  document.body.insertAdjacentHTML('beforeend', `
    <button type="button" class="rmbtn" id="rmBtn" aria-label="Envoyer une remarque" aria-expanded="false">${ico}</button>
    <div class="rmbg" id="rmBg" hidden></div>
    <div class="rmpanel" id="rmPanel" role="dialog" aria-label="Envoyer une remarque" hidden>
      <div class="rmhead"><b>Envoyer une remarque</b><button type="button" class="rmx" id="rmClose" aria-label="Fermer">×</button></div>
      <div class="rmbody">
        <div class="rmok" id="rmOk" hidden>Envoyé, merci.</div>
        <label><span>Concerne (facultatif)</span><input id="rmAbout" autocomplete="off" placeholder="N° de séquence ou décor, ex. séq. 308"></label>
        <label><span>Message</span><textarea id="rmMsg" rows="4" placeholder="Ce qui est à corriger ou à savoir…"></textarea></label>
        <label id="rmNameBox"><span>Ton prénom</span><input id="rmName" autocomplete="given-name" placeholder="Mémorisé pour la prochaine fois"></label>
        <div class="rmwho" id="rmWho" hidden>Envoyé au nom de <b id="rmWhoName"></b> · <button type="button" class="rmlink" id="rmChange">changer</button></div>
        <div class="rmerr" id="rmErr" hidden></div>
        <button type="button" class="btn primary rmsend" id="rmSend">Envoyer</button>
        <span class="rmhint">Ton message s’ajoute au Doc « Remarques équipe » sur le Drive.</span>
      </div>
    </div>`);
  const $i = id => document.getElementById(id);
  const name = () => { try { return localStorage.getItem(RM_NAME_KEY) || ''; } catch (e) { return ''; } };
  const showName = editing => { const n = name(); const ask = editing || !n; $i('rmNameBox').hidden = !ask; $i('rmWho').hidden = ask; $i('rmWhoName').textContent = n; if (ask) $i('rmName').value = n; };
  const setOpen = open => {
    $i('rmPanel').hidden = !open; $i('rmBg').hidden = !open; $i('rmBtn').setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('rm-open', open);
    if (open) { $i('rmAbout').value = remarkContext(); $i('rmErr').hidden = true; $i('rmOk').hidden = true; showName(false); setTimeout(() => $i('rmMsg').focus(), 50); }
  };
  $i('rmBtn').addEventListener('click', () => setOpen($i('rmPanel').hidden));
  $i('rmClose').addEventListener('click', () => setOpen(false));
  $i('rmBg').addEventListener('click', () => setOpen(false));
  $i('rmChange').addEventListener('click', () => showName(true));
  $i('rmMsg').addEventListener('input', () => { $i('rmOk').hidden = true; });
  $i('rmSend').addEventListener('click', async () => {
    const msg = $i('rmMsg').value.trim();
    const who = ($i('rmNameBox').hidden ? name() : $i('rmName').value).trim();
    let about = $i('rmAbout').value.trim(); if (/^\d/.test(about)) about = 'séq. ' + about;
    const err = t => { $i('rmErr').textContent = t; $i('rmErr').hidden = false; };
    if (!who) return err('Indique ton prénom.');
    if (!msg) return err('Le message est vide.');
    const b = $i('rmSend'); b.disabled = true; b.textContent = 'Envoi…'; $i('rmErr').hidden = true;
    try {
      await S.srv.addRemark(who, about, msg);
      try { localStorage.setItem(RM_NAME_KEY, who); } catch (e) {}
      $i('rmMsg').value = ''; $i('rmOk').hidden = false; showName(false);
      if (window.matchMedia('(max-width: 760px)').matches) setTimeout(() => setOpen(false), 1400);
    } catch (e) {
      err('Message non envoyé : ' + (e && e.message ? e.message : 'erreur') + '. Ton texte est gardé, réessaie.');
    } finally { b.disabled = false; b.textContent = 'Envoyer'; }
  });
}
