using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using Godot;

namespace CommonAtlas.Map;

/// <summary>
/// The illustrated settlement art: four sprite sheets and the rules that decide which building a
/// city shows. The choice follows the web client's landmark table so the same city gets the same
/// picture on both.
/// </summary>
public static class Landmarks
{
    // Sprite rectangles in sheet design units (sheet 0 is 1254 units wide, the others 1448).
    private static readonly int[][] Rects =
    {
        new[] { 6, 14, 386, 370 }, new[] { 426, 40, 395, 343 }, new[] { 844, 3, 407, 380 }, new[] { 0, 394, 416, 398 },
        new[] { 419, 395, 416, 397 }, new[] { 837, 394, 417, 398 }, new[] { 3, 810, 410, 398 }, new[] { 416, 818, 421, 392 },
        new[] { 842, 813, 411, 394 },
        new[] { 0, 29, 351, 319 }, new[] { 357, 2, 354, 346 }, new[] { 724, 0, 361, 350 }, new[] { 1090, 0, 357, 349 },
        new[] { 0, 359, 350, 347 }, new[] { 357, 351, 343, 355 }, new[] { 703, 375, 382, 331 }, new[] { 1089, 350, 359, 355 },
        new[] { 0, 741, 357, 325 }, new[] { 359, 708, 354, 354 }, new[] { 716, 708, 366, 359 }, new[] { 1086, 731, 362, 335 },
        new[] { 7, 38, 351, 296 }, new[] { 364, 41, 353, 293 }, new[] { 722, 31, 359, 301 }, new[] { 1089, 51, 355, 279 },
        new[] { 4, 381, 352, 309 }, new[] { 362, 365, 356, 323 }, new[] { 722, 389, 361, 299 }, new[] { 1093, 357, 355, 340 },
        new[] { 0, 744, 358, 303 }, new[] { 365, 726, 353, 320 }, new[] { 722, 715, 361, 331 }, new[] { 1086, 716, 362, 330 },
        new[] { 1, 6, 359, 334 }, new[] { 364, 11, 356, 326 }, new[] { 726, 10, 357, 331 }, new[] { 1089, 0, 358, 342 },
        new[] { 1, 363, 359, 333 }, new[] { 362, 358, 354, 346 }, new[] { 719, 360, 365, 345 }, new[] { 1085, 364, 362, 330 },
        new[] { 0, 725, 360, 345 }, new[] { 362, 712, 355, 357 }, new[] { 721, 729, 363, 340 }, new[] { 1085, 709, 362, 361 },
    };

    private static readonly string[] Capitals =
        { "London", "Paris", "Turin", "Milan", "Munich", "Vienna", "Madrid", "Brussels", "Berlin", "Warsaw", "Copenhagen", "Buda" };

    public static readonly string[] MonumentNames =
    {
        "Tower of London", "Notre-Dame", "Mole Antonelliana", "Milan Cathedral", "Frauenkirche", "St Stephen’s Cathedral",
        "Royal Palace", "Town Hall", "Brandenburg Gate", "Royal Castle", "Nyhavn", "Buda Castle",
    };

