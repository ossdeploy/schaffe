/**
 * Layered (Sugiyama-style) layout for directed acyclic graphs — used for the org unit DAG
 * and the reporting neighbourhood. Pure functions, no DOM.
 *
 * Phases
 *  1. Layering — longest path from the sources over *primary* edges (each node sits one layer
 *     below its primary parent). With `secondaryConstrains` (default) secondary edges also push
 *     their target below the source, so every edge points "forward" and dashed matrix edges
 *     never run backwards.
 *  2. Normalisation — primary edges spanning more than one layer are split by dummy nodes so
 *     they can be drawn as polylines and take part in ordering. Secondary edges are drawn as
 *     direct curves and only influence ordering with a small weight.
 *  3. Ordering (crossing reduction) — initial order from a DFS over the primary tree (which is
 *     crossing-free for primary edges), then alternating down/up barycenter sweeps. After every
 *     sweep the weighted crossing count is evaluated and the best ordering is kept.
 *     Nodes reachable only via secondary edges (e.g. a matrix unit whose primary parent is not
 *     part of a sub-graph) are "adopted" by their closest secondary parent for ordering and
 *     positioning, so they sit next to it.
 *  4. Coordinate assignment — along each layer nodes are placed as close as possible to their
 *     primary neighbours (parent on the way down, centre of the children on the way up) under a
 *     minimum-separation constraint (radii + gap), solved exactly per layer by weighted isotonic
 *     regression (pool-adjacent-violators). Nodes without a neighbour in the sweep direction get
 *     a tiny weight so they float instead of pinning their siblings. Finishing with an upward
 *     pass centres parents over their children.
 */

export interface DagNodeInput {
  id: string;
  /** symbol diameter in layout units, used for separation */
  size: number;
  /** tie-break key for the initial order (siblings sorted by it) */
  sortKey?: string;
  /** minimum layer (e.g. to put a dotted-line manager next to the solid one) */
  minLayer?: number;
}

export interface DagEdgeInput {
  source: string;
  target: string;
  primary: boolean;
}

export interface DagLayoutOptions {
  direction?: 'LR' | 'TB';
  /** distance between layers */
  layerGap?: number;
  /** free space between neighbouring nodes in a layer (added to their radii) */
  nodeGap?: number;
  /** ordering sweeps (each sweep = down + up) */
  sweeps?: number;
  /** coordinate passes */
  passes?: number;
  secondaryConstrains?: boolean;
  /** weight of secondary edges for ordering / crossing count */
  secondaryWeight?: number;
}

export interface LayoutNode {
  id: string;
  x: number;
  y: number;
  layer: number;
  /** position index within its layer */
  index: number;
  size: number;
  dummy: boolean;
}

export interface LayoutEdge {
  source: string;
  target: string;
  primary: boolean;
  /** primary edges: node ids from source to target incl. dummies (length ≥ 2) */
  path: string[];
}

export interface DagLayout {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  layers: string[][];
  width: number;
  height: number;
  /** weighted crossing count of the final ordering (adjacent-layer segments) */
  crossings: number;
}

interface Seg {
  s: string;
  t: string;
  w: number;
}

const DUMMY = '\u0000d:';

