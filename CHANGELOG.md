# Changelog

Format follows [Keep a Changelog](https://keepachangelog.com/); versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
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

### Fixed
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
