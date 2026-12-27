# Zadání: monitoring běhů workflow

## Cíl

Rozšiř existující administraci workflow o monitoring historie a detailu workflow runů. Uživatel musí být schopen zjistit:

- kdy se workflow naposledy vyhodnotila,
- zda podmínky byly splněné, nesplněné nebo neznámé,
- zda vznikla akce/task,
- proč akce nevznikla,
- jaké hodnoty a vzorky vedly k výsledku,
- zda běh skončil chybou a jakou.

V této fázi neřeš ruční spouštění workflow, změnu definice ani aktivaci/deaktivaci. Pouze zobraz existující data a dovoluj jejich obnovování/filtraci.

## Backend API

### Seznam workflow

```http
GET /api/workflows
```

Použij ho pro výběr workflow a zobrazení:

- `id`
- `name`
- `description`
- `enabled`
- `intervalseconds`
- `timezone`
- `next_run_at`
- `updated_at`

Pozor: backend aktuálně serializuje entity názvy převážně ve snake_case. UI musí použít přesný skutečný tvar odpovědi a případně ho v API vrstvě mapovat na interní camelCase typy.

### Historie runů

```http
GET /api/workflows/{workflowId}/runs?take=50
```

- `take` je omezeno backendem na rozsah 1–5000,
- výsledky jsou řazeny od nejnovějšího,
- `404` znamená neexistující workflow.

Očekávaný typ raw odpovědi:

```ts
type WorkflowRun = {
  id: number;
  workflowid: number;
  started_at: string;
  finished_at?: string | null;
  status: 'RUNNING' | 'EVALUATED' | 'NO_ACTION' | 'ACTION_CREATED' | 'FAILED';
  condition_result?: boolean | null;
  snapshot_json?: string | null;
  error_message?: string | null;
  created_task_id?: number | null;
};
```

`snapshot_json` je JSON řetězec, ne objekt. Parsuj ho defensivně; poškozený snapshot nesmí rozbít stránku.

Očekávaný tvar snapshotu po parsování:

```ts
type WorkflowRunSnapshot = {
  Result: boolean | null;
  Conditions: Array<{
	Key: string;
	Type: string;
	Result: boolean | null;
	Reason?: string | null;
	Value?: number | null;
	PreviousValue?: number | null;
	SampleId?: number | null;
	SampleTimestampUtc?: string | null;
	State?: Record<string, unknown> | null;
  }>;
  EvaluatedAtUtc: string;
  WouldCreateAction: boolean;
};
```

Pro budoucí kompatibilitu toleruj i camelCase vlastnosti snapshotu (`result`, `conditions`, `evaluatedAtUtc`, `wouldCreateAction`) a normalizuj je v API vrstvě.

### Aktuální stav workflow

```http
GET /api/workflows/{workflowId}/state
```

Očekávaný raw typ:

```ts
type WorkflowState = {
  workflowid: number;
  node_key: string;
  last_result?: boolean | null;
  condition_since?: string | null;
  last_action_at?: string | null;
  last_sample_id?: number | null;
  last_sample_value?: number | null;
  last_sample_at?: string | null;
  state_json?: string | null;
  updated_at: string;
};
```

`node_key = "__workflow"` představuje agregovaný stav celé workflow, ostatní záznamy patří jednotlivým podmínkám.

### Detail tasku

Pokud run má `created_task_id`, umožni odkaz/detail tasku. Použij stávající task endpointy projektu; nepřidávej nový backend endpoint. Pokud odpověď tasku není dostupná, zobraz alespoň ID a neblokuj zobrazení runu.

## UI obrazovky

### 1. Stránka Monitoring workflow

Přidej položku v navigaci **Workflow / Monitoring běhů**.

Horní část:

- výběr workflow,
- stav workflow Aktivní/Vypnuto,
- interval a časové pásmo,
- tlačítko **Obnovit**,
- přepínač automatického obnovení,
- volba počtu runů: 25 / 50 / 100 / 200,
- čas posledního úspěšného načtení.

