using System;
using System.Collections.Generic;
using CommonAtlas.Sim;
using CommonAtlas.Ui;
using Godot;

namespace CommonAtlas.Map;

/// <summary>
/// Everything drawn on top of the map in screen space so it stays sharp at any zoom: nation names,
/// city marks and labels, landmark pictures, war markers.
/// </summary>
public partial class MapOverlay : Control
{
    private Simulation _sim = null!;
    private MapView _map = null!;
    private readonly Dictionary<int, Landmarks.Picture> _pictures = new();
    private readonly List<Rect2> _taken = new();
    private string _picturesFor = "";

    public bool ShowLabels { get; set; } = true;

    public void Bind(Simulation sim, MapView map)
    {
        _sim = sim;
        _map = map;
        map.CameraChanged += QueueRedraw;
        sim.WorldOpened += () =>
        {
            _pictures.Clear();
            QueueRedraw();
        };
    }

    public override void _Ready()
    {
        MouseFilter = MouseFilterEnum.Ignore;
        ClipContents = true;
    }

    private Landmarks.Picture PictureOf(CityInfo city, NationInfo? owner)
    {
        var header = _sim.Header!;
        bool capital = owner != null && owner.Capital == city.Id;
        bool town = capital && owner!.IsTown;
        // The choice depends on who holds the city, so cache per (city, role).
        int key = city.Id * 4 + (capital ? 1 : 0) + (town ? 2 : 0);
        string stamp = header.MapId + header.Seed;
        if (_picturesFor != stamp)
        {
            _pictures.Clear();
            _picturesFor = stamp;
        }
        if (!_pictures.TryGetValue(key, out var picture))
        {
            picture = Landmarks.Pick(header.MapId, header.W, header.H, header.WrapX, _sim.Terrain, city.Name, city.Cell, capital && !town, town);
            _pictures[key] = picture;
        }
        return picture;
    }

    public override void _Draw()
    {
        var frame = _sim?.Frame;
        if (frame == null || _sim!.Header == null || _map.MapWidth == 0) return;
        float zoom = _map.Zoom;
        var view = new Rect2(Vector2.Zero, Size);
        _taken.Clear();

        // ---- cities: pictures first (they sit under every label)
        var visible = new List<(CityInfo city, NationInfo? owner, Vector2 at, bool capital)>();
        foreach (var city in frame.Cities)
        {
            if (city.Dormant) continue;
            var at = _map.CellToScreen(_map.CellCentre(city.Cell));
            if (!view.Grow(90f).HasPoint(at)) continue;
            var owner = frame.Nation(city.Owner);
            visible.Add((city, owner, at, owner != null && owner.Capital == city.Id));
        }
        visible.Sort((a, b) => a.at.Y.CompareTo(b.at.Y));

        float picture = Mathf.Clamp(zoom * 4.2f, 0f, 92f);
        bool pictures = zoom >= 5.5f;
        foreach (var (city, owner, at, capital) in visible)
        {
            if (pictures && (capital || zoom >= 9f))
            {
                float size = capital ? picture : picture * 0.78f;
                var plate = new Rect2(at.X - size / 2f, at.Y - size * 0.80f, size, size);
                var art = PictureOf(city, owner);
                // A dark rim keeps the building readable on any ink.
                float rim = Mathf.Max(1f, size * 0.022f);
                for (int k = 0; k < 8; k++)
                {
                    float a = k * Mathf.Pi / 4f;
                    var shifted = new Rect2(plate.Position + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * rim, plate.Size);
                    Landmarks.Draw(this, art, shifted, new Color(0.05f, 0.06f, 0.11f, 0.9f));
                }
                Landmarks.Draw(this, art, plate, Colors.White);
            }
            else
            {
                DrawCityMark(at, capital, zoom);
            }
        }

        if (!ShowLabels) return;

        // ---- nation names: biggest first so they claim space before smaller ones
        var nations = new List<NationInfo>();
        foreach (var nation in frame.Nations)
            if (nation.Alive && nation.Land > 0 && _map.Shapes.ContainsKey(nation.Id)) nations.Add(nation);
        nations.Sort((a, b) => b.Land.CompareTo(a.Land));
        var title = Look.Display;
        foreach (var nation in nations)
        {
            var shape = _map.Shapes[nation.Id];
            var at = _map.CellToScreen(shape.Anchor);
            if (!view.Grow(160f).HasPoint(at)) continue;
            string text = nation.Name.ToUpperInvariant();
            // Fit the name to the width of the country: roughly its diameter on screen.
            float room = Mathf.Sqrt(shape.Area) * zoom * 1.25f;
            int size = (int)Mathf.Clamp(room / (0.66f * Math.Max(4, text.Length)), 0f, 30f);
            if (size < 10) continue;
            var extent = title.GetStringSize(text, HorizontalAlignment.Left, -1, size);
            var box = new Rect2(at.X - extent.X / 2f, at.Y - extent.Y / 2f, extent.X, extent.Y);
            if (Collides(box.Grow(-size * 0.15f))) continue;
            _taken.Add(box.Grow(-size * 0.15f));
            var baseline = new Vector2(box.Position.X, box.Position.Y + title.GetAscent(size));
            DrawStringOutline(title, baseline, text, HorizontalAlignment.Left, -1, size, Mathf.Max(4, size / 4), new Color(0.07f, 0.09f, 0.14f, 0.92f));
            DrawString(title, baseline, text, HorizontalAlignment.Left, -1, size, _map.SelectedNation == nation.Id ? Look.Gold : Look.Cream);
        }

        // ---- city labels: capitals first
        if (zoom < 3.2f) return;
        visible.Sort((a, b) =>
        {
            int byRole = b.capital.CompareTo(a.capital);
            return byRole != 0 ? byRole : (b.owner?.Land ?? 0).CompareTo(a.owner?.Land ?? 0);
        });
        var body = Look.BodyBold;
        foreach (var (city, owner, at, capital) in visible)
        {
            if (!capital && zoom < 6.5f) continue;
            int size = capital ? 13 : 12;
            var extent = body.GetStringSize(city.Name, HorizontalAlignment.Left, -1, size);
            float below = pictures && (capital || zoom >= 9f) ? (capital ? picture : picture * 0.78f) * 0.22f + 2f : 8f;
            var box = new Rect2(at.X - extent.X / 2f - 7f, at.Y + below, extent.X + 14f, extent.Y + 3f);
            if (!view.Intersects(box) || Collides(box)) continue;
            _taken.Add(box);
            DrawStyleBox(Look.LabelPill, box);
            DrawString(body, new Vector2(box.Position.X + 7f, box.Position.Y + 1.5f + body.GetAscent(size)), city.Name, HorizontalAlignment.Left, -1, size, capital ? Look.Cream : new Color(0.93f, 0.96f, 0.96f));
        }

        // ---- wars: crossed blades between the two capitals' nearest frontier
        foreach (var war in frame.Wars)
        {
            if (!_map.Shapes.TryGetValue(war.A, out var a) || !_map.Shapes.TryGetValue(war.B, out var b)) continue;
            var middle = (_map.CellToScreen(a.Anchor) + _map.CellToScreen(b.Anchor)) / 2f;
            if (!view.Grow(20f).HasPoint(middle) || zoom < 2.6f) continue;
            DrawWarMark(middle);
        }
    }

