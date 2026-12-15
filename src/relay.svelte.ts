import { isBusiness } from '../../botzcore-vendebot-navegador-plugin/src/browsing.svelte.ts';
import type { Bot, PluginKit } from './kit.ts';
import { marketplaceThread, messenger, type Listed, type Message, type MessengerState } from './facebook.ts';
import { teachSales, withSalesAdvice } from './marketplace-advice.ts';
import { parted } from './parts.ts';
import { Publications } from './publications.svelte.ts';

type Settings = { on: boolean; bot: string; auto: boolean; dry: boolean; test: boolean; only: string[]; marketplace: boolean };
export type Draft = { id: string; chat: string; asked: string; reply: string; at: number; bot: string; session: string };
// `tail`: la huella de lo último que enseñaba la fila del chat (del programa), para notar lo que llega aunque el chat
// ya esté leído.
type Seen = { unread: number; time: string; last?: string; tail?: string; folder?: string };
type Tracking = { chats: Record<string, Seen>; open?: string };
type Owner = { kit: PluginKit; profile: string; signal: AbortSignal };

const defaults: Settings = { on: false, bot: '', auto: false, dry: true, test: true, only: [], marketplace: false };
const sampleChat = 'Prueba del bot (sin envío)';
/** Dónde recuerda este navegador cuáles chats son de Marketplace (`marketplace`). */
const marketplaceKey = 'vendebot-facebook-marketplace';
const otherTab = 'Otra pestaña de Vendebot tiene el turno de Facebook.';
const noLocks = 'Este navegador no puede turnarse con otras pestañas. La atención, los envíos y las publicaciones están pausados.';
const dryMessage = 'El modo en seco está encendido. El mensaje queda sin enviar.';
export const words = (wrong: unknown) => (wrong instanceof Error ? wrong.message : 'Messenger no contestó.');

function pause(ms: number, signal: AbortSignal): Promise<void> {
	if (signal.aborted) return Promise.resolve();
	return new Promise((done) => {
		const timer = setTimeout(wake, ms);
		function wake() {
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', wake);
			signal.removeEventListener('abort', wake);
			done();
		}
		document.addEventListener('visibilitychange', wake);
		signal.addEventListener('abort', wake);
	});
}

function read<T>(text: string | undefined, otherwise: T): T {
	try {
		return text ? (JSON.parse(text) as T) ?? otherwise : otherwise;
	} catch {
		return otherwise;
	}
}

/** Cuando no cabe todo en kit.kept, se conservan primero los elementos más recientes. */
function fit<T>(items: T[], encode: (items: T[]) => string): string {
	while (items.length && encode(items).length > 16_000) items.shift();
	return encode(items);
}

function told(one: Message): string {
	const unseen = one.kind === 'audio' ? '[Mandó un audio]' : one.kind === 'photo' ? '[Mandó una foto o un video]' : one.kind === 'other' ? '[Mandó algo que no es texto]' : '';
	return [unseen, one.text].filter(Boolean).join(' ');
}

