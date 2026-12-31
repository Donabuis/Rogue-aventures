using System.Collections.Generic;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace CommonAtlas.Sim;

// Plain data the rules hand to the client (see rules/host-bridge.mjs). Field names match the JSON.

public sealed class WorldHeader
{
    public string MapId { get; set; } = "";
    public string MapName { get; set; } = "";
    public int W { get; set; }
    public int H { get; set; }
    public bool WrapX { get; set; }
    public string Seed { get; set; } = "";
    public int Tick { get; set; }
    public int Player { get; set; }
    public bool Settled { get; set; }
    public bool Settlements { get; set; }
    public string Scenario { get; set; } = "";
    public List<RegionInfo> Regions { get; set; } = new();
    public string Credit { get; set; } = "";
    /// <summary>Where a story or save wants the camera: a nation id and a cell (-1 for none).</summary>
    public FocusInfo? Focus { get; set; }
}

public sealed class FocusInfo
{
    public int Nation { get; set; }
    public int Cell { get; set; } = -1;
}

public sealed class StoryInfo
{
    public string Title { get; set; } = "";
    public string Parties { get; set; } = "";
    public string Blurb { get; set; } = "";
    public string Kind { get; set; } = "";
    public string Action { get; set; } = "";
    public string File { get; set; } = "";
}

/// <summary>State of Smart Mode's clock after a season or a stretch of real time.</summary>
public sealed class SmartState
{
    public double Rate { get; set; } = 1;
    public string Reason { get; set; } = "";
    public double Fraction { get; set; }
    /// <summary>True when the clock picked a new story during the last season.</summary>
    public bool Cued { get; set; }
    public SmartCue? Cue { get; set; }
}

public sealed class SmartCue
{
    public int Cell { get; set; } = -1;
    public string Text { get; set; } = "";
    public string Label { get; set; } = "";
    public string Kind { get; set; } = "";
    public string Why { get; set; } = "";
    public int Tick { get; set; }
}

public sealed class CommandResult
{
    public bool Ok { get; set; }
    public string Message { get; set; } = "";
}

public sealed class RegionInfo
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
}

public sealed class FlagInfo
{
    public string Layout { get; set; } = "";
    public List<string> Colors { get; set; } = new();
    public string Emblem { get; set; } = "";
}

public sealed class NationInfo
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Color { get; set; } = "#e0c398";
    public int[] Ink { get; set; } = { 224, 195, 152 };
    public string Culture { get; set; } = "";
    public string Doctrine { get; set; } = "";
    public int Capital { get; set; }
    public FlagInfo? Flag { get; set; }
    public double Gold { get; set; }
    public double Ce { get; set; }
    public int Land { get; set; }
    public int LegalLand { get; set; }
    public bool Alive { get; set; }
    public bool IsTown { get; set; }
    public string Government { get; set; } = "";
    public int Cities { get; set; }
    public string Stance { get; set; } = "";
}

public sealed class CityInfo
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public int Cell { get; set; }
    public int Region { get; set; }
    public int Core { get; set; }
    public int Owner { get; set; }
    public bool Dormant { get; set; }
}

public sealed class WarInfo
{
    public int A { get; set; }
    public int B { get; set; }
    public int Since { get; set; }
    public double Score { get; set; }
    public string Cause { get; set; } = "";
    public int Objective { get; set; } = -1;
}

public sealed class PairInfo
{
    public int A { get; set; }
    public int B { get; set; }
    public int Until { get; set; }
}

public sealed class FrameData
{
    public int Tick { get; set; }
    public int Year { get; set; }
    public string Season { get; set; } = "";
    public int Player { get; set; }
    public int Events { get; set; }
    public List<NationInfo> Nations { get; set; } = new();
    public List<CityInfo> Cities { get; set; } = new();
    public List<WarInfo> Wars { get; set; } = new();
    public List<PairInfo> Alliances { get; set; } = new();
    public List<PairInfo> Truces { get; set; } = new();
    public int[] Moves { get; set; } = System.Array.Empty<int>();

    private Dictionary<int, NationInfo>? _byId;

    public NationInfo? Nation(int id)
    {
        if (_byId == null)
        {
            _byId = new Dictionary<int, NationInfo>(Nations.Count);
            foreach (var n in Nations) _byId[n.Id] = n;
        }
        return _byId.TryGetValue(id, out var found) ? found : null;
    }
}

public sealed class EventInfo
{
    public int I { get; set; }
    public int Tick { get; set; }
    public string Kind { get; set; } = "";
    public string Text { get; set; } = "";
    public int[] Actors { get; set; } = System.Array.Empty<int>();
    public int Cell { get; set; } = -1;
    public string Cause { get; set; } = "";

    public int Year => Tick / 4 + 1;
}

public sealed class CatalogueEntry
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Style { get; set; } = "";
    public string Seed { get; set; } = "";
    public string Brief { get; set; } = "";
    public int Nation { get; set; }
    public string Opening { get; set; } = "";
}

public sealed class SizeEntry
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public int W { get; set; }
    public int H { get; set; }
    public int Nations { get; set; }
}

public sealed class Catalogue
{
    public List<CatalogueEntry> Worlds { get; set; } = new();
    public List<CatalogueEntry> Wild { get; set; } = new();
    public List<SizeEntry> Sizes { get; set; } = new();
    public List<CatalogueEntry> Scenarios { get; set; } = new();
}

public static class Json
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNameCaseInsensitive = true,
        NumberHandling = JsonNumberHandling.AllowReadingFromString,
    };

    public static T Parse<T>(string text) where T : new() => JsonSerializer.Deserialize<T>(text, Options) ?? new T();

    public static string Write(object value) => JsonSerializer.Serialize(value, new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase });
}
