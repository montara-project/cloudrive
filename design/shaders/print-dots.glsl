precision highp float;

/** @resolution */
uniform vec2 u_resolution;

/**
 * @label Paper
 * @color
 * @default #F4EFE2
 */
uniform vec3 u_paper;

/**
 * @label Ink
 * @color
 * @default #E4572E
 */
uniform vec3 u_ink;

/**
 * @label Dot Spacing
 * @default 14
 * @range 4, 60
 */
uniform float u_spacing;

/**
 * @label Screen Angle
 * @default 30
 * @range 0, 90
 */
uniform float u_angle;

/**
 * @label Fade Angle
 * @default 90
 * @range 0, 360
 */
uniform float u_fadeAngle;

/**
 * @label Coverage
 * @default 0.55
 * @range 0, 1
 */
uniform float u_coverage;

/**
 * @label Fade
 * @default 1
 * @range 0, 1
 */
uniform float u_fade;

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;
  float fa = radians(u_fadeAngle);
  float along = dot(uv - 0.5, vec2(cos(fa), sin(fa))) + 0.5;
  float tone = clamp(u_coverage * mix(1.0, along * 2.0, u_fade), 0.0, 1.0);
  float a = radians(u_angle);
  mat2 rot = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec2 cell = fract(rot * gl_FragCoord.xy / u_spacing) - 0.5;
  float radius = sqrt(tone) * 0.72;
  float dot_ = 1.0 - smoothstep(radius - 0.06, radius + 0.06, length(cell));
  gl_FragColor = vec4(mix(u_paper, u_ink, dot_ * step(0.02, tone)), 1.0);
}