Volitelný automatický refresh spouštěj každých 10–30 sekund. Při každém načtení nezobrazuj celý skeleton; zachovej již načtená data a indikuj pouze refresh.

### 2. Přehled posledního běhu

Nad tabulkou zobraz kartu posledního runu:

- čas začátku a dokončení,
- trvání,
- status,
- celkový výsledek SPLNĚNO / NESPLNĚNO / NEZNÁMÉ,
- zda byla povolena akce (`WouldCreateAction`),
- ID vytvořeného tasku, pokud existuje,
- stručná chyba u `FAILED`.

Pokud status `RUNNING` nemá `finished_at`, trvání aktualizuj jako „Probíhá {n} s“ a vizuálně ho odliš od dokončených runů.

### 3. Tabulka historie runů

Zobraz sloupce:

1. Čas
2. Stav
3. Výsledek podmínek
4. Akce
5. Task
6. Trvání
7. Poznámka

Význam stavu:

| Status | Vizuální význam |
|---|---|
| `RUNNING` | probíhá |
| `EVALUATED` | vyhodnoceno, bez akce |
| `NO_ACTION` | podmínka je splněna, ale trigger/cooldown/transition akci nepovolil |
| `ACTION_CREATED` | byla vytvořena akce/task |
| `FAILED` | běh skončil chybou |

Doplň klientskou filtraci podle:

- statusu,
- výsledku podmínek,
- pouze runy s vytvořenou akcí,
- časového rozsahu dostupného v aktuálně načteném seznamu.

Pokud bude filtrace vyžadovat záznamy mimo `take`, žádej větší `take`; nevymýšlej client-side stránkování, které předstírá úplnou historii.

### 4. Detail runu

Kliknutí na řádek otevře side panel nebo modal. Detail musí obsahovat:

- run metadata,
- workflow ID a název,
- status a error_message,
- celkový výsledek,
- `WouldCreateAction`,
- tabulku jednotlivých podmínek,
- vytvořený task, pokud existuje,
- raw snapshot jako skládací diagnostickou sekci.

Pro každou podmínku zobraz:

- key,
- type,
- výsledek SPLNĚNO / NESPLNĚNO / NEZNÁMÉ,
- reason,
- hodnotu a předchozí hodnotu,
- sample ID a čas vzorku,
- rozbalitelný state objekt.

### 5. Aktuální stav podmínek

Na stránce přidej sekci **Aktuální stav** ze `/state`:

- odděleně zobraz stav `__workflow`,
- potom stav jednotlivých podmínek,
- zobraz `last_result`, `condition_since`, `last_action_at`, poslední sample,
- čas poslední aktualizace.

Aktuální stav vždy označ jako „stav při načtení“, ne jako historický výsledek konkrétního runu. K runu a aktuálnímu stavu používej samostatné štítky.

## Pravidla pro výsledky a akce

- `condition_result: true` a `status: NO_ACTION` nejsou chyba; trigger/cooldown může akci správně potlačit.
- `condition_result: null` znamená `NEZNÁMÉ`, nikoli `false` ani technická chyba.
- `status: FAILED` musí mít nejvyšší prioritu vizuální severity; použij `error_message`.
- `ACTION_CREATED` bez `created_task_id` je datová nekonzistence a musí být viditelně označena jako varování. Nezaměňuj ho za potvrzené vytvoření tasku.
- `ACTION_CREATED` s `created_task_id` nesmí zobrazovat status úspěšně, pokud task endpoint vrací 404; zobraz varování, že vazba ukazuje na nedostupný task.
- Při neplatném `snapshot_json` zobraz metadata runu a varování; detail podmínek nebude dostupný.
- Časy zobrazuj v lokální zóně uživatele a v detailu uveď i UTC hodnotu nebo tooltip.

