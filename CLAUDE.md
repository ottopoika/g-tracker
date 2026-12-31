# Pump Club (ent. Treeni) – ohjeet Claudelle

Henkilökohtainen salitreenien kirjaussovellus (PWA) Oton iPhonelle. Käyttökieli on **suomi** (UI, commit-viestit, dokumentaatio). Sovellus: https://ottopoika.github.io/g-tracker/

## Tärkeimmät periaatteet
1. **Data säilyy vuosia ja tekoäly osaa lukea sen.** CSV-viennin muoto on sopimus: sarakkeiden järjestystä ei muuteta, uudet sarakkeet lisätään AINA loppuun. Päivitä LUEMINUT-teksti (`README()` app.js:ssä), kun lisäät sarakkeita tai tiedostoja.
2. **Repo on julkinen.** Ei henkilödataa, treenihistoriaa, mittauksia, ohjelman sisältöä eikä salaisuuksia repoon. Ohjelma ja historia ovat Firestoressa; testit käyttävät keksittyä dataa (`tests/fixture.json`). Firebasen web-config saa olla julkinen – suojaus on Firestoren säännöissä (vain Oton UID).
3. **Ei ulkoisia riippuvuuksia ajonaikana.** Ei CDN:iä, frameworkeja eikä build-vaihetta. Vanilla JS (ES-moduuli) + yksi CSS-tiedosto. Firebase JS SDK 12.19.0 on paketoitu tiedostoon `firebase-bundle.js` (älä muokkaa käsin; ks. alla).
4. **Toimii salilla ilman nettiä.** Firestoren persistentLocalCache + service worker (`sw.js`, verkko ensin, välimuisti varalla).