    // Cities whose picture is assembled from several sprites: sprite index, x, y, size (percent of the plate).
    private static readonly Dictionary<string, int[][]> Composed = new()
    {
        ["Zagreb"] = new[] { new[] { 32, 6, 0, 85 }, new[] { 26, 45, 41, 56 }, new[] { 37, 0, 48, 53 } },
        ["Florence"] = new[] { new[] { 5, 18, -1, 83 }, new[] { 37, 0, 42, 58 } },
        ["Rome"] = new[] { new[] { 5, 1, 0, 67 }, new[] { 15, 6, 3, 95 }, new[] { 0, 1, 57, 43 } },
        ["Prague"] = new[] { new[] { 41, 18, -2, 79 }, new[] { 3, 0, 33, 64 }, new[] { 33, 48, 48, 52 } },
        ["Kraków"] = new[] { new[] { 4, 0, 0, 87 }, new[] { 26, 37, 36, 64 } },
        ["Dresden"] = new[] { new[] { 18, 1, 0, 79 }, new[] { 33, 32, 29, 69 } },
        ["Belgrade"] = new[] { new[] { 29, 0, -3, 92 }, new[] { 23, 1, 45, 54 }, new[] { 33, 40, 39, 60 } },
        ["Bern"] = new[] { new[] { 28, 1, 2, 84 }, new[] { 26, 36, 35, 64 } },
        ["Innsbruck"] = new[] { new[] { 28, 23, 1, 78 }, new[] { 23, 0, 37, 63 } },
        ["Grenoble"] = new[] { new[] { 8, 2, 0, 85 }, new[] { 0, 45, 45, 55 } },
        ["Naples"] = new[] { new[] { 32, 25, 0, 76 }, new[] { 1, 0, 28, 72 } },
        ["Genoa"] = new[] { new[] { 29, 19, -6, 82 }, new[] { 38, 0, 24, 76 } },
        ["Marseille"] = new[] { new[] { 39, 23, -1, 78 }, new[] { 1, 0, 31, 69 } },
        ["Cagliari"] = new[] { new[] { 29, 0, -6, 82 }, new[] { 24, 33, 30, 68 } },
        ["Ajaccio"] = new[] { new[] { 39, -1, 6, 78 }, new[] { 24, 39, 37, 62 } },
        ["Lyon"] = new[] { new[] { 32, -1, 0, 83 }, new[] { 33, 32, 29, 69 } },
        ["Nuremberg"] = new[] { new[] { 8, 25, 1, 75 }, new[] { 26, 0, 30, 70 } },
        ["Barcelona"] = new[] { new[] { 37, 5, 0, 86 }, new[] { 38, 38, 35, 62 } },
        ["Strasbourg"] = new[] { new[] { 3, 14, 0, 88 }, new[] { 33, 0, 43, 57 } },
        ["Bordeaux"] = new[] { new[] { 26, -1, 0, 83 }, new[] { 37, 42, 40, 59 } },
        ["York"] = new[] { new[] { 26, 16, -2, 82 }, new[] { 27, 0, 37, 60 } },
        ["Edinburgh"] = new[] { new[] { 27, 1, -2, 82 }, new[] { 39, 40, 37, 60 } },
        ["Dublin"] = new[] { new[] { 39, 16, -2, 82 }, new[] { 26, 0, 37, 60 } },
        ["Rouen"] = new[] { new[] { 3, 1, -2, 82 }, new[] { 33, 40, 37, 60 } },
        ["Rennes"] = new[] { new[] { 29, 16, -2, 82 }, new[] { 21, 0, 37, 60 } },
        ["Dijon"] = new[] { new[] { 26, 1, -2, 82 }, new[] { 37, 40, 37, 60 } },
        ["Toulouse"] = new[] { new[] { 37, 16, -2, 82 }, new[] { 3, 0, 37, 60 } },
        ["Venice"] = new[] { new[] { 5, 1, -2, 82 }, new[] { 38, 40, 37, 60 } },
        ["Stuttgart"] = new[] { new[] { 32, 16, -2, 82 }, new[] { 23, 0, 37, 60 } },
        ["Cologne"] = new[] { new[] { 3, 1, -2, 82 }, new[] { 41, 40, 37, 60 } },
        ["Amsterdam"] = new[] { new[] { 21, 16, -2, 82 }, new[] { 38, 0, 37, 60 } },
        ["Stettin"] = new[] { new[] { 40, 1, -2, 82 }, new[] { 21, 40, 37, 60 } },
        ["Poznań"] = new[] { new[] { 41, 16, -2, 82 }, new[] { 26, 0, 37, 60 } },
        ["Aarhus"] = new[] { new[] { 22, 1, -2, 82 }, new[] { 36, 40, 37, 60 } },
        ["Malmö"] = new[] { new[] { 36, 16, -2, 82 }, new[] { 22, 0, 37, 60 } },
        ["Seville"] = new[] { new[] { 15, 1, -2, 82 }, new[] { 37, 40, 37, 60 } },
        ["Zaragoza"] = new[] { new[] { 32, 16, -2, 82 }, new[] { 5, 0, 37, 60 } },
        ["Cluj"] = new[] { new[] { 28, 1, -2, 82 }, new[] { 41, 40, 37, 60 } },
        ["Lisbon"] = new[] { new[] { 24, 16, -2, 82 }, new[] { 38, 0, 37, 60 } },
        ["Santiago"] = new[] { new[] { 3, 1, -2, 82 }, new[] { 24, 40, 37, 60 } },
        ["Hanover"] = new[] { new[] { 27, 16, -2, 82 }, new[] { 26, 0, 37, 60 } },
        ["Gdańsk"] = new[] { new[] { 40, 1, -2, 82 }, new[] { 33, 40, 37, 60 } },
        ["Stockholm"] = new[] { new[] { 36, 16, -2, 82 }, new[] { 40, 0, 37, 60 } },
        ["Oslo"] = new[] { new[] { 28, 1, -2, 82 }, new[] { 22, 40, 37, 60 } },
        ["Palermo"] = new[] { new[] { 24, 16, -2, 82 }, new[] { 5, 0, 37, 60 } },
        ["Chambéry"] = new[] { new[] { 8, 1, -2, 82 }, new[] { 28, 40, 37, 60 } },
        ["Riga"] = new[] { new[] { 40, 16, -2, 82 }, new[] { 26, 0, 37, 60 } },
        ["Ioannina"] = new[] { new[] { 28, 1, -2, 82 }, new[] { 24, 40, 37, 60 } },
        ["Orléans"] = new[] { new[] { 33, 16, -2, 82 }, new[] { 3, 0, 37, 60 } },
    };

