/** Listes d'adjacence (triées par ordre croissant) d'un graphe non orienté. */
export function adjacency(roomCount: number, conns: readonly { a: number; b: number }[]): number[][] {
  const adj: number[][] = Array.from({ length: roomCount }, () => []);
  for (const c of conns) {
    adj[c.a]?.push(c.b);
    adj[c.b]?.push(c.a);
  }
  for (const list of adj) list.sort((x, y) => x - y);
  return adj;
}

/** Distances en nombre d'arêtes depuis `start` ; −1 si inaccessible. */
export function bfsDistances(adj: number[][], start: number): number[] {
  const dist = adj.map(() => -1);
  dist[start] = 0;
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const u = queue[head] as number;
    for (const v of adj[u] ?? []) {
      if (dist[v] === -1) {
        dist[v] = (dist[u] as number) + 1;
        queue.push(v);
      }
    }
  }
  return dist;
}
