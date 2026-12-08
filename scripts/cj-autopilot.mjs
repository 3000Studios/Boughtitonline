#!/usr/bin/env node
/*
 * CJ Autopilot for boughtitonline.com (ath0bu-tg.myshopify.com)
 *
 * import  : finds CJ products with US-warehouse stock that pass the store gates, prices them with the
 *           owner's all-in rule ((cost + shipping + payment fees) x PRICE_MULTIPLIER, .99 ending),
 *           creates them in Shopify with images, variants, CJ ids and collection placement.
 * sync    : re-reads every cj-auto product from CJ, updates price and stock, drafts sold-out items.
 * orders  : sends paid, unfulfilled Shopify orders that contain cj-auto items to CJ (create only by
 *           default; payment stays the owner's CJ setting), then pushes tracking back to Shopify.
 * all     : sync, orders, then import.
 *
 * Node 18+, no dependencies. Secrets come only from the environment (or an env file passed with
 * --env), never from this repository.
 *
 *   node scripts/cj-autopilot.mjs all --env ~/.config/bio/cj-autopilot.env
 *   node scripts/cj-autopilot.mjs import --dry-run
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const argv = process.argv.slice(2);
const mode = (argv.find((a) => !a.startsWith('--')) || 'all').toLowerCase();
const flag = (n) => argv.includes(`--${n}`);
const opt = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};

loadEnvFile(opt('env', process.env.BIO_ENV_FILE || ''));

const CFG = {
  dryRun: flag('dry-run'),
  shop: req('SHOPIFY_SHOP', process.env.SHOPIFY_SHOP_DOMAIN || 'ath0bu-tg.myshopify.com'),
  token: req('SHOPIFY_ADMIN_ACCESS_TOKEN', process.env.SHOPIFY_API_TOKEN),
  apiVersion: process.env.SHOPIFY_API_VERSION || '2026-10',
  cjKey: req('CJ_API_KEY'),
  multiplier: num('PRICE_MULTIPLIER', 1.05),
  feePct: num('PAYMENT_FEE_PCT', 0.029),
  feeFixed: num('PAYMENT_FEE_FIXED', 0.30),
  minPrice: num('MIN_PRICE', 9.99),
  maxNewPerRun: num('MAX_NEW_PER_RUN', 8),
  maxShipDays: num('MAX_SHIP_DAYS', 12),
  minStock: num('MIN_STOCK', 20),
  minImages: num('MIN_IMAGES', 3),
  maxCost: num('MAX_LANDED_COST', 60),
  catalogCap: num('CATALOG_CAP', 2000),
  status: (process.env.NEW_PRODUCT_STATUS || 'ACTIVE').toUpperCase(),
  payType: num('CJ_PAY_TYPE', 3),
  fromCountry: process.env.CJ_FROM_COUNTRY || 'US',
  toCountry: process.env.CJ_TO_COUNTRY || 'US',
  stateDir: process.env.BIO_STATE_DIR || path.join(os.homedir(), '.local', 'state', 'bio-cj-autopilot'),
};
fs.mkdirSync(CFG.stateDir, { recursive: true });
const STATE_FILE = path.join(CFG.stateDir, 'state.json');
const LOG_FILE = path.join(CFG.stateDir, 'autopilot.log.jsonl');
const state = readJson(STATE_FILE, { imported: {}, rejected: {}, orders: {}, token: null });

/* Store rules: no sound or music products, no brands, no risky or regulated items. */
const BLOCK = [
  /\b(speaker|subwoofer|soundbar|headphone|headset|earbud|earphone|ear\s*pod|microphone|mic\b|karaoke|amplifier|audio|sound\s*box|music|mp3|radio|record\s*player|turntable|vinyl|guitar|ukulele|piano|keyboard\s*instrument|drum|violin|flute|harmonica|dj\b)/i,
  /\b(gucci|prada|louis\s*vuitton|chanel|nike|adidas|apple|iphone\s*case\s*original|samsung|disney|marvel|pokemon|nfl|nba|mlb|nhl|barbie|lego|hello\s*kitty|harry\s*potter|star\s*wars|michael\s*kors)\b/i,
  /\b(replica|dupe|counterfeit|branded|1:1)\b/i,
  /\b(medical|medicine|treatment|cure|healing|anti[-\s]?fungal|cream|supplement|weight\s*loss|slimming|whitening|cbd|thc|vape|nicotine|e-?cig)\b/i,
  /\b(weapon|knife|knives|gun|tactical|pepper\s*spray|taser|stun|crossbow|airsoft|ammo)\b/i,
  /\b(sex|adult|lingerie|erotic|condom)\b/i,
  /\b(battery\s*pack|power\s*bank|lithium|e-?bike|hoverboard|scooter)\b/i,
  /\b(baby\s*formula|infant\s*food|pacifier|teether|crib)\b/i,
];

