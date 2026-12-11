/**
 * @schema 2.11
 * @input lines: number(min=3, max=60) = 18
 * @input color: color = #1B1B22
 * @input stroke: number(min=0.25, max=6) = 1
 * @input relief: number(min=0, max=3) = 1
 * @input detail: number(min=0.5, max=6) = 2
 * @input seed: number = 1
 */
const W = pencil.width;
const H = pencil.height;
const count = Math.max(3, Math.floor(pencil.input.lines));
const relief = pencil.input.relief;
const detail = pencil.input.detail;
const seed = pencil.input.seed;

function wave(x, y) {
  return (
    Math.sin(x * detail * 2.1 + seed * 1.7 + y * 3.0) * 0.5 +
    Math.sin(x * detail * 4.7 - seed * 2.3 + y * 5.1) * 0.25 +
    Math.sin(x * detail * 9.3 + seed * 0.9 - y * 2.2) * 0.12
  );
}

const nodes = [];
const steps = Math.max(24, Math.round(W / 14));
const gap = H / (count + 1);

for (let i = 1; i <= count; i++) {
  const t = i / (count + 1);
  let d = "";
  for (let s = 0; s <= steps; s++) {
    const u = s / steps;
    const x = u * W;
    const y = t * H + wave(u, t) * gap * 1.4 * relief;
    d += (s === 0 ? "M" : "L") + x.toFixed(1) + " " + y.toFixed(1);
  }
  nodes.push({
    type: "path",
    name: "Contour " + i,
    x: 0,
    y: 0,
    width: W,
    height: H,
    viewBox: [0, 0, W, H],
    geometry: d,
    stroke: { thickness: pencil.input.stroke, fill: pencil.input.color },
  });
}

return nodes;
