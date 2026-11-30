/* Provenance Connect, layer two: availability.
   ────────────────────────────────────────────────────────────────────────
   What a producer currently has, in their own words. An item may carry a
   count (`qty`, since 2026-10-30). A count is only as true as the date beside
   it, so wherever a count or a sold-out mark shows, `updated` shows too.

   Two sources, in order of precedence:

   1. A published Google Sheet fed by a Google Form. This is the live one.
      The producer edits their list in our own editor (/producer/edit/), which
      posts to the Form, which appends a row to the Sheet, which every profile
      page reads on load. No backend of ours, no credentials in the page, and
      an update is public on the next page load.

   2. The `connect` object on the producer's record in producers.json. The
      fallback, and what Provenance can always set by hand.

   Unconfigured or unreachable, (1) is skipped in silence and (2) renders. The
   feature therefore works before the Sheet exists and upgrades to live
   producer editing the moment it does, with no code change — only
   connect-source.json.

   Loaded as <script src="/connect.js?v=N"></script>. Bump N with the service
   worker cache, because the worker is cache-first for anything that is not a
   page. */

/* Past this many days without an update, the list stops claiming the present
   tense: the heading softens from "Available now" to "Last listed". This is
   the whole honesty mechanism that replaces stock counts, so it is one
   constant in one place. */
var CONNECT_FRESH_DAYS = 21;

var CONNECT_SOURCE = null;   // connect-source.json, once fetched
var CONNECT_LIVE = {};       // { producerId: { available, updated } }

/* ── analytics ───────────────────────────────────────────────────────────
   One funnel for every event on the map, so the tool can be swapped without
   touching a single call site. Three destinations, all optional:

     1. GA4, when gtag is on the page.
     2. window.PV_TRACK, if a page defines one. The hook for any other
        script — Plausible, Fathom, a tag manager, anything.
     3. events_endpoint in connect-source.json, posted with sendBeacon. Point
        it at a Google Apps Script web app and Provenance owns its own event
        log in a Sheet, the same shape as the availability one, with no
        backend to run.

   Event NAMES are fixed and few; the producer goes in a PARAMETER. The old
   pattern here was gtag('event', slug + '-share'), one event name per farm,
   which walks straight into GA4's 500-name ceiling at 106 producers and
   climbing. Nothing here carries anything personal: an id, a tier, a county,
   a surface. */
var PV_EVENT_QUEUE = [];
var PV_ENDPOINT_READY = false;

/* ── the two buttons that matter get a named event each ──────────────────
   GA4 will not break an event down by a parameter until that parameter is
   registered as a custom dimension in the property's admin, and that is a
   thing only the account owner can do. Until it is done, `producer` is
   collected but invisible: the report says "order_click 43" and will not say
   for whom.

   The one dimension that splits in every GA4 report with no setup at all is
   the event NAME. So the two commercial buttons — the WhatsApp press and the
   Order press — fire a SECOND event carrying the producer in its name, e.g.
   `order_click_rathphelan_farm`. Those appear in Reports → Engagement →
   Events on their own, immediately, with no configuration.

   Deliberately only these two. The pattern is what blows GA4's 500-event-name
   ceiling if applied to everything, which is the bug this file already fixed
   once. Two names per Connect producer leaves room for roughly 240 farms on
   Connect before the cap is in sight, and registering the custom dimensions
   removes the need for these entirely. */
var PV_NAMED_PER_PRODUCER = { connect_click: 1, order_click: 1 };

function pvEventName(name, producer) {
  return (name + '_' + String(producer || ''))
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/_$/, '')
    .toLowerCase()
    .slice(0, 40);            // GA4 caps an event name at 40 characters
}