class Relay {
	settings = $state<Settings>(defaults);
	names = $state<string[]>([]);
	drafts = $state<Draft[]>([]);
	bots = $state<Bot[]>([]);
	sample = $state<{ asked: string; reply: string }>();
	state = $state<MessengerState>('loading');
	note = $state('');
	turnNote = $state('');
	hasTurn = $state(false);
	loaded = $state(false);
	busy = $state(false);
	readonly publications = new Publications((work) => this.#run((owner) => work({ ...owner, current: () => this.#can(owner) })));

	#watchers = 0;
	#viewers = 0;
	#stop: (() => void) | undefined;
	#owner: Owner | undefined;
	#tracking: Tracking | undefined;
	#tail = Promise.resolve();
	#settingsChanged = 0;

	/** La página y watch comparten el mismo turno, aunque Vendebot los monte por separado. */
	attend(kit: PluginKit, viewer = false): () => void {
		this.#watchers++;
		if (viewer) this.#viewers++;
		if (!this.#stop) {
			const controller = new AbortController();
			const unheard = kit.vendebot.bots.watch((bots) => (this.bots = bots));
			void this.#attending(kit, controller.signal);
			this.#stop = () => {
				controller.abort();
				unheard();
			};
		}
		return () => {
			if (viewer) this.#viewers--;
			if (--this.#watchers) return;
			this.#stop?.();
			this.#stop = undefined;
		};
	}

	async #load(kit: PluginKit, signal: AbortSignal) {
		const [settings, drafts, tracking] = await Promise.all([kit.kept.get('ajustes'), kit.kept.get('pendientes'), kit.kept.get('vistos')]);
		if (signal.aborted) return;
		const stored = read<Partial<Settings>>(settings, {});
		this.settings = {
			on: stored.on === true, bot: typeof stored.bot === 'string' ? stored.bot : '', auto: stored.auto === true,
			dry: stored.dry !== false, test: stored.test !== false, only: Array.isArray(stored.only) ? stored.only.filter((one) => typeof one === 'string') : [], marketplace: stored.marketplace === true
		};
		const pending = read<Draft[]>(drafts, []);
		this.drafts = Array.isArray(pending) ? pending.filter((one) => one?.id && one.chat !== sampleChat) : [];
		this.#tracking = read<Tracking | undefined>(tracking, undefined);
		if (!this.#tracking?.chats) this.#tracking = undefined;
		else this.#remember();
		this.loaded = true;
	}

	async #attending(kit: PluginKit, signal: AbortSignal) {
		while (!signal.aborted) {
			try {
				if (!navigator.locks) {
					this.turnNote = noLocks;
					await this.#load(kit, signal);
					return;
				}
				if (!document.hidden) {
					const profile = await kit.kept.get('perfil');
					if (signal.aborted) return;
					if (isBusiness(profile)) {
						// El perfil se guarda por negocio. El lock cubre las lecturas, las escrituras y el envío completo.
						await navigator.locks.request(`vendebot:${kit.plugin.id}:${profile}`, { ifAvailable: true }, async (lock) => {
							if (signal.aborted || document.hidden) return;
							if (lock) await this.#hold({ kit, profile, signal });
							else {
								this.turnNote = otherTab;
								await this.#load(kit, signal);
							}
						});
					} else {
						this.turnNote = 'Abriendo el navegador de tu negocio…';
						await this.#load(kit, signal);
					}
				}
			} catch (wrong) {
				if (!signal.aborted) this.turnNote = words(wrong);
			}
			await pause(3000, signal);
		}
	}

