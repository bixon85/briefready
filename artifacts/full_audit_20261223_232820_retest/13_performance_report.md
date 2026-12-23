# Performance report

Measured 2026-12-23T18:03:29.237511+00:00 on the audit machine against the running backend.

| Metric | Value |
|---|---|
| Analysis time (14 requests) | min 14.03s, median 14.82s, max 15.72s |
| Brief fetch time | median 0.91s, max 1.11s |
| Backend health | HTTP 200 |

Notes: latency is dominated by round trips to the managed PostgreSQL instance (Supabase,
eu-west-1) from this machine, not by the extraction engine. No browser errors were recorded in
the audit requests. Long request (9000 chars) was rejected by validation with a readable 422.
