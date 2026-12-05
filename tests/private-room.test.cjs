const { test } = require('node:test');
const assert = require('node:assert/strict');
const RTC = require('../js/net/webrtc.js');
const Room = require('../js/net/private-room.js');
require('../js/cards.js');
require('../js/rules.js');
const cards = global.ArcanumCards;
const rules = global.ArcanumRules;

function mockNetwork() {
  const waiting = new Map();
  const transmitted = [];
  let dropPacket = () => false;
  const rtc = {
    signal(text, kind) {
      const parsed = JSON.parse(text);
      if (parsed.kind !== kind) throw new Error('wrong signal kind');
      return parsed;
    },
    async createHostLink({ roomId, slotId, onMessage, onStatus }) {
      const connection = { roomId, slotId, hostStatus: onStatus, hostMessage: onMessage,
        guestStatus: null, guestMessage: null, open: false };
      waiting.set(slotId, connection);
      const link = {
        get isOpen() { return connection.open; },
        offerCode: JSON.stringify({ kind: 'offer', roomId, slotId }),
        async acceptAnswer(code) {
          const answer = JSON.parse(code);
          if (answer.roomId !== roomId || answer.slotId !== slotId || answer.kind !== 'answer')
            throw new Error('mismatched answer');
          if (!connection.guestStatus) throw new Error('guest is missing');
          connection.open = true;
          queueMicrotask(() => {
            connection.hostStatus('open');
            connection.guestStatus('open');
          });
        },
        send(value) {
          transmitted.push({ direction: 'host-to-guest', roomId, slotId, value });
          if (!dropPacket('host-to-guest', value)) queueMicrotask(() => connection.open && connection.guestMessage(structuredClone(value)));
        },
        close() { connection.open = false; }
      };
      connection.hostLink = link;
      return link;
    },
    async joinOffer(code, { onMessage, onStatus }) {
      const offer = JSON.parse(code);
      const connection = waiting.get(offer.slotId);
      if (!connection) throw new Error('unknown offer');
      connection.guestStatus = onStatus;
      connection.guestMessage = onMessage;
      return {
        get isOpen() { return connection.open; },
        roomId: offer.roomId, slotId: offer.slotId,
        answerCode: JSON.stringify({ kind: 'answer', roomId: offer.roomId, slotId: offer.slotId }),
        send(value) {
          transmitted.push({ direction: 'guest-to-host', roomId: offer.roomId, slotId: offer.slotId, value });
          if (!dropPacket('guest-to-host', value)) queueMicrotask(() => connection.open && connection.hostMessage(structuredClone(value)));
        },
        close() { connection.open = false; }
      };
    }
  };
  return { rtc, transmitted,
    drop(slotId) {
      const conn = waiting.get(slotId);
      assert.ok(conn);
      conn.open = false;
      conn.hostStatus('lost'); conn.guestStatus('lost');
    },
    filter(fn) { dropPacket = fn; },
    inject(slotId, value) { waiting.get(slotId).hostMessage(structuredClone(value)); },
    staleClose(slotId) { waiting.get(slotId).hostStatus('closed'); }
  };
}
const tick = async () => {
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
};
function ids() {
  let i = 0;
  return bytes => String(++i).padStart(bytes * 2, '0');
}

test('signal parser validates version, type and session identity', () => {
  const code = JSON.stringify({
    v: 1, kind: 'offer', roomId: 'a'.repeat(24), slotId: 'b'.repeat(16),
    description: { type: 'offer', sdp: 'v=0\r\n' }
  });
  assert.equal(RTC.signal(code, 'offer').description.type, 'offer');
  assert.throws(() => RTC.signal(code, 'answer'), /Signaltyp/);
  assert.throws(() => RTC.signal(code.replace('"v":1', '"v":99'), 'offer'), /Signaltyp/);
  assert.throws(() => RTC.signal('{bad', 'offer'), /JSON/);
  assert.throws(() => RTC.signal('x'.repeat(60001), 'offer'), /Signal/);
});

