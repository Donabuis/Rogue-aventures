using System;
using System.Collections.Generic;
using CommonAtlas.Sim;
using Godot;

namespace CommonAtlas.Map;

/// <summary>
/// The world map: uploads the per-cell state to the GPU, owns the camera and turns touches into
/// pans, pinches and taps. The picture itself is produced by shaders/map.gdshader.
/// </summary>
public partial class MapView : Control
{
    public const float MaxZoom = 44f;

    private Simulation _sim = null!;
    private ShaderMaterial _material = null!;
    // One texture carries the cells, the nation inks and a header row (layout in map.gdshader).
    private Image? _cellImage;
    private ImageTexture? _cellTexture;
    private byte[] _cellBytes = Array.Empty<byte>();
    private int _paletteRows = 1;
    private float _night;
    private int _w, _h;
    private bool _wrap;

    // Camera: the map cell at the centre of the view and logical pixels per cell.
    private Vector2 _center;
    private float _zoom = 6f;
    private Vector2 _velocity;
    private Tween? _flight;

    // Touch state.
    private readonly Dictionary<int, Vector2> _touches = new();
    private Vector2 _tapStart;
    private ulong _tapTime;
    private bool _moved;
    private ulong _lastTap;

    /// <summary>Label anchors and sizes per nation id, recomputed when ownership changes.</summary>
    public readonly Dictionary<int, NationShape> Shapes = new();
    public int SelectedNation { get; private set; }
    public float Zoom => _zoom;
    public Vector2 Center => _center;
    public int MapWidth => _w;
    public int MapHeight => _h;
    public bool Night { get; private set; }
    public int Layer { get; private set; }

    /// <summary>A land or sea cell was tapped: cell index and owner id (0 for sea or unclaimed land).</summary>
    public event Action<int, int>? CellTapped;
    public event Action? CameraChanged;

    public void Bind(Simulation sim)
    {
        _sim = sim;
        sim.WorldOpened += OnWorldOpened;
        sim.SeasonEnded += _ => Refresh();
    }

    public override void _Ready()
    {
        MouseFilter = MouseFilterEnum.Stop;
        ClipContents = true;
        _material = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/map.gdshader") };
        Material = _material;
        Resized += () =>
        {
            ClampCamera();
            PushCamera();
        };
    }

    // ------------------------------------------------------------------ world data
    private void OnWorldOpened()
    {
        var header = _sim.Header!;
        _w = header.W;
        _h = header.H;
        _wrap = header.WrapX;
        _cellBytes = Array.Empty<byte>();
        _cellImage = null;
        _cellTexture = null;
        SelectedNation = 0;
        Refresh();
        _zoom = Mathf.Clamp(CoverZoom(), MinZoom(), MaxZoom);
        _center = StartFocus();
        ClampCamera();
        PushCamera();
    }

    private Vector2 StartFocus()
    {
        var frame = _sim.Frame;
        if (frame != null)
        {
            int focus = frame.Player != 0 ? frame.Player : 0;
            if (focus != 0 && Shapes.TryGetValue(focus, out var shape)) return shape.Anchor;
        }
        return new Vector2(_w / 2f, _h / 2f);
    }

    /// <summary>Uploads terrain, ownership and nation inks, and recomputes label anchors.</summary>
    public void Refresh()
    {
        if (_sim.Header == null || _sim.Frame == null || _w == 0) return;
        var terrain = _sim.Terrain;
        var owner = _sim.Owner;
        var region = _sim.Region;
        int n = _w * _h;
        if (terrain.Length != n || owner.Length != n) return;

        int maxId = 0;
        foreach (var nation in _sim.Frame.Nations) maxId = Math.Max(maxId, nation.Id);
        int paletteRows = Math.Clamp((maxId + _w) / _w, 1, 255);
        int rows = _h + paletteRows + 1;
        if (_cellBytes.Length != _w * rows * 4)
        {
            // The texture grows when enough new nations appear to need another ink row.
            _cellBytes = new byte[_w * rows * 4];
            _cellImage = null;
            _paletteRows = paletteRows;
        }
        for (int i = 0, o = 0; i < n; i++, o += 4)
        {
            ushort who = owner[i];
            _cellBytes[o] = terrain[i];
            _cellBytes[o + 1] = (byte)who;
            _cellBytes[o + 2] = (byte)(who >> 8);
            _cellBytes[o + 3] = region.Length == n ? (byte)region[i] : (byte)0;
        }
        int inks = n * 4;
        Array.Clear(_cellBytes, inks, _cellBytes.Length - inks);
        foreach (var nation in _sim.Frame.Nations)
        {
            if (nation.Id <= 0 || nation.Id >= _paletteRows * _w || nation.Ink.Length < 3) continue;
            int at = inks + nation.Id * 4;
            _cellBytes[at] = (byte)nation.Ink[0];
            _cellBytes[at + 1] = (byte)nation.Ink[1];
            _cellBytes[at + 2] = (byte)nation.Ink[2];
            _cellBytes[at + 3] = 255;
        }
        WriteHeader();
        Upload();
        ComputeShapes(owner);
        QueueRedraw();
        CameraChanged?.Invoke();
    }

