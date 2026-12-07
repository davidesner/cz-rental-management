# AI-first správa nájemních nemovitostí

*English version: [`README.md`](./README.md)*

**Platforma pro správu nájmů, navržená primárně pro AI agenty.** Minimální UI, bohaté MCP + Skills. Agenti odvedou práci — to, co dříve zabralo den, trvá teď minuty.

## Filozofie

Roční vyúčtování pronájmu tradičně zabere hodiny, někdy klidně celý den na jednu nemovitost: dohledat faktury v mailu, najít aktuální evidenční list, srovnat faktury za elektřinu proti měsíčním zálohám, spočítat solar credit a FO odečet, sepsat dodatek pro nové nájemné, poslat shrnutí nájemníkovi. Repetitivní, náchylné k chybám, ruční.

Tenhle projekt staví na jednoduchém předpokladu: **ve světě schopných AI agentů nikdo nechce proklikávat UI a vyplňovat hodnoty do nějakého proprietárního formuláře.** Tak po něm to nechceme. Webová aplikace je záměrně minimální — drží jen business logiku a datovou strukturu, plus tenké UI na review a opravy. Skutečná hodnota leží jinde:

- **Čisté REST API + MCP server** (a plánované CLI), které vystavují každou entitu (nemovitosti, smlouvy, platby, vyúčtování nákladů, reconciliations, nájemníky, …) se silně typovanými, idempotentními zápisy — design primárně pro agenty, sekundárně pro lidi.
- **Agent plugin** pro Claude a ChatGPT, který spojuje MCP konektor se skilly, které naučí agenta *jak* roční vyúčtování provést: přečíst zdrojové dokumenty v jakékoliv formě, kterou user zrovna má (PDF, DOCX, obrázek, CSV, bankovní export, tělo emailu) → parsovat → spočítat doménově specifické úpravy → zapsat výsledek do platformy → vyrobit hezké PDF pro nájemníka.
- **Per-property learning loop**: poprvé když agent zpracuje dokumenty z nové nemovitosti, napíše si vlastní parsery a kalkulátory a uloží regression fixtury. Příště je znovu použije. Hodnota skillu narůstá s každým použitím.

Co dělá uživatel: ukáže agentovi zdrojové dokumenty — bankovní výpis, SVJ evidenční list, smlouvu, fakturu za elektřinu — a před zápisem výsledek potvrdí. Hotovo za minuty místo hodin.

### Kam to směřuje

To, že MCP server (CLI TBD) je pouhé agentické rozhraní, znamená, že funguje s jakýmkoliv klientem, který mluví protokolem (Claude Code, Claude Desktop, Cursor, …). Agent plugin je jeden workflow nahoře, ne jediný možný. V kombinaci s dalšími MCP servery (email, file, parser bankovních exportů) a Skilly se dostaneš ke scénářům jako:

- Always-on agent, který sleduje schránku majitele, registruje příchozí PDF evidenčních listů jako cost statementy a označuje pozdní platby. Žádná custom aplikace — jen propojené MCP servery a system prompt.
- Měsíční bankovní export → přiřazený proti smlouvám → pozdní platby vyskočí v UI.
- Změna nájemného → dodatek vyrendrovaný do PDF z nových podmínek a šablony předchozího dodatku.
- Konec roku → reconciliation PDF vygenerované a odeslané.

Doménová logika a MCP rozhraní zůstávají stejné, ať nahoře běží jakýkoliv agent.

---

## Funkce

Postavené na reálné zašmodrchanosti českého rezidenčního nájmu — ne na učebnicovém zobecnění.

### Smlouvy se vyvíjejí v čase

Nájemní smlouva není jeden snapshot. Roste nájemné, mění se den splatnosti, upravuje se záloha na služby, přidává/odebírá se médium. Model je SCD2 — každá změna v `contract_terms`, `contract_utility` nebo `property_service_tariff` otevírá nový řádek s `validFrom` a uzavírá ten předchozí. Minulé reconciliace pořád vidí původní podmínky; nové vidí aktuální. Dodatky jsou first-class data, ne textové poznámky.

### Každý druh nákladu může mít vlastní zúčtovací cyklus

Roční vyúčtování služeb běží na kalendářní rok. Elektřina od PRE chodí na cyklus 15. února – 14. února. Voda chodí měsíčně. Plyn kvartálně. Reconciliace odvozuje samostatný `matchPeriod` per kind z toho, jaké statementy pokrývají reconciliation periodu, a iterace přes měsíce pokrývá jejich union — takže reconciliace Jan–Dec správně započte zálohu za elektřinu zaplacenou v únoru následujícího roku proti statementu Feb–Feb.