test('host and guest complete an entire RAW round with private snapshots', async () => {
  const { rtc, transmitted } = mockNetwork();
  const rand = ids();
  const host = Room.createHost({ rules, cards, seats: 2, mode: 'raw', name: 'Host',
    rtc, idFactory: rand });
  const offer = await host.invite();
  const guest = await Room.join({ code: offer, rules, cards, rtc, name: '<Gast>' });
  assert.ok(guest.answerCode);
  await host.acceptAnswer(guest.answerCode);
  await tick();
  assert.equal(host.getInfo().roster.length, 2);
  assert.equal(guest.getInfo().playerId, host.getInfo().roster[1].id);
  guest.ready(true);
  await tick();
  assert.equal(host.getInfo().roster[1].ready, true);
  host.start();
  await tick();
  const guestView = guest.getInfo().view;
  const hostView = host.getInfo().view;
  assert.ok(Array.isArray(guestView.players[1].hand));
  assert.equal(Object.hasOwn(guestView.players[0], 'hand'), false);
  assert.equal(Object.hasOwn(hostView.players[1], 'hand'), false);
  assert.equal(Object.hasOwn(guestView, 'seed'), false);

  let steps = 0;
  while (host.getInfo().view.phase !== 'roundOver' && steps < 50) {
    const view = host.getInfo().view;
    const actor = view.players[view.activePlayerIdx].id;
    const command = view.phase === 'bidding'
      ? { type: 'SUBMIT_BID', bid: 0 }
      : { type: 'PLAY_CARD', cardUid: actor === 'host'
        ? host.getInfo().view.players[0].hand[0]
        : guest.getInfo().view.players[1].hand[0] };
    if (actor === 'host') host.action(command);
    else guest.action(command);
    await tick();
    steps++;
  }
  assert.equal(host.getInfo().view.phase, 'roundOver');
  assert.equal(guest.getInfo().view.phase, 'roundOver');
  assert.equal(host.getInfo().view.sequence, guest.getInfo().view.sequence);
  assert.ok(steps >= 8);
  for (const packet of transmitted.filter(x => x.direction === 'host-to-guest' && x.value.type === 'state')) {
    const view = packet.value.view;
    assert.ok(view.players.every(p => p.id === guest.getInfo().playerId || !Object.hasOwn(p, 'hand')));
    assert.ok(!Object.hasOwn(view, 'rngState'));
  }
  host.nextRound();
  await tick();
  assert.equal(guest.getInfo().view.round, 2);
  host.close();
  guest.close();
});

test('six-seat lobby supports five simultaneous guest channels and rejects a seventh', async () => {
  const { rtc } = mockNetwork();
  const host = Room.createHost({ rules, cards, mode: 'raw', seats: 6, rtc, idFactory: ids() });
  const guests = [];
  for (let i = 0; i < 5; i++) {
    const offer = await host.invite();
    const guest = await Room.join({ code: offer, rules, cards, rtc, name: 'Guest ' + i });
    guests.push(guest);
    await host.acceptAnswer(guest.answerCode);
    await tick();
    guest.ready(true);
    await tick();
  }
  assert.equal(host.getInfo().roster.length, 6);
  await assert.rejects(() => host.invite(), /Plätze/);
  assert.doesNotThrow(() => host.start());
  await tick();
  assert.equal(host.getInfo().view.players.length, 6);
  guests.forEach(g => {
    const view = g.getInfo().view;
    assert.equal(view.players.filter(p => Object.hasOwn(p, 'hand')).length, 1);
  });
  host.close();
  guests.forEach(g => g.close());
});

