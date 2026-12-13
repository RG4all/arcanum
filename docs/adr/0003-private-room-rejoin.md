# ADR 0003: Private room recovery without a backend

Status: accepted and merged via PR #21; 277 Node tests and Chromium CI passed.

We retain the authoritative game state in the host tab, reserve the disconnected seat,
and separate player identity from the transport attempt. Rejoin uses mutually verified
HMAC challenge proofs with rotating 256-bit credentials, host deadlines, fresh WebRTC
SDP exchange, private projection and public-only history replay. The guest command
ledger uses stable request/command IDs and host state sequences. Game core rules remain
unchanged. No host migration, cloud persistence or mandatory service is introduced.

See [REJOIN-PROTOCOL.md](../REJOIN-PROTOCOL.md) for wire flow, security assumptions,
timeout behavior, UI and test scope. The limitation is manual signaling and reliance on
host memory; alternatives (account backend, distributed state, TURN-only service) are
out of P1 scope.

Follow-up QA: #17 expands Standard browser coverage; physical network and device acceptance remains #24. Beta only.