    private void WriteHeader()
    {
        int at = _w * (_h + _paletteRows) * 4;
        if (at + 4 > _cellBytes.Length) return;
        _cellBytes[at] = (byte)_paletteRows;
        _cellBytes[at + 1] = (byte)Layer;
        _cellBytes[at + 2] = (byte)SelectedNation;
        _cellBytes[at + 3] = (byte)(SelectedNation >> 8);
    }

    private void Upload()
    {
        int rows = _h + _paletteRows + 1;
        if (_cellImage == null)
        {
            _cellImage = Image.CreateFromData(_w, rows, false, Image.Format.Rgba8, _cellBytes);
            _cellTexture = ImageTexture.CreateFromImage(_cellImage);
        }
        else
        {
            _cellImage.SetData(_w, rows, false, Image.Format.Rgba8, _cellBytes);
            _cellTexture!.Update(_cellImage);
        }
    }

    /// <summary>One pass over the cells: area, centre of mass and the owned cell nearest to it, per nation.</summary>
    private void ComputeShapes(ushort[] owner)
    {
        Shapes.Clear();
        var sumX = new Dictionary<int, double>();
        var sumY = new Dictionary<int, double>();
        var count = new Dictionary<int, int>();
        int i = 0;
        for (int y = 0; y < _h; y++)
        {
            for (int x = 0; x < _w; x++, i++)
            {
                int who = owner[i];
                if (who == 0) continue;
                count.TryGetValue(who, out int c);
                count[who] = c + 1;
                sumX.TryGetValue(who, out double sx);
                sumX[who] = sx + x;
                sumY.TryGetValue(who, out double sy);
                sumY[who] = sy + y;
            }
        }
        var best = new Dictionary<int, double>();
        foreach (var pair in count)
            Shapes[pair.Key] = new NationShape
            {
                Area = pair.Value,
                Centroid = new Vector2((float)(sumX[pair.Key] / pair.Value) + 0.5f, (float)(sumY[pair.Key] / pair.Value) + 0.5f),
            };
        i = 0;
        for (int y = 0; y < _h; y++)
        {
            for (int x = 0; x < _w; x++, i++)
            {
                int who = owner[i];
                if (who == 0) continue;
                var shape = Shapes[who];
                double dx = x + 0.5 - shape.Centroid.X, dy = y + 0.5 - shape.Centroid.Y;
                double d = dx * dx + dy * dy;
                if (!best.TryGetValue(who, out double b) || d < b)
                {
                    best[who] = d;
                    shape.Anchor = new Vector2(x + 0.5f, y + 0.5f);
                }
            }
        }
    }

    // ------------------------------------------------------------------ camera
    private float MinZoom() => _w == 0 ? 1f : Mathf.Min(Size.X / _w, Size.Y / _h) * 0.92f;

    private float CoverZoom() => _w == 0 ? 6f : Mathf.Max(Size.X / _w, Size.Y / _h);

    private void ClampCamera()
    {
        if (_w == 0) return;
        _zoom = Mathf.Clamp(_zoom, MinZoom(), MaxZoom);
        float halfW = Size.X / (2f * _zoom), halfH = Size.Y / (2f * _zoom);
        if (_wrap) _center.X = Mathf.PosMod(_center.X, _w);
        else _center.X = halfW * 2f >= _w ? _w / 2f : Mathf.Clamp(_center.X, halfW, _w - halfW);
        _center.Y = halfH * 2f >= _h ? _h / 2f : Mathf.Clamp(_center.Y, halfH, _h - halfH);
    }

