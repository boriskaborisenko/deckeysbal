/********************
 * CONFIG (edit here)
 ********************/
const DEFAULTS = {
  rpc: "",
  rawUrl: "",
  key: "",
};

// BSC Mainnet (56)
const USDT_ADDRESS = "0x55d398326f99059fF775485246999027B3197955";

// Chainlink BNB / USD on BSC (BNB/USDT ~ BNB/USD for UI)
const CHAINLINK_BNB_USD = "0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE";

const ERC20_ABI = ["function balanceOf(address) view returns (uint256)"];
const CHAINLINK_ABI = [
  "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)",
  "function decimals() view returns (uint8)",
];

const CONCURRENCY = 6;

/********************
 * DOM helpers
 ********************/
const $ = (id) => document.getElementById(id);

const setStatus = (msg, kind = "") => {
  const el = $("status");
  el.className = `status ${kind === "ok" ? "ok" : kind === "err" ? "err" : ""}`;
  el.textContent = msg || "";
};

const setRunning = (isRunning) => {
  $("run").disabled = isRunning;
  $("run").textContent = isRunning ? "Running…" : "Run";
};

const maskPk = () => "••••••••••••••••";

const fmtU18 = (bn, decimals = 6) => {
  const s = ethers.utils.formatUnits(bn, 18);
  const [a, b = ""] = s.split(".");
  const bb = b.padEnd(decimals, "0").slice(0, decimals);
  return decimals > 0 ? `${a}.${bb}` : a;
};

const fmtNum = (n, decimals = 6) => {
  if (!Number.isFinite(n)) return "—";
  return n.toFixed(decimals);
};

/********************
 * Console logging
 ********************/
const logP = (...args) => console.log("[price]", ...args);
const warnP = (...args) => console.warn("[price]", ...args);
const errP = (...args) => console.error("[price]", ...args);

/********************
 * Input eye toggles
 ********************/
const initEyes = () => {
  document.querySelectorAll(".eye").forEach((eye) => {
    eye.addEventListener("click", () => {
      const id = eye.dataset.eye;
      const input = $(id);
      input.type = input.type === "password" ? "text" : "password";
    });
  });
};

/********************
 * Fetch & decrypt
 ********************/
const fetchText = async (url) => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`RAW_FETCH_FAILED: ${res.status} ${res.statusText}`);
  return (await res.text()).trim();
};

const extractCiphertext = (rawText) => {
  try {
    const j = JSON.parse(rawText);
    if (typeof j === "string") return j;
    if (j?.string) return j.string;
    if (j?.ciphertext) return j.ciphertext;
  } catch {
    // ignore
  }
  return rawText;
};

const decryptPayload = (ciphertext, key) => {
  const bytes = CryptoJS.AES.decrypt(ciphertext, key);
  const text = bytes.toString(CryptoJS.enc.Utf8);
  if (!text) throw new Error("AES_DECRYPT_ERROR");
  return JSON.parse(text);
};

const normalizeKeys = (parsed) => {
  const arr = parsed?.keys;
  if (!Array.isArray(arr)) return [];
  return arr.map((k) => ({
    ref: k?.ref ?? "",
    address: k?.address ?? "",
    pk: k?.pk ?? "",
    type: k?.type ?? "",
  }));
};

/********************
 * Price sources (simple)
 * 1) Chainlink BNB/USD (on-chain)
 * 2) Binance public ticker BNBUSDT (off-chain)
 * 3) CoinGecko simple price (off-chain)
 ********************/
const getChainlinkPrice = async (provider) => {
  logP("chainlink: start", { agg: CHAINLINK_BNB_USD });

  const agg = new ethers.Contract(CHAINLINK_BNB_USD, CHAINLINK_ABI, provider);

  const [round, dec, net] = await Promise.all([
    agg.latestRoundData(),
    agg.decimals(),
    provider.getNetwork().catch(() => null),
  ]);

  logP("chainlink: network", net);
  logP("chainlink: roundData", round);
  logP("chainlink: decimals", dec);

  const answer = round?.answer;
  if (answer == null) throw new Error("CHAINLINK_NO_ANSWER");

  // Defensive: answer might already be a BigNumber, but keep robust
  const raw = ethers.BigNumber.isBigNumber(answer)
    ? answer
    : ethers.BigNumber.from(answer.toString());

  if (raw.lte(0)) throw new Error("CHAINLINK_BAD_ANSWER");

  const d = Number(dec);
  const price = Number(raw.toString()) / 10 ** d;

  if (!Number.isFinite(price) || price <= 0) throw new Error("CHAINLINK_BAD_PRICE");

  logP("chainlink: ok", { price });
  return { price, source: "chainlink" };
};

