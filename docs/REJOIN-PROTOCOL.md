# Private room Rejoin — Room protocol v2 (P1)

Scope: unranked, 2–6 players, host tab remains alive. No signaling service,
host migration, host reload, persistent host state, or guaranteed cross-NAT connectivity.
Use HTTPS/localhost; exchange SDP over a trusted out-of-band channel. STUN/TURN remains
unchanged. A malicious host can see the full deck as in the original architecture.

## Identity and credentials

Room and match IDs, stable player ID (p-<slotId>), and transient SDP slot/attempt ID
are distinct. Rejoin offers carry the room/match/player and a fresh random attempt
identifier, never a secret. The host reserves the old seat, closes the failed link,
and accepts only a single recovery attempt per seat. The actual callback identity
plus connection epoch fences messages and delayed close callbacks from stale links.
A still-connected seat cannot be taken over. While any seat is absent, host and guest
game actions are disabled; all commands are also gated by the host.

On initial welcome, the host sends a 32-byte cryptographic random token on the private
encrypted DataChannel. Only SHA-256(token) is retained by the host; the guest keeps
the token in memory and same-tab sessionStorage (room/player/match, pending request).
The token is never exported in getInfo(), public history, projected snapshot, SDP or
diagnostics. The hash is an authentication key and must also remain secret.
Credential lifetime is 24h from issue or successful rotation (not sliding during
normal play). Explicit end/revocation clears it. Storage failure leaves memory-only
recovery; closing the tab or a browser clearing storage can lose the credential.
XSS can access same-origin storage. No account or host migration is provided.

## Handshake

1. On terminal transport loss (ICE degraded can first recover on the existing channel),
   host marks the seat disconnected and starts a fixed 180s deadline. Guest shows LOST.
2. Host selects that player and creates a new offer; guest pastes it and creates an answer.
   After reload, use the normal join button with the rejoin offer. Host accepts the answer.
   Replacing a not-yet-authenticating offer invalidates it. A handshake has a 15s timeout.
3. Host sends rejoin_challenge with a fresh 256-bit challenge and HMAC-SHA-256 proofs
   using current/pending credential hash. Transcript = JSON array of role, room protocol
   version, room, match, player, attempt ID, challenge. Guest verifies host proof and
   responds with role-separated guest proof, last applied sequence and ruleset version.
   Proofs are bound to an attempt; a reused challenge or wrong proof cannot authenticate.
   This authenticates possession of the existing credential, not an external identity;
   SDP exchange must still be trusted (active signaling relay attacks are outside scope).
4. Host validates proof, seat, versions and deadline. It creates a new credential hash
   and sends rejoin_sync (recipient projection, request watermark/result, replay count,
   new credential in private envelope). Old and pending hashes are accepted only in
   subsequent disconnected recovery until ACK commits rotation. No token in the view.
5. Host sends rejoin_events in batches of at most 10 and rejoin_sync_end. Guest validates
   projection and sequence, merges public events by sequence:eventIndex (conflicts fail),
   replaces the view, reconciles pending command, and persists the new credential before
   sync_ack. A reload without retained history requests replay from sequence zero.
6. Host promotes pending credential on sync_ack and sends rejoin_commit. Guest sends
   commit_ack; host binds connection, advances epoch, clears deadline, and broadcasts
   roster including pause status. Only when every seat is connected can play resume.
   If a handshake fails, its channel is fenced and the original deadline remains.
   A subsequent attempt may prove either still-valid hash if rotation was interrupted.
   No in-flight gameplay is processed by an uncommitted connection.

## State and command semantics

The existing deterministic reducer and snapshotFor(game, playerId) remain authoritative.
A current snapshot may have the same sequence as the guest's last view. Replay restores
the chronicle, never re-applies game commands or effects. The host retains at most 180
public events (whole-sequence eviction), and sends events after min(host acknowledged,
guest retained sequence). On history truncation the guest marks the chronicle incomplete
and trusts the current private projection. Opponent hand, seed/RNG and concealed Moon
identity are not sent. Wire messages retain existing maximum size; replay is chunked.

Each action carries match ID, current connection epoch, monotonically increasing requestNo,
random commandId, expected sequence, and normalized command payload. Host binds actor
to seat, checks connection identity, match, versions and sequence. A replay of the same
request and payload returns the original result, not a second application. Different
payload or duplicate command ID is rejected; old evicted request numbers are rejected.
Host keeps a 128-result ledger and all command IDs for the finite match. Valid requests
are committed (accepted or rejected) before broadcast; paused requests are not consumed.
One outstanding command per guest is persisted. Rejoin reconciles the host watermark;
an unprocessed request retries with its original ID only if the expected sequence still
matches; otherwise the guest must choose a new action. Host commits the game state and
ledger synchronously before network sends. This provides at-most-once effects for the
lifetime of the host, not crash-safe distributed exactly-once delivery.

## Failure and UI

Host deadline is authoritative (absolute clock checks plus timers), expiry aborts the
match and revokes tokens. Guest timeout cannot distinguish a closed host tab from loss
of reachability. Explicit host close sends terminal end; a disconnected guest learns
through timeout if unreachable. Browser suspension and NAT can delay loss detection;
ICE retains its existing 12s transient-disconnect grace. A failed authentication never
receives snapshot. Guest shows lost, signaling, authentication, synchronization, paused
or terminal state, while original view remains visible if available. No game-rule change.
Multiple missing guests must all recover. Timeout values are P1 defaults, configurable
in Node fixtures; actual Internet/mobile behavior must be checked before release.

## Validation

npm test: existing RAW/Standard, new recovery simulations (same seat, stale callback,
lost ACK, pending retry, invalid proof, interrupted rotation, multiple guests, expiry,
host abort). Existing p2p-browser-smoke.cjs reloads the mobile viewport guest, exchanges
a new offer/answer and completes the existing round. CI runs both. Do not mark the issue
complete until CI passes; real cross-NAT/mobile testing remains a release gate.

Additional regression cases: committed rotation rejects the old key; recovery after history eviction preserves current state and explicitly marks the gap; a transport send failure immediately pauses the host without rolling back a committed action. Handshake deadline is checked absolutely, and the guest countdown uses relative remaining time to avoid host/guest wall-clock skew.

### Follow-up QA (#17)

Standard browser coverage exercises 2/3/6 seats, delayed and deliberately omitted application actions, guest reload, pending-request reconciliation and public HUD/history parity. It does not emulate real NAT traversal. Physical release gate: #24. See [MULTIPLAYER-QA.md](MULTIPLAYER-QA.md).