test('guest cannot impersonate host or play out of turn', async () => {
  const { rtc, transmitted } = mockNetwork();
  const host = Room.createHost({ rules, cards, mode: 'raw', seats: 2, rtc, idFactory: ids() });
  const guest = await Room.join({ code: await host.invite(), rules, cards, rtc });
  await host.acceptAnswer(guest.answerCode);
  await tick();
  guest.ready(true);
  await tick();
  host.start();
  await tick();
  const original = host.getInfo().view.sequence;
  // First bid belongs to host; guest's command is bound to peer ID and rejected.
  guest.action({ type: 'SUBMIT_BID', bid: 0, actorId: 'host', sequence: original + 1 });
  await tick();
  assert.equal(host.getInfo().view.sequence, original);
  assert.ok(transmitted.some(x => x.value.type === 'error'));
  host.close();
  guest.close();
});


test('Standard 2/3/6-seat rounds synchronize scores, public history and private cards', async () => {
  for (const seats of [2, 3, 6]) {
    const { rtc, transmitted } = mockNetwork();
    const host = Room.createHost({ rules, cards, mode: 'standard', seats,
      rtc, idFactory: ids(), name: 'Host' });
    const guests = [];
    for (let i = 1; i < seats; i++) {
      const offer = await host.invite();
      const guest = await Room.join({
        code: offer, name: 'Guest ' + i, rules, cards, rtc
      });
      guests.push(guest);
      await host.acceptAnswer(guest.answerCode);
      await tick();
      guest.ready(true);
      await tick();
    }
    host.start();
    await tick();
    let turns = 0;
    while (host.getInfo().view.phase !== 'roundOver' &&
           host.getInfo().view.phase !== 'gameOver' && turns < 115) {
      const view = host.getInfo().view;
      const playerIdx = view.phase === 'priestess'
        ? view.players.findIndex(p => p.id === view.pendingPriestess.playerId)
        : view.activePlayerIdx;
      const player = view.players[playerIdx];
      const session = playerIdx === 0 ? host : guests[playerIdx - 1];
      const myView = session.getInfo().view;
      const mine = myView.players[playerIdx];
      let command;
      if (view.phase === 'bidding') {
        command = { type: 'SUBMIT_BID', bid: 0 };
      } else if (view.phase === 'priestess') {
        const max = rules.cardsPerPlayer(view.mode, view.round, seats);
        command = { type: 'CHOOSE_PRIESTESS', delta: mine.bid < max ? 1 : -1 };
      } else {
        const hand = mine.hand.map(uid => cards.DECK_BY_UID[uid]);
        const indices = rules.legalCardIndices(hand, {
          mode: view.mode, leadSuit: view.leadSuit,
          freeLead: view.oracleUid === 'major-4',
          trumpBan: view.trumpBan === playerIdx,
          mustPlayHighest: view.forcedPlayer === playerIdx
        });
        assert.ok(indices.length, 'no legal move in Standard for ' + seats + ' players');
        command = { type: 'PLAY_CARD', cardUid: mine.hand[indices[0]] };
      }
      session.action(command);
      await tick();
      turns++;
    }
    assert.equal(host.getInfo().view.phase, 'roundOver', 'round must finish: seats=' + seats);
    const hostInfo = host.getInfo();
    assert.ok(hostInfo.history.length > seats, 'host event history was recorded');
    assert.ok(hostInfo.history.some(e => e.type === 'RoundScored'));
    assert.ok(hostInfo.history.some(e => e.type === 'TrickResolved'));
    for (let i = 0; i < guests.length; i++) {
      const guestInfo = guests[i].getInfo();
      assert.deepEqual(guestInfo.history, hostInfo.history, 'same history for all participants');
      assert.deepEqual(guestInfo.view.roundSummary, hostInfo.view.roundSummary);
      assert.equal(guestInfo.view.players.filter(p => Object.hasOwn(p, 'hand')).length, 1);
      assert.equal(guestInfo.view.players[i + 1].hand.length, 0, 'guest finished own hand');
    }
    for (const packet of transmitted.filter(x => x.direction === 'host-to-guest' && x.value.type === 'state')) {
      assert.ok(Array.isArray(packet.value.events));
      assert.ok(packet.value.events.every(e => e.sequence === packet.value.view.sequence));
      assert.ok(packet.value.events.every(e => !(e.type === 'CardPlayed' && e.hidden && Object.hasOwn(e,'uid'))),
        'Moon identity must not leak via public event');
    }
    host.close();
    guests.forEach(g => g.close());
  }
});


