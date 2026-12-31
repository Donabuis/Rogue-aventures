using System;
using System.Collections.Generic;
using Jint;
using Jint.Native;
using Jint.Native.Object;
using Jint.Runtime;
using Jint.Runtime.Interop;
using Jint.Runtime.Modules;

namespace CommonAtlas.Rules;

/// <summary>
/// Runs the game's rule modules (the .mjs files under res://rules) in an embedded script engine
/// and exposes the world to the native client. Not thread-safe: use it from one thread only
/// (see <see cref="SimThread"/>).
/// </summary>
public sealed class RulesHost
{
    private readonly Engine _engine;
    private readonly ObjectInstance _bridge;
    private readonly Dictionary<string, JsValue> _functions = new();

    /// <summary>Names of kernel patches that were applied to module sources while loading.</summary>
    public IReadOnlyList<string> AppliedPatches => _loader.Applied;
    private readonly RuleModuleLoader _loader;

    public Action<string>? Log { get; set; }

    /// <summary>Optional store for results the rules ask the host to keep between runs (see host-prelude.js).</summary>
    public Func<string, string?>? CacheRead { get; set; }
    public Action<string, string>? CacheWrite { get; set; }

    /// <param name="readModule">Returns the source text of a rule module by file name (for example "engine.mjs"), or null.</param>
    /// <param name="useNativeKernels">Replace the hottest script loops with their C# kernels.</param>
    public RulesHost(Func<string, string?> readModule, bool useNativeKernels = true,
        Func<string, string?>? cacheRead = null, Action<string, string>? cacheWrite = null)
    {
        CacheRead = cacheRead;
        CacheWrite = cacheWrite;
        _loader = new RuleModuleLoader(readModule, useNativeKernels);
        _engine = new Engine(options =>
        {
            options.Modules.ModuleLoader = _loader;
        });
        InstallGlobals();
        string? prelude = readModule("host-prelude.js");
        if (prelude != null) _engine.Execute(prelude);
        _bridge = _engine.Modules.Import("./host-bridge.mjs");
    }

    private void InstallGlobals()
    {
        var console = new JsObject(_engine);
        JsValue Print(JsValue self, JsValue[] args)
        {
            Log?.Invoke(string.Join(" ", Array.ConvertAll(args, a => a.ToString())));
            return JsValue.Undefined;
        }
        foreach (var name in new[] { "log", "info", "warn", "error", "debug" })
            console.Set(name, new ClrFunction(_engine, name, Print));
        _engine.SetValue("console", console);

        var native = new JsObject(_engine);
        native.Set("supplyFill", new ClrFunction(_engine, "supplyFill", (self, a) =>
        {
            // (supply, edges, queue, owner, ruins, tick, worldWidth, from, count) -> new count
            int count = NativeKernels.SupplyFill(
                TypedArrayAccess.Bytes(a[0]),
                TypedArrayAccess.As<int>(a[1]),
                TypedArrayAccess.As<int>(a[2]),
                TypedArrayAccess.As<ushort>(a[3]),
                TypedArrayAccess.As<uint>(a[4]),
                TypeConverter.ToNumber(a[5]),
                (int)TypeConverter.ToNumber(a[6]),
                (int)TypeConverter.ToNumber(a[7]),
                (int)TypeConverter.ToNumber(a[8]));
            return JsNumber.Create(count);
        }));
        native.Set("cacheRead", new ClrFunction(_engine, "cacheRead", (self, a) =>
        {
            string? hit = CacheRead?.Invoke(a[0].ToString());
            return hit == null ? JsValue.Undefined : (JsValue)hit;
        }));
        native.Set("cacheWrite", new ClrFunction(_engine, "cacheWrite", (self, a) =>
        {
            CacheWrite?.Invoke(a[0].ToString(), a[1].ToString());
            return JsValue.Undefined;
        }));
        _engine.SetValue("__atlasNative", native);
    }

    private JsValue Function(string name)
    {
        if (!_functions.TryGetValue(name, out var f))
        {
            f = _bridge.Get(name);
            if (f.IsUndefined()) throw new MissingMethodException("host-bridge.mjs", name);
            _functions[name] = f;
        }
        return f;
    }

    private JsValue Call(string name, params JsValue[] args) => _engine.Call(Function(name), args);

    private static string Text(JsValue v) => v.IsString() ? v.AsString() : v.ToString();

    // ------------------------------------------------------------------ lifecycle
    public string Catalogue() => Text(Call("catalogue"));

    /// <summary>Starts a world. Options JSON: mapId, seed, size, scenario, play, large, cells, blank, alternate, tiers, rules.</summary>
    public string Open(string optionsJson) => Text(Call("open", optionsJson));

    public string Load(string saveJson) => Text(Call("load", saveJson));

    /// <summary>Opens a shipped story bookmark (the unwrapped JSON record).</summary>
    public string OpenStory(string recordJson) => Text(Call("openStory", recordJson));

    public string Save(string viewJson = "") => Text(Call("save", viewJson));

    /// <summary>Advances the world by whole seasons and returns the new tick.</summary>
    public int Season(int count = 1) => (int)TypeConverter.ToNumber(Call("season", count));

    public string Act(string type, string argsJson = "") => Text(Call("act", type, argsJson));

    /// <summary>Turns Smart Mode's adaptive clock on or off; returns its state as JSON ("null" when off).</summary>
    public string Smart(bool on) => Text(Call("smart", on));

