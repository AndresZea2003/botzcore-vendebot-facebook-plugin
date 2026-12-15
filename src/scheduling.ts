import type { ListingFields, Publishing } from './marketplace.ts';
import { notPublished } from './marketplace.ts';

const hour = 60 * 60 * 1000;
export const minHours = 6;
export const minInterval = minHours * hour;
export type Unit = 'hours' | 'days';
export type Listing = ListingFields & { id: string };
export type Schedule = { id: string; listing: string; every: number; unit: Unit; nextAt: number; active: boolean };
export type Pending = { id: string; schedule: string; listing: Listing; at: number; uncertain?: boolean };
export type Plan = { listings: Listing[]; schedules: Schedule[]; pending: Pending[]; approval: boolean; lastAttempt: number };
export const emptyPlan = (): Plan => ({ listings: [], schedules: [], pending: [], approval: true, lastAttempt: 0 });

export function interval(every: number, unit: Unit): number {
	const span = every * (unit === 'days' ? 24 : 1) * hour;
	if (!Number.isSafeInteger(every) || !['hours', 'days'].includes(unit) || !Number.isSafeInteger(span) || span < minInterval || span > 3650 * 24 * hour) {
		throw new Error('Elige un intervalo entre 6 horas y 10 años.');
	}
	return span;
}

export function nextTime(schedule: Schedule, plan: Plan): number {
	return Math.max(schedule.nextAt, plan.lastAttempt + minInterval);
}

export function validateListing(fields: ListingFields): ListingFields {
	const { price } = fields;
	const title = fields.title.trim();
	const description = fields.description.trim();
	const category = fields.category.trim();
	const condition = fields.condition.trim();
	const photos = [...new Set(fields.photos.map((one) => one.trim()).filter(Boolean))];
	if (!title || !description || !category || !condition || !Number.isFinite(price)) {
		throw new Error('Completa el título, precio, descripción, categoría y estado del artículo.');
	}
	if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(String(price))) throw new Error('Escribe un precio válido, con hasta dos decimales.');
	if (photos.length > 10) throw new Error('Añade hasta 10 fotos por publicación.');
	for (const photo of photos) {
		const url = URL.canParse(photo) ? new URL(photo) : undefined;
		if (url?.protocol !== 'https:' || url.username || url.password) throw new Error('Escribe una dirección https:// válida por cada foto.');
	}
	return { title, price, description, category, condition, photos };
}

type Save = (plan: Plan) => Promise<void>;
async function publishPending(plan: Plan, pending: Pending, browser: Publishing, save: Save, now: number, clock: () => number, watching: () => boolean, prior = plan) {
	if (plan.pending.some((one) => one.uncertain)) throw new Error('Revisa en Facebook la publicación sin confirmar y resuélvela antes de publicar de nuevo.');
	if (plan.lastAttempt && now < plan.lastAttempt + minInterval) throw new Error('Espera al menos 6 horas entre publicaciones.');
	await browser.readyToPublish();
	if (!watching()) return;
	const reserved = { ...plan, lastAttempt: now, pending: plan.pending.map((one) => one.id === pending.id ? { ...one, uncertain: true } : one) };
	// La reserva sobrevive al cierre de Vendebot o a una respuesta perdida. Solo un rechazo inequívoco permite quitarla.
	await save(reserved);
	if (!watching()) {
		await save(prior);
		return;
	}
	try {
		await browser.publish(pending.listing, false);
	} catch (error) {
		if (notPublished(error)) await save(prior);
		throw error;
	}
	await save({ ...reserved, lastAttempt: Math.max(now, clock()), pending: reserved.pending.filter((one) => one.id !== pending.id) });
	return true;
}

export async function approve(plan: Plan, id: string, browser: Publishing, save: Save, clock = Date.now, watching = () => true) {
	const pending = plan.pending.find((one) => one.id === id);
	if (!pending) throw new Error('Esta publicación ya se atendió en otra pestaña.');
	return publishPending(plan, pending, browser, save, clock(), clock, watching);
}

export function nextDue(plan: Plan, now: number, available = (_schedule: Schedule) => true): Schedule | undefined {
	if (plan.approval === false && plan.pending.some((one) => one.uncertain)) return;
	return plan.schedules.filter((one) => one.active && available(one) && !plan.pending.some((pending) => pending.schedule === one.id) && nextTime(one, plan) <= now).sort((a, b) => a.nextAt - b.nextAt)[0];
}

export async function due(plan: Plan, browser: Publishing, save: Save, clock = Date.now, watching = () => true, schedule = nextDue(plan, clock())) {
	if (!schedule) return;
	const now = clock();
	const listing = plan.listings.find((one) => one.id === schedule.listing);
	if (!listing) throw new Error('La programación ya no tiene una publicación.');
	const span = interval(schedule.every, schedule.unit);
	if (!watching()) return;
	const pending: Pending = { id: crypto.randomUUID(), schedule: schedule.id, listing: { id: listing.id, ...validateListing(listing) }, at: now };
	const ready = {
		...plan,
		pending: [...plan.pending, pending],
		schedules: plan.schedules.map((one) => one.id === schedule.id ? { ...one, nextAt: now + span } : one)
	};
	// Una sola publicación por turno. Un periodo con Vendebot cerrado no crea una cola de repeticiones vencidas.
	if (plan.approval !== false) {
		await browser.readyToPublish();
		if (!watching()) return;
		await browser.publish(pending.listing, true);
		await save(ready);
		return true;
	}
	if (!watching()) return;
	return publishPending(ready, pending, browser, save, now, clock, watching, plan);
}