Když se dva roční cykly potkají na hraničním měsíci (např. statement 15. 2. – 14. 2. následovaný dalším 15. 2. – 14. 2. na další rok), `matchPeriod` druhého statementu se automaticky posune o měsíc dopředu, aby ten únor nebyl započítán dvakrát napříč reconciliations.

### Validace pokrytí

Pokud mají dva po sobě jdoucí statementy stejného druhu mezeru (jeden pokrývá Jan–Mar, další navazuje až v Květnu), reconciliace zobrazí varování s přesným seznamem dnů, které nejsou pokryté žádným statementem. Platby v té mezeře se nepřiřadí proti ničemu — buď ti chybí statement, nebo je to záměr a varování je jen kontextová informace.

### Srážky z nájmu

Občas nájemník zaplatí něco, co mělo jít za majitelem (např. jednorázová oprava, kterou nájemník zaplatil ze svého). Dohodnou se, že se ta částka srazí z konkrétního měsíčního nájmu. Platforma to modeluje jako `rent_reduction` řádek navázaný na ten měsíc — očekávaný nájem pro daný měsíc se stane `max(0, baseRent − srážka)`, a alokace platby respektuje tu sníženou hranici, aniž by kontaminovala ostatní měsíce nebo předstírala, že nájemník zaplatil méně než ve skutečnosti.

### Úpravy cost statementu

Každý cost statement nese podepsaný `adjustmentAmount` s textovou poznámkou. Use case: majitel má fotovoltaiku, kterou ještě splácí, takže si bere kredit za kWh spotřebované nájemníkem (zálohy na elektřinu se srovnávají proti reálnému nákladu mínus solar credit). Úprava sedí v audit trailu vedle původního `totalAmount`, takže nájemník přesně vidí, proč se jeho účet liší od holé faktury.

### Evidenční list s odečtem (FO odečet)

SVJ evidenční list uvádí celkovou měsíční zálohu a v ní část, která patří majiteli ("deductible" — typický případ: FO odečet, částka podobná odpisům, kterou si majitel uplatňuje proti dani z příjmu). Skutečný závazek nájemníka na služby je `totalSvjAdvance − deductibleAmount`. Historie tarifu je temporální — když SVJ zvedne zálohu uprostřed roku, obě složky se můžou změnit nezávisle.

### Odkazy na zdrojové dokumenty

Cost statementy, tarify a dodatky smluv můžou nést volitelný `documentRef` — URL nebo cesta k souboru. UI URL rendruje jako klikatelný odkaz (vytáhne hostname), takže z čísla v breakdownu reconciliace skočíš rovnou na zdrojové PDF v Drive, Dropboxu nebo kde dokument bydlí. Agenti zapisující data přes MCP cestu k dokumentu ukládají automaticky.

### Platební podmínky na smlouvě, ne na platformě

Některé nájemní smlouvy říkají "nájemné splatné do 5. dne aktuálního měsíce", jiné "nájemné za červenec se platí do 25. června" (předem). Obojí je běžné. Každá smlouva nese vlastní `paymentDueDay` + `paymentAppliesTo` (`current`/`next`) v temporálních termech, takže reconciliace ví, kdy je platba pozdě a do jakého měsíce přirozeně patří. Dodatky to můžou změnit i v průběhu smlouvy; platby provedené pod starým pravidlem si pro svůj naturalMonth zachovají starý offset.

### Reconciliace se přepočítává při každém zobrazení

Persistovaný reconciliation řádek ukládá jen finální čísla per kind. Breakdown (měsíce, platby, alokace, cost statementy) se na každém GETu znovu staví ze současných dat. Pokud se něco pod tím změní — nová platba, upravený cost statement, dodatečně přidaná srážka — UI označí persistovaný total jako stale vedle čerstvě spočítaného. Žádný tichý drift mezi tím, co je uložené, a tím, co data teď znamenají.

---

## Monorepo

