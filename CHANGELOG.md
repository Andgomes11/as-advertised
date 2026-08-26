# Changelog

Format follows [Keep a Changelog](https://keepachangelog.com/); versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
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
