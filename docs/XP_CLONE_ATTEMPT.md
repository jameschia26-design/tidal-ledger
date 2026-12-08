# Offline XP clone attempt — 2026-12-05

- Source: existing `peachtree-xp` container. Closed report selection, trial balance, and Peachtree through GUI; no save prompt appeared.
- Selected Windows Start > Turn Off Computer > Turn Off. Windows displayed an End Program dialog for Database Service Manager, with a Pervasive.SQL Workgroup Engine warning behind it: remote and/or local applications remained connected; continuing could leave the system improperly cleaned up.
- Cancelled End Program and selected No on the Pervasive warning. Did not force termination.
- Source container remains running, Windows desktop visible. Shutdown did not complete. No clone or disk copy created; isolation and boot not verified. No company data deleted or edited. Original backup was not accessed or changed during this attempt.
- Blocker: active database connections must be identified and closed safely before retrying graceful shutdown. Do not copy the running disk or force shutdown.
