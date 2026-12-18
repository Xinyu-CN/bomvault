# Lane B Task: Pure Algorithm Modules for BenchStock

You are the external engine for Lane B. Work only inside the current working directory (a git worktree of the BenchStock repository on branch `feat/algo`). `node_modules` is already linked. Run tools through `./node_modules/.bin/` (for example `./node_modules/.bin/vitest run tests/unit` and `./node_modules/.bin/tsc --noEmit`).

## 1. Read first

- `AGENTS.md`
- `src/types/contracts.ts` (frozen function signatures, input and output types, and semantics in comments)
- `src/types/domain.ts` (shared enums and DTO types)
- Existing stubs: `src/lib/parsers/index.ts`, `src/lib/matcher/index.ts`, `src/lib/analytics/index.ts`

## 2. File boundary (hard rule)

You may create or edit ONLY:

- `src/lib/parsers/**`
- `src/lib/matcher/**`
- `src/lib/analytics/**`
- `tests/unit/**`

You must NOT modify anything else, including `src/types/**`, `prisma/**`, `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts`, `src/server/**`, `src/app/**`, `AGENTS.md`. Do not install packages. Do not run `git commit`, `git add` or any git write command. Do not touch the `node_modules` link.

If you believe a contract type is wrong or insufficient, do NOT change it. Work within it and write the concern in your final report.

Allowed libraries: `papaparse`, `xlsx`, `zod` (already installed), Node built-ins are not needed. Code must be pure TypeScript (strict), deterministic, free of Prisma, Next.js, filesystem and network access.

Public entry points must remain: `src/lib/parsers/index.ts`, `src/lib/matcher/index.ts`, `src/lib/analytics/index.ts`, each exporting exactly the functions declared in `src/types/contracts.ts` (`ParsersContract`, `MatcherContract`, `AnalyticsContract`) with identical names and signatures. You may split the implementation into additional files in the same directories and re-export from `index.ts`. Import types with the `@/types/...` alias.

Copy and UI rules: no emoji anywhere in code, comments, test names or messages. Warning and error strings are short, factual English sentences.

## 3. Module requirements

### 3.1 `src/lib/parsers/**`

**normalizePassiveSpec(input, hintCategory?, hintFootprint?)**

Never throws. Returns `NormalizedPassiveParams`. Units: RES -> `OHM`, CAP -> `PF`, IND -> `NH`.

- Category: use `hintCategory` when given. Otherwise infer from text: units `Ω/ohm/R/k/M` -> RES, `F/uF/nF/pF` -> CAP, `H/uH/nH/mH` -> IND; if undetermined, category null and value null.
- Resistance: `10k`, `10K`, `10KΩ`, `10kohm`, `10 kΩ`, `4.7k`, `4K7`, `4R7`, `0R`, `0Ω`, `100R`, `1M`, `2M2`, `10mΩ` (milliohm), 3 and 4 digit SMD codes (`103` -> 10 kΩ, `1002` -> 10 kΩ, `4701` -> 4.7 kΩ, `R010` -> 0.01 Ω) when category is RES (by hint or by context), `E96`-style 4 digit codes need not be supported. Examples: `10k`->10000, `10KΩ`->10000, `4R7`->4.7, `4K7`->4700, `1002`->10000, `0.1uF` is not resistance.
- Capacitance: `0.1uF`, `0.1µF`, `0.1μF` (both micro sign variants), `100nF`, `22pF`, `1uF`, `10u`, `100n`, `4n7`, `4.7nF`, `2p2`, `104` (CAP hint -> 100000 PF), `103` (CAP hint -> 10000 PF). `0.1uF` and `100nF` both yield primaryValue 100000, unit PF.
- Inductance: `4.7uH`, `10uH`, `100nH`, `1mH`, `2R2` (IND hint -> 2.2 uH = 2200 NH), `4R7` (IND hint -> 4700 NH), `4u7`. `4.7uH` yields 4700 NH.
- Tolerance: `1%`, `±1%`, `+/-5%`, `0.5%`, `±10%`, `J`, `K`, `F` letter codes are optional (support `F`=1, `G`=2, `J`=5, `K`=10, `M`=20 only when the letter is a standalone token next to a CAP or RES value and unambiguous; it is acceptable to skip).
- Voltage: `16V`, `50V`, `6.3V`, `100V`, `25 V`. Ignore power ratings (`100mW`, `1/10W`, `0.1W`).
- Dielectric: `X7R`, `X5R`, `X6S`, `X7S`, `Y5V`, `Z5U`, `C0G`, `COG` (letter O), `NP0`, `NPO`. Report `NP0`, `NPO`, `COG` as `C0G`. Upper case.
- Footprint: take `hintFootprint` if present; otherwise detect `0201`, `0402`, `0603`, `0805`, `1206`, `1210`, `2512` etc. in text and normalize with `normalizeFootprint`.
- A package size such as `0603` or `0805` must never be mistaken for a 4-digit SMD resistor code: strip recognized footprint tokens before decoding codes, and only decode a bare number as SMD code when the text contains no other value token.