    private static readonly Texture2D?[] Sheets = new Texture2D?[4];

    private static Texture2D? Sheet(int index)
    {
        Sheets[index] ??= GD.Load<Texture2D>($"res://assets/art/landmarks/atlas{index}.webp");
        return Sheets[index];
    }

    private static int SheetOf(int sprite) => sprite >= 33 ? 3 : sprite >= 21 ? 2 : sprite >= 9 ? 1 : 0;

    /// <summary>Draws one sprite into a square plate, bottom-centred, keeping its proportions.</summary>
    public static void DrawSprite(CanvasItem canvas, int sprite, Rect2 plate, Color modulate)
    {
        if (sprite < 0 || sprite >= Rects.Length) return;
        var sheet = Sheet(SheetOf(sprite));
        if (sheet == null) return;
        var r = Rects[sprite];
        float scale = sheet.GetWidth() / (sprite >= 9 ? 1448f : 1254f);
        var source = new Rect2(r[0] * scale, r[1] * scale, r[2] * scale, r[3] * scale);
        float height = Mathf.Min(1f, (float)r[3] / r[2]) * plate.Size.Y;
        float width = Mathf.Min(1f, (float)r[2] / r[3]) * plate.Size.X;
        var target = new Rect2(plate.Position.X + (plate.Size.X - width) / 2f, plate.Position.Y + plate.Size.Y - height, width, height);
        canvas.DrawTextureRectRegion(sheet, target, source, modulate);
    }

    /// <summary>Draws a city's picture (a single sprite or an assembled group) into a square plate.</summary>
    public static void Draw(CanvasItem canvas, Picture picture, Rect2 plate, Color modulate)
    {
        if (picture.Parts != null)
        {
            float unit = plate.Size.X / 100f;
            foreach (var part in picture.Parts)
                DrawSprite(canvas, part[0], new Rect2(plate.Position + new Vector2(part[1], part[2]) * unit, new Vector2(part[3], part[3]) * unit), modulate);
        }
        else DrawSprite(canvas, picture.Sprite, plate, modulate);
    }

    public readonly record struct Picture(int Sprite, int[][]? Parts, string? Monument);

    private static bool Is(string name, string pattern) => Regex.IsMatch(name, "^(" + pattern + ")$");

