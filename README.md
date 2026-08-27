# as-advertised

**A rules engine that checks whether a digital offer delivers what its ad promised — and whether the domain selling it belongs to the brand it invokes.**

[![ci](https://github.com/Andgomes11/as-advertised/actions/workflows/ci.yml/badge.svg)](https://github.com/Andgomes11/as-advertised/actions/workflows/ci.yml)
[![License: FSL-1.1-ALv2](https://img.shields.io/badge/license-FSL--1.1--ALv2-16656e)](LICENSE.md)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.6-16656e)](package.json)
[![Tests](https://img.shields.io/badge/tests-378%20passing-16656e)](test)

![The brand surveillance console showing a live scan report](docs/media/report.png)

*Synthetic data. Real results are deliberately not published — see [Why the data isn't here](#why-the-data-isnt-here).*

---

## The offer that started it

A Brazilian ad showed **“50 items”** next to **“R$ 17.90”**. Fifty items cost R$ 315.
Not a single claim in that ad was false. The deception lived in the *composition*
and in one omitted phrase: *“starting at”*.

No fraud-detection tool on the market checks that, because it isn't a fake site,
a stolen logo, or a typo-squatted domain. It's a true statement placed next to
another true statement.

That comparison — **what the ad promises versus what the landing page delivers** —
is the `OFR-*` rule family, and it is the reason this project exists.

The store in that ad imitated no brand at all: a ten-year-old domain, its own
name, a real business. No domain sweep would ever have found it, and that is
probably where most of the **R$ 8.1 billion** in Brazilian e-commerce fraud
projected for 2026 actually lives.

## What is here

Two products share one engine.

**The verification engine** (`src/rules`, `src/domain`, `src/engine`) takes an
already-extracted case and applies 15 rules across four families — regulatory,
journey, offer coherence, and supplier identity — then classifies severity and
confidence and returns a structured analysis with an auditable trail. It performs
no I/O: every source lookup crosses a `SourceAdapter` boundary, which makes
“source unavailable” a first-class state instead of a silent pass.

**Brand surveillance** (`src/discovery`, `src/cli/vigiar.ts`, `src/console`)
generates name variations by rule, resolves DNS, then reads the registry and the
page of every domain that exists. It is the commercial door: the customer is the
brand, the value is countable, and nothing in it depends on the extractor or on
consumer distribution.

## Quick start

```bash
npm install                 # @anthropic-ai/sdk and zod; typescript and @types/node
npm test                    # 378 tests, ~1s
npm run typecheck

npm run eval                # the 30 labelled cases from the validation spreadsheet
npm run eval -- --casos     # case by case, with the decision trail

npm run console:demo        # the console, on synthetic data → http://127.0.0.1:7017
npm run diferenca:demo "Aurelia"     # what changed between two readings
```

Node ≥ 22.6, no build step — the code runs through `--experimental-strip-types`.
Nothing is bundled, transpiled, or generated.

To scan a real brand you need network access and you must supply the brand's own
domains, including foreign ones:

```bash
npm run vigiar -- "Brand" --oficiais brand.com,brand.co.uk --json out.json
```

## The console

`npm run console:demo` serves three screens on `127.0.0.1` only.

**Scan** runs a real sweep and streams progress: as many variations as it takes to
cover every label across the four highest-yield TLDs — derived from the brand, not
a fixed number — then N alive in DNS, then each domain judged as it lands. On a shared screen the four minutes
stop being a wait and become the argument.

![The scan screen before a run, showing the funnel as a map](docs/media/scan.png)

**Readings** lists every recorded scan and opens any brand's report.

**Across brands** finds the same holder in two different brands.

![The across-brands screen, showing one holder across two brands](docs/media/cross.png)

The console binds to loopback on purpose: it spawns a process from a browser text
field, and listening on every interface would hand that to anyone on the same
network. Input validation is the second layer.

### The domain as a typographic object

The console renders each domain with its **deviation from the real name marked** —
the missing letter underlined, the added one highlighted. That is the whole
argument in one glance: deception lives in a single character, and
`aurelias.shop` explains itself once you can see which letter moved. The alignment
is a longest-common-subsequence diff between the domain label and the brand root
(`src/console/publico/desvio.js`, 10 tests).

## What it measured

Two rounds over 50 Brazilian consumer brands, 40,000 generated variations.

| | round 1 (20 brands) | round 2 (30 brands) |
|---|---|---|
| domains alive in DNS | 555 | 617 |
| flagged as impersonation | 5 | 8 → **5** after fixes |
| confirmed by hand | 5 | 2 |
| held, not operating | — | 87 |
| redirecting | — | 102 |
| offered for sale | — | 66 across 19 brands |

**Precision rose from 37% to 60% on the 28 brands present in both rounds, with no
confirmed finding lost.** Every flagged domain was opened by hand before being
counted; six of the eight in round 2 did not survive that check, and the fixes
that followed now catch four of the six automatically.

The strategic result was not the impersonation count. It was this: **fame, not
category, predicts where impersonation lives.** Two globally known brands produced
five confirmed cases; 28 mid-sized Brazilian retailers produced two. Meanwhile the
*inventory* — domains held, parked, redirected, or for sale under a brand's name —
exists for nearly every brand and is quantifiable in dollars.

## The traps

This is the part worth reading. Each entry below is a failure mode that shipped,
was measured, and cost something — and each is now a test.

One principle produced four of them: **absence of observation is not observation
of absence.**

| trap | what it said | what was true |
|---|---|---|
| A page that fails to load, then loads | “became a store” | “we could read it today”; it may have been a store all along |
| A registrant name that disappears | “changed owner” | the Brazilian registry degrades under load and stops publishing the field |
| A smaller candidate set | “stopped existing” | the domain was never tested |
| A larger candidate set | “a new domain appeared” | it just entered the tested set; it may be years old |

And one from the newest signal. Adding MX lookup found ten live domains with MX
records on a single brand — until each was read:

| MX record | what it looks like | what it is |
|---|---|---|
| an empty exchange | "configured for email" | **null MX** (RFC 7505): the owner published *this domain accepts no mail* — the opposite claim |
| `parkmail.dynadot.com` | "configured for email" | the parking provider's default; nobody set up a mailbox |
| `localhost` | "configured for email" | points at nothing |
| `mail.<the lookalike domain>` | configured for email | it is |

Ten domains have MX. Four mean something. Counting all ten would have made the
group shout every run, and a signal that always shouts is a signal nobody reads —
the same failure as a counter that is structurally zero, arriving from the other
direction.

Four more, each from a real false positive:

- **The brand's own foreign operation looked exactly like an impostor.** A
  complete store selling the brand's products on a domain the sweep had never been
  told about — indistinguishable from impersonation by content alone, and it was
  the brand's own subsidiary in another country. Age separates a distributor from
  an impostor: above 730 days, a store selling under a brand name is usually
  licensed. Verified official domains now enter the exclusion list, so the same
  false positive cannot recur — and the officials list must include the brand's
  foreign domains, because a missing one produces a false accusation while a wrong
  one produces silence.
- **A brand name that is also a common word.** “Vivo” matched inside *arquivo*,
  *positivo* and *exclusivo*, and three unrelated businesses came back as
  impostors. Names of four characters or fewer are now matched only in the title
  and headings, never by body density.
- **A registrant who owns the name.** One flagged store turned out to be
  registered to a person whose *surname is the brand name* — a common Brazilian
  surname that is also a well-known retailer. A second was registered to a company
  whose trade name contains the brand as an ordinary phrase. Both were selling, and
  neither was impersonating anyone. When the registry names a holder whose name
  contains the brand, the finding drops out of urgency and into a named-homonym
  group; it never disappears, and the registrant is named only in the private
  dataset.
- **A store built and locked.** A Shopify store behind `/password` carries
  `checkout` and `add-to-cart` in its bundle while selling nothing. “Launching
  Soon” had to be added to that rule after it labelled a 995-day-old unopened shop
  an “established distributor”.

And the one that hid for a full round: the “held, not operating” counter required
the registrant to differ from the brand — but thin registries (`.com`, `.net`,
`.shop`) **never publish a registrant at all**, so the counter was structurally
zero outside `.br`. Four parked domains counted as none. The defect subtracted
findings, which is the direction that reads as *everything is fine*.

## Architecture

```
src/
  domain/       model and scales — depends on nothing
  rules/        GOV, SAU, INV, J, OFR, COM — the rule families
  sources/      the boundary: the engine asks, the adapter answers
  engine/       the pipeline: rules → classification → analysis
  extractor/    screenshot → extracted case (vision model contract)
  discovery/    candidate generation, page nature, grouping, fingerprint
  console/      local HTTP + SSE server, and the three screens
  eval/         the harness that runs the labelled fixture
```

Three decisions that carry the design:

**The engine never performs I/O.** Every lookup crosses `SourceAdapter`. That
lets the evaluation run offline, lets each source evolve at its own pace, and —
most importantly — turns “source unavailable” into a state the report must state
out loud rather than a silent absence of alerts.

**Grouping is pure and tested.** It used to live inside the CLI, where it could
not be tested, and that is exactly where the zeroed counter hid for a round.

**The wire format is stable.** `vigiar --eventos` emits NDJSON so the console
never parses prose; a layout change in the human report cannot break the demo.

## Why the data isn't here

`resultados/`, `evidencias/` and the outreach drafts are **not published**, by
choice.

Scan results name real domains, and for `.br` registries they name real people —
29 registrants in the local dataset are natural persons. Publishing a person's
name beside the word *impostor* has no lawful basis under the Brazilian LGPD, and
no disclaimer in a public repository protects them. A finding that was never
confirmed is a lead, not a fact, and a public repository is a poor place to store
the difference.

What is published is the engineering: the rules, the tests, the traps, the
measurements, and a synthetic dataset (`fixtures/demo/`) so the console runs for
anyone who clones this.

The one dataset that *is* here — `fixtures/casos.json`, 30 labelled cases with 60
ground-truth claims — comes from public regulatory sources (gov.br, Anvisa), where
the named brands are the *impersonated* party.

## A note on language

Documentation and comments are in English. **Identifiers are in Portuguese**, and
that is deliberate: the rule names and type names are the ones used by the
*Manual de Atendimento e Protocolo de Análise*, the analysis protocol the rules
implement. When a name changes there, it changes here. The persisted `natureza`
values (`loja`, `estacionado`, `inacessivel`) are part of the stored data format
and are stable for the same reason.

## The engineering log

**[docs/engineering-log.md](docs/engineering-log.md)** — 1,356 lines, denser than
this README, and the record of every rule that died and the number it cost. The
false positive that nearly ended a customer demo, the counter that was
structurally zero for a whole run, the source that degrades silently and always
in the direction that reads as good news.

It was written against real scans, so publishing it needed the same rule the
data section above describes. Every natural person is gone. Every accused
third-party domain is an invented domain of the same form — same affix, same
dropped letter, same TLD — so the finding still demonstrates what it
demonstrated. Each of those placeholders was checked against DNS **and** RDAP and
was unregistered when this was written; the first pass collided with 15 real
registered domains, four of which had no DNS records at all and were caught only
by RDAP. Brands in the victim role are named, because the exposure is
asymmetric.

The Portuguese original stays out of the repository.

## How this was built

I wrote this with an AI coding agent, in long sessions where I set the direction
and made the calls. I would rather say that plainly than leave someone to infer it
from a 19,000-line first commit.

What the assistance did not produce is the part I would defend in a conversation.

Two early measurements did not hold up — a counter that moved between runs and a
number I credited to a fix that had not caused it. The rule that came out of that
is the first thing in [CONTRIBUTING.md](CONTRIBUTING.md): **open every positive
finding by hand before reporting it.** It is why six of the eight findings in the
second sweep never left this machine, and why the report says *“could not read it”*
in 264 places instead of quietly counting those domains as clean.

Three things it caught that no test would have:

- The Brazilian registry **degrades under load and stops publishing the registrant
  field** — and it degrades toward *fewer* findings, which reads as “nothing here”.
  A counter that oscillated between 28, 17 and 14 over the same 50 stores was the
  source misbehaving, not the code improving.
- The largest cross-brand group looked like a competitor squatting on a client's
  name. One redirect showed the holder was **the client's own corporate entity** —
  its defensive portfolio. That check is the difference between a report and an
  accusation.
- A brand's own foreign subsidiary, selling its own products on a domain the sweep
  had never been told about, is indistinguishable from an impostor by content
  alone. It nearly went out in an email.

Field verification, and the judgement about what a finding is worth before someone
acts on it, is the work. The code is how it scales.

## Status

Working software with measured behaviour, not a product. There is no hosted
service, no authentication, no multi-tenancy, and no support commitment.

- 378 tests, 30 labelled regression cases, `tsc --noEmit` clean
- Two full sweeps over 50 brands, results verified by hand
- Zero external validation: no brand has yet replied to anything

## License

[FSL-1.1-ALv2](LICENSE.md) — the Functional Source License. Read it, study it,
modify it, use it internally; you may not use it to compete with the licensor.
Each version becomes Apache 2.0 two years after its release.

Copyright 2026 Anderson Gomes.
