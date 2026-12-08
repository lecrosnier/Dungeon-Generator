/** Nombre SVG : au plus 2 décimales, sans « -0 ». */
export function f(n: number): string {
  const r = Math.round(n * 100) / 100;
  return (r === 0 ? 0 : r).toString();
}
