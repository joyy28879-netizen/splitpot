# DoraHacks Submission — SplitPot

- **Hackathon:** Gnome Tavern Hackathon | Gno.land
- **Project Name:** SplitPot
- **Category:** On-Chain Treasury / Group Payments / DeFi Primitive
- **Realm Path:** `gno.land/r/nym-questhall001/splitpot`
- **Target Network:** Gno.land Onyx Testnet (`onyx-1`)

---

## Elevator Pitch

**SplitPot** is a deterministic on-chain group prize, revenue, and expense splitter built natively for Gno.land. Create a 1–10 recipient pot with basis-point shares summing to `10,000 bps` (100.00%), accept `ugnot` deposits from anyone, and let every recipient pull their combined earnings across all pots in a single zero-DoS Checks-Effects-Interactions transaction — with exact integer dust accounting so not a single `ugnot` is ever lost.

---

## Key Technical Highlights

1. **Pull-Over-Push Architecture (Zero DoS Risk)**
   - Deposits never loop over external transfers. Instead, `Deposit()` and optional `CreatePot()` initial funding deterministically credit an AVL-backed claimable ledger (`balances`).
   - Recipients withdraw their entire accumulated balance across multiple pots in one atomic `Withdraw()` call using `banker.NewBanker(banker.BankerTypeRealmSend, cur)` strictly *after* clearing ledger state (Checks-Effects-Interactions).
2. **Overflow-Safe Exact Dust Accounting**
   - Integer floor math `(amount/10000)*bps + ((amount%10000)*bps)/10000` prevents `int64` overflow even on massive deposits.
   - Any remainder (`amount - sum(floor_shares)`) is automatically awarded to Recipient #1, guaranteeing `sum(allocations) == deposit_amount` down to the last `ugnot`.
3. **Strict Gno v1.8.0 Idioms & Security**
   - Direct EOA enforcement via `cur.Previous().IsUserCall()` paired with `unsafe.OriginSend()`.
   - Single-denom validation (`ugnot` only, `>= 100000 ugnot` minimum deposit), duplicate/invalid address checks, and creator-only `ClosePot()` that blocks future deposits without ever freezing unclaimed withdrawals.
   - Exposes both `CreatePot` (typed slices) and `CreatePotCSV` (native `MsgCall` / Adena / `gnokey maketx call` compatibility).
4. **Full-Stack On-Chain UX**
   - Multi-route `Render()` (`""`, `"pot/<id>"`, `"help"`) with copyable `gnokey` snippets.
   - Dedicated Web UI (`web/`) supporting live Onyx Testnet ABCI `ResponseBase.Data` sync (`vm/qeval` + `vm/qrender`), Adena Wallet integration, and an instant zero-setup Local Sandbox Mode for judges.

---

## Verification Summary

- **Realm Unit Tests:** 9/9 passing under Gno `v1.8.0` (`gno test -v .`), including `banker.NewReadonlyBanker()` balance proofs and `uassert.AbortsWithMessage` failure-mode assertions.
- **Web Client:** Pure HTML/CSS/JS with zero build steps; verified with `node --check web/app.js`.

---

## Verified Live Onyx Testnet Deployment (`onyx-1`)

- **Live Deployment Link**: `https://onyx.testnets.gno.land/r/nym-questhall001/splitpot`
- **Pot #1 Detail Link**: `https://onyx.testnets.gno.land/r/nym-questhall001/splitpot:pot/1`
- **Vault Address**: `g1qamllk0nh66luwe4fe6w30vxh9sx93nfav9qg2` (`15 GNOT` live escrowed split across 3 recipients: 50% / 30% / 20%)
- **On-Chain Transaction Hashes**:
  - Deploy (`height 1573304`): `BJXu73LviiD9/zncUO9RE8uM0snr8Ebwy9yIEwKqxUo=`
  - `CreatePotCSV #1` (`10 GNOT`, `height 1573325`): `DP8YAL4LrobTYStEqfJe6vvyWT+PqQQOL6Ml5kt9x7Q=`
  - `Deposit #1` (`+5 GNOT`, `height 1573327`): `6Fox/N/VzJlQkqOh8cu8w5AVNUESrXbPA4Z+5Ymt/Tk=`