    /// <summary>Tells the Smart Mode clock that real time passed; returns its state as JSON ("null" when off).</summary>
    public string SmartAdvance(double milliseconds) => Text(Call("smartAdvance", milliseconds));

    // ------------------------------------------------------------------ views
    public string Frame() => Text(Call("frame"));

    public string EventsSince(int index) => Text(Call("eventsSince", index));

    public string NationDetail(int id) => Text(Call("nationDetail", id));

    /// <summary>The nation's flag as SVG markup (empty when it has none).</summary>
    public string Flag(int id) => Text(Call("flag", id));

    /// <summary>Hash of the complete world state, computed by the rules themselves (see host-bridge.mjs).</summary>
    public string Digest() => Text(Call("digest"));

    private ObjectInstance World() => Call("world").AsObject();

    /// <summary>Raw state of the live world's random stream (for parity checks).</summary>
    public uint RngState => (uint)TypeConverter.ToNumber(World().Get("rng"));

    public int EventCount => (int)World().Get("events").AsArray().Length;

    /// <summary>Copies one of the world's per-cell arrays (terrain, owner, title, home, region, fort, ruins, supply).</summary>
    public T[] CopyCells<T>(string field) where T : struct => TypedArrayAccess.As<T>(World().Get(field)).ToArray();

    /// <summary>Copies a per-cell array into an existing buffer of the same length; returns false when sizes differ.</summary>
    public bool CopyCellsInto<T>(string field, T[] target) where T : struct
    {
        var source = TypedArrayAccess.As<T>(World().Get(field));
        if (source.Length != target.Length) return false;
        source.CopyTo(target);
        return true;
    }
}

/// <summary>Resolves rule modules from a flat directory and applies kernel patches to their sources.</summary>
internal sealed class RuleModuleLoader : ModuleLoader
{
    private readonly Func<string, string?> _read;
    private readonly bool _patch;
    public List<string> Applied { get; } = new();

    public RuleModuleLoader(Func<string, string?> read, bool patch)
    {
        _read = read;
        _patch = patch;
    }

    public override ResolvedSpecifier Resolve(string? referencingModuleLocation, ModuleRequest moduleRequest)
    {
        string name = moduleRequest.Specifier;
        int slash = name.LastIndexOf('/');
        if (slash >= 0) name = name.Substring(slash + 1);
        return new ResolvedSpecifier(moduleRequest, name, new Uri("file:///rules/" + name), SpecifierType.RelativeOrAbsolute);
    }

    protected override string LoadModuleContents(Engine engine, ResolvedSpecifier resolved)
    {
        string code = _read(resolved.Key) ?? throw new System.IO.FileNotFoundException("Rule module not found: " + resolved.Key);
        return _patch ? KernelPatches.Apply(resolved.Key, code, Applied) : code;
    }
}

/// <summary>
/// Source patches that route a script loop to its native kernel. A patch replaces one exact
/// piece of text; if a rule module changes and the text is no longer there, the patch is
/// skipped and the script version keeps running (slower, same result).
/// </summary>
internal static class KernelPatches
{
    private readonly record struct Patch(string Module, string Name, string Find, string Replace);

    private static readonly Patch[] All =
    {
        new("engine.mjs", "supply-fill",
            "  const s = (c) => {\n" +
            "    for (let l = c; l < r; l++) {\n" +
            "      const d = n[l],\n" +
            "        f = e.owner[d],\n" +
            "        h = Math.max(24, i[d] - (e.w >= 1e3 ? 1 : 3));\n" +
            "      for (let g = d * 5; g < d * 5 + 5; g++) {\n" +
            "        const u = a[g];\n" +
            "        if (u >= 0 && !i[u] && e.owner[u] === f && e.ruins[u] <= e.tick) {\n" +
            "          i[u] = h;\n" +
            "          n[r++] = u;\n" +
            "        }\n" +
            "      }\n" +
            "    }\n" +
            "  };\n",
            "  const s = (c) => {\n" +
            "    r = __atlasNative.supplyFill(i, a, n, e.owner, e.ruins, e.tick, e.w, c, r);\n" +
            "  };\n"),
        // The base map of Europe is rasterised from coastline polygons the first time it is needed;
        // that takes seconds in the interpreter and its result depends only on this module.
        new("geography.mjs", "europe-base-cache", "D??=Q();", "D??=__atlasCache(\"geography-europe-{hash}\",Q);"),
    };

    public static string Apply(string module, string code, List<string> applied)
    {
        string? stamp = null;
        foreach (var patch in All)
        {
            if (patch.Module != module) continue;
            string normalized = code.Replace("\r\n", "\n");
            int at = normalized.IndexOf(patch.Find, StringComparison.Ordinal);
            if (at < 0 || normalized.IndexOf(patch.Find, at + 1, StringComparison.Ordinal) >= 0) continue;
            // {hash} in a replacement stands for a hash of the unpatched module, so cached
            // results are tied to the exact rules that produced them.
            stamp ??= Stamp(normalized);
            code = normalized.Substring(0, at) + patch.Replace.Replace("{hash}", stamp) + normalized.Substring(at + patch.Find.Length);
            applied.Add(patch.Name);
        }
        return code;
    }

    private static string Stamp(string text)
    {
        ulong hash = 14695981039346656037UL;
        foreach (char c in text)
        {
            hash ^= c;
            hash *= 1099511628211UL;
        }
        return hash.ToString("x16");
    }
}
