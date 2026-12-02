# SplitPot — 2-Minute Judge Demo Script

This script walks through the complete **SplitPot** experience in under 2 minutes — both in the zero-setup **Local Sandbox Mode** and on **Onyx Testnet (`onyx-1`)**.

---

## Part 1: Verify On-Chain Realm Logic (20 seconds)

Run the Gno v1.8.0 test suite:

```bash
cd realm
GNOROOT="$HOME/.gno/gnoroot" "$HOME/.gno/bin/gno" test -v .
```

Highlight the passing tests:
- `TestCreatePotInitialDepositAndOddDustAccounting`: proves `100,001 ugnot` split `3333/3333/3334` distributes `33,331 + 33,330 + 33,340 = 100,001` with zero stranded dust.
- `TestPullWithdrawalAndReadonlyBankerBalances`: proves real `banker.BankerTypeRealmSend` transfers and exact `NewReadonlyBanker()` deltas.
- `TestClosePotBlocksNewDepositsButPreservesWithdrawals`: proves closing a pot stops new deposits without ever locking user funds.

---

## Part 2: Interactive Web UI Walkthrough (60 seconds)

Open `web/index.html` (or serve via `python3 -m http.server 8080` inside `web/`):

1. **One-Click 3-Way 100 GNOT Demo**:
   - Click **Run 3-Way 100 GNOT Demo** in the top bar.
   - Watch Pot #2 (`33.33% / 33.33% / 33.34%`) appear, receive `100 GNOT` from the Sponsor wallet, and immediately credit Alice (`33.33 GNOT`), Bob (`33.33 GNOT`), and Carol (`33.34 GNOT`).
   - Notice the Active Wallet automatically switches to **Alice** — her **Claimable Now** counter reflects her combined earnings across Pot #1 and Pot #2 (`38.33 GNOT`).
2. **Test Odd-Dust Accounting Live**:
   - On Pot #2, enter `100001` in the custom deposit box, change unit to `ugnot`, and click **Deposit**.
   - Check the Event Ledger: `1 ugnot dust -> Recipient #1` (Alice) is explicitly logged and credited.
3. **Atomic Pull Withdrawal**:
   - Click **Withdraw Claimable** on the green Pull-Over-Push Ledger card.
   - Alice's claimable balance resets to `0 GNOT`, her wallet balance increases atomically, and the Global Claimable Ledger updates live.
4. **Safe Closure**:
   - Switch Active Wallet back to **Creator (Lead)** and click **Close Pot** on Pot #2.
   - New deposits are now blocked on Pot #2, while Bob and Carol's balances remain safely withdrawable.

---

## Part 3: Live Onyx Testnet (`onyx-1`) Sync & CLI (40 seconds)

1. Click **Onyx Testnet (onyx-1)** in the header segmented toggle and click **Sync Chain**.
   - The UI sends live Tendermint ABCI `vm/qeval` (`GetBoardJSON()`) and `vm/qrender` queries to `https://rpc.onyx.gno.land` and decodes `ResponseBase.Data`.
2. Click **Connect Adena** to create pots, deposit, withdraw, or close pots directly on `onyx-1`.
3. Click **Render("help")** or **Render("pot/1")** in the **Realm Render & CLI Inspector** and click **Copy CLI** to get ready-to-run `gnokey maketx call` commands.