async function recoveryFixture(seats = 2, extra = {}) {
  const net = mockNetwork();
  const host = Room.createHost({ rules, cards, seats, mode: 'raw', rtc: net.rtc,
    idFactory: ids(), ...extra });
  const guests = [];
  const slots = [];
  for (let i=1; i<seats; i++) {
    const offer = await host.invite();
    slots.push(JSON.parse(offer).slotId);
    const guest = await Room.join({ code: offer, rules, cards, rtc: net.rtc,
      graceMs: extra.graceMs });
    guests.push(guest);
    await host.acceptAnswer(guest.answerCode); await tick();
    guest.ready(true); await tick();
  }
  host.start(); await tick();
  return { net, host, guests, slots };
}
async function resumeSeat(host, guest) {
  const offer = await host.rejoinOffer(guest.getInfo().playerId);
  const next = await guest.rejoin(offer);
  await host.acceptAnswer(next.answerCode); await tick();
  assert.equal(next.getInfo().connectionState, 'CONNECTED');
  return next;
}

test('rejoin preserves seat, hand, state, history and fences old callbacks', async t => {
  const { net, host, guests, slots } = await recoveryFixture();
  let guest = guests[0];
  t.after(() => { host.close(); guest.close(); });
  const before = guest.getInfo();
  await assert.rejects(() => host.rejoinOffer(before.playerId), /SEAT_ACTIVE/);
  net.drop(slots[0]); await tick();
  assert.equal(host.getInfo().paused, true);
  assert.equal(host.getInfo().ended, false);
  assert.equal(host.getInfo().roster[1].id, before.playerId);
  assert.throws(() => host.action({ type: 'SUBMIT_BID', bid: 0 }), /pausiert/);
  assert.equal(guest.getInfo().connectionState, 'LOST');
  guest = await resumeSeat(host, guest);
  assert.equal(host.getInfo().paused, false);
  assert.equal(guest.getInfo().paused, false);
  assert.equal(guest.getInfo().playerId, before.playerId);
  assert.deepEqual(guest.getInfo().view, before.view);
  assert.deepEqual(guest.getInfo().history, before.history);
  net.staleClose(slots[0]);
  net.inject(slots[0], { type: 'action', connectionEpoch: 1, requestNo: 1,
    commandId: '1'.repeat(32), expectedSequence: before.view.sequence,
    command: { type: 'SUBMIT_BID', bid: 0 } });
  assert.equal(host.getInfo().paused, false);
  assert.equal(host.getInfo().view.sequence, before.view.sequence);
  const sync = net.transmitted.find(p => p.value.type === 'rejoin_sync').value;
  assert.equal(sync.view.players.filter(p => Object.hasOwn(p, 'hand')).length, 1);
  assert.ok(!Object.hasOwn(sync.view, 'nextToken') && !Object.hasOwn(sync.view, 'token'));
  assert.ok(!JSON.stringify(host.getInfo()).includes(sync.nextToken));
  assert.ok(!JSON.stringify(guest.getInfo()).includes(sync.nextToken));
  assert.equal(sync.nextToken.length, 64);
  assert.notEqual(sync.nextToken, net.transmitted.find(p => p.value.type === 'welcome').value.token);
  host.action({ type: 'SUBMIT_BID', bid: 0 }); await tick();
  guest.action({ type: 'SUBMIT_BID', bid: 0 }); await tick();
  assert.equal(host.getInfo().view.sequence, before.view.sequence + 2);
});

