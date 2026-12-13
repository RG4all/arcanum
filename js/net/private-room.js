/**
 * ARCANUM · serverless private room coordinator (host-authoritative, UNRANKED).
 * The host knows the full deck and always projects a recipient-specific view.
 * No lobby backend, account, TURN relay, or permanent storage.
 */
(function (root, factory) {
  const api = factory(
    typeof module === 'object' && module.exports ? require('../core/game-state.js') : root.ArcanumGameState,
    typeof module === 'object' && module.exports ? require('../core/game-commands.js') : root.ArcanumGameCommands,
    typeof module === 'object' && module.exports ? require('../core/game-reducer.js') : root.ArcanumGameReducer,
    typeof module === 'object' && module.exports ? require('./webrtc.js') : root.ArcanumRTC,
    root
  );
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ArcanumPrivateRoom = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (stateApi, commands, reducer, rtcDefault, root) {
  'use strict';

  const HISTORY_LIMIT = 180;
  const ALLOWED_PUBLIC_EVENTS = new Set([
    'RoundStarted', 'BidSubmitted', 'PlayingStarted', 'CardPlayed',
    'TrickResolved', 'PriestessChoiceRequired', 'PriestessChoiceApplied', 'RoundScored'
  ]);
  function appendHistory(history, events) {
    if (!Array.isArray(events) || events.length > 10) throw new Error('Ungültiges Ereignisprotokoll');
    const entries = events.map(event => {
      assert(event && ALLOWED_PUBLIC_EVENTS.has(event.type) &&
        Number.isSafeInteger(event.sequence) && event.sequence >= 1 &&
        Number.isSafeInteger(event.eventIndex) && event.eventIndex >= 0 &&
        event.eventIndex < 10, 'Ungültiges Protokollereignis');
      if (event.type === 'CardPlayed' && event.hidden && Object.prototype.hasOwnProperty.call(event, 'uid'))
        throw new Error('Verdeckte Mondkarte darf im Protokoll nicht offengelegt werden');
      return copy(event);
    });
    history.push(...entries);
    trimHistory(history);
  }
  function trimHistory(history) {
    while (history.length > HISTORY_LIMIT) {
      const first = history[0].sequence;
      while (history.length && history[0].sequence === first) history.shift();
    }
  }

  const ACTIONS = Object.freeze([
    commands.TYPES.SUBMIT_BID, commands.TYPES.PLAY_CARD, commands.TYPES.CHOOSE_PRIESTESS
  ]);

  function assert(value, message) { if (!value) throw new Error(message); }
  function cleanName(value) {
    return String(value || 'Gast').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24) || 'Gast';
  }
  function randomHex(n) {
    const crypto = root.crypto || (typeof require === 'function' && require('node:crypto').webcrypto);
    if (!crypto || !crypto.getRandomValues) throw new Error('HTTPS oder localhost für sichere Zufalls-IDs erforderlich');
    const bytes = new Uint8Array(n);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }
  function copy(value) { return value == null ? null : JSON.parse(JSON.stringify(value)); }


  // Room protocol is independent of the deterministic game-command protocol.
  const ROOM_VERSION = 2;
  const GRACE_MS = 180000, HANDSHAKE_MS = 15000, TOKEN_TTL_MS = 86400000;
  const SECRET = /^[a-f0-9]{64}$/;
  const ID = /^[a-f0-9]{32}$/;
  const nodeCrypto = typeof module === 'object' && module.exports ? require('node:crypto') : null;
  const cryptoApi = root.crypto || (nodeCrypto && nodeCrypto.webcrypto);
  const bytes = hex => Uint8Array.from(hex.match(/../g), b => parseInt(b, 16));
  const hex = buffer => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');
  const utf8 = value => new TextEncoder().encode(value);
  async function hashToken(token) {
    assert(typeof token === 'string' && SECRET.test(token), 'INVALID_TOKEN');
    if (nodeCrypto) return nodeCrypto.createHash('sha256').update(token).digest('hex');
    return hex(await cryptoApi.subtle.digest('SHA-256', utf8(token)));
  }
  async function proof(key, transcript, role) {
    const message = JSON.stringify([role, ...transcript]);
    if (nodeCrypto) return nodeCrypto.createHmac('sha256', bytes(key)).update(message).digest('hex');
    const imported = await cryptoApi.subtle.importKey('raw', bytes(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return hex(await cryptoApi.subtle.sign('HMAC', imported, utf8(message)));
  }
  function equalSecret(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || !SECRET.test(a) || !SECRET.test(b)) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }
  function timer(fn, ms) {
    const t = setTimeout(fn, Math.max(0, ms));
    if (t && typeof t.unref === 'function') t.unref();
    return t;
  }
  const storageKey = roomId => 'arcanum.rejoin.v2.' + roomId;
  function readCredential(roomId) {
    try { return JSON.parse(root.sessionStorage.getItem(storageKey(roomId))); } catch (_) { return null; }
  }
  function writeCredential(roomId, value) {
    try {
      if (value) root.sessionStorage.setItem(storageKey(roomId), JSON.stringify(value));
      else root.sessionStorage.removeItem(storageKey(roomId));
    } catch (_) { /* Same-tab recovery remains available in memory. */ }
  }
  function normalizedCommand(command) {
    assert(command && ACTIONS.includes(command.type), 'Unerlaubter Befehl');
    if (command.type === commands.TYPES.SUBMIT_BID) {
      assert(Number.isSafeInteger(command.bid) && command.bid >= 0, 'Ungültiges Gebot');
      return { type: command.type, bid: command.bid };
    }
    if (command.type === commands.TYPES.PLAY_CARD) {
      assert(typeof command.cardUid === 'string' && command.cardUid.length <= 80, 'Ungültige Karte');
      return { type: command.type, cardUid: command.cardUid };
    }
    assert([-1, 1].includes(command.delta), 'Ungültige Korrektur');
    return { type: command.type, delta: command.delta };
  }
  function validatedView(next, id, rules) {
    assert(id && next && next.schema === stateApi.VERSION &&
      next.protocolVersion === commands.PROTOCOL_VERSION && next.ruleset === rules.RULESET_VERSION &&
      Array.isArray(next.players) && next.players.length >= 2 && next.players.length <= 6 &&
      next.players.filter(p => p.id === id && Array.isArray(p.hand)).length === 1 &&
      next.players.every(p => p.id === id || !Object.prototype.hasOwnProperty.call(p, 'hand')) &&
      Array.isArray(next.currentTrick) &&
      next.currentTrick.every(c => !c.hidden || !Object.prototype.hasOwnProperty.call(c, 'uid')) &&
      !Object.prototype.hasOwnProperty.call(next, 'seed') &&
      !Object.prototype.hasOwnProperty.call(next, 'rngState') &&
      Number.isSafeInteger(next.sequence) && next.sequence >= 1, 'Ungültiger oder unsicherer Snapshot');
    return copy(next);
  }
  function mergeHistory(target, batch, maxSequence) {
    assert(Array.isArray(batch) && batch.length <= 10 && batch.every(e => e && e.sequence <= maxSequence),
      'Ereignisse/State nicht synchron');
    const checked = [];
    appendHistory(checked, batch);
    const entries = new Map(target.map(e => [e.sequence + ':' + e.eventIndex, e]));
    for (const event of checked) {
      const key = event.sequence + ':' + event.eventIndex;
      const previous = entries.get(key);
      assert(!previous || JSON.stringify(previous) === JSON.stringify(event), 'Widersprüchliches Protokollereignis');
      entries.set(key, event);
    }
    const sorted = [...entries.values()].sort((a,b) => a.sequence - b.sequence || a.eventIndex - b.eventIndex);
    trimHistory(sorted);
    target.splice(0, target.length, ...sorted);
  }

  function createHost({ rules, cards, seats = 2, mode = 'raw', name = 'Host',
    rtc = rtcDefault, useStun = true, stunUrls, turnUrl, turnUsername, turnCredential,
    idFactory = randomHex, onChange, onError, onDiagnostic,
    now = Date.now, graceMs = GRACE_MS, handshakeMs = HANDSHAKE_MS, tokenTtlMs = TOKEN_TTL_MS } = {}) {
    assert(rules && cards && rules.MODES && rules.MODES[mode], 'Ungültiger Spielmodus');
    assert(Number.isInteger(seats) && seats >= 2 && seats <= 6, 'Spielerzahl muss 2–6 sein');
    const roomId = idFactory(12);
    const host = { id: 'host', name: cleanName(name), ready: true, connected: true };
    const peers = new Map();
    let game = null, matchId = null, stopped = false, ended = false, endReason = null, deadlineTimer = null;
    const history = [];
    const rtcOptions = { useStun, stunUrls, turnUrl, turnUsername, turnCredential };
    function report(reason) { if (onError) onError(String(reason)); }
    function paused() { return Boolean(game && !ended && [...peers.values()].some(p => !p.connected)); }
    function deadline() {
      const dates = [...peers.values()].filter(p => !p.connected && p.deadline).map(p => p.deadline);
      return dates.length ? Math.min(...dates) : null;
    }
    function roster() {
      return [host, ...Array.from(peers.values()).map(p => ({
        id: p.id, name: p.name || 'Verbindung ausstehend', ready: p.ready, connected: p.connected
      }))];
    }
    function status() {
      return { role: 'host', roomId, playerId: 'host', mode, seats, roster: roster(),
        started: Boolean(game), ended, paused: paused(), deadline: deadline(), endReason,
        connectionState: ended ? 'ABORTED' : paused() ? 'PAUSED_REJOIN' : 'CONNECTED',
        history: copy(history), view: game ? stateApi.snapshotFor(game, 'host') : null };
    }
    function notify() { if (onChange) onChange(status()); }
    function send(conn, data) {
      if (!conn || !conn.link || !conn.link.isOpen) return false;
      try { conn.link.send(data); return true; } catch (_) { report('Netzwerknachricht konnte nicht gesendet werden'); return false; }
    }
    function closeConn(conn) {
      if (!conn) return;
      clearTimeout(conn.timer);
      if (conn.link) conn.link.close();
    }
    function rosterBroadcast() {
      const until = deadline();
      const msg = { type: 'roster', roomId, mode, seats, players: roster(), paused: paused(),
        remainingMs: until === null ? null : Math.max(0, until - now()) };
      peers.forEach(p => { if (p.connected) send(p.connection, msg); });
      notify();
    }
    function abort(reason) {
      if (ended) return;
      ended = true; endReason = reason;
      clearTimeout(deadlineTimer);
      peers.forEach(p => {
        send(p.connection, { type: 'end', reason });
        send(p.pending, { type: 'end', reason });
        const pending = p.pending; timer(() => closeConn(pending), 100);
        p.pending = null; p.tokenHash = null; p.pendingHash = null; p.deadline = null;
      });
      notify();
    }
    function checkDeadline() {
      if (!ended && deadline() !== null && now() >= deadline()) abort('REJOIN_TIMEOUT');
      return !ended;
    }
    function scheduleDeadline() {
      clearTimeout(deadlineTimer);
      if (!ended && deadline() !== null) deadlineTimer = timer(() => {
        if (checkDeadline()) scheduleDeadline();
      }, deadline() - now());
    }
    function failPending(peer, conn, reason) {
      if (peer.pending !== conn) return;
      peer.pending = null; clearTimeout(conn.timer);
      send(conn, { type: 'rejoin_error', code: reason });
      // Allow the reliable channel to deliver the rejection, but fence it immediately.
      timer(() => closeConn(conn), 100);
      notify();
    }
    function lost(peer, conn) {
      if (peer.pending === conn) {
        peer.pending = null; closeConn(conn); notify(); return;
      }
      if (peer.connection !== conn) return;
      peer.connection = null; peer.connected = false; peer.ready = false;
      closeConn(conn);
      if (!game) peers.delete(peer.slotId);
      else if (!ended) {
        if (!peer.deadline) peer.deadline = now() + graceMs;
        scheduleDeadline();
        report('Verbindung verloren: Partie pausiert');
      }
      rosterBroadcast();
    }
    function broadcastState(events) {
      if (!game) return;
      const failed = [];
      for (const p of peers.values()) {
        if (p.connected && !send(p.connection, { type: 'state', matchId, events,
          view: stateApi.snapshotFor(game, p.id) })) failed.push([p, p.connection]);
      }
      for (const [peer, conn] of failed) lost(peer, conn);
      notify();
    }
    function run(command, actorId, onCommit) {
      assert(checkDeadline() && game && !paused(), 'Partie pausiert oder beendet');
      const candidate = { ...command, actorId, sequence: game.sequence + 1,
        protocolVersion: commands.PROTOCOL_VERSION };
      commands.validateNetworkCommand(candidate);
      const result = reducer.apply(game, candidate, { rules, cards });
      const publicBatch = reducer.publicEvents(result.events);
      appendHistory(history, publicBatch);
      game = result.state;
      if (onCommit) onCommit();
      broadcastState(publicBatch);
      return result.events;
    }
    function actionResult(peer, conn, msg) {
      assert(checkDeadline() && game && msg.matchId === matchId, 'Ungültige Partie');
      assert(msg.connectionEpoch === peer.epoch && peer.connection === conn && peer.connected, 'STALE_CONNECTION');
      assert(Number.isSafeInteger(msg.requestNo) && msg.requestNo >= 1 && typeof msg.commandId === 'string' &&
        ID.test(msg.commandId) && Number.isSafeInteger(msg.expectedSequence), 'Ungültige Befehlsfolge');
      const command = normalizedCommand(msg.command);
      const fingerprint = JSON.stringify([msg.expectedSequence, command]);
      const previous = peer.ledger.get(msg.requestNo);
      if (previous) {
        assert(previous.commandId === msg.commandId && previous.fingerprint === fingerprint, 'REPLAY_CONFLICT');
        if (!send(conn, previous.result)) lost(peer, conn);
        return;
      }
      assert(msg.requestNo === peer.lastRequestNo + 1 && !peer.commandIds.has(msg.commandId), 'Ungültige Befehlsfolge');
      // A paused command has not been consumed. The guest may resend the same request after resume.
      if (paused()) {
        if (!send(conn, { type: 'action_wait', requestNo: msg.requestNo, commandId: msg.commandId })) lost(peer, conn);
        return;
      }
      let result;
      function commit(status, error) {
        result = { type: 'action_result', requestNo: msg.requestNo, commandId: msg.commandId,
          status, sequence: game.sequence, ...(error ? { error } : {}) };
        peer.lastRequestNo = msg.requestNo;
        peer.lastResult = result;
        peer.ledger.set(msg.requestNo, { commandId: msg.commandId, fingerprint, result });
        // Keep IDs for the entire (finite) match, and bounded full results.
        peer.commandIds.add(msg.commandId);
        if (peer.ledger.size > 128) peer.ledger.delete(peer.ledger.keys().next().value);
      }
      try {
        assert(msg.expectedSequence === game.sequence, 'STALE_SEQUENCE');
        run(command, peer.id, () => commit('APPLIED'));
      } catch (error) {
        if (!result) commit('REJECTED', String(error.message).slice(0,160));
      }
      if (peer.connection === conn && !send(conn, result)) lost(peer, conn);
      if (result.status === 'REJECTED' && peer.connection === conn) send(conn, { type: 'error', message: result.error });
    }
    async function initialHello(peer, conn, msg) {
      assert(!game && !peer.connected && !conn.busy, 'Anmeldung nicht möglich');
      assert(msg.roomVersion === ROOM_VERSION && msg.ruleset === rules.RULESET_VERSION, 'Regelwerksversion inkompatibel');
      conn.busy = true;
      const token = randomHex(32);
      const key = await hashToken(token);
      if (stopped || ended || peer.connection !== conn) return;
      peer.tokenHash = key; peer.tokenExpires = now() + tokenTtlMs;
      peer.name = cleanName(msg.name); peer.connected = true; peer.ready = false;
      if (!send(conn, { type: 'welcome', roomId, playerId: peer.id, ruleset: rules.RULESET_VERSION,
        roomVersion: ROOM_VERSION, mode, seats, connectionEpoch: peer.epoch, token })) {
        lost(peer, conn); return;
      }
      rosterBroadcast();
    }
    function incoming(peer, conn, msg) {
      if (stopped || ended || peer.connection !== conn) return;
      try {
        if (msg.type === 'hello') {
          initialHello(peer, conn, msg).catch(() => {
            if (peer.connection === conn) { send(conn, { type: 'error', message: 'Anmeldung fehlgeschlagen (Version oder Verbindung)' }); lost(peer, conn); }
          });
          return;
        }
        assert(peer.connected, 'Bitte zuerst anmelden');
        if (msg.type === 'ready') {
          assert(!game && typeof msg.ready === 'boolean', 'Ready außerhalb der Lobby');
          peer.ready = msg.ready; rosterBroadcast();
        } else if (msg.type === 'state_ack') {
          assert(game && msg.matchId === matchId && msg.connectionEpoch === peer.epoch &&
            Number.isSafeInteger(msg.sequence) && msg.sequence >= 0 && msg.sequence <= game.sequence, 'Ungültige Bestätigung');
          peer.lastAck = Math.max(peer.lastAck, msg.sequence);
        } else if (msg.type === 'action') actionResult(peer, conn, msg);
        else if (msg.type === 'commit_ack' && conn.stage === 'commit' &&
          msg.syncId === conn.syncId && msg.connectionEpoch === peer.epoch) rosterBroadcast();
        else if (msg.type === 'leave') abort('MATCH_ABORTED');
        else throw new Error('Unbekannter Nachrichtentyp');
      } catch (error) {
        send(conn, { type: 'error', message: String(error.message).slice(0,160) });
        report(error.message);
      }
    }
    function peerStatus(peer, conn, value) {
      if (stopped || ended) return;
      if (peer.connection !== conn && peer.pending !== conn) return;
      if (['lost','closed','error'].includes(value)) lost(peer, conn);
      else if (value === 'bad-message') report('Ungültige Netzwerknachricht verworfen');
    }
    function currentAttempt(peer, conn) {
      if (stopped || !checkDeadline() || peer.pending !== conn || peer.connected ||
          !peer.deadline || now() >= peer.deadline) return false;
      if (conn.handshakeDeadline && now() >= conn.handshakeDeadline) {
        failPending(peer, conn, 'HANDSHAKE_TIMEOUT'); return false;
      }
      return true;
    }
    async function challenge(peer, conn) {
      if (!currentAttempt(peer, conn) || conn.stage !== 'offered') return;
      conn.stage = 'challenge';
      conn.handshakeDeadline = Math.min(now() + handshakeMs, peer.deadline);
      conn.timer = timer(() => failPending(peer, conn, 'HANDSHAKE_TIMEOUT'), conn.handshakeDeadline - now());
      try {
        assert(now() < peer.tokenExpires && peer.tokenHash, 'TOKEN_EXPIRED');
        conn.challenge = randomHex(32);
        conn.transcript = [ROOM_VERSION, roomId, matchId, peer.id, conn.signalId, conn.challenge];
        const keys = [peer.tokenHash, peer.pendingHash].filter(Boolean);
        const proofs = await Promise.all(keys.map(key => proof(key, conn.transcript, 'host')));
        if (!currentAttempt(peer, conn)) return;
        assert(send(conn, { type: 'rejoin_challenge', roomVersion: ROOM_VERSION, roomId, matchId,
          playerId: peer.id, attemptId: conn.signalId, challenge: conn.challenge, proofs }), 'SYNC_FAILED');
      } catch (_) { failPending(peer, conn, 'AUTH_FAILED'); }
    }
    async function recover(peer, conn, msg) {
      if (peer.connection === conn) { incoming(peer, conn, msg); return; }
      if (!currentAttempt(peer, conn)) return;
      try {
        if (msg.type === 'rejoin_hello') {
          assert(conn.stage === 'challenge', 'REJOIN_IN_PROGRESS');
          conn.stage = 'verifying';
          assert(msg.roomVersion === ROOM_VERSION && msg.roomId === roomId && msg.matchId === matchId &&
            msg.playerId === peer.id && msg.attemptId === conn.signalId && msg.challenge === conn.challenge &&
            msg.ruleset === rules.RULESET_VERSION && now() < peer.tokenExpires &&
            Number.isSafeInteger(msg.lastAckSequence) && msg.lastAckSequence >= 0 &&
            msg.lastAckSequence <= game.sequence, 'AUTH_FAILED');
          const keys = [peer.tokenHash, peer.pendingHash].filter(Boolean);
          const expected = await Promise.all(keys.map(key => proof(key, conn.transcript, 'guest')));
          const index = expected.findIndex(value => equalSecret(value, msg.proof));
          assert(index >= 0, 'INVALID_TOKEN');
          if (!currentAttempt(peer, conn)) return;
          const token = randomHex(32);
          const nextHash = await hashToken(token);
          if (!currentAttempt(peer, conn)) return;
          // If the previous ACK was lost, possession of its pending key is sufficient.
          peer.tokenHash = keys[index]; peer.pendingHash = nextHash;
          conn.epoch = peer.epoch + 1;
          conn.syncId = randomHex(16); conn.sequence = game.sequence;
          conn.stage = 'sync';
          const since = Math.min(peer.lastAck, msg.lastAckSequence);
          const events = history.filter(e => e.sequence > since);
          const first = history.length ? history[0].sequence : game.sequence;
          assert(send(conn, { type: 'rejoin_sync', roomVersion: ROOM_VERSION, matchId,
            syncId: conn.syncId, connectionEpoch: conn.epoch, view: stateApi.snapshotFor(game, peer.id),
            roster: roster(), mode, seats, lastRequestNo: peer.lastRequestNo, lastResult: peer.lastResult,
            historyTruncated: since + 1 < first, historyFromSequence: first,
            eventCount: events.length, nextToken: token }), 'SYNC_FAILED');
          for (let i = 0; i < events.length; i += 10)
            assert(send(conn, { type: 'rejoin_events', syncId: conn.syncId, events: events.slice(i,i+10) }), 'SYNC_FAILED');
          assert(send(conn, { type: 'rejoin_sync_end', syncId: conn.syncId }), 'SYNC_FAILED');
        } else if (msg.type === 'sync_ack') {
          assert(['sync','commit'].includes(conn.stage) && msg.syncId === conn.syncId && msg.connectionEpoch === conn.epoch &&
            msg.sequence === conn.sequence, 'SYNC_FAILED');
          if (conn.stage === 'sync') {
            peer.tokenHash = peer.pendingHash; peer.pendingHash = null;
            peer.tokenExpires = now() + tokenTtlMs; peer.lastAck = conn.sequence;
            conn.stage = 'commit';
          }
          assert(send(conn, { type: 'rejoin_commit', syncId: conn.syncId, connectionEpoch: conn.epoch }), 'SYNC_FAILED');
        } else if (msg.type === 'commit_ack') {
          assert(conn.stage === 'commit' && msg.syncId === conn.syncId && msg.connectionEpoch === conn.epoch, 'SYNC_FAILED');
          clearTimeout(conn.timer);
          peer.epoch = conn.epoch; peer.connection = conn; peer.pending = null;
          peer.connected = true; peer.ready = true; peer.deadline = null;
          scheduleDeadline(); rosterBroadcast();
        } else throw new Error('AUTH_FAILED');
      } catch (error) {
        failPending(peer, conn, ['INVALID_TOKEN','SYNC_FAILED','REJOIN_IN_PROGRESS'].includes(error.message) ? error.message : 'AUTH_FAILED');
      }
    }
    async function makeLink(peer, conn, isRecovery) {
      const link = await rtc.createHostLink({ roomId, slotId: conn.signalId, ...rtcOptions,
        onDiagnostic: data => { if (onDiagnostic && (peer.connection === conn || peer.pending === conn)) onDiagnostic({ peerId: peer.id, ...data }); },
        onMessage: msg => isRecovery ? void recover(peer, conn, msg) : incoming(peer, conn, msg),
        onStatus: value => {
          if (isRecovery && value === 'open') void challenge(peer, conn);
          else peerStatus(peer, conn, value);
        }
      });
      if (stopped || ended || (peer.connection !== conn && peer.pending !== conn)) {
        link.close(); throw new Error('SIGNAL_EXPIRED');
      }
      conn.link = link; return link;
    }
    const api = {
      roomId, getInfo: status,
      async invite() {
        assert(!stopped && !game, 'Einladung nur in offener Lobby');
        assert(peers.size < seats - 1, 'Alle Plätze sind bereits reserviert');
        const slotId = idFactory(8);
        assert(!peers.has(slotId), 'Doppelte Einladungs-ID');
        const conn = { signalId: slotId };
        const peer = { id: 'p-' + slotId, slotId, name: null, connected: false, ready: false,
          epoch: 1, connection: conn, pending: null, lastRequestNo: 0, lastResult: null, lastAck: 0,
          ledger: new Map(), commandIds: new Set(), deadline: null, tokenHash: null, pendingHash: null };
        peers.set(slotId, peer); notify();
        try { return (await makeLink(peer, conn, false)).offerCode; }
        catch (error) { peers.delete(slotId); notify(); throw error; }
      },
      cancelInvite(code) {
        if (stopped || game) return false;
        const offer = rtc.signal(code, 'offer');
        if (offer.roomId !== roomId) return false;
        const peer = peers.get(offer.slotId);
        if (!peer || peer.connected) return false;
        const conn = peer.connection;
        peer.connection = null; peers.delete(peer.slotId); closeConn(conn); notify();
        return true;
      },
      async rejoinOffer(playerId) {
        assert(!stopped && checkDeadline() && game, 'Partie nicht wiederherstellbar');
        const peer = [...peers.values()].find(p => p.id === playerId);
        assert(peer && !peer.connected && peer.deadline, 'SEAT_ACTIVE oder unbekannter Sitz');
        assert(now() < peer.tokenExpires, 'TOKEN_EXPIRED');
        if (peer.pending) {
          assert(peer.pending.stage === 'offered', 'REJOIN_IN_PROGRESS');
          const old = peer.pending; peer.pending = null; closeConn(old);
        }
        const conn = { signalId: randomHex(8), stage: 'offered', link: null };
        peer.pending = conn;
        try {
          const link = await makeLink(peer, conn, true);
          assert(currentAttempt(peer, conn), 'SIGNAL_EXPIRED');
          return JSON.stringify({ ...JSON.parse(link.offerCode), rejoin: true, playerId: peer.id, matchId });
        } catch (error) { if (peer.pending === conn) { peer.pending = null; closeConn(conn); } throw error; }
      },
      async acceptAnswer(code) {
        assert(!stopped && checkDeadline(), 'Partie nicht verfügbar');
        const answer = rtc.signal(code, 'answer');
        assert(answer.roomId === roomId, 'Antwort gehört zu einem anderen Raum');
        const conn = [...peers.values()].flatMap(p => [p.pending, !p.connected ? p.connection : null])
          .find(c => c && c.signalId === answer.slotId);
        assert(conn && conn.link, 'Keine offene Einladung für diese Antwort');
        await conn.link.acceptAnswer(code); notify();
      },
      start() {
        assert(!stopped && !game, 'Partie wurde bereits gestartet');
        assert(peers.size === seats - 1 && [...peers.values()].every(p => p.connected && p.ready &&
          p.connection && p.connection.link.isOpen), 'Es müssen alle Spieler verbunden und bereit sein');
        matchId = idFactory(12);
        game = stateApi.createGame({ rules, cards, mode, playerIds: roster().map(p => p.id),
          seed: Number.parseInt(idFactory(4), 16) >>> 0 });
        run({ type: commands.TYPES.START_ROUND }, 'host'); return matchId;
      },
      action(command) { return run(normalizedCommand(command), 'host'); },
      nextRound() {
        assert(game && game.phase === stateApi.PHASE.ROUND_OVER, 'Runde nicht abgeschlossen');
        return run({ type: commands.TYPES.NEXT_ROUND }, 'host');
      },
      close() {
        if (stopped) return;
        abort('HOST_ABORTED'); stopped = true;
        peers.forEach(p => { const conn = p.connection; p.connection = null; timer(() => closeConn(conn), 100); });
        peers.clear(); notify();
      }
    };
    notify(); return api;
  }

  async function join(options = {}) {
    const { code, name = 'Gast', rules, cards, rtc = rtcDefault, useStun = true,
      onChange, onError, onDiagnostic, stunUrls, turnUrl, turnUsername, turnCredential,
      now = Date.now, graceMs = GRACE_MS, recovery = null } = options;
    assert(rules && cards, 'Regelwerk fehlt');
    const offer = rtc.signal(code, 'offer');
    const roomId = offer.roomId;
    const isRecovery = offer.rejoin === true;
    const saved = isRecovery ? (recovery || readCredential(roomId)) : null;
    if (isRecovery) assert(saved && saved.roomId === roomId && saved.playerId === offer.playerId &&
      (!saved.matchId || saved.matchId === offer.matchId) && typeof saved.token === 'string' &&
      SECRET.test(saved.token), 'Kein Rejoin-Token für diesen Sitz vorhanden');
    let id = saved ? saved.playerId : null, matchId = isRecovery ? offer.matchId : null;
    let token = saved ? saved.token : null, epoch = 0, mode = null, seats = 0;
    let roster = saved && saved.roster ? copy(saved.roster) : [];
    let view = saved && saved.view ? copy(saved.view) : null;
    let history = saved && saved.history ? copy(saved.history) : [];
    let historyTruncated = Boolean(saved && saved.historyTruncated);
    let requestNo = saved && Number.isSafeInteger(saved.requestNo) ? saved.requestNo : 0;
    let pendingAction = saved && saved.pendingAction ? copy(saved.pendingAction) : null;
    let ended = false, stopped = false, paused = isRecovery, endReason = null;
    let connectionState = isRecovery ? 'SIGNALING' : 'CONNECTING';
    let deadline = isRecovery ? (saved.deadline || now() + graceMs) : null;
    let deadlineTimer = null, link = null, sync = null, commitId = null, authBusy = false, hostVerified = false, retryPending = false;
    function report(error) { if (onError) onError(String(error)); }
    function info() {
      return { role: 'guest', roomId, playerId: id, mode, seats, roster: copy(roster), view: copy(view),
        started: Boolean(matchId), ended, paused: !ended && paused, connectionState, deadline,
        endReason, pendingAction: Boolean(pendingAction), historyTruncated, history: copy(history) };
    }
    function notify() { if (!stopped && onChange) onChange(info()); }
    function persist() {
      if (token && id && !ended) writeCredential(roomId, { roomId, playerId: id, matchId, token, requestNo, pendingAction });
    }
    function finish(reason) {
      ended = true; paused = false; endReason = reason; connectionState = 'ABORTED';
      clearTimeout(deadlineTimer); deadline = null; token = null; pendingAction = null;
      writeCredential(roomId, null); report('Partie nicht wiederherstellbar: ' + reason); notify();
      if (link) link.close();
    }
    function schedule() {
      clearTimeout(deadlineTimer);
      if (deadline && !ended) deadlineTimer = timer(() => {
        if (now() >= deadline) finish('HOST_UNREACHABLE'); else schedule();
      }, deadline - now());
    }
    function send(msg) {
      assert(link && link.isOpen && !stopped && !ended, 'DataChannel ist nicht verbunden');
      link.send(msg);
    }
    function disconnected() {
      if (ended || stopped || connectionState === 'LOST') return;
      if (!token) { finish('HOST_UNREACHABLE'); return; }
      paused = true; connectionState = 'LOST'; sync = null; commitId = null;
      if (!deadline) deadline = now() + graceMs;
      if (link) link.close();
      persist(); schedule(); report('Verbindung verloren – Wieder verbinden'); notify();
    }
    function sendAck(sequence) {
      try { send({ type: 'state_ack', matchId, connectionEpoch: epoch, sequence }); }
      catch (_) { disconnected(); }
    }
    function maybeRetry() {
      if (!pendingAction || paused || connectionState !== 'CONNECTED' || !retryPending) return;
      retryPending = false;
      // Preserve the original request/command ID. A changed game state requires a fresh user action.
      if (!view || pendingAction.expectedSequence !== view.sequence) {
        pendingAction = null; persist(); report('Nicht bestätigter Zug verworfen: Spielstand geändert'); return;
      }
      try { send({ ...pendingAction, connectionEpoch: epoch }); } catch (_) { disconnected(); }
    }
    async function authenticate(msg) {
      assert(isRecovery && connectionState === 'SIGNALING' && !authBusy && token &&
        msg.roomVersion === ROOM_VERSION && msg.roomId === roomId && msg.matchId === matchId &&
        msg.playerId === id && msg.attemptId === offer.slotId && typeof msg.challenge === 'string' &&
        SECRET.test(msg.challenge) && Array.isArray(msg.proofs) && msg.proofs.length <= 2, 'AUTH_FAILED');
      authBusy = true; connectionState = 'AUTHENTICATING'; notify();
      const key = await hashToken(token);
      const transcript = [ROOM_VERSION, roomId, matchId, id, offer.slotId, msg.challenge];
      const expected = await proof(key, transcript, 'host');
      assert(msg.proofs.some(p => equalSecret(p, expected)), 'INVALID_TOKEN oder unbekannter Host');
      const response = await proof(key, transcript, 'guest');
      if (stopped || ended || connectionState !== 'AUTHENTICATING') return;
      hostVerified = true;
      send({ type: 'rejoin_hello', roomVersion: ROOM_VERSION, roomId, matchId, playerId: id,
        attemptId: offer.slotId, challenge: msg.challenge, proof: response,
        lastAckSequence: view ? view.sequence : 0, ruleset: rules.RULESET_VERSION });
    }
    function incoming(msg) {
      if (stopped || ended || connectionState === 'LOST') return;
      try {
        if (msg.type === 'rejoin_challenge') {
          authenticate(msg).catch(() => { if (!stopped && !ended) { report('Rejoin-Authentifizierung fehlgeschlagen'); disconnected(); } });
          return;
        }
        if (msg.type === 'rejoin_error') { report('Wiederaufnahme abgelehnt: ' + String(msg.code).slice(0,60)); disconnected(); return; }
        if (msg.type === 'end') {
          if (!isRecovery || hostVerified) finish(msg.reason || 'HOST_ABORTED');
          else disconnected();
          return;
        }
        if (msg.type === 'welcome') {
          assert(!isRecovery && !id && msg.roomId === roomId && msg.roomVersion === ROOM_VERSION &&
            msg.ruleset === rules.RULESET_VERSION && /^p-[a-f0-9]{16}$/.test(msg.playerId || '') &&
            typeof msg.token === 'string' && SECRET.test(msg.token) && msg.connectionEpoch === 1, 'Ungültige Beitrittsbestätigung');
          id = msg.playerId; mode = msg.mode; seats = msg.seats; epoch = msg.connectionEpoch;
          token = msg.token; connectionState = 'CONNECTED'; persist();
        } else if (msg.type === 'roster') {
          assert(id && msg.roomId === roomId && Array.isArray(msg.players) && msg.players.length <= 6 &&
            msg.players.length >= 1, 'Ungültige Spielerliste');
          assert(!isRecovery || commitId || connectionState === 'CONNECTED', 'Rejoin noch nicht bestätigt');
          roster = msg.players.map(p => ({ id: String(p.id).slice(0,40), name: cleanName(p.name),
            ready: p.ready === true, connected: p.connected === true }));
          mode = msg.mode; seats = msg.seats; paused = msg.paused === true;
          if (roster.some(p => p.id === id && p.connected)) {
            connectionState = 'CONNECTED'; clearTimeout(deadlineTimer);
            deadline = paused && Number.isFinite(msg.remainingMs) ? now() + Math.max(0, Math.min(graceMs, msg.remainingMs)) : null;
          }
          maybeRetry();
        } else if (msg.type === 'state') {
          assert(connectionState === 'CONNECTED' && (!matchId || matchId === msg.matchId), 'Partie-ID hat sich geändert');
          const next = validatedView(msg.view, id, rules);
          assert(!view || next.sequence > view.sequence, 'Snapshot-Sequenz veraltet');
          assert(Array.isArray(msg.events) && msg.events.every(e => e && e.sequence === next.sequence), 'Ereignisse/State nicht synchron');
          mergeHistory(history, msg.events, next.sequence);
          matchId = msg.matchId; view = next; persist(); sendAck(next.sequence);
        } else if (msg.type === 'action_result') {
          if (pendingAction && msg.commandId === pendingAction.commandId && msg.requestNo === pendingAction.requestNo) {
            assert(['APPLIED','REJECTED'].includes(msg.status), 'Ungültige Befehlsbestätigung');
            requestNo = msg.requestNo; pendingAction = null; retryPending = false; persist();
            if (msg.status === 'REJECTED') report(String(msg.error || 'Befehl abgelehnt').slice(0,160));
          }
        } else if (msg.type === 'action_wait') {
          if (pendingAction && msg.commandId === pendingAction.commandId) retryPending = true;
        } else if (msg.type === 'rejoin_sync') {
          assert(isRecovery && hostVerified && connectionState === 'AUTHENTICATING' && msg.roomVersion === ROOM_VERSION &&
            msg.matchId === matchId && ID.test(msg.syncId || '') && Number.isSafeInteger(msg.connectionEpoch) &&
            msg.connectionEpoch >= 2 && Number.isSafeInteger(msg.lastRequestNo) && msg.lastRequestNo >= 0 &&
            Number.isSafeInteger(msg.eventCount) && msg.eventCount >= 0 && msg.eventCount <= HISTORY_LIMIT &&
            typeof msg.nextToken === 'string' && SECRET.test(msg.nextToken), 'SYNC_FAILED');
          const next = validatedView(msg.view, id, rules);
          assert(!view || next.sequence >= view.sequence, 'SYNC_FAILED');
          sync = { id: msg.syncId, epoch: msg.connectionEpoch, view: next, events: [], count: msg.eventCount,
            token: msg.nextToken, requestNo: msg.lastRequestNo, lastResult: msg.lastResult,
            truncated: msg.historyTruncated === true, roster: msg.roster, mode: msg.mode, seats: msg.seats };
          connectionState = 'SYNCING';
        } else if (msg.type === 'rejoin_events') {
          assert(sync && msg.syncId === sync.id && Array.isArray(msg.events) && msg.events.length <= 10 &&
            sync.events.length + msg.events.length <= sync.count, 'SYNC_FAILED');
          const validated = []; appendHistory(validated, msg.events);
          assert(validated.every(e => e.sequence <= sync.view.sequence), 'SYNC_FAILED');
          sync.events.push(...validated);
        } else if (msg.type === 'rejoin_sync_end') {
          assert(sync && msg.syncId === sync.id && sync.events.length === sync.count && !commitId, 'SYNC_FAILED');
          assert(new Set(sync.events.map(e => e.sequence + ':' + e.eventIndex)).size === sync.count, 'SYNC_FAILED');
          const merged = sync.truncated ? [] : copy(history);
          for (let i=0; i<sync.events.length; i+=10) mergeHistory(merged, sync.events.slice(i,i+10), sync.view.sequence);
          history = merged; historyTruncated = historyTruncated || sync.truncated;
          view = sync.view; epoch = sync.epoch; token = sync.token; requestNo = sync.requestNo;
          if (pendingAction && pendingAction.requestNo <= requestNo) {
            if (sync.lastResult && sync.lastResult.commandId === pendingAction.commandId && sync.lastResult.status === 'REJECTED')
              report(String(sync.lastResult.error || 'Befehl abgelehnt').slice(0,160));
            pendingAction = null;
          }
          if (pendingAction && pendingAction.requestNo !== requestNo + 1) pendingAction = null;
          retryPending = Boolean(pendingAction);
          if (Array.isArray(sync.roster)) roster = copy(sync.roster);
          mode = sync.mode; seats = sync.seats;
          persist(); // Store rotated token before ACK, including on reload.
          send({ type: 'sync_ack', syncId: sync.id, connectionEpoch: epoch, sequence: view.sequence });
        } else if (msg.type === 'rejoin_commit') {
          assert(msg.connectionEpoch === epoch &&
            ((sync && msg.syncId === sync.id && !commitId) || (commitId && msg.syncId === commitId)), 'SYNC_FAILED');
          if (!commitId) { commitId = sync.id; sync = null; }
          send({ type: 'commit_ack', syncId: commitId, connectionEpoch: epoch });
        } else if (msg.type === 'error') report(String(msg.message).slice(0,160));
        else throw new Error('Unbekannter Nachrichtentyp');
        notify();
      } catch (error) {
        report(String(error.message).slice(0,160));
        if (isRecovery && connectionState !== 'CONNECTED') disconnected();
      }
    }
    function connectionStatus(value) {
      if (stopped || ended) return;
      if (value === 'open' && !isRecovery) {
        send({ type: 'hello', roomVersion: ROOM_VERSION, name: cleanName(name), ruleset: rules.RULESET_VERSION });
      } else if (['lost','closed','error'].includes(value)) disconnected();
      else if (value === 'bad-message') report('Beschädigte Netzwerknachricht verworfen');
    }
    link = await rtc.joinOffer(code, { useStun, stunUrls, turnUrl, turnUsername, turnCredential,
      onDiagnostic: data => { if (!stopped && onDiagnostic) onDiagnostic({ peerId: 'host', ...data }); },
      onMessage: incoming, onStatus: connectionStatus });
    if (isRecovery) schedule();
    notify();
    return {
      answerCode: link.answerCode, getInfo: info,
      ready(value) {
        assert(!stopped && !ended && id && !matchId && connectionState === 'CONNECTED', 'Ready ist noch nicht verfügbar');
        send({ type: 'ready', ready: value === true });
      },
      action(command) {
        assert(!stopped && !ended && !paused && connectionState === 'CONNECTED' && matchId && view && !pendingAction, 'Partie nicht verfügbar');
        pendingAction = { type: 'action', matchId, requestNo: requestNo + 1, commandId: randomHex(16),
          expectedSequence: view.sequence, command: normalizedCommand(command) };
        persist();
        try { send({ ...pendingAction, connectionEpoch: epoch }); } catch (_) { disconnected(); }
        notify();
      },
      async rejoin(nextCode) {
        assert(!stopped && !ended && token && connectionState === 'LOST', 'Rejoin nicht verfügbar');
        const nextOffer = rtc.signal(nextCode, 'offer');
        assert(nextOffer.rejoin === true && nextOffer.roomId === roomId && nextOffer.playerId === id &&
          (!matchId || nextOffer.matchId === matchId), 'Rejoin-Code gehört nicht zu diesem Sitz');
        const next = await join({ ...options, code: nextCode, recovery: { roomId, playerId: id, matchId,
          token, requestNo, pendingAction, view, history, historyTruncated, roster, deadline } });
        stopped = true; clearTimeout(deadlineTimer); link.close(); return next;
      },
      close() {
        if (stopped) return;
        if (!ended && link.isOpen) {
          try { send({ type: 'leave' }); } catch (_) {}
        }
        finish('MATCH_ABORTED'); stopped = true; clearTimeout(deadlineTimer);
      }
    };
  }

  return Object.freeze({ createHost, join, cleanName, ROOM_VERSION });
});
