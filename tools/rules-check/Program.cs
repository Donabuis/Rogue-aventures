using System.Diagnostics;
using CommonAtlas.Rules;

// usage: RulesCheck <rules dir> <options json> <seasons> [--script-only]
string rules = args[0];
string options = args.Length > 1 ? args[1] : "{}";
int seasons = args.Length > 2 ? int.Parse(args[2]) : 100;
bool native = !args.Contains("--script-only");
// --cache <dir>: keep host-cached results there (also used to pre-build the cache shipped with the game).
int cacheAt = Array.IndexOf(args, "--cache");
string? cacheDir = cacheAt >= 0 && cacheAt + 1 < args.Length ? args[cacheAt + 1] : null;
if (cacheDir != null) Directory.CreateDirectory(cacheDir);

var sw = Stopwatch.StartNew();
var host = new RulesHost(name => { var p = Path.Combine(rules, name); return File.Exists(p) ? File.ReadAllText(p) : null; }, native,
    cacheDir == null ? null : key => { var p = Path.Combine(cacheDir, key + ".json"); return File.Exists(p) ? File.ReadAllText(p) : null; },
    cacheDir == null ? null : (key, text) => File.WriteAllText(Path.Combine(cacheDir, key + ".json"), text))
{
    Log = Console.Error.WriteLine,
};
long loadMs = sw.ElapsedMilliseconds;
sw.Restart();
host.Open(options);
long openMs = sw.ElapsedMilliseconds;
sw.Restart();
int tick = host.Season(seasons);
double perSeason = sw.Elapsed.TotalMilliseconds / Math.Max(1, seasons);
var owner = host.CopyCells<ushort>("owner");
ulong hash = 14695981039346656037UL;
foreach (var o in owner) { hash ^= (byte)o; hash *= 1099511628211UL; hash ^= (byte)(o >> 8); hash *= 1099511628211UL; }
Console.WriteLine($"STATE tick={tick} rng={host.RngState} events={host.EventCount} owner={hash:x16} world={host.Digest()}");
Console.Error.WriteLine($"TIMING kernels={(native ? string.Join(",", host.AppliedPatches) : "off")} load={loadMs}ms open={openMs}ms season={perSeason:F2}ms");