test('applied command with lost snapshot and ACK is replayed only as public history', async t => {
  const { net, host, guests, slots } = await recoveryFixture();
  let guest = guests[0];
  t.after(() => { host.close(); guest.close(); });
  host.action({ type: 'SUBMIT_BID', bid: 0 }); await tick();
  const before = guest.getInfo().view.sequence;
  net.filter((direction, msg) => direction === 'host-to-guest' && ['state','action_result'].includes(msg.type));
  guest.action({ type: 'SUBMIT_BID', bid: 0 }); await tick();
  const original = net.transmitted.find(p => p.value.type === 'action').value;
  assert.equal(host.getInfo().view.sequence, before + 1);
  assert.equal(guest.getInfo().view.sequence, before);
  assert.equal(guest.getInfo().pendingAction, true);
  net.drop(slots[0]); net.filter(() => false); await tick();
  guest = await resumeSeat(host, guest);
  assert.equal(guest.getInfo().pendingAction, false);
  assert.equal(guest.getInfo().view.sequence, before + 1);
  assert.deepEqual(guest.getInfo().history, host.getInfo().history);
  const sync = net.transmitted.find(p => p.value.type === 'rejoin_sync');
  net.inject(sync.slotId, { ...original, connectionEpoch: sync.value.connectionEpoch });
  await tick();
  assert.equal(host.getInfo().view.sequence, before + 1);
  assert.equal(net.transmitted.filter(p => p.value.type === 'action_result' &&
    p.value.commandId === original.commandId && p.value.status === 'APPLIED').length, 2);
  net.inject(sync.slotId, { ...original, connectionEpoch: sync.value.connectionEpoch,
    command: { type: 'SUBMIT_BID', bid: 1 } });
  await tick();
  assert.ok(net.transmitted.some(p => p.value.type === 'error' && p.value.message === 'REPLAY_CONFLICT'));
  assert.equal(host.getInfo().view.sequence, before + 1);
});

test('an unprocessed pending command is retried once with the same ID after rejoin', async t => {
  const { net, host, guests, slots } = await recoveryFixture();
  let guest = guests[0];
  t.after(() => { host.close(); guest.close(); });
  host.action({ type: 'SUBMIT_BID', bid: 0 }); await tick();
  const before = host.getInfo().view.sequence;
  net.filter((direction, msg) => direction === 'guest-to-host' && msg.type === 'action');
  guest.action({ type: 'SUBMIT_BID', bid: 0 }); await tick();
  assert.equal(host.getInfo().view.sequence, before);
  net.drop(slots[0]); net.filter(() => false); await tick();
  guest = await resumeSeat(host, guest); await tick();
  const actions = net.transmitted.filter(p => p.value.type === 'action');
  assert.equal(actions.length, 2);
  assert.equal(actions[0].value.commandId, actions[1].value.commandId);
  assert.equal(host.getInfo().view.sequence, before + 1);
  assert.equal(guest.getInfo().pendingAction, false);
});

test('invalid proof never receives private snapshot and a legitimate retry succeeds', async t => {
  const { net, host, guests, slots } = await recoveryFixture();
  let guest = guests[0];
  t.after(() => { host.close(); guest.close(); });
  net.drop(slots[0]); await tick();
  const offer = await host.rejoinOffer(guest.getInfo().playerId);
  const meta = JSON.parse(offer);
  const attacker = await net.rtc.joinOffer(offer, { onMessage: () => {}, onStatus: () => {} });
  await host.acceptAnswer(attacker.answerCode); await tick();
  const challenge = net.transmitted.find(p => p.slotId === meta.slotId && p.value.type === 'rejoin_challenge').value;
  await assert.rejects(() => host.rejoinOffer(guest.getInfo().playerId), /REJOIN_IN_PROGRESS/);
  attacker.send({ type: 'rejoin_hello', roomVersion: Room.ROOM_VERSION, roomId: meta.roomId,
    matchId: meta.matchId, playerId: meta.playerId, attemptId: meta.slotId,
    challenge: challenge.challenge, ruleset: rules.RULESET_VERSION, proof: '0'.repeat(64), lastAckSequence: 0 });
  await tick();
  assert.ok(net.transmitted.some(p => p.slotId === meta.slotId && p.value.type === 'rejoin_error' && p.value.code === 'INVALID_TOKEN'));
  assert.ok(!net.transmitted.some(p => p.slotId === meta.slotId && p.value.type === 'rejoin_sync'));
  assert.equal(host.getInfo().paused, true);
  guest = await resumeSeat(host, guest);
  assert.equal(host.getInfo().paused, false);
});

