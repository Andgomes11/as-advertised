# Changelog

Format follows [Keep a Changelog](https://keepachangelog.com/); versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- MX lookup on live domains, and a group of its own for the ones with a real
  mailbox. A lookalike domain configured for email is a different and more urgent
  threat than a fake storefront — it talks to suppliers, customers and the brand's
  own finance team — and the engine queried only `resolve4`, so the whole vector
  was invisible. The signal is orthogonal to the page: measured on one brand, the
  confirmed impostor's MX is parking, while the two domains with a real mailbox in
  the brand's name had no page to judge and sat in "not classifiable".
- Three typo classes the candidate generator was missing, measured against
  `dnstwist`: adjacent-key substitution, transposition, and a hyphen in the
  middle. 144 labels to 198 for a nine-letter brand.
- `--cobrir N`: the candidate cap is now derived from a statement of coverage —
  "every label across the N highest-yield TLDs" — instead of a fixed number. It
  scales with the brand, so a short name costs less than a long one.
- Brand surveillance console: live scan with streamed progress, recorded readings,
  and cross-brand holder grouping (`npm run console`).
- Difference between two readings of the same brand, as a screen and as prose
  ready to paste into an email (`npm run diferenca`).
- Page fingerprint (title + headings) so one operator behind two storefronts is
  measurable rather than eyeballed.
- Registrant, destination and registration-date grouping — “probably a single
  holder”, with the type of evidence stated.
- Hand-check record (`conferido.json`): a dismissed finding leaves the urgency
  count and moves to its own block with the reason, never disappearing.
- Synthetic demo dataset (`fixtures/demo/`) so the console runs without
  third-party data.
- NDJSON event mode (`vigiar --eventos`) so the console never parses prose.

### Measured and rejected
- **Fuzzy page similarity** (ssdeep/TLSH-style), over the 296 fingerprints already
  recorded: 969 new pairs, nearly all *provider* templates rather than operator
  ones — Rebrandly, HugeDomains, GoDaddy's for-sale page at two different prices.
  The case that matters, one operator behind two storefronts, the exact hash
  already catches. Approximate loses to exact on what is stored today.
- **Certificate Transparency**, re-tested three ways and all three still shut:
  crt.sh answers 502 on repeated attempts; certspotter's free tier returns only
  subdomains of the domain queried; and the public certstream server opens the
  WebSocket and sends nothing, which is the worst failure mode because it looks
  connected. CT remains the one source that finds what permutation cannot
  imagine, and it now costs a self-hosted aggregator or a contract.

### Fixed
- "Has MX" would have been noise. Of ten live domains with MX records on one
  brand, three publish a null MX (RFC 7505) — an explicit statement that the
  domain accepts no mail — two carry the parking provider's default, and one
  points at `localhost`. Four are real. Counting all ten would have made the group
  shout every run, which is how a signal stops being read.
- A fixed candidate cap that silently dropped the productive TLD. `--limite 800`
  was chosen when a nine-letter brand generated 144 labels; at 198 the same 800
  truncated the queue inside `.shop`, where all four confirmed Havaianas
  impostors were. The last one entered at position 746 — 54 candidates of margin,
  6.8% of the budget, 79% of which one afternoon's work consumed with no warning
  anywhere. Candidates that never enter the queue appear in no report.
- The console sent a hardcoded 800 to every scan, so the same truncation happened
  in a live client demonstration. The limit is now derived from the brand;
  the field accepts an override and is blank by default.
- Parked domains classified as ordinary content: a 114-byte JavaScript redirect
  stub and a provider lander with no textual marker both escaped detection.
- “Held, not operating” was structurally zero outside `.br`, because the counter
  required a registrant that thin registries never publish.
- A built-but-locked store counted as an active store.
- A registrant whose own name contains the brand counted as an impostor.
- Runs with zero live domains recorded no JSON, so a legitimate zero was
  indistinguishable from a run that never happened.
- Four diff defects, all of the same family: absence of observation reported as
  observation of absence.
