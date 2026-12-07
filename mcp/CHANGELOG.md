# Changelog

Verzování dle [semver](https://semver.org/):
- **patch** (`0.2.x`): oprava chování existujícího nástroje, oprava textu
- **minor** (`0.x.0`): nový nástroj nebo nové pole u existujícího, zpětně kompatibilní
- **major** (`x.0.0`): breaking change v signatuře nástroje nebo v tom, co vrací

Bump verze v `mcp/package.json` je zároveň spouštěč releasu — po mergi do `main`
publikuje job `release-mcp` v `.github/workflows/ci.yml` balíček na npm. Verze
v konstruktoru `FastMCP` v `mcp/index.ts` musí sedět, jinak CI failne.

## Unreleased

### Added

- `property_tariffs_update` opraví existující řádek evidenčního listu na místě:
  částky, poznámku k odečtu, `documentRef` nebo poznámku. `validFrom` a `validTo`
  se nemění, nový předpis SVJ je nový řádek přes `property_tariffs_add`.

### Changed

- Popisy pole `documentRef` doporučují odkaz na Google Drive místo lokální cesty.

## 0.4.0 — 2026-10-30

### Added

- `contracts_create` a `contracts_update` berou `autoRenew` a `renewalMonths`
  pro smlouvy s automatickým prodloužením (prolongací) za stejných podmínek.
  `endDate` zůstává původní konec doby určité; `contracts_get` a
  `contracts_list` vrací navíc `effectiveEndDate` (konec právě běžícího období).
  Vypnutí `autoRenew` bez `endDate` ukončí smlouvu ke konci aktuálního období.

### Changed

- Tooly se registrují přes rozhraní `ToolSink` (`tools/sink.ts`) a jednu funkci
  `addAllTools` (`tools/index.ts`) místo přímo do `FastMCP`. Stejné definice teď
  servíruje i remote MCP endpoint aplikace (`/mcp`).
- README doporučuje remote MCP; tenhle balíček je fallback pro klienty bez něj.

### Removed

- `properties_create` a `properties_update` už nepřijímají pole `reconciliationSkill`
  a nástroje `properties_*` ho nevrací. Pole bylo relikt původního plánu a nic ho
  nepoužívalo; neznámé pole ve vstupu se tiše ignoruje, takže starší klienti nespadnou.

## 0.3.0 — 2026-09-04

### Added

- `contract_utilities_update` — oprava existujícího řádku média na místě (překlep
  v záloze, zastaralá poznámka). `kind` a `validFrom` zůstávají neměnné, protože
  určují pozici řádku v per-kind SCD2 řetězci; skutečná změna od data patří dál
  do `contract_utilities_add`. Do teď šel řádek média jen založit, takže stará
  poznámka se nedala přepsat — jen překrýt novým řádkem.

## 0.2.0 — 2026-08-29

První verze publikovaná na npm. `0.1.0` na registry nikdy nebyla — existovala jen
v repu, takže historie balíčku začíná tady.

### Added

- Nástroje pro bankovní integraci a transakce (`bank_integrations`, `bank_transactions`,
  `payment_rule`) — párování plateb z bankovních výpisů.
- `repository`, `homepage` a `bugs` v `package.json`. `repository` je podmínkou
  provenance attestations, které npm generuje při publikaci z CI přes OIDC.
- `publishConfig.access: public`, aby scoped balíček nespadl na pokusu o privátní
  publikaci.

### Fixed

- Odkaz na zdrojový kód v `README.md` mířil na neexistující repozitář.

## 0.1.0 — 2026-06-30

Nepublikováno. Vyčlenění MCP serveru z monorepa do samostatného balíčku se scopem
`@esnerda`: `bin`, `files`, build přes `tsc` do `dist/`. Nástroje pro nemovitosti,
nájemníky, smlouvy a jejich dodatky, tarify, srážky z nájmu, platby, vyúčtování
nákladů a roční rekonciliaci.
