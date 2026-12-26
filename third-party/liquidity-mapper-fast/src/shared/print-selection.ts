/**
 * The prints worth drawing in a window (`items` in time order): inside it, not `hidden` (a venue switched off, under the smallest size, the
 * side not shown), and only the `limit` largest of those, returned oldest first. Zoomed far out there are far more prints than pixels;
 * keeping the biggest is what keeps the picture about size. The filter comes first, so the places go to prints that are drawn.
 */
export function topPrints<T extends { t: number; price: number; usd: number }>(items: readonly T[], t0: number, t1: number, p0: number, p1: number, limit: number, hidden: (p: T) => boolean = () => false): T[] {
  // `items` is in time order (PrintBook keeps it so): find the window by bisection instead of scanning every print each frame.
  let lo = 0, hi = items.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (items[mid]!.t < t0) lo = mid + 1; else hi = mid; }
  const inside: T[] = [];
  for (let i = lo; i < items.length; i++) {
    const p = items[i]!;
    if (p.t > t1) break;
    if (p.price >= p0 && p.price <= p1 && !hidden(p)) inside.push(p);
  }
  if (inside.length <= limit) return inside;
  if (limit>=40) {
    // Reserve half the slots for the largest visible order per time/price cell.
    // Fill the rest by notional; zooming changes the cells, never the prints.
    const width=Math.max(1,Math.floor(limit/8)), cells=new Map<number,T>();
    for(const p of inside){
      const x=Math.min(width-1,Math.floor((p.t-t0)*width/Math.max(1,t1-t0)));
      const y=Math.min(3,Math.floor((p.price-p0)*4/Math.max(Number.EPSILON,p1-p0)));
      const key=x*4+y;
      if(p.usd>=(cells.get(key)?.usd??0))cells.set(key,p);
    }
    const selected=new Set(cells.values());
    for(const p of [...inside].sort((a,b)=>b.usd-a.usd || b.t-a.t)){
      if(selected.size>=limit)break;
      selected.add(p);
    }
    return inside.filter(p=>selected.has(p));
  }
  // The size of the limit-th largest print, found with a native typed-array sort rather than a comparator sort of objects.
  const sizes = Float64Array.from(inside, p => p.usd).sort();
  const cut = sizes[sizes.length - limit]!;
  // Every print bigger than that size stays. The places left go to those exactly as big, the newest of them first: they tie for the last
  // places, and a bigger print must never lose its place to a tie because it is older.
  let room = limit; for (const p of inside) if (p.usd > cut) room--;
  const ties = new Set<T>();
  for (let i = inside.length - 1; i >= 0 && room > 0; i--) if (inside[i]!.usd === cut) { ties.add(inside[i]!); room--; }
  return inside.filter(p => p.usd > cut || ties.has(p));
}
