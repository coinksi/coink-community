# GEX Lab

Run `npm ci` at the repository root, then `node packages/gexlab/preview.mjs`. Open [the local preview](http://127.0.0.1:5181/). The preview runs independently of the terminal.

Use the demo or import an options snapshot or a snapshot array. Select expirations and strikes to inspect the underlying contracts. The replay uses observations available at the selected time. Chart times use Eastern Time and detail timestamps use UTC.

Preferences and captured history are local to the browser and origin. Export snapshots before clearing site data. Live observations require a host data adapter.

From a Git checkout run `node --import tsx --test packages/gexlab/tests/contract.test.ts` to check pricing, history and rendering.