## Chování při chybách

- `401`/`403`: zobraz stav „Nemáte oprávnění zobrazit monitoring workflow“ a nenabízej refresh jako řešení.
- `404`: workflow již neexistuje; zobraz prázdný stav a nabídni návrat na seznam workflow.
- `500`/síťová chyba: zachovej naposledy načtená data, zobraz non-blocking chybu a tlačítko Zkusit znovu.
- Chyba načtení `/state` nesmí zablokovat historii `/runs` a naopak.
- Automatický refresh se při `401`/`403` zastaví.
- Zruš předchozí požadavky při změně vybraného workflow, aby starší odpověď nepřepsala novější výběr.

## Přístupnost

- Stav nesmí být rozlišován pouze barvou; používej text + ikonu/štítek.
- Modal/side panel musí správně pracovat s fokusem a Escape.
- Tabulka musí být čitelná s klávesnicí; řádek otevírající detail musí být fokusovatelný.
- Tooltipy s časem nebo chybou musí mít také textově dostupnou alternativu.
- Dlouhé commandy, error_message a JSON musí správně zalamovat nebo používat horizontální scroll.

## Technické požadavky

- Použij existující HTTP klient, auth, error handling, komponenty a designový systém.
- Přidej typy a normalizační funkce; nepoužívej `any` bez odůvodnění.
- Odděl parsování `snapshot_json` a mapování raw API typů do čistých testovatelných funkcí.
- Odděl data fetching, filtry a prezentační komponenty.
- Zachovej data při background refresheu.
- Načti runy a state paralelně.
- Deduplicuj překrývající se requesty.
- Neprováděj žádný zápis do API ani nové spuštění workflow z monitorovací stránky.

## Testovací scénáře

1. Načtení seznamu runů a zobrazení posledního runu.
2. `ACTION_CREATED` s `created_task_id` zobrazí odkaz na task.
3. `ACTION_CREATED` bez `created_task_id` zobrazí datové varování.
4. `NO_ACTION` s `condition_result=true` se zobrazí jako platný výsledek, ne chyba.
5. `condition_result=null` se zobrazí jako NEZNÁMÉ.
6. `FAILED` zobrazí status i `error_message`.
7. Neplatný `snapshot_json` neshrabe stránku.
8. `RUNNING` zobrazuje běžící stav bez `finished_at`.
9. Čas je správně převeden z UTC do lokálního času a detail ukazuje i UTC.
10. Refresh zachová stará data při síťové chybě.
11. Změna workflow během probíhajícího requestu neaplikuje starší odpověď.
12. `/state` selže, ale `/runs` se stále zobrazí.
13. Automatické obnovování se zastaví po 401/403.
14. Raw snapshot lze otevřít a zkopírovat bez zpřístupnění nebezpečných DOM HTML-injekcí.

## Akceptační kritéria

- Monitor zobrazí historii runů, stav podmínek, výsledky a případné tasky zřetelně a bezpečně.
- Uživatel rozliší splněno/nesplněno/neznámo, akci vytvořenou/nevytvořenou a chybu.
- Nekonzistentní data `ACTION_CREATED` bez tasku jsou viditelně označena.
- Neplatný nebo chybějící snapshot nezpůsobí white-screen.
- Background refresh a filtrace nepřepisují data z jiného workflow.
- Monitorovací obrazovka neobsahuje žádné mutační/spouštěcí akce.
- Jsou doplněny testy normalizace snapshotu, klíčových stavů a chybového chování odpovídající testovacímu frameworku aplikace.

## Mimo rozsah

- Ruční spuštění workflow.
- Editor definice workflow.
- Aktivace nebo deaktivace workflow z této obrazovky.
- Změna backend statusů nebo API smlouvy.
- Persistování alertů nebo notifikací pro neúspěšné runy.
- Dlouhodobá archivace nebo paginace historie na serveru.