## Tiedostot
| Tiedosto | Sisältö |
|---|---|
| `index.html` | Runko, välilehtipalkki (SVG-ikonit) |
| `app.js` | Koko sovellus: tila `S`, Firestore-kuuntelijat, näkymät (`renderToday`, `renderWorkout`, `renderProgram`, `renderHistory`, `renderBody`, `renderData`), vienti/tuonti |
| `style.css` | Ulkoasu ja design-tokenit (`:root`, vaalea teema `prefers-color-scheme`) |
| `sw.js` | Offline-välimuisti. Päivitä `VERSIO` jokaisessa julkaisussa |
| `firebase-bundle.js` | Paketoitu Firebase SDK (`npm i firebase@12.19.0 esbuild`; vientilista RAKENNUS-ohjeessa alla) |
| `tests/` | `e2e.mjs` (Playwright), `mock-firebase.js` (muistinvarainen Firebase), `fixture.json` ja `fixture-tasot.json` (keksitty data) |
| `.github/workflows/` | `ci.yml` (claude/**: testit → yhdistys mainiin → julkaisu), `deploy.yml` (main: testit → GitHub Pages) |

## Firestore-tietomalli (`users/{uid}/…`)
- `ohjelmat/{id}`: ohjelma `{id, nimi, viikkoja, jaksot[{id, nimi, tyyppi, ohje, lepo_s, treenit[{id, nimi, liikkeet[{nimi, tavoite, sarjat[{toistot, tyyppi, kuorma?}]}]}], viikot[{viikko, treenit[treeniId]}]}]}`
- `meta/tila`: `{ohjelmaId, aloitus, viikko, vaihdot[], viimeVienti, omatLiikkeet[], omatMittarit[{k,n,u}], terveysProfiili?{syntymavuosi, taulukko: m|n}}`
- `treenikerrat/{id}`: **yksi dokumentti per treenikerta sarjoineen** (säästää lukukertoja Sparkin ilmaiskiintiössä). `{tyyppi: ohjelma|oma, ohjelmaId, ohjelma, jakso, viikko, slot, treeniId, treeni, pohjaId, tila: kesken|tehty|osittain|valiin, pvm, alku, loppu, huomio, lahde: sovellus|vanha_excel|vanha_muistio, liikkeet[{nimi, suunniteltu, tavoite, sarjoja, toistot[], tyypit[], ohitettu, huomio, lisatty?}], sarjat[{liikeIndex, liike, perusliike, valine, sarja, tyyppi, tavoite, paino_kg, toistot, aika_s, kirjattu, jalkikirjaus, id, (alkuperainen, varmuus), eiVertailukelpoinen?}]}`
- `kehonpaino/{id}`: `{pvm, paino_kg, huomio, lahde, kirjattu}`
- `mittaukset/{id}`: kehonkoostumus `{pvm, aika?, laite, arvot{mittari: luku}, segmentit{oikea_kasi|vasen_kasi|keskivartalo|oikea_jalka|vasen_jalka: {rasvaprosentti, rasvamassa, rasvaton_massa, lihasmassa, suhde_pros}}, huomio, lahde}`
- `terveys/yhteenveto`, `terveys/{vuosi}`, `laboratorio/{id}` (v0.9.0): oman palvelimen kirjoittama kopio terveystietokannasta (`docs/speksit/v0.9.0.md`). Sovellus vain lukee. Ei mukana vienneissä eikä palvelimelle lähetettävässä datassa.
- `meta/garmin` (v0.15.0): Garmin-haun pyyntö ja vastaus `{treeni{id, alku}, pyydetty, vastattu, valmis, virhe}`. Sovellus kirjoittaa kaksi ensimmäistä, oma palvelin loput. Molemmat muuttavat vain omia kenttiään (merge). Ei mukana vienneissä.
- `kello/{vuosi}` (v0.16.0): palvelimen kirjoittamat kellon treenit `{vuosi, treenit[{id, alku (UTC), kesto_s, laji, nimi, syke, maksimi, kcal}]}`. Sovellus vain lukee. Ei mukana vienneissä.
- `kaynnit/{id}`: vanhat salikäynnit 2023–2024 ilman sarjoja.
Uudet kentät lisätään olemassa oleviin dokumentteihin; rakennetta ei muuteta niin, että vanha data rikkoutuu.

## Sovitut toimintasäännöt
- Ohjelma etenee **tehtyjen treenien** mukaan, ei kalenterin. Väliin jättäminen ja viikon venyminen sallittu; viikon vaihto merkitsee tekemättömät `valiin`.
- Korvattu liike kirjataan kokonaan korvaavan liikkeen nimellä. Liikkeen koko nimi on tunniste (esim. "Vinopenkki kp."); `perusliike` ja `valine` johdetaan nimestä (`splitEquip`). levytanko = tanko.
- Oma treeni (`tyyppi: "oma"`, `ohjelma: "Oma"`) ei siirrä ohjelman etenemistä.
- Treenin tila (`sessionResult`, v0.7.0): liike on tehty, kun siitä on vähintään yksi sarja tai se on ohitettu. Treeni on `tehty`, kun kaikki liikkeet ovat tehtyjä (kaikkia sarjoja ei tarvita). "Täydellinen" = ei ohituksia ja kaikki suunnitellut sarjat. Se lasketaan, ei tallenneta. "Treeni valmis" avaa juhlanäytön ja yhteenvedon (`celebrate`).
- Jälkikirjaus-lippu: sarja kuitattu < 15 s edellisestä tai valmiin treenin muokkauksena. Ei näytetä käyttäjälle.
- `eiVertailukelpoinen: true` sarjassa (v0.11.1): sarja näkyy historiassa ja viennissä, mutta ei kelpaa ennätykseksi (`bestSetFor`).
- Tasot ja kestävyys (v0.12.0, `docs/speksit/v0.12.0.md`): ohjelman treenillä voi olla `vaihtoehto` (esim. plus), `valinnainen` ja jaksolla `plusRaja`. Valittu taso tallentuu treenikerran kenttään `taso`. Raja on ohje, ei esto. Kestävyysliike on `laji: "kesto"`, ja sen sarja on `tyyppi: "kesto"` ja kesto kentässä `aika_s`, valinnaiset lisätiedot `nousu_pros` ja `nopeus_kmh` (v0.13.0). Kestävyysliikkeen voi eritellä laitteittain (v0.14.0): `liikkeet[].osat[]` = laitteiden nimet riveittäin, ja jokainen osuus on oma sarjansa, jonka `liike` on laitteen nimi ja `liikeIndex` sama. Ohjelman vaihto säilyttää vanhan ohjelman tilanteen kentässä `meta.ohjelmaTilat`.
- Palautusajastin ei ohjaa: ohitettava, ei estä kirjaamista.
- Kehonkoostumus: eri laitteet mittaavat eri suureita. Tanitan `lihasmassa` ≠ InBody/Puhtin `luurankolihas`; `viskeraali_taso` ≠ `viskeraali_ala`. Vertailukelpoisiksi laitteiden välillä merkitään vain `ver: 1` -mittarit (paino, BMI, suositeltu paino); muut piirretään katkoviivalla laitteen vaihtuessa.
- Lähetys omalle palvelimelle (v0.8.0, `docs/speksit/v0.8.0.md`): sama data kuin JSON-varmuuskopiossa (`backupData`). Palvelin lukee muotoa `treeni-varmuuskopio-1`, joten kenttiä ei poisteta eikä nimetä uudelleen. Osoite ja avain vain laitteen `localStorage`ssa käyttäjäkohtaisesti (toisen käyttäjän dataa ei lähetetä), ei koskaan repoon. Lähetys ei saa estää kirjaamista.
- Terveys-osio (v0.9.0): nappi Keho-välilehdellä, näkyy vain käyttäjälle, jolla on `terveys/yhteenveto`. Eri laitteiden arvoja ei keskiarvoisteta yhteen. Viitearvot näytetään laboratorion raportin mukaan, ei omia tulkintoja. Terveystietoja tai raportteja ei koskaan repoon.
- Garmin-haku (v0.15.0, `docs/speksit/v0.15.0.md`): palvelin hakee Garminin 2 h treenin aloituksesta tai heti, kun Terveys-osiossa painetaan "Synkronoi Garmin". Vain käyttäjälle, jolla on `terveys/yhteenveto`. Ei saa estää kirjaamista.
- Kellon treenit (v0.16.0, `docs/speksit/v0.16.0.md`): liitetään treenikertaan ajan perusteella (`watchFor`), liitosta ei tallenneta. Yhteen treeniin voi kuulua monta kellon treeniä. Kestävyyden minuutit ovat ehdotus, jonka käyttäjä kuittaa itse.
- Huomiot ja tagit (v0.10.0, `docs/speksit/v0.10.0.md`): oranssi tagi vain, kun mittarilla on lähteistetty yleinen raja tai labran viitearvo. Ero omaan tavalliseen tasoon on sininen tagi. HRV:lle ei ole yleistä viitearvoa. Jokaisella mittarilla on selitys ja lähde (`TERV_INFO`, `LAB_INFO`). Uudelle rajalle tarvitaan lähde.
- Varmuuskopiomuistutus (v0.11.0): jos `terveys/yhteenveto` sisältää kentän `varmuuskopio: {drive, treenit}` (viimeisin onnistunut Drive-kopio ja treenien haku), muistutus näkyy vain, kun jompikumpi puuttuu tai vanhempi on yli 7 päivää vanha. Muuten muistutetaan omasta viennistä 14 päivän välein.
- Ei salin nimeä, ei lämmittelymerkintöjä.

## iPhone-erityispiirteet (älä riko)
- Kenttien fontti ≥ 16 px (muuten Safari zoomaa). `touch-action: manipulation` estää tuplanapautuszoomin.
- Turva-alueet `env(safe-area-inset-*)`, kelluva välilehtipalkki ja ajastin.
- Lasipinta (`backdrop-filter`) vain navigointikerroksessa, ajastimessa, ilmoituksissa ja paneeleissa – ei sisällössä.
- Kirjautuminen sähköposti+salasana (Google-popup toimii huonosti kotinäyttö-PWA:ssa).
- Värinä ei toimi iOS-PWA:ssa (`navigator.vibrate` vain Androidilla).

## Versiointi ja julkaisu
1. Nosta `VERSION` (app.js) ja `VERSIO` (sw.js) samaan arvoon (semver: uusi ominaisuus = minor).
2. Aja testit: `cd tests && npm install && npx playwright install chromium && npm test`. Lisää testi jokaiselle uudelle ominaisuudelle `e2e.mjs`:ään ja tarvittaessa dataa `fixture.json`:iin (keksittyä!).
3. Pushaa `claude/…`-haaraan. `ci.yml` ajaa testit, yhdistää mainiin ja käynnistää `deploy.yml`:n. Jos yhdistys epäonnistuu (ristiriita), rebasea haara mainin päälle ja pushaa uudelleen.
4. Kerro Otolle lopuksi: avaa sovellus uudelleen iPhonella ja tarkista versio Data-välilehdeltä.

## Ulkoasu (v0.3.0+, väriteema v0.5.0)
iOS 26 -henkinen: tumma ensisijainen teema, 4 pintatasoa (`--s1..--s3`) sävyeroilla, 34 px otsikot, tabulaariset numerot, `prefers-reduced-motion` kunnioitetaan.
- Nimi **Pump Club** (v0.5.0, ent. Treeni). Oma retrohenkinen merkki (tanko + PUMP/CLUB). Älä kopioi Arnold's Pump Clubin logoa tai kuvia (tavaramerkki, repo julkinen).
- Väriteema retro salijulisteesta: punainen `--brand-red #e84a3b`, kerma `--brand-cream #f6f1e5`, musta `--brand-ink`. Korostus `--accent` (tumma #e84a3b, vaalea #d8392b, teksti valkoinen `--accent-ink`), tekstinä `--accent-text`, kaavioissa `--chart`. Tumma teema lämmin musta, vaalea teema kermapohja.
- Onnistuminen ja hyvä muutos `--good` / `--good-soft` (vihreä): "✓ Tehty", täydet viikot, Tallennettu. Huono muutos `--warn` (oranssi). Punaista ei käytetä onnistumisen tai "hyvän" merkkinä. Täydellinen treeni `--gold`.
- Latausnäyttö `#splash` (index.html) poistetaan `hideSplash()`-funktiolla ensimmäisen näkymän jälkeen (vähintään 0,7 s, varmistus 8 s). Kuvakkeet `icon-*.png` piirretty HTML:stä Inter Black -fontilla (OFL).

## Toteutettu ideoista
- v0.6.0: kaikkien aikojen paras sarja + "Uusi ennätys" -merkintä treeninäkymässä (arvioitu maksimi, Epley).

- v0.8.0: automaattinen varmuuskopion lähetys omalle palvelimelle.
- v0.9.0: Terveys-osio (uni, palautuminen, liikunta, laboratoriotulokset).
- v0.10.0: Terveys-osion huomiot, viitearvotagit ja i-painikkeen lisätiedot.
- v0.11.0: kaavion ajanjaksot 1 vk–kaikki ja muistutus automaattisen varmuuskopion mukaan.
- v0.11.1: ei vertailukelpoinen -merkintä sarjalle.
- v0.12.0: treenin tasot (perus/plus), kestävyystreenit ja ohjelman vaihto.
- v0.13.0: nousu, nopeus ja "Sama kuin viimeksi" kestävyystreeneihin.
- v0.14.0: kestävyystreenin erittely laitteittain (esim. kuntopyörä + matto).
- v0.15.0: Garmin-haku 2 h treenin aloituksesta ja napista.
- v0.16.0: kellon syke, kesto ja kalorit treenin yhteenvedossa ja kellon minuutit kestävyystreeniin.

## Ideoita, ei päätetty
RIR/RPE per sarja, levylaskin, fiilismerkintä (uni/energia 1–5), jaksoyhteenveto, CSV-tuonti, .xlsx-vienti, liikekohtaiset kehityskäyrät. Kysy Otolta ennen toteutusta.
