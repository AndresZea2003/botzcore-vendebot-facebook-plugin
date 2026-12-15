import type { BotzcoreKit } from './kit.ts';

type Kept = BotzcoreKit['kept'];
const size = 16_000;
async function checkedPut(kept: Kept, key: string, value: string) {
	await kept.put(key, value);
	// El kit puede resolver aun cuando el servidor no escribió. No se autoriza una acción con ese guardado.
	if (await kept.get(key) !== value) throw new Error('Vendebot no pudo guardar los cambios. Vuelve a intentarlo.');
}

type Index = { bank: 'a' | 'b'; count: number; revision: string };

async function indexOf(kept: Kept, key: string): Promise<Index | undefined> {
	const raw = await kept.get(key);
	if (raw === undefined) return;
	const index = JSON.parse(raw) as Index;
	if (!index || !['a', 'b'].includes(index.bank) || !Number.isSafeInteger(index.count) || index.count < 1 || typeof index.revision !== 'string') {
		throw new Error('Vendebot no pudo leer todo lo guardado de Marketplace.');
	}
	return index;
}

// Los lectores y escritores entran con el mismo bloqueo. La copia anterior sigue completa hasta guardar el índice.
export function keptBook<T>(kept: Kept, key: string, empty: () => T) {
	const chunkKey = (bank: Index['bank'], part: number) => `${key}-${bank}-${part}`;
	return {
		async read(): Promise<T> {
			const index = await indexOf(kept, key);
			if (!index) return empty();
			const chunks = await Promise.all(Array.from({ length: index.count }, (_, i) => kept.get(chunkKey(index.bank, i))));
			if (chunks.some((chunk) => chunk === undefined)) throw new Error('Vendebot no pudo leer todo lo guardado de Marketplace.');
			return JSON.parse(chunks.join('')) as T;
		},
		async write(data: T): Promise<void> {
			const prior = await indexOf(kept, key);
			const bank = prior?.bank === 'a' ? 'b' : 'a';
			const text = JSON.stringify(data);
			const chunks: string[] = [];
			for (let start = 0; start < text.length;) {
				let end = Math.min(start + size, text.length);
				// Un par sustituto no puede viajar dividido en dos peticiones de texto UTF-8.
				if (end < text.length && text.charCodeAt(end - 1) >= 0xd800 && text.charCodeAt(end - 1) <= 0xdbff) end--;
				chunks.push(text.slice(start, end));
				start = end;
			}
			const written = await Promise.allSettled(chunks.map((chunk, i) => checkedPut(kept, chunkKey(bank, i), chunk)));
			const failure = written.find((one) => one.status === 'rejected');
			if (failure) throw failure.reason;
			await checkedPut(kept, key, JSON.stringify({ bank, count: chunks.length, revision: crypto.randomUUID() }));
			if (prior) await Promise.allSettled(Array.from({ length: prior.count }, (_, i) => kept.drop(chunkKey(prior.bank, i))));
		}
	};
}
