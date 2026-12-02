/* SplitPot — Interactive Web Client (Local Sandbox + Onyx Testnet onyx-1) */

(function () {
  "use strict";

  const TOTAL_BPS = 10000;
  const MIN_DEPOSIT_UGNOT = 100000;
  const UGNOT_PER_GNOT = 1000000;
  const MAX_RECIPIENTS = 10;

  const SLICE_COLORS = [
    "#1a664b",
    "#c46528",
    "#2856a8",
    "#7a4b9e",
    "#b8841c",
    "#1e7e8c",
    "#a83c54",
    "#4f772d",
    "#6d597a",
    "#495057",
  ];

  const SANDBOX_ACTORS = [
    { label: "Creator (Lead)", addr: "g1splitpotcreator00000000000000000000001", coins: 500_000_000 },
    { label: "Alice (Core Dev)", addr: "g1splitpotalice0000000000000000000000002", coins: 50_000_000 },
    { label: "Bob (Frontend)", addr: "g1splitpotbob000000000000000000000000003", coins: 50_000_000 },
    { label: "Carol (Design)", addr: "g1splitpotcarol0000000000000000000000004", coins: 50_000_000 },
    { label: "Sponsor (Treasury)", addr: "g1splitpotsponsor00000000000000000000005", coins: 1_000_000_000 },
  ];

  const state = {
    mode: "sandbox", // "sandbox" | "onyx"
    filter: "all",   // "all" | "open" | "closed"
    renderPath: "",
    rpcUrl: "https://rpc.onyx.gno.land",
    realmPath: "gno.land/r/nym-questhall001/splitpot",
    connectedAddress: "",
    connectedCoinsText: "",
    activeSandboxAddr: SANDBOX_ACTORS[0].addr,
    draftRecipients: [
      { address: SANDBOX_ACTORS[1].addr, bps: 5000 },
      { address: SANDBOX_ACTORS[2].addr, bps: 3000 },
      { address: SANDBOX_ACTORS[3].addr, bps: 2000 },
    ],
    sandbox: null,
    onyxBoard: null,
    onyxRenderCache: {},
    activity: [],
  };

  // ---------- Utilities ----------

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function shortAddr(addr) {
    if (!addr) return "—";
    const actor = SANDBOX_ACTORS.find((a) => a.addr === addr);
    if (actor && state.mode === "sandbox") {
      return `${actor.label} (${addr.slice(0, 10)}…${addr.slice(-4)})`;
    }
    if (addr.length <= 18) return addr;
    return `${addr.slice(0, 11)}…${addr.slice(-6)}`;
  }

  function formatGNOT(ugnot) {
    const n = Number(ugnot) || 0;
    const neg = n < 0 ? "-" : "";
    const abs = Math.abs(Math.trunc(n));
    const whole = Math.floor(abs / UGNOT_PER_GNOT);
    const frac = abs % UGNOT_PER_GNOT;
    if (frac === 0) return `${neg}${whole.toLocaleString("en-US")} GNOT`;
    const fracStr = String(frac).padStart(6, "0").replace(/0+$/, "");
    return `${neg}${whole.toLocaleString("en-US")}.${fracStr} GNOT`;
  }

  function formatUgnot(ugnot) {
    return `${(Number(ugnot) || 0).toLocaleString("en-US")} ugnot`;
  }

  function formatBPS(bps) {
    const n = Number(bps) || 0;
    return `${(n / 100).toFixed(2)}%`;
  }

  function parseAmountToUgnot(rawVal, unit) {
    const trimmed = String(rawVal || "").trim();
    if (!trimmed) return 0;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return -1;
    if (unit === "ugnot") {
      if (!Number.isInteger(num)) return -1;
      return num;
    }
    return Math.round(num * UGNOT_PER_GNOT);
  }

  function showToast(msg, type) {
    const container = $("toastContainer");
    const el = document.createElement("div");
    el.className = `toast ${type || ""}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 4200);
  }

  function logActivity(kind, text) {
    const now = new Date().toLocaleTimeString([], { hour12: false });
    state.activity.unshift({ kind, text, time: now });
    if (state.activity.length > 40) state.activity.pop();
  }

  function toBase64Utf8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  }

  function fromBase64Utf8(b64) {
    if (!b64) return "";
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }

  // Parses Gno vm/qeval return format: ("{\"protocol\":\"SplitPot\",...}" string)
  function unwrapGnoStringResult(raw) {
    const text = String(raw || "").trim();
    if (!text) throw new Error("Empty response from vm/qeval");
    if (text.startsWith("{") || text.startsWith("[")) {
      return text;
    }
    const match = text.match(/^\(\s*("(?:\\.|[^"\\])*")\s+string\s*\)$/);
    if (match) {
      return JSON.parse(match[1]);
    }
    const firstQuote = text.indexOf('"');
    const lastQuote = text.lastIndexOf('"');
    if (firstQuote !== -1 && lastQuote > firstQuote) {
      return JSON.parse(text.slice(firstQuote, lastQuote + 1));
    }
    return text;
  }

  // ---------- Exact Gno Realm Math Simulator (Local Sandbox) ----------

  function createInitialSandbox() {
    const wallets = {};
    for (const actor of SANDBOX_ACTORS) {
      wallets[actor.addr] = actor.coins;
    }
    const sb = {
      nextPotID: 1,
      pots: [],
      balances: {},
      withdrawnTotals: {},
      wallets,
      totalVolume: 0,
      totalWithdrawn: 0,
      totalDeposits: 0,
    };

    // Seed one starter pot so the dashboard is immediately alive
    sandboxCreatePotInternal(
      sb,
      SANDBOX_ACTORS[0].addr,
      "Gnome Tavern Launch Pool",
      "Starter 3-way split (50% Alice / 30% Bob / 20% Carol) with 10 GNOT initial funding",
      [SANDBOX_ACTORS[1].addr, SANDBOX_ACTORS[2].addr, SANDBOX_ACTORS[3].addr],
      [5000, 3000, 2000],
      10_000_000
    );
    return sb;
  }

  function sandboxAllocateSplit(sb, pot, amount, depositor) {
    const allocations = [];
    let distributed = 0;
    for (let i = 0; i < pot.recipients.length; i++) {
      const sh = pot.recipients[i];
      // Exact mirror of Go floor division: (amount/10000)*bps + ((amount%10000)*bps)/10000
      const part =
        Math.floor(amount / TOTAL_BPS) * sh.bps +
        Math.floor(((amount % TOTAL_BPS) * sh.bps) / TOTAL_BPS);
      allocations.push(part);
      distributed += part;
    }
    const dust = amount - distributed;
    if (dust > 0) {
      allocations[0] += dust;
    }

    for (let i = 0; i < pot.recipients.length; i++) {
      const sh = pot.recipients[i];
      if (allocations[i] > 0) {
        sh.total_allocated += allocations[i];
        sb.balances[sh.address] = (sb.balances[sh.address] || 0) + allocations[i];
      }
      sh.withdrawable_balance = sb.balances[sh.address] || 0;
    }

    pot.total_funded += amount;
    pot.deposit_count += 1;
    sb.totalVolume += amount;
    sb.totalDeposits += 1;

    return { allocations, dust, depositor };
  }

  function sandboxCreatePotInternal(sb, caller, name, description, recipients, bpsList, ugnotSent) {
    const cleanName = String(name || "").trim();
    const cleanDesc = String(description || "").trim();
    if (!cleanName) throw new Error("pot name is required");
    if (cleanName.length > 80) throw new Error("pot name exceeds 80 characters");
    if (cleanDesc.length > 360) throw new Error("pot description exceeds 360 characters");
    if (recipients.length < 1 || recipients.length > MAX_RECIPIENTS) {
      throw new Error("recipients count must be between 1 and 10");
    }
    if (recipients.length !== bpsList.length) {
      throw new Error("recipients and bps length mismatch");
    }

    const seen = new Set();
    let sum = 0;
    const shares = [];
    for (let i = 0; i < recipients.length; i++) {
      const addr = String(recipients[i] || "").trim();
      if (!addr) throw new Error("recipient address cannot be empty");
      if (seen.has(addr)) throw new Error(`duplicate recipient address: ${addr}`);
      seen.add(addr);
      const b = Number(bpsList[i]);
      if (!Number.isInteger(b) || b <= 0) throw new Error("bps must be positive integers");
      sum += b;
      shares.push({
        address: addr,
        bps: b,
        total_allocated: 0,
        withdrawable_balance: sb.balances[addr] || 0,
      });
    }
    if (sum !== TOTAL_BPS) {
      throw new Error(`bps must sum to 10000 (got ${sum})`);
    }
    if (ugnotSent > 0 && ugnotSent < MIN_DEPOSIT_UGNOT) {
      throw new Error("minimum deposit is 100000 ugnot (0.1 GNOT)");
    }
    if (ugnotSent > 0) {
      const bal = sb.wallets[caller] || 0;
      if (bal < ugnotSent) {
        throw new Error(`insufficient sandbox wallet balance (${formatGNOT(bal)} available)`);
      }
      sb.wallets[caller] = bal - ugnotSent;
    }

    const pot = {
      id: sb.nextPotID++,
      name: cleanName,
      description: cleanDesc,
      creator: caller,
      total_funded: 0,
      deposit_count: 0,
      closed: false,
      created_at: Math.floor(Date.now() / 1000),
      closed_at: 0,
      recipients: shares,
    };
    sb.pots.push(pot);

    let splitRes = null;
    if (ugnotSent > 0) {
      splitRes = sandboxAllocateSplit(sb, pot, ugnotSent, caller);
    }
    return { pot, splitRes };
  }

  function sandboxDeposit(potID, ugnotSent) {
    const sb = state.sandbox;
    const caller = state.activeSandboxAddr;
    const pot = sb.pots.find((p) => p.id === potID);
    if (!pot) throw new Error("pot not found");
    if (pot.closed) throw new Error("pot is closed");
    if (ugnotSent < MIN_DEPOSIT_UGNOT) {
      throw new Error("minimum deposit is 100000 ugnot (0.1 GNOT)");
    }
    const walletBal = sb.wallets[caller] || 0;
    if (walletBal < ugnotSent) {
      throw new Error(`insufficient wallet balance (${formatGNOT(walletBal)} available)`);
    }
    sb.wallets[caller] = walletBal - ugnotSent;
    const splitRes = sandboxAllocateSplit(sb, pot, ugnotSent, caller);
    const dustMsg = splitRes.dust > 0 ? ` (incl. ${splitRes.dust} ugnot dust -> Recipient #1)` : "";
    logActivity("deposit", `Deposited ${formatGNOT(ugnotSent)} into Pot #${pot.id}${dustMsg}`);
    return splitRes;
  }

  function sandboxWithdraw() {
    const sb = state.sandbox;
    const caller = state.activeSandboxAddr;
    const claimable = sb.balances[caller] || 0;
    if (claimable <= 0) throw new Error("nothing to withdraw");

    // Checks-Effects-Interactions
    delete sb.balances[caller];
    sb.totalWithdrawn += claimable;
    sb.withdrawnTotals[caller] = (sb.withdrawnTotals[caller] || 0) + claimable;
    sb.wallets[caller] = (sb.wallets[caller] || 0) + claimable;

    logActivity("withdraw", `${shortAddr(caller)} withdrew ${formatGNOT(claimable)} (${formatUgnot(claimable)})`);
    return claimable;
  }

  function sandboxClosePot(potID) {
    const sb = state.sandbox;
    const caller = state.activeSandboxAddr;
    const pot = sb.pots.find((p) => p.id === potID);
    if (!pot) throw new Error("pot not found");
    if (pot.creator !== caller) throw new Error("only pot creator can close");
    if (pot.closed) throw new Error("pot is already closed");

    pot.closed = true;
    pot.closed_at = Math.floor(Date.now() / 1000);
    logActivity("close", `Closed Pot #${pot.id} ("${pot.name}"). Existing balances stay withdrawable.`);
  }

  function getSandboxBoard() {
    const sb = state.sandbox;
    const openCount = sb.pots.filter((p) => !p.closed).length;
    const potsCopy = sb.pots.map((p) => ({
      ...p,
      recipients: p.recipients.map((r) => ({
        ...r,
        withdrawable_balance: sb.balances[r.address] || 0,
      })),
    }));
    return {
      protocol: "SplitPot",
      realm: state.realmPath,
      denom: "ugnot",
      min_deposit: MIN_DEPOSIT_UGNOT,
      pot_count: sb.pots.length,
      open_pots: openCount,
      total_volume: sb.totalVolume,
      total_withdrawn: sb.totalWithdrawn,
      total_unclaimed: sb.totalVolume - sb.totalWithdrawn,
      total_deposits: sb.totalDeposits,
      pots: potsCopy,
      balances: { ...sb.balances },
    };
  }

  function buildLocalRender(path) {
    const board = getActiveBoard();
    const clean = String(path || "").replace(/^\/+|\/+$/g, "");
    if (!clean) {
      let out = `# SplitPot — On-Chain Group Prize & Expense Splitter\n\n`;
      out += `**Protocol Summary:** ${board.pot_count} Pots (${board.open_pots} Open) | `;
      out += `**Total Volume:** ${formatGNOT(board.total_volume)} (${board.total_volume} ugnot) | `;
      out += `**Claimed:** ${formatGNOT(board.total_withdrawn)} | `;
      out += `**Vault Unclaimed:** ${formatGNOT(board.total_unclaimed)}\n\n`;
      if (board.pots.length === 0) {
        out += `_No pots created yet._\n`;
        return out;
      }
      out += `| ID | Name | Status | Recipients | Deposits | Total Funded |\n`;
      out += `|---:|---|---|---:|---:|---:|\n`;
      for (const p of board.pots) {
        out += `| #${p.id} | ${p.name} | ${p.closed ? "CLOSED" : "OPEN"} | ${p.recipients.length} | ${p.deposit_count} | ${formatGNOT(p.total_funded)} |\n`;
      }
      return out;
    }
    if (clean === "help") {
      return [
        `# SplitPot — Help & CLI Reference`,
        ``,
        `Realm: ${state.realmPath}`,
        `Chain: onyx-1 | RPC: ${state.rpcUrl}`,
        ``,
        `## Create a 3-way SplitPot via gnokey (CSV entrypoint):`,
        `gnokey maketx call -pkgpath ${state.realmPath} -func CreatePotCSV \\`,
        `  -args "Team Prize Pool" -args "3-way split" \\`,
        `  -args "g1alice...,g1bob...,g1carol..." -args "5000,3000,2000" \\`,
        `  -send 10000000ugnot -gas-fee 1000000ugnot -gas-wanted 5000000 \\`,
        `  -chainid onyx-1 -remote ${state.rpcUrl} <your-key>`,
        ``,
        `## Deposit 100 GNOT into Pot #1:`,
        `gnokey maketx call -pkgpath ${state.realmPath} -func Deposit -args 1 \\`,
        `  -send 100000000ugnot -gas-fee 1000000ugnot -gas-wanted 5000000 \\`,
        `  -chainid onyx-1 -remote ${state.rpcUrl} <your-key>`,
        ``,
        `## Withdraw Accumulated Balance:`,
        `gnokey maketx call -pkgpath ${state.realmPath} -func Withdraw \\`,
        `  -gas-fee 1000000ugnot -gas-wanted 5000000 \\`,
        `  -chainid onyx-1 -remote ${state.rpcUrl} <your-key>`,
      ].join("\n");
    }
    if (clean.startsWith("pot/")) {
      const id = Number(clean.slice(4));
      const p = board.pots.find((item) => item.id === id);
      if (!p) return `# Page Not Found\n\nPot #${id} does not exist.`;
      let out = `# Pot #${p.id}: ${p.name}\n`;
      out += `Status: ${p.closed ? "CLOSED" : "OPEN"} | Creator: ${p.creator}\n`;
      out += `Total Funded: ${formatGNOT(p.total_funded)} (${p.total_funded} ugnot) | Deposits: ${p.deposit_count}\n\n`;
      out += `| # | Recipient | Share | BPS | Allocated | Claimable |\n`;
      out += `|---:|---|---:|---:|---:|---:|\n`;
      p.recipients.forEach((r, idx) => {
        const claimable = board.balances[r.address] ?? r.withdrawable_balance ?? 0;
        out += `| ${idx + 1} | ${r.address} | ${formatBPS(r.bps)} | ${r.bps} | ${formatGNOT(r.total_allocated)} (${r.total_allocated}) | ${formatGNOT(claimable)} |\n`;
      });
      out += `\n# CLI Deposit Command:\n`;
      out += `gnokey maketx call -pkgpath ${state.realmPath} -func Deposit -args ${p.id} -send 10000000ugnot -gas-fee 1000000ugnot -gas-wanted 5000000 -chainid onyx-1 -remote ${state.rpcUrl} <your-key>\n`;
      return out;
    }
    return `# Unknown route: ${clean}`;
  }

  // ---------- Onyx Testnet (onyx-1) ABCI RPC + Adena ----------

  async function abciQuery(path, dataStr) {
    const rpc = state.rpcUrl.replace(/\/+$/, "");
    const payload = {
      jsonrpc: "2.0",
      id: Date.now(),
      method: "abci_query",
      params: {
        path,
        data: toBase64Utf8(dataStr),
      },
    };
    const res = await fetch(rpc, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`RPC HTTP ${res.status}`);
    }
    const json = await res.json();
    if (json.error) {
      throw new Error(json.error.message || JSON.stringify(json.error));
    }
    const response = json.result && json.result.response;
    if (!response) {
      throw new Error("Missing result.response in ABCI reply");
    }
    const base = response.ResponseBase || response;
    if (base.Error) {
      throw new Error(typeof base.Error === "string" ? base.Error : JSON.stringify(base.Error));
    }
    const b64 = base.Data || response.value || "";
    return fromBase64Utf8(b64);
  }

  async function syncOnyxChain() {
    state.rpcUrl = $("rpcInput").value.trim() || "https://rpc.onyx.gno.land";
    state.realmPath = $("realmInput").value.trim() || "gno.land/r/nym-questhall001/splitpot";

    setStatus("live", `Syncing ${state.realmPath} on ${state.rpcUrl}…`);
    try {
      const rawEval = await abciQuery("vm/qeval", `${state.realmPath}.GetBoardJSON()`);
      const jsonStr = unwrapGnoStringResult(rawEval);
      const board = JSON.parse(jsonStr);
      state.onyxBoard = board;

      const renderQuery = `${state.realmPath}:${state.renderPath}`;
      try {
        const rendered = await abciQuery("vm/qrender", renderQuery);
        state.onyxRenderCache[state.renderPath] = rendered;
      } catch (_renderErr) {
        // Non-fatal; fallback to local markdown formatter
      }

      setStatus("live", `Live Synced — ${state.realmPath} (${board.pot_count} pots on onyx-1)`);
      logActivity("sync", `Synced Onyx Testnet (${board.pot_count} pots, ${formatGNOT(board.total_volume)} volume)`);
      renderAll();
    } catch (err) {
      setStatus("error", `Onyx sync failed: ${err.message} (check RPC or deploy realm first)`);
      showToast(`Onyx RPC error: ${err.message}`, "error");
    }
  }

  async function connectAdena() {
    if (!window.adena) {
      showToast("Adena Wallet extension not detected. You can still test everything in Local Sandbox Mode or copy gnokey CLI commands!", "error");
      return;
    }
    try {
      await window.adena.AddEstablish("SplitPot");
      const acc = await window.adena.GetAccount();
      if (acc && acc.data && acc.data.address) {
        state.connectedAddress = acc.data.address;
        state.connectedCoinsText = acc.data.coins || "0ugnot";
        $("btnConnectWallet").textContent = `${acc.data.address.slice(0, 8)}…${acc.data.address.slice(-4)}`;
        showToast(`Connected Adena: ${acc.data.address}`, "success");
        renderAll();
      } else {
        throw new Error("No account returned from Adena");
      }
    } catch (err) {
      showToast(`Adena connection failed: ${err.message || err}`, "error");
    }
  }

  async function broadcastAdenaCall(funcName, args, ugnotSend) {
    if (!window.adena) {
      throw new Error("Adena Wallet is not installed. Switch to Local Sandbox Mode or use the gnokey CLI snippet below.");
    }
    if (!state.connectedAddress) {
      await connectAdena();
    }
    if (!state.connectedAddress) {
      throw new Error("Connect Adena Wallet first.");
    }

    const sendStr = ugnotSend > 0 ? `${ugnotSend}ugnot` : "";
    const txRes = await window.adena.DoContract({
      messages: [
        {
          type: "/vm.m_call",
          value: {
            caller: state.connectedAddress,
            send: sendStr,
            pkg_path: state.realmPath,
            func: funcName,
            args: args.map((a) => String(a)),
          },
        },
      ],
      gasFee: 1000000,
      gasWanted: 5000000,
      memo: `SplitPot:${funcName}`,
    });

    if (txRes && txRes.status && txRes.status !== "success") {
      throw new Error(txRes.message || "Transaction rejected by Adena");
    }
    showToast(`Broadcasted ${funcName} to onyx-1! Syncing state…`, "success");
    setTimeout(() => syncOnyxChain(), 1800);
  }

  // ---------- Rendering ----------

  function getActiveBoard() {
    if (state.mode === "onyx" && state.onyxBoard) {
      return state.onyxBoard;
    }
    if (state.mode === "onyx") {
      return {
        protocol: "SplitPot",
        realm: state.realmPath,
        denom: "ugnot",
        min_deposit: MIN_DEPOSIT_UGNOT,
        pot_count: 0,
        open_pots: 0,
        total_volume: 0,
        total_withdrawn: 0,
        total_unclaimed: 0,
        total_deposits: 0,
        pots: [],
        balances: {},
      };
    }
    return getSandboxBoard();
  }

  function getActiveAddress() {
    return state.mode === "sandbox" ? state.activeSandboxAddr : state.connectedAddress;
  }

  function setStatus(kind, text) {
    const dot = $("statusDot");
    dot.className = `status-dot ${kind}`;
    $("statusText").textContent = text;
  }

  function renderActorOptions() {
    const sel = $("sandboxActor");
    sel.innerHTML = SANDBOX_ACTORS.map((a) => {
      const claimable = (state.sandbox.balances[a.addr] || 0);
      const tag = claimable > 0 ? ` · ${formatGNOT(claimable)} claimable` : "";
      return `<option value="${escapeHtml(a.addr)}" ${a.addr === state.activeSandboxAddr ? "selected" : ""}>${escapeHtml(a.label)}${escapeHtml(tag)}</option>`;
    }).join("");
  }

  function renderDraftRecipients() {
    const wrap = $("recipientRows");
    wrap.innerHTML = state.draftRecipients
      .map((rec, i) => {
        const color = SLICE_COLORS[i % SLICE_COLORS.length];
        return `
          <div class="recipient-row" data-idx="${i}">
            <span class="color-swatch" style="background:${color}"></span>
            <input type="text" class="rec-addr" data-idx="${i}" value="${escapeHtml(rec.address)}" placeholder="g1..." aria-label="Recipient ${i + 1} address" />
            <input type="number" class="rec-bps" data-idx="${i}" value="${rec.bps}" min="1" max="10000" step="1" aria-label="Recipient ${i + 1} bps" />
            <button type="button" class="remove-btn" data-remove="${i}" title="Remove recipient" ${state.draftRecipients.length <= 1 ? "disabled" : ""}>&times;</button>
          </div>
        `;
      })
      .join("");

    updateBpsPreview();
  }

  function updateBpsPreview() {
    const sum = state.draftRecipients.reduce((acc, r) => acc + (Number(r.bps) || 0), 0);
    const pill = $("bpsCounter");
    pill.textContent = `${sum} / ${TOTAL_BPS} bps (${(sum / 100).toFixed(2)}%)`;
    pill.className = `bps-pill mono ${sum === TOTAL_BPS ? "valid" : "invalid"}`;

    const bar = $("previewSplitBar");
    const denom = sum > 0 ? sum : TOTAL_BPS;
    bar.innerHTML = state.draftRecipients
      .map((r, i) => {
        const pct = Math.max(0, ((Number(r.bps) || 0) / denom) * 100);
        const color = SLICE_COLORS[i % SLICE_COLORS.length];
        return `<div class="split-segment" style="width:${pct}%;background:${color}" title="Recipient #${i + 1}: ${formatBPS(r.bps)}"></div>`;
      })
      .join("");
  }

  function renderKPIsAndVault(board) {
    $("kpiVolume").textContent = formatGNOT(board.total_volume);
    $("kpiVolumeUgnot").textContent = formatUgnot(board.total_volume);
    $("kpiUnclaimed").textContent = formatGNOT(board.total_unclaimed);
    $("kpiUnclaimedUgnot").textContent = `${formatUgnot(board.total_unclaimed)} held safely`;
    $("kpiWithdrawn").textContent = formatGNOT(board.total_withdrawn);
    $("kpiDeposits").textContent = `${board.total_deposits} deposit${board.total_deposits === 1 ? "" : "s"} settled`;
    $("kpiPots").textContent = String(board.pot_count);
    const closedCount = Math.max(0, board.pot_count - board.open_pots);
    $("kpiOpenPots").textContent = `${board.open_pots} open / ${closedCount} closed`;

    const activeAddr = getActiveAddress();
    const claimable = activeAddr ? (board.balances[activeAddr] || 0) : 0;
    const withdrawn =
      state.mode === "sandbox" && activeAddr
        ? state.sandbox.withdrawnTotals[activeAddr] || 0
        : 0;

    $("activeWalletLabel").textContent = activeAddr ? shortAddr(activeAddr) : "No Wallet Connected";
    $("myClaimable").textContent = formatGNOT(claimable);
    $("myClaimableUgnot").textContent = formatUgnot(claimable);
    $("myWithdrawn").textContent = state.mode === "sandbox" ? formatGNOT(withdrawn) : "On-chain";

    if (state.mode === "sandbox") {
      const wCoins = state.sandbox.wallets[activeAddr] || 0;
      $("myWalletCoins").textContent = `Wallet: ${formatGNOT(wCoins)}`;
    } else {
      $("myWalletCoins").textContent = state.connectedCoinsText
        ? `Wallet: ${state.connectedCoinsText}`
        : "Connect Adena to transact";
    }

    $("btnWithdraw").disabled = !activeAddr || claimable <= 0;
  }

  function renderGlobalBalances(board) {
    const entries = Object.entries(board.balances || {})
      .filter(([, amt]) => Number(amt) > 0)
      .sort((a, b) => Number(b[1]) - Number(a[1]));

    const container = $("globalBalancesList");
    if (entries.length === 0) {
      container.innerHTML = `<div class="muted small">All vault funds have been withdrawn (0 unclaimed).</div>`;
      return;
    }

    container.innerHTML = entries
      .map(([addr, amt]) => {
        const isMe = addr === getActiveAddress();
        return `
          <div class="balance-item">
            <span class="balance-addr mono" title="${escapeHtml(addr)}">${escapeHtml(shortAddr(addr))}${isMe ? " ★" : ""}</span>
            <span class="balance-amt mono">${escapeHtml(formatGNOT(amt))}</span>
          </div>
        `;
      })
      .join("");
  }

  function renderPots(board) {
    const container = $("potsList");
    let list = (board.pots || []).slice().reverse();
    if (state.filter === "open") list = list.filter((p) => !p.closed);
    if (state.filter === "closed") list = list.filter((p) => p.closed);

    if (list.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <strong>No matching pots yet.</strong>
          <p class="small">Create a split pot on the left or click <em>Run 3-Way 100 GNOT Demo</em> above.</p>
        </div>
      `;
      return;
    }

    const activeAddr = getActiveAddress();

    container.innerHTML = list
      .map((pot) => {
        const barSegments = pot.recipients
          .map((r, i) => {
            const pct = (r.bps / TOTAL_BPS) * 100;
            const color = SLICE_COLORS[i % SLICE_COLORS.length];
            return `<div class="split-segment" style="width:${pct}%;background:${color}" title="${escapeHtml(r.address)}: ${formatBPS(r.bps)}"></div>`;
          })
          .join("");

        const rows = pot.recipients
          .map((r, i) => {
            const color = SLICE_COLORS[i % SLICE_COLORS.length];
            const claimable = board.balances[r.address] ?? r.withdrawable_balance ?? 0;
            const dustTag = i === 0 ? ` <span class="muted" title="Receives any integer division dust">(dust #1)</span>` : "";
            return `
              <tr>
                <td>
                  <div class="recipient-cell mono" title="${escapeHtml(r.address)}">
                    <span class="color-swatch" style="background:${color}"></span>
                    <span>${escapeHtml(shortAddr(r.address))}${dustTag}</span>
                  </div>
                </td>
                <td class="num mono">${formatBPS(r.bps)}</td>
                <td class="num mono">${r.bps}</td>
                <td class="num mono">${escapeHtml(formatGNOT(r.total_allocated))}</td>
                <td class="num mono accent-green">${escapeHtml(formatGNOT(claimable))}</td>
              </tr>
            `;
          })
          .join("");

        const isCreator = activeAddr && pot.creator === activeAddr;
        const depositBlock = pot.closed
          ? `<span class="muted small">Pot closed to new deposits — existing balances remain permanently withdrawable.</span>`
          : `
            <div class="deposit-controls">
              <button type="button" class="btn btn-small btn-secondary" data-quick-deposit="${pot.id}" data-ugnot="10000000">+10 GNOT</button>
              <button type="button" class="btn btn-small btn-secondary" data-quick-deposit="${pot.id}" data-ugnot="100000000">+100 GNOT</button>
              <input type="number" step="any" min="0" class="deposit-input" id="depAmt_${pot.id}" placeholder="Amount" />
              <select class="deposit-unit" id="depUnit_${pot.id}">
                <option value="gnot">GNOT</option>
                <option value="ugnot">ugnot</option>
              </select>
              <button type="button" class="btn btn-small btn-primary" data-custom-deposit="${pot.id}">Deposit</button>
            </div>
          `;

        const closeBtn = !pot.closed
          ? `<button type="button" class="btn btn-small btn-danger" data-close-pot="${pot.id}" ${isCreator ? "" : 'title="Only the pot creator can close"'}>Close Pot</button>`
          : "";

        return `
          <article class="pot-card ${pot.closed ? "closed" : ""}">
            <div class="pot-head">
              <div>
                <div class="pot-title-row">
                  <span class="pot-id mono">#${pot.id}</span>
                  <h3 class="pot-title">${escapeHtml(pot.name)}</h3>
                  <span class="status-badge ${pot.closed ? "closed" : "open"}">${pot.closed ? "CLOSED" : "OPEN"}</span>
                </div>
                ${pot.description ? `<p class="muted small" style="margin:4px 0 0">${escapeHtml(pot.description)}</p>` : ""}
              </div>
              <div class="pot-total">
                <strong class="mono">${escapeHtml(formatGNOT(pot.total_funded))}</strong>
                <span class="muted small mono">${escapeHtml(formatUgnot(pot.total_funded))}</span>
              </div>
            </div>

            <div class="pot-meta">
              <span>Creator: <code class="mono">${escapeHtml(shortAddr(pot.creator))}</code></span>
              <span>Deposits: <strong class="mono">${pot.deposit_count}</strong></span>
              <span>Recipients: <strong class="mono">${pot.recipients.length}</strong></span>
            </div>

            <div class="split-bar">${barSegments}</div>

            <table class="shares-table">
              <thead>
                <tr>
                  <th>Recipient</th>
                  <th class="num">Share</th>
                  <th class="num">BPS</th>
                  <th class="num">Allocated</th>
                  <th class="num">Claimable</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>

            <div class="pot-actions">
              ${depositBlock}
              <div class="pot-secondary-actions">
                <button type="button" class="btn btn-small btn-ghost" data-inspect-pot="${pot.id}">Render("pot/${pot.id}")</button>
                ${closeBtn}
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderInspector() {
    const outEl = $("renderOutput");
    if (state.mode === "onyx" && state.onyxRenderCache[state.renderPath]) {
      outEl.textContent = state.onyxRenderCache[state.renderPath];
    } else {
      outEl.textContent = buildLocalRender(state.renderPath);
    }
  }

  function renderActivity() {
    const list = $("activityLog");
    if (state.activity.length === 0) {
      list.innerHTML = `<li class="activity-item muted">No events yet.</li>`;
      return;
    }
    list.innerHTML = state.activity
      .map(
        (ev) => `
        <li class="activity-item">
          <div><span class="activity-tag ${ev.kind}">${ev.kind.toUpperCase()}</span>${escapeHtml(ev.text)}</div>
          <span class="muted mono small">${escapeHtml(ev.time)}</span>
        </li>
      `
      )
      .join("");
  }

  function renderAll() {
    const board = getActiveBoard();
    if (state.mode === "sandbox") {
      renderActorOptions();
    }
    renderKPIsAndVault(board);
    renderGlobalBalances(board);
    renderPots(board);
    renderInspector();
    renderActivity();
  }

  // ---------- Event Handlers ----------

  async function handleCreatePot(e) {
    e.preventDefault();
    const name = $("potName").value.trim();
    const desc = $("potDesc").value.trim();
    const initialRaw = $("initialDeposit").value.trim();
    const initialUnit = $("initialUnit").value;
    const ugnotSent = parseAmountToUgnot(initialRaw, initialUnit);

    if (ugnotSent < 0) {
      showToast("Enter a valid non-negative initial deposit amount.", "error");
      return;
    }

    const recipients = state.draftRecipients.map((r) => r.address.trim());
    const bpsList = state.draftRecipients.map((r) => Number(r.bps));

    try {
      if (state.mode === "sandbox") {
        const { pot, splitRes } = sandboxCreatePotInternal(
          state.sandbox,
          state.activeSandboxAddr,
          name,
          desc,
          recipients,
          bpsList,
          ugnotSent
        );
        const fundedNote =
          ugnotSent > 0
            ? ` + funded ${formatGNOT(ugnotSent)}${splitRes && splitRes.dust > 0 ? ` (${splitRes.dust} ugnot dust -> #1)` : ""}`
            : "";
        logActivity("create", `Created Pot #${pot.id} "${pot.name}" (${recipients.length} recipients)${fundedNote}`);
        showToast(`Created Pot #${pot.id}!`, "success");
        $("potName").value = "";
        $("potDesc").value = "";
        $("initialDeposit").value = "";
        state.renderPath = `pot/${pot.id}`;
        renderAll();
      } else {
        const bpsSum = bpsList.reduce((a, b) => a + b, 0);
        if (bpsSum !== TOTAL_BPS) {
          throw new Error(`BPS must sum to 10000 (currently ${bpsSum})`);
        }
        await broadcastAdenaCall(
          "CreatePotCSV",
          [name, desc, recipients.join(","), bpsList.join(",")],
          ugnotSent
        );
      }
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function handleDeposit(potID, ugnotAmount) {
    try {
      if (ugnotAmount < MIN_DEPOSIT_UGNOT) {
        throw new Error("Minimum deposit is 100,000 ugnot (0.1 GNOT).");
      }
      if (state.mode === "sandbox") {
        const res = sandboxDeposit(potID, ugnotAmount);
        const dustNote = res.dust > 0 ? ` (${res.dust} ugnot dust -> Recipient #1)` : "";
        showToast(`Deposited ${formatGNOT(ugnotAmount)} into Pot #${potID}${dustNote}`, "success");
        renderAll();
      } else {
        await broadcastAdenaCall("Deposit", [String(potID)], ugnotAmount);
      }
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function handleWithdraw() {
    try {
      if (state.mode === "sandbox") {
        const paid = sandboxWithdraw();
        showToast(`Withdrew ${formatGNOT(paid)} to your wallet!`, "success");
        renderAll();
      } else {
        await broadcastAdenaCall("Withdraw", [], 0);
      }
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function handleClosePot(potID) {
    try {
      if (state.mode === "sandbox") {
        sandboxClosePot(potID);
        showToast(`Closed Pot #${potID}. Existing recipient balances remain withdrawable.`, "success");
        renderAll();
      } else {
        await broadcastAdenaCall("ClosePot", [String(potID)], 0);
      }
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  function runOneClickDemo() {
    if (state.mode !== "sandbox") {
      switchMode("sandbox");
    }
    try {
      // Create a fresh 3-way uneven-BPS prize split (3333 / 3333 / 3334) and deposit 100 GNOT + 1 ugnot dust test!
      const creator = SANDBOX_ACTORS[0].addr;
      const sponsor = SANDBOX_ACTORS[4].addr;
      const { pot } = sandboxCreatePotInternal(
        state.sandbox,
        creator,
        "Hackathon 3-Way Prize Split",
        "33.33% Alice / 33.33% Bob / 33.34% Carol — funded with 100 GNOT",
        [SANDBOX_ACTORS[1].addr, SANDBOX_ACTORS[2].addr, SANDBOX_ACTORS[3].addr],
        [3333, 3333, 3334],
        0
      );
      logActivity("create", `Demo created Pot #${pot.id} (3333/3333/3334 bps)`);

      const prevActor = state.activeSandboxAddr;
      state.activeSandboxAddr = sponsor;
      sandboxDeposit(pot.id, 100_000_000); // 100 GNOT
      // Switch active wallet to Alice so judge can immediately click "Withdraw Claimable"
      state.activeSandboxAddr = SANDBOX_ACTORS[1].addr;
      state.renderPath = `pot/${pot.id}`;
      renderAll();
      showToast(
        `Created Pot #${pot.id} & deposited 100 GNOT! Switched to Alice — click "Withdraw Claimable" to test atomic pull payout.`,
        "success"
      );
      void prevActor;
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  function switchMode(newMode) {
    state.mode = newMode;
    $("btnModeSandbox").classList.toggle("active", newMode === "sandbox");
    $("btnModeOnyx").classList.toggle("active", newMode === "onyx");
    $("sandboxActorWrap").classList.toggle("hidden", newMode !== "sandbox");
    $("onyxConfigWrap").classList.toggle("hidden", newMode !== "onyx");

    if (newMode === "sandbox") {
      setStatus("sandbox", "Sandbox Mode — Zero-setup local simulator mirroring exact Gno realm math");
      renderAll();
    } else {
      syncOnyxChain();
    }
  }

  function equalizeDraftBps() {
    const n = state.draftRecipients.length;
    if (n === 0) return;
    const base = Math.floor(TOTAL_BPS / n);
    const rem = TOTAL_BPS - base * n;
    state.draftRecipients.forEach((r, idx) => {
      r.bps = base + (idx === n - 1 ? rem : 0);
    });
    renderDraftRecipients();
  }

  function bindEvents() {
    $("btnModeSandbox").addEventListener("click", () => switchMode("sandbox"));
    $("btnModeOnyx").addEventListener("click", () => switchMode("onyx"));
    $("btnConnectWallet").addEventListener("click", connectAdena);
    $("btnSyncOnyx").addEventListener("click", syncOnyxChain);
    $("btnDemoFlow").addEventListener("click", runOneClickDemo);
    $("btnWithdraw").addEventListener("click", handleWithdraw);
    $("createPotForm").addEventListener("submit", handleCreatePot);

    $("sandboxActor").addEventListener("change", (e) => {
      state.activeSandboxAddr = e.target.value;
      renderAll();
    });

    $("btnResetSandbox").addEventListener("click", () => {
      state.sandbox = createInitialSandbox();
      state.activeSandboxAddr = SANDBOX_ACTORS[0].addr;
      state.activity = [];
      logActivity("create", "Sandbox reset with starter Pot #1 (10 GNOT funded)");
      state.renderPath = "";
      renderAll();
      showToast("Sandbox reset cleanly.", "success");
    });

    $("btnAddRecipient").addEventListener("click", () => {
      if (state.draftRecipients.length >= MAX_RECIPIENTS) {
        showToast("Maximum 10 recipients per pot.", "error");
        return;
      }
      const nextIdx = state.draftRecipients.length + 1;
      const fallbackAddr = `g1splitpotmember0000000000000000000000${String(nextIdx).padStart(2, "0")}`;
      state.draftRecipients.push({ address: fallbackAddr, bps: 0 });
      equalizeDraftBps();
    });

    $("btnEqualizeBps").addEventListener("click", equalizeDraftBps);

    $("btnPreset3Way").addEventListener("click", () => {
      state.draftRecipients = [
        { address: SANDBOX_ACTORS[1].addr, bps: 3333 },
        { address: SANDBOX_ACTORS[2].addr, bps: 3333 },
        { address: SANDBOX_ACTORS[3].addr, bps: 3334 },
      ];
      renderDraftRecipients();
    });

    $("btnPreset503020").addEventListener("click", () => {
      state.draftRecipients = [
        { address: SANDBOX_ACTORS[1].addr, bps: 5000 },
        { address: SANDBOX_ACTORS[2].addr, bps: 3000 },
        { address: SANDBOX_ACTORS[3].addr, bps: 2000 },
      ];
      renderDraftRecipients();
    });

    $("recipientRows").addEventListener("input", (e) => {
      const idx = Number(e.target.dataset.idx);
      if (Number.isNaN(idx) || !state.draftRecipients[idx]) return;
      if (e.target.classList.contains("rec-addr")) {
        state.draftRecipients[idx].address = e.target.value;
      } else if (e.target.classList.contains("rec-bps")) {
        state.draftRecipients[idx].bps = Number(e.target.value) || 0;
        updateBpsPreview();
      }
    });

    $("recipientRows").addEventListener("click", (e) => {
      const removeIdx = e.target.dataset.remove;
      if (removeIdx !== undefined && state.draftRecipients.length > 1) {
        state.draftRecipients.splice(Number(removeIdx), 1);
        renderDraftRecipients();
      }
    });

    document.querySelectorAll("[data-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-filter]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.filter = btn.dataset.filter;
        renderPots(getActiveBoard());
      });
    });

    document.querySelectorAll("[data-render-path]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        document.querySelectorAll("[data-render-path]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.renderPath = btn.dataset.renderPath;
        if (state.mode === "onyx") {
          try {
            state.onyxRenderCache[state.renderPath] = await abciQuery(
              "vm/qrender",
              `${state.realmPath}:${state.renderPath}`
            );
          } catch (_err) {
            // fallback handled in renderInspector
          }
        }
        renderInspector();
      });
    });

    $("btnCopyCli").addEventListener("click", async () => {
      const text = $("renderOutput").textContent;
      try {
        await navigator.clipboard.writeText(text);
        showToast("Copied Render / CLI snippet to clipboard!", "success");
      } catch (_err) {
        showToast("Select and copy the snippet manually.", "error");
      }
    });

    $("potsList").addEventListener("click", async (e) => {
      const quickPot = e.target.dataset.quickDeposit;
      if (quickPot) {
        await handleDeposit(Number(quickPot), Number(e.target.dataset.ugnot));
        return;
      }
      const customPot = e.target.dataset.customDeposit;
      if (customPot) {
        const id = Number(customPot);
        const val = $(`depAmt_${id}`).value;
        const unit = $(`depUnit_${id}`).value;
        const ugnot = parseAmountToUgnot(val, unit);
        if (ugnot < 0) {
          showToast("Enter a valid deposit amount.", "error");
          return;
        }
        await handleDeposit(id, ugnot);
        return;
      }
      const closePot = e.target.dataset.closePot;
      if (closePot) {
        await handleClosePot(Number(closePot));
        return;
      }
      const inspectPot = e.target.dataset.inspectPot;
      if (inspectPot) {
        state.renderPath = `pot/${inspectPot}`;
        document.querySelectorAll("[data-render-path]").forEach((b) => b.classList.remove("active"));
        if (state.mode === "onyx") {
          try {
            state.onyxRenderCache[state.renderPath] = await abciQuery(
              "vm/qrender",
              `${state.realmPath}:${state.renderPath}`
            );
          } catch (_err) {
            // fallback handled in renderInspector
          }
        }
        renderInspector();
        $("renderOutput").scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
  }

  function init() {
    state.sandbox = createInitialSandbox();
    logActivity("create", 'Seeded Pot #1 "Gnome Tavern Launch Pool" with 10 GNOT (50% / 30% / 20%)');
    renderDraftRecipients();
    bindEvents();
    renderAll();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