const getBinancePrice = async () => {
  const url = "https://api.binance.com/api/v3/ticker/price?symbol=BNBUSDT";
  logP("binance: start", url);

  const res = await fetch(url, { cache: "no-store" });
  logP("binance: http", res.status);

  if (!res.ok) throw new Error(`BINANCE_HTTP_${res.status}`);

  const j = await res.json();
  logP("binance: json", j);

  const p = Number(j?.price);
  if (!Number.isFinite(p) || p <= 0) throw new Error("BINANCE_BAD_PRICE");

  logP("binance: ok", { price: p });
  return { price: p, source: "binance" };
};

const getCoinGeckoPrice = async () => {
  const url = "https://api.coingecko.com/api/v3/simple/price?ids=binancecoin&vs_currencies=usd";
  logP("coingecko: start", url);

  const res = await fetch(url, { cache: "no-store" });
  logP("coingecko: http", res.status);

  if (!res.ok) throw new Error(`COINGECKO_HTTP_${res.status}`);

  const j = await res.json();
  logP("coingecko: json", j);

  const p = Number(j?.binancecoin?.usd);
  if (!Number.isFinite(p) || p <= 0) throw new Error("COINGECKO_BAD_PRICE");

  logP("coingecko: ok", { price: p });
  return { price: p, source: "coingecko" };
};

const setPriceSourceUI = (source) => {
  const el = $("bnbPriceSource");
  if (el) el.textContent = source || "—";
};

const setPriceDebugUI = (text) => {
  const el = $("priceDebug");
  if (el) el.textContent = text || "";
};

const getBnbPriceUsdt = async (provider) => {
  const spinner = $("priceSpinner");
  if (spinner) spinner.style.display = "inline-block";

  setPriceSourceUI("—");
  setPriceDebugUI("");

  const errors = [];

  const runAttempt = async (name, fn) => {
    try {
      logP(`attempt: ${name}`);
      const r = await fn();
      setPriceSourceUI(r.source);
      setPriceDebugUI(`source=${r.source}`);
      return r.price;
    } catch (e) {
      const msg = e?.message || String(e);
      errors.push(`${name}:${msg}`);
      warnP(`failed: ${name}`, msg);
      return null;
    }
  };

  try {
    // 1) Chainlink (on-chain)
    const p1 = await runAttempt("chainlink", () => getChainlinkPrice(provider));
    if (Number.isFinite(p1) && p1 > 0) return p1;

    // 2) Binance (off-chain)
    const p2 = await runAttempt("binance", () => getBinancePrice());
    if (Number.isFinite(p2) && p2 > 0) return p2;

    // 3) CoinGecko (off-chain)
    const p3 = await runAttempt("coingecko", () => getCoinGeckoPrice());
    if (Number.isFinite(p3) && p3 > 0) return p3;

    errP("all price methods failed", errors);
    setPriceDebugUI(errors.join(" | "));
    return null;
  } finally {
    if (spinner) spinner.style.display = "none";
  }
};

/********************
 * Table rendering
 ********************/
const escapeHtml = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

const renderTable = (rows) => {
  const tbody = $("tbody");
  tbody.innerHTML = "";

  rows.forEach((r) => {
    const tr = document.createElement("tr");

    const pkVisible = !!r.pkVisible;
    const pkText = pkVisible ? (r.pk || "") : (r.pk ? maskPk() : "");

    tr.innerHTML = `
      <td>${r.i}</td>
      <td>${escapeHtml(r.ref)}</td>
      <td><code>${escapeHtml(r.address)}</code></td>
      <td>
        <span class="pk mono">${escapeHtml(pkText)}</span>
        ${
          r.pk
            ? `<button class="btn-mini" data-action="toggle-pk" data-row="${r.i}">${
                pkVisible ? "Hide" : "Show"
              }</button>`
            : ""
        }
      </td>
      <td>${escapeHtml(r.type)}</td>
      <td>${escapeHtml(r.bnbText)}</td>
      <td>${escapeHtml(r.usdtText)}</td>
      <td class="mono">${escapeHtml(r.note || "")}</td>
    `;

    tbody.appendChild(tr);
  });

  $("tbl").style.display = rows.length ? "" : "none";
};

const attachTableHandlers = (rows) => {
  $("tbody").onclick = (e) => {
    const btn = e.target?.closest?.("button[data-action='toggle-pk']");
    if (!btn) return;

    const idx = Number(btn.getAttribute("data-row"));
    const row = rows.find((x) => x.i === idx);
    if (!row) return;

    row.pkVisible = !row.pkVisible;
    renderTable(rows);
  };
};

/********************
 * Totals
 ********************/
