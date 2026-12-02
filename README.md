# SplitPot

**On-Chain Group Prize, Revenue & Expense Splitter on Gno.land**

Built for the **Gnome Tavern Hackathon | Gno.land**.

SplitPot lets hackathon teams, DAOs, guild treasuries, and friend groups define transparent basis-point (`10,000 bps = 100.00%`) payout pots on Gno.land, accept `ugnot` deposits from anyone, and let every recipient pull their accumulated balance in one atomic, zero-DoS transaction.

---

## Why SplitPot?

Splitting group prizes, protocol fees, or shared expenses on-chain usually fails in one of three ways:
1. **Manual multisig / spreadsheet payouts** — slow, error-prone, and dependent on one treasurer.
2. **Push-loop payouts** — iterating over recipients and sending coins directly in the deposit tx risks gas spikes or failing the entire deposit if one transfer fails.
3. **Rounding dust leakage** — naive integer division silently strands leftover `ugnot` permanently inside the contract.

**SplitPot solves all three cleanly in native Gno v1.8.0:**
- **Pull-over-Push Vault**: Deposits credit recipients' AVL-backed withdrawal ledgers (`balances`). Recipients withdraw accumulated earnings across *all* pots in one atomic **Checks-Effects-Interactions** `Withdraw()` call via `banker.BankerTypeRealmSend`.
- **Overflow-Safe Exact Dust Accounting**: Every share is computed as `(amount / 10000) * bps + ((amount % 10000) * bps) / 10000`, and any remainder (`dust = amount - distributed`) is deterministically routed to Recipient #1. Not a single `ugnot` is ever lost.
- **Safe Pot Closure**: Pot creators can call `ClosePot(potID)` to stop future deposits while leaving all previously allocated recipient balances withdrawable forever.
- **Strict Gno v1.8.0 Security**: Direct caller auth via `cur.Previous().IsUserCall()` paired with `unsafe.OriginSend()` single-denom validation (`ugnot` only, minimum `100,000 ugnot` = `0.1 GNOT`).

---

## Repository Structure

```text
03_tavern_splitpot/
├── realm/
│   ├── gnomod.toml          # module = "gno.land/r/nym-questhall001/splitpot"
│   ├── splitpot.gno         # Core Gno Realm (CreatePot, CreatePotCSV, Deposit, Withdraw, ClosePot, JSON & Render)
│   └── splitpot_test.gno    # 9 comprehensive Gno unit tests (100% pass)
├── web/
│   ├── index.html           # Interactive SplitPot Web UI
│   ├── styles.css           # Responsive editorial ledger styling
│   └── app.js               # Onyx ABCI ResponseBase.Data live sync + Adena Wallet + Local Sandbox
├── README.md
├── DEMO_SCRIPT.md
└── DORAHACKS_SUBMISSION.md
```

---

## Realm API (`gno.land/r/nym-questhall001/splitpot`)

| Function | Description |
|---|---|
| `CreatePot(cur realm, name, description string, recipients []string, bps []int64) uint64` | Creates a pot for 1–10 unique valid addresses whose positive `bps` sum to `10000`. Optional attached `ugnot` (`>= 100000 ugnot`) is split immediately. |
| `CreatePotCSV(cur realm, name, description, recipientsCSV, bpsCSV string) uint64` | `MsgCall` / Adena / `gnokey maketx call` friendly entrypoint accepting comma-separated recipients & bps. |
| `Deposit(cur realm, potID uint64) int64` | Anyone sends `>= 100000 ugnot` into an open pot; deterministically splits into recipients' claimable balances. |
| `Withdraw(cur realm) int64` | Pulls the caller's full accumulated `ugnot` across all pots in one CEI transaction. |
| `ClosePot(cur realm, potID uint64)` | Creator closes a pot to new deposits; existing claimable balances stay withdrawable forever. |
| `GetPotJSON(potID uint64) string` | Read-only JSON query for a single pot and its recipient breakdown. |
| `GetBoardJSON() string` | Read-only JSON query returning protocol totals, all pots, and claimable balances map. |
| `GetBalance(addr string) int64` | Read-only query returning current claimable `ugnot` for `addr`. |
| `GetWithdrawnTotal(addr string) int64` | Read-only query returning lifetime claimed `ugnot` for `addr`. |
| `Render(path string) string` | Multi-route Gno Markdown UI: `""` (board), `"pot/<id>"` (pot detail + CLI snippets), `"help"`. |

---

## Running Unit Tests Locally (Gno v1.8.0)

```bash
cd realm
GNOROOT="$HOME/.gno/gnoroot" "$HOME/.gno/bin/gno" test -v .
```

All 9 unit tests verify:
- Pot creation + odd-number dust accounting (`100001 ugnot` across `3333/3333/3334` bps -> `33331 + 33330 + 33340 = 100001`)
- Third-party deposits & multi-pot balance accumulation
- Atomic pull withdrawals with `banker.NewReadonlyBanker()` balance assertions & double-withdraw protection
- Invalid BPS sum, non-positive BPS, and mismatched slice lengths
- Empty, invalid, duplicate, and >10 recipient rejections
- Creator-only pot closure blocking new deposits while preserving recipient withdrawals
- Minimum deposit (`100000 ugnot`) & non-`ugnot` coin rejection
- All `Render()` routes, JSON escaping, and `GetBoardJSON()`
- `CreatePotCSV` MsgCall-friendly wrapper

---

## Running the Web UI

Serve the `web/` directory with any static HTTP server (or open `web/index.html` directly):

```bash
cd web
python3 -m http.server 8080
# Open http://localhost:8080
```

- **Local Sandbox Mode**: Works immediately with zero wallet setup. Click **Run 3-Way 100 GNOT Demo** to create a 3-way split, fund 100 GNOT, inspect exact allocations, and withdraw as Alice.
- **Onyx Testnet (`onyx-1`) Live Mode**: Queries `GetBoardJSON()` via ABCI `vm/qeval` (`ResponseBase.Data`) and `Render()` via `vm/qrender`, and broadcasts live transactions through **Adena Wallet** (or copyable `gnokey` CLI commands).

---

## Live Onyx Testnet Deployment Proof (`onyx-1`)

- **Live `gnoweb` URL**: https://onyx.testnets.gno.land/r/nym-questhall001/splitpot
- **Live Pot #1 Detail**: https://onyx.testnets.gno.land/r/nym-questhall001/splitpot:pot/1
- **Realm Package Path**: `gno.land/r/nym-questhall001/splitpot`
- **Realm Vault Address**: `g1qamllk0nh66luwe4fe6w30vxh9sx93nfav9qg2`
- **Deployer Address**: `g1t0w4nju8z0lpcxqxvclcd69va589qa5c5cnxz0` (`@nym-questhall001`)
- **Live On-Chain State**: `1 Open Pot` | `15 GNOT` total volume across 3 recipients (`7.5 GNOT` / `4.5 GNOT` / `3 GNOT` — 50% / 30% / 20%)
- **Verified Transactions (`onyx-1`)**:
  - Deploy `splitpot` (height `1573304`): `BJXu73LviiD9/zncUO9RE8uM0snr8Ebwy9yIEwKqxUo=`
  - `CreatePotCSV` #1 (`10 GNOT`, height `1573325`): `DP8YAL4LrobTYStEqfJe6vvyWT+PqQQOL6Ml5kt9x7Q=`
  - `Deposit` #1 (`+5 GNOT`, height `1573327`): `6Fox/N/VzJlQkqOh8cu8w5AVNUESrXbPA4Z+5Ymt/Tk=`