**normalizeFootprint(raw)**: `R0603`, `C0402`, `L0805`, `0603`, `0603 (1608 Metric)`, `SMD 0603`, `RES-0603`, `C_0402_1005Metric` -> `0603`/`0402`/`0805`. Other footprints (for example `UFQFPN-48`, `SOT-23`, `PH2.0`) are returned trimmed and unchanged except for collapsing internal whitespace. null, undefined or blank -> null.

**inferComponentCategory(text, designators?)**: Use designator prefix first (`R`->RES, `C`->CAP, `L`->IND, `D`/`LED`->DIODE, `U`/`IC`->IC, `J`/`P`/`CN`/`X` connectors -> CONN, `H`/`MH`/`SW`/`BT` -> MECH is acceptable, `Y`/`FB` -> OTHER or IND for ferrite bead `FB`), then text keywords in English and Chinese (`电阻`,`电容`,`电感`,`二极管`,`连接器`,`排针`,`芯片`, `resistor`, `capacitor`, `inductor`, `diode`, `connector`, `header`, `MCU`). Fallback OTHER.

**expandDesignators(raw)**: split on comma, semicolon, whitespace, Chinese comma `，`, `、`, newline. Expand ranges `R1-R4`, `R1~R4`, `C10-C12`. Keep non-range tokens such as `TP1`. Deduplicate while preserving order. Empty input -> [].

**generateInternalSku({category, footprint, existingSkus, prefix})**: `TB-{CAT}-{FP}-{NNNN}`. See `GenerateInternalSkuParams` comments. Footprint is sanitized: upper case, keep only A-Z and 0-9 (`PH2.0` -> `PH20`), empty -> `NA`. Sequence = max existing sequence for the same `prefix-CAT-FP-` plus 1, starting at 0001, zero padded to 4 digits. Ignore existing SKUs that do not match the pattern. Custom prefix replaces `TB`.

**parseLcscOrderFile(input, fileName?)**: accepts CSV text, CSV bytes (UTF-8 with or without BOM; also tolerate GBK-free text), TSV, or XLSX bytes (detect by file extension or ZIP magic bytes `PK`). Use `papaparse` for CSV and `xlsx` for XLSX. Header aliasing must tolerate Chinese and English variants, extra spaces, full width characters, mixed case and BOM. Required item fields: LCSC part (`商品编号`, `立创编号`, `LCSC Part #`, `LCSC Part Number`, `Part Number`, `编号`), quantity (`数量`, `订购数量`, `Quantity`, `Order Qty`, `Qty`), unit price (`单价`, `含税单价`, `Unit Price`, `Price`), line total (`金额`, `小计`, `Total`, `Amount`, `Ext.Price`), model (`商品型号`, `型号`, `厂家型号`, `Manufacture Part Number`, `MPN`), brand (`品牌`, `厂牌`, `Manufacturer`, `Brand`), package (`封装`, `Package`, `Footprint`), description (`商品名称`, `描述`, `Description`, `参数`, `规格`, `Comment`). Price cells may contain `¥`, `￥`, `$`, thousands separators, trailing text. Missing line total -> quantity * unitPrice rounded to 4 decimals. Missing unit price with a line total -> total / quantity. Skip fully empty rows and summary rows (those with a 合计/总计/Total label and no part number); use summary rows to fill `shippingFee` (`运费`, `Shipping`), `discountAmount` (`优惠`, `满减`, `Discount`, `Coupon`, absolute value), `totalPaid` (`实付`, `应付`, `Total Paid`, `Grand Total`) when present. Metadata lines such as `订单号: SO...` or `Order No,SO...` above the header may appear: detect the header row as the first row that contains at least a part number alias and a quantity alias. Category per item from `inferComponentCategory` using description, model and name; spec via `normalizePassiveSpec(description + ' ' + name, category, footprint)`. Collect warnings (for example rows skipped, missing price) in `warnings`. Never throw on dirty content; throw an Error only when no item rows can be found at all (message `No order items found`).

