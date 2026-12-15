import type { BrowserTransport } from './facebook.ts';

export type ListingFields = { title: string; price: number; description: string; category: string; condition: string; photos: string[] };

class NotPublished extends Error {}
export const notPublished = (error: unknown): boolean => error instanceof NotPublished;
export const words = (error: unknown): string => error instanceof Error ? error.message : 'No se pudo completar la acción en Marketplace.';

function failed(error: unknown, does: string): never {
	if (does === 'mp.publish' && /eso no se le pide al navegador|esa orden no está disponible en este canal|(?:orden|comando) desconocid[ao]|(?:no (?:conoce|reconoce|entiende) (?:la |esa )?(?:orden|el comando))|(?:unknown|unrecognized|unsupported) (?:command|order|operation)/i.test(words(error))) {
		throw new NotPublished('El programa de tu equipo todavía no reconoce mp.publish. Hace falta una actualización del plugin Facebook.');
	}
	throw error instanceof Error ? error : new Error(words(error));
}

async function asked(transport: BrowserTransport, does: string, fields?: object): Promise<Record<string, unknown>> {
	let answer: unknown;
	try {
		answer = await transport({ does, ...fields });
	} catch (error) {
		failed(error, does);
	}
	if (!answer || typeof answer !== 'object' || Array.isArray(answer)) throw new Error('El Navegador no confirmó la acción.');
	const said = answer as Record<string, unknown>;
	if (typeof said.wrong === 'string' && said.wrong) failed(new Error(said.wrong), does);
	if (said.closed) throw new Error('Se cerró el navegador de Facebook.');
	return said;
}

type Tab = { id: string; url: string };
async function activeTab(transport: BrowserTransport): Promise<Tab> {
	const { tabs, held } = await asked(transport, 'open');
	if (held !== false) throw new Error('Devuelve el control del Navegador a Vendebot.');
	const tab = Array.isArray(tabs) ? tabs.find((one) => one?.active === true) : undefined;
	if (typeof tab?.id !== 'string' || typeof tab.url !== 'string') throw new Error('No se pudo comprobar qué pestaña de Facebook está abierta.');
	return tab;
}

export async function returnToInbox(transport: BrowserTransport, inbox: string, tabId?: string) {
	const tab = await activeTab(transport);
	if (tabId !== undefined && tab.id !== tabId) throw new Error('La pestaña de Facebook cambió durante la publicación.');
	if (tab.url !== inbox) await asked(transport, 'go', { url: inbox });
}

export type Publishing = {
	readyToPublish(): Promise<void>;
	publish(listing: ListingFields, dry: boolean): Promise<void>;
};

// Sin calibrar con Facebook real. Los campos y la confirmación del sitio los comprueba el adaptador del Navegador.
export function publishing(transport: BrowserTransport, inbox: string, ensureInbox: () => Promise<void>, current: () => boolean, onReturnError: (error: unknown) => void): Publishing {
	let before: Tab | undefined;
	return {
		async readyToPublish() {
			await ensureInbox();
			before = await activeTab(transport);
		},
		async publish({ title, price, description, category, condition, photos }, dry) {
			const prepared = before;
			if (!prepared) throw new NotPublished('Abre Messenger en la pestaña Navegador antes de publicar.');
			try {
				const tab = await activeTab(transport);
				if (tab.id !== prepared.id || tab.url !== prepared.url) throw new Error('La pestaña de Facebook cambió. Abre Messenger antes de publicar.');
				if (!current()) throw new Error('Esta pestaña ya no tiene el turno de Facebook.');
			} catch (error) {
				throw new NotPublished(words(error));
			}
			try {
				const said = await asked(transport, 'mp.publish', { listing: { title, price, description, category, condition, photos }, dry });
				if (dry ? !(said.published === false && said.filled && typeof said.filled === 'object' && !Array.isArray(said.filled)) : said.published !== true) {
					throw new Error(dry ? 'El Navegador no confirmó la preparación de la publicación.' : 'El Navegador no confirmó la publicación. Revisa Facebook antes de intentar otra vez.');
				}
			} finally {
				try {
					await returnToInbox(transport, inbox, prepared.id);
				} catch (error) {
					// Si el programa confirmó la publicación, un fallo al regresar no debe dejarla lista para otro intento.
					onReturnError(error);
				}
			}
		}
	};
}