function pvTrack(name, params) {
  var p = {};
  for (var k in (params || {})) {
    if (!Object.prototype.hasOwnProperty.call(params, k)) continue;
    var v = params[k];
    if (v === null || v === undefined || v === '') continue;
    p[k] = (typeof v === 'boolean') ? (v ? 'yes' : 'no') : v;
  }
  if (typeof gtag === 'function') {
    try { gtag('event', name, p); } catch (e) {}
    // The same press, named for the farm, so it is readable without setup.
    if (PV_NAMED_PER_PRODUCER[name] && p.producer) {
      try { gtag('event', pvEventName(name, p.producer), p); } catch (e) {}
    }
  }
  if (typeof window.PV_TRACK === 'function') { try { window.PV_TRACK(name, p); } catch (e) {} }
  // Not duplicated to the beacon: the raw log has the producer in its own
  // column already, and a second row would double every count.
  pvBeacon(name, p);
}

function pvBeacon(name, p) {
  if (!PV_ENDPOINT_READY) {
    if (PV_EVENT_QUEUE.length < 40) PV_EVENT_QUEUE.push([name, p]);
    connectLoadSource().then(pvFlush);
    return;
  }
  var url = CONNECT_SOURCE && CONNECT_SOURCE.events_endpoint;
  if (!url) return;
  var body = JSON.stringify({ event: name, at: new Date().toISOString(), page: location.pathname, params: p });
  try {
    if (navigator.sendBeacon) {
      navigator.sendBeacon(url, new Blob([body], { type: 'text/plain;charset=UTF-8' }));
    } else {
      fetch(url, { method: 'POST', mode: 'no-cors', keepalive: true, body: body });
    }
  } catch (e) { /* an event is never worth an error on the page */ }
}

function pvFlush() {
  if (PV_ENDPOINT_READY) return;
  PV_ENDPOINT_READY = true;
  var q = PV_EVENT_QUEUE; PV_EVENT_QUEUE = [];
  q.forEach(function (e) { pvBeacon(e[0], e[1]); });
}

/* The shape every producer event carries, so reports can be sliced the same
   way whatever the surface. */
function pvProducer(p, extra) {
  var o = {
    producer: (p && p.id) || '',
    producer_name: (p && p.name) || '',
    tier: (p && p.tier) || 'discovered',
    county: (p && p.county) || ''
  };
  for (var k in (extra || {})) if (Object.prototype.hasOwnProperty.call(extra, k)) o[k] = extra[k];
  return o;
}

/* Numbers are written as dialled and normalised to an international form.
   The map covers all thirty-two counties, so a leading zero is not always
   Irish: a Republic mobile dialled is 08x plus seven digits, ten in all, while
   a UK one is 07 plus nine, eleven in all. That length is the reliable tell,
   and without it a Derry or Antrim number would be silently turned into a
   Republic number that does not exist. Anything already written in
   international form (+44..., +353..., 00353...) is left as it is, which is
   the safest way to record a number from outside the Republic. */
/* Follow: a link to the community sign-up form, with the farm appended so one
   form serves every farm and each submission says which farm it was for. It
   collects an email address, never a push subscription (decided 2026-10-29).
   The address lives here, not in a page, because the map card and the shared
   profile both offer Follow (moved from producer/index.html on 2026-11-29),
   and so does the rule that it is a Connect Tier 1 benefit: the updates are
   what a Tier 1 farm has bought, and a free list is never updated. Leave the
   address empty and Follow renders nowhere, because a button that collects
   nothing is worse than no button. */
var PV_FOLLOW_FORM = 'https://connectinterest.zite.so';
function pvFollowUrl(p) {
  if (!PV_FOLLOW_FORM || !p || !(Number(p.connect_tier) >= 1)) return '';
  return PV_FOLLOW_FORM + (PV_FOLLOW_FORM.indexOf('?') < 0 ? '?' : '&') +
    'producer=' + encodeURIComponent(p.id) + '&farm=' + encodeURIComponent(p.name);
}
/* The line under the Follow button, said once. It names the community, not a
   per-farm list, and claims no frequency (reworded 2026-11-17), so nothing in
   it is a promise that can quietly stop being kept. */
function pvFollowNote(p) {
  return 'Join the community to receive farm updates, beginning with ' + p.name + '.';
}