**parseBomFile(input, fileName?, formatHint?)**: CSV, TSV, XLSX. Detect format automatically when no hint: LCEDA headers (`Designator`, `Footprint`, `Quantity`, `Comment`, `Supplier Part`, `Manufacturer Part`, `Manufacturer`, `Supplier`, `JLCPCB Part #`, `LCSC Part #`, `Name`, `位号`, `封装`, `数量`, `Value`) vs KiCad headers (`Reference`, `References`, `Value`, `Footprint`, `Qty`, `Datasheet`, KiCad exports may have `"Refs"`, `"Ref"`). Return `format` accordingly, default `GENERIC`. Tolerate UTF-8 BOM, quoted multi-line designators, semicolon-delimited files, header aliasing in Chinese and English, trailing empty columns, quoted values with commas. Designator expansion via `expandDesignators`. Quantity: declared quantity column if numeric, else designators count. When both exist and differ, use `designators.length` (designators are authoritative) and push a warning `Line N: quantity X does not match designator count Y`, and set `qtyPerBoard` to the designator count. LCSC part detection: `Supplier Part`, `LCSC Part`, `LCSC`, `JLCPCB Part #`, `立创编号`, `商品编号`, `Supplier Part Number` columns, value must match `/^C\d{3,}$/i` (normalize to upper case), otherwise null. rawValue: the `Value`/`Comment`/`Name`/`型号` column in that priority (Value first for KiCad, Comment first for LCEDA, fall back to the other). Category via `inferComponentCategory(value + footprint + description, designators)`; spec via `normalizePassiveSpec(value + ' ' + description, category, footprint)`. Skip empty rows and rows without designators and without a value. KiCad "Do not populate" or `DNP` columns marked true should be skipped with a warning.

**parseJlcPcbFile(input, fileName?)**: CSV or XLSX of JLC PCB orders. Aliases: order number (`订单号`, `Order No`, `Order Number`), date (`下单时间`, `订单日期`, `Date`, `Order Date`), size (`尺寸`, `板子尺寸`, `Size`, `Dimensions`) as `50x40mm`, `50*40`, `50 × 40 mm`, or separate length/width columns, layers (`层数`, `Layers`, `4层`), thickness (`板厚`, `Thickness`), solder mask (`阻焊颜色`, `Solder Mask`, `Color`), finish (`表面处理`, `Surface Finish`, `沉金`->ENIG, `有铅喷锡`->HASL, `无铅喷锡`->Lead-free HASL, `ENIG`, `HASL`), quantity (`数量`, `Quantity`, `Qty`, `PCS`), total cost (`实付`, `金额`, `总价`, `Total`, `Amount Paid`, `订单金额`). `unitCost = totalCost / totalQty` rounded to 4 decimals. Defaults when absent: layers 2, thickness 1.6, color `Green`, finish `HASL`. Rows without quantity or size are skipped with a warning. Return one entry per valid row. Throw an Error with message `No PCB orders found` if none.

All parsers return ISO dates `YYYY-MM-DD` for date cells (accept `2026-03-01`, `2026/03/01`, `2026年3月1日`, `2026-03-01 12:30:00`, Excel serial dates).

### 3.2 `src/lib/matcher/**`

**matchBomLines(lines, inventory, boardQty = 1)**

Follow the semantics documented on `BomLineMatchResult` in the contract exactly.

- Tier 1 exact match: case-insensitive equality of `rawLcscPart` against `inventory.lcscPart` or `inventory.sku`. Also consider `rawValue` equal (case-insensitive, trimmed) to a SKU or LCSC part (for example `TB-CONN-PH20-0001`). When a `selectedComponentId` is present and exists in inventory, it overrides the recommendation: that component is the recommendation, `recommendedIsSubstitute` is true only when it is not the exact match, status derived from its stock (sufficient -> EXACT if it is the exact match, else SIMILAR; insufficient -> SHORTAGE), `shortageQty` computed from its stock. Candidates are still listed.
- Tier 2 substitute search runs when there is no exact match or the exact match stock is below the required quantity, only for categories RES, CAP, IND. Candidate conditions: same category; same normalized footprint when the required footprint is known (compare with `normalizeFootprint`); same `unit`; `primaryValue` equal within relative tolerance `1e-6`; candidate `voltageRatingV` >= required voltage when a required voltage is specified (a candidate with null voltage fails when a voltage is required); candidate `tolerancePct` <= required tolerance when a required tolerance is specified (a candidate with null tolerance fails when required); if the required dielectric is specified, the candidate dielectric must be equal (treat NP0/C0G as equal) when the candidate has one, and a candidate without dielectric info is rejected; exclude the exact match itself and zero-stock candidates only for the SIMILAR decision (zero-stock candidates may remain in the list as insufficient). Never offer a substitute whose `id` equals the exact match.
- Candidate ordering as documented in the contract.
- Non-passive lines (IC, CONN, MECH, DIODE, OTHER) have no tier 2.
- `requiredQty = qtyPerBoard * boardQty`. `note` is a short factual sentence or null (for example `Substitute with the same footprint and value`).

