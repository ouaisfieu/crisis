// Simulation de forces minimale, partagée entre le build (mise en page initiale)
// et le navigateur (relaxation quand on déplace un nœud). Sans dépendance.
// nodes : [{ x, y, vx, vy, r, fx?, fy? }] ; links : [{ s, t, w }] (indices).

// Réglages communs au build et au navigateur.
export const SIM_OPTS = { repulsion: 2600, linkDistance: 38, linkStrength: 0.035, gravity: 0.018 };

export function createSim(nodes, links, opts = {}) {
  const o = {
    repulsion: 900,
    linkDistance: 70,
    linkStrength: 0.06,
    gravity: 0.012,
    damping: 0.82,
    ...opts,
  };
  let alpha = o.alpha ?? 1;
  const deg = new Array(nodes.length).fill(0);
  for (const l of links) { deg[l.s]++; deg[l.t]++; }

  function tick() {
    const n = nodes.length;
    // répulsion (O(n²), suffisant pour quelques centaines de nœuds)
    for (let i = 0; i < n; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < n; j++) {
        const b = nodes[j];
        let dx = b.x - a.x, dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 0.01) { dx = (i - j) * 0.1; dy = 0.1; d2 = dx * dx + dy * dy; }
        const d = Math.sqrt(d2);
        const minD = a.r + b.r + 6;
        let f = (o.repulsion * alpha) / d2;
        if (d < minD) f += ((minD - d) / d) * 0.5; // collision
        const fx = dx * f / d, fy = dy * f / d;
        a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy;
      }
    }
    // ressorts
    for (const l of links) {
      const a = nodes[l.s], b = nodes[l.t];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const len = o.linkDistance + (a.r + b.r);
      const k = o.linkStrength * alpha * Math.min(3, 1 + Math.log(l.w || 1)) / Math.sqrt(Math.min(deg[l.s], deg[l.t]) || 1);
      const f = (d - len) * k;
      const fx = (dx / d) * f, fy = (dy / d) * f;
      a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;
    }
    // gravité vers le centre et intégration
    for (const p of nodes) {
      p.vx -= p.x * o.gravity * alpha;
      p.vy -= p.y * o.gravity * alpha;
      if (p.fx != null) { p.x = p.fx; p.y = p.fy; p.vx = p.vy = 0; continue; }
      p.vx *= o.damping; p.vy *= o.damping;
      p.x += p.vx; p.y += p.vy;
    }
    alpha = Math.max(0, alpha * 0.985);
    return alpha;
  }

  return {
    tick,
    get alpha() { return alpha; },
    reheat(a = 0.3) { alpha = Math.max(alpha, a); },
    run(iterations) { for (let i = 0; i < iterations; i++) tick(); },
  };
}

// Générateur pseudo-aléatoire déterministe (mise en page stable d'un build à l'autre).
export function seeded(seed = 7) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
