/**
 * ARCANUM · private online lobby and accessible client-side table.
 * Separate from the legacy offline GameEngine; never mutates offline state.
 */
(function (root) {
  'use strict';
  const Room = root.ArcanumPrivateRoom;
  const Cards = root.ArcanumCards;
  const Rules = root.ArcanumRules;
  const Core = root.ArcanumGameCommands;
  const Presentation = root.ArcanumMatchPresentation;
  const Game = root.GameEngine;
  let session = null;
  let info = null;
  let pending = false;
  let lastSequence = -1;
  let lastLogRoom = null;
  let recoveryBusy = false;
  let automatic = null;
  const Link = root.ArcanumRoomLink;
  const renderedEvents = new Set();

  const el = id => document.getElementById(id);
  function show(id, value) { if (el(id)) el(id).hidden = !value; }
  function text(id, value) { if (el(id)) el(id).textContent = String(value == null ? '' : value); }
  function message(value) {
    text('online-message', value);
    pending = false;
  }
  function clear(id) { const target = el(id); if (target) target.replaceChildren(); }
  function item(id, content) {
    const li = document.createElement('li');
    li.textContent = content;
    el(id).appendChild(li);
  }
  function rosterName(id) {
    const player = info && info.roster.find(p => p.id === id);
    return player ? player.name : 'Spieler';
  }
  function active() {
    const view = info && info.view;
    return view && view.players[view.activePlayerIdx] &&
      view.players[view.activePlayerIdx].id === info.playerId;
  }
  function myHand() {
    const player = info && info.view && info.view.players.find(p => p.id === info.playerId);
    return player && Array.isArray(player.hand) ? player.hand : [];
  }
  function legalIndices() {
    if (!active() || info.view.phase !== 'playing') return [];
    const view = info.view;
    const hand = myHand().map(uid => Cards.DECK_BY_UID[uid]);
    if (hand.some(card => !card)) return [];
    return Rules.legalCardIndices(hand, {
      mode: view.mode, leadSuit: view.leadSuit,
      freeLead: view.oracleUid === 'major-4',
      trumpBan: view.trumpBan === view.activePlayerIdx,
      mustPlayHighest: view.forcedPlayer === view.activePlayerIdx
    });
  }
  function button(label, attr, value, disabled) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'ghost-button';
    control.textContent = label;
    control.dataset[attr] = String(value);
    control.disabled = Boolean(disabled);
    return control;
  }
  function renderTable() {
    const view = info && info.view;
    show('online-table', Boolean(view));
    if (!view) return;
    text('online-round', 'Runde ' + view.round + '/' + view.maxRounds + ' · ' + view.mode.toUpperCase());
    text('online-turn', view.phase === 'bidding' ? 'Vision: ' + rosterName(view.players[view.activePlayerIdx].id)
      : view.phase === 'playing' ? 'Am Zug: ' + rosterName(view.players[view.activePlayerIdx].id)
      : view.phase === 'priestess' ? 'Hohepriesterin: ' + rosterName(view.pendingPriestess.playerId)
      : view.phase === 'roundOver' ? 'Runde abgeschlossen' : 'Partie beendet');
    const oracle = view.oracleUid && Cards.DECK_BY_UID[view.oracleUid];
    text('online-hud-oracle', oracle ? 'Weltgesetz: ' + oracle.name : 'Ohne Orakel');
    clear('online-players');
    view.players.forEach((p, index) => {
      const li = document.createElement('li');
      li.className = 'online-scorecard';
      if (p.id === info.playerId) li.classList.add('is-self');
      const onTurn = (view.phase === 'playing' || view.phase === 'bidding') && index === view.activePlayerIdx;
      if (onTurn) li.classList.add('is-active');
      const header = document.createElement('div');
      header.className = 'online-scorecard-heading';
      const playerName = document.createElement('strong');
      playerName.textContent = rosterName(p.id);
      const tag = document.createElement('span');
      tag.className = 'online-scorecard-tag';
      tag.textContent = p.id === info.playerId ? 'Du' : onTurn ? 'Am Zug' : 'Mitspieler';
      header.append(playerName, tag);
      const stats = document.createElement('dl');
      stats.className = 'online-scorecard-stats';
      for (const [label, value, highlight] of [
        ['Stiche', Presentation.number(p.won), true],
        ['Vision', p.bid == null ? '–' : Presentation.number(p.bid), false],
        ['Karma', Presentation.number(p.score), true],
        ['Karten', Presentation.number(p.cardsRemaining), false]
      ]) {
        const metric = document.createElement('div');
        if (highlight) metric.classList.add('is-highlight');
        const dt = document.createElement('dt');
        dt.textContent = label;
        const dd = document.createElement('dd');
        dd.textContent = value;
        metric.append(dt, dd);
        stats.appendChild(metric);
      }
      const progress = document.createElement('div');
      progress.className = 'online-scorecard-progress';
      const meter = document.createElement('span');
      meter.className = 'online-scorecard-progress-fill';
      const ratio = p.bid > 0 ? Math.min(1, p.won / p.bid) : 0;
      meter.style.width = Math.max(0, ratio * 100) + '%';
      progress.appendChild(meter);
      const explanation = document.createElement('p');
      explanation.className = 'online-scorecard-context';
      explanation.textContent = p.bid == null ? 'Vision noch offen'
        : p.bid === 0 ? (p.won === 0 ? 'Null-Ansage bisher gehalten' : 'Null-Ansage verfehlt')
        : 'Stiche / Vision: ' + Presentation.number(p.won) + ' / ' + Presentation.number(p.bid);
      li.append(header, stats, progress, explanation);
      el('online-players').appendChild(li);
    });
    const trick = view.currentTrick.length
      ? view.currentTrick
      : view.lastTrick ? view.lastTrick.cards : [];
    text('online-trick-label', view.currentTrick.length ? 'Aktueller Stich'
      : view.lastTrick ? 'Letzter Stich (aufgedeckt)' : 'Noch keine Karte gespielt');
    const resolved = view.lastTrick;
    if (resolved) {
      const winningCard = resolved.cards.find(p => p.playerIdx === resolved.winnerIdx);
      const displayName = rosterName(view.players[resolved.winnerIdx].id);
      const card = winningCard && Cards.DECK_BY_UID[winningCard.uid];
      const detail = resolved.destroyed ? 'Turm zerstört den Stich – keine Punkte'
        : resolved.foolBeatWorld ? 'Narr entthront die Welt'
        : resolved.cancelled ? 'Hierophant: Effekte aus, Kartenwert entscheidet'
        : resolved.deathHalf ? 'Tod: halber Stich' : 'höchster gültiger Kartenrang';
      const prefix = view.currentTrick.length ? 'Vorheriger Stich: ' : '';
      text('online-trick-winner', prefix + (resolved.won === 0
        ? 'Kein Stichpunkt · ' + detail + ' · rechnerisch: ' + displayName
        : 'Stich gewonnen: ' + displayName + (card ? ' · ' + card.name : '') +
          ' · ' + detail));
    } else text('online-trick-winner', 'Noch kein Stich entschieden.');
    clear('online-trick');
    trick.forEach(entry => {
      const block = document.createElement('div');
      block.className = 'online-trick-card';
      if (!view.currentTrick.length && resolved &&
          resolved.won > 0 && entry.playerIdx === resolved.winnerIdx) {
        block.classList.add('is-winner');
      }
      const caption = document.createElement('small');
      caption.textContent = rosterName(view.players[entry.playerIdx].id);
      block.appendChild(caption);
      const card = entry.uid ? Cards.DECK_BY_UID[entry.uid] : Cards.CONCEALED_CARD;
      if (!view.currentTrick.length && resolved && entry.uid && Rules.describeTrickCard && card) {
        const explanation = document.createElement('small');
        explanation.className = 'online-trick-explanation';
        explanation.textContent = Rules.describeTrickCard(card, {
          mode: view.mode, oracleUid: view.oracleUid,
          leadSuit: resolved.leadSuit, cancelled: resolved.cancelled
        });
        block.appendChild(explanation);
      }
      if (card) {
        const artwork = document.createElement('div');
        artwork.innerHTML = Game.cardMarkup(card);
        block.appendChild(artwork);
      }
      el('online-trick').appendChild(block);
    });
    clear('online-bids');
    const myTurn = active() && !info.ended && !info.paused && !info.pendingAction;
    show('online-bid-panel', view.phase === 'bidding');
    if (view.phase === 'bidding') {
      const max = Rules.cardsPerPlayer(view.mode, view.round, view.players.length);
      for (let i = 0; i <= max; i++) el('online-bids').appendChild(
        button(String(i), 'onlineBid', i, !myTurn || pending));
    }
    clear('online-hand');
    const legal = legalIndices();
    myHand().forEach((uid, index) => {
      const card = Cards.DECK_BY_UID[uid];
      if (!card) return;
      const holder = document.createElement('div');
      holder.className = 'online-hand-card';
      holder.innerHTML = Game.cardMarkup(card, {
        tag: 'button',
        attributes: 'type="button" data-online-play="' + uid + '"' +
          (myTurn && view.phase === 'playing' && legal.includes(index) && !pending ? '' : ' disabled'),
        extraClass: 'hand-card'
      });
      el('online-hand').appendChild(holder);
    });
    show('online-priestess', view.phase === 'priestess');
    if (view.phase === 'priestess') {
      const chosen = view.players.find(p => p.id === info.playerId);
      const isChoosing = !info.ended && !info.paused && !info.pendingAction && !pending && chosen && view.pendingPriestess &&
        view.pendingPriestess.playerId === info.playerId;
      const max = Rules.cardsPerPlayer(view.mode, view.round, view.players.length);
      el('online-priestess-minus').disabled = !isChoosing || chosen.bid <= 0;
      el('online-priestess-plus').disabled = !isChoosing || chosen.bid >= max;
    }
    clear('online-scores');
    (view.roundSummary || []).forEach(p => item('online-scores',
      rosterName(p.playerId) + ': ' + (p.points >= 0 ? '+' : '') + p.points +
      ' · Gesamt ' + p.score));
    show('online-score-panel', view.phase === 'roundOver' || view.phase === 'gameOver');
    show('online-next', info.role === 'host' && view.phase === 'roundOver' && !info.ended && !info.paused);
    renderLog();
  }
  function renderLog() {
    const container = el('online-log');
    if (!container || !Presentation || !info) return;
    const history = Array.isArray(info.history) ? info.history : [];
    const room = info.roomId || 'unknown';
    if (room !== lastLogRoom || (history.length === 0 && renderedEvents.size > 0)) {
      lastLogRoom = room;
      renderedEvents.clear();
      container.replaceChildren();
    }
    const wasAtBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 80;
    const desired = history.map(e => e.sequence + ':' + e.eventIndex);
    const oldKeys = [...renderedEvents];
    if (oldKeys.some((key, index) => desired[index] !== key)) {
      renderedEvents.clear(); container.replaceChildren();
    }
    for (const event of history) {
      const key = event.sequence + ':' + event.eventIndex;
      if (renderedEvents.has(key)) continue;
      const line = Presentation.formatEvent(event, { roster: info.roster, view: info.view, cards: Cards });
      if (!line) continue;
      renderedEvents.add(key);
      const li = document.createElement('li');
      li.className = 'online-log-entry online-log-' + line.tone;
      const seq = document.createElement('span');
      seq.className = 'online-log-sequence';
      seq.textContent = '#' + event.sequence;
      const body = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = line.title;
      const description = document.createElement('span');
      description.textContent = line.detail || '';
      body.append(title, description);
      li.append(seq, body);
      container.appendChild(li);
    }
    while (container.children.length > 180) container.firstElementChild.remove();
    if (wasAtBottom) container.scrollTop = container.scrollHeight;
  }
  function renderRecovery() {
    const host = info && info.role === 'host';
    const guest = info && info.role === 'guest';
    const recovering = info && !info.ended && (info.paused || info.connectionState === 'LOST');
    const missing = host && recovering ? info.roster.filter(p => p.id !== 'host' && !p.connected) : [];
    show('online-rejoin-panel', Boolean(recovering || (info && info.ended)));
    show('online-rejoin-host', Boolean(missing.length));
    show('online-rejoin-guest', Boolean(guest && recovering && info.connectionState === 'LOST'));
    const selector = el('online-rejoin-seat');
    const previous = selector.value;
    selector.replaceChildren();
    for (const p of missing || []) {
      const option = document.createElement('option');
      option.value = p.id; option.textContent = p.name; selector.appendChild(option);
    }
    if ([...selector.options].some(o => o.value === previous)) selector.value = previous;
    el('online-rejoin-offer').disabled = recoveryBusy || !missing.length;
    el('online-rejoin-join').disabled = recoveryBusy;
    el('online-rejoin-accept').disabled = recoveryBusy;
    const state = info && info.connectionState;
    text('online-rejoin-status', !info ? '' : info.ended ? 'Partie nicht wiederherstellbar · ' + (info.endReason || 'Abgebrochen') :
      state === 'LOST' ? 'Verbindung verloren. Dein Sitz bleibt reserviert.' :
      state === 'AUTHENTICATING' ? 'Sitzidentität wird geprüft …' :
      state === 'SYNCING' ? 'Spielstand und Chronik werden synchronisiert …' :
      state === 'SIGNALING' ? 'Wieder verbinden: Antwort an den Host senden.' :
      recovering ? 'Partie pausiert. Warte auf alle getrennten Spieler.' : '');
    if (info && info.historyTruncated) text('online-rejoin-history', 'Ältere Ereignisse fehlen; der aktuelle Spielstand ist vollständig.');
    else text('online-rejoin-history', '');
    updateRecoveryClock();
  }
  function updateRecoveryClock() {
    const remaining = info && info.paused && info.deadline ? Math.max(0, Math.ceil((info.deadline - Date.now()) / 1000)) : null;
    text('online-rejoin-clock', remaining === null ? '' :
      'Restzeit: ' + Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0'));
  }
  function render() {
    const isHost = info && info.role === 'host';
    const isGuest = info && info.role === 'guest';
    show('online-host-actions', Boolean(isHost && !info.started && !info.ended));
    show('online-guest-actions', Boolean(isGuest && !info.started && !info.ended));
    el('online-start').disabled = !isHost || info.started || info.ended ||
      info.roster.length !== info.seats || !info.roster.every(p => p.ready && p.connected);
    el('online-invite').disabled = !isHost || info.started || info.ended ||
      info.roster.length >= info.seats;
    el('online-ready').disabled = !isGuest || !info.playerId || info.ended;
    const ready = isGuest && info.roster.find(p => p.id === info.playerId)?.ready;
    text('online-ready', ready ? 'Nicht bereit' : 'Bereit');
    text('online-connection', !info ? 'Noch keine Verbindung' :
      info.ended ? 'Partie nicht wiederherstellbar' : info.paused ? 'Verbindung verloren · Partie pausiert' : info.started ? 'Partie aktiv' :
      (isHost ? 'Raum ' + info.roomId.slice(0, 8) : 'Mit Host verbinden') +
      ' · ' + info.roster.filter(p => p.connected).length + '/' + info.seats + ' verbunden');
    clear('online-roster');
    if (info) info.roster.forEach(p => item('online-roster',
      p.name + (p.id === info.playerId ? ' (du)' : '') +
      ' · ' + (p.connected ? p.ready ? 'bereit' : 'verbunden' : 'ausstehend')));
    if (info && info.view && info.view.sequence !== lastSequence) {
      pending = false;
      lastSequence = info.view.sequence;
    }
    renderRecovery();
    renderTable();
    const autoHost=automatic && automatic.role==='host';
    show('online-link-share',Boolean(autoHost && automatic.url && !info?.started && !info?.ended));
    el('online-link-create').disabled=Boolean(automatic || (info?.started&&!info?.ended));
    el('online-link-join').disabled=Boolean(automatic || (info?.started&&!info?.ended));
    show('online-manual-fields',!automatic || el('online-manual-toggle').checked || Boolean(info?.paused));
    show('online-invite',!automatic || el('online-manual-toggle').checked);
    show('online-accept',!automatic || el('online-manual-toggle').checked);
  }
  function changed(value) {
    const restored = info && info.roomId === value.roomId && info.paused && !value.paused && !value.ended && value.started;
    info = value;
    if(automatic && automatic.role==='guest' && value.connectionState==='CONNECTED' && value.playerId){
      clearTimeout(automatic.timer); automatic.relay?.close(); automatic.relay=null;
      text('online-link-status','Verbunden. Wähle Bereit.');
    }
    if(automatic && automatic.role==='host'){
      for(const [id,job] of automatic.jobs){
        if(job.slot && value.roster.some(p=>p.id==='p-'+job.slot&&p.connected)){
          clearTimeout(job.timer);automatic.jobs.delete(id);
        }
      }
      if(value.started||value.ended){automatic.relay?.close();automatic.relay=null;}
    }
    if (restored) message('Partie wiederhergestellt. Alle Spieler sind wieder verbunden.');
    render();
  }
  function fault(error) { message(typeof error === 'string' ? error : error.message); render(); }
  async function guarded(fn) {
    try { await fn(); } catch (error) { fault(error); }
  }
  function iceDiagnostic(data) {
    const counts = data.counts || {};
    if (data.stage === 'gathered') {
      const via = Number(counts.relay) ? 'TURN-Relay vorhanden'
        : Number(counts.srflx) ? 'Öffentliche STUN-Adresse erkannt'
        : 'Nur lokale Host-Adressen erkannt';
      text('online-ice-diagnostics', via + ' · ICE: lokal ' + (counts.host || 0) +
        ', STUN ' + (counts.srflx || 0) + ', TURN ' + (counts.relay || 0) +
        (data.complete ? '' : '. Zeitlimit: Server ggf. nicht erreichbar.'));
    } else if (data.stage === 'selected-pair') {
      text('online-ice-diagnostics', 'P2P-Verbindung aktiv: lokal ' +
        (data.local || 'unbekannt') + ', Gegenstelle ' + (data.remote || 'unbekannt') +
        (data.protocol ? ' · ' + data.protocol.toUpperCase() : ''));
    } else if (data.stage === 'stun-error') {
      text('online-ice-diagnostics', 'ICE-Server meldet ein Problem (Code ' +
        (data.code || '?') + '). Prüfe UDP/Firewall, STUN-Adressen oder einen optionalen TURN-Relay.');
    } else if (data.stage === 'ice-state' && data.state === 'failed') {
      text('online-ice-diagnostics', 'ICE fehlgeschlagen: STUN allein kann restriktive NATs nicht verbinden. Optional TURN konfigurieren.');
    } else if (data.stage === 'connection-state' && data.state === 'failed') {
      text('online-ice-diagnostics', 'Keine direkte Verbindung möglich. TURN-Relay oder Netzwerkkonfiguration erforderlich.');
    }
  }
  function options() {
    return { rules: Rules, cards: Cards, name: el('online-name').value,
      useStun: el('online-stun').checked,
      stunUrls: el('online-stun-urls').value,
      turnUrl: el('online-turn-url').value.trim(),
      turnUsername: el('online-turn-user').value,
      turnCredential: el('online-turn-password').value,
      onChange: changed, onError: fault, onDiagnostic: iceDiagnostic };
  }
  function act(command) {
    if (!session || !info || !info.view || info.ended || info.paused || info.pendingAction || pending) return;
    try {
      pending = true;
      session.action(command);
      pending = false; // Guest coordinator owns the pending request across disconnects.
      render();
    } catch (error) { fault(error); }
  }
  function stopAutomatic(){
    const a=automatic;automatic=null;
    if(!a)return;
    clearTimeout(a.timer);
    for(const job of a.jobs.values())clearTimeout(job.timer);
    a.relay?.close();
  }
  function relayFailure(a,detail){
    if(automatic!==a)return;
    const owner=a.owner;
    if(a.role==='host'&&owner){
      for(const job of a.jobs.values())if(job.code)try{owner.cancelInvite(job.code);}catch(_){}
    }
    if(a.role==='guest'&&a.owner&&info?.connectionState!=='CONNECTED'){
      a.owner.close();if(session===a.owner){session=null;info=null;}
    }
    stopAutomatic();
    text('online-link-status',detail+' · Manuelle Verbindung weiterhin möglich.');
    render();
  }
  function current(a){return automatic===a;}
  async function createLink(){
    if(automatic||info?.started&&!info?.ended)return;
    const server=Link.endpoint(el('online-link-server').value);
    const a={role:'host',jobs:new Map(),relay:null,owner:null,url:null};
    automatic=a;render();
    try{
      const ident=await Link.identity();
      if(!current(a))return;
      if(session)session.close();
      lastSequence=-1;
      session=Room.createHost({...options(),mode:el('online-mode').value,seats:Number(el('online-seats').value)});
      a.owner=session;
      const owner=session;
      async function receive(m){
        if(!current(a))return;
        if(m.type==='join'){
          if(a.jobs.has(m.id))return;
          const job={code:null,slot:null,timer:null};a.jobs.set(m.id,job);
          try{
            const offer=await owner.invite();
            if(!current(a)||a.jobs.get(m.id)!==job){owner.cancelInvite(offer);return;}
            job.code=offer;job.slot=root.ArcanumRTC.signal(offer,'offer').slotId;
            job.timer=setTimeout(()=>{
              if(a.jobs.get(m.id)!==job)return;
              a.jobs.delete(m.id);owner.cancelInvite(offer);
              try{a.relay?.send({type:'reject',id:m.id});}catch(_){}
              text('online-link-status','Verbindung eines Gastes abgelaufen. Link erneut öffnen.');
            },90000);
            a.relay.send({type:'offer',id:m.id,code:offer});
          }catch(_){
            clearTimeout(job.timer);a.jobs.delete(m.id);
            if(job.code)owner.cancelInvite(job.code);
            try{a.relay?.send({type:'reject',id:m.id});}catch(_){}
            text('online-link-status','Gast konnte nicht verbunden werden oder Raum ist voll.');
          }
        }else if(m.type==='answer'){
          const job=a.jobs.get(m.id);
          if(!job||!job.code)return;
          try{
            const answer=root.ArcanumRTC.signal(m.code,'answer');
            const offer=root.ArcanumRTC.signal(job.code,'offer');
            if(answer.roomId!==offer.roomId||answer.slotId!==offer.slotId)throw Error('Falsche Antwort');
            await owner.acceptAnswer(m.code);
          }catch(_){
            clearTimeout(job.timer);a.jobs.delete(m.id);owner.cancelInvite(job.code);
            try{a.relay?.send({type:'reject',id:m.id});}catch(_){}
          }
        }else if(m.type==='left'){
          // Closing the signaling socket after successful negotiation must not
          // disconnect an established WebRTC seat. Timeout handles abandoned offers.
        }else if(m.type==='error')relayFailure(a,'Signaling-Fehler');
      }
      const relay=await Link.connect({server,room:ident.room,hello:{type:'host',secret:ident.secret,seats:owner.getInfo().seats},
        onMessage:m=>void receive(m),onClose:()=>relayFailure(a,'Signaling getrennt')});
      if(!current(a)){relay.close();return;}
      a.relay=relay;
      a.url=Link.link(location.href,server,ident.room);
      el('online-link-output').value=a.url;
      try{localStorage.setItem('arcanum.signaling.endpoint',server);}catch(_){}
      text('online-link-status','Raum offen. Teile denselben Link mit allen Gästen.');
      render();
    }catch(error){relayFailure(a,error.message);}
  }
  async function joinLink(){
    if(automatic||info?.started&&!info?.ended)return;
    const target=Link.parse(el('online-link-input').value,location.href);
    const a={role:'guest',jobs:new Map(),relay:null,owner:null};
    automatic=a;render();
    try{
      if(session)session.close();session=null;info=null;lastSequence=-1;
      text('online-link-status','Verbindung wird automatisch aufgebaut …');
      const opts=options();
      const relay=await Link.connect({server:target.server,room:target.room,hello:{type:'join'},
        onClose:()=>{if(current(a)&&info?.connectionState!=='CONNECTED')relayFailure(a,'Signaling getrennt');},
        onMessage:async m=>{
          if(!current(a))return;
          if(m.type==='error'){relayFailure(a,'Raum nicht verfügbar oder voll');return;}
          if(m.type!=='offer'||a.received)return;
          a.received=true;
          try{
            const guest=await Room.join({...opts,code:m.code,
              onChange:value=>{if(current(a)||session===a.owner)changed(value);}});
            if(!current(a)){guest.close();return;}
            session=guest;a.owner=guest;
            a.relay.send({type:'answer',code:guest.answerCode});render();
          }catch(error){relayFailure(a,error.message);}
        }});
      if(!current(a)){relay.close();return;}
      a.relay=relay;
      a.timer=setTimeout(()=>{
        if(current(a)&&info?.connectionState!=='CONNECTED'){
          relayFailure(a,'WebRTC-Zeitlimit (STUN/TURN prüfen)');
        }
      },90000);
    }catch(error){relayFailure(a,error.message);}
  }
  function install() {
    if (!el('online-lobby')) return;
    setInterval(updateRecoveryClock, 1000);
    try{el('online-link-server').value=localStorage.getItem('arcanum.signaling.endpoint')||'';}catch(_){}
    if(new URLSearchParams(location.hash.slice(1)).has('room')){
      try{
        const target=Link.parse(location.href,location.href);
        el('online-link-input').value=location.href;
        text('online-link-status','Einladung erkannt · Signaling: '+target.server+' · Name eingeben und beitreten.');
        root.ArcanumWorkspace.select('multiplayer');
      }catch(error){text('online-link-status',error.message);}
    }
    el('online-link-create').addEventListener('click',()=>guarded(createLink));
    el('online-link-join').addEventListener('click',()=>guarded(joinLink));
    el('online-link-copy').addEventListener('click',()=>guarded(async()=>{
      const value=el('online-link-output').value;
      if(!value)throw Error('Kein Raumlink');
      try{await navigator.clipboard.writeText(value);text('online-link-status','Raumlink kopiert.');}
      catch(_){el('online-link-output').focus();el('online-link-output').select();text('online-link-status','Link markiert – bitte kopieren.');}
    }));
    el('online-manual-toggle').addEventListener('change',render);
    async function recoverAction(fn) {
      if (recoveryBusy) return;
      recoveryBusy = true; render();
      try { await fn(); } catch (error) { fault(error); }
      finally { recoveryBusy = false; render(); }
    }
    el('online-rejoin-offer').addEventListener('click', () => recoverAction(async () => {
      if (!session || !info || info.role !== 'host') throw new Error('Host-Raum fehlt');
      el('online-output').value = await session.rejoinOffer(el('online-rejoin-seat').value);
      message('Rejoin-Einladung ausschließlich an den ursprünglichen Gast senden.');
    }));
    el('online-rejoin-accept').addEventListener('click', () => recoverAction(async () => {
      if (!session || !info || info.role !== 'host') throw new Error('Host-Raum fehlt');
      await session.acceptAnswer(el('online-input').value);
      message('Rejoin-Antwort übernommen. Identität und Spielstand werden geprüft.');
    }));
    el('online-rejoin-join').addEventListener('click', () => recoverAction(async () => {
      if (!session || !info || info.role !== 'guest') throw new Error('Gast-Sitz fehlt');
      session = await session.rejoin(el('online-input').value);
      el('online-output').value = session.answerCode;
      message('Neue Antwort kopieren und an den Host senden.');
    }));
    el('online-create').addEventListener('click', () => guarded(async () => {
      stopAutomatic();
      if (session) session.close();
      lastSequence = -1;
      session = Room.createHost({
        ...options(), mode: el('online-mode').value, seats: Number(el('online-seats').value)
      });
      el('online-output').value = '';
      message('Raum erstellt. Erzeuge eine Einladung und sende sie einem Gast.');
      render();
    }));
    el('online-invite').addEventListener('click', () => guarded(async () => {
      if (!session) throw new Error('Raum fehlt');
      el('online-invite').disabled = true;
      const code = await session.invite();
      el('online-output').value = code;
      message('Einladung kopieren. Gast erzeugt daraus seine Antwort.');
      render();
    }));
    el('online-join').addEventListener('click', () => guarded(async () => {
      const code = el('online-input').value;
      const signal = root.ArcanumRTC.signal(code, 'offer');
      stopAutomatic();
      if (signal.rejoin === true && session && info && info.role === 'guest' && !info.ended) {
        session = await session.rejoin(code);
      } else {
        if (session) session.close();
        lastSequence = -1;
        session = await Room.join({ ...options(), code });
      }
      el('online-output').value = session.answerCode;
      message('Antwort kopieren und an den Host senden. Dort „Antwort übernehmen“ wählen.');
      render();
    }));
    el('online-accept').addEventListener('click', () => guarded(async () => {
      if (!session || !info || info.role !== 'host') throw new Error('Zuerst Host-Raum erstellen');
      await session.acceptAnswer(el('online-input').value);
      message('Antwort übernommen. Verbindung wird aufgebaut.');
    }));
    el('online-ready').addEventListener('click', () => guarded(async () => {
      if (!session || !info) return;
      const ready = info.roster.find(p => p.id === info.playerId)?.ready;
      session.ready(!ready);
    }));
    el('online-start').addEventListener('click', () => guarded(async () => {
      if (!session) return;
      session.start();
      message('Private Partie gestartet. Alle Züge laufen über den Host.');
    }));
    el('online-next').addEventListener('click', () => guarded(async () => session.nextRound()));
    el('online-priestess-minus').addEventListener('click', () => act({ type: Core.TYPES.CHOOSE_PRIESTESS, delta: -1 }));
    el('online-priestess-plus').addEventListener('click', () => act({ type: Core.TYPES.CHOOSE_PRIESTESS, delta: 1 }));
    el('online-bids').addEventListener('click', event => {
      const target = event.target.closest('[data-online-bid]');
      if (target && !target.disabled) act({ type: Core.TYPES.SUBMIT_BID, bid: Number(target.dataset.onlineBid) });
    });
    el('online-hand').addEventListener('click', event => {
      const target = event.target.closest('[data-online-play]');
      if (target && !target.disabled) act({ type: Core.TYPES.PLAY_CARD, cardUid: target.dataset.onlinePlay });
    });
    el('online-copy').addEventListener('click', () => guarded(async () => {
      const code = el('online-output').value;
      if (!code) throw new Error('Noch kein Signal vorhanden');
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('Clipboard nicht verfügbar: Code manuell kopieren');
      await navigator.clipboard.writeText(code);
      message('Signal kopiert.');
    }));
    el('online-reset').addEventListener('click', () => {
      stopAutomatic();
      el('online-link-output').value='';
      text('online-link-status','Verbindung geschlossen.');
      if (session) session.close();
      session = null; info = null; pending = false; lastSequence = -1;
      el('online-output').value = '';
      el('online-input').value = '';
      text('online-ice-diagnostics', 'ICE-Diagnose erscheint nach dem Verbindungstest.');
      message('Verbindung geschlossen.');
      render();
    });
    render();
  }
  root.ArcanumOnline = Object.freeze({ getInfo: () => info ? JSON.parse(JSON.stringify(info)) : null });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true });
  else install();
})(typeof globalThis !== 'undefined' ? globalThis : this);