function connectWhatsapp(number, name) {
  if (!number) return '';
  var d = String(number).replace(/[^0-9+]/g, '');
  var explicit = d.charAt(0) === '+' || d.slice(0, 2) === '00';
  if (d.charAt(0) === '+') d = d.slice(1);
  if (d.slice(0, 2) === '00') d = d.slice(2);
  if (!explicit && d.charAt(0) === '0') {
    if (d.length === 11 && d.slice(0, 2) === '07') d = '44' + d.slice(1);
    else d = '353' + d.slice(1);
  }
  if (!/^\d{9,15}$/.test(d)) return '';
  return 'https://wa.me/' + d + '?text=' + encodeURIComponent(
    "Hi, I found your farm on the Provenance Map. I'd like to ask about your produce.");
}

function connectDays(updated) {
  if (!updated) return null;
  var d = new Date(String(updated).slice(0, 10) + 'T00:00:00');
  if (isNaN(d.getTime())) return null;
  return Math.floor((Date.now() - d.getTime()) / 86400000);
}

function connectWhen(days, updated) {
  if (days === null) return '';
  if (days <= 0) return 'Updated today';
  if (days === 1) return 'Updated yesterday';
  if (days <= 7) return 'Updated this week';
  if (days <= 14) return 'Updated last week';
  var d = new Date(String(updated).slice(0, 10) + 'T00:00:00');
  return 'Updated ' + d.getDate() + ' ' + ['January','February','March','April','May','June',
    'July','August','September','October','November','December'][d.getMonth()];
}

/* The effective list for a producer: the live row if there is one, otherwise
   whatever the record carries. */
function connectFor(producer) {
  if (!producer) return null;
  var live = CONNECT_LIVE[producer.id];
  var base = producer.connect || null;
  if (live && live.available && live.available.length) {
    // The sheet carries names and notes. The buying options and the produce
    // photos stay on the record, matched back by name, because a producer
    // types a list in a box and does not re-type those every week.
    var keep = {};
    ((base && base.available) || []).forEach(function (a) {
      if (a && a.name) keep[String(a.name).toLowerCase().trim()] = a;
    });
    var merged = live.available.map(function (a) {
      var was = keep[String(a.name).toLowerCase().trim()];
      if (!was) return a;
      return { name: a.name, note: a.note || was.note, options: was.options, photo: was.photo };
    });
    return {
      active: true,
      channel: (base && base.channel) || (producer.whatsapp ? { type: 'whatsapp', value: producer.whatsapp } : null),
      order_url: (base && base.order_url) || '',
      updated: live.updated,
      intro: (base && base.intro) || '',
      full_intro: !!(base && base.full_intro),
      /* Record-level config, not part of the weekly list: a producer types
         names and notes into a box, they do not re-type their delivery terms
         or their group headings every week. Same reasoning as the options and
         photos merged back above. */
      terms: (base && base.terms) || '',
      groups: (base && base.groups) || [],
      source: (base && base.source) || '',
      available: merged,
      plus: (base && base.plus) || {},
      origin: 'live'
    };
  }
  if (!base || base.active === false) return null;
  var b = {};
  for (var k in base) if (Object.prototype.hasOwnProperty.call(base, k)) b[k] = base[k];
  if (!b.channel && producer.whatsapp) b.channel = { type: 'whatsapp', value: producer.whatsapp };
  /* `origin`, not `source`. This used to be written to `source`, which is the
     author's "listed from their own website" line, so every record-backed
     farm rendered the literal word "record" under its produce list and the
     real line was destroyed on the way through. Nothing reads this marker;
     it is kept because knowing which of the two sources answered is worth
     having. */
  b.origin = 'record';
  return b;
}