    /// <summary>
    /// Chooses the picture for a city. <paramref name="capital"/>: the city is the capital of a state;
    /// <paramref name="foundingTown"/>: it is the seat of a town that is not yet a state.
    /// </summary>
    public static Picture Pick(string mapId, int w, int h, bool wrapX, byte[] terrain, string name, int cell, bool capital, bool foundingTown)
    {
        bool historical = mapId == "europe" || mapId == "earth";
        if (historical && Composed.TryGetValue(name, out var parts)) return new Picture(parts[0][0], parts, null);
        int named = Array.IndexOf(Capitals, name);
        if (historical && named >= 0) return new Picture(named + 9, null, MonumentNames[named]);
        return new Picture(Generic(mapId, w, h, wrapX, terrain, name, cell, capital, foundingTown), null, null);
    }

    private static int Generic(string mapId, int w, int h, bool wrapX, byte[] terrain, string l, int cell, bool capital, bool foundingTown)
    {
        if (mapId == "riftlands" && l == "Lockford") return 2;
        if (mapId == "riftlands" && l == "Mare") return 29;
        int row = cell / w, col = cell % w;
        int mountains = 0, sea = 0, desert = 0, river = 0;
        int reach = Math.Min(5, Math.Max(2, (int)Math.Round(w / 84.0, MidpointRounding.AwayFromZero)));
        for (int k = Math.Max(0, row - reach); k <= Math.Min(h - 1, row + reach); k++)
        {
            for (int e = col - reach; e <= col + reach; e++)
            {
                if (!wrapX && (e < 0 || e >= w)) continue;
                int t = terrain[k * w + (e + w) % w];
                if (t == 0) sea++;
                else if (t == 3) mountains++;
                else if (t == 5) desert++;
                else if (t == 4) river++;
            }
        }
        uint n = unchecked((uint)((cell + 7) ^ (int)((uint)cell >> 5)) * 2654435761u);
        int Choose(params int[] options) => options[(int)((n ^ (n >> 11)) % (uint)options.Length)];
        bool north = row < h * 0.22;
        bool coastal = sea >= reach * 2;
        bool alpine = mountains > reach;
        bool historical = mapId == "earth" || mapId == "europe";
        if (historical)
        {
            if (Is(l, "Venice|Genoa|Trieste")) return 38;
            if (Is(l, "Bordeaux|Florence|Toulouse|Zaragoza|Nice|Barcelona|Zagreb")) return 37;
            if (Is(l, "Dresden|Cologne|Hamburg|Bruges|Belgrade|Rouen|Lyon")) return 33;
            if (Is(l, "Dublin|Edinburgh|Aberdeen|Brest|Calais|Bergen")) return 39;
            if (Is(l, "Gdańsk|Oslo|Stettin|York|Riga")) return 40;
            if (Is(l, "Malmö|Stockholm|Quebec|Québec|Dawson|Irkutsk|Tobolsk")) return 36;
            if (Is(l, "Moscow|Kazan|Kyiv|Kiev")) return 42;
            if (Is(l, "Timbuktu|Kilwa|Kano|Benin City|Mbanza Kongo")) return 34;
            if (Is(l, "Kathmandu|Lhasa|Thimphu")) return 44;
            if (Is(l, "Kraków|Poznań|Hanover|Prague|Strasbourg")) return 41;
            if (Is(l, "Damascus|Fez|Cairo|Marrakesh|Medina")) return 43;
            if (Is(l, "Bangkok|Ayutthaya|Hanoi|Manila|Malacca|Batavia|Jakarta|Banten|Angkor")) return 35;
        }
        if (mapId == "earth")
        {
            if (Is(l, "Chengdu|Guangzhou|Shenyang|Aigun")) return 7;
            if (l == "Hakodate") return 30;
            if (Is(l, "Baghdad|Multan|Mashhad|Bidar")) return 31;
            if (Is(l, "Ternate|Trowulan")) return 35;
        }
        if (north && desert == 0 && !coastal && n % 3 == 0) return capital ? 40 : 36;
        if (desert > reach * 2 && n % 3 != 0) return capital ? 43 : 34;
        if (coastal && n % 3 == 1) return capital ? 39 : Choose(22, 35, 38);
        if (alpine && capital && n % 2 != 0) return Choose(40, 44, 28);
        if (river > reach && n % 2 != 0) return capital ? 41 : 33;
        if (desert == 0 && !alpine && !coastal && n % 4 == 2) return capital ? Choose(41, 42) : Choose(37, 33, 26);
        if (foundingTown)
            return desert > 2 ? 25 : sea >= reach * 2 ? Choose(22, 1, 24) : river > 1 ? 23 : mountains > reach ? Choose(8, 2, 23) : Choose(0, 21, 23, 26, 0, 21);
        if (historical)
        {
            if (Is(l, "Nara|Edo|Hakodate|Kyoto|Osaka|Himeji")) return 30;
            if (Is(l, "Fez|Delhi|Medina|Samarkand|Baghdad|Isfahan|Jaipur")) return 31;
            if (Is(l, "Cairo|Damascus|Kabul|Multan|Timbuktu|Khartoum|Awdaghust")) return 25;
            if (Is(l, "Edinburgh|York|Poznań|Moscow|Hanover")) return 27;
            if (Is(l, "Innsbruck|Chambéry|Grenoble|Bern")) return 28;
            if (Is(l, "Prague|Kraków|Dresden|Toledo|Zagreb|Bremen")) return 32;
            if (Is(l, "Rouen|Cologne|Norwich|Stettin|Nuremberg|Leipzig")) return 26;
            if (Is(l, "Amsterdam|Bruges|Lyon|Lille|Utrecht|Lublin|Wrocław")) return 21;
            if (Is(l, "Athens|Palermo|Naples|Cagliari|Ajaccio|Lisbon")) return 24;
            if (Is(l, "Bristol|Oslo|Gdańsk|Aarhus|Stockholm|Riga|Bergen")) return 22;
            if (Is(l, "Bordeaux|Trent|Salem|Spokane|Quebec|Québec")) return 23;
            if (Is(l, "Dublin|Calais|Caen|Strasbourg|Brest")) return 29;
            if (Is(l, "Beijing|Nanjing|Chengdu|Guangzhou|Shenyang|Nara|Edo|Hakodate|Seoul|Aigun")) return 7;
            if (Is(l, "Istanbul|Cairo|Damascus|Medina|Baghdad|Isfahan|Mashhad|Samarkand|Kazan|Fez|Multan|Delhi")) return 6;
            if (Is(l, "Venice|Florence|Rome|Seville|Athens|Toledo")) return 5;
            if (Is(l, "Lisbon|Gdańsk|Stettin|Barcelona|Marseille|Naples|Palermo|Stockholm|Riga|Aarhus|Malmö|Cagliari|Ajaccio|Amsterdam|Bordeaux|Victoria|Monterey")) return 1;
            if (l == "Moscow") return 4;
            if (Is(l, "Edinburgh|Oslo|Salem|Spokane|Prague|Kraków|Bern")) return 8;
            if (Is(l, "Dresden|Bruges|Cologne|Rouen|Nuremberg")) return 3;
            if (Is(l, "Grenoble|Innsbruck|Chambéry|Zacatecas|Dawson")) return 2;
        }
        if (desert > reach * 2) return capital ? Choose(6, 31) : 25;
        if (mountains > reach) return capital ? Choose(28, 32, 27) : Choose(8, 2, 23, 28);
        if (sea >= reach * 2) return capital ? Choose(22, 29, 1, 32) : Choose(22, 1, 24);
        if (capital) return mapId == "earth" ? Choose(27, 4, 5, 29, 32, 28, 3) : Choose(27, 28, 29, 30, 31, 32, 4, 7, 6, 3);
        if (river > reach) return Choose(23, 3, 26, 29);
        return Choose(0, 3, 21, 23, 26, 8, 29, 0, 21, 26);
    }
}
