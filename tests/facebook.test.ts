import { expect, test } from 'bun:test';
import { keptBook } from '../src/kept.ts';
import { withSalesAdvice } from '../src/marketplace-advice.ts';
import { publishing, type ListingFields } from '../src/marketplace.ts';
import { approve, due, emptyPlan, interval, minInterval, type Plan } from '../src/scheduling.ts';

const inbox = 'https://www.facebook.com/messages/';
const form = 'https://www.facebook.com/marketplace/create/item';
const fields = { title: 'Mesa', price: 100, description: 'De madera', category: 'Muebles', condition: 'Usado', photos: ['https://example.invalid/mesa.jpg'] };
const item = { id: 'mesa', ...fields };
const start = Date.UTC(2026, 0, 1);
const at = () => start;
const scheduled = (): Plan => ({
	...emptyPlan(), listings: [item],
	schedules: [{ id: 'plan', listing: item.id, every: 6, unit: 'hours', nextAt: start, active: true }]
});

function engine(reply: (dry: boolean) => unknown, failToReturn = false) {
	const asked: object[] = [];
	const returnErrors: unknown[] = [];
	let url = inbox;
	const browser = publishing(async (request) => {
		asked.push(request);
		const { does, dry } = request as { does: string; dry: boolean };
		if (does === 'open') return { held: false, tabs: [{ id: 'tab', active: true, url }] };
		if (does === 'mp.publish') {
			url = form;
			return reply(dry);
		}
		if (does === 'go' && !failToReturn) {
			url = inbox;
			return {};
		}
		return { wrong: 'Se perdió la conexión.' };
	}, inbox, async () => {}, () => true, (error) => returnErrors.push(error));
	return { browser, asked, returnErrors };
}

test('prueba con dry y vuelve a Messenger al recibir confirmación o error de Marketplace', async () => {
	const preview = engine((dry) => ({ published: !dry, filled: fields }));
	await preview.browser.readyToPublish();
	await preview.browser.publish(item, true);
	expect(preview.asked).toEqual([
		{ does: 'open' }, { does: 'open' }, { does: 'mp.publish', listing: fields, dry: true }, { does: 'open' }, { does: 'go', url: inbox }
	]);
	expect(preview.returnErrors).toEqual([]);

	const failed = engine(() => ({ wrong: 'No se encontró el formulario.' }));
	await failed.browser.readyToPublish();
	await expect(failed.browser.publish(item, false)).rejects.toThrow('No se encontró el formulario.');
	expect(failed.asked.at(-1)).toEqual({ does: 'go', url: inbox });
});

test('si el programa confirma la publicación, un fallo al volver no habilita otro intento', async () => {
	let plan = { ...scheduled(), approval: false };
	const { browser, returnErrors } = engine(() => ({ published: true }), true);
	await due(plan, browser, async (value) => { plan = value; }, at);
	expect(returnErrors).toHaveLength(1);
	expect(plan.pending).toEqual([]);
	expect(plan.lastAttempt).toBe(start);
});

test('espera aprobación por defecto y respeta seis horas desde la publicación anterior', async () => {
	let plan = scheduled();
	let now = start;
	const save = async (value: Plan) => { plan = value; };
	const requests: boolean[] = [];
	const browser = {
		async readyToPublish() {},
		async publish(_listing: ListingFields, dry: boolean) {
			requests.push(dry);
			if (!dry) {
				expect(plan.pending[0].uncertain).toBe(true);
				now += 2000;
			}
		}
	};
	await due(plan, browser, save, at);
	await due(plan, browser, save, at);
	expect(requests).toEqual([true]);
	expect(plan.pending).toHaveLength(1);
	await approve(plan, plan.pending[0].id, browser, save, () => now);
	expect(plan.pending).toHaveLength(0);
	await due(plan, browser, save, () => start + minInterval);
	expect(requests).toEqual([true, false]);
	await due(plan, browser, save, () => now + minInterval);
	expect(requests).toEqual([true, false, true]);
	expect(() => interval(5, 'hours')).toThrow('6 horas');
	expect(() => interval(0, 'days')).toThrow('6 horas');
	expect(interval(1, 'days')).toBe(4 * minInterval);
});

test('un resultado incierto se guarda y bloquea nuevos intentos', async () => {
	let plan = { ...scheduled(), approval: false };
	let attempts = 0;
	const { browser } = engine(() => { attempts++; throw new Error('Se cortó la conexión.'); });
	const save = async (value: Plan) => { plan = value; };
	await expect(due(plan, browser, save, at)).rejects.toThrow('Se cortó la conexión.');
	expect(plan.pending[0].uncertain).toBe(true);
	await due(plan, browser, save, () => start + 2 * minInterval);
	await expect(approve(plan, plan.pending[0].id, browser, save, () => start + 2 * minInterval)).rejects.toThrow('publicación sin confirmar');
	expect(attempts).toBe(1);
});

test('un guardado rechazado impide publicar y una orden desconocida deja la programación disponible para reintentar', async () => {
	let plan = { ...scheduled(), approval: false };
	const { browser, asked } = engine(() => ({ wrong: 'Eso no se le pide al navegador.' }));
	await expect(due(plan, browser, async () => { throw new Error('Guardado rechazado.'); }, at)).rejects.toThrow('Guardado rechazado.');
	expect(asked).toEqual([{ does: 'open' }]);
	const original = plan;
	await expect(due(plan, browser, async (value) => { plan = value; }, at)).rejects.toThrow('no reconoce mp.publish');
	expect(plan).toEqual(original);
});

test('conserva el plan anterior al fallar una escritura por partes', async () => {
	const rows = new Map<string, string>();
	let deny = false;
	const kept = {
		async get(key: string) { return rows.get(key); },
		async put(key: string, value: string) {
			expect(value.length).toBeLessThanOrEqual(16_000);
			if (!deny || key !== 'prueba-b-1') rows.set(key, new TextDecoder().decode(new TextEncoder().encode(value)));
		},
		async drop(key: string) { rows.delete(key); }
	};
	const book = keptBook(kept, 'prueba', () => ({ text: '' }));
	const original = { text: 'a'.repeat(15_990) + '𐐀'.repeat(12_000) };
	await book.write(original);
	expect(await book.read()).toEqual(original);
	deny = true;
	await expect(book.write({ text: 'b'.repeat(40_000) })).rejects.toThrow('no pudo guardar');
	expect(await book.read()).toEqual(original);
});

test('enseña reglas solo para un hilo identificado o un bot autorizado y las retira después de un fallo', async () => {
	let rules: string[] = [];
	const bots = {
		watch: () => () => {},
		taught: () => rules,
		teach: async (_bot: string, lines: string[]) => { rules = lines; }
	};
	await withSalesAdvice(bots, 'bot', false, false, async () => expect(rules).toEqual([]));
	await expect(withSalesAdvice(bots, 'bot', false, true, async () => {
		expect(rules.join(' ')).toContain('disponibilidad y precio');
		throw new Error('Falló la respuesta.');
	})).rejects.toThrow('Falló la respuesta.');
	expect(rules).toEqual([]);
	await withSalesAdvice(bots, 'bot', true, false, async () => expect(rules).toHaveLength(4));
	expect(rules).toHaveLength(4);
	await withSalesAdvice(bots, 'bot', false, false, async () => expect(rules).toEqual([]));
});
