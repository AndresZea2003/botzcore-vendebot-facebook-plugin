import { browsing, isBusiness, machineOf, reached, within } from '../../botzcore-vendebot-navegador-plugin/src/browsing.svelte.ts';
import type { PluginKit } from './kit.ts';

export type MessengerState = 'loading' | 'login' | 'notice' | 'ready' | 'unsupported';
// `tail` y `mine`: la huella de lo último que enseña la fila del chat, y si eso lo escribió el negocio (del programa).
export type Listed = { name: string; unread: number; muted: boolean; time: string; marketplace?: boolean; folder?: string; tail?: string; mine?: boolean };
export type Message = { id: string; out: boolean; text: string; kind?: 'text' | 'audio' | 'photo' | 'other' };
type Chat = { name: string; group: boolean; messages: Message[]; photo?: string; marketplace?: boolean };

// Un hilo es de Marketplace si el programa lo encontró en esa carpeta de la lista (`folder`, desde el Navegador que
// calibra la página de Facebook), o si lo marca él. Un nombre o un texto del cliente no basta para saberlo.
export const marketplaceThread = (chat: Chat, listed: Listed): boolean => chat.marketplace === true || listed.marketplace === true || listed.folder === 'Marketplace';

// Messenger dentro de Facebook: es donde queda la sesión al entrar (messenger.com pide iniciarla aparte), y la misma
// sirve para Marketplace.
export const home = 'https://www.facebook.com/messages/';
export const needsLogin = 'Inicia sesión en Facebook en el navegador de abajo';
export const needsAnswer = 'Facebook muestra un aviso en el navegador de abajo (por ejemplo, pide tu PIN para restaurar los chats). Respóndelo o ciérralo para seguir.';
export const needsUpdate = 'El programa de tu equipo aún no sabe manejar Messenger: se pone al día solo';

class UnknownOrder extends Error {
	constructor() {
		super(needsUpdate);
	}
}

// El programa anterior usa este mensaje genérico para las órdenes que no entiende.
function unknownOrder(wrong: string): boolean {
	return /eso no se le pide (?:al navegador|a messenger)|(?:orden|comando) desconocid[oa]|(?:no conoce|no reconoce) (?:la |esa )?(?:orden|el comando)|unknown (?:command|order)/i.test(wrong);
}

export type BrowserTransport = (said: object) => Promise<unknown>;
export function browserTransport(kit: PluginKit, profile: string): BrowserTransport {
	const machine = machineOf(kit);
	if (!machine) throw new Error('Ninguno de tus equipos contesta ahora.');
	// El motor espera hasta tres minutos. La misma máquina atiende toda la operación, incluido el regreso a Messenger.
	return (said) => within(reached(kit, machine.id, { ...said, profile }), 200_000);
}

type Reply = { closed?: boolean; wrong?: string; state?: string; chats?: Listed[]; chat?: Chat; sent?: string };
async function tell(transport: BrowserTransport, said: object): Promise<Reply> {
	let reply: Reply | null;
	try {
		reply = (await transport(said)) as Reply | null;
	} catch (wrong) {
		if (wrong instanceof Error && unknownOrder(wrong.message)) throw new UnknownOrder();
		throw wrong;
	}
	if (reply?.wrong && unknownOrder(reply.wrong)) throw new UnknownOrder();
	if (reply?.wrong) throw new Error(reply.wrong);
	if (!reply || typeof reply !== 'object') throw new Error('El programa de tu equipo no contestó.');
	return reply;
}

// Sin calibrar contra Messenger real. Aquí termina el contrato ms.*; el programa del Navegador conoce la página.
export const messenger = {
	async state(kit: PluginKit, profile: string, transport = browserTransport(kit, profile)): Promise<MessengerState> {
		try {
			const { state, closed } = await tell(transport, { does: 'ms.state' });
			if (closed) {
				await tell(transport, { does: 'open', url: home });
				return 'loading';
			}
			if (state === 'loading') return 'loading';
			if (state === 'login' || state === 'notice' || state === 'ready') return state;
			throw new Error('El programa no pudo decir cómo está Messenger.');
		} catch (wrong) {
			if (wrong instanceof UnknownOrder) return 'unsupported';
			throw wrong;
		}
	},
	async chats(kit: PluginKit, profile: string): Promise<Listed[]> {
		const { chats } = await tell(browserTransport(kit, profile), { does: 'ms.chats' });
		if (!Array.isArray(chats) || chats.some((chat) => !chat || typeof chat.name !== 'string' || typeof chat.unread !== 'number' || typeof chat.time !== 'string' || typeof chat.muted !== 'boolean')) {
			throw new Error('El programa no pudo leer la lista de Messenger.');
		}
		return chats;
	},
	async read(kit: PluginKit, profile: string, name: string): Promise<Chat> {
		const { chat } = await tell(browserTransport(kit, profile), { does: 'ms.read', chat: name, most: 15 });
		if (!chat || chat.name !== name || typeof chat.group !== 'boolean' || !Array.isArray(chat.messages) || chat.messages.some((one) => !one || !one.id || typeof one.id !== 'string' || typeof one.out !== 'boolean' || typeof one.text !== 'string')) {
			throw new Error('El programa no pudo comprobar qué conversación abrió en Messenger.');
		}
		return chat;
	},
	async send(kit: PluginKit, profile: string, chat: string, text: string, dry: boolean): Promise<string> {
		if (dry !== false) throw new Error('El modo en seco está encendido. El mensaje queda sin enviar.');
		const { sent } = await tell(browserTransport(kit, profile), { does: 'ms.send', chat, text, dry });
		if (typeof sent !== 'string' || !sent) throw new Error('No se pudo comprobar el envío. Revisa el chat antes de volver a enviarlo.');
		return sent;
	},
	/** Manda una foto sola: por su dirección en la web (`image`), o la de un producto que está en el equipo (`photo`). */
	async sendPhoto(kit: PluginKit, profile: string, chat: string, shot: { image: string } | { photo: string }, dry: boolean): Promise<string> {
		if (dry !== false) throw new Error('El modo en seco está encendido. La foto queda sin enviar.');
		const { sent } = await tell(browserTransport(kit, profile), { does: 'ms.send', chat, ...shot, dry });
		if (typeof sent !== 'string' || !sent) throw new Error('No se pudo comprobar que la foto saliera. Revisa el chat antes de volver a enviarla.');
		return sent;
	},
	openForLogin() {
		// Con un programa anterior el visor todavía puede abrir la portada para que la persona entre por su cuenta.
		const active = browsing.tabs.find((tab) => tab.active)?.url ?? '';
		if (!/^https:\/\/(?:www\.)?(?:messenger|facebook)\.com(?:[/:?#]|$)/i.test(active)) return browsing.go(home);
	}
};

export async function prepareProfile(kit: PluginKit): Promise<void> {
	if (!navigator.locks) return;
	// Dos páginas recién abiertas no deben crear dos perfiles distintos antes de que el visor pueda leerlo.
	await navigator.locks.request(`vendebot:${kit.plugin.id}:perfil`, async () => {
		if (isBusiness(await kit.kept.get('perfil'))) return;
		const profile = crypto.randomUUID().replaceAll('-', '');
		await kit.kept.put('perfil', profile);
		if ((await kit.kept.get('perfil')) !== profile) throw new Error('Quien creó el negocio debe abrir su navegador por primera vez.');
	});
}
