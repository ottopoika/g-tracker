// End-to-end-testi: ajaa sovelluksen oikeassa selaimessa muistinvaraista Firebase-korviketta vasten.
// Käyttö: cd tests && npm install && npm test   (CHROMIUM_PATH=/polku/chromium valinnainen)
import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
// Kopioi sovellus väliaikaiseen kansioon: Firebase korvataan mockilla ja service worker poistetaan käytöstä.
const site = fs.mkdtempSync(path.join(os.tmpdir(), "treeni-e2e-"));
for (const f of ["index.html", "style.css", "app.js", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png"]) fs.copyFileSync(path.join(root, f), path.join(site, f));
fs.copyFileSync(path.join(here, "mock-firebase.js"), path.join(site, "firebase-bundle.js"));
fs.writeFileSync(path.join(site, "app.js"), fs.readFileSync(path.join(site, "app.js"), "utf8").replace('if ("serviceWorker" in navigator)', "if (false)"));
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((req, res) => {
  const p = path.join(site, decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/$/, "/index.html"));
  if (!p.startsWith(site) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(res);
}).listen(0);
const url = `http://127.0.0.1:${server.address().port}/index.html`;

// Oman palvelimen korvike (v0.8.0): eri alkuperä kuin sovelluksella, joten myös CORS-esikysely testataan. Avain on keksitty.
const vast = { tila: 202, saadut: [], esikyselyt: 0 };
const palvelin = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") { vast.esikyselyt++; res.writeHead(204, { "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Authorization, Content-Type" }); return res.end(); }
  let b = ""; req.on("data", d => b += d); req.on("end", () => {
    const koodi = req.headers.authorization === "Bearer testiavain" ? vast.tila : 401;
    vast.saadut.push({ polku: req.url, koodi, data: JSON.parse(b) }); res.writeHead(koodi, { "content-type": "application/json" }); res.end("{}"); });
}).listen(0, "127.0.0.1");
await new Promise(r => palvelin.once("listening", r));
const palvelinUrl = `http://127.0.0.1:${palvelin.address().port}`;

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? " – " + detail : ""}`); if (!ok) failed++; };

// Julkaisun perusehdot: versiot samat ja service worker ohittaa HTTP-välimuistin (muuten iPhone jää vanhaan versioon)
{
  const appV = fs.readFileSync(path.join(root, "app.js"), "utf8").match(/const VERSION = "([^"]+)"/)?.[1];
  const swSrc = fs.readFileSync(path.join(root, "sw.js"), "utf8"), swV = swSrc.match(/const VERSIO = "treeni-([^"]+)"/)?.[1];
  check("versio: app.js ja sw.js samassa", appV && appV === swV, `${appV} / ${swV}`);
  check("sw: verkko ensin ohittaa HTTP-välimuistin", swSrc.includes('cache: "no-cache"'));
}
// Keksityt terveystiedot (v0.9.0) samassa muodossa kuin oma palvelin kirjoittaa ne Firestoreen.
const paivia = n => Array.from({ length: n }, (_, i) => { const d = new Date(Date.now() - (n - i) * 864e5); return d.toISOString().slice(0, 10); });
function terveysdata() {
  const docs = {}, kaikki = paivia(500), raja = kaikki[400];
  for (const vuosi of new Set(kaikki.map(p => p.slice(0, 4)))) {
    const paivat = kaikki.filter(p => p.startsWith(vuosi)), laite = p => p < raja ? "Kello A" : "Kello B";
    docs["terveys/" + vuosi] = { vuosi: +vuosi, paivat, arvot: { uni_h: paivat.map((_, i) => i % 9 ? 7 + (i % 5) / 4 : null), askeleet: paivat.map((_, i) => 6000 + i % 7 * 500), leposyke: paivat.map((_, i) => 53 + i % 3) },
      lahteet: { uni_h: paivat.map((p, i) => i % 9 ? laite(p) : null), askeleet: paivat.map(laite), leposyke: paivat.map(laite) },
      liikunta: paivat.filter((_, i) => i % 30 === 0).map(pvm => ({ pvm, alku: "10:00", laji: "Juoksu", kesto_min: 30, matka_km: 5.2, kcal: 300, syke: 140, lahde: laite(pvm) })) };
  }
  const eilen = kaikki.at(-1), koe = (avain, nimi, ryhma, arvo, viite_ala, viite_yla, tila, merkki = "") => ({ avain, nimi, lyhenne: avain.toUpperCase(), ryhma, merkki, arvo, yksikko: "mmol/l", viite_ala, viite_yla, tila, huomio: "" });
  docs["terveys/yhteenveto"] = { muoto: "terveys-1", paivitetty: eilen + "T10:40:00+02:00", labrat: 2,
    mittarit: [{ k: "uni_h", n: "Uni", u: "h", d: 2, ryhma: "Uni", huomio: "" }, { k: "leposyke", n: "Leposyke", u: "/min", d: 0, ryhma: "Palautuminen", huomio: "" }, { k: "vo2max", n: "VO2max", u: "", d: 1, ryhma: "Liike", huomio: "" }, { k: "askeleet", n: "Askeleet", u: "", d: 0, ryhma: "Liike", huomio: "" }],
    viimeisin: { leposyke: { arvo: 70, pvm: eilen, lahde: "Kello B", ka30: 54 }, vo2max: { arvo: 45, pvm: eilen, lahde: "Kello B", ka30: null }, uni_h: { arvo: 7.5, pvm: eilen, lahde: "Kello B", ka30: 7.25 }, askeleet: { arvo: 12345, pvm: eilen, lahde: "Kello B", ka30: 5000 } } };
  docs["laboratorio/lab-2"] = { pvm: "2026-02-01", laboratorio: "Testilab", tulokset: [koe("ldl", "Koe A", "Sydän", 9.5, null, 5, "yli"), koe("bbb", "Koe B sukupuolihormoneja sitova glomerulussuodosnopeus", "Maksa", 20, 0, 50, "ok"), koe("ccc", "Koe C", "Vitamiinit", 128, 50, null, "ok", ">"), koe("ddd", "Koe D", "Verenkuva", 11, null, null, null)] };
  docs["laboratorio/lab-1"] = { pvm: "2025-02-01", laboratorio: "Testilab", tulokset: [koe("ldl", "Koe A", "Sydän", 4.5, null, 5, "ok")] };
  return docs;
}
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  for (const scheme of (process.env.SCHEMES || "dark,light").split(",")) { // SCHEMES=dark ajaa vain yhden teeman
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, acceptDownloads: true });
    const pg = await ctx.newPage();
    pg.setDefaultTimeout(8000);
    const errors = []; pg.on("pageerror", e => errors.push(e.message));
    pg.on("dialog", d => d.type() === "prompt" ? d.accept("Vyötärö cm") : d.accept());
    const W = ms => pg.waitForTimeout(ms);
    console.log(`--- ${scheme} ---`);
    await pg.goto(url);
    check("latausnäyttö näkyy heti", await pg.locator("#splash").isVisible());
    await W(1300);
    check("latausnäyttö poistuu", await pg.locator("#splash").count() === 0 && !(await pg.evaluate(() => document.documentElement.classList.contains("splashing"))));
    check("nimi Pump Club", (await pg.title()) === "Pump Club" && (await pg.locator("#title").textContent()) === "Pump Club");
    await pg.fill("input[name=e]", "testi@example.com"); await pg.fill("input[name=p]", "x"); await pg.click("button[type=submit]"); await W(300);
    await pg.click("[data-tab=vienti]"); await pg.setInputFiles("#imp", path.join(here, "fixture.json")); await W(700);
    await pg.click("[data-tab=tanaan]"); await W(200);
    check("aloita ohjelma -painike", await pg.locator("#start").count() === 1);
    await pg.click("#start"); await W(250);
    check("seuraava treeni korostettu listassa", (await pg.locator(".slot.next h3").textContent()).includes("Treeni 1"));
    await pg.click(".hero [data-slot]"); await W(250);
    await pg.locator(".ex").first().locator(".set").nth(0).locator(".ok").click(); await W(200);
    check("palautusajastin käynnistyy", await pg.locator("#timer").isVisible());
    check("viimeksi-tieto vanhasta historiasta", (await pg.locator(".ex .last").first().textContent()).includes("60×10"));
    // v0.6.0: kaikkien aikojen paras sarja (arvioitu maksimi: 70×8 > 60×10) ja uusi ennätys
    check("paras sarja näkyy", (await pg.locator(".ex .best").first().textContent()).includes("70×8"));
    // v0.11.1: ei vertailukelpoinen sarja (95×9) ei ole paras sarja eikä estä uutta ennätystä
    check("ei vertailukelpoinen sarja ohitetaan ennätyksissä", !(await pg.locator(".ex .best").first().textContent()).includes("95×9"));
    await pg.locator(".ex").first().locator(".set").nth(1).locator("[data-f=kg]").fill("72,5"); await pg.locator(".ex").first().locator(".set").nth(1).locator("[data-f=r]").fill("8"); await W(80);
    await pg.locator(".ex").first().locator(".set").nth(1).locator(".ok").click(); await W(150);
    check("uusi ennätys merkitään", (await pg.locator(".ex .best").first().textContent()).includes("72,5×8") && await pg.locator(".ex .best .pr").count() === 1);
    // v0.7.0: ohitettu liike lasketaan tehdyksi → treeni "Tehty", vaikka Penkissä 2/3 sarjaa
    await pg.locator(".ex").nth(1).locator("[data-act=skip]").click(); await W(150);
    await pg.click("#finish"); await W(450);
    check("juhlanäyttö treenin jälkeen", await pg.locator("#celeb").isVisible() && (await pg.locator("#celeb .cb-title").textContent()) === "TREENI TEHTY!");
    check("yhteenvedossa ennätys", (await pg.locator("#celeb .cb-pr").count()) === 1 && (await pg.locator("#celeb .cb-stats").textContent()).includes("2sarjaa"));
    await pg.click("#celeb-ok"); await W(450);
    check("juhlanäyttö sulkeutuu", await pg.locator("#celeb").count() === 0);
    check("ajastin piiloon treenin jälkeen", !(await pg.locator("#timer").isVisible()));
    check("tehty-merkki vihreä ja ✓", await pg.locator(".slot.is-tehty .badge.tehty").evaluate(e => e.textContent.startsWith("✓") && getComputedStyle(e).color === getComputedStyle(document.documentElement).getPropertyValue("--good").trim().replace(/^#(..)(..)(..)$/, (_, r, g, b) => `rgb(${parseInt(r, 16)}, ${parseInt(g, 16)}, ${parseInt(b, 16)})`)));
    check("ohitettu liike = treeni tehty", (await pg.locator(".slot.is-tehty .badge.tehty").count()) === 1 && (await pg.locator(".slot.is-perfect").count()) === 0);
    check("seuraava siirtyy treeniin 2", (await pg.locator(".slot.next h3").textContent()).includes("Treeni 2"));
    // v0.7.0: kaikki liikkeet ja sarjat → täydellinen treeni
    await pg.click(".hero [data-slot]"); await W(250);
    for (let i = 0; i < 3; i++) { await pg.locator(".ex").first().locator(".set").nth(i).locator(".ok").click(); await W(120); }
    await pg.click("#finish"); await W(450);
    check("täydellinen treeni -juhlanäyttö", await pg.locator("#celeb.perfect").isVisible() && (await pg.locator("#celeb .cb-title").textContent()) === "TÄYDELLINEN!");
    await pg.click("#celeb-ok"); await W(450);
    check("täydellinen treeni merkitty listaan", (await pg.locator(".slot.is-perfect .badge.taydellinen").count()) === 1);
    // v0.7.0: Ohjelma-välilehden viikon napautus näyttää viikon treenit ja avaa treenin
    await pg.click("[data-tab=ohjelma]"); await W(200); await pg.click("[data-week='1']"); await W(200);
    check("viikkonäkymä aukeaa", await pg.locator("#weekpanel .wk-row").count() === 3 && await pg.locator("#weekpanel .badge.taydellinen").count() === 1);
    await pg.locator("#weekpanel [data-open]").first().click(); await W(250);
    check("viikkonäkymästä avautuu treeni", (await pg.locator("h1").first().textContent()).includes("Treeni 1"));
    await pg.click("#back"); await W(200);
    check("takaisin palaa ohjelmaan", await pg.locator("#weekpanel").count() === 1);
    await pg.click("[data-tab=tanaan]"); await W(200);
    // oma treeni + sumea haku
    await pg.click("#custom"); await W(200); await pg.click("#cempty"); await W(200);
    await pg.click("#addex"); await W(150); await pg.fill("#exq", "penkkipunerus"); await W(150);
    check("sumea haku löytää", (await pg.locator("#exres [data-n]").allTextContents()).includes("Penkkipunnerrus"));
    await pg.locator("#exres [data-n]").first().click(); await W(200);
    await pg.locator(".ex .set .ok").first().click(); await W(150);
    await pg.click("#finish"); await W(450); await pg.click("#celeb-ok"); await W(400);
    // v0.12.0: ohjelman vaihto, perus/plus-tasot ja kestävyystreenit
    await pg.click("[data-tab=vienti]"); await W(150); await pg.setInputFiles("#imp", path.join(here, "fixture-tasot.json")); await W(400);
    check("tasot: tuonti ei vaihda ohjelmaa itsestään", (await pg.locator("#toast").textContent()).includes("Ota uusi ohjelma käyttöön") && await pg.evaluate(() => window.__store.get("users/test-uid/meta/tila").ohjelmaId) === "testiohjelma");
    const viikkoEnnen = await pg.evaluate(() => window.__store.get("users/test-uid/meta/tila").viikko);
    await pg.click("[data-tab=ohjelma]"); await W(150); await pg.click("[data-ohjelma=tasotesti]"); await W(200); await pg.click("#start"); await W(200);
    check("tasot: kaksi vaihtoehtoa tarjolla", (await pg.locator(".hero .lvl b").allTextContents()).join() === "Perus,Plus" && (await pg.locator("#plussat").textContent()).includes("0/1"));
    if (process.env.KUVAT) await pg.screenshot({ path: `${process.env.KUVAT}/tasot-${scheme}.png`, fullPage: true });
    await pg.click(".hero .lvl [data-taso=perus]"); await W(200);
    await pg.locator(".ex .set .ok").first().click(); await W(150);
    await pg.click("#toplus"); await W(200);
    check("tasot: kesken oleva perus nousee plussaksi ja sarja säilyy", await pg.locator(".ex").count() === 2 && await pg.locator(".set.done").count() === 1 && await pg.locator(".badge.plus").count() === 1 && await pg.locator("#toplus").count() === 0);
    await pg.locator(".ex .set .ok").nth(1).click(); await W(150); await pg.click("#timer #tskip"); await pg.locator(".set.kesto .ok").click(); await W(200);
    check("kestävyys: ei palautusajastinta", !(await pg.locator("#timer").isVisible()));
    if (process.env.KUVAT) await pg.screenshot({ path: `${process.env.KUVAT}/treeni-${scheme}.png`, fullPage: true });
    await pg.click("#finish"); await W(450);
    check("kestävyys: minuutit juhlanäytössä", (await pg.locator("#celeb .cb-stats").textContent()).includes("15min kestävyyttä"));
    await pg.click("#celeb-ok"); await W(450);
    check("tasot: plussat lasketaan", (await pg.locator("#plussat").textContent()).includes("1/1") && (await pg.locator("#plussat").textContent()).includes("riittää"));
    await pg.click(".hero .lvl [data-taso=perus]"); await W(200);
    check("kestävyys: tavoite ja viime kerta näkyvät", await pg.locator(".set.kesto [data-f=min]").inputValue() === "25" && (await pg.locator(".ex .last").textContent()).includes("15 min"));
    await pg.locator(".set.kesto [data-step=min]").nth(1).click(); await pg.locator(".set.kesto .ok").click(); await W(150); await pg.click("#finish"); await W(450); await pg.click("#celeb-ok"); await W(450);
    const tasoKerrat = () => pg.evaluate(() => [...window.__store].filter(([k, v]) => k.includes("/treenikerrat/") && v.ohjelmaId === "tasotesti").map(([, v]) => v));
    const kk = await tasoKerrat();
    check("kestävyys: tallentuu sekunteina, ei painoa eikä toistoja", kk.some(k => k.taso === "perus" && k.sarjat[0].tyyppi === "kesto" && k.sarjat[0].aika_s === 1800 && k.sarjat[0].toistot === null && k.sarjat[0].paino_kg === null));
    check("tasot: valinnainen ei estä viikon valmistumista", await pg.locator(".hero").count() === 0 && await pg.locator(".slot .badge.plus", { hasText: "Valinnainen" }).count() === 1);
    await pg.click("#next"); await W(200);
    check("tasot: valinnaista ei merkitä väliin jätetyksi", (await tasoKerrat()).length === 2);
    // v0.13.0: nousu, nopeus ja "Sama kuin viimeksi" (valinnainen kävely)
    await pg.locator(".slot", { hasText: "Testikävely" }).locator("[data-slot]").click(); await W(200);
    check("nousu: ei Sama kuin viimeksi -nappia ilman aiempaa", await pg.locator("[data-act^=same]").count() === 0 && await pg.locator(".kesto-l input").count() === 2);
    await pg.fill("[data-f=nousu_pros]", "5"); await pg.locator(".set.kesto .ok").click(); await W(150);
    await pg.fill("[data-f=nopeus_kmh]", "4,5"); await W(950); await pg.click("#finish"); await W(450); await pg.click("#celeb-ok"); await W(450);
    await pg.click("#custom"); await W(150); await pg.click("#cempty"); await W(150); await pg.click("#addex"); await W(150); await pg.fill("#exq", "Testikävely"); await W(150); await pg.locator("#exres [data-n]").first().click(); await W(200);
    check("nousu: edelliset arvot näkyvät", (await pg.locator(".ex .last").textContent()).includes("30 min · 5 % · 4,5 km/h") && (await pg.locator("[data-act^=same] small").textContent()) === "30 min · 5 % · 4,5 km/h");
    if (process.env.KUVAT) await pg.screenshot({ path: `${process.env.KUVAT}/nousu-${scheme}.png` });
    await pg.fill(".set.kesto [data-f=min]", "12"); await pg.click("[data-act^=same]"); await W(150);
    check("nousu: Sama kuin viimeksi täyttää mutta ei kuittaa", (await pg.locator("[data-f=min], .kesto-l input").evaluateAll(e => e.map(x => x.value))).join("|") === "30|5|4,5" && await pg.locator(".set.done").count() === 0);
    await pg.locator(".set.kesto .ok").click(); await W(150); await pg.click("#finish"); await W(450); await pg.click("#celeb-ok"); await W(450);
    const kavelyt = await pg.evaluate(() => [...window.__store].filter(([k]) => k.includes("/treenikerrat/")).flatMap(([, v]) => v.sarjat || []).filter(s => s.liike === "Testikävely"));
    check("nousu: tallentuu ennen ja jälkeen kuittauksen", kavelyt.length === 2 && kavelyt.every(s => s.nousu_pros === 5 && s.nopeus_kmh === 4.5 && s.aika_s === 1800));
    // v0.14.0: erittely laitteittain (viikko 2, Testikestävyys)
    const avaaKesto = async () => { await pg.locator(".slot", { hasText: "Testikestävyys" }).locator("[data-taso=perus]").click(); await W(200); };
    await avaaKesto();
    await pg.click("[data-osa=Kuntopyörä]"); await W(150);
    check("osuudet: ensimmäinen laite käyttää yhteisriviä", await pg.locator(".set.kesto").count() === 1 && (await pg.locator(".osa b").textContent()) === "Kuntopyörä");
    await pg.fill("[data-f=min]", "20"); await pg.locator(".set.kesto .ok").click(); await W(150);
    await pg.click("[data-osa=Juoksumatto]"); await W(150); await pg.click("[data-osa=Uinti]"); await W(150); await pg.locator("[data-act=delpart]").last().click(); await W(150);
    check("osuudet: toinen laite ehdottaa jäljellä olevaa aikaa, osuuden voi poistaa", await pg.locator(".set.kesto").count() === 2 && await pg.locator(".set.kesto [data-f=min]").nth(1).inputValue() === "5");
    await pg.locator(".set.kesto [data-f=min]").nth(1).fill("15"); await pg.locator(".kesto-l [data-f=nousu_pros]").fill("6"); await pg.locator(".set.kesto .ok").nth(1).click(); await W(150);
    check("osuudet: yhteisaika tavoitteen vieressä", (await pg.locator(".ex .tag").first().textContent()) === "35/25 min");
    if (process.env.KUVAT) await pg.screenshot({ path: `${process.env.KUVAT}/osuudet-${scheme}.png`, fullPage: true });
    // itse lisätty Kuntopyörä kirjataan minuutteina, tuntematon liike napista
    await pg.click("#addex"); await W(150); await pg.fill("#exq", "Kuntopyörä"); await W(150); await pg.locator("#exres [data-n]").first().click(); await W(200);
    check("osuudet: lisätty Kuntopyörä saa minuutit", await pg.locator(".ex").nth(1).locator("[data-f=min]").count() === 1 && await pg.locator(".ex").nth(1).locator("[data-f=kg]").count() === 0);
    await pg.click("#finish"); await W(450);
    check("osuudet: juhlanäytössä yhteisaika", (await pg.locator("#celeb .cb-stats").textContent()).includes("35min kestävyyttä"));
    await pg.click("#celeb-ok"); await W(450);
    const os = (await tasoKerrat()).find(k => k.viikko === 2 && k.treeniId === "b");
    check("osuudet: tallentuvat omina sarjoina", os.tila === "tehty" && os.sarjat.map(s => `${s.liike}:${s.aika_s}:${s.sarja}:${s.liikeIndex}`).join() === "Kuntopyörä:1200:1:0,Juoksumatto:900:2:0" && os.sarjat[1].nousu_pros === 6);
    await pg.click("[data-tab=historia]"); await W(200);
    check("osuudet: eriteltyinä historiassa", (await pg.locator("#hl .sets-line", { hasText: "Juoksumatto" }).first().textContent()).includes("15 min · 6 %"));
    await pg.click("[data-tab=tanaan]"); await W(150); await pg.click("#next"); await W(200); // ohjelma loppuun
    await pg.click("[data-tab=ohjelma]"); await W(150); await pg.fill("#wset", "1"); await pg.click("#wbtn"); await W(150);
    await pg.evaluate(() => { for (const [k, v] of [...window.__store]) if (k.includes("/treenikerrat/") && v.ohjelmaId === "tasotesti" && v.viikko === 1 && v.treeniId === "b") window.__store.set(k, { ...v, viikko: 9, pvm: "2020-01-01", alku: "" }); });
    await pg.click("[data-tab=paino]"); await W(150); await pg.fill("#wkg", "99"); await pg.click("#wadd"); await W(250); await pg.click("[data-tab=tanaan]"); await W(200);
    // ennen v0.14.0 lisätty Kuntopyörä kilokentillä korjautuu kesken olevassa treenissä
    await avaaKesto();
    check("osuudet: viime kerta yhteenvetona", (await pg.locator(".ex .last").textContent()).includes("Kuntopyörä 20 min + Juoksumatto 15 min · 6 %"));
    await pg.click("[data-act=sameall]"); await W(150);
    check("osuudet: Sama kuin viimeksi täyttää molemmat", (await pg.locator(".set.kesto [data-f=min]").evaluateAll(e => e.map(x => x.value))).join() === "20,15" && (await pg.locator(".osa b").allTextContents()).join() === "Kuntopyörä,Juoksumatto" && await pg.locator(".set.done").count() === 0);
    await pg.evaluate(() => { const [key, v] = [...window.__store].find(([k, v]) => k.includes("/treenikerrat/") && v.tila === "kesken");
      window.__store.set(key, { ...v, liikkeet: [...v.liikkeet, { nimi: "Kuntopyörä", tavoite: "", suunniteltu: "Kuntopyörä", sarjoja: 3, toistot: [], tyypit: [], ohitettu: false, huomio: "", lisatty: true }] }); });
    await pg.click("#back"); await W(150); await pg.click("[data-tab=paino]"); await W(150); await pg.fill("#wkg", "99"); await pg.click("#wadd"); await W(250); await pg.click("[data-tab=tanaan]"); await W(200);
    await pg.locator(".slot", { hasText: "Testikestävyys" }).locator("[data-open]").click(); await W(200);
    check("osuudet: aiemmin lisätty Kuntopyörä korjautuu", await pg.locator(".ex").nth(1).locator("[data-f=min]").count() === 1);
    await pg.click("#cancel"); await W(200);
    await pg.click("[data-tab=ohjelma]"); await W(150); await pg.click("[data-ohjelma=testiohjelma]"); await W(200);
    const tila = await pg.evaluate(() => window.__store.get("users/test-uid/meta/tila"));
    check("ohjelman vaihto: aiempi viikko palautuu", tila.ohjelmaId === "testiohjelma" && tila.viikko === viikkoEnnen && !!tila.aloitus && tila.ohjelmaTilat.tasotesti.viikko === 1 && await pg.locator(".slot.is-perfect").count() === 1);
    // historia
    await pg.click("[data-tab=historia]"); await W(250);
    check("ei vertailukelpoinen näkyy historiassa", (await pg.locator("#hl .sets-line", { hasText: "95×9" }).first().textContent()).includes("ei vertailukelpoinen"));
    check("vanha osittain-treeni päivittyy tehdyksi (ohitettu liike)", await pg.locator("details.card", { hasText: "Ohitustesti" }).locator(".badge.tehty").count() === 1);
    check("historiassa oma treeni", (await pg.locator(".badge", { hasText: "Oma" }).count()) >= 1);
    // keho
    await pg.click("[data-tab=paino]"); await W(300);
    check("keho: 4 ruutua", await pg.locator(".tile").count() === 4);
    check("keho: eri laite -merkintä", (await pg.locator(".tile .tl-d").allTextContents()).some(t => t.includes("eri laite")));
    // v0.4.1: trendivalitsin ei hyppää alkuun napautettaessa (pakotetaan rivi kapeaksi, jotta se vierii)
    await pg.evaluate(() => { const r = document.getElementById("tchips"); r.style.width = "140px"; r.style.margin = "0"; r.scrollLeft = r.scrollWidth; });
    await W(150);
    const sl0 = await pg.evaluate(() => document.getElementById("tchips").scrollLeft);
    const target = await pg.evaluate(() => { const r = document.getElementById("tchips"), rr = r.getBoundingClientRect();
      const c = [...r.querySelectorAll(".chip:not(.sel)")].find(c => { const b = c.getBoundingClientRect(); return b.left >= rr.left - 1 && b.right <= rr.right + 1; })
        || [...r.querySelectorAll(".chip:not(.sel)")].pop(); return c.dataset.metric; });
    await pg.locator(`#tchips [data-metric="${target}"]`).click(); await W(500);
    const sl1 = await pg.evaluate(() => document.getElementById("tchips").scrollLeft);
    check("keho: trendivalitsin ei hyppää alkuun", sl0 > 0 && sl1 > 0, `ennen ${sl0}, jälkeen ${sl1}`);
    check("keho: valittu trendi vaihtuu", await pg.locator(`#tchips [data-metric="${target}"].sel`).count() === 1
      && (await pg.locator("#trendcard svg.chart").getAttribute("aria-label")).startsWith(await pg.locator(`#tchips [data-metric="${target}"]`).textContent()));
    // v0.4.1: mittauskortissa aina 4 avainarvoa, Muokkaa/Poista vasta avattuna
    check("keho: mittauskortissa 4 avainarvoa", (await pg.locator(".mcard").evaluateAll(cs => cs.map(c => c.querySelectorAll(".kgrid .kc").length))).every(n => n === 4));
    check("keho: muokkaus piilossa suljetussa kortissa", !(await pg.locator(".mcard").first().locator("[data-editm]").isVisible()));
    await pg.locator(".mcard summary").first().click(); await W(150);
    check("keho: Kaikki arvot avaa kortin", await pg.locator(".mcard").first().locator("[data-editm]").isVisible());
    await pg.click("#addm"); await W(200);
    await pg.fill("[data-k=paino]", "103,5"); await pg.fill("#mlaite", "Laite B");
    await pg.selectOption("#madd", "__oma"); await W(200); await pg.fill("[data-k=vyötärö]", "100");
    await pg.click("#msave"); await W(300);
    check("keho: mittaus tallentui", await pg.locator("details.card").count() === 3);
    // v0.9.0: Terveys-osio. Nappi näkyy vasta, kun oma palvelin on vienyt tietoja.
    check("terveys: ei nappia ilman tietoja", await pg.locator("#terveys").count() === 0);
    await pg.evaluate(d => { for (const [k, v] of Object.entries(d)) window.__store.set("users/test-uid/" + k, v); }, terveysdata());
    await pg.fill("#wkg", "99"); await pg.click("#wadd"); await W(250);
    await pg.click("#terveys"); await W(250);
    check("terveys: viimeisimmät arvot", (await pg.locator(".tile[data-hm=uni_h] .tl-v").textContent()) === "7\u00a0h 30\u00a0min" && (await pg.locator(".tile[data-hm=askeleet] .tl-v").textContent()) === "12\u00a0345");
    check("terveys: kaavio ja päivittäiset arvot", await pg.locator("#hchart .hp").count() > 60);
    // v0.15.0: Garmin-haku napista. Palvelimen vastaus kirjoitetaan samaan dokumenttiin.
    const garmin = f => pg.evaluate(f => { const k = "users/test-uid/meta/garmin", g = { ...window.__store.get(k), ...f }; if (f.vastattu) g.vastattu = g.pyydetty; window.__store.set(k, g); window.__notify(); return g; }, f);
    const gteksti = () => pg.locator("#garmin [role=status]").textContent();
    await garmin({ treeni: { id: "t1", alku: "2026-01-01T10:00:00+02:00" } }); await W(100);
    await pg.click("#gsync"); await W(150);
    check("garmin: nappi lähettää pyynnön ja säilyttää treenin", await gteksti() === "Haetaan Garminista…" && await pg.locator("#gsync").isDisabled() && (await garmin({})).pyydetty.length === 25 && (await garmin({})).treeni.id === "t1");
    await garmin({ vastattu: 1, valmis: "2026-01-01T12:34:00+02:00", virhe: null }); await W(150);
    check("garmin: valmis haku", (await gteksti()) === "Garmin haettu 1.1.2026 klo 12.34" && await pg.locator("#gsync").isEnabled());
    if (process.env.KUVAT) await pg.screenshot({ path: `${process.env.KUVAT}/garmin-${scheme}.png` });
    await garmin({ virhe: "raja" }); await W(150);
    check("garmin: virhe näkyy", (await gteksti()).includes("hakuraja"));
    await garmin({ pyydetty: "2026-01-02T10:00:00+02:00" }); await W(150);
    check("garmin: palvelin ei vastaa", (await gteksti()).includes("ei ole vielä vastannut") && await pg.locator("#gsync").isEnabled());
    // v0.10.0: huomiot, tagit ja i-painike
    const ruutu = k => pg.locator(".tilew", { has: pg.locator(`[data-hm=${k}]`) });
    check("huomiot: jokaisessa ruudussa teksti ja i-painike", (await pg.locator(".tilew .tl-i").allTextContents()).every(t => t.trim().length > 5) && await pg.locator(".tilew .ibtn").count() === 4);
    check("huomiot: uni suosituksessa ilman tagia", await ruutu("uni_h").locator(".htag.viite").count() === 0);
    check("huomiot: oma tavallinen taso erotetaan viitearvosta", (await ruutu("leposyke").locator(".htag.oma").textContent()) === "Tavallista enemmän" && (await ruutu("leposyke").locator(".tl-i").textContent()).includes("Tavallinen tasosi on 51") && await ruutu("leposyke").locator(".htag.viite").count() === 0);
    check("huomiot: askelkeskiarvon tagi", (await ruutu("askeleet").locator(".htag.viite").textContent()).includes("alle 7"));
    await ruutu("vo2max").locator(".ibtn").click(); await W(150);
    check("lisätiedot: selitys ja lähde", (await pg.locator("#info").textContent()).includes("Mikä on hyvä tulos") && await pg.locator("#info .info-l a[href^='https://']").count() === 1);
    await pg.fill("#tp-v", String(new Date().getFullYear() - 35)); await pg.selectOption("#tp-t", "m"); await pg.click("#tp-ok"); await W(200);
    check("lisätiedot: VO2max-luokka iän mukaan", (await pg.locator("#info .info-nyt").textContent()).includes("Hyvä ikäryhmässäsi"));
    await pg.click("#info-x"); await W(150);
    check("lisätiedot: sulkeutuu ja huomio päivittyy", await pg.locator("#info").count() === 0 && (await ruutu("vo2max").locator(".tl-i").textContent()).includes("Hyvä"));
    // v0.11.0: ajanjaksot
    check("jaksot: kuusi vaihtoehtoa", (await pg.locator("[data-jakso]").allTextContents()).join() === "1 vk,1 kk,3 kk,6 kk,1 v,Kaikki");
    await pg.click("[data-jakso='7']"); await W(120);
    const viikko = await pg.locator("#hchart .hp").count(), akseli = await pg.locator("#hchart .ax").allTextContents();
    check("jaksot: viikko päivittäin", viikko >= 5 && viikko <= 7 && akseli.some(t => /^(ma|ti|ke|to|pe|la|su)$/.test(t)), `${viikko}: ${akseli}`);
    await pg.click("[data-jakso='30']"); await W(120);
    check("jaksot: kuukausi päivittäin", await pg.locator("#hchart .hp").count() > 20 && (await pg.locator("#hcard").textContent()).includes("Päivittäiset"));
    await pg.click("[data-jakso='180']"); await W(120);
    check("jaksot: puoli vuotta viikoittain", (await pg.locator("#hcard").textContent()).includes("Viikkokeskiarvot"));
    await pg.click("[data-jakso='90']"); await W(120);
    await pg.locator("#hchart svg").click({ position: { x: 200, y: 80 } }); await W(100);
    check("terveys: kaavion napautus näyttää arvon", /7 h|8 h/.test((await pg.locator("#hchart .tip").textContent()).replace(/\u00a0/g, " ")));
    await pg.click("[data-jakso=kaikki]"); await W(150);
    check("terveys: eri laitteet omina viivoinaan", await pg.locator("#hchart .tpath").count() === 2 && (await pg.locator("#hcard").textContent()).includes("Kello B, Kello A"));
    await pg.click(".chip[data-hm=askeleet]"); await W(150);
    check("terveys: mittarin vaihto", (await pg.locator("#hcard h3").textContent()) === "Askeleet");
    check("terveys: liikunta", await pg.locator(".list-item", { hasText: "Juoksu" }).count() === 8);
    check("terveys: ei vaakavieritystä", await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await pg.click("[data-osa=labrat]"); await W(150);
    check("labrat: viitearvon ylitys erikseen", (await pg.locator("#labulk").textContent()).includes("Koe A") && await pg.locator("#labulk .lab").count() === 1);
    check("labrat: ei vaakavieritystä", await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    check("labrat: edellinen tulos vertailuna", (await pg.locator("#labulk").textContent()).includes("Edellinen 4,5"));
    check("labrat: kaikki kokeet ja mittausalueen ylitys", await pg.locator(".lab").count() === 4 && (await pg.locator(".lab", { hasText: "Koe C" }).textContent()).includes(">128"));
    check("labrat: tagi vain poikkeavassa", await pg.locator(".lab .htag").count() === 1 && await pg.locator("#labulk .htag.viite").count() === 1);
    await pg.click("[data-labinfo=ldl]"); await W(150);
    check("labrat: lisätiedot", (await pg.locator("#info").textContent()).includes("Haitallinen kolesteroli") && (await pg.locator("#info").textContent()).includes("lääkärin"));
    await pg.keyboard.press("Escape"); await W(150);
    await pg.click("#hback"); await W(150);
    check("terveys: takaisin Kehoon", (await pg.locator("h1").textContent()) === "Keho");
    // v0.11.0: varmuuskopiomuistutus seuraa automaattista kopiota, jos sellainen on
    const kopio = async pv => { await pg.evaluate(pv => { const k = "users/test-uid/terveys/yhteenveto", d = new Date(Date.now() - pv * 864e5).toISOString(); window.__store.set(k, { ...window.__store.get(k), varmuuskopio: { drive: pv === null ? null : d, treenit: d.slice(0, 10) } }); }, pv);
      await pg.click("[data-tab=paino]"); await pg.fill("#wkg", "99"); await pg.click("#wadd"); await W(200); await pg.click("[data-tab=tanaan]"); await W(200); return pg.locator(".banner").allTextContents(); };
    await pg.click("[data-tab=tanaan]"); await W(200);
    check("muistutus: ilman automaattista kopiota ennallaan", (await pg.locator(".banner").textContent()).includes("Vie data iCloudiin"));
    check("muistutus: tuore automaattinen kopio piilottaa", (await kopio(1)).length === 0);
    await pg.click("[data-tab=vienti]"); await W(150);
    check("muistutus: kopion päivä Data-välilehdellä", await pg.locator("#autokopio").count() === 1);
    check("muistutus: myöhässä oleva kopio varoittaa", (await kopio(9)).join().includes("9 päivää vanha"));
    check("muistutus: puuttuva kopio varoittaa", (await kopio(null)).join().includes("ei ole vielä onnistunut"));
    // vienti
    const downloads = []; pg.on("download", d => downloads.push(d));
    await pg.click("[data-tab=vienti]"); await W(150); await pg.click("#exp"); await W(2800);
    const names = downloads.map(d => d.suggestedFilename());
    check("vienti: 6 tiedostoa", names.length === 6, names.join(", "));
    const sarjat = downloads.find(d => d.suggestedFilename().startsWith("sarjat_"));
    if (sarjat) {
      const csv = fs.readFileSync(await sarjat.path(), "utf8");
      const head = csv.replace(/^﻿/, "").split(/\r\n/)[0];
      check("CSV: sarakkeiden alku ennallaan", head.startsWith("pvm,ohjelma,jakso,viikko,treeni,liike,sarja,tyyppi,tavoite,paino_kg,toistot,aika_s,huomio,kirjattu,id,lahde,alkuperainen,varmuus"), head);
      check("CSV: uudet sarakkeet lopussa", head.endsWith("ei_vertailukelpoinen,taso,nousu_pros,nopeus_kmh") && csv.includes(",1800,") && csv.includes(",plus,,\r\n") && csv.includes(",5,4.5\r\n") && csv.includes(",6,\r\n"));
    }
    // v0.8.0: automaattinen lähetys omalle palvelimelle
    Object.assign(vast, { tila: 202, saadut: [], esikyselyt: 0 });
    const lstat = () => pg.locator("#lstat").textContent();
    const painoLisays = async kg => { await pg.click("[data-tab=paino]"); await W(200); await pg.fill("#wkg", kg); await pg.click("#wadd"); await W(200); };
    check("lähetys: pois päältä oletuksena", await pg.locator("#lota").count() === 1);
    await pg.fill("#losoite", "http://esimerkki.fi"); await pg.fill("#lavain", "testiavain"); await pg.click("#lota"); await W(200);
    check("lähetys: salaamaton osoite ei kelpaa", await pg.locator("#lota").count() === 1 && await pg.locator("#lavain").inputValue() === "testiavain");
    await pg.fill("#losoite", palvelinUrl); await pg.fill("#lavain", "vaara"); await pg.click("#lota"); await W(500);
    check("lähetys: väärä avain kerrotaan", (await lstat()).includes("ei hyväksynyt avainta") && vast.saadut.at(-1)?.koodi === 401);
    await painoLisays("99,1"); await W(2300);
    check("lähetys: väärällä avaimella ei yritetä uudelleen", vast.saadut.length === 1);
    await pg.click("[data-tab=vienti]"); await W(150); await pg.click("#lpois"); await W(150);
    await pg.fill("#losoite", palvelinUrl); await pg.fill("#lavain", "testiavain"); await pg.click("#lota"); await W(500);
    const eka = vast.saadut.at(-1);
    check("lähetys: koko varmuuskopio perille", eka.koodi === 202 && eka.polku === "/api/v1/import/gymtracker" && vast.esikyselyt > 0
      && eka.data.muoto === "treeni-varmuuskopio-1" && !!eka.data.viety && ["ohjelmat", "treenikerrat", "kehonpaino", "kaynnit", "mittaukset"].every(k => eka.data[k].length > 0) && eka.data.kehonpaino.some(p => p.paino_kg === 99.1));
    check("lähetys: avain ei ole mukana datassa", !JSON.stringify(eka.data).includes("testiavain"));
    check("lähetys: terveystiedot eivät kierrä takaisin", !JSON.stringify(eka.data).includes("Testilab"));
    check("lähetys: aika näkyy", /klo \d\d\.\d\d/.test(await lstat()));
    await W(2300); await pg.evaluate(() => dispatchEvent(new Event("online"))); await W(2300);
    check("lähetys: muuttumatonta dataa ei lähetetä heti uudelleen", vast.saadut.at(-1) === eka);
    await painoLisays("98,7"); await W(2300);
    check("lähetys: uusi paino lähtee itsestään", vast.saadut.at(-1).data.kehonpaino.some(p => p.paino_kg === 98.7));
    // kesken oleva treeni lähtee vasta valmiina
    let ennen = vast.saadut.length;
    await pg.click("[data-tab=tanaan]"); await W(200); await pg.click("#custom"); await W(200); await pg.click("#cempty"); await W(200);
    await pg.click("#addex"); await W(150); await pg.fill("#exq", "kyykky"); await W(150); await pg.locator("#exres [data-n]").first().click(); await W(200);
    await pg.locator(".ex .set [data-f=r]").first().fill("5"); await pg.locator(".ex .set .ok").first().click(); await W(2400);
    check("garmin: treenin aloitus kirjaa hakupyynnön", await pg.evaluate(() => { const t = window.__store.get("users/test-uid/meta/garmin").treeni, k = window.__store.get("users/test-uid/treenikerrat/" + t.id); return k?.tila === "kesken" && k.alku === t.alku; }));
    check("lähetys: kesken olevaa treeniä ei lähetetä", vast.saadut.length === ennen);
    await pg.click("#finish"); await W(450); await pg.click("#celeb-ok"); await W(2400);
    check("lähetys: valmis treeni lähtee itsestään", vast.saadut.length === ennen + 1 && vast.saadut.at(-1).data.treenikerrat.length === eka.data.treenikerrat.length + 1);
    // katkos: kirjaaminen toimii, ja data lähtee yhteyden palattua
    vast.tila = 503; await painoLisays("98,5"); await W(2300);
    await pg.click("[data-tab=vienti]"); await W(150);
    check("lähetys: katkos kerrotaan", (await lstat()).includes("ei saatu yhteyttä"));
    vast.tila = 202; await pg.evaluate(() => dispatchEvent(new Event("online"))); await W(2400);
    check("lähetys: yritetään uudelleen katkoksen jälkeen", vast.saadut.at(-1).koodi === 202 && !(await lstat()).includes("yhteyttä"));
    // palvelin hylkää: samaa dataa ei tarjota automaattisesti uudelleen
    vast.tila = 409; await pg.click("#lnyt"); await W(500); ennen = vast.saadut.length;
    await pg.evaluate(() => dispatchEvent(new Event("online"))); await W(2400);
    check("lähetys: hylätty data kerrotaan eikä yritetä uudelleen", (await lstat()).includes("ei ottanut dataa vastaan") && vast.saadut.length === ennen);
    vast.tila = 202;
    // avain säilyy uudelleenkäynnistyksessä, ja vajaata (vain välimuistista luettua, tässä tyhjää) dataa ei lähetetä
    await pg.addInitScript(() => { window.__loggedIn = true; window.__fromCache = true; });
    await pg.goto(url); await W(3300);
    check("lähetys: vahvistamatonta dataa ei lähetetä", vast.saadut.length === ennen);
    await pg.click("[data-tab=vienti]"); await W(200);
    check("lähetys: asetus säilyy", await pg.locator("#lnyt").count() === 1);
    // v0.8.1: toinen käyttäjä samalla laitteella → asetus ei koske häntä, eikä hänen dataansa lähetetä
    await pg.click("#logout"); await W(200);
    await pg.evaluate(() => { window.__uid = "toinen-uid"; window.__fromCache = false; });
    await pg.fill("input[name=e]", "toinen@example.com"); await pg.fill("input[name=p]", "x"); await pg.click("button[type=submit]"); await W(300);
    await pg.click("[data-tab=vienti]"); await W(150); await pg.setInputFiles("#imp", path.join(here, "fixture.json")); await W(2600);
    check("lähetys: toisen käyttäjän dataa ei lähetetä", vast.saadut.length === ennen && await pg.locator("#lota").count() === 1);
    await pg.click("[data-tab=paino]"); await W(200);
    check("terveys: toinen käyttäjä ei näe nappia", await pg.locator("#terveys").count() === 0);
    await pg.click("[data-tab=tanaan]"); await W(200); await pg.click("#custom"); await W(200); await pg.click("#cempty"); await W(200);
    check("garmin: ei pyyntöä käyttäjältä ilman terveystietoja", await pg.evaluate(() => !window.__store.has("users/toinen-uid/meta/garmin")));
    await pg.click("#cancel"); await W(200);
    await pg.click("[data-tab=vienti]"); await W(150);
    await pg.click("#logout"); await W(200); await pg.evaluate(() => { window.__uid = "test-uid"; window.__fromCache = true; });
    await pg.fill("input[name=e]", "testi@example.com"); await pg.fill("input[name=p]", "x"); await pg.click("button[type=submit]"); await W(300);
    await pg.click("[data-tab=vienti]"); await W(150);
    await pg.click("#lpois"); await W(150);
    check("lähetys: poisto poistaa avaimen", await pg.evaluate(() => localStorage.getItem("lahetys:test-uid")) === null && await pg.locator("#lota").count() === 1);
    // v0.16.0: kellon treenit. Pyörä ja kävely ennen aloitusta, voima päällekkäin, aamun juoksu ei kuulu treeniin.
    await pg.evaluate(d => { for (const [k, v] of Object.entries(d)) window.__store.set("users/test-uid/" + k, v); }, terveysdata()); // sivu ladattiin välillä uudelleen, joten muisti on tyhjä
    await pg.setInputFiles("#imp", path.join(here, "fixture.json")); await W(700);
    await pg.click("[data-tab=tanaan]"); await W(200); await pg.click("#custom"); await W(200); await pg.click("#cempty"); await W(200);
    for (const n of ["Kevyt testi", "Testipyöräily"]) { await pg.click("#addex"); await W(150); await pg.fill("#exq", n); await W(150); await pg.locator("#exres [data-new]").click(); await W(200); await pg.locator("[data-act=tomin]").last().click(); await W(200); }
    const haku = pg.locator(".ex").first().locator("[data-act=kellohaku]");
    check("kello: ilman tietoja voi pyytää haun", await haku.isEnabled() && await pg.locator("[data-act=kello]").count() === 0);
    await haku.click(); await W(150);
    check("kello: haku käynnissä", (await haku.textContent()).includes("Haetaan kellosta") && await haku.isDisabled());
    await pg.evaluate(() => { const z = min => new Date(Date.now() + min * 6e4).toISOString(), t = (id, alku, min, laji, syke, maksimi, kcal) => ({ id, alku: z(alku), kesto_s: min * 60, laji, nimi: laji, syke, maksimi, kcal });
      window.__store.set("users/test-uid/kello/2026", { vuosi: 2026, treenit: [t("0", -400, 30, "running", 150, 170, 300), t("1", -50, 30, "indoor_cycling", 120, 140, 200), t("2", -19, 10, "walking", 90, 100, 50), t("3", -5, 20, "strength_training", 105, 160, 100)] });
      const k = "users/test-uid/meta/garmin", g = window.__store.get(k); window.__store.set(k, { ...g, vastattu: g.pyydetty, virhe: null }); window.__notify(); }); await W(250);
    const ehdotus = pg.locator("[data-act=kello]");
    check("kello: ehdotus lajin mukaan", (await ehdotus.locator("small").allTextContents()).join("|") === "Kuntopyörä 30 min + Kävely 10 min|Kuntopyörä 30 min", (await ehdotus.allTextContents()).join("|"));
    if (process.env.KUVAT) await pg.screenshot({ path: `${process.env.KUVAT}/kello-${scheme}.png`, fullPage: true });
    await ehdotus.first().click(); await W(200);
    check("kello: täyttää osuudet mutta ei kuittaa", (await pg.locator(".osa b").allTextContents()).join() === "Kuntopyörä,Kävely" && (await pg.locator(".ex").first().locator("[data-f=min]").evaluateAll(e => e.map(x => x.value))).join() === "30,10" && await pg.locator(".set.done").count() === 0);
    await pg.locator(".set.kesto .ok").first().click(); await W(200);
    await pg.click("#finish"); await W(450);
    check("kello: juhlanäytössä", (await pg.locator("#celeb .kello").textContent()).includes("60 min · syke 110 (max 160) · 350 kcal"), await pg.locator("#celeb .kello").textContent());
    if (process.env.KUVAT) { await W(700); await pg.screenshot({ path: `${process.env.KUVAT}/kello-juhla-${scheme}.png` }); }
    await pg.click("#celeb-ok"); await W(450);
    await pg.click("[data-tab=historia]"); await W(200); const kortti = pg.locator("#hl details").first(); await kortti.locator("summary").click(); await W(200);
    check("kello: historiassa yhteensä ja eriteltynä", (await kortti.locator(".kello small").allTextContents()).join("|") === "Kuntopyörä 30 min · syke 120 · 200 kcal|Kävely 10 min · syke 90 · 50 kcal|Voima 20 min · syke 105 · 100 kcal");
    check("kello: ei vaakavieritystä", await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.KUVAT) await pg.screenshot({ path: `${process.env.KUVAT}/kello-historia-${scheme}.png` });
    check("ei JavaScript-virheitä", errors.length === 0, errors.join(" | "));
    await ctx.close();
  }
} finally { await browser.close(); server.close(); palvelin.close(); }
console.log(failed ? `\n${failed} testiä epäonnistui` : "\nKaikki testit läpi");
process.exit(failed ? 1 : 0);