**calculateShortages(lines, inventory, options)**

Resolve the target component for each line: `selectedComponentId` if set and found, else the recommendation of `matchBomLines`. Group lines by component id and aggregate demand so shared stock is never double counted. Merge designators in line order. Unmatched lines (no component) each produce one `ShortageLineItem` with `componentId` null, `isUnmatched` true, `lcscPart` = the line's `rawLcscPart` or null, `comment` = the line `rawValue`, `stockQty` 0, `shortageQty` = required, `orderQty` per the option rules. Passive rules as documented on `ShortageOptions`: `target = ceil(requiredQty * (1 + passiveBufferRatio))`, `shortage = max(0, target - stockQty)`, when `shortage > 0`: `orderQty = max(shortage, passiveMinOrderQty)` then round up to a multiple of `minOrderQtyStep` (default 1). For non-passive categories: no buffer, no MOQ, `orderQty = shortageQty`. Return only items with `shortageQty > 0`. Beware floating point in `ceil(required * (1 + ratio))` (for example required 10, ratio 0.1 must give 11, not 12): round the product to 6 decimals before ceiling. Order: by first line appearance.

**serializeLcscShortageCsv(shortages)**: RFC 4180 with CRLF line breaks, header `Comment,Designator,Footprint,LCSC Part #,Quantity`. Include only items with `orderQty > 0`. Designators joined with `,` inside a quoted cell. Quote any cell that contains comma, quote, CR or LF, doubling inner quotes. `LCSC Part #` falls back to empty string when null. No trailing blank line beyond the final CRLF. Comment uses the component name or raw value.

**generateAssemblyPickList(lines, inventory, boardQty)**

Resolve each line to its component as above (selection first, else recommendation). Merge lines that resolve to the same component into one item. Unmatched lines produce items with `componentId` null, `unitCost` 0, counted in `unmatchedCount`. `shortageCount` counts items with `shortageQty > 0` (for merged items compare aggregated requirement to stock). Sorting: `storageLocation` in natural order (`A1-2` before `A1-10`), null location last, then category order as in `COMPONENT_CATEGORIES`, then `sku`. `lineCost = requiredQty * unitCost` rounded to 4 decimals. `estimatedBomCostPerBoard` = sum of `qtyPerBoard * unitCost` rounded to 4 decimals; `estimatedTotalBomCost` = per board cost * boardQty rounded to 4 decimals (compute from sums, not from rounded parts, to avoid drift).

### 3.3 `src/lib/analytics/**`

**allocateOrderCosts(input)**

Work in integer milli-yuan (`0.001` CNY). `rawLineTotalMilli = round(rawLineTotal * 1000)` (explicit `rawLineTotal` or `quantity * rawUnitPrice`). `subtotalMilli` = sum. `adjustmentMilli` = `round((shippingFee - discountAmount) * 1000)`, or `round(totalPaid * 1000) - subtotalMilli` when `totalPaid` is provided. Allocate the adjustment (can be negative) proportionally to each line's raw share using the largest remainder method so that the sum of `allocatedLineTotalMilli` equals `subtotalMilli + adjustmentMilli` exactly. Ties broken by earlier index first. Negative adjustments must also sum exactly (use floor of the exact share and distribute the remaining units). `allocatedLineTotal = milli / 1000`, `allocatedUnitCost = Number((allocatedLineTotal / quantity).toFixed(6))`. Edge cases: empty `items` -> subtotal 0, totalPaid = max(0, adjustment)/1000 with no items; `subtotalMilli === 0` with items -> distribute the adjustment evenly by quantity share using the same remainder method (or by equal share if all quantities are 0); negative `totalPaid` result throws `Error('Total paid must not be negative')`; quantity must be a positive integer, otherwise throw `Error('Quantity must be a positive integer')`. A line must never end up with a negative allocated total: if it would, throw `Error('Discount exceeds line amount')`.

