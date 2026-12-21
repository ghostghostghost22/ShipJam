/** Deterministic PRNG utilities. No Math.random anywhere in core. */

export function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export type Rng = () => number;

export function randInt(rng: Rng, maxExclusive: number): number {
	if (!Number.isInteger(maxExclusive) || maxExclusive <= 0)
		throw new RangeError("maxExclusive must be positive integer");
	return Math.floor(rng() * maxExclusive);
}

export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
	const out = [...items];
	for (let i = out.length - 1; i > 0; i--) {
		const j = randInt(rng, i + 1);
		const tmp = out[i] as T;
		out[i] = out[j] as T;
		out[j] = tmp;
	}
	return out;
}

export function nextGaussian(rng: Rng): number {
	let u = 0;
	do {
		u = rng();
	} while (u < 1e-12);
	const v = Math.max(rng(), 1e-12);
	return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function createPrng(seed: number) {
	const next = mulberry32(seed);
	return {
		next,
		randInt: (maxExclusive: number) => randInt(next, maxExclusive),
		shuffle: <T>(items: readonly T[]) => shuffle(next, items),
		nextGaussian: () => nextGaussian(next),
	};
}
export type Prng = ReturnType<typeof createPrng>;