test('rotation interrupted before SYNC_ACK accepts pending key without resetting the deadline', async t => {
  const { net, host, guests, slots } = await recoveryFixture();
  let guest = guests[0];
  t.after(() => { host.close(); guest.close(); });
  net.drop(slots[0]); await tick();
  const deadline = host.getInfo().deadline;
  const offer = await host.rejoinOffer(guest.getInfo().playerId);
  guest = await guest.rejoin(offer);
  net.filter((direction, msg) => direction === 'guest-to-host' && msg.type === 'sync_ack');
  await host.acceptAnswer(guest.answerCode); await tick();
  assert.equal(guest.getInfo().connectionState, 'SYNCING');
  net.drop(JSON.parse(offer).slotId); await tick();
  assert.equal(host.getInfo().deadline, deadline);
  net.filter(() => false);
  guest = await resumeSeat(host, guest);
  assert.equal(host.getInfo().paused, false);
});

test('multiple missing seats keep the match paused until all have recovered', async t => {
  const { net, host, guests, slots } = await recoveryFixture(3);
  t.after(() => { host.close(); guests.forEach(g => g.close()); });
  net.drop(slots[0]); net.drop(slots[1]); await tick();
  guests[0] = await resumeSeat(host, guests[0]);
  assert.equal(host.getInfo().paused, true);
  assert.equal(guests[0].getInfo().paused, true);
  guests[1] = await resumeSeat(host, guests[1]);
  assert.equal(host.getInfo().paused, false);
  assert.equal(guests[0].getInfo().paused, false);
});

test('rejoin deadline and token expiry are enforced; explicit host abort is terminal', async t => {
  let clock = 1000;
  const a = await recoveryFixture(2, { now: () => clock, graceMs: 100, tokenTtlMs: 10 });
  t.after(() => { a.host.close(); a.guests[0].close(); });
  clock += 11;
  a.net.drop(a.slots[0]); await tick();
  await assert.rejects(() => a.host.rejoinOffer(a.guests[0].getInfo().playerId), /TOKEN_EXPIRED/);
  clock += 101;
  await assert.rejects(() => a.host.rejoinOffer(a.guests[0].getInfo().playerId), /nicht wiederherstellbar/);
  assert.equal(a.host.getInfo().ended, true);
  assert.equal(a.host.getInfo().endReason, 'REJOIN_TIMEOUT');
  const b = await recoveryFixture();
  t.after(() => { b.host.close(); b.guests[0].close(); });
  b.host.close(); await tick();
  assert.equal(b.guests[0].getInfo().ended, true);
  assert.equal(b.guests[0].getInfo().endReason, 'HOST_ABORTED');
});


test('old credential is rejected after committed rotation, while the newest credential recovers', async t => {
  const { net, host, guests, slots } = await recoveryFixture();
  let guest = guests[0];
  t.after(() => { host.close(); guest.close(); });
  const welcome = net.transmitted.find(p => p.value.type === 'welcome').value;
  net.drop(slots[0]); await tick();
  guest = await resumeSeat(host, guest);
  const firstRecovery = net.transmitted.find(p => p.value.type === 'rejoin_sync');
  net.drop(firstRecovery.slotId); await tick();
  const offer = await host.rejoinOffer(welcome.playerId);
  const meta = JSON.parse(offer);
  const stale = await Room.join({ code: offer, rules, cards, rtc: net.rtc,
    recovery: { roomId: meta.roomId, playerId: meta.playerId, matchId: meta.matchId, token: welcome.token } });
  await host.acceptAnswer(stale.answerCode); await tick();
  assert.equal(stale.getInfo().connectionState, 'LOST');
  assert.ok(!net.transmitted.some(p => p.slotId === meta.slotId && p.value.type === 'rejoin_sync'));
  assert.equal(host.getInfo().paused, true);
  net.drop(meta.slotId); stale.close(); await tick();
  guest = await resumeSeat(host, guest);
  assert.equal(host.getInfo().paused, false);
});