**calculateWeightedMovingAverage({currentQty, currentAvgCost, inQty, inUnitCost})**: `newQty = currentQty + inQty`; if `currentQty <= 0` treat the existing value as 0 and use `inUnitCost`; `newAvgCost = (max(currentQty,0) * currentAvgCost + inQty * inUnitCost) / (max(currentQty,0) + inQty)` rounded to 6 decimals; `inQty <= 0` returns the current avg cost unchanged with `newQty = currentQty + inQty` (no division by zero). If the denominator is 0, avg cost is `currentAvgCost`.

**calculateBuildCost(input)**: as documented on `BuildCostResult`. `grossBomCost = sum(actualQty * unitCost)`, `salvagedValue = sum(salvagedQty * unitCost)` only for `COMPLETED_SCRAPPED`, `netBomCost = grossBomCost - salvagedValue`, `pcbCost = boardQty * pcbUnitCost`, `totalCost = netBomCost + pcbCost`, per-board values divided by `boardQty` with 6 decimals, totals rounded to 4 decimals, `scrapLossCost = netBomCost + pcbCost` for scrapped else 0. Validate `0 <= salvagedQty <= actualQty` per item (throw `Error('Salvaged quantity exceeds actual quantity')`), `boardQty` positive integer.

**calculateProjectTrialCost(input)**: exactly as documented on `ProjectTrialCostResult` in the contract (it is `ProjectTrialCostDto`). Fill `byRevision` with one entry per PCB batch revision label (merge batches that share a label): `pcbCost` = sum of batch `totalCost`, `bomCost` = sum over settled builds (not IN_PROGRESS) linked to those batches of `boardQty * settledBomCostPerBoard`, `trialCost` = scrapped build cost (BOM plus PCB per board times quantity) plus unassembled scrapped PCB cost for those batches. Round all amounts to 4 decimals. IN_PROGRESS builds are ignored.

**aggregateAnnualAnalytics(input)**: as documented on `AnnualAnalyticsResult`. UTC year and month. `byChannel` and `byCategory` entries sorted by amount descending, ties by key ascending, only non-zero amounts; `ratio` = amount / base rounded to 6 decimals (0 when base is 0). `monthlySpend` always 12 entries. Amounts rounded to 4 decimals. `topN` default 5. The sum of `monthlySpend[i].total` equals `totalSpend`.

## 4. Unit tests (`tests/unit/**`)

Create `tests/unit/parsers.test.ts`, `tests/unit/matcher.test.ts`, `tests/unit/analytics.test.ts` (extra files allowed). Vitest, `import { describe, it, expect } from 'vitest'`, alias `@/` works. Minimum coverage:

- Parsers: dirty headers (extra spaces, mixed case, Chinese, full width), UTF-8 BOM, semicolon delimiter, quoted multi-line designators, XLSX built in the test with the `xlsx` library, merged designators and range expansion, quantity mismatch warning, resistor/capacitor/inductor notations (`10k`, `10KΩ`, `4R7`, `4K7`, `1002`, `103` RES vs CAP, `0.1uF` vs `100nF`, `22pF`, `4.7uH`, `2R2` as RES and IND, `0603` not decoded as a resistor code), tolerance, voltage, dielectric incl. NP0->C0G, footprint normalization, SKU generation (sequence, custom prefix, gaps, collisions), LCSC order with metadata header lines and summary rows, JLC PCB rows.
- Matcher: exact match by LCSC and SKU, out-of-stock exact with different-brand substitute (same footprint, same value) chosen, voltage gating (candidate 10V rejected for 16V requirement), tolerance gating (5% rejected for 1% requirement, 1% accepted for 5% requirement), footprint mismatch rejected, ordering of sufficient substitutes by price, then insufficient, user selection override, shared component demand aggregated across two lines, buffer ratio with float edge (`10 * 1.1`), MOQ and step rounding, unmatched lines in CSV, CSV quoting, pick list natural location sorting and cost summary.
- Analytics: allocation with repeating decimals (`10.00` over three equal lines), discount greater than shipping (negative adjustment), `totalPaid` override, zero drift asserted in integer milli-yuan, weighted average edge cases, build cost for success, scrapped with salvaged high-value IC, project trial cost across revisions without PCB double counting, annual aggregation with year filter, 12 month output and share ratios, top N ordering.

## 5. Verification loop

Repeat until both pass with zero failures and zero errors:

```
./node_modules/.bin/vitest run tests/unit
./node_modules/.bin/tsc --noEmit
```

Do not weaken a test to make it pass unless the test is wrong. Do not use `any` where a precise type is available. Remove all `NOT_IMPLEMENTED_STUB` code.

## 6. Final report

Write the final message as a short report: files created, test counts, any deviation or concern about the contracts (without changing them), and confirmation that no file outside the allowed boundary was modified.
