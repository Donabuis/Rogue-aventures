shader_type canvas_item;
render_mode unshaded;

// The whole political map is drawn by this shader from one small texture, so the map costs the
// same at any zoom and an ownership change is a single texture upload.
//
// The texture (the one passed to the draw call) holds, top to bottom:
//   rows 0 .. H-1      one texel per map cell: R = terrain (0 sea, 1 lowland, 2 woodland,
//                      3 mountain, 4 river, 5 desert), G/B = owner id (low/high byte),
//                      A = province id (low byte)
//   next P rows        nation inks: the colour of nation id sits at (id % W, H + id / W)
//   last row           header texel 0: R = P, G = layer (0 political, 1 terrain, 2 provinces),
//                      B/A = selected nation id (low/high byte)
// Values that change every frame ride on the draw call's modulate colour:
//   R = screen pixels per cell / 256, G = clock (seconds / 64, fractional part), B = night (0..1)
//
// Nothing comes from material parameters: some mobile GL drivers deliver those as zeros.
//
// Borders and coasts are not cell-aligned: every pixel blends its four nearest cells, which turns
// staircases into straight diagonals and rounds corners.

varying vec2 cell_pos;
varying vec4 frame_params;

void vertex() {
	cell_pos = UV / TEXTURE_PIXEL_SIZE;
	frame_params = COLOR;
}

