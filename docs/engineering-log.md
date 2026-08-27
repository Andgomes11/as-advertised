# Engineering log

The rules engine and evaluation harness behind `as-advertised`: a verifier for
digital offers and negotiations.

This is the deterministic core of the product. Given an already-extracted case,
it applies the rules, classifies severity and confidence, and returns a
structured analysis with an auditable trail. It does not write the report, does
not talk to the user, and does no I/O.

```bash
npm install          # @anthropic-ai/sdk and zod, plus typescript and @types/node
npm test             # 378 tests, ~1s
npm run eval         # the 30 labelled cases from the validation spreadsheet
npm run eval -- --casos   # case by case, with the decision trail
npm run typecheck
npm run verificar -- print.png                  # screenshot → report
npm run verificar -- print.png --url https://…  # with the ad's link
npm run lote -- ./anuncios                      # alert rate over a folder
```

Node ≥ 22.6 (uses `--experimental-strip-types`, no build step).

---

## A note on the data in this log

This log was written against real scans. Before publishing it, every reference
to an identifiable third party was replaced, under a rule that is worth stating
because it shaped what you are about to read:

- **Natural persons never appear.** Several findings below turned on the name of
  a domain's registrant. For `.br` domains that registrant is frequently an
  identifiable individual, and printing a person's name beside the word
  *impostor* has no lawful basis under the Brazilian LGPD. Where the registrant's
  name carried the analytical point, the point is described and the name is not.
- **Brands in the victim role are named.** A company cited as the one being
  imitated is not harmed by the citation; the exposure is asymmetric.
- **Accused third-party domains are placeholders.** Every domain below that is
  described as an impostor, a squatter, a false positive, or a small shop in a
  measurement sample has been replaced by an invented domain **of the same
  morphological form** — same affix, same dropped letter, same TLD — so the rule
  being demonstrated still demonstrates something.

Each placeholder was checked against DNS **and** RDAP on 2026-08-27 and was
unregistered at that moment. That check was not ceremony: the first pass of
placeholders collided with **15 real registered domains**, four of which had no
DNS records at all and were caught only by RDAP. Any future registration of one
of these names is unrelated to this document and is not an accusation.

The engineering is the portfolio. The accusations are not.

---

## Why this exists before the interface

The filled-in validation spreadsheet holds 30 labelled cases — 15 problematic
and 15 legitimate — with 60 ground-truth claims, each carrying a verdict, a
rule, a source and a date. That is not just research: it is a regression suite.
The engine can run against it a hundred times a day while the rules change.

What can be measured today, serving nobody and touching no network: whether the
rule logic and the classification reach the right verdict when the evidence is
correct. It is the part of the product that has to be deterministic and
testable, and the part that does not change when the interface changes.

---

## Architecture

```
src/
  domain/          model and scales — depends on nothing
    types.ts         Severity, Confidence, ExtractedCase, RuleFinding, Aggravators
    escalas.ts       scale ordering, source strength → confidence
    classificacao.ts the 6 combination rules from Manual §8.4
  rules/
    regulatorias.ts  GOV-01..03, SAU-01..03, INV-01..03 — consult a source
    jornada.ts       J-01..05 — pure, no I/O
    oferta.ts        OFR-01..04 — ad against landing page
    fornecedor.ts    COM-01 and COM-03 — identifying who is selling
    registry.ts      rule selection by (category, claim type)
  sources/
    adapter.ts       the boundary: the engine asks, receives evidence
    destino.ts       reads the ad's landing page, via schema.org
    fixture-adapter.ts  replays the lookups recorded in the spreadsheet
  engine/
    analisar.ts      the pipeline: rules → classification → analysis
  app/
    verificar.ts     the composition: screenshot (+ link) → analysis. The one
                     place in the code that talks to the whole world at once
  discovery/
    candidatos.ts    generates domains that are candidates to impersonate a brand
  extractor/
    esquema.ts       the contract with the vision model — Manual §6
    extrair.ts       screenshot → ExtractedCase; the pure part is tested keyless
  eval/
    lote.ts          batch-mode aggregation — alert rate
    fixture.ts       loads the ground truth, separates input from verdict
    harness.ts       runs and compares
    relatorio.ts     formats
```

Three decisions worth explaining:

**The engine never does I/O.** Every lookup goes through `SourceAdapter`. That
lets the evaluation run without a network, lets each source evolve at its own
pace, and — most importantly — turns "source unavailable" into a first-class
state. A source that is down has to become "Not verified" in the report, never
an alert.

**One expensive family and three cheap ones, deliberately.** The regulatory
rules depend on external lookups and are async. The other three (`J-*`, `OFR-*`,
`COM-*`) are pure functions over structured fields: the Pix payee is not the
seller, the ad's price is the floor of a range, the site publishes no company
registration number. They consult nothing, run in milliseconds, and cover
marketplaces, WhatsApp and own-storefront sales, which the regulatory engine
cannot reach. They are the cheapest to build and probably the most useful.

**No free text decides a verdict.** The engine only looks at structured fields.
A signal that exists only in prose has to become a field before it can influence
a conclusion. That is why `Aggravators` is an interface and not a string.

---

## The OFR and COM families

They came out of three real ads, and the lesson was the same in all three:
**none of them fell into the categories the spreadsheet had trained.** Education,
immigration and retail — zero hits in GOV/SAU/INV. The 30 cases came from news
reports about scams, which arrive pre-classified; a feed ad is mostly ordinary
commerce.

### What the OFR rules catch that the rest of the engine does not

An ad showed "50 items" and "R$ 17.90" side by side, with "R$ 32.22" struck
through. The landing page published a range from R$ 17.90 to R$ 177.17 — R$ 17.90
is the box of **5** — and wrote, correctly, "**starting at** R$ 17.90".

Not one statement in the ad is false. The 50-item kit exists. The R$ 17.90 price
exists. The 44% exists. Run claim by claim against any official source and
everything comes back "Confirmed".

The deception lives in the **composition** and in the **omission** — CDC art. 37
§1 and §3 (the Brazilian Consumer Protection Code's provisions on misleading
advertising, which cover misleading by omission). The entire regulatory engine is
`claim → source → Confirmed/Contradicted`, and that is blind to this shape,
because there is no false claim to contradict. The `OFR-*` rules change the
question: instead of "is this true?", they ask "**is what was promised what is
being sold?**". No authority answers that, and both ends of the comparison are
already in the person's hands.

| Rule | Question | Candidate |
|---|---|---|
| `OFR-01` | is the headline price the price, or the floor of a range? | High |
| `OFR-02` | does the headline attribute cost the headline price? | High |
| `OFR-03` | is the struck-through price grounded in the destination? | Attention |
| `OFR-04` | does the advertised offer exist there? (CDC art. 30) | High |

`OFR-01` stays silent when the creative writes "starting at": advertising the
floor of a range is legitimate; what is not legitimate is omitting the
qualifier. `OFR-03` stops at Attention with Medium confidence on purpose — the
page was read today, and the ad may predate an honest price change.

### The COM rules, and the false positive they refuse

| Rule | Question | Candidate |
|---|---|---|
| `COM-01` | does the site publish a CNPJ or CPF? (Decree 7.962/2013, art. 2, I — the Brazilian e-commerce decree requiring sellers to publish their tax ID) | Attention |
| `COM-03` | is the ad's contact the one the site publishes? | context |

There was a `COM-02` (domain ownership). It was measured and removed — see
"What 50 small shops taught".

**There is no `COM-04` for domain age**: `enriquecer.ts` already treats it as
context, and promoting it to a rule would turn it into an accusation. `COM-02`
went to the same place after being measured — and the lesson is that this was
the right destination from the start for any signal that describes the
population instead of separating it.

### How the ad case comes out today