/* null when there is nothing worth showing. */
function connectState(producer) {
  var c = connectFor(producer);
  if (!c) return null;
  var items = (c.available || []).filter(function (a) { return a && a.name; });
  if (!items.length) return null;
  var days = connectDays(c.updated);
  var fresh = days !== null && days <= CONNECT_FRESH_DAYS;
  return {
    items: items,
    days: days,
    fresh: fresh,
    updated: c.updated || '',
    when: connectWhen(days, c.updated),
    heading: fresh ? 'Available now' : 'Last listed',
    intro: c.intro || '',
    /* Set when the intro tells the whole story, so the shorter map
       description is not quoted again further down the profile. */
    full_intro: !!c.full_intro,
    /* How collection and delivery work at this farm, said once. It used to
       hang off every item, which meant reading "collection only" fifteen
       times down a list of cuts. Per-item `fulfilment` survives for the
       genuine exception. */
    terms: c.terms || '',
    /* Where the list came from, when it did not come from the farm. The page
       tells people each farm submits its own list weekly, so a list built
       from a producer's own shop has to say so rather than borrow the
       credibility of a submission that never happened. */
    source: c.source || '',
    /* Headings inside the list, each with a line of its own. A beef farm
       sells two quite different things - a box you can order and a cut you
       have to call out for - and running them together as one list of
       twenty-three items says neither clearly. [{ name, note }], and an item
       joins one with `group: "<name>"`. A farm with no groups renders as one
       plain list, which is most of them. */
    groups: (c.groups || []).filter(function (g) { return g && g.name; }),
    /* Photographs that belong to the whole list rather than to one item,
       under one line of their own. Rathphelan's three freezer shots are a
       quarter, a half and a whole animal: captioning each one separately
       said less than one line saying all three are available, and the
       animals are not a product on the list any more. { note, photos[] },
       and the photos are plain paths because nothing captions them. */
    gallery: (c.gallery && c.gallery.photos && c.gallery.photos.length) ? c.gallery : null,
    channel: connectChannel(producer, c),
    /* The second button. Connect is a conversation; Order is wherever the
       farm actually takes money, which is their own shop, never ours. */
    order: connectOrder(producer, c)
  };
}

function connectOrder(producer, c) {
  c = c || {};
  /* "order": false turns the shop route off for a farm that wants every
     order to come through the conversation instead. It is a separate key
     from order_url on purpose: blanking the url would only fall through to
     the record's website, and throwing the url away would lose the address
     for when it is wanted again. */
  if (c.order === false) return null;
  var url = c.order_url || producer.website || '';
  if (!url) return null;
  return { url: url, label: c.order_label || 'Order' };
}

/* The one button, pointing wherever the producer chose. */
function connectChannel(producer, c) {
  c = c || connectFor(producer) || {};
  var ch = c.channel || (producer.whatsapp ? { type: 'whatsapp', value: producer.whatsapp } : null);
  if (!ch || !ch.value) return null;
  var v = String(ch.value);
  if (ch.type === 'whatsapp') { var u = connectWhatsapp(v, producer.name); return u ? { url: u, label: 'Connect', kind: 'whatsapp' } : null; }
  if (ch.type === 'website')  return { url: v, label: 'Connect', kind: 'website' };
  if (ch.type === 'phone')    return { url: 'tel:' + v.replace(/[^0-9+]/g, ''), label: 'Call the farm', kind: 'phone' };
  if (ch.type === 'email')    return { url: 'mailto:' + v, label: 'Email the farm', kind: 'email' };
  return null;
}

/* One typed line from the editor or the Form becomes one item. A dash or a
   pipe splits the name from an optional note, so "Beef boxes — ready Friday"
   reads correctly. There is deliberately nowhere for a number to go. */
function connectParseLine(line) {
  var s = String(line == null ? '' : line).trim();
  if (!s) return null;
  var m = s.match(/^(.*?)\s+(?:—|–|--|\||:)\s+(.*)$/);
  if (m && m[1].trim()) return { name: m[1].trim(), note: m[2].trim() };
  return { name: s };
}
function connectParseList(text) {
  return String(text == null ? '' : text).split(/\r?\n/).map(connectParseLine).filter(Boolean);
}
function connectToText(items) {
  return (items || []).filter(function (a) { return a && a.name; })
    .map(function (a) { return a.note ? a.name + ' — ' + a.note : a.name; }).join('\n');
}

/* ── the live source ─────────────────────────────────────────────────────
   connect-source.json holds the Sheet and Form ids. Empty values mean the
   Sheet does not exist yet, which is a normal state, not an error. */
