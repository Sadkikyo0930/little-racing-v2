# REWORK-07 / P0-1 evidence (isolated candidate)

- verifySession fabricated ok:true path removed; approval bound to real gateway __liveVerify receipt (device/family/account/operation all bound, remaining_seconds>0), fail-closed when absent. Binding test 4/4 PASS.
- PWA contract test stale assertions fixed per REWORK-07 (A3/A4/B1/C5/D2/D3), functional safety assertions kept (fail-closed/3-accounts/1800s/no-prod-write), 23/23 PASS.
- production-sha256.json 193 entries rebuilt from real Git blob raw bytes (fixed 80 CRLF/LF mismatches), independent verify 193/193 MATCH; this-round modified files registered by new blob bytes.
- Isolation test A1-A6 6/6 PASS. Isolation boundary: no production write / no main merge / no privilege escalation.
