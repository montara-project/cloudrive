precision highp float;

/** @resolution */
uniform vec2 u_resolution;

/**
 * @label Metal
 * @color
 * @default #B9BDC4
 */
uniform vec3 u_color;

/**
 * @label Brush
 * @default 0.6
 * @range 0, 1
 */
uniform float u_brush;

/**
 * @label Shine
 * @default 0.6
 * @range 0, 1
 */
uniform float u_shine;

/**
 * @label Shine Position
 * @default 0.35
 * @range 0, 1
 */
uniform float u_shinePos;

/**
 * @label Vertical
 * @default 0
 * @range 0, 1
 */
uniform float u_vertical;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;
  vec2 p = mix(gl_FragCoord.xy, gl_FragCoord.yx, step(0.5, u_vertical));
  float across = mix(uv.y, uv.x, step(0.5, u_vertical));
  float streak = noise(vec2(p.x / 140.0, p.y * 1.3)) * 0.6 + noise(vec2(p.x / 38.0, p.y * 3.1)) * 0.4;
  float band = exp(-pow((across - u_shinePos) * 3.2, 2.0));
  float far = exp(-pow((across - u_shinePos - 0.55) * 4.0, 2.0)) * 0.35;
  vec3 color = u_color * (0.82 + 0.1 * across);
  color += (streak - 0.5) * 0.14 * u_brush;
  color += (band + far) * 0.28 * u_shine * (0.75 + 0.5 * streak);
  gl_FragColor = vec4(color, 1.0);
}
