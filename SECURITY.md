# Security policy

## Reporting a vulnerability

Email **andersongds37@gmail.com** with `motor-confianca` in the subject.
Please do not open a public issue for anything exploitable.

Expect an acknowledgement within 5 working days. There is no bounty programme.

## What counts as a vulnerability here

This project reads untrusted pages and spawns a process from a browser text
field, so the interesting surfaces are:

- **Command or argument injection** through the console's input. Input is
  validated against an allow-list in `src/console/entrada.ts` and every spawn uses
  an argument vector with `shell: false`. A brand name that reaches the process as
  a *flag* rather than a value is a vulnerability, not a cosmetic bug — it changes
  the scan's configuration silently.
- **Path traversal** through report slugs. Slugs are validated and resolved inside
  the results directory; static files are served from a fixed map, never from a
  URL segment.
- **Anything reachable off-loopback.** The console binds `127.0.0.1` only. A code
  path that makes it listen on another interface is a vulnerability.

## Handling of third-party data

Scan results contain domain names and, for `.br` registries, registrant names of
natural persons. They are excluded from this repository by `.gitignore` and must
stay out of it. If you find third-party personal data committed here, that is a
reportable defect — please email rather than open an issue.