    private bool Collides(Rect2 box)
    {
        foreach (var other in _taken)
            if (other.Intersects(box)) return true;
        return false;
    }

    private void DrawCityMark(Vector2 at, bool capital, float zoom)
    {
        if (capital)
        {
            float r = Mathf.Clamp(zoom * 0.9f, 4.2f, 7.5f);
            DrawCircle(at, r + 1.9f, new Color(0.05f, 0.11f, 0.19f));
            DrawCircle(at, r + 0.4f, new Color(1f, 0.88f, 0.57f));
            DrawCircle(at, r - 0.7f, new Color(0.08f, 0.15f, 0.22f));
            var star = new Vector2[10];
            for (int s = 0; s < 10; s++)
            {
                float f = s * Mathf.Pi / 5f, rr = r * (s % 2 == 1 ? 0.37f : 0.845f);
                star[s] = at + new Vector2(Mathf.Sin(f) * rr, -Mathf.Cos(f) * rr);
            }
            DrawColoredPolygon(star, new Color(1f, 0.87f, 0.33f));
        }
        else if (zoom >= 3.4f)
        {
            float r = Mathf.Clamp(zoom * 0.5f, 2.4f, 4.5f);
            DrawCircle(at, r + 1.3f, new Color(0.06f, 0.12f, 0.2f));
            DrawCircle(at, r, new Color(1f, 0.94f, 0.72f));
        }
    }

    private void DrawWarMark(Vector2 at)
    {
        DrawCircle(at, 11f, new Color(0.09f, 0.13f, 0.19f, 0.92f));
        DrawArc(at, 11f, 0f, Mathf.Tau, 28, new Color(0.96f, 0.73f, 0.38f), 1.4f, true);
        var blade = new Color(1f, 0.94f, 0.82f);
        DrawLine(at + new Vector2(-5.5f, 5.5f), at + new Vector2(5.5f, -5.5f), blade, 2f, true);
        DrawLine(at + new Vector2(5.5f, 5.5f), at + new Vector2(-5.5f, -5.5f), blade, 2f, true);
        DrawLine(at + new Vector2(-6.5f, 2.5f), at + new Vector2(-2.5f, 6.5f), new Color(0.96f, 0.73f, 0.38f), 2f, true);
        DrawLine(at + new Vector2(6.5f, 2.5f), at + new Vector2(2.5f, 6.5f), new Color(0.96f, 0.73f, 0.38f), 2f, true);
    }
}
