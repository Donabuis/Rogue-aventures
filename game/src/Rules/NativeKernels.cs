using System;
using System.Reflection;
using System.Runtime.InteropServices;
using Jint.Native;

namespace CommonAtlas.Rules;

/// <summary>
/// Hot loops of the rule modules, re-implemented in C# and called from the scripts in place of
/// their interpreted versions. Each kernel computes exactly what the script loop it replaces
/// computes, on the script's own typed-array memory (no copies).
/// </summary>
public static class NativeKernels
{
    /// <summary>
    /// Breadth-first supply spread (engine.mjs, function z, inner closure s).
    /// Continues the fill from queue index <paramref name="from"/> and returns the new queue length.
    /// </summary>
    public static int SupplyFill(Span<byte> supply, ReadOnlySpan<int> edges, Span<int> queue,
        ReadOnlySpan<ushort> owner, ReadOnlySpan<uint> ruins, double tick, int worldWidth, int from, int count)
    {
        int fade = worldWidth >= 1000 ? 1 : 3;
        int r = count;
        for (int l = from; l < r; l++)
        {
            int d = queue[l];
            ushort f = owner[d];
            int h = supply[d] - fade;
            if (h < 24) h = 24;
            int g = d * 5, end = g + 5;
            for (; g < end; g++)
            {
                int u = edges[g];
                if (u >= 0 && supply[u] == 0 && owner[u] == f && ruins[u] <= tick)
                {
                    supply[u] = (byte)h;
                    queue[r++] = u;
                }
            }
        }
        return r;
    }
}

/// <summary>Zero-copy access to the memory behind a script typed array.</summary>
public static class TypedArrayAccess
{
    private const BindingFlags Hidden = BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public;
    private static readonly FieldInfo ViewedBuffer = Require(typeof(JsTypedArray), "_viewedArrayBuffer");
    private static readonly FieldInfo ByteOffset = Require(typeof(JsTypedArray), "_byteOffset");
    private static readonly FieldInfo ByteLength = Require(typeof(JsTypedArray), "_byteLength");
    private static readonly FieldInfo BufferData = Require(typeof(JsArrayBuffer), "_arrayBufferData");

    private static FieldInfo Require(Type type, string name) =>
        type.GetField(name, Hidden) ?? throw new MissingFieldException(type.FullName, name);

    public static Span<byte> Bytes(JsValue value)
    {
        if (value is not JsTypedArray array) throw new ArgumentException("Expected a typed array.");
        var buffer = (JsArrayBuffer)ViewedBuffer.GetValue(array)!;
        var data = (byte[])BufferData.GetValue(buffer)!;
        int offset = (int)ByteOffset.GetValue(array)!;
        int length = checked((int)(uint)ByteLength.GetValue(array)!);
        // A length-tracking view reports 0 here; fall back to the element count the view exposes.
        if (length == 0 && array.Length > 0) length = data.Length - offset;
        return data.AsSpan(offset, length);
    }

    public static Span<T> As<T>(JsValue value) where T : struct => MemoryMarshal.Cast<byte, T>(Bytes(value));
}
