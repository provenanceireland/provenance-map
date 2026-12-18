---
name: sync-producers
description: >-
  Add or upgrade producers from the user's Obsidian vault. Two triggers:
  "Add producer: [Name]" — reads the Obsidian note and adds them to the map
  (Verified if all details are complete, Discovered otherwise).
  "Upgrade producer: [Name]" — reads the Obsidian note and upgrades an existing
  Discovered producer to Verified. Also triggers on "sync from Obsidian",
  "sync any updated producers", or an `obsidian://` link. Reads the note(s), maps
  the front matter to producers.json, applies the tier / practice / photo rules,
  bumps the service-worker cache, commits and pushes, and confirms the deploy.
---

> **Baseline change, 2026-11-30.** The Verified tier is being retired as a user-facing tier and Connect is being reduced to typical produce plus approved contact methods inside the one map profile (see "Current baseline" at the top of CLAUDE.md). The code has not changed yet, so keep following this skill as written until it does. Do not write stock counts, quantities, Connect tiers or Follow for any new producer, and publish a contact method only where the producer approved it.

# Sync Producers from Obsidian

> **Two rules changed on 2026-12-18 (the owner's call), and they win over anything below.** (1) **Directions follow the producer's own answer**: if they ticked that they want directions on the form, add the `directions` link from their Eircode; if they did not, leave it off. It no longer waits for the owner to ask. (2) **Tidy a producer's spelling, capitals and punctuation** in their description, and change nothing else: no rewording, no added claims. The two cuts still apply (what they do not produce themselves, and where they sell). A contact number is published only if they left one for that purpose.

The user keeps one Markdown note per producer in their Obsidian vault. This skill
turns those notes into live map changes. It handles two cases:

> **The free confirmed tier is called Verified** (restored 2026-10-01, see
> CLAUDE.md). Write `"tier": "verified"` in `producers.json`. **Highlighted is
> the gold paid tier** (`"tier": "featured"`), never the free one. A producer is
> Verified only when they submitted their own details on the verify form; if the
> note was built from research, a website or Instagram, stop and say so instead
> of upgrading.

- **"Add producer: [Name]"** — the note's `id` (kebab-case of `name`) isn't in `producers.json` yet. If every meaningful field is filled in (name, product, county, Location, a real Description, a photo, and practice with `practice_confirmed: true`), list them as **Verified** even on first add. Otherwise list as **Discovered**.
- **"Upgrade producer: [Name]"** — the `id` already exists in `producers.json` (usually as Discovered). Update it to **Verified** (`tier: verified`), applying the latest note fields (description, practice, photo, attributes, etc.). This is the explicit verification command.

## Where the notes live

Vault: `C:\Users\darra\Documents\Provenance Map Obsidian\Provenance Map`
(granted to Claude via `.claude/settings.local.json` → `permissions.additionalDirectories`).

Producer notes are under **`1 Map/Provenance Map listings/`**, in a county
subfolder (`1 Map/Provenance Map listings/Tipperary/Happy Roots.md`). The vault
was reorganised on 2026-11-05 and the top-level folders are now numbered, so
that path used to be `Producers/Provenance Map listings/`. **Match on the
`Provenance Map listings` folder name rather than the full path**, so a future
tidy of its parent cannot break this skill. Read notes with PowerShell
(`Get-Content -LiteralPath ... -Raw`) so you don't depend on the directory grant
having reloaded. Skip any file whose name starts with `_` (templates) or is a
README / "Verify form questions" note.

**Two descriptions, never one copied twice (set 2026-11-05).** `map_description`
is the short line on the pin, capped at 300 characters on the form. The
**Connect description** is the fuller one for the top of their Connect page,
with no limit. They are written for different places and different jobs.

**A Connect farm never has an empty intro (changed 2026-11-08, reversing the
line that used to sit here).** If a producer sent only one description, it is
the map line **and** it fills the Connect intro, trimmed rather than copied:
cut the sentences about how they sell, since the terms line sits directly
underneath and already says it, and keep who they are and what they make.
Castlescreen Organic Farm and Summerville Wagyu were the first two done this
way, and both lost a sentence of shop hours and delivery that the terms line
was already carrying.

The slot sits between the attributes and Connect, so leaving it empty takes
the farm's own words off the top of their own page, which is the opposite of
the point. **Duplication is handled in the page, not by leaving the slot
blank**: `/producer/` holds back the quoted description further down whenever
every sentence of the intro also appears in it, so a curated intro reads once.

**Accept every spelling of both, in front matter or in the body.** The map line
may be `map_description`, `Verified Description` or the legacy `Description`
(the 171 notes written before this), or the note body. The Connect one may be a
`Connect Description` property or a **Connect description** body section.
Glenview Farm came in on the property spellings, so both are live in the vault:
**read all of them rather than only the template key, because a missed
description fails silently and the producer goes on the map with no line.**

**One note per producer** (set 2026-11-05). A farm's map listing and its Connect
listing live in the same note. There is no second note in a Connect folder, and
the intake template is `2 Connect/Templates/_TEMPLATE Producer intake.md`.

**That one note drives both listings.** Syncing a producer writes their map
record **and**, when the note carries `connect: true`, their `connect` block, so
one command puts them on the map and on `/connect/`. See *The Connect block,
from the same note* below. Only `visit_interest` and the *Help us build Connect*
answers stay in the vault: they are the sales record and are never published.

If the user names one producer ("sync Happy Roots"), find and read just that
note. If they say "sync any updated producers", read all notes and act on the
ones whose front matter differs from the current `producers.json` (new `id`s, or
`Listed: No`, or a changed tier/practice/description).

## Note front matter → producers.json field

The user's notes use these keys (values may be blank):

The note keys have changed over time — accept both the current and older names
(the note may use `product` **or** `produce`; the description may be a
`Description` property **or** in the note body).

| Note key | producers.json | Notes |
|----------|----------------|-------|
| `name` | `name` + `id` | `id` = kebab-case of name (`happy-roots`) |
| `product` (or `produce`) | `product` + `product_type` | `product` is the display line; infer `product_type` slugs (dairy, beef, lamb, honey, vegetables, fruit, drinks, eggs, cheese, produce, …). First slug drives the pin category. |
| `map_description` (or `Verified Description`, legacy `Description`, or the note body) | `description` | The short one, for the map pin. Use the producer's text **verbatim** — never reword or re-voice it. Only if blank, research online and generate one (see rule). |
| `Attributes` | `attributes` | Comma- or line-separated tags → `attributes` array (e.g. `["Grass Fed","Free Range"]`). They render as small pills directly under the practice line. |
| `Eircode` | (nothing, by default) | use it to sanity-check the town and county. It becomes a `directions` link **only when the user asks** — see the Directions rule below |
| `county` | `county` | one of the 32 counties |
| `town` | `location` | with the county: `"Bailieborough, Co. Cavan"`. County alone when it is blank |
| `sent_by_them` (older notes: `source`) | (gate) | A yes/no. **Decides the tier.** See the rules below |
| `Location` | `lat`, `lng` | single string `"52.9971, -8.2733"` → split into `lat`, `lng`. **You work this out**, it is not on the form |
| `directions` | `directions` | `yes` only when the **producer** said yes on their own form. See the Directions rule |
| `tier` | `tier` | `Discovered`→`discovered`, `Verified`→`verified`, `Highlighted`→`featured` (paid, never by sync) (see gating below) |
| `practice` | `practice` | see the **practice gating** rule |
| `practice_confirmed` | (gate) | see below |
| `instagram` | `social_instagram` | **null unless tier is Featured+** (see gating) |
| `website` | `website` | **null unless tier is Featured+** |
| `Email` | — | contact/admin only, never displayed on the map or stored in producers.json |
| `photo` | `photo_url` (+ `photo_bg`) | logo only — see photo rule |
| `Listed` | — | your tracking flag; write `Listed: Yes` back to the note after a successful sync (see last step) |

Set `date_added` to today as `YYYY-MM-DD` on every **new** listing (the map rings the pin as New this week for seven days from it; leave it alone on an upgrade). Keep every other producers.json field at its template default (`badge`, `badge2`,
`map_link`, `attributes: []`, `seal_active: false`, `where_to_buy: []`, etc.),
or, for an update, leave existing values untouched unless the note changes them.

## The Connect block, from the same note

**One note puts a producer on the map and on Connect (set 2026-11-05).** The
intake note carries both, so the sync writes both: the map record from the
fields above, and the `connect` block from the keys and sections below. Do not
make the user write a Connect block by hand afterwards, and never ask them for
a second note.

**The gate is `connect: true` in the front matter.** Anything else, including a
blank, means this producer is map only: write no `connect` block at all, and
leave an existing one untouched. A Verified-only submission is a complete note,
not an unfinished one.

| Note | producers.json | Notes |
|------|----------------|-------|
| `connect: true` | `connect.active: true` | The gate. Nothing below is written without it |
| `Phone` (or `Email` / `website`) | `connect.channel: { type, value }` | **There is no `connect_channel` any more** (dropped 2026-11-05: it asked for the same number twice). Take the number from `Phone`, and a Republic or UK mobile means `type: whatsapp` unless *Anything else* says otherwise. An `email` or `website` channel is written only when the note says to use one. **See the consent rule** |
| **How they sell**, the tick boxes + the detail line | `connect.terms` | **One sentence for the whole list**, not a line per item. The ticks say what applies (delivery, collection, market, stocked in shops, their own shop, order ahead) and the line under them has the detail. Write them into one plain sentence in the farm's own terms, the way Glenview's reads: "Delivery, and stocked in shops and cafes across Kerry and Limerick. No collection from the farm." **A tick nobody ticked is worth saying when it matters**, as that last clause does |
| **Connect description** (property or body section) | `connect.intro` | The fuller one, for the top of their Connect page. **Never left empty**: a producer who sent only one description gets their `map_description` curated into this slot, with the selling detail cut, since the terms line underneath already carries it |
| **What they sell**, the table | `connect.available[]` | One item per row: `name` from Product, `note` from the detail column. Seasonal goes in the `note` |
| **Anything else** | — | Sales record. Never published |
| `connect_tier` | `connect_tier` (top level, **not** inside `connect`) | Blank for a free listing. Never set it yourself: it is a paid tier |
| `visited` | `visited` (top level) | Only true when a Connect visit was actually made |

**Three things never reach `producers.json`.** `visit_interest` and anything
under *Anything else* are the sales record and are not published.
`publish_number` is a gate, not a field.

**`connect_updated` is not on the template and you set it** (changed
2026-11-05). Use the date the producer actually sent their list. A note synced
the day it came in is dated today, which is the usual case; **never leave it
blank**, because the listing then renders as "Last listed" with no date.
`connect_tier` and `visited` are likewise yours to write and are not asked for.

**The consent rule, and it is absolute.** `publish_number` (older notes:
`connect_consent`) must be yes before a channel is written. No consent means **no `channel` key at all**, which
renders as a greyed, inert Connect button rather than a live one. Never publish
a number a producer did not agree to publish.

**Numbers go in as dialled for the Republic (`087 123 4567`) and in
international form for the six counties (`+44 7xxx xxxxxx`).** `connectWhatsapp`
reads a ten digit number as Irish and an eleven digit one as UK, so a Derry
number written `07...` becomes a Republic number that does not exist.

**Free listings carry no prices and no produce photographs** (CLAUDE.md,
2026-11-04). If a submission has them anyway, leave them out and say so in your
report. Do not add a `photo` to an item or a price to a `note` on a free
listing.

**`connect.source` is for a list that did not come from the farm**, and is a
different thing from the note's `sent_by_them`: one is a line that renders on
the page, the other is the tier gate. A list taken off the Zite form came from
the farm, so leave `connect.source` empty. Only set it when you built the list
from a website or a shop, and then say so in the line.

**Attributes vocabulary (fixed multi-select in the note).** Use these exact
labels, verbatim, when writing the `attributes` array — don't paraphrase or
re-case:

The vocabulary is grouped into three kinds of claim. The grouping matters because
the filter panel is built in the same three sections.

**How they farm** (husbandry and land) —
`Grass Fed` · `Free range` · `Pasture raised` · `Chemical Free`

**Native and heritage** (what the animal, bee or seed *is*, not how it was kept) —
`Native / rare breed` · `Heritage breed` · `Pedigree breed` ·
`Native Irish Honey Bee` · `Heritage variety`

`Heritage breed` and `Pedigree breed` were added on 2026-10-20 for O'Callaghan
Family Farm's Belted Galloways. They fill a real gap: a Belted Galloway is a
rare pedigree breed but a Scottish one, so `Native / rare breed` read as a
claim about Ireland that was not true. **Heritage breed** is for an old
established breed of animal, **Pedigree breed** for a registered herd or flock,
and a producer can tick both. `Heritage variety` stays what it always was, for
seeds and plants.

**How it's made** (what was *not* done to it afterwards) —
`Raw / unpasteurised` · `Non-Homogenised` · `Plastic Free`

`Plastic Free` was removed once, on the grounds that it describes packaging
rather than farming. It was restored in August 2026: producers tick it on the
form, it is a real and checkable commitment, and dropping it meant the form
collected an answer the map could not show. `Small batch` stays removed, it
describes batch size and is not checkable.

This list is the single source of truth and must stay identical to the checkbox
options in `_Verify form questions.md` in the vault. If you change one, change
the other in the same edit.

Only the ones ticked on the note go into the array, in the order above. They
render as small pills under the practice line.

**Attributes are Verified-only, the same as practice.** Never put an attribute on
a `discovered` producer, and never infer one from research, a website or a farm's
own marketing. An attribute pill reads as a claim Provenance stands over, and the
only thing that earns that is the producer ticking the box on the verify form.
For a Discovered producer, always write `"attributes": []`.

Researched facts about a farm belong in the **description**, which is understood
to be secondhand, or in the note body under a "Researched, not confirmed" heading.
They do not belong in the `Attributes:` property, because that field syncs
straight onto the map.

This is why the Native & heritage filter section can sit empty: the farms are
listed, but nobody has confirmed the breed yet. That is the correct state, not a
bug to work around.

## The rules that are easy to get wrong

- **Tier depends on `sent_by_them` first, then completeness. The note has no
  `tier` key: you decide it and write it, the user never fills it in.**

  `sent_by_them` replaced `source` on 2026-11-05, because a yes/no is one
  thing to answer and a two word vocabulary was one thing to remember. **Read
  either**: `sent_by_them: yes` is the old `source: form`, and `no` is
  `source: research`. The 172 notes written before the change still say
  `source`.
  - **`sent_by_them: no`** (or `source: research`) → **Discovered**, however
    complete the note is, and **drop `practice` and `Attributes`** (write
    `"practice": "unspecified"` and `"attributes": []`). A pill is a claim
    Provenance stands over and only the producer earns it. Researched facts go
    in `map_description`, which everyone understands is secondhand.
  - **`sent_by_them: yes`** (or `source: form`) and every meaningful field
    filled in (name, product, county, a real `map_description`, a photo,
    practice) → **Verified**. `Location` is yours to work out and never counts
    against them. `instagram`, `website`, `Email`, `Attributes`, `Eircode`,
    `Phone` and `contact` are optional and do not count toward completeness.
  - **`sent_by_them: yes`** with real gaps → **Discovered**. Name the missing
    fields in your report, briefly, so they can be filled and re-synced.
  - **Blank** → treat as not sent by them and say so in one line. Never assume
    a submission.
  - **"Upgrade producer"** → sets `tier: verified`, but still only on a yes.
    The command is not itself evidence the producer submitted anything.
  - `practice_confirmed` follows it: true on a yes, false on a no. It is not
    on the template.

  **Report what was missing in one line, not a table.** Only name a field the
  user could actually have filled in: never one you write yourself
  (`Location`, `tier`, `Listed`, `connect_tier`, `connect_updated`,
  `practice_confirmed`, `visited`), and never one that is already answered
  elsewhere on the note. Reporting your own blanks back as gaps is what made
  the Glenview Farm sync read as though half the note was missing when almost
  none of it was.
- **Tier gating (what the free tiers may show).** Discovered and Verified are both
  free and show only: name, county/town, product, tier badge, description, the
  single **logo**, and — for Verified — a confirmed practice pill. They must NOT
  carry Instagram, website, where-to-buy, a photo gallery, or a visit video.
  So for `discovered`/`verified`, set `social_instagram: null`, `website: null`,
  `where_to_buy: []`, and no `photos` array — even if the note fills them in.
  Those begin at **Featured** (`featured`/`seal-*`). Capture them only when the
  tier is Featured+.
- **Description — producer's words verbatim, else research.** If the note's
  `Description` (or body) has real content, use it **exactly as written** — do not
  reword, rewrite, re-case, fix grammar/spelling, or convert first-person to
  third-person. It is the producer's own description and goes in verbatim (a
  producer's voice is the point). Only when the description is blank or still the
  template placeholder do you generate one by researching online (`WebFetch` the
  `website` if present, `WebSearch` the producer name + county), written in the
  Provenance voice (plain, named people/places, no em dashes, no website clichés).
  If research turns up nothing specific, write a minimal honest line from the known
  facts and say so. Present any *generated* description in your reply for the user
  to edit; a verbatim producer one needs no sign-off.
- **`korean-natural-farming` is the third practice** (added 2026-10-20 for New
  Leaf Urban Farmers). It renders a teal `#4A8A8A` pill with a fermenting crock
  icon, beside the organic leaf and the regenerative sprout. Write the slug
  **hyphenated**, never "Korean Natural Farming": the card builds its CSS class
  from the slug and a space would break it. The label comes from a lookup, not
  from capitalising the slug, so a multi-word practice renders properly.
- **Practice gating.** Only write a real practice (`regenerative`, `organic`
  and/or `korean-natural-farming`) to `producers.json` when the note's
  `practice_confirmed` is `true`. If practice is set but not confirmed, store
  `"practice": "unspecified"` (no pill shows) — never display a practice a
  producer hasn't confirmed. `conventional` and anything else render no pill;
  only those three do. A producer can hold more than one — store
  `"regenerative,organic"` and the card shows both pills side by side.
- **Single card image.** Every tier gets **one** image (`photo_url`) — a logo is
  ideal, but a single representative photo (e.g. a farm shot) is also fine on
  Discovered and Verified. Check the image (Read it): if it's a logo on a
  white/transparent background add `"photo_bg": "white"`; a photo or a logo with
  its own solid background omits `photo_bg`. What stays Featured-only is the
  multi-image **gallery** (`photos` array) — never add a `photos` array to a
  Discovered/Verified record. If there's no image at all, set `photo_url: null`.
- **Only list what they produce themselves.** A producer is listed for the food
  they grow, raise or make on their own ground — never for what they buy in,
  butcher or resell. Check the research before writing `product` and
  `product_type`: if a farm sells four meats but only rears two, the listing
  carries the two. This also applies to the **description**: if the producer's own
  text advertises something they source from elsewhere, cut that clause, and say
  so in your report. That is the one case where a verified producer's words are
  edited rather than used verbatim, because the alternative is the map making a
  claim it cannot stand over.

  A farmer who butchers their own animals is still a producer (Staffords
  Butchers rear their own Angus and are listed for beef). A butcher who buys in
  is not.
- The image file must be in the **map repo** (root or subfolder). If the note's
  `photo` names a file that isn't in the repo yet, tell the user to drop it in.
- **A Discovered listing needs no image, and never shows one (set 2026-11-08).**
  The old rule was that no producer goes on the map without a photo. It is gone:
  it held listings back for want of a logo the producer had never sent. A
  Discovered record is a written profile, so **add it with `photo_url: null` and
  do not ask the user for a photo.** If the note happens to name one, keep it on
  the record anyway: nothing renders it while the tier is `discovered`, and it
  appears on its own when they verify.
- **A Verified or Highlighted listing does need an image**, because that is where
  the card image begins. If an upgrade has no `photo`, say so and hold the
  upgrade rather than promoting a farm to a tier whose card has a blank frame.

## Steps

1. **Read** the target note(s) from the vault (PowerShell, raw).
2. For each: parse front matter + body, compute the `id`, and check
   `producers.json` for that `id`.
3. **New** → append a full record (template field order; match existing entries).
   **Existing** → edit only the changed fields in place.
4. Apply the gating rules above (tier, practice_confirmed, logo, IG/website).
5. **Write the `connect` block** when the note has `connect: true`, per *The
   Connect block, from the same note*. Check the consent gate before writing a
   channel. Skip this entirely when the key is absent or false: that producer
   is map only, and an existing block stays as it is.
6. **Validate** the JSON (`ConvertFrom-Json` in PowerShell) — confirm count and
   the changed producer's values. Then run the `date_added` check, which is the
   one mistake that fails silently (the key is already on every record, so
   leaving it null is not an error, the producer just goes on the map having
   never been new):

   ```
   powershell -NoProfile -ExecutionPolicy Bypass -File check-new-producers.ps1
   ```

   It exits 0 when nothing is missing, and prints who is glowing as New this
   week. **Do not commit on a non-zero exit** — go back and set the date. It
   compares against the committed copy, so it only sees a record while it is
   still uncommitted: run it before the commit, not after.

   Then check the encoding, before the same commit:

   ```
   powershell -NoProfile -ExecutionPolicy Bypass -File check-encoding.ps1
   ```

   **Never edit `producers.json` by loading it into PowerShell and writing it
   back.** `Get-Content` without `-Encoding UTF8` reads it as Windows-1252, and
   `Set-Content` / `Out-File` write those wrong characters back out as UTF-8,
   so every fada in the file turns to mojibake and a BOM appears at the top.
   This matters more here than anywhere: a sync writes Irish names and places.
   Change only the bytes you mean to change, with `perl -0777 -i -pe` or
   `sed -i` from the Bash tool. Reading in PowerShell is fine with
   `-Encoding UTF8` as long as nothing is written back. **Do not commit on a
   non-zero exit.**
7. **Bump** `service-worker.js` cache `provenance-vNNN` → `NNN+1`. If you also
   touched `connect.js`, bump its `?v=N` on every page that loads it.
8. **Commit + push** (`producers.json`, `service-worker.js`, any new image), then
   confirm the GitHub Pages deploy went live (poll the live service-worker for the
   new version).
9. **Write back** to the Obsidian note — always, on every successful add or
   update: set `Listed: Yes` so the user's tracking stays accurate. Preserve the
   rest of the note (front matter order and body) and its UTF-8 encoding.
10. **Report**: what was added/changed, restate any drafted description for the
    user to edit, and flag anything left off by rule (Instagram/website/where-to-buy
    held for Featured; practice held because `practice_confirmed` was false).
    **Say explicitly whether they went on Connect as well as the map**, and if
    not, why: no `connect: true`, or no consent so the channel was held.

## Directions (opt-in, never the default)

**An Eircode on the note is never a request for one.** Two things, and only
these two, turn directions on:

1. **`directions: yes` on a note the producer sent themselves.** The Zite app asks
   the producer "Include directions to your farm?" in their own words, so a yes
   there is the producer's own decision and is enough. Added 2026-11-05, when
   the form started asking.
2. **The user asking**, as before.

**A note the producer did not send never gets directions**, whatever the field says,
because nobody asked the farmer. Leave it off, say in your report that you held
it and that the Eircode is on file.

This was the default for Verified until September 2026 and was flipped after the
user removed it from six producers in a row. The reason is that most of these
Eircodes are a family home, not a shop. A Directions button invites a stranger
to drive to a farmer's house, and only the producer can decide they want that.
**That reason is why a producer's own yes now satisfies it**: the question is
being put to the person it affects. The map's job is still to say who they are
and what they make, not where to find them uninvited.

Still use the Eircode to sanity-check the town and county. That never touches
the card.

When either of those two things is true, build a Google Maps link
`https://maps.google.com/?q=<EIRCODE>` (spaces → `+`) and set it as the
**`directions`** field in producers.json. **The field is `directions`, not
`map_link`.** `index.html` reads `p.directions` to render the Directions
button; a link written to `map_link` renders nothing.

Twelve producers carried a directions link when this flipped. They were left
alone. Removing one is a per-producer request, not a sweep.

## Verification updates specifically

A verification usually means the note changed `tier` to `Verified` , filled in
`practice` + `practice_confirmed: true`, and improved the description. Apply those
(tier → `verified`, set the confirmed practice pill, use the description as
written, set the town) and keep Instagram/website/where-to-buy null — those stay
Featured-only. Mention to
the user that those paid-tier fields were captured in your notes but won't display
until Featured.

## Related

- `add-producer` skill — for adding a producer from details pasted directly into
  chat (not from a vault note). Overlaps on the producers.json record shape and
  the tier/photo rules; this skill is the Obsidian-driven path.
- Tier model, pin colours, practice pills, photo rule: `CLAUDE.md`.
