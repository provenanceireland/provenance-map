---
name: add-producer
description: >-
  Add a new food producer to the Provenance Map. Use this whenever the user
  asks to add, list, or create a producer/farm/listing — e.g. "add a free
  listing", "add discovered producer", "list this farm", "add a verified
  producer" — usually giving a name, product, coordinates, county and maybe an
  Instagram handle or website. Handles the producers.json entry, tier rules,
  photo wiring, a drafted description, the service-worker cache bump, the
  git commit + push, and (for Verified) the share-stub generation. Trigger this
  even if the user only pastes the raw details without saying "skill".
---

> **Baseline change, 2026-11-30.** The Verified tier is being retired as a user-facing tier and Connect is being reduced to typical produce plus approved contact methods inside the one map profile (see "Current baseline" at the top of CLAUDE.md). The code has not changed yet, so keep following this skill as written until it does. Do not write stock counts, quantities, Connect tiers or Follow for any new producer, and publish a contact method only where the producer approved it.

# Add a Producer to the Provenance Map

> **Two rules changed on 2026-12-18 (the owner's call), and they win over anything below.** (1) **Directions follow the producer's own answer**: if they ticked that they want directions on the form, add the `directions` link from their Eircode; if they did not, leave it off. It no longer waits for the owner to ask. (2) **Tidy a producer's spelling, capitals and punctuation** in their description, and change nothing else: no rewording, no added claims. The two cuts still apply (what they do not produce themselves, and where they sell). A contact number is published only if they left one for that purpose.

This repo is a PWA on GitHub Pages. Producers are pins on the map, rendered from
`producers.json`. Adding one is a fixed sequence with a few rules that are easy
to get wrong (tier → Instagram, cache bump, push). Follow the steps below.

> **The free confirmed tier is called Verified** (restored 2026-10-01, see
> CLAUDE.md). Write `"tier": "verified"` in `producers.json`. **Highlighted is
> the gold paid tier** (`"tier": "featured"`), never the free one. A producer is
> Verified only when they submitted their own details on the verify form; if the
> note was built from research, a website or Instagram, stop and say so instead
> of upgrading.

## What the user gives you

Typically: **name, product, latitude, longitude, county**, and sometimes an
**Instagram handle**, a **website**, and a **photo file** they've dropped in the
repo. They'll say "free listing" / "discovered" or "verified" to signal tier.
If tier isn't stated, assume **discovered** (the free default).

If something essential is missing (usually coordinates), ask for it. Everything
else you can fill with sensible defaults.

## Step 1 — Decide the tier

The tier drives the pin colour, whether Instagram shows, and whether a share
page is generated.

| User says | `tier` value | Instagram? | Share stub? |
|-----------|-------------|-----------|-------------|
| "free listing", "discovered", or unspecified | `"discovered"` | **No** | No |
| "verified", "Provenance Verified" | `"verified"` | Yes | Yes (Step 6) |
| "seal", "Provenance Seal" | `"seal-lite"` or `"seal-complete"` | Yes | Yes |

**The most-missed rule: Discovered/free producers do NOT get an Instagram link.**
Instagram (and website) are a paid-tier benefit. Even if the user hands you a
handle for a free listing, set `social_instagram` to `null` and mention that you
left it off per the tier rule. See `CLAUDE.md` → Pin Colours for the full spec.

## Step 2 — Draft a description

Never paste marketing copy verbatim. Write 1–2 natural sentences in the
Provenance voice: plain, specific, and about the real thing — the family, the
land, the method, how they sell direct. The founding philosophy is *cutting out
the middleman between the farmer and the person eating the food*, so lean into
"sold direct", "from their own cows", named people and places.

- If the user gives a **website**, fetch it (`WebFetch`) and base the description
  on real detail (town, growers, method, how they sell) rather than inventing.
- Avoid the em dash and website-cliché phrasing ("nestled", "passionate about",
  "harvested and on the shelf within 24 hours"). Read it back — if it sounds
  copy-pasted, rewrite it plainer.
- **Always present the draft in your reply** so the user can edit it. Do not
  cold-DM or assume it's final; they will often tweak it.

## Step 3 — Add the entry to `producers.json`

Append a new object to the `producers` array (before the closing `]`). Use this
template, filling every field. Keep the field order consistent with existing
entries.

```json
{
  "id": "kebab-case-name",
  "name": "Producer Name",
  "tier": "discovered",
  "pin_classes": "",
  "badge": null,
  "badge2": null,
  "lat": 52.1234,
  "lng": -6.1234,
  "county": "Wexford",
  "location": "Town, Co. Wexford",
  "product": "Short product line",
  "product_type": ["dairy"],
  "description": "Your drafted description.",
  "photo_url": "photofile.jpg",
  "map_link": null,
  "social_instagram": null,
  "website": null,
  "attributes": [],
  "seal_active": false,
  "seal_url": null,
  "where_to_buy": [],
  "farmers_market": false,
  "farm_shop": false,
  "date_added": "YYYY-MM-DD"
}
```

Field notes:
- **`date_added`** — today, as `YYYY-MM-DD`, on every new listing. The map rings a pin as **New this week** for seven days from this date, so a null here means the listing never shows as new.
- **`id`** — kebab-case of the name (`galtee-honey-farm`). Must be unique.
- **`county`** — one of the 32 counties, matching the filter list in `index.html`.
- **`location`** — human string shown on the card ("Ardee, Co. Louth"). Derive
  the town from the coordinates or website if you can; otherwise "Co. X".
- **`product_type`** — array of lowercase category slugs used by the filter:
  `dairy, beef, pork, lamb, honey, vegetables, fruit, fish, bread, preserves,`
  `drinks, eggs, salt, meat, cheese, seeds, oats, chicken, produce`. Reuse an
  existing one; only invent a new slug if nothing fits.
- **`social_instagram` / `website`** — `null` for discovered/free (Step 1). For
  Verified+, set the handle (no `@`, no URL — just `saltrockfarm`) / full URL.
- **`photo_url`** — see Step 4. Always `null` for Discovered. `null` too if a Verified+ producer has no logo yet.

## Step 4 — Wire the photo

**A Discovered listing carries no image (set 2026-11-08).** Set
`photo_url: null`, do not go looking for a logo, and do not ask the user for
one. A Discovered card is a written profile and the photo area is hidden
outright, so there is no placeholder to fill. The image is the first thing a
producer gives when they verify.

**From Verified up, the rule is: the single card image (`photo_url`) is their
LOGO.** Farm/produce photography (the `photos` gallery) is a paid
Highlighted-tier benefit — never attach farm images to a Verified listing, even
if the user supplies them. If only farm photos are available and no logo, set
`photo_url: null` and note it to the user.

The image file lives in the **repo root** (or a subfolder); `photo_url` is its
path relative to root, e.g. `"galteehoney.png"`.

- **Logo with a transparent or off-brand background** that should sit on white:
  add `"photo_bg": "white"`. (If the logo already has its own solid background,
  don't — let it sit on the default dark card.)
- **Multiple photos (gallery)** — add a `"photos"` array of paths:
  `"photos": ["saltrock-verified/1.jpg", "saltrock-verified/2.jpg"]`. The card
  leads with the first photo (cover-filled) and opens them in the fullscreen
  viewer. Keep folder names URL-safe (no spaces — rename the folder if needed).

`git add` the image file(s) along with `producers.json` in Step 7.

## Step 5 — Check the date, then bump the service-worker cache

First run the `date_added` check. It is the one mistake here that fails
silently: the key sits on every record already, so leaving it null is not a
JSON error and not a broken page, the producer just goes on the map having
never been new, and nobody notices until the week is gone.

```
powershell -NoProfile -ExecutionPolicy Bypass -File check-new-producers.ps1
```

It exits 0 when nothing is missing and prints who is glowing as New this week.
**Do not commit on a non-zero exit** — go back and set the date. It compares
against the committed copy, so it only sees a record while that record is still
uncommitted: run it before the commit, not after.

Then check the encoding, in the same breath and before the same commit:

```
powershell -NoProfile -ExecutionPolicy Bypass -File check-encoding.ps1
```

**Never edit `producers.json` by loading it into PowerShell and writing it
back.** `Get-Content` without `-Encoding UTF8` reads it as Windows-1252, and
`Set-Content` / `Out-File` write those wrong characters back out as UTF-8, so
every fada in the file turns to mojibake and a BOM appears at the top. Change
only the bytes you mean to change, with `perl -0777 -i -pe` or `sed -i` from
the Bash tool. Reading the file in PowerShell is fine as long as you pass
`-Encoding UTF8` and write nothing back. **Do not commit on a non-zero exit.**

Then open `service-worker.js` and increment the version by one:
`const CACHE = 'provenance-vNNN';` → `vNNN+1`. **This is not optional** — mobile
users keep serving the old cached app until the version changes, so a skipped
bump means the new pin silently doesn't appear for them.

## Step 6 — (Verified+ only) generate the share stub

If the tier is `verified`, `seal-lite`, or `seal-complete`, run the share-page
generator so the producer gets a shareable link with a correct social preview:

```powershell
powershell -File generate-share-pages.ps1
```

This writes `share/<id>.html` (OG tags → redirect to the card) and a 1200×630
`assets/og/<id>.jpg`. `git add` both. Discovered/free producers skip this.

## Step 7 — Commit and push

Always push — GitHub Pages only serves the change once it's deployed, and the
user relies on that for mobile.

```bash
git add producers.json service-worker.js <photofile> [share/ assets/og/ .claude/]
git commit -m "Add <Name> (<tier>, <county>) with photo, bump cache to vNNN"
git push
```

## Step 8 — Report back

Tell the user it's live and at what cache version, restate the **drafted
description** for them to edit, and flag anything you inferred (county from
coordinates, town, left-off Instagram). Offer to add a photo if none was given.

## Adding from the Obsidian vault

Producing from an Obsidian note (or syncing/verifying an existing producer) is
handled by the dedicated **`sync-producers`** skill — it knows the vault layout
(`3 Provenance Media/Map/Provenance Map listings/<County>/<Producer>.md`), the note front-matter keys,
and the tier/practice/photo gating. Use this `add-producer` skill for details
pasted directly into chat; use `sync-producers` for anything driven by a vault
note or an `obsidian://` link.

**One note puts a producer on the map and on Connect.** A vault note carrying
`connect: true` also gets its `connect` block written from the same note, so
the producer lands on `/connect/` in the same pass. `sync-producers` owns that
mapping. If details are pasted into chat here and they include Connect answers,
write the `connect` block too rather than leaving the producer map only, and
check the consent gate before writing a channel.

## Quick reference

- Pin colours & tier spec: `CLAUDE.md` → "Pin Colours"
- Producer record fields: `CLAUDE.md` → "Data Models"
- Founding philosophy (voice for descriptions): `CLAUDE.md` → "The Core Philosophy"
- Share stub tool: `CLAUDE.md` → "Tools" → `generate-share-pages.ps1`