    private void PushCamera()
    {
        QueueRedraw();
        CameraChanged?.Invoke();
    }

    public Vector2 CellToScreen(Vector2 cell)
    {
        float x = cell.X;
        if (_wrap)
        {
            // Show the copy of the point that is nearest to the centre of the view.
            float d = x - _center.X;
            if (d > _w / 2f) x -= _w;
            else if (d < -_w / 2f) x += _w;
        }
        return Size / 2f + (new Vector2(x, cell.Y) - _center) * _zoom;
    }

    public Vector2 ScreenToCell(Vector2 point) => _center + (point - Size / 2f) / _zoom;

    public Vector2 CellCentre(int cell) => new(cell % _w + 0.5f, cell / _w + 0.5f);

    public void ZoomAt(Vector2 screenPoint, float factor)
    {
        if (_w == 0) return;
        StopFlight();
        var before = ScreenToCell(screenPoint);
        _zoom = Mathf.Clamp(_zoom * factor, MinZoom(), MaxZoom);
        _center += before - ScreenToCell(screenPoint);
        ClampCamera();
        PushCamera();
    }

    public void ZoomBy(float factor) => ZoomAt(Size / 2f, factor);

    public void FitWorld()
    {
        if (_w == 0) return;
        FlyTo(new Vector2(_w / 2f, _h / 2f), MinZoom() / 0.92f);
    }

    /// <summary>Glides the camera to a cell, optionally changing zoom.</summary>
    public void FlyTo(Vector2 cell, float zoom = 0f, float seconds = 0.55f)
    {
        if (_w == 0) return;
        StopFlight();
        _velocity = Vector2.Zero;
        var fromCentre = _center;
        float fromZoom = _zoom;
        float toZoom = zoom > 0f ? Mathf.Clamp(zoom, MinZoom(), MaxZoom) : _zoom;
        if (_wrap)
        {
            float d = cell.X - fromCentre.X;
            if (d > _w / 2f) cell.X -= _w;
            else if (d < -_w / 2f) cell.X += _w;
        }
        _flight = CreateTween();
        _flight.TweenMethod(Callable.From<float>(t =>
        {
            float eased = t * t * (3f - 2f * t);
            _center = fromCentre.Lerp(cell, eased);
            _zoom = Mathf.Exp(Mathf.Lerp(Mathf.Log(fromZoom), Mathf.Log(toZoom), eased));
            ClampCamera();
            PushCamera();
        }), 0f, 1f, seconds);
    }

    public void FocusCell(int cell, float minZoom = 9f) => FlyTo(CellCentre(cell), Mathf.Max(_zoom, minZoom));

    private void StopFlight()
    {
        if (_flight != null && _flight.IsValid()) _flight.Kill();
        _flight = null;
    }

    public void Select(int nation)
    {
        if (SelectedNation == nation) return;
        SelectedNation = nation;
        PushHeader();
        CameraChanged?.Invoke();
    }

    private void PushHeader()
    {
        if (_cellImage == null) return;
        WriteHeader();
        Upload();
        QueueRedraw();
    }

    public void SetNight(bool on)
    {
        Night = on;
        var tween = CreateTween();
        tween.TweenMethod(Callable.From<float>(v => _night = v), _night, on ? 1f : 0f, 0.45f);
    }

    public void SetLayer(int layer)
    {
        Layer = layer;
        PushHeader();
    }

    // ------------------------------------------------------------------ frame loop and drawing
    public override void _Process(double delta)
    {
        if (_w == 0) return;
        // The sea moves and the night fades in: both ride on the draw call, so redraw every frame.
        QueueRedraw();
        if (_touches.Count == 0 && _velocity.LengthSquared() > 4f)
        {
            _center -= _velocity * (float)delta / _zoom;
            _velocity *= Mathf.Pow(0.004f, (float)delta);
            ClampCamera();
            PushCamera();
        }
    }

