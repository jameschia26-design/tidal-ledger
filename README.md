# Tidal Ledger

Early local interface preview. No accounting functionality, company storage, sign-in, Peachtree parity, or `.ptb` import is implemented. No sample financial data is shown. Offline session primitives are not an authentication system.

## Run locally

Requires Node.js. Run `npm install`, then `npm run dev` and open the local URL printed by Vite. Run `npm run build` to type-check and build. The development and preview servers bind to localhost only. System fonts are used.

## Local backup inspection

Run `npm run build`, then `python3 inspector.py` and open http://127.0.0.1:8765 on this machine. Use this address, not the Vite development server, for inspection. The server accepts requests only from this local origin. Stop it with Ctrl+C. Do not expose or proxy it to other machines.

The selected file is sent only to the local inspector, held in memory, and never extracted or changed. Inspection verifies ZIP integrity and limits upload (100 MiB), member count (2,000), member expansion (100 MiB), total expansion (500 MiB), and compression ratio (1,000:1); encrypted, unsafe, duplicate and unsupported entries are rejected. Results show counts and a numeric `DDFVersion` from `Details.ini` when unambiguous, not records or member names. Version evidence does not establish compatibility. This is not an import feature. Browser extensions and other local software remain outside this privacy boundary.

Run checks with `python3 -m unittest discover -s tests` and `npm run build`.