/* Discovery lanes: CJ keyword -> store collections the product joins. */
const LANES = [
  { q: 'nurse gift', cols: ['nurses'] },
  { q: 'teacher gift', cols: ['teachers'] },
  { q: 'dad gift', cols: ['funny-dad'] },
  { q: 'grandma gift', cols: ['grandparents'] },
  { q: 'grandpa gift', cols: ['grandparents'] },
  { q: 'camping', cols: ['outdoors'] },
  { q: 'fishing accessories', cols: ['outdoors'] },
  { q: 'hiking', cols: ['outdoors'] },
  { q: 'funny gift', cols: ['funny-sarcastic'] },
  { q: 'christian gift', cols: ['faith'] },
  { q: 'birthday gift', cols: ['birthday-retirement'] },
  { q: 'retirement gift', cols: ['birthday-retirement'] },
  { q: 'dog lover gift', cols: ['moms-dog-lovers-more'] },
  { q: 'mom gift', cols: ['moms-dog-lovers-more'] },
  { q: 'coffee mug', cols: ['mugs-drinkware'] },
  { q: 'tumbler', cols: ['mugs-drinkware'] },
  { q: 'hoodie', cols: ['apparel'] },
  { q: 't-shirt', cols: ['apparel'] },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastCj = 0;

main().catch((e) => {
  log('fatal', { error: String(e && e.stack || e) });
  console.error(e);
  process.exitCode = 1;
});

async function main() {
  console.log(`[cj-autopilot] mode=${mode} dryRun=${CFG.dryRun} store=${CFG.shop} multiplier=${CFG.multiplier}`);
  if (mode === 'sync' || mode === 'all') await sync();
  if (mode === 'orders' || mode === 'all') await orders();
  if (mode === 'import' || mode === 'all') await importProducts();
  saveState();
}

/* ------------------------------------------------------------------ pricing */
function allInPrice(cost, ship) {
  // price = M * (cost + ship + feeFixed + feePct * price)  =>  price = M*(cost+ship+fixed) / (1 - M*feePct)
  const raw = (CFG.multiplier * (cost + ship + CFG.feeFixed)) / (1 - CFG.multiplier * CFG.feePct);
  const p = Math.max(raw, CFG.minPrice);
  return (Math.floor(p) + 0.99 < p ? Math.floor(p) + 1.99 : Math.floor(p) + 0.99).toFixed(2);
}

/* ------------------------------------------------------------------ import */
async function importProducts() {
  const live = await shopCount('tag:cj-auto');
  if (live >= CFG.catalogCap) return log('import-skip', { reason: 'catalog cap reached', live });
  const colIds = await collectionIds();
  let added = 0;
  const lanes = shuffle([...LANES]);
  for (const lane of lanes) {
    if (added >= CFG.maxNewPerRun) break;
    const list = await cj('GET', '/product/listV2', { keyWord: lane.q, page: 1, size: 40, countryCode: CFG.fromCountry, orderBy: 1, sort: 'desc', startWarehouseInventory: CFG.minStock });
    const items = (list && (list.content?.[0]?.productList || list.list || list.productList || [])) || [];
    for (const it of items) {
      if (added >= CFG.maxNewPerRun) break;
      const pid = it.id || it.pid;
      if (!pid || state.imported[pid] || state.rejected[pid]) continue;
      const name = String(it.nameEn || it.productNameEn || '');
      if (BLOCK.some((r) => r.test(name))) { reject(pid, 'blocked keyword', name); continue; }
      const res = await buildProduct(pid, lane);
      if (!res.ok) { reject(pid, res.reason, name); continue; }
      if (CFG.dryRun) { log('import-ready', { pid, title: res.input.title, price: res.input.variants[0].price }); added++; continue; }
      const created = await createProduct(res.input, lane.cols.map((h) => colIds[h]).filter(Boolean));
      if (created) { state.imported[pid] = { id: created, at: new Date().toISOString(), lane: lane.q }; added++; saveState(); }
    }
  }
  log('import-done', { added, dryRun: CFG.dryRun });
}

async function buildProduct(pid, lane) {
  const d = await cj('GET', '/product/query', { pid, features: 'enable_description' });
  if (!d) return { ok: false, reason: 'no detail' };
  const title = cleanTitle(d.productNameEn || d.productName || '');
  if (!title || BLOCK.some((r) => r.test(title + ' ' + (d.categoryName || '')))) return { ok: false, reason: 'blocked title or category' };
  const images = uniq([d.bigImage, ...(parseList(d.productImageSet || d.productImage))]).filter((u) => /^https:\/\//.test(u || ''));
  if (images.length < CFG.minImages) return { ok: false, reason: `only ${images.length} images` };
  const vs = (d.variants || []).filter((v) => v.vid && Number(v.variantSellPrice) > 0).slice(0, 60);
  if (!vs.length) return { ok: false, reason: 'no variants' };

  const freight = await cheapestFreight(vs[0].vid);
  if (!freight) return { ok: false, reason: 'no US freight quote' };
  if (freight.days > CFG.maxShipDays) return { ok: false, reason: `ships in ${freight.days} days` };

  const variants = [];
  const seen = new Set();
  for (const v of vs) {
    const stock = variantStock(v);
    if (stock < CFG.minStock) continue;
    const cost = Number(v.variantSellPrice);
    if (cost + freight.price > CFG.maxCost) continue;
    let label = String(v.variantKey || v.variantNameEn || v.variantSku || 'Default').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Default';
    while (seen.has(label)) label += ' ';
    seen.add(label);
    variants.push({
      optionValues: [{ optionName: 'Option', name: label }],
      price: allInPrice(cost, freight.price),
      sku: v.variantSku || undefined,
      inventoryPolicy: 'DENY',
      inventoryItem: { tracked: true, cost: (cost + freight.price).toFixed(2) },
      metafields: [{ namespace: 'cj', key: 'vid', type: 'single_line_text_field', value: String(v.vid) }],
      _stock: stock,
    });
  }
  if (!variants.length) return { ok: false, reason: 'no variant with stock and cost inside limits' };

  const body = cleanDescription(d.description || '');
  const descriptionHtml = `${body}<p><strong>Ships from a US warehouse.</strong> Estimated delivery ${freight.aging} business days after dispatch. See our <a href="/policies/shipping-policy">Shipping Policy</a> and <a href="/policies/refund-policy">Returns</a>.</p>`;
  return {
    ok: true,
    input: {
      title,
      descriptionHtml,
      vendor: 'Bought It Online',
      productType: (d.categoryName || '').split('/').pop().trim().slice(0, 60),
      tags: ['cj-auto', `cj-lane:${lane.q}`, 'us-warehouse'],
      status: CFG.status,
      productOptions: [{ name: 'Option', position: 1, values: variants.map((v) => ({ name: v.optionValues[0].name })) }],
      variants,
      files: images.slice(0, 10).map((u, i) => ({ originalSource: u, contentType: 'IMAGE', alt: `${title} photo ${i + 1}` })),
      metafields: [
        { namespace: 'cj', key: 'pid', type: 'single_line_text_field', value: String(pid) },
        { namespace: 'cj', key: 'freight', type: 'json', value: JSON.stringify(freight) },
      ],
    },
  };
}

async function createProduct(input, collectionIds) {
  const stock = input.variants.map((v) => v._stock);
  input.variants.forEach((v) => delete v._stock);
  const r = await gql(`mutation($input: ProductSetInput!) { productSet(synchronous: true, input: $input) {
      product { id handle variants(first: 100) { nodes { id inventoryItem { id } } } } userErrors { field message } } }`, { input });
  const p = r?.productSet?.product;
  if (!p) { log('create-fail', { title: input.title, errors: r?.productSet?.userErrors }); return null; }
  await setStock(p.variants.nodes.map((n, i) => ({ inventoryItemId: n.inventoryItem.id, quantity: Math.min(stock[i] || 0, 999) })));
  for (const cid of collectionIds) {
    await gql(`mutation($id: ID!, $p: [ID!]!) { collectionAddProducts(id: $id, productIds: $p) { userErrors { message } } }`, { id: cid, p: [p.id] });
  }
  await publishEverywhere(p.id);
  log('created', { id: p.id, handle: p.handle, title: input.title, price: input.variants[0].price });
  return p.id;
}

/* ------------------------------------------------------------------ sync */
async function sync() {
  let after = null, checked = 0, changed = 0;
  do {
    const r = await gql(`query($after: String) { products(first: 50, after: $after, query: "tag:cj-auto") {
        nodes { id status title cj: metafield(namespace: "cj", key: "pid") { value }
          variants(first: 100) { nodes { id price inventoryItem { id } vid: metafield(namespace: "cj", key: "vid") { value } } } }
        pageInfo { hasNextPage endCursor } } }`, { after });
    const page = r?.products;
    if (!page) break;
    for (const prod of page.nodes) {
      checked++;
      const pid = prod.cj?.value;
      if (!pid) continue;
      const d = await cj('GET', '/product/query', { pid });
      if (!d) continue;
      const byVid = Object.fromEntries((d.variants || []).map((v) => [String(v.vid), v]));
      const freight = await cheapestFreight(prod.variants.nodes[0]?.vid?.value);
      const updates = [];
      const stock = [];
      let anyInStock = false;
      for (const v of prod.variants.nodes) {
        const src = byVid[v.vid?.value];
        const qty = src ? variantStock(src) : 0;
        if (qty > 0) anyInStock = true;
        stock.push({ inventoryItemId: v.inventoryItem.id, quantity: Math.min(qty, 999) });
        if (src && freight) {
          const price = allInPrice(Number(src.variantSellPrice), freight.price);
          if (price !== Number(v.price).toFixed(2)) updates.push({ id: v.id, price });
        }
      }
      if (CFG.dryRun) { log('sync-plan', { id: prod.id, priceUpdates: updates.length, anyInStock }); continue; }
      if (updates.length) {
        await gql(`mutation($p: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $p, variants: $v) { userErrors { message } } }`, { p: prod.id, v: updates });
        changed++;
      }
      await setStock(stock);
      const want = anyInStock ? 'ACTIVE' : 'DRAFT';
      if (prod.status !== want && (want === 'DRAFT' || prod.status === 'DRAFT')) {
        await gql(`mutation($i: ProductUpdateInput!) { productUpdate(product: $i) { userErrors { message } } }`, { i: { id: prod.id, status: want } });
        log('status', { id: prod.id, to: want });
      }
    }
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  log('sync-done', { checked, changed });
}

/* ------------------------------------------------------------------ orders */
async function orders() {
  const r = await gql(`{ orders(first: 50, sortKey: CREATED_AT, reverse: true, query: "financial_status:paid fulfillment_status:unfulfilled -tag:cj-sent created_at:>-30d") {
      nodes { id name tags shippingAddress { name firstName lastName address1 address2 city province provinceCode countryCodeV2 country zip phone }
        email phone
        lineItems(first: 50) { nodes { quantity sku variant { vid: metafield(namespace: "cj", key: "vid") { value } } } } } } }`);
  for (const o of r?.orders?.nodes || []) {
    const lines = o.lineItems.nodes.filter((l) => l.variant?.vid?.value).map((l) => ({ vid: l.variant.vid.value, quantity: l.quantity }));
    if (!lines.length || !o.shippingAddress) continue;
    const a = o.shippingAddress;
    const freight = await cheapestFreight(lines[0].vid, a.countryCodeV2, a.zip);
    const body = {
      orderNumber: `BIO-${o.name.replace('#', '')}`,
      shippingCountryCode: a.countryCodeV2,
      shippingCountry: a.country,
      shippingProvince: a.province || a.provinceCode || '',
      shippingCity: a.city,
      shippingCustomerName: a.name || `${a.firstName || ''} ${a.lastName || ''}`.trim(),
      shippingAddress: a.address1,
      shippingAddress2: a.address2 || '',
      shippingZip: a.zip || '',
      shippingPhone: a.phone || o.phone || '',
      email: o.email || '',
      logisticName: freight?.name || 'CJPacket Ordinary',
      fromCountryCode: CFG.fromCountry,
      payType: CFG.payType,
      products: lines,
    };
    if (CFG.dryRun) { log('order-plan', { order: o.name, lines: lines.length, logistic: body.logisticName }); continue; }
    const res = await cj('POST', '/shopping/order/createOrderV2', body);
    const cjId = res?.orderId || res?.id || res;
    if (!cjId) { log('order-fail', { order: o.name }); continue; }
    state.orders[o.id] = { cjOrderId: String(cjId), at: new Date().toISOString(), name: o.name };
    await gql(`mutation($id: ID!, $t: [String!]!) { tagsAdd(id: $id, tags: $t) { userErrors { message } } }`, { id: o.id, t: ['cj-sent', `cj:${cjId}`] });
    log('order-sent', { order: o.name, cjOrderId: cjId, payType: CFG.payType });
    saveState();
  }
  await pushTracking();
}

async function pushTracking() {
  for (const [orderId, rec] of Object.entries(state.orders)) {
    if (rec.tracked) continue;
    const d = await cj('GET', '/shopping/order/getOrderDetail', { orderId: rec.cjOrderId });
    if (!d?.trackNumber) continue;
    const fo = await gql(`query($id: ID!) { order(id: $id) { fulfillmentOrders(first: 10) { nodes { id status } } } }`, { id: orderId });
    const open = (fo?.order?.fulfillmentOrders?.nodes || []).filter((f) => f.status === 'OPEN' || f.status === 'IN_PROGRESS');
    if (!open.length) { rec.tracked = true; continue; }
    if (CFG.dryRun) { log('tracking-plan', { order: rec.name, track: d.trackNumber }); continue; }
    const r = await gql(`mutation($f: FulfillmentInput!) { fulfillmentCreate(fulfillment: $f) { fulfillment { id } userErrors { message } } }`, {
      f: { lineItemsByFulfillmentOrder: open.map((f) => ({ fulfillmentOrderId: f.id })), notifyCustomer: true,
        trackingInfo: { number: d.trackNumber, company: d.trackingProvider || d.logisticName || 'Other' } },
    });
    if (r?.fulfillmentCreate?.fulfillment) { rec.tracked = true; log('tracking-pushed', { order: rec.name, track: d.trackNumber }); saveState(); }
  }
}

/* ------------------------------------------------------------------ helpers */
async function cheapestFreight(vid, country = CFG.toCountry, zip) {
  if (!vid) return null;
  const q = await cj('POST', '/logistic/freightCalculate', { startCountryCode: CFG.fromCountry, endCountryCode: country, zip, products: [{ vid, quantity: 1 }] });
  const opts = (Array.isArray(q) ? q : []).map((o) => ({ name: o.logisticName, price: Number(o.logisticPrice), aging: String(o.logisticAging || ''), days: maxDays(o.logisticAging) }))
    .filter((o) => o.price >= 0 && isFinite(o.price) && o.days > 0);
  if (!opts.length) return null;
  opts.sort((a, b) => a.price - b.price || a.days - b.days);
  const fast = opts.filter((o) => o.days <= CFG.maxShipDays);
  return fast[0] || opts[0];
}
function maxDays(aging) { const n = String(aging || '').match(/\d+/g); return n ? Math.max(...n.map(Number)) : 0; }
function variantStock(v) {
  if (Array.isArray(v.inventories)) return v.inventories.filter((w) => !w.countryCode || w.countryCode === CFG.fromCountry).reduce((s, w) => s + Number(w.totalInventory || w.inventory || 0), 0);
  return Number(v.inventoryNum || v.totalInventory || 0);
}
async function setStock(items) {
  if (CFG.dryRun || !items.length) return;
  const loc = await locationId();
  await gql(`mutation($i: InventorySetQuantitiesInput!) { inventorySetQuantities(input: $i) { userErrors { message } } }`, {
    i: { name: 'available', reason: 'correction', ignoreCompareQuantity: true, quantities: items.map((x) => ({ inventoryItemId: x.inventoryItemId, locationId: loc, quantity: x.quantity })) },
  });
}
let _loc = null;
async function locationId() {
  if (_loc) return _loc;
  const r = await gql(`{ locations(first: 1, query: "active:true") { nodes { id } } }`);
  _loc = r?.locations?.nodes?.[0]?.id;
  return _loc;
}
let _pubs = null;
async function publishEverywhere(id) {
  if (!_pubs) { const r = await gql(`{ publications(first: 20) { nodes { id catalog { title } } } }`); _pubs = (r?.publications?.nodes || []).filter((p) => !/point of sale/i.test(p.catalog?.title || '')).map((p) => ({ publicationId: p.id })); }
  if (_pubs.length) await gql(`mutation($id: ID!, $in: [PublicationInput!]!) { publishablePublish(id: $id, input: $in) { userErrors { message } } }`, { id, in: _pubs });
}
async function collectionIds() {
  const r = await gql(`{ collections(first: 100) { nodes { id handle } } }`);
  return Object.fromEntries((r?.collections?.nodes || []).map((c) => [c.handle, c.id]));
}
async function shopCount(q) { const r = await gql(`query($q: String) { productsCount(query: $q) { count } }`, { q }); return r?.productsCount?.count || 0; }

async function cjToken() {
  const t = state.token;
  if (t && Date.parse(t.accessTokenExpiryDate) - Date.now() > 86400000) return t.accessToken;
  const url = t && Date.parse(t.refreshTokenExpiryDate) > Date.now() ? '/authentication/refreshAccessToken' : '/authentication/getAccessToken';
  const body = url.includes('refresh') ? { refreshToken: t.refreshToken } : { apiKey: CFG.cjKey };
  const r = await cjRaw('POST', url, body, null);
  if (!r?.accessToken) throw new Error('CJ authentication failed. Check CJ_API_KEY.');
  state.token = r; saveState();
  return r.accessToken;
}
async function cj(method, p, params) { return cjRaw(method, p, params, await cjToken()); }
async function cjRaw(method, p, params, token, attempt = 0) {
  const wait = 1100 - (Date.now() - lastCj);
  if (wait > 0) await sleep(wait);
  lastCj = Date.now();
  let url = `https://developers.cjdropshipping.com/api2.0/v1${p}`;
  const init = { method, headers: { 'Content-Type': 'application/json' } };
  if (token) init.headers['CJ-Access-Token'] = token;
  if (method === 'GET' && params) url += '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '')).toString();
  else if (params) init.body = JSON.stringify(params);
  try {
    const res = await fetch(url, init);
    const j = await res.json().catch(() => null);
    if (res.status === 429 || j?.code === 1600200) { if (attempt < 4) { await sleep(2000 * (attempt + 1)); return cjRaw(method, p, params, token, attempt + 1); } }
    if (!j || j.result === false || (j.code && j.code !== 200)) { log('cj-error', { path: p, code: j?.code, message: j?.message }); return null; }
    return j.data;
  } catch (e) {
    if (attempt < 3) { await sleep(1500 * (attempt + 1)); return cjRaw(method, p, params, token, attempt + 1); }
    log('cj-network', { path: p, error: String(e) });
    return null;
  }
}
async function gql(query, variables = {}, attempt = 0) {
  const res = await fetch(`https://${CFG.shop}/admin/api/${CFG.apiVersion}/graphql.json`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': CFG.token }, body: JSON.stringify({ query, variables }),
  }).catch((e) => ({ ok: false, status: 0, e }));
  if (!res.ok) {
    if ((res.status === 429 || res.status >= 500 || res.status === 0) && attempt < 4) { await sleep(1500 * (attempt + 1)); return gql(query, variables, attempt + 1); }
    log('shopify-http', { status: res.status }); return null;
  }
  const j = await res.json();
  if (j.errors) {
    if (JSON.stringify(j.errors).includes('THROTTLED') && attempt < 5) { await sleep(2000); return gql(query, variables, attempt + 1); }
    log('shopify-gql', { errors: j.errors }); return null;
  }
  const cost = j.extensions?.cost?.throttleStatus;
  if (cost && cost.currentlyAvailable < 200) await sleep(1000);
  return j.data;
}

function cleanTitle(t) {
  let s = String(t).replace(/\b(hot\s*sale|new\s*arrival|202\d|dropshipping|wholesale|free\s*shipping|cross[-\s]*border|amazon|ebay|aliexpress|best\s*seller)\b/gi, ' ')
    .replace(/[|【】\[\]{}]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  s = s.split(' ').map((w) => (w.length > 2 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join(' ');
  if (s.length > 80) s = s.slice(0, 80).replace(/\s+\S*$/, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function cleanDescription(html) {
  const text = String(html).replace(/<(script|style|iframe)[\s\S]*?<\/\1>/gi, '').replace(/<img[^>]*>/gi, '').replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, '$1')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\n{2,}/g, '\n').trim();
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l && !/(cjdropshipping|wholesale|dropship|whatsapp|wechat|contact us|http)/i.test(l)).slice(0, 14);
  if (!lines.length) return '';
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><p><em>Photos are supplier images; color can vary slightly by screen.</em></p>`;
}
function parseList(v) { if (Array.isArray(v)) return v; try { const j = JSON.parse(v); return Array.isArray(j) ? j : [v]; } catch { return v ? String(v).split(',') : []; } }
function uniq(a) { return [...new Set(a.filter(Boolean).map((u) => String(u).trim()))]; }
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function reject(pid, reason, name) { state.rejected[pid] = { reason, at: new Date().toISOString() }; log('reject', { pid, reason, name: String(name).slice(0, 80) }); }
function log(event, data) { const line = JSON.stringify({ t: new Date().toISOString(), event, ...data }); fs.appendFileSync(LOG_FILE, line + '\n'); console.log(line); }
function saveState() { fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2)); }
function readJson(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }
function req(name, fallback) { const v = process.env[name] || fallback; if (!v) { console.error(`Missing ${name}. Put it in the env file.`); process.exit(2); } return v; }
function num(name, d) { const v = Number(process.env[name]); return Number.isFinite(v) && process.env[name] !== '' && process.env[name] !== undefined ? v : d; }
function loadEnvFile(f) {
  if (!f) return;
  const file = f.replace(/^~(?=\/)/, os.homedir());
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}