```
LEVEL: High | CONFIDENCE: High | ALERT: YES | traceable: true
determined by: OFR-01

 [OFR-01] Contradicted · High  The ad shows R$ 17.90 as if it were the price,
                               but on the page that is the lowest value of a
                               range reaching R$ 177.17.
 [COM-01] Contradicted · High  The site publishes neither CNPJ nor CPF.
 [COM-02] (context)            Domain registered to a natural person.
 [COM-03] (context)            Ad contact ≠ site contact.
```

The alert comes from `OFR-01` alone. The two contextual signals inform and do
not escalate — which is exactly the behaviour that makes them safe to switch on.

### The landing-page reader

`src/sources/destino.ts` fills the field those rules read. It follows the ad's
link and is wired into `enriquecer.ts`, alongside RDAP.

**The read is schema.org-based, not platform-based.** The page that started all
of this publishes:

```json
{"@type":"AggregateOffer","price":98.43,"lowPrice":17.9,"highPrice":177.17,"offerCount":21}
```

`AggregateOffer` with `lowPrice`/`highPrice` is what Shopify, Nuvemshop, VTEX,
WooCommerce and Dooca all emit — anyone who publishes a catalogue publishes it,
because it is what Google reads. Scraping each platform's internal JSON would be
more precise today and would break on every deploy of theirs.

**The parser's golden rule: never guess.** A storefront full of visible "R$" does
not become a price range; with no structured data the field stays empty and
`OFR-01` stays silent. For the same reason `ancora` is always empty — schema.org
has no struck-through-price field, and filling it from `price` would make
`OFR-03` accuse inflated discounts where there are none. And a tax ID only counts
if the check digit closes: an e-commerce page is full of 14-digit numbers, and
treating any of them as a published CNPJ would turn `COM-01` into noise.

**`obterTexto` identifies itself as a browser.** With `obterJson`'s honest
user-agent, the first shop read live returned 403 from the CDN and 200 with a
Chrome header. Since `indisponivel` never becomes an alert, every site behind a
WAF would silently degrade to "not verified" — erring on precisely the side that
never shows up in the metric. The APIs (RDAP, BrasilAPI) still get the honest UA.

### The ad case, end to end and live

Input: only what can be read off the screenshot. Nothing on the destination side
is typed by hand.

```
READ FROM PAGE (1.1 s)
  range              17.9 … 177.17
  offer located      true
  anchor             — (schema.org has no such field)
  published CNPJ     — (found: false)

LEVEL: High | CONFIDENCE: High | ALERT: YES | traceable: true
 [OFR-01] The ad shows R$ 17.90 as if it were the price, but on the page that is
          the lowest value of a range reaching R$ 177.17.
 [COM-01] The site publishes neither CNPJ nor CPF. Decree 7.962/2013.
 [COM-02] (context) Domain registered to a natural person.
```

### What the reader still cannot see

Three real limitations, measured in that case rather than estimated:

- **`OFR-02` stays silent.** Matching "50 items" to that variant's price needs
  the platform's variants API, which is not standardised. `highPrice` alone
  fires `OFR-01`, and that is what standard data allows.
- **`COM-03` stays silent.** The phone number was in the home page's
  `Organization`, not the product page's. The reader follows the ad's link,
  which points at the product. Reading the domain root as well is separate work.
- **`highPrice` can be lower than the real range.** That shop's internal JSON
  carried `max_price_range: 225.15`, against `highPrice: 177.17` in schema.org.
  We take the published figure as the record: it is what the merchant declares,
  and it is checkable by anyone. `OFR-01` is more conservative as a result.

---

## Brand surveillance

```bash
npm run vigiar -- "Magazine Luiza" --oficiais magazineluiza.com.br,magalu.com.br
```

This is the use of the engine that depends on no extractor, no ad library and no
consumer distribution: the customer is the brand, and the value is countable.

The engine already knew how to judge a domain somebody had already suspected.
What was missing was **finding** them — brand protection is, first of all, a
discovery problem. `discovery/` generates candidates (brand in another TLD,
commercial affix, dropped or doubled letter, homoglyph), resolves DNS, and
throws whatever answers into the engine with `entidadeMencionada` filled in,
which is what switches on `dominioIncompativel`.

Certificate Transparency would be better: it sees certificates actually issued
rather than guessing names. It was the first choice and it fell — `crt.sh`
returns 502 frequently, and certspotter's free API only lists subdomains of the
queried domain (it finds `shop.brand.example`, not `brand-deals.example`). Worth
revisiting as a complementary channel once there is a contract.

### Separating parked from active, and the false positive that nearly shipped

Finding is not enough: the customer needs to know where the clock is running.
`discovery/natureza.ts` classifies every live domain before any judgement of
content.

The order of decisions **is** the design, and each step exists because of a
mistake:

1. **Redirects to an official domain** → the brand's own defensive registration.
   Delivering that as a threat is delivering the customer to itself.
2. **Redirects to a third party** → the content read is the **destination's**.
   This step was born from a real false positive: a typo domain of Magazine
   Luiza's was classified as "active shop, urgent" when it redirects to
   `magazinevoce.com.br` — Magalu's **own** affiliate platform. The classifier
   saw real commerce because it was real commerce: the brand's. In a customer
   demo, that mistake ends the meeting.
3. **Parked**, before commerce — a parking page displays sponsored e-commerce
   links, and without that precedence every parked domain would become "active
   shop".
4. **Shop** — selling structure on the domain itself.

### The first real run

Against **Magazine Luiza**, 200 candidates, on 2026-08-25:

```
candidates generated   200
live in DNS             24   (12%)
active shops             0   ← urgent
parked, not trading      2   ← negotiation / UDRP
redirecting             14   ← see where before judging
unreachable              6
```

**Zero active fake shops** for Magalu. That is a result, not a failure: it is a
large brand with an active legal team. A less defended brand probably gives a
different number — and that is the next measurement, because **one brand is not
a sample**.

The finding is in the destinations:

| destination | domains |
|---|---|
| **`funilmonetiza.com`** | **9** |
| t.co | 2 |
| magazinevoce.com.br | 1 (the brand's legitimate affiliate) |
| `lnkq.io`, `inasz.com` | 1 each |

Nine typo domains, registered by **four different natural persons**, funnelling
into the same monetisation endpoint. That is an ecosystem map, not a domain
list — and it is more useful to the brand's legal team than any count.

### A short brand breaks the method

Second brand run, **Vivo**, and the result was worse than the first: three
"active shops", **three false positives**.

| domain | what it actually is |
|---|---|
| `vyo-travel.com` | an international hotel search engine |
| `vivo-hertel.com` | a German textile wholesaler |
| `tienda-vivo.com` | a Spanish-language Shopify store |

"Vivo" means *alive* in Portuguese, Spanish and Italian. The brand check was
concatenating the whole page without separators and searching for the substring,
so it matched inside *arquivo*, *positivo*, *exclusivo* — on any Latin-language
page.

Two fixes, and the second is the one that matters:

1. `invocaMarca` looks for the name **in the title and the headings**, by token
   and with a word boundary. "Shopvivo" is not "Vivo". An impostor puts the name
   in the title on purpose — it is what it needs to do in order to deceive, and
   it is what a legitimate business with a similar name does not do.
2. **A shop that does not invoke the brand stopped being a threat.** It becomes
   a "similarly named shop", its own bucket. Without that separation the summary
   said "3 active shops ← urgent" while the detail showed no imposture at all.

The product lesson is harder than the bug: **the method works for a distinctive
name and degrades for a short name or a common word.** "magazineluiza" generates
candidates that can only be imitation; "vivo" generates other people's
businesses worldwide. That segments who can be served.

### Confirmed impostures

Six brands, ~600 candidates each (Magazine Luiza, Vivo, KaBuM, Havaianas, Chilli
Beans, Granado). **Three active impostures, all under Havaianas**, all verified
by hand:

| domain | age | evidence |
|---|---|---|
| `havaianas-loja.shop` | 13 days | title *"Havaianas \| Flip Flops & Sandals Original From Brazil Since 1962"* |
| `havainas.shop` | 37 days | **title and headings identical** to the previous one |
| `havaianasoutlet.shop` | 49 days | empty `<title>`, headings with an unedited theme placeholder (*"HUGE SALE"*, *"This is an awesome video banner"*), 259 brand mentions in the body |

A fourth appeared once campaign affixes were added:

| domain | age | evidence |
|---|---|---|
| `havaianasoferta.com` | 80 days | WooCommerce, 235 brand mentions, and the heading writes *"it's havalanas"* — with an L. A clone with a typo in its own text. |

Six brands run; all four impostures are under Havaianas. Magazine Luiza, KaBuM,
Granado, Chilli Beans and Natura returned zero, even with Natura totalling 74
live domains and KaBuM 41.

### Platform subdomains: a real vector, a zero harvest

Brazilian scams frequently do not buy a domain — they host on someone else's
platform. `discovery/` generates `brand.myshopify.com`,
`brand-official.wixsite.com` and 12 more platforms.

Two properties change the cost of verification:

- **Wildcard DNS.** `thisdoesnotexist.myshopify.com` resolves. The cheap DNS
  filter does not work, so every candidate becomes an HTTP request. On Havaianas
  that took "live in DNS" from 30 to **100**, of which **61 were platform
  subdomains**.
- **There is no subdomain RDAP.** Age and registrant would be `myshopify.com`'s
  — querying would be worse than not querying, because it would fill the report
  with "10-year-old domain" for a shop created yesterday. `vigiar` skips RDAP on
  these and leaves `idadeDias` empty, which keeps the threat visible (absence of
  data does not absolve).

**Result: 61 subdomains probed, zero impostures.** All were unclaimed
placeholders. The vector is real — two redirect destinations already seen in the
runs were exactly this — but in this sample it cost 61 requests and returned
nothing. It is recorded as a known cost, not as a win.

The finding is not the count: **the first two are the same operator.** Same
WooCommerce template, same title, same headings, two domains. To the brand's
legal team that is one line of investigation, not three separate actions — and
it is the same shape of value the `funilmonetiza.com` funnel gave on Magalu.

All three in `.shop`, all under two months old. The pattern is legible.

### Brand collision: another limit of an ambiguous name

`vivo-eletro.shop` came up as a Vivo imposture and **is not**: it sells
smartphones from the Chinese *vivo*, a different global company of the same
name. For a Telefônica customer that is noise.

"Vivo" stacks all three problems at once — a common word in three languages, a
Brazilian telecom brand, and a Chinese electronics brand. An ambiguous name
cannot be served by this method, and that is a customer-qualification criterion,
not a bug to fix.

### Widening the TLD list did not increase the harvest

The three positives were all in `.shop`, and [Spamhaus](https://www.spamhaus.org/resource-hub/domain-reputation/spamhaus-presents-the-worlds-worst-top-level-domains/)
points at the same family (`.cfd`, `.top`, `.xyz`, `.icu`, `.sbs`, `.click`,
`.bond`, `.cam`) as having the highest abuse rates. The list went from 8 to 20
TLDs and the candidate cap from 200 to 1200.

**Result: the same three.** The surface grew — Natura went from 0 to 74 live
domains, KaBuM to 41 — and no new imposture appeared. The prediction that the
harvest would rise was wrong, and it is recorded because a measured wrong
prediction is worth more than an assumed right one.

The only new candidate, `havaianasloja.top`, was an **error page** — and it
exposed two real defects in the classifier:

- **One isolated commerce signal is not a shop.** The string `checkout` appears
  in JavaScript bundles and CSS class names. It now requires two independent
  signals, or one plus a visible price. The three confirmed impostures had two
  or three.
- **An error page is not content.** A title containing *error*, *404*, *not
  found* or *under maintenance* now becomes `inacessivel`, before any reading of
  commerce.

`--limite` stopped being the bottleneck: the generator exhausts between 518 and
694 candidates per brand because the permutations run out. Wider coverage needs
a **new strategy** — Certificate Transparency, Portuguese-language affixes,
third-party subdomains (`brand.other-shop.example`) — not a bigger number.

### The four mistakes that run cost

Each was found by checking a result by hand before believing it, and each became
a test.

| # | mistake | cause | fix |
|---|---|---|---|
| 1 | a Magalu typo domain as "active shop" | it was a redirect to `magazinevoce.com.br`, Magalu's **own** affiliate platform — the content read was the brand's | redirect destination decided before content is read |
| 2 | `vyo-travel.com`, `vivo-hertel.com`, `tienda-vivo.com` | "vivo" matched as a substring inside *arquivo*, *positivo*, *exclusivo* | name searched by token with word boundaries |
| 3 | `havaianasafrica.online` as an imposture | it is Havaianas South Africa — an 8-year-old distributor, `en-ZA`, prices in Rand | age separates distributor from impostor |
| 4 | **`havaianasoutlet.shop` slipped through** | fix #2 looked only at title and headings, and the fake shop had an empty title | brand density in the body, barred for short names |

The fourth is the most instructive: **containing a false positive created a
false negative, and precisely in the one case that mattered.** Both sides are now
pinned by tests.

### What this demonstrates, and what it does not

It demonstrates: an inventory of lookalike domains; an ecosystem map, twice
(nine Magalu domains funnelling into `funilmonetiza.com`; two Havaianas domains
sharing a template); and detection of active imposture with legitimate
distributors and homonyms separated out.

It does **not** demonstrate a detection rate. Three impostures across six brands
is not statistics — it is proof that the mechanism works, not of how often. Five
of the six brands returned zero, and there is no way to tell whether that is
because they are clean or because the method does not reach.

And the `.com` gap remains: a *thin* registry publishes no registrant, and that
is where much of Brazilian fraud lives. Note that the three impostures found
were in `.shop` — a cheap TLD with no registrant verification, exactly like
`.com`.

### Two gaps the pitch has to carry

**Age says cybersquatter, not phishing.** The domains with a repeated registrant
are 2,000 to 4,000 days old. Someone registering typos for nine years is
monetising lost traffic; that is not who builds a fake shop for Black Friday. It
still matters to the brand, but it is a **different product** — promising
takedown of live fraud and delivering a squatter inventory loses the customer on
the first report.

**In `.com` there is no registrant check.** A *thin* registry publishes no
registrant. No `.com` on the list comes out with an incompatible registrant, and
that is not because they are clean — half of Brazilian fraud lives there.
Solving it requires registrar WHOIS or a paid source.

**None of this is a verdict.** The output is a human review list.

### The `.com` gap was charging more than the text admitted

Writing that "in `.com` there is no registrant check" was not enough: the code
was discounting that absence in a place nobody looked. Found on 2026-08-26, in
the second run, by hand-checking a strange grouping.

Four Drogasil domains — `.net`, `.online`, `.site`, `.club` — came out as
`conteudo`, and `conteudo` has no detail block in the report: it disappears. All
four have **exactly the same age**, 2,183 days, and it was that grouping that
raised suspicion. RDAP explains the rest: `drogasilweb.net` registered at
2020-09-03T06:29:58Z and `drogasilweb.club` at 06:35:55Z the same day, same
registrar (GoDaddy), NS `domaincontrol.com`, renewed through 2027, registrant
redacted on both.

Six minutes apart is one shopping session. **The same registration date is a
legitimate signal of single ownership of a set of variants** — and it is blind
to intent: a brand defending itself and someone holding for resale register
identically. What separates them is what the domain does afterwards, and here it
parks.

Three chained defects, all of them subtracting findings:

1. **The 114-byte body.** `window.onload=function(){location.href="/lander"}` and
   nothing else. It clears the 50-byte floor, has no commerce signal, cites no
   provider: it fell through to the final `return`. The redirect is JavaScript,
   which an HTML reader does not execute. `alvoDeStubJs` now reads the target and
   the engine performs a second read — the stub becomes the redirect it is, and
   the destination is judged by rules that already existed.

2. **The lander does not identify itself.** It is an SPA with an empty
   `<div id="root">`; the only markers live in `<script>` attributes —
   `wsimg.com/parking-lander` and `ap:"parking"`. The `PARKING` list held
   `godaddy.com/forsale`, a string that does not appear on the page. Parking that
   monetises through ads never writes "for sale".

3. **The worst one, and it is accounting.** `parked, not trading` was
   `[parked, content].filter(incompatible)`, and `incompatible` requires a
   registrant different from the brand. A *thin* registry publishes no
   registrant — so **for every non-`.br` TLD the counter was structurally zero.**
   Even with the first two fixed, those four would have stayed out of the count.

The third fix preserves an asymmetry that matters: `parked` is **proof** of
holding and enters without depending on a registrant; `content` is **absence** of
proof and still requires an incompatible registrant. Without that second half,
every page the classifier failed to read would become "held" and the human
review list would become garbage. The grouping moved out of `vigiar.ts` into
`src/discovery/resumo.ts`, because inside the CLI there was no way to test it —
and that is exactly where the defect lived for a whole run.

Hand-checking the two remaining domains paid for a fourth variant:
`drogasilpromo.online` (203 days) was Hostinger parking — 32 KB of visible text,
no provider from the list, no sale offer, and "Parked Domain name" in the title.
Enumerating provider names does not scale; a title saying `parked` crosses
providers. The other, `dogasl.com` (3,347 days), is a dog-grooming salon in
Hamamatsu called "DOG ASIL" — a typo homonym, and the conservative path got it
right silently.

Drogasil, before and after, over the same 10 live domains:

| category | before | after |
|---|---|---|
| imitating the brand | 0 | 0 |
| parked, not trading | 0 | 5 |
| redirecting | 3 | 3 |

The line that did not change is the one that proves the fix: it adds
**inventory**, not accusation.

Two methodological consequences. First: `tools/rodada.sh` filtered output with
`sed -n '/^RESUMO/,$p'` and discarded the per-domain lines — those four would
have vanished from the file across 30 brands leaving no trace they ever existed.
The file is an audit trail; what it does not keep cannot be reclassified without
running everything again. Second: this defect degrades **towards fewer
findings**, the same direction as the `rdap.registro.br` degradation — the one
that reads as "everything is fine". A number that falls on its own deserves the
same suspicion as a number that rises.

### Sets registered on the same day

What made that case legible in ten seconds was no rule at all: it was the
repeated age in the list. The report now does it by itself, in its own block
(`conjuntosPorRegistro`, in `src/discovery/resumo.ts`).

Age in days is enough as a key — identical age **is** identical registration
date — and that avoids carrying an RDAP timestamp up to the reporting layer. The
registrant joins the key when the source publishes it, so that two known and
different registrants are never merged into a "single holder" by calendar
coincidence; domains with a published registrant also never mix with those
without, because grouping them would assert more than the source said. A set of
one does not appear.

Two design decisions worth recording:

**Its own block, after the categories.** A set **crosses** the categories on
purpose: the same holder can have one parked domain and another one selling, and
that crossing is what the brand needs to see. Marking the lines inside each
category would hide exactly that.

**The text carries the signal's blindness.** An identical date points at single
ownership of a set of variants and says nothing about intent — a brand defending
itself and someone holding for resale register identically. What decides is the
nature of each member. Without that caveat written into the block, it would
become accusation by calendar coincidence, which is the easiest false positive to
manufacture here.

### The other two single-holder signals

Drogasil's own output handed over the other two for free: `rogasl.com.br` and
`drogsil.com.br` have the **same published registrant** on different dates, and
both point at the **same destination** (`stvkq.com`). These are three lenses on
the same question, and `conjuntos()` applies them in order of evidential
strength:

| reason | why in that order |
|---|---|
| `destination` | directly observable on the page; does not go through RDAP, does not degrade under burst, does not vanish in a *thin* registry |
| `registrant` | names a holder, but depends on the source publishing it |
| `date` | the only one left when there is no registrant — and calendar coincidence exists |

A set contained in another already reported is not repeated: `{a,b}` by
destination inside `{a,b,c}` by registrant is the same news twice. The superset
stays, because it adds a member. On Drogasil this shows up directly — the two
`.com.br` domains come out as a set by **destination**, and the set by registrant,
which would hold the same two, is suppressed.

**The guard this function needs.** Several registries publish a *placeholder* in
the registrant field instead of omitting it — `REDACTED FOR PRIVACY`,
`Privacy service`, `GDPR Masked`, `Data Protected`. Grouping by that string would
assert "same holder" about domains that share only the same **privacy service**,
and in a report that rests on "nothing here is a verdict" that is the most
expensive assertion available to get wrong. A registrant matching the pattern is
treated as unpublished, and the domain falls back to grouping by date.

### The run now writes JSON, and the script checks its own result

```bash
npm run vigiar -- "Brand" --oficiais brand.example --json out.json
./tools/rodada.sh fixtures/marcas-rodada2.txt resultados/rodada.txt   # one JSON per brand
```

The text is to read; the JSON is to reprocess. Without it, every change to the
classifier means running two hours of network again to find out what changed —
and the fixes of 2026-08-26 cost exactly that, three times. It records raw
`achados` and not the categories, because grouping is a derivation: freezing a
derivation in the file would store today's version of the classifier, which is
precisely what you want to be able to redo. It plays the same role for the
scanner that the spreadsheet fixture plays for the engine — it turns a run into a
regression suite.

Each finding carries a `urlFinal` and an `impressao` — title, headings, and a
hash of both (`src/discovery/impressao.ts`). It is the signal that, on the first
run, found by hand the strongest result of all: `havaianas-loja.shop` and
`havainas.shop` with identical titles and headings, one operator with two
storefronts — the most useful sentence in the email to the brand ("this is
probably one case and not four"). Title and headings, not the whole page, because
the body changes between requests. A page with no title **and** no headings has
no impression: grouping by absence would merge every broken page in the sweep
into a "same operator" that does not exist, and it would be the largest set in
the report. Cross-referencing operators **between** brands is what is missing,
and it now comes out of the file, with no network.

### The second run, and what it cost in false positives

30 brands, 22,400 candidates, 561 live domains, **zero RDAP degradation**. Two
brands (Quem Disse Berenice, Piracanjuba) returned zero in DNS, which is a result
and not a failure. The engine flagged **8 impostures across 7 brands**. Opened by
hand, **two held up**:

| domain | verdict |
|---|---|
| `intellbras.com` | confirmed — the footer copies Intelbras's corporate text **with the real CNPJ** (82.901.000/0001-27), on a domain with a doubled letter, in Brazilian reais and with Pix |
| `westwing-haus.com` | confirmed — a German-language shop **with no Impressum**, which is mandatory in Germany; the official `westwing.de` (Westwing GmbH) has one |
| `petlovezoo.store` | inconclusive — Spanish, €100 with Pix and PayPal, no CNPJ |
| `amaroweb.com` | false — a German shop that geoblocks the visitor's country |
| `amaroloja.com` | false — resells Spotify, Disney+ and HBO Max accounts |
| `paguemenosvarejo.com.br` | false — registrant is a company whose registered name literally contains the brand words |
| `petzoferta.com` | false — a locked Shopify: `/password`, "Opening soon" |
| `saraivacomercio.com.br` | false — registrant is a natural person whose surname is the brand word itself; sells kitchenware |

**The strategic finding is in the false ones, not the confirmed ones.** The first
run gave 5 impostures across 20 brands, all in Havaianas and Natura. The second
gave 2 across 28 mid-sized brands, and the new categories — pharmacy, pet, home,
food, bookshop — returned almost nothing. The list's hypothesis was that
**category** explains where fraud lives. The data says **fame**: whoever imitates
a brand imitates a well-known brand, and Camicado, Multilaser and Growth
Supplements have nobody imitating them. That changes who the product sells to.

The inventory, on the other hand, exists in almost all of them: **83 parked and
not trading, 89 redirecting, 38 single-holder sets** — Vivara alone with 15
parked. The entry product works even where there is no imposture.

### The five defects the review exposed

**1. A shop built and locked looked like an active shop.** `petzoferta.com`: final
URL `/password`, title `– PETZ`, headings "Opening soon" and "Enter password" —
plus `checkout` and `add-to-cart` in the Shopify bundle. Same family as
`havaianasloja.top`. `NAO_LANCADA` consults only title and headings: "coming
soon" in the body is a banner on a working shop, and disqualifying it for that
would trade a false positive for a false negative.

**2. And `inacessivel` appeared in no block at all.** Reclassifying the locked
shop into it would be **moving the false positive into the blind spot** — the
same defect that zeroed "parked, not trading" for an entire run. `inacessiveis`
became its own group, with a counter and a block: *it is not the absence of a
problem, it is the absence of a reading*. On Petz that is 20 of 38 live domains,
which previously appeared nowhere.

**3. A registrant who explains the domain.** RDAP already explained two of the
six false positives, and nobody had looked: on `saraivacomercio.com.br` the
registrant is a natural person whose **surname is the brand word**, and on
`paguemenosvarejo.com.br` the registrant is a company whose registered name is
the brand phrase. The registrant's name **contains the brand** — these are people
and companies who happen to have that name, not people imitating it. "Saraiva" is
a surname before it is a bookshop, and "pague menos" ("pay less") is a phrase
before it is a pharmacy.

Urgency already depended on the registration and not only on the page (age has
separated distributor from impostor since the South African distributor case), so
the registrant is the second question in the same family. Cost accepted and
recorded: a company registered WITH the brand name on purpose also drops out of
urgency. Acceptable because it **does not disappear** — it comes out with the
registrant named, and a case with an identified party is a legal fight, not a
technical sweep.

Left out, measured and unfixed: a brand name that is a common word in another
language. `amaroweb.com` and `amaroloja.com` are a German shop and a streaming
reseller. The available signal would be "all the official domains are `.com.br`,
so the brand is Brazilian, so a German-language shop is a homonym" — but that is
a proxy, and `havaianas-loja.shop` is in English and in dollars and is an
imposture. It waits to be measured before being switched on.

**4. Zero live domains did not write JSON.** The early-exit path came before the
write: anyone reprocessing would see 28 files for 30 brands with no way to tell
whether the other two returned zero or never ran. The text said the right thing;
the file did not.

**5. The officials list needs foreign domains — and only the verified ones.**
`westwing.de` was left out, and it is Westwing's own operation. In fixing it, the
temptation was to fill the list from memory — and the direction of the error here
is the worst of all: **a domain on the officials list is excluded from the
candidates**, so a wrong guess does not generate a false alert, it generates
silence, and silence reads as a clean brand. Of the nine candidate officials,
three passed hand verification (`westwing.de`, `dafiti.com.ar`, `dafiti.com.co`);
the other six are recorded in the file as unverified, each with its reason.

**And `rodada.sh` began checking its own result**, because on 2026-08-26 a code
edit during a run broke an import for thirty seconds and **killed 24 of the 30
brands**, each one silently — and the file ended by saying `completed: 30 brands`,
because the script was counting its own headers. Counting headers measures how
many were *attempted*: it never fails, and it is the direction that reads as
success. It now compares brands on the list against brands that reached the end,
writes the discrepancy into the file, and exits with an error code.

The first version of that check was wrong too, and it is worth recording because
it was wrong in the other direction: it counted only `RESUMO`, and a brand with
no live domains exits before the summary. It called a complete 30-brand run
incomplete, because of two legitimately empty brands. Erring towards "incomplete"
is the safe side, and it is still erring — the count now adds `RESUMO` plus "no
live candidates", and distinguishes the two in the output.

---

## The console

```bash
npm run console      # http://127.0.0.1:7017
```

Two screens over the engine that already exists: **Reports**, which reads the
stored JSONs and shows any brand in report format, plus the cross-brand view;
and **Run now**, which sweeps a brand live with real-time progress.

It exists because the material that convinces was not presentable — it was in a
three-thousand-line text file. And it is local, not published, for a reason worth
recording: a static page cannot execute a process, so a published dashboard could
only **simulate** the sweep by replaying stored data. Presenting that to a
customer as if it were live is fraud, even with real data underneath. The
published artefact remains the report from **after** the meeting.

**It listens on `127.0.0.1` only.** This process executes another process from a
text field in the browser; listening on all interfaces, on a customer's network,
would hand that to anyone on the same Wi-Fi. The other layer is
`src/console/entrada.ts`, with an allowed-character list, and `spawn` always with
an argument vector and no shell.

Validation found a case that was not the expected one. The obvious risk is shell
injection — but `vigiar.ts` finds the brand with
`args.find((a) => !a.startsWith('--'))`, so a brand named `--limite` would execute
no command at all: it would land **in place of a parameter**, and the sweep would
run with swapped configuration, with no error, producing a beautiful and wrong
report. The defence here is not only against injection, it is against input
becoming an option — which is quieter and more likely.

The console does not parse prose: `vigiar.ts` gained `--eventos`, which swaps the
report for NDJSON (`src/console/eventos.ts` owns both ends of the format).
Without it, every layout tweak to the report would break the demo with no error
at all, in front of the customer.

### Hand-checking changed status: now it counts

`resultados/conferido.json` holds the human verdict on findings and groups, with
evidence, author and date. A finding with `descartar: true` **leaves the urgency
count** and goes into its own block with the reason — it leaves the count, never
the report, the same way the South African distributor appears as discarded in
the Havaianas report. Without this the screen would say "Amaro: 2 imitating"
about two cases the review had already knocked down, and the review would serve
no purpose.

Three decisions that stayed in the file:

- **`descartar` is a field, not prose.** The code does not decide to remove a
  finding from the count by interpreting the text of the verdict.
- **Inconclusive still counts.** `petlovezoo.store` has a recorded review and no
  `descartar`: "I could not say" is not "it is not".
- **Confirmation is also a record.** `intellbras.com` and `westwing-haus.com` are
  in there with their evidence, so the file is the record of what was looked at,
  on both sides — not a list of exclusions.

### The cross-brand view, and the near-disaster that designed it

`src/console/cruzamento.ts` finds the same holder across different brands. Over
the 649 findings from the 30 brands, nine groups cross brands — and the largest
of them nearly became the most expensive mistake in the project.

It was a company holding 6 variations of Petlove's name and 2 of Petz's. Read
without review: "your competitor squatted on your name." Except that the
company's own domain **redirects to `petlove.com.br`** — the company is
Petlove's registered corporate name, and those 6 are its own defensive portfolio.
What is actually left is the smaller piece: the same company holds `petzloja.com.br`
and `petzzz.com.br`, variations of the competitor's name.

The group's type depends on the **signal**, and that rule was also born from a
measured mistake: with a single rule, registrant groups came out as "shared
infrastructure" — that is, the screen would say "it's just the same hosting"
about a person named in the registry holding domains of two brands.

| type | when | real example |
|---|---|---|
| `holder` | same published registrant — the source asserts it, the engine does not infer it | one named individual holds `intelbrasofertas.com.br` and `multilaserofertas.com.br`, both registered the same day 14 years ago |
| `operator` | same page or destination, with at least one member selling | — |
| `infrastructure` | same impression, all idle: it is a provider template | hash `474f94d65b3a6e48` across Drogasil, Petlove and Vivara — Hostinger parking |
| `marketplace` | destination is a domain-sale storefront | `forsale.godaddy.com` with 66 domains across 19 brands |

And a group with no review appears flagged as a **lead, not a finding**. Without
that flag the screen is a generator of accusations by hosting coincidence.

---

## Difference between runs

```bash
npm run diferenca -- "Havaianas"     # prose, ready to paste into an email
```

It also appears in the console, inside the brand report, when two readings
exist — and it comes **before** the categories, because on a second reading what
changed is the news and the current state is the backdrop.

It exists for a business reason, not a technical one: a report is sent once, and
*"a new domain appeared in your name this week"* is sent every month. It is what
turns one-off work into a subscription. And the strongest finding of 2026-08-26
existed only because the same brand was read three times — `havaianasoutlet.shop`
rewrote its page twice in sixteen hours.

Nine change types, ordered by the importance **of the change** and not of the
state: appeared already selling, escalated to a shop, changed registrant, rewrote
the page, changed destination, appeared, ceased to exist, and the two reading
changes. One domain generates one event — the strongest.

### The three traps the module refuses

Each would produce a false sentence in an email to the customer, which is the
worst possible place to be wrong.

**Entering or leaving `inacessivel` is not a change of nature.** Reads fail on
TLS, timeouts and 403s all the time — 24 domains on Natura alone.
`inacessivel → shop` comes out as **"it can be read now, it may have been this
way before"**, never as "it became a shop"; and `shop → inacessivel` comes out as
"it could not be read today", never as "it stopped selling".

**A registrant who disappears is not a change of owner.** It is the source
degrading, which is the documented defect of `rdap.registro.br`. A change only
counts when both sides publish a registrant and the two differ — and when either
run had degradation, the result comes out with a written caveat.

**A run with a different classifier is not a change in the world.** This one
appeared on the first real use: `naturaloja.net` came out as "could not be read
(previously a shop)" and the domain had not changed — the unlaunched-shop rule
had just been born. Each run now records `motor`, the **content hash** of the
classification files (`natureza.ts`, `resumo.ts`, `impressao.ts`,
`candidatos.ts`), and the diff warns when the two readings did not use the same
one. A hash and not a hand-declared version, because a declared version depends
on somebody remembering to change it.

---

## Batch mode and the ad libraries

```bash
npm run lote -- ./anuncios --limite 20
```

It measures **the alert rate over ordinary material** — the number that decides
whether the product is usable, and the one this project did not have. The 15
legitimate cases in the fixture came from news reports, that is, from a sample
that arrived pre-labelled. An engine that interrupts the person on 30% of normal
ads is useless, however well it catches fraud.

Put the images in a folder and, beside them, an optional `urls.json`:

```json
{ "anuncio-01.png": "https://shop.example/product" }
```

**Check before spending:**

```bash
npm run lote -- ./anuncios --conferir
```

It makes no model calls. It exists because of a specific failure mode: a
misspelled name in `urls.json` raises no error — the file ends up with no link,
the OFR rules go silent for lack of data, and the report comes out clean. You
would read "no problems" where there was no verification. It is the same error
shape as the silent RDAP degradation, and dangerous for the same reason: it fails
towards the optimistic side. The check reports manifest orphans, URLs that are
not http(s), and images with no link, and exits with code 1 when it finds
anything.

It runs serially on purpose: each image is a paid model call, and seeing progress
item by item is what allows interrupting when something is wrong. **Extraction
failures stay out of the rate** — counting them as "did not alert" would hide the
problem from the wrong end, because a broken extractor would give a rate of zero
and look excellent.

### Where the material comes from

Meta's Ad Library and the Google Ads Transparency Center. Access is asymmetric
between the web interface and the API, and it is worth recording because it
changes the plan:

| | Web interface | Official API |
|---|---|---|
| Meta Ad Library | commercial ads in Brazil, **with the destination link** | political/electoral only (+ DSA in the EU) |
| Google Transparency Center | commercial ads | does not exist for commercial |

Both prohibit scraping in their ToS; the legitimate route for volume is Meta
Content Library, with research credentialing. For dozens of cases, manual
collection is enough — and that is what `urls.json` assumes.

**What these sources give and the screenshot does not is the link.** That is why
`--url` came along: the in-app browser shows only the domain, and without the
page URL the `OFR-*` rules go silent for lack of data, not for absence of a
problem. With the link, the same ad that stopped at Attention becomes **High with
an alert**.

**The bias, which has to be printed in the report:** an ad library shows what is
*live*, and the platform removes what violates policy. It is good for measuring
false positives; it is **not** good for measuring whether the engine catches
fraud — the worst material was taken down before you arrived.

---

## What 50 small shops taught

```bash
npm run lote-dominios -- fixtures/lojas-pequenas.txt
```

Runs only the `COM-*` rules over a list of domains. It does not use the
extractor — `COM-01` and `COM-02` look at the site, not the creative — so the
measurement is cheap and scales. The sample: 50 small Brazilian shops on
Nuvemshop, collected from public storefront directories in August 2026.

**Sample bias, which has to come before the numbers:** these are *showcase*
shops, cases the platform chose to display. They tend to be more professional
than the average small shop, which probably underestimates `COM-01`'s firing
rate.

### COM-02 was removed, and the reason is measured

With RDAP not degraded, it fires on **41 of 50 — 82%**. That is not a signal: it
is a description of the population. Registering the domain in your own name is
how small business works in Brazil.

Sampling 8 of the accused shops, the registrant was a **different** legal entity
from the one operating the shop in **8 of 8** — an agency, a holding company, a
partner, a previous owner. One shop declares one CNPJ in its footer while its
domain sits under a different one entirely. The rule was factually correct and
still wrong as a rule.

Demoting it to `contextualApenas` was not enough: the classification still rose
to `Attention`, so 41 of 50 honest shops came out of the engine with "Attention"
and an explanatory paragraph. That trains the person to ignore the product.

It became **context evidence in `engine/enriquecer.ts`** — where domain age
already lived, under the same restriction declared at the top of that file:
enrichment never raises severity on its own. Ownership stays in the report, with
source and date, in a "context (does not move the classification)" section. It
only stopped moving the classification.

Moving it to context and not printing it would not be demoting, it would be
erasing — which is why `ResultadoVerificacao` carries `contexto` and the CLI
prints it.

`COM-01`, measured on the same sample, fires on 8% and discriminates. The
difference is instructive: publishing a CNPJ is a legal obligation that most
comply with; registering a domain in your own name is nobody's obligation.
**One rule survived in the COM family, and it is the one that works.**

### The CNPJ parser was scanning CSS

One shop in the sample has minified CSS with hundreds of percentages like
`91.45299145299145`. One such sequence passing the check digit by accident is
enough for `COM-01` to assert that the shop publishes a CNPJ it does not publish.
`<style>` is now stripped along with `<script>`, and a document adjacent to the
"CNPJ"/"CPF" label takes priority over a document loose on the page — which might
belong to a logistics partner or a trust seal.

### The most important finding: the source degrades silently

`rdap.registro.br` returns `publicIds` (the registrant's document) on the first
queries from an IP and **stops returning it under burst**, going back to normal
after a few minutes. Measured on 2026-08-25:

```
shop-a.example    natural_person  natural_person  undetermined  undetermined  undetermined
shop-b.example    natural_person  undetermined    undetermined  undetermined  undetermined
```

This corrupted three consecutive measurements before it was noticed — `COM-02`
oscillated between 28, 17 and 14 firings over the **same** 50 shops, with no
relevant code change. And it always oscillated **downwards**, which is the
direction that reads as "the shops are fine".

Two consequences in the code:

1. `titularDocumentoOmitido` distinguishes "the source stopped publishing" from
   "the registrant has no document". For `.br` the first is degradation, because
   the registry always publishes. The report now writes the limitation instead of
   simply not having the finding.
2. `lote-dominios` counts degraded responses and **prints a warning that the
   result is optimistic by artefact** when they appear. A report that does not
   say so lies by omission.

### The numbers

| | value | confidence |
|---|---|---|
| `COM-01` (site with no CNPJ) | **4/50 — 8%** | **good** — stable across 4 runs, source independent of RDAP |
| `COM-02` (ownership) | **41/50 — 82%** | **good** — measured with 20s pacing, zero degraded responses |
| alert rate | **0/50** | good |

`COM-01` at 8% sits below the project's 10% false-positive target, and it is
`Attention`: it informs without interrupting.

The 82% for `COM-02` only appeared with pacing. Under burst, three consecutive
measurements gave 28, 17 and 14 — always **downwards**, the direction that reads
as "the shops are fine". Without the degraded-response counter, the published
conclusion would have been 28%, and the rule would have survived.

---

## How to read the evaluation

Two metrics, deliberately separated.

**Primary — the alert decision.** Does the case generate an alert (High/Critical)
or not (Attention/Informational)? It is the only decision the product makes: the
person is interrupted or not. Across the 15 legitimate cases, this is exactly the
false-positive rate — the number the project did not have.

**Secondary — the exact level.** Critical or High? It changes the report's
wording, not the decision. A divergence here is not a bug.

Result on 2026-08-20:

```
decision accuracy          30/30   100.0%
false positive (legit)      0/15     0.0%   target ≤ 10%
false negative (problem.)   0/15     0.0%
exact level                26/30    86.7%
claims                     60/60   100.0%
```

### The 4 level divergences

| Case | Spreadsheet | Engine |
|---|---|---|
| SAU-P02 | High | Critical |
| INV-P02 | High | Critical |
| INV-P04 | High | Critical |
| INV-P05 | High | Critical |

All in the same direction: the engine is harsher than the human label, and always
in cases where there is a restrictive official act or an identified payment
method.

This is not the engine being wrong. It is that **the boundary between Critical
and High was not written down anywhere**. In the sample, a contradicted
"Programme exists" got Critical in GOV-P01/P02 and High in GOV-P03/P04;
"immediate suspension of offers" became High in INV-P02 and Critical in INV-P03.
Cases with similar signals got different levels because whoever labelled them had
no tie-breaking rule — which is normal for 15 cases labelled by hand in two days.

The engine forces that rule to be written. The current one is in
`src/domain/classificacao.ts`:

> A contradiction in a core type (existence, identity, procedure/charging,
> authorisation, warning, registration) sustains **Critical** if there is at
> least one aggravator — a concrete charge, collection of sensitive data, a
> personified public identity, a restrictive official act, an incompatible
> domain, or a health risk. With no aggravator, it stops at **High**. An
> interpretive type (purpose compatibility) never goes past High.

**Your next decision:** look at the 4 cases and choose. Either the rule stays as
it is and the 4 spreadsheet labels are corrected; or the aggravator criterion
gets narrower (for example: "offer suspension" does not count, "product seizure"
does). Either is valid — what will not do is leaving it implicit.

---

## What the evaluation does not measure

This matters more than the numbers above.

- **Extraction.** The claims came ready from the spreadsheet, not from a
  screenshot. The step that will receive a blurry photo of a WhatsApp
  conversation does not exist yet.
- **Real sources.** The evidence was replayed from what was already recorded. No
  live adapter was built.
- **Blind cases.** The 30 cases came from news reports that already carried the
  outcome. The 100% resolution rate (30 contradicted, 30 confirmed, zero "not
  verified") will not repeat with real input — expect "not verified" and
  "insufficient data" to be the majority at first.
- **Journey.** The spreadsheet records no negotiation signals, so `J-01..05` did
  not fire in any of the 30 cases. They are covered by unit tests, not by the
  fixture.
- **Time and usefulness.** The `Analysis time` column is empty in all 30 cases.
  One of the panel's six decision criteria still has no data.

---

## Suggested build order

By cost of access to the source, not by category priority. The first three need
no API key and no contract.

| # | What | Source | Effort |
|---|---|---|---|
| 1 | `JornadaAdapter` — nothing to do, the J rules already run | the material itself | done |
| 1b | ~~`OFR-*` and `COM-*`~~ → `src/rules/oferta.ts`, `fornecedor.ts` | creative + destination + RDAP | **done** |
| 1c | ~~Landing-page reader~~ → `src/sources/destino.ts` | schema.org on the ad's page | **done** |
| 2 | ~~`DominioAdapter`~~ → `src/sources/rdap.ts` | Registro.br RDAP + IANA bootstrap | **done** |
| 3 | ~~`CnpjAdapter`~~ → `src/sources/cnpj.ts` | BrasilAPI, cascading to Minha Receita | **done** |
| 4 | ~~Extractor~~ → `src/extractor/` | Claude with vision + structured outputs | **done** |
| 5 | Report generator | Manual §10 is literally the prompt | low |
| 6 | `CvmAdapter` | CVM open data, registry CSV ingested locally | medium |
| 7 | `GovBrAdapter` | no API — search plus judgement | high |
| 8 | `AnvisaAdapter` | web lookup with no simple API | high |

Note the inversion: the dossier prioritised GOV → SAU → INV by evidence quality,
but those are precisely the sources with no API. The cheapest verifications to
build (journey, domain, CNPJ) were treated as secondary.

After the extractor, the evaluation can be run again end to end: feed the engine
only each case's raw material and see how much of the extraction survives. Then
the metric measures the product, not just the rules.

**Do not build the intelligence graph now.** It is the most seductive part of the
dossier and only makes sense at a volume that does not yet exist.

---

## The extractor

`npm run verificar -- print.png` runs the whole product: extract, enrich (RDAP +
landing page), apply rules, classify. It is the first point in the project where
**the product** can be measured, and not just the rules.

It uses `claude-opus-5` with vision and structured outputs — the schema in
`extractor/esquema.ts` is validated by the SDK, so a response outside the format
comes back as `invalida` instead of becoming a crooked field deep inside. That
cost the project its first two runtime dependencies (`@anthropic-ai/sdk` and
`zod`); until then there were only `typescript` and `@types/node`.

**The boundary is the same as the clients in `sources/`:** the network call sits
in a thin wrapper and everything that decides anything is a pure function.
`interpretarExtracao` is testable without an API key, and that is where the three
limits on what the extractor is allowed to do live:

1. **It never sets `dominioIncompativel`.** That aggravator stopped being a hunch
   from whoever read the ad and became a comparison against the RDAP registrant.
   If the model sends `true`, it is silently discarded. Without that refusal the
   regression comes back through a door nobody would watch — there is a test
   holding it.
2. **It discards empty claims and renumbers.** A claim with no text would produce
   a phantom "Insufficient data" in the report, which reads as a verification
   that happened.
3. **It does not fill `destino`.** Reading the page is enrichment's job. The
   extractor only sees the screenshot.

**Price comes out of the model as text.** The model transcribes `"R$ 17,90"` as
it appears in the creative; the conversion to `17.9` is deterministic, tested
code. Reading an image needs a model; converting a number format does not — and
what does not need a model should be deterministic, because it is the number that
enters the arithmetic that raises the alert.

### "Out of scope" became a first-class category

It is the most important design change in this step, and it came from the data:
the first three real ads were **education, immigration and retail**, and none fit
the categories the spreadsheet had trained. Without that exit the extractor
forces a fit into the nearest label — and then `GOV-01`, whose question is "does
this public programme exist?", would answer "a 12-month postgraduate degree with
no dissertation". Today every claim in an out-of-scope case comes out as
`SEM-REGRA`, and the report says it does not know.

The prompt instructs explicitly: *"Forcing the fit is worse than admitting the
limit."*

### The first run against real material

Three screenshots, three defects, all fixed — and the first two were mine, not
the model's.

**`'Offer'` as a claim type was a design error.** `'Offer'` and `'Supplier'`
exist in `TipoAlegacao` for the OFR and COM rules to use, and I left them in the
list offered to the extractor. The model obeyed: **14 of the 18 claims** across
the three screenshots came out as `'Offer'` and became a wall of `SEM-REGRA` in
the report — for information that had already been extracted correctly in the
`oferta` block. Both types were removed from `TIPOS_EXTRAIVEIS`.

**The prompt accepted title fragments as claims.** "SURPRISE BOX KIT", "Oriental
Sweets Snacks Candies", "An experience that makes the difference", and a piece of
text cut off by the edge of the image. The criterion is now explicit, with a list
of what **not** to extract — including price and discount, which have their own
fields.

Effect of the two corrections: **18 claims → 3**, and the three are the verifiable
ones. An empty list became a common answer for a retail ad, which is correct.

**The screenshot does not carry the destination URL.** Facebook's in-app browser
shows only the domain. With no URL, enrichment read nothing and the verdict fell
from High to Attention. There are now two different reads: the ad's page answers
for price (`OFR-*`), and the domain root answers for supplier identification
(`COM-*`) — a published CNPJ and a contact are facts about the site, not about
the product. Reading the root and taking its price would be worse than not
reading.

That brought along a fact about the Brazilian estate: one shop in the sample
**refuses connections on 443** and only answers on `www`. `lerRaizDoDominio` tries
the apex and falls back to `www`; otherwise the report would say "could not open
the page" for a shop that is live — and `indisponivel` never becomes an alert, so
the error would vanish silently.

### What the extractor got right unaided

- `'Out of scope'` worked: education and immigration were **refused** rather than
  forced into a fit. It was the riskiest design decision in the step.
- The retail ad's `oferta` block came out exact — `17.9`, anchor `32.22`,
  attribute `"50 Asian items"`, `indicaFaixa: false`.
- It read the shop's domain **from the in-app browser's address bar**, which is
  not text in the creative.
- It flagged `identidadePublicaUsada` on the ad invoking the Ministry of
  Education.

### What has not been measured yet

Three screenshots are not a sample. In particular, none of them exercised the
`J-*` rules — **conversation** material is missing, which is the other half of the
product. And the number that still does not exist is the inverse of the error
seen here: how many fields arrive filled by plausible inference instead of by
reading. In these three there were none, but three is few, and the engine treats
a structured field as an observed fact with no way to tell the two apart.

---

## Domain and CNPJ lookups

Two open sources, no key and no contract. They are **not** rules: they answer no
claim and, by a project decision tested in `test/enriquecer.test.ts`, cannot
raise severity on their own. A 19-day-old domain and a recent CNPJ are compatible
with an honest business starting up, and treating age as guilt is the fastest way
to fill the product with false positives.

What they deliver is something else:

1. **`agravantes.dominioIncompativel` stops being a hunch.** It used to be a
   boolean somebody ticked while reading the ad. It is now the comparison between
   the registrant recorded in RDAP and the entity the material invokes — with URL
   and access date in the report. And it only switches on with positive proof: a
   registrant redacted for privacy becomes a written limitation, never an
   aggravator.

2. **J-02 leaves string comparison behind.** With the payee's CNPJ resolved, the
   real corporate name *and trading name* are compared against the declared
   seller. That fixes the classic false positive: "João's Shop" never matches
   "JOAO SILVA COMERCIO DE ROUPAS LTDA" by text, but it matches by trading name.

A deliberate side effect: J-02 without a document dropped from `High` confidence
to `Medium`. Since `Critical` requires `High` (§8.4 rule 5), the names-only path
is now demoted to `High`. A legitimate payment intermediary appears under its own
name on the receipt — before this, it became a critical alert.

### Validating the sources live

The code was written in an environment with no route to `rdap.registro.br` or
`brasilapi.com.br` — every call came back 403 from the proxy. The clients are
tested against an injected `fetch`, but **nobody had confirmed that the real
response format is what the parser expects**. Run:

```bash
npm run consultar -- --smoke
npm run consultar -- --dominio caixa.gov.br --cnpj 00.360.305/0001-04
```

Compare field by field with the source in a browser. An empty field is what
matters — a `registrant: —` where the site shows a name means a broken parser,
not a poor source. The battery prints the expected result for each target at the
end; any deviation is a bug, not a poor source.

The first live run found two bugs the injected-`fetch` tests had not caught, and
it is worth recording because the second is the more instructive:

- **`example.com` returned HTTP 400.** The RDAP path is `{base}domain/{name}`
  (RFC 7482 §3.1.3), but IANA's bootstrap base comes without the `domain/`
  segment, and the code was concatenating the domain directly. It only broke on
  generic TLDs, because Registro.br's base already carried the segment embedded.
  **The test asserted the wrong URL** — it had been written by looking at the
  behaviour instead of the specification, so it passed green over the bug.
  `montarBase()` is now tested against the RFC, not against what the code did.

- **The registrant's document lives in `publicIds`, not only in `handle`.** For a
  legal entity both come filled, so the parser worked in the case that matters —
  the bridge to `CnpjAdapter`. For a natural person the `handle` comes back null
  and the CPF appears masked (`***.129.128-**`) only in `publicIds`, so
  "registrant is a natural person" was indistinguishable from "no document".
  `tipoTitular` now separates the two, and a masked CPF does **not** become
  `titularDocumento`: a document you cannot look up is not a document.

- **The registrant check is, in practice, `.br`-only.** This was not a bug: it is
  what `example.com` revealed. `.com` and `.net` are *thin* registries — Verisign
  answers 200, complete and correct, with registration date and registrar, and
  **with no registrant entity**, because the registrant is held by the registrar,
  not the registry. So `dominioIncompativel` never switches on for a `.com`
  domain, and the absence of the finding would read as the absence of a problem.
  `titularAusenteNaFonte` now distinguishes that from privacy and from failure,
  and the report writes: *"the absence of this check is not the absence of a
  problem"*. Brazilian fraud hosted on `.com` is common — this gap is real and
  closing it is separate work (a registrar lookup, or WHOIS).

- **`gov.br` returned `ok` with every field empty.** A public suffix is a zone,
  not a registrable domain: the server answers 200 with a body carrying neither
  events nor entities. An `ok` with no data is worse than a failure, because it
  becomes "domain with no registration date" in the report and that reads as
  suspicious. A known suffix is now refused before the network
  (`dados_insuficientes`, because the error is in the extraction) and a 200 with
  no date **and** no registrant becomes `indisponivel`.

### Alphanumeric CNPJ

The format began being issued in **July 2026**: the first 12 positions accept
letters, the 2 check digits stay numeric, and the conversion for the mod-11
algorithm is ASCII − 48 (`A` = 65 − 48 = 17). Numeric CNPJs remain valid with no
migration deadline, so `src/sources/documento.ts` accepts both — a numeric-only
validator would reject new registrations. The algorithm checks out against the
example published by the Receita Federal (`12.ABC.345/01DE-35`).

The two open sources have not yet confirmed support for the new format, so the
lookup detects it and returns `indisponivel` with an explicit reason rather than
leaving the user with a confusing 404.

### Failure states

Four, and the distinction is the product:

| State | Means | Effect on the report |
|---|---|---|
| `ok` | the source answered with data | evidence with URL and date |
| `nada_localizado` | the source answered that it does not exist | a negative fact — can contradict |
| `dados_insuficientes` | a field is missing from the material to query with | asks for what is missing |
| `indisponivel` | down, blocked, unsupported | a written limitation, **never** an alert |

`src/sources/http.ts` guarantees that a network failure never becomes a loose
exception: timeouts, DNS, 5xx and 200-that-is-not-JSON come back as values. A 404
is not retried.

---

## Regenerating the fixture

```bash
npm run fixture   # tools/extract-planilha.py → fixtures/casos.json
```

The script interprets nothing, it only transposes columns, and it fails if an ID
points at a non-existent case or claim. All normalisation happens in
`src/eval/fixture.ts`, versioned and testable.

`src/eval/agravantes-da-planilha.ts` is scaffolding: it derives `Agravantes` from
the spreadsheet's prose by lexicon, so that the fixture runs today. It lives in
`eval/` on purpose and dies once the extractor exists. Level divergences should
be read first as a failure of that lexicon, and only then as a failure of the
classification.

---

## References

- **Service and Analysis Protocol Manual v1.0** — §7 (rules), §8
  (classification), §10 (report). The type names in this code are the manual's
  on purpose; if one changes, it changes in both.
- **Consolidated dossier v0.2** — §16 (engine architecture), §7 (MVP).
- **Filled-in validation spreadsheet** — the fixture's origin.