const updateTotalsUI = (totalBnbWei, totalUsdtWei, price) => {
  $("totals").style.display = "";

  const totalBnbStr = fmtU18(totalBnbWei, 6);
  const totalUsdtStr = fmtU18(totalUsdtWei, 2);

  $("totalBnb").textContent = totalBnbStr;
  $("totalUsdt").textContent = totalUsdtStr;

  if (Number.isFinite(price) && price > 0) {
    $("bnbPrice").textContent = fmtNum(price, 2);

    const totalBnbNum = Number(ethers.utils.formatUnits(totalBnbWei, 18));
    const totalUsdtNum = Number(ethers.utils.formatUnits(totalUsdtWei, 18));
    const totalAll = totalUsdtNum + totalBnbNum * price;

    $("totalAllUsdt").textContent = fmtNum(totalAll, 2);
  } else {
    $("bnbPrice").textContent = "—";
    $("totalAllUsdt").textContent = totalUsdtStr;
  }
};

/********************
 * Main run
 ********************/
const run = async () => {
  const key = $("key").value.trim();
  const rawUrl = $("rawUrl").value.trim();
  const rpc = $("rpc").value.trim();

  if (!key || !rawUrl || !rpc) {
    setStatus("missing key / raw url / rpc", "err");
    return;
  }

  setRunning(true);
  setStatus("fetching raw…");

  $("totals").style.display = "none";
  $("tbl").style.display = "none";
  $("tbody").innerHTML = "";
  setPriceSourceUI("—");
  setPriceDebugUI("");

  let items;
  try {
    const raw = await fetchText(rawUrl);
    const ciphertext = extractCiphertext(raw);
    const parsed = decryptPayload(ciphertext, key);
    items = normalizeKeys(parsed);
  } catch (e) {
    setRunning(false);
    setStatus(e?.message || "failed", "err");
    return;
  }

  if (!items.length) {
    setRunning(false);
    setStatus("no keys[] found after decrypt", "err");
    return;
  }

  const provider = new ethers.providers.JsonRpcProvider(rpc);

  // Extra sanity logs (won't break anything)
  provider
    .getNetwork()
    .then((net) => console.log("[rpc] network", net))
    .catch((e) => console.warn("[rpc] network failed", e?.message || e));

  const usdt = new ethers.Contract(USDT_ADDRESS, ERC20_ABI, provider);

  const rows = items.map((it, idx) => {
    let addr = it.address;
    let note = "";
    try {
      addr = ethers.utils.getAddress(it.address);
    } catch {
      note = "invalid address";
    }

    return {
      i: idx + 1,
      ref: it.ref,
      address: addr,
      pk: it.pk || "",
      pkVisible: false,
      type: it.type,
      bnbWei: ethers.constants.Zero,
      usdtWei: ethers.constants.Zero,
      bnbText: note ? "—" : "…",
      usdtText: note ? "—" : "…",
      note,
    };
  });

  renderTable(rows);
  attachTableHandlers(rows);

  // Start price load early (async)
  let price = null;
  const pricePromise = (async () => {
    try {
      price = await getBnbPriceUsdt(provider);
    } catch (e) {
      warnP("price loader crashed", e?.message || e);
      price = null;
    }
  })();

  let totalBnbWei = ethers.constants.Zero;
  let totalUsdtWei = ethers.constants.Zero;

  let cursor = 0;

  const worker = async () => {
    while (cursor < rows.length) {
      const row = rows[cursor++];
      if (row.note) continue;

      try {
        const [bnbWei, usdtWei] = await Promise.all([
          provider.getBalance(row.address),
          usdt.balanceOf(row.address),
        ]);

        row.bnbWei = bnbWei;
        row.usdtWei = usdtWei;

        row.bnbText = fmtU18(bnbWei, 6);
        row.usdtText = fmtU18(usdtWei, 2);

        totalBnbWei = totalBnbWei.add(bnbWei);
        totalUsdtWei = totalUsdtWei.add(usdtWei);

        row.note = "";
      } catch (e) {
        row.note = e?.message || "rpc error";
        row.bnbText = "—";
        row.usdtText = "—";
      }

      renderTable(rows);
      updateTotalsUI(totalBnbWei, totalUsdtWei, price);
    }
  };

  setStatus(`loading balances… (${rows.length} rows)`);

  await Promise.all([
    Promise.all(Array.from({ length: Math.min(CONCURRENCY, rows.length) }, () => worker())),
    pricePromise,
  ]);

  updateTotalsUI(totalBnbWei, totalUsdtWei, price);

  setRunning(false);
  setStatus(price ? "done (price loaded)" : "done (price not available)", price ? "ok" : "err");
};

/********************
 * Init
 ********************/
window.addEventListener("DOMContentLoaded", () => {
  $("rpc").value = DEFAULTS.rpc;
  $("rawUrl").value = DEFAULTS.rawUrl;
  $("key").value = DEFAULTS.key;

  initEyes();
  $("run").addEventListener("click", run);
});