function connectLoadSource() {
  if (CONNECT_SOURCE) return Promise.resolve(CONNECT_SOURCE);
  var base = (document.querySelector('script[src*="connect.js"]') || {}).src || '';
  var root = base ? base.replace(/connect\.js.*$/, '') : '/';
  return fetch(root + 'connect-source.json?v=' + Date.now(), { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) { CONNECT_SOURCE = j || {}; return CONNECT_SOURCE; })
    .catch(function () { CONNECT_SOURCE = {}; return CONNECT_SOURCE; });
}

/* Reads the published Sheet through the gviz endpoint, which needs no API key
   and no token — only that the Sheet is shared so anyone with the link can
   view it. The newest row per farm wins; Form responses are append-only, so
   an edit is a new row and a removal is a shorter list. */
function connectLoadLive() {
  return connectLoadSource().then(function (src) {
    if (!src || !src.sheet_id) return {};
    var url = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(src.sheet_id) +
      '/gviz/tq?tqx=out:json&headers=1' +
      (src.sheet_name ? '&sheet=' + encodeURIComponent(src.sheet_name) : '');
    return fetch(url, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (text) {
        var m = text.match(/setResponse\(([\s\S]*?)\);?\s*$/);
        if (!m) return {};
        var data = JSON.parse(m[1]);
        var cols = ((data.table || {}).cols || []).map(function (c) { return String(c.label || '').toLowerCase().trim(); });
        var iFarm = connectFindCol(cols, ['farm', 'producer', 'farm id', 'producer id', 'id']);
        var iList = connectFindCol(cols, ['available', 'available now', 'what do you have', 'produce']);
        var iTime = connectFindCol(cols, ['timestamp', 'time', 'date', 'submitted']);
        if (iFarm < 0 || iList < 0) return {};
        var out = {};
        ((data.table || {}).rows || []).forEach(function (row) {
          var cells = row.c || [];
          var farm = connectCell(cells[iFarm]);
          var list = connectCell(cells[iList]);
          if (!farm) return;
          farm = farm.trim();
          var stamp = iTime >= 0 ? connectStamp(cells[iTime]) : null;
          var prev = out[farm];
          if (prev && prev.stampMs != null && stamp != null && stamp <= prev.stampMs) return;
          out[farm] = {
            available: connectParseList(list),
            updated: stamp != null ? new Date(stamp).toISOString().slice(0, 10) : '',
            stampMs: stamp
          };
        });
        CONNECT_LIVE = out;
        return out;
      })
      .catch(function () { return {}; });
  });
}

