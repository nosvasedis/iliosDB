The default casting rate is €0.20/g. With the default Ilios labor/material multiplier of 2, its wholesale-price contribution is €0.40/g. Casting uses basic plus secondary casting weight; component and skip-casting exclusions and per-product manual labor overrides remain in place.

In desktop and mobile **Ρυθμίσεις**, **Κόστη παραγωγής & χονδρική** controls casting, plating, STX technician cost, all technician tier boundaries and rates, the Ilios labor/material multiplier, the weight surcharge, the retail-label multiplier, and the price-rounding step. Existing silver-price and label-dimension controls remain available. Policy edits require an approved administrator; zero cost rates are valid, tier boundaries must increase, and multipliers must be positive.

## Wholesale scenarios

One method is active at a time (`global_settings.wholesale_pricing_method`), chosen by an administrator in **Ρυθμίσεις**:

| Method | Wholesale price | Meant for |
|---|---|---|
| `ilios_formula` (default) | silver + (labor + materials) × multiplier + weight × surcharge | silver above 2 €/g |
| `cost_multiplier` | unrounded total cost × 2.2, fixed | silver below 2 €/g |

Both read the same cost; only the final price is rounded, and retail follows from it. `getSuggestedWholesalePriceForProduct` in `utils/pricingEngine.ts` applies the active method for every screen; `getIliosSuggestedPriceForProduct` always gives the Ilios Formula. Offers keep their own silver price. Saving a method never rewrites catalogue prices, orders, offers or documents, and any existing preview must be recalculated.

The app never switches by itself. While an administrator has it open, `utils/silverScenario.ts` compares the market price with 2 €/g and shows a notice when the other method fits and the price stayed on that side for the whole last recorded day. «Όχι τώρα» hides that advice for 7 days on the device.

Migration `20261229120000_wholesale_pricing_method.sql` adds the column, its validation and the administrator guard. Apply it before anyone selects the second method; until then the app keeps using the Ilios Formula and other settings still save.

## Catalogue repricing

**Τιμολόγηση** on desktop does this in two steps, each with its own preview. Save the settings first.

1. **Κόστος** reads a consistent, current cloud snapshot and recalculates active costs, master draft costs and automatic labor for every code, including masters with variants and empty-suffix variants. Differences under a cent are ignored. Wholesale prices are never touched. Labor overrides remain protected, and reserved service codes `000`, `001`, and `SP` are excluded. Imported labor retains its existing stored rate/total semantics. Plating totals are recomputed from a global policy only when plating has been explicitly configured, so editing casting alone leaves legacy plating totals intact. Missing materials or components and circular recipes stop the preview and name the code.
2. **Χονδρική** changes wholesale prices by percentage, target margin or the active method. The active method also refreshes the own price of codes that have variants. Locked prices never change; manual prices are protected unless an explicit checkbox includes them, which returns them to automatic. STX selling prices remain unchanged.

Both need an online connection and write every row in one transaction with the caller's permissions, so a failure leaves nothing half changed. Costs go through `apply_pricing_recalculation_v2` (administrators only), which rejects a stale preview and records exact before/after values in `pricing_recalculation_runs`; the application then reads the changed fields back. Wholesale prices go through `apply_wholesale_changes`, which rechecks locks and previous prices; a price copy is saved in **Ιστορικό** before every bulk change and can be restored there. Orders, offers and legal-document prices are not rewritten. General settings edits and offline queue replays omit unchanged pricing policies, protecting policies saved by another device.

The API stops a request after 8 seconds. Both functions therefore work in sets, never row by row, and carry their own 30-second limit. Measure any change to them against about 10.000 rows.

Other devices learn about catalogue changes from `catalogue_changes`: one row per statement with up to 50 codes, or none when everything should be read again. Do not add `products`, `product_variants` or `price_snapshot_items` back to the `supabase_realtime` publication: Realtime checks every changed row separately, and a bulk change then keeps the database busy long after it has finished.

Database migrations:

- `20260930193005_configurable_pricing_rules.sql` adds the validated JSON policy, the recovery table, and the snapshot/apply functions.
- `20260930201149_protect_pricing_policy_edits.sql` protects policy edits despite the existing general-settings access policy.
- `20260930202430_explicit_manual_price_replacement.sql` adds explicit administrator-controlled replacement of manual selling prices, with price and flag recovery values.
- `20261229130000_wholesale_changes_in_bulk.sql` and `20261229140000_pricing_recalculation_in_bulk.sql` make both writes set-based.
- `20261229150000_catalogue_change_feed.sql` adds that feed; `20261229160000_stop_row_by_row_catalogue_messages.sql` stops the messages per row and follows the release of the app that reads the feed.

The first two migrations were applied to project `mtwkkzwveuskdcjkaiag` on 30 September 2026. The live catalogue contained 2,229 masters and 7,244 variants. Repricing run #1 updated 2,132 masters and 6,758 variants, including 4,842 automatic selling prices. Full read-back found zero mismatches; all 4,220 manual selling prices, recipes, materials and unrelated product/variant fields were unchanged. The casting policy is explicitly stored as `0.20`.

The legacy selling-price screen contained an automatic backfill that inferred manual overrides from differences against the current formula. Merely opening the screen could therefore flag stale automatic prices after a rate/formula change. That effect and its inference helper have been removed: manual flags now come from explicit price editing. No provenance was stored for legacy flags, so their individual origins cannot be determined from the flags alone.

After the user explicitly requested replacement of every flagged selling price, migration `20260930202430_explicit_manual_price_replacement.sql` was applied to the same project. Recovery run #2 updated 5 masters and 4,215 variants: 4,204 selling prices changed, and 16 already matching prices had their flags reset. All 4,220 previous prices and flags were saved. Full read-back found zero price/flag mismatches and zero remaining manual selling flags; labor costs, other fields, recipes, materials and settings were unchanged. The new frontend must be released to remove the backfill from existing app clients; database migration alone does not replace their code.

Validation includes custom/default rates, technician split and tier rules, manual overrides, component/skip-casting behavior, imported and plating semantics, signed recipe adjustments, missing/circular recipe rejection, and PostgreSQL atomicity, stale-preview rejection and administrator authorization. Run `npm test`, `npm run typecheck`, and `npm run build` before releasing frontend changes. Applying the database migrations does not publish the frontend.