export function layoutDag(inputNodes: DagNodeInput[], inputEdges: DagEdgeInput[], opts: DagLayoutOptions = {}): DagLayout {
  const {
    direction = 'LR',
    layerGap = 200,
    nodeGap = 10,
    sweeps = 6,
    passes = 6,
    secondaryConstrains = true,
    secondaryWeight = 0.25,
  } = opts;

  const nodeById = new Map(inputNodes.map((n) => [n.id, n]));
  // ── sanitize edges: known endpoints, no self loops, one primary parent per child ─────
  const primaryParent = new Map<string, string>();
  const edges: DagEdgeInput[] = [];
  const seen = new Set<string>();
  for (const e of inputEdges) {
    if (!nodeById.has(e.source) || !nodeById.has(e.target) || e.source === e.target) continue;
    const key = `${e.source}>${e.target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (e.primary) {
      if (primaryParent.has(e.target)) {
        edges.push({ ...e, primary: false });
        continue;
      }
      primaryParent.set(e.target, e.source);
    }
    edges.push(e);
  }

  // ── 1. layering (longest path from sources, Kahn order) ─────────────────────────────
  const constraining = edges.filter((e) => e.primary || secondaryConstrains);
  const indeg = new Map<string, number>(inputNodes.map((n) => [n.id, 0]));
  const outC = new Map<string, string[]>();
  for (const e of constraining) {
    indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
    (outC.get(e.source) ?? outC.set(e.source, []).get(e.source)!).push(e.target);
  }
  const layerOf = new Map<string, number>(inputNodes.map((n) => [n.id, n.minLayer ?? 0]));
  const queue = inputNodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  const done = new Set<string>();
  while (queue.length) {
    const v = queue.shift()!;
    done.add(v);
    for (const w of outC.get(v) ?? []) {
      layerOf.set(w, Math.max(layerOf.get(w)!, layerOf.get(v)! + 1));
      indeg.set(w, indeg.get(w)! - 1);
      if (indeg.get(w) === 0) queue.push(w);
    }
  }
  // cycles (should not happen — the DB prevents them): leave remaining nodes where they are
  for (const n of inputNodes) if (!done.has(n.id)) layerOf.set(n.id, layerOf.get(n.id) ?? 0);

  // ── 2. dummy nodes for long primary edges ────────────────────────────────────────
  const size = new Map<string, number>(inputNodes.map((n) => [n.id, n.size]));
  const isDummy = (id: string) => id.startsWith(DUMMY);
  const segs: Seg[] = []; // adjacent-layer segments (primary chains + adjacent secondary edges)
  const treeChildren = new Map<string, string[]>(); // primary tree incl. dummies
  const treeParent = new Map<string, string>();
  const outEdges: LayoutEdge[] = [];
  let dummyCount = 0;
  const secondaryEdges: DagEdgeInput[] = [];
  for (const e of edges) {
    if (!e.primary) {
      secondaryEdges.push(e);
      outEdges.push({ source: e.source, target: e.target, primary: false, path: [e.source, e.target] });
      if (layerOf.get(e.target)! - layerOf.get(e.source)! === 1) segs.push({ s: e.source, t: e.target, w: secondaryWeight });
      continue;
    }
    const path = [e.source];
    let prev = e.source;
    for (let l = layerOf.get(e.source)! + 1; l < layerOf.get(e.target)!; l++) {
      const d = `${DUMMY}${dummyCount++}`;
      layerOf.set(d, l);
      size.set(d, 0);
      path.push(d);
      link(prev, d);
      prev = d;
    }
    link(prev, e.target);
    path.push(e.target);
    outEdges.push({ source: e.source, target: e.target, primary: true, path });
  }
  function link(a: string, b: string) {
    segs.push({ s: a, t: b, w: 1 });
    (treeChildren.get(a) ?? treeChildren.set(a, []).get(a)!).push(b);
    treeParent.set(b, a);
  }

  // Nodes reached only through secondary edges (e.g. a matrix unit whose primary parent is
  // outside a sub-graph) are "adopted" by their closest secondary parent for ordering and
  // positioning, so they sit next to it instead of drifting to the end of their layer.
  const adoptParent = new Map<string, string>();
  const adoptChildren = new Map<string, string[]>();
  for (const e of secondaryEdges) {
    if (treeParent.has(e.target) || layerOf.get(e.source)! >= layerOf.get(e.target)!) continue;
    const cur = adoptParent.get(e.target);
    if (cur === undefined || layerOf.get(e.source)! > layerOf.get(cur)!) adoptParent.set(e.target, e.source);
  }
  for (const [child, parent] of adoptParent) (adoptChildren.get(parent) ?? adoptChildren.set(parent, []).get(parent)!).push(child);
  const orderParent = (id: string) => treeParent.get(id) ?? adoptParent.get(id);
  const orderChildren = (id: string) => [...(treeChildren.get(id) ?? []), ...(adoptChildren.get(id) ?? [])];

  const maxLayer = Math.max(0, ...layerOf.values());
  const sortKey = (id: string): string => {
    if (!isDummy(id)) return nodeById.get(id)?.sortKey ?? id;
    // a dummy sorts like the real node at the end of its chain
    let v = id;
    while (isDummy(v)) v = treeChildren.get(v)?.[0] ?? v;
    return nodeById.get(v)?.sortKey ?? v;
  };

  // ── 3. ordering ────────────────────────────────────────────────────────────────
  let layers: string[][] = Array.from({ length: maxLayer + 1 }, () => []);
  const visited = new Set<string>();
  const dfs = (v: string) => {
    if (visited.has(v)) return;
    visited.add(v);
    layers[layerOf.get(v)!]!.push(v);
    const own = [...(treeChildren.get(v) ?? [])].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    const adopted = [...(adoptChildren.get(v) ?? [])].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    own.forEach(dfs);
    adopted.forEach(dfs);
  };
  const allIds = [...layerOf.keys()];
  const roots = allIds.filter((id) => orderParent(id) === undefined).sort((a, b) => layerOf.get(a)! - layerOf.get(b)! || sortKey(a).localeCompare(sortKey(b)));
  roots.forEach(dfs);

  const up = new Map<string, Seg[]>();
  const down = new Map<string, Seg[]>();
  for (const s of segs) {
    (down.get(s.s) ?? down.set(s.s, []).get(s.s)!).push(s);
    (up.get(s.t) ?? up.set(s.t, []).get(s.t)!).push(s);
  }
  // long secondary edges influence ordering too (normalised position of the far end)
  const secUp = new Map<string, string[]>();
  const secDown = new Map<string, string[]>();
  for (const e of secondaryEdges) {
    if (layerOf.get(e.target)! - layerOf.get(e.source)! <= 1) continue;
    (secUp.get(e.target) ?? secUp.set(e.target, []).get(e.target)!).push(e.source);
    (secDown.get(e.source) ?? secDown.set(e.source, []).get(e.source)!).push(e.target);
  }

  const indexIn = (ls: string[][]) => {
    const m = new Map<string, number>();
    ls.forEach((layer) => layer.forEach((id, i) => m.set(id, i)));
    return m;
  };

  const crossingsOf = (ls: string[][]): number => {
    const idx = indexIn(ls);
    let total = 0;
    for (let l = 0; l < ls.length - 1; l++) {
      const between = ls[l]!.flatMap((id) => down.get(id) ?? []);
      for (let i = 0; i < between.length; i++) {
        const a = between[i]!;
        for (let j = i + 1; j < between.length; j++) {
          const b = between[j]!;
          const ds = idx.get(a.s)! - idx.get(b.s)!;
          const dt = idx.get(a.t)! - idx.get(b.t)!;
          if (ds * dt < 0) total += a.w * b.w;
        }
      }
    }
    return total;
  };

  const sweep = (ls: string[][], dir: 'down' | 'up'): string[][] => {
    const next = ls.map((l) => [...l]);
    const order = dir === 'down' ? range(1, next.length) : range(next.length - 2, -1, -1);
    for (const l of order) {
      const idx = indexIn(next);
      const layer = next[l]!;
      const ref = next[dir === 'down' ? l - 1 : l + 1]!;
      const bary = new Map<string, number>();
      layer.forEach((v, i) => {
        let sum = 0;
        let w = 0;
        for (const s of (dir === 'down' ? up.get(v) : down.get(v)) ?? []) {
          sum += s.w * idx.get(dir === 'down' ? s.s : s.t)!;
          w += s.w;
        }
        for (const o of (dir === 'down' ? secUp.get(v) : secDown.get(v)) ?? []) {
          const ol = next[layerOf.get(o)!]!;
          sum += secondaryWeight * ((idx.get(o)! + 0.5) / ol.length) * ref.length;
          w += secondaryWeight;
        }
        bary.set(v, w > 0 ? sum / w : i);
      });
      // stable sort keeps siblings (equal barycenter) in their DFS order
      next[l] = layer
        .map((v, i) => ({ v, i }))
        .sort((a, b) => bary.get(a.v)! - bary.get(b.v)! || a.i - b.i)
        .map((x) => x.v);
    }
    return next;
  };

  let best = layers;
  let bestC = crossingsOf(layers);
  for (let i = 0; i < sweeps && bestC > 0; i++) {
    layers = sweep(sweep(layers, 'down'), 'up');
    const c = crossingsOf(layers);
    if (c < bestC) {
      best = layers;
      bestC = c;
    }
  }
  layers = best;

  // ── 4. coordinates along the layer ─────────────────────────────────────────────
  const pos = new Map<string, number>();
  const minSep = (a: string, b: string) => {
    const sa = size.get(a)!;
    const sb = size.get(b)!;
    const gap = isDummy(a) || isDummy(b) ? nodeGap * 0.6 : nodeGap;
    return sa / 2 + sb / 2 + gap;
  };
  for (const layer of layers) {
    let p = 0;
    layer.forEach((v, i) => {
      if (i > 0) p += minSep(layer[i - 1]!, v);
      pos.set(v, p);
    });
  }
  // Nodes without a neighbour in the sweep direction get a tiny weight: they float with their
  // neighbours instead of pinning them.
  const FLOAT = 0.02;
  const place = (layer: string[], desired: number[], weights: number[]) => {
    const gaps = layer.map((v, i) => (i === 0 ? 0 : minSep(layer[i - 1]!, v)));
    const solved = isotonicWithGaps(desired, gaps, weights);
    layer.forEach((v, i) => pos.set(v, solved[i]!));
  };
  const passDown = () => {
    for (let l = 1; l < layers.length; l++) {
      const layer = layers[l]!;
      const parents = layer.map(orderParent);
      place(
        layer,
        layer.map((v, i) => (parents[i] !== undefined ? pos.get(parents[i]!)! : pos.get(v)!)),
        parents.map((p) => (p !== undefined ? 1 : FLOAT)),
      );
    }
  };
  const passUp = () => {
    for (let l = layers.length - 2; l >= 0; l--) {
      const layer = layers[l]!;
      const kids = layer.map(orderChildren);
      place(
        layer,
        layer.map((v, i) => {
          const k = kids[i]!;
          if (!k.length) return pos.get(v)!;
          const ps = k.map((c) => pos.get(c)!);
          return (Math.min(...ps) + Math.max(...ps)) / 2;
        }),
        kids.map((k) => (k.length ? 1 + Math.min(k.length, 8) * 0.25 : FLOAT)),
      );
    }
  };
  passUp();
  for (let i = 0; i < passes; i++) {
    passDown();
    passUp();
  }

  // ── normalise + map to x/y ─────────────────────────────────────────────────────
  // the box starts at the first node: echarts stretches the drawing, dots included, if it is larger than the nodes need
  const minPos = pos.size ? Math.min(...pos.values()) : 0;
  let maxPos = 0;
  const nodes: LayoutNode[] = [];
  layers.forEach((layer, l) =>
    layer.forEach((id, i) => {
      const p = pos.get(id)! - minPos;
      maxPos = Math.max(maxPos, p);
      const across = l * layerGap;
      nodes.push({
        id,
        layer: l,
        index: i,
        size: size.get(id)!,
        dummy: isDummy(id),
        x: direction === 'LR' ? across : p,
        y: direction === 'LR' ? p : across,
      });
    }),
  );
  const span = (layers.length - 1) * layerGap;
  return {
    nodes,
    edges: outEdges,
    layers,
    width: direction === 'LR' ? span : maxPos,
    height: direction === 'LR' ? maxPos : span,
    crossings: bestC,
  };
}

/**
 * Minimise Σ w_i (y_i − d_i)² subject to y_i − y_{i−1} ≥ gaps_i (gaps_0 ignored).
 * Substituting z_i = y_i − Σ_{k≤i} gaps_k turns it into plain isotonic regression (z non-decreasing),
 * solved by (weighted) pool-adjacent-violators in O(n).
 */
export function isotonicWithGaps(desired: number[], gaps: number[], weights?: number[]): number[] {
  const n = desired.length;
  const offset: number[] = new Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += i === 0 ? 0 : gaps[i]!;
    offset[i] = acc;
  }
  const blocks: Array<{ mean: number; count: number; w: number }> = [];
  for (let i = 0; i < n; i++) {
    blocks.push({ mean: desired[i]! - offset[i]!, count: 1, w: weights?.[i] ?? 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2]!.mean > blocks[blocks.length - 1]!.mean) {
      const b = blocks.pop()!;
      const a = blocks.pop()!;
      const w = a.w + b.w;
      blocks.push({ mean: (a.mean * a.w + b.mean * b.w) / w, count: a.count + b.count, w });
    }
  }
  const out: number[] = [];
  let i = 0;
  for (const b of blocks) for (let k = 0; k < b.count; k++, i++) out.push(b.mean + offset[i]!);
  return out;
}

function range(from: number, to: number, step = 1): number[] {
  const r: number[] = [];
  for (let i = from; step > 0 ? i < to : i > to; i += step) r.push(i);
  return r;
}
