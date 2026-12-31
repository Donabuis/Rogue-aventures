// Runs the same bridge module in Node (the reference engine) and prints the same STATE line as RulesCheck.
import { pathToFileURL } from "node:url";
import path from "node:path";
const [rules, options = "{}", seasons = "100"] = process.argv.slice(2);
const bridge = await import(pathToFileURL(path.join(rules, "host-bridge.mjs")).href);
let t0 = performance.now();
bridge.open(options);
const openMs = performance.now() - t0;
t0 = performance.now();
const tick = bridge.season(Number(seasons));
const per = (performance.now() - t0) / Math.max(1, Number(seasons));
const w = bridge.world();
let hash = 14695981039346656037n;
for (const o of w.owner) { hash ^= BigInt(o & 255); hash = (hash * 1099511628211n) & 0xffffffffffffffffn; hash ^= BigInt(o >> 8); hash = (hash * 1099511628211n) & 0xffffffffffffffffn; }
console.log(`STATE tick=${tick} rng=${w.rng} events=${w.events.length} owner=${hash.toString(16).padStart(16, "0")} world=${bridge.digest()}`);
console.error(`TIMING node open=${openMs.toFixed(0)}ms season=${per.toFixed(2)}ms`);