| Komponenta | Kde běží | Účel |
|---|---|---|
| **Webová aplikace** (frontend + REST API) | Vercel | Source of truth — vlastní DB, auth, REST endpointy. UI je na review a opravy edge case'ů, ne na bulk zadávání dat. |
| **Remote MCP server** | Vercel, stejný deployment (`/mcp`) | Streamable HTTP + OAuth 2.1. Claude, ChatGPT nebo Claude Code se připojí jen URL a přihlášením; jeden tool per resource, běží jako přihlášený uživatel. |
| **Stdio MCP server** (legacy) | Lokálně u uživatele (`npx`) | Tytéž tooly jako npm balíček, tenký klient nad REST API s per-user API tokenem. |
| **Agent plugin** ([`cz-rental-management-plugins`](https://github.com/davidesner/cz-rental-management-plugins)) | Instalovatelný v Claude (Code, Cowork, claude.ai) i ChatGPT / Codex | Remote MCP konektor plus skilly, které naučí agenta roční vyúčtování a smlouvy. Sám se rozšiřuje per-property znalostmi. |

---

## Tech stack

**Backend:** TypeScript · Hono · Drizzle ORM (postgres-js) · better-auth · Zod · PostgreSQL (lokální Docker / Neon prod)
**Frontend:** React 19 · Vite · TailwindCSS · shadcn/ui · TanStack Query
**Testing:** Vitest · Playwright
**MCP:** @modelcontextprotocol/server (remote, streamable HTTP) · better-auth OAuth provider · fastmcp (legacy stdio)
**Dokumenty (v pluginu):** Typst (moderní alternativa k LaTeXu) · pandoc · reportlab (Python, PDF)

---

## Quick start

```bash
# 1. Lokální Postgres
docker run -d --name rental-pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16
docker exec rental-pg createdb -U postgres rental_dev

# 2. Install + env + migrace
pnpm install
cp .env.example .env   # pokud potřeba, uprav DATABASE_URL
pnpm db:migrate

# 3. Dev server
pnpm dev               # API na :3000, Vite na :5173
```

```bash
# Testy — každý test si vyrobí vlastní disposable databázi, takže potřebuje
# admin Postgres URL, ne databázi aplikace.
TEST_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/postgres" pnpm test
```

Deploy na Vercel + Neon: viz [`DEPLOY.md`](./DEPLOY.md).
Orientace v repu pro contributory / AI agenty: viz [`CLAUDE.md`](./CLAUDE.md).

## CI

`.github/workflows/ci.yml` běží na každý push a každý pull request. Tři joby, všechny
musí projít, než jde PR mergnout do `main`:

| Job | Příkaz | Co pokrývá |
|---|---|---|
| `test` | `pnpm test` | Celá vitest suite proti Postgres 16 service containeru |
| `typecheck` | `pnpm build` | `tsc --noEmit` nad `core/`, `server/`, `tests/`, `mcp/`, `scripts/`, `src/` |
| `build` | `vite build` | Production bundle frontendu |

`main` je protected: žádné direct pushe, PR povinný, branch musí být up to date s `main`.

---

## Architektura

### High level

```
                    ┌──────────────────────────┐
                    │   Uživatel (browser/CLI) │
                    └────┬──────────────┬──────┘
                         │              │
                  browser│              │stdio
                         │              │
                    ┌────▼──────┐  ┌────▼─────────┐
                    │  Vite SPA │  │  MCP server  │
                    │  (React)  │  │  (fastmcp)   │
                    └────┬──────┘  └────┬─────────┘
                         │              │
                         │ /api         │ HTTPS + token
                         │              │
                    ┌────▼──────────────▼─────────┐
                    │  Hono REST API (Vercel fn)  │
                    │  • auth (better-auth)       │
                    │  • routes → core/services/  │
                    └────┬────────────────────────┘
                         │
                    ┌────▼────────┐
                    │  PostgreSQL │
                    │  (Neon)     │
                    └─────────────┘
```

### Struktura kódu

```
api/                  → Vercel serverless entry (Hono adapter, produkce)
server/               → Lokální Node.js entry (long-running, jen dev)
  app.ts              → buildApp(deps) — skládá routes + middleware
  routes/             → REST endpointy (jeden soubor per resource)
  middleware/         → Auth context (session + API token)
core/                 → Čistá doménová logika, framework-free
  db/                 → Drizzle schema, klient, migration runner
  services/           → Business logika per resource
  lib/                → Pure helpers (allocation, payment-matching, temporal)
  auth/               → better-auth setup
src/                  → React frontend (Vite)
mcp/                  → Definice MCP toolů + samostatný stdio server (npm balíček)
  tools/              → Jeden soubor per resource vystavující MCP tooly
tests/                → Vitest integration + service testy (fresh DB per test)
drizzle/              → Generované SQL migrace
```

`core/` je srdce — každý route handler a MCP tool je tenká slupka volající `core/services/*.ts`. Stejná business logika pohání HTTP i MCP. UI (`src/`) mluví jen s `/api`.

### Doménová pravidla (zkrácený přehled)

- **Peníze v haléřích** (integer CZK × 100), nikdy float.
- **Multi-tenant přes `orgId`** na každém řádku; services filtrování vynucují.
- **SCD2 temporal pattern** pro terms / utilities / tarify (`validFrom`, `validTo`).
- **Rent-first alokace** plateb (nájem → služby → utility).
- **FIFO matching plateb přes `naturalMonth`** — jedna platba se nikdy nedělí napříč měsíci.
- **`matchPeriod` per kind** v reconciliaci, s **auto-shift** proti double-countu hraničních měsíců napříč roky.

Detailní vysvětlení v [`CLAUDE.md`](./CLAUDE.md) a `core/services/reconciliation.ts`.

---

## Agent plugin: architektura skillů

Plugin žije ve vlastním repozitáři [`davidesner/cz-rental-management-plugins`](https://github.com/davidesner/cz-rental-management-plugins) (`plugins/rental-management/`) a obsahuje tři skilly. To, co se naučí a vyrobí, žije v pracovní složce uživatele, vedle dokumentů, kterých se to týká.

```mermaid
flowchart TB
    M[Plugin marketplace<br/>nebo local --plugin-dir] -->|instalace| P

    subgraph P["plugins/rental-management/"]
        direction LR
        SK1[skills/rocni-vyuctovani/<br/>SKILL.md + scripts/]
        SK2[skills/smlouvy/<br/>SKILL.md + templates/]
        SK3[skills/init/<br/>SKILL.md]
    end

    P --> AGENT{{Claude nebo ChatGPT session<br/>agent invokuje skill}}

    AGENT -->|init: založí kostru| AG
    AGENT -->|resolvuje nemovitost| AG
    AGENT -->|"learning mode:<br/>zapisuje metodiku"| UD
    AGENT -->|čte dokumenty| DOC
    AGENT -->|ukládá naučené šablony| SM

    subgraph WS["&lt;pracovní složka&gt;/"]
        direction LR
        AG[AGENTS.md<br/>název → složka]
        UD["&lt;nemovitost&gt;/_agent/<br/>metodika, parsery,<br/>fixtures, pdf-&lt;rok&gt;.json"]
        DOC["&lt;nemovitost&gt;/<br/>svj/ energie/ banka/<br/>najem/ vyuctovani/"]
        SM[_agent/smlouvy/<br/>naučené šablony]
    end
```

### Jak se resolvuje nemovitost

Skill čte `AGENTS.md` v kořeni pracovní složky, který mapuje název nemovitosti → složka. Default konvence je, že se složka jmenuje jako slug nemovitosti; kde se to liší, platí mapping — takže si existující archiv nechá vlastní pojmenování.

### Jak znalost přirůstá

Při prvním zpracování dokumentů pro novou nemovitost vstoupí skill do **learning mode**: ptá se na strukturu dokumentu, píše parsery jako Python skripty a ukládá regression fixtury — všechno do `<nemovitost>/_agent/`, vedle dokumentů. Další vyúčtování je použijí automaticky.

```
<pracovní složka>/
├── AGENTS.md                      ← konvence + mapping název → složka
├── README.md                      ← lidský rozcestník
├── _agent/smlouvy/                ← naučené Typst šablony + INDEX.md
└── <nemovitost>/
    ├── _agent/                    ← roste, jak se Claude učí
    │   ├── README.md              ← metodika pro tuhle nemovitost
    │   ├── electricity_parser.py  ← pokud potřeba parsovat PDF
    │   ├── pdf-<rok>.json         ← data pro PDF nájemci
    │   └── fixtures/              ← regression test data
    ├── svj/  energie/  banka/     ← vstupy
    ├── najem/<rok>-<najemce>/     ← smlouvy + dodatky
    └── vyuctovani/<rok>/          ← výstup nájemci
```

Per-property data jsou osobní a někdy citlivá a zůstávají ve složce uživatele — mimo tenhle repozitář i jeho git historii.

### Generování PDF

Generátor bere data nemovitosti jako JSON a vyrobí PDF pro nájemce:

```bash
python3 <plugin>/skills/rocni-vyuctovani/scripts/generate_reconciliation_pdf.py \
    --data <nemovitost>/_agent/pdf-<rok>.json \
    --out  <nemovitost>/vyuctovani/<rok>/
```

Schema datového souboru je zdokumentované v `scripts/example-pdf-data.json`.

### Skilly

- **`rocni-vyuctovani`** — roční vyúčtování pronájmu (načíst dokumenty → parse → compute → reconcile přes MCP → vyrobit PDF pro nájemníka).
- **`smlouvy`** — Typst-based generování smluv a dodatků. Dva módy: *learn template* z existujícího DOCX/PDF, *render document* z uložené šablony + dat z MCP.
- **`init`** — založí novou pracovní složku, nebo přerovná existující hromadu dokumentů do struktury výše.

---


## Agent plugin (Claude + ChatGPT)

Plugin spojuje MCP konektor se skilly. Žije v [`davidesner/cz-rental-management-plugins`](https://github.com/davidesner/cz-rental-management-plugins) a tamten repozitář je marketplace pro oba klienty:

- **Claude (Cowork, claude.ai, Desktop):** Customize → Plugins → Add marketplace → `davidesner/cz-rental-management-plugins`, nainstaluj `rental-management` a v záložce Connectors pluginu připoj konektor
- **Claude Code (jen lokálně):** `/plugin install rental-management --marketplace davidesner/cz-rental-management-plugins`
- **ChatGPT desktop / Codex:** `codex plugin marketplace add davidesner/cz-rental-management-plugins`, pak nainstaluj `rental-management@rental-management`
- **Upload** (claude.ai, ChatGPT): zipy z `./scripts/build-plugin.sh [https://<tvoje-app>]` v tamtom repozitáři

Tenhle repozitář si oba marketplace soubory nechává a odkazují do repa pluginu (zdroj `git-subdir`), takže instalace z `davidesner/cz-rental-management` dál dostávají updaty. Při prvním použití si konektor vyžádá přihlášení do aplikace (OAuth). Detaily: [README pluginu](https://github.com/davidesner/cz-rental-management-plugins/blob/main/plugins/rental-management/README.md).

## MCP server

Aplikace je **remote MCP server**: `https://<tvoje-app>/mcp`, servírovaný ze stejného Vercel deploymentu. Agenti se autentizují přes OAuth 2.1 (dynamická registrace klienta, PKCE, souhlasová obrazovka), takže žádný token ke kopírování.

- **Claude** (claude.ai / Desktop / mobil): Settings → Connectors → Add custom connector → `https://<tvoje-app>/mcp`.
- **Claude Code:** `claude mcp add --transport http rental-management https://<tvoje-app>/mcp`, pak `/mcp` a přihlášení.
- **ChatGPT:** konektor v developer módu, OAuth s dynamickou registrací klienta.

Tooly jsou tytéž definice jako ve stdio balíčku (`mcp/tools/`): jeden tool per REST resource (`properties_list`, `contracts_get`, `payments_record_batch`, …). Na `/mcp` volají REST API in-process jako přihlášený uživatel, takže org scoping a oprávnění jsou stejné jako v UI. Nastavení, odpojení agentů a smoke check: [`DEPLOY.md`](./DEPLOY.md#remote-mcp-claude-chatgpt-claude-code).

**Stdio balíček** [`@esnerda/cz-rental-management-mcp`](https://www.npmjs.com/package/@esnerda/cz-rental-management-mcp) dál funguje pro klienty bez podpory remote MCP. Spouští se přes `npx` a autentizuje API tokenem:

```jsonc
// .mcp.json
{
  "mcpServers": {
    "rental-management": {
      "command": "npx",
      "args": ["-y", "@esnerda/cz-rental-management-mcp@latest"],
      "env": {
        "RENTAL_API_URL": "https://your-app.vercel.app",
        "RENTAL_API_TOKEN": "<z /settings/api-tokens>"
      }
    }
  }
}
```

Zdroj je v [`mcp/`](./mcp) (tooly + stdio entrypoint) a [`server/mcp/`](./server/mcp) (remote endpoint). Pro lokální vývoj backendu `pnpm mcp` pustí stdio server ze zdrojáků přes `tsx`; remote endpoint je součástí `pnpm dev` na `http://localhost:5173/mcp`.

---


## Dokumentace

- [`CLAUDE.md`](./CLAUDE.md) — orientace pro AI agenty a contributory
- [`DEPLOY.md`](./DEPLOY.md) — Vercel + Neon deployment checklist
- [CHANGELOG pluginu](https://github.com/davidesner/cz-rental-management-plugins/blob/main/plugins/rental-management/CHANGELOG.md) — release notes pluginu
- [`rocni-vyuctovani/SKILL.md`](https://github.com/davidesner/cz-rental-management-plugins/blob/main/plugins/rental-management/skills/rocni-vyuctovani/SKILL.md) — skill ročního vyúčtování
- [`smlouvy/SKILL.md`](https://github.com/davidesner/cz-rental-management-plugins/blob/main/plugins/rental-management/skills/smlouvy/SKILL.md) — skill pro smlouvy
- [`init/SKILL.md`](https://github.com/davidesner/cz-rental-management-plugins/blob/main/plugins/rental-management/skills/init/SKILL.md) — skill pro založení pracovní složky

---

## License

Private / personal use.