function connectFindCol(cols, names) {
  for (var i = 0; i < cols.length; i++) {
    for (var j = 0; j < names.length; j++) {
      if (cols[i] === names[j] || cols[i].indexOf(names[j]) === 0) return i;
    }
  }
  return -1;
}
function connectCell(cell) { return cell && cell.v != null ? String(cell.v) : ''; }
/* gviz hands back dates as the literal string "Date(2026,8,24,10,30,0)". */
function connectStamp(cell) {
  if (!cell) return null;
  var v = cell.v;
  if (v instanceof Date) return v.getTime();
  var s = String(v == null ? '' : v);
  var m = s.match(/^Date\((\d+),(\d+),(\d+)(?:,(\d+),(\d+),(\d+))?\)$/);
  if (m) return new Date(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
  var d = new Date(s);
  return isNaN(d.getTime()) ? null : d.getTime();
}

/* Shared markup for the list. Each page brings its own CSS.
   An item can carry `options` — the brackets an animal is sold in, quarter,
   half, whole or individual cuts — a `fulfilment` line saying how it is
   actually got (collection, delivery, and what delivery costs), and a
   `photo`, which is a path from the site root so it resolves the same from
   any page depth. All three are optional.

   `fulfilment` exists because carriage does not scale down: a courier charges
   the same to move one steak as a box, so a farm can post a box and cannot
   post a steak. Saying so per item is the difference between the page being
   useful and the page being wrong. */
function connectListHTML(items, escFn, opt) {
  var e = escFn || function (s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  };
  /* The Connect page passes { photos: false }: it is a directory of farms and
     what they have, and the produce photographs belong on the farm's own page
     where there is room for them. Not rendered rather than hidden, so nothing
     is downloaded to be thrown away. */
  var withPhotos = !(opt && opt.photos === false);
  /* Items past this index are marked is-extra and hidden by the stylesheet
     until the list is opened. The marking happens here and the hiding in
     CSS, so a page that does not opt in renders every item as before. */
  var after = (opt && opt.collapseAfter) || 0;
  return items.map(function (a, i) {
    var opts = (a.options || []).filter(Boolean);
    var photo = (withPhotos && a.photo) ? '<span class="a-photo"><img src="' + e(a.photo) + '" alt="' + e(a.name) + '" loading="lazy" /></span>' : '';
    /* `sold_out` is a yes or no, never a number, so it does not reopen the
       counting the whole layer is built to avoid. It lets a farm show the full
       range it produces while being straight about what is off today, which
       matters most for the farms that sell by the animal and go quiet between
       batches. */
    var out = a.sold_out ? '<span class="a-out">Sold out</span>' : '';
    /* `qty` is a stock count, added 2026-10-30 at the user's direction. It
       reverses the layer's founding rule, which was what do you have and
       never how many, on the grounds that a weekly update is worth more
       when it says how much is left. It is only as true as its date, so it
       lives or dies by `updated` being right: a stale count is worse than
       no count, where a stale list was only vague. Sold out still wins over
       it, because a farm that forgets to zero a number should not keep
       advertising stock. */
    var qty = (!a.sold_out && a.qty) ? '<span class="a-qty">' + e(a.qty) + ' available</span>' : '';
    var cls = [];
    if (a.sold_out) cls.push('is-out');
    if (after && i >= after) cls.push('is-extra');
    return '<li' + (cls.length ? ' class="' + cls.join(' ') + '"' : '') + '>' + photo + '<span class="a-txt">' +
      '<span class="a-name">' + e(a.name) + '</span>' + out + qty +
      (a.note ? '<span class="a-note">' + e(a.note) + '</span>' : '') +
      (opts.length ? '<span class="a-opts">' + opts.map(function (o) { return '<span>' + e(o) + '</span>'; }).join('') + '</span>' : '') +
      (a.fulfilment ? '<span class="a-fulfil">' + e(a.fulfilment) + '</span>' : '') +
      '</span></li>';
  }).join('');
}

/* The list, split under its groups. Each group gets a heading and its own
   line — which is where "these cuts are collection only, not to order" gets
   said, right on top of the cuts rather than once at the top of the page
   where it is read and forgotten. Items with no group, or a farm with no
   groups at all, fall through to one plain list. */
function connectGroupedHTML(items, groups, escFn, opt) {
  var e = escFn || function (s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  };
  if (!groups || !groups.length) return connectListWrap(items, e, opt);
  var html = '', used = {};
  groups.forEach(function (g) {
    /* A group takes its items either by naming them (`group` on the item) or
       by a `match` rule, which saves putting a line on all forty-odd items
       when the split is the one that already exists: `profile_only` is the
       detail a farm keeps on its own page, `listed` is what the directory
       carries. */
    var mine = (g.match === 'profile_only')
      ? items.filter(function (a) { return !!a.profile_only; })
      : (g.match === 'listed')
        ? items.filter(function (a) { return !a.profile_only; })
        : items.filter(function (a) { return a.group === g.name; });
    if (!mine.length) return;
    mine.forEach(function (a) { used[a.name] = true; });
    html += '<div class="avail-group">' +
      '<p class="avail-group-name">' + e(g.name) + '</p>' +
      (g.note ? '<p class="avail-group-note">' + e(g.note) + '</p>' : '') +
      connectListWrap(mine, e, opt) + '</div>';
  });
  var rest = items.filter(function (a) { return !used[a.name]; });
  if (rest.length) html += connectListWrap(rest, e, opt);
  return html;
}

/* Long lists open rather than run on. Lisnahay carries 33 items, New Leaf
   24 and Moyletra 23, which came to roughly four phone screens of produce
   before the Connect button appeared. People are on that page to reach the
   farm, not to read a butcher's counter, so a list over `collapseAfter`
   shows that many and offers the rest behind a press.

   One rule for every farm, so it needs no data work per producer and keeps
   working as new ones join. A page that passes no `collapseAfter` gets the
   full list exactly as before, and the button is only written when there is
   actually something hidden behind it. */
function connectListWrap(items, e, opt) {
  var after = (opt && opt.collapseAfter) || 0;
  var hidden = after > 0 && items.length > after;
  return '<ul class="avail' + (hidden ? ' is-collapsed' : '') + '">' +
    connectListHTML(items, e, opt) + '</ul>' +
    (hidden ? '<button type="button" class="avail-more">Show all ' + items.length + '</button>' : '');
}

var CONNECT_ICON = '<svg viewBox="0 0 24 24"><path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L4 21l1.6-4.4A8.5 8.5 0 1 1 21 12z"/></svg>';

/* ── Confirmed attributes ─────────────────────────────────────────────────
   An icon and a label, not a middot run. Most producers carry exactly one
   attribute, and a lone line of small caps had nothing to anchor it, which
   is what made it read as an afterthought.

   The glyphs are drawn in the same stroke language as the practice sprout
   already on the card: 24 box, 1.4 weight, round caps, no fill. They stay a
   single muted colour on purpose. Colouring them by vocabulary group was
   considered and dropped, because gold and teal directly under the practice
   line compete with it, and the practice line is meant to be the warmest
   thing on the card.

   Lives here rather than in a page because the map card and the shared
   profile both render it, and two copies drift. The visit record on a
   Highlighted page keeps the plain comma list: that is reference data, not
   a display of marks.

   Keys must match the vocabulary in CLAUDE.md exactly. An unknown value draws
   a plain confirmed tick rather than rendering bare. */
var PV_ATTR_FALLBACK = '<path d="M5 12.6l4.6 4.6L19 7.4"/>';

var PV_ATTR_ICONS = {
  'Grass Fed':
    '<path d="M12 21V11.5"/><path d="M12 14.5c-2.6-1.2-4.2-3.8-4.2-7 2.6.6 4.2 2.8 4.2 7z"/>' +
    '<path d="M12 14.5c2.6-1.2 4.2-3.8 4.2-7-2.6.6-4.2 2.8-4.2 7z"/><path d="M7.5 21h9"/>',
  'Free range':
    '<path d="M20 7.2c-1.2 0-2 .6-2.4 1.4-1.2-1.2-3-1.4-4.6-.8C9.8 9 8 12.2 8 15.2c0 1-.6 2-2 2.6 ' +
    '1.6.8 3.4.8 5 .2 3.4-1.2 6-4.6 6-8.4 0-.6.4-1 1-1 .8 0 1.6-.6 2-1.4z"/>' +
    '<circle cx="16.9" cy="9.1" r=".55" style="fill:currentColor;stroke:none"/>',
  'Pasture raised':
    '<path d="M3 20h18"/><path d="M6 20c0-3.2 1-5.2 2-6.4M9.5 20c0-4.4 1.8-6.8 3-8' +
    'M14.5 20c0-4 1.2-6 2.2-7.2M18.5 20c0-2.6.2-3.8 1-4.8"/>',
  'Chemical Free':
    '<path d="M12 4c3 4 5 6.5 5 9a5 5 0 0 1-10 0c0-2.5 2-5 5-9z"/><path d="M5 19.5L19 4.5"/>',
  'Native / rare breed':
    '<path d="M7 11.5c0-2.8 2.2-4.8 5-4.8s5 2 5 4.8v1.8a5 5 0 0 1-10 0z"/>' +
    '<path d="M7 11.5C4.9 10.6 3.6 8.5 4 6.4c2-.2 3.3 1.4 3.7 3.2M17 11.5c2.1-.9 3.4-3 3-5.1' +
    '-2-.2-3.3 1.4-3.7 3.2"/><path d="M10.6 14.4h2.8"/>',
  'Native Irish Honey Bee':
    '<ellipse cx="12" cy="14.5" rx="3.6" ry="5"/><path d="M8.6 13h6.8M8.6 16.2h6.8"/>' +
    '<path d="M9.2 9.8C6.6 7.2 4 8.2 4.3 10.4 4.6 12.2 7 12.6 9.2 11.2"/>' +
    '<path d="M14.8 9.8C17.4 7.2 20 8.2 19.7 10.4 19.4 12.2 17 12.6 14.8 11.2"/>' +
    '<path d="M11 9.4V7.4M13 9.4V7.4"/>',
  /* Heritage breed and Pedigree breed exist because a Belted Galloway is a
     rare pedigree animal but a Scottish one: "Native / rare breed" would have
     read as a claim that it is Irish. Heritage variety is the seed and plant
     term and does not fit an animal, so neither was remapped. */
  'Heritage breed':
    '<path d="M5.6 11.6c0-1 .8-1.8 1.8-1.8h6.8c1 0 1.8.8 1.8 1.8V15H5.6z"/>' +
    '<path d="M16 11.4h2.4l1.6 1.3V15H16"/>' +
    '<path d="M7.4 15v4.6M10 15v4.6M12.9 15v4.6M15.5 15v4.6"/>' +
    '<path d="M5.6 11.9c-1.2.3-2 1.4-1.8 2.7"/>',
  'Pedigree breed':
    '<circle cx="12" cy="9.2" r="4.6"/><path d="M9.4 13.2L7.8 20.5l4.2-2.1 4.2 2.1-1.6-7.3"/>',
  'Heritage variety':
    '<path d="M12 21V9.5"/><path d="M12 9.5c0-2.2 1.1-3.9 2.8-5 .6 2.2-.5 4.1-2.8 5z"/>' +
    '<path d="M12 9.5c0-2.2-1.1-3.9-2.8-5-.6 2.2.5 4.1 2.8 5z"/>' +
    '<path d="M12 14c0-2.2 1.1-3.9 2.8-5 .6 2.2-.5 4.1-2.8 5z"/>' +
    '<path d="M12 14c0-2.2-1.1-3.9-2.8-5-.6 2.2.5 4.1 2.8 5z"/>',
  'Raw / unpasteurised':
    '<path d="M13.5 14.6V5a1.5 1.5 0 0 0-3 0v9.6a3.6 3.6 0 1 0 3 0z"/><path d="M4.5 20L19.5 4.5"/>',
  'Non-Homogenised':
    '<path d="M10 3.5h4V6l1.6 2.3c.3.4.4.9.4 1.4V19a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9.7' +
    'c0-.5.1-1 .4-1.4L10 6z"/><path d="M8 12.6h8"/>',
  'Plastic Free':
    '<path d="M10 3.5h4V6l1.6 2.3c.3.4.4.9.4 1.4V19a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9.7' +
    'c0-.5.1-1 .4-1.4L10 6z"/><path d="M4.5 20L19.5 4.5"/>'
};

/* Case and spacing are forgiven, so a record written "Native Irish Honey bee"
   still finds its glyph instead of silently falling back. */
var PV_ATTR_LOOKUP = (function () {
  var m = {};
  for (var k in PV_ATTR_ICONS) {
    if (Object.prototype.hasOwnProperty.call(PV_ATTR_ICONS, k)) {
      m[k.toLowerCase().replace(/\s+/g, ' ').trim()] = PV_ATTR_ICONS[k];
    }
  }
  return m;
})();

function pvAttrIcon(name) {
  var key = String(name || '').toLowerCase().replace(/\s+/g, ' ').trim();
  return '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    (PV_ATTR_LOOKUP[key] || PV_ATTR_FALLBACK) + '</svg>';
}

/* `esc` is passed in because each page has its own escaper. */
function pvAttrsHTML(attrs, esc) {
  var e = esc || function (s) { return String(s == null ? '' : s); };
  return (attrs || []).filter(Boolean).map(function (a) {
    return '<i class="attr">' + pvAttrIcon(a) + '<span>' + e(a) + '</span></i>';
  }).join('');
}