float hash(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

// One map cell as four integers (terrain, owner low byte, owner high byte, province).
ivec4 cell_at(sampler2D tex, ivec2 c, ivec2 map) {
	c = clamp(c, ivec2(0), map - ivec2(1));
	return ivec4(texelFetch(tex, c, 0) * 255.0 + 0.5);
}

// Score of one corner's value among the four corners: the summed weight of every corner that shares it.
float share(int v, int a, int b, int c, float wv, float wa, float wb, float wc) {
	return wv + (a == v ? wa : 0.0) + (b == v ? wb : 0.0) + (c == v ? wc : 0.0);
}

void fragment() {
	// Layout of the texture and the per-frame values (see the notes at the top).
	ivec2 tex_size = textureSize(TEXTURE, 0);
	ivec4 header = ivec4(texelFetch(TEXTURE, ivec2(0, tex_size.y - 1), 0) * 255.0 + 0.5);
	int palette_rows = header.r;
	int layer = header.g;
	int selected = header.b + header.a * 256;
	ivec2 map = ivec2(tex_size.x, tex_size.y - 1 - palette_rows);
	float px_per_cell = frame_params.r * 256.0;
	float clock = frame_params.g * 64.0;
	float night = frame_params.b;

	vec2 p = cell_pos;
	float px = 1.0 / max(px_per_cell, 0.001); // one screen pixel, in cells
	vec2 q = p - 0.5;
	ivec2 base = ivec2(floor(q));
	vec2 f = q - vec2(base);

	ivec4 c00 = cell_at(TEXTURE, base, map);
	ivec4 c10 = cell_at(TEXTURE, base + ivec2(1, 0), map);
	ivec4 c01 = cell_at(TEXTURE, base + ivec2(0, 1), map);
	ivec4 c11 = cell_at(TEXTURE, base + ivec2(1, 1), map);
	ivec4 here = cell_at(TEXTURE, ivec2(floor(p)), map);

	float l00 = c00.r > 0 ? 1.0 : 0.0;
	float l10 = c10.r > 0 ? 1.0 : 0.0;
	float l01 = c01.r > 0 ? 1.0 : 0.0;
	float l11 = c11.r > 0 ? 1.0 : 0.0;
	// Weights of land corners only: the sea never owns a pixel.
	float w00 = (1.0 - f.x) * (1.0 - f.y);
	float w10 = f.x * (1.0 - f.y);
	float w01 = (1.0 - f.x) * f.y;
	float w11 = f.x * f.y;
	float land = w00 * l00 + w10 * l10 + w01 * l01 + w11 * l11;
	w00 *= l00; w10 *= l10; w01 *= l01; w11 *= l11;

	int o00 = c00.g + c00.b * 256;
	int o10 = c10.g + c10.b * 256;
	int o01 = c01.g + c01.b * 256;
	int o11 = c11.g + c11.b * 256;
	float s00 = l00 * share(o00, o10, o01, o11, w00, w10, w01, w11);
	float s10 = l10 * share(o10, o00, o01, o11, w10, w00, w01, w11);
	float s01 = l01 * share(o01, o00, o10, o11, w01, w00, w10, w11);
	float s11 = l11 * share(o11, o00, o10, o01, w11, w00, w10, w01);
	int owner = o00;
	float best = s00;
	if (s10 > best) { best = s10; owner = o10; }
	if (s01 > best) { best = s01; owner = o01; }
	if (s11 > best) { best = s11; owner = o11; }
	float second = 0.0;
	if (o00 != owner) second = max(second, s00);
	if (o10 != owner) second = max(second, s10);
	if (o01 != owner) second = max(second, s01);
	if (o11 != owner) second = max(second, s11);
	float total = max(w00 + w10 + w01 + w11, 0.0001);
	// About twice the distance (in cells) to the nearest frontier with another owner.
	float frontier = (best - second) / total;
	float has_neighbour = second > 0.0 ? 1.0 : 0.0;

	// Provinces: the same blend on province ids, drawn only inside one owner's land.
	float r00 = share(c00.a, c10.a, c01.a, c11.a, w00, w10, w01, w11) * l00;
	float r10 = share(c10.a, c00.a, c01.a, c11.a, w10, w00, w01, w11) * l10;
	float r01 = share(c01.a, c00.a, c10.a, c11.a, w01, w00, w10, w11) * l01;
	float r11 = share(c11.a, c00.a, c10.a, c01.a, w11, w00, w10, w01) * l11;
	float rbest = max(max(r00, r10), max(r01, r11));
	int province = c00.a;
	if (r10 == rbest) province = c10.a;
	if (r01 == rbest) province = c01.a;
	if (r11 == rbest) province = c11.a;
	if (r00 == rbest) province = c00.a;
	float rsecond = 0.0;
	if (c00.a != province) rsecond = max(rsecond, r00);
	if (c10.a != province) rsecond = max(rsecond, r10);
	if (c01.a != province) rsecond = max(rsecond, r01);
	if (c11.a != province) rsecond = max(rsecond, r11);
	float province_edge = (rbest - rsecond) / total;

	// ------------------------------------------------------------------ sea
	// Large slow patches of lighter and darker water; they fade out when the whole world is in view.
	float calm = smoothstep(1.5, 4.5, px_per_cell);
	float drift = mix(0.5, noise(p * 0.35 + vec2(clock * 0.02, 0.0)), calm);
	vec3 deep = mix(vec3(0.286, 0.631, 0.686), vec3(0.243, 0.576, 0.647), drift);
	vec3 shallow = vec3(0.560, 0.827, 0.827);
	float shore = smoothstep(0.0, 0.5, land);
	vec3 sea = mix(deep, shallow, shore * shore * 0.85);
	float swell = sin((p.y + 0.35 * sin(p.x * 0.6 + clock * 0.35)) * 2.6 + drift * 6.0);
	sea += vec3(0.035) * smoothstep(0.86, 1.0, swell) * (1.0 - shore) * smoothstep(3.0, 7.0, px_per_cell);

	// ------------------------------------------------------------------ land
	vec3 ink = owner == 0 ? vec3(0.855, 0.792, 0.647) : texelFetch(TEXTURE, ivec2(owner % map.x, map.y + owner / map.x), 0).rgb;
	int terrain = here.r;
	vec2 cell = floor(p);
	vec2 g = fract(p);
	float detail = smoothstep(4.0, 8.0, px_per_cell); // terrain drawings fade in as the player zooms
	vec3 ground = ink;
	if (layer == 1) ground = vec3(0.827, 0.780, 0.624);
	ground += (noise(p * 2.7) - 0.5) * 0.045 * calm;

	if (terrain == 2) {
		// Woodland: a deeper, greener ground and one round tree per cell.
		ground = mix(ground, ground * vec3(0.70, 0.86, 0.66), 0.42);
		vec2 centre = vec2(0.5 + (hash(cell) - 0.5) * 0.44, 0.52 + (hash(cell + 7.1) - 0.5) * 0.30);
		float d = length((g - centre) * vec2(1.0, 1.12));
		float crown = 1.0 - smoothstep(0.27 - px, 0.27 + px, d);
		vec3 leaf = mix(vec3(0.165, 0.380, 0.243), vec3(0.345, 0.565, 0.310), smoothstep(0.26, 0.0, length(g - centre + vec2(0.09, 0.10))));
		float rim = smoothstep(0.20, 0.27, d);
		ground = mix(ground, mix(leaf, vec3(0.086, 0.200, 0.157), rim * 0.8), crown * detail);
	} else if (terrain == 3) {
		// Mountain: peaks on a staggered lattice a little coarser than the cells, each with a lit and
		// a shaded face under a snow cap.
		ground = mix(ground, vec3(0.640, 0.640, 0.660), 0.30);
		vec2 lattice = p / 1.9;
		lattice.x += mod(floor(lattice.y), 2.0) * 0.5;
		vec2 peak = floor(lattice);
		vec2 m = fract(lattice);
		float mpx = px / 1.9;
		float apex_x = 0.5 + (hash(peak + 3.3) - 0.5) * 0.22;
		float top = 0.06 + hash(peak + 9.7) * 0.16;
		float y = m.y - top;
		float half_width = y * 0.62;
		float dx = m.x - apex_x;
		float inside = step(0.0, y) * step(m.y, 0.97) * (1.0 - smoothstep(half_width - mpx, half_width + mpx, abs(dx)));
		vec3 rock = dx < y * 0.10 ? vec3(0.890, 0.868, 0.810) : vec3(0.470, 0.500, 0.590);
		float snowline = 0.24 + 0.06 * sin(m.x * 17.0 + peak.x);
		rock = mix(vec3(0.990, 0.990, 0.980), rock, smoothstep(snowline - 0.03, snowline + 0.03, y));
		float outline = smoothstep(half_width - max(0.05, 1.6 * mpx), half_width, abs(dx));
		rock = mix(rock, vec3(0.130, 0.170, 0.250), outline * 0.8);
		ground = mix(ground, rock, inside * detail);
	} else if (terrain == 4) {
		// River: a ribbon of water that follows neighbouring river cells.
		float river = (c00.r == 4 ? w00 : 0.0) + (c10.r == 4 ? w10 : 0.0) + (c01.r == 4 ? w01 : 0.0) + (c11.r == 4 ? w11 : 0.0);
		river /= total;
		float ribbon = smoothstep(0.70 - px, 0.70 + px, river);
		float bank = smoothstep(0.70, 0.76, river);
		ground = mix(ground, mix(vec3(0.180, 0.400, 0.520), vec3(0.420, 0.720, 0.800), bank), ribbon * 0.85);
	} else if (terrain == 5) {
		// Desert: warm sand with a scatter of dune marks.
		ground = mix(ground, vec3(0.925, 0.835, 0.600), 0.46);
		float dune = smoothstep(0.75, 1.0, sin((g.x + hash(cell) * 2.0) * 9.0 + g.y * 3.0)) * step(0.55, hash(cell + 1.7));
		ground = mix(ground, vec3(0.780, 0.640, 0.400), dune * 0.35 * detail);
	}

	// Frontiers: a darker band of the owner's own ink, then a crisp line.
	float band = (1.0 - smoothstep(0.0, 1.5, frontier)) * has_neighbour;
	ground = mix(ground, ink * 0.56, band * 0.50);
	float half_line = max(0.16, 1.25 * px);
	float line = (1.0 - smoothstep(half_line - px, half_line + px, frontier)) * has_neighbour;
	float halo = (1.0 - smoothstep(half_line * 2.4 - px, half_line * 2.4 + px, frontier)) * has_neighbour;
	ground = mix(ground, vec3(1.0, 0.975, 0.900), halo * 0.55);
	ground = mix(ground, vec3(0.060, 0.086, 0.130), line);

	// Province lines, once there is room for them.
	float province_line = (1.0 - smoothstep(0.07, 0.07 + 2.0 * px, province_edge)) * (rsecond > 0.0 ? 1.0 : 0.0) * (1.0 - halo);
	float provinces_on = layer == 2 ? 1.0 : smoothstep(7.0, 12.0, px_per_cell) * 0.55;
	ground = mix(ground, ground * 0.62, province_line * provinces_on);

	if (selected != 0) {
		float mine = owner == selected ? 1.0 : 0.0;
		ground = mix(ground * 0.80, ground * 1.06 + 0.03, mine);
		ground = mix(ground, vec3(1.0, 0.870, 0.450), mine * halo * (0.55 + 0.25 * sin(clock * 3.0)));
	}

	// ------------------------------------------------------------------ coast
	float is_land = smoothstep(0.5 - px, 0.5 + px, land);
	float coast = 1.0 - smoothstep(max(0.09, 1.1 * px) - px, max(0.09, 1.1 * px) + px, abs(land - 0.5));
	vec3 colour = mix(sea, ground, is_land);
	colour = mix(colour, vec3(0.070, 0.133, 0.180), coast * 0.9);

	// Night atlas: cool the palette and keep frontiers readable.
	colour = mix(colour, colour * vec3(0.36, 0.44, 0.62) + vec3(0.02, 0.03, 0.06), night);
	COLOR = vec4(colour, 1.0);
}