    public override void _Draw()
    {
        if (_cellTexture == null) return;
        var origin = Size / 2f - _center * _zoom;
        DrawSetTransform(origin, 0f, new Vector2(_zoom, _zoom));
        // Per-frame values for the shader travel in the modulate colour (see map.gdshader).
        float device = GetViewportRect().Size.X > 0 ? GetWindow().Size.X / GetViewportRect().Size.X : 1f;
        float pixelsPerCell = _zoom * Mathf.Max(device, 0.25f);
        float clock = (float)(Time.GetTicksMsec() / 1000.0 % 64.0) / 64f;
        var frame = new Color(Mathf.Min(pixelsPerCell / 256f, 1f), clock, _night, 1f);
        var cells = new Rect2(0, 0, _w, _h);
        DrawTextureRectRegion(_cellTexture, cells, cells, frame);
        if (_wrap)
        {
            DrawTextureRectRegion(_cellTexture, new Rect2(-_w, 0, _w, _h), cells, frame);
            DrawTextureRectRegion(_cellTexture, new Rect2(_w, 0, _w, _h), cells, frame);
        }
    }

    // ------------------------------------------------------------------ input
    public override void _GuiInput(InputEvent @event)
    {
        if (_w == 0) return;
        switch (@event)
        {
            case InputEventScreenTouch touch:
                if (touch.Pressed)
                {
                    StopFlight();
                    _touches[touch.Index] = touch.Position;
                    _velocity = Vector2.Zero;
                    if (_touches.Count == 1)
                    {
                        _tapStart = touch.Position;
                        _tapTime = Time.GetTicksMsec();
                        _moved = false;
                    }
                    else _moved = true;
                }
                else if (_touches.Remove(touch.Index) && _touches.Count == 0 && !_moved && Time.GetTicksMsec() - _tapTime < 400)
                {
                    ulong now = Time.GetTicksMsec();
                    if (now - _lastTap < 320) ZoomAt(touch.Position, 1.8f);
                    else Tap(touch.Position);
                    _lastTap = now;
                }
                AcceptEvent();
                break;

            case InputEventScreenDrag drag when _touches.ContainsKey(drag.Index):
                if (_touches.Count == 1)
                {
                    if ((drag.Position - _tapStart).Length() > 9f) _moved = true;
                    if (_moved)
                    {
                        _center -= drag.Relative / _zoom;
                        _velocity = _velocity.Lerp(drag.Velocity, 0.5f);
                        ClampCamera();
                        PushCamera();
                    }
                    _touches[drag.Index] = drag.Position;
                }
                else
                {
                    // Two fingers: keep the map points under them fixed (zoom about the midpoint, pan with it).
                    var (a0, b0) = FirstTwo();
                    _touches[drag.Index] = drag.Position;
                    var (a1, b1) = FirstTwo();
                    float before = a0.DistanceTo(b0), after = a1.DistanceTo(b1);
                    var mid0 = (a0 + b0) / 2f;
                    var mid1 = (a1 + b1) / 2f;
                    var anchor = ScreenToCell(mid0);
                    if (before > 4f && after > 4f) _zoom = Mathf.Clamp(_zoom * after / before, MinZoom(), MaxZoom);
                    _center = anchor - (mid1 - Size / 2f) / _zoom;
                    _moved = true;
                    ClampCamera();
                    PushCamera();
                }
                AcceptEvent();
                break;

            case InputEventMouseButton { Pressed: true } wheel when wheel.ButtonIndex is MouseButton.WheelUp or MouseButton.WheelDown:
                ZoomAt(wheel.Position, wheel.ButtonIndex == MouseButton.WheelUp ? 1.18f : 1f / 1.18f);
                AcceptEvent();
                break;

            case InputEventMagnifyGesture magnify:
                ZoomAt(magnify.Position, magnify.Factor);
                AcceptEvent();
                break;
        }
    }

    private (Vector2, Vector2) FirstTwo()
    {
        Vector2 a = default, b = default;
        int i = 0;
        foreach (var point in _touches.Values)
        {
            if (i == 0) a = point;
            else if (i == 1) b = point;
            i++;
        }
        return (a, b);
    }

    private void Tap(Vector2 point)
    {
        var at = ScreenToCell(point);
        int x = Mathf.FloorToInt(at.X), y = Mathf.FloorToInt(at.Y);
        if (_wrap) x = Mathf.PosMod(x, _w);
        if (x < 0 || y < 0 || x >= _w || y >= _h) return;
        int cell = y * _w + x;
        int owner = _sim.Owner.Length > cell ? _sim.Owner[cell] : 0;
        CellTapped?.Invoke(cell, owner);
    }
}

public sealed class NationShape
{
    public int Area;
    public Vector2 Centroid;
    public Vector2 Anchor;
}
