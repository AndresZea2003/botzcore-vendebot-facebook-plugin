import { browserTransport, home, messenger, needsAnswer, needsLogin, needsUpdate } from './facebook.ts';
import { keptBook } from './kept.ts';
import type { PluginKit } from './kit.ts';
import { publishing, returnToInbox, words, type ListingFields } from './marketplace.ts';
import { approve, due, emptyPlan, interval, nextDue, validateListing, type Plan, type Unit } from './scheduling.ts';

const bookOf = (kit: PluginKit) => keptBook(kit.kept, 'publicaciones', emptyPlan);
type Turn = { kit: PluginKit; profile: string; current(): boolean };
type Run = (work: (turn: Turn) => Promise<void>) => Promise<void>;

export class Publications {
	plan = $state.raw<Plan>(emptyPlan());
	loaded = $state(false);
	busy = $state(false);
	inBrowser = $state(false);
	note = $state('');
	problem = $state('');
	returnProblem = $state('');
	#retry = new Map<string, number>();
	#nextCheck = 0;

	constructor(private readonly run: Run) {}

	async load(kit: PluginKit) {
		try {
			await this.#read(kit);
		} catch (error) {
			this.problem = words(error);
		}
	}

	// Corre dentro del turno de Facebook, igual que las acciones de la persona en Publicaciones.
	async round(turn: Turn): Promise<void> {
		const { kit, current } = turn;
		const now = Date.now();
		if (now < this.#nextCheck || this.busy) return;
		this.#nextCheck = now + 10_000;
		let attempted: string | undefined;
		try {
			// Durante este turno solo esta cola modifica el plan. Se vuelve a leer al tomar otro turno.
			const plan = this.loaded ? this.plan : await this.#read(kit);
			const schedule = nextDue(plan, now, (one) => (this.#retry.get(one.id) ?? 0) <= now);
			if (!schedule || !current() || this.busy) return;
			attempted = schedule.id;
			const watching = () => current() && !this.busy;
			if (await due(plan, this.#browser({ ...turn, current: watching }), (data) => this.#save(kit, data), Date.now, watching, schedule)) {
				this.#retry.delete(schedule.id);
				if (!this.#retry.size) this.problem = '';
			}
		} catch (error) {
			this.problem = words(error);
			// Una publicación que falla deja que otras programaciones se preparen en los turnos siguientes.
			if (attempted) this.#retry.set(attempted, Date.now() + 60_000);
		}
	}

	async #read(kit: PluginKit) {
		this.loaded = false;
		const plan = await bookOf(kit).read();
		this.plan = plan;
		this.loaded = true;
		return plan;
	}

	async #save(kit: PluginKit, plan: Plan) {
		try {
			await bookOf(kit).write(plan);
			this.plan = plan;
		} catch (error) {
			// Una confirmación perdida puede dejar una reserva guardada. Se relee antes de permitir otro intento.
			this.loaded = false;
			throw error;
		}
	}

	#browser({ kit, profile, current }: Turn) {
		const transport = browserTransport(kit, profile);
		const browser = publishing(transport, home, async () => {
			if (!current()) throw new Error('Esta pestaña ya no tiene el turno de Facebook.');
			const state = await messenger.state(kit, profile, transport);
			if (state === 'ready') return;
			throw new Error(state === 'login' ? needsLogin : state === 'notice' ? needsAnswer : state === 'unsupported' ? needsUpdate : 'Espera a que Messenger se abra en el Navegador.');
		}, current, (error) => {
			this.returnProblem = `El navegador no pudo volver a Messenger. ${words(error)}`;
		});
		return {
			readyToPublish: browser.readyToPublish,
			publish: async (...args: Parameters<typeof browser.publish>) => {
				this.inBrowser = true;
				this.returnProblem = '';
				try {
					await browser.publish(...args);
				} finally {
					this.inBrowser = false;
				}
			}
		};
	}

	async returnToMessenger() {
		if (this.busy || this.inBrowser) return;
		this.busy = true;
		try {
			await this.run(async ({ kit, profile }) => returnToInbox(browserTransport(kit, profile), home));
			this.returnProblem = '';
		} catch (error) {
			this.returnProblem = `El navegador no pudo volver a Messenger. ${words(error)}`;
		} finally {
			this.busy = false;
		}
	}

	async #action(action: (plan: Plan, turn: Turn) => Promise<void>, notice = ''): Promise<boolean> {
		if (this.busy) return false;
		this.busy = true;
		this.note = '';
		try {
			await this.run(async (turn) => action(this.loaded ? this.plan : await this.#read(turn.kit), turn));
			this.#retry.clear();
			this.problem = '';
			this.note = notice;
			return true;
		} catch (error) {
			this.problem = words(error);
			return false;
		} finally {
			this.busy = false;
		}
	}

	saveListing(fields: ListingFields, id?: string) {
		return this.#action(async (plan, { kit }) => {
			const listing = { id: id ?? crypto.randomUUID(), ...validateListing(fields) };
			const listings = id ? plan.listings.map((one) => one.id === id ? listing : one) : [...plan.listings, listing];
			if (id && !plan.listings.some((one) => one.id === id)) throw new Error('Esta publicación ya se quitó.');
			await this.#save(kit, { ...plan, listings });
		}, 'Publicación guardada.');
	}

	removeListing(id: string) {
		return this.#action(async (plan, { kit }) => {
			if (plan.schedules.some((one) => one.listing === id) || plan.pending.some((one) => one.listing.id === id)) throw new Error('Quita las programaciones y resuelve las publicaciones pendientes antes de quitar este artículo.');
			await this.#save(kit, { ...plan, listings: plan.listings.filter((one) => one.id !== id) });
		}, 'Publicación quitada de Vendebot.');
	}

	saveSchedule(listing: string, every: number, unit: Unit, id?: string) {
		return this.#action(async (plan, { kit }) => {
			const span = interval(every, unit);
			const previous = plan.schedules.find((one) => one.id === id);
			if (!plan.listings.some((one) => one.id === listing) || (id && !previous)) throw new Error('La publicación o la programación ya no está disponible.');
			const schedule = { id: id ?? crypto.randomUUID(), listing, every, unit, nextAt: Date.now() + span, active: previous?.active ?? true };
			const schedules = id ? plan.schedules.map((one) => one.id === id ? schedule : one) : [...plan.schedules, schedule];
			await this.#save(kit, { ...plan, schedules });
		}, 'Programación guardada.');
	}

	toggleSchedule(id: string, active: boolean) {
		return this.#action(async (plan, { kit }) => {
			const schedules = plan.schedules.map((one) => one.id === id ? { ...one, active, nextAt: active ? Math.max(one.nextAt, Date.now()) : one.nextAt } : one);
			await this.#save(kit, { ...plan, schedules });
		}, active ? 'Programación activada.' : 'Programación pausada.');
	}

	removeSchedule(id: string) {
		return this.#action((plan, { kit }) => this.#save(kit, { ...plan, schedules: plan.schedules.filter((one) => one.id !== id) }), 'Programación quitada.');
	}

	setApproval(approval: boolean) {
		return this.#action((plan, { kit }) => this.#save(kit, { ...plan, approval }));
	}

	tryListing(fields: ListingFields) {
		return this.#action(async (_plan, turn) => {
			const listing = validateListing(fields);
			const browser = this.#browser(turn);
			await browser.readyToPublish();
			if (!turn.current()) throw new Error('Esta pestaña ya no tiene el turno de Facebook.');
			await browser.publish(listing, true);
		}, 'El Navegador confirmó que pudo llenar el formulario de prueba.');
	}

	approve(id: string) {
		return this.#action(async (plan, turn) => {
			if (!await approve(plan, id, this.#browser(turn), (data) => this.#save(turn.kit, data), Date.now, turn.current)) throw new Error('Esta pestaña ya no tiene el turno de Facebook.');
		}, 'Publicación confirmada por el Navegador.');
	}

	discard(id: string) {
		return this.#action((plan, { kit }) => {
			const pending = plan.pending.find((one) => one.id === id);
			// Después de un resultado incierto, quien revisó Facebook decide también si reanuda las repeticiones.
			const schedules = pending?.uncertain ? plan.schedules.map((one) => one.id === pending.schedule ? { ...one, active: false } : one) : plan.schedules;
			const lastAttempt = pending?.uncertain ? Math.max(plan.lastAttempt, Date.now()) : plan.lastAttempt;
			return this.#save(kit, { ...plan, schedules, lastAttempt, pending: plan.pending.filter((one) => one.id !== id) });
		}, 'Publicación pendiente descartada.');
	}
}