	#can(owner: Owner): boolean {
		return this.#owner === owner && !owner.signal.aborted && !document.hidden;
	}

	#require(owner: Owner) {
		if (!this.#can(owner)) throw new Error('Esta pestaña ya no tiene el turno de Facebook.');
	}

	async #hold(owner: Owner) {
		const { kit, signal } = owner;
		// Vuelve a leer antes de atender: otra pestaña pudo cambiar los ajustes y atender mensajes.
		await this.#load(kit, signal);
		await this.publications.load(kit);
		if (signal.aborted || document.hidden) return;
		this.#owner = owner;
		this.hasTurn = true;
		this.turnNote = '';
		this.note = '';
		try {
			while (this.#can(owner)) {
				await this.#run(async (current) => {
					await this.publications.round({ ...current, current: () => this.#can(current) });
					this.#require(current);
					const { bot, marketplace } = this.settings;
					if (this.bots.some(({ id }) => id === bot)) await teachSales(kit.vendebot.bots, bot, marketplace);
					this.#require(current);
					if (this.settings.on || this.#viewers) await this.#round(current);
				}).catch((wrong) => {
					if (this.#can(owner)) this.note = words(wrong);
				});
				await pause(this.state === 'ready' ? 6000 : 2500, signal);
			}
		} finally {
			this.#owner = undefined;
			this.hasTurn = false;
			// Una orden que ya salió puede seguir en el equipo. Se entrega el turno cuando termina.
			await this.#tail;
		}
	}

	/** En esta pestaña, el sondeo y las acciones de la persona tampoco se pisan. */
	#run<T>(doIt: (owner: Owner) => Promise<T>): Promise<T> {
		const owner = this.#owner;
		if (!owner || !this.#can(owner)) return Promise.reject(new Error(this.turnNote || 'Esta pestaña todavía no tiene el turno de Facebook.'));
		const task = this.#tail.then(() => {
			this.#require(owner);
			return doIt(owner);
		});
		this.#tail = task.then(() => undefined, () => undefined);
		return task;
	}

	async choose(change: Partial<Settings>) {
		// Si se cambian los ajustes mientras responde el bot, la respuesta queda por aprobar con el nuevo ajuste.
		this.#settingsChanged++;
		await this.#run(async ({ kit }) => {
			const settings = { ...this.settings, ...change };
			if (settings.bot !== this.settings.bot) {
				const previous = this.settings.bot;
				if (this.bots.some(({ id }) => id === previous)) await teachSales(kit.vendebot.bots, previous, false);
				settings.marketplace = false;
			}
			if (settings.on && !this.settings.on) {
				await kit.kept.drop('vistos');
				this.#tracking = undefined;
			}
			await kit.kept.put('ajustes', JSON.stringify(settings));
			this.settings = settings;
			if (this.bots.some(({ id }) => id === settings.bot)) await teachSales(kit.vendebot.bots, settings.bot, settings.marketplace);
			this.note = '';
		}).catch((wrong) => (this.note = words(wrong)));
	}

	openForLogin() {
		return this.#run(async () => { await messenger.openForLogin(); }).catch(() => undefined);
	}

	async #keepTracking(kit: PluginKit, tracking: Tracking) {
		const text = fit(Object.entries(tracking.chats).slice(-150), (entries) => JSON.stringify({ ...tracking, chats: Object.fromEntries(entries) }));
		if (text === JSON.stringify(this.#tracking)) return;
		await kit.kept.put('vistos', text);
		this.#tracking = JSON.parse(text) as Tracking;
		this.#remember();
	}

	async #keepDrafts(kit: PluginKit, drafts: Draft[]) {
		const text = fit(drafts.slice(-30), (items) => JSON.stringify(items));
		await kit.kept.put('pendientes', text);
		this.drafts = JSON.parse(text) as Draft[];
	}

	async #round(owner: Owner) {
		const { kit, profile } = owner;
		const changed = this.#settingsChanged;
		const state = await messenger.state(kit, profile);
		this.#require(owner);
		this.state = state;
		if (state !== 'ready') return;
		const chats = await messenger.chats(kit, profile);
		this.#require(owner);
		this.names = [...new Set(chats.map(({ name }) => name))];
		const { on, bot, test, only } = this.settings;
		if (changed !== this.#settingsChanged) return;
		if (!on || !this.bots.some(({ id }) => id === bot)) {
			if (on) this.note = 'El bot elegido ya no está. Elige otro.';
			return;
		}
		const listed = Object.fromEntries(chats.map(({ name, unread, time, tail, folder }) => [name, { unread, time, tail, folder }]));
		if (!this.#tracking) {
			await this.#keepTracking(kit, { chats: listed });
		} else {
			const { chats: seen, open } = this.#tracking;
			const seenOf = (name: string) => Object.hasOwn(seen, name) ? seen[name] : undefined;
			const counts = new Map<string, number>();
			for (const { name } of chats) counts.set(name, (counts.get(name) ?? 0) + 1);
			// Una carpeta (la de Marketplace) aparece en la página un rato después que la lista: la primera vez que se ven sus
			// chats son de antes, y solo se apuntan, como todos al encender.
			const folders = new Set(Object.values(seen).map((one) => one.folder));
			const fresh = chats.filter(({ name, unread, time, muted, tail, mine, folder }) => {
				const was = seenOf(name);
				if (!was && folder && !folders.has(folder)) return false;
				// Llegó algo aunque el chat ya esté leído (Facebook lo marca al instante si está abierto en algún sitio): lo
				// último de su fila cambió, y no lo escribió el negocio.
				const arrived = !!tail && !!was?.tail && tail !== was.tail && !mine;
				return !muted && counts.get(name) === 1 && (name === open || arrived || (unread > 0 && (!was || unread !== was.unread || time !== was.time)));
			});
			for (const chat of fresh) {
				this.#require(owner);
				if (changed !== this.#settingsChanged) return;
				if (chat.name === sampleChat || (test && !only.includes(chat.name))) continue;
				await this.#serve(owner, chat, changed);
			}
			const tracking = this.#tracking;
			if (tracking) {
				const updated = Object.fromEntries(chats.map(({ name, unread, time, tail, folder }) => {
					const last = Object.hasOwn(tracking.chats, name) ? tracking.chats[name].last : undefined;
					return [name, { unread, time, last, tail, folder }];
				}));
				await this.#keepTracking(kit, { ...tracking, chats: { ...tracking.chats, ...updated } });
			}
		}
		this.note = test && !only.length ? 'Elige los contactos que puede atender en modo de prueba.' : '';
	}

	async #serve(owner: Owner, listed: Listed, changed: number) {
		const { kit, profile } = owner;
		const { name, unread, time, tail } = listed;
		const chat = await messenger.read(kit, profile, name);
		const { group, messages, photo } = chat;
		const tracking = this.#tracking!;
		const was = Object.hasOwn(tracking.chats, name) ? tracking.chats[name] : undefined;
		const last = messages.findIndex((one) => one.id === was?.last);
		// Si el chat ya tenía mensajes sin leer al empezar, el aumento de la cuenta indica cuáles llegaron después.
		const newest = !was?.last && was && unread > was.unread ? unread - was.unread : unread;
		// Llegó algo a un chat ya leído, del que aún no se sabe cuál fue su último mensaje: lo nuevo es lo que el cliente
		// escribió después de lo último del negocio (`after`, abajo).
		const arrived = !!tail && !!was?.tail && tail !== was.tail && !listed.mine;
		const recent = last >= 0 ? messages.slice(last + 1) : newest > 0 ? messages.slice(-newest) : arrived ? messages : [];
		const after = recent.slice(recent.findLastIndex((one) => one.out) + 1);
		const asked = after.filter((one) => !one.out).map(told).filter(Boolean).join('\n');
		const chats = { ...tracking.chats };
		delete chats[name];
		// Abrir el chat puede marcarlo como leído. Se guarda el último mensaje antes de preguntar al bot o enviar.
		await this.#keepTracking(kit, { open: name, chats: { ...chats, [name]: { unread, time, tail, folder: listed.folder, last: messages.at(-1)?.id ?? was?.last } } });
		this.#require(owner);
		if (group || !asked) return;
		const bot = this.settings.bot;
		this.busy = true;
		try {
			const session = await kit.vendebot.talks.begin(bot, name);
			this.#require(owner);
			const reply = await withSalesAdvice(kit.vendebot.bots, bot, this.settings.marketplace, marketplaceThread(chat, listed), async () => {
				this.#require(owner);
				return (await kit.vendebot.talks.say(bot, session, asked)).trim();
			});
			if (photo) kit.vendebot.talks.about?.(bot, session, { photo });
			const draft = { id: crypto.randomUUID(), chat: name, bot, session, asked: asked.slice(0, 2000), reply: reply.slice(0, 8000), at: Date.now() };
			await this.#keepDrafts(kit, [...this.drafts.filter((one) => one.chat !== name), draft]);
			if (this.#can(owner) && changed === this.#settingsChanged && this.settings.auto && !this.settings.dry && parted(reply).length && this.drafts.some(({ id }) => id === draft.id)) {
				const sent = await this.#send(owner, name, reply);
				await this.#keepDrafts(kit, this.drafts.filter((one) => one.id !== draft.id));
				kit.vendebot.talks.sent(bot, session, sent === reply ? undefined : sent);
			}
		} finally {
			this.busy = false;
		}
	}

	async #send(owner: Owner, name: string, reply: string): Promise<string> {
		this.#require(owner);
		if (name === sampleChat) throw new Error('Los mensajes de prueba se quedan en Vendebot.');
		if (this.settings.dry) throw new Error(dryMessage);
		// En su orden, como en WhatsApp: cada mensaje, y cada foto como foto (parts.ts). Una foto que no se pudo mandar no
		// para lo demás: queda dicho.
		const parts = parted(reply);
		if (!parts.length) throw new Error('La respuesta no tiene nada para enviar al cliente: es solo un aviso para ti.');
		const long = parts.find((part) => 'text' in part && [...part.text].length > 4000);
		if (long) throw new Error('Acorta la respuesta a 4.000 caracteres antes de enviarla.');
		const { kit, profile } = owner;
		let sent = '';
		let failed = 0;
		for (const [at, part] of parts.entries()) {
			this.#require(owner);
			if (at) await pause(700, owner.signal);
			if ('text' in part) sent = await messenger.send(kit, profile, name, part.text, this.settings.dry);
			else {
				try {
					sent = await messenger.sendPhoto(kit, profile, name, 'image' in part ? { image: part.image } : { photo: part.photo }, this.settings.dry);
				} catch (wrong) {
					failed++;
					this.note = `Una foto no se pudo mandar a ${name}: ${words(wrong)}`;
				}
			}
		}
		if (!sent) throw new Error(failed ? this.note : 'No se pudo comprobar el envío. Revisa el chat antes de volver a enviarlo.');
		if (this.#tracking) {
			const { chats } = this.#tracking;
			const time = Object.hasOwn(chats, name) ? chats[name].time : '';
			await this.#keepTracking(kit, { open: name, chats: { ...chats, [name]: { unread: 0, time, last: sent } } })
				.catch(() => (this.note = 'El mensaje salió, pero no se pudo guardar el último visto.'));
		}
		// Como quedó escrita: sus fotos también salieron como fotos, y Vendebot las enseña así.
		return reply;
	}

	async tried(asked: string) {
		await this.#run(async ({ kit }) => {
			const bot = this.settings.bot;
			if (!bot) return;
			this.busy = true;
			try {
				const session = await kit.vendebot.talks.begin(bot, sampleChat);
				const reply = await withSalesAdvice(kit.vendebot.bots, bot, this.settings.marketplace, false, async () => (await kit.vendebot.talks.say(bot, session, asked)).trim());
				this.sample = { asked, reply };
				this.note = '';
			} finally {
				this.busy = false;
			}
		}).catch((wrong) => (this.note = words(wrong)));
	}

	/**
	 * Si un chat es de la carpeta Marketplace, por lo que el programa dijo de él la última vez que se miró la lista. Vendebot
	 * lo pregunta al pintar sus conversaciones, antes de que esto haya leído lo suyo: se recuerda también en este
	 * navegador, que se lee al momento (y si no se puede, se dice como Messenger hasta que esté).
	 */
	marketplace(name: string): boolean {
		const chats = this.#tracking?.chats;
		if (chats && Object.hasOwn(chats, name)) return chats[name].folder === 'Marketplace';
		if (!this.#remembered) {
			try {
				this.#remembered = new Set(JSON.parse(localStorage.getItem(marketplaceKey) ?? '[]') as string[]);
			} catch {
				this.#remembered = new Set();
			}
		}
		return this.#remembered.has(name);
	}

	#remembered: Set<string> | undefined;

	/** Recuerda en este navegador cuáles chats son de Marketplace, para la próxima vez que se pinten las conversaciones. */
	#remember() {
		const chats = this.#tracking?.chats ?? {};
		const names = Object.keys(chats).filter((name) => chats[name].folder === 'Marketplace');
		this.#remembered = new Set(names);
		try {
			localStorage.setItem(marketplaceKey, JSON.stringify(names));
		} catch {
			// Sin dónde recordarlo, se sabe igual en cuanto se lee la lista.
		}
	}

	/** Conversaciones de Vendebot llama aquí cuando su persona escribe o aprueba una respuesta. */
	async deliver(name: string, text: string) {
		await this.#run(async (owner) => {
			await this.#send(owner, name, text);
			await this.#drop(owner.kit, (draft) => draft.chat === name);
		});
	}

	async #drop(kit: PluginKit, matches: (draft: Draft) => boolean) {
		if (this.drafts.some(matches)) await this.#keepDrafts(kit, this.drafts.filter((draft) => !matches(draft)));
	}

	dropped(name: string) {
		void this.#run(({ kit }) => this.#drop(kit, (draft) => draft.chat === name)).catch((wrong) => (this.note = words(wrong)));
	}

	async approve(draft: Draft, text: string) {
		await this.#run(async (owner) => {
			if (!this.drafts.some(({ id }) => id === draft.id)) return;
			if (this.settings.dry) {
				this.note = dryMessage;
				return;
			}
			const sent = await this.#send(owner, draft.chat, text);
			await this.#drop(owner.kit, ({ id }) => id === draft.id);
			owner.kit.vendebot.talks.sent(draft.bot, draft.session, sent === draft.reply ? undefined : sent);
			this.note = '';
		}).catch((wrong) => (this.note = words(wrong)));
	}

	async discard(draft: Draft) {
		await this.#run(({ kit }) => this.#drop(kit, ({ id }) => id === draft.id)).catch((wrong) => (this.note = words(wrong)));
	}
}

export const relay = new Relay();