test('reload behind retained history restores private state and marks truncated chronicle', async t => {
  const { net, host, guests, slots } = await recoveryFixture(6);
  let guest = guests[0];
  t.after(() => { host.close(); guests.forEach(g => g.close()); guest.close(); });
  const welcome = net.transmitted.find(p => p.value.type === 'welcome').value;
  let steps = 0;
  while (host.getInfo().history[0].sequence === 1 && steps++ < 400) {
    const v = host.getInfo().view;
    if (v.phase === 'gameOver') break;
    if (v.phase === 'roundOver') { host.nextRound(); await tick(); continue; }
    const session = v.activePlayerIdx === 0 ? host : guests[v.activePlayerIdx - 1];
    const myView = session.getInfo().view;
    const hand = myView.players[v.activePlayerIdx].hand;
    const legal = v.phase === 'playing' ? rules.legalCardIndices(hand.map(uid => cards.DECK_BY_UID[uid]), {
      mode: v.mode, leadSuit: v.leadSuit, freeLead: v.oracleUid === 'major-4',
      trumpBan: v.trumpBan === v.activePlayerIdx, mustPlayHighest: v.forcedPlayer === v.activePlayerIdx
    }) : [];
    if (v.phase === 'playing') assert.ok(legal.length, 'fixture must choose a legal card');
    const command = v.phase === 'bidding' ? { type: 'SUBMIT_BID', bid: 0 } :
      { type: 'PLAY_CARD', cardUid: hand[legal[0]] };
    session.action(command); await tick();
    assert.equal(host.getInfo().view.sequence, v.sequence + 1);
  }
  assert.ok(host.getInfo().history[0].sequence > 1, 'fixture must evict old history');
  const expectedView = guest.getInfo().view;
  net.drop(slots[0]); await tick();
  const offer = await host.rejoinOffer(welcome.playerId);
  const meta = JSON.parse(offer);
  guest = await Room.join({ code: offer, rules, cards, rtc: net.rtc,
    recovery: { roomId: meta.roomId, playerId: meta.playerId, matchId: meta.matchId, token: welcome.token } });
  await host.acceptAnswer(guest.answerCode); await tick();
  assert.equal(guest.getInfo().connectionState, 'CONNECTED');
  assert.equal(guest.getInfo().historyTruncated, true);
  assert.deepEqual(guest.getInfo().view, expectedView);
  assert.deepEqual(guest.getInfo().history, host.getInfo().history);
  assert.ok(guest.getInfo().history.length <= 180);
});

test('transport send failure pauses host immediately without rolling back a committed move', async t => {
  const { net, host, guests, slots } = await recoveryFixture();
  let guest = guests[0];
  t.after(() => { host.close(); guest.close(); });
  const before = host.getInfo().view.sequence;
  net.filter((direction, msg) => {
    if (direction === 'host-to-guest' && msg.type === 'state') throw new Error('simulated send failure');
    return false;
  });
  host.action({ type: 'SUBMIT_BID', bid: 0 }); await tick();
  assert.equal(host.getInfo().view.sequence, before + 1);
  assert.equal(host.getInfo().paused, true);
  net.drop(slots[0]); net.filter(() => false); await tick();
  guest = await resumeSeat(host, guest);
  assert.equal(guest.getInfo().view.sequence, before + 1);
  assert.equal(host.getInfo().paused, false);
});